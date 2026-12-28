// The owner's own library account: loans, holds, fines and notices.
//
// The school's catalog signs patrons in through Microsoft 365. That login lives in
// its own Chromium profile, away from the ePortal one, because it can also reach
// school mail and files. Chromium is only started to sign in; the catalog then hands
// out a pass that lasts about a day and is kept in memory only.
//
// Passwords and verification codes are typed straight into Microsoft's page and are
// never stored or logged. Everything here is read-only.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeHtmlEntities } from "./library-parsers.js";
import {
  PRIMO_INSTITUTION,
  PRIMO_ORIGIN,
  PRIMO_VIEW,
  isPrimoRecordId,
  primoDetailPath,
} from "./library-primo.js";
import { cleanupStaleChromiumSingletonLocks } from "./portal-session.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LIBRARY_PROFILE_DIR = path.join(ROOT, ".library-profile");
const MARKER_FILE = "nutc-library-account.json";

const PRIMO_HOST = new URL(PRIMO_ORIGIN).hostname;
const MICROSOFT_LOGIN_HOST = "login.microsoftonline.com";
const ACCOUNT_API = `${PRIMO_ORIGIN}/primaws/rest/priv/myaccount`;
const ACCOUNT_PAGE = `${PRIMO_ORIGIN}/nde/account/overview?vid=${encodeURIComponent(PRIMO_VIEW)}&lang=zh-tw`;

export const LIBRARY_LOGIN_URL = `${PRIMO_ORIGIN}/primaws/suprimaExtLogin?${new URLSearchParams({
  authenticationProfile: "SAML",
  idpCode: "SAML",
  auth: "SAML",
  institution: PRIMO_INSTITUTION,
  view: PRIMO_VIEW,
  "target-url": ACCOUNT_PAGE,
  lang: "zh-tw",
  isSilent: "false",
})}`;

const LOGIN_TTL_MS = 10 * 60_000;
const LOGIN_IDLE_MS = 3 * 60_000;
const LOGIN_ACTION_WAIT_MS = 8_000;
const LOGIN_DOMAIN = "ad1.nutc.edu.tw";
// Steps slide in and out, so a new one counts only once it has stopped changing.
const LOGIN_STEP_SETTLE_MS = 600;
const CATALOG_LOGIN_WAIT_MS = 30_000;
const REFRESH_TIMEOUT_MS = 45_000;
// Microsoft shows its sign-in form for a moment even when it is about to pass.
const PROMPT_SETTLE_MS = 3_000;
const TOKEN_MARGIN_MS = 5 * 60_000;
const OVERVIEW_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 250;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function accountError(message, code, statusCode) {
  return Object.assign(new Error(message), { code, statusCode });
}

function hash(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest();
}

// ---------------------------------------------------------------------------
// The catalog's pass

/** Decode a catalog pass. Returns null for guests, expired or malformed passes. */
export function readPatronToken(raw, now = Date.now()) {
  const token = String(raw || "").replace(/^"|"$/g, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const expiresAt = Number(claims.exp) * 1000;
    if (!claims.userName || !claims.userGroup || claims.userGroup === "GUEST") return null;
    if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
    return { token, expiresAt };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Account data

function normalizeKeys(row) {
  const fields = new Map();
  for (const [key, value] of Object.entries(row || {})) {
    fields.set(key.toLowerCase().replace(/[^a-z0-9]/g, ""), value);
  }
  return (...names) => {
    for (const name of names) {
      const value = fields.get(name);
      if (typeof value !== "string" && typeof value !== "number") continue;
      const text = decodeHtmlEntities(String(value)).replace(/\s+/g, " ").trim();
      if (text) return text.slice(0, 300);
    }
    return "";
  };
}

/** `20270222` → `2027-02-22`; anything unexpected is shown as the school wrote it. */
export function parseIlsDate(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})-?(\d{2})-?(\d{2})(?!\d)/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : text;
}

