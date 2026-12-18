import crypto from "node:crypto";
import { EPORTAL_DASHBOARD, EPORTAL_HOME, EPORTAL_LOGIN } from "./eportal.js";
import { classifyEportalLoginFailure } from "./eportal-login-page.js";
import {
  STUDENT_BUTTON_SELECTOR,
  clearSavedPortalSessionCookies,
  openLoginBridgeSession,
  savePortalSessionCookies,
} from "./portal-session.js";

const DEFAULT_IDLE_TIMEOUT_MS = 3 * 60_000;

let active = null;
let startInFlight = null;
let closingPromise = null;

function hash(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function safeEqualHex(left, right) {
  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    left.length !== right.length
  ) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(left, "hex"),
    Buffer.from(right, "hex"),
  );
}

function allowedPageUrl(raw) {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      (url.hostname === "nutc.edu.tw" || url.hostname.endsWith(".nutc.edu.tw"))
    );
  } catch {
    return false;
  }
}

function pageLocation(page) {
  try {
    const url = new URL(page.url());
    return `${url.hostname}${url.pathname}`;
  } catch {
    return "unknown";
  }
}

function bridgeLog(message, page) {
  const location = page ? ` [${pageLocation(page)}]` : "";
  console.log(`[login-bridge] ${message}${location}`);
}

async function closeBrowser(browser) {
  if (!browser) return;

  let timer;
  try {
    await Promise.race([
      Promise.resolve()
        .then(() => browser.close())
        .catch(() => {}),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          try {
            browser.context?.browser?.()?.process?.()?.kill?.("SIGKILL");
          } catch {
            // Best-effort force kill on hung browser process.
          }
          resolve();
        }, 7_500);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function clearSessionTimers(session) {
  if (!session) return;
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = null;
  }
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
}

function touchSessionIdleTimer(session) {
  if (!session || session.cancelled || session.complete || session.error) return;
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  const idleMs = session.idleTimeoutMs;
  if (!Number.isFinite(idleMs) || idleMs <= 0) return;

  session.idleTimer = setTimeout(() => {
    if (active === session && !session.complete && !session.error) {
      bridgeLog("session closed due to client poll inactivity");
      void closeActive().catch(() => {});
    }
  }, idleMs);
  session.idleTimer.unref?.();
}

const OAKLOUDS_MAX_ATTEMPTS = 5;

async function navigateForBridge(page, url, label) {
  for (let attempt = 1; attempt <= OAKLOUDS_MAX_ATTEMPTS; attempt += 1) {
    bridgeLog(`${label}: request started`);

    const response = await page.goto(url, {
      waitUntil: "commit",
      timeout: 15_000,
    });

    bridgeLog(`${label}: response committed`, page);

    await page
      .waitForLoadState("domcontentloaded", { timeout: 8_000 })
      .catch(() => {
        bridgeLog(`${label}: DOMContentLoaded timed out; continuing with current DOM`, page);
      });

    await page.waitForTimeout(250);

    const status = response?.status?.() || 0;
    const text = await page
      .evaluate(() =>
        (document.body?.innerText || document.body?.textContent || "").slice(0, 2000),
      )
      .catch(() => "");
    const failure = classifyEportalLoginFailure({ status, text });

    if (failure?.retryable && attempt < OAKLOUDS_MAX_ATTEMPTS) {
      bridgeLog(
        `${label}: transient OAKlouds license error, retrying (${attempt}/${OAKLOUDS_MAX_ATTEMPTS})`,
        page,
      );
      continue;
    }

    return status;
  }

  return 0;
}

async function closeActive() {
  if (closingPromise) {
    await closingPromise;
  }
  if (!active) return;

  const session = active;
  active = null;
  session.cancelled = true;
  session.launchToken = null;
  clearSessionTimers(session);

  const teardown = (async () => {
    const browser = session.browser;
    session.browser = null;
    session.page = null;

    if (browser) {
      await closeBrowser(browser);
    }

    if (session.preparePromise && (browser || session.prepareSettled)) {
      let waitTimer;
      try {
        await Promise.race([
          session.preparePromise.catch(() => {}),
          new Promise((resolve) => {
            waitTimer = setTimeout(resolve, 6_000);
            waitTimer.unref?.();
          }),
        ]);
      } finally {
        clearTimeout(waitTimer);
      }
    }

    if (session.browser) {
      const lateBrowser = session.browser;
      session.browser = null;
      session.page = null;
      await closeBrowser(lateBrowser);
    }
  })();

  closingPromise = teardown;
  try {
    await teardown;
  } finally {
    if (closingPromise === teardown) {
      closingPromise = null;
    }
  }
}

const DASHBOARD_HOSTNAME = new URL(EPORTAL_DASHBOARD).hostname;

async function loginComplete(page) {
  const url = new URL(page.url());
  if (url.protocol !== "https:" || url.hostname !== DASHBOARD_HOSTNAME) {
    return false;
  }
  return (await page.locator(STUDENT_BUTTON_SELECTOR).count()) > 0;
}

async function waitForLoginCompletion(page, timeoutMs = 7_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await loginComplete(page)) return true;
    await page.waitForTimeout(250);
  }

  return loginComplete(page);
}

