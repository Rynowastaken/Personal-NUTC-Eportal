// Shared offline hub runtime. The actual production components own the chrome;
// demo only adds a compact label, fictional APIs, and browser-local appearance.
import { applyDemoPalette, defaults, normalizeSettings } from "./dashboard-theme.js";

const STORAGE_KEY = "nutc-portal-demo-features-v1";
const DEFAULT_BACKDROP = "radial-gradient(ellipse 72% 48% at 12% -6%, rgba(240,168,200,.16), transparent 66%), radial-gradient(ellipse 54% 44% at 88% 4%, rgba(232,184,109,.09), transparent 68%), linear-gradient(180deg, #17121b 0%, #100d13 58%, #09080a 100%)";
let initialized = false;

function applyDemoTheme() {
  let state = {};
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) state = saved;
  } catch { /* browser-local state is optional */ }
  const source = Array.isArray(state.sourcePalette) && state.sourcePalette.length === 5 &&
    state.sourcePalette.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) ? state.sourcePalette : defaults;
  const look = normalizeSettings({ colorScheme: state.scheme, colorfulness: state.colorfulness,
    brightness: state.themeBrightness, backgroundBrightness: state.backgroundBrightness,
    backgroundBlur:state.backgroundBlur });
  applyDemoPalette(document.documentElement, source, look);
  const backdrop = document.getElementById("portalBackdrop");
  if (!backdrop) return;
  // Strictly browser-local images. This cannot resolve or request a production
  // wallpaper, even if a browser's localStorage has been edited manually.
  const bg = typeof state.background === "string" && state.background.length <= 4500000 &&
    /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(state.background) ? state.background : "";
  if (bg) {
    const level = look.backgroundBrightness;
    const darken = Math.max(0, (100 - level) / 100);
    const brighten = Math.max(0, (level - 100) / 100);
    const top = (0.68 + 0.30 * darken - 0.58 * brighten).toFixed(3);
    const bottom = (0.88 + 0.11 * darken - 0.68 * brighten).toFixed(3);
    backdrop.style.backgroundImage = 'linear-gradient(180deg,rgba(12,10,14,' + top + '),rgba(12,10,14,' + bottom + ')),radial-gradient(ellipse 80% 60% at 50% 0%,rgba(240,168,200,.14),transparent 56%),url("' + bg + '")';
    const px = look.backgroundBlur / 100 * 24;
    backdrop.style.filter = px ? "blur(" + px + "px)" : "";
    backdrop.style.margin = px ? -2 * px + "px" : "";
  } else {
    backdrop.style.backgroundImage = DEFAULT_BACKDROP;
    backdrop.style.filter = "";
    backdrop.style.margin = "";
  }
}

function mountDemoBadge() {
  for (const header of document.querySelectorAll("header.bar .bar-in")) {
    if (header.querySelector(".demo-hub-badge")) continue;
    const badge = document.createElement("span");
    badge.className = "demo-hub-badge";
    badge.setAttribute("aria-label", "示範模式，僅使用模擬資料");
    badge.title = "示範模式 · 僅使用模擬資料";
    badge.textContent = "DEMO";
    const end = header.querySelector(".bar-end");
    if (end) header.insertBefore(badge, end);
    else header.append(badge);
  }
}

function createToast() {
  const node = document.createElement("div");
  node.className = "demo-hub-toast";
  node.setAttribute("role", "status");
  node.setAttribute("aria-live", "polite");
  document.body.append(node);

  let timer = null;
  return (message) => {
    node.textContent = message;
    node.classList.add("visible");
    clearTimeout(timer);
    timer = setTimeout(() => node.classList.remove("visible"), 2800);
  };
}

