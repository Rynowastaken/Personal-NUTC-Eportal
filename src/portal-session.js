import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { watchAisLoginExpiry } from "./ais-auth.js";
import { classifyEportalLoginFailure } from "./eportal-login-page.js";
import {
  EPORTAL_DASHBOARD,
  EPORTAL_HOME,
  moduleById,
  moduleUrl,
  syncDiscoveredModules,
} from "./eportal.js";
import {
  clearSavedPortalSessionCookies,
  describeAisCookies,
  discardAisSessionCookies,
  restorePortalSessionCookies,
  savePortalSessionCookies,
} from "./portal-session-cookies.js";

export { clearSavedPortalSessionCookies, savePortalSessionCookies };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

export const EPORTAL_PROFILE_DIR = path.join(ROOT, ".eportal-profile");
export const EPORTAL_PROFILE_LOCK_FILE = path.join(ROOT, "data", "eportal-profile.lock");
export const STUDENT_BUTTON_SELECTOR = 'button[onclick*="NUTC_6401"]';
const EPORTAL_OAKLOUDS_MAX_ATTEMPTS = 5;

let profileQueue = Promise.resolve();
let activeProfileLock = null;
const activeContexts = new Set();
const activeProfileReleases = new Set();
let keepaliveTimer = null;
let keepaliveInitialTimer = null;
let keepaliveRetryTimer = null;

export function getProfileLockState() {
  if (!activeProfileLock) {
    return {
      locked: false,
      owner: null,
      acquiredAt: null,
      token: null,
    };
  }
  return {
    locked: true,
    owner: activeProfileLock.owner,
    acquiredAt: activeProfileLock.acquiredAt,
    token: activeProfileLock.token,
  };
}

async function readBootId(fsApi = fs, platform = process.platform) {
  if (platform !== "linux") return null;
  try {
    const raw = await fsApi.readFile("/proc/sys/kernel/random/boot_id", "utf8");
    const trimmed = String(raw || "").trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

async function readProcStat(pid, fsApi = fs, platform = process.platform) {
  if (platform !== "linux") return null;
  try {
    const raw = await fsApi.readFile(`/proc/${pid}/stat`, "utf8");
    const rparen = String(raw).lastIndexOf(")");
    if (rparen < 0) return null;
    const fields = String(raw)
      .slice(rparen + 2)
      .trim()
      .split(/\s+/);
    // Field 3 (state) is index 0; field 22 (starttime) is index 19.
    return {
      state: fields[0] || null,
      startTime: fields[19] || null,
    };
  } catch {
    return null;
  }
}

async function readProcCmdline(pid, fsApi = fs, platform = process.platform) {
  if (platform !== "linux") return null;
  try {
    const raw = await fsApi.readFile(`/proc/${pid}/cmdline`, "utf8");
    const text = String(raw || "")
      .replace(/\0+/g, " ")
      .trim();
    return text || null;
  } catch {
    return null;
  }
}

export async function isLockOwnerAlive(state, deps = {}) {
  const fsApi = deps.fs || fs;
  const platform = deps.platform || process.platform;
  const hostname = deps.hostname ?? os.hostname();
  const kill = deps.kill || ((pid, signal) => process.kill(pid, signal));
  const readBootIdFn =
    deps.readBootId || (() => readBootId(fsApi, platform));
  const readProcStatFn =
    deps.readProcStat || ((pid) => readProcStat(pid, fsApi, platform));
  const readProcCmdlineFn =
    deps.readProcCmdline || ((pid) => readProcCmdline(pid, fsApi, platform));

  if (!state || typeof state !== "object") return false;

  const pid = Number(state.pid);
  if (!Number.isInteger(pid) || pid <= 0) return false;

  // Different host cannot be verified safely; treat as alive/unknown so we never delete it.
  if (
    typeof state.hostname === "string" &&
    state.hostname &&
    state.hostname !== hostname
  ) {
    return true;
  }

  // Different Linux boot_id (both non-empty) confirms a VM/host reboot -> stale.
  if (typeof state.bootId === "string" && state.bootId) {
    const currentBootId = await readBootIdFn();
    if (currentBootId && currentBootId !== state.bootId) {
      return false;
    }
  }

  try {
    kill(pid, 0);
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    // EPERM (another user owns PID) or unknown error: assume alive and never delete.
    return true;
  }

  if (platform === "linux") {
    const stat = await readProcStatFn(pid);
    if (stat) {
      if (stat.state === "Z") return false;
      if (
        state.procStartTime != null &&
        String(state.procStartTime) !== "" &&
        stat.startTime &&
        String(stat.startTime) !== String(state.procStartTime)
      ) {
        return false;
      }
    }

    const cmdline = await readProcCmdlineFn(pid);
    if (cmdline) {
      const lower = cmdline.toLowerCase();
      if (!/(?:^|[\s/\\])node(?:js)?(?:\.exe)?(?:\s|$)/.test(lower)) {
        return false;
      }
    }
  }

  return true;
}

export async function cleanupStaleChromiumSingletonLocks(
  profileDir = EPORTAL_PROFILE_DIR,
  deps = {},
) {
  const fsApi = deps.fs || fs;
  const platform = deps.platform || process.platform;
  const hostname = deps.hostname ?? os.hostname();
  const kill = deps.kill || ((pid, signal) => process.kill(pid, signal));
  const readProcStatFn =
    deps.readProcStat || ((pid) => readProcStat(pid, fsApi, platform));
  const readProcCmdlineFn =
    deps.readProcCmdline || ((pid) => readProcCmdline(pid, fsApi, platform));

  const lockPath = path.join(profileDir, "SingletonLock");
  let linkTarget;
  try {
    linkTarget = await fsApi.readlink(lockPath);
  } catch {
    return { cleaned: false, reason: "absent" };
  }

  const lastDash = String(linkTarget).lastIndexOf("-");
  if (lastDash <= 0) {
    return { cleaned: false, reason: "unrecognized-target" };
  }

  const lockHost = linkTarget.slice(0, lastDash);
  const pid = Number(linkTarget.slice(lastDash + 1));
  if (!Number.isInteger(pid) || pid <= 0) {
    return { cleaned: false, reason: "invalid-pid" };
  }

  if (lockHost !== hostname) {
    return { cleaned: false, reason: "different-hostname" };
  }

  let stale = false;
  let reason = "alive";

  try {
    kill(pid, 0);
  } catch (error) {
    if (error?.code === "ESRCH") {
      stale = true;
      reason = "process-not-found";
    } else if (error?.code === "EPERM") {
      return { cleaned: false, reason: "eperm" };
    } else {
      return { cleaned: false, reason: "kill-error" };
    }
  }

  if (!stale && platform === "linux") {
    const stat = await readProcStatFn(pid);
    if (stat?.state === "Z") {
      stale = true;
      reason = "zombie";
    } else {
      const cmdline = await readProcCmdlineFn(pid);
      if (cmdline && !/chrom|headless_shell/i.test(cmdline)) {
        stale = true;
        reason = "pid-reused-non-chromium";
      }
    }
  }

  if (!stale) {
    return { cleaned: false, reason: "alive" };
  }

  try {
    const currentTarget = await fsApi.readlink(lockPath);
    if (currentTarget !== linkTarget) {
      return { cleaned: false, reason: "changed" };
    }
  } catch {
    return { cleaned: false, reason: "absent" };
  }

  for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    await fsApi.unlink(path.join(profileDir, name)).catch(() => {});
  }
  console.log(
    `[portal-session] cleaned stale Chromium singleton locks (${reason}, pid=${pid})`,
  );
  return { cleaned: true, reason, pid };
}

function profileBusyError(owner = activeProfileLock?.owner || null) {
  const resolvedOwner = owner || activeProfileLock?.owner || null;
  const error = new Error(
    "The persistent ePortal browser profile is currently in use.",
  );
  error.code = "EPORTAL_PROFILE_BUSY";
  error.owner = resolvedOwner;
  error.busyReason =
    resolvedOwner === "login-bridge" ? "login-bridge" : "operation";
  return error;
}

let cachedSelfBootIdPromise = null;
let cachedSelfProcStartTimePromise = null;

export async function acquireProfileFileLock({
  timeoutMs = 120_000,
  owner = "unknown",
  token = crypto.randomBytes(16).toString("hex"),
  acquiredAt = new Date().toISOString(),
  lockFile = EPORTAL_PROFILE_LOCK_FILE,
  deps = {},
} = {}) {
  const fsApi = deps.fs || fs;
  const platform = deps.platform || process.platform;
  const hostname = deps.hostname ?? os.hostname();

  await fsApi.mkdir(path.dirname(lockFile), {
    recursive: true,
    mode: 0o700,
  });

  const isDefaultProcEnv =
    fsApi === fs && platform === process.platform;
  const bootId = deps.readBootId
    ? await deps.readBootId()
    : isDefaultProcEnv
      ? await (cachedSelfBootIdPromise ??= readBootId(fsApi, platform))
      : await readBootId(fsApi, platform);
  const procStartTime = deps.readProcStat
    ? (await deps.readProcStat(process.pid))?.startTime || null
    : isDefaultProcEnv
      ? await (cachedSelfProcStartTimePromise ??= readProcStat(
          process.pid,
          fsApi,
          platform,
        ).then((stat) => stat?.startTime || null))
      : (await readProcStat(process.pid, fsApi, platform))?.startTime || null;
  const payload = JSON.stringify({
    token,
    pid: process.pid,
    hostname,
    bootId,
    procStartTime,
    owner,
    acquiredAt,
  });

  const tmpFile = `${lockFile}.${process.pid}.${token}.tmp`;
  const deadline = Date.now() + timeoutMs;

  try {
    const tmpHandle = await fsApi.open(tmpFile, "wx", 0o600);
    try {
      await tmpHandle.writeFile(payload, "utf8");
    } finally {
      await tmpHandle.close();
    }

    while (true) {
      let linked = false;
      try {
        await fsApi.link(tmpFile, lockFile);
        linked = true;
      } catch (error) {
        if (
          error?.code === "EXDEV" ||
          error?.code === "EPERM" ||
          error?.code === "ENOTSUP" ||
          error?.code === "EOPNOTSUPP"
        ) {
          try {
            const handle = await fsApi.open(lockFile, "wx", 0o600);
            let wrote = false;
            try {
              await handle.writeFile(payload, "utf8");
              wrote = true;
            } finally {
              await handle.close();
              if (!wrote) {
                await fsApi.unlink(lockFile).catch(() => {});
              }
            }
            linked = true;
          } catch (wxError) {
            if (wxError?.code !== "EEXIST") throw wxError;
          }
        } else if (error?.code !== "EEXIST") {
          throw error;
        }
      }

      if (linked) {
        let released = false;
        return async () => {
          if (released) return;
          released = true;

          try {
            const raw = await fsApi.readFile(lockFile, "utf8");
            const state = JSON.parse(raw);
            if (state?.token !== token) return;
          } catch {
            // Never unlink on ENOENT, read error, or JSON parse error.
            return;
          }

          await fsApi.unlink(lockFile).catch(() => {});
        };
      }

      // EEXIST: inspect current holder safely without risking deletion of a live owner.
      let holderOwner = null;
      let stale = false;
      let rawBefore = null;
      let stateBefore = null;

      try {
        rawBefore = await fsApi.readFile(lockFile, "utf8");
        stateBefore = JSON.parse(rawBefore);
        holderOwner =
          typeof stateBefore?.owner === "string" ? stateBefore.owner : null;
        stale = !(await isLockOwnerAlive(stateBefore, deps));
      } catch (readError) {
        if (readError?.code === "ENOENT") {
          continue;
        }
        // Only treat unreadable/corrupt JSON as stale if the file is older than 5s
        // so we never clobber a concurrent legacy writer.
        try {
          const st = await fsApi.stat(lockFile);
          if (Date.now() - st.mtimeMs > 5_000) {
            stale = true;
          }
        } catch {
          continue;
        }
      }

      if (stale) {
        // Re-verify lock content/token right before unlinking so we never unlink a new holder.
        let stillMatches = false;
        try {
          const rawCheck = await fsApi.readFile(lockFile, "utf8");
          if (rawBefore === null) {
            stillMatches = rawCheck === "";
          } else if (stateBefore?.token) {
            const stateCheck = JSON.parse(rawCheck);
            stillMatches = stateCheck?.token === stateBefore.token;
          } else {
            stillMatches = rawCheck === rawBefore;
          }
        } catch (checkError) {
          if (checkError?.code === "ENOENT") continue;
          stillMatches = false;
        }

        if (stillMatches) {
          await fsApi.unlink(lockFile).catch(() => {});
        }
        continue;
      }

      if (Date.now() >= deadline) {
        throw profileBusyError(holderOwner || "external");
      }

      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(250, Math.max(10, deadline - Date.now()))),
      );
    }
  } finally {
    await fsApi.unlink(tmpFile).catch(() => {});
  }
}

