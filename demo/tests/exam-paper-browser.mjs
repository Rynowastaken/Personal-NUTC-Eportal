// Offline browser regression for production-reused Exam Studio demo.
// Build first: npm run build:demo
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
const dist = path.resolve("demo-dist");
const out = process.env.EXAM_QA_OUT || "/tmp/nutc-exam-demo-qa";
await mkdir(out, { recursive: true });
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".woff2":"font/woff2" };
const prefix = "/portal-preview/";
const server = createServer(async (req,res) => {
  try {
    const u = new URL(req.url, "http://localhost");
    if (!u.pathname.startsWith(prefix)) throw new Error("Outside demo subpath");
    const file = path.resolve(dist, decodeURIComponent(u.pathname.slice(prefix.length)) || "index.html");
    if (!file.startsWith(dist + path.sep)) throw new Error("Outside dist");
    res.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream");
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end("not found"); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const url = origin + prefix + "exam-paper.html";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"], headless: true });
const failures = [], external = [], checks = [];
function pass(name) { checks.push(name); console.log("PASS",name); }
const context = await browser.newContext({ viewport:{width:1365,height:900}, acceptDownloads:true });
await context.route("**/*", route => {
  const u=route.request().url();
  if (u.startsWith(origin+prefix) || u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:")) return route.continue();
  external.push(u); return route.abort();
});
const page = await context.newPage();
page.on("pageerror", e => failures.push(e.message));
page.on("console", m => { if(m.type()==="error") console.log("BROWSER", m.text()); });
const click = id => page.locator("#"+id).click();
const settings = async () => { if (!await page.locator("#settings-popover").evaluate(e => e.matches(":popover-open"))) await click("btn-settings"); };
const inkCount = async () => {
  await page.waitForTimeout(530);
  return page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("nutc-demo-exam-paper:v2")||"{}").ink||{})
    .reduce((n, strokes) => n+strokes.length,0));
};
async function draw(offset=0) {
  const canvas=page.locator(".ink-canvas").first();
  await canvas.scrollIntoViewIfNeeded();
  const b=await canvas.boundingBox();
  const y=Math.min(650,Math.max(160,b.y+180+offset)), x=Math.max(40,b.x+b.width*.25);
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x+75,y+12,{steps:8}); await page.mouse.up();
}
async function screenshot(name) { await page.screenshot({path:path.join(out,name+".png")}); }
async function exportPdf(mode, scale=2) {
  await click("btn-export-open");
  await page.locator(`input[name="export-mode"][value="${mode}"]`).check();
  await page.locator("#export-scale").selectOption(String(scale));
  await page.locator("#export-filename").fill("demo local");
  const pending=page.waitForEvent("download",{timeout:90000});
  await click("btn-export-confirm");
  const dl=await pending;
  const file=path.join(out,mode+"-"+scale+".pdf");
  await dl.saveAs(file);
  const pdf=await readFile(file);
  assert.equal(pdf.subarray(0,4).toString(),"%PDF"); assert.ok(pdf.length>5000);
  assert.ok(dl.suggestedFilename().endsWith(".pdf"));
  await page.locator("#export-dialog").waitFor({state:"hidden"});
  return pdf.length;
}
try {
  await page.goto(url); await page.locator(".exam-welcome-card").waitFor(); assert.ok(await page.locator(".demo-exam-mark").isVisible());
  await screenshot("1365-welcome"); pass("empty state and visible DEMO");
  await click("btn-export-open"); await page.locator("#export-filename").fill("");
  await click("btn-export-confirm"); assert.match(await page.locator("#demo-export-error").textContent(),/先載入試卷/);
  await click("btn-print-vector"); assert.ok(await page.locator("#export-dialog").isVisible());
  await click("btn-export-cancel"); pass("empty paper export/print safely blocked");
  await click("welcome-sample-btn"); await page.locator(".ink-canvas").first().waitFor();
  assert.equal(await page.locator(".exam-question").count(),8); await screenshot("1365-sample");
  await draw(); assert.equal(await inkCount(),1);
  await click("btn-undo"); assert.equal(await inkCount(),0);
  await click("btn-redo"); assert.equal(await inkCount(),1);
  pass("pen and undo/redo");
  await page.locator('[data-tool="highlighter"]').click(); await page.locator('[data-color="#86efac"]').click();
  await page.locator("#stroke-size").fill("5.6"); await draw(45); assert.equal(await inkCount(),2); pass("highlighter/color/width");
  await page.locator("#btn-zoom-fit").focus(); await page.keyboard.press("e"); assert.equal(await page.locator('[data-tool="eraser"]').getAttribute("aria-pressed"),"true"); await draw(45); assert.equal(await inkCount(),1); await page.keyboard.press("Control+z");
  assert.equal(await inkCount(),2); pass("eraser and keyboard undo");
  await settings();
  // Exercise every select and checkbox, including small/paper options and stylus gestures.
  for(const [id,value] of Object.entries({"opt-paper-size":"A4","opt-columns":"1","opt-option-style":"circled",
    "opt-scratch-space":"extra","opt-scratch-guide":"grid","opt-answer-grid":"bottom","opt-paper-tone":"white","opt-sensitivity":"firm"})) {
    await page.locator("#"+id).selectOption(value); assert.equal(await page.locator("#"+id).inputValue(),value);
  }
  for(const id of ["opt-frame","opt-binding","opt-brackets","opt-qmeta","opt-palm","opt-xiaomi-keys","opt-gestures"]) {
    const el=page.locator("#"+id); const before=await el.isChecked(); await el.setChecked(!before);
    assert.equal(await el.isChecked(),!before);
  }
  await click("btn-bind-pen"); await page.keyboard.press("F9");
  assert.ok(await page.locator("#pen-bind-status").textContent());
  if (await page.locator("#btn-clear-pen-bind").isVisible()) await click("btn-clear-pen-bind");
  pass("all layout/paper/ink settings and stylus bind");
  await click("btn-clear-all");
  await page.locator("#confirm-dialog").waitFor(); await page.locator('#confirm-dialog button[value="cancel"]').click();
  assert.equal(await inkCount(),2); pass("cancel clear-all retains ink");
  await settings(); await click("btn-clear-all");
  await page.locator('#confirm-dialog button[value="confirm"]').click(); assert.equal(await inkCount(),0);
  await click("btn-undo"); assert.equal(await inkCount(),2); pass("clear-all and undo");
  // Reset palm rejection so mouse/trackpad continue to draw.
  await settings(); await page.locator("#opt-palm").setChecked(false);
  await page.locator(".pop-close").click();
  await page.reload(); await page.locator(".ink-canvas").first().waitFor(); assert.equal(await inkCount(),2);
  pass("local annotation and settings restore");
  await settings(); await click("btn-clear-page");
  if(await page.locator("#confirm-dialog").isVisible()) {
    await page.locator('#confirm-dialog button[value="confirm"]').click(); assert.ok(await inkCount()<=2);
    await click("btn-undo");
  }
  pass("clear page");
  await click("btn-zoom-out"); await click("btn-zoom-in"); await click("btn-zoom-fit");
  await click("btn-next-page"); await click("btn-prev-page"); pass("zoom and page navigation");
  await click("btn-import"); await page.locator("#md-textarea").fill("# QA Fictional\n\n## 第 1 題（單選，100 分）\n\nTest question\n\n1. 第一個\n2. 第二個");
  await click("btn-apply-md"); await page.waitForFunction(()=>document.querySelector("#doc-badge")?.textContent.includes("QA Fictional")); assert.equal(await page.locator(".exam-question").count(),1);
  pass("paste/produce replaces with valid paper");
  await click("btn-import"); await click("btn-load-sample");
  assert.match(await page.locator("#md-textarea").inputValue(),/虛構試題/);
  await page.locator('#import-dialog button[value="cancel"]').last().click();
  assert.equal(await page.locator(".exam-question").count(),1); pass("sample loader and cancel preserves exam");
  await page.locator("#md-file-input").setInputFiles({name:"too-big.md",mimeType:"text/markdown",buffer:Buffer.alloc(500000,65)});
  await page.locator(".demo-exam-toast").waitFor(); assert.equal(await page.locator(".exam-question").count(),1);
  await page.locator("#md-file-input").setInputFiles({name:"binary.md",mimeType:"text/markdown",buffer:Buffer.from([0,1,255,0])});
  await page.waitForTimeout(150); assert.equal(await page.locator(".exam-question").count(),1); pass("corrupt/oversized file rejection");
  await page.locator("#md-file-input").setInputFiles({name:"fictional.md",mimeType:"text/markdown",buffer:Buffer.from("# Fictional Upload\n\n## 第 1 題（簡答，100 分）\n\nMock <script>window.injection=true</script>")});
  await page.waitForFunction(()=>document.querySelector("#doc-badge")?.textContent.includes("Fictional Upload"));
  assert.equal(await page.evaluate(()=>window.injection),undefined); pass("file upload and escaped HTML");
  await page.locator('[data-tool="pen"]').click(); await draw(); assert.equal(await inkCount(),1);
  const withInk=await exportPdf("annotated",2), withoutInk=await exportPdf("blank",3);
  pass("real PDF downloads: annotated "+withInk+"B, blank "+withoutInk+"B");
  let cancelledDownloads=0;
  const countDownload=()=>cancelledDownloads++;
  page.on("download",countDownload);
  await click("btn-export-open"); await page.locator("#export-scale").selectOption("3");
  await click("btn-export-confirm"); await page.locator("#export-progress").waitFor();
  await click("btn-export-cancel");
  await page.waitForFunction(()=>document.getElementById("demo-export-error")?.textContent.includes("取消"),{},{timeout:90000});
  assert.equal(cancelledDownloads,0); page.off("download",countDownload);
  await click("btn-export-cancel"); pass("cancel in final/only PDF render does not download");
  await page.evaluate(()=>{window.print=()=>{window.__didPrint=true;};});
  await click("btn-export-open"); await click("btn-print-vector");
  await page.waitForFunction(()=>window.__didPrint===true);
  await page.emulateMedia({media:"print"}); const vector=await page.pdf({path:path.join(out,"vector.pdf"),preferCSSPageSize:true});
  assert.equal(vector.subarray(0,4).toString(),"%PDF"); await page.emulateMedia({media:"screen"}); pass("vector print action and actual print PDF");
  await page.addInitScript(()=>{
    if (sessionStorage.getItem("qa-exam-corruption-injected")) return;
    sessionStorage.setItem("qa-exam-corruption-injected","1");
    localStorage.setItem("nutc-exam-paper:v2","PRODUCTION SENTINEL");
    sessionStorage.setItem("nutc-exam-paper-handoff:v1","PRODUCTION HANDOFF SENTINEL");
    localStorage.setItem("nutc-demo-exam-paper:v2",JSON.stringify({markdown:"# Safe\n\n## 第 1 題（簡答，1 分）\n\nTest",
      settings:{paperSize:"bad",columns:0,showAnswerGrid:"invalid"},ink:{"0":[null,{tool:"pen", points:[null]}]}}));
    localStorage.setItem("nutc-demo-exam-paper:ink:md:Safe:49","{bad");
  });
  await page.reload(); await page.locator(".exam-question").first().waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem("nutc-exam-paper:v2")),"PRODUCTION SENTINEL");
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("nutc-exam-paper-handoff:v1")),"PRODUCTION HANDOFF SENTINEL");
  assert.equal(await inkCount(),0); pass("malformed saved settings/ink and production-storage isolation");
  await page.goto(url+"?course=202&exam=502&submission=9001");
  await page.locator(".exam-question").first().waitFor(); assert.equal(await page.locator(".exam-question").count(),2); pass("direct mocked exam query");
  await page.goto(url+"?course=201&exam=501&submission=9101"); await page.locator(".demo-exam-toast").waitFor();
  assert.equal(await page.locator(".exam-question").count(),2); pass("unknown mock submission preserves previous paper");
  await page.goto(url+"?exam=999999&submission=1"); await page.locator(".demo-exam-toast").waitFor();
  assert.equal(await page.locator(".exam-question").count(),2); pass("unknown exam query preserves previous paper and ink");
  await page.goto(origin+prefix+"tronclass.html?r=%2Fcourse%2F202%2Flearning-activity#/exam/502");
  const paperLink=page.getByRole("link",{name:"手寫試卷（PDF）"}); await paperLink.waitFor({timeout:12000});
  assert.match(await paperLink.getAttribute("href"),/^\.\/exam-paper\.html\?/);
  await paperLink.click(); await page.waitForURL(/\/portal-preview\/exam-paper\.html\?/);
  await page.locator(".exam-question").first().waitFor(); pass("real TronClass deep-link handoff inside Pages subpath");
  await page.goto(origin+prefix+"tronclass.html?r=%2Fcourse%2F202%2Flearning-activity#/exam/502/result/9001");
  const exportAttempt=page.getByRole("button",{name:"匯出作答紀錄"});
  await exportAttempt.waitFor({timeout:12000}); await exportAttempt.click();
  await page.getByRole("button",{name:"手寫試卷（PDF）"}).click();
  await page.waitForURL(/\/portal-preview\/exam-paper\.html$/);
  await page.locator(".exam-question").first().waitFor(); assert.ok(await page.locator(".exam-question").count()>=2);
  pass("actual review-export handoff transfers local Markdown");
  for(const width of [320,390]) {
    await page.setViewportSize({width,height:844});
    await page.goto(url); await page.locator(".exam-question").first().waitFor();
    assert.ok(await page.locator(".demo-exam-mark").isVisible());
    for(const id of ["btn-import","btn-settings","btn-export-open","btn-undo","btn-redo","stroke-size"]) {
      const box=await page.locator("#"+id).boundingBox();
      assert.ok(box && box.x >= -1 && box.x+box.width <= width+1,`${width}: ${id} clips at ${JSON.stringify(box)}`);
    }
    await click("btn-zoom-fit");
    const paper=await page.locator(".exam-page").first().boundingBox();
    assert.ok(paper && paper.x>=-1 && paper.x+paper.width<=width+1,`${width}: paper clips ${JSON.stringify(paper)}`);
    await screenshot(width+"-sample");
    await click("btn-import"); await page.locator("#import-dialog").waitFor(); await screenshot(width+"-import");
    await page.locator('#import-dialog button[value="cancel"]').last().click();
    await settings(); await screenshot(width+"-settings"); await page.locator(".pop-close").click();
    await click("btn-export-open"); await screenshot(width+"-export"); await page.locator("#btn-export-cancel").click();
    pass("responsive "+width+"px controls and dialogs");
  }
  assert.deepEqual(external,[],"no remote or root-path requests");
  assert.deepEqual(failures,[],"no page exceptions");
  pass("external network blocked and no uncaught JS errors");
} finally {
  await writeFile(path.join(out,"report.json"),JSON.stringify({checks,external,failures},null,2));
  await browser.close(); server.close();
}
