import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, extname, sep, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAisMockHandler } from "../demo/demo-data-ais.js";

const enabled = process.env.EPORTAL_DEMO_BROWSER_TEST === "1";
const root = fileURLToPath(new URL("../", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};
const routes = [
  ["", "總覽", ".hero"], ["schedule", "課表", ".week-wrap"],
  ["grades", "成績", ".grade-summary"], ["absences", "缺曠", ".absence-summary"],
  ["announcements", "公告", ".announce-list"], ["profile", "個人", "main h1"],
  ["services", "服務", ".service-grid"], ["course/3101", "課表", ".week-list"],
];
const localFixture = createAisMockHandler();
const routeURL = (origin, route, reference = false) => reference
  ? origin + "/ais" + (route ? "/" + route : "")
  : origin + "/demo/ais.html" + (route ? "?r=" + encodeURIComponent(route) : "");

async function localServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname;
    try {
      // A reference render uses the actual public AIS shell/assets with the
      // exact same fictional API data, never a real school or user session.
      if (pathname.startsWith("/api/")) {
        let result;
        if (pathname.startsWith("/api/ais/")) result = await localFixture(req.method, url);
        else if (pathname === "/api/preferences") result = {status: 200, body: {appearance:{initialized:true,backgroundUrl:""}}};
        else if (pathname === "/api/debug/update/auto") result = {status:200,body:{state:"idle"}};
        else result = {status:404,body:{error:"Synthetic local test only"}};
        res.writeHead(result.status, {"Content-Type":"application/json"});
        res.end(JSON.stringify(result.body));
        return;
      }
      const demo = pathname.startsWith("/demo/");
      const base = resolve(root, demo ? "demo-dist" : "public");
      const relative = demo ? pathname.slice("/demo/".length)
        : (pathname === "/ais" || pathname.startsWith("/ais/")) ? "ais.html" : pathname.slice(1);
      const file = resolve(base, relative);
      if (!file.startsWith(base + sep)) throw Error("outside local fixture");
      const bytes = await readFile(file);
      res.writeHead(200, {"Content-Type":types[extname(file)] || "application/octet-stream"});
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok, bad) => {server.once("error", bad);server.listen(0,"127.0.0.1",ok);});
  return { server, origin: "http://127.0.0.1:" + server.address().port };
}

