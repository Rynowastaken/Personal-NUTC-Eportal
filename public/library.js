// NUTC Portal Library Hub: modern search-first Operate interface under /library.
// Shares public/ais.css design tokens & chrome while talking strictly to /api/library/*.
(() => {
  "use strict";

  const BASE = "/library";
  const DEMO = globalThis.__NUTC_DEMO__?.hub === "library" ? globalThis.__NUTC_DEMO__ : null;
  const ROUTES = {
    "": "home",
    catalog: "catalog",
    favorites: "favorites",
    loans: "loans",
    rooms: "rooms",
    resources: "resources",
  };
  const NAV = [
    ["home", "總覽"],
    ["catalog", "館藏"],
    ["favorites", "清單"],
    ["loans", "借閱"],
    ["rooms", "空間"],
    ["resources", "資源"],
  ];

  const SCOPES = [
    ["ALL", "全部"],
    ["SM", "三民總館"],
    ["MS", "民生分館"],
    ["BOOK", "紙本圖書"],
    ["EBOOK", "電子書"],
    ["AV", "視聽影片"],
    ["LANG", "語言中心"],
  ];

  const SORTS = [
    ["RE", "預設排序"],
    ["PD", "出版年（新→舊）"],
    ["PA", "出版年（舊→新）"],
    ["TL", "題名"],
    ["AT", "作者"],
  ];

  const DEFAULT_CATALOG_PAGE_SIZE = 24;
  const CATALOG_PAGE_SIZES = [
    ["12", "每頁 12 筆"],
    ["24", "每頁 24 筆"],
    ["36", "每頁 36 筆"],
    ["48", "每頁 48 筆"],
  ];
  const VALID_CATALOG_PAGE_SIZES = new Set([12, 24, 36, 48]);

  function normalizeCatalogPageSize(val) {
    const parsed = Number.parseInt(String(val ?? "").trim(), 10);
    return VALID_CATALOG_PAGE_SIZES.has(parsed) ? parsed : DEFAULT_CATALOG_PAGE_SIZE;
  }

  function formatNumber(val) {
    const n = Number(val);
    return Number.isFinite(n) ? n.toLocaleString("en-US") : String(val ?? "");
  }

  function tagLabelFromQf(qf) {
    const parts = String(qf || "").split("\t");
    return parts[3] || parts[2] || String(qf || "");
  }

  const FIELDS = [
    ["ALL", "所有欄位"],
    ["TITLE", "題名"],
    ["AUTHOR", "著者"],
    ["SUBJECT", "主題"],
    ["JOURNAL", "期刊名"],
    ["ISBN", "ISBN"],
    ["ISSN", "ISSN"],
  ];

  /** Label and the school's category name; the first one lists everything. */
  const DB_FILTERS = [
    ["全部資料庫", ""],
    ["中文", "中文"],
    ["英文", "英文"],
    ["日文", "日文"],
    ["論文比對", "論文比對"],
    ["資訊與流通", "資訊與流通學院"],
    ["商學院", "商學院"],
    ["設計學院", "設計學院"],
    ["語文學院", "語文學院"],
    ["中護健康", "中護健康學院"],
    ["智慧產業", "智慧產業學院"],
  ];

  // ---------------------------------------------------------------------------
  // Routing

  function routeUrl(subPath = "", search = "") {
    const clean = String(subPath || "").replace(/^\/+|\/+$/g, "");
    if (!DEMO) {
      return `${clean ? `${BASE}/${clean}` : BASE}${search || ""}`;
    }
    const params = new URLSearchParams(search || "");
    const next = new URLSearchParams();
    if (clean) next.set("r", clean);
    for (const [k, v] of params.entries()) {
      if (k === "r") continue;
      next.append(k, v);
    }
    const qs = next.toString();
    return `${location.pathname}${qs ? `?${qs}` : ""}`;
  }

  function matchRoute(url) {
    if (url.pathname.startsWith(`${BASE}/open/`)) return null;
    if (DEMO) {
      let rest = "";
      if (url.pathname === location.pathname) {
        const params = url.searchParams || new URL(url.href).searchParams;
        rest = (params.get("r") || "").replace(/^\/+|\/+$/g, "");
      } else if (url.pathname === BASE || url.pathname.startsWith(`${BASE}/`)) {
        rest = url.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, "");
      } else {
        return null;
      }
      return { name: ROUTES[rest] || "home" };
    }
    if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return null;
    const rest = url.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, "");
    return { name: ROUTES[rest] || "home" };
  }

  function hrefFor(name) {
    return routeUrl(name === "home" ? "" : name);
  }

  function navigate(href, { replace = false } = {}) {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin || !matchRoute(url)) {
      location.assign(url.href);
      return;
    }
    let nextPath = url.pathname + url.search;
    if (DEMO && (url.pathname === BASE || url.pathname.startsWith(`${BASE}/`))) {
      const rest = url.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, "");
      nextPath = routeUrl(rest, url.search);
    }
    history[replace ? "replaceState" : "pushState"](
      null,
      "",
      nextPath,
    );
    render();
  }

  NutcHub.interceptInternalLinks(matchRoute, navigate);

  window.addEventListener("popstate", () => render());

  // ---------------------------------------------------------------------------
  // DOM & SVG icon helpers (uniform 1.75 stroke)

  const { h } = NutcHub;

  function replaceNodes(parent, ...children) {
    parent.replaceChildren(
      ...children.flat(Infinity).filter((c) => c != null && c !== false),
    );
  }

  const ICONS = {
    ...NutcHub.ICONS,
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    spark: '<path d="M12 2.5v19M3.77 7.25l16.46 9.5M20.23 7.25l-16.46 9.5"/>',
  };

  const iconTemplates = new Map();
  function icon(name, cls = "i") {
    const key = ICONS[name] ? name : "book";
    let tpl = iconTemplates.get(key);
    if (!tpl) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = ICONS[name] || ICONS.book;
      tpl = svg;
      iconTemplates.set(key, tpl);
    }
    const node = tpl.cloneNode(true);
    node.setAttribute("class", cls);
    return node;
  }

  // ---------------------------------------------------------------------------
  // API Client + State

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw NutcHub.responseError(res.status, data, `Request failed (${res.status})`);
    }
    return data;
  }

  const CATALOG_VIEW_STORAGE_KEY = "nutc.library.catalogView";
  const CATALOG_PAGE_SIZE_STORAGE_KEY = "nutc.library.catalogPageSize";

  function loadSavedCatalogView() {
    try {
      return localStorage.getItem(CATALOG_VIEW_STORAGE_KEY) === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  }

  function saveCatalogView(mode) {
    try {
      localStorage.setItem(CATALOG_VIEW_STORAGE_KEY, mode);
    } catch {}
  }

  function loadSavedCatalogPageSize() {
    try {
      return normalizeCatalogPageSize(localStorage.getItem(CATALOG_PAGE_SIZE_STORAGE_KEY));
    } catch {
      return DEFAULT_CATALOG_PAGE_SIZE;
    }
  }

  function saveCatalogPageSize(size) {
    try {
      localStorage.setItem(CATALOG_PAGE_SIZE_STORAGE_KEY, String(normalizeCatalogPageSize(size)));
    } catch {}
  }

  const state = {
    downloads: null,
    downloadsError: null,
    downloadsLoading: false,

    rooms: {
      kind: "carrel",
      screen: "1",
      month: new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7),
      day: "",
      calendar: null,
      loading: false,
      loaded: false,
      error: null,
      bookings: null,
      bookingsLoading: false,
      bookingsLoaded: false,
      bookingsError: null,
    },

    // Loans and holds stay in memory; they are never written to the page snapshot.
    account: null,
    accountLoading: false,
    accountError: "",
    accountLoadedAt: 0,
    accountConfirmingDisconnect: false,

    favorites: [],
    favoritesLoaded: false,
    favoritesLoading: false,
    favoritesError: "",
    favoritesQuery: "",
    favoriteIds: new Set(),
    favoritePendingIds: new Set(),

    catalogQuery: "",
    catalogDraftQ: "",
    catalogField: "ALL",
    catalogScope: "ALL",
    catalogPreset: "",
    catalogSort: "RE",
    catalogView: loadSavedCatalogView(),
    catalogPageSize: loadSavedCatalogPageSize(),
    catalogTags: [],
    catalogFacetGroup: "SUBJECT",
    catalogPage: 1,
    lastCatalogSearch: null,
    catalogData: null,
    catalogLoading: false,
    catalogError: "",
    catalogAppending: false,
    catalogAppendError: "",

    dbFilterIdx: 0,
    dbKeyword: "",
    dbDraftKeyword: "",
    dbData: null,
    dbLoading: false,
    dbError: "",
  };

  const LIBRARY_SNAPSHOT_KEY = "nutc.library.snapshot.v3";
  const LIBRARY_SNAPSHOT_TTL_MS = 30 * 60_000;
  const BOOK_DETAIL_CLIENT_TTL_MS = 2 * 60_000;
  const clientBookDetailCache = new Map();
  const bookDetailInFlight = new Map();
  let workspacePreloadStarted = false;
  let snapshotSaveTimer = null;

  function clearLibrarySnapshot() {
    if (DEMO) return;
    try {
      sessionStorage.removeItem(LIBRARY_SNAPSHOT_KEY);
    } catch {}
  }

  function scheduleLibrarySnapshotSave() {
    if (DEMO) return;
    if (snapshotSaveTimer) return;
    snapshotSaveTimer = setTimeout(() => {
      snapshotSaveTimer = null;
      try {
        const defaultCatalogKey = buildCatalogSearchParams({
          q: "",
          field: "ALL",
          scope: "ALL",
          preset: "",
          sort: "RE",
          tags: [],
          page: 1,
          pageSize: state.catalogPageSize,
        }).toString();
        const defaultCatalog = getClientCatalogCache(defaultCatalogKey);
        sessionStorage.setItem(
          LIBRARY_SNAPSHOT_KEY,
          JSON.stringify({
            savedAt: Date.now(),
            favorites: state.favoritesLoaded ? state.favorites : null,
            defaultCatalog: defaultCatalog
              ? { key: defaultCatalogKey, value: defaultCatalog }
              : null,
            dbData: state.dbFilterIdx === 0 && !state.dbKeyword && state.dbData ? state.dbData : null,
          }),
        );
      } catch {
        // Ignore quota / storage access failures cleanly.
      }
    }, 120);
  }

  function hydrateLibrarySnapshot() {
    if (DEMO) return;
    try {
      const raw = sessionStorage.getItem(LIBRARY_SNAPSHOT_KEY);
      if (!raw) return;
      const snap = JSON.parse(raw);
      if (!snap || typeof snap !== "object") return;
      if (!snap.savedAt || Date.now() - snap.savedAt > LIBRARY_SNAPSHOT_TTL_MS) {
        sessionStorage.removeItem(LIBRARY_SNAPSHOT_KEY);
        return;
      }
      if (Array.isArray(snap.favorites)) {
        syncFavoritesState(snap.favorites);
        state.favoritesLoaded = true;
      }
      if (snap.defaultCatalog?.key && snap.defaultCatalog?.value) {
        clientCatalogCache.set(snap.defaultCatalog.key, {
          value: snap.defaultCatalog.value,
          expiresAt: snap.savedAt + CATALOG_CLIENT_TTL_MS,
        });
      }
      if (snap.dbData && typeof snap.dbData === "object") {
        state.dbData = snap.dbData;
      }
    } catch {
      clearLibrarySnapshot();
    }
  }

  async function loadDownloads() {
    if (state.downloadsLoading) return;
    state.downloadsLoading = true;
    state.downloadsError = null;
    try {
      state.downloads = (await apiJson("/api/library/downloads")).files;
    } catch (error) {
      state.downloadsError = error;
    } finally {
      state.downloadsLoading = false;
      renderIfOn("resources");
    }
  }

  function extractBookId(item) {
    if (!item) return "";
    return String(item.id || "").trim();
  }

  function buildFavoritePayload(item, fallback = {}) {
    const id = extractBookId(item) || extractBookId(fallback);
    return {
      id,
      title: String(item?.title || fallback?.title || "").trim(),
      author: String(item?.author || fallback?.author || "").trim(),
      publisherYear: String(item?.publisherYear || fallback?.publisherYear || "").trim(),
      isbn: String(item?.isbn || fallback?.isbn || "").trim(),
      callNumber: String(
        item?.callNumber || item?.holdings?.[0]?.callNumber || fallback?.callNumber || "",
      ).trim(),
      campus: String(
        item?.campus || item?.holdings?.[0]?.branch || fallback?.campus || "",
      ).trim(),
      detailPath: String(item?.detailPath || fallback?.detailPath || "").trim(),
      officialUrl: String(item?.officialUrl || fallback?.officialUrl || "").trim(),
      coverProxyUrl: String(item?.coverProxyUrl || fallback?.coverProxyUrl || "").trim(),
    };
  }

  function syncFavoritesState(items) {
    const known = new Map(state.favorites.map((fav) => [String(fav.id), fav.availabilityStatus]));
    state.favorites = (Array.isArray(items) ? items : []).map((item) => ({
      ...item,
      availabilityStatus: item.availabilityStatus ?? known.get(String(item.id)),
    }));
    state.favoriteIds = new Set(state.favorites.map((item) => String(item.id)));
  }

  function applyFavoriteButtonState(btn, id) {
    const isFav = state.favoriteIds.has(id);
    btn.setAttribute("aria-pressed", String(isFav));
    btn.disabled = state.favoritePendingIds.has(id);
    const label = isFav ? "從清單移除" : "加入清單";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    const txt = btn.querySelector("[data-fav-label]");
    if (txt) txt.textContent = isFav ? "已在清單" : "加入清單";
  }

  function syncAllFavoriteButtonsInDom() {
    for (const btn of document.querySelectorAll(".fav-btn[data-fav-book-id]")) {
      const id = btn.getAttribute("data-fav-book-id");
      if (id) applyFavoriteButtonState(btn, id);
    }
  }

  function syncFavoriteButtonsInDom(bookId) {
    const id = String(bookId || "").trim();
    if (!id) return;
    for (const btn of document.querySelectorAll(".fav-btn[data-fav-book-id]")) {
      if (btn.getAttribute("data-fav-book-id") !== id) continue;
      applyFavoriteButtonState(btn, id);
    }
  }

  async function loadFavorites({ silent = false } = {}) {
    if (state.favoritesLoading) return;
    state.favoritesLoading = !silent;
    state.favoritesError = "";
    try {
      const res = await apiJson("/api/library/favorites");
      syncFavoritesState(res.items);
      state.favoritesLoaded = true;
      scheduleLibrarySnapshotSave();
      syncAllFavoriteButtonsInDom();
    } catch (error) {
      if (!silent || !state.favoritesLoaded) {
        state.favoritesError = error?.message || "無法載入清單。";
      }
    } finally {
      state.favoritesLoading = false;
    }
  }

  async function toggleFavorite(item, fallback = {}) {
    const payload = buildFavoritePayload(item, fallback);
    if (!payload.id || !payload.title || state.favoritePendingIds.has(payload.id)) return;

    state.favoritePendingIds.add(payload.id);
    state.favoritesError = "";
    syncFavoriteButtonsInDom(payload.id);
    try {
      const res = state.favoriteIds.has(payload.id)
        ? await apiJson(`/api/library/favorites/${encodeURIComponent(payload.id)}`, {
            method: "DELETE",
          })
        : await apiJson("/api/library/favorites", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      syncFavoritesState(res.items);
      state.favoritesLoaded = true;
      scheduleLibrarySnapshotSave();
    } catch (error) {
      state.favoritesError = error?.message || "更新清單失敗。";
    } finally {
      state.favoritePendingIds.delete(payload.id);
      syncFavoriteButtonsInDom(payload.id);
      const current = matchRoute(new URL(location.href)) || { name: "home" };
      if (current.name === "favorites" || current.name === "home") render();
    }
  }

  function renderFavoriteButton(item, { showLabel = false, className = "fav-btn", fallback = {} } = {}) {
    const id = extractBookId(item) || extractBookId(fallback);
    if (!id) return null;
    const isFav = state.favoriteIds.has(id);
    const busy = state.favoritePendingIds.has(id);
    const ariaText = isFav ? "從清單移除" : "加入清單";
    return h(
      "button",
      {
        class: className,
        type: "button",
        disabled: busy,
        "data-fav-book-id": id,
        "aria-pressed": String(isFav),
        "aria-label": ariaText,
        title: ariaText,
        onclick: (e) => {
          e.stopPropagation();
          void toggleFavorite(item, fallback);
        },
      },
      icon("heart"),
      showLabel ? h("span", { "data-fav-label": "1" }, isFav ? "已在清單" : "加入清單") : null,
    );
  }

  let catalogRequestSeq = 0;
  const CATALOG_CLIENT_TTL_MS = 5 * 60_000;
  const clientCatalogCache = new Map();
  const prefetchInFlight = new Set();
  let nextPagePrefetchTimer = null;
  let homePrefetchScheduled = false;

  function buildCatalogSearchParams({
    q = "",
    field = "ALL",
    scope = "ALL",
    preset = "",
    sort = "RE",
    tags = [],
    page = 1,
    pageSize = state.catalogPageSize,
  } = {}) {
    const qs = new URLSearchParams({
      q: String(q || "").trim(),
      field: field || "ALL",
      scope: scope || "ALL",
      preset: preset || "",
      sort: sort || "RE",
      page: String(page || 1),
      pageSize: String(normalizeCatalogPageSize(pageSize)),
    });
    const cleanTags = Array.isArray(tags) ? [...new Set(tags.filter(Boolean))] : [];
    for (const tag of cleanTags) {
      qs.append("tag", tag);
    }
    return qs;
  }

  function getClientCatalogCache(key) {
    const entry = clientCatalogCache.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      clientCatalogCache.delete(key);
      return null;
    }
    return entry.value;
  }

  function setClientCatalogCache(key, value) {
    if (value?.facetsPending) return;
    if (clientCatalogCache.has(key)) clientCatalogCache.delete(key);
    clientCatalogCache.set(key, {
      value,
      expiresAt: Date.now() + CATALOG_CLIENT_TTL_MS,
    });
    while (clientCatalogCache.size > 30) {
      const oldestKey = clientCatalogCache.keys().next().value;
      clientCatalogCache.delete(oldestKey);
    }
  }

  function prefetchCatalogQuery(params) {
    const qs = buildCatalogSearchParams(params);
    const cacheKey = qs.toString();
    if (getClientCatalogCache(cacheKey) || prefetchInFlight.has(cacheKey)) return;
    prefetchInFlight.add(cacheKey);
    void apiJson(`/api/library/catalog/search?${qs}`)
      .then((res) => {
        setClientCatalogCache(cacheKey, res);
        if (
          !params?.q &&
          !params?.preset &&
          (params?.field || "ALL") === "ALL" &&
          (params?.scope || "ALL") === "ALL" &&
          (params?.sort || "RE") === "RE" &&
          (!params?.tags || !params.tags.length) &&
          Number(params?.page || 1) === 1
        ) {
          scheduleLibrarySnapshotSave();
        }
      })
      .catch(() => {})
      .finally(() => {
        prefetchInFlight.delete(cacheKey);
      });
  }

  function scheduleNextPagePrefetch(data) {
    if (nextPagePrefetchTimer) {
      clearTimeout(nextPagePrefetchTimer);
      nextPagePrefetchTimer = null;
    }
    if (!data || !(data.page < data.totalPages)) return;
    const nextParams = {
      q: data.query || "",
      field: data.field || "ALL",
      scope: data.scope || "ALL",
      preset: data.preset || "",
      sort: data.sort || "RE",
      tags: Array.isArray(data.tags) ? data.tags : [],
      page: (data.endPage || data.page || 1) + 1,
      pageSize: data.pageSize || state.catalogPageSize,
    };
    if (nextParams.page > (Number(data.totalPages) || 1)) return;
    nextPagePrefetchTimer = setTimeout(() => {
      nextPagePrefetchTimer = null;
      prefetchCatalogQuery(nextParams);
    }, 350);
  }

  function initLoadedCatalogData(res) {
    const pageNum = Math.max(1, Number(res?.page) || 1);
    return {
      ...res,
      page: pageNum,
      startPage: pageNum,
      endPage: pageNum,
      items: Array.isArray(res?.items) ? [...res.items] : [],
    };
  }

  function catalogHasMore(data = state.catalogData) {
    if (!data || !Array.isArray(data.items) || !data.items.length) return false;
    const endPage = Math.max(1, Number(data.endPage || data.page) || 1);
    const totalPages = Math.max(1, Number(data.totalPages) || 1);
    return endPage < totalPages;
  }

  function formatCatalogPageMeta(data) {
    if (!data) return "";
    const start = Math.max(1, Number(data.startPage || data.page) || 1);
    const end = Math.max(start, Number(data.endPage || data.page) || start);
    const totalPages = Math.max(1, Number(data.totalPages) || 1);
    const rangeLabel = start === end ? formatNumber(end) : `${formatNumber(start)}–${formatNumber(end)}`;
    return `第 ${rangeLabel} / ${formatNumber(totalPages)} 頁`;
  }

  /** Current status for saved books; search results already carry theirs. */
  async function hydrateFavoriteAvailability(items) {
    try {
      const ids = items.map((item) => item.id);
      const reply = await apiJson(
        `/api/library/catalog/availability?ids=${encodeURIComponent(ids.join(","))}`,
      );
      const found = reply?.items || {};
      for (const item of state.favorites) {
        const hit = found[item.id];
        if (!hit) continue;
        item.availabilityStatus = hit.availabilityStatus;
        for (const el of mainEl.querySelectorAll("[data-book-id]")) {
          if (el.getAttribute("data-book-id") !== String(item.id)) continue;
          el.querySelector(".book-end")?.replaceChildren(...buildBookEndChildren(item));
        }
      }
    } catch {
      // Availability lookup is best-effort; keep the list usable.
    }
  }

  const FACET_POLL_MS = 2_500;
  const MAX_FACET_POLLS = 6;
  let refreshCatalogFacetBar = () => {};

  /** The catalog sometimes counts filters after answering; pick them up without redrawing results. */
  function pollPendingFacets(data, url, reqId, attempt = 1) {
    setTimeout(async () => {
      if (reqId !== catalogRequestSeq) return;
      const res = await apiJson(url).catch(() => null);
      if (reqId !== catalogRequestSeq) return;
      if (res?.facetsPending !== false && attempt < MAX_FACET_POLLS) {
        pollPendingFacets(data, url, reqId, attempt + 1);
        return;
      }
      data.facetsPending = false;
      data.facets = Array.isArray(res?.facets) ? res.facets : [];
      refreshCatalogFacetBar();
    }, FACET_POLL_MS);
  }

  async function runCatalogSearch({
    q = state.catalogQuery,
    field = state.catalogField,
    scope = state.catalogScope,
    preset = state.catalogPreset,
    sort = state.catalogSort,
    tags = state.catalogTags,
    page = state.catalogPage,
    pageSize = state.catalogPageSize,
  } = {}) {
    const reqId = ++catalogRequestSeq;
    const cleanTags = Array.isArray(tags) ? [...new Set(tags.filter(Boolean))] : [];
    const cleanPageSize = normalizeCatalogPageSize(pageSize);
    state.catalogQuery = q;
    state.catalogDraftQ = q;
    state.catalogField = field;
    state.catalogScope = scope;
    state.catalogPreset = preset;
    state.catalogSort = sort || "RE";
    state.catalogTags = cleanTags;
    state.catalogPage = page;
    state.catalogPageSize = cleanPageSize;
    state.catalogError = "";
    state.catalogAppending = false;
    state.catalogAppendError = "";

    const qs = buildCatalogSearchParams({
      q,
      field,
      scope,
      preset,
      sort: state.catalogSort,
      tags: cleanTags,
      page,
      pageSize: cleanPageSize,
    });
    const cacheKey = qs.toString();
    const applyCatalogResult = (rawRes) => {
      const initialData = initLoadedCatalogData(rawRes);
      state.catalogData = initialData;
      if (initialData.page !== page) {
        state.catalogPage = initialData.page;
        const clampedQs = buildCatalogSearchParams({
          q,
          field,
          scope,
          preset,
          sort: state.catalogSort,
          tags: cleanTags,
          page: initialData.page,
          pageSize: cleanPageSize,
        });
        const targetUrl = routeUrl("catalog", `?${clampedQs}`);
        state.lastCatalogSearch = new URL(targetUrl, location.origin).search;
        history.replaceState(null, "", targetUrl);
      }
      state.catalogLoading = false;
      render();
      if (initialData.facetsPending) {
        pollPendingFacets(initialData, `/api/library/catalog/search?${qs}`, reqId);
      }
      scheduleNextPagePrefetch(initialData);
    };

    const cached = getClientCatalogCache(cacheKey);
    if (cached) {
      applyCatalogResult(cached);
      return;
    }

    state.catalogLoading = true;
    render();
    try {
      const res = await apiJson(`/api/library/catalog/search?${qs}`);
      if (reqId !== catalogRequestSeq) return;
      setClientCatalogCache(cacheKey, res);
      applyCatalogResult(res);
    } catch (error) {
      if (reqId !== catalogRequestSeq) return;
      state.catalogError = error?.message || "無法查詢館藏系統。";
    } finally {
      if (reqId === catalogRequestSeq && state.catalogLoading) {
        state.catalogLoading = false;
        render();
      }
    }
  }

  let dbRequestSeq = 0;

  async function runDatabasesLoad({
    q = state.dbKeyword,
    filterIdx = state.dbFilterIdx,
    silent = false,
  } = {}) {
    if (silent && state.dbLoading) return;
    const reqSeq = silent ? dbRequestSeq : ++dbRequestSeq;
    if (!silent) {
      state.dbKeyword = q;
      state.dbDraftKeyword = q;
      state.dbFilterIdx = filterIdx;
      state.dbLoading = true;
      state.dbError = "";
      render();
    }
    try {
      const params = new URLSearchParams();
      if (q.trim()) {
        params.set("q", q.trim());
      } else {
        params.set("category", DB_FILTERS[filterIdx]?.[1] || "");
      }
      const res = await apiJson(`/api/library/databases?${params}`);
      if (reqSeq !== dbRequestSeq) return;
      if (!silent || (!state.dbKeyword && state.dbFilterIdx === filterIdx)) {
        state.dbData = res;
        state.dbError = "";
        scheduleLibrarySnapshotSave();
      }
    } catch (error) {
      if (reqSeq !== dbRequestSeq) return;
      if (!silent || !state.dbData) {
        state.dbError = error?.message || "無法載入電子資料庫清單。";
      }
    } finally {
      if (reqSeq !== dbRequestSeq) return;
      if (!silent) state.dbLoading = false;
      if (!silent || lastRouteName === "resources") {
        render();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Shell: Top bar + Modal + Error card

  const menuRoot = { btn: null, panel: null };
  let activeModal = null;
  let lastFocused = null;
  let onModalClose = null;
  let activeSelect = null;

  function closeModal() {
    if (!activeModal) return;
    activeModal.hidden = true;
    document.documentElement.classList.remove("modal-open");
    activeModal = null;
    const closed = onModalClose;
    onModalClose = null;
    closed?.();
    if (lastFocused && typeof lastFocused.focus === "function") {
      lastFocused.focus();
    }
    lastFocused = null;
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (activeSelect) {
        e.preventDefault();
        activeSelect.close({ returnFocus: true });
        return;
      }
      if (activeModal) closeModal();
      if (menuRoot.panel && !menuRoot.panel.hidden) {
        menuRoot.panel.hidden = true;
        menuRoot.btn?.setAttribute("aria-expanded", "false");
      }
    }
  });

  document.addEventListener("click", (e) => {
    if (
      menuRoot.panel &&
      !menuRoot.panel.hidden &&
      !menuRoot.panel.contains(e.target) &&
      !menuRoot.btn?.contains(e.target)
    ) {
      menuRoot.panel.hidden = true;
      menuRoot.btn?.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("pointerdown", (e) => {
    if (!activeSelect) return;
    if (activeSelect.wrap.contains(e.target)) return;
    const label = e.target.closest?.("label[for]");
    if (label && label.htmlFor === activeSelect.id) return;
    activeSelect.close();
  });

  const modalEl = h(
    "div",
    {
      class: "modal",
      hidden: true,
      role: "dialog",
      "aria-modal": "true",
      onclick: (e) => {
        // A stray click outside must not throw away a half-finished login.
        if (e.target === modalEl && !onModalClose) closeModal();
      },
    },
    h("div", { class: "dialog wide", id: "libDialog", tabindex: "-1" }),
  );

  function openDialog(title, body, { closeLabel = "關閉", onClose = () => {} } = {}) {
    if (!activeModal) lastFocused = document.activeElement;
    const dialog = modalEl.querySelector("#libDialog");
    replaceNodes(
      dialog,
      h(
        "div",
        { class: "dialog-head" },
        h("h2", { class: "dialog-title" }, title),
        h(
          "button",
          { class: "dialog-close", type: "button", "aria-label": closeLabel, onclick: closeModal },
          icon("x"),
        ),
      ),
      body,
    );
    modalEl.hidden = false;
    document.documentElement.classList.add("modal-open");
    activeModal = modalEl;
    onModalClose = onClose;
    dialog.focus({ preventScroll: true });
  }

  function postJson(path, body) {
    return apiJson(path, { method: "POST", body: JSON.stringify(body) });
  }

  function summaryList(entries) {
    return h(
      "dl",
      { class: "summary-list" },
      entries.filter(([, value]) => value).map(([label, value]) => [h("dt", null, label), h("dd", null, value)]),
    );
  }

  function outcome(tone, message, details = null) {
    return [
      h("div", { class: `notice ${tone}` }, icon(tone === "success" ? "check" : "alert"), h("span", null, message)),
      details,
      h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: closeModal }, "關閉")),
    ].filter(Boolean);
  }

  const NEEDS_ACCOUNT = ["LIBRARY_ACCOUNT_NOT_CONNECTED", "LIBRARY_ACCOUNT_EXPIRED"];

  /** What a dialog shows when it could not even start. */
  function failure(error, retry) {
    const connect = NEEDS_ACCOUNT.includes(error?.code);
    return [
      h(
        "div",
        { class: connect ? "notice" : "notice danger" },
        icon(connect ? "lock" : "alert"),
        h("span", null, error?.message || "目前無法連線到學校的系統，請稍後再試。"),
      ),
      h(
        "div",
        { class: "actions" },
        h("button", { class: "btn", type: "button", onclick: closeModal }, "關閉"),
        h(
          "button",
          { class: "btn primary", type: "button", onclick: connect ? openAccountLogin : () => void retry() },
          connect ? "連接圖書館帳號" : "重試",
        ),
      ),
    ];
  }

  function actionRow({ confirmLabel, cancelLabel = "不要", onCancel = closeModal, onConfirm }) {
    return h(
      "div",
      { class: "actions" },
      h("button", { class: "btn", type: "button", onclick: onCancel }, cancelLabel),
      h(
        "button",
        {
          class: "btn primary",
          type: "button",
          onclick: (event) => {
            event.currentTarget.disabled = true;
            void onConfirm();
          },
        },
        confirmLabel,
      ),
    );
  }

  /** Ask first, send once, then show the school's answer. `run` returns a message or `outcome` nodes. */
  function openActionDialog({ title, content, confirmLabel, run, onError = () => {} }) {
    const body = h("div", { class: "dialog-body", "aria-live": "polite" });
    replaceNodes(
      body,
      content,
      actionRow({
        confirmLabel,
        onConfirm: async () => {
          replaceNodes(
            body,
            h("div", { class: "loading account-login-bar" }),
            h("p", { class: "meta" }, "正在送到學校，請不要關閉頁面…"),
          );
          try {
            const reply = await run();
            replaceNodes(body, ...(Array.isArray(reply) ? reply : outcome("success", reply)));
          } catch (error) {
            onError(error);
            replaceNodes(body, ...outcome("danger", error?.message || "無法確認結果，請重新整理後再查看。"));
          }
        },
      }),
    );
    openDialog(title, body);
  }

  /** The connect panel, when that is what stands between the owner and a page. */
  function renderAccountGate(error) {
    if (!NEEDS_ACCOUNT.includes(error?.code)) return null;
    return renderAccountIntro({ expired: error.code === "LIBRARY_ACCOUNT_EXPIRED" });
  }

  /** Accessible, animated theme-glass listbox replacing native select popups. */
  function createSelect({
    id,
    options,
    value,
    ariaLabel,
    small = false,
    disabled = false,
    onChange,
  }) {
    const items = (options || []).map((entry) => {
      if (Array.isArray(entry)) {
        return { value: String(entry[0] ?? ""), label: String(entry[1] ?? entry[0] ?? "") };
      }
      if (entry && typeof entry === "object") {
        const val = String(entry.value ?? "");
        return { value: val, label: String(entry.label ?? val) };
      }
      const val = String(entry ?? "");
      return { value: val, label: val };
    });

    const desired = value == null ? "" : String(value);
    const initial = items.find((item) => item.value === desired) || items[0] || { value: "", label: "" };
    let currentValue = initial.value;

    const valueSpan = h("span", { class: "select-value" }, initial.label);
    const trigger = h(
      "button",
      {
        type: "button",
        class: "select-trigger",
        id: id || null,
        "aria-haspopup": "listbox",
        "aria-expanded": "false",
        "aria-controls": id ? `${id}-options` : null,
        "aria-label": ariaLabel || null,
        disabled: disabled || null,
        "data-value": currentValue,
      },
      valueSpan,
      h("span", { class: "select-chevron", "aria-hidden": "true" }, icon("chevron-down")),
    );

    const optionButtons = items.map((item) =>
      h(
        "button",
        {
          type: "button",
          class: "select-option",
          role: "option",
          tabindex: "-1",
          "data-value": item.value,
          "aria-selected": String(item.value === currentValue),
        },
        h("span", { class: "select-option-label" }, item.label),
        h("span", { class: "select-check", "aria-hidden": "true" }, icon("check")),
      ),
    );

    const menu = h(
      "div",
      {
        class: "select-menu",
        id: id ? `${id}-options` : null,
        role: "listbox",
        "aria-label": ariaLabel || null,
        "data-state": "closed",
        "aria-hidden": "true",
        inert: true,
      },
      optionButtons,
    );

    const wrap = h(
      "div",
      {
        class: `select-field${small ? " select-field--sm" : ""}`,
        "data-open": "false",
      },
      trigger,
      menu,
    );

    function setValue(next, { emit = true } = {}) {
      const strNext = next == null ? "" : String(next);
      const match = items.find((item) => item.value === strNext);
      if (!match) return;
      const changed = strNext !== currentValue;
      currentValue = strNext;
      trigger.dataset.value = currentValue;
      valueSpan.textContent = match.label;
      for (const btn of optionButtons) {
        btn.setAttribute("aria-selected", String(btn.dataset.value === currentValue));
      }
      if (emit && changed) {
        onChange?.(currentValue);
      }
    }

    function positionMenu() {
      delete menu.dataset.align;
      delete menu.dataset.side;
      const wrapRect = wrap.getBoundingClientRect();
      const menuWidth = Math.max(wrapRect.width, menu.offsetWidth);
      if (
        wrapRect.left + menuWidth > window.innerWidth - 12 &&
        wrapRect.right - menuWidth >= 12
      ) {
        menu.dataset.align = "end";
      }
      const neededHeight = Math.min(menu.scrollHeight, 296) + 12;
      const spaceBelow = window.innerHeight - wrapRect.bottom;
      const spaceAbove = wrapRect.top;
      if (spaceBelow < neededHeight && spaceAbove > spaceBelow) {
        menu.dataset.side = "top";
      }
    }

    const controller = {
      id,
      wrap,
      close: (opts) => setOpen(false, opts),
    };

    function setOpen(open, { focusSelected = false, returnFocus = false } = {}) {
      const visible = Boolean(open && !trigger.disabled);
      if (visible) {
        if (activeSelect && activeSelect !== controller) activeSelect.close();
        if (menuRoot.panel && !menuRoot.panel.hidden) {
          menuRoot.panel.hidden = true;
          menuRoot.btn?.setAttribute("aria-expanded", "false");
        }
        positionMenu();
        activeSelect = controller;
      } else if (activeSelect === controller) {
        activeSelect = null;
      }
      wrap.dataset.open = visible ? "true" : "false";
      menu.dataset.state = visible ? "open" : "closed";
      menu.inert = !visible;
      menu.setAttribute("aria-hidden", String(!visible));
      trigger.setAttribute("aria-expanded", String(visible));
      if (visible && focusSelected) {
        const selectedBtn =
          optionButtons.find((btn) => btn.dataset.value === currentValue) || optionButtons[0];
        selectedBtn?.focus({ preventScroll: true });
        selectedBtn?.scrollIntoView?.({ block: "nearest" });
      } else if (!visible && returnFocus) {
        trigger.focus({ preventScroll: true });
      }
    }

    function moveFocus(key, startIdx) {
      if (!optionButtons.length) return;
      let idx = startIdx;
      if (key === "Home") idx = 0;
      else if (key === "End") idx = optionButtons.length - 1;
      else if (key === "ArrowDown") idx = (startIdx + 1) % optionButtons.length;
      else if (key === "ArrowUp") idx = (startIdx - 1 + optionButtons.length) % optionButtons.length;
      setOpen(true);
      const target = optionButtons[idx];
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: "nearest" });
    }

    trigger.addEventListener("click", () => {
      const wasOpen = trigger.getAttribute("aria-expanded") === "true";
      setOpen(!wasOpen, { focusSelected: !wasOpen });
    });

    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && trigger.getAttribute("aria-expanded") === "true") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false, { returnFocus: true });
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const selectedIdx = Math.max(
        0,
        optionButtons.findIndex((btn) => btn.dataset.value === currentValue),
      );
      moveFocus(e.key, selectedIdx);
    });

    optionButtons.forEach((btn, idx) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setValue(btn.dataset.value);
        setOpen(false, { returnFocus: true });
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false, { returnFocus: true });
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
          e.preventDefault();
          moveFocus(e.key, idx);
        } else if (e.key === "Tab") {
          setOpen(false);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setValue(btn.dataset.value);
          setOpen(false, { returnFocus: true });
        }
      });
    });

    Object.defineProperty(wrap, "value", {
      get() {
        return currentValue;
      },
      set(next) {
        setValue(next, { emit: false });
      },
    });

    return wrap;
  }

  function renderBookModalHero(book, fallbackCoverUrl, onPickSubject, favFallback = {}) {
    const coverUrl = book.coverProxyUrl || fallbackCoverUrl || "";
    const coverBox = h(
      "div",
      { class: `book-modal-cover${coverUrl ? "" : " is-empty"}` },
      coverUrl
        ? h("img", {
            src: coverUrl,
            alt: "",
            decoding: "async",
            onerror: (e) => {
              const box = e.currentTarget.parentElement;
              e.currentTarget.remove();
              if (box) {
                box.classList.add("is-empty");
                box.append(icon("book"));
              }
            },
          })
        : icon("book"),
    );

    const contributorsText = Array.isArray(book.contributors)
      ? book.contributors.filter(Boolean).join("、")
      : "";
    const specPairs = [
      ["譯者／合著", contributorsText, false],
      ["出版", book.publisherYear, false],
      ["版本", book.edition, false],
      ["規格", book.physicalDesc, false],
      ["叢書", book.series, false],
      ["語言", book.language, false],
      ["ISBN", book.isbn, true],
    ].filter(([, val]) => Boolean(val));

    const subjects = Array.isArray(book.subjects) ? book.subjects.filter(Boolean) : [];
    const favBtn = renderFavoriteButton(book, {
      showLabel: true,
      className: "fav-btn fav-btn--modal",
      fallback: favFallback,
    });

    return h(
      "div",
      { class: "book-modal-hero" },
      coverBox,
      h(
        "div",
        { class: "book-modal-info" },
        h(
          "div",
          { class: "book-modal-title-row" },
          h("h2", { class: "dialog-title" }, book.title),
          h(
            "div",
            { class: "book-modal-head-actions" },
            favBtn,
            h(
              "button",
              {
                class: "dialog-close",
                type: "button",
                "aria-label": "關閉",
                onclick: closeModal,
              },
              icon("x"),
            ),
          ),
        ),
        book.author ? h("div", { class: "book-modal-author" }, book.author) : null,
        specPairs.length
          ? h(
              "dl",
              { class: "book-modal-specs" },
              specPairs.flatMap(([label, val, isNum]) => [
                h("dt", null, label),
                h("dd", isNum ? { class: "num" } : null, val),
              ]),
            )
          : null,
        subjects.length
          ? h(
              "div",
              { class: "book-modal-subjects" },
              subjects.slice(0, 6).map((subj) =>
                h(
                  "button",
                  {
                    class: "chip-btn chip-btn--tag",
                    type: "button",
                    onclick: () => onPickSubject(subj),
                  },
                  subj,
                ),
              ),
            )
          : null,
      ),
    );
  }

  function buildBookSynopsisSection(summary, summarySource) {
    if (!summary) return null;
    const paragraphs = String(summary)
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (!paragraphs.length) return null;

    const isLong = summary.length > 320 || paragraphs.length > 3;
    const box = h(
      "div",
      { class: `book-modal-synopsis${isLong ? " is-clamped" : ""}` },
      paragraphs.map((p) => h("p", null, p)),
    );
    const toggleBtn = isLong
      ? h(
          "button",
          {
            class: "btn ghost small book-modal-more",
            type: "button",
            onclick: () => {
              const clamped = box.classList.toggle("is-clamped");
              toggleBtn.textContent = clamped ? "展開完整簡介" : "收合";
            },
          },
          "展開完整簡介",
        )
      : null;

    return h(
      "section",
      { class: "book-modal-section" },
      h(
        "div",
        { class: "book-modal-section-head" },
        h("h3", null, "內容簡介"),
        summarySource
          ? h("span", { class: "book-modal-source" }, summarySource)
          : null,
      ),
      box,
      toggleBtn,
    );
  }

  function holdingStatusTone(status, availability) {
    const s = String(status || "").trim();
    if (!s) return "muted";
    if (/不在架|到期|借出|外借|遺失|毀損|修補|裝訂|註銷|缺書|賠書|不可外借/.test(s)) {
      return "urgent";
    }
    if (/預約|保留|調撥|運送|移送|處理中|編目|驗收/.test(s)) {
      return "soon";
    }
    if (
      /在架|可借|可線上|在館|書區|書庫|書展|資料區|資料室|參考|期刊|視聽|特藏|新書|指定|\d+\s*[FB樓]|[區庫室廳]$/.test(
        s,
      ) ||
      (availability &&
        availability.totalCount > 0 &&
        availability.availableCount >= availability.totalCount)
    ) {
      return "done";
    }
    return "muted";
  }

  function buildBookHoldingsSection(holdings, availability) {
    const hasAvail = availability && availability.totalCount != null;
    const availPill = hasAvail
      ? h(
          "span",
          {
            class: `chip num ${availability.availableCount > 0 ? "done" : "urgent"}`,
          },
          availability.availableCount > 0
            ? `可借 ${availability.availableCount} / ${availability.totalCount}`
            : `暫無可借 (0 / ${availability.totalCount})`,
        )
      : null;
    const holdsPill =
      availability && availability.holdsCount > 0
        ? h("span", { class: "meta num" }, `預約 ${availability.holdsCount}`)
        : null;

    return h(
      "section",
      { class: "book-modal-section" },
      h(
        "div",
        { class: "book-modal-section-head" },
        h("h3", null, `館藏複本 (${holdings.length})`),
        availPill || holdsPill
          ? h("div", { class: "book-modal-section-meta" }, availPill, holdsPill)
          : null,
      ),
      holdings.length
        ? h(
            "div",
            { class: "holdings-list" },
            holdings.map((copy) => {
              const cleanStatus =
                copy.status && copy.status !== "未知" ? copy.status : "";
              const metaNodes = [];
              if (copy.callNumber) {
                metaNodes.push(h("span", { class: "book-call" }, copy.callNumber));
              }
              const tailText = [
                copy.itemType || "",
                copy.barcode ? `條碼 ${copy.barcode}` : "",
              ]
                .filter(Boolean)
                .join(" · ");
              if (tailText) {
                metaNodes.push(h("span", { class: "num" }, tailText));
              }

              return h(
                "div",
                { class: "holding-row" },
                h(
                  "div",
                  null,
                  h("div", { class: "holding-loc" }, copy.branch || "館內"),
                  metaNodes.length
                    ? h("div", { class: "holding-sub" }, metaNodes)
                    : null,
                ),
                cleanStatus
                  ? h(
                      "span",
                      {
                        class: `chip ${holdingStatusTone(cleanStatus, availability)}`,
                      },
                      cleanStatus,
                    )
                  : null,
              );
            }),
          )
        : h("div", { class: "empty" }, "目前無可顯示的館藏複本明細。"),
    );
  }

  function getCachedBookDetail(detailPath) {
    const clean = String(detailPath || "").trim();
    if (!clean) return null;
    const entry = clientBookDetailCache.get(clean);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      clientBookDetailCache.delete(clean);
      return null;
    }
    return entry.value;
  }

  function fetchBookDetail(detailPath) {
    const clean = String(detailPath || "").trim();
    if (!clean) return Promise.reject(new Error("Missing detail path."));
    const cached = getCachedBookDetail(clean);
    if (cached) return Promise.resolve(cached);
    if (bookDetailInFlight.has(clean)) return bookDetailInFlight.get(clean);

    const p = apiJson(`/api/library/catalog/item?path=${encodeURIComponent(clean)}`)
      .then((detail) => {
        if (clientBookDetailCache.has(clean)) clientBookDetailCache.delete(clean);
        clientBookDetailCache.set(clean, {
          value: detail,
          expiresAt: Date.now() + BOOK_DETAIL_CLIENT_TTL_MS,
        });
        while (clientBookDetailCache.size > 40) {
          clientBookDetailCache.delete(clientBookDetailCache.keys().next().value);
        }
        return detail;
      })
      .finally(() => {
        bookDetailInFlight.delete(clean);
      });
    bookDetailInFlight.set(clean, p);
    return p;
  }

  function prefetchBookDetail(detailPath) {
    const clean = String(detailPath || "").trim();
    if (!clean || getCachedBookDetail(clean) || bookDetailInFlight.has(clean)) return;
    void fetchBookDetail(clean).catch(() => {});
  }

  function bindBookIntentPrefetch(el, item) {
    if (!item?.detailPath) return el;
    let hoverTimer = null;
    el.addEventListener("pointerenter", () => {
      if (hoverTimer || getCachedBookDetail(item.detailPath)) return;
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        prefetchBookDetail(item.detailPath);
      }, 90);
    });
    el.addEventListener("pointerleave", () => {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    });
    el.addEventListener("focusin", () => {
      prefetchBookDetail(item.detailPath);
    });
    return el;
  }

  const clientMarcCache = new Map();

  async function fetchCatalogMarc(titleId) {
    const cleanId = String(titleId || "").trim();
    if (!cleanId) throw new Error("無效的館藏題名識別碼。");
    if (clientMarcCache.has(cleanId)) return clientMarcCache.get(cleanId);
    const data = await apiJson(
      `/api/library/catalog/marc?id=${encodeURIComponent(cleanId)}`,
    );
    clientMarcCache.set(cleanId, data);
    while (clientMarcCache.size > 40) {
      clientMarcCache.delete(clientMarcCache.keys().next().value);
    }
    return data;
  }

  function renderBookMarcPanelState(marcPanel, marcBtn, titleId) {
    let loaded = false;

    const closeMarcPanel = () => {
      marcPanel.hidden = true;
      marcBtn.setAttribute("aria-expanded", "false");
    };

    const loadMarc = async () => {
      marcPanel.hidden = false;
      marcBtn.setAttribute("aria-expanded", "true");
      if (loaded) return;

      replaceNodes(
        marcPanel,
        h("div", { class: "book-modal-panel-head" }, h("h3", null, "MARC 21")),
        h("div", { class: "skel" }),
        h("div", { class: "skel" }),
        h("div", { class: "skel short" }),
      );

      try {
        const data = await fetchCatalogMarc(titleId);
        if (marcPanel.hidden) return;
        const entries = Array.isArray(data?.entries) ? data.entries : [];
        const copyBtn = h(
          "button",
          {
            class: "btn small ghost",
            type: "button",
            onclick: async () => {
              const text = entries
                .map((e) => `${e.tag} ${e.indicators || "  "} ${e.text}`)
                .join("\n");
              let copied = false;
              try {
                if (navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(text);
                  copied = true;
                }
              } catch {}
              if (!copied) {
                try {
                  const ta = document.createElement("textarea");
                  ta.value = text;
                  ta.setAttribute("readonly", "");
                  ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
                  document.body.appendChild(ta);
                  ta.select();
                  copied = document.execCommand("copy");
                  ta.remove();
                } catch {}
              }
              if (copied) {
                replaceNodes(copyBtn, icon("check"), "已複製");
                setTimeout(() => {
                  if (copyBtn.isConnected) {
                    replaceNodes(copyBtn, "複製");
                  }
                }, 1500);
              }
            },
          },
          "複製",
        );

        if (!entries.length) {
          replaceNodes(
            marcPanel,
            h(
              "div",
              { class: "book-modal-panel-head" },
              h("h3", null, "MARC 21"),
              h(
                "button",
                { class: "btn small ghost", type: "button", onclick: closeMarcPanel },
                "收合",
              ),
            ),
            h("div", { class: "notice" }, icon("alert"), h("span", null, "目前無可顯示的 MARC 欄位。")),
          );
          return;
        }

        loaded = true;
        replaceNodes(
          marcPanel,
          h(
            "div",
            { class: "book-modal-panel-head" },
            h(
              "div",
              { class: "book-modal-section-meta" },
              h("h3", null, "MARC 21"),
              h("span", { class: "book-modal-source" }, "館藏系統"),
            ),
            h(
              "div",
              { class: "book-modal-section-meta" },
              copyBtn,
              h(
                "button",
                { class: "btn small ghost", type: "button", onclick: closeMarcPanel },
                "收合",
              ),
            ),
          ),
          h(
            "dl",
            { class: "marc-list" },
            entries.map((entry) =>
              h(
                "div",
                { class: "marc-row" },
                h("dt", { class: "marc-tag" }, entry.tag),
                h("dd", { class: "marc-ind" }, entry.indicators || "  "),
                h("dd", { class: "marc-text" }, entry.text),
              ),
            ),
          ),
        );
      } catch (err) {
        replaceNodes(
          marcPanel,
          h(
            "div",
            { class: "book-modal-panel-head" },
            h("h3", null, "MARC 21"),
            h(
              "button",
              { class: "btn small ghost", type: "button", onclick: closeMarcPanel },
              "收合",
            ),
          ),
          h(
            "div",
            { class: "notice danger" },
            icon("alert"),
            h("span", null, err?.message || "無法載入 MARC 書目資料。"),
          ),
        );
      }
    };

    marcBtn.addEventListener("click", () => {
      if (!marcPanel.hidden) {
        closeMarcPanel();
        return;
      }
      void loadMarc();
      marcPanel.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    });
  }

  function renderBookModalSuccess(dialog, detail, item, onPickSubject) {
    const heroEl = dialog.querySelector(".book-modal-hero");
    if (heroEl) {
      heroEl.replaceWith(
        renderBookModalHero(detail, item.coverProxyUrl, onPickSubject, item),
      );
    }
    const body = dialog.querySelector(".dialog-body");
    if (!body) return;
    const holdings = Array.isArray(detail.holdings) ? detail.holdings : [];
    const notes = Array.isArray(detail.notes) ? detail.notes.filter(Boolean) : [];
    const bioParagraphs = String(detail.authorBio || "")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const titleId = extractBookId(detail) || extractBookId(item);

    const marcPanel = h("div", {
      id: "bookModalMarcPanel",
      class: "book-modal-inline-panel",
      hidden: true,
    });
    const canHold = RECORD_ID.test(titleId) && holdings.length > 0;
    const marcBtn = titleId
      ? h(
          "button",
          {
            id: "bookModalMarcBtn",
            class: "btn",
            type: "button",
            "aria-expanded": "false",
            "aria-controls": "bookModalMarcPanel",
          },
          icon("list"),
          "MARC檢視",
        )
      : null;

    if (titleId && marcBtn) {
      renderBookMarcPanelState(marcPanel, marcBtn, titleId);
    }

    replaceNodes(
      body,
      buildBookSynopsisSection(detail.summary, detail.summarySource),
      bioParagraphs.length
        ? h(
            "details",
            { class: "rules-box book-modal-bio" },
            h("summary", null, "作者簡介"),
            h(
              "div",
              { class: "rules-body" },
              bioParagraphs.map((p) => h("p", null, p)),
            ),
          )
        : null,
      notes.length
        ? h(
            "section",
            { class: "book-modal-section" },
            h("div", { class: "book-modal-section-head" }, h("h3", null, "書目附註")),
            h(
              "ul",
              { class: "book-modal-notes" },
              notes.map((n) => h("li", null, n)),
            ),
          )
        : null,
      holdings.length || detail.availabilityStatus !== "online"
        ? buildBookHoldingsSection(holdings, detail.availability)
        : null,
      marcPanel,
      h(
        "div",
        { class: "book-modal-actions" },
        h(
          "div",
          { class: "book-modal-actions-group" },
          marcBtn,
        ),
        h(
          "div",
          { class: "book-modal-actions-group" },
          h(
            "a",
            {
              class: canHold ? "btn" : "btn primary",
              href: detail.officialUrl || item.officialUrl,
              target: "_blank",
              rel: "noopener",
            },
            icon("external"),
            detail.availabilityStatus === "online" ? "到館藏系統線上閱讀" : "在館藏系統開啟",
          ),
          canHold
            ? h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  onclick: () => openHoldDialog({ ...item, ...detail, id: titleId }),
                },
                "預約",
              )
            : null,
          h(
            "button",
            { class: "btn", type: "button", onclick: closeModal },
            "關閉",
          ),
        ),
      ),
    );
  }

  let bookModalSeq = 0;

  function openBookModal(item) {
    const reqSeq = ++bookModalSeq;
    lastFocused = document.activeElement;
    const dialog = modalEl.querySelector("#libDialog");

    const onPickSubject = (subject) => {
      closeModal();
      state.catalogTags = [];
      state.catalogSort = "RE";
      state.catalogPreset = "";
      state.catalogScope = "ALL";
      state.lastCatalogSearch = null;
      const qs = new URLSearchParams({
        q: subject,
        field: "SUBJECT",
        scope: "ALL",
        page: "1",
      });
      navigate(`${BASE}/catalog?${qs}`);
    };

    const cachedDetail = getCachedBookDetail(item.detailPath);
    replaceNodes(
      dialog,
      renderBookModalHero(cachedDetail || item, item.coverProxyUrl, onPickSubject, item),
      h(
        "div",
        { class: "dialog-body" },
        cachedDetail ? null : h("div", { class: "loading", style: "margin:4px 0 14px" }),
        cachedDetail ? null : h("div", { class: "skel" }),
        cachedDetail ? null : h("div", { class: "skel short" }),
      ),
    );
    modalEl.hidden = false;
    document.documentElement.classList.add("modal-open");
    activeModal = modalEl;
    dialog.focus({ preventScroll: true });

    if (cachedDetail) {
      renderBookModalSuccess(dialog, cachedDetail, item, onPickSubject);
      return;
    }

    fetchBookDetail(item.detailPath)
      .then((detail) => {
        if (modalEl.hidden || reqSeq !== bookModalSeq) return;
        renderBookModalSuccess(dialog, detail, item, onPickSubject);
      })
      .catch((err) => {
        if (modalEl.hidden || reqSeq !== bookModalSeq) return;
        const body = dialog.querySelector(".dialog-body");
        if (!body) return;
        // Saved from the retired catalog: the book has a different record now.
        const retired = !RECORD_ID.test(item.id);
        const query = item.isbn || item.title;
        body.replaceChildren(
          h(
            "div",
            { class: retired ? "notice" : "notice danger" },
            icon("alert"),
            h(
              "span",
              null,
              retired
                ? "這本書是從舊館藏系統收藏的，請在新系統重新搜尋後再加入清單。"
                : err?.message || "無法取得館藏詳細資料。",
            ),
          ),
          h(
            "div",
            { class: "actions" },
            retired && query
              ? h(
                  "button",
                  {
                    class: "btn primary",
                    type: "button",
                    onclick: () => {
                      closeModal();
                      navigate(`/library/catalog?q=${encodeURIComponent(query)}`);
                    },
                  },
                  icon("search"),
                  "在新系統搜尋",
                )
              : null,
            !retired && item.officialUrl
              ? h(
                  "a",
                  { class: "btn", href: item.officialUrl, target: "_blank", rel: "noopener" },
                  icon("external"),
                  "在館藏系統開啟",
                )
              : null,
            h(
              "button",
              { class: "btn", type: "button", onclick: closeModal },
              "關閉",
            ),
          ),
        );
      });
  }

  function prefetchRouteData(routeKey) {
    if (routeKey === "catalog") {
      prefetchCatalogQuery({
        q: "",
        field: "ALL",
        scope: "ALL",
        preset: "",
        sort: "RE",
        tags: [],
        page: 1,
        pageSize: state.catalogPageSize,
      });
    } else if (routeKey === "favorites" && !state.favoritesLoaded) {
      void loadFavorites({ silent: true });
    } else if (routeKey === "resources" && !state.dbData && !state.dbLoading) {
      void runDatabasesLoad({ silent: true });
    }
  }

  function scheduleWorkspacePreload() {
    if (workspacePreloadStarted) return;
    workspacePreloadStarted = true;
    const run = () => {
      prefetchRouteData("catalog");
      prefetchRouteData("resources");
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(run, { timeout: 1200 });
    } else {
      setTimeout(run, 180);
    }
  }

  function renderHeader(currentRoute) {
    const menuBtn = h(
      "button",
      {
        class: "user-btn",
        type: "button",
        "aria-haspopup": "menu",
        "aria-expanded": "false",
        "aria-label": "圖書館選單",
        onclick: () => {
          const open = menuPanel.hidden;
          menuPanel.hidden = !open;
          menuBtn.setAttribute("aria-expanded", String(open));
        },
      },
      h("span", { class: "avatar" }, icon("user")),
    );

    const menuPanel = h(
      "div",
      { class: "menu", role: "menu", hidden: true },
      h(
        "button",
        {
          type: "button",
          role: "menuitem",
          onclick: async () => {
            menuPanel.hidden = true;
            menuBtn.setAttribute("aria-expanded", "false");
            clientCatalogCache.clear();
            clientBookDetailCache.clear();
            await loadFavorites();
            render();
          },
        },
        icon("refresh"),
        "重新整理資料",
      ),
      h(
        "a",
        {
          href: `${BASE}/open/home`,
          target: "_blank",
          rel: "noopener",
          role: "menuitem",
        },
        icon("external"),
        "圖書館官方網站",
      ),
      h("div", { class: "menu-sep" }),
      h(
        "a",
        { href: DEMO ? DEMO.homeHref : "/", role: "menuitem" },
        icon("home"),
        "返回 Portal 首頁",
      ),
    );

    menuRoot.btn = menuBtn;
    menuRoot.panel = menuPanel;

    return h(
      "header",
      { class: "bar" },
      h(
        "div",
        { class: "bar-in" },
        h(
          "a",
          { class: "brand", href: hrefFor("home") },
          h("span", { class: "brand-mark", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")),
          h("span", { class: "brand-text" }, "圖書館"),
        ),
        h(
          "nav",
          { class: "nav", "aria-label": "圖書館導覽" },
          NAV.map(([key, label]) =>
            h(
              "a",
              {
                href: hrefFor(key),
                "aria-current": currentRoute === key ? "page" : false,
                onpointerenter: () => prefetchRouteData(key),
                onfocus: () => prefetchRouteData(key),
              },
              label,
            ),
          ),
        ),
        h("div", { class: "bar-end" }, menuBtn, menuPanel),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Book Row helper

  const AVAILABILITY_CHIPS = {
    available: ["done", "在架上"],
    unavailable: ["urgent", "暫無可借"],
    online: ["accent", "線上閱讀"],
  };

  function buildBookEndChildren(item) {
    const chip = AVAILABILITY_CHIPS[item.availabilityStatus];
    return chip ? [h("span", { class: `chip ${chip[0]}` }, chip[1])] : [];
  }

  function renderServiceGrid(services) {
    return h(
      "div",
      { class: "service-grid" },
      services.map(([key, title, sub, ic]) => {
        // A page of this site opens here; anything else is a school page in a new tab.
        const local = NAV.some(([name]) => name === key);
        return h(
          "a",
          local
            ? { class: "service", href: hrefFor(key) }
            : { class: "service", href: `${BASE}/open/${key}`, target: "_blank", rel: "noopener" },
          h("div", { class: "service-icon" }, icon(ic)),
          h("div", { class: "service-title" }, title),
          h("div", { class: "service-foot" }, icon(local ? "right" : "external"), sub),
        );
      }),
    );
  }

  function renderBookCoverPlaceholder(item, fallbackClass = "") {
    if (!fallbackClass) return icon("book");
    const jacketMeta = item.callNumber || item.isbn || "";
    return h(
      "div",
      { class: fallbackClass, "aria-hidden": "true" },
      h(
        "div",
        { class: "book-jacket-frame" },
        h("div", { class: "book-jacket-top" }, icon("book")),
        h(
          "div",
          { class: "book-jacket-body" },
          h("div", { class: "book-jacket-title" }, item.title || "館藏書目"),
          item.author ? h("div", { class: "book-jacket-author" }, item.author) : null,
        ),
        jacketMeta ? h("div", { class: "book-jacket-meta" }, jacketMeta) : null,
      ),
    );
  }

  function buildCatalogCoverNode(item, index = 0, { fallbackClass = "" } = {}) {
    if (!item.coverProxyUrl) {
      return renderBookCoverPlaceholder(item, fallbackClass);
    }
    return h("img", {
      src: item.coverProxyUrl,
      alt: "",
      decoding: "async",
      fetchpriority: index === 0 ? "high" : null,
      loading: index >= 6 ? "lazy" : null,
      onerror: (e) => {
        const img = e.currentTarget;
        if (fallbackClass) {
          img.replaceWith(renderBookCoverPlaceholder(item, fallbackClass));
          return;
        }
        const box = img.parentElement;
        img.remove();
        if (box) box.append(icon("book"));
      },
    });
  }

  function renderBookRow(item, index = 0) {
    const coverImg = buildCatalogCoverNode(item, index);

    return bindBookIntentPrefetch(
      h(
        "article",
        {
          class: "book-row",
          "data-book-id": item.id,
        },
        h("div", { class: "book-cover" }, coverImg),
        h(
          "div",
          { class: "book-meta" },
          h(
            "div",
            { class: "book-title" },
            h(
              "button",
              {
                type: "button",
                class: "book-row-action",
                onclick: () => openBookModal(item),
              },
              item.title,
            ),
          ),
          (item.author || item.publisherYear)
            ? h(
                "div",
                { class: "book-author" },
                [item.author, item.publisherYear].filter(Boolean).join(" · "),
              )
            : null,
          h(
            "div",
            { class: "book-tags" },
            item.callNumber ? h("span", { class: "book-call" }, item.callNumber) : null,
            item.campus ? h("span", null, item.campus) : null,
            item.isbn ? h("span", { class: "num" }, `ISBN ${item.isbn}`) : null,
          ),
        ),
        h(
          "div",
          { class: "book-row-side" },
          h("div", { class: "book-end" }, buildBookEndChildren(item)),
          renderFavoriteButton(item),
        ),
      ),
      item,
    );
  }

  function renderBookCard(item, index = 0) {
    const subline = [item.author, item.publisherYear].filter(Boolean).join(" · ") || item.campus || "";
    const endChildren = buildBookEndChildren(item);
    return bindBookIntentPrefetch(
      h(
        "article",
        {
          class: "book-card",
          "data-book-id": item.id,
        },
        buildCatalogCoverNode(item, index, { fallbackClass: "media book-card-empty" }),
        renderFavoriteButton(item, { className: "fav-btn fav-btn--card" }),
        h(
          "h3",
          { class: "book-card-title" },
          h(
            "button",
            {
              type: "button",
              class: "book-card-action",
              onclick: () => openBookModal(item),
            },
            item.title,
          ),
        ),
        subline ? h("p", { class: "book-card-author" }, subline) : null,
        h(
          "footer",
          { class: "book-card-foot" },
          h("div", { class: "book-end" }, endChildren),
          item.callNumber ? h("span", { class: "book-call" }, item.callNumber) : null,
        ),
      ),
      item,
    );
  }

  // ---------------------------------------------------------------------------
  // View: Overview (/library)

  function renderHomeView() {
    const quickInput = h("input", {
      id: "homeCatalogInput",
      class: "input",
      type: "search",
      placeholder: "搜尋書名、作者、ISBN 或關鍵字…",
      value: state.catalogDraftQ,
      oninput: (e) => {
        state.catalogDraftQ = e.target.value;
      },
      "aria-label": "搜尋館藏",
    });

    const quickSelect = createSelect({
      id: "homeCatalogScope",
      options: SCOPES,
      value: state.catalogScope,
      ariaLabel: "館藏範圍",
      onChange: (val) => {
        state.catalogScope = val;
      },
    });

    const quickForm = h(
      "form",
      {
        class: "search-panel",
        onsubmit: (e) => {
          e.preventDefault();
          const q = quickInput.value.trim();
          const sc = quickSelect.value;
          state.catalogTags = [];
          state.catalogSort = "RE";
          state.lastCatalogSearch = null;
          state.catalogData = null;
          const qs = new URLSearchParams({
            ...(q ? { q } : {}),
            scope: sc,
          });
          navigate(`${BASE}/catalog?${qs}`);
        },
      },
      h(
        "div",
        { class: "search-bar search-bar--wide" },
        quickInput,
        quickSelect,
        h(
          "button",
          { class: "btn primary", type: "submit" },
          icon("search"),
          "搜尋館藏",
        ),
      ),
      h(
        "div",
        { class: "chips" },
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            onclick: () => {
              state.catalogTags = [];
              state.catalogSort = "RE";
              state.lastCatalogSearch = null;
              state.catalogData = null;
              navigate(`${BASE}/catalog?preset=SMNEW`);
            },
          },
          "三民總館新進館藏",
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            onclick: () => {
              state.catalogTags = [];
              state.catalogSort = "RE";
              state.lastCatalogSearch = null;
              state.catalogData = null;
              navigate(`${BASE}/catalog?preset=MSNEW`);
            },
          },
          "民生分館新進館藏",
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            onclick: () => navigate(`${BASE}/rooms`),
          },
          "空間預約",
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            onclick: () => navigate(`${BASE}/resources`),
          },
          "電子資料庫 & EndNote",
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            onclick: () => navigate(routeUrl("favorites")),
          },
          state.favorites.length
            ? `我的清單 (${state.favorites.length})`
            : "我的清單",
        ),
      ),
    );

    const quickRow = h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", null, "常用服務")),
      renderServiceGrid([
        ["loans", "借閱、續借與預約", "查看到期日與罰款", "book"],
        ["rooms", "空間預約", "研究小間與討論室", "door"],
        ["ejournals", "電子期刊", "館藏系統期刊檢索", "database"],
        ["catalog-site", "官方館藏系統", "Ex Libris Primo", "compass"],
      ]),
    );

    const favoritesSection = state.favorites.length
      ? h(
          "section",
          { class: "section" },
          h(
            "div",
            { class: "section-head" },
            h(
              "h2",
              null,
              "我的清單",
              h("span", { class: "count" }, `(${state.favorites.length})`),
            ),
            h("a", { class: "meta", href: routeUrl("favorites") }, "查看全部"),
          ),
          h(
            "div",
            { class: "list" },
            state.favorites.slice(0, 4).map((fav, idx) => renderBookRow(fav, idx)),
          ),
        )
      : null;

    return h(
      "div",
      null,
      h("div", { class: "hero" }, h("h1", null, "圖書館 ", icon("spark", "claude-spark"))),
      quickForm,
      favoritesSection,
      quickRow,
    );
  }

  // ---------------------------------------------------------------------------
  // View: saved books, kept on this server (/library/favorites)

  function renderFavoritesView() {
    const allItems = state.favorites;
    const getFilteredFavorites = () => {
      const q = state.favoritesQuery.trim().toLowerCase();
      return q
        ? allItems.filter((item) =>
            [item.title, item.author, item.publisherYear, item.isbn, item.callNumber, item.campus]
              .filter(Boolean)
              .join(" ")
              .toLowerCase()
              .includes(q),
          )
        : allItems;
    };

    const filterResultsHost = h("div", { id: "favoritesResultsHost" });
    let filterClearBtn = null;

    const renderFavoritesResultsBody = () => {
      const matched = getFilteredFavorites();
      if (state.favoritesError) {
        return h(
          "div",
          { class: "notice danger", style: "margin-top:16px;align-items:center" },
          icon("alert"),
          h("span", { style: "flex:1" }, state.favoritesError),
          h(
            "button",
            {
              class: "btn small",
              type: "button",
              onclick: () => void loadFavorites().then(() => render()),
            },
            icon("refresh"),
            "重試",
          ),
        );
      }
      if (!state.favoritesLoaded && state.favoritesLoading) {
        return h(
          "div",
          { class: "favorites-empty" },
          h("div", { class: "favorites-empty-mark" }, icon("heart")),
          h("div", { class: "favorites-empty-title" }, "載入清單中…"),
        );
      }
      if (matched.length) {
        return h(
          "div",
          { class: "mylist-results" },
          state.catalogView === "grid"
            ? h(
                "div",
                { class: "book-grid" },
                matched.map((item, idx) => renderBookCard(item, idx)),
              )
            : h(
                "div",
                { class: "list" },
                matched.map((item, idx) => renderBookRow(item, idx)),
              ),
        );
      }
      return h(
        "div",
        { class: "favorites-empty" },
        h("div", { class: "favorites-empty-mark" }, icon(allItems.length ? "search" : "heart")),
        h(
          "div",
          { class: "favorites-empty-title" },
          allItems.length ? "找不到符合篩選的館藏" : "清單目前沒有館藏",
        ),
        allItems.length
          ? h(
              "button",
              {
                class: "btn small",
                type: "button",
                onclick: () => {
                  state.favoritesQuery = "";
                  filterInput.value = "";
                  syncFavoritesFilterDom();
                  filterInput.focus();
                },
              },
              "清除篩選",
            )
          : h(
              "a",
              { class: "btn small primary", href: routeUrl("catalog") },
              icon("search"),
              "前往館藏查詢",
            ),
      );
    };

    let filterDebounceTimer = 0;
    const syncFavoritesFilterDom = () => {
      if (filterDebounceTimer) {
        clearTimeout(filterDebounceTimer);
        filterDebounceTimer = 0;
      }
      if (filterClearBtn) filterClearBtn.hidden = !state.favoritesQuery;
      filterResultsHost.replaceChildren(renderFavoritesResultsBody());
    };

    const filterInput = h("input", {
      id: "favoritesFilterInput",
      class: "input",
      type: "search",
      placeholder: "搜尋清單內書名、作者、ISBN 或索書號…",
      value: state.favoritesQuery,
      oninput: (e) => {
        state.favoritesQuery = e.target.value;
        if (filterClearBtn) filterClearBtn.hidden = !state.favoritesQuery;
        if (filterDebounceTimer) clearTimeout(filterDebounceTimer);
        if (!state.favoritesQuery) {
          syncFavoritesFilterDom();
          return;
        }
        filterDebounceTimer = setTimeout(() => {
          filterDebounceTimer = 0;
          if (filterResultsHost.isConnected) {
            filterResultsHost.replaceChildren(renderFavoritesResultsBody());
          }
        }, 90);
      },
      "aria-label": "篩選清單書籍",
    });

    const setView = (nextView) => {
      if (state.catalogView === nextView) return;
      state.catalogView = nextView;
      saveCatalogView(nextView);
      render();
    };

    const viewToggle = h(
      "div",
      { id: "favoritesViewToggle", class: "seg view-seg", role: "group", "aria-label": "顯示模式" },
      h(
        "button",
        {
          type: "button",
          "data-view": "list",
          "aria-pressed": String(state.catalogView === "list"),
          onclick: () => setView("list"),
        },
        icon("list"),
        "列表",
      ),
      h(
        "button",
        {
          type: "button",
          "data-view": "grid",
          "aria-pressed": String(state.catalogView === "grid"),
          onclick: () => setView("grid"),
        },
        icon("grid"),
        "圖示",
      ),
    );

    if (allItems.length) {
      filterClearBtn = h(
        "button",
        {
          id: "favoritesFilterClearBtn",
          class: "btn small",
          type: "button",
          hidden: !state.favoritesQuery,
          onclick: () => {
            state.favoritesQuery = "";
            filterInput.value = "";
            syncFavoritesFilterDom();
            filterInput.focus();
          },
        },
        "清除",
      );
    }

    const filterRow = allItems.length
      ? h(
          "form",
          {
            class: "mylist-filter-row",
            onsubmit: (e) => e.preventDefault(),
          },
          filterInput,
          filterClearBtn,
        )
      : null;

    const workspacePanel = allItems.length
      ? h(
          "div",
          { class: "mylist-panel" },
          h(
            "div",
            { class: "mylist-bar" },
            h("span", { class: "meta num" }, `${formatNumber(allItems.length)} 本`),
            h("div", { class: "mylist-toolbar" }, viewToggle),
          ),
          filterRow,
        )
      : null;

    filterResultsHost.replaceChildren(renderFavoritesResultsBody());
    const bodyNode = filterResultsHost;

    return h(
      "div",
      null,
      state.favoritesLoading && state.favoritesLoaded ? h("div", { class: "loading" }) : null,
      h(
        "div",
        { class: "hero" },
        h("h1", null, "我的清單"),
        h(
          "div",
          { class: "hero-side" },
          h(
            "div",
            { class: "mylist-hero-actions" },
            h(
              "button",
              { class: "btn small", type: "button", onclick: openFavoritesImport },
              icon("download"),
              "匯入館藏系統的清單",
            ),
            h(
              "a",
              {
                class: "btn small ghost",
                href: `${BASE}/open/old-lists`,
                target: "_blank",
                rel: "noopener",
              },
              icon("external"),
              "舊系統的清單",
            ),
          ),
        ),
      ),
      workspacePanel,
      bodyNode,
    );
  }

  // ---------------------------------------------------------------------------
  // View: Catalog Search (/library/catalog)

  function syncCatalogUrlParams() {
    if (location.search === state.lastCatalogSearch) return;
    state.lastCatalogSearch = location.search;
    const sp = new URLSearchParams(location.search);
    const hasParams =
      sp.has("q") ||
      sp.has("preset") ||
      sp.has("scope") ||
      sp.has("field") ||
      sp.has("sort") ||
      sp.has("tag") ||
      sp.has("page") ||
      sp.has("pageSize");
    if (!hasParams) return;
    const q = sp.get("q") || "";
    const scope = sp.get("scope") || "ALL";
    const field = sp.get("field") || "ALL";
    const preset = sp.get("preset") || "";
    const sort = sp.get("sort") || "RE";
    const tags = sp.getAll("tag").filter(Boolean);
    const page = Number(sp.get("page")) || 1;
    const pageSize = sp.has("pageSize")
      ? normalizeCatalogPageSize(sp.get("pageSize"))
      : state.catalogPageSize;
    const changed =
      !state.catalogData ||
      q !== state.catalogQuery ||
      scope !== state.catalogScope ||
      field !== state.catalogField ||
      preset !== state.catalogPreset ||
      sort !== state.catalogSort ||
      tags.join("||") !== state.catalogTags.join("||") ||
      page !== state.catalogPage ||
      pageSize !== state.catalogPageSize;
    if (changed && !state.catalogLoading) {
      void runCatalogSearch({ q, field, scope, preset, sort, tags, page, pageSize });
    }
  }

  function renderCatalogView() {
    const inputEl = h("input", {
      id: "catalogQueryInput",
      class: "input",
      type: "search",
      placeholder: "輸入書名、作者、ISBN 或主題…",
      value: state.catalogDraftQ,
      oninput: (e) => {
        state.catalogDraftQ = e.target.value;
      },
      "aria-label": "館藏關鍵字",
    });

    const fieldEl = createSelect({
      id: "catalogFieldSelect",
      options: FIELDS,
      value: state.catalogField,
      ariaLabel: "搜尋欄位",
      onChange: (val) => {
        state.catalogField = val;
      },
    });

    const submitSearch = (nextPage = 1, nextPreset = "") => {
      const q = inputEl.value.trim();
      const qs = new URLSearchParams({
        ...(q ? { q } : {}),
        field: fieldEl.value,
        scope: state.catalogScope,
        ...(nextPreset ? { preset: nextPreset } : {}),
        ...(state.catalogSort && state.catalogSort !== "RE"
          ? { sort: state.catalogSort }
          : {}),
        ...(state.catalogPageSize !== DEFAULT_CATALOG_PAGE_SIZE
          ? { pageSize: String(state.catalogPageSize) }
          : {}),
        page: String(nextPage),
      });
      for (const tag of state.catalogTags) {
        qs.append("tag", tag);
      }
      const nextSearch = `?${qs}`;
      const targetUrl = routeUrl("catalog", nextSearch);
      state.lastCatalogSearch = new URL(targetUrl, location.origin).search;
      history.replaceState(null, "", targetUrl);
      void runCatalogSearch({
        q,
        field: fieldEl.value,
        scope: state.catalogScope,
        preset: nextPreset,
        sort: state.catalogSort,
        tags: state.catalogTags,
        page: nextPage,
        pageSize: state.catalogPageSize,
      });
    };

    const toggleTag = (qf) => {
      const next = new Set(state.catalogTags);
      if (next.has(qf)) {
        next.delete(qf);
      } else if (next.size < 6) {
        next.add(qf);
      }
      state.catalogTags = [...next];
      submitSearch(1, state.catalogPreset);
    };

    const data = state.catalogData;
    const buildFacetBar = () => {
      const facets = Array.isArray(data?.facets) ? data.facets : [];
      const activeTagsSet = new Set(state.catalogTags);
      const activeFacetGroup =
        facets.find((g) => g.key === state.catalogFacetGroup) || facets[0] || null;
      return state.catalogTags.length || facets.length || data?.facetsPending
        ? h(
            "div",
            { class: "facet-bar" },
            state.catalogTags.length
              ? h(
                  "div",
                  { class: "chips facet-active" },
                  state.catalogTags.map((qf) =>
                    h(
                      "button",
                      {
                        class: "chip-btn",
                        type: "button",
                        "aria-pressed": "true",
                        onclick: () => toggleTag(qf),
                      },
                      tagLabelFromQf(qf),
                      icon("x"),
                    ),
                  ),
                  h(
                    "button",
                    {
                      class: "btn ghost small",
                      type: "button",
                      onclick: () => {
                        state.catalogTags = [];
                        submitSearch(1, state.catalogPreset);
                      },
                    },
                    "清除標籤",
                  ),
                )
              : null,
            data?.facetsPending
              ? h("span", { class: "meta", role: "status" }, "正在整理篩選條件…")
              : null,
            facets.length
              ? h(
                  "div",
                  { class: "facet-tabs", role: "tablist", "aria-label": "標籤分類" },
                  facets.map((g) =>
                    h(
                      "button",
                      {
                        class: "facet-tab",
                        type: "button",
                        role: "tab",
                        "aria-pressed": String(activeFacetGroup?.key === g.key),
                        onclick: () => {
                          state.catalogFacetGroup = g.key;
                          refreshCatalogFacetBar();
                        },
                      },
                      g.label,
                    ),
                  ),
                )
              : null,
            activeFacetGroup
              ? h(
                  "div",
                  { class: "chips facet-chips" },
                  activeFacetGroup.items.map((item) =>
                    h(
                      "button",
                      {
                        class: "chip-btn",
                        type: "button",
                        "aria-pressed": String(activeTagsSet.has(item.qf)),
                        onclick: () => toggleTag(item.qf),
                      },
                      h("span", null, item.label),
                      item.count != null
                        ? h("span", { class: "chip-count num" }, formatNumber(item.count))
                        : null,
                    ),
                  ),
                )
              : null,
          )
        : null;
    };
    const facetHost = h("div", { id: "catalogFacetHost" }, buildFacetBar());
    refreshCatalogFacetBar = () => {
      replaceNodes(facetHost, buildFacetBar());
    };

    const form = h(
      "form",
      {
        class: "search-panel",
        onsubmit: (e) => {
          e.preventDefault();
          submitSearch(1, "");
        },
      },
      h(
        "div",
        { class: "search-bar search-bar--wide" },
        inputEl,
        fieldEl,
        h(
          "button",
          { class: "btn primary", type: "submit" },
          icon("search"),
          "搜尋",
        ),
      ),
      h(
        "div",
        { class: "chips" },
        SCOPES.map(([val, label]) =>
          h(
            "button",
            {
              class: "chip-btn",
              type: "button",
              "aria-pressed": String(!state.catalogPreset && state.catalogScope === val),
              onclick: () => {
                state.catalogScope = val;
                submitSearch(1, "");
              },
            },
            label,
          ),
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            "aria-pressed": String(state.catalogPreset === "SMNEW"),
            onclick: () => {
              state.catalogDraftQ = "";
              state.catalogTags = [];
              inputEl.value = "";
              submitSearch(1, "SMNEW");
            },
          },
          "三民新進",
        ),
        h(
          "button",
          {
            class: "chip-btn",
            type: "button",
            "aria-pressed": String(state.catalogPreset === "MSNEW"),
            onclick: () => {
              state.catalogDraftQ = "";
              state.catalogTags = [];
              inputEl.value = "";
              submitSearch(1, "MSNEW");
            },
          },
          "民生新進",
        ),
      ),
      facetHost,
    );

    let resultsBody;
    if (state.catalogError) {
      resultsBody = h(
        "div",
        { class: "notice danger", style: "margin-top:16px;align-items:center" },
        icon("alert"),
        h("span", { style: "flex:1" }, state.catalogError),
        h(
          "button",
          {
            class: "btn small",
            type: "button",
            onclick: () => void runCatalogSearch(),
          },
          icon("refresh"),
          "重試",
        ),
      );
    } else if (data && data.items) {
      const sortEl = createSelect({
        id: "catalogSortSelect",
        options: SORTS,
        value: state.catalogSort,
        ariaLabel: "排序方式",
        small: true,
        onChange: (val) => {
          state.catalogSort = val;
          submitSearch(1, state.catalogPreset);
        },
      });

      const pageSizeEl = createSelect({
        id: "catalogPageSizeSelect",
        options: CATALOG_PAGE_SIZES,
        value: String(state.catalogPageSize),
        ariaLabel: "每頁顯示筆數",
        small: true,
        onChange: (val) => {
          const nextSize = normalizeCatalogPageSize(val);
          if (nextSize === state.catalogPageSize) return;
          state.catalogPageSize = nextSize;
          saveCatalogPageSize(nextSize);
          submitSearch(1, state.catalogPreset);
        },
      });

      const activeScopeLabel =
        data.scope && data.scope !== "ALL"
          ? SCOPES.find(([val]) => val === data.scope)?.[1] || ""
          : "";
      const headingText = data.preset
        ? data.preset === "SMNEW"
          ? "三民總館新進館藏"
          : "民生分館新進館藏"
        : data.query
          ? "搜尋結果"
          : activeScopeLabel || "全部館藏";

      const hasActiveFilters =
        Boolean(data.query) ||
        state.catalogScope !== "ALL" ||
        state.catalogTags.length > 0 ||
        Boolean(data.preset);

      const goToCatalogPage = (nextPage, nextPreset) => {
        const maxPages = Math.max(1, Number(data?.totalPages) || 1);
        const clamped = Math.max(
          1,
          Math.min(maxPages, Math.floor(Number(nextPage) || 1)),
        );
        pageJumpInput.value = String(clamped);
        if (clamped === (data.startPage || data.page) && data.startPage === data.endPage) return;
        submitSearch(clamped, nextPreset);
        const secEl = mainEl.querySelector(".section");
        if (secEl && secEl.getBoundingClientRect().top < 64) {
          secEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      };

      const endPage = data.endPage || data.page || 1;
      const pageJumpInput = h("input", {
        id: "catalogPageJump",
        class: "input pager-input num",
        type: "number",
        inputmode: "numeric",
        min: "1",
        max: String(data.totalPages),
        value: String(endPage),
        disabled: state.catalogLoading,
        "aria-label": "前往頁碼",
      });

      const setView = (nextView) => {
        if (state.catalogView === nextView) return;
        state.catalogView = nextView;
        saveCatalogView(nextView);
        render();
      };

      const viewToggle = h(
        "div",
        { id: "catalogViewToggle", class: "seg view-seg", role: "group", "aria-label": "顯示模式" },
        h(
          "button",
          {
            type: "button",
            "data-view": "list",
            "aria-pressed": String(state.catalogView === "list"),
            onclick: () => setView("list"),
          },
          icon("list"),
          "列表",
        ),
        h(
          "button",
          {
            type: "button",
            "data-view": "grid",
            "aria-pressed": String(state.catalogView === "grid"),
            onclick: () => setView("grid"),
          },
          icon("grid"),
          "圖示",
        ),
      );

      resultsBody = h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "section-head" },
          h(
            "h2",
            null,
            headingText,
            h("span", { id: "catalogTotalCount", class: "count" }, `(${formatNumber(data.totalResults)})`),
          ),
          h(
            "div",
            { class: "section-controls" },
            viewToggle,
            pageSizeEl,
            sortEl,
            h(
              "span",
              { id: "catalogPageMeta", class: "meta num" },
              formatCatalogPageMeta(data),
            ),
          ),
        ),
        data.items.length
          ? state.catalogView === "grid"
            ? h(
                "div",
                { id: "catalogResultsList", class: "book-grid" },
                data.items.map((item, idx) => renderBookCard(item, idx)),
              )
            : h(
                "div",
                { id: "catalogResultsList", class: "list" },
                data.items.map((item, idx) => renderBookRow(item, idx)),
              )
          : h(
              "div",
              { class: "list" },
              h(
                "div",
                { class: "empty" },
                icon("search"),
                h("strong", null, "找不到符合條件的館藏"),
                hasActiveFilters
                  ? h(
                      "div",
                      { class: "actions", style: "justify-content:center" },
                      h(
                        "button",
                        {
                          class: "btn small",
                          type: "button",
                          onclick: () => {
                            state.catalogQuery = "";
                            state.catalogDraftQ = "";
                            state.catalogField = "ALL";
                            state.catalogScope = "ALL";
                            state.catalogPreset = "";
                            state.catalogSort = "RE";
                            state.catalogTags = [];
                            inputEl.value = "";
                            fieldEl.value = "ALL";
                            submitSearch(1, "");
                          },
                        },
                        "重設條件",
                      ),
                    )
                  : null,
              ),
            ),
        data.items.length
          ? h(
              "div",
              { class: "catalog-feed-foot" },
              h("div", { id: "catalogLoadSentinel", class: "infinite-sentinel" }, ...buildCatalogSentinelNodes(data)),
              data.totalPages > 1
                ? h(
                    "form",
                    {
                      class: "pager-jump",
                      novalidate: true,
                      onsubmit: (e) => {
                        e.preventDefault();
                        const target = Number.parseInt(pageJumpInput.value, 10);
                        if (!Number.isFinite(target)) {
                          pageJumpInput.value = String(endPage);
                          return;
                        }
                        goToCatalogPage(target, data.preset);
                      },
                    },
                    pageJumpInput,
                    h("span", { class: "meta num" }, `/ ${formatNumber(data.totalPages)} 頁`),
                    h(
                      "button",
                      {
                        class: "btn small",
                        type: "submit",
                        disabled: state.catalogLoading,
                      },
                      "前往",
                    ),
                  )
                : null,
            )
          : null,
      );
    } else {
      resultsBody = h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "list" },
          h(
            "div",
            { class: "empty" },
            icon("book"),
            h("strong", null, "載入館藏中…"),
          ),
        ),
      );
    }

    return h(
      "div",
      null,
      state.catalogLoading ? h("div", { class: "loading" }) : null,
      h("div", { class: "hero" }, h("h1", null, "館藏查詢")),
      form,
      resultsBody,
    );
  }

  // ---------------------------------------------------------------------------
  // View: Loans, holds and fines from the owner's library account (/library/loans)

  const ACCOUNT_API = "/api/library/account";
  const ACCOUNT_STALE_MS = 5 * 60_000;
  const LOGIN_POLL_MS = 1_200;

  const LOGIN_STEPS = {
    email: {
      title: "輸入學校 Microsoft 365 帳號",
      hint: "輸入 s＋學號即可，會自動加上 @ad1.nutc.edu.tw。",
    },
    password: {
      title: "輸入密碼",
      hint: "密碼與 ePortal 相同，會經由你的伺服器送到 Microsoft，不會保存。",
    },
    code: { title: "輸入驗證碼" },
    approve: { title: "在手機上核准登入", hint: "請在 Microsoft Authenticator 輸入這個號碼。" },
    stay: { title: "保持登入？", hint: "請選「是」，之後才不用每天重新登入。" },
  };
  const LOGIN_AUTOCOMPLETE = {
    email: "username",
    password: "current-password",
    code: "one-time-code",
  };

  function postAccount(path, body = {}, token = "") {
    return apiJson(`${ACCOUNT_API}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  async function loadAccount({ refresh = false } = {}) {
    if (state.accountLoading) return;
    state.accountLoading = true;
    state.accountError = "";
    try {
      state.account = await apiJson(`${ACCOUNT_API}${refresh ? "?refresh=1" : ""}`);
    } catch (error) {
      state.accountError = error?.message || "無法載入圖書館帳號資料。";
    } finally {
      state.accountLoading = false;
      state.accountLoadedAt = Date.now();
      renderIfOn("loans");
    }
  }

  /** Rooms and downloads use the same login, so they start over when it changes. */
  function forgetSignedInPages() {
    Object.assign(state.rooms, {
      calendar: null,
      loaded: false,
      error: null,
      bookings: null,
      bookingsLoaded: false,
      bookingsError: null,
    });
    Object.assign(state, { downloads: null, downloadsError: null });
  }

  async function disconnectAccount() {
    state.accountConfirmingDisconnect = false;
    state.accountLoading = true;
    render();
    try {
      state.account = await postAccount("/disconnect");
      state.accountError = "";
      forgetSignedInPages();
    } catch (error) {
      state.accountError = error?.message || "無法中斷連接，請稍後再試。";
    } finally {
      state.accountLoading = false;
      state.accountLoadedAt = Date.now();
      renderIfOn("loans");
    }
  }

  /** Shows Microsoft's sign-in, one step at a time, inside this page. */
  function openAccountLogin() {
    const body = h("div", { class: "dialog-body account-login", "aria-live": "polite" });
    let token = "";
    let closed = false;
    let timer = null;

    const showWaiting = (text) =>
      replaceNodes(body, h("div", { class: "loading account-login-bar" }), h("p", { class: "meta" }, text));

    const showError = (message) =>
      replaceNodes(
        body,
        h("div", { class: "notice danger" }, icon("alert"), h("span", null, message)),
        h(
          "div",
          { class: "actions" },
          h("button", { class: "btn primary", type: "button", onclick: () => void start() }, "重新開始"),
          h("button", { class: "btn", type: "button", onclick: closeModal }, "關閉"),
        ),
      );

    const pollSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        apiJson(`${ACCOUNT_API}/login`, { headers: { Authorization: `Bearer ${token}` } })
          .then(show)
          .catch(fail);
      }, LOGIN_POLL_MS);
    };

    function fail(error) {
      if (closed) return;
      clearTimeout(timer);
      showError(error?.message || "登入視窗發生問題，請重新開始。");
    }

    function submit(step, choice) {
      const fields = {};
      for (const field of step.fields) {
        const input = body.querySelector(`#login-${field.key}`);
        if (input) fields[field.key] = field.kind === "checkbox" ? input.checked : input.value;
      }
      showWaiting("正在送出…");
      postAccount("/login/action", { stepId: step.stepId, fields, choice }, token).then(show).catch(fail);
    }

    function showStep(step) {
      const copy = LOGIN_STEPS[step.kind] || {};
      const primary = step.choices.find((choice) => choice.primary);
      const form = h(
        "form",
        {
          class: "account-login-form",
          onsubmit: (e) => {
            e.preventDefault();
            submit(step, primary?.key);
          },
        },
        h("h3", null, copy.title || step.heading),
        copy.hint ? h("p", { class: "meta" }, copy.hint) : null,
        step.kind === "stay" ? null : step.details.map((text) => h("p", { class: "meta" }, text)),
        step.displayNumber ? h("div", { class: "account-login-number" }, step.displayNumber) : null,
        step.alerts.map((text) =>
          h("div", { class: "notice danger", role: "alert" }, icon("alert"), h("span", null, text)),
        ),
        step.fields.map((field) => {
          const id = `login-${field.key}`;
          if (field.kind === "checkbox") {
            return h(
              "label",
              { class: "account-login-check", for: id },
              h("input", { id, type: "checkbox" }),
              field.label || "記住這個選擇",
            );
          }
          return h(
            "div",
            { class: "field" },
            h("label", { for: id }, field.label || copy.title || "輸入"),
            h("input", {
              id,
              class: "input",
              // Not type="email": the domain is optional, and that type would insist on it.
              type: field.kind === "password" ? "password" : "text",
              inputmode: field.kind === "code" ? "numeric" : field.kind === "email" ? "email" : null,
              autocomplete: LOGIN_AUTOCOMPLETE[field.kind] || "off",
              autocapitalize: "none",
              spellcheck: "false",
            }),
          );
        }),
        h(
          "div",
          { class: primary ? "actions" : "actions account-login-options" },
          primary ? h("button", { class: "btn primary", type: "submit" }, primary.label) : null,
          step.choices
            .filter((choice) => choice !== primary)
            .map((choice) =>
              h(
                "button",
                { class: "btn", type: "button", onclick: () => submit(step, choice.key) },
                choice.label,
              ),
            ),
        ),
      );
      replaceNodes(body, form);
      form.querySelector(".input")?.focus({ preventScroll: true });
    }

    let shown = "";
    function show(reply) {
      if (closed) return;
      if (reply.phase === "complete") {
        // Already finished on the server, so closing has nothing to cancel.
        token = "";
        closeModal();
        state.account = null;
        forgetSignedInPages();
        void loadAccount();
        render();
        return;
      }
      if (reply.phase !== "ready") {
        shown = "";
        showWaiting(reply.phase === "starting" ? "正在開啟 Microsoft 登入頁…" : "正在等待 Microsoft…");
        pollSoon();
        return;
      }
      const waiting = !reply.step.fields.some((field) => field.kind !== "checkbox");
      const next = JSON.stringify(reply.step);
      // While waiting for the phone, repeat polls must not redraw the buttons.
      if (!waiting || next !== shown || !body.querySelector("form")) showStep(reply.step);
      shown = next;
      if (waiting) pollSoon();
    }

    async function start() {
      showWaiting("正在開啟 Microsoft 登入頁…");
      try {
        const reply = await postAccount("/login");
        if (closed) {
          void postAccount("/login/stop", {}, reply.token).catch(() => {});
          return;
        }
        token = reply.token;
        show(reply);
      } catch (error) {
        fail(error);
      }
    }

    openDialog("連接圖書館帳號", body, {
      closeLabel: "取消登入",
      onClose: () => {
        closed = true;
        clearTimeout(timer);
        if (token) void postAccount("/login/stop", {}, token).catch(() => {});
      },
    });
    void start();
  }

  function formatAccountDate(value) {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[1]}/${Number(match[2])}/${Number(match[3])}` : value || "";
  }

  function dueChip(loan) {
    if (loan.overdue) return h("span", { class: "chip urgent" }, "已逾期");
    if (loan.daysLeft == null) return null;
    if (loan.daysLeft === 0) return h("span", { class: "chip urgent" }, "今天到期");
    return h(
      "span",
      { class: loan.daysLeft <= 3 ? "chip soon" : "chip" },
      `剩 ${loan.daysLeft} 天`,
    );
  }

  function accountRow({ ic, title, lines, end, item, action }) {
    if (action) {
      return h("div", { class: "account-row" }, accountRow({ ic, title, lines, end, item }), action);
    }
    const content = [
      h("div", { class: "row-icon" }, icon(ic)),
      h(
        "div",
        { class: "account-row-text" },
        h("div", { class: "row-title" }, title),
        lines.filter(Boolean).map((line) => h("div", { class: "row-sub" }, line)),
      ),
      h("div", { class: "row-end" }, end),
    ];
    if (!item?.detailPath) return h("div", { class: "row" }, content);
    const id = item.detailPath.match(/99\d{8,20}$/)?.[0] || "";
    return h(
      "button",
      {
        class: "row",
        type: "button",
        onclick: () =>
          openBookModal({ id, title: item.title, author: item.author, detailPath: item.detailPath }),
      },
      content,
    );
  }

  function accountSection(title, items, error, emptyText, renderItem, action = null) {
    return h(
      "section",
      { class: "section" },
      h(
        "div",
        { class: "section-head" },
        h("h2", null, title, error ? null : h("span", { class: "count" }, `(${items.length})`)),
        action,
      ),
      error
        ? h("div", { class: "notice danger" }, icon("alert"), h("span", null, error))
        : items.length
          ? h("div", { class: "list" }, items.map(renderItem))
          : h("div", { class: "list empty" }, emptyText),
    );
  }

  function renderAccountData(account) {
    const errors = account.sectionErrors || {};
    const joined = (...parts) => parts.filter(Boolean).join(" · ");
    return [
      account.notices.length
        ? h(
            "section",
            { class: "section" },
            account.notices.map((text) =>
              h("div", { class: "notice" }, icon("alert"), h("span", null, text)),
            ),
          )
        : null,
      errors.notices
        ? h("div", { class: "notice danger" }, icon("alert"), h("span", null, `無法載入圖書館通知：${errors.notices}`))
        : null,
      accountSection("借閱中", account.loans, errors.loans, "目前沒有借閱中的館藏。", (loan) =>
        accountRow({
          ic: "book",
          title: loan.title,
          lines: [
            joined(loan.author, loan.callNumber),
            joined(
              loan.dueDate && `到期 ${formatAccountDate(loan.dueDate)} ${loan.dueTime}`.trim(),
              loan.renewUntil && `最晚可續借至 ${formatAccountDate(loan.renewUntil)}`,
              loan.location,
            ),
          ],
          end: dueChip(loan),
          item: loan,
          action: loan.renewable
            ? h("button", { class: "btn small", type: "button", onclick: () => confirmRenew(loan) }, "續借")
            : null,
        }),
        account.loans.filter((loan) => loan.renewable).length > 1
          ? h("button", { class: "btn small", type: "button", onclick: () => confirmRenewAll(account.loans) }, "全部續借")
          : null,
      ),
      accountSection("預約與申請", account.requests, errors.requests, "目前沒有預約或申請。", (request) =>
        accountRow({
          ic: "clock",
          title: request.title,
          lines: [
            joined(request.type, request.author),
            joined(
              request.status,
              request.pickup && `取書館 ${request.pickup}`,
              request.pickupBy && `保留至 ${formatAccountDate(request.pickupBy)}`,
            ),
          ],
          end: request.ready ? h("span", { class: "chip done" }, "可取書") : null,
          item: request,
          action: request.cancellable
            ? h("button", { class: "btn small", type: "button", onclick: () => confirmCancelRequest(request) }, "取消")
            : null,
        }),
      ),
      accountSection("罰款", account.fines, errors.fines, "目前沒有罰款。", (fine) =>
        accountRow({
          ic: "alert",
          title: fine.title || fine.description || "罰款",
          lines: [joined(fine.title && fine.description, fine.status, formatAccountDate(fine.date))],
          end: fine.amount ? h("span", { class: "chip urgent" }, fine.amount) : null,
        }),
      ),
    ];
  }

  function refreshAccount() {
    void loadAccount({ refresh: true });
    renderIfOn("loans");
  }

  const RENEWAL_COPY = {
    renewed: (entry) =>
      `已續借${entry.dueDate ? `，新的到期日是 ${formatAccountDate(entry.dueDate)} ${entry.dueTime}`.trimEnd() : ""}`,
    pending: () => "已送出，等待館員核准",
    refused: (entry) => `沒有續借成功${entry.status ? `：${entry.status}` : ""}`,
  };

  function renewalOutcome({ results }) {
    refreshAccount();
    const refused = results.filter((entry) => entry.result === "refused").length;
    const message = !refused
      ? "學校已收到續借。"
      : refused === results.length
        ? "學校沒有接受續借。"
        : `有 ${refused} 本沒有續借成功。`;
    return outcome(
      refused ? "danger" : "success",
      message,
      summaryList(results.map((entry) => [entry.title || "館藏", RENEWAL_COPY[entry.result](entry)])),
    );
  }

  function confirmRenew(loan) {
    openActionDialog({
      title: "續借",
      content: [
        h("p", null, "確定要續借這本書嗎？新的到期日由學校決定。"),
        summaryList([
          ["書名", loan.title],
          ["目前到期日", `${formatAccountDate(loan.dueDate)} ${loan.dueTime}`.trim()],
          ["最晚可續借至", formatAccountDate(loan.renewUntil)],
        ]),
      ],
      confirmLabel: "續借",
      run: async () => renewalOutcome(await postAccount("/renew", { id: loan.id })),
      onError: refreshAccount,
    });
  }

  function confirmRenewAll(loans) {
    openActionDialog({
      title: "全部續借",
      content: [
        h("p", null, "學校會續借所有符合條件的館藏，下面是目前可以續借的書。"),
        summaryList(
          loans.filter((loan) => loan.renewable).map((loan) => [`到期 ${formatAccountDate(loan.dueDate)}`, loan.title]),
        ),
      ],
      confirmLabel: "全部續借",
      run: async () => renewalOutcome(await postAccount("/renew", { all: true })),
      onError: refreshAccount,
    });
  }

  function confirmCancelRequest(request) {
    openActionDialog({
      title: `取消${request.type}`,
      content: [
        h("p", null, "確定要取消嗎？取消後要重新申請，並重新排隊。"),
        summaryList([["書名", request.title], ["狀態", request.status]]),
      ],
      confirmLabel: `取消這筆${request.type}`,
      run: async () => {
        await postAccount("/requests/cancel", { id: request.id });
        refreshAccount();
        return "學校已取消這筆申請。";
      },
      onError: refreshAccount,
    });
  }

  /** Whether a hold is possible depends on the account and the copy, so ask the school first. */
  function openHoldDialog(book) {
    const body = h("div", { class: "dialog-body", "aria-live": "polite" });
    openDialog("預約館藏", body);

    async function start() {
      replaceNodes(
        body,
        h("div", { class: "loading account-login-bar" }),
        h("p", { class: "meta" }, "正在向學校確認能不能預約…"),
      );
      let options;
      try {
        options = await apiJson(`${ACCOUNT_API}/holds/options?id=${encodeURIComponent(book.id)}`);
      } catch (error) {
        replaceNodes(body, ...failure(error, start));
        return;
      }
      if (!options.offered) {
        replaceNodes(
          body,
          h(
            "div",
            { class: "notice" },
            icon("alert"),
            h(
              "span",
              null,
              options.elsewhere
                ? "這本書的預約需要填寫其他資料，請到學校的館藏系統辦理。"
                : "學校目前沒有開放你的帳號預約這本書。",
            ),
          ),
          options.elsewhere
            ? null
            : h(
                "p",
                { class: "meta" },
                "書在架上時可能要直接到館借閱。如果每本書都不能預約，請先完成讀者權益聲明，或詢問圖書館櫃台。",
              ),
          h(
            "div",
            { class: "actions" },
            options.elsewhere
              ? null
              : h(
                  "a",
                  { class: "btn", href: `${BASE}/open/patron-rights`, target: "_blank", rel: "noopener" },
                  icon("external"),
                  "讀者權益聲明",
                ),
            h(
              "a",
              { class: "btn", href: book.officialUrl, target: "_blank", rel: "noopener" },
              icon("external"),
              "在館藏系統開啟",
            ),
            h("button", { class: "btn primary", type: "button", onclick: closeModal }, "關閉"),
          ),
        );
        return;
      }

      const pickups = options.pickups.map(({ key, label }) => ({ value: key, label }));
      const pickup = selectField("取書地點", "holdPickup", pickups, pickups[0].value);
      const comment = h("input", { id: "holdComment", class: "input", maxlength: 500, autocomplete: "off" });
      replaceNodes(
        body,
        h("p", { class: "row-title" }, book.title),
        h(
          "div",
          { class: "form-grid" },
          pickup.field,
          h("div", { class: "field" }, h("label", { for: "holdComment" }, "備註（可不填）"), comment),
        ),
        actionRow({
          confirmLabel: "下一步",
          cancelLabel: "取消",
          onConfirm: () =>
            openActionDialog({
              title: "確認預約",
              content: [
                h("p", null, "確定要預約這本書嗎？到館後學校會通知你取書。"),
                summaryList([
                  ["書名", book.title],
                  ["取書地點", pickup.read()?.label],
                  ["備註", comment.value.trim()],
                ]),
              ],
              confirmLabel: "確認預約",
              run: async () => {
                await postAccount("/holds", {
                  id: book.id,
                  pickup: pickup.read()?.value,
                  comment: comment.value,
                });
                refreshAccount();
                return "學校已收到預約，可以在「借閱」頁查看狀態。";
              },
              onError: refreshAccount,
            }),
        }),
      );
    }
    void start();
  }

  /** Copy books saved on the school's catalog into this site's own list. */
  function openFavoritesImport() {
    const body = h("div", { class: "dialog-body", "aria-live": "polite" });
    openDialog("匯入館藏系統的清單", body);

    async function start() {
      replaceNodes(
        body,
        h("div", { class: "loading account-login-bar" }),
        h("p", { class: "meta" }, "正在讀取你在學校館藏系統儲存的書…"),
      );
      let saved;
      try {
        saved = await apiJson("/api/library/favorites/school");
      } catch (error) {
        replaceNodes(body, ...failure(error, start));
        return;
      }
      const fresh = saved.items.filter((item) => !state.favoriteIds.has(String(item.id)));
      const skipped = saved.skipped ? `另有 ${saved.skipped} 筆不是本校館藏，無法匯入。` : "";
      if (!fresh.length) {
        const message = saved.items.length
          ? "館藏系統裡的書都已經在清單中了。"
          : "你在學校館藏系統還沒有儲存任何書。";
        replaceNodes(body, ...outcome("", `${message}${skipped}`));
        return;
      }
      openActionDialog({
        title: "匯入館藏系統的清單",
        content: [
          h("p", null, `找到 ${fresh.length} 本還沒加入的書。${skipped}學校那邊的清單不會變動。`),
          h("ul", { class: "book-modal-notes" }, fresh.map((item) => h("li", null, item.title))),
        ],
        confirmLabel: `匯入 ${fresh.length} 本`,
        run: async () => {
          let added = 0;
          try {
            for (const item of fresh) {
              const reply = await postJson("/api/library/favorites", buildFavoritePayload(item));
              syncFavoritesState(reply.items);
              added += 1;
            }
          } catch (error) {
            throw new Error(`已匯入 ${added} 本，其餘沒有完成：${error?.message || "請稍後再試。"}`);
          } finally {
            state.favoritesLoaded = true;
            scheduleLibrarySnapshotSave();
            renderIfOn("favorites");
          }
          return `已匯入 ${added} 本。`;
        },
      });
    }
    void start();
  }

  function renderAccountIntro({ expired }) {
    return h(
      "section",
      { class: "panel account-intro" },
      h("h2", null, expired ? "登入已過期" : "連接圖書館帳號"),
      h(
        "p",
        { class: "meta" },
        expired
          ? "Microsoft 365 要求重新登入，重新連接後就能繼續使用。"
          : "連接後可以直接在本站查看借閱與罰款、續借、預約館藏和空間，以及下載 EndNote。",
      ),
      h(
        "p",
        { class: "meta" },
        "Microsoft 365 登入狀態會保存在你的伺服器上，密碼不會保存。這個登入也可能用來開啟學校信箱與檔案，請只在自己信任的伺服器上連接。",
      ),
      h(
        "div",
        { class: "actions" },
        h(
          "button",
          { class: "btn primary", type: "button", onclick: openAccountLogin },
          expired ? "重新連接" : "連接圖書館帳號",
        ),
        expired ? renderDisconnectButton() : null,
      ),
    );
  }

  function renderDisconnectButton() {
    if (!state.accountConfirmingDisconnect) {
      return h(
        "button",
        {
          class: "btn",
          type: "button",
          onclick: () => {
            state.accountConfirmingDisconnect = true;
            render();
          },
        },
        "中斷連接",
      );
    }
    return h(
      "span",
      { class: "account-confirm" },
      h("span", { class: "meta" }, "刪除伺服器上保存的登入？"),
      h("button", { class: "btn small", type: "button", onclick: () => void disconnectAccount() }, "刪除"),
      h(
        "button",
        {
          class: "btn small",
          type: "button",
          onclick: () => {
            state.accountConfirmingDisconnect = false;
            render();
          },
        },
        "取消",
      ),
    );
  }

  function renderLoansView() {
    const { account, accountLoading: loading, accountError: error } = state;
    const ready = account?.connected && !account.expired && !account.signingIn;
    return h(
      "div",
      null,
      loading ? h("div", { class: "loading" }) : null,
      h(
        "div",
        { class: "hero" },
        h("h1", null, "借閱與預約"),
        ready
          ? h(
              "button",
              {
                class: "btn small",
                type: "button",
                disabled: loading,
                onclick: () => {
                  void loadAccount({ refresh: true });
                  render();
                },
              },
              "重新整理",
            )
          : null,
      ),
      error
        ? h(
            "div",
            { class: "notice danger account-error" },
            icon("alert"),
            h("span", null, error),
            h(
              "button",
              {
                class: "btn small",
                type: "button",
                onclick: () => {
                  void loadAccount({ refresh: true });
                  render();
                },
              },
              "重試",
            ),
          )
        : null,
      !account && loading ? h("p", { class: "meta account-wait" }, "正在向學校取得借閱資料…") : null,
      account?.signingIn
        ? h(
            "div",
            { class: "notice" },
            icon("alert"),
            h("span", null, "另一個視窗正在連接圖書館帳號，完成後請重新整理。"),
          )
        : null,
      account && (!account.connected || account.expired) ? renderAccountIntro(account) : null,
      ready ? renderAccountData(account) : null,
      h(
        "section",
        { class: "section" },
        h("div", { class: "section-head" }, h("h2", null, "在學校系統辦理")),
        renderServiceGrid([
          ["account", "館藏系統帳號", "歷史紀錄與個人設定", "book"],
          ["patron-rights", "讀者權益聲明", "首次使用前確認", "check"],
        ]),
      ),
      ready
        ? h(
            "div",
            { class: "account-foot" },
            h("span", { class: "meta" }, `更新於 ${new Date(account.fetchedAt).toLocaleString("zh-TW")}`),
            renderDisconnectButton(),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------------------
  // View: rooms (/library/rooms)

  const ROOM_KINDS = [
    ["carrel", "研究小間"],
    ["discussion", "10 樓團體討論室"],
    ["screening", "團體放映室"],
  ];
  const SCREENING_ROOMS = [
    ["1", "大團體放映室"],
    ["2", "小團體放映室 A"],
    ["3", "小團體放映室 C"],
  ];
  const CARREL_ROOMS = ["1", "2", "3", "4", "5", "6", "7"];
  const CARREL_SLOTS = ["9-13", "13-17", "17-21"];
  const ROOM_NOTES = {
    carrel: "學生一次預約一個時段，以 1 到 3 號為主；4 到 7 號保留給教師與研究生，當天有空才開放學生使用。",
    discussion: "6 到 20 人使用，可預約 7 天內的時段，一次最多 4 小時。",
    screening: "預約前要先在學校系統同意使用規定，並由教師在場、到櫃台借片，所以請到學校系統預約。",
  };
  const MAX_MONTHS_AHEAD = 3;

  function taipeiToday() {
    return new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  }

  function shiftMonth(month, by) {
    const at = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1));
    return at.toISOString().slice(0, 7);
  }

  function renderIfOn(name) {
    if (matchRoute(new URL(location.href))?.name === name) render();
  }

  let calendarSeq = 0;
  async function loadCalendar({ refresh = false } = {}) {
    const { rooms } = state;
    const seq = ++calendarSeq;
    rooms.loading = true;
    rooms.error = null;
    const params = new URLSearchParams({ kind: rooms.kind, month: rooms.month });
    if (rooms.kind === "screening") params.set("room", rooms.screen);
    if (refresh) params.set("refresh", "1");
    try {
      const calendar = await apiJson(`/api/library/rooms/calendar?${params}`);
      if (seq === calendarSeq) rooms.calendar = calendar;
    } catch (error) {
      if (seq !== calendarSeq) return;
      rooms.calendar = null;
      rooms.error = error;
    } finally {
      if (seq === calendarSeq) {
        rooms.loading = false;
        rooms.loaded = true;
        renderIfOn("rooms");
      }
    }
  }

  async function loadCarrelBookings() {
    const { rooms } = state;
    if (rooms.bookingsLoading) return;
    rooms.bookingsLoading = true;
    rooms.bookingsError = null;
    try {
      rooms.bookings = (await apiJson("/api/library/rooms/bookings")).bookings;
    } catch (error) {
      rooms.bookings = null;
      rooms.bookingsError = error;
    } finally {
      rooms.bookingsLoading = false;
      rooms.bookingsLoaded = true;
      renderIfOn("rooms");
    }
  }

  function showCalendar(changes) {
    Object.assign(state.rooms, changes, { calendar: null, day: "" });
    void loadCalendar();
    render();
  }

  function reloadRooms(bookings) {
    if (Array.isArray(bookings)) Object.assign(state.rooms, { bookings, bookingsError: null });
    else void loadCarrelBookings();
    void loadCalendar({ refresh: true });
    renderIfOn("rooms");
  }

  /** What one carrel looks like in one slot: "free", "pending" or "approved". */
  function carrelState(day, room, slot) {
    const states = day.bookings
      .filter((entry) => entry.room === room)
      .filter((entry) => [slot, "整天", "時段不明"].includes(entry.time.replace(/時$/, "")))
      .map((entry) => entry.state);
    return states.includes("approved") ? "approved" : states[0] || "free";
  }

  function renderDayCell(day, today) {
    const { rooms } = state;
    const past = day.date < today;
    let summary = "";
    if (day.closed) summary = "未開放";
    else if (!past && rooms.kind === "carrel") {
      const free = CARREL_ROOMS.reduce(
        (sum, room) => sum + CARREL_SLOTS.filter((slot) => carrelState(day, room, slot) === "free").length,
        0,
      );
      summary = free ? `空 ${free}` : "已滿";
    } else if (!past && day.bookings.length) summary = `${day.bookings.length} 筆`;
    return h(
      "button",
      {
        type: "button",
        class: "room-day",
        disabled: past,
        "aria-pressed": String(rooms.day === day.date),
        "aria-label": `${Number(day.date.slice(5, 7))} 月 ${Number(day.date.slice(8))} 日 ${summary}`.trim(),
        onclick: () => {
          rooms.day = day.date;
          render();
        },
      },
      h("span", { class: "num" }, String(Number(day.date.slice(8)))),
      summary ? h("span", { class: "room-day-note" }, summary) : null,
    );
  }

  const BOOKING_STATES = { pending: ["soon", "審核中"], approved: ["urgent", "已預約"] };

  function renderDayDetail(day) {
    const { rooms } = state;
    const title = h("h3", null, formatAccountDate(day.date));
    if (day.closed) return h("div", { class: "room-detail" }, title, h("p", { class: "meta" }, "學校標示這天暫不開放。"));
    if (rooms.kind === "carrel") {
      return h(
        "div",
        { class: "room-detail" },
        title,
        h(
          "div",
          { class: "room-slots" },
          CARREL_ROOMS.map((room) => [
            h("span", { class: "room-name" }, `10F-${room}`),
            CARREL_SLOTS.map((slot) => {
              const status = carrelState(day, room, slot);
              if (status !== "free") {
                const [tone, label] = BOOKING_STATES[status];
                return h("span", { class: `room-slot chip ${tone}` }, `${slot} ${label}`);
              }
              return h(
                "button",
                {
                  class: "room-slot btn small",
                  type: "button",
                  "aria-label": `預約 10F-${room} ${slot} 時`,
                  onclick: () => openCarrelBooking({ date: day.date, room, slot }),
                },
                `${slot} 預約`,
              );
            }),
          ]),
        ),
      );
    }
    return h(
      "div",
      { class: "room-detail" },
      title,
      day.bookings.length
        ? h(
            "div",
            { class: "chips" },
            day.bookings.map((entry) => {
              const [tone, label] = BOOKING_STATES[entry.state];
              return h("span", { class: `chip ${tone}` }, `${entry.time} ${label}`);
            }),
          )
        : h("p", { class: "meta" }, "這天還沒有人預約。"),
      rooms.kind === "discussion"
        ? h(
            "div",
            { class: "actions" },
            h(
              "button",
              { class: "btn primary", type: "button", onclick: () => openDiscussionBooking(day.date) },
              "預約這一天",
            ),
          )
        : null,
    );
  }

  function renderRoomCalendar() {
    const { rooms } = state;
    const thisMonth = taipeiToday().slice(0, 7);
    const { calendar } = rooms;
    const first = new Date(`${rooms.month}-01T00:00:00Z`).getUTCDay();
    const selected = calendar?.days.find((day) => day.date === rooms.day);
    const step = (by, label, name) =>
      h(
        "button",
        {
          class: "btn small",
          type: "button",
          "aria-label": label,
          disabled:
            rooms.loading ||
            (by < 0 ? rooms.month <= thisMonth : rooms.month >= shiftMonth(thisMonth, MAX_MONTHS_AHEAD)),
          onclick: () => showCalendar({ month: shiftMonth(rooms.month, by) }),
        },
        icon(name),
      );
    return h(
      "section",
      { class: "panel room-panel" },
      h(
        "div",
        { class: "panel-head" },
        step(-1, "上個月", "left"),
        h("h2", { class: "num" }, `${rooms.month.slice(0, 4)} 年 ${Number(rooms.month.slice(5))} 月`),
        step(1, "下個月", "right"),
      ),
      rooms.kind === "screening"
        ? h(
            "div",
            { class: "chips room-screens" },
            SCREENING_ROOMS.map(([key, label]) =>
              h(
                "button",
                {
                  class: "chip-btn",
                  type: "button",
                  "aria-pressed": String(rooms.screen === key),
                  onclick: () => showCalendar({ screen: key }),
                },
                label,
              ),
            ),
          )
        : null,
      rooms.error
        ? h(
            "div",
            { class: "notice danger account-error" },
            icon("alert"),
            h("span", null, rooms.error.message || "無法載入預約月曆。"),
            h(
              "button",
              {
                class: "btn small",
                type: "button",
                onclick: () => {
                  void loadCalendar({ refresh: true });
                  render();
                },
              },
              "重試",
            ),
          )
        : h(
            "div",
            { class: "room-grid" },
            ["日", "一", "二", "三", "四", "五", "六"].map((name) => h("span", { class: "room-weekday" }, name)),
            Array.from({ length: first }, () => h("span")),
            calendar ? calendar.days.map((day) => renderDayCell(day, taipeiToday())) : null,
          ),
      !calendar && rooms.loading ? h("p", { class: "meta" }, "正在向學校取得預約狀況，第一次約需十秒…") : null,
      calendar && !selected ? h("p", { class: "meta" }, "選一天查看時段。月曆只顯示時段是否有人預約。") : null,
      selected ? renderDayDetail(selected) : null,
      h("p", { class: "meta room-note" }, ROOM_NOTES[rooms.kind]),
    );
  }

  function renderCarrelBookings() {
    const { rooms } = state;
    return h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", null, "我的研究小間預約")),
      rooms.bookingsError
        ? h(
            "div",
            { class: "notice danger account-error" },
            icon("alert"),
            h("span", null, rooms.bookingsError.message || "無法載入預約紀錄。"),
            h("button", { class: "btn small", type: "button", onclick: () => void loadCarrelBookings() }, "重試"),
          )
        : rooms.bookings?.length
          ? h(
              "div",
              { class: "list" },
              rooms.bookings.map((booking) =>
                accountRow({
                  ic: "door",
                  title: booking.details.slice(0, 2).map((cell) => cell.value).join(" · "),
                  lines: [booking.details.slice(2).map((cell) => `${cell.label} ${cell.value}`).join(" · ")],
                  action: booking.id
                    ? h(
                        "button",
                        { class: "btn small", type: "button", onclick: () => confirmCancelCarrel(booking) },
                        "取消預約",
                      )
                    : null,
                }),
              ),
            )
          : h("div", { class: "list empty" }, rooms.bookings ? "沒有找到研究小間預約。如果剛預約過，請到學校的空間預約系統確認。" : "載入中…"),
      h("p", { class: "meta" }, "學校只開放取消明天以後的研究小間預約；討論室與放映室要取消時，請聯絡圖書館。"),
    );
  }

  function confirmCancelCarrel(booking) {
    openActionDialog({
      title: "取消研究小間預約",
      content: [
        h("p", null, "確定要取消這筆預約嗎？取消後要重新預約才能使用。"),
        summaryList(booking.details.map((cell) => [cell.label, cell.value])),
      ],
      confirmLabel: "取消這筆預約",
      run: async () => {
        const reply = await postJson("/api/library/rooms/cancel", { id: booking.id });
        reloadRooms(reply.bookings);
        return reply.message || "已取消預約。";
      },
      onError: () => reloadRooms(),
    });
  }

  // Kept while the page is open so a second booking does not start from scratch.
  const bookingDraft = {};

  function formField(label, attrs, { wide = false } = {}) {
    const input = h(attrs.rows ? "textarea" : "input", { class: "input", autocomplete: "off", ...attrs });
    if (bookingDraft[attrs.id] && !attrs.value) input.value = bookingDraft[attrs.id];
    input.addEventListener("input", () => {
      bookingDraft[attrs.id] = input.value;
    });
    return h("div", { class: `field${wide ? " wide" : ""}` }, h("label", { for: attrs.id }, label), input);
  }

  function selectField(label, id, options, value) {
    const select = createSelect({ id, options, value, ariaLabel: label });
    const field = h("div", { class: "field" }, h("label", { for: id }, label), select);
    return { field, read: () => options.find((option) => option.value === select.value) };
  }

  /** Load the school's form, let the owner fill it in, then show a summary to confirm. */
  function openBookingDialog({ title, kind, build }) {
    const body = h("div", { class: "dialog-body", "aria-live": "polite" });
    let closed = false;
    openDialog(title, body, { onClose: () => (closed = true) });

    async function start() {
      replaceNodes(body, h("div", { class: "loading account-login-bar" }), h("p", { class: "meta" }, "正在開啟學校的預約表單…"));
      let form;
      try {
        form = await apiJson(`/api/library/rooms/form?kind=${kind}`);
      } catch (error) {
        if (!closed) replaceNodes(body, ...failure(error, start));
        return;
      }
      if (closed) return;
      const { fields, read } = build(form);
      const formEl = h(
        "form",
        {
          onsubmit: (event) => {
            event.preventDefault();
            const { payload, summary, note } = read();
            const review = h(
              "div",
              null,
              h("p", null, "請確認內容，送出後會直接向學校預約。"),
              note ? h("div", { class: "notice" }, icon("alert"), h("span", null, note)) : null,
              summaryList(summary),
            );
            formEl.hidden = true;
            body.append(review);
            review.append(
              actionRow({
                confirmLabel: "確認預約",
                cancelLabel: "返回修改",
                onCancel: () => {
                  review.remove();
                  formEl.hidden = false;
                },
                onConfirm: async () => {
                  replaceNodes(body, h("div", { class: "loading account-login-bar" }), h("p", { class: "meta" }, "正在送出，請不要關閉頁面…"));
                  try {
                    const reply = await postJson("/api/library/rooms/book", { kind, ...payload });
                    reloadRooms(reply.bookings);
                    replaceNodes(body, ...outcome("success", reply.message || "預約已送出。"));
                  } catch (error) {
                    // An unclear answer may still have booked the room.
                    reloadRooms();
                    const unclear = error?.code !== "LIBRARY_BOOKING_INVALID" && error?.code !== "LIBRARY_BOOKING_REFUSED";
                    replaceNodes(body, ...outcome("danger", error?.message || "無法確認預約結果。"));
                    if (!unclear) {
                      body.querySelector(".actions").prepend(
                        h(
                          "button",
                          {
                            class: "btn",
                            type: "button",
                            onclick: () => {
                              review.remove();
                              formEl.hidden = false;
                              replaceNodes(body, formEl);
                            },
                          },
                          "返回修改",
                        ),
                      );
                    }
                  }
                },
              }),
            );
          },
        },
        h("div", { class: "form-grid" }, fields),
        h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, "下一步")),
      );
      replaceNodes(body, formEl);
      formEl.querySelector("input:not([type=date])")?.focus({ preventScroll: true });
    }
    void start();
  }

  function openCarrelBooking({ date, room, slot }) {
    openBookingDialog({
      title: "預約研究小間",
      kind: "carrel",
      build(form) {
        const student = form.role === "學生";
        const slots = student ? form.slots.slice(1) : form.slots;
        const wanted = slots.find((option) => option.label.replace(/時/g, "") === slot);
        const roomField = selectField("研究小間", "bookRoom", form.rooms, room);
        const slotField = selectField("使用時段", "bookSlot", slots, wanted?.value);
        const fields = [
          h("p", { class: "meta wide" }, `以${form.role}身分預約，申請人為${form.name || "你的帳號"}，通知寄到 ${form.email || "學校信箱"}。`),
          formField("使用日期", { id: "bookDate", type: "date", required: true, value: date, min: taipeiToday() }),
          form.maxDays > 1
            ? formField("結束日期（多天時選整天）", { id: "bookEnd", type: "date", value: date, min: taipeiToday() })
            : null,
          roomField.field,
          slotField.field,
          formField("系所與班級", { id: "bookDepartment", required: true, maxlength: 100, placeholder: "例如：資工系 四年 A 班" }),
          formField("聯絡電話", { id: "bookPhone", type: "tel", required: true, maxlength: 30 }),
          formField("備用電子郵件", { id: "bookAltEmail", type: "email", required: true, maxlength: 100 }),
        ];
        const value = (id) => document.getElementById(id)?.value.trim() || "";
        return {
          fields,
          read() {
            const chosenRoom = roomField.read();
            const chosenSlot = slotField.read();
            const endDate = value("bookEnd");
            return {
              payload: {
                date: value("bookDate"),
                ...(endDate ? { endDate } : {}),
                room: chosenRoom?.value,
                slot: chosenSlot?.value,
                department: value("bookDepartment"),
                phone: value("bookPhone"),
                altEmail: value("bookAltEmail"),
              },
              summary: [
                ["研究小間", chosenRoom?.label],
                ["日期", endDate && endDate !== value("bookDate")
                  ? `${formatAccountDate(value("bookDate"))} 到 ${formatAccountDate(endDate)}`
                  : formatAccountDate(value("bookDate"))],
                ["時段", chosenSlot?.label],
                ["系所與班級", value("bookDepartment")],
                ["聯絡電話", value("bookPhone")],
                ["備用電子郵件", value("bookAltEmail")],
              ],
            };
          },
        };
      },
    });
  }

  function openDiscussionBooking(date) {
    openBookingDialog({
      title: "預約 10 樓團體討論室",
      kind: "discussion",
      build(form) {
        const { min, max } = form.people;
        const people = h("div", { class: "room-people wide" });
        const addPerson = () => {
          const index = people.children.length + 1;
          people.append(
            h(
              "div",
              { class: "room-person" },
              h("span", { class: "meta num" }, String(index)),
              h("input", { class: "input", required: index <= min, maxlength: 20, placeholder: "學號", "aria-label": `第 ${index} 位的學號` }),
              h("input", { class: "input", required: index <= min, maxlength: 50, placeholder: "姓名", "aria-label": `第 ${index} 位的姓名` }),
            ),
          );
          addButton.disabled = index >= max;
        };
        const addButton = h("button", { class: "btn small", type: "button", onclick: addPerson }, "增加一位");
        for (let i = 0; i < min; i += 1) addPerson();
        const hour = (n) => `${String(n).padStart(2, "0")}:00`;
        const time = {
          type: "time",
          required: true,
          step: 600,
          min: hour(form.hours[0]),
          max: `${String(form.hours.at(-1)).padStart(2, "0")}:${form.minutes.at(-1)}`,
        };
        const heading = (text) => h("h3", { class: "wide" }, text);
        const value = (id) => document.getElementById(id)?.value.trim() || "";
        return {
          fields: [
            h("p", { class: "meta wide" }, `申請人為${form.name || "你的帳號"}，通知寄到 ${form.email || "學校信箱"}。`),
            formField("使用日期", { id: "bookDate", type: "date", required: true, value: date, min: taipeiToday() }),
            formField("系所或單位", { id: "bookDepartment", required: true, maxlength: 100 }),
            formField("開始時間", { id: "bookStart", ...time }),
            formField("結束時間", { id: "bookFinish", ...time }),
            formField("聯絡電話", { id: "bookPhone", type: "tel", required: true, maxlength: 30 }),
            formField("事由", { id: "bookPurpose", required: true, maxlength: 300 }),
            heading("聯絡人（不能是申請人自己）"),
            formField("姓名", { id: "contactName", required: true, maxlength: 50 }),
            formField("學號", { id: "contactId", required: true, maxlength: 20 }),
            formField("電話", { id: "contactPhone", type: "tel", required: true, maxlength: 30 }),
            formField("電子郵件", { id: "contactEmail", type: "email", required: true, maxlength: 100 }),
            heading(`使用人（${min} 到 ${max} 人）`),
            people,
            h("div", { class: "wide" }, addButton),
          ],
          read() {
            const list = [...people.children]
              .map((row) => [...row.querySelectorAll("input")].map((input) => input.value.trim()))
              .filter(([id, name]) => id || name)
              .map(([id, name]) => ({ id, name }));
            return {
              payload: {
                date: value("bookDate"),
                start: value("bookStart"),
                end: value("bookFinish"),
                department: value("bookDepartment"),
                phone: value("bookPhone"),
                purpose: value("bookPurpose"),
                contact: {
                  name: value("contactName"),
                  id: value("contactId"),
                  phone: value("contactPhone"),
                  email: value("contactEmail"),
                },
                people: list,
              },
              note: "討論室沒有線上取消功能，送出後要取消請聯絡圖書館。",
              summary: [
                ["日期", formatAccountDate(value("bookDate"))],
                ["時間", `${value("bookStart")} 到 ${value("bookFinish")}`],
                ["系所或單位", value("bookDepartment")],
                ["事由", value("bookPurpose")],
                ["聯絡人", value("contactName")],
                ["使用人", `${list.length} 人：${list.map((person) => person.name).join("、")}`],
              ],
            };
          },
        };
      },
    });
  }

  function renderRoomsView() {
    const { rooms } = state;
    const gate = renderAccountGate(rooms.error);
    return h(
      "div",
      null,
      rooms.loading ? h("div", { class: "loading" }) : null,
      h(
        "div",
        { class: "hero" },
        h("h1", null, "空間預約"),
        gate
          ? null
          : h(
              "button",
              { class: "btn small", type: "button", disabled: rooms.loading, onclick: () => reloadRooms() },
              "重新整理",
            ),
      ),
      gate || [
        h(
          "div",
          { class: "chips room-kinds" },
          ROOM_KINDS.map(([key, label]) =>
            h(
              "button",
              {
                class: "chip-btn",
                type: "button",
                "aria-pressed": String(rooms.kind === key),
                onclick: () => showCalendar({ kind: key }),
              },
              label,
            ),
          ),
        ),
        renderRoomCalendar(),
        renderCarrelBookings(),
      ],
      h(
        "section",
        { class: "section" },
        h("div", { class: "section-head" }, h("h2", null, "在學校系統辦理")),
        renderServiceGrid([
          ["room-site", "空間預約系統", "放映室預約", "door"],
          ["room-rules", "空間使用規則", "圖書館公告", "file"],
        ]),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // View: Databases, EndNote & Tools (/library/resources)

  function renderResourcesView() {
    const inputEl = h("input", {
      id: "dbQueryInput",
      class: "input",
      type: "search",
      placeholder: "搜尋電子資料庫名稱或主題（如 IEEE、期刊、論文）…",
      value: state.dbDraftKeyword,
      oninput: (e) => {
        state.dbDraftKeyword = e.target.value;
      },
      "aria-label": "搜尋電子資料庫",
    });

    const form = h(
      "form",
      {
        class: "search-panel",
        onsubmit: (e) => {
          e.preventDefault();
          void runDatabasesLoad({ q: inputEl.value, filterIdx: state.dbFilterIdx });
        },
      },
      h(
        "div",
        { class: "search-bar" },
        inputEl,
        h("button", { class: "btn primary", type: "submit" }, icon("search"), "搜尋資料庫"),
      ),
      h(
        "div",
        { class: "chips" },
        DB_FILTERS.map(([label], idx) =>
          h(
            "button",
            {
              class: "chip-btn",
              type: "button",
              "aria-pressed": String(!state.dbKeyword.trim() && state.dbFilterIdx === idx),
              onclick: () => {
                state.dbDraftKeyword = "";
                inputEl.value = "";
                void runDatabasesLoad({ q: "", filterIdx: idx });
              },
            },
            label,
          ),
        ),
      ),
    );

    const dbList = state.dbError
      ? h("div", { class: "notice danger", style: "margin-top:16px" }, icon("alert"), h("span", null, state.dbError))
      : h(
          "section",
          { class: "section" },
          h(
            "div",
            { class: "section-head" },
            h("h2", null, "電子資料庫", state.dbData ? h("span", { class: "count" }, `(${state.dbData.count})`) : null),
          ),
          h(
            "div",
            { class: "list" },
            state.dbData?.items?.length
              ? state.dbData.items.map((db) =>
                  h(
                    "div",
                    { class: "db-card" },
                    h(
                      "div",
                      { class: "db-head" },
                      h(
                        "a",
                        { class: "db-title", href: db.openPath, target: "_blank", rel: "noopener" },
                        db.name,
                      ),
                      db.publisher ? h("span", { class: "meta" }, db.publisher) : null,
                    ),
                    db.description ? h("div", { class: "db-desc" }, db.description) : null,
                    h(
                      "div",
                      { class: "db-actions" },
                      h(
                        "a",
                        { class: "btn small", href: db.openPath, target: "_blank", rel: "noopener" },
                        icon("external"),
                        "開啟資料庫",
                      ),
                      db.guides.map((guide) =>
                        h(
                          "a",
                          { class: "btn small ghost", href: guide.url, target: "_blank", rel: "noopener" },
                          icon("file"),
                          guide.label,
                        ),
                      ),
                    ),
                  ),
                )
              : h("div", { class: "empty" }, icon("database"), h("strong", null, "無符合條件的資料庫")),
          ),
        );

    const { downloads, downloadsError, downloadsLoading } = state;
    const endnoteSection = h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", null, "EndNote 書目管理軟體")),
      renderAccountGate(downloadsError) ||
        (downloadsError
          ? h(
              "div",
              { class: "notice danger account-error" },
              icon("alert"),
              h("span", null, downloadsError.message || "無法載入軟體下載清單。"),
              h(
                "button",
                {
                  class: "btn small",
                  type: "button",
                  onclick: () => {
                    void loadDownloads();
                    render();
                  },
                },
                "重試",
              ),
            )
          : downloads?.length
            ? h(
                "div",
                { class: "list" },
                downloads.map((file) =>
                  h(
                    "a",
                    { class: "row", href: `/api/library/downloads/${file.id}`, download: "" },
                    h("div", { class: "row-icon accent" }, icon("download")),
                    h("div", { style: "min-width:0" }, h("div", { class: "row-title" }, file.title)),
                    h("div", { class: "row-end" }, h("span", { class: "chip muted" }, file.platform)),
                  ),
                ),
              )
            : h(
                "div",
                { class: "list empty" },
                downloadsLoading || !downloads ? "正在向學校取得下載清單…" : "目前沒有可下載的軟體。",
              )),
    );

    const toolsSection = h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", null, "其他圖書館資源")),
      renderServiceGrid([
        ["ejournals", "電子期刊", "館藏系統期刊檢索", "database"],
        ["summon", "電子資源探索 (Summon)", "跨庫探索檢索", "compass"],
        ["recommend", "書刊推薦", "館藏系統採購推薦", "book"],
        ["patron-rights", "讀者權益聲明", "Microsoft 365 登入", "check"],
      ]),
    );

    return h(
      "div",
      null,
      state.dbLoading ? h("div", { class: "loading" }) : null,
      h("div", { class: "hero" }, h("h1", null, "電子資源與工具")),
      form,
      dbList,
      endnoteSection,
      toolsSection,
    );
  }

  // ---------------------------------------------------------------------------
  let catalogSentinelObserver = null;
  let catalogScrollRaf = 0;

  function buildCatalogSentinelNodes(data = state.catalogData) {
    if (!data) return [];
    if (state.catalogAppendError) {
      return [
        h("span", { class: "meta" }, state.catalogAppendError),
        h(
          "button",
          {
            id: "catalogLoadRetry",
            class: "btn small",
            type: "button",
            onclick: () => {
              state.catalogAppendError = "";
              void loadNextCatalogPage();
            },
          },
          icon("refresh"),
          "重試載入更多",
        ),
      ];
    }
    const endPage = Math.max(1, Number(data.endPage || data.page) || 1);
    if (catalogHasMore(data)) {
      if (state.catalogAppending) {
        return [
          h(
            "span",
            { class: "meta num", role: "status", "aria-live": "polite" },
            `正在載入第 ${formatNumber(endPage + 1)} / ${formatNumber(data.totalPages)} 頁…`,
          ),
        ];
      }
      return [
        h(
          "button",
          {
            id: "catalogLoadMoreButton",
            class: "btn small",
            type: "button",
            onclick: () => void loadNextCatalogPage(),
          },
          `載入更多（已顯示 ${formatNumber(data.items.length)} / ${formatNumber(data.totalResults)} 筆）`,
        ),
      ];
    }
    const startPage = Math.max(1, Number(data.startPage || data.page) || 1);
    const pageSize = Math.max(1, Number(data.pageSize) || state.catalogPageSize || 24);
    const totalResults = Number(data.totalResults) || 0;
    const startItem = (startPage - 1) * pageSize + 1;
    const endItem = totalResults
      ? Math.min(totalResults, startItem + data.items.length - 1)
      : startItem + data.items.length - 1;
    const summaryText =
      startItem <= 1 && (!totalResults || data.items.length >= totalResults)
        ? `已顯示全部 ${formatNumber(data.items.length)} 筆館藏`
        : `已顯示第 ${formatNumber(startItem)}–${formatNumber(endItem)} 筆（共 ${formatNumber(totalResults || endItem)} 筆館藏）`;
    return [
      h(
        "span",
        { class: "meta num" },
        data.truncated
          ? `${summaryText}。學校館藏系統最多只能瀏覽前 ${formatNumber(data.totalPages * pageSize)} 筆，請用關鍵字或篩選條件縮小範圍。`
          : summaryText,
      ),
    ];
  }

  function syncCatalogSentinelDom() {
    const sentinel = document.getElementById("catalogLoadSentinel");
    if (!sentinel) return;
    sentinel.replaceChildren(...buildCatalogSentinelNodes(state.catalogData));
  }

  function disconnectCatalogObserver() {
    if (catalogSentinelObserver) {
      catalogSentinelObserver.disconnect();
      catalogSentinelObserver = null;
    }
  }

  function maybeLoadMoreFromViewport() {
    const sentinel = document.getElementById("catalogLoadSentinel");
    if (
      !sentinel ||
      !catalogHasMore() ||
      state.catalogLoading ||
      state.catalogAppending ||
      state.catalogAppendError ||
      activeModal
    ) {
      return;
    }
    const rect = sentinel.getBoundingClientRect();
    if (rect.top <= window.innerHeight + 600) {
      void loadNextCatalogPage();
    }
  }

  let catalogObservedSentinel = null;

  function setupCatalogInfiniteObserver() {
    const sentinel = document.getElementById("catalogLoadSentinel");
    if (!sentinel || !catalogHasMore()) {
      catalogObservedSentinel = null;
      disconnectCatalogObserver();
      return;
    }
    if (catalogSentinelObserver && catalogObservedSentinel === sentinel) return;
    disconnectCatalogObserver();
    catalogObservedSentinel = sentinel;
    if (typeof IntersectionObserver === "function") {
      catalogSentinelObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            void loadNextCatalogPage();
          }
        },
        { rootMargin: "600px 0px" },
      );
      catalogSentinelObserver.observe(sentinel);
    }
  }

  async function loadNextCatalogPage() {
    const currentRoute = matchRoute(new URL(location.href)) || { name: "home" };
    if (currentRoute.name !== "catalog" || activeModal) return;
    const data = state.catalogData;
    if (!data || state.catalogLoading || state.catalogAppending || state.catalogAppendError) {
      return;
    }
    if (!catalogHasMore(data)) return;

    const reqId = catalogRequestSeq;
    const nextPage = Math.max(1, Number(data.endPage || data.page) || 1) + 1;
    const params = {
      q: data.query || "",
      field: data.field || "ALL",
      scope: data.scope || "ALL",
      preset: data.preset || "",
      sort: data.sort || "RE",
      tags: Array.isArray(data.tags) ? data.tags : [],
      page: nextPage,
      pageSize: data.pageSize || state.catalogPageSize,
    };
    const qs = buildCatalogSearchParams(params);
    const cacheKey = qs.toString();

    state.catalogAppending = true;
    state.catalogAppendError = "";
    syncCatalogSentinelDom();

    try {
      let nextRes = getClientCatalogCache(cacheKey);
      if (!nextRes) {
        nextRes = await apiJson(`/api/library/catalog/search?${qs}`);
        if (reqId !== catalogRequestSeq) return;
        setClientCatalogCache(cacheKey, nextRes);
      }
      if (reqId !== catalogRequestSeq || state.catalogData !== data) return;

      const seenIds = new Set(
        data.items.map((item) => String(item?.id || "")).filter(Boolean),
      );
      const freshItems = [];
      for (const item of Array.isArray(nextRes.items) ? nextRes.items : []) {
        const id = String(item?.id || "");
        if (id && seenIds.has(id)) continue;
        if (id) seenIds.add(id);
        freshItems.push(item);
      }

      const baseIndex = data.items.length;
      data.items.push(...freshItems);
      data.page = nextRes.page || nextPage;
      data.endPage = nextRes.page || nextPage;
      if (Number(nextRes.totalResults) > 0) data.totalResults = nextRes.totalResults;
      if (Number(nextRes.totalPages) > 0) data.totalPages = nextRes.totalPages;
      state.catalogAppending = false;

      const listEl = document.getElementById("catalogResultsList");
      if (listEl) {
        if (freshItems.length) {
          const nodes = freshItems.map((item, offset) =>
            state.catalogView === "grid"
              ? renderBookCard(item, baseIndex + offset)
              : renderBookRow(item, baseIndex + offset),
          );
          listEl.append(...nodes);
        }
        const countEl = document.getElementById("catalogTotalCount");
        if (countEl) countEl.textContent = `(${formatNumber(data.totalResults)})`;
        const metaEl = document.getElementById("catalogPageMeta");
        if (metaEl) metaEl.textContent = formatCatalogPageMeta(data);
        const jumpInput = document.getElementById("catalogPageJump");
        if (jumpInput) {
          jumpInput.value = String(data.endPage);
          jumpInput.max = String(data.totalPages);
        }
        syncCatalogSentinelDom();
        setupCatalogInfiniteObserver();
      } else {
        render();
      }

      scheduleNextPagePrefetch(data);
      requestAnimationFrame(() => {
        maybeLoadMoreFromViewport();
      });
    } catch (error) {
      if (reqId !== catalogRequestSeq) return;
      state.catalogAppending = false;
      state.catalogAppendError = error?.message || "無法載入更多館藏。";
      syncCatalogSentinelDom();
    }
  }

  window.addEventListener(
    "scroll",
    () => {
      if (lastRouteName !== "catalog" || catalogScrollRaf) return;
      catalogScrollRaf = requestAnimationFrame(() => {
        catalogScrollRaf = 0;
        if (lastRouteName === "catalog") maybeLoadMoreFromViewport();
      });
    },
    { passive: true },
  );

  // Root Mount + Lazy Data Trigger

  const headerSlot = h("div");
  const mainEl = h("main");
  const rootWrap = h("div", { id: "libraryApp" }, headerSlot, mainEl);
  document.body.append(rootWrap, modalEl);
  let lastRouteName = "";
  // Books saved from the retired catalog have other ids and no live status.
  const RECORD_ID = /^99\d{8,20}$/;
  const favoriteAvailabilityAttemptedIds = new Set();

  function render() {
    const route = matchRoute(new URL(location.href)) || { name: "home" };
    if (route.name === "home" && !homePrefetchScheduled) {
      homePrefetchScheduled = true;
      setTimeout(() => {
        prefetchCatalogQuery({
          q: "",
          field: "ALL",
          scope: "ALL",
          preset: "",
          sort: "RE",
          tags: [],
          page: 1,
          pageSize: state.catalogPageSize,
        });
      }, 500);
    }
    if (route.name === "catalog") {
      syncCatalogUrlParams();
      if (!state.catalogData && !state.catalogLoading && !state.catalogError) {
        void runCatalogSearch();
      }
    }
    if (route.name === "favorites" || route.name === "home") {
      const unchecked = state.favorites
        .filter((item) => RECORD_ID.test(item.id) && !favoriteAvailabilityAttemptedIds.has(item.id))
        .slice(0, 48);
      if (unchecked.length) {
        for (const item of unchecked) favoriteAvailabilityAttemptedIds.add(item.id);
        void hydrateFavoriteAvailability(unchecked);
      }
    }
    if (
      route.name === "loans" &&
      !state.accountLoading &&
      (!state.accountLoadedAt ||
        (lastRouteName !== "loans" && Date.now() - state.accountLoadedAt > ACCOUNT_STALE_MS))
    ) {
      void loadAccount();
    }
    if (route.name === "resources" && !state.downloads && !state.downloadsLoading && !state.downloadsError) {
      void loadDownloads();
    }
    if (route.name === "rooms") {
      if (!state.rooms.loaded && !state.rooms.loading) void loadCalendar();
      if (!state.rooms.bookingsLoaded && !state.rooms.bookingsLoading) void loadCarrelBookings();
    }
    if (route.name === "resources" && !state.dbData && !state.dbLoading && !state.dbError) {
      void runDatabasesLoad();
    }

    const titles = {
      home: "圖書館",
      catalog: "館藏查詢 · 圖書館",
      favorites: "我的清單 · 圖書館",
      loans: "借閱與預約 · 圖書館",
      rooms: "空間預約 · 圖書館",
      resources: "電子資源 · 圖書館",
    };
    document.title = `${titles[route.name] || "圖書館"} · NUTC Portal`;

    let view;
    if (route.name === "catalog") view = renderCatalogView();
    else if (route.name === "favorites") view = renderFavoritesView();
    else if (route.name === "loans") view = renderLoansView();
    else if (route.name === "rooms") view = renderRoomsView();
    else if (route.name === "resources") view = renderResourcesView();
    else view = renderHomeView();

    let activeInputState = null;
    if (!activeModal && document.activeElement && mainEl.contains(document.activeElement)) {
      const el = document.activeElement;
      if (
        (el.tagName === "INPUT" ||
          el.tagName === "SELECT" ||
          el.classList?.contains("select-trigger")) &&
        el.id
      ) {
        activeInputState = {
          id: el.id,
          start: typeof el.selectionStart === "number" ? el.selectionStart : null,
          end: typeof el.selectionEnd === "number" ? el.selectionEnd : null,
        };
      }
    }

    activeSelect?.close({ returnFocus: false });
    disconnectCatalogObserver();
    headerSlot.replaceChildren(renderHeader(route.name));
    mainEl.replaceChildren(
      view,
      h(
        "p",
        { class: "footer-link" },
        h("a", { href: DEMO ? DEMO.homeHref : "/" }, "NUTC Portal"),
        " · ",
        h(
          "a",
          { href: `${BASE}/open/home`, target: "_blank", rel: "noopener" },
          "圖書館官方網站",
        ),
      ),
    );
    if (route.name === "catalog") {
      setupCatalogInfiniteObserver();
    }
    if (route.name !== lastRouteName) {
      lastRouteName = route.name;
      mainEl.classList.remove("enter");
      void mainEl.offsetWidth;
      mainEl.classList.add("enter");
    }

    if (activeInputState) {
      const nextInput = document.getElementById(activeInputState.id);
      if (nextInput && typeof nextInput.focus === "function") {
        nextInput.focus({ preventScroll: true });
        if (activeInputState.start != null && typeof nextInput.setSelectionRange === "function") {
          try {
            nextInput.setSelectionRange(activeInputState.start, activeInputState.end ?? activeInputState.start);
          } catch {}
        }
      }
    }
  }

  window.NutcTheme?.init?.();
  void (async () => {
    hydrateLibrarySnapshot();
    const before = JSON.stringify(state.favorites);
    const hadFavorites = state.favoritesLoaded;
    render();
    await loadFavorites({ silent: hadFavorites });
    if (!hadFavorites || JSON.stringify(state.favorites) !== before || state.favoritesError) {
      render();
    }
    scheduleWorkspacePreload();
  })();
})();
