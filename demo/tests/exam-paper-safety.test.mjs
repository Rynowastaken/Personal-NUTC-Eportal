import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseExamMarkdown } from "../../public/exam-paper/parser.js";
import { DEMO_EXAM_MARKDOWN } from "../demo-data-exam.js";
import {
  cleanInk, cleanSettings, EXAM_DEMO_HANDOFF_KEY, EXAM_DEMO_INK_PREFIX,
  EXAM_DEMO_STORAGE_KEY, markdownIssue, readMarkdownFile, sanitizeExamDemoStorage,
} from "../exam-paper-safety.js";
import { examStudioDemoPlugin } from "../exam-paper-demo-plugin.js";

const storage = entries => {
  const values = new Map(entries);
  return {
    get length() { return values.size; },
    key(i) { return [...values.keys()][i] ?? null; },
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
};
const stroke = { id: "s1", tool:"pen", color:"#1a3668", size:2.2, opacity:1, points:[{x:100,y:40,p:.75}] };

test("fictional sample has eight parsed questions and no validation issue", () => {
  assert.equal(parseExamMarkdown(DEMO_EXAM_MARKDOWN).totalCount, 8);
  assert.equal(markdownIssue(DEMO_EXAM_MARKDOWN), null);
  assert.match(DEMO_EXAM_MARKDOWN, /虛構試題/);
});
test("oversized, binary and too-many-question Markdown is refused", async () => {
  assert.ok(markdownIssue("x".repeat(120001)));
  assert.ok(markdownIssue("X\0Y"));
  assert.ok(markdownIssue(Array.from({length:121},(_,i)=>`## 第 ${i+1} 題（簡答，1 分）\n\nQ`).join("\n\n")));
  await assert.rejects(readMarkdownFile(new File(["mock"], "bad.exe")));
  await assert.rejects(readMarkdownFile(new File([new Uint8Array([0,255])], "bad.md")));
  assert.equal(await readMarkdownFile(new File(["# Local"], "good.txt")), "# Local");
});
test("corrupt settings and strokes are sanitized while valid ink survives", () => {
  assert.deepEqual(cleanSettings({columns:0,paperSize:"B5",classicFrame:false,scratchGuide:"grid",evil:"value"}), {classicFrame:false,scratchGuide:"grid"});
  assert.deepEqual(cleanInk({"0":[null,stroke,{...stroke,points:[null]}], "999":[stroke], "evil":[stroke]}), {"0":[stroke]});
});
test("only demo keys are touched, including corrupted ink and handoff", () => {
  const local=storage([
    [EXAM_DEMO_STORAGE_KEY,JSON.stringify({markdown:DEMO_EXAM_MARKDOWN,settings:{columns:2,invalid:true},ink:{"0":[stroke,null]}})],
    [EXAM_DEMO_INK_PREFIX+"invalid","{bad"],
    ["nutc-exam-paper:v2","production sentinel"],
  ]);
  const session=storage([[EXAM_DEMO_HANDOFF_KEY,"{bad"],["nutc-exam-paper-handoff:v1","production handoff"]]);
  sanitizeExamDemoStorage(local,session);
  assert.equal(local.getItem("nutc-exam-paper:v2"),"production sentinel");
  assert.equal(session.getItem("nutc-exam-paper-handoff:v1"),"production handoff");
  assert.equal(local.getItem(EXAM_DEMO_INK_PREFIX+"invalid"),null);
  assert.equal(session.getItem(EXAM_DEMO_HANDOFF_KEY),null);
  assert.deepEqual(JSON.parse(local.getItem(EXAM_DEMO_STORAGE_KEY)).ink,{"0":[stroke]});
});
test("build-time adapters reuse the production source only in demo builds", async () => {
  const plugin=examStudioDemoPlugin();
  const transform=async f => {
    const url=new URL("../../public/"+f,import.meta.url);
    const code=await readFile(url,"utf8");
    return plugin.transform(code, decodeURIComponent(url.pathname)).code;
  };
  const tc=await transform("tronclass.js");
  assert.ok(tc.includes('window.location.href = "./exam-paper.html"'));
  assert.ok(tc.includes("nutc-demo-exam-paper-handoff:v1"));
  assert.ok(!tc.includes('window.location.href = "/exam-paper"'));
  const main=await transform("exam-paper/main.js");
  assert.ok(main.includes(EXAM_DEMO_STORAGE_KEY));
  assert.ok(main.includes('href="./tronclass.html"'));
  const pdf=await transform("exam-paper/pdf.js");
  assert.ok(pdf.includes("html2canvas.min.js?url") && pdf.includes("jspdf.umd.min.js?url"));
  assert.equal(plugin.transform("dummy","/other.js"),null);
});