async function ensureAllowed(page) {
  if (allowedPageUrl(page.url())) return;

  const error = new Error(
    "The login flow navigated outside an allowed NUTC HTTPS origin.",
  );
  error.code = "EPORTAL_LOGIN_BRIDGE_UNSUPPORTED";
  throw error;
}

async function extractState(page) {
  await ensureAllowed(page);

  const payload = await page.evaluate(() => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity || 1) !== 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };

    const clean = (value, max = 240) =>
      String(value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const labelFor = (element) => {
      const explicit = element.labels?.[0]?.innerText;
      const aria = element.getAttribute("aria-label");
      const placeholder = element.getAttribute("placeholder");
      const title = element.getAttribute("title");

      if (explicit) return clean(explicit);
      if (aria) return clean(aria);
      if (placeholder) return clean(placeholder);
      if (title) return clean(title);

      let parent = element.parentElement;
      for (let depth = 0; parent && depth < 3; depth += 1) {
        const text = clean(parent.innerText, 120);
        if (text && text !== clean(element.innerText, 120)) return text;
        parent = parent.parentElement;
      }

      return clean(element.getAttribute("name") || element.id || element.tagName);
    };

    const interactive = [
      ...document.querySelectorAll(
        'input:not([type="hidden"]), textarea, select, button, a[role="button"]',
      ),
    ]
      .filter(visible)
      .filter((element) => {
        if (element.tagName.toLowerCase() !== "input") return true;
        const type = String(element.getAttribute("type") || "text").toLowerCase();
        return !["file", "image", "reset", "range", "color"].includes(type);
      });

    document
      .querySelectorAll("[data-nutc-login-bridge-key]")
      .forEach((element) => element.removeAttribute("data-nutc-login-bridge-key"));

    const controls = interactive.slice(0, 40).map((element, index) => {
      const key = `control-${index}`;
      element.setAttribute("data-nutc-login-bridge-key", key);

      const tag = element.tagName.toLowerCase();
      const type =
        tag === "input"
          ? String(element.getAttribute("type") || "text").toLowerCase()
          : tag;

      const base = {
        key,
        tag,
        type,
        label: labelFor(element),
        name: clean(element.getAttribute("name"), 120),
        placeholder: clean(element.getAttribute("placeholder"), 160),
        autocomplete: clean(element.getAttribute("autocomplete"), 80),
        inputMode: clean(element.getAttribute("inputmode"), 40),
        required: Boolean(element.required),
        disabled: Boolean(element.disabled),
      };

      if (tag === "select") {
        return {
          ...base,
          value: element.value,
          options: [...element.options].slice(0, 100).map((option) => ({
            value: option.value,
            label: clean(option.textContent, 160),
            selected: option.selected,
          })),
        };
      }

      if (type === "checkbox" || type === "radio") {
        return {
          ...base,
          checked: Boolean(element.checked),
          value: element.value || "on",
        };
      }

      if (
        tag === "button" ||
        type === "submit" ||
        type === "button" ||
        tag === "a"
      ) {
        return {
          ...base,
          text: clean(element.innerText || element.value || element.textContent, 180),
        };
      }

      return {
        ...base,
        value: type === "password" ? "" : clean(element.value, 500),
      };
    });

    const images = [...document.querySelectorAll("img")]
      .filter(visible)
      .filter((image) => {
        const rect = image.getBoundingClientRect();
        const hint = [
          image.alt,
          image.title,
          image.getAttribute("aria-label"),
          image.currentSrc,
          image.src,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        const challengeHint =
          /captcha|verification|verify|security|驗證|驗證碼/.test(hint);
        const compactFormImage =
          Boolean(image.closest("form")) &&
          rect.width >= 60 &&
          rect.height >= 24 &&
          rect.width <= 360 &&
          rect.height <= 140;

        return challengeHint || compactFormImage;
      })
      .slice(0, 2)
      .map((image, index) => {
        const key = `image-${index}`;
        image.setAttribute("data-nutc-login-bridge-image", key);
        const rect = image.getBoundingClientRect();

        return {
          key,
          alt: clean(image.alt || image.getAttribute("aria-label") || "", 160),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      });

    const messages = [
      ...document.querySelectorAll(
        "h1, h2, h3, [role='alert'], .alert, .error, .message, .notice, .text-danger",
      ),
    ]
      .filter(visible)
      .map((element) => clean(element.innerText, 300))
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index)
      .slice(0, 12);

    return {
      title: clean(document.title, 180),
      controls,
      images,
      messages,
    };
  });

  const url = new URL(page.url());

  return {
    ...payload,
    path: url.pathname,
    hostname: url.hostname,
  };
}

