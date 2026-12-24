import {fixture} from './dot-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {available,requestedScopes,tokenScopes} from './dot-gateway.mjs';
const chat='chatgpt-demo';
test('agenda grant queues an explicit device-reviewed deletion, never applies it',async()=>{
 const f=await fixture('commit',[]);
 f.store.doc.data.tasks=[{id:'demo1',title:'تجربة',minutes:30,area:'عمل',importance:3,doneMinutes:0}];
 const state=await f.tool('state');
 const batch=JSON.stringify({format:'tasky/actions-1',batchId:'delete-proposal',revision:state.revision,commands:[['delete',Object.keys(state.tasks)[0],'keep']]});
 assert.equal((await f.tool('preview',{batch})).saved,false);
 assert.equal(f.store.writes,0);
 assert.equal((await f.tool('propose',{batch})).reviewRequired,true);
 assert.equal(JSON.parse(f.store.doc.pending.raw).changes[0].id,'demo1');
 assert.equal(f.store.doc.data.tasks.length,1);
 assert.equal(f.store.doc.version,1);
 await assert.rejects(f.tool('plan_apply',{}));
});
test('legacy tokens cannot gain permissions on refresh and control switch narrows existing grants',()=>{
 const old={client:chat},full={...old,planningScopes:available('commit')};
 assert.deepEqual(tokenScopes(old,'commit','agent','main'),[]);
 assert.throws(()=>tokenScopes(old,'commit','agent','main','planning.read'));
 assert.throws(()=>requestedScopes('planning.read','commit','codex-demo'));
 assert.throws(()=>requestedScopes('planning.apply','commit',chat));
 assert.throws(()=>tokenScopes(full,'commit','agent','qa'));
 assert.deepEqual(tokenScopes(full,'preview','agent','main'),available('preview'));
 assert.deepEqual(tokenScopes(full,'off','agent','main'),[]);
});
test('server advertises only authorized tools, preview writes nothing',async()=>{
 for(const [mode,scopes,count] of [['off',available('commit'),0],['commit',[],0],['preview',available('preview'),2],['commit',['planning.read'],1]]){
  const f=await fixture(mode,scopes);
  assert.equal((await f.list()).length,4+count);
  await assert.rejects(f.tool('plan_apply',{}));
  if(count===2){
   await f.preview();
   const guide=await f.tool('skill');
   assert.match(guide,/tasky_plan_preview/);assert.doesNotMatch(guide,/tasky_plan_apply/);
  }
  if(count===1)await assert.rejects(f.tool('plan_preview',{batch:{}}));
  if(!count)await assert.rejects(f.tool('planning_context'));
  assert.equal(f.store.writes,0);
 }
});
test('MCP cannot approve. Paired phone only, exact batch, verified replay and pull',async()=>{
 const f=await fixture(),p=await f.request();
 assert.match(await f.tool('skill'),/tasky_plan_apply/);
 assert.equal(f.store.doc.data.tasks.length,0);
 const yes=await f.approval();
 await assert.rejects(f.device(yes,'chat'));
 await assert.rejects(f.device(yes,'phone','https://invalid.example'));
 await assert.rejects(f.device(yes,'phone','https://tasky-eight-coral.vercel.app'));
 await assert.rejects(f.tool('plan_apply',{...p,approved:true}));
 await assert.rejects(f.tool('plan_apply',p),/approval/);
 await assert.rejects(f.device({...yes,version:99}));
 await f.device(yes);
 const modified=structuredClone(p);modified.batch.tasks[0].minutes=60;
 assert.equal((await f.tool('plan_apply',modified)).state,'review_required');
 assert.equal(f.store.doc.data.tasks.length,0);
 assert.equal((await f.tool('plan_apply',p)).verified,true);
 assert.equal((await f.tool('plan_apply',p)).state,'already_saved');
 assert.equal((await f.device({op:'pull',version:1})).data.tasks.length,1);
 assert.equal((await f.tool('planning_context')).tasks[0].minutes,30);
 assert.equal(f.store.writes,3);
});
test('rejection, replay of old device response, expiry and revoked phone fail closed',async()=>{
 const f=await fixture(),p=await f.request(),first=await f.approval();
 await f.device({...first,op:'reviewReject'});
 await assert.rejects(f.tool('plan_apply',p));
 await f.tool('plan_request',p);
 await assert.rejects(f.device(first));
 await f.device(await f.approval());
 const devices=f.store.doc.devices;
 f.store.doc.devices=[];
 await assert.rejects(f.tool('plan_apply',p));
 f.store.doc.devices=devices;
 f.store.now+=601000;
 assert.equal((await f.device({op:'reviewGet'})).state,'none');
 const state=await f.tool('plan_apply',p).catch(e=>e.message);
 assert.ok(state==='device_approval_required'||state.state==='review_required');
 assert.equal(f.store.doc.version,1);
});
test('removal needs extra scope and all explicit item confirmations',async()=>{
 const f=await fixture();
 const p=await f.request();await f.device(await f.approval());await f.tool('plan_apply',p);
 const id=f.store.doc.data.tasks[0].id;
 const d=await f.preview({changes:[{type:'task',op:'delete',id,policy:'keep'}]},'delete');
 f.store.doc.agent.planningScopes=available('preview').concat('planning.apply');
 await assert.rejects(f.tool('plan_request',d));
 f.store.doc.agent.planningScopes=available('commit');
 await f.tool('plan_request',d);
 const yes=await f.approval();assert.ok(yes.items.length>=2);
 await assert.rejects(f.device({...yes,items:[]}));
 await f.device(yes);await f.tool('plan_apply',d);
 assert.equal(f.store.doc.data.tasks.length,0);
});
test('a change on another phone between approval and execution replaces the review',async()=>{
 const f=await fixture(),p=await f.request();await f.device(await f.approval());
 await f.device({op:'push',version:1,data:{...f.store.doc.data,dailyLimit:240}});
 const result=await f.tool('plan_apply',p);
 assert.equal(result.state,'review_required');assert.notEqual(result.review.reviewId,p.reviewId);
 assert.equal(f.store.doc.data.dailyLimit,240);assert.equal(f.store.doc.data.tasks.length,0);
});

