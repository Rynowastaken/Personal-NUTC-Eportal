import { initDemoHub } from "./demo-hub-runtime.js";
import { createAisMockHandler } from "./demo-data-ais.js";

initDemoHub({
  hub: "ais",
  apiHandler: createAisMockHandler(),
});

// Keep fictional API responses compatible with the native AIS renderer. The
// production no-semester branch returns a single element where its caller
// expects a list; represent no published grades as an empty current semester.
// This adds no scores or school data, and does not change production sources.
const aisFixtureFetch = globalThis.fetch;
const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

globalThis.fetch = async (input, init) => {
  const response = await aisFixtureFetch(input, init);
  const url = new URL(typeof input === "string" ? input : input.url, location.href);
  if (url.pathname !== "/api/ais/overview" || !response.ok) return response;
  try {
    const data = await response.clone().json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    const semesters = data.grades?.semesters;
    const arrays = [
      semesters, data.schedule?.periods, data.schedule?.courses,
      data.progress?.courses, data.absences?.items, data.announcements?.items,
    ];
    if (arrays.some(value => value != null && !Array.isArray(value))) throw Error();
    if (semesters?.some(semester => !semester || typeof semester !== "object"
      || semester.rows != null && !Array.isArray(semester.rows))) throw Error();
    if (!semesters?.length) {
      data.grades = {
        activeSemester: "demo-current",
        semesters: [{
          value: "demo-current",
          label: typeof data.termLabel === "string" && data.termLabel ? data.termLabel : "目前學期",
          summary: {},
          rows: [],
        }],
      };
      return jsonResponse(data);
    }
    return response;
  } catch {
    return jsonResponse({error: "示範資料格式有誤，請重新整理。"}, 500);
  }
};

// AIS's production renderer closes the menu during route changes and privacy
// toggles. Keep the demo's native menu disclosure state consistent too.
const syncMenuDisclosure = () => {
  const menu = document.querySelector(".bar-end .menu");
  const button = document.querySelector(".bar-end .user-btn");
  if (!menu || !button) return;
  const expanded = String(!menu.hidden);
  if (button.getAttribute("aria-expanded") !== expanded) {
    button.setAttribute("aria-expanded", expanded);
  }
};
new MutationObserver(syncMenuDisclosure).observe(document.body, {
  subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"],
});
syncMenuDisclosure();

// A previous course request can resolve after a quick second navigation and
// set a stale browser-tab title. Reconcile only the demo tab title with the
// actual route and displayed heading; the production renderer still owns UI.
function syncAisTitle() {
  const heading = document.querySelector("main h1");
  const active = document.querySelector("nav.nav a[aria-current='page']");
  if (!heading || !active) return;
  const route = new URLSearchParams(location.search).get("r") || "";
  const label = /^course\/\d+$/.test(route)
    ? heading.textContent.trim()
    : route === "profile"
      ? "個人資料"
      : active.textContent.trim();
  if (!label) return;
  const title = label + " · 學生管理 · NUTC Portal Demo";
  if (document.title !== title) document.title = title;
}
const titleObserver = new MutationObserver(syncAisTitle);
titleObserver.observe(document.head.querySelector("title"), {
  subtree: true, childList: true, characterData: true,
});
titleObserver.observe(document.body, { subtree: true, childList: true });
syncAisTitle();
