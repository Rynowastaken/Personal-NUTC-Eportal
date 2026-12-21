import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { EPORTAL_ORIGIN, publicModules } from "./src/eportal.js";
import {
  clearActivityRelaySessions,
  proxyActivityRelay,
  startActivityRelay,
} from "./src/activity-relay.js";
import { askTutor, validateAiQuestion } from "./src/ai-tutor.js";
import {
  clearAisPortalCache,
  getAisAnnouncement,
  getAisAnnouncements,
  getAisCourseDetail,
  getAisOverview,
} from "./src/ais-portal.js";
import {
  clearClassScheduleCache,
  getClassSchedule,
} from "./src/class-schedule.js";
import {
  getWeekCalendar,
  scheduleDisplayWeekDateKeys,
} from "./src/holiday-calendar.js";
import {
  clearAbsenceListCache,
  getAbsenceList,
} from "./src/absence-list.js";
import {
  applyLoginBridgeAction,
  getLoginBridgeImage,
  getLoginBridgeState,
  getLoginBridgeSummary,
  shutdownLoginBridge,
  startLoginBridge,
  stopLoginBridge,
} from "./src/login-bridge.js";
import { createCloudflareAccessGuard } from "./src/cloudflare-access.js";
import { DashboardPreferenceStore } from "./src/dashboard-preferences.js";
import { createHitokotoService } from "./src/hitokoto-service.js";
import { PreferenceStore } from "./src/preference-store.js";
import { createServerUpdater } from "./src/server-update.js";
import { describeLoginBridgeError } from "./src/login-bridge-error.js";
import {
  clearTronclassSession,
  fetchTronclassJson,
  handleTronclassRequest,
  keepTronclassSessionAlive,
} from "./src/tronclass.js";
import {
  clearLibrarySession,
  handleLibraryRequest,
  keepLibrarySessionAlive,
  warmLibraryCatalog,
  warmLibraryWorkspace,
} from "./src/library-portal.js";
import { stampHtmlAssetRevision, staticCacheControl } from "./src/static-assets.js";
import {
  checkServerPortalStatus,
  createModuleHandoff,
  getPortalKeepaliveState,
  isSsoLoginEndpoint,
  logoutServerPortalSession,
  looksSelfContainedGetHandoff,
  shutdownPortalSessions,
  startPortalKeepalive,
  stopPortalKeepalive,
} from "./src/portal-session.js";
import { applyTronclassLanding } from "./src/tronclass-handoff.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");
const { updateServerFromGitPull, checkAndApplyRemoteUpdate } = createServerUpdater({
  rootDir: __dirname,
});
const autoUpdateEnabled =
  process.env.EPORTAL_AUTO_UPDATE_ON_RELOAD !== "0" &&
  !process.env.NODE_TEST_CONTEXT &&
  !process.execArgv.includes("--test");
const AUTO_UPDATE_DOCUMENT_PAGES = new Set([
  "index.html",
  "ais.html",
  "library.html",
  "tronclass.html",
  "exam-paper.html",
]);
const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 4174);
const serverInstanceId =
  crypto.randomUUID?.() || crypto.randomBytes(16).toString("hex");
const serverStartedAt = Date.now();
let restartScheduled = false;
let updateOperation = null;
let autoCheckInFlight = null;
let lastAutoCheckFinishedAt = 0;
let lastAutoCheckResult = null;
const preferenceStore = new PreferenceStore();
const dashboardPreferenceStore = new DashboardPreferenceStore();
const hitokotoService = createHitokotoService();
const launchJobs = new Map();
let aiAskInFlight = false;
const staticAssetCache = new Map();
const launchJobTtlMs = 2 * 60_000;
const keepaliveMinutes = Number(process.env.EPORTAL_KEEPALIVE_MINUTES ?? 4);
const loginBridgeTtlMinutes = Number(
  process.env.EPORTAL_LOGIN_BRIDGE_TTL_MINUTES ?? 15,
);
const cloudflareAccess = createCloudflareAccessGuard({
  enforce: /^(1|true|yes)$/i.test(
    String(process.env.CLOUDFLARE_ACCESS_ENFORCE || ""),
  ),
  teamDomain: process.env.CLOUDFLARE_ACCESS_TEAM_DOMAIN || "",
  audience: process.env.CLOUDFLARE_ACCESS_AUD || "",
});

function sendJson(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

function sendError(res, status, message, code) {
  sendJson(res, status, {
    error: message,
    ...(code ? { code } : {}),
  });
}

function buildProfileBusyPayload(error, customMessage) {
  const bridgeSummary = getLoginBridgeSummary();
  const isLoginBridge =
    bridgeSummary.active ||
    error?.owner === "login-bridge" ||
    error?.busyReason === "login-bridge";
  const busyReason = isLoginBridge ? "login-bridge" : "operation";
  const message =
    customMessage ||
    (isLoginBridge
      ? "伺服器 ePortal 正在進行登入作業，請完成或關閉登入頁後再試。"
      : "伺服器 ePortal 目前正在執行其他作業，請稍候再試。");
  return {
    error: message,
    code: "EPORTAL_PROFILE_BUSY",
    retryAfterMs: 3000,
    busyReason,
    loginBridge: bridgeSummary,
  };
}

function sendProfileBusyError(res, error, customMessage) {
  sendJson(res, 409, buildProfileBusyPayload(error, customMessage));
}

function sendPng(res, body) {
  res.writeHead(200, {
    "Content-Type": "image/png",
    "Content-Length": body.length,
    "Cache-Control": "no-store, private",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function sendBinaryImage(res, req, image) {
  const etag = image.updatedAt
    ? '"' +
      crypto
        .createHash("sha256")
        .update(`${image.contentType}:${image.updatedAt}`)
        .digest("base64url")
        .slice(0, 22) +
      '"'
    : "";
  const requestUrl = req.url
    ? new URL(req.url, `http://${req.headers?.host || "localhost"}`)
    : null;
  const versionMatches =
    Boolean(image.updatedAt) &&
    requestUrl?.searchParams.get("v") === image.updatedAt;
  const headers = {
    "Content-Type": image.contentType,
    "Cache-Control": versionMatches
      ? "private, max-age=31536000, immutable"
      : "private, max-age=300",
    ...(etag ? { ETag: etag } : {}),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
  if (etag && req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  headers["Content-Length"] = image.body.length;
  res.writeHead(200, headers);
  if (req.method === "HEAD") res.end();
  else res.end(image.body);
}

async function readJsonBody(req, limit = 64 * 1024) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      throw Object.assign(new Error("Request body is too large."), {
        statusCode: 413,
      });
    }
    chunks.push(chunk);
  }

  if (!chunks.length) return {};

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Invalid JSON body."), {
      statusCode: 400,
    });
  }
}

