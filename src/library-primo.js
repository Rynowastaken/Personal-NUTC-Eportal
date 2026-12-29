// Client and parsers for NUTC's public library catalog (Ex Libris Primo VE).
//
// The library moved here from SirsiDynix on 2026-12-01. Everything in this module
// uses the same anonymous "guest" access the catalog gives any signed-out visitor,
// so no ePortal, Microsoft 365 or library password is involved.

import { cleanAuthorText, cleanBookDescription, normalizeIsbn } from "./library-parsers.js";

export const PRIMO_ORIGIN = "https://nutc.primo.exlibrisgroup.com";
export const PRIMO_INSTITUTION = "886NUTC_INST";
export const PRIMO_VIEW = `${PRIMO_INSTITUTION}:NDE_2026_V1`;
const API_BASE = `${PRIMO_ORIGIN}/primaws/rest`;
const RECORD_CONTEXT = { search_scope: "MyInstitution", lang: "zh-tw", vid: PRIMO_VIEW };

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** Primo answers signed-out visitors with HTTP 401 once offset + limit passes this. */
export const PRIMO_GUEST_RESULT_LIMIT = 480;

const MAX_HOLDINGS = 12;
const HOLDING_CONCURRENCY = 4;
const MAX_COPIES_PER_HOLDING = 50;
const TOKEN_EXPIRY_MARGIN_MS = 5 * 60_000;

const LIBRARY_FACETS = {
  SM: "facet_library,exact,10126–112773050010126",
  MS: "facet_library,exact,10126–112772720010126",
};
const PHYSICAL = "facet_tlevel,exact,available_p";
const ONLINE = "facet_tlevel,exact,online_resources";

export const CATALOG_SCOPES = {
  ALL: [],
  SM: [LIBRARY_FACETS.SM],
  MS: [LIBRARY_FACETS.MS],
  BOOK: ["facet_rtype,exact,books", PHYSICAL],
  EBOOK: ["facet_rtype,exact,books", ONLINE],
  AV: ["facet_rtype,exact,videos"],
  LANG: ["facet_location_code,exact,10126–112773050010126–z lc"],
};

export const CATALOG_FIELDS = {
  ALL: { index: "any" },
  TITLE: { index: "title" },
  AUTHOR: { index: "creator" },
  JOURNAL: { index: "title", include: ["facet_rtype,exact,journals"] },
  SUBJECT: { index: "sub" },
  ISBN: { index: "isbn" },
  ISSN: { index: "issn" },
};

// New arrivals at each branch. Primo's wider "90 days back" bucket still contains
// every record that came over in the December migration, so it is useless here.
export const CATALOG_PRESETS = {
  "": [],
  SMNEW: ["facet_newrecords,exact,30 days back", LIBRARY_FACETS.SM],
  MSNEW: ["facet_newrecords,exact,30 days back", LIBRARY_FACETS.MS],
};

export const CATALOG_SORTS = {
  RE: "rank",
  PD: "date_d",
  PA: "date_a",
  TL: "title",
  AT: "author",
};

const TAG_FACETS = {
  SUBJECT: "facet_topic",
  LANGUAGE: "facet_lang",
  ITYPE: "facet_rtype",
  SDGS: "facet_lds01",
};
const YEAR_RANGE = /^(\d{4})-(\d{4})$/;

const LANGUAGE_LABELS = {
  chi: "中文",
  eng: "英文",
  jpn: "日文",
  kor: "韓文",
  tha: "泰文",
  vie: "越南文",
  ind: "印尼文",
  may: "馬來文",
  fre: "法文",
  ger: "德文",
  spa: "西班牙文",
  por: "葡萄牙文",
  ita: "義大利文",
  rus: "俄文",
  lat: "拉丁文",
  mul: "多語",
};

