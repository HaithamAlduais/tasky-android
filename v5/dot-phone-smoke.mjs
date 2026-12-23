import {fixture} from './dot-fixture.mjs';
import {createRequire} from 'node:module';
import {shared,cloudOrigin} from './cloud-contract.mjs';
import {taskRecordVersion} from '../src/task-actions.mjs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.TASKY_PLAYWRIGHT||'playwright');
const f=await fixture();
const mobile='https://appassets.androidplatform.net';
const key='tasky-calendar-independent-1',dev='tasky8-device';
const browser=await chromium.launch({executablePath:process.env.TASKY_CHROMIUM});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 page.setDefaultTimeout(15000);
 const ops=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===mobile&&/^\/[\w.-]+$/.test(url.pathname)){
   return route.fulfill({path:fileURLToPath(new URL('../.preview/dot-local-822'+url.pathname,import.meta.url))});
  }
  if(req.url()!==cloudOrigin+'/api/tasky')return route.abort();
  const headers={'access-control-allow-origin':mobile,'access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'POST,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
  const body=req.postDataJSON();ops.push(body.op);
  try{
   assert.equal(req.headers().origin,mobile);
   assert.equal(req.headers().authorization,'Bearer fixture');
   const json=await f.device(body);
   return route.fulfill({headers,json});
  }catch(e){errors.push(e.message);return route.fulfill({headers,status:409,json:{error:'conflict'}})}
 });
 const hash=taskRecordVersion(JSON.parse(JSON.stringify(shared(f.start))));
 await page.addInitScript(({start,key,dev,hash})=>{
  if(!localStorage.getItem(key)){
   localStorage.setItem(key,JSON.stringify(start));
   localStorage.setItem(dev,JSON.stringify({token:'fixture',version:1,hash}));
  }
 },{start:f.start,key,dev,hash});
 await page.goto(mobile+'/index.html');
 await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).version>1||document.body.innerText.includes('اختبار غير موجود'),dev,{timeout:3000}).catch(()=>{});
 const sync=()=>page.evaluate(()=>window.dispatchEvent(new Event('online')));
 const click=t=>page.getByText(t,{exact:true}).first().click();
 const open=async()=>{
  await sync();await click('مقترح من Dot بانتظار مراجعتك');await click('مراجعة خطة Dot');
 };
 try{
  const p=await f.request();
  await open();
  await page.getByText('تجربة محلية',{exact:true}).first().waitFor();
  assert.equal(f.store.doc.data.tasks.length,0);
  await click('اعتماد هذه الدفعة فقط');
  await page.getByText(/اعتمدت الخطة/).waitFor();
  assert.equal(f.store.doc.data.tasks.length,0);
  assert.equal((await f.tool('plan_apply',p)).verified,true);
  assert.equal((await f.tool('plan_apply',p)).state,'already_saved');
  await page.reload();
  const pullCount=ops.length;
  await page.getByRole('button',{name:'مزامنة من الويب'}).click();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tasks.length===1,key);
  assert.ok(ops.slice(pullCount).includes('pull'));
  await page.setViewportSize({width:320,height:744});
  assert.ok(await page.evaluate(()=>document.querySelector('.bar6').scrollWidth<=innerWidth));
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await page.getByLabel('بحث في التقويم',{exact:true}).first().click();
  await page.locator('input[type=search]').fill('تجربة محلية');
  await page.getByText('اختبار موافقة الجهاز',{exact:true}).first().waitFor();
  await page.reload();
  const d=await f.request({changes:[{op:'delete',type:'task',id:f.store.doc.data.tasks[0].id,policy:'keep'}]},'remove');
  await open();
  const checkboxes=page.locator('section input[type=checkbox]');
  await checkboxes.first().waitFor();
  const approve=page.getByText('اعتماد هذه الدفعة فقط',{exact:true});
  assert.ok(await approve.isDisabled());await checkboxes.first().check();assert.ok(await approve.isDisabled());
  await click('إلغاء الطلب');
  await page.getByText('أُلغيت الدفعة.').waitFor();
  await assert.rejects(f.tool('plan_apply',d));assert.equal(f.store.doc.data.tasks.length,1);
  assert.deepEqual(errors,[]);console.log('PASS: phone review, apply, pull, search, reload, removal checklist and cancellation',ops);
 }catch(e){console.log(ops,errors,(await page.locator('body').innerText()).slice(-450));throw e}
}finally{await browser.close()}