test('a review stays valid as the same-day schedule clock advances',async()=>{
 const f=await fixture();
 f.store.now=Date.parse('2026-12-23T18:22:00Z');
 f.store.doc.agent.until=f.store.now+3600000;
 f.store.doc.data.tasks=[{id:'late',title:'Existing late booking',area:'عمل',minutes:90,importance:4,doneMinutes:0,due:'2026-12-23'}];
 const fields={changes:[{type:'task',op:'archive',id:'late'}]};
 const p=await f.request(fields);
 f.store.now+=120000;
 const live=await f.preview(fields);
 assert.notEqual(live.reviewId,p.reviewId,'the live forecast must move during this test');
 const waiting=await f.device({op:'reviewGet'});
 assert.equal(waiting.state,'waiting');
 assert.equal(waiting.review.reviewId,p.reviewId);
 await f.device(await f.approval());
 f.store.now+=60000;
 assert.equal((await f.tool('plan_request',p)).state,'approved');
 assert.equal((await f.tool('plan_apply',p)).state,'saved');
 assert.equal(f.store.doc.data.tasks.length,0);
 assert.equal(f.store.doc.planningArchive.length,1);
});
test('a review is invalid after the local day rolls over',async()=>{
 const f=await fixture();
 f.store.now=Date.parse('2026-12-23T20:59:00Z');
 f.store.doc.agent.until=f.store.now+3600000;
 const p=await f.request();
 f.store.now+=120000;
 assert.equal((await f.device({op:'reviewGet'})).state,'stale');
 assert.equal((await f.tool('plan_apply',p)).state,'review_required');
 assert.equal(f.store.doc.version,1);
});

test('older device push preserves category rules when omitted, but explicit empty rules replace them',async()=>{
 const f=await fixture();
 const categoryRules={'عمل':{name:'عمل',minutes:300,days:[0,1,2,3,6],mode:'flexible',from:'2026-12-24',archived:false}};
 await f.device({op:'push',version:1,data:{...f.store.doc.data,categoryRules}});
 const {categoryRules:_ignored,...oldDeviceData}=f.store.doc.data;
 await f.device({op:'push',version:2,data:{...oldDeviceData,dailyLimit:240}});
 assert.deepEqual(f.store.doc.data.categoryRules,categoryRules);
 assert.deepEqual((await f.device({op:'pull',version:2})).data.categoryRules,categoryRules);
 await f.device({op:'push',version:3,data:{...f.store.doc.data,categoryRules:{}}});
 assert.deepEqual(f.store.doc.data.categoryRules,{});
});

test('paired clients preserve public category deletions and protect remote archive references',async()=>{
 const f=await fixture();
 const stored={...f.store.doc.data,cleanCategories:true,hiddenCategories:['أدب']};
 await f.device({op:'push',version:1,data:stored});
 assert.equal((await f.device({op:'pull',version:1})).data.cleanCategories,true);
 const {hiddenCategories:_h,cleanCategories:_c,...old}=f.store.doc.data;
 await f.device({op:'push',version:2,data:old});
 assert.deepEqual(f.store.doc.data.hiddenCategories,['أدب']);
 f.store.doc.planningArchive=[{type:'task',record:{area:'عمل',title:'أرشيف'}}];
 const pulled=await f.device({op:'pull',version:2});
 assert.deepEqual({...pulled.archivedCategories},{'عمل':1});
 await assert.rejects(f.device({op:'push',version:3,data:{...stored,hiddenCategories:['أدب','عمل']}}),/category_referenced/);
 assert.equal(f.store.doc.planningArchive.length,1);
 assert.equal(f.store.doc.version,3);
 await f.device({op:'push',version:3,data:{...stored,hiddenCategories:[]}});
 assert.deepEqual(f.store.doc.data.hiddenCategories,[]);
});
