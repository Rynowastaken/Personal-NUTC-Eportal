import { createTronclassMockHandler } from "./demo-data-tronclass.js";
import { markdownIssue, readMarkdownFile, sanitizeExamDemoStorage } from "./exam-paper-safety.js";

try { sanitizeExamDemoStorage(localStorage, sessionStorage); } catch { /* blocked storage */ }
let toastTimeout;
const toastEl = document.createElement("p");
toastEl.className = "demo-exam-toast";
toastEl.setAttribute("role", "status");
toastEl.hidden = true;
document.body.append(toastEl);
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { toastEl.hidden = true; }, 4500);
}
function inlineIssue(id, message) {
  const el = document.getElementById(id);
  el.textContent = message || "";
  el.hidden = !message;
}
const importError = message => {
  if (document.getElementById("import-dialog").open) inlineIssue("demo-import-error", message);
  else toast(message);
};
const exportError = message => inlineIssue("demo-export-error", message);
document.getElementById("md-textarea").addEventListener("input", () => inlineIssue("demo-import-error", ""));
document.getElementById("import-dialog").addEventListener("close", () => inlineIssue("demo-import-error", ""));
document.getElementById("export-dialog").addEventListener("close", () => exportError(""));
document.getElementById("btn-export-confirm").addEventListener("click", () => exportError(""));
window.__EXAM_DEMO__ = Object.freeze({ markdownIssue, readMarkdownFile, toast, importError, exportError });

const fixture = createTronclassMockHandler();
function respond(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// No real network fetch, not even same-origin APIs. Use the exact fictional
// TronClass fixture API for both exam metadata and question data.
window.fetch = async (input, init = {}) => {
  let url;
  try {
    url = new URL(typeof input === "string" ? input : input?.url || String(input), location.href);
  } catch {
    return respond({ error: "無效示範網址" }, 400);
  }
  if (url.origin !== location.origin ||
      String(init.method || input?.method || "GET").toUpperCase() !== "GET") {
    return respond({ error: "示範模式不連線外部系統" }, 403);
  }
  const match = url.pathname.match(/^\/tronclass\/api\/exams\/(\d{1,8})(?:\/submissions\/(\d{1,8}))?$/);
  if (!match) return respond({ error: "示範模式未提供此端點" }, 404);
  const result = await fixture("GET", url, null);
  if (result?.status === 200) return respond(result.body);
  // Persisted synthetic submissions are handled by the TronClass fixture itself.
  // Never invent a submission for an unknown ID.
  return respond({ error: "找不到示範測驗或作答紀錄" }, 404);
};
