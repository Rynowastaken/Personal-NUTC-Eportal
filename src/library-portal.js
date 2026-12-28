import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createModuleHandoff } from "./portal-session.js";
import { buildProfileBusyPayload } from "./profile-busy.js";
import {
  cleanBookDescription,
  decodeHtmlEntities,
  htmlToCleanParagraphs,
  normalizeIsbn,
  parseDatabasesList,
  parseEndnoteDownloads,
  parseLibraryPortalLinks,
  parseSanminProductDetail,
  sanminCoverUrlFromIsbn,
  stripBookstorePromo,
} from "./library-parsers.js";
import {
  CATALOG_FIELDS,
  CATALOG_PRESETS,
  CATALOG_SCOPES,
  CATALOG_SORTS,
  PRIMO_ACCOUNT_URL,
  PRIMO_HOME_URL,
  PRIMO_JOURNALS_URL,
  fetchPrimoAvailability,
  fetchPrimoFacets,
  fetchPrimoItem,
  fetchPrimoMarc,
  isPrimoRecordId,
  primoFilterFromTag,
  primoIdFromDetailPath,
  searchPrimoCatalog,
} from "./library-primo.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

export const LIBRARY_ORIGIN = "https://library.nutc.edu.tw";
const DATA_DIR = process.env.LIBRARY_DATA_DIR || path.join(ROOT, "data");
const SESSION_FILE = path.join(DATA_DIR, "library-session.json");
const CATALOG_CACHE_FILE = path.join(DATA_DIR, "library-catalog-cache.json");
const COVER_CACHE_DIR = path.join(DATA_DIR, "library-covers");

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const OVERVIEW_TTL_MS = 5 * 60_000;
const CATALOG_FRESH_TTL_MS = 10 * 60_000;
const CATALOG_STALE_TTL_MS = 6 * 60 * 60_000;
const FACET_TTL_MS = 30 * 60_000;
const AVAILABILITY_TTL_MS = 2 * 60_000;
const DATABASES_TTL_MS = 5 * 60_000;
const COVER_HIT_TTL_MS = 24 * 60 * 60_000;
const COVER_MISS_TTL_MS = 6 * 60 * 60_000;
const COVER_TRANSIENT_MISS_TTL_MS = 30_000;
const COVER_DISK_TTL_MS = 7 * 24 * 60 * 60_000;
const MAX_COVER_DISK_FILES = 500;
const MAX_COVER_CACHE_ENTRIES = 400;
const MAX_COVER_CACHE_BYTES = 32 * 1024 * 1024;
const MIN_COVER_BYTES = 400;
const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER_DISK_ENABLED =
  !process.env.NODE_TEST_CONTEXT && !process.execArgv.includes("--test");

export const ALLOWED_LIBRARY_HOSTS = new Set([
  "library.nutc.edu.tw",
  "lib1.nutc.edu.tw",
  "brs.nutc.edu.tw",
]);

export const COVER_ALLOWED_HOSTS = new Set([
  "cdnec.sanmin.com.tw",
  "books.google.com",
  "covers.openlibrary.org",
  "cover.openbd.jp",
  "static.findbook.com.tw",
  "www.kinokuniya.co.jp",
  "ndlsearch.ndl.go.jp",
]);

const GOOGLE_PLACEHOLDER_HASHES = new Set([
  "e3f8c414b288cbdf4e6d1e00eb6d3826157d10a5b5628b9318f726ea490eca12",
  "a9af512c1e52ed9cafd06b8f212bf13940976703ee3a38573df558e28ce31a21",
]);

const VALID_CATALOG_PAGE_SIZES = new Set([12, 24, 36, 48]);
const DEFAULT_CATALOG_PAGE_SIZE = 24;
const MAX_AVAILABILITY_IDS = 48;

// Waits between background checks for filters Primo has not finished counting.
const FACET_RETRY_DELAYS_MS = [1_500, 2_500, 4_000, 6_000];

const ROOM_BOOKING_URL = "https://libap.nutc.edu.tw/OrderRoom2026/SpaceLogin.aspx";

/** Public pages; each asks for its own login where one is needed. */
export const STATIC_OPEN_TARGETS = {
  catalog: PRIMO_HOME_URL,
  account: PRIMO_ACCOUNT_URL,
  rooms: ROOM_BOOKING_URL,
  "room-rules": "https://elib.nutc.edu.tw/p/404-1115-119659.php",
  "patron-rights": "https://libap.nutc.edu.tw/userconfirm2026/",
  "old-lists": "https://ntit.ent.sirsidynix.net/client/zh_TW/NUTC/search/mylists?",
  ejournals: PRIMO_JOURNALS_URL,
  summon: "https://nutc.summon.serialssolutions.com/",
  databases: `${LIBRARY_ORIGIN}/database/search/indexDB.asp`,
};

/** Destinations that still go through the library's own ePortal sign-in. */
export const SSO_OPEN_KEY_MAP = {
  orientation: "orientation",
  recommend: "recommend",
};

function libraryError(message, code, statusCode = 502) {
  return Object.assign(new Error(message), { code, statusCode });
}

function isAllowedLibraryUrl(url, { allowHttpLib1 = false } = {}) {
  if (!(url instanceof URL)) return false;
  if (url.protocol === "https:") {
    return ALLOWED_LIBRARY_HOSTS.has(url.hostname);
  }
  if (allowHttpLib1 && url.protocol === "http:") {
    return url.hostname === "lib1.nutc.edu.tw";
  }
  return false;
}

/**
 * Validate external cover thumbnail URLs against vetted HTTPS cover hosts.
 */
export function isAllowedCoverUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "https:" && COVER_ALLOWED_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function isAllowedCoverRedirectHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return (
    COVER_ALLOWED_HOSTS.has(host) ||
    host === "archive.org" ||
    host.endsWith(".archive.org") ||
    host.endsWith(".googleusercontent.com")
  );
}