function parseIlsTime(value) {
  const match = String(value || "").match(/^(\d{2}):?(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : "";
}

function taipeiDate(now) {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
}

function daysUntil(date, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const days = (Date.parse(date) - Date.parse(taipeiDate(now))) / 86_400_000;
  return Number.isFinite(days) ? Math.round(days) : null;
}

function rows(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return value && typeof value === "object" ? [value] : [];
}

function recordPath(field) {
  const id = field("mmsid", "recordid");
  return isPrimoRecordId(id) ? primoDetailPath(id) : "";
}

export function parseLoans(data, now = Date.now()) {
  return rows(data?.loans?.loan)
    .map((row) => {
      const field = normalizeKeys(row);
      const dueDate = parseIlsDate(field("duedate"));
      const dueTime = parseIlsTime(field("duehour"));
      const dueAt = Date.parse(`${dueDate}T${dueTime || "23:59"}:59+08:00`);
      return {
        title: field("title") || "（無題名）",
        author: field("author"),
        dueDate,
        dueTime,
        daysLeft: daysUntil(dueDate, now),
        overdue: Number.isFinite(dueAt) && dueAt < now,
        status: field("loanstatus"),
        location: [field("mainlocationname"), field("secondarylocationname")]
          .filter(Boolean)
          .join(" "),
        callNumber: field("callnumber"),
        loanDate: parseIlsDate(field("loandate")),
        renewUntil: parseIlsDate(field("maxrenewdate")),
        detailPath: recordPath(field),
      };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

const REQUEST_GROUPS = [
  ["holds", "hold", "預約"],
  ["bookings", "booking", "預訂"],
  ["ills", "ill", "館際合作"],
  ["photocopies", "photocopy", "複印"],
  ["cdls", "cdl", "數位借閱"],
  ["acqs", "acq", "推薦採購"],
];

export function parseRequests(data) {
  return REQUEST_GROUPS.flatMap(([group, key, type]) =>
    rows(data?.[group]?.[key]).map((row) => {
      const field = normalizeKeys(row);
      return {
        type,
        title: field("title", "requesttitle") || "（無題名）",
        author: field("author", "requestauthor"),
        status: field("requeststatus", "holdstatus"),
        ready: field("available") === "Y",
        pickup: field("pickuplocationname", "preferredpickuplocationname"),
        requestDate: parseIlsDate(field("requestdate", "requestcreationdate")),
        pickupBy: parseIlsDate(field("endholddate")),
        detailPath: recordPath(field),
      };
    }),
  );
}

export function parseFines(data) {
  return rows(data?.fines?.fine).map((row) => {
    const field = normalizeKeys(row);
    return {
      title: field("title"),
      description: field("description", "finedescription", "type"),
      status: field("finestatus"),
      date: parseIlsDate(field("finedate")),
      amount: field("finesum"),
    };
  });
}

export function parseNotices(data) {
  const groups = data?.blocksmessages || {};
  return [groups.blockmessage, groups.globalblocks]
    .flatMap((value) => (Array.isArray(value) ? value : value ? [value] : []))
    .map((row) =>
      typeof row === "string"
        ? row.replace(/\s+/g, " ").trim().slice(0, 300)
        : normalizeKeys(row)("text", "message", "blockmessage", "description", "value", "type"),
    )
    .filter(Boolean);
}

const SECTIONS = {
  loans: { path: "loans?type=active&lang=zh-tw", parse: parseLoans },
  requests: { path: "requests?lang=zh-tw", parse: parseRequests },
  fines: { path: "fines?lang=zh-tw", parse: parseFines },
  notices: { path: "blocks_messages?lang=zh-tw", parse: parseNotices },
};

/** The catalog answers a rejected pass with HTTP 200 and a failed status. */
function isRejectedPass(status, body) {
  if (status === 401 || status === 403) return true;
  return (
    body?.status === "failed" &&
    /(?:patron|institution) ID/i.test(String(body["reply-text"] || ""))
  );
}

// ---------------------------------------------------------------------------
// Reading Microsoft's sign-in page

/* Runs inside the page: list what the person can fill in or press. */
export function readLoginStepInPage(attribute) {
  const visible = (element) => {
    if (element.closest('[aria-hidden="true"]')) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity || 1) !== 0 &&
      rect.width > 1 &&
      rect.height > 1 &&
      rect.right > 0
    );
  };
  const clean = (value, max = 160) =>
    String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  const texts = (selector) =>
    [...document.querySelectorAll(selector)]
      .filter(visible)
      .map((element) => clean(element.innerText, 300))
      .filter((text, index, list) => text && list.indexOf(text) === index);
  const labelOf = (element) =>
    clean(
      element.labels?.[0]?.innerText ||
        element.getAttribute("aria-label") ||
        element.getAttribute("placeholder"),
    );

  for (const element of document.querySelectorAll(`[${attribute}]`)) {
    element.removeAttribute(attribute);
  }

  const fields = [...document.querySelectorAll("input")]
    .filter(visible)
    .map((element) => {
      const type = String(element.type || "text").toLowerCase();
      let kind = "";
      if (type === "password") kind = "password";
      else if (type === "checkbox") kind = "checkbox";
      else if (
        type === "tel" ||
        type === "number" ||
        element.name === "otc" ||
        element.autocomplete === "one-time-code"
      ) kind = "code";
      else if (type === "email" || element.name === "loginfmt") kind = "email";
      else if (type === "text") kind = "text";
      return { element, kind };
    })
    .filter((field) => field.kind)
    .slice(0, 6)
    .map(({ element, kind }, index) => {
      const key = `field-${index}`;
      element.setAttribute(attribute, key);
      return { key, kind, label: labelOf(element) };
    });

  // Hardware keys and "forgot password" pages cannot work through this window.
  const ignored = '#moreOptions, #cantAccessAccount, [data-test-id="signinOptions"]';
  const candidates = [
    ...document.querySelectorAll(
      'input[type="submit"], input[type="button"], button, [data-value], [data-test-id][role="button"], ' +
        "#signInAnotherWay, #idA_PWD_SwitchToPassword, #idA_PWD_SwitchToCredPicker",
    ),
  ].filter((element) => visible(element) && !element.matches(ignored) && !element.disabled);
  const choices = candidates
    .filter((element) => !candidates.some((other) => other !== element && other.contains(element)))
    .map((element) => ({
      element,
      label: clean(element.innerText || element.value || element.getAttribute("aria-label")),
    }))
    .filter(({ label }) => label && !/^(?:登入選項|Sign-in options)$/i.test(label))
    .slice(0, 10)
    .map(({ element, label }, index) => {
      const key = `choice-${index}`;
      element.setAttribute(attribute, key);
      return { key, label, primary: element.id === "idSIButton9" || element.type === "submit" };
    });

  return {
    heading: texts('[role="heading"]')[0] || clean(document.title),
    alerts: texts('[role="alert"], .alert-error, #usernameError, #passwordError').slice(0, 4),
    details: texts(
      '[id^="idDiv_SAOTC"][id$="_Description"], #idDiv_SAOTCAS_Description, .text-block-body, #KmsiDescription',
    ).slice(0, 3),
    displayNumber: texts("#idRichContext_DisplaySign")[0] || "",
    staySignedIn: Boolean(document.querySelector("#KmsiCheckboxField, #KmsiDescription")),
    fields,
    choices,
  };
}

/* Runs inside the page: the catalog keeps its pass in this tab's storage. */
export function readStoredTokenInPage() {
  return sessionStorage.getItem("primoExploreJwt") || "";
}

const STEP_ATTRIBUTE = "data-nutc-library-login";

function stepKind(step) {
  if (step.displayNumber) return "approve";
  if (step.staySignedIn) return "stay";
  const kinds = step.fields.map((field) => field.kind);
  for (const kind of ["password", "code", "email"]) if (kinds.includes(kind)) return kind;
  return "choose";
}

function pageHost(page) {
  try {
    return new URL(page.url()).hostname;
  } catch {
    return "";
  }
}

async function readLoginStep(page) {
  // Navigation can replace the page while it is being read; the next poll retries.
  const step = await page.evaluate(readLoginStepInPage, STEP_ATTRIBUTE).catch(() => null);
  if (!step || pageHost(page) !== MICROSOFT_LOGIN_HOST) return null;
  if (!step.fields.length && !step.choices.length && !step.displayNumber && !step.alerts.length) {
    return null;
  }
  // Microsoft disables its button while it checks what was sent.
  if (step.fields.length && !step.choices.length) return null;
  const { staySignedIn, ...visible } = step;
  const stepId = hash(
    JSON.stringify([
      step.heading,
      step.displayNumber,
      step.fields.map((field) => [field.kind, field.label]),
      step.choices.map((choice) => choice.label),
    ]),
  ).toString("base64url");
  return { ...visible, kind: stepKind(step), stepId };
}

async function readPageToken(page, now) {
  if (pageHost(page) !== PRIMO_HOST) return null;
  const raw = await page.evaluate(readStoredTokenInPage).catch(() => "");
  return readPatronToken(raw, now);
}

// ---------------------------------------------------------------------------
// Browser profile

async function openLibraryContext(profileDir) {
  await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
  await cleanupStaleChromiumSingletonLocks(profileDir).catch(() => {});
  const { chromium } = await import("playwright");
  return chromium.launchPersistentContext(profileDir, {
    headless: true,
    viewport: { width: 430, height: 860 },
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    timeout: 30_000,
  });
}

async function closeContext(context) {
  if (!context) return;
  let timer;
  await Promise.race([
    Promise.resolve().then(() => context.close()).catch(() => {}),
    new Promise((resolve) => {
      timer = setTimeout(() => {
        try {
          context.browser?.()?.process?.()?.kill?.("SIGKILL");
        } catch {}
        resolve();
      }, 7_500);
      timer.unref?.();
    }),
  ]);
  clearTimeout(timer);
}

// ---------------------------------------------------------------------------
// Service

/** School accounts share one domain, so typing it is optional. */
export function withLoginDomain(value) {
  const account = String(value ?? "").trim();
  return !account || account.includes("@") ? account : `${account}@${LOGIN_DOMAIN}`;
}

export function createLibraryAccount({
  profileDir = LIBRARY_PROFILE_DIR,
  openContext = openLibraryContext,
  fetchFn = (...args) => fetch(...args),
  now = () => Date.now(),
  timing = {},
} = {}) {
  const wait = {
    poll: POLL_MS,
    promptSettle: PROMPT_SETTLE_MS,
    refresh: REFRESH_TIMEOUT_MS,
    action: LOGIN_ACTION_WAIT_MS,
    settle: LOGIN_STEP_SETTLE_MS,
    catalog: CATALOG_LOGIN_WAIT_MS,
    ...timing,
  };
  const markerPath = path.join(profileDir, MARKER_FILE);

  let pass = null;
  let overview = null;
  let overviewInFlight = null;
  let refreshInFlight = null;
  let login = null;
  const openContexts = new Set();
  // Bumped on disconnect so work already under way cannot bring the account back.
  let generation = 0;

  // Chromium allows one process per profile, so everything that opens it takes turns.
  let profileQueue = Promise.resolve();
  function withProfile(task) {
    const run = profileQueue.then(task, task);
    profileQueue = run.catch(() => {});
    return run;
  }

  async function withContext(task) {
    const context = await openContext(profileDir);
    openContexts.add(context);
    try {
      return await task(context.pages()[0] || (await context.newPage()));
    } finally {
      openContexts.delete(context);
      await closeContext(context);
    }
  }

  async function readMarker() {
    try {
      const marker = JSON.parse(await fs.readFile(markerPath, "utf8"));
      return marker && typeof marker === "object" ? marker : null;
    } catch {
      return null;
    }
  }

  async function writeMarker(marker) {
    await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
    const temp = `${markerPath}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(marker), { mode: 0o600 });
    await fs.rename(temp, markerPath);
  }

  async function acceptToken(token) {
    pass = token;
    overview = null;
    const previous = await readMarker();
    const at = new Date(now()).toISOString();
    await writeMarker({ connectedAt: previous?.connectedAt || at, signedInAt: at, expired: false });
  }

  // ----- Signing in again without the person

  async function signInAgain() {
    const started = generation;
    return withProfile(async () => {
      if (started !== generation) {
        throw accountError("圖書館帳號已中斷連接。", "LIBRARY_ACCOUNT_NOT_CONNECTED", 409);
      }
      const result = await withContext(async (page) => {
        await page.goto(LIBRARY_LOGIN_URL, { waitUntil: "commit", timeout: 30_000 });
        const deadline = now() + wait.refresh;
        let promptSince = 0;
        while (now() < deadline) {
          const token = await readPageToken(page, now());
          if (token) return { token };
          const step = await readLoginStep(page);
          if (step) {
            promptSince ||= now();
            if (now() - promptSince >= wait.promptSettle) return { expired: true };
          } else {
            promptSince = 0;
          }
          await sleep(wait.poll);
        }
        // Slow or broken upstream: say so, but keep the saved login.
        throw accountError(
          "學校的登入系統沒有回應，請稍後再試。",
          "LIBRARY_ACCOUNT_TIMEOUT",
          504,
        );
      });
      if (started !== generation) {
        throw accountError("圖書館帳號已中斷連接。", "LIBRARY_ACCOUNT_NOT_CONNECTED", 409);
      }
      if (result.expired) {
        pass = null;
        await writeMarker({ ...(await readMarker()), expired: true });
        console.warn("[library-account] Microsoft 365 asked for a new login");
        throw accountError(
          "Microsoft 365 登入已過期，請重新連接。",
          "LIBRARY_ACCOUNT_EXPIRED",
          409,
        );
      }
      await acceptToken(result.token);
      return result.token.token;
    });
  }

  function hasPass() {
    return Boolean(pass) && pass.expiresAt - TOKEN_MARGIN_MS > now();
  }

  async function currentToken({ force = false } = {}) {
    if (!force && hasPass()) return pass.token;
    refreshInFlight ||= signInAgain().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  // ----- Account data

  async function fetchSection({ path: subPath, parse }, token) {
    let response;
    let body;
    try {
      response = await fetchFn(`${ACCOUNT_API}/${subPath}`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      body = await response.json().catch(() => null);
    } catch {
      throw accountError("學校館藏系統沒有回應。", "LIBRARY_ACCOUNT_UNAVAILABLE", 502);
    }
    if (isRejectedPass(response.status, body)) {
      throw accountError("學校館藏系統不接受目前的登入。", "LIBRARY_ACCOUNT_REJECTED", 502);
    }
    if (!response.ok || body?.status !== "ok") {
      throw accountError("學校館藏系統暫時無法提供資料。", "LIBRARY_ACCOUNT_UNAVAILABLE", 502);
    }
    return parse(body.data || {}, now());
  }

  async function fetchSections(token) {
    const names = Object.keys(SECTIONS);
    const settled = await Promise.allSettled(
      names.map((name) => fetchSection(SECTIONS[name], token)),
    );
    const rejected = settled.find((entry) => entry.reason?.code === "LIBRARY_ACCOUNT_REJECTED");
    if (rejected) throw rejected.reason;
    if (settled.every((entry) => entry.status === "rejected")) throw settled[0].reason;

    const data = { sectionErrors: {} };
    names.forEach((name, index) => {
      const entry = settled[index];
      data[name] = entry.status === "fulfilled" ? entry.value : [];
      if (entry.status === "rejected") data.sectionErrors[name] = entry.reason.message;
    });
    return data;
  }

  async function loadOverview() {
    const started = generation;
    let data;
    try {
      data = await fetchSections(await currentToken());
    } catch (error) {
      if (error?.code !== "LIBRARY_ACCOUNT_REJECTED") throw error;
      data = await fetchSections(await currentToken({ force: true }));
    }
    const result = { connected: true, expired: false, fetchedAt: new Date(now()).toISOString(), ...data };
    if (started === generation) overview = { at: now(), result };
    return result;
  }

  async function getOverview({ refresh = false } = {}) {
    const marker = await readMarker();
    if (!marker) return { connected: false, expired: false };
    if (marker.expired) return { connected: true, expired: true };
    if (!refresh && overview && now() - overview.at < OVERVIEW_TTL_MS) return overview.result;
    if (!hasPass() && login && !login.finished) {
      return { connected: true, expired: false, signingIn: true };
    }

    overviewInFlight ||= loadOverview().finally(() => {
      overviewInFlight = null;
    });
    try {
      return await overviewInFlight;
    } catch (error) {
      if (error?.code === "LIBRARY_ACCOUNT_EXPIRED") return { connected: true, expired: true };
      if (error?.code === "LIBRARY_ACCOUNT_NOT_CONNECTED") return { connected: false, expired: false };
      throw error;
    }
  }

  // ----- Signing in with the person

  function finishLogin(session, { error = null, complete = false } = {}) {
    if (session.finished) return;
    session.finished = true;
    session.complete = complete;
    session.error = error;
    clearTimeout(session.ttlTimer);
    clearTimeout(session.idleTimer);
    session.release();
  }

  function touchLogin(session) {
    clearTimeout(session.idleTimer);
    if (session.finished) return;
    session.idleTimer = setTimeout(() => finishLogin(session, { error: loginGone() }), LOGIN_IDLE_MS);
    session.idleTimer.unref?.();
  }

  function loginGone() {
    return accountError("登入視窗已關閉，請重新開始。", "LIBRARY_LOGIN_CLOSED", 410);
  }

  async function runLogin(session) {
    await withProfile(async () => {
      if (session.finished) return;
      await withContext(async (page) => {
        if (session.finished) return;
        await page.goto(LIBRARY_LOGIN_URL, { waitUntil: "commit", timeout: 30_000 });
        session.page = page;
        await session.released;
        session.page = null;
      });
    });
  }

  function startLogin() {
    if (login) finishLogin(login, { error: loginGone() });
    const token = crypto.randomBytes(32).toString("base64url");
    const session = {
      tokenHash: hash(token),
      generation,
      page: null,
      catalogSince: 0,
      finished: false,
      complete: false,
      error: null,
      queue: Promise.resolve(),
    };
    session.released = new Promise((resolve) => {
      session.release = resolve;
    });
    session.ttlTimer = setTimeout(() => finishLogin(session, { error: loginGone() }), LOGIN_TTL_MS);
    session.ttlTimer.unref?.();
    login = session;
    touchLogin(session);
    session.done = runLogin(session).catch((error) => {
      console.error("[library-account] login window failed:", error?.name || "Error");
      finishLogin(session, {
        error: accountError("無法開啟登入視窗，請稍後再試。", "LIBRARY_LOGIN_FAILED", 502),
      });
    });
    return { token, phase: "starting" };
  }

  function requireLogin(token) {
    if (!login || !token || !crypto.timingSafeEqual(hash(token), login.tokenHash)) throw loginGone();
    touchLogin(login);
    return login;
  }

  async function snapshot(session) {
    if (session.error) throw session.error;
    if (session.complete) return { phase: "complete" };
    const { page } = session;
    if (!page) return { phase: "starting" };

    const token = await readPageToken(page, now());
    if (token) {
      if (session.generation !== generation) throw loginGone();
      await acceptToken(token);
      finishLogin(session, { complete: true });
      return { phase: "complete" };
    }

    const host = pageHost(page);
    if (host === PRIMO_HOST) {
      session.catalogSince ||= now();
      if (now() - session.catalogSince < wait.catalog) return { phase: "loading" };
      finishLogin(session, {
        error: accountError(
          "Microsoft 365 登入成功，但學校館藏系統沒有接受這個帳號。",
          "LIBRARY_LOGIN_NOT_ACCEPTED",
          502,
        ),
      });
      throw session.error;
    }
    session.catalogSince = 0;
    if (host === MICROSOFT_LOGIN_HOST) {
      const step = await readLoginStep(page);
      return step ? { phase: "ready", step } : { phase: "loading" };
    }
    if (!host || host.endsWith(".microsoftonline.com")) return { phase: "loading" };
    finishLogin(session, {
      error: accountError(
        "Microsoft 要求額外的帳號設定，請先在一般瀏覽器登入學校館藏系統完成設定，再回來連接。",
        "LIBRARY_LOGIN_UNSUPPORTED",
        422,
      ),
    });
    throw session.error;
  }

  /** Polls and button presses touch the same page, so they run one at a time. */
  function inTurn(session, task) {
    const run = session.queue.then(task, task);
    session.queue = run.catch(() => {});
    return run;
  }

  async function getLoginState(token) {
    const session = requireLogin(token);
    return inTurn(session, () => snapshot(session));
  }

  async function applyLoginAction(token, action = {}) {
    const session = requireLogin(token);
    return inTurn(session, async () => {
      const before = await snapshot(session);
      // Never type into a page other than the one the person was looking at.
      if (before.phase !== "ready" || before.step.stepId !== action?.stepId) return before;

      const { page } = session;
      const target = (key) => page.locator(`[${STEP_ATTRIBUTE}="${key}"]`);
      const values = action.fields && typeof action.fields === "object" ? action.fields : {};
      const choice =
        before.step.choices.find((entry) => entry.key === action.choice) ||
        (action.choice ? null : before.step.choices.find((entry) => entry.primary));
      if (!choice) return before;

      try {
        // "Back" and similar buttons do not need what was typed.
        for (const field of choice.primary ? before.step.fields : []) {
          if (!Object.hasOwn(values, field.key)) continue;
          if (field.kind === "checkbox") {
            await target(field.key).setChecked(values[field.key] === true, { timeout: 5_000 });
          } else {
            const typed = String(values[field.key] ?? "").slice(0, 512);
            await target(field.key).fill(field.kind === "email" ? withLoginDomain(typed) : typed, {
              timeout: 5_000,
            });
          }
        }
        await target(choice.key).click({ timeout: 8_000 });
      } catch {
        // Playwright's message can quote the page, so it is not passed on.
        return snapshot(session);
      }

      const fingerprint = (state) =>
        JSON.stringify([state.phase, state.step?.stepId, state.step?.alerts]);
      const deadline = now() + wait.action;
      const unchanged = fingerprint(before);
      let state = before;
      let seen = unchanged;
      let seenSince = now();
      while (now() < deadline) {
        await sleep(wait.poll);
        state = await snapshot(session);
        if (state.phase === "complete") break;
        const current = fingerprint(state);
        if (current !== seen) {
          seen = current;
          seenSince = now();
        } else if (
          state.phase === "ready" &&
          current !== unchanged &&
          now() - seenSince >= wait.settle
        ) {
          break;
        }
      }
      return state;
    });
  }

  async function stopLogin(token) {
    finishLogin(requireLogin(token), { error: loginGone() });
    return { ok: true };
  }

  async function closeBrowsers() {
    if (login) finishLogin(login, { error: loginGone() });
    await Promise.allSettled([
      ...[...openContexts].map((context) => closeContext(context)),
      // A poll may be saving the login it just saw; let it finish first.
      login?.queue,
    ]);
  }

  /** Forget the account: closes the browser and deletes the saved Microsoft login. */
  async function disconnect() {
    generation += 1;
    pass = null;
    overview = null;
    await closeBrowsers();
    await withProfile(() => fs.rm(profileDir, { recursive: true, force: true, maxRetries: 3 }));
    pass = null;
    overview = null;
    return { connected: false, expired: false };
  }

  return {
    getOverview,
    startLogin,
    getLoginState,
    applyLoginAction,
    stopLogin,
    disconnect,
    shutdown: closeBrowsers,
  };
}

const libraryAccount = createLibraryAccount();

export function shutdownLibraryAccount() {
  return libraryAccount.shutdown();
}

// ---------------------------------------------------------------------------
// Routes

const PREFIX = "/api/library/account";

function loginToken(req) {
  return String(req.headers?.authorization || "").match(/^Bearer\s+(\S+)$/i)?.[1] || "";
}

/** Dispatch `/api/library/account*`. Returns true if handled. */
export async function handleLibraryAccountRequest(
  req,
  res,
  url,
  { sendJson, sendError, readJsonBody },
  account = libraryAccount,
) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) return false;

  const routes = {
    "GET ": () => account.getOverview({ refresh: url.searchParams.get("refresh") === "1" }),
    "POST /login": () => account.startLogin(),
    "GET /login": () => account.getLoginState(loginToken(req)),
    "POST /login/action": async () =>
      account.applyLoginAction(loginToken(req), await readJsonBody(req, 8 * 1024)),
    "POST /login/stop": () => account.stopLogin(loginToken(req)),
    "POST /disconnect": () => account.disconnect(),
  };
  const route = `${req.method} ${url.pathname.slice(PREFIX.length)}`;
  if (!Object.hasOwn(routes, route)) return false;

  // Other websites cannot send JSON here without the browser asking first.
  if (req.method === "POST" && !/^application\/json\b/i.test(req.headers?.["content-type"] || "")) {
    sendError(res, 415, "Expected a JSON request.", "LIBRARY_ACCOUNT_INVALID_REQUEST");
    return true;
  }

  try {
    sendJson(res, 200, await routes[route]());
  } catch (error) {
    const known = Number.isInteger(error?.statusCode);
    if (!known) console.error("[library-account] request failed:", error?.name || "Error");
    sendError(
      res,
      known ? error.statusCode : 500,
      known ? error.message : "圖書館帳號暫時無法使用，請稍後再試。",
      error?.code || "LIBRARY_ACCOUNT_ERROR",
    );
  }
  return true;
}
