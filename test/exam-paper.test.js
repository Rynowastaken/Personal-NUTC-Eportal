import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseExamMarkdown } from "../public/exam-paper/parser.js";

const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");

test("exam-paper route, CSP, and auto-update registration are configured in server.js", async () => {
  const server = await read("server.js");
  assert.match(server, /"exam-paper\.html"/);
  assert.match(server, /const EXAM_PAPER_CSP =/);
  assert.match(server, /url\.pathname === "\/exam-paper" \|\| url\.pathname === "\/exam-paper\/"/);
  assert.match(server, /serveStatic\(req, res, "\/exam-paper\.html", \{ csp: EXAM_PAPER_CSP \}\)/);
});

test("exam-paper page loads only its ES module, with no inline scripts", async () => {
  const html = await read("public/exam-paper.html");
  assert.doesNotMatch(html, /html2canvas|jspdf/);
  assert.match(html, /type="module" src="\/exam-paper\/main\.js\?v=\d+"/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
});

test("the first PDF export loads the vendored libraries, and a failed load can be retried", async (t) => {
  const { exportExamToPdf } = await import("../public/exam-paper/pdf.js");
  const requested = [];
  let outcome = "error";
  globalThis.window = {};
  globalThis.document = {
    createElement: () => {
      const listeners = {};
      return {
        listeners,
        addEventListener: (type, fn) => { listeners[type] = fn; },
        remove() {},
      };
    },
    head: {
      append(script) {
        requested.push(script.src);
        if (outcome === "load") {
          window.html2canvas = () => {};
          window.jspdf = { jsPDF: class {} };
        }
        queueMicrotask(() => script.listeners[outcome]());
      },
    },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  const libraries = [
    "/vendor/exam-paper/html2canvas.min.js",
    "/vendor/exam-paper/jspdf.umd.min.js",
  ];
  assert.deepEqual(requested, [], "importing the module must not fetch anything");
  await assert.rejects(exportExamToPdf({ pages: [] }), /PDF libraries failed to load/);
  assert.deepEqual(requested, libraries);

  outcome = "load";
  await assert.rejects(exportExamToPdf({ pages: [] }), /No pages available/);
  assert.deepEqual(requested, [...libraries, ...libraries]);
  await assert.rejects(exportExamToPdf({ pages: [] }), /No pages available/);
  assert.equal(requested.length, 4, "loaded libraries are reused");
});

test("TronClass export dialogs offer one-click Exam Paper Studio handoff", async () => {
  const tron = await read("public/tronclass.js");
  assert.match(tron, /function openInExamPaperStudio\(title, markdown\)/);
  assert.match(tron, /nutc-exam-paper-handoff:v1/);
  const matches = tron.match(/openInExamPaperStudio\(/g) || [];
  assert.ok(matches.length >= 3, "expected definition plus two export dialog call sites");
});

test("exam-paper parser handles TronClass exam and attempt Markdown headings", () => {
  const md = [
    "# Chapter 5 Practice",
    "",
    "- 測驗編號：84164",
    "- 課程編號：186727",
    "- 題數：2 題",
    "- 總分：4 分",
    "",
    "---",
    "",
    "## 第 1 題（單選，2 分）",
    "",
    "A credit sale of $6,400 is made on April 25.",
    "",
    "1. $5,880",
    "2. $6,272",
    "3. $6,400",
    "4. $6,000",
    "",
    "## 第 2 題（單選，2 分）— 答錯",
    "",
    "Sales Revenue$390,000\u00a0Freight-In$30,000",
    "Purchases290,000\u00a0Beginning Inventory45,000",
    "",
    "1. $365,000.",
    "2. $350,000.",
    "3. $314,000.",
    "4. $305,000.",
  ].join("\n");

  const exam = parseExamMarkdown(md);
  assert.equal(exam.title, "Chapter 5 Practice");
  assert.equal(exam.totalCount, 2);
  assert.equal(exam.totalPoints, 4);
  assert.equal(exam.questions[0].options.length, 4);
  assert.equal(exam.questions[0].type, "單選");
  assert.equal(exam.questions[1].stemBlocks[0].type, "accounting");
  assert.equal(exam.questions[1].stemBlocks[0].cols, 2);
});