function cleanTitleForCoverSearch(rawTitle = "") {
  return String(rawTitle || "")
    .replace(/\[(?:電子資源|錄影資料|視聽資料|微縮資料)\]/g, " ")
    .replace(/\s+\/[\s\S]*$/, "")
    .replace(/\s+=\s+[\s\S]*$/, "")
    .replace(/[：:]\s*[\s\S]{12,}$/, "")
    .replace(/[%#&?]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function cleanAuthorForCoverSearch(rawAuthor = "") {
  return String(rawAuthor || "")
    .replace(/\b\d{4}\s*-\s*(?:\d{4})?\b/g, " ")
    .replace(/\s*(?:著|作者|編著|主編|編譯|譯|繪|導演|作)\s*$/g, "")
    .replace(/[;；/].*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);
}

function toCoverProxyUrl(rawUrl, rawIsbn = "", rawTitle = "", rawAuthor = "") {
  const safeUrl = isAllowedCoverUrl(rawUrl) ? String(rawUrl).trim() : "";
  const isbn = normalizeIsbn(rawIsbn);
  const title = cleanTitleForCoverSearch(rawTitle);
  const author = cleanAuthorForCoverSearch(rawAuthor);
  if (!safeUrl && !isbn && !title) return "";
  const qs = new URLSearchParams();
  if (safeUrl) qs.set("url", safeUrl);
  if (isbn) qs.set("isbn", isbn);
  if (title) qs.set("title", title);
  if (author) qs.set("author", author);
  return `/api/library/cover?${qs.toString()}`;
}

// ---------------------------------------------------------------------------
// Bounded TTL caches + Cookie jar & catalog disk persistence

let jar = [];
let jarLoaded = false;
let sessionLinks = {};
let sessionInFlight = null;

let overviewCache = null;
let overviewInFlight = null;
let downloadsCache = null;
const catalogCache = new Map();
const catalogInFlight = new Map();
const facetCache = new Map();
const facetFillInFlight = new Set();
const availabilityCache = new Map();
const availabilityInFlight = new Map();
const googleCoverUrlCache = new Map();
const googleCoverInFlight = new Map();
const titleCoverUrlCache = new Map();
const coverImageCache = new Map();
let coverImageCacheBytes = 0;
const coverInFlight = new Map();
const coverHostCookies = new Map();
const coverHostWarmed = new Set();
const coverHostStates = new Map();
let coverDiskWriteCount = 0;
const bookEnrichmentCache = new Map();
const bookEnrichmentInFlight = new Map();
let catalogDiskLoaded = false;
let catalogDiskLoadPromise = null;
let catalogPersistTimer = null;
const itemDetailCache = new Map();
const marcCache = new Map();
const databasesCache = new Map();

function getCachedMap(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function setCachedMap(map, key, value, ttlMs, maxEntries) {
  if (map.has(key)) map.delete(key);
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

function setCatalogCacheEntry(key, value, freshUntil, staleUntil) {
  if (catalogCache.has(key)) catalogCache.delete(key);
  catalogCache.set(key, { value, freshUntil, staleUntil });
  while (catalogCache.size > 80) {
    const oldestKey = catalogCache.keys().next().value;
    catalogCache.delete(oldestKey);
  }
}

// 3: records come from Primo; older files hold items from the retired OPAC.
const CATALOG_CACHE_SCHEMA_VERSION = 3;

async function loadCatalogCacheFromDisk() {
  if (catalogDiskLoaded) return;
  if (catalogDiskLoadPromise) return catalogDiskLoadPromise;
  catalogDiskLoadPromise = (async () => {
    try {
      const parsed = JSON.parse(await fs.readFile(CATALOG_CACHE_FILE, "utf8"));
      if (parsed?.version !== CATALOG_CACHE_SCHEMA_VERSION) {
        return;
      }
      const now = Date.now();
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      for (const entry of entries) {
        if (
          !entry?.key ||
          !entry?.value ||
          !Number.isFinite(entry.staleUntil) ||
          entry.staleUntil <= now
        ) {
          continue;
        }
        const freshUntil = Number.isFinite(entry.freshUntil)
          ? entry.freshUntil
          : now + CATALOG_FRESH_TTL_MS;
        setCatalogCacheEntry(entry.key, entry.value, freshUntil, entry.staleUntil);
        if (Array.isArray(entry.value.facets) && entry.value.facets.length > 0) {
          const filterKey = String(entry.key).replace(/\|s\d+\|p\d+$/, "");
          setCachedMap(facetCache, filterKey, entry.value.facets, FACET_TTL_MS, 80);
        }
      }
    } catch {
      // Missing or invalid disk cache is non-fatal; cold requests populate it.
    } finally {
      catalogDiskLoaded = true;
      catalogDiskLoadPromise = null;
    }
  })();
  return catalogDiskLoadPromise;
}

function schedulePersistCatalogCache() {
  if (catalogPersistTimer) clearTimeout(catalogPersistTimer);
  catalogPersistTimer = setTimeout(() => {
    catalogPersistTimer = null;
    const now = Date.now();
    const entries = [...catalogCache.entries()]
      .filter(([, entry]) => entry.staleUntil > now)
      .slice(-24)
      .map(([key, entry]) => ({
        key,
        freshUntil: entry.freshUntil,
        staleUntil: entry.staleUntil,
        value: entry.value,
      }));
    void (async () => {
      try {
        await fs.mkdir(path.dirname(CATALOG_CACHE_FILE), { recursive: true, mode: 0o700 });
        const temp = `${CATALOG_CACHE_FILE}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(
          temp,
          JSON.stringify({
            version: CATALOG_CACHE_SCHEMA_VERSION,
            savedAt: new Date().toISOString(),
            entries,
          }),
          { mode: 0o600 },
        );
        await fs.rename(temp, CATALOG_CACHE_FILE);
      } catch {
        // Ignore non-critical disk cache persistence errors.
      }
    })();
  }, 1500);
  catalogPersistTimer.unref?.();
}

function parseSetCookie(line, url) {
  const [pair, ...attributes] = String(line || "")
    .split(";")
    .map((p) => p.trim());
  const idx = pair.indexOf("=");
  if (idx <= 0) return null;

  const cookie = {
    name: pair.slice(0, idx),
    value: pair.slice(idx + 1),
    domain: url.hostname.toLowerCase(),
    hostOnly: true,
    path: "/",
    expires: null,
  };

  for (const attr of attributes) {
    const [rawKey, ...rest] = attr.split("=");
    const key = rawKey.toLowerCase();
    const val = rest.join("=");
    if (key === "domain" && val) {
      const d = val.replace(/^\./, "").toLowerCase();
      if (url.hostname === d || url.hostname.endsWith(`.${d}`)) {
        cookie.domain = d;
        cookie.hostOnly = false;
      }
    } else if (key === "path" && val.startsWith("/")) {
      cookie.path = val;
    } else if (key === "max-age") {
      const secs = Number(val);
      if (Number.isFinite(secs)) cookie.expires = Date.now() + secs * 1000;
    } else if (key === "expires" && cookie.expires === null) {
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) cookie.expires = parsed;
    }
  }

  return cookie;
}

function storeResponseCookies(response, url) {
  const lines =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(Boolean);
  let changed = false;
  const now = Date.now();
  for (const line of lines) {
    const cookie = parseSetCookie(line, url);
    if (!cookie) continue;
    jar = jar.filter(
      (c) =>
        !(
          c.name === cookie.name &&
          c.domain === cookie.domain &&
          c.path === cookie.path
        ),
    );
    if (cookie.expires === null || cookie.expires > now) {
      jar.push(cookie);
    }
    changed = true;
  }
  return changed;
}

function cookieHeaderForUrl(url) {
  const now = Date.now();
  return jar
    .filter((c) => c.expires === null || c.expires > now)
    .filter((c) =>
      c.hostOnly
        ? url.hostname === c.domain
        : url.hostname === c.domain || url.hostname.endsWith(`.${c.domain}`),
    )
    .filter((c) => url.pathname.startsWith(c.path || "/"))
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

function hasHostCookies(hostname) {
  const now = Date.now();
  return jar.some(
    (c) =>
      (c.expires === null || c.expires > now) &&
      (urlHostMatches(hostname, c.domain)),
  );
}

function urlHostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

async function loadLibrarySessionFromDisk() {
  if (jarLoaded) return;
  jarLoaded = true;
  try {
    const parsed = JSON.parse(await fs.readFile(SESSION_FILE, "utf8"));
    if (Array.isArray(parsed?.cookies)) jar = parsed.cookies;
    if (parsed?.links && typeof parsed.links === "object") {
      sessionLinks = parsed.links;
    }
  } catch (error) {
    if (error?.code !== "ENOENT") {
      jar = [];
      sessionLinks = {};
    }
  }
}

let librarySessionPersistQueue = Promise.resolve();

async function persistLibrarySessionToDisk() {
  const pending = librarySessionPersistQueue.then(async () => {
    await fs.mkdir(path.dirname(SESSION_FILE), { recursive: true, mode: 0o700 });
    const temp = `${SESSION_FILE}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(
      temp,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        cookies: jar,
        links: sessionLinks,
      }),
      { mode: 0o600 },
    );
    try {
      await fs.rename(temp, SESSION_FILE);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  });
  librarySessionPersistQueue = pending.catch(() => {});
  return pending;
}

/**
 * Clear stored Library cookies, SSO links, and all in-memory caches.
 */
export async function clearLibrarySession() {
  jar = [];
  jarLoaded = true;
  sessionLinks = {};
  overviewCache = null;
  overviewInFlight = null;
  downloadsCache = null;
  catalogCache.clear();
  facetCache.clear();
  availabilityCache.clear();
  googleCoverUrlCache.clear();
  titleCoverUrlCache.clear();
  coverImageCache.clear();
  coverImageCacheBytes = 0;
  coverHostCookies.clear();
  coverHostWarmed.clear();
  coverHostStates.clear();
  bookEnrichmentCache.clear();
  itemDetailCache.clear();
  marcCache.clear();
  databasesCache.clear();
  await fs.rm(SESSION_FILE, { force: true }).catch(() => {});
}

async function httpRequestWithCookies(
  rawUrl,
  {
    method = "GET",
    headers = {},
    body = undefined,
    maxRedirects = 6,
    allowHttpLib1 = false,
    timeoutMs = 15_000,
    useCookies = true,
  } = {},
) {
  let current = new URL(rawUrl);
  if (!isAllowedLibraryUrl(current, { allowHttpLib1 })) {
    throw libraryError(
      `Disallowed library URL host: ${current.hostname}`,
      "LIBRARY_HOST_DISALLOWED",
      400,
    );
  }

  let currentMethod = method;
  let currentBody = body;
  let cookiesChanged = false;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const reqHeaders = {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
      ...headers,
    };
    if (useCookies) {
      const cookieHdr = cookieHeaderForUrl(current);
      if (cookieHdr) reqHeaders.Cookie = cookieHdr;
    }

    const res = await fetch(current, {
      method: currentMethod,
      headers: reqHeaders,
      body: currentBody,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (useCookies && storeResponseCookies(res, current)) {
      cookiesChanged = true;
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) return { response: res, finalUrl: current, cookiesChanged };
      const next = new URL(location, current);
      if (!isAllowedLibraryUrl(next, { allowHttpLib1 })) {
        return { response: res, finalUrl: current, externalRedirect: next, cookiesChanged };
      }
      void res.body?.cancel().catch(() => {});
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === "POST")) {
        currentMethod = "GET";
        currentBody = undefined;
      }
      current = next;
      continue;
    }

    return { response: res, finalUrl: current, cookiesChanged };
  }

  throw libraryError("Too many redirects from library server.", "LIBRARY_REDIRECT_LIMIT", 502);
}

// ---------------------------------------------------------------------------
// Authenticated SSO initialization (library.nutc.edu.tw)

function needsLibraryRelogin(finalUrl, html = "") {
  const pathLower = String(finalUrl?.pathname || "").toLowerCase();
  if (
    pathLower.includes("/sso/errorpage.aspx") ||
    pathLower.includes("/login") ||
    pathLower.includes("sess_exceed")
  ) {
    return true;
  }
  if (/Server Error in|Object reference not set|尚未登入|請先由eportal登入/i.test(html)) {
    return true;
  }
  return false;
}

let handoffProvider = () => createModuleHandoff("library");

/** @internal Test hook to avoid launching live Chromium against `.eportal-profile/`. */
export function __setHandoffProviderForTests(fn) {
  handoffProvider = typeof fn === "function" ? fn : () => createModuleHandoff("library");
}

async function establishLibrarySession() {
  await loadLibrarySessionFromDisk();
  const handoff = await handoffProvider();
  if (!handoff || handoff.type !== "get" || !handoff.url) {
    throw libraryError(
      "Unable to establish Library SSO handoff from ePortal.",
      "EPORTAL_HANDOFF_UNAVAILABLE",
      502,
    );
  }

  const { response: landingRes, finalUrl: landingUrl } =
    await httpRequestWithCookies(handoff.url, { maxRedirects: 8, timeoutMs: 20_000 });
  const landingHtml = await landingRes.text();

  if (needsLibraryRelogin(landingUrl, landingHtml)) {
    throw libraryError(
      "Library SSO handoff was rejected. Sign in to Server ePortal again.",
      "EPORTAL_LOGIN_REQUIRED",
      401,
    );
  }

  sessionLinks = {
    ...sessionLinks,
    ...parseLibraryPortalLinks(landingHtml, landingUrl.toString()),
  };
  await persistLibrarySessionToDisk().catch(() => {});
}

async function ensureLibrarySession({ forceRefresh = false } = {}) {
  await loadLibrarySessionFromDisk();
  if (
    !forceRefresh &&
    hasHostCookies("library.nutc.edu.tw") &&
    Object.keys(sessionLinks).length > 0
  ) {
    return;
  }

  if (!sessionInFlight) {
    sessionInFlight = establishLibrarySession().finally(() => {
      sessionInFlight = null;
    });
  }
  await sessionInFlight;
}

async function fetchAuthenticatedLibraryPage(url) {
  const load = async () => {
    const result = await httpRequestWithCookies(url, { maxRedirects: 8, timeoutMs: 18_000 });
    return { ...result, html: await result.response.text() };
  };

  await ensureLibrarySession();
  let page = await load();
  if (needsLibraryRelogin(page.finalUrl, page.html)) {
    await ensureLibrarySession({ forceRefresh: true });
    page = await load();
  }
  if (page.cookiesChanged) {
    await persistLibrarySessionToDisk().catch(() => {});
  }
  return page;
}

// ---------------------------------------------------------------------------
// Public fast HTTP catalog & databases endpoints

function normalizeCatalogItemForPublic(item) {
  return { ...item, coverProxyUrl: toCoverProxyUrl("", item.isbn, item.title, item.author) };
}

function normalizeGoogleThumbUrl(raw = "") {
  const clean = String(raw || "").trim().replace(/^http:\/\//i, "https://");
  if (!clean) return "";
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:" || parsed.hostname !== "books.google.com") {
      return "";
    }
    parsed.searchParams.set("zoom", "1");
    parsed.searchParams.delete("edge");
    return parsed.toString();
  } catch {
    return "";
  }
}

/**
 * Batch-resolve Google Books `viewapi` thumbnail URLs for ISBNs and share in-flight lookups.
 */
function warmGoogleBooksCovers(rawIsbns = []) {
  const normalized = [
    ...new Set(rawIsbns.map((x) => normalizeIsbn(x)).filter(Boolean)),
  ];
  const pending = normalized.filter(
    (isbn) =>
      getCachedMap(googleCoverUrlCache, isbn) === null &&
      !googleCoverInFlight.has(isbn),
  );
  if (!pending.length) return Promise.resolve();

  const batches = [];
  for (let i = 0; i < pending.length; i += 15) {
    const chunk = pending.slice(i, i + 15);
    const idPromises = new Map();
    const batchPromise = (async () => {
      const bibkeys = chunk.map((isbn) => `ISBN:${isbn}`).join(",");
      const url = `https://books.google.com/books?bibkeys=${encodeURIComponent(bibkeys)}&jscmd=viewapi`;
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
          signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) {
          for (const isbn of chunk) {
            setCachedMap(googleCoverUrlCache, isbn, "", 60_000, 1000);
          }
          return {};
        }
        const text = await res.text();
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
        const out = {};
        for (const isbn of chunk) {
          const thumbRaw = parsed?.[`ISBN:${isbn}`]?.thumbnail_url || "";
          const normalizedUrl = normalizeGoogleThumbUrl(thumbRaw);
          out[isbn] = normalizedUrl;
          setCachedMap(
            googleCoverUrlCache,
            isbn,
            normalizedUrl,
            COVER_MISS_TTL_MS,
            1000,
          );
        }
        return out;
      } catch {
        for (const isbn of chunk) {
          setCachedMap(googleCoverUrlCache, isbn, "", 60_000, 1000);
        }
        return {};
      }
    })();

    for (const isbn of chunk) {
      const p = batchPromise
        .then((map) => map[isbn] || "")
        .finally(() => {
          if (googleCoverInFlight.get(isbn) === idPromises.get(isbn)) {
            googleCoverInFlight.delete(isbn);
          }
        });
      idPromises.set(isbn, p);
      googleCoverInFlight.set(isbn, p);
    }
    batches.push(batchPromise);
  }
  return Promise.all(batches).then(() => {});
}

async function lookupGoogleBooksCover(isbn) {
  const cached = getCachedMap(googleCoverUrlCache, isbn);
  if (cached !== null) return cached;
  const existing = googleCoverInFlight.get(isbn);
  if (existing) return existing;
  await warmGoogleBooksCovers([isbn]);
  const after = getCachedMap(googleCoverUrlCache, isbn);
  if (after !== null) return after;
  const inflight = googleCoverInFlight.get(isbn);
  return inflight ? inflight : "";
}

function parseAvailabilityIds(rawIds = "") {
  const rawList = Array.isArray(rawIds)
    ? rawIds
    : String(rawIds || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  if (!rawList.length || rawList.length > MAX_AVAILABILITY_IDS) {
    throw libraryError(
      "Invalid catalog availability title ids.",
      "LIBRARY_INVALID_PARAM",
      400,
    );
  }
  const ids = [];
  const seen = new Set();
  for (const raw of rawList) {
    const id = String(raw || "").trim();
    if (!isPrimoRecordId(id)) {
      throw libraryError(
        "Invalid catalog availability title ids.",
        "LIBRARY_INVALID_PARAM",
        400,
      );
    }
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

async function fetchAvailabilityMap(ids) {
  const items = {};
  const waiting = [];
  const missing = [];
  for (const id of ids) {
    const cached = getCachedMap(availabilityCache, id);
    if (cached) items[id] = cached;
    else if (availabilityInFlight.has(id)) waiting.push(availabilityInFlight.get(id));
    else missing.push(id);
  }

  if (missing.length > 0) {
    const request = fetchPrimoAvailability(missing)
      .then((found) => {
        for (const [id, value] of Object.entries(found)) {
          setCachedMap(availabilityCache, id, value, AVAILABILITY_TTL_MS, 600);
        }
        return found;
      })
      .finally(() => {
        for (const id of missing) availabilityInFlight.delete(id);
      });
    for (const id of missing) availabilityInFlight.set(id, request);
    waiting.push(request);
  }

  for (const found of await Promise.all(waiting)) {
    for (const id of ids) {
      if (found[id]) items[id] = found[id];
    }
  }
  return items;
}

/**
 * Resolve current availability for up to 48 catalog record ids (used by the favourites page;
 * search results already carry theirs).
 */
export async function getLibraryCatalogAvailability(rawIds = "") {
  return { items: await fetchAvailabilityMap(parseAvailabilityIds(rawIds)) };
}

/**
 * Primo sometimes answers a first-time query before it has counted the filters.
 * Ask again in the background and add them to the cached result once they exist;
 * the page re-reads that result while `facetsPending` is set.
 */
function fillMissingFacets(result, criteria, filterKey) {
  if (facetFillInFlight.has(filterKey)) return;
  facetFillInFlight.add(filterKey);
  void (async () => {
    for (const delayMs of FACET_RETRY_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delayMs).unref?.());
      const facets =
        getCachedMap(facetCache, filterKey) || (await fetchPrimoFacets(criteria).catch(() => []));
      if (facets.length > 0) {
        setCachedMap(facetCache, filterKey, facets, FACET_TTL_MS, 80);
        result.facets = facets;
        break;
      }
    }
    result.facetsPending = false;
    schedulePersistCatalogCache();
  })().finally(() => {
    facetFillInFlight.delete(filterKey);
  });
}

function fetchCatalogPage({ meta, filterKey, cacheKey, cachedFacets }) {
  const existing = catalogInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    const found = await searchPrimoCatalog({ ...meta, q: meta.query });
    if (found.facets.length > 0) {
      setCachedMap(facetCache, filterKey, found.facets, FACET_TTL_MS, 80);
    }
    const facets = found.facets.length > 0 ? found.facets : cachedFacets || [];

    const items = found.items.map(normalizeCatalogItemForPublic);
    for (const { id, availabilityStatus } of items) {
      setCachedMap(availabilityCache, id, { availabilityStatus }, AVAILABILITY_TTL_MS, 600);
    }
    prefetchCatalogCovers(items);

    const result = {
      ...meta,
      page: found.page,
      totalResults: found.totalResults,
      totalPages: found.totalPages,
      truncated: found.truncated,
      facets,
      facetsPending: items.length > 0 && facets.length === 0,
      items,
    };
    if (result.facetsPending) fillMissingFacets(result, { ...meta, q: meta.query }, filterKey);

    const now = Date.now();
    setCatalogCacheEntry(
      cacheKey,
      result,
      now + CATALOG_FRESH_TTL_MS,
      now + CATALOG_STALE_TTL_MS,
    );
    schedulePersistCatalogCache();
    return result;
  })().finally(() => {
    catalogInFlight.delete(cacheKey);
  });

  catalogInFlight.set(cacheKey, promise);
  return promise;
}