function bearerToken(req) {
  const value = String(req.headers.authorization || "");
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : "";
}

function redirect(res, location) {
  res.writeHead(302, {
    Location: location,
    "Cache-Control": "no-store, private",
    Pragma: "no-cache",
    Expires: "0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.end();
}

function escapeHtmlAttribute(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function sendPostHandoff(res, handoff) {
  const target = new URL(handoff.url);
  const nonce = crypto.randomBytes(18).toString("base64url");

  const fields = (handoff.fields || [])
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtmlAttribute(name)}" value="${escapeHtmlAttribute(value)}">`,
    )
    .join("\n");

  const body = Buffer.from(`<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Connecting…</title>
</head>
<body>
  <form id="handoff" method="post" enctype="${escapeHtmlAttribute(
    handoff.enctype || "application/x-www-form-urlencoded",
  )}" action="${escapeHtmlAttribute(target.toString())}">
    ${fields}
    <noscript><button type="submit">Continue</button></noscript>
  </form>
  <script nonce="${nonce}">document.getElementById("handoff").submit();</script>
</body>
</html>`);

  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store, private",
    Pragma: "no-cache",
    Expires: "0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${target.origin}; base-uri 'none'; frame-ancestors 'none'`,
  });
  res.end(body);
}

function contentType(filePath) {
  switch (path.extname(filePath).toLowerCase()) {
    case ".html": return "text/html; charset=utf-8";
    case ".css": return "text/css; charset=utf-8";
    case ".js": return "text/javascript; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    case ".svg": return "image/svg+xml";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".woff2": return "font/woff2";
    default: return "application/octet-stream";
  }
}

const COMPRESSIBLE_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".css",
  ".svg",
  ".json",
]);

function acceptsGzip(req) {
  const encoding = String(req.headers?.["accept-encoding"] || "");
  return /\bgzip\b/i.test(encoding);
}

async function loadStaticAsset(resolved, relative) {
  const cached = staticAssetCache.get(resolved);
  if (cached) return cached;

  const raw = await fsp.readFile(resolved);
  const extension = path.extname(resolved).toLowerCase();
  const body = extension === ".html"
    ? Buffer.from(stampHtmlAssetRevision(raw.toString("utf8"), serverInstanceId))
    : raw;
  const baseEtag = crypto
    .createHash("sha256")
    .update(body)
    .digest("base64url")
    .slice(0, 22);
  const gzip =
    COMPRESSIBLE_EXTENSIONS.has(extension) && body.length >= 1024
      ? zlib.gzipSync(body)
      : null;
  const useGzip = gzip && gzip.length < body.length;
  const asset = {
    body,
    gzip: useGzip ? gzip : null,
    contentType: contentType(resolved),
    cacheControl: staticCacheControl(relative, extension),
    etag: `"${baseEtag}"`,
    gzipEtag: useGzip ? `"${baseEtag}-gz"` : null,
  };

  staticAssetCache.set(resolved, asset);
  return asset;
}

const DEFAULT_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
// The TronClass pages frame material previews from this origin and lecture
// videos from YouTube.
const TRONCLASS_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' https://www.youtube.com https://s.ytimg.com; img-src 'self' data: blob: https://i.ytimg.com; connect-src 'self'; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'none'; frame-ancestors 'none'";
// Exam Paper Studio allows Google Fonts (with local CJK serif fallbacks) and
// strictly keeps scripts same-origin via vendored jsPDF/html2canvas bundles.
const EXAM_PAPER_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; script-src 'self'; img-src 'self' data: blob:; connect-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'";

async function serveStatic(req, res, pathname, { csp = DEFAULT_CSP, requestUrl: providedRequestUrl = null } = {}) {
  const relative =
    pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(publicDir, relative);

  if (
    resolved !== publicDir &&
    !resolved.startsWith(`${publicDir}${path.sep}`)
  ) {
    sendError(res, 403, "Forbidden.");
    return;
  }

  try {
    const asset = await loadStaticAsset(resolved, relative);
    if (
      autoUpdateEnabled &&
      req.method === "GET" &&
      AUTO_UPDATE_DOCUMENT_PAGES.has(relative)
    ) {
      const requestUrl =
        providedRequestUrl ||
        new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
      if (shouldTriggerAutoUpdateForPage(req, requestUrl, relative)) {
        void triggerAutoUpdateCheck({ force: true });
      }
    }
    const useGzip = Boolean(asset.gzip && acceptsGzip(req));
    const etag = useGzip ? asset.gzipEtag : asset.etag;
    const payload = useGzip ? asset.gzip : asset.body;
    const headers = {
      "Content-Type": asset.contentType,
      "Content-Length": payload.length,
      "Cache-Control": asset.cacheControl,
      ETag: etag,
      ...(asset.gzip ? { Vary: "Accept-Encoding" } : {}),
      ...(useGzip ? { "Content-Encoding": "gzip" } : {}),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": csp,
    };

    if (req.headers["if-none-match"] === etag) {
      delete headers["Content-Length"];
      res.writeHead(304, headers);
      res.end();
      return;
    }

    res.writeHead(200, headers);
    if (req.method === "HEAD") res.end();
    else res.end(payload);
  } catch {
    sendError(res, 404, "Not found.");
  }
}