async function readRequestBody(input, init) {
  if (init?.body != null) {
    if (typeof init.body === "string") {
      try {
        return JSON.parse(init.body);
      } catch {
        return null;
      }
    }
    return init.body;
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    try {
      const text = await input.clone().text();
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function initDemoHub({ hub, fontUrl, apiHandler }) {
  if (initialized) return;
  initialized = true;
  applyDemoTheme();
  mountDemoBadge();
  window.addEventListener("storage", event => { if (!event.key || event.key === STORAGE_KEY) applyDemoTheme(); });
  window.addEventListener("focus", applyDemoTheme);
  const showToast = createToast();

  globalThis.NutcTheme = {
    init() { applyDemoTheme(); return Promise.resolve(); },
  };

  globalThis.__NUTC_DEMO__ = {
    enabled: true,
    hub,
    homeHref: "./index.html",
    fontUrl,
    onExternalLink(label) {
      showToast(`示範模式：不開啟真實「${label || "外部校務"}」連線。`);
    },
  };

  function isBlockedExternalAnchor(link) {
    if (!link) return false;
    if (link.hasAttribute("data-demo-external")) return true;
    const rawHref = link.getAttribute("href") || "";
    if (!rawHref || rawHref.startsWith("blob:")) return false;
    if (link.hasAttribute("data-classic") || rawHref.startsWith("#demo-external")) return true;
    if (rawHref.startsWith("#") || rawHref.startsWith("?")) return false;
    try {
      const target = new URL(rawHref, location.href);
      if (target.origin !== location.origin) return true;
      const safePages = new Set(["index.html", "ais.html", "tronclass.html", "library.html", "exam-paper.html", "access-login.html", "server-login.html", "launch.html"]);
      const base = new URL("./", location.href).pathname;
      const path = target.pathname;
      // Only explicit demo routes in this site's deployment subdirectory. A
      // root-relative /api or /auth link must never escape the static demo.
      return !(path.startsWith(base) && safePages.has(path.slice(base.length)));
    } catch { return true; }
  }

  function neutralizeBlockedAnchors(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const anchors = root.matches?.("a[href]")
      ? [root, ...root.querySelectorAll("a[href]")]
      : root.querySelectorAll("a[href]");
    for (const link of anchors) {
      if (!isBlockedExternalAnchor(link)) continue;
      const rawHref = link.getAttribute("href") || "";
      if (rawHref !== "#demo-external") {
        link.setAttribute("data-demo-external", rawHref);
        link.setAttribute("href", "#demo-external");
      }
      if (link.hasAttribute("target")) link.removeAttribute("target");
    }
  }

  neutralizeBlockedAnchors(document.body);
  const linkObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "attributes") {
        neutralizeBlockedAnchors(m.target);
      } else {
        for (const node of m.addedNodes) {
          if (node.nodeType === 1) neutralizeBlockedAnchors(node);
        }
      }
    }
    mountDemoBadge();
    for (const bar of document.querySelectorAll("header.bar")) {
      const button = bar.querySelector(".user-btn[aria-expanded]");
      if (button && bar.querySelector(".menu")?.hidden && button.getAttribute("aria-expanded") === "true") button.setAttribute("aria-expanded", "false");
    }
  });
  linkObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "data-classic", "target", "hidden"],
  });

  // Capture clicks on classic/external/SSO/mock-download anchors before hub listeners run.
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.("a[href]");
      if (!link) return;
      const rawHref = link.getAttribute("href") || "";
      if (rawHref.startsWith("blob:")) return;

      if (/^\/api\/library\/downloads\//.test(rawHref) || rawHref.includes("/uploads/reference/")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showToast("示範模式：已模擬下載檔案（未連線校方伺服器）。");
        return;
      }

      if (isBlockedExternalAnchor(link)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const label = link.textContent?.trim() || "校方系統";
        showToast(`示範模式：${label} 為公開展示，不連線真實校務系統。`);
      }
    },
    true,
  );

  // Offline-only fetch shim; never issues real network requests from demo hubs.
  globalThis.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === "string" ? input : input?.url || "";
    const url = new URL(rawUrl, location.href);
    if (url.origin !== location.origin) return new Response(JSON.stringify({error:"Demo does not connect to external systems"}), {status:403,headers:{"Content-Type":"application/json"}});
    const method = String(init?.method || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")).toUpperCase();
    const body = await readRequestBody(input, init);
    const delayMs = url.pathname.includes("/ai/ask") ? 260 : 28;

    await new Promise((resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, delayMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });

    const result = await apiHandler(method, url, body);
    const status = result?.status ?? 200;
    const payload = result && Object.prototype.hasOwnProperty.call(result, "body")
      ? result.body
      : result;

    if (payload == null) {
      return new Response("", { status, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  };
}