/**
 * Search or browse the public NUTC catalog (Primo) with scope/facet tags and sorting.
 */
export async function searchLibraryCatalog({
  q = "",
  field = "ALL",
  scope = "ALL",
  preset = "",
  sort = "RE",
  tags = [],
  page = 1,
  pageSize = DEFAULT_CATALOG_PAGE_SIZE,
} = {}) {
  const cleanQ = String(q || "").trim().slice(0, 160);
  const upperField = String(field || "ALL").trim().toUpperCase();
  const upperScope = String(scope || "ALL").trim().toUpperCase();
  const upperPreset = String(preset || "").trim().toUpperCase();
  const upperSort = String(sort || "RE").trim().toUpperCase() || "RE";
  const pageNum = Math.max(1, Math.min(100_000, Number.parseInt(page, 10) || 1));

  let cleanPageSize = DEFAULT_CATALOG_PAGE_SIZE;
  if (pageSize !== undefined && pageSize !== null && String(pageSize).trim() !== "") {
    const rawSize = String(pageSize).trim();
    const parsedSize = /^\d+$/.test(rawSize) ? Number.parseInt(rawSize, 10) : Number.NaN;
    if (!VALID_CATALOG_PAGE_SIZES.has(parsedSize)) {
      throw libraryError("Unsupported catalog page size.", "LIBRARY_INVALID_PARAM", 400);
    }
    cleanPageSize = parsedSize;
  }

  if (!Object.hasOwn(CATALOG_FIELDS, upperField)) {
    throw libraryError("Unsupported catalog search field.", "LIBRARY_INVALID_PARAM", 400);
  }
  if (!Object.hasOwn(CATALOG_SCOPES, upperScope)) {
    throw libraryError("Unsupported catalog search scope.", "LIBRARY_INVALID_PARAM", 400);
  }
  if (!Object.hasOwn(CATALOG_PRESETS, upperPreset)) {
    throw libraryError("Unsupported catalog preset.", "LIBRARY_INVALID_PARAM", 400);
  }
  if (!Object.hasOwn(CATALOG_SORTS, upperSort)) {
    throw libraryError("Unsupported catalog sort order.", "LIBRARY_INVALID_PARAM", 400);
  }

  const rawTags = Array.isArray(tags) ? tags : tags ? [tags] : [];
  const cleanTags = [];
  const seenTags = new Set();
  for (const raw of rawTags) {
    const t = String(raw || "").trim();
    if (!t) continue;
    if (!primoFilterFromTag(t)) {
      throw libraryError("Invalid catalog facet tag.", "LIBRARY_INVALID_PARAM", 400);
    }
    if (!seenTags.has(t)) {
      seenTags.add(t);
      cleanTags.push(t);
      if (cleanTags.length >= 6) break;
    }
  }

  await loadCatalogCacheFromDisk();

  const filterKey = `${upperPreset}|${upperScope}|${upperField}|${upperSort}|${cleanTags.join("||")}|${cleanQ}`;
  const cacheKey = `${filterKey}|s${cleanPageSize}|p${pageNum}`;

  const meta = {
    query: cleanQ,
    field: upperField,
    scope: upperScope,
    preset: upperPreset,
    sort: upperSort,
    tags: cleanTags,
    page: pageNum,
    pageSize: cleanPageSize,
  };
  const entry = catalogCache.get(cacheKey);
  const cachedFacets = getCachedMap(facetCache, filterKey) || entry?.value.facets;
  const request = { meta, filterKey, cacheKey, cachedFacets };

  const now = Date.now();
  if (entry && now < entry.staleUntil) {
    catalogCache.delete(cacheKey);
    catalogCache.set(cacheKey, entry);
    prefetchCatalogCovers(entry.value.items);
    if (entry.value.facetsPending) {
      fillMissingFacets(entry.value, { ...meta, q: cleanQ }, filterKey);
    }
    if (now >= entry.freshUntil && !catalogInFlight.has(cacheKey)) {
      void fetchCatalogPage(request).catch(() => {});
    }
    return entry.value;
  }

  return fetchCatalogPage(request);
}

