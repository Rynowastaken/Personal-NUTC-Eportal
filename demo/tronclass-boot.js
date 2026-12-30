import fontUrl from "../public/fonts/albert-sans.woff2?url";
import glassCSS from "../public/hub-glass.css?inline";
import iconCSS from "../public/icons.css?inline";
import demoChromeCSS from "./demo-hub-chrome.css?inline";
import parityCSS from "./tronclass-parity.css?inline";
import { initDemoHub } from "./demo-hub-runtime.js";
import { createTronclassMockHandler } from "./demo-data-tronclass.js";
import materialUrl from "./tronclass-demo-material.pdf?url&no-inline";
import { installDemoVideoPlayer } from "./tronclass-video.js";

// In production the injected #tcx-app-style is PREPENDED, followed by
// hub-glass.css then icons.css. Vite otherwise reorders shared CSS chunks.
// One ordered stylesheet preserves that exact cascade without duplicates.
const sharedStyle = document.createElement("style");
sharedStyle.id = "tronclass-demo-shared-style";
sharedStyle.textContent = [glassCSS, iconCSS, demoChromeCSS, parityCSS].join("\n");
document.head.append(sharedStyle);
document.body.dataset.demoTronclass = "";
installDemoVideoPlayer();

initDemoHub({
  hub: "tronclass",
  fontUrl,
  apiHandler: createTronclassMockHandler(),
});

// A static, explicitly fictional PDF is the only material preview resource.
// The HEAD check is simulated locally; actual iframe rendering uses the bundled asset.
const previewHref = new URL(materialUrl, location.href).href;
globalThis.__NUTC_DEMO__.previewHref = () => previewHref;
// Match production's lazy math loading; the local vendored assets are split
// into a chunk only fetched when a simulated AI response contains TeX.
let katexLoading = null;
globalThis.__NUTC_DEMO__.loadKatex = () => {
  if (!katexLoading) katexLoading = import("./tronclass-katex.js").then(() => window.katex || null).catch(() => { katexLoading = null; return null; });
  return katexLoading;
};
const mockFetch = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const raw = typeof input === "string" ? input : input?.url;
  const method = String(init.method || input?.method || "GET").toUpperCase();
  if (raw && new URL(raw, location.href).href === previewHref && method === "HEAD") {
    return Promise.resolve(new Response(null, { status: 200, headers: { "Content-Type": "application/pdf" } }));
  }
  return mockFetch(input, init);
};