export async function acquireProfileAccess(options = {}) {
  const owner =
    typeof options.owner === "string" && options.owner.trim()
      ? options.owner.trim()
      : "unknown";
  const previous = profileQueue;
  let releaseQueue;

  profileQueue = new Promise((resolve) => {
    releaseQueue = resolve;
  });

  // The file-lock timeout alone does not cover waiting for other work inside
  // this Node process. Bound both waits so login startup cannot hang forever.
  const timeoutMs = Number(options.timeoutMs);
  const bounded = Number.isFinite(timeoutMs) && timeoutMs > 0;
  const started = Date.now();
  let queueTimer;
  try {
    if (bounded) {
      await Promise.race([
        previous,
        new Promise((_, reject) => {
          queueTimer = setTimeout(() => reject(profileBusyError()), timeoutMs);
        }),
      ]);
    } else {
      await previous;
    }
  } catch (error) {
    // Forward previous completion instead of releasing early so the active
    // holder's mutual exclusion is never broken by a timed-out waiter.
    previous.then(releaseQueue, releaseQueue);
    throw error;
  } finally {
    if (queueTimer) clearTimeout(queueTimer);
  }

  const token = crypto.randomBytes(16).toString("hex");
  const acquiredAt = new Date().toISOString();
  let releaseFile;
  try {
    const remaining = bounded ? timeoutMs - (Date.now() - started) : null;
    if (bounded && remaining <= 0) throw profileBusyError();
    releaseFile = await acquireProfileFileLock({
      ...options,
      owner,
      token,
      acquiredAt,
      ...(bounded ? { timeoutMs: remaining } : {}),
    });
  } catch (error) {
    releaseQueue();
    throw error;
  }

  activeProfileLock = { owner, acquiredAt, token };

  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    activeProfileReleases.delete(release);

    try {
      await releaseFile();
    } finally {
      if (activeProfileLock?.token === token) {
        activeProfileLock = null;
      }
      releaseQueue();
    }
  };
  activeProfileReleases.add(release);
  return release;
}

let keepaliveState = {
  enabled: false,
  intervalMinutes: null,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastStatus: "idle",
  lastError: null,
  lastSkippedReason: null,
};

export async function withProfileLock(task, options = {}) {
  const release = await acquireProfileAccess(options);

  try {
    return await task();
  } finally {
    await release();
  }
}