/**
 * Hydrate catalog disk cache and pre-warm the default browse-all view in background.
 */
export async function warmLibraryCatalog() {
  try {
    await loadCatalogCacheFromDisk();
    const defaultKey = `|ALL|ALL|RE||s${DEFAULT_CATALOG_PAGE_SIZE}|p1`;
    const entry = catalogCache.get(defaultKey);
    if (!entry || Date.now() >= entry.freshUntil) {
      await searchLibraryCatalog({
        q: "",
        field: "ALL",
        scope: "ALL",
        preset: "",
        sort: "RE",
        tags: [],
        page: 1,
        pageSize: DEFAULT_CATALOG_PAGE_SIZE,
      });
    } else {
      prefetchCatalogCovers(entry.value?.items);
    }
  } catch {
    // Warmup is best-effort and must never fail server startup.
  }
}

/**
 * Warm the catalog, database directory, and (when a saved session already exists)
 * the download list in the background right after server start.
 */
export async function warmLibraryWorkspace({ bootstrapFromPortal = false } = {}) {
  try {
    await Promise.allSettled([
      warmLibraryCatalog(),
      searchLibraryDatabases({ college: "全校" }),
    ]);

    await loadLibrarySessionFromDisk();
    if (bootstrapFromPortal || hasHostCookies("library.nutc.edu.tw")) {
      await getLibraryOverview();
    }
  } catch {
    // Warmup is best-effort and must never fail server startup.
  }
}

let libraryKeepaliveInFlight = null;

/**
 * Keep the library's own ASP.NET session (EndNote downloads, recommendations) warm
 * against its idle timeout. Catalog search needs no session.
 */
export async function keepLibrarySessionAlive({ eportalValid = false } = {}) {
  if (libraryKeepaliveInFlight) return libraryKeepaliveInFlight;
  libraryKeepaliveInFlight = (async () => {
    await loadLibrarySessionFromDisk();
    if (!hasHostCookies("library.nutc.edu.tw")) {
      return { refreshed: false, libraryValid: false };
    }

    try {
      const { response, finalUrl } = await httpRequestWithCookies(
        `${LIBRARY_ORIGIN}/sso/dslist.aspx`,
        { maxRedirects: 6, timeoutMs: 12_000 },
      );
      if (!needsLibraryRelogin(finalUrl, await response.text())) {
        await persistLibrarySessionToDisk().catch(() => {});
        return { refreshed: true, libraryValid: true };
      }
    } catch {
      // Try a fresh sign-in below.
    }

    if (eportalValid) {
      try {
        await ensureLibrarySession({ forceRefresh: true });
        return { refreshed: true, libraryValid: true };
      } catch {
        // The next page that needs the session reports why.
      }
    }
    return { refreshed: false, libraryValid: false };
  })().finally(() => {
    libraryKeepaliveInFlight = null;
  });
  return libraryKeepaliveInFlight;
}

async function fetchSanminEnrichment(isbn) {
  try {
    const searchRes = await fetch(
      `https://www.sanmin.com.tw/search/index/?ct=ISBN&qu=${encodeURIComponent(isbn)}`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (!searchRes.ok) return null;
    const searchHtml = decodeHtmlEntities(await searchRes.text());
    const linkMatch = searchHtml.match(
      /<div\s+class="Title[^"]*"[^>]*>\s*<a\s+href="(\/product\/index\/\d{6,12})"/i,
    );
    if (!linkMatch) return null;

    const prodRes = await fetch(`https://www.sanmin.com.tw${linkMatch[1]}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(4_500),
    });
    if (!prodRes.ok) return null;
    return parseSanminProductDetail(await prodRes.text(), isbn);
  } catch {
    return null;
  }
}

async function fetchEsliteEnrichment(isbn) {
  try {
    const searchRes = await fetch(
      `https://athena.eslite.com/api/v2/search?q=${encodeURIComponent(isbn)}&size=3`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!searchRes.ok) return null;
    const text = await searchRes.text();
    if (!text.startsWith("{")) return null;
    const json = JSON.parse(text);
    const candidates = [
      ...(Array.isArray(json?.hits?.hit) ? json.hits.hit.map((h) => h?.fields) : []),
      ...(Array.isArray(json?.products) ? json.products : []),
    ].filter(Boolean);

    const matched = candidates.find(
      (c) =>
        normalizeIsbn(c.isbn13 || c.isbn || c.ean || c.isbn10 || "") === isbn,
    );
    const esliteSn = String(matched?.eslite_sn || "").trim();
    if (!/^\d{6,20}$/.test(esliteSn)) return null;

    const detailRes = await fetch(
      `https://athena.eslite.com/api/v1/products/${esliteSn}`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!detailRes.ok) return null;
    const detailText = await detailRes.text();
    if (!detailText.startsWith("{")) return null;
    const prod = JSON.parse(detailText);

    const verifiedIsbn = normalizeIsbn(
      prod?.isbn13 || prod?.ean || prod?.isbn || prod?.isbn10 || "",
    );
    if (verifiedIsbn && verifiedIsbn !== isbn) return null;

    const list = Array.isArray(prod?.descriptions) ? prod.descriptions : [];
    const descEntry = list.find(
      (d) =>
        d?.product_description_type_id === 2 ||
        d?.type === 2 ||
        d?.name === "內容簡介",
    );
    const bioEntry = list.find(
      (d) =>
        d?.product_description_type_id === 6 ||
        d?.type === 6 ||
        d?.name === "作者介紹",
    );

    const rawDesc =
      descEntry?.description || prod?.short_description || matched?.description || "";
    const description = rawDesc
      ? cleanBookDescription(stripBookstorePromo(htmlToCleanParagraphs(rawDesc)))
      : "";
    const authorBio = bioEntry?.description
      ? cleanBookDescription(htmlToCleanParagraphs(bioEntry.description, { maxLength: 1400 }))
      : "";

    if (!description && !authorBio) return null;
    return { description, authorBio, pages: "", source: "誠品線上" };
  } catch {
    return null;
  }
}

async function fetchOpenBdEnrichment(isbn) {
  if (!isbn.startsWith("9784")) return null;
  try {
    const res = await fetch(
      `https://api.openbd.jp/v1/get?isbn=${encodeURIComponent(isbn)}`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(3_500),
      },
    );
    if (!res.ok) return null;
    const arr = await res.json();
    const record = Array.isArray(arr) ? arr[0] : null;
    if (!record) return null;

    const textContents = Array.isArray(record?.onix?.CollateralDetail?.TextContent)
      ? record.onix.CollateralDetail.TextContent
      : [];
    const type03 = textContents.find((t) => String(t?.TextType) === "03" && t?.Text);
    const type02 = textContents.find((t) => String(t?.TextType) === "02" && t?.Text);
    const longest = textContents
      .filter((t) => t?.Text)
      .sort((a, b) => String(b.Text).length - String(a.Text).length)[0];
    const picked = type03?.Text || type02?.Text || longest?.Text || "";
    const description = picked ? htmlToCleanParagraphs(picked) : "";

    const contributors = Array.isArray(
      record?.onix?.DescriptiveDetail?.Contributor,
    )
      ? record.onix.DescriptiveDetail.Contributor
      : [];
    const bioRaw = contributors
      .map((c) => c?.BiographicalNote)
      .filter(Boolean)
      .join("\n\n");
    const authorBio = bioRaw
      ? htmlToCleanParagraphs(bioRaw, { maxLength: 1400 })
      : "";

    if (!description && !authorBio) return null;
    return { description, authorBio, pages: "", source: "OpenBD" };
  } catch {
    return null;
  }
}

async function fetchGoogleBooksEnrichment(isbn) {
  try {
    const viewRes = await fetch(
      `https://books.google.com/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&jscmd=viewapi`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!viewRes.ok) return null;
    const viewText = await viewRes.text();
    const jsonMatch = viewText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const viewJson = JSON.parse(jsonMatch[0]);
    const entry = viewJson?.[`ISBN:${isbn}`];
    const infoUrl = entry?.info_url || entry?.preview_url || "";
    const idMatch = infoUrl.match(/[?&]id=([A-Za-z0-9_-]{4,32})/);
    if (!idMatch) return null;

    const bookId = idMatch[1];
    const pageRes = await fetch(
      `https://books.google.com/books?id=${encodeURIComponent(bookId)}&hl=zh-TW`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (!pageRes.ok) return null;
    const pageHtml = await pageRes.text();

    let rawSyn = "";
    const synMatch = pageHtml.match(/<div\b[^>]*id=["']synopsistext["'][^>]*>/i);
    if (synMatch) {
      const start = synMatch.index;
      let cursor = start;
      let depth = 0;
      const tagRegex = /<\/?div\b[^>]*>/gi;
      tagRegex.lastIndex = start;
      let tagMatch;
      while ((tagMatch = tagRegex.exec(pageHtml)) !== null) {
        if (tagMatch[0].startsWith("</")) {
          depth -= 1;
          if (depth === 0) {
            cursor = tagRegex.lastIndex;
            break;
          }
        } else {
          depth += 1;
        }
      }
      if (cursor > start) rawSyn = pageHtml.slice(start, cursor);
    }

    if (!rawSyn) {
      rawSyn =
        pageHtml.match(
          /<meta\b[^>]*name=["']description["'][^>]*content=(["'])([\s\S]*?)\1/i,
        )?.[2] ||
        pageHtml.match(
          /<meta\b[^>]*content=(["'])([\s\S]*?)\1[^>]*name=["']description["']/i,
        )?.[2] ||
        "";
    }

    const description = rawSyn ? cleanBookDescription(htmlToCleanParagraphs(rawSyn)) : "";
    if (!description || /^Preview this book/i.test(description)) return null;
    if (
      /^978(957|986|626|7)/.test(isbn) &&
      !/[\u4e00-\u9fff]/.test(description) &&
      /\b(?:ben shu|zhong guo|jin xing|xue xi|yan jiu|ji shu|xi tong|chan shu)\b/i.test(
        description,
      )
    ) {
      return null;
    }
    return { description, authorBio: "", pages: "", source: "Google Books" };
  } catch {
    return null;
  }
}

async function fetchOpenLibraryEnrichment(isbn) {
  try {
    const editionRes = await fetch(
      `https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!editionRes.ok) return null;
    const edition = await editionRes.json();
    let rawDesc =
      typeof edition?.description === "string"
        ? edition.description
        : edition?.description?.value || "";

    if (!rawDesc) {
      const workKey = String(edition?.works?.[0]?.key || "").trim();
      if (/^\/works\/OL\d+W$/i.test(workKey)) {
        const workRes = await fetch(`https://openlibrary.org${workKey}.json`, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(3_500),
        });
        if (workRes.ok) {
          const work = await workRes.json();
          rawDesc =
            typeof work?.description === "string"
              ? work.description
              : work?.description?.value || "";
        }
      }
    }

    const description = rawDesc ? htmlToCleanParagraphs(rawDesc) : "";
    if (!description) return null;
    return { description, authorBio: "", pages: "", source: "Open Library" };
  } catch {
    return null;
  }
}