const TYPE_LABELS = {
  books: "圖書",
  book_chapters: "圖書章節",
  journals: "期刊",
  articles: "期刊文獻",
  dissertations: "論文",
  conference_proceedings: "會議論文",
  videos: "影片",
  audios: "錄音",
  images: "影像",
  scores: "樂譜",
  maps: "地圖",
  databases: "資料庫",
  text_resources: "文字資料",
  collection: "主題館藏",
  other: "其他",
};

const RECORD_ID = /^99\d{8,20}$/;
const RECORD_PATH = /^\/nde\/fulldisplay\?docid=alma(99\d{8,20})$/;

function primoError(message, code, statusCode = 502) {
  return Object.assign(new Error(message), { code, statusCode });
}

export function isPrimoRecordId(raw = "") {
  return RECORD_ID.test(String(raw || ""));
}

export function primoDetailPath(id) {
  return `/nde/fulldisplay?docid=alma${id}`;
}

/** Record id for a detail path produced by `primoDetailPath`, or "" for anything else. */
export function primoIdFromDetailPath(detailPath = "") {
  return String(detailPath || "").trim().match(RECORD_PATH)?.[1] || "";
}

export function primoRecordUrl(id) {
  const params = new URLSearchParams({
    docid: `alma${id}`,
    context: "L",
    tab: "LibraryCatalog",
    ...RECORD_CONTEXT,
  });
  return `${PRIMO_ORIGIN}/nde/fulldisplay?${params}`;
}

/** Official pages that replaced the retired OPAC. The account page asks for a Microsoft 365 login. */
export const PRIMO_HOME_URL = `${PRIMO_ORIGIN}/nde/home?${new URLSearchParams({ vid: PRIMO_VIEW, lang: "zh-tw" })}`;
export const PRIMO_ACCOUNT_URL = `${PRIMO_ORIGIN}/nde/login?${new URLSearchParams({
  vid: PRIMO_VIEW,
  lang: "zh-tw",
  toState: "account/overview",
  toParams: "{}",
})}`;
export const PRIMO_JOURNALS_URL = `${PRIMO_ORIGIN}/nde/jsearch?${new URLSearchParams({ vid: PRIMO_VIEW, lang: "zh-tw" })}`;
export const PRIMO_DATABASES_URL = `${PRIMO_ORIGIN}/nde/dbsearch?${new URLSearchParams({ vid: PRIMO_VIEW, lang: "zh-tw" })}`;
export const PRIMO_PURCHASE_URL = `${PRIMO_ORIGIN}/nde/purchaseRequest?${new URLSearchParams({ vid: PRIMO_VIEW, lang: "zh-tw" })}`;

// ---------------------------------------------------------------------------
// Guest token + requests

let guestToken = null;
let guestTokenInFlight = null;

export function clearPrimoGuestToken() {
  guestToken = null;
}

async function primoFetch(url, init = {}, timeoutMs = 15_000) {
  try {
    return await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...init.headers },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw primoError("館藏系統回應逾時，請稍後再試。", "LIBRARY_CATALOG_TIMEOUT", 504);
    }
    throw primoError("目前無法連線到館藏系統，請稍後再試。", "LIBRARY_CATALOG_UNAVAILABLE");
  }
}

function tokenExpiry(token) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (Number.isFinite(exp)) return exp * 1000;
  } catch {
    // Not a readable JWT; fall through to a short lifetime.
  }
  return Date.now() + 30 * 60_000;
}

async function getGuestToken() {
  if (guestToken && Date.now() < guestToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS) {
    return guestToken.value;
  }
  if (!guestTokenInFlight) {
    guestTokenInFlight = (async () => {
      const params = new URLSearchParams({
        isGuest: "true",
        lang: "zh-tw",
        viewId: PRIMO_VIEW,
        targetUrl: `${PRIMO_ORIGIN}/nde/search`,
      });
      const response = await primoFetch(
        `${API_BASE}/pub/institution/${PRIMO_INSTITUTION}/guestJwt?${params}`,
      );
      const value = response.ok ? await response.json().catch(() => "") : "";
      if (typeof value !== "string" || !value) {
        throw primoError("館藏系統暫時無法使用，請稍後再試。", "LIBRARY_CATALOG_UNAVAILABLE");
      }
      guestToken = { value, expiresAt: tokenExpiry(value) };
      return value;
    })().finally(() => {
      guestTokenInFlight = null;
    });
  }
  return guestTokenInFlight;
}