function authorize(token) {
  if (!active || !token) return false;
  return safeEqualHex(hash(token), active.tokenHash);
}

async function buildState(session = active) {
  if (!session || session.cancelled) {
    return { active: false, complete: false };
  }

  if (session.complete) {
    return {
      active: false,
      complete: true,
      phase: "complete",
      expiresAt: session.expiresAt,
    };
  }

  if (session.error) {
    const error = new Error(session.error.message);
    error.code = session.error.code || "EPORTAL_LOGIN_BRIDGE_START_FAILED";
    throw error;
  }

  if (session.phase !== "ready" || !session.page) {
    return {
      active: true,
      complete: false,
      phase: session.phase,
      expiresAt: session.expiresAt,
    };
  }

  const page = session.page;
  if (await loginComplete(page)) {
    if (session.complete || session.cancelled) {
      return {
        active: false,
        complete: session.complete,
        phase: session.complete ? "complete" : "closed",
        expiresAt: session.expiresAt,
      };
    }
    session.complete = true;
    session.phase = "complete";
    session.launchToken = null;
    clearSessionTimers(session);
    if (session === active && active.browser?.context) {
      await savePortalSessionCookies(active.browser.context).catch(() => {});
    } else if (session.browser?.context) {
      await savePortalSessionCookies(session.browser.context).catch(() => {});
    }
    const browser = session.browser;
    session.browser = null;
    session.page = null;
    await closeBrowser(browser);
    bridgeLog("login completed; persistent profile saved");

    return {
      active: false,
      complete: true,
      phase: "complete",
      expiresAt: session.expiresAt,
    };
  }

  const pageState = await extractState(page);
  const signature = [
    pageState.hostname,
    pageState.path,
    pageState.controls.length,
    pageState.images.length,
  ].join(":");

  if (session.lastSnapshotSignature !== signature) {
    session.lastSnapshotSignature = signature;
    bridgeLog(
      `snapshot ready: ${pageState.controls.length} control(s), ${pageState.images.length} image(s)`,
      page,
    );
  }

  return {
    active: true,
    complete: false,
    phase: "ready",
    expiresAt: session.expiresAt,
    page: pageState,
  };
}

async function pageHasLoginControls(page) {
  return (
    (await page
      .locator('input[type="password"], input[placeholder*="密碼"]')
      .count()) > 0
  );
}

async function assertUpstreamLoginAvailable(page, status = 0) {
  // Inspect only a short text sample, never page HTML or input values.
  // A license error may arrive with HTTP 200, so status alone is insufficient.
  const text = await page.evaluate(() =>
    (document.body?.innerText || document.body?.textContent || "").slice(0, 2000),
  ).catch(() => "");
  const failure = classifyEportalLoginFailure({ status, text });
  if (!failure) return;

  const error = new Error(failure.message);
  error.code = failure.code;
  throw error;
}