/**
 * Resolve book descriptions and author bios from vetted public book sources by ISBN.
 */
export async function fetchBookEnrichment(rawIsbn = "") {
  const isbn = normalizeIsbn(rawIsbn);
  if (!isbn) return null;

  const cached = getCachedMap(bookEnrichmentCache, isbn);
  if (cached) return cached.hit ? cached.data : null;

  const existing = bookEnrichmentInFlight.get(isbn);
  if (existing) return existing;

  const promise = (async () => {
    let order;
    if (/^978(957|986|626|7)/.test(isbn)) {
      order = ["sanmin", "eslite", "gbooks", "openlibrary"];
    } else if (/^9784/.test(isbn)) {
      order = ["openbd", "eslite", "gbooks", "sanmin"];
    } else {
      order = ["gbooks", "openlibrary", "eslite", "sanmin"];
    }

    const runners = {
      sanmin: fetchSanminEnrichment,
      eslite: fetchEsliteEnrichment,
      openbd: fetchOpenBdEnrichment,
      gbooks: fetchGoogleBooksEnrichment,
      openlibrary: fetchOpenLibraryEnrichment,
    };

    let bestBio = null;
    for (const provider of order) {
      const hit = await runners[provider](isbn);
      if (!hit) continue;
      if (hit.description) {
        const merged = {
          description: hit.description,
          authorBio: hit.authorBio || bestBio?.authorBio || "",
          pages: hit.pages || bestBio?.pages || "",
          source: hit.source,
        };
        setCachedMap(
          bookEnrichmentCache,
          isbn,
          { hit: true, data: merged },
          COVER_HIT_TTL_MS,
          200,
        );
        return merged;
      }
      if (hit.authorBio && !bestBio) bestBio = hit;
    }

    if (bestBio) {
      setCachedMap(
        bookEnrichmentCache,
        isbn,
        { hit: true, data: bestBio },
        COVER_HIT_TTL_MS,
        200,
      );
      return bestBio;
    }

    setCachedMap(
      bookEnrichmentCache,
      isbn,
      { hit: false, data: null },
      COVER_MISS_TTL_MS,
      200,
    );
    return null;
  })().finally(() => {
    bookEnrichmentInFlight.delete(isbn);
  });

  bookEnrichmentInFlight.set(isbn, promise);
  return promise;
}

/**
 * Fetch bibliographic info, copies with live status, and ISBN enrichment for one record.
 */
export async function getLibraryCatalogItem(detailPath) {
  const id = primoIdFromDetailPath(detailPath);
  if (!id) {
    throw libraryError("Invalid catalog item path.", "LIBRARY_INVALID_PARAM", 400);
  }

  const cached = getCachedMap(itemDetailCache, id);
  if (cached) return cached;

  const detail = await fetchPrimoItem(id);
  if (!detail) {
    throw libraryError("館藏系統找不到這筆書目。", "LIBRARY_NOT_FOUND", 404);
  }
  const enrichment = detail.isbn
    ? await fetchBookEnrichment(detail.isbn).catch(() => null)
    : null;

  const publicDetail = {
    ...normalizeCatalogItemForPublic(detail),
    summary: detail.summary || enrichment?.description || "",
    summarySource: detail.summary
      ? "館藏目錄"
      : enrichment?.description
        ? enrichment.source
        : "",
    authorBio: enrichment?.authorBio || "",
    physicalDesc:
      detail.physicalDesc || (enrichment?.pages ? `${enrichment.pages} 頁` : ""),
  };

  // Copy status changes through the day, so keep it only as long as list availability.
  setCachedMap(itemDetailCache, id, publicDetail, AVAILABILITY_TTL_MS, 60);
  return publicDetail;
}

/** Structured MARC 21 entries for one catalog record (`MARC檢視`). */
export async function getLibraryCatalogMarc(rawId = "") {
  const id = String(rawId ?? "").trim();
  if (!isPrimoRecordId(id)) {
    throw libraryError("無效的館藏題名識別碼。", "LIBRARY_INVALID_PARAM", 400);
  }
  const cached = getCachedMap(marcCache, id);
  if (cached) return cached;

  const result = { titleId: id, source: "primo", entries: await fetchPrimoMarc(id) };
  setCachedMap(marcCache, id, result, CATALOG_FRESH_TTL_MS, 80);
  return result;
}

/**
 * Search/filter NUTC electronic databases (`DatabasesList.asp`) over fast HTTPS.
 */