function handleBridgeError(res, error) {
  if (error?.code === "EPORTAL_UPSTREAM_UNAVAILABLE") {
    sendError(res, 503, error.message, error.code);
    return true;
  }

  if (error?.code === "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED") {
    sendError(res, 401, error.message, error.code);
    return true;
  }

  if (error?.code === "EPORTAL_LOGIN_BRIDGE_NOT_FOUND") {
    sendError(res, 404, error.message, error.code);
    return true;
  }

  if (error?.code === "EPORTAL_LOGIN_BRIDGE_UNSUPPORTED") {
    sendError(res, 422, error.message, error.code);
    return true;
  }

  if (error?.code === "EPORTAL_PROFILE_BUSY") {
    sendProfileBusyError(res, error);
    return true;
  }

  // Leave input validation to the shared HTTP handler (400/413 etc.).
  if (Number.isInteger(error?.statusCode) &&
      error.statusCode >= 400 && error.statusCode < 500) return false;

  // Unexpected Playwright errors, including bridge startup failures, must
  // reach the browser as safe, actionable diagnostics rather than a bare 500.
  // The original details stay server-side (see [login-bridge] startup logs).
  console.error("[login-bridge] API request failed:", error?.code || "UNCLASSIFIED", error?.name || "Error");
  const diagnostic = describeLoginBridgeError(error);
  if (diagnostic.code === "EPORTAL_PROFILE_BUSY") {
    sendProfileBusyError(res, error, diagnostic.message);
    return true;
  }
  sendError(res, diagnostic.status, diagnostic.message, diagnostic.code);
  return true;
}

function moduleForLaunch(moduleId) {
  return publicModules().find((entry) => entry.id === moduleId) || null;
}

function updateLaunchJob(job, stage, detail) {
  job.stage = stage;
  job.detail = detail;
  job.updatedAt = new Date().toISOString();
}

function launchTargetLabel(rawUrl) {
  try {
    const target = new URL(rawUrl, "http://local.invalid");
    if (target.hostname === "local.invalid") return "local relay";
    return target.hostname;
  } catch {
    return "target system";
  }
}

function serializeLaunchJob(job) {
  return {
    id: job.id,
    state: job.state,
    stage: job.stage,
    detail: job.detail,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    elapsedMs: Math.max(0, Date.now() - job.startedAtMs),
    module: job.module,
    ...(job.target ? { target: job.target } : {}),
    ...(job.error ? { error: job.error } : {}),
  };
}

async function buildModuleLaunch(moduleId, onProgress, { target = "" } = {}) {
  let handoff = await createModuleHandoff(moduleId, {
    onProgress,
  });

  if (moduleId === "tronclass") {
    // A capture that only produced the school's SSO login page (rather than a
    // ticket) authenticates the server's session, not the student's browser;
    // fail with a clear message instead of opening that page for them.
    let handoffUrl = null;
    try {
      handoffUrl = handoff?.type === "get" ? new URL(handoff.url) : null;
    } catch {
      handoffUrl = null;
    }

    if (
      handoffUrl &&
      isSsoLoginEndpoint(handoffUrl) &&
      !looksSelfContainedGetHandoff(handoffUrl)
    ) {
      throw Object.assign(
        new Error(
          "ePortal handed over its SSO login page instead of a TronClass ticket.",
        ),
        { code: "EPORTAL_HANDOFF_SESSION_BOUND" },
      );
    }

    handoff = applyTronclassLanding(handoff, target);
  }

  if (moduleId === "activity") {
    onProgress?.({
      stage: "activity-relay",
      detail: "Preparing the local Activity relay for the captured handoff.",
    });
    const relay = await startActivityRelay(handoff);
    return {
      type: "get",
      url: relay.launchPath,
      target: "Activity relay",
    };
  }

  if (handoff?.type === "get") {
    return {
      type: "get",
      url: handoff.url,
      target: launchTargetLabel(handoff.url),
    };
  }

  if (handoff?.type === "post") {
    return {
      type: "post",
      url: handoff.url,
      fields: handoff.fields || [],
      enctype:
        handoff.enctype || "application/x-www-form-urlencoded",
      target: launchTargetLabel(handoff.url),
    };
  }

  throw Object.assign(
    new Error("ePortal returned an unsupported handoff type."),
    { code: "EPORTAL_HANDOFF_UNAVAILABLE" },
  );
}

const MAX_LAUNCH_JOBS = 32;

function deleteLaunchJob(id) {
  const job = launchJobs.get(id);
  if (!job) return;
  if (job.expiry) clearTimeout(job.expiry);
  launchJobs.delete(id);
}

function startModuleLaunchJob(moduleId, { target = "" } = {}) {
  const module = moduleForLaunch(moduleId);
  if (!module) {
    const error = new Error("Unknown ePortal module.");
    error.statusCode = 404;
    throw error;
  }

  const id = crypto.randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const job = {
    id,
    module: {
      id: module.id,
      shortName: module.shortName,
      name: module.name,
      description: module.description,
      icon: module.icon,
    },
    state: "running",
    stage: "queued",
    detail: "Launch request accepted by the Dashboard server.",
    startedAt: now,
    updatedAt: now,
    startedAtMs: Date.now(),
    result: null,
    target: null,
    error: null,
  };

  while (launchJobs.size >= MAX_LAUNCH_JOBS) {
    const oldestId = launchJobs.keys().next().value;
    if (oldestId === undefined) break;
    deleteLaunchJob(oldestId);
  }

  launchJobs.set(id, job);

  const expiry = setTimeout(() => {
    deleteLaunchJob(id);
  }, launchJobTtlMs);
  expiry.unref?.();
  job.expiry = expiry;

  void (async () => {
    try {
      const result = await buildModuleLaunch(moduleId, (progress) => {
        if (!launchJobs.has(id)) return;
        updateLaunchJob(
          job,
          progress?.stage || "working",
          progress?.detail || "Server-side launch work is in progress.",
        );
      }, { target });

      if (!launchJobs.has(id)) return;
      job.result = result;
      job.target = result.target || "target system";
      job.state = "ready";
      updateLaunchJob(
        job,
        "ready",
        "SSO handoff is ready. Transferring it to this browser.",
      );
    } catch (error) {
      if (!launchJobs.has(id)) return;
      job.state = "error";
      if (error?.code === "EPORTAL_PROFILE_BUSY") {
        const busyPayload = buildProfileBusyPayload(error);
        job.error = {
          message: busyPayload.error,
          code: busyPayload.code,
          retryAfterMs: busyPayload.retryAfterMs,
          busyReason: busyPayload.busyReason,
          loginBridge: busyPayload.loginBridge,
        };
        updateLaunchJob(job, "error", busyPayload.error);
      } else {
        job.error = {
          message: error?.message || "Module launch failed.",
          code: error?.code || "MODULE_LAUNCH_FAILED",
        };
        updateLaunchJob(
          job,
          "error",
          error?.message || "Module launch failed.",
        );
      }
    }
  })();

  return job;
}