async function openCleanLoginPage(session, reason) {
  const { page, browser } = session;
  session.phase = "opening-login";

  bridgeLog(`opening clean ePortal login: ${reason}`, page);

  const current = new URL(page.url());
  if (current.pathname === "/sess_exceed.php") {
    bridgeLog("clearing stale ePortal cookies after sess_exceed", page);
    await browser.context.clearCookies({
      domain: /(^|\.)(?:eportal|ais)\.nutc\.edu\.tw$/,
    });
    await browser.context.clearCookies({
      domain: /^\.?nutc\.edu\.tw$/,
      name: "PUBLIC_APP_USER_SSO_TOKEN",
    });
    await clearSavedPortalSessionCookies().catch(() => {});
  }

  const responseStatus = await navigateForBridge(page, EPORTAL_LOGIN, "opening ePortal login");

  if (!(await pageHasLoginControls(page))) {
    await assertUpstreamLoginAvailable(page, responseStatus);
  }

  await page
    .locator(
      'input[type="password"], input[placeholder*="密碼"], button, input[type="submit"]',
    )
    .first()
    .waitFor({ state: "visible", timeout: 5_000 })
    .catch(() => {
      bridgeLog("login controls did not become visible within 5s; extracting current DOM", page);
    });

  if (!(await pageHasLoginControls(page))) {
    await assertUpstreamLoginAvailable(page, responseStatus);
  }
}

async function initializeLoginBridge(session) {
  const { page } = session;

  try {
    if (session.forceLogin) {
      session.phase = "opening-login";
      // Explicit user action: invalidate only the saved ePortal cookies.
      // Never erase credentials simply because a background check failed.
      await session.browser.context.clearCookies({
        domain: /(^|\.)(?:eportal|ais)\.nutc\.edu\.tw$/,
      });
      await session.browser.context.clearCookies({
        domain: /^\.?nutc\.edu\.tw$/,
        name: "PUBLIC_APP_USER_SSO_TOKEN",
      });
      await clearSavedPortalSessionCookies().catch(() => {});
      await openCleanLoginPage(session, "user requested fresh login");
    } else {
      session.phase = "checking-session";
      await navigateForBridge(
        page,
        EPORTAL_DASHBOARD,
        "checking saved ePortal session",
      );
    }

    if (!session.forceLogin && await loginComplete(page)) {
      session.complete = true;
      session.phase = "complete";
      session.launchToken = null;
      clearSessionTimers(session);
      await savePortalSessionCookies(session.browser.context).catch(() => {});
      const browser = session.browser;
      session.browser = null;
      session.page = null;
      await closeBrowser(browser);
      bridgeLog("saved ePortal session is already valid", page);
      return;
    }

    const current = new URL(page.url());

    if (current.pathname === "/sess_exceed.php") {
      await openCleanLoginPage(session, "session exceeded page detected");
    } else if (!(await pageHasLoginControls(page))) {
      if (allowedPageUrl(page.url())) await assertUpstreamLoginAvailable(page);
      if (!allowedPageUrl(page.url())) {
        session.phase = "opening-login";
        await navigateForBridge(page, EPORTAL_HOME, "opening ePortal home");
      }

      if (!(await pageHasLoginControls(page))) {
        await openCleanLoginPage(
          session,
          `no usable login controls on ${pageLocation(page)}`,
        );
      }
    }

    await ensureAllowed(page);

    if (!(await pageHasLoginControls(page))) {
      await assertUpstreamLoginAvailable(page);
      const error = new Error(
        `ePortal login controls were not found on ${pageLocation(page)}.`,
      );
      error.code = "EPORTAL_LOGIN_BRIDGE_UNSUPPORTED";
      throw error;
    }

    if (session.cancelled || active !== session) {
      const browser = session.browser;
      session.browser = null;
      session.page = null;
      await closeBrowser(browser);
      return;
    }

    session.phase = "ready";
    bridgeLog("login form bridge is ready", page);
  } catch (error) {
    if (session.cancelled || active !== session) {
      const browser = session.browser;
      session.browser = null;
      session.page = null;
      await closeBrowser(browser);
      return;
    }

    session.launchToken = null;
    clearSessionTimers(session);
    session.error = {
      message: error?.message || String(error),
      code: error?.code || "EPORTAL_LOGIN_BRIDGE_START_FAILED",
    };
    session.phase = "error";
    bridgeLog(`startup failed: ${session.error.message}`, page);

    const browser = session.browser;
    session.browser = null;
    session.page = null;
    await closeBrowser(browser);
  }
}

