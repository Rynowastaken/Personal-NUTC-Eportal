import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createTronclassMockHandler} from '../demo/demo-data-tronclass.js';
import {tronclassDemoPlugin} from '../demo/tronclass-demo-plugin.js';
const call=(api,method,path,body)=>api(method,new URL(path,'https://fictional-demo.invalid'),body);

test('synthetic TronClass autosave normalizes nested answers; repeated submit is idempotent and survives demo handoff',async()=>{
 const state=new Map(), original=globalThis.sessionStorage;
 globalThis.sessionStorage={getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,v)};
 try{
  let api=createTronclassMockHandler();
  const start=await call(api,'POST','/tronclass/api/exams/501/submissions/storage',{subjects:[]});assert.equal(start.status,200); const id=start.body.id;
  const subjects=[{subject_id:5001,answer:{answer_option_ids:[2]}},{subject_id:5002,answer:{answer_option_ids:[11]}},{subject_id:5003,answer:{answer_option_ids:[99]}}];
  assert.equal((await call(api,'PUT',`/tronclass/api/exams/submissions/${id}/multiple-subjects`,{subjects_answers:subjects})).status,200);
  api=createTronclassMockHandler();const resumed=(await call(api,'GET','/tronclass/api/exams/501/submissions/storage')).body;
  assert.equal(resumed.id,id);assert.deepEqual(resumed.submission_data.subjects[0],{subject_id:5001,answer_option_ids:[2]});assert.deepEqual(resumed.submission_data.subjects[2].answer_option_ids,[]);
  const final=await call(api,'POST','/tronclass/api/exams/501/submissions',{exam_submission_id:id,subjects});assert.equal(final.status,200);assert.equal(final.body.score,50);assert.deepEqual((await call(api,'POST','/tronclass/api/exams/501/submissions',{exam_submission_id:id,subjects})).body,final.body);
  api=createTronclassMockHandler();const review=await call(api,'GET',`/tronclass/api/exams/501/submissions/${final.body.id}`);assert.equal(review.status,200);assert.equal(review.body.score,50);assert.equal((await call(api,'GET','/tronclass/api/exams/501/submissions')).body.submissions.length,1);assert.equal((await call(api,'POST','/tronclass/api/exams/503/submissions/storage',{subjects:[]})).status,403);assert.equal((await call(api,'PUT','/tronclass/api/exams/submissions/999999/multiple-subjects',{subjects_answers:[]})).status,404);
  assert.equal((await call(api,'POST','/api/preferences/ai',{provider:'openai',enabled:true,baseUrl:'https://example.invalid/v1',model:'fictional',apiKey:'dummy-only-key'})).status,200);
  assert.equal([...state.values()].join('').includes('dummy-only-key'),false);
 }finally{if(original===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=original;}
});

test('TronClass demo adapter only transforms its shared entry and preserves production source',async()=>{
 const source=await readFile(new URL('../public/tronclass.js',import.meta.url),'utf8');const plugin=tronclassDemoPlugin();assert.equal(plugin.transform(source,'/public/library.js'),null);const transformed=plugin.transform(source,'/public/tronclass.js').code;
 assert.match(transformed,/const requestId = \+\+demoTabRequest/);assert.match(transformed,/DEMO\?\.previewHref/);assert.match(transformed,/DEMO\?\.loadKatex/);assert.match(transformed,/模擬金鑰（勿輸入真實金鑰）/);assert.equal((await readFile(new URL('../public/tronclass.js',import.meta.url),'utf8')),source);
});
