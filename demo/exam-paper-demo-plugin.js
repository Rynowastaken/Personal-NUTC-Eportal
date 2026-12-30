import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_EXAM_MARKDOWN } from "./demo-data-exam.js";

const demoDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(demoDir, "../public");
const belongsTo = (id, name) => path.normalize(id.split("?")[0]) === path.join(publicDir, name);

// Check exact occurrence counts. If a future production change invalidates one
// of the isolated demo adaptations, fail the demo build rather than risk serving
// a production API link, cross-namespace storage key, or missing PDF library.
function replaceExact(source, find, replacement) {
  const occurrences = source.split(find).length - 1;
  if (occurrences !== 1) {
    throw new Error(`Exam Studio demo expected exactly one occurrence (${occurrences} found): ${find.slice(0, 110)}`);
  }
  return source.replace(find, replacement);
}

export function examStudioDemoPlugin() {
  return {
    name: "offline-exam-studio-demo",
    enforce: "pre",
    transform(code, id) {
      if (belongsTo(id, "exam-paper/sample-exam.js")) {
        return { code: `export const SAMPLE_EXAM_MD = ${JSON.stringify(DEMO_EXAM_MARKDOWN)};\n`, map: null };
      }
      if (belongsTo(id, "exam-paper/main.js")) {
        const replacements = [
          ['"nutc-exam-paper:v2"', '"nutc-demo-exam-paper:v2"'],
          ['"nutc-exam-paper:v1"', '"nutc-demo-exam-paper:v1"'],
          ['"nutc-exam-paper-handoff:v1"', '"nutc-demo-exam-paper-handoff:v1"'],
          ['"nutc-exam-paper:ink:"', '"nutc-demo-exam-paper:ink:"'],
          ['href="/tronclass">前往 TronClass 選擇測驗', 'href="./tronclass.html">前往 TronClass 選擇測驗'],
          ['>載入 4 題範例</button>', '>載入 8 題範例</button>'],
          ['已載入 4 題範例試卷', '已載入 8 題範例試卷'],
          // The production width floor clipped paper on 320px screens; keep the
          // same zoom behavior on desktop but permit a genuinely fitting mobile view.
          ['const clamped = Math.max(0.45, Math.min(2.0, zoom));',
            'if (!state.pages.length) return;\n  const clamped = Math.max(0.25, Math.min(2.0, zoom));'],
          ['const avail = Math.max(320, deskViewport.clientWidth - 44);',
            'if (!state.pages.length) return;\n  const avail = Math.max(200, deskViewport.clientWidth - (window.innerWidth <= 720 ? 20 : 44));'],
          ['const target = Math.min(1.06, Math.max(0.45, Number(ratio.toFixed(2))));',
            'const target = Math.min(1.06, Math.max(0.25, Math.floor(ratio * 100) / 100));'],
          ['const total = state.pages.length || 1;',
            'if (!state.pages.length) { pageIndicator.textContent = "0 / 0"; return; }\n  const total = state.pages.length;'],
          ['document.getElementById("btn-print-vector").addEventListener("click", () => {\n  exportDialog.close();',
            'document.getElementById("btn-print-vector").addEventListener("click", () => {\n  if (!state.pages.length) { window.__EXAM_DEMO__.exportError("請先載入試卷。"); return; }\n  exportDialog.close();'],
          ['if (isExporting) return;\n  isExporting = true;',
            'if (isExporting) return;\n  if (!state.exam || !state.pages.length) { window.__EXAM_DEMO__.exportError("請先載入試卷。"); return; }\n  isExporting = true;'],
          ['const filename = exportFilenameInput.value.trim() || state.exam.title || "exam-paper";',
            'const filename = exportFilenameInput.value.trim() || state.exam?.title || "exam-paper";'],
          ['if (err?.name === "AbortError") {\n      announce("已取消 PDF 匯出");',
            'if (err?.name === "AbortError") {\n      window.__EXAM_DEMO__.exportError("已取消 PDF 匯出");\n      announce("已取消 PDF 匯出");'],
          ['console.error(err);\n      exportProgressText.textContent = "匯出失敗，請改用「列印／向量 PDF」";',
            'console.error(err);\n      window.__EXAM_DEMO__.exportError("匯出失敗，請改用「列印／向量 PDF」");\n      exportProgressText.textContent = "匯出失敗，請改用「列印／向量 PDF」";'],
          // Validate dropped or picked local files before replacing the current exam.
          ['const text = await file.text();', `let text;
    try {
      text = await window.__EXAM_DEMO__.readMarkdownFile(file);
    } catch (error) {
      mdFileInput.value = "";
      announce(error.message);
      window.__EXAM_DEMO__.importError(error.message);
      return;
    }`],
          ['const text = mdTextarea.value.trim();\n    if (!text) return;', `const text = mdTextarea.value.trim();
    if (!text) return;
    const issue = window.__EXAM_DEMO__.markdownIssue(text);
    if (issue) {
      announce(issue);
      importDialog.showModal();
      window.__EXAM_DEMO__.importError(issue);
      return;
    }`],
          // Prevent a stalled or failed mock query from overwriting the active demo paper.
          ['console.error("Failed to load exam from TronClass:", err);\n    renderWelcomeState();', `window.__EXAM_DEMO__.toast("找不到此示範測驗。已保留之前的試卷。");
    // An invalid link must not overwrite the previously saved demo paper or ink.
    state.markdown = saved?.markdown || "";
    state.examKey = saved?.examKey || (state.markdown ? computeExamKey(state.markdown) : "");
    inkManager.importData(loadInkForKey(state.examKey) || saved?.ink || {});
    rebuildPaper({ preserveZoom: false });`],
        ];
        return { code: replacements.reduce((source, pair) => replaceExact(source, ...pair), code), map: null };
      }
      if (belongsTo(id, "exam-paper/pdf.js")) {
        let changed = replaceExact(code, '"/vendor/exam-paper/html2canvas.min.js"', "demoHtml2CanvasUrl");
        changed = replaceExact(changed, '"/vendor/exam-paper/jspdf.umd.min.js"', "demoJsPdfUrl");
        // Cancellation must also win during the final/only page's async capture.
        changed = replaceExact(changed, 'pdf.save(`${safeName}.pdf`);',
          'if (isCancelled && isCancelled()) throw new DOMException("Export cancelled", "AbortError");\n    pdf.save(`${safeName}.pdf`);');
        return {
          code: 'import demoHtml2CanvasUrl from "../vendor/exam-paper/html2canvas.min.js?url";\n' +
            'import demoJsPdfUrl from "../vendor/exam-paper/jspdf.umd.min.js?url";\n' + changed,
          map: null,
        };
      }
      if (belongsTo(id, "tronclass.js")) {
        let changed = replaceExact(code, '"nutc-exam-paper-handoff:v1"', '"nutc-demo-exam-paper-handoff:v1"');
        changed = replaceExact(changed, 'window.location.href = "/exam-paper";', 'window.location.href = "./exam-paper.html";');
        changed = replaceExact(changed, 'href: `/exam-paper?course=', 'href: `./exam-paper.html?course=');
        return { code: changed, map: null };
      }
      return null;
    },
  };
}
