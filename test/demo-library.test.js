import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibraryMockHandler } from '../demo/demo-data-library.js';

const fixed=+new Date('2027-01-13T03:00:00Z');
function fixture() {
  const handle=createLibraryMockHandler({now:()=>fixed,persist:false});
  return (route,method='GET',body)=>handle(method,new URL(`/api/library/${route}`,'https://demo.invalid'),body);
}
const status = async (request,expected=200) => { const result=await request;assert.equal(result.status,expected,JSON.stringify(result.body));return result.body; };

test('demo fixture favorites canonicalize ids, reject fabricated records and never trust external URLs',async()=>{
  const call=fixture();const {items}=await status(call('catalog/search'));
  const initial=await status(call('favorites'));const book=items[2];
  await status(call('favorites','POST',{id:'unknown',title:'malicious',coverProxyUrl:'https://external.invalid/image'}),400);
  const result=await status(call('favorites','POST',{id:book.id,title:'wrong',coverProxyUrl:'https://external.invalid/image',officialUrl:'https://external.invalid/'}));
  assert.equal(result.item.title,book.title);assert.match(result.item.coverProxyUrl,/^data:image\/svg\+xml/);assert.equal(result.item.officialUrl,'#demo-external');
  await status(call('favorites','POST',{id:book.id}));assert.equal((await status(call('favorites'))).items.length,initial.items.length+1);
  await status(call(`favorites/${book.id}`,'DELETE'));await status(call(`favorites/${book.id}`,'DELETE'));assert.equal((await status(call('favorites'))).items.length,initial.items.length);
});

test('demo fixture catalog field, scope, facets, page and invalid record paths',async()=>{
  const call=fixture();let res=await status(call('catalog/search?pageSize=12&page=999999'));assert.equal(res.page,res.totalPages);assert.equal(res.pageSize,12);
  const last=res.items.map(b=>b.id);res=await status(call('catalog/search?pageSize=12&page=0.9'));assert.equal(res.page,1);assert.ok(!res.items.some(b=>last.includes(b.id)));
  res=await status(call('catalog/search?scope=EBOOK'));assert.ok(res.items.length>0&&res.items.every(b=>b.scopes.includes('EBOOK')));
  res=await status(call('catalog/search?field=TITLE&q=JavaScript'));assert.equal(res.totalResults,1);
  res=await status(call('catalog/search?field=ISSN&q=JavaScript'));assert.equal(res.totalResults,0);assert.deepEqual(res.facets,[]);
  const book=(await status(call('catalog/search'))).items[0];assert.equal((await status(call(`catalog/item?path=${encodeURIComponent(book.detailPath)}`))).id,book.id);
  await status(call(`catalog/item?path=${encodeURIComponent('https://external.invalid/'+book.id)}`),404);
  assert.ok((await status(call(`catalog/marc?id=${book.id}`))).entries.length>5);
  await status(call('catalog/search','POST',{}),405);
});

test('demo account renew exactly once, duplicate or unknown hold refusal, cancel and sign-in gate',async()=>{
  const call=fixture();let account=await status(call('account'));const loan=account.loans.find(l=>l.renewable), loanDate=loan.loanDate;
  await status(call('account/renew','GET',{id:loan.id}),405);const result=await status(call('account/renew','POST',{id:loan.id}));assert.equal(result.results.length,1);
  await status(call('account/renew','POST',{id:loan.id}),409);await status(call('account/renew','POST',{id:'unknown'}),404);
  account=await status(call('account'));assert.equal(account.loans.find(l=>l.id===loan.id).loanDate,loanDate);
  const renewal=await status(call('account/renew','POST',{all:true}));assert.equal(renewal.results.length,1);await status(call('account/renew','POST',{all:true}),409);
  const book=(await status(call('catalog/search'))).items[0];assert.equal((await status(call(`account/holds/options?id=${book.id}`))).offered,true);
  await status(call('account/holds','POST',{id:book.id,pickup:'BAD'}),400);await status(call('account/holds','POST',{id:book.id,pickup:'SM',comment:'x'.repeat(501)}),400);
  await status(call('account/holds','POST',{id:book.id,pickup:'MS',comment:'fixture'}));await status(call('account/holds','POST',{id:book.id,pickup:'MS'}),409);
  assert.equal((await status(call(`account/holds/options?id=${book.id}`))).offered,false);
  account=await status(call('account'));assert.equal(account.requests.length,2);const hold=account.requests.find(r=>r.detailPath===book.detailPath);assert.equal(hold.pickup,'民生分館');assert.ok(!JSON.stringify(hold).includes('fixture'));
  await status(call('account/requests/cancel','POST',{id:hold.id}));await status(call('account/requests/cancel','POST',{id:hold.id}),404);
  await status(call('account/disconnect','POST'));await status(call('rooms/calendar'),409);await status(call('favorites/school'),409);await status(call('account/login'),409);
  const login=await status(call('account/login','POST'));assert.equal(login.phase,'complete');assert.equal((await status(call('account'))).connected,true);
});