async function prepareLoginBridge(session) {
  let browser;
  try {
    bridgeLog("acquiring persistent profile and launching headless Chromium");
    browser = await openLoginBridgeSession({ timeoutMs: 5_000 });

    // The user may have cancelled or replaced the login while waiting for
    // Chromium. Never let a delayed startup revive an expired bridge.
    if (session.cancelled || active !== session || !session.launchToken) {
      await closeBrowser(browser);
      return;
    }

    session.browser = browser;
    session.page = browser.page;
    bridgeLog("headless Chromium launched", browser.page);
    await initializeLoginBridge(session);
  } catch (error) {
    if (session.cancelled || active !== session) {
      await closeBrowser(browser);
      return;
    }

    session.launchToken = null;
    clearSessionTimers(session);
    session.error = {
      message: error?.code === "EPORTAL_PROFILE_BUSY"
        ? "Server ePortal is busy. Please wait for the current operation to finish, then try again."
        : error?.message || String(error),
      code: error?.code || "EPORTAL_LOGIN_BRIDGE_START_FAILED",
    };
    session.phase = "error";
    bridgeLog("startup failed: " + session.error.message, session.page);
    await closeBrowser(browser);
    session.browser = null;
    session.page = null;
  } finally {
    session.prepareSettled = true;
  }
}

async function createLoginBridge({
  ttlMinutes = 15,
  force = false,
  attach = true,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
} = {}) {
  bridgeLog("start requested");

  if (
    attach !== false &&
    active &&
    !active.complete &&
    !active.error &&
    Date.parse(active.expiresAt) > Date.now() &&
    active.launchToken &&
    (!force || active.forceLogin || active.phase === "ready")
  ) {
    touchSessionIdleTimer(active);
    bridgeLog(`attaching to active login bridge session (${active.phase})`);
    return {
      active: true,
      complete: false,
      attached: true,
      phase: active.phase,
      expiresAt: active.expiresAt,
      launchPath: `/server-login/#token=${encodeURIComponent(active.launchToken)}`,
    };
  }

  await closeActive();

  // Issue the token before Chromium launches so a slow/locked profile never
  // leaves the login page waiting indefinitely for the initial HTTP response.
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    Date.now() + Math.max(5, Number(ttlMinutes) || 15) * 60_000,
  );
  const resolvedIdleMs =
    idleTimeoutMs === null
      ? 0
      : Number.isFinite(Number(idleTimeoutMs))
        ? Number(idleTimeoutMs)
        : DEFAULT_IDLE_TIMEOUT_MS;

  const session = {
    browser: null,
    page: null,
    launchToken: token,
    tokenHash: hash(token),
    expiresAt: expiresAt.toISOString(),
    timer: null,
    idleTimer: null,
    idleTimeoutMs: resolvedIdleMs,
    preparePromise: null,
    prepareSettled: false,
    cancelled: false,
    phase: "waiting-profile",
    complete: false,
    forceLogin: force === true,
    error: null,
    lastSnapshotSignature: null,
    stateRequestLogged: false,
  };

  active = session;

  session.timer = setTimeout(() => {
    if (active !== session) return;
    bridgeLog("session expired");
    void closeActive().catch(() => {});
  }, Math.max(0, expiresAt.getTime() - Date.now()));
  session.timer.unref?.();

  touchSessionIdleTimer(session);

  session.preparePromise = prepareLoginBridge(session).catch(() => {});
  void session.preparePromise;

  return {
    active: true,
    complete: false,
    attached: false,
    phase: "waiting-profile",
    expiresAt: session.expiresAt,
    launchPath: `/server-login/#token=${encodeURIComponent(token)}`,
  };
}

export async function startLoginBridge(options = {}) {
  const wantsAttach = options?.attach !== false;
  const wantsForce = options?.force === true;

  if (startInFlight) {
    if (wantsAttach && (!wantsForce || startInFlight.force)) {
      bridgeLog("joining in-flight start request");
      return startInFlight.promise;
    }
    await startInFlight.promise.catch(() => {});
  }

  const promise = createLoginBridge(options);
  const entry = { attach: wantsAttach, force: wantsForce, promise };
  startInFlight = entry;

  try {
    return await promise;
  } finally {
    if (startInFlight === entry) {
      startInFlight = null;
    }
  }
}

export async function getLoginBridgeState(token) {
  if (!authorize(token)) {
    const error = new Error("Invalid or expired login bridge token.");
    error.code = "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED";
    throw error;
  }

  const session = active;
  touchSessionIdleTimer(session);

  if (!session.stateRequestLogged) {
    session.stateRequestLogged = true;
    bridgeLog("client state polling connected");
  }

  return buildState(session);
}

