// Local smoke only. No login, real device state, or network traffic.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {shared} from './cloud-contract.mjs';
import {taskRecordVersion} from '../src/task-actions.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TASKY_PLAYWRIGHT||'playwright');
const data=JSON.parse(readFileSync(process.env.TASKY_UI_FIXTURE,'utf8'));
assert.equal(data.tasks[0].title,'تصميم تجريبي');
const browser=await chromium.launch({executablePath:process.env.TASKY_CHROMIUM});
try{
 const page=await browser.newPage({viewport:{width:390,height:840},serviceWorkers:'block'});
 const ops=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request();
  if(req.url().startsWith('file:'))return route.continue();
  if(req.url().endsWith('/api/tasky')){
   const {op,version}=req.postDataJSON();ops.push(op);
   // The app normalizes older local profiles at startup. Acknowledge that
   // initial save before simulating the external change.
   if(op==='push')return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:version+1,devices:1}});
   return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:3,devices:1,...(version===3?{}:{data:shared(data)})}});
  }
  return route.abort();
 });
 const key='tasky-calendar-independent-1';
 const start={...data,tasks:[],goals:[],planImports:[]};
 const hash=taskRecordVersion(JSON.parse(JSON.stringify(shared(start))));
 await page.addInitScript(({key,start,hash})=>{
  if(!localStorage.getItem(key)){
   localStorage.setItem(key,JSON.stringify(start));
   localStorage.setItem('tasky8-device',JSON.stringify({version:1,hash,token:'mock-only'}));
  }
 },{key,start,hash});
 await page.goto(new URL('../.preview/android820/index.html',import.meta.url).href);
 try{
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tasks.length===2,key,{timeout:10000});
  assert.equal(ops.at(-1),'pull');
  for(let i=0;i<2;i++){
   if(i)await page.reload();
   await page.getByLabel('بحث في التقويم',{exact:true}).first().click({timeout:5000});
   await page.locator('input[type=search]').fill('تعديل',{timeout:5000});
   await page.getByText('تنفيذ تجريبي',{exact:true}).first().waitFor({timeout:5000});
   assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).tasks.length,key),2);
  }
  assert.ok(ops.includes('pull')&&!ops.slice(ops.indexOf('pull')).includes('push'));assert.deepEqual(errors,[]);
  console.log('Mock sync, note search, reload and unique task count passed',ops);
 }catch(e){console.log(ops,errors,(await page.locator('body').innerText()).slice(-240));throw e}
}finally{await browser.close()}
