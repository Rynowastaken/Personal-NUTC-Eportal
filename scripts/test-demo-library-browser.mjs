// Exercise the actual Vite-built public demo, and compare against the exact
// production Library page rendered from local source with identical fixtures.
// No production server, account, SSO, external downloads, or user data is used.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createLibraryMockHandler } from '../demo/demo-data-library.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixedTime = new Date('2027-01-13T03:00:00Z');
const handler = createLibraryMockHandler({ now: () => +fixedTime, persist: false });
const out = process.env.DEMO_LIBRARY_SCREENSHOTS || await fs.mkdtemp(path.join(os.tmpdir(), 'demo-library-parity-'));
await fs.mkdir(out, { recursive: true });
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.webp':'image/webp'};
const unexpectedNetwork = [], pageErrors = [], checks = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const json = (status, body) => { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(body)); };
  try {
    if (url.pathname.startsWith('/api/library/')) {
      const chunks=[]; for await (const chunk of req) chunks.push(chunk);
      let body=null; try { body=JSON.parse(Buffer.concat(chunks)); } catch {}
      const result=await handler(req.method,url,body); return json(result.status,result.body);
    }
    if(url.pathname==='/api/preferences') return json(200,{appearance:{initialized:true,backgroundUrl:''}});
    if(url.pathname.startsWith('/api/')) return json(404,{error:'Offline test fixture only'});
    let base=path.join(root,'public'), rel=url.pathname.slice(1);
    if (url.pathname.startsWith('/demo/')) { base=path.join(root,'demo-dist'); rel=url.pathname.slice(6); }
    else if (/^\/library(?:\/|$)/.test(url.pathname)) rel='library.html';
    const file=path.resolve(base,rel);
    if(!file.startsWith(base+path.sep)) return json(403,{error:'Invalid fixture path'});
    const data=await fs.readFile(file); res.writeHead(200,{'content-type':mime[path.extname(file)] || 'application/octet-stream'});res.end(data);
  } catch { return json(404,{error:'Local fixture file not found'}); }
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/lib/chromium/chromium', headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function context(width) {
  const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:false});
  await ctx.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/') || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    unexpectedNetwork.push(url); return route.abort();
  });
  const page=await ctx.newPage(); page.on('pageerror',error=>pageErrors.push(error.message));
  await page.clock.setFixedTime(fixedTime);
  return {ctx,page};
}
const routeTitles={'':'圖書館','catalog':'館藏查詢','favorites':'我的清單','loans':'借閱與預約','rooms':'空間預約','resources':'電子資源與工具'};
const demoUrl=(route='',query='')=>`${origin}/demo/library.html${route?'?r='+route+(query?'&'+query:''):query?'?'+query:''}`;
async function ready(page,route) {
  await page.waitForFunction(title=>document.querySelector('main h1')?.textContent.trim()===title,routeTitles[route]);
  if(route==='catalog') await page.locator('#catalogTotalCount').waitFor();
  if(route==='favorites') await page.locator('#favoritesResultsHost .book-row, #favoritesResultsHost .book-card, .favorites-empty-title').first().waitFor();
  if(route==='loans') await page.getByText('借閱中',{exact:false}).first().waitFor();
  if(route==='rooms') await page.locator('.room-day').first().waitFor();
  if(route==='resources') await page.locator('.db-card').first().waitFor();
  await page.waitForTimeout(110); await page.evaluate(()=>document.fonts.ready);
}
async function open(page,route='',query='') { await page.goto(demoUrl(route,query)); await ready(page,route); }
async function nav(page,route) {
  const label={'':'總覽',catalog:'館藏',favorites:'清單',loans:'借閱',rooms:'空間',resources:'資源'}[route];
  await page.locator('header .nav').getByRole('link',{name:label,exact:true}).click(); await ready(page,route);
}
async function snap(page,name) { await page.screenshot({path:path.join(out,`${name}.png`),animations:'disabled'}); }
async function overflow(page,name,{room=false}={}) {
  const result=await page.evaluate(room=>{
    const dialog=document.querySelector('.modal:not([hidden]) .dialog');
    const bad=room?[...document.querySelectorAll('.room-slot,.room-day-note')].filter(e=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+2).map(e=>[e.textContent,e.scrollWidth,e.clientWidth]):[];
    return { doc:document.documentElement.scrollWidth, width:innerWidth, dialog:dialog&&[dialog.scrollWidth,dialog.clientWidth], bad };
  },room);
  assert.ok(result.doc<=result.width+1,`${name}: document overflow ${JSON.stringify(result)}`);
  if(result.dialog) assert.ok(result.dialog[0]<=result.dialog[1]+2,`${name}: modal overflow ${JSON.stringify(result)}`);
  assert.deepEqual(result.bad,[],`${name}: room control overflow`);
}
async function choose(page,id,value) { await page.locator(`#${id}`).click(); await page.locator(`#${id}-options [data-value="${value}"]`).click(); }
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const modal=(page)=>page.locator('.modal:not([hidden]) .dialog');
async function closeDialog(page) { await modal(page).locator('.dialog-close').click(); await page.locator('.modal').waitFor({state:'hidden'}); }
async function api(page,route,method='GET',body) {
  return page.evaluate(async({route,method,body})=>{
    const response=await fetch(`/api/library/${route}`,{method,...(body===undefined?{}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})});
    return {status:response.status,body:await response.json()};
  },{route,method,body});
}
async function twice(ctl) { await ctl.evaluate(el=>{el.click();el.click();}); }
async function modalOutcome(page, tone='success') { await modal(page).locator(`.notice.${tone}`).waitFor(); }
async function dataMetric(page) {
  return page.evaluate(()=>{
    const props=(selector,names)=>{const el=document.querySelector(selector);const css=el&&getComputedStyle(el);return css?Object.fromEntries(names.map(n=>[n,css[n]])):null;};
    const p=props('main h1',['fontSize','fontWeight','letterSpacing','lineHeight']);
    return {h1:p,main:props('main',['maxWidth','paddingTop','paddingLeft']),body:props('body',['fontFamily','backgroundColor']),glass:props('main .search-panel, main .panel, main .list, main .mylist-panel',['backdropFilter','borderRadius']),headerTop:document.querySelector('header.bar').getBoundingClientRect().top,mainTop:document.querySelector('main').getBoundingClientRect().top,primary:getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),backdrop:getComputedStyle(document.querySelector('#portalBackdrop')).backgroundImage};
  });
}

