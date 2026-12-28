import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

export const EPORTAL_SESSION_COOKIES_FILE = path.join(
  ROOT,
  "data",
  "eportal-session-cookies.json",
);

const PORTAL_SESSION_DOMAIN_PATTERN = /(^|\.)(?:nutc\.edu\.tw|oaklouds\.com)$/i;
const EPHEMERAL_LOGIN_COOKIE_NAMES = new Set([
  "oaksloginWebCsrfSid",
  "loginbulletinWebCsrfSid",
]);
const ALLOWED_SAME_SITE = new Set(["Strict", "Lax", "None"]);

function sessionCookieKey(cookie) {
  const pathValue =
    typeof cookie.path === "string" && cookie.path ? cookie.path : "/";
  return `${cookie.domain}|${pathValue}|${cookie.name}`;
}

/**
 * Filter Playwright cookies down to non-persistent ePortal/AIS/OAKlouds
 * session cookies (e.g. OAKS_SESS1, ASP.NET_SessionId) that Chromium drops
 * whenever a persistent browser context closes.
 */
export function extractPersistableSessionCookies(cookies) {
  if (!Array.isArray(cookies)) return [];
  const byKey = new Map();

  for (const cookie of cookies) {
    const name = typeof cookie?.name === "string" ? cookie.name : "";
    const value = typeof cookie?.value === "string" ? cookie.value : "";
    const domain = typeof cookie?.domain === "string" ? cookie.domain : "";
    if (!name || !value || !PORTAL_SESSION_DOMAIN_PATTERN.test(domain)) {
      continue;
    }
    if (EPHEMERAL_LOGIN_COOKIE_NAMES.has(name)) {
      continue;
    }
    // Persistent cookies (expires > 0) are already stored by Chromium's profile.
    if (Number.isFinite(cookie?.expires) && cookie.expires > 0) {
      continue;
    }

    const pathValue =
      typeof cookie?.path === "string" && cookie.path ? cookie.path : "/";
    const sameSite = ALLOWED_SAME_SITE.has(cookie?.sameSite)
      ? cookie.sameSite
      : "Lax";

    const normalized = {
      name,
      value,
      domain,
      path: pathValue,
      expires: -1,
      httpOnly: Boolean(cookie?.httpOnly),
      secure: Boolean(cookie?.secure),
      sameSite,
    };
    byKey.set(sessionCookieKey(normalized), normalized);
  }

  return [...byKey.values()];
}

const lastSavedSignatures = new Map();

const AIS_DOMAIN_PATTERN = /(^|\.)ais\.nutc\.edu\.tw$/i;

// When each saved cookie value was first seen, so an AIS rejection can be
// logged with the age of the cookie it refused. Keyed by file, then cookie.
const firstSeenByFile = new Map();

function trackFirstSeen(filePath, cookies, savedTimes = null) {
  const previous = firstSeenByFile.get(filePath);
  const next = new Map();
  for (const cookie of cookies) {
    const key = sessionCookieKey(cookie);
    const known = previous?.get(key);
    const savedAt = Date.parse(savedTimes?.[key] || "");
    next.set(key, {
      value: cookie.value,
      at:
        known?.value === cookie.value
          ? known.at
          : Number.isFinite(savedAt)
            ? savedAt
            : Date.now(),
    });
  }
  firstSeenByFile.set(filePath, next);
  return Object.fromEntries(
    [...next].map(([key, entry]) => [key, new Date(entry.at).toISOString()]),
  );
}

/** Name and age of each saved AIS cookie in a context. Never its value. */
export async function describeAisCookies(
  context,
  { filePath = EPORTAL_SESSION_COOKIES_FILE } = {},
) {
  if (typeof context?.cookies !== "function") return "unknown";
  const seen = firstSeenByFile.get(filePath);
  const labels = (await context.cookies())
    .filter((cookie) => AIS_DOMAIN_PATTERN.test(cookie?.domain || ""))
    .map((cookie) => {
      const known = seen?.get(sessionCookieKey(cookie));
      if (known?.value !== cookie.value) return `${cookie.name} (age unknown)`;
      const minutes = Math.max(0, Math.round((Date.now() - known.at) / 60_000));
      return `${cookie.name} (${minutes} min old)`;
    });
  return labels.join(", ") || "none";
}

