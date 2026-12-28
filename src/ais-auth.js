const EXPIRED_MESSAGE =
  /(?:驗證失敗|驗証失敗|連線可能逾期|連線.*(?:逾期|過期)|session\s*(?:expired|timed?\s*out)|re-?login|重新登入)/i;

export function isAisLoginExpiredMessage(value) {
  const message = String(value || "").replace(/\s+/g, " ").trim();
  return EXPIRED_MESSAGE.test(message) &&
    /(?:驗證失敗|驗証失敗|逾期|過期|expired|timed?\s*out|重新登入|re-?login)/i.test(message);
}

export function createAisLoginError() {
  const error = new Error(
    "AIS or ePortal session expired. Reconnect through ePortal to continue.",
  );
  error.code = "EPORTAL_LOGIN_REQUIRED";
  error.statusCode = 401;
  return error;
}

const AIS_HOSTNAME = "ais.nutc.edu.tw";

// AIS alerts are generic, but keep logs short and free of student numbers.
function loggableMessage(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\d{4,}/g, "#")
    .slice(0, 120);
}

function urlLabel(raw) {
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.pathname}`;
  } catch {
    return "unknown page";
  }
}

// AIS displays a JavaScript alert on expiry without necessarily redirecting
// away from ais.nutc.edu.tw. A dialog left open blocks Playwright navigation.
// Listen *before* visiting AIS and turn the alert into an actionable failure.
//
// AIS can also bounce to its own Login.aspx, which callers report through
// assertPage(). Either way the first sign wins and is kept in rejection().
export function watchAisLoginExpiry(page) {
  let rejection = null;
  let lastAlert = "";

  const reject = (reason, url) => {
    rejection ||= { reason, page: urlLabel(url), alert: lastAlert };
  };
  const assertValid = () => {
    if (!rejection) return;
    const error = createAisLoginError();
    // Set only when AIS itself refused the login, never for an ePortal logout.
    error.aisRejected = true;
    throw error;
  };

  const onDialog = async (dialog) => {
    const message = dialog.message();
    lastAlert = loggableMessage(message);
    if (isAisLoginExpiredMessage(message)) reject("expiry alert", page.url?.());
    // Equivalent to Playwright's default handling, but avoids a blocked page.
    await dialog.dismiss().catch(() => {});
  };
  page.on("dialog", onDialog);

  return {
    expired: () => rejection !== null,
    rejection: () => rejection,
    assertValid,
    assertPage(rawUrl = page.url()) {
      let url = null;
      try {
        url = new URL(rawUrl);
      } catch {
        // Not a real page, so it says nothing about the login.
      }
      // Browser error pages are network failures, not a refused login.
      if (url && /^https?:$/.test(url.protocol)) {
        if (url.hostname !== AIS_HOSTNAME) reject("left AIS", url);
        else if (/\/login\.aspx$/i.test(url.pathname)) reject("login page", url);
      }
      assertValid();
    },
  };
}

// Run an AIS read, and repeat it once if AIS refused the login. Closing the
// refused session drops its AIS cookies, so the second run signs in through
// ePortal from scratch. ePortal logouts and other failures are not retried.
export async function withAisRetry(label, read) {
  try {
    return await read();
  } catch (error) {
    if (!error?.aisRejected) throw error;
  }

  console.log(`[ais] ${label}: retrying once with a fresh AIS login`);
  try {
    const value = await read();
    console.log(`[ais] ${label}: recovered with a fresh AIS login`);
    return value;
  } catch (error) {
    console.warn(
      `[ais] ${label}: retry failed (${error?.code || error?.name || "error"})`,
    );
    throw error;
  }
}