export async function applyLoginBridgeAction(token, action = {}) {
  if (!authorize(token)) {
    const error = new Error("Invalid or expired login bridge token.");
    error.code = "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED";
    throw error;
  }

  const session = active;
  touchSessionIdleTimer(session);

  if (session.phase !== "ready" || !session.page) {
    return buildState(session);
  }

  const page = session.page;
  const fields = action?.fields && typeof action.fields === "object"
    ? action.fields
    : {};

  for (const [key, value] of Object.entries(fields)) {
    if (!/^control-\d+$/.test(key)) continue;

    const locator = page.locator(
      `[data-nutc-login-bridge-key="${key}"]`,
    );

    if ((await locator.count()) !== 1) continue;

    const { tag, type } = await locator.evaluate((element) => ({
      tag: element.tagName.toLowerCase(),
      type: String(element.getAttribute("type") || "").toLowerCase(),
    }));

    if (tag === "select") {
      await locator.selectOption(String(value ?? ""));
      continue;
    }

    if (type === "checkbox" || type === "radio") {
      await locator.setChecked(Boolean(value));
      continue;
    }

    if (tag === "input" || tag === "textarea") {
      await locator.fill(String(value ?? "").slice(0, 4096));
    }
  }

  let loginSubmit = false;

  if (typeof action.activate === "string" && /^control-\d+$/.test(action.activate)) {
    const locator = page.locator(
      `[data-nutc-login-bridge-key="${action.activate}"]`,
    );

    if ((await locator.count()) === 1) {
      const metadata = await locator.evaluate((element) => ({
        tag: element.tagName.toLowerCase(),
        type: String(element.getAttribute("type") || "").toLowerCase(),
        text: String(
          element.innerText ||
          element.value ||
          element.textContent ||
          "",
        ).trim().slice(0, 80),
      }));

      loginSubmit =
        metadata.type === "submit" ||
        /登入|login|sign\s*in/i.test(metadata.text);

      bridgeLog(
        loginSubmit ? "login submit activated" : "form action activated",
        page,
      );

      await locator.click({ timeout: 8_000 });

      await page
        .waitForLoadState("domcontentloaded", { timeout: 5_000 })
        .catch(() => {});
    }
  } else if (action.pressEnter === true) {
    loginSubmit = true;
    bridgeLog("login form submitted with Enter", page);
    await page.keyboard.press("Enter");
  }

  if (loginSubmit) {
    const complete = await waitForLoginCompletion(page);

    if (complete) {
      bridgeLog("login completion detected after submit", page);
    } else {
      bridgeLog(
        "login submit settled without authenticated marker; returning current form",
        page,
      );
    }
  } else {
    await page.waitForTimeout(450);
  }

  if (session.cancelled || active !== session) {
    return { active: false, complete: Boolean(session.complete) };
  }

  await ensureAllowed(page);

  return buildState(session);
}

export async function getLoginBridgeImage(token, key) {
  if (!authorize(token)) {
    const error = new Error("Invalid or expired login bridge token.");
    error.code = "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED";
    throw error;
  }

  const session = active;
  touchSessionIdleTimer(session);

  if (!/^image-\d+$/.test(String(key || ""))) {
    const error = new Error("Unknown login bridge image.");
    error.code = "EPORTAL_LOGIN_BRIDGE_NOT_FOUND";
    throw error;
  }

  if (session.phase !== "ready" || !session.page) {
    const error = new Error("Login bridge image is no longer available.");
    error.code = "EPORTAL_LOGIN_BRIDGE_NOT_FOUND";
    throw error;
  }

  const locator = session.page.locator(
    `[data-nutc-login-bridge-image="${key}"]`,
  );

  if ((await locator.count()) !== 1) {
    const error = new Error("Login bridge image is no longer available.");
    error.code = "EPORTAL_LOGIN_BRIDGE_NOT_FOUND";
    throw error;
  }

  return locator.screenshot({
    type: "png",
    animations: "disabled",
  });
}

export async function stopLoginBridge(token) {
  if (!authorize(token)) {
    const error = new Error("Invalid or expired login bridge token.");
    error.code = "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED";
    throw error;
  }

  await closeActive();
  return { ok: true };
}

export async function shutdownLoginBridge() {
  await closeActive();
}

export function getLoginBridgeSummary() {
  return {
    active: Boolean(active && !active.cancelled && !active.complete && !active.error),
    complete: Boolean(active?.complete),
    phase: active?.phase || "idle",
    expiresAt: active?.expiresAt || null,
  };
}