async function primoRequest(path, params, { body, timeoutMs } = {}) {
  const url = `${API_BASE}${path}?${new URLSearchParams(params)}`;
  const send = async () =>
    primoFetch(
      url,
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${await getGuestToken()}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs,
    );

  let response = await send();
  if (response.status === 401 || response.status === 403) {
    // The server may have dropped the token early; one fresh token is worth a try.
    void response.body?.cancel().catch(() => {});
    clearPrimoGuestToken();
    response = await send();
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw primoError(
      `館藏系統暫時無法使用（HTTP ${response.status}）。`,
      "LIBRARY_CATALOG_UNAVAILABLE",
    );
  }
  return response;
}

async function primoJson(path, params, options) {
  const response = await primoRequest(path, params, options);
  try {
    return await response.json();
  } catch {
    throw primoError("館藏系統回傳了無法讀取的資料。", "LIBRARY_CATALOG_UNAVAILABLE");
  }
}

// ---------------------------------------------------------------------------
// Record parsing

function first(values) {
  return Array.isArray(values) ? String(values[0] ?? "") : String(values ?? "");
}

function list(values) {
  return Array.isArray(values) ? values.map((v) => String(v ?? "")) : [];
}

/** Primo appends a normalised search form after `$$Q`; only the part before it is for display. */
function displayText(raw = "") {
  return String(raw || "")
    .split("$$")[0]
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueText(values) {
  const seen = new Set();
  const out = [];
  for (const raw of list(values)) {
    const text = displayText(raw);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function cleanTitle(raw = "") {
  return displayText(raw).replace(/\s*[/／]\s*$/, "").trim();
}

function cleanPerson(raw = "") {
  return cleanAuthorText(displayText(raw))
    .replace(/[,，]?\s*(?:author|editor|contributor|creator)\.?$/i, "")
    .replace(/[,，]\s*$/, "")
    .trim();
}

/** `2025民114`, `c2020` and `民81` all become a plain Gregorian year. */
export function parsePublicationYear(raw = "") {
  const text = String(raw || "");
  const gregorian = text.match(/(?:1[4-9]|20)\d{2}(?!\d)/);
  if (gregorian) return gregorian[0];
  const minguo = text.match(/民(\d{2,3})(?!\d)/);
  return minguo ? String(Number(minguo[1]) + 1911) : "";
}

function pickIsbn(values) {
  for (const raw of list(values)) {
    const isbn = normalizeIsbn(raw);
    if (isbn) return isbn;
  }
  return "";
}

/**
 * `available`, `unavailable` or `online`; "" when the catalog does not say.
 * A printed copy on the shelf wins, but a loaned-out book with an e-book is still readable.
 */
function availabilityFrom(delivery) {
  const holdings = Array.isArray(delivery?.holding) ? delivery.holding : [];
  const flags = list(delivery?.availability);
  if (holdings.some((h) => h?.availabilityStatus === "available")) return "available";
  if (flags.some((flag) => ["not_restricted", "online", "fulltext"].includes(flag))) {
    return "online";
  }
  if (holdings.length && holdings.every((h) => h?.availabilityStatus === "unavailable")) {
    return "unavailable";
  }
  return "";
}

function campusFrom(holdings) {
  if (holdings.length === 1) {
    return displayText(holdings[0].subLocation || holdings[0].mainLocation);
  }
  return uniqueText(holdings.map((h) => h?.mainLocation)).join("、");
}

export function parsePrimoRecord(doc) {
  const display = doc?.pnx?.display || {};
  const id = first(display.mms) || first(doc?.pnx?.control?.sourcerecordid);
  const title = cleanTitle(first(display.title));
  if (!isPrimoRecordId(id) || !title) return null;

  const holdings = Array.isArray(doc?.delivery?.holding) ? doc.delivery.holding : [];
  const shelf = holdings.find((h) => h?.availabilityStatus === "available") || holdings[0];
  return {
    id,
    title,
    author: cleanPerson(first(display.creator) || first(display.contributor)),
    publisherYear: parsePublicationYear(first(display.creationdate)),
    isbn: pickIsbn(doc?.pnx?.addata?.isbn),
    callNumber: displayText(shelf?.callNumber),
    campus: campusFrom(holdings),
    availabilityStatus: availabilityFrom(doc?.delivery),
    detailPath: primoDetailPath(id),
    officialUrl: primoRecordUrl(id),
  };
}

function facetGroup(facets, name, key, label, toLabel) {
  const source = (Array.isArray(facets) ? facets : []).find((f) => f?.name === name);
  const items = [];
  for (const entry of Array.isArray(source?.values) ? source.values : []) {
    const value = String(entry?.value ?? "");
    const text = toLabel(value);
    if (!text || /[\t|]/.test(value)) continue;
    items.push({
      qf: `${key}\t${label}\t${value}\t${text}`,
      label: text,
      count: Number.parseInt(entry?.count, 10) || 0,
    });
  }
  return { key, label, items: items.slice(0, 20) };
}

/** Primo only reports the oldest and newest year, so offer fixed ranges inside that span. */
function yearGroup(facets, now) {
  const bounds = ((Array.isArray(facets) ? facets : []).find((f) => f?.name === "creationdate")
    ?.values || [])
    .map((v) => Number.parseInt(v?.value, 10))
    .filter(Number.isFinite);
  const group = { key: "PUBDATE", label: "出版年", items: [] };
  if (!bounds.length) return group;
  const newest = Math.max(...bounds);
  const oldest = Math.min(...bounds);
  const thisYear = now.getFullYear();
  for (const [from, to, label] of [
    [thisYear, thisYear, `${thisYear}`],
    [thisYear - 1, thisYear - 1, `${thisYear - 1}`],
    [thisYear - 2, thisYear, "近 3 年"],
    [thisYear - 4, thisYear, "近 5 年"],
    [thisYear - 9, thisYear, "近 10 年"],
  ]) {
    if (to < oldest || from > newest) continue;
    group.items.push({ qf: `PUBDATE\t出版年\t${from}-${to}\t${label}`, label, count: null });
  }
  return group;
}

export function parsePrimoFacets(facets, now = new Date()) {
  return [
    facetGroup(facets, "topic", "SUBJECT", "主題", (v) => v),
    facetGroup(facets, "lang", "LANGUAGE", "語言", (v) => LANGUAGE_LABELS[v] || ""),
    yearGroup(facets, now),
    facetGroup(facets, "rtype", "ITYPE", "資料類型", (v) => TYPE_LABELS[v] || ""),
    facetGroup(facets, "lds01", "SDGS", "SDGs", (v) => {
      const match = v.match(/^Sdg(\d{1,2})\s+([^\sA-Za-z]+)/);
      return match ? `SDG ${match[1]} ${match[2]}` : "";
    }),
  ].filter((group) => group.items.length > 0);
}

/** Turn a facet tag from `parsePrimoFacets` back into a filter; null when it is not one of ours. */
export function primoFilterFromTag(tag = "") {
  const parts = String(tag || "").split("\t");
  if (parts.length !== 4) return null;
  const [key, , value] = parts;
  if (!value || value.length > 180 || /[|\r\n]/.test(tag)) return null;
  if (key === "PUBDATE") {
    const range = value.match(YEAR_RANGE);
    return range ? `facet_searchcreationdate,exact,${range[1]}|,|${range[2]}` : null;
  }
  return Object.hasOwn(TAG_FACETS, key) ? `${TAG_FACETS[key]},exact,${value}` : null;
}

// ---------------------------------------------------------------------------
// Search

async function searchPrimo({ q, include = [], exclude = [], sort = "rank", offset = 0, limit }) {
  return primoJson(
    "/pub/pnxs",
    {
      acTriggered: "false",
      blendFacetsSeparately: "false",
      getMore: "0",
      inst: PRIMO_INSTITUTION,
      lang: "zh-tw",
      limit: String(limit),
      newspapersActive: "false",
      newspapersSearch: "false",
      offset: String(offset),
      pcAvailability: "false",
      q,
      qExclude: exclude.join("|,|"),
      qInclude: include.join("|,|"),
      rtaLinks: "true",
      scope: "MyInstitution",
      skipDelivery: "N",
      sort,
      tab: "LibraryCatalog",
      vid: PRIMO_VIEW,
    },
    // The first pages answer in a second or two; the last ones can take eight.
    { timeoutMs: 25_000 },
  );
}

/** Last page a signed-out visitor may open for this page size. */
export function lastGuestPage(pageSize) {
  return Math.floor(PRIMO_GUEST_RESULT_LIMIT / pageSize);
}

function primoQuery({ q, field, scope, preset, tags }) {
  // `;` separates clauses in Primo's query language, so it must not reach it as text.
  const text = String(q || "").replace(/[;\s]+/g, " ").trim();
  const { index, include = [] } = CATALOG_FIELDS[field];
  const browsing = !text || Boolean(preset);
  const term = ["ISBN", "ISSN"].includes(field) ? text.replace(/[\s-]+/g, "") : text;
  const filters = [
    ...(preset ? CATALOG_PRESETS[preset] : CATALOG_SCOPES[scope]),
    ...(browsing ? [] : include),
    ...tags.map(primoFilterFromTag),
  ];
  // Browsing everything otherwise opens with thousands of e-journal and collection records.
  const everything =
    browsing && !preset && scope === "ALL" && !tags.some((tag) => tag.startsWith("ITYPE\t"));
  return {
    // An empty "title begins with" is how Primo lists everything.
    q: browsing ? "title,begins_with," : `${index},contains,${term}`,
    include: [...new Set(filters)],
    exclude: everything ? ["facet_rtype,exact,collection", "facet_rtype,exact,journals"] : [],
  };
}

/**
 * Search or browse the catalog. Inputs must already be validated keys of the
 * tables above; `tags` must be tags accepted by `primoFilterFromTag`.
 *
 * Primo computes facets in the background, so `facets` can be empty the first time
 * a query is seen; `fetchPrimoFacets` picks them up afterwards.
 */
export async function searchPrimoCatalog({ sort, page, pageSize, ...criteria }) {
  const wantedPage = Math.min(page, lastGuestPage(pageSize));
  const data = await searchPrimo({
    ...primoQuery(criteria),
    sort: CATALOG_SORTS[sort],
    offset: (wantedPage - 1) * pageSize,
    limit: pageSize,
  });

  const totalResults = Number(data?.info?.total) || 0;
  const totalPages = Math.max(
    1,
    Math.min(Math.ceil(totalResults / pageSize), lastGuestPage(pageSize)),
  );
  return {
    page: wantedPage,
    totalResults,
    totalPages,
    truncated: totalResults > totalPages * pageSize,
    facets: parsePrimoFacets(data?.facets),
    items: (Array.isArray(data?.docs) ? data.docs : []).map(parsePrimoRecord).filter(Boolean),
  };
}

/** Facets for a search made earlier; an empty array while Primo is still counting. */
export async function fetchPrimoFacets(criteria) {
  const data = await searchPrimo({ ...primoQuery(criteria), limit: 1 });
  return parsePrimoFacets(data?.facets);
}

/** Current availability for up to one page of record ids, as `{ [id]: { availabilityStatus } }`. */
export async function fetchPrimoAvailability(ids) {
  if (!ids.length) return {};
  const data = await searchPrimo({ q: `any,contains,${ids.join(" OR ")}`, limit: ids.length });
  const wanted = new Set(ids);
  const items = {};
  for (const doc of Array.isArray(data?.docs) ? data.docs : []) {
    const record = parsePrimoRecord(doc);
    if (record && wanted.has(record.id)) {
      items[record.id] = { availabilityStatus: record.availabilityStatus };
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// Record details, copies and MARC

/** `借閱中直到2027-02-22 23:59:59 CST` becomes `到期 2027/2/22`; other statuses pass through. */
export function parseCopyStatus(raw = "") {
  const text = displayText(raw);
  const due = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  return due ? `到期 ${due[1]}/${Number(due[2])}/${Number(due[3])}` : text;
}

/** Copies plus counts from one holdings reply. Counts come from `(1 複本, 0 可取得, 0 申請)`. */
export function parsePrimoCopies(payload) {
  const locations = payload?.data?.itemInfo?.locations;
  const copies = [];
  const counts = { totalCount: 0, availableCount: 0, holdsCount: 0 };
  let counted = false;
  for (const location of Array.isArray(locations) ? locations : []) {
    const numbers = String(location?.availabilityStatement || "").match(
      /(\d+)\D+(\d+)\D+(\d+)/,
    );
    if (numbers) {
      counted = true;
      counts.totalCount += Number(numbers[1]);
      counts.availableCount += Number(numbers[2]);
      counts.holdsCount += Number(numbers[3]);
    }
    for (const item of Array.isArray(location?.items) ? location.items : []) {
      copies.push({
        branch: displayText(item?.secondarylocationname || location["sub-location"]),
        callNumber: displayText(item?.callnumber || location["call-number"]),
        itemType: uniqueText([
          item?.itemmaterial,
          item?.description,
          item?.itemcategoryname === "可借閱" ? "" : item?.itemcategoryname,
        ]).join(" · "),
        barcode: displayText(item?.itembarcode),
        status: parseCopyStatus(item?.itemstatusname),
      });
    }
  }
  return { copies, counts: counted ? counts : null };
}

async function fetchHoldingCopies(serviceId, id, holding) {
  const branch = holding?.mainLocation || "";
  const payload = await primoJson(
    `/priv/ILSServices/holdings/${serviceId}`,
    { "record-institution": PRIMO_INSTITUTION, lang: "zh-tw", vid: PRIMO_VIEW },
    {
      timeoutMs: 10_000,
      body: {
        filters: {
          startPos: 1,
          noItem: MAX_COPIES_PER_HOLDING,
          sublibrary: branch,
          sublibs: branch,
          collection: "",
          callnumber: "",
          holid: holding?.holdId || "",
          holkey: holding?.holKey || "",
          ilsRecordList: [{ institution: PRIMO_INSTITUTION, recordId: id }],
          vid: PRIMO_VIEW,
          filterCall: false,
        },
        locations: [holding],
        hideResourceSharing: false,
      },
    },
  );
  return parsePrimoCopies(payload);
}

function shelfSummary(holding) {
  const status = { available: "在架上", unavailable: "不在架上" }[holding?.availabilityStatus];
  return {
    branch: displayText(holding?.subLocation || holding?.mainLocation),
    callNumber: displayText(holding?.callNumber),
    itemType: "",
    barcode: "",
    status: status || "",
  };
}

/** Per-copy status is a bonus: if it fails, fall back to one line per shelf and no counts. */
async function fetchCopies(id, holdings) {
  if (!holdings.length) return { copies: [], availability: null };
  const results = [];
  try {
    const service = await primoJson(
      `/pub/getPhysicalService/${id}`,
      {
        lang: "zh-tw",
        recordOwner: PRIMO_INSTITUTION,
        sourceRecordId: id,
        resource_type: "book",
        isRapido: "false",
        vid: PRIMO_VIEW,
      },
      { timeoutMs: 10_000 },
    );
    const serviceId = String(service?.physicalServiceId || "");
    if (/^\d+$/.test(serviceId)) {
      for (let i = 0; i < holdings.length; i += HOLDING_CONCURRENCY) {
        results.push(
          ...(await Promise.allSettled(
            holdings
              .slice(i, i + HOLDING_CONCURRENCY)
              .map((holding) => fetchHoldingCopies(serviceId, id, holding)),
          )),
        );
      }
    }
  } catch {
    // Handled below: every shelf without a result gets its summary line.
  }

  const total = { totalCount: 0, availableCount: 0, holdsCount: 0 };
  let complete = true;
  const copies = holdings.flatMap((holding, index) => {
    const hit = results[index]?.status === "fulfilled" ? results[index].value : null;
    if (hit?.counts) {
      for (const key of Object.keys(total)) total[key] += hit.counts[key];
    } else {
      complete = false;
    }
    return hit?.copies.length ? hit.copies : [shelfSummary(holding)];
  });
  return { copies, availability: complete ? total : null };
}

/** Full record for the book dialog, or null when the catalog has no such record. */
export async function fetchPrimoItem(id) {
  const doc = await primoJson(`/pub/pnxs/L/alma${id}`, RECORD_CONTEXT);
  const record = parsePrimoRecord(doc);
  if (!record || record.id !== id) return null;

  const { display, addata = {} } = doc.pnx;
  const holdings = (Array.isArray(doc.delivery?.holding) ? doc.delivery.holding : []).slice(
    0,
    MAX_HOLDINGS,
  );
  const { copies, availability } = await fetchCopies(id, holdings);
  const author = record.author.toLowerCase();
  return {
    ...record,
    titleId: id,
    publisherYear: [displayText(first(display.publisher)), record.publisherYear]
      .filter(Boolean)
      .join(", "),
    contributors: [...new Set(list(display.contributor).map(cleanPerson))]
      .filter((name) => name && name.toLowerCase() !== author)
      .slice(0, 8),
    edition: displayText(first(display.edition)),
    physicalDesc: displayText(first(display.format)),
    series: uniqueText(display.series).join("；"),
    language: list(display.language)
      .map((code) => LANGUAGE_LABELS[code] || code)
      .join("、"),
    subjects: uniqueText(display.subject),
    summary: cleanBookDescription(first(display.description)),
    notes: uniqueText(addata.notes),
    holdings: copies,
    availability,
  };
}

/** Parse Primo's plain-text MARC (`245<TAB>10$aTitle $cAuthor`). */

/** Short records for a list of ids, in the same order; ones the catalog cannot find are left out. */
export async function fetchPrimoRecords(ids) {
  const records = [];
  for (let i = 0; i < ids.length; i += HOLDING_CONCURRENCY) {
    const batch = await Promise.all(
      ids.slice(i, i + HOLDING_CONCURRENCY).map(async (id) => {
        const doc = await primoJson(`/pub/pnxs/L/alma${id}`, RECORD_CONTEXT).catch(() => null);
        const record = doc && parsePrimoRecord(doc);
        return record?.id === id ? record : null;
      }),
    );
    records.push(...batch.filter(Boolean));
  }
  return records;
}

// ---------------------------------------------------------------------------
// Electronic databases

const DATABASE_PAGE_SIZE = 50;
const MAX_DATABASES = 450;

/** The school's own categories, as the catalog names them. */
export const DATABASE_CATEGORIES = {
  中文: "語文─中文",
  英文: "語文─英文",
  日文: "語文─日文",
  論文比對: "資源類型─論文比對",
  資訊與流通學院: "適用學院─資訊與流通學院",
  商學院: "適用學院─商學院",
  設計學院: "適用學院─設計學院",
  語文學院: "適用學院─語文學院",
  中護健康學院: "適用學院─中護健康學院",
  智慧產業學院: "適用學院─智慧產業學院",
};

function webUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

export function parsePrimoDatabase(doc) {
  const display = doc?.pnx?.display || {};
  const id = String(first(doc?.pnx?.control?.recordid) || "").replace(/^alma/, "");
  const name = displayText(first(display.title));
  if (!isPrimoRecordId(id) || !name) return null;
  return {
    id,
    name,
    publisher: displayText(first(display.publisher)),
    description: cleanBookDescription(first(display.description)),
    openPath: `/library/open/database-${id}`,
    // Manuals and notices the library attached to the record.
    guides: (Array.isArray(doc.delivery?.link) ? doc.delivery.link : [])
      .map((link) => ({ label: displayText(link.displayLabel) || "使用說明", url: webUrl(link.linkURL) }))
      .filter((link) => link.url)
      .slice(0, 4),
  };
}

/** Every database, or every one in a `DATABASE_CATEGORIES` entry, by title. */
export async function fetchPrimoDatabases(category = "") {
  const wanted = category ? `category,${DATABASE_CATEGORIES[category]}` : "?";
  const page = (offset) =>
    primoJson("/pub/pnxs", {
      databases: wanted,
      q: category ? "" : "any,contains,?",
      qInclude: "",
      qExclude: "",
      inst: PRIMO_INSTITUTION,
      lang: "zh-tw",
      vid: PRIMO_VIEW,
      tab: "jsearch_slot",
      scope: "jsearch_slot",
      sort: "title",
      skipDelivery: "N",
      pcAvailability: "true",
      rtaLinks: "true",
      limit: String(DATABASE_PAGE_SIZE),
      offset: String(offset),
    });
  const firstPage = await page(0);
  const total = Math.min(Number(firstPage.info?.total) || 0, MAX_DATABASES);
  const offsets = [];
  for (let offset = DATABASE_PAGE_SIZE; offset < total; offset += DATABASE_PAGE_SIZE) offsets.push(offset);
  const pages = [firstPage, ...(await Promise.all(offsets.map(page)))];
  const databases = pages.flatMap((entry) => entry.docs || []).map(parsePrimoDatabase).filter(Boolean);
  return [...new Map(databases.map((entry) => [entry.id, entry])).values()];
}

/** Where a database opens right now. The catalog makes these links on request, so none is stored. */
export async function fetchPrimoDatabaseUrl(id) {
  const reply = await primoJson(`/pub/edelivery/alma${id}`, { vid: PRIMO_VIEW, lang: "zh-tw" });
  for (const service of reply.electronicServices || []) {
    const url = new URL(String(service?.serviceUrl || "/"), PRIMO_ORIGIN);
    if (url.origin === PRIMO_ORIGIN && url.pathname === "/view/action/uresolver.do") return url.href;
  }
  return primoRecordUrl(id);
}

export function parsePrimoMarc(text = "") {
  const entries = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const [tag, ...rest] = line.split("\t");
    const value = rest.join(" ").trim();
    // 999 holds item notes copied from the retired system, including out-of-date loan states.
    if (!/^(?:\d{3}|leader)$/.test(tag) || tag === "999" || !value) continue;
    const field = value.match(/^([0-9#]{2})(\$.*)$/);
    entries.push({
      tag: tag === "leader" ? "LDR" : tag,
      indicators: field ? field[1].replaceAll("#", " ") : "  ",
      text: field ? field[2].replace(/(^|\s)\$([a-z0-9])/g, "$1$$$2 ") : value,
    });
  }
  return entries;
}

export async function fetchPrimoMarc(id) {
  const response = await primoRequest("/pub/sourceRecord", {
    docId: `alma${id}`,
    recordOwner: PRIMO_INSTITUTION,
    lang: "zh-tw",
    vid: PRIMO_VIEW,
  });
  return parsePrimoMarc(await response.text());
}
