import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, extname, sep, join } from "node:path";
import { fileURLToPath } from "node:url";
import { paletteForScheme, defaults } from "../demo/dashboard-theme.js";
const root=fileURLToPath(new URL("../demo-dist/",import.meta.url));
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".woff2":"font/woff2",".png":"image/png",".pdf":"application/pdf"};
const pages=["index.html","ais.html","tronclass.html","library.html","exam-paper.html","access-login.html","server-login.html","launch.html"];
const hubPages=["ais.html","tronclass.html","library.html"];
const prefix="/portal-demo/";
const enabled=process.env.EPORTAL_DEMO_BROWSER_TEST==="1";
const reportDir=process.env.EPORTAL_PARITY_QA_DIR;
test("integrated demo: eight real page entries at 320/390/1365, native shell and safe local theme", {skip:!enabled&&"Build then set EPORTAL_DEMO_BROWSER_TEST=1",timeout:120000}, async t=>{
 const {chromium}=await import("playwright");
 const server=createServer(async(req,res)=>{
  try {
   const p=new URL(req.url,"http://localhost").pathname;
   if(!p.startsWith(prefix))throw Error("outside demo");
   const f=resolve(root,p.slice(prefix.length)||"index.html");if(!f.startsWith(resolve(root)+sep))throw Error("outside demo");
   res.writeHead(200,{"Content-Type":mime[extname(f)]||"application/octet-stream"});res.end(await readFile(f));
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
 });
 await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r)});
 t.after(()=>new Promise(r=>server.close(r)));
 const base="http://127.0.0.1:"+server.address().port+prefix;
 const browser=await chromium.launch({headless:true,executablePath:process.env.EPORTAL_TEST_CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
 t.after(()=>browser.close());
 if(reportDir)await mkdir(reportDir,{recursive:true});
 for(const width of [320,390,1365])await t.test(width+"px all eight entries",async()=>{
  const context=await browser.newContext({viewport:{width,height:900},isMobile:width<600,deviceScaleFactor:1});
  const page=await context.newPage();const external=[],errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.request().url().startsWith(base)||/^(blob:|data:)/.test(r.request().url())?r.continue():(external.push(r.request().url()),r.abort()));
  try{
   for(const filename of pages){
    await page.goto(base+filename,{waitUntil:"domcontentloaded"});await page.waitForTimeout(180);
    await page.waitForFunction(()=>document.body.innerText.trim().length>10);
    if(hubPages.includes(filename)) {
     await page.locator("header.bar .demo-hub-badge").waitFor();
     await page.waitForFunction(()=>document.querySelector("main")?.innerText.trim().length>8);
     const state=await page.evaluate(()=>({oldRibbon:!!document.querySelector(".demo-hub-ribbon"),top:document.querySelector("header.bar").getBoundingClientRect().top,markerCount:document.querySelectorAll("header.bar .demo-hub-badge").length,primary:document.documentElement.style.getPropertyValue("--primary").trim(),bg:document.querySelector("#portalBackdrop").style.backgroundImage}));
     assert.equal(state.oldRibbon,false);assert.equal(state.markerCount,1);assert.ok(Math.abs(state.top)<2);
     assert.equal(state.primary,paletteForScheme(defaults,{} )[0],"same pure production palette");
     assert.ok(state.bg.includes("radial-gradient"),"native backdrop");
    }
    const geometry=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,demomarked:/demo|示範/i.test(document.body.innerText)}));
    assert.ok(geometry.scroll<=geometry.width+1,JSON.stringify({width,filename,geometry}));
    assert.ok(geometry.demomarked,filename+" visibly marked demo");
    if(reportDir)await page.screenshot({path:join(reportDir,filename.replace(".html","")+"-"+width+".png"),animations:"disabled"});
   }
   // Simulate a local-only manual theme change; all three hubs use one palette.
   await page.goto(base+"index.html");await page.evaluate(()=>localStorage.setItem("nutc-portal-demo-features-v1",JSON.stringify({scheme:"expressive",colorfulness:1.1,themeBrightness:1,backgroundBrightness:100,backgroundBlur:0,sourcePalette:["#e0aaba","#e8b86d","#51314a","#f07178","#1a151f"]})));
   const expected=paletteForScheme(["#e0aaba","#e8b86d","#51314a","#f07178","#1a151f"],{colorScheme:"expressive",colorfulness:1.1,brightness:1})[0];
   for(const h of hubPages){
    await page.goto(base+h);await page.locator("header.bar .demo-hub-badge").waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue("--primary").trim()),expected);
   }
   assert.deepEqual(external,[],"all actual loads stayed in static demo");assert.deepEqual(errors,[]);
  }finally{await context.close()}
 });
});