export async function searchLibraryDatabases({
  q = "",
  language = "",
  college = "",
  subject = "",
  type = "",
} = {}) {
  const cleanQ = String(q || "").trim().slice(0, 120);
  const cleanLang = String(language || "").trim().slice(0, 40);
  const cleanCollege = String(college || "").trim().slice(0, 60);
  const cleanSubject = String(subject || "").trim().slice(0, 60);
  const cleanType = String(type || "").trim().slice(0, 60);

  const form = new URLSearchParams();
  if (cleanQ) form.set("Keyword", cleanQ);
  if (cleanLang) form.set("Language", cleanLang);
  if (cleanCollege) form.set("College", cleanCollege);
  if (cleanSubject) form.set("Subject", cleanSubject);
  if (cleanType) form.set("Type", cleanType);
  if (![...form.keys()].length) {
    form.set("College", "全校");
  }

  const cacheKey = form.toString();
  const cached = getCachedMap(databasesCache, cacheKey);
  if (cached) return cached;

  const { response } = await httpRequestWithCookies(
    `${LIBRARY_ORIGIN}/database/search/DatabasesList.asp`,
    {
      method: "POST",
      useCookies: false,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${LIBRARY_ORIGIN}/database/search/indexDB.asp`,
      },
      body: form.toString(),
      timeoutMs: 15_000,
    },
  );
  if (!response.ok) {
    throw libraryError(
      `Database directory returned HTTP ${response.status}.`,
      "LIBRARY_DB_UNAVAILABLE",
      502,
    );
  }

  const html = await response.text();
  const items = parseDatabasesList(html);
  const result = {
    filter: {
      q: cleanQ,
      language: cleanLang,
      college: cleanCollege || (!cleanQ && !cleanLang && !cleanSubject && !cleanType ? "全校" : ""),
      subject: cleanSubject,
      type: cleanType,
    },
    count: items.length,
    items,
  };

  setCachedMap(databasesCache, cacheKey, result, DATABASES_TTL_MS, 40);
  return result;
}

function getCoverImageCache(key) {
  const entry = coverImageCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    coverImageCacheBytes = Math.max(0, coverImageCacheBytes - (entry.bytes || 0));
    coverImageCache.delete(key);
    return null;
  }
  coverImageCache.delete(key);
  coverImageCache.set(key, entry);
  return entry;
}

function setCoverImageCache(key, entry, ttlMs = COVER_HIT_TTL_MS) {
  const existing = coverImageCache.get(key);
  if (existing) {
    coverImageCacheBytes = Math.max(0, coverImageCacheBytes - (existing.bytes || 0));
    coverImageCache.delete(key);
  }
  const bytes = entry.bytes || 0;
  coverImageCache.set(key, { ...entry, expiresAt: Date.now() + ttlMs });
  coverImageCacheBytes += bytes;
  while (
    coverImageCache.size > MAX_COVER_CACHE_ENTRIES ||
    coverImageCacheBytes > MAX_COVER_CACHE_BYTES
  ) {
    const oldestKey = coverImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = coverImageCache.get(oldestKey);
    coverImageCacheBytes = Math.max(0, coverImageCacheBytes - (oldest?.bytes || 0));
    coverImageCache.delete(oldestKey);
  }
}

function getCoverHostLimit(host) {
  if (host === "cdnec.sanmin.com.tw") {
    return coverHostWarmed.has(host) ? 2 : 1;
  }
  return 4;
}

function drainCoverHostQueue(host, st) {
  while (st.queue.length > 0 && st.active < getCoverHostLimit(host)) {
    const next = st.queue.shift();
    st.active += 1;
    next();
  }
  if (st.active === 0 && st.queue.length === 0) {
    coverHostStates.delete(host);
  }
}

async function withCoverHostSlot(hostname, fn) {
  const host = String(hostname || "").toLowerCase();
  let st = coverHostStates.get(host);
  if (!st) {
    st = { active: 0, queue: [] };
    coverHostStates.set(host, st);
  }
  if (st.active < getCoverHostLimit(host)) {
    st.active += 1;
  } else {
    await new Promise((resolve) => st.queue.push(resolve));
  }
  try {
    return await fn();
  } finally {
    st.active = Math.max(0, st.active - 1);
    drainCoverHostQueue(host, st);
  }
}

function readSetCookieHeaders(res) {
  if (!res?.headers) return [];
  if (typeof res.headers.getSetCookie === "function") {
    try {
      return res.headers.getSetCookie();
    } catch {}
  }
  const single = res.headers.get?.("set-cookie");
  return single ? [single] : [];
}

function updateCoverHostCookies(host, res) {
  const lines = readSetCookieHeaders(res);
  if (!lines.length) return;
  let map = coverHostCookies.get(host);
  if (!map) {
    map = new Map();
    coverHostCookies.set(host, map);
  }
  for (const line of lines) {
    const pair = String(line || "").split(";")[0].trim();
    const eq = pair.indexOf("=");
    if (eq > 0) {
      map.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  coverHostWarmed.add(host);
}

function coverCookieHeader(host) {
  const map = coverHostCookies.get(host);
  if (!map || !map.size) return "";
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function buildCoverRequestSignal(timeoutMs, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([timeoutSignal, externalSignal]);
  }
  return timeoutSignal;
}

function coverDiskPath(cacheKey) {
  const hash = crypto.createHash("sha256").update(cacheKey).digest("hex");
  return path.join(COVER_CACHE_DIR, `${hash}.cache`);
}

async function readCoverDiskCache(cacheKey) {
  if (!COVER_DISK_ENABLED) return null;
  const filePath = coverDiskPath(cacheKey);
  try {
    const stat = await fs.stat(filePath);
    if (Date.now() - stat.mtimeMs >= COVER_DISK_TTL_MS) {
      await fs.rm(filePath, { force: true }).catch(() => {});
      return null;
    }
    const raw = await fs.readFile(filePath);
    const nl = raw.indexOf(0x0a);
    if (nl <= 0 || nl > 120) return null;
    const contentType = raw.subarray(0, nl).toString("utf8").trim().toLowerCase();
    const buffer = raw.subarray(nl + 1);
    if (
      !contentType.startsWith("image/") ||
      contentType.includes("svg") ||
      buffer.length < MIN_COVER_BYTES ||
      buffer.length > MAX_COVER_BYTES
    ) {
      return null;
    }
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    return {
      contentType,
      buffer,
      etag: `"${sha256.slice(0, 16)}"`,
    };
  } catch {
    return null;
  }
}

async function pruneCoverDiskCache() {
  try {
    const names = await fs.readdir(COVER_CACHE_DIR);
    const cacheFiles = names.filter((n) => n.endsWith(".cache"));
    if (cacheFiles.length <= MAX_COVER_DISK_FILES) return;
    const entries = await Promise.all(
      cacheFiles.map(async (name) => {
        const full = path.join(COVER_CACHE_DIR, name);
        try {
          const st = await fs.stat(full);
          return { full, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      }),
    );
    // filter() already returns a new array; toSorted() would need Node 20.
    const valid = entries.filter(Boolean).sort((a, b) => a.mtimeMs - b.mtimeMs);
    const excess = valid.length - MAX_COVER_DISK_FILES;
    for (let i = 0; i < excess; i += 1) {
      await fs.rm(valid[i].full, { force: true }).catch(() => {});
    }
  } catch {
    // Non-fatal cleanup errors are ignored.
  }
}

async function writeCoverDiskCache(cacheKey, contentType, buffer) {
  if (!COVER_DISK_ENABLED || !contentType || !buffer?.length) return;
  try {
    await fs.mkdir(COVER_CACHE_DIR, { recursive: true, mode: 0o700 });
    const filePath = coverDiskPath(cacheKey);
    const temp = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    const payload = Buffer.concat([Buffer.from(`${contentType}\n`, "utf8"), buffer]);
    await fs.writeFile(temp, payload, { mode: 0o600 });
    await fs.rename(temp, filePath);
    coverDiskWriteCount += 1;
    if (coverDiskWriteCount % 25 === 0) {
      await pruneCoverDiskCache();
    }
  } catch {
    // Ignore non-critical disk cache persistence errors.
  }
}

async function tryFetchCoverImageOnce(rawUrl, timeoutMs, signal) {
  if (!isAllowedCoverUrl(rawUrl) || signal?.aborted) {
    return { ok: false, transient: false };
  }
  let current = new URL(rawUrl);

  for (let hop = 0; hop <= 3; hop += 1) {
    if (signal?.aborted) return { ok: false, transient: false };
    const host = current.hostname.toLowerCase();
    const hopTimeout = timeoutMs ?? (host === "cdnec.sanmin.com.tw" ? 3_500 : 4_000);

    const step = await withCoverHostSlot(host, async () => {
      if (signal?.aborted) return { kind: "miss" };
      const headers = { "User-Agent": USER_AGENT, Accept: "image/*" };
      if (host === "ndlsearch.ndl.go.jp") {
        headers.Referer = "https://ndlsearch.ndl.go.jp/";
      }
      const cookie = coverCookieHeader(host);
      if (cookie) headers.Cookie = cookie;

      let res;
      try {
        res = await fetch(current, {
          redirect: "manual",
          headers,
          signal: buildCoverRequestSignal(hopTimeout, signal),
        });
      } catch {
        return { kind: signal?.aborted ? "miss" : "transient" };
      }

      coverHostWarmed.add(host);
      updateCoverHostCookies(host, res);

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location");
        void res.body?.cancel().catch(() => {});
        if (!location) return { kind: "miss" };
        let next;
        try {
          next = new URL(location, current);
        } catch {
          return { kind: "miss" };
        }
        if (next.protocol !== "https:" || !isAllowedCoverRedirectHost(next.hostname)) {
          return { kind: "miss" };
        }
        return { kind: "redirect", next };
      }

      if (res.status === 429 || res.status >= 500) {
        void res.body?.cancel().catch(() => {});
        return { kind: "transient" };
      }
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        return { kind: "miss" };
      }

      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.startsWith("image/") || contentType.includes("svg")) {
        void res.body?.cancel().catch(() => {});
        return { kind: "miss" };
      }
      const len = Number(res.headers.get("content-length") || 0);
      if (len > MAX_COVER_BYTES) {
        void res.body?.cancel().catch(() => {});
        return { kind: "miss" };
      }

      let buffer;
      try {
        buffer = Buffer.from(await res.arrayBuffer());
      } catch {
        return { kind: signal?.aborted ? "miss" : "transient" };
      }
      if (buffer.length < MIN_COVER_BYTES || buffer.length > MAX_COVER_BYTES) {
        return { kind: "miss" };
      }
      const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
      if (GOOGLE_PLACEHOLDER_HASHES.has(sha256)) {
        return { kind: "miss" };
      }

      return {
        kind: "hit",
        contentType,
        buffer,
        etag: `"${sha256.slice(0, 16)}"`,
      };
    });

    if (step.kind === "redirect") {
      current = step.next;
      continue;
    }
    if (step.kind === "hit") {
      return {
        ok: true,
        contentType: step.contentType,
        buffer: step.buffer,
        etag: step.etag,
      };
    }
    if (step.kind === "transient") {
      return { ok: false, transient: true };
    }
    return { ok: false, transient: false };
  }

  return { ok: false, transient: false };
}

async function tryFetchCoverImage(rawUrl, { timeoutMs, retries, signal } = {}) {
  let parsedHost = "";
  try {
    parsedHost = new URL(rawUrl).hostname.toLowerCase();
  } catch {}
  const maxRetries = retries ?? (parsedHost === "cdnec.sanmin.com.tw" ? 1 : 0);
  let result = await tryFetchCoverImageOnce(rawUrl, timeoutMs, signal);
  for (
    let attempt = 0;
    attempt < maxRetries && !result.ok && result.transient && !signal?.aborted;
    attempt += 1
  ) {
    result = await tryFetchCoverImageOnce(rawUrl, timeoutMs, signal);
  }
  return result;
}

function isbn13ToIsbn10(rawIsbn = "") {
  const clean = normalizeIsbn(rawIsbn);
  if (clean.length === 10) return clean;
  if (clean.length !== 13 || !clean.startsWith("978")) return "";
  const body = clean.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(body[i]) * (10 - i);
  }
  const rem = 11 - (sum % 11);
  const check = rem === 10 ? "X" : rem === 11 ? "0" : String(rem);
  return `${body}${check}`;
}

function normalizeTitleTokensForMatch(raw = "") {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function titlesRoughlyMatch(queryTitle, candidateTitle) {
  const qNorm = normalizeTitleTokensForMatch(queryTitle);
  const cNorm = normalizeTitleTokensForMatch(candidateTitle);
  if (!qNorm || !cNorm) return false;
  if (cNorm.includes(qNorm)) return true;
  if (cNorm.length >= 2 && qNorm.includes(cNorm)) return true;
  const primaryPart = String(queryTitle || "").split(/[.・‧:：\s]+/)[0];
  const coreQ = normalizeTitleTokensForMatch(primaryPart);
  if (coreQ.length >= 2 && (cNorm.includes(coreQ) || (cNorm.length >= 2 && coreQ.includes(cNorm)))) {
    return true;
  }
  return false;
}

async function lookupTitleFallbackUrls(cleanTitle, cleanAuthor, signal) {
  if (!cleanTitle || signal?.aborted) return [];
  const cacheKey = `${cleanTitle}|${cleanAuthor}`;
  const cached = getCachedMap(titleCoverUrlCache, cacheKey);
  if (cached !== null) return cached;

  const found = [];
  const qu = [cleanTitle, cleanAuthor].filter(Boolean).join(" ").trim();
  const sanminSearchTask = withCoverHostSlot("www.sanmin.com.tw", async () => {
    if (signal?.aborted) return "";
    try {
      const res = await fetch(
        `https://www.sanmin.com.tw/search/index/?ct=K&qu=${encodeURIComponent(qu)}`,
        {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html,application/xhtml+xml",
          },
          signal: buildCoverRequestSignal(4_000, signal),
        },
      );
      if (!res.ok) return "";
      const html = await res.text();
      const imgRegex = /<img\b[^>]*>/gi;
      for (const [tag] of html.matchAll(imgRegex)) {
        const src =
          tag.match(/src=(["'])(https:\/\/cdnec\.sanmin\.com\.tw\/product_images\/[^"']+)\1/i)?.[2] ||
          "";
        if (!src) continue;
        const alt = decodeHtmlEntities(
          tag.match(/alt=(["'])([^"']*)\1/i)?.[2] || "",
        );
        if (titlesRoughlyMatch(cleanTitle, alt)) return src;
      }
      return "";
    } catch {
      return "";
    }
  });

  const openLibrarySearchTask = (async () => {
    if (signal?.aborted) return "";
    try {
      const params = new URLSearchParams({
        title: cleanTitle,
        limit: "3",
        fields: "title,cover_i",
      });
      if (cleanAuthor) params.set("author", cleanAuthor);
      const res = await fetch(`https://openlibrary.org/search.json?${params}`, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: buildCoverRequestSignal(4_000, signal),
      });
      if (!res.ok) return "";
      const json = await res.json().catch(() => null);
      for (const doc of Array.isArray(json?.docs) ? json.docs : []) {
        if (doc?.cover_i && titlesRoughlyMatch(cleanTitle, doc.title || "")) {
          return `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg?default=false`;
        }
      }
      return "";
    } catch {
      return "";
    }
  })();

  const [sanminHit, olHit] = await Promise.all([
    sanminSearchTask.catch(() => ""),
    openLibrarySearchTask.catch(() => ""),
  ]);
  if (sanminHit) found.push(sanminHit);
  if (olHit) found.push(olHit);

  setCachedMap(titleCoverUrlCache, cacheKey, found, COVER_MISS_TTL_MS, 500);
  return found;
}

/**
 * Proxy vetted HTTPS book cover images and automatically fall back by ISBN across
 * Sanmin, Google Books, OpenBD, Kinokuniya, NDL Search, Open Library, and matched title
 * lookups while keeping `/library` CSP strict.
 */
export async function fetchLibraryCover(rawUrlOrOpts = "", maybeIsbn = "") {
  const opts =
    rawUrlOrOpts && typeof rawUrlOrOpts === "object"
      ? rawUrlOrOpts
      : { url: rawUrlOrOpts, isbn: maybeIsbn };
  const rawUrl = String(opts.url || "").trim();
  const rawIsbn = String(opts.isbn || "").trim();
  const cleanTitle = cleanTitleForCoverSearch(opts.title || "");
  const cleanAuthor = cleanAuthorForCoverSearch(opts.author || "");

  if (rawUrl && !isAllowedCoverUrl(rawUrl)) {
    throw libraryError("Unsupported cover image host.", "LIBRARY_COVER_DISALLOWED", 400);
  }
  const isbn = rawIsbn ? normalizeIsbn(rawIsbn) : "";
  if (rawIsbn && !isbn) {
    throw libraryError("Invalid ISBN for cover lookup.", "LIBRARY_INVALID_PARAM", 400);
  }
  if (!rawUrl && !isbn && !cleanTitle) {
    throw libraryError("Unsupported cover image host.", "LIBRARY_COVER_DISALLOWED", 400);
  }

  const cacheKey = rawUrl || isbn ? `${rawUrl}|${isbn}` : `title|${cleanTitle}|${cleanAuthor}`;
  const cached = getCoverImageCache(cacheKey);
  if (cached) {
    if (cached.hit) {
      return { contentType: cached.contentType, buffer: cached.buffer, etag: cached.etag };
    }
    throw libraryError("Cover image not available.", "LIBRARY_COVER_NOT_FOUND", 404);
  }

  const existing = coverInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    const diskHit = await readCoverDiskCache(cacheKey);
    if (diskHit) {
      setCoverImageCache(cacheKey, {
        hit: true,
        contentType: diskHit.contentType,
        buffer: diskHit.buffer,
        etag: diskHit.etag,
        bytes: diskHit.buffer.length,
      });
      return diskHit;
    }

    let hadTransient = false;
    const attempted = new Set();
    const tryCandidateUrl = async (candidateUrl, signal) => {
      if (!candidateUrl || attempted.has(candidateUrl) || signal?.aborted) return null;
      attempted.add(candidateUrl);
      const result = await tryFetchCoverImage(candidateUrl, { signal });
      if (result.ok) return result;
      if (result.transient && !signal?.aborted) hadTransient = true;
      return null;
    };

    const tryProvider = async (provider, signal) => {
      if (signal?.aborted) return null;
      if (provider === "sanmin") {
        const url = sanminCoverUrlFromIsbn(isbn);
        return url ? tryCandidateUrl(url, signal) : null;
      }
      if (provider === "openbd") {
        return isbn.startsWith("9784")
          ? tryCandidateUrl(`https://cover.openbd.jp/${isbn}.jpg`, signal)
          : null;
      }
      if (provider === "kinokuniya") {
        const isbn10 = isbn13ToIsbn10(isbn);
        if (!isbn10 || !isbn.startsWith("9784")) return null;
        const prefix = isbn10.slice(0, 5);
        return (
          (await tryCandidateUrl(
            `https://www.kinokuniya.co.jp/images/goods/ar2/web/imgdata2/large/${prefix}/${isbn10}.jpg`,
            signal,
          )) ||
          (await tryCandidateUrl(
            `https://www.kinokuniya.co.jp/images/goods/ar2/web/imgdata2/${prefix}/${isbn10}.jpg`,
            signal,
          ))
        );
      }
      if (provider === "ndl") {
        return isbn.startsWith("9784")
          ? tryCandidateUrl(`https://ndlsearch.ndl.go.jp/thumbnail/${isbn}.jpg`, signal)
          : null;
      }
      if (provider === "gbooks") {
        const url = await lookupGoogleBooksCover(isbn);
        return url ? tryCandidateUrl(url, signal) : null;
      }
      if (provider === "openlibrary") {
        return tryCandidateUrl(
          `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`,
          signal,
        );
      }
      return null;
    };

    let resolved = rawUrl ? await tryCandidateUrl(rawUrl) : null;
    if (!resolved && isbn) {
      let order;
      if (/^978(957|986|626|7)/.test(isbn)) {
        order = ["sanmin", "gbooks", "openlibrary"];
      } else if (/^9784/.test(isbn)) {
        order = ["openbd", "kinokuniya", "ndl", "gbooks", "openlibrary", "sanmin"];
      } else {
        order = isbn.startsWith("978")
          ? ["gbooks", "openlibrary", "sanmin"]
          : ["gbooks", "openlibrary"];
      }
      const remaining = order.filter((provider) => {
        if (provider === "sanmin") {
          const sanminUrl = sanminCoverUrlFromIsbn(isbn);
          return Boolean(sanminUrl && !attempted.has(sanminUrl));
        }
        return true;
      });
      if (remaining.length > 0) {
        const controller = new AbortController();
        // Start fallback providers concurrently; await in priority order and abort losers on hit.
        const tasks = remaining.map((provider) =>
          tryProvider(provider, controller.signal).catch(() => null),
        );
        try {
          for (const task of tasks) {
            const hit = await task;
            if (hit) {
              resolved = hit;
              break;
            }
          }
        } finally {
          controller.abort();
        }
      }
    }

    if (!resolved && cleanTitle) {
      const controller = new AbortController();
      try {
        const titleUrls = await lookupTitleFallbackUrls(
          cleanTitle,
          cleanAuthor,
          controller.signal,
        );
        for (const cand of titleUrls) {
          const hit = await tryCandidateUrl(cand, controller.signal);
          if (hit) {
            resolved = hit;
            break;
          }
        }
      } finally {
        controller.abort();
      }
    }

    if (resolved) {
      setCoverImageCache(cacheKey, {
        hit: true,
        contentType: resolved.contentType,
        buffer: resolved.buffer,
        etag: resolved.etag,
        bytes: resolved.buffer.length,
      });
      void writeCoverDiskCache(cacheKey, resolved.contentType, resolved.buffer).catch(() => {});
      return {
        contentType: resolved.contentType,
        buffer: resolved.buffer,
        etag: resolved.etag,
      };
    }

    setCoverImageCache(
      cacheKey,
      { hit: false, bytes: 0 },
      hadTransient ? COVER_TRANSIENT_MISS_TTL_MS : COVER_MISS_TTL_MS,
    );
    throw libraryError("Cover image not available.", "LIBRARY_COVER_NOT_FOUND", 404);
  })().finally(() => {
    coverInFlight.delete(cacheKey);
  });

  coverInFlight.set(cacheKey, promise);
  return promise;
}