async function closeContextSafely(
  context,
  { timeoutMs = 5_000, killWaitMs = 1_000 } = {},
) {
  if (!context) return;

  const closePromise = Promise.resolve()
    .then(() => context.close())
    .catch(() => {});
  let timedOut = false;
  let timer;

  try {
    await Promise.race([
      closePromise,
      new Promise((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }

  if (!timedOut) return;

  let proc = null;
  try {
    proc = context.browser?.()?.process?.() || null;
    proc?.kill?.("SIGKILL");
  } catch {
    // Best-effort force kill on hung Chromium process.
  }

  // Wait briefly for the killed Chromium process to exit so SingletonLock / FDs
  // are released before releasing the profile lock.
  let exitTimer;
  try {
    const waiters = [closePromise];
    if (proc && proc.exitCode === null && proc.signalCode === null && typeof proc.once === "function") {
      waiters.push(new Promise((resolve) => proc.once("exit", resolve)));
    }
    await Promise.race([
      ...waiters,
      new Promise((resolve) => {
        exitTimer = setTimeout(resolve, killWaitMs);
        exitTimer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(exitTimer);
  }
}

export async function shutdownPortalSessions() {
  const contexts = [...activeContexts];
  activeContexts.clear();

  await Promise.allSettled(
    contexts.map((context) => closeContextSafely(context)),
  );

  const releases = [...activeProfileReleases];
  await Promise.allSettled(releases.map((rel) => rel()));
}

function safeUrlLabel(raw) {
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.pathname}`;
  } catch {
    return "invalid-url";
  }
}

const LEGACY_HTTP_HANDOFF_HOSTS = Object.freeze({
  webmail: ["163.17.131.143"],
  activity: ["163.17.131.167"],
});

function isNutcCampusHttpHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (host === "nutc.edu.tw" || host.endsWith(".nutc.edu.tw")) return true;
  const match = host.match(/^163\.17\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  return Number(match[1]) <= 255 && Number(match[2]) <= 255;
}

export function isTrustedLegacyHttpTarget(module, rawUrl) {
  let target;
  try {
    target = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || ""));
  } catch {
    return false;
  }
  if (target.protocol !== "http:") return false;

  const hosts = LEGACY_HTTP_HANDOFF_HOSTS[module?.id] || [];
  if (hosts.includes(target.hostname)) return true;

  return (
    String(module?.path || "").startsWith("/ext_module/") &&
    isNutcCampusHttpHost(target.hostname)
  );
}

function shouldExecuteLegacyTargetInBrowser(module, rawUrl) {
  const target = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  const hosts = LEGACY_HTTP_HANDOFF_HOSTS.activity || [];
  return (
    module?.id === "activity" &&
    target.protocol === "http:" &&
    hosts.includes(target.hostname)
  );
}

export function isStatelessPublicHttpsLanding({
  url,
  status = 0,
  targetCookiesAdded = true,
  moduleId = "",
}) {
  const target = url instanceof URL ? url : new URL(String(url || ""));
  if (target.protocol !== "https:") return false;
  if (status < 200 || status >= 300) return false;
  if (targetCookiesAdded) return false;
  if (moduleId === "activity") return false;
  if (isSsoLoginEndpoint(target)) return false;
  if (/\/(?:login|signin|auth)(?:\.aspx|\.php|\/|$)/i.test(target.pathname)) {
    return false;
  }
  return true;
}

function normalizeExternalHandoffUrl(url, eportalOrigin) {
  const target = url instanceof URL ? new URL(url) : new URL(url);

  if (target.origin === eportalOrigin) return null;

  if (target.protocol === "http:") {
    const isNutcHost =
      target.hostname === "nutc.edu.tw" ||
      target.hostname.endsWith(".nutc.edu.tw");

    if (!isNutcHost) return null;
    target.protocol = "https:";
  }

  if (target.protocol !== "https:") return null;
  return target;
}

function getRequestContentType(request) {
  const headers = request.headers();
  return String(headers["content-type"] || "").split(";")[0].trim().toLowerCase();
}

function transferableHandoffFromRequest(request, handoffUrl) {
  const method = request.method().toUpperCase();

  if (method === "GET") {
    return {
      type: "get",
      url: handoffUrl.toString(),
    };
  }

  if (method !== "POST") return null;

  const contentType = getRequestContentType(request);
  if (contentType !== "application/x-www-form-urlencoded") {
    const error = new Error(
      `ePortal generated an external POST handoff using unsupported content type ${contentType || "unknown"}.`,
    );
    error.code = "EPORTAL_HANDOFF_POST_UNSUPPORTED";
    throw error;
  }

  const params = new URLSearchParams(request.postData() || "");

  return {
    type: "post",
    url: handoffUrl.toString(),
    fields: [...params.entries()],
  };
}


export function looksSelfContainedGetHandoff(rawUrl) {
  const target = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);

  // A service ticket is the finished handoff: hand it to the browser and never
  // walk it server-side, or the one-time ticket would be consumed here.
  for (const name of target.searchParams.keys()) {
    if (name.toLowerCase() === "ticket") return true;
  }

  // The school's SSO login pages also carry query parameters, but opening one
  // in a browser without the school's session cookies only shows the login
  // form. They authenticate whoever already holds the session, so the only way
  // to cross the one-time ticket over is to walk the login server-side first.
  if (isSsoLoginEndpoint(target)) return false;

  if (target.search || target.hash) return true;

  return target.pathname
    .split("/")
    .filter(Boolean)
    .some(
      (segment) =>
        segment.length >= 24 &&
        /[A-Za-z]/.test(segment) &&
        /\d/.test(segment),
    );
}

// Login pages that authenticate an existing school session instead of carrying
// a bearer token. TronClass delegates to ePortal's SSO (sso.nutc.edu.tw) and
// the identity provider's CAS endpoint, so its module handoff starts at one of
// these and only redirects to TronClass with a ticket when the session is
// present.
export function isSsoLoginEndpoint(rawUrl) {
  const target = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);

  if (target.protocol !== "https:") return false;

  const host = target.hostname.toLowerCase();
  if (host === "sso.nutc.edu.tw") return true;
  if (host === "identity.nutc.edu.tw") return true;
  if (host === "tc.nutc.edu.tw") return /^\/login(?:\/|$)/i.test(target.pathname);

  return false;
}


function decodeHtmlAttribute(value) {
  return String(value || "")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

const htmlAttrRegexCache = new Map();

function htmlAttribute(tag, name) {
  let pattern = htmlAttrRegexCache.get(name);
  if (!pattern) {
    const escaped = name.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
    pattern = new RegExp(
      `\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i",
    );
    htmlAttrRegexCache.set(name, pattern);
  }
  const match = String(tag).match(pattern);

  return decodeHtmlAttribute(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
}

function htmlNavigationSignals(html, baseUrl) {
  const title =
    decodeHtmlAttribute(
      String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "",
    )
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);

  const forms = [];
  const formPattern = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let formMatch;

  while ((formMatch = formPattern.exec(html)) && forms.length < 6) {
    const openTag = `<form ${formMatch[1]}>`;
    const body = formMatch[2] || "";
    const actionRaw = htmlAttribute(openTag, "action") || baseUrl.toString();
    const method = (htmlAttribute(openTag, "method") || "GET").toUpperCase();
    const enctype = (
      htmlAttribute(openTag, "enctype") ||
      "application/x-www-form-urlencoded"
    ).toLowerCase();

    let action;
    try {
      action = new URL(actionRaw, baseUrl);
    } catch {
      continue;
    }

    const fields = [];
    let hasInteractive = false;
    const inputPattern = /<input\b[^>]*>/gi;
    let inputMatch;

    while ((inputMatch = inputPattern.exec(body)) && fields.length < 200) {
      const tag = inputMatch[0];
      const type = (htmlAttribute(tag, "type") || "text").toLowerCase();
      const name = htmlAttribute(tag, "name");

      if (!name) continue;

      if (type === "hidden") {
        fields.push([name, htmlAttribute(tag, "value")]);
      } else if (!["submit", "button", "reset", "image"].includes(type)) {
        hasInteractive = true;
      }
    }

    forms.push({
      method,
      action,
      enctype,
      fields,
      hasInteractive,
    });
  }

  let metaRefresh = null;
  const metaPattern = /<meta\b[^>]*>/gi;
  for (const tag of String(html).match(metaPattern) || []) {
    if (htmlAttribute(tag, "http-equiv").toLowerCase() !== "refresh") continue;

    const content = htmlAttribute(tag, "content");
    const match = content.match(/url\s*=\s*(.+)$/i);
    if (!match) continue;

    try {
      metaRefresh = new URL(
        match[1].trim().replace(/^['"]|['"]$/g, ""),
        baseUrl,
      );
    } catch {
      // Ignore malformed refresh targets.
    }
    break;
  }

  const scriptTargets = [];
  const scriptPatterns = [
    /(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/gi,
    /(?:window\.)?location\.replace\(\s*["']([^"']+)["']\s*\)/gi,
    /window\.open\(\s*["']([^"']+)["']/gi,
  ];

  for (const pattern of scriptPatterns) {
    let match;
    while ((match = pattern.exec(html)) && scriptTargets.length < 8) {
      try {
        scriptTargets.push(new URL(decodeHtmlAttribute(match[1]), baseUrl));
      } catch {
        // Ignore malformed JavaScript URL literals.
      }
    }
  }

  return {
    title,
    forms,
    metaRefresh,
    scriptTargets,
  };
}

async function discoverBareExternalGet(
  context,
  module,
  rawUrl,
  eportalOrigin,
) {
  let current = new URL(rawUrl);
  let referer = moduleUrl(module.id);
  let method = "GET";
  let fields = [];
  const visited = new Set();
  const cookieKey = (cookie) => `${cookie.domain}|${cookie.path}|${cookie.name}`;
  const initialCookies = new Map(
    (await context.cookies()).map((cookie) => [cookieKey(cookie), cookie.value]),
  );

  const classifyTarget = (target) => {
    const external = normalizeExternalHandoffUrl(target, eportalOrigin);
    if (external) return { kind: "https", url: external };
    if (isTrustedLegacyHttpTarget(module, target)) {
      return { kind: "legacy-http", url: target };
    }
    if (target.origin === eportalOrigin) {
      return { kind: "eportal", url: target };
    }
    return { kind: "unsupported", url: target };
  };

  const continueWith = (target, nextMethod = "GET", nextFields = []) => {
    referer = current.toString();
    current = new URL(target);
    method = nextMethod;
    fields = nextFields;
  };

  for (let step = 0; step < 12; step += 1) {
    const visitKey = `${method} ${current.toString()}`;
    if (visited.has(visitKey)) break;
    visited.add(visitKey);

    const common = {
      maxRedirects: 0,
      failOnStatusCode: false,
      timeout: 12_000,
      headers: {
        Referer: referer,
      },
    };

    const requestOnce = () =>
      method === "POST"
        ? context.request.post(current.toString(), {
            ...common,
            data: new URLSearchParams(fields).toString(),
            headers: {
              ...common.headers,
              "Content-Type": "application/x-www-form-urlencoded",
            },
          })
        : context.request.get(current.toString(), common);

    let response;

    try {
      response = await requestOnce();
    } catch (error) {
      // A login endpoint occasionally stalls without failing; a GET is safe to
      // repeat and a second attempt avoids dropping the whole handoff.
      if (method !== "GET") throw error;
      console.log(
        `[handoff] follow bare ${module.id}: retrying GET ${safeUrlLabel(current)} after ${error?.name || "error"}`,
      );
      response = await requestOnce();
    }

    const status = response.status();
    console.log(
      `[handoff] follow bare ${module.id}: ${method} ${status} ${safeUrlLabel(current)}`,
    );

    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = response.headers().location;
      if (!location) break;

      let next;
      try {
        next = new URL(location, current);
      } catch {
        break;
      }

      const preserveMethod = status === 307 || status === 308;
      const nextMethod = preserveMethod ? method : "GET";
      const nextFields = preserveMethod ? fields : [];
      const classified = classifyTarget(next);

      if (classified.kind === "https") {
        if (nextMethod === "POST") {
          console.log(
            `[handoff] discovered transferable POST redirect for ${module.id}: ${classified.url.hostname}${classified.url.pathname}`,
          );
          return {
            type: "post",
            url: classified.url.toString(),
            fields: nextFields,
            enctype: "application/x-www-form-urlencoded",
          };
        }

        if (looksSelfContainedGetHandoff(classified.url)) {
          console.log(
            `[handoff] discovered transferable redirect for ${module.id}: GET ${classified.url.hostname}${classified.url.pathname}`,
          );
          return {
            type: "get",
            url: classified.url.toString(),
          };
        }
      }

      if (
        classified.kind === "https" ||
        classified.kind === "legacy-http" ||
        classified.kind === "eportal"
      ) {
        if (classified.kind === "legacy-http") {
          console.log(
            `[handoff] following trusted legacy HTTP redirect for ${module.id}: ${classified.url.hostname}${classified.url.pathname}`,
          );
        }

        continueWith(classified.url, nextMethod, nextFields);
        continue;
      }

      break;
    }

    const headers = response.headers();
    const contentType = String(headers["content-type"] || "").toLowerCase();
    const contentLength = Number(headers["content-length"] || 0);
    let htmlSignals = null;

    if (
      contentType.includes("text/html") &&
      (!Number.isFinite(contentLength) || contentLength <= 512 * 1024)
    ) {
      try {
        const html = await response.text();
        htmlSignals = htmlNavigationSignals(html, current);

        const navigationTargets = [
          htmlSignals.metaRefresh,
          ...htmlSignals.scriptTargets,
        ].filter(Boolean);
        let followedHtmlNavigation = false;

        for (const candidate of navigationTargets) {
          const classified = classifyTarget(candidate);

          if (
            classified.kind === "https" &&
            looksSelfContainedGetHandoff(classified.url)
          ) {
            console.log(
              `[handoff] discovered transferable HTML navigation for ${module.id}: GET ${classified.url.hostname}${classified.url.pathname}`,
            );
            return {
              type: "get",
              url: classified.url.toString(),
            };
          }

          if (
            classified.kind === "https" ||
            classified.kind === "legacy-http" ||
            classified.kind === "eportal"
          ) {
            console.log(
              `[handoff] following HTML navigation for ${module.id}: GET ${classified.url.hostname}${classified.url.pathname}`,
            );
            continueWith(classified.url, "GET", []);
            followedHtmlNavigation = true;
            break;
          }
        }

        if (followedHtmlNavigation) {
          continue;
        }

        const autoForms = htmlSignals.forms.filter(
          (form) =>
            !form.hasInteractive &&
            ["GET", "POST"].includes(form.method) &&
            form.enctype === "application/x-www-form-urlencoded",
        );

        if (autoForms.length === 1) {
          const form = autoForms[0];
          const classified = classifyTarget(form.action);

          if (form.method === "GET") {
            const target = new URL(form.action);
            for (const [name, value] of form.fields) {
              target.searchParams.append(name, value);
            }

            const getTarget = classifyTarget(target);

            if (
              getTarget.kind === "https" &&
              looksSelfContainedGetHandoff(getTarget.url)
            ) {
              console.log(
                `[handoff] discovered transferable HTML form for ${module.id}: GET ${getTarget.url.hostname}${getTarget.url.pathname}`,
              );
              return {
                type: "get",
                url: getTarget.url.toString(),
              };
            }

            if (
              getTarget.kind === "https" ||
              getTarget.kind === "legacy-http" ||
              getTarget.kind === "eportal"
            ) {
              console.log(
                `[handoff] following hidden GET form for ${module.id}: ${getTarget.url.hostname}${getTarget.url.pathname}`,
              );
              continueWith(getTarget.url, "GET", []);
              continue;
            }
          }

          if (form.method === "POST") {
            if (classified.kind === "https") {
              console.log(
                `[handoff] discovered transferable HTML form for ${module.id}: POST ${classified.url.hostname}${classified.url.pathname}`,
              );
              return {
                type: "post",
                url: classified.url.toString(),
                fields: form.fields,
                enctype: "application/x-www-form-urlencoded",
              };
            }

            if (
              classified.kind === "legacy-http" ||
              classified.kind === "eportal"
            ) {
              console.log(
                `[handoff] following hidden POST form for ${module.id}: ${classified.url.hostname}${classified.url.pathname}; fields=${form.fields.map(([name]) => name).join(",") || "none"}`,
              );
              continueWith(classified.url, "POST", form.fields);
              continue;
            }
          }
        }

        const absoluteMatches =
          html.match(/https?:\/\/[^"'<>\s]+/gi) || [];

        for (const rawCandidate of absoluteMatches.slice(0, 80)) {
          let candidate;
          try {
            candidate = new URL(rawCandidate.replaceAll("&amp;", "&"));
          } catch {
            continue;
          }

          const external = normalizeExternalHandoffUrl(
            candidate,
            eportalOrigin,
          );

          if (external && looksSelfContainedGetHandoff(external)) {
            console.log(
              `[handoff] discovered transferable URL in target HTML for ${module.id}: GET ${external.hostname}${external.pathname}`,
            );
            return {
              type: "get",
              url: external.toString(),
            };
          }
        }
      } catch (error) {
        if (error?.code?.startsWith("EPORTAL_HANDOFF_")) throw error;
        htmlSignals = null;
      }
    }

    const currentCookies = await context.cookies(current.toString());
    const hostMatchesCookieDomain = (hostname, domain) => {
      const cleanDomain = String(domain || "").toLowerCase();
      const cleanHost = String(hostname || "").toLowerCase();
      if (!cleanDomain || !cleanHost) return false;
      if (cleanDomain.startsWith(".")) {
        return (
          cleanHost === cleanDomain.slice(1) || cleanHost.endsWith(cleanDomain)
        );
      }
      return cleanHost === cleanDomain;
    };
    const targetCookiesAdded = currentCookies.some(
      (cookie) =>
        hostMatchesCookieDomain(current.hostname, cookie.domain) &&
        initialCookies.get(cookieKey(cookie)) !== cookie.value,
    );

    if (
      current.origin !== eportalOrigin &&
      isStatelessPublicHttpsLanding({
        url: current,
        status,
        targetCookiesAdded,
        moduleId: module.id,
      })
    ) {
      console.log(
        `[handoff] discovered stateless HTTPS destination for ${module.id}: GET ${safeUrlLabel(current)}`,
      );
      return {
        type: "get",
        url: current.toString(),
      };
    }

    const cookieScopes = [
      ...new Set(
        currentCookies
          .map((cookie) => cookie.domain)
          .filter(
            (domain) =>
              domain === current.hostname ||
              domain === `.${current.hostname}` ||
              domain === "nutc.edu.tw" ||
              domain === ".nutc.edu.tw" ||
              domain.endsWith(".nutc.edu.tw"),
          ),
      ),
    ].sort();

    const formSummary =
      htmlSignals?.forms
        ?.map(
          (form) =>
            `${form.method} ${safeUrlLabel(form.action)} [${form.fields.map(([name]) => name).join(",")}]${form.hasInteractive ? " interactive" : ""}`,
        )
        .join("; ") || "none";
    const navSummary = [
      htmlSignals?.metaRefresh,
      ...(htmlSignals?.scriptTargets || []),
    ]
      .filter(Boolean)
      .map((target) => safeUrlLabel(target))
      .join(",") || "none";

    const error = new Error(
      `ePortal reached ${safeUrlLabel(current)} without exposing a transferable SSO URL or form. The captured flow is bound to the server-side browser/session, so redirecting the bare endpoint to the client does not carry authentication.`,
    );
    error.code = "EPORTAL_HANDOFF_SESSION_BOUND";
    error.diagnostics = {
      final: safeUrlLabel(current),
      status,
      title: htmlSignals?.title || "",
      forms: formSummary,
      navigationTargets: navSummary,
      cookieScopes,
    };

    console.log(
      `[handoff] session-bound ${module.id}; final=${error.diagnostics.final}; status=${status}; title=${JSON.stringify(error.diagnostics.title)}; forms=${formSummary}; nav=${navSummary}; cookie-scopes=${cookieScopes.join(",") || "none"}`,
    );

    throw error;
  }

  const error = new Error(
    "ePortal produced a legacy external handoff, but no transferable SSO material was found after following its redirect/form flow.",
  );
  error.code = "EPORTAL_HANDOFF_SESSION_BOUND";
  throw error;
}

async function profileExists() {
  try {
    const stat = await fs.stat(EPORTAL_PROFILE_DIR);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function openServerPortalSession({
  headless = true,
  viewport = headless ? { width: 1280, height: 900 } : null,
  launchTimeout = 30_000,
  restoreSessionCookies = true,
} = {}) {
  await fs.mkdir(EPORTAL_PROFILE_DIR, { recursive: true, mode: 0o700 });
  await cleanupStaleChromiumSingletonLocks(EPORTAL_PROFILE_DIR).catch(() => {});

  const context = await chromium.launchPersistentContext(EPORTAL_PROFILE_DIR, {
    headless,
    viewport,
    timeout: launchTimeout,
  });

  activeContexts.add(context);
  context.once?.("close", () => {
    activeContexts.delete(context);
  });

  if (restoreSessionCookies) {
    await restorePortalSessionCookies(context).catch(() => {});
  }

  return context;
}

export async function loginServerPortal({
  loginTimeout = 0,
  viewport = null,
} = {}) {
  return withProfileLock(
    async () => {
      const context = await openServerPortalSession({
        headless: false,
        viewport,
      });
      const page = context.pages()[0] || (await context.newPage());

      try {
        await page.goto(EPORTAL_HOME, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });

        console.log("[+] Server Chromium opened with .eportal-profile/");
        console.log("[+] Log into ePortal normally.");
        console.log("[+] Waiting for the Student Management button...");

        await page.locator(STUDENT_BUTTON_SELECTOR).waitFor({
          state: "attached",
          timeout: loginTimeout,
        });

        await savePortalSessionCookies(context).catch(() => {});
        console.log("[+] ePortal login confirmed.");
        console.log("[+] Persistent profile saved automatically in .eportal-profile/");
      } finally {
        await closeContextSafely(context);
      }
    },
    { timeoutMs: 10_000, owner: "cli-login" },
  );
}

function createUpstreamUnavailableError(failure) {
  const error = new Error(
    failure?.message ||
      "校方 ePortal 目前顯示服務異常或維護訊息，無法提供正常登入表單。請稍後重試。",
  );
  error.code = failure?.code || "EPORTAL_UPSTREAM_UNAVAILABLE";
  error.statusCode = 503;
  return error;
}

function isEportalLoginPath(rawUrl) {
  try {
    const target =
      rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || ""));
    return (
      target.hostname === "eportal.nutc.edu.tw" &&
      (target.pathname === "/login.php" ||
        target.pathname === "/sess_exceed.php")
    );
  } catch {
    return false;
  }
}

export async function readEportalUpstreamFailure(page, status = 0) {
  let hostname = "";
  try {
    hostname = new URL(page.url()).hostname;
  } catch {
    hostname = "";
  }

  if (status < 500 && hostname !== "eportal.nutc.edu.tw") {
    return null;
  }

  const text = await page
    .evaluate(() =>
      (document.body?.innerText || document.body?.textContent || "").slice(
        0,
        2000,
      ),
    )
    .catch(() => "");

  return classifyEportalLoginFailure({ status, text });
}

export async function gotoEportalWithRetry(
  page,
  url,
  {
    waitUntil = "domcontentloaded",
    timeout = 30_000,
    referer,
    maxAttempts = EPORTAL_OAKLOUDS_MAX_ATTEMPTS,
  } = {},
) {
  let response = null;
  let status = 0;
  let failure = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    response = await page.goto(url, {
      waitUntil,
      timeout,
      ...(referer ? { referer } : {}),
    });
    status = response?.status?.() || 0;
    failure = await readEportalUpstreamFailure(page, status);

    if (failure?.retryable && attempt < maxAttempts) {
      console.log(
        `[portal-session] transient OAKlouds license error on ${safeUrlLabel(page.url() || url)}, retrying (${attempt}/${maxAttempts})`,
      );
      await page.waitForTimeout?.(250);
      continue;
    }

    return { response, status, failure };
  }

  return { response, status, failure };
}

async function syncModulesFromDashboardPage(page) {
  try {
    const entries = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'button[data-item-uuid][onclick*="gotoDashboardModule"]',
        ),
      ].map((button) => {
        const onclick = button.getAttribute("onclick") || "";
        const match = onclick.match(
          /gotoDashboardModule\(\s*(['"])([^'"]+)\1/,
        );
        return {
          uuid: button.getAttribute("data-item-uuid") || "",
          name: String(button.textContent || "").replace(/\s+/g, " ").trim(),
          path: match?.[2] || "",
        };
      }),
    );
    syncDiscoveredModules(entries);
  } catch {
    // Passive discovery must never break session inspection or launches.
  }
}

async function waitForDashboardReady(page, timeoutMs = 8_000) {
  await Promise.race([
    page
      .locator(STUDENT_BUTTON_SELECTOR)
      .waitFor({ state: "attached", timeout: timeoutMs })
      .catch(() => {}),
    page
      .waitForURL(
        (url) =>
          url.hostname !== "eportal.nutc.edu.tw" ||
          !url.pathname.startsWith("/nutc_dashboard/"),
        { timeout: timeoutMs },
      )
      .catch(() => {}),
  ]);
}

async function inspectServerPortalSession({ timeout = 30_000 } = {}) {
  if (!(await profileExists())) {
    return {
      status: "not-configured",
      configured: false,
      valid: false,
      needsLogin: true,
      checkedAt: new Date().toISOString(),
    };
  }

  let context;

  try {
    context = await openServerPortalSession({ headless: true });
    const page = context.pages()[0] || (await context.newPage());

    const { status, failure } = await gotoEportalWithRetry(
      page,
      EPORTAL_DASHBOARD,
      { waitUntil: "domcontentloaded", timeout },
    );

    if (failure) {
      return {
        status: "error",
        configured: true,
        valid: false,
        needsLogin: false,
        checkedAt: new Date().toISOString(),
        error: failure.message,
        code: failure.code,
      };
    }

    // Return immediately as soon as the authenticated marker attaches or
    // ePortal redirects away; allow up to 8s during university slowdowns so
    // transient latency never triggers a false needs-login redirect.
    await waitForDashboardReady(page, 8_000);

    const current = new URL(page.url());
    const hasStudentButton =
      (await page.locator(STUDENT_BUTTON_SELECTOR).count()) > 0;

    const valid =
      current.protocol === "https:" &&
      current.hostname === "eportal.nutc.edu.tw" &&
      current.pathname.startsWith("/nutc_dashboard/") &&
      hasStudentButton;

    if (valid) {
      await syncModulesFromDashboardPage(page);
      await savePortalSessionCookies(context).catch(() => {});
    }

    if (!valid) {
      const postWaitFailure = await readEportalUpstreamFailure(page, status);
      if (postWaitFailure) {
        return {
          status: "error",
          configured: true,
          valid: false,
          needsLogin: false,
          checkedAt: new Date().toISOString(),
          error: postWaitFailure.message,
          code: postWaitFailure.code,
        };
      }
      console.log(
        `[portal-session] session check returned needs-login (${safeUrlLabel(current)})`,
      );
    }

    return {
      status: valid ? "valid" : "needs-login",
      configured: true,
      valid,
      needsLogin: !valid,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      status: "error",
      configured: true,
      valid: false,
      needsLogin: false,
      checkedAt: new Date().toISOString(),
      error: error?.message || String(error),
    };
  } finally {
    if (context) await closeContextSafely(context);
  }
}

export async function checkServerPortalStatus(options = {}) {
  const lockState = getProfileLockState();
  if (lockState.locked) {
    const owner = lockState.owner;
    return {
      status: "busy",
      reason: owner === "login-bridge" ? "login-in-progress" : "profile-busy",
      busyOwner: owner,
      configured: true,
      valid: false,
      needsLogin: false,
      checkedAt: new Date().toISOString(),
    };
  }

  try {
    return await withProfileLock(
      () => inspectServerPortalSession(options),
      { timeoutMs: 2_000, owner: options.owner || "status" },
    );
  } catch (error) {
    if (error?.code === "EPORTAL_PROFILE_BUSY") {
      const owner = error.owner || getProfileLockState().owner || null;
      return {
        status: "busy",
        reason: owner === "login-bridge" ? "login-in-progress" : "profile-busy",
        busyOwner: owner,
        configured: await profileExists(),
        valid: false,
        needsLogin: false,
        checkedAt: new Date().toISOString(),
      };
    }
    throw error;
  }
}

export async function logoutServerPortalSession() {
  await clearSavedPortalSessionCookies().catch(() => {});

  if (!(await profileExists())) {
    return {
      ok: true,
      status: "not-configured",
    };
  }

  return withProfileLock(
    async () => {
      let context;

      try {
        context = await openServerPortalSession({
          headless: true,
          launchTimeout: 15_000,
          restoreSessionCookies: false,
        });

        await context.clearCookies();
        await clearSavedPortalSessionCookies().catch(() => {});

        const page = context.pages()[0] || (await context.newPage());

        await page
          .goto(EPORTAL_HOME, {
            waitUntil: "domcontentloaded",
            timeout: 15_000,
          })
          .catch(() => {});

        await page
          .evaluate(async () => {
            try {
              localStorage.clear();
              sessionStorage.clear();
            } catch {
              // Storage can be unavailable on some error/interstitial pages.
            }

            try {
              if ("caches" in globalThis) {
                const keys = await caches.keys();
                await Promise.all(keys.map((key) => caches.delete(key)));
              }
            } catch {
              // Cache cleanup is best effort.
            }
          })
          .catch(() => {});

        console.log("[portal-session] server ePortal session logged out");

        keepaliveState.lastStatus = "needs-login";
        keepaliveState.lastError = null;

        return {
          ok: true,
          status: "needs-login",
        };
      } finally {
        if (context) await closeContextSafely(context);
      }
    },
    { timeoutMs: 5_000, owner: "logout" },
  );
}

export function getPortalKeepaliveState() {
  return structuredClone(keepaliveState);
}

export function stopPortalKeepalive() {
  if (keepaliveInitialTimer) {
    clearTimeout(keepaliveInitialTimer);
    keepaliveInitialTimer = null;
  }
  if (keepaliveRetryTimer) {
    clearTimeout(keepaliveRetryTimer);
    keepaliveRetryTimer = null;
  }
  if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
  keepaliveState.enabled = false;
}

export function startPortalKeepalive({
  intervalMinutes = 5,
  retryDelayMs = 60_000,
  initialDelayMs = 15_000,
  checkStatus = checkServerPortalStatus,
  onTick = null,
} = {}) {
  const parsed = Number(intervalMinutes);
  const minutes = Number.isFinite(parsed) ? Math.max(0, parsed) : 5;

  stopPortalKeepalive();

  keepaliveState = {
    enabled: minutes > 0,
    intervalMinutes: minutes,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastStatus: minutes > 0 ? "scheduled" : "disabled",
    lastError: null,
    lastSkippedReason: null,
  };

  if (minutes <= 0) {
    return getPortalKeepaliveState();
  }

  let inFlight = false;

  const run = async () => {
    if (inFlight) return;
    if (getProfileLockState().owner === "login-bridge") {
      keepaliveState.lastSkippedReason = "login-in-progress";
      return;
    }

    inFlight = true;
    if (keepaliveRetryTimer) {
      clearTimeout(keepaliveRetryTimer);
      keepaliveRetryTimer = null;
    }
    keepaliveState.lastAttemptAt = new Date().toISOString();

    const previousStatus = keepaliveState.lastStatus;
    let shouldRetry = false;
    try {
      keepaliveState.lastSkippedReason = null;
      const status = await checkStatus({ timeout: 30_000, owner: "keepalive" });

      if (status?.status === "busy" && status?.reason === "login-in-progress") {
        keepaliveState.lastSkippedReason = "login-in-progress";
        return;
      }

      keepaliveState.lastStatus = status.status;
      keepaliveState.lastError = status.error || null;

      if (status.valid) {
        keepaliveState.lastSuccessAt = status.checkedAt;
      } else if (status.status === "busy" || status.status === "error") {
        shouldRetry = true;
      }

      if (keepaliveState.lastStatus !== previousStatus) {
        console.log(
          `[portal-session] keepalive status: ${previousStatus} -> ${keepaliveState.lastStatus}${status.code ? ` (${status.code})` : ""}`,
        );
      }
      if (typeof onTick === "function") {
        await Promise.resolve(onTick(status)).catch(() => {});
      }
    } catch (error) {
      keepaliveState.lastStatus = "error";
      keepaliveState.lastError = error?.message || String(error);
      shouldRetry = true;
      if (keepaliveState.lastStatus !== previousStatus) {
        console.log(
          `[portal-session] keepalive status: ${previousStatus} -> error (${error?.code || error?.name || "error"})`,
        );
      }
    } finally {
      inFlight = false;
    }

    if (shouldRetry && keepaliveState.enabled && !keepaliveRetryTimer) {
      const intervalMs = minutes * 60_000;
      const parsedRetry = Number(retryDelayMs);
      const rawDelay =
        Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : 60_000;
      const boundedDelay =
        rawDelay < intervalMs
          ? rawDelay
          : Math.max(100, Math.floor(intervalMs / 2));

      if (boundedDelay > 0 && boundedDelay < intervalMs) {
        keepaliveRetryTimer = setTimeout(() => {
          keepaliveRetryTimer = null;
          void run();
        }, boundedDelay);
        keepaliveRetryTimer.unref?.();
      }
    }
  };

  // Refresh shortly after startup, then on the configured cadence.
  const parsedInitial = Number(initialDelayMs);
  const startDelay =
    Number.isFinite(parsedInitial) && parsedInitial >= 0
      ? parsedInitial
      : 15_000;

  keepaliveInitialTimer = setTimeout(() => {
    keepaliveInitialTimer = null;
    void run();
  }, startDelay);
  keepaliveInitialTimer.unref?.();

  keepaliveTimer = setInterval(() => {
    void run();
  }, minutes * 60_000);
  keepaliveTimer.unref?.();

  return getPortalKeepaliveState();
}

async function captureHttpRedirectHandoff(context, module, eportalOrigin) {
  let current = new URL(moduleUrl(module.id));
  const visited = new Set();

  for (let step = 0; step < 10; step += 1) {
    if (visited.has(current.toString())) return null;
    visited.add(current.toString());

    const response = await context.request.get(current.toString(), {
      maxRedirects: 0,
      failOnStatusCode: false,
      timeout: 12_000,
      headers: {
        Referer: EPORTAL_DASHBOARD,
      },
    });

    const status = response.status();
    const headers = response.headers();
    const location = headers.location;

    console.log(
      `[handoff] probe ${module.id}: ${status} ${safeUrlLabel(current)}`,
    );

    if (![301, 302, 303, 307, 308].includes(status) || !location) {
      return null;
    }

    let next;
    try {
      next = new URL(location, current);
    } catch {
      return null;
    }

    const external = normalizeExternalHandoffUrl(next, eportalOrigin);
    if (external) {
      if (isSsoLoginEndpoint(external)) {
        console.log(
          `[handoff] probe walking server-side SSO login for ${module.id}: ${external.hostname}${external.pathname}`,
        );

        try {
          const resolved = await discoverBareExternalGet(
            context,
            module,
            external,
            eportalOrigin,
          );

          if (resolved) return resolved;
        } catch (error) {
          console.log(
            `[handoff] server-side SSO walk for ${module.id} failed: ${error?.code || error?.name || "unknown"}`,
          );
        }

        return null;
      }

      if (!looksSelfContainedGetHandoff(external)) {
        console.log(
          `[handoff] probe found bare external endpoint for ${module.id}: ${external.hostname}${external.pathname}; deferring to browser-stage discovery`,
        );
        return null;
      }

      console.log(
        `[handoff] probe captured external redirect for ${module.id}: GET ${external.hostname}${external.pathname}`,
      );

      return {
        type: "get",
        url: external.toString(),
      };
    }

    if (isTrustedLegacyHttpTarget(module, next)) {
      console.log(
        `[handoff] probe following trusted legacy HTTP hop for ${module.id}: ${next.hostname}${next.pathname}`,
      );
      current = next;
      continue;
    }

    if (next.origin !== eportalOrigin) return null;
    current = next;
  }

  return null;
}

export async function createModuleHandoff(
  moduleId,
  { timeout = 30_000, onProgress = null } = {},
) {
  let module = moduleById(moduleId);
  const report = (stage, detail) => {
    try {
      onProgress?.({
        stage,
        detail,
        at: new Date().toISOString(),
      });
    } catch {
      // Progress reporting must never interrupt SSO generation.
    }
  };

  report("profile-check", "Checking the persistent ePortal profile.");

  if (!(await profileExists())) {
    const error = new Error(
      "Server ePortal profile is not configured. Use the Server ePortal login bridge first.",
    );
    error.code = "EPORTAL_LOGIN_REQUIRED";
    throw error;
  }

  report(
    "profile-lock",
    "Waiting for exclusive access to the persistent browser profile.",
  );

  return withProfileLock(async () => {
    let context;
    let timeoutId;
    let inspectTimer;

    try {
      report(
        "browser-launch",
        "Launching headless Chromium with the saved ePortal profile.",
      );

      context = await openServerPortalSession({
        headless: true,
        launchTimeout: 15_000,
      });

      report(
        "browser-ready",
        "Chromium is running; opening the authenticated ePortal dashboard.",
      );

      const dashboard =
        context.pages()[0] || (await context.newPage());

      report(
        "dashboard-load",
        "Loading the ePortal dashboard and waiting for DOM readiness.",
      );

      const { status: dashStatus, failure: dashFailure } =
        await gotoEportalWithRetry(dashboard, EPORTAL_DASHBOARD, {
          waitUntil: "domcontentloaded",
          timeout,
        });

      if (!dashFailure) {
        await waitForDashboardReady(dashboard, 5_000);
      }

      const loggedIn =
        !dashFailure &&
        (await dashboard.locator(STUDENT_BUTTON_SELECTOR).count()) > 0;

      if (!loggedIn) {
        const upstream =
          dashFailure ||
          (await readEportalUpstreamFailure(dashboard, dashStatus));
        if (upstream) {
          throw createUpstreamUnavailableError(upstream);
        }
        const error = new Error(
          "Server ePortal session expired. Use the Server ePortal login bridge.",
        );
        error.code = "EPORTAL_LOGIN_REQUIRED";
        throw error;
      }

      await syncModulesFromDashboardPage(dashboard);
      await savePortalSessionCookies(context).catch(() => {});
      module = moduleById(moduleId);

      report(
        "session-valid",
        "Authenticated ePortal session confirmed; locating the selected module.",
      );

      const button = dashboard.locator(
        `button[data-item-uuid="${module.uuid}"]`,
      );

      if ((await button.count()) !== 1) {
        const error = new Error(
          "The selected ePortal module is not present on the authenticated dashboard.",
        );
        error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
        throw error;
      }

      const eportalOrigin = new URL(EPORTAL_HOME).origin;

      if (module.path.startsWith("/ext_module/")) {
        report(
          "handoff-probe",
          "Probing the module route for a transferable SSO redirect.",
        );

        const probed = await captureHttpRedirectHandoff(
          context,
          module,
          eportalOrigin,
        );

        if (probed) {
          report(
            "handoff-captured",
            "A transferable SSO handoff was captured from the HTTP redirect flow.",
          );
          return probed;
        }
      }

      report(
        "handoff-browser",
        "HTTP probing was insufficient; switching to browser-level handoff discovery.",
      );

      const observed = {
        pages: new Set(),
        navigations: new Set(),
        responses: new Set(),
      };

      const observePage = (page) => {
        observed.pages.add(safeUrlLabel(page.url()));

        page.on("framenavigated", (frame) => {
          if (frame !== page.mainFrame()) return;
          observed.navigations.add(safeUrlLabel(frame.url()));
        });

        page.on("close", () => {
          observed.pages.add("closed");
        });
      };

      for (const existingPage of context.pages()) observePage(existingPage);
      context.on("page", (page) => {
        observePage(page);
        console.log(
          `[handoff] popup opened for ${module.id}: ${safeUrlLabel(page.url())}`,
        );
      });

      context.on("response", (response) => {
        const request = response.request();
        if (!request.isNavigationRequest()) return;

        const label = `${response.status()} ${safeUrlLabel(response.url())}`;
        observed.responses.add(label);

        let responseUrl;
        try {
          responseUrl = new URL(response.url());
        } catch {
          return;
        }
        if (responseUrl.origin !== eportalOrigin) return;

        console.log(`[handoff] internal navigation for ${module.id}: ${label}`);

        if (![301, 302, 303, 307, 308].includes(response.status())) return;

        const location = response.headers().location;
        if (!location) return;

        try {
          const redirected = new URL(location, response.url());
          const handoffUrl = normalizeExternalHandoffUrl(
            redirected,
            eportalOrigin,
          );

          if (!handoffUrl) return;

          const preserveMethod =
            response.status() === 307 || response.status() === 308;

          let result;
          if (preserveMethod) {
            result = transferableHandoffFromRequest(
              response.request(),
              handoffUrl,
            );
          } else {
            result = {
              type: "get",
              url: handoffUrl.toString(),
            };
          }

          if (!result) return;

          if (
            result.type === "get" &&
            !looksSelfContainedGetHandoff(result.url)
          ) {
            console.log(
              `[handoff] saw bare external redirect for ${module.id}: ${handoffUrl.hostname}${handoffUrl.pathname}; waiting for request-stage discovery`,
            );
            return;
          }

          console.log(
            `[handoff] captured external redirect for ${module.id}: ${result.type.toUpperCase()} ${handoffUrl.hostname}${handoffUrl.pathname}`,
          );
          finish(resolveHandoff, result);
        } catch {
          // Ignore malformed Location values.
        }
      });

      let settled = false;

      const handoff = new Promise((resolve, reject) => {
        timeoutId = setTimeout(() => {
          if (settled) return;
          settled = true;

          const error = new Error(
            "Timed out waiting for ePortal to generate an external SSO handoff.",
          );
          error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
          error.diagnostics = {
            pages: [...observed.pages].slice(-8),
            navigations: [...observed.navigations].slice(-8),
            responses: [...observed.responses].slice(-8),
          };

          console.log(
            `[handoff] timeout for ${module.id}; pages=${error.diagnostics.pages.join(",") || "none"}; nav=${error.diagnostics.navigations.join(",") || "none"}; responses=${error.diagnostics.responses.join(",") || "none"}`,
          );

          reject(error);
        }, timeout);
      });

      // Event callbacks may settle either promise before createModuleHandoff()
      // reaches the final Promise.race(). Attach handlers immediately so newer
      // Node versions do not treat that short window as an unhandled rejection.
      void handoff.catch(() => {});

      let resolveHandoff;
      let rejectHandoff;

      const handoffResult = new Promise((resolve, reject) => {
        resolveHandoff = resolve;
        rejectHandoff = reject;
      });
      void handoffResult.catch(() => {});

      const finish = (fn, value) => {
        if (settled) return false;
        settled = true;
        clearTimeout(timeoutId);
        clearTimeout(inspectTimer);
        fn(value);
        return true;
      };

      await context.exposeBinding(
        "__nutcCaptureHandoff",
        async (_source, payload) => {
          if (settled || !payload || typeof payload !== "object") return false;

          try {
            const handoffUrl = normalizeExternalHandoffUrl(
              new URL(String(payload.url || "")),
              eportalOrigin,
            );

            if (!handoffUrl) return false;

            const method = String(payload.method || "GET").toUpperCase();
            let result;

            if (method === "GET") {
              result = {
                type: "get",
                url: handoffUrl.toString(),
              };
            } else if (method === "POST") {
              const fields = Array.isArray(payload.fields)
                ? payload.fields
                    .filter(
                      (entry) =>
                        Array.isArray(entry) &&
                        entry.length === 2 &&
                        typeof entry[0] === "string" &&
                        typeof entry[1] === "string",
                    )
                    .slice(0, 200)
                : [];

              result = {
                type: "post",
                url: handoffUrl.toString(),
                fields,
                enctype:
                  payload.enctype === "multipart/form-data"
                    ? "multipart/form-data"
                    : "application/x-www-form-urlencoded",
              };
            } else {
              return false;
            }

            if (
              result.type === "get" &&
              !looksSelfContainedGetHandoff(result.url)
            ) {
              result = await discoverBareExternalGet(
                context,
                module,
                result.url,
                eportalOrigin,
              );
            }

            console.log(
              `[handoff] captured page-side handoff for ${module.id}: ${result.type.toUpperCase()} ${handoffUrl.hostname}${handoffUrl.pathname}`,
            );

            finish(resolveHandoff, result);
            return true;
          } catch (error) {
            if (error?.code?.startsWith("EPORTAL_HANDOFF_")) {
              finish(rejectHandoff, error);
            }
            return false;
          }
        },
      );

      await context.addInitScript(() => {
        const binding = "__nutcCaptureHandoff";

        const externalTarget = (raw) => {
          try {
            const target = new URL(String(raw || ""), location.href);

            if (!/^https?:$/.test(target.protocol)) return null;
            if (target.origin === location.origin) return null;

            return target;
          } catch {
            return null;
          }
        };

        const notify = (payload) => {
          try {
            const fn = window[binding];
            if (typeof fn === "function") void fn(payload);
          } catch {
            // Best effort. Network interception remains as a fallback.
          }
        };

        const formPayload = (form, submitter = null) => {
          const target = externalTarget(form.action || location.href);
          if (!target) return null;

          const method = String(form.method || "GET").toUpperCase();
          const enctype = String(
            form.enctype || "application/x-www-form-urlencoded",
          ).toLowerCase();

          const fields = [];
          let hasFiles = false;

          try {
            const data = new FormData(form);

            if (
              submitter &&
              submitter.name &&
              !submitter.disabled
            ) {
              data.append(submitter.name, submitter.value || "");
            }

            for (const [name, value] of data.entries()) {
              if (typeof value !== "string") {
                hasFiles = true;
                continue;
              }

              fields.push([String(name), value]);
            }
          } catch {
            return null;
          }

          if (hasFiles) return null;

          if (method === "GET") {
            for (const [name, value] of fields) {
              target.searchParams.append(name, value);
            }

            return {
              method: "GET",
              url: target.href,
              fields: [],
              enctype,
            };
          }

          if (method !== "POST") return null;

          return {
            method: "POST",
            url: target.href,
            fields,
            enctype,
          };
        };

        const nativeOpen = window.open;

        window.open = function patchedOpen(url, target, features) {
          const external = externalTarget(url);

          if (external) {
            notify({
              method: "GET",
              url: external.href,
            });

            return null;
          }

          return nativeOpen.call(window, url, target, features);
        };

        const nativeSubmit = HTMLFormElement.prototype.submit;

        HTMLFormElement.prototype.submit = function patchedSubmit() {
          const payload = formPayload(this);

          if (payload) {
            notify(payload);
            return;
          }

          return nativeSubmit.call(this);
        };

        document.addEventListener(
          "submit",
          (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement)) return;

            const payload = formPayload(form, event.submitter || null);
            if (!payload) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            notify(payload);
          },
          true,
        );
      });

      await context.route("**/*", async (route) => {
        const request = route.request();

        let target;
        try {
          target = new URL(request.url());
        } catch {
          await route.continue();
          return;
        }

        if (!request.isNavigationRequest()) {
          if (
            target.protocol === "https:" &&
            target.origin !== eportalOrigin
          ) {
            const label =
              `${request.method()} ${request.resourceType()} ${target.hostname}${target.pathname}`;

            if (!observed.responses.has(`external ${label}`)) {
              observed.responses.add(`external ${label}`);
              console.log(
                `[handoff] external subrequest for ${module.id}: ${label}`,
              );
            }
          }

          await route.continue();
          return;
        }

        if (target.origin === eportalOrigin) {
          await route.continue();
          return;
        }

        const handoffUrl = normalizeExternalHandoffUrl(
          target,
          eportalOrigin,
        );

        if (!handoffUrl) {
          if (shouldExecuteLegacyTargetInBrowser(module, target)) {
            console.log(
              `[handoff] allowing trusted legacy browser navigation for ${module.id}: ${target.hostname}${target.pathname}`,
            );
            await route.continue();
            return;
          }

          if (isTrustedLegacyHttpTarget(module, target)) {
            await route.abort("aborted");

            try {
              const result = await discoverBareExternalGet(
                context,
                module,
                target.toString(),
                eportalOrigin,
              );
              finish(resolveHandoff, result);
            } catch (error) {
              finish(rejectHandoff, error);
            }
            return;
          }

          if (target.protocol === "http:") {
            await route.abort("aborted");

            const error = new Error(
              "Refusing a non-HTTPS external ePortal handoff outside the module-specific legacy allowlist.",
            );
            error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
            finish(rejectHandoff, error);
            return;
          }

          await route.continue();
          return;
        }

        // The external SSO material is bearer-equivalent. Capture it only in
        // memory, abort the server-side navigation before the target consumes it,
        // and never log the URL query or POST body.
        await route.abort("aborted");

        let result;
        try {
          result = transferableHandoffFromRequest(request, handoffUrl);
        } catch (error) {
          finish(rejectHandoff, error);
          return;
        }

        if (!result) {
          const error = new Error(
            `ePortal generated an unsupported external ${request.method()} handoff.`,
          );
          error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
          finish(rejectHandoff, error);
          return;
        }

        if (
          result.type === "get" &&
          !looksSelfContainedGetHandoff(result.url)
        ) {
          try {
            result = await discoverBareExternalGet(
              context,
              module,
              result.url,
              eportalOrigin,
            );
          } catch (error) {
            finish(rejectHandoff, error);
            return;
          }
        }

        console.log(
          `[handoff] captured external navigation for ${module.id}: ${result.type.toUpperCase()} ${handoffUrl.hostname}${handoffUrl.pathname}`,
        );
        finish(resolveHandoff, result);
      });

      report(
        "module-request",
        "Triggering the selected ePortal module and monitoring its navigation flow.",
      );
      console.log(`[handoff] triggering module ${module.id}`);

      const pageErrors = [];
      const notePage = (page) => {
        page.on("pageerror", (error) => {
          if (pageErrors.length < 4) {
            pageErrors.push(error?.message || String(error));
          }
        });
      };

      for (const page of context.pages()) notePage(page);
      context.on("page", notePage);

      // ePortal's openModule() ultimately performs window.open(moduleUrl).
      // Create that popup page ourselves so request interception is installed
      // before its very first navigation. This prevents the server Chromium
      // from consuming a one-time external SSO hop (for example WebMail's
      // /cgi-bin/login.sso) before we can hand it to the client browser.
      const launcher = await context.newPage();

      let cdp = null;

      if (module.path.startsWith("/ext_module/")) {
        cdp = await context.newCDPSession(launcher);

        cdp.on("Fetch.requestPaused", (event) => {
          void (async () => {
            const request = event.request || {};
            let target;

            try {
              target = new URL(String(request.url || ""));
            } catch {
              await cdp
                .send("Fetch.continueRequest", {
                  requestId: event.requestId,
                })
                .catch(() => {});
              return;
            }

            if (target.origin === eportalOrigin) {
              await cdp
                .send("Fetch.continueRequest", {
                  requestId: event.requestId,
                })
                .catch(() => {});
              return;
            }

            const handoffUrl = normalizeExternalHandoffUrl(
              target,
              eportalOrigin,
            );

            if (!handoffUrl) {
              // Chromium can pause synthetic/non-network documents such as
              // about:blank when a new page is created. Those are not SSO hops.
              if (target.protocol !== "http:" && target.protocol !== "https:") {
                await cdp
                  .send("Fetch.continueRequest", {
                    requestId: event.requestId,
                  })
                  .catch(() => {});
                return;
              }

              if (shouldExecuteLegacyTargetInBrowser(module, target)) {
                console.log(
                  `[handoff] CDP allowing trusted legacy browser navigation for ${module.id}: ${target.hostname}${target.pathname}`,
                );
                await cdp
                  .send("Fetch.continueRequest", {
                    requestId: event.requestId,
                  })
                  .catch(() => {});
                return;
              }

              if (isTrustedLegacyHttpTarget(module, target)) {
                await cdp
                  .send("Fetch.failRequest", {
                    requestId: event.requestId,
                    errorReason: "Aborted",
                  })
                  .catch(() => {});

                try {
                  const result = await discoverBareExternalGet(
                    context,
                    module,
                    target.toString(),
                    eportalOrigin,
                  );
                  finish(resolveHandoff, result);
                } catch (error) {
                  finish(rejectHandoff, error);
                }
                return;
              }

              await cdp
                .send("Fetch.failRequest", {
                  requestId: event.requestId,
                  errorReason: "Aborted",
                })
                .catch(() => {});

              if (!settled) {
                const error = new Error(
                  `Refusing external ${target.protocol} handoff outside the module-specific legacy allowlist (${target.hostname || "unknown-host"}).`,
                );
                error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
                finish(rejectHandoff, error);
              }
              return;
            }

            const method = String(request.method || "GET").toUpperCase();
            let result;

            if (method === "GET") {
              result = {
                type: "get",
                url: handoffUrl.toString(),
              };
            } else if (method === "POST") {
              const headers = request.headers || {};
              const contentTypeEntry = Object.entries(headers).find(
                ([name]) => name.toLowerCase() === "content-type",
              );
              const contentType = String(contentTypeEntry?.[1] || "")
                .split(";")[0]
                .trim()
                .toLowerCase();

              if (
                contentType !== "application/x-www-form-urlencoded" &&
                contentType !== "multipart/form-data"
              ) {
                await cdp
                  .send("Fetch.failRequest", {
                    requestId: event.requestId,
                    errorReason: "Aborted",
                  })
                  .catch(() => {});

                const error = new Error(
                  `ePortal generated an external POST handoff using unsupported content type ${contentType || "unknown"}.`,
                );
                error.code = "EPORTAL_HANDOFF_POST_UNSUPPORTED";
                finish(rejectHandoff, error);
                return;
              }

              if (contentType === "multipart/form-data") {
                await cdp
                  .send("Fetch.failRequest", {
                    requestId: event.requestId,
                    errorReason: "Aborted",
                  })
                  .catch(() => {});

                const error = new Error(
                  "ePortal generated a multipart POST handoff that cannot be safely reconstructed from Chromium request data.",
                );
                error.code = "EPORTAL_HANDOFF_POST_UNSUPPORTED";
                finish(rejectHandoff, error);
                return;
              }

              const params = new URLSearchParams(request.postData || "");
              result = {
                type: "post",
                url: handoffUrl.toString(),
                fields: [...params.entries()],
                enctype: "application/x-www-form-urlencoded",
              };
            } else {
              await cdp
                .send("Fetch.failRequest", {
                  requestId: event.requestId,
                  errorReason: "Aborted",
                })
                .catch(() => {});

              const error = new Error(
                `ePortal generated an unsupported external ${method} handoff.`,
              );
              error.code = "EPORTAL_HANDOFF_UNAVAILABLE";
              finish(rejectHandoff, error);
              return;
            }

            await cdp
              .send("Fetch.failRequest", {
                requestId: event.requestId,
                errorReason: "Aborted",
              })
              .catch(() => {});

            if (
              result.type === "get" &&
              !looksSelfContainedGetHandoff(result.url)
            ) {
              try {
                result = await discoverBareExternalGet(
                  context,
                  module,
                  result.url,
                  eportalOrigin,
                );
              } catch (error) {
                finish(rejectHandoff, error);
                return;
              }
            }

            let resultLabel = `${handoffUrl.hostname}${handoffUrl.pathname}`;
            try {
              const resolved = new URL(result.url);
              resultLabel += ` -> ${resolved.hostname}${resolved.pathname}`;
            } catch {
              // Keep the original label when the result is not a plain URL.
            }

            console.log(
              `[handoff] captured preflight document for ${module.id}: ${result.type.toUpperCase()} ${resultLabel}`,
            );
            finish(resolveHandoff, result);
          })();
        });

        await cdp.send("Fetch.enable", {
          patterns: [
            {
              urlPattern: "*",
              resourceType: "Document",
              requestStage: "Request",
            },
          ],
        });
      }

      try {
        await launcher.goto(moduleUrl(module.id), {
          waitUntil: "commit",
          timeout: 10_000,
          referer: EPORTAL_DASHBOARD,
        }).catch(() => {
          // Request-stage interception intentionally aborts external document
          // navigations while we inspect the handoff server-side. That abort can
          // race ahead of discoverBareExternalGet(), so do not convert it into a
          // launch failure here. The handoff promise (or its timeout) is the
          // authoritative result.
          if (!settled) {
            console.log(
              `[handoff] launcher navigation interrupted for ${module.id}; waiting for handoff discovery`,
            );
          }
        });

        inspectTimer = setTimeout(() => {
          void (async () => {
            if (settled) return;

            try {
              let current = new URL(launcher.url());
              let isEportal = current.origin === eportalOrigin;
              const isLegacyActivity =
                shouldExecuteLegacyTargetInBrowser(module, current);

              if (!isEportal && !isLegacyActivity) return;

              if (isEportal) {
                let upstream = await readEportalUpstreamFailure(launcher);
                if (upstream?.retryable) {
                  for (
                    let attempt = 1;
                    attempt < EPORTAL_OAKLOUDS_MAX_ATTEMPTS && !settled;
                    attempt += 1
                  ) {
                    console.log(
                      `[handoff] transient OAKlouds license error for ${module.id}, retrying (${attempt}/${EPORTAL_OAKLOUDS_MAX_ATTEMPTS - 1})`,
                    );
                    await launcher
                      .goto(moduleUrl(module.id), {
                        waitUntil: "commit",
                        timeout: 10_000,
                        referer: EPORTAL_DASHBOARD,
                      })
                      .catch(() => {});

                    for (let tick = 0; tick < 6 && !settled; tick += 1) {
                      await launcher.waitForTimeout?.(250);
                    }
                    if (settled) return;

                    current = new URL(launcher.url());
                    isEportal = current.origin === eportalOrigin;
                    if (!isEportal) return;

                    upstream = await readEportalUpstreamFailure(launcher);
                    if (!upstream) break;
                  }
                }

                if (upstream) {
                  finish(rejectHandoff, createUpstreamUnavailableError(upstream));
                  return;
                }

                if (isEportalLoginPath(current.href)) {
                  const loginError = new Error(
                    "Server ePortal session expired. Use the Server ePortal login bridge.",
                  );
                  loginError.code = "EPORTAL_LOGIN_REQUIRED";
                  finish(rejectHandoff, loginError);
                  return;
                }
              }

              const summary = await launcher.evaluate(() => {
                const targetInfo = (value) => {
                  if (!value) return null;
                  try {
                    const url = new URL(value, location.href);
                    return {
                      href: url.href,
                      host: url.hostname,
                      path: url.pathname,
                    };
                  } catch {
                    return null;
                  }
                };

                const forms = [...document.forms]
                  .map((form) => {
                    const fields = [];
                    let interactive = false;

                    try {
                      for (const [name, value] of new FormData(form).entries()) {
                        if (typeof value === "string") {
                          fields.push([String(name), value]);
                        }
                      }

                      interactive = Boolean(
                        form.querySelector(
                          'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select',
                        ),
                      );
                    } catch {
                      interactive = true;
                    }

                    return {
                      method: String(form.method || "GET").toUpperCase(),
                      enctype: String(
                        form.enctype ||
                          "application/x-www-form-urlencoded",
                      ).toLowerCase(),
                      target: targetInfo(form.action || location.href),
                      fields,
                      fieldNames: fields.map(([name]) => name),
                      interactive,
                    };
                  })
                  .slice(0, 6);

                const links = [...document.querySelectorAll("a[href]")]
                  .map((anchor) => targetInfo(anchor.href))
                  .filter(Boolean)
                  .slice(0, 8);

                const meta = document.querySelector(
                  'meta[http-equiv="refresh" i]',
                );

                return {
                  title: document.title.slice(0, 120),
                  forms,
                  links,
                  refresh: meta?.content || "",
                };
              });

              for (const form of summary.forms) {
                if (
                  form.interactive ||
                  !form.target ||
                  form.enctype !== "application/x-www-form-urlencoded"
                ) {
                  continue;
                }

                let target;
                try {
                  target = normalizeExternalHandoffUrl(
                    new URL(form.target.href),
                    eportalOrigin,
                  );
                } catch {
                  continue;
                }

                if (!target) continue;

                if (form.method === "POST") {
                  console.log(
                    `[handoff] runtime discovered transferable form for ${module.id}: POST ${target.hostname}${target.pathname}; fields=${form.fieldNames.join(",") || "none"}`,
                  );
                  finish(resolveHandoff, {
                    type: "post",
                    url: target.toString(),
                    fields: form.fields,
                    enctype: "application/x-www-form-urlencoded",
                  });
                  return;
                }

                if (form.method === "GET") {
                  for (const [name, value] of form.fields) {
                    target.searchParams.append(name, value);
                  }

                  if (looksSelfContainedGetHandoff(target)) {
                    console.log(
                      `[handoff] runtime discovered transferable form for ${module.id}: GET ${target.hostname}${target.pathname}`,
                    );
                    finish(resolveHandoff, {
                      type: "get",
                      url: target.toString(),
                    });
                    return;
                  }
                }
              }

              for (const link of summary.links) {
                let target;
                try {
                  target = normalizeExternalHandoffUrl(
                    new URL(link.href),
                    eportalOrigin,
                  );
                } catch {
                  continue;
                }

                if (target && looksSelfContainedGetHandoff(target)) {
                  console.log(
                    `[handoff] runtime discovered transferable link for ${module.id}: GET ${target.hostname}${target.pathname}`,
                  );
                  finish(resolveHandoff, {
                    type: "get",
                    url: target.toString(),
                  });
                  return;
                }
              }

              const cookieNames = isLegacyActivity
                ? (await context.cookies(current.toString()))
                    .filter(
                      (cookie) =>
                        cookie.domain === current.hostname ||
                        cookie.domain === `.${current.hostname}`,
                    )
                    .map((cookie) => cookie.name)
                    .sort()
                : [];

              console.log(
                `[handoff] runtime inspect ${module.id}: ${safeUrlLabel(launcher.url())}; title=${JSON.stringify(summary.title)}; forms=${JSON.stringify(summary.forms.map((form) => ({ method: form.method, target: form.target ? { host: form.target.host, path: form.target.path } : null, fields: form.fieldNames, interactive: form.interactive })))}; links=${JSON.stringify(summary.links.map((link) => ({ host: link.host, path: link.path })))}; refresh=${JSON.stringify(summary.refresh)}; cookies=${cookieNames.join(",") || "none"}`,
              );

              if (isLegacyActivity && !settled) {
                const error = new Error(
                  `Activity authenticated inside the server-side browser at ${safeUrlLabel(current)}, but no transferable HTTPS SSO URL or hidden form was exposed. The target session is therefore browser-bound; opening the official site in the client would require either a separate client login or an explicit Activity-only relay.`,
                );
                error.code = "EPORTAL_HANDOFF_SESSION_BOUND";
                error.diagnostics = {
                  final: safeUrlLabel(current),
                  title: summary.title,
                  cookieNames,
                };
                finish(rejectHandoff, error);
              }
            } catch (error) {
              if (
                !settled &&
                error?.code?.startsWith("EPORTAL_HANDOFF_")
              ) {
                finish(rejectHandoff, error);
              }
            }
          })();
        }, 2500);
      } catch (error) {
        if (!settled) {
          const launchError = new Error(
            "Could not launch the selected ePortal module.",
          );
          launchError.code = "EPORTAL_HANDOFF_UNAVAILABLE";
          finish(rejectHandoff, launchError);
        }
      }

      // Race the actual capture against the timeout promise. The timeout promise
      // intentionally carries no URL/token material.
      try {
        const result = await Promise.race([handoffResult, handoff]);
        report(
          "handoff-captured",
          "Transferable SSO material captured; preparing client handoff.",
        );
        return result;
      } catch (error) {
        if (
          error?.code === "EPORTAL_HANDOFF_UNAVAILABLE" &&
          pageErrors.length
        ) {
          error.diagnostics = {
            pageErrorCount: pageErrors.length,
          };
        }
        throw error;
      }
    } finally {
      clearTimeout(inspectTimer);
      clearTimeout(timeoutId);
      if (context) await closeContextSafely(context);
    }
  }, { timeoutMs: 5_000, owner: "handoff" });
}

export async function openLoginBridgeSession({ timeoutMs = 5_000 } = {}) {
  const release = await acquireProfileAccess({ timeoutMs, owner: "login-bridge" });
  let context;

  try {
    context = await openServerPortalSession({
      headless: true,
      viewport: { width: 430, height: 860 },
      launchTimeout: 15_000,
    });

    const page = context.pages()[0] || (await context.newPage());
    let closed = false;

    return {
      context,
      page,
      async close() {
        if (closed) return;
        closed = true;

        try {
          await closeContextSafely(context);
        } finally {
          await release();
        }
      },
    };
  } catch (error) {
    if (context) await context.close().catch(() => {});
    await release();
    throw error;
  }
}

async function waitForAisNavigationOrEarlyExit(page, aisAuth) {
  const urlPromise = page
    .waitForURL(
      (url) => url.protocol === "https:" && url.hostname === "ais.nutc.edu.tw",
      { timeout: 20_000 },
    )
    .then(
      () => ({ kind: "ais" }),
      (error) => ({ kind: "timeout", error }),
    );

  let pollTimer = null;
  let cancelPoll = null;
  let stopped = false;

  const pollPromise = (async () => {
    while (!stopped) {
      if (aisAuth.expired()) {
        return { kind: "expired" };
      }

      const currentUrl = page.url();
      try {
        const parsed = new URL(currentUrl);
        if (
          parsed.protocol === "https:" &&
          parsed.hostname === "ais.nutc.edu.tw"
        ) {
          return { kind: "ais" };
        }
      } catch {
        // Ignore intermediate non-URL states.
      }

      if (isEportalLoginPath(currentUrl)) {
        return { kind: "login" };
      }

      const failure = await readEportalUpstreamFailure(page);
      if (failure) {
        return { kind: "upstream", failure };
      }

      await new Promise((resolve) => {
        cancelPoll = resolve;
        pollTimer = setTimeout(resolve, 250);
        pollTimer.unref?.();
      });
      cancelPoll = null;
    }

    return { kind: "stopped" };
  })();

  try {
    return await Promise.race([urlPromise, pollPromise]);
  } finally {
    stopped = true;
    if (pollTimer) clearTimeout(pollTimer);
    if (cancelPoll) cancelPoll();
    void urlPromise.catch(() => {});
    void pollPromise.catch(() => {});
  }
}

// AIS refused the login: record why, then forget the cookies it refused.
async function handleAisRejection(context, { step, rejection, cookies }) {
  console.warn(
    `[ais] login refused during ${step}: ${rejection.reason} at ${rejection.page}` +
      `; alert: ${rejection.alert || "none"}; saved AIS cookies: ${cookies}`,
  );
  await discardAisSessionCookies(context).catch((error) => {
    console.warn(
      `[ais] could not clear saved AIS cookies: ${error?.code || error?.name || "error"}`,
    );
  });
}

export async function openAisWithServerSession({
  headless = true,
  timeoutMs = 30_000,
} = {}) {
  const release = await acquireProfileAccess({ timeoutMs, owner: "ais" });
  let context;
  let aisAuth;
  let savedAisCookies = "unknown";

  try {
    context = await openServerPortalSession({ headless });
    savedAisCookies = await describeAisCookies(context).catch(() => "unknown");
    const page = context.pages()[0] || (await context.newPage());
    aisAuth = watchAisLoginExpiry(page);

    const { status: dashStatus, failure: dashFailure } =
      await gotoEportalWithRetry(page, EPORTAL_DASHBOARD, {
        waitUntil: "domcontentloaded",
        timeout: 30_000,
      });

    if (!dashFailure) {
      await waitForDashboardReady(page, 5_000);
    }

    const loggedIn =
      !dashFailure &&
      (await page.locator(STUDENT_BUTTON_SELECTOR).count()) > 0;

    if (!loggedIn) {
      const upstream =
        dashFailure || (await readEportalUpstreamFailure(page, dashStatus));
      if (upstream) {
        throw createUpstreamUnavailableError(upstream);
      }

      const error = new Error(
        "Server ePortal 登入工作階段已過期，請重新登入。",
      );
      error.code = "EPORTAL_LOGIN_REQUIRED";
      throw error;
    }

    await syncModulesFromDashboardPage(page);
    await savePortalSessionCookies(context).catch(() => {});

    let aisReady = false;
    for (
      let attempt = 1;
      attempt <= EPORTAL_OAKLOUDS_MAX_ATTEMPTS;
      attempt += 1
    ) {
      const { status: modStatus, failure: modFailure } =
        await gotoEportalWithRetry(page, moduleUrl("ais"), {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });

      if (modFailure) {
        throw createUpstreamUnavailableError(modFailure);
      }

      const waitOutcome = await waitForAisNavigationOrEarlyExit(page, aisAuth);

      if (waitOutcome.kind === "ais") {
        aisReady = true;
        break;
      }

      if (waitOutcome.kind === "expired") {
        aisAuth.assertValid();
      }

      if (waitOutcome.kind === "login") {
        const error = new Error(
          "Server ePortal 登入工作階段已過期，請重新登入。",
        );
        error.code = "EPORTAL_LOGIN_REQUIRED";
        throw error;
      }

      if (waitOutcome.kind === "upstream") {
        if (
          waitOutcome.failure?.retryable &&
          attempt < EPORTAL_OAKLOUDS_MAX_ATTEMPTS
        ) {
          console.log(
            `[portal-session] transient OAKlouds error during AIS launch, retrying (${attempt}/${EPORTAL_OAKLOUDS_MAX_ATTEMPTS})`,
          );
          await page.waitForTimeout?.(250);
          continue;
        }
        throw createUpstreamUnavailableError(waitOutcome.failure);
      }

      const postTimeoutFailure = await readEportalUpstreamFailure(
        page,
        modStatus,
      );
      if (postTimeoutFailure) {
        if (
          postTimeoutFailure.retryable &&
          attempt < EPORTAL_OAKLOUDS_MAX_ATTEMPTS
        ) {
          await page.waitForTimeout?.(250);
          continue;
        }
        throw createUpstreamUnavailableError(postTimeoutFailure);
      }

      if (isEportalLoginPath(page.url())) {
        const error = new Error(
          "Server ePortal 登入工作階段已過期，請重新登入。",
        );
        error.code = "EPORTAL_LOGIN_REQUIRED";
        throw error;
      }

      throw (
        waitOutcome.error ||
        new Error("Timed out waiting for AIS redirect.")
      );
    }

    if (!aisReady) {
      throw createUpstreamUnavailableError({
        code: "EPORTAL_UPSTREAM_UNAVAILABLE",
        message:
          "校方 ePortal 目前顯示服務異常或維護訊息，無法提供正常登入表單。請稍後重試。",
      });
    }

    aisAuth.assertValid();
    const managedContext = new Proxy(context, {
      get(target, property) {
        if (property === "close") {
          return async (...args) => {
            try {
              if (aisAuth.expired()) {
                await handleAisRejection(target, {
                  step: "page load",
                  rejection: aisAuth.rejection(),
                  cookies: savedAisCookies,
                });
              } else {
                await savePortalSessionCookies(target).catch(() => {});
              }
              return await closeContextSafely(target);
            } finally {
              await release();
            }
          };
        }

        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    return { context: managedContext, page, aisAuth };
  } catch (error) {
    if (aisAuth?.expired()) {
      await handleAisRejection(context, {
        step: "ePortal sign-in",
        rejection: aisAuth.rejection(),
        cookies: savedAisCookies,
      });
    }
    if (context) await closeContextSafely(context);
    await release();
    // AIS may have shown the expiry alert while navigation was waiting.
    aisAuth?.assertValid();
    throw error;
  }
}