const carrel={kind:'carrel',date:'2027-01-14',room:'1',slot:'2',department:'示範系',phone:'0900000000',altEmail:'fixture@example.invalid'};
const discussion={kind:'discussion',date:'2027-01-14',start:'15:00',end:'16:00',department:'示範系',phone:'0900000000',purpose:'示範研究',contact:{name:'聯絡人',id:'DEMO-99',phone:'0900000000',email:'fixture@example.invalid'},people:Array.from({length:6},(_,i)=>({id:`D-${i}`,name:`使用人${i}`}))};

test('demo room calendar and carrel booking validate dates, time, role, collisions and cancellation',async()=>{
  const call=fixture();await status(call('rooms/calendar?kind=bad'),400);await status(call('rooms/calendar?month=2027-13'),400);await status(call('rooms/calendar?month=2026-12'),400);await status(call('rooms/calendar?month=2027-05'),400);
  await status(call('rooms/form?kind=screening'),400);
  const calendar=await status(call('rooms/calendar?kind=carrel&month=2027-01'));assert.equal(calendar.days.length,31);assert.ok(calendar.days.some(d=>d.closed));
  const day=calendar.days.find(d=>d.date===carrel.date);const taken=day.bookings[0];const takenSlot=String(['9-13時','13-17時','17-21時'].indexOf(taken.time)+2);
  await status(call('rooms/book','POST',{...carrel,date:'2027-01-12'}),400);await status(call('rooms/book','POST',{...carrel,date:'2027-01-17'}),409);await status(call('rooms/book','POST',{...carrel,room:'7'}),409);await status(call('rooms/book','POST',{...carrel,slot:'1'}),400);await status(call('rooms/book','POST',{...carrel,altEmail:'invalid'}),400);
  await status(call('rooms/book','POST',{...carrel,room:taken.room,slot:takenSlot}),409);
  const free=Array.from({length:3},(_,r)=>Array.from({length:3},(_,s)=>({room:String(r+1),slot:String(s+2),time:['9-13時','13-17時','17-21時'][s]}))).flat().find(v=>!day.bookings.some(b=>b.room===v.room&&b.time===v.time));
  const prior=(await status(call('rooms/bookings'))).bookings.length;const request={...carrel,...free};
  await status(call('rooms/book','POST',request));await status(call('rooms/book','POST',request),409);
  const mine=(await status(call('rooms/bookings'))).bookings;assert.equal(mine.length,prior+1);assert.ok(!JSON.stringify(mine).includes('fixture@example'));
  const added=mine.at(-1);await status(call('rooms/cancel','POST',{id:added.id}));await status(call('rooms/cancel','POST',{id:added.id}),404);
  const screens=await Promise.all(['1','2','3'].map(room=>status(call(`rooms/calendar?kind=screening&month=2027-01&room=${room}`))));assert.notDeepEqual(screens[0].days,screens[1].days);assert.notDeepEqual(screens[0].days,screens[2].days);assert.notDeepEqual(screens[1].days,screens[2].days);assert.equal(screens[2].room,'3');
});

test('demo discussion room validates participants, time duration, 7-day limit and overlapping intervals',async()=>{
  const call=fixture();await status(call('rooms/book','POST',{...discussion,end:'14:00'}),400);await status(call('rooms/book','POST',{...discussion,end:'20:00'}),400);await status(call('rooms/book','POST',{...discussion,date:'2027-01-22'}),400);await status(call('rooms/book','POST',{...discussion,people:discussion.people.slice(0,5)}),400);await status(call('rooms/book','POST',{...discussion,people:Array(6).fill(discussion.people[0])}),400);
  await status(call('rooms/book','POST',discussion));await status(call('rooms/book','POST',{...discussion,start:'15:30',end:'16:30'}),409);
  const cal=await status(call('rooms/calendar?kind=discussion&month=2027-01'));assert.equal(cal.days.find(d=>d.date===discussion.date).bookings.filter(b=>b.time==='15:00~16:00').length,1);assert.ok(!JSON.stringify(cal).includes('DEMO-99'));
});


test('demo-only pagination transform is narrowly targeted and fails fast if production source changes',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {fileURLToPath}=await import('node:url');
  const {libraryDemoPlugin}=await import('../demo/library-demo-plugin.js');
  const file=fileURLToPath(new URL('../public/library.js',import.meta.url));
  const source=await readFile(file,'utf8');
  const plugin=libraryDemoPlugin();const context={error(message){throw new Error(message);}};
  assert.equal(plugin.transform.call(context,source,file+'-not-the-library.js'),null);
  const result=plugin.transform.call(context,source,file);
  assert.match(result.code,/dataset\.pageDraft = "true"/);
  assert.match(result.code,/delete pageJumpInput\.dataset\.pageDraft/);
  assert.match(result.code,/if \(jumpInput\.dataset\.pageDraft !== "true"\)/);
  assert.throws(()=>plugin.transform.call(context,source.replace('jumpInput.value = String(data.endPage);','jumpInput.value = "changed";'),file),/source changed/);
});