try {
  // All user-visible routes, independently loaded as static entry points, plus
  // the same production route using the exact original HTML/CSS/JS and fixtures.
  for(const width of process.env.DEMO_LIBRARY_MUTATIONS_ONLY === "1" ? [] : [1365,390,320]) {
    const demo=await context(width), prod=await context(width);
    for(const route of Object.keys(routeTitles)) {
      await open(demo.page,route); await overflow(demo.page,`${width}/${route||'home'}`); await snap(demo.page,`${width}-demo-${route||'home'}`);
      await prod.page.goto(`${origin}/library${route?'/'+route:''}`); await ready(prod.page,route); await snap(prod.page,`${width}-production-${route||'home'}`);
      const d=await dataMetric(demo.page),p=await dataMetric(prod.page);
      for(const key of ['h1','main','body','glass']) assert.deepEqual(d[key],p[key],`${width}/${route}: production ${key} cascade`);
      if(process.env.DEMO_LIBRARY_STRICT_PARITY==='1') for(const key of ['headerTop','mainTop','primary','backdrop']) assert.deepEqual(d[key],p[key],`${width}/${route}: shared ${key} parity`);
      checks.push(`${width}px ${route||'home'} actual entry and production cascade`);
    }
    // Every modal family, using the live production DOM in both contexts.
    // Do not submit the production-reference confirmations; it is a read-only
    // static comparator, never a live school connection.
    for (const [page,mode] of [[demo.page,'demo'],[prod.page,'production']]) {
      if(mode==='demo') await open(page,'catalog');
      else { await page.goto(`${origin}/library/catalog`); await ready(page,'catalog'); }
      await page.locator('.book-row-action').first().click();
      await modal(page).locator('#bookModalMarcBtn').waitFor(); await overflow(page,`${width} ${mode} book details`); await snap(page,`${width}-${mode}-book`);
      const biography=modal(page).locator('.book-modal-bio summary'); if(await biography.count()) await biography.click();
      await modal(page).locator('#bookModalMarcBtn').click(); await modal(page).locator('.marc-row').first().waitFor(); await overflow(page,`${width} ${mode} MARC`); await snap(page,`${width}-${mode}-MARC`);
      // Copy is tested against an isolated in-page clipboard stub, never the
      // user's desktop clipboard, with only fake bibliographic data.
      if(mode==='demo') {
        await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text)=>{window.__libraryTestClipboard=text;}}}));
        await modal(page).getByRole('button',{name:'複製',exact:true}).click();
        await modal(page).getByRole('button',{name:'已複製',exact:true}).waitFor();
        assert.match(await page.evaluate(()=>window.__libraryTestClipboard),/245/);
      }
      await modal(page).getByRole('button',{name:'預約',exact:true}).click();await page.locator('#holdComment').waitFor();
      await overflow(page,`${width} ${mode} hold form`);await snap(page,`${width}-${mode}-hold-form`);
      await modal(page).getByRole('button',{name:'下一步',exact:true}).click();await overflow(page,`${width} ${mode} hold confirmation`);await snap(page,`${width}-${mode}-hold-confirm`);await closeDialog(page);
      await nav(page,'favorites');await button(page,'匯入館藏系統的清單').click();await modal(page).getByRole('button',{name:/匯入 \d+ 本/}).waitFor();
      await overflow(page,`${width} ${mode} import modal`);await snap(page,`${width}-${mode}-import`);await closeDialog(page);
      await nav(page,'loans');await button(page,'續借').first().click();await overflow(page,`${width} ${mode} single renew modal`);await snap(page,`${width}-${mode}-renew`);await closeDialog(page);
      await button(page,'全部續借').click();await overflow(page,`${width} ${mode} all renew modal`);await snap(page,`${width}-${mode}-renew-all`);await closeDialog(page);
      await page.locator('main .account-row > button').filter({hasText:/^取消$/}).first().click();await overflow(page,`${width} ${mode} cancel hold modal`);await snap(page,`${width}-${mode}-cancel-hold`);await closeDialog(page);
      await button(page,'中斷連接').click();await overflow(page,`${width} ${mode} disconnect confirm`);await snap(page,`${width}-${mode}-disconnect`);await page.locator('.account-confirm').getByRole('button',{name:'取消',exact:true}).click();
      await nav(page,'rooms');await page.locator('.room-day[aria-label^="1 月 14 日"]').click(); await page.locator('.room-slot').first().waitFor();
      await overflow(page,`${width} ${mode} room-day`,{room:true}); await snap(page,`${width}-${mode}-room-day`);
      await page.getByRole('button',{name:/預約 10F-[1-3] /}).first().click(); await page.locator('#bookDepartment').waitFor();
      await overflow(page,`${width} ${mode} carrel form`); await snap(page,`${width}-${mode}-carrel-form`); await closeDialog(page);
      await button(page,'取消預約').first().click();await overflow(page,`${width} ${mode} carrel cancel confirm`);await snap(page,`${width}-${mode}-carrel-cancel`);await closeDialog(page);
      await button(page,'10 樓團體討論室').click(); await page.locator('.room-day[aria-label^="1 月 14 日"]').click(); await button(page,'預約這一天').click(); await page.locator('#bookPurpose').waitFor();
      await overflow(page,`${width} ${mode} discussion form`); await snap(page,`${width}-${mode}-discussion-form`); await closeDialog(page);
    }
    checks.push(`${width}px demo + production book/MARC/hold/import/renew/cancel/disconnect and room modals`);
    await demo.ctx.close();await prod.ctx.close();
  }

  const {ctx,page}=await context(390);
  await open(page);
  // From the real home form, then search filters, list/grid, page-size and history.
  await page.locator('#homeCatalogInput').fill('JavaScript'); await button(page,'搜尋館藏').click();await ready(page,'catalog');
  assert.match(await page.locator('.book-row-action').first().textContent(),/JavaScript/);
  await page.goBack();await ready(page,'');await page.goForward();await ready(page,'catalog');
  await page.locator('#catalogQueryInput').fill('不存在<svg onload=alert(1)>'.repeat(55));await button(page,'搜尋').click();
  await page.getByText('找不到符合條件的館藏',{exact:true}).waitFor();await overflow(page,'long literal search');
  await button(page,'重設條件').click();await page.locator('.book-row-action').first().waitFor();
  await choose(page,'catalogFieldSelect','TITLE');await page.locator('#catalogQueryInput').fill('JavaScript');await button(page,'搜尋').click();
  await page.waitForFunction(()=>document.querySelector('#catalogTotalCount')?.textContent==='1');
  await page.locator('#catalogQueryInput').fill('');await button(page,'搜尋').click();await page.waitForFunction(()=>Number(document.querySelector('#catalogTotalCount')?.textContent.replace(/\D/g,''))>24);
  await choose(page,'catalogPageSizeSelect','12');await page.waitForFunction(()=>document.querySelector('#catalogPageSizeSelect')?.dataset.value==='12');
  await choose(page,'catalogSortSelect','PD');await page.waitForFunction(()=>document.querySelector('#catalogSortSelect')?.dataset.value==='PD');
  await page.locator('#catalogViewToggle [data-view="grid"]').click();await page.locator('.book-card').first().waitFor();await overflow(page,'catalog grid');
  await page.locator('#catalogViewToggle [data-view="list"]').click();await page.locator('.book-row').first().waitFor();
  // Trigger the actual load-more control after entering a page draft, without
  // Playwright's automatic scroll moving the sentinel before the input event.
  // Old production implementation overwrites this exact draft during append.
  await page.evaluate(()=>{
    document.querySelector('#catalogPageJump').value='9999';
    document.querySelector('#catalogPageJump').dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'9999'}));
    document.querySelector('#catalogLoadMoreButton')?.click();
  });
  await page.waitForFunction(()=>/第 1–[2-4]/.test(document.querySelector('#catalogPageMeta')?.textContent||''));
  assert.equal(await page.locator('#catalogPageJump').inputValue(),'9999','draft survives automatic page append');
  await page.locator('#catalogPageJump').scrollIntoViewIfNeeded();await page.waitForTimeout(450);
  await page.locator('#catalogPageJump').press('Enter');
  await page.waitForFunction(()=>new URL(location.href).searchParams.get('page')==='4' && /第 4 \/ 4/.test(document.querySelector('#catalogPageMeta')?.textContent || '') && !document.querySelector('main .loading'));
  await page.locator('#catalogPageJump').scrollIntoViewIfNeeded();await page.waitForTimeout(140);
  await page.locator('#catalogPageJump').fill('0');await page.locator('#catalogPageJump').press('Enter');
  await page.waitForFunction(()=>new URL(location.href).searchParams.get('page')==='1' && /第 1/.test(document.querySelector('#catalogPageMeta')?.textContent || '') && !document.querySelector('main .loading'));
  await page.getByRole('tab',{name:'語言'}).click();await page.locator('.facet-chips button').first().click();await page.locator('.facet-active').waitFor();await button(page,'清除標籤').click();
  await button(page,'電子書').click();await page.waitForFunction(()=>Number(document.querySelector('#catalogTotalCount')?.textContent.replace(/\D/g,''))<48);
  await button(page,'全部').click();await page.waitForFunction(()=>Number(document.querySelector('#catalogTotalCount')?.textContent.replace(/\D/g,''))>=48);
  checks.push('actual home search, history, empty/long query, field/scope/facets, grid/list, sorting, clamped pagination');console.log(checks.at(-1));

  // Canonical favorite saves, double-click protection, persistence, filter and import.
  await nav(page,'favorites');const original=(await api(page,'favorites')).body.items.length;
  await nav(page,'catalog');await page.locator('.book-row .fav-btn[aria-pressed="false"]').first().waitFor();
  const add=page.locator('.book-row .fav-btn[aria-pressed="false"]').first();const id=await add.getAttribute('data-fav-book-id');await twice(add);await page.locator(`[data-fav-book-id="${id}"][aria-pressed="true"]`).waitFor();
  assert.equal((await api(page,'favorites')).body.items.length,original+1);
  await nav(page,'favorites');await page.locator('#favoritesFilterInput').fill('ZZZ不存在');await page.getByText('找不到符合篩選的館藏',{exact:true}).waitFor();await button(page,'清除篩選').click();
  await button(page,'匯入館藏系統的清單').click();await modal(page).getByRole('button',{name:/匯入 \d+ 本/}).waitFor();await twice(modal(page).getByRole('button',{name:/匯入 \d+ 本/}));await modalOutcome(page);await closeDialog(page);
  await page.reload();await ready(page,'favorites');assert.ok((await api(page,'favorites')).body.items.length>=4);await page.locator(`#favoritesResultsHost [data-fav-book-id="${id}"]`).waitFor();
  // Destructive remove everything, check real empty state and reimport after empty.
  while(await page.locator('#favoritesResultsHost .fav-btn').count()) {
    const row=page.locator('#favoritesResultsHost .fav-btn').first();const removeId=await row.getAttribute('data-fav-book-id');await twice(row);await page.locator(`#favoritesResultsHost [data-fav-book-id="${removeId}"]`).waitFor({state:'detached'});
  }
  await page.getByText('清單目前沒有館藏',{exact:true}).waitFor();assert.deepEqual((await api(page,'favorites')).body.items,[]);
  checks.push('favorite double-click add, persistent reload, search/empty, school-list import, remove-all');console.log(checks.at(-1));

  // Real book modal hold with maximum comment, repeated clicks, existing request refusal and cancellation.
  await open(page,'catalog','q='+encodeURIComponent('資料密集型應用系統設計'));await page.locator('.book-row-action').first().click();await modal(page).getByRole('button',{name:'預約',exact:true}).waitFor();
  await modal(page).getByRole('button',{name:'預約',exact:true}).click();await page.locator('#holdComment').waitFor();await page.locator('#holdComment').fill('測'.repeat(500));await choose(page,'holdPickup','MS');
  await modal(page).getByRole('button',{name:'下一步',exact:true}).click();await overflow(page,'long hold confirmation');await twice(modal(page).getByRole('button',{name:'確認預約',exact:true}));await modalOutcome(page);await closeDialog(page);
  let account=(await api(page,'account')).body;assert.equal(account.requests.length,2);assert.equal(account.requests.find(r=>r.title==='資料密集型應用系統設計').pickup,'民生分館');
  await page.locator('.book-row-action').first().click();await modal(page).getByRole('button',{name:'預約',exact:true}).click();await modal(page).getByText(/目前沒有開放/).waitFor();await closeDialog(page);
  await nav(page,'loans');await button(page,'全部續借').click();await overflow(page,'renew-all confirm');await twice(modal(page).getByRole('button',{name:'全部續借',exact:true}));await modalOutcome(page);await closeDialog(page);
  account=(await api(page,'account')).body;assert.ok(account.loans.every(l=>!l.renewable));
  while(await page.locator('main .account-row > button').filter({hasText:/^取消$/}).count()) {
    await page.locator('main .account-row > button').filter({hasText:/^取消$/}).first().click();await twice(modal(page).getByRole('button',{name:'取消這筆預約',exact:true}));await modalOutcome(page);await closeDialog(page);await page.waitForTimeout(100);
  }
  await page.getByText('目前沒有預約或申請。',{exact:true}).waitFor();assert.deepEqual((await api(page,'account')).body.requests,[]);
  await page.reload();await ready(page,'loans');assert.ok((await api(page,'account')).body.loans.every(l=>!l.renewable));
  await button(page,'中斷連接').click();await button(page,'取消').click();assert.equal((await api(page,'account')).body.connected,true);
  await button(page,'中斷連接').click();await button(page,'刪除').click();await button(page,'連接圖書館帳號').waitFor();await button(page,'連接圖書館帳號').click();await page.getByText('借閱中',{exact:false}).first().waitFor();assert.equal((await api(page,'account')).body.connected,true);
  checks.push('book hold/pickup/500-char comment/duplicate refusal, renew-all, cancel all holds, reload and simulated reconnect');console.log(checks.at(-1));

  // Fresh context for single renewal independently of renew-all.
  const single=await context(320);await open(single.page,'loans');await button(single.page,'續借').first().click();await twice(modal(single.page).getByRole('button',{name:'續借',exact:true}));await modalOutcome(single.page);await closeDialog(single.page);assert.equal((await api(single.page,'account')).body.loans.filter(l=>l.renewable).length,1);await single.ctx.close();checks.push('single renew confirmation and rapid double click');

  // Room booking: native required-field validation, successful submit, repeated
  // confirm, occupied availability, cancel then reload, three screening views.
  await nav(page,'rooms');const seed=(await api(page,'rooms/bookings')).body.bookings.length;
  await page.locator('.room-day[aria-label^="1 月 14 日"]').click();await page.getByRole('button',{name:/預約 10F-[1-3] /}).first().click();await page.locator('#bookDepartment').waitFor();
  await modal(page).getByRole('button',{name:'下一步',exact:true}).click();assert.ok(await page.locator('#bookDepartment').isVisible());
  await page.locator('#bookDepartment').fill('示範系'.repeat(40).slice(0,100));await page.locator('#bookPhone').fill('0900000000');await page.locator('#bookAltEmail').fill('fixture@example.invalid');await modal(page).getByRole('button',{name:'下一步',exact:true}).click();
  await overflow(page,'carrel long confirmation');await twice(modal(page).getByRole('button',{name:'確認預約',exact:true}));await modalOutcome(page);await closeDialog(page);
  assert.equal((await api(page,'rooms/bookings')).body.bookings.length,seed+1);await page.reload();await ready(page,'rooms');assert.equal((await api(page,'rooms/bookings')).body.bookings.length,seed+1);
  while(await button(page,'取消預約').count()){await button(page,'取消預約').first().click();await twice(modal(page).getByRole('button',{name:'取消這筆預約',exact:true}));await modalOutcome(page);await closeDialog(page);await page.waitForTimeout(120);}
  assert.equal((await api(page,'rooms/bookings')).body.bookings.length,0);
  await page.getByRole('button',{name:'下個月'}).click();await page.locator('.room-panel h2').filter({hasText:'2 月'}).waitFor();await page.getByRole('button',{name:'上個月'}).click();await page.locator('.room-panel h2').filter({hasText:'1 月'}).waitFor();
  await button(page,'團體放映室').click();for(const label of ['大團體放映室','小團體放映室 A','小團體放映室 C']) {await button(page,label).click();await page.locator('.room-day[aria-label^="1 月 14 日"]').click();await overflow(page,'screening day');assert.equal(await button(page,'預約這一天').count(),0);}
  // Discussion form add to 20, invalid incomplete/negative duration, recover
  // without discarding the form, then submit a 6-person booking in a fresh form.
  await button(page,'10 樓團體討論室').click();await page.locator('.room-day[aria-label^="1 月 14 日"]').click();await button(page,'預約這一天').click();await page.locator('#bookPurpose').waitFor();
  for(let i=0;i<14;i++) await button(page,'增加一位').click();assert.equal(await page.locator('.room-person').count(),20);assert.equal(await button(page,'增加一位').isDisabled(),true);await overflow(page,'20 discussion people');await closeDialog(page);
  await button(page,'預約這一天').click();await page.locator('#bookPurpose').waitFor();
  for(const [id,value] of Object.entries({bookDepartment:'示範系',bookStart:'15:00',bookFinish:'14:00',bookPhone:'0900000000',bookPurpose:'測試預約',contactName:'聯絡人示範',contactId:'DEMO-99',contactPhone:'0900000000',contactEmail:'contact@example.invalid'})) await page.locator('#'+id).fill(value);
  for(let i=1;i<=6;i++){await page.getByLabel(`第 ${i} 位的學號`).fill(`DEMO-${i}`);await page.getByLabel(`第 ${i} 位的姓名`).fill(`使用人${i}`);}
  await modal(page).getByRole('button',{name:'下一步',exact:true}).click();await modal(page).getByRole('button',{name:'確認預約',exact:true}).click();await modalOutcome(page,'danger');await modal(page).getByRole('button',{name:'返回修改',exact:true}).click();
  await page.locator('#bookFinish').fill('16:00');await modal(page).getByRole('button',{name:'下一步',exact:true}).click();await twice(modal(page).getByRole('button',{name:'確認預約',exact:true}));await modalOutcome(page);await closeDialog(page);
  await page.locator('.room-day[aria-label^="1 月 14 日"]').click();await page.getByText('15:00~16:00 審核中',{exact:true}).waitFor();
  assert.equal((await api(page,'rooms/calendar?kind=discussion&month=2027-01')).body.days.find(d=>d.date==='2027-01-14').bookings.filter(b=>b.time==='15:00~16:00').length,1);
  checks.push('carrel required input, long confirmation, booking/reload/cancel, month navigation, all screening rooms, discussion 20-person limit, invalid time recovery and booking');console.log(checks.at(-1));

  // Resources: search and every category, empty state, guide/download and
  // external school links must be simulated, never open a remote connection.
  await nav(page,'resources');const allDb=await page.locator('.db-card').count();assert.ok(allDb>5);
  await page.locator('#dbQueryInput').fill('IEEE');await button(page,'搜尋資料庫').click();await page.waitForFunction(()=>document.querySelectorAll('.db-card').length===1);await page.getByText('IEEE Xplore Digital Library',{exact:true}).click();
  await page.locator('#dbQueryInput').fill('not-found'.repeat(120));await button(page,'搜尋資料庫').click();await page.getByText('無符合條件的資料庫',{exact:true}).waitFor();
  for(const label of ['全部資料庫','中文','英文','日文','論文比對','資訊與流通','商學院','設計學院','語文學院','中護健康','智慧產業']) {await button(page,label).click();await page.waitForTimeout(90);await overflow(page,'database category '+label);}
  await button(page,'全部資料庫').click();await page.locator('.db-card').first().waitFor();await page.getByRole('link',{name:'使用說明',exact:true}).first().click();await page.locator('a[download]').first().click();
  await page.waitForTimeout(100);assert.equal(ctx.pages().length,1,'external school links must not open a tab');
  checks.push('database query/categories/empty, blocked database link/guide/download');
  // Verify no visitor-specific contact or hold comment fields were persisted.
  const store=await page.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}));assert.ok(!store.includes('contact@example.invalid')&&!store.includes('fixture@example.invalid')&&!store.includes('0900000000')&&!store.includes('測'.repeat(20)));
  await ctx.close();
  // Stale or tampered old demo favorite storage must be migrated to canonical
  // synthetic records, not create a remote image/link or inject HTML.
  const poisoned=await context(390);await open(poisoned.page);
  const known=(await api(poisoned.page,'favorites')).body.items[0];
  await poisoned.page.evaluate(id=>localStorage.setItem('nutc-library-demo-favorites-v2',JSON.stringify([
    {id,title:'<img src=https://external.invalid/image>',coverProxyUrl:'https://external.invalid/image',officialUrl:'https://external.invalid/'},
    {id:'not-a-fixture',title:'untrusted'}
  ])),known.id);
  await poisoned.page.reload();await ready(poisoned.page,'');const restored=(await api(poisoned.page,'favorites')).body.items;
  assert.equal(restored.length,1);assert.equal(restored[0].title,known.title);assert.match(restored[0].coverProxyUrl,/^data:image\/svg\+xml/);
  await poisoned.ctx.close();checks.push('old/tampered favorite storage canonically sanitized, no external request');
  assert.deepEqual(unexpectedNetwork,[],'all browsing remained offline/local');assert.deepEqual(pageErrors,[],'no uncaught browser errors');
  console.log(`PASS ${checks.length} checks; ${out}`);for(const check of checks) console.log(`  ${check}`);
} catch(error) {
  console.error(`FAILED after ${checks.length} checks; screenshots: ${out}`,error);
  console.error('Page errors:',pageErrors, 'Outside network:',unexpectedNetwork);
  for(const context of browser.contexts()) for(const page of context.pages()) {try{await snap(page,'failure-'+Math.random().toString(36).slice(2,7));}catch{}}
  process.exitCode=1;
} finally {
  await browser.close();await new Promise(resolve=>server.close(resolve));
}