function buildUpdateOperation(source = "manual", stage = "checking", detail = "檢查 Server 更新…") {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    source,
    state: "running",
    stage,
    detail,
    startedAt: now,
    updatedAt: now,
  };
}

async function finalizeUpdateOperation(operation, result) {
  operation.state = "restarting";
  operation.stage = "restarting";
  operation.detail = "更新成功，正在重新啟動 Server…";
  operation.updatedAt = new Date().toISOString();
  operation.result = result;

  stopPortalKeepalive();
  await shutdownLoginBridge();
  await shutdownPortalSessions();
  clearActivityRelaySessions();
  clearClassScheduleCache();
  clearAbsenceListCache();
  clearAisPortalCache();

  restartScheduled = true;
  // Give the browser time to receive one last progress response.
  setTimeout(restartServerProcess, 1100).unref();
}

function failUpdateOperation(operation, error) {
  console.error("In-site update failed:", error?.message || error);
  operation.state = "error";
  operation.stage = "error";
  operation.detail = error?.message || "Server 更新失敗。";
  operation.code = error?.code || "SERVER_UPDATE_FAILED";
  operation.updatedAt = new Date().toISOString();
}

function isPostUpdateLanding(requestUrl) {
  if (!requestUrl) return false;
  return (
    requestUrl.searchParams.get("build") === serverInstanceId &&
    Date.now() - serverStartedAt < 15_000
  );
}

function shouldTriggerAutoUpdateForPage(req, requestUrl, relative) {
  if (!autoUpdateEnabled || req.method !== "GET") return false;
  if (!AUTO_UPDATE_DOCUMENT_PAGES.has(relative)) return false;
  return !isPostUpdateLanding(requestUrl);
}

function triggerAutoUpdateCheck({ force = false, coalesceWindowMs = 4000 } = {}) {
  if (
    restartScheduled ||
    updateOperation?.state === "running" ||
    updateOperation?.state === "restarting"
  ) {
    return Promise.resolve({
      startedUpdate: true,
      operation: updateOperation,
    });
  }
  if (autoCheckInFlight) {
    return autoCheckInFlight.decisionPromise;
  }
  if (!autoUpdateEnabled) {
    return Promise.resolve({
      startedUpdate: false,
      checked: false,
      updated: false,
      state: "disabled",
    });
  }
  if (
    !force &&
    lastAutoCheckFinishedAt > 0 &&
    Date.now() - lastAutoCheckFinishedAt < coalesceWindowMs &&
    lastAutoCheckResult
  ) {
    return Promise.resolve(lastAutoCheckResult);
  }

  let resolveDecision;
  let decided = false;
  const finishDecision = (payload) => {
    if (decided) return;
    decided = true;
    resolveDecision(payload);
  };
  const decisionPromise = new Promise((resolve) => {
    resolveDecision = resolve;
  });

  let activeOp = null;
  const runPromise = (async () => {
    try {
      const result = await checkAndApplyRemoteUpdate({
        onUpdateFound() {
          activeOp = buildUpdateOperation("auto", "pulling", "偵測到新版本，正在取得最新程式碼…");
          updateOperation = activeOp;
          finishDecision({ startedUpdate: true, operation: activeOp });
        },
        onProgress({ stage, detail }) {
          if (!activeOp) return;
          activeOp.stage = stage;
          activeOp.detail = detail;
          activeOp.updatedAt = new Date().toISOString();
        },
      });

      if (activeOp && result?.restartRequired) {
        await finalizeUpdateOperation(activeOp, result);
        return;
      }

      const idleDecision = {
        startedUpdate: false,
        checked: Boolean(result?.checked),
        hasUpdate: Boolean(result?.hasUpdate),
        updated: false,
        currentCommit: result?.currentCommit || null,
        state: "up-to-date",
      };
      lastAutoCheckFinishedAt = Date.now();
      lastAutoCheckResult = idleDecision;
      finishDecision(idleDecision);
    } catch (error) {
      if (activeOp) {
        failUpdateOperation(activeOp, error);
      } else {
        const failedDecision = {
          startedUpdate: false,
          checked: false,
          hasUpdate: false,
          updated: false,
          state: "up-to-date",
          reason: error?.message || "Auto-update check failed.",
        };
        lastAutoCheckFinishedAt = Date.now();
        lastAutoCheckResult = failedDecision;
        finishDecision(failedDecision);
      }
    } finally {
      if (autoCheckInFlight?.decisionPromise === decisionPromise) {
        autoCheckInFlight = null;
      }
    }
  })();

  autoCheckInFlight = { decisionPromise, runPromise };
  return decisionPromise;
}