async function testPage(browser, origin, width, { height=844 }={}) {
  const context = await browser.newContext({
    viewport: {width,height}, deviceScaleFactor:1, isMobile:width<600, reducedMotion:"reduce",
  });
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const errors=[], blocked=[], popups=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("popup",popup=>{popups.push(popup.url());void popup.close();});
  await page.route("**/*", route => {
    if (route.request().url().startsWith(origin+"/")) return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  return {page, context, errors, blocked, popups};
}

async function ready(page, selector) {
  await page.locator("main h1").waitFor();
  await page.locator(selector).first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
}

async function containsViewport(page) {
  const layout = await page.evaluate(()=>{
    const d=document.documentElement, main=document.querySelector("main");
    const w=main.getBoundingClientRect();
    return {
      viewport:d.clientWidth, document:d.scrollWidth, main:main.clientWidth, scroll:main.scrollWidth,
      outside:[...main.querySelectorAll(".section,.assessment-list,.assessment-row,.week-list,.course-card,.stat,.check-row,.profile-facts,.service-grid,.leave-chips,.progress-foot,.notice")]
        .filter(e=>e.getClientRects().length && (e.getBoundingClientRect().right>w.right+1 || e.scrollWidth>e.clientWidth+2))
        .map(e=>({class:e.className,width:e.clientWidth,scroll:e.scrollWidth})),
    };
  });
  assert.ok(layout.document <= layout.viewport+1 && layout.scroll <= layout.main+1 && !layout.outside.length, JSON.stringify(layout));
  return layout;
}

async function clickNav(page, label, selector) {
  await page.locator("nav.nav").getByRole("link",{name:label,exact:true}).click();
  await ready(page,selector);
  assert.equal(await page.locator("nav.nav [aria-current=page]").textContent(),label);
  await containsViewport(page);
}

async function menu(page) {
  const button=page.getByRole("button",{name:"選單",exact:true});
  if (!(await page.locator(".menu").isVisible())) await button.click();
  return page.locator(".menu");
}

async function clickDemoExternal(page, link) {
  const old=page.url();
  await link.click();
  await page.locator(".demo-hub-toast.visible").waitFor();
  assert.equal(page.url(),old,"demo external link must remain offline");
}

async function screenshot(page,dir,name) {
  if(dir) await page.screenshot({path:join(dir,name+".png"),animations:"disabled"});
}

function safeErrors(state) {
  assert.deepEqual(state.errors,[],"no browser page errors");
  assert.deepEqual(state.popups,[],"demo must not open an external popup");
  assert.deepEqual(state.blocked,[],"no attempted network requests outside local fixtures");
}

// Alter the in-browser offline fixture response only. This uses the same
// mounted renderer and route that users use, not a replacement page.
async function injectFixtureStress(page) {
  await page.addInitScript(()=>{
    const native=window.fetch;
    let installed=native;
    window.__aisStress="normal";
    const long="SyntheticUnbrokenLongText".repeat(15);
    const patch=(data,path,mode)=>{
      if(mode==="empty"){
        if(path==="/api/ais/overview"){
          return {...data,profile:null,schedule:null,grades:{semesters:[]},progress:null,absences:{summary:{},items:[]},announcements:{items:[],total:0}};
        }
        if(path==="/api/ais/announcements") return {items:[],pages:1,total:0};
        if(path.startsWith("/api/ais/course/")) return {...data,outline:null,objective:null,books:[],reference:null,assessment:{items:[]},weeks:[]};
      }
      if(mode==="malformed" && path==="/api/ais/overview") return {...data,grades:{semesters:17}};
      if(mode==="weekend" && path==="/api/ais/overview"){
        const course=data.schedule.periods.flatMap(p=>p.days).find(c=>c);
        data.schedule.periods[0].days[5]={...course};
        data.schedule.periods[0].days[6]={...course};
      }
      if(mode==="hostile-rich" && /^\/api\/ais\/announcements\/\d+$/.test(path)){
        data.bodyHtml='<p>Malicious synthetic rich text</p><script>window.__aisTestExecuted=true</script><img src="https://example.invalid/not-loaded.png" onerror="window.__aisTestExecuted=true">';
      }
      if(mode==="long"){
        if(path==="/api/ais/overview"){
          data.profile={...data.profile,name:long,studentId:long,division:long,className:long,englishName:long,registeredAddress:long};
          data.schedule.courses.forEach(c=>{c.name+=long;c.teacher=long;c.timeRoom=long;});
          data.schedule.periods.forEach(p=>p.days.forEach(c=>{if(c){c.name+=long;c.teacher=long;c.room=long;}}));
          data.progress.courses.forEach(c=>{c.name=long;c.note=long;});
          data.progress.earned.departmentThreshold=long;
          data.absences.items.forEach(c=>{c.course=long;c.status=long;});
          data.grades.semesters.forEach(s=>s.rows.forEach(c=>{c.course=long;c.gradeInfo.label=long;}));
        }
        if(path.startsWith("/api/ais/course/")){
          data.name=long;data.outline=long;data.objective=long;data.assessment={items:[{label:long,weight:"100%"}],midtermWarning:long};
          data.weeks=Array.from({length:18},(_,i)=>({week:"第 "+(i+1)+" 週",topic:long,note:long}));
          data.books=[{title:long,author:long,publisher:long}];
        }
        if(path==="/api/ais/announcements") data.items.forEach(a=>{a.title=long;a.unit=long;a.type=long;});
        if(path.startsWith("/api/ais/announcements/")){
          data.title=long;data.unit=long;data.bodyHtml="<p>"+long+"</p><table><tr><td>"+long+"</td><td>"+long+"</td></tr></table><pre>"+long+"</pre>";
        }
      }
      return data;
    };
    Object.defineProperty(window,"fetch",{
      configurable:true,get(){return installed;},
      set(handler){
        // Inject at the offline fixture boundary only. Later AIS demo
        // compatibility wrappers can validate the mutated response.
        if(installed!==native){installed=handler;return;}
        installed=async(input,init)=>{
          const path=new URL(typeof input==="string"?input:input.url,location.href).pathname;
          if(window.__aisStress==="error" && path==="/api/ais/overview") return new Response(JSON.stringify({error:"Synthetic outage"}),{status:500,headers:{"Content-Type":"application/json"}});
          const response=await handler(input,init);
          if(!path.startsWith("/api/ais/") || window.__aisStress==="normal" || !response.ok)return response;
          const data=await response.json();
          return new Response(JSON.stringify(patch(data,path,window.__aisStress)),{status:response.status,headers:{"Content-Type":"application/json"}});
        };
      },
    });
  });
}

test("AIS demo route visual/interaction and destructive synthetic regression",{
  skip:!enabled&&"Build demo then set EPORTAL_DEMO_BROWSER_TEST=1",
  timeout:240_000,
}, async t=>{
  const {chromium}=await import("playwright");
  const {server,origin}=await localServer();
  const executablePath=process.env.EPORTAL_TEST_CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined);
  let browser;
  const dir=process.env.EPORTAL_DEMO_AIS_QA_DIR;
  if(dir)await mkdir(dir,{recursive:true});
  try{
    browser=await chromium.launch({headless:true,executablePath});
    for(const width of [320,390,1365]){
      await t.test(width+"px all eight actual demo routes and reference component parity",async()=>{
        const demo=await testPage(browser,origin,width);
        const ref=await testPage(browser,origin,width);
        try{
          for(const [route,nav,selector] of routes){
            await Promise.all([demo.page.goto(routeURL(origin,route)),ref.page.goto(routeURL(origin,route,true))]);
            await Promise.all([ready(demo.page,selector),ready(ref.page,selector)]);
            if(route==="profile"){
              await Promise.all([demo.page.getByRole("button",{name:"顯示個人資料",exact:true}).click(),ref.page.getByRole("button",{name:"顯示個人資料",exact:true}).click()]);
              await Promise.all([ready(demo.page,".profile-card"),ready(ref.page,".profile-card")]);
            }
            assert.equal(await demo.page.locator("nav.nav [aria-current=page]").textContent(),nav);
            // Same renderer and fixture should give the same visible labels,
            // headings and controls. Browser differences are intentional only
            // for the DEMO marker and safe external-link handling.
            const structure=p=>p.evaluate(()=>({
              heading:document.querySelector("main h1")?.textContent,
              sections:[...document.querySelectorAll("main .section-head h2")].map(e=>e.textContent),
              buttons:[...document.querySelectorAll("main button")].map(e=>(e.getAttribute("aria-label")||e.textContent).trim()),
              nav:[...document.querySelectorAll(".nav a")].map(e=>e.textContent),
              icons:[...document.querySelectorAll("main svg")].map(e=>e.outerHTML),
            }));
            assert.deepEqual(await structure(demo.page),await structure(ref.page),route+" structural parity");
            await containsViewport(demo.page);
            if(route==="schedule"){
              const scroll=demo.page.locator(".week-scroll");
              const fit=await scroll.evaluate(e=>e.scrollWidth<=e.clientWidth+1);
              assert.ok(fit,"normal five-day timetable must not hide Friday at "+width);
            }
            await screenshot(demo.page,dir,"demo-"+width+"-"+(route||"home").replace("/","-"));
            if(width!==320) await screenshot(ref.page,dir,"reference-"+width+"-"+(route||"home").replace("/","-"));
          }
          safeErrors(demo);
          assert.deepEqual(ref.errors,[]);
        }finally{await demo.context.close();await ref.context.close();}
      });
    }

    await t.test("normal mobile UI flows, privacy, grades, schedule, notices, safe links",async()=>{
      const state=await testPage(browser,origin,390);
      const {page}=state;
      try{
        await page.goto(routeURL(origin,""));await ready(page,".hero-private");
        assert.match(await page.locator(".hero-private").textContent(),/已隱藏/);
        await page.locator(".hero-privacy").click();await ready(page,".hero .meta-row");
        assert.match(await page.locator(".hero h1").textContent(),/示範/);
        await clickNav(page,"個人",".profile-card");
        await page.reload();await ready(page,".profile-card");
        const other=await page.context().newPage();
        await other.route("**/*",r=>r.request().url().startsWith(origin+"/")?r.continue():r.abort());
        await other.goto(routeURL(origin,"profile"));await ready(other,".profile-card");
        await (await menu(page)).getByRole("menuitem",{name:"隱藏個人資訊",exact:true}).click();
        await ready(page,".hero");await page.getByRole("button",{name:"顯示個人資料",exact:true}).waitFor();
        assert.equal(await page.locator(".user-btn").getAttribute("aria-expanded"),"false");
        await other.getByRole("button",{name:"顯示個人資料",exact:true}).waitFor();
        assert.equal(await page.locator(".profile-facts").count(),0);
        await other.close();
        await menu(page);await page.keyboard.press("Escape");
        assert.equal(await page.locator(".user-btn").getAttribute("aria-expanded"),"false");
        await clickNav(page,"課表",".week-wrap");
        const courses=await page.locator("button.course-block").count();
        assert.ok(courses>=10);
        const details=new Set();
        for(let i=0;i<courses;i++){
          const course=page.locator("button.course-block").nth(i);
          await course.click();await page.locator(".modal .dialog").waitFor();
          assert.equal(await page.locator("main").evaluate(e=>e.inert),true);
          const href=await page.locator(".dialog").getByRole("link",{name:"課程詳情",exact:true}).getAttribute("href");
          details.add(href);
          if(i%2===0)await page.keyboard.press("Escape");
          else await page.locator(".dialog-close").click();
          await page.locator(".modal").waitFor({state:"detached"});
          assert.equal(await page.locator("main").evaluate(e=>e.inert),false);
        }
        assert.ok(details.size>=10,"all example courses have local detail destinations");
        for(const href of details){
          await page.goto(new URL(href,page.url()).href);await ready(page,".course-facts");
          await containsViewport(page);
          assert.ok(await page.locator(".week-no").count()>0);
        }
        await clickNav(page,"課表",".week-wrap");
        await page.locator("button.course-block").first().click();
        await page.locator(".dialog").getByRole("link",{name:"課程詳情",exact:true}).click();
        await ready(page,".week-list");
        assert.match(page.url(),/course/);
        await page.locator("a.back").click();await ready(page,".week-wrap");
        await page.goBack();await ready(page,".week-list");
        await page.goForward();await ready(page,".week-wrap");

        await clickNav(page,"成績",".grade-summary");
        const semesters=page.locator(".seg button");
        assert.equal(await semesters.count(),3);
        for(let i=0;i<15;i++){
          const index=i%3;
          await semesters.nth(index).click();
          assert.equal(await page.locator(".seg button[aria-pressed=true]").count(),1);
          assert.equal(await semesters.nth(index).getAttribute("aria-pressed"),"true");
          assert.equal(await page.locator(".grade-row").count(),[7,6,4][index]);
        }
        const years=page.locator(".check-year");
        for(let i=0;i<await years.count();i++){
          const summary=years.nth(i).locator("summary");
          const initial=await years.nth(i).evaluate(e=>e.open);
          await summary.click();assert.equal(await years.nth(i).evaluate(e=>e.open),!initial);
          await summary.click();assert.equal(await years.nth(i).evaluate(e=>e.open),initial);
        }
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await ready(page,".grade-summary");await containsViewport(page);
        await clickNav(page,"缺曠",".absence-summary");
        assert.equal(await page.locator(".absence-summary .stat").count(),4);

        await clickNav(page,"公告",".announce-list");
        const prev=page.getByRole("button",{name:"上一頁",exact:true}),next=page.getByRole("button",{name:"下一頁",exact:true});
        assert.ok(await prev.isDisabled());
        await next.click();await page.waitForFunction(()=>document.querySelector(".pager .meta")?.textContent.trim()==="2 / 2");
        assert.ok(await next.isDisabled());assert.equal(await page.locator(".announce-list .row").count(),4);
        await prev.click();await page.waitForFunction(()=>document.querySelector(".pager .meta")?.textContent.trim()==="1 / 2");
        assert.equal(await page.locator(".announce-list .row").count(),6);
        await page.locator(".announce-list .row").first().click();await page.locator(".dialog .prose").waitFor();
        await screenshot(page,dir,"demo-390-announcement-modal");
        await clickDemoExternal(page,page.locator(".dialog a.row").first());
        await page.keyboard.press("Escape");
        await page.locator(".modal").waitFor({state:"detached"});
        for(let i=0;i<6;i++){
          await page.locator(".announce-list .row").nth(i).click();await page.locator(".dialog .prose").waitFor();
          await page.locator(".dialog-close").click();
        }
        await clickNav(page,"服務",".service-grid");
        const service=page.locator(".service-grid .service");
        assert.equal(await service.count(),12);
        for(let i=0;i<12;i++)await clickDemoExternal(page,service.nth(i));
        await (await menu(page)).getByRole("menuitem",{name:"在 AIS 開啟",exact:true}).click();
        assert.equal(page.context().pages().length,1);

        // A slow course detail fetch must not overwrite the final route's
        // document title after a fast second navigation.
        await clickNav(page,"課表",".week-wrap");
        await page.locator(".course-block").first().click();
        await page.evaluate(()=>{
          document.querySelector(".dialog a.btn").click();
          [...document.querySelectorAll("nav.nav a")].find(a=>a.textContent==="服務").click();
        });
        await ready(page,".service-grid");
        await page.waitForTimeout(120);
        assert.match(await page.title(),/^服務/);
        await page.goto(routeURL(origin,"course/999999"));await ready(page,".notice");
        assert.match(await page.locator("main").textContent(),/找不到示範課程詳情/);
        // Rapidly exercise actual route events (not artificial DOM state).
        await page.evaluate(()=>{
          const nav=[...document.querySelectorAll("nav.nav a")];
          for(let i=0;i<70;i++)nav[i%nav.length].click();
          nav[0].click();
        });
        await ready(page,".hero-private");
        assert.equal(await page.locator("nav.nav [aria-current=page]").textContent(),"總覽");
        assert.match(await page.title(),/總覽/);
        safeErrors(state);
      }finally{await state.context.close();}
    });

    await t.test("320px hostile-length, empty, malformed and outage fixture recovery",async()=>{
      const state=await testPage(browser,origin,320);
      const {page}=state;
      try{
        await injectFixtureStress(page);
        await page.goto(routeURL(origin,""));await ready(page,".hero");
        await page.evaluate(()=>window.__aisStress="long");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await ready(page,".hero");
        for(const [route,nav,selector] of routes){
          if(route==="course/3101"){
            // Navigate through actual client links so the stress fetch shim
            // stays installed and the long fixture is still active.
            await clickNav(page,"課表",".week-wrap");
            await page.locator(".course-block").first().click();
            await page.locator(".dialog").getByRole("link",{name:"課程詳情",exact:true}).click();
            await ready(page,".week-list");
          }else{
            await clickNav(page,nav,selector);
            if(route==="profile"&&await page.getByRole("button",{name:"顯示個人資料",exact:true}).isVisible()){
              await page.getByRole("button",{name:"顯示個人資料",exact:true}).click();await ready(page,".profile-card");
            }
          }
          await containsViewport(page);
          await screenshot(page,dir,"stress-320-"+(route||"home").replace("/","-"));
          if(route==="announcements"){
            await page.locator(".announce-list .row").first().click();await page.locator(".dialog .prose").waitFor();
            const dialog=await page.locator(".dialog").evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
            assert.ok(dialog.scroll<=dialog.width+1,JSON.stringify(dialog));
            await page.keyboard.press("Escape");
          }
        }

        // For valid schedules with weekend courses, retain scoped horizontal
        // scroll and access to the last day while keeping the page itself fit.
        await clickNav(page,"課表",".week-wrap");
        await page.evaluate(()=>window.__aisStress="weekend");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await page.locator(".week-hint").waitFor();
        await containsViewport(page);
        assert.equal(await page.locator(".week-head").count(),8);
        const scroll=page.locator(".week-scroll");
        assert.ok(await scroll.evaluate(e=>e.scrollWidth>e.clientWidth));
        await scroll.evaluate(e=>e.scrollLeft=e.scrollWidth);
        assert.ok(await scroll.evaluate(e=>e.scrollLeft>0));
        await page.locator(".course-block").last().click();await page.locator(".dialog").waitFor();
        await page.keyboard.press("Escape");
        await clickNav(page,"公告",".announce-list");
        await page.evaluate(()=>window.__aisStress="hostile-rich");
        await page.locator(".announce-list .row").first().click();
        await page.locator(".dialog .prose img").waitFor({state:"attached"});
        assert.equal(await page.locator(".dialog .prose script").count(),0);
        assert.equal(await page.locator(".dialog .prose img").getAttribute("onerror"),null);
        assert.equal(await page.evaluate(()=>window.__aisTestExecuted),undefined);
        await page.waitForTimeout(60);
        assert.equal(await page.locator(".dialog .prose img").evaluate(e=>e.naturalWidth),0);
        assert.deepEqual(state.blocked,[],"AIS CSP blocked off-origin resource before any network request");
        await page.keyboard.press("Escape");
        // Refresh the overview after switching away from the announcement route.
        await clickNav(page,"總覽",".hero");

        await page.evaluate(()=>window.__aisStress="empty");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await clickNav(page,"課表",".notice");
        assert.match(await page.locator("main").textContent(),/暫時無法讀取/);
        await clickNav(page,"成績",".empty");assert.match(await page.locator("main").textContent(),/這學期還沒有成績/);
        await clickNav(page,"缺曠",".absence-summary");assert.match(await page.locator("main").textContent(),/沒有缺曠紀錄/);
        await clickNav(page,"個人",".notice");assert.match(await page.locator("main").textContent(),/暫時無法讀取/);
        await clickNav(page,"公告",".section");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await page.locator("main .empty").filter({hasText:"這一頁沒有公告"}).waitFor();
        await clickNav(page,"總覽",".hero");

        await clickNav(page,"成績",".grade-summary");
        await page.evaluate(()=>window.__aisStress="malformed");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await page.locator("main .error").waitFor();
        assert.match(await page.locator("main .error").textContent(),/示範資料格式有誤/);
        assert.match(await page.locator("main .error").textContent(),/這頁沒有載入/);
        await page.evaluate(()=>window.__aisStress="normal");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await ready(page,".grade-summary");
        await page.evaluate(()=>window.__aisStress="error");
        await (await menu(page)).getByRole("menuitem",{name:"重新整理資料",exact:true}).click();
        await page.locator("main .error").waitFor();
        await page.evaluate(()=>window.__aisStress="normal");
        await page.locator("main .error").getByRole("button",{name:"重試",exact:true}).click();
        await ready(page,".grade-summary");await containsViewport(page);
        safeErrors(state);
      }finally{await state.context.close();}
    });
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