function sessionCookiesSignature(cookies) {
  return JSON.stringify(cookies);
}

/**
 * Persist current NUTC/OAKlouds session cookies from a Playwright context to
 * an owner-only JSON file so the next headless launch restores the session.
 */
export async function savePortalSessionCookies(
  context,
  { filePath = EPORTAL_SESSION_COOKIES_FILE } = {},
) {
  if (typeof context?.cookies !== "function") return 0;

  const cookies = extractPersistableSessionCookies(await context.cookies());
  if (!cookies.length) return 0;

  const signature = sessionCookiesSignature(cookies);
  if (lastSavedSignatures.get(filePath) === signature) return cookies.length;

  await writeSessionCookies(filePath, cookies);
  return cookies.length;
}

async function writeSessionCookies(filePath, cookies) {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify({
    savedAt: new Date().toISOString(),
    firstSeen: trackFirstSeen(filePath, cookies),
    cookies,
  });

  await fs.writeFile(tempPath, payload, { mode: 0o600 });
  try {
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

  lastSavedSignatures.set(filePath, sessionCookiesSignature(cookies));
}

/**
 * Forget AIS cookies that AIS has refused, in the browser and on disk, so the
 * next AIS visit starts a new login. ePortal and OAKlouds cookies are kept.
 */
export async function discardAisSessionCookies(
  context,
  { filePath = EPORTAL_SESSION_COOKIES_FILE } = {},
) {
  // The page may already have closed itself; the saved copy still matters.
  await context?.clearCookies?.({ domain: AIS_DOMAIN_PATTERN }).catch(() => {});

  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return 0;
    throw error;
  }

  const saved = extractPersistableSessionCookies(parsed?.cookies);
  const kept = saved.filter((cookie) => !AIS_DOMAIN_PATTERN.test(cookie.domain));
  if (kept.length === saved.length) return 0;
  await writeSessionCookies(filePath, kept);
  return saved.length - kept.length;
}

/**
 * Re-inject previously saved session cookies into a newly opened Playwright
 * context without overwriting any fresher cookies already loaded from disk.
 */
export async function restorePortalSessionCookies(
  context,
  { filePath = EPORTAL_SESSION_COOKIES_FILE } = {},
) {
  if (typeof context?.addCookies !== "function") return 0;

  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return 0;
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 0;
  }

  const savedCookies = extractPersistableSessionCookies(parsed?.cookies);
  if (!savedCookies.length) return 0;
  lastSavedSignatures.set(filePath, sessionCookiesSignature(savedCookies));
  trackFirstSeen(filePath, savedCookies, parsed?.firstSeen);

  const existingKeys = new Set();
  if (typeof context.cookies === "function") {
    const existing = await context.cookies();
    if (Array.isArray(existing)) {
      for (const cookie of existing) {
        if (cookie?.name && cookie?.domain) {
          existingKeys.add(sessionCookieKey(cookie));
        }
      }
    }
  }

  const toRestore = savedCookies.filter(
    (cookie) => !existingKeys.has(sessionCookieKey(cookie)),
  );
  if (!toRestore.length) return 0;

  await context.addCookies(toRestore);
  return toRestore.length;
}

/**
 * Remove any persisted session cookies (on explicit logout or forced re-login).
 */
export async function clearSavedPortalSessionCookies({
  filePath = EPORTAL_SESSION_COOKIES_FILE,
} = {}) {
  lastSavedSignatures.delete(filePath);
  firstSeenByFile.delete(filePath);
  await fs.rm(filePath, { force: true });
}