function restartServerProcess() {
  const restartMode = String(
    process.env.EPORTAL_RESTART_MODE ||
      (process.env.INVOCATION_ID ? "exit" : "self"),
  )
    .trim()
    .toLowerCase();

  let finished = false;

  function finishRestart() {
    if (finished) return;
    finished = true;

    if (restartMode === "exit") {
      // systemd's generated unit uses Restart=on-failure. Exit with a
      // dedicated non-zero status so a dashboard restart request is treated
      // as restart-worthy, while a normal systemctl stop still stays stopped.
      process.exit(75);
      return;
    }

    try {
      const child = spawn(
        process.execPath,
        process.argv.slice(1),
        {
          cwd: __dirname,
          env: process.env,
          detached: true,
          stdio: "inherit",
        },
      );

      child.unref();
      setTimeout(() => process.exit(0), 60).unref();
    } catch (error) {
      restartScheduled = false;
      console.error("Could not restart NUTC Portal server:", error);

      if (!server.listening) {
        server.listen(port, host);
      }
    }
  }

  console.log("[debug] server restart requested");

  server.close(finishRestart);
  server.closeIdleConnections?.();

  setTimeout(() => {
    server.closeAllConnections?.();
  }, 1200).unref();

  setTimeout(finishRestart, 2500).unref();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(
    req.url || "/",
    `http://${req.headers.host || "localhost"}`,
  );

  try {
    if (
      req.method === "GET" &&
      (url.pathname === "/login" || url.pathname === "/login/")
    ) {
      await serveStatic(req, res, "/access-login.html");
      return;
    }

    const accessResult = await cloudflareAccess.verify(req);

    if (!accessResult.ok) {
      console.warn(
        `[access] rejected ${req.method} ${url.pathname}: ${accessResult.code}`,
      );

      if (
        !url.pathname.startsWith("/api/") &&
        cloudflareAccess.wantsHtml(req)
      ) {
        redirect(res, "/login");
      } else {
        sendError(
          res,
          accessResult.status || 401,
          accessResult.message || "Cloudflare Access authentication is required.",
          accessResult.code || "CF_ACCESS_REQUIRED",
        );
      }
      return;
    }

    req.cloudflareAccess = accessResult.payload;

    if (req.method === "GET" && url.pathname === "/auth/start") {
      redirect(res, "/");
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/access/session") {
      const payload = req.cloudflareAccess || {};
      sendJson(res, 200, {
        enforced: cloudflareAccess.enabled,
        authenticated: Boolean(req.cloudflareAccess),
        email:
          typeof payload.email === "string" ? payload.email : null,
        subject:
          typeof payload.sub === "string" ? payload.sub : null,
      });
      return;
    }

    if (url.pathname.startsWith("/activity-relay/")) {
      try {
        await proxyActivityRelay(req, res, url);
      } catch (error) {
        console.error(
          "Activity relay failed:",
          error?.message || error,
        );

        if (!res.headersSent) {
          sendError(
            res,
            502,
            error?.message || "Activity relay failed.",
            error?.code || "ACTIVITY_RELAY_UNAVAILABLE",
          );
        } else {
          res.end();
        }
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/server/status") {
      sendJson(res, 200, {
        instanceId: serverInstanceId,
        startedAt: serverStartedAt,
        restartScheduled,
        assetRevision: serverInstanceId,
        platform: process.platform,
        arch: process.arch,
        authMode: cloudflareAccess.enabled
          ? "cloudflare-access-jwt"
          : "cloudflare-access-delegated",
        cloudflareAccess: cloudflareAccess.publicInfo(),
        eportalSessionMode: "server-playwright-and-client-browser",
        eportalOrigin: EPORTAL_ORIGIN,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/debug/update/status") {
      sendJson(res, 200, {
        ...(updateOperation || { state: "idle", stage: "idle", detail: "" }),
        instanceId: serverInstanceId,
        restartScheduled,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/debug/update/auto") {
      if (isPostUpdateLanding(url) && !updateOperation) {
        sendJson(res, 200, {
          ok: true,
          state: "up-to-date",
          updated: false,
          skippedRecentRestart: true,
          instanceId: serverInstanceId,
        });
        return;
      }
      const decision = await triggerAutoUpdateCheck({ force: false });
      if (decision?.startedUpdate && decision.operation) {
        sendJson(res, 202, {
          ok: true,
          ...decision.operation,
          instanceId: serverInstanceId,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        state: decision?.state || "up-to-date",
        checked: Boolean(decision?.checked),
        hasUpdate: Boolean(decision?.hasUpdate),
        updated: Boolean(decision?.updated),
        instanceId: serverInstanceId,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/debug/update") {
      if (restartScheduled || updateOperation?.state === "running" ||
          updateOperation?.state === "restarting") {
        sendError(res, 409, "Update or restart already in progress.", "SERVER_UPDATE_IN_PROGRESS");
        return;
      }

      if (autoCheckInFlight) {
        await autoCheckInFlight.runPromise.catch(() => {});
        if (restartScheduled || updateOperation?.state === "running" ||
            updateOperation?.state === "restarting") {
          sendError(res, 409, "Update or restart already in progress.", "SERVER_UPDATE_IN_PROGRESS");
          return;
        }
      }

      // Respond *before* git, npm, and Vite run. A mobile proxy may disconnect
      // long requests even when the subprocess is still making progress.
      const operation = buildUpdateOperation("manual", "checking", "檢查 Server 更新…");
      updateOperation = operation;
      sendJson(res, 202, { ok: true, ...operation, instanceId: serverInstanceId });

      void (async () => {
        try {
          const result = await updateServerFromGitPull({
            onProgress({ stage, detail }) {
              operation.stage = stage;
              operation.detail = detail;
              operation.updatedAt = new Date().toISOString();
            },
          });

          await finalizeUpdateOperation(operation, result);
        } catch (error) {
          failUpdateOperation(operation, error);
        }
      })();
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/debug/restart") {
      if (updateOperation?.state === "running" || updateOperation?.state === "restarting") {
        sendError(res, 409, "Cannot restart while the frontend is rebuilding.", "SERVER_UPDATE_IN_PROGRESS");
        return;
      }
      if (restartScheduled) {
        sendJson(res, 202, {
          ok: true,
          restarting: true,
          instanceId: serverInstanceId,
        });
        return;
      }

      stopPortalKeepalive();
      await shutdownLoginBridge();
      await shutdownPortalSessions();
      clearActivityRelaySessions();
      clearClassScheduleCache();
      clearAbsenceListCache();
      clearAisPortalCache();

      restartScheduled = true;
      sendJson(res, 202, {
        ok: true,
        restarting: true,
        instanceId: serverInstanceId,
      });

      res.once("finish", () => {
        setTimeout(restartServerProcess, 120).unref();
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/portal-status") {
      const status = await checkServerPortalStatus();
      sendJson(res, 200, {
        ...status,
        keepalive: getPortalKeepaliveState(),
        loginBridge: getLoginBridgeSummary(),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/class-schedule") {
      try {
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        const schedule = await getClassSchedule({ force });
        const weekStart = scheduleDisplayWeekDateKeys(
          new Date(),
          schedule.periods,
        )[0];
        const calendar = await getWeekCalendar(
          new Date(`${weekStart}T12:00:00Z`),
          dashboardPreferenceStore.academicProgram(),
        );
        sendJson(res, 200, { ...schedule, calendar });
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);

        sendError(
          res,
          status,
          error?.message || "Unable to load class schedule.",
          error?.code || "CLASS_SCHEDULE_UNAVAILABLE",
        );
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/absence-list") {
      try {
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        sendJson(res, 200, await getAbsenceList({ force }));
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);

        sendError(
          res,
          status,
          error?.message || "Unable to load absence records.",
          error?.code || "ABSENCE_LIST_UNAVAILABLE",
        );
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/ais/overview") {
      try {
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        sendJson(res, 200, await getAisOverview({ force }));
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);
        sendError(
          res,
          status,
          error?.message || "Unable to load AIS.",
          error?.code || "AIS_UNAVAILABLE",
        );
      }
      return;
    }

    const aisCourseMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/api\/ais\/course\/(\d+)$/);

    if (aisCourseMatch) {
      try {
        const sem = String(url.searchParams.get("sem") || "");
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        sendJson(
          res,
          200,
          await getAisCourseDetail({
            ccid: Number(aisCourseMatch[1]),
            sem,
            force,
          }),
        );
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);
        sendError(
          res,
          status,
          error?.message || "Unable to load the AIS course.",
          error?.code || "AIS_COURSE_UNAVAILABLE",
        );
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/ais/announcements") {
      try {
        const page = Math.max(
          1,
          Math.min(999, Number(url.searchParams.get("page") || 1) || 1),
        );
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        sendJson(res, 200, await getAisAnnouncements({ page, force }));
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);
        sendError(
          res,
          status,
          error?.message || "Unable to load AIS announcements.",
          error?.code || "AIS_ANNOUNCEMENTS_UNAVAILABLE",
        );
      }
      return;
    }

    const aisAnnouncementMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/api\/ais\/announcements\/(\d+)$/);
    if (aisAnnouncementMatch) {
      try {
        const force = /^(1|true|yes)$/i.test(
          String(url.searchParams.get("refresh") || ""),
        );
        sendJson(
          res,
          200,
          await getAisAnnouncement(Number(aisAnnouncementMatch[1]), { force }),
        );
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }
        const status =
          error?.statusCode ||
          (error?.code === "EPORTAL_LOGIN_REQUIRED" ? 401 : 502);
        sendError(
          res,
          status,
          error?.message || "Unable to load the AIS announcement.",
          error?.code || "AIS_ANNOUNCEMENT_UNAVAILABLE",
        );
      }
      return;
    }

    if (
      await handleLibraryRequest(
        req,
        res,
        url,
        { sendJson, sendError, readJsonBody },
        { favoritesStore: dashboardPreferenceStore },
      )
    ) {
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/portal-logout") {
      try {
        const result = await logoutServerPortalSession();
        clearActivityRelaySessions();
        clearClassScheduleCache();
        clearAbsenceListCache();
        clearAisPortalCache();
        await clearTronclassSession();
        await clearLibrarySession();
        sendJson(res, 200, result);
      } catch (error) {
        if (error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, error);
          return;
        }

        throw error;
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/login-bridge/status") {
      sendJson(res, 200, getLoginBridgeSummary());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/login-bridge/start") {
      try {
        const body = await readJsonBody(req, 8 * 1024);
        if (body.force !== undefined && typeof body.force !== "boolean") {
          sendError(res, 400, "force must be a boolean.");
          return;
        }
        if (body.attach !== undefined && typeof body.attach !== "boolean") {
          sendError(res, 400, "attach must be a boolean.");
          return;
        }
        const started = await startLoginBridge({
          ttlMinutes: loginBridgeTtlMinutes,
          force: body.force === true,
          attach: body?.attach !== false,
        });
        if (started?.attached !== true) {
          clearClassScheduleCache();
          clearAbsenceListCache();
          clearAisPortalCache();
        }
        sendJson(res, 200, started);
      } catch (error) {
        if (handleBridgeError(res, error)) return;
        throw error;
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/login-bridge/state") {
      try {
        const state = await getLoginBridgeState(bearerToken(req));
        if (state?.complete === true) {
          void warmLibraryWorkspace({ bootstrapFromPortal: true }).catch(() => {});
        }
        sendJson(res, 200, state);
      } catch (error) {
        if (handleBridgeError(res, error)) return;
        throw error;
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/login-bridge/action") {
      try {
        const body = await readJsonBody(req, 32 * 1024);
        const result = await applyLoginBridgeAction(bearerToken(req), body);
        if (result?.complete === true) {
          void warmLibraryWorkspace({ bootstrapFromPortal: true }).catch(() => {});
        }
        sendJson(res, 200, result);
      } catch (error) {
        if (handleBridgeError(res, error)) return;
        throw error;
      }
      return;
    }

    const bridgeImageMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/api\/login-bridge\/image\/(image-\d+)$/);

    if (bridgeImageMatch) {
      try {
        sendPng(
          res,
          await getLoginBridgeImage(
            bearerToken(req),
            bridgeImageMatch[1],
          ),
        );
      } catch (error) {
        if (handleBridgeError(res, error)) return;
        throw error;
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/login-bridge/stop") {
      try {
        sendJson(res, 200, await stopLoginBridge(bearerToken(req)));
      } catch (error) {
        if (handleBridgeError(res, error)) return;
        throw error;
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/modules") {
      sendJson(res, 200, { modules: publicModules() });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/hitokoto") {
      const quote = await hitokotoService.getQuote();
      sendJson(res, 200, quote, { "Cache-Control": "no-store" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/preferences") {
      sendJson(res, 200, dashboardPreferenceStore.get());
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/custom-links"
    ) {
      const body = await readJsonBody(req);
      const saved = await dashboardPreferenceStore.addCustomLink(body);
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }

    const customLinkMatch = url.pathname.match(
      /^\/api\/preferences\/custom-links\/([0-9a-f-]{36})$/i,
    );
    if (customLinkMatch && req.method === "PATCH") {
      const body = await readJsonBody(req);
      const saved = await dashboardPreferenceStore.updateCustomLink(
        customLinkMatch[1], body,
      );
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }
    if (customLinkMatch && req.method === "DELETE") {
      const saved = await dashboardPreferenceStore.removeCustomLink(
        customLinkMatch[1],
      );
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/hitokoto"
    ) {
      const body = await readJsonBody(req);
      const saved = await dashboardPreferenceStore.setHitokotoSettings(body);
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/academic-program"
    ) {
      const body = await readJsonBody(req);
      const saved = await dashboardPreferenceStore.setAcademicProgram(body.academicProgram);
      const calendar = await getWeekCalendar(new Date(), saved.academicProgram);
      sendJson(res, 200, { ok: true, ...saved, calendar });
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/ai"
    ) {
      const body = await readJsonBody(req);
      const saved = await dashboardPreferenceStore.setAiSettings(body);
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }

    if (
      req.method === "PUT" &&
      url.pathname === "/api/preferences/pinned-modules"
    ) {
      const body = await readJsonBody(req);
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        !Object.hasOwn(body, "pinnedModules")
      ) {
        sendError(res, 400, "pinnedModules is required.");
        return;
      }
      const allowedIds = new Set(publicModules().map((module) => module.id));
      const saved = await dashboardPreferenceStore.setPinnedModules(
        body.pinnedModules,
        allowedIds,
      );
      sendJson(res, 200, { ok: true, ...saved });
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/account"
    ) {
      const body = await readJsonBody(req, 3 * 1024 * 1024);
      const saved = await dashboardPreferenceStore.setAccount(body);
      sendJson(res, 200, {
        ok: true,
        ...saved,
      });
      return;
    }

    if (
      req.method === "POST" &&
      url.pathname === "/api/preferences/background"
    ) {
      const body = await readJsonBody(req, 9 * 1024 * 1024);
      const saved = await dashboardPreferenceStore.setBackground(body);
      sendJson(res, 200, {
        ok: true,
        ...saved,
      });
      return;
    }

    if (
      req.method === "GET" &&
      url.pathname === "/api/preferences/avatar"
    ) {
      const image = await dashboardPreferenceStore.readAvatar();
      if (!image) {
        sendError(res, 404, "Account picture not configured.");
        return;
      }
      sendBinaryImage(res, req, image);
      return;
    }

    if (
      req.method === "GET" &&
      url.pathname === "/api/preferences/background"
    ) {
      const image = await dashboardPreferenceStore.readBackground();
      if (!image) {
        sendError(res, 404, "Background not configured.");
        return;
      }
      sendBinaryImage(res, req, image);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/ai/status") {
      const config = dashboardPreferenceStore.aiConfig();
      sendJson(res, 200, {
        enabled: config.enabled,
        configured: Boolean(config.apiKey),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/ai/ask") {
      const body = await readJsonBody(req, 128 * 1024);
      const examId = Number(body?.examId);
      if (!Number.isInteger(examId) || examId <= 0) {
        sendError(res, 400, "examId must be a positive integer.");
        return;
      }

      if (aiAskInFlight) {
        sendError(
          res,
          429,
          "AI 助手正在回答上一題，請稍後再試。",
          "AI_BUSY",
        );
        return;
      }

      aiAskInFlight = true;
      try {
        const config = dashboardPreferenceStore.aiConfig();
        if (!config.enabled || !config.apiKey) {
          sendError(
            res,
            409,
            "AI 助手尚未設定，請到網站設定 → AI 助手填入 provider 與金鑰。",
            "AI_NOT_CONFIGURED",
          );
          return;
        }

        let exam;
        try {
          exam = await fetchTronclassJson(`/api/exams/${examId}`);
        } catch (error) {
          console.error(
            "[ai-tutor] exam check failed:",
            error?.code || "UNCLASSIFIED",
          );
          sendError(
            res,
            502,
            "無法確認測驗資訊，請稍後再試。",
            "AI_EXAM_CHECK_FAILED",
          );
          return;
        }

        if (exam?.is_practice_mode !== true) {
          sendError(res, 403, "AI 助手只適用於練習測驗。", "AI_PRACTICE_ONLY");
          return;
        }

        const answer = await askTutor(
          config,
          validateAiQuestion(body?.question),
          { history: body?.history },
        );
        sendJson(res, 200, { answer });
      } catch (error) {
        // A rejected question is a client error, not an upstream failure.
        const invalidRequest =
          Number.isInteger(error?.statusCode) &&
          error.statusCode >= 400 &&
          error.statusCode < 500;
        console.error(
          "[ai-tutor] request failed:",
          error?.code || error?.statusCode || "UNCLASSIFIED",
        );
        if (!res.headersSent) {
          sendError(
            res,
            invalidRequest ? error.statusCode : 502,
            error?.message || "AI 服務沒有回應，請稍後再試。",
            invalidRequest ? "AI_INVALID_REQUEST" : "AI_UPSTREAM",
          );
        }
      } finally {
        aiAskInFlight = false;
      }
      return;
    }

    const launchStartMatch =
      req.method === "POST" &&
      url.pathname.match(/^\/api\/launch\/([a-z0-9-]+)$/);

    if (launchStartMatch) {
      // A rebuilt TronClass page asks for a specific page (an exam, a
      // homework) so the handoff lands there instead of TronClass's home.
      let target = "";
      try {
        const body = await readJsonBody(req);
        if (typeof body?.to === "string") target = body.to;
      } catch {
        // A malformed optional body must not stop a plain launch.
      }

      const job = startModuleLaunchJob(launchStartMatch[1], { target });
      sendJson(res, 202, {
        ok: true,
        job: serializeLaunchJob(job),
      });
      return;
    }

    const launchStatusMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/api\/launch-job\/([a-f0-9]{32})$/);

    if (launchStatusMatch) {
      const job = launchJobs.get(launchStatusMatch[1]);
      if (!job) {
        sendError(res, 404, "Launch job not found or expired.");
        return;
      }

      sendJson(res, 200, {
        ok: true,
        job: serializeLaunchJob(job),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/sync") {
      sendJson(res, 200, preferenceStore.get());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sync") {
      const body = await readJsonBody(req);
      const saved = await preferenceStore.set(body);
      sendJson(res, 200, {
        ok: true,
        updatedAt: saved.updatedAt,
      });
      return;
    }

    const launchContinueMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/launch-job\/([a-f0-9]{32})\/continue$/);

    if (launchContinueMatch) {
      const job = launchJobs.get(launchContinueMatch[1]);

      if (!job) {
        sendError(res, 404, "Launch job not found or expired.");
        return;
      }

      if (job.state === "error") {
        if (job.error?.code === "EPORTAL_PROFILE_BUSY") {
          sendProfileBusyError(res, job.error, job.error.message);
          return;
        }
        sendError(
          res,
          502,
          job.error?.message || "Module launch failed.",
          job.error?.code,
        );
        return;
      }

      if (job.state !== "ready" || !job.result) {
        sendError(res, 409, "Launch handoff is not ready yet.");
        return;
      }

      const handoff = job.result;
      deleteLaunchJob(job.id);

      if (handoff.type === "get") {
        redirect(res, handoff.url);
        return;
      }

      if (handoff.type === "post") {
        sendPostHandoff(res, handoff);
        return;
      }

      sendError(res, 502, "Unsupported launch handoff type.");
      return;
    }

    const goMatch =
      req.method === "GET" &&
      url.pathname.match(/^\/go\/([a-z0-9-]+)$/);

    if (goMatch) {
      if (!moduleForLaunch(goMatch[1])) {
        sendError(res, 404, "Unknown ePortal module.");
        return;
      }

      await serveStatic(req, res, "/launch.html");
      return;
    }

    if (url.pathname === "/tronclass" || url.pathname.startsWith("/tronclass/")) {
      if (await handleTronclassRequest(req, res, url, { sendJson, sendError })) return;
      if (req.method === "GET" || req.method === "HEAD") {
        await serveStatic(req, res, "/tronclass.html", { csp: TRONCLASS_CSP });
        return;
      }
      sendError(res, 404, "Not found.");
      return;
    }

    if (url.pathname === "/ais" || url.pathname.startsWith("/ais/")) {
      if (req.method === "GET" || req.method === "HEAD") {
        await serveStatic(req, res, "/ais.html");
        return;
      }
      sendError(res, 404, "Not found.");
      return;
    }

    if (url.pathname === "/library" || url.pathname.startsWith("/library/")) {
      if (req.method === "GET" || req.method === "HEAD") {
        await serveStatic(req, res, "/library.html");
        return;
      }
      sendError(res, 404, "Not found.");
      return;
    }

    if (url.pathname === "/exam-paper" || url.pathname === "/exam-paper/") {
      if (req.method === "GET" || req.method === "HEAD") {
        await serveStatic(req, res, "/exam-paper.html", { csp: EXAM_PAPER_CSP });
        return;
      }
      sendError(res, 404, "Not found.");
      return;
    }

    if (url.pathname === "/favicon.ico") {
      res.writeHead(204, { "Cache-Control": "public, max-age=86400" });
      res.end();
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendError(res, 404, "API route not found.");
      return;
    }

    if (
      req.method === "GET" &&
      (url.pathname === "/server-login" ||
        url.pathname === "/server-login/")
    ) {
      await serveStatic(req, res, "/server-login.html");
      return;
    }

    await serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error("Request failed:", error?.message || error);

    if (!res.headersSent) {
      sendError(
        res,
        error?.statusCode || 500,
        error?.statusCode ? error.message : "Internal server error.",
      );
    } else {
      res.end();
    }
  }
});

await Promise.all([
  preferenceStore.init(),
  dashboardPreferenceStore.init(),
]);
const keepalive = startPortalKeepalive({
  intervalMinutes: keepaliveMinutes,
  onTick: async (status) => {
    const eportalValid = Boolean(status?.valid);
    await Promise.allSettled([
      keepLibrarySessionAlive({ eportalValid }),
      keepTronclassSessionAlive({ eportalValid }),
    ]);
  },
});

server.listen(port, host, () => {
  console.log(`NUTC Portal: http://${host}:${port}`);

  if (
    cloudflareAccess.enabled &&
    !["127.0.0.1", "::1", "localhost"].includes(host)
  ) {
    console.warn(
      "Production note: the Node listener is not loopback-only. For a direct Cloudflare-proxy deployment, set HOST=127.0.0.1 and put Caddy/nginx on public :443.",
    );
  }
  console.log(
    cloudflareAccess.enabled
      ? `Dashboard authentication: Cloudflare Access JWT enforced at origin (${cloudflareAccess.publicInfo().teamDomain}).`
      : "Dashboard authentication: delegated to Cloudflare Access; origin JWT enforcement is disabled.",
  );
  console.log(
    "Cloudflare Access pre-auth screen: /login (configure only this path as public/bypassed at the edge).",
  );
  console.log(
    "Server ePortal session: persistent Playwright profile at .eportal-profile/",
  );
  console.log(
    "Interactive server re-login: native HTML form bridge at /server-login/",
  );
  console.log(
    keepalive.enabled
      ? `ePortal keepalive: every ${keepalive.intervalMinutes} minute(s).`
      : "ePortal keepalive: disabled.",
  );
  void warmLibraryCatalog().then(() => warmLibraryWorkspace()).catch(() => {});
});

let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] received ${signal}, shutting down cleanly...`);

  stopPortalKeepalive();

  const forceExitTimer = setTimeout(() => {
    process.exit(0);
  }, 8_000);
  forceExitTimer.unref?.();

  try {
    await Promise.allSettled([
      shutdownLoginBridge(),
      shutdownPortalSessions(),
    ]);
  } finally {
    server.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
    server.closeIdleConnections?.();
  }
}

process.on("SIGTERM", () => {
  void gracefulShutdown("SIGTERM").catch(() => process.exit(1));
});

process.on("SIGINT", () => {
  void gracefulShutdown("SIGINT").catch(() => process.exit(1));
});
