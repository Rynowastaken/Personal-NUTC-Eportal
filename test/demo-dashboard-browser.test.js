import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {resolve,join,sep,extname} from "node:path";
import {fileURLToPath} from "node:url";
const enabled=process.env.EPORTAL_DEMO_BROWSER_TEST==="1";
const dist=fileURLToPath(new URL("../demo-dist/",import.meta.url));
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".woff2":"font/woff2",".svg":"image/svg+xml"};
test("dashboard production-style dialogs survive destructive local-only browser flows", {skip:!enabled&&"Build demo then set EPORTAL_DEMO_BROWSER_TEST=1",timeout:120000},async t=>{
 const {chromium}=await import("playwright");
 const root=resolve(dist), requests=[];
 const server=createServer(async(req,res)=>{
   const path=new URL(req.url,"http://localhost").pathname;
   requests.push(path);
   try{const f=resolve(root,"."+(path==="/"?"/index.html":path));if(!f.startsWith(root+sep))throw Error("outside demo");res.writeHead(200,{"Content-Type":mime[extname(f)]||"application/octet-stream"});res.end(await readFile(f));}
   catch{res.writeHead(404).end();}
 });
 await new Promise((r,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",r)});
 t.after(()=>new Promise(r=>server.close(r)));
 const origin="http://127.0.0.1:"+server.address().port;
 const executablePath=process.env.EPORTAL_TEST_CHROMIUM||(existsSync("/usr/lib/chromium/chromium")?"/usr/lib/chromium/chromium":existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:["--no-sandbox","--disable-background-networking"]});t.after(()=>browser.close());
 const qa=process.env.EPORTAL_DEMO_QA_DIR;if(qa)await mkdir(qa,{recursive:true});
 const featureKey="nutc-portal-demo-features-v1",dashKey="nutc-portal-demo-v1";
 const widths=process.env.EPORTAL_DEMO_QA_WIDTHS?.split(",").map(Number)||[2621,1365,390,320];
 for(const w of widths){
  await t.test(w+"px dashboard",async()=>{
   const context=await browser.newContext({viewport:{width:w,height:w>=1100?900:844},deviceScaleFactor:1,timezoneId:"Asia/Taipei",locale:"zh-TW",reducedMotion:"reduce"});
   try{
    const errors=[],external=[];
    await context.route("**/*",route=>{const u=route.request().url();if(u.startsWith(origin+"/"))return route.continue();external.push(u);
      if(u.startsWith("https://v1.hitokoto.cn/"))return route.fulfill({contentType:"application/json",body:JSON.stringify({hitokoto:"合成測試語錄",from:"範例",from_who:"示範作者"})});
      return route.abort();
    });
    const p=await context.newPage();p.on("pageerror",error=>errors.push(error.message));
    const $=s=>p.locator(s);
    const click=s=>$(s).click();
    const wait=async(fn,arg)=>p.waitForFunction(fn,arg,{timeout:5000});
    const state=key=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||"null"),key);
    const snap=async name=>{if(qa)await p.screenshot({path:join(qa,name+"-"+w+".png"),animations:"disabled"});};
    const viewportOkay=async(desc)=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),desc+" overflow");
    const dialogOkay=async(id)=>assert.ok(await $(id).evaluate(el=>{const b=el.getBoundingClientRect();return b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1}),id+" dialog overflow");
    const settings=async()=>{await click("#settingsButton");await wait(()=>document.getElementById("settingsDialog").open);await dialogOkay("#settingsDialog")};
    const closeSettings=async()=>{await click("#demoThemeClose");await wait(()=>!document.getElementById("settingsDialog").open)};
    const showCard=async id=>{if(!await $(id).evaluate(el=>el.open))await click(id+" summary");};
    const input=async(id,v)=>$(id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}));},String(v));
    const choice=async(name,v)=>{const trigger='button[aria-controls="'+name+'-options"]';await click(trigger);await click("#"+name+"-options [data-value="+v+"]")};
    await p.goto(origin+"/",{waitUntil:"networkidle"});await p.evaluate(()=>document.fonts.ready);
    await viewportOkay("initial");assert.equal(await $("#demoPrimaryModules .dashboard-module-card").count(),6);await snap("dashboard");
    // The exact production compact door metrics (ePortal live DOM: 171.33 × 62.26
    // at desktop, 38px icon, 16.8px/500/21px title, 11.2×12.8 padding).
    const doorMetrics=async()=>p.evaluate(()=>[...document.querySelectorAll("#demoPrimaryModules .dashboard-module-card,#demoMoreModules .dashboard-module-card")].map(card=>{const cs=getComputedStyle(card),icon=card.querySelector(".dashboard-module-icon"),label=card.querySelector(".dashboard-module-title"),description=card.querySelector(".dashboard-module-description"),title=getComputedStyle(label),rect=card.getBoundingClientRect();return {height:rect.height,width:rect.width,align:cs.alignItems,gap:cs.gap,padding:cs.padding,radius:cs.borderRadius,iconWidth:icon.getBoundingClientRect().width,iconHeight:icon.getBoundingClientRect().height,iconRadius:getComputedStyle(icon).borderRadius,font:title.fontSize,weight:title.fontWeight,lineHeight:title.lineHeight,wrap:title.whiteSpace,descriptionDisplay:description?getComputedStyle(description).display:"none",descriptionWidth:description?description.getBoundingClientRect().width:0,center:Math.abs((label.getBoundingClientRect().top+label.getBoundingClientRect().height/2)-(rect.top+rect.height/2))}}));
    const assertCompact=async(expanded=false)=>{const doors=await doorMetrics();for(const d of doors){assert.equal(d.descriptionDisplay,"none",JSON.stringify(d));assert.equal(d.descriptionWidth,0);assert.equal(d.align,"center");assert.equal(d.gap,"12px");assert.equal(d.radius,"6px");assert.equal(d.iconWidth,38);assert.equal(d.iconHeight,38);assert.equal(d.iconRadius,"8px");assert.equal(d.font,"16.8px");assert.equal(d.weight,"500");assert.equal(d.lineHeight,"21px");assert.equal(d.wrap,"nowrap");assert.ok(Math.abs(d.height-62.4)<1,JSON.stringify(d));assert.ok(d.center<1,JSON.stringify(d));if(!expanded)assert.equal(d.padding,"11.2px 12.8px");}if(!expanded&&w>=1100)for(const d of doors)assert.ok(Math.abs(d.width-171.33)<1,JSON.stringify(d));};
    await assertCompact();
    const firstDoor=$("#demoPrimaryModules .dashboard-module-card").first(),beforeHover=await firstDoor.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,border:getComputedStyle(e).borderColor}));
    await firstDoor.hover();await wait(before=>{const s=getComputedStyle(document.querySelector("#demoPrimaryModules .dashboard-module-card"));return s.backgroundColor!==before.bg||s.borderColor!==before.border},beforeHover);await assertCompact();
    await p.mouse.move(0,0);
    assert.equal(await $("#shortcutGrid .dashboard-module-description").first().evaluate(e=>getComputedStyle(e).display),"none");
    // Destructive module pinning: remove down to one, attempt to remove last, restore all.
    await click("#toggleDemoModules");assert.equal(await $("#demoPrimaryModules .dashboard-module-card,#demoMoreModules .dashboard-module-card").count(),16);await assertCompact(true);await snap("all-modules");
    for(let i=0;i<5;i++)await $("#demoPrimaryModules .module-pin-btn").first().click();
    assert.equal(await $("#demoPrimaryModules .dashboard-module-card").count(),1);
    assert.equal(await $("#demoPrimaryModules .module-pin-btn").first().isDisabled(),true);
    await $("#demoMoreModules .module-pin-btn").first().click();
    assert.equal(await $("#demoPrimaryModules .dashboard-module-card").count(),2);await click("#toggleDemoModules");await viewportOkay("two modules");
    // Reload corrupted pin preference: ignore prototype names and restore default.
    await p.evaluate(key=>{const s=JSON.parse(localStorage.getItem(key)||"{}");s.pinnedServices=["__proto__","constructor","toString"];localStorage.setItem(key,JSON.stringify(s));},dashKey);
    await p.reload({waitUntil:"networkidle"});assert.equal(await $("#demoPrimaryModules .dashboard-module-card").count(),6);await assertCompact();
    // Shortcut security and all-unpinned empty state.
    await click("#manageShortcuts");await dialogOkay("#shortcutDialog");await snap("shortcut");
    await $("#shortcutName").fill("X".repeat(60));await $("#shortcutUrl").fill("javascript:alert(1)");await click("#shortcutSubmit");assert.match(await $("#shortcutError").innerText(),/有效/);
    await $("#shortcutUrl").fill("https://example.com/"+"a".repeat(500));await $("#shortcutPinned").uncheck();await click("#shortcutSubmit");
    assert.equal(await $("#shortcutManagerList .custom-link-item").count(),2);assert.equal(await $("#shortcutGrid a").count(),1);
    const longRow=$("#shortcutManagerList .custom-link-item").filter({hasText:"X".repeat(60)});
    await longRow.getByRole("button",{name:/編輯/}).click();await $("#shortcutName").fill("Updated fixture");await $("#shortcutPinned").check();await click("#shortcutSubmit");assert.equal(await $("#shortcutGrid a").count(),2);
    await $("#shortcutManagerList .custom-link-item").filter({hasText:"Updated fixture"}).getByRole("button",{name:/移除/}).click();
    await $("#shortcutManagerList .custom-link-item").first().getByRole("button",{name:/取消釘選/}).click();
    assert.equal(await $("#shortcutGrid a").count(),0);assert.ok(await $("#shortcutGrid .shortcut-empty").isVisible());
    await $("#shortcutManagerList .custom-link-item").first().getByRole("button",{name:/釘選/}).click();
    await click("#shortcutClose");
    // Generate a real local PNG, no user images. MIME-spoofed bytes must fail.
    const encoded=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=640;c.height=360;const ctx=c.getContext("2d");ctx.fillStyle="#2756b8";ctx.fillRect(0,0,640,360);ctx.fillStyle="#f0d0a0";ctx.fillRect(0,0,180,360);return c.toDataURL("image/png").split(",")[1]});
    const valid={name:"synthetic.png",mimeType:"image/png",buffer:Buffer.from(encoded,"base64")},invalid={name:"broken.png",mimeType:"image/png",buffer:Buffer.from("not an actual PNG")};
    // Local profile staging, invalid/avatar image, cancel and saved long name.
    await click("#demoAccountButton");await dialogOkay("#demoAccountDialog");await snap("account");
    await $("#demoAvatarFile").setInputFiles(invalid);await wait(()=>/格式|無法/.test(document.getElementById("demoAccountStatus").textContent));
    await $("#demoAvatarFile").setInputFiles(valid);await wait(()=>!document.getElementById("demoAvatarPreview").hidden&&document.getElementById("demoAvatarPreview").naturalWidth>0);await snap("avatar-preview");
    await click("#demoAccountCancel");assert.equal(await $("#demoAvatarImage").isHidden(),true);
    await click("#demoAccountButton");await $("#demoUsernameInput").fill("Long Fictional User Name ".repeat(2).slice(0,40));await $("#demoAvatarFile").setInputFiles(valid);await wait(()=>!document.getElementById("demoAccountSave").disabled);await click("#demoAccountSave");
    assert.ok(await $("#demoAvatarImage").isVisible());await viewportOkay("long account name");
    await click("#demoAccountButton");await click("#demoRemoveAvatar");await click("#demoAccountCancel");assert.ok(await $("#demoAvatarImage").isVisible());
    await click("#demoAccountButton");await click("#demoRemoveAvatar");await $("#demoUsernameInput").fill("Demo User");await click("#demoAccountSave");assert.equal(await $("#demoAvatarImage").isHidden(),true);
    // Production settings stage and apply. Cancel returns palette and brightness.
    const initial=await p.evaluate(()=>document.documentElement.style.getPropertyValue("--primary"));
    await settings();await snap("settings");
    await click('[data-scheme="monochrome"]');assert.notEqual(await p.evaluate(()=>document.documentElement.style.getPropertyValue("--primary")),initial);
    await showCard("#demoCardBackground");await input("#brightness",200);await input("#backgroundBlur",100);await closeSettings();
    assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyValue("--brightness")),"1");
    assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyValue("--primary")),initial);
    await settings();await showCard("#demoCardBackground");await input("#brightness",0);await input("#backgroundBlur",100);await click("#demoThemeApply");
    assert.equal((await state(dashKey)).brightness,0);await p.reload({waitUntil:"networkidle"});assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyValue("--brightness")),"0");
    await settings();await click("#resetAppearance");await click("#demoThemeApply");assert.equal((await state(dashKey)).brightness,100);
    // Actual production background chooser, file validation, cancel, apply and clear.
    await settings();await showCard("#demoCardBackground");await click("#demoBackgroundChoose");await dialogOkay("#demoBackgroundDialog");await snap("background-chooser");
    await $("#demoBackgroundFile").setInputFiles(invalid);await wait(()=>/格式|無法/.test(document.getElementById("demoBackgroundStatus").textContent));
    await $("#demoBackgroundFile").setInputFiles(valid);await wait(()=>!document.getElementById("demoBackgroundApply").disabled&&document.getElementById("demoBackgroundPreviewImage").naturalWidth>0);await snap("background-preview");
    await click("#demoBackgroundCancel");assert.equal(await p.evaluate(()=>document.body.dataset.customBackground||""),"");
    await click("#demoBackgroundChoose");await $("#demoBackgroundFile").setInputFiles(valid);await wait(()=>!document.getElementById("demoBackgroundApply").disabled);await click("#demoBackgroundApply");assert.equal(await p.evaluate(()=>document.body.dataset.customBackground),"true");
    assert.equal((await state(featureKey)).sourcePalette.length,5);await closeSettings();await snap("wallpaper");
    assert.equal(await p.evaluate(()=>document.body.dataset.customBackground),"true");
    await settings();await showCard("#demoCardBackground");await click("#demoRemoveBackground");await closeSettings();assert.equal(await p.evaluate(()=>document.body.dataset.customBackground||""),"");
    // Real listbox controls and commit/cancel program. Mock Hitokoto request only.
    await settings();await showCard("#demoCardFeatures");await choice("demoAcademicProgram","weekend");await closeSettings();assert.equal(await $("#scheduleTable").evaluate(el=>el.style.getPropertyValue("--day-count")),"5");
    await settings();await showCard("#demoCardFeatures");await choice("demoAcademicProgram","weekend");await $("#demoHitokotoEnabled").check();await click("#demoThemeApply");
    assert.equal(await $("#scheduleTable").evaluate(el=>el.style.getPropertyValue("--day-count")),"2");await wait(()=>document.getElementById("demoWelcomeSubtitle").textContent.includes("合成測試語錄"));
    await click('[data-demo-absence="absent"]');assert.ok(await $("#demoAbsenceEvents .absence-empty").isVisible());
    await click('[data-demo-absence="all"]');await viewportOkay("program/attendance");
    await settings();await showCard("#demoCardFeatures");await choice("demoAcademicProgram","day");await $("#demoHitokotoEnabled").uncheck();await click("#demoThemeApply");
    // Maintenance and menu are strictly simulated, even under rapid repeated click.
    await settings();await showCard("#demoCardSystem");await snap("system-settings");await click("#demoUpdateServer");assert.equal(await $("#demoRestartServer").isDisabled(),true);await wait(()=>!document.getElementById("demoUpdateServer").disabled);assert.match(await $("#demoUpdateStatus").innerText(),/模擬更新完成/);await closeSettings();
    await click("#demoServerButton");assert.equal(await $("#demoServerButton").getAttribute("aria-expanded"),"true");await snap("server-menu");await p.keyboard.press("Escape");assert.equal(await $("#demoServerButton").getAttribute("aria-expanded"),"false");
    await click("#demoServerButton");await click("#demoServerLogout");await click("#demoServerLogoutConfirm");assert.equal(await $("#demoServerButton").getAttribute("data-demo-session"),"signed-out");
    assert.deepEqual(errors,[]);assert.ok(external.every(u=>u.startsWith("https://v1.hitokoto.cn/")),external.join(", "));
    await viewportOkay("final");
   }finally{await context.close()}
  });
 }
 assert.ok(requests.every(path=>path==="/"||path==="/index.html"||path.startsWith("/assets/")),requests.join(", "));
});