export function prefetchCatalogCovers(items = []) {
  if (!Array.isArray(items) || !items.length) return;
  const specs = [];
  const allIsbns = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    let url = isAllowedCoverUrl(item.rawCoverUrl)
      ? String(item.rawCoverUrl).trim()
      : "";
    let isbn = normalizeIsbn(item.isbn);
    let title = cleanTitleForCoverSearch(item.title || "");
    let author = cleanAuthorForCoverSearch(item.author || "");

    if (typeof item.coverProxyUrl === "string" && item.coverProxyUrl) {
      try {
        const parsed = new URL(item.coverProxyUrl, "http://localhost");
        const proxyUrl = parsed.searchParams.get("url") || "";
        const proxyIsbn = parsed.searchParams.get("isbn") || "";
        const proxyTitle = parsed.searchParams.get("title") || "";
        const proxyAuthor = parsed.searchParams.get("author") || "";
        if (!url && isAllowedCoverUrl(proxyUrl)) url = proxyUrl.trim();
        if (!isbn) isbn = normalizeIsbn(proxyIsbn);
        if (!title && proxyTitle) title = cleanTitleForCoverSearch(proxyTitle);
        if (!author && proxyAuthor) author = cleanAuthorForCoverSearch(proxyAuthor);
      } catch {}
    }

    if (isbn) allIsbns.push(isbn);
    if (url || isbn || title) specs.push({ url, isbn, title, author });
  }

  if (allIsbns.length > 0) {
    void warmGoogleBooksCovers(allIsbns).catch(() => {});
  }

  for (const spec of specs) {
    const cacheKey =
      spec.url || spec.isbn
        ? `${spec.url}|${spec.isbn}`
        : `title|${spec.title}|${spec.author}`;
    if (getCoverImageCache(cacheKey) || coverInFlight.has(cacheKey)) continue;
    void fetchLibraryCover(spec).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Overview & EndNote downloads

async function loadEndnoteCatalog({ force = false } = {}) {
  if (!force && downloadsCache && Date.now() < downloadsCache.expiresAt) {
    return downloadsCache.items;
  }
  const { html } = await fetchAuthenticatedLibraryPage(
    `${LIBRARY_ORIGIN}/sso/dslist.aspx`,
  );
  const items = parseEndnoteDownloads(html);
  downloadsCache = { items, expiresAt: Date.now() + OVERVIEW_TTL_MS };
  return items;
}

/**
 * Fetch the parts of the `/library` hub that need the library's own sign-in.
 * Loans, holds and rooms live on the school's new pages and are linked instead.
 */
export async function getLibraryOverview({ force = false } = {}) {
  if (!force && overviewCache && Date.now() < overviewCache.expiresAt) {
    return overviewCache.data;
  }
  if (overviewInFlight) return overviewInFlight;

  overviewInFlight = (async () => {
    let downloads = [];
    const sectionErrors = {};
    try {
      downloads = (await loadEndnoteCatalog({ force })).map(({ fid, title, platform }) => ({
        fid,
        title,
        platform,
        downloadPath: `/api/library/downloads/${encodeURIComponent(fid)}`,
      }));
    } catch (error) {
      if (["EPORTAL_LOGIN_REQUIRED", "EPORTAL_PROFILE_BUSY"].includes(error?.code)) throw error;
      sectionErrors.downloads = error?.message || "無法載入書目管理軟體清單。";
    }

    const data = { fetchedAt: new Date().toISOString(), downloads, sectionErrors };
    // A failed list is worth retrying soon.
    const ttl = sectionErrors.downloads ? 30_000 : OVERVIEW_TTL_MS;
    overviewCache = { data, expiresAt: Date.now() + ttl };
    return data;
  })().finally(() => {
    overviewInFlight = null;
  });

  return overviewInFlight;
}

/**
 * Stream an EndNote installer file (`dlfile.aspx`) resolved strictly from the
 * server's authenticated `dslist.aspx` catalog so raw `fk` keys aren't trusted
 * from client requests.
 */
export async function downloadEndnoteFile(fid) {
  const cleanFid = String(fid || "").trim();
  if (!/^\d{1,20}$/.test(cleanFid)) {
    throw libraryError("Invalid download id.", "LIBRARY_INVALID_PARAM", 400);
  }

  const items = await loadEndnoteCatalog();
  const entry = items.find((item) => item.fid === cleanFid);
  if (!entry) {
    throw libraryError("找不到指定的下載項目。", "LIBRARY_NOT_FOUND", 404);
  }

  const dlUrl = `${LIBRARY_ORIGIN}/sso/dlfile.aspx?fid=${encodeURIComponent(entry.fid)}&fk=${encodeURIComponent(entry.fk)}`;
  await ensureLibrarySession();
  const { response } = await httpRequestWithCookies(dlUrl, {
    maxRedirects: 6,
    timeoutMs: 30_000,
  });

  if (!response.ok) {
    throw libraryError(
      `Download failed with HTTP ${response.status}.`,
      "LIBRARY_DOWNLOAD_FAILED",
      502,
    );
  }

  const cd = String(response.headers.get("content-disposition") || "");
  const fallbackName = `${entry.title.replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_")}.zip`;
  const filenameMatch = cd.match(/filename\*?=(?:UTF-8''|"?)([^";]+)/i);
  const safeName = filenameMatch
    ? decodeURIComponent(filenameMatch[1].replace(/["\\/]/g, "").trim())
    : fallbackName;

  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    filename: safeName || "endnote-download",
    contentType: response.headers.get("content-type") || "application/octet-stream",
    buffer,
  };
}

/**
 * Resolve an allowlisted `/library/open/:key` destination to an authenticated SSO
 * redirect URL without exposing tickets in `/api/library/overview`.
 */
export async function resolveLibraryOpenTarget(key) {
  const cleanKey = String(key || "").trim();
  if (Object.hasOwn(STATIC_OPEN_TARGETS, cleanKey)) {
    return STATIC_OPEN_TARGETS[cleanKey];
  }
  if (!Object.hasOwn(SSO_OPEN_KEY_MAP, cleanKey)) {
    throw libraryError("Unknown library destination.", "LIBRARY_INVALID_PARAM", 400);
  }

  await ensureLibrarySession({ forceRefresh: true });
  const target = sessionLinks[SSO_OPEN_KEY_MAP[cleanKey]];
  if (!target) {
    throw libraryError(
      "無法取得對應的圖書館 SSO 連結。",
      "LIBRARY_OPEN_UNAVAILABLE",
      502,
    );
  }
  return target;
}

function resolveLibraryErrorStatus(error) {
  if (error?.statusCode) return error.statusCode;
  if (error?.code === "EPORTAL_PROFILE_BUSY") return 409;
  if (error?.code === "EPORTAL_LOGIN_REQUIRED") return 401;
  return 502;
}

function sendLibraryFailure(
  sendError,
  res,
  error,
  fallbackMessage,
  fallbackCode,
  sendJson = null,
) {
  if (error?.code === "EPORTAL_PROFILE_BUSY" && typeof sendJson === "function") {
    sendJson(res, 409, buildProfileBusyPayload(error));
    return;
  }
  sendError(
    res,
    resolveLibraryErrorStatus(error),
    error?.message || fallbackMessage,
    error?.code || fallbackCode,
  );
}

/**
 * Dispatch all `/api/library/*` and `/library/open/:key` routes using the shared
 * hybrid catalog/authenticated session service. Returns true if handled.
 */
export async function handleLibraryRequest(
  req,
  res,
  url,
  { sendJson, sendError, readJsonBody },
  deps = {},
) {
  const dispatchFailure = (
    errFn,
    response,
    error,
    fallbackMessage,
    fallbackCode,
  ) =>
    sendLibraryFailure(
      errFn,
      response,
      error,
      fallbackMessage,
      fallbackCode,
      sendJson,
    );
  const {
    overviewFn = getLibraryOverview,
    searchCatalogFn = searchLibraryCatalog,
    catalogAvailabilityFn = getLibraryCatalogAvailability,
    catalogItemFn = getLibraryCatalogItem,
    marcFn = getLibraryCatalogMarc,
    databasesFn = searchLibraryDatabases,
    downloadFn = downloadEndnoteFile,
    coverFn = fetchLibraryCover,
    openTargetFn = resolveLibraryOpenTarget,
    favoritesStore = null,
    favoritesListFn = null,
    favoritesAddFn = null,
    favoritesRemoveFn = null,
  } = deps;

  if (req.method === "GET" && url.pathname === "/api/library/favorites") {
    try {
      const listFn =
        favoritesListFn ||
        (favoritesStore ? () => favoritesStore.getLibraryFavorites() : null);
      if (!listFn) {
        sendError(res, 501, "Library favorites storage is unavailable.");
        return true;
      }
      const items = await listFn();
      sendJson(res, 200, { ok: true, items: Array.isArray(items) ? items : [] });
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load library favorites.",
        "LIBRARY_FAVORITES_ERROR",
      );
    }
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/library/favorites") {
    try {
      const addFn =
        favoritesAddFn ||
        (favoritesStore ? (body) => favoritesStore.addLibraryFavorite(body) : null);
      if (!addFn) {
        sendError(res, 501, "Library favorites storage is unavailable.");
        return true;
      }
      const body = await readJsonBody(req);
      const saved = await addFn(body);
      sendJson(res, 200, { ok: true, ...saved });
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to save favorite book.",
        "LIBRARY_FAVORITES_ERROR",
      );
    }
    return true;
  }

  const favoriteDeleteMatch =
    req.method === "DELETE" &&
    url.pathname.match(/^\/api\/library\/favorites\/([^/]+)$/);
  if (favoriteDeleteMatch) {
    try {
      const removeFn =
        favoritesRemoveFn ||
        (favoritesStore ? (id) => favoritesStore.removeLibraryFavorite(id) : null);
      if (!removeFn) {
        sendError(res, 501, "Library favorites storage is unavailable.");
        return true;
      }
      const id = decodeURIComponent(favoriteDeleteMatch[1]);
      const result = await removeFn(id);
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to remove favorite book.",
        "LIBRARY_FAVORITES_ERROR",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/overview") {
    try {
      const force = /^(1|true|yes)$/i.test(
        String(url.searchParams.get("refresh") || ""),
      );
      sendJson(res, 200, await overviewFn({ force }));
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load NUTC Library overview.",
        "LIBRARY_OVERVIEW_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/catalog/search") {
    try {
      sendJson(
        res,
        200,
        await searchCatalogFn({
          q: url.searchParams.get("q") || "",
          field: url.searchParams.get("field") || "ALL",
          scope: url.searchParams.get("scope") || "ALL",
          preset: url.searchParams.get("preset") || "",
          sort: url.searchParams.get("sort") || "RE",
          tags: url.searchParams.getAll("tag"),
          page: url.searchParams.get("page") || "1",
          ...(url.searchParams.has("pageSize")
            ? { pageSize: url.searchParams.get("pageSize") }
            : {}),
        }),
      );
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to search the library catalog.",
        "LIBRARY_CATALOG_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/catalog/availability") {
    try {
      sendJson(
        res,
        200,
        await catalogAvailabilityFn(url.searchParams.get("ids") || ""),
      );
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load catalog availability.",
        "LIBRARY_CATALOG_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/catalog/item") {
    try {
      sendJson(
        res,
        200,
        await catalogItemFn(url.searchParams.get("path") || ""),
      );
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load catalog item holdings.",
        "LIBRARY_CATALOG_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/catalog/marc") {
    try {
      sendJson(
        res,
        200,
        await marcFn(
          url.searchParams.get("id") || url.searchParams.get("path") || "",
        ),
      );
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load MARC bibliographic record.",
        "LIBRARY_CATALOG_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/databases") {
    try {
      sendJson(
        res,
        200,
        await databasesFn({
          q: url.searchParams.get("q") || "",
          language: url.searchParams.get("language") || "",
          college: url.searchParams.get("college") || "",
          subject: url.searchParams.get("subject") || "",
          type: url.searchParams.get("type") || "",
        }),
      );
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to load electronic databases.",
        "LIBRARY_DB_UNAVAILABLE",
      );
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/library/cover") {
    try {
      const cleanTitle = url.searchParams.get("title") || "";
      const cleanAuthor = url.searchParams.get("author") || "";
      const cover = await coverFn({
        url: url.searchParams.get("url") || "",
        isbn: url.searchParams.get("isbn") || "",
        ...(cleanTitle ? { title: cleanTitle } : {}),
        ...(cleanAuthor ? { author: cleanAuthor } : {}),
      });
      const etag =
        cover.etag ||
        `"${crypto.createHash("sha256").update(cover.buffer).digest("hex").slice(0, 16)}"`;
      if (req.headers?.["if-none-match"] === etag) {
        res.writeHead(304, {
          ETag: etag,
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
        });
        res.end();
        return true;
      }
      res.writeHead(200, {
        "Content-Type": cover.contentType,
        "Content-Length": cover.buffer.length,
        ETag: etag,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(cover.buffer);
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Cover image unavailable.",
        "LIBRARY_COVER_UNAVAILABLE",
      );
    }
    return true;
  }

  const downloadMatch =
    req.method === "GET" &&
    url.pathname.match(/^\/api\/library\/downloads\/([^/]+)$/);
  if (downloadMatch) {
    try {
      const fid = decodeURIComponent(downloadMatch[1]);
      const file = await downloadFn(fid);
      res.writeHead(200, {
        "Content-Type": file.contentType,
        "Content-Length": file.buffer.length,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(file.buffer);
    } catch (error) {
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to download software file.",
        "LIBRARY_DOWNLOAD_FAILED",
      );
    }
    return true;
  }

  const openMatch =
    req.method === "GET" && url.pathname.match(/^\/library\/open\/([a-z0-9-]+)$/);
  if (openMatch) {
    try {
      const targetUrl = await openTargetFn(openMatch[1]);
      res.writeHead(302, {
        Location: targetUrl,
        "Cache-Control": "no-store, private",
        "Referrer-Policy": "no-referrer",
      });
      res.end();
    } catch (error) {
      if (error?.code === "EPORTAL_LOGIN_REQUIRED") {
        res.writeHead(302, {
          Location: "/server-login/?force=1&next=%2Flibrary",
          "Cache-Control": "no-store",
        });
        res.end();
        return true;
      }
      dispatchFailure(
        sendError,
        res,
        error,
        "Unable to open official library destination.",
        "LIBRARY_OPEN_UNAVAILABLE",
      );
    }
    return true;
  }

  return false;
}

