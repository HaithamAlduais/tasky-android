import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from './model.mjs';
import {shared,restoreShared} from './cloud-contract.mjs';
import {planningHandler} from './planning-tools.mjs';
const now=new Date('2026-12-20T02:00Z');
const copy=x=>JSON.parse(JSON.stringify(x));
const yes=({reviewId,destructive,removals})=>({accepted:true,reviewId,destructive,removals});
const context='tasky_planning_context',preview='tasky_plan_preview',apply='tasky_plan_apply';
function setup(overrides={}){
 const s={writes:0,doc:{version:1,agent:{hash:'mock',until:Infinity},data:shared({...seed(),tasks:[],goals:[],entries:[{title:'PRIVATE'}],planningMemory:[{text:'PRIVATE'}]})}};
 const options={id:'main',hash:'mock',clock:()=>now,consent:()=>true,confirm:yes,
  model:d=>({...d,calendarOnly:true,demo:false,onboarded:true,freedom:true,balanced:true,weeklyQuran:true}),
  validate:shared,load:async()=>({doc:structuredClone(s.doc),etag:String(s.doc.version)}),
  write:async(id,doc,e)=>{assert.equal(id,'main');assert.equal(e,String(s.doc.version));s.writes++;s.doc=structuredClone(doc);s.doc.data=copy(doc.data)},
  ...overrides};
 const run=planningHandler(options);
 s.call=async(name,args)=>JSON.parse((await run({name,arguments:args})).content[0].text);
 s.plan=async(fields,batchId='one')=>s.call(preview,{batch:{version:2,revision:(await s.call(context)).summary.revision,batchId,...fields}});
 s.save=({batch,review})=>s.call(apply,{batch,reviewId:review.reviewId});
 return s;
}
const fields={goals:[{id:'g',title:'مشروع تجريبي',area:'عمل',notes:'هدف'}],
 milestones:[{goalId:'g',id:'m',title:'مرحلة اختبار'}],
 tasks:[{id:'a',title:'تصميم تجريبي',minutes:30,area:'عمل',goalId:'g',milestoneId:'m',notes:'ملاحظة'},
 {title:'تنفيذ تجريبي',minutes:20,area:'عمل',after:'a'}]};
test('synthetic owner review, sync projection, edits, replay, archive and delete',async()=>{
 const s=setup();
 const p=await s.plan(fields);
 assert.equal(s.writes,0);assert.ok(p.review.schedule.length);
 assert.equal((await s.save(p)).state,'saved');
 assert.equal((await s.save(p)).state,'already_saved');assert.equal(s.writes,1);
 const c=await s.call(context);
 assert.ok(!JSON.stringify(c).includes('PRIVATE'));
 const [a,b]=c.tasks,g=c.goals[0],m=g.milestones[0];
 assert.equal(b.after,a.id);assert.equal(a.notes,'ملاحظة');
 const edit=await s.plan({changes:[
 {op:'update',type:'goal',id:g.id,set:{notes:'تعديل الهدف'}},
 {op:'update',type:'milestone',goalId:g.id,id:m.id,set:{notes:'تعديل المرحلة'}},
 {op:'update',type:'task',id:b.id,set:{after:null,notes:'تعديل',importance:5,due:'2026-12-24',preferredStart:'08:00',repeatDays:[1,2]}},
 {op:'create',type:'workReduction',set:{from:'2026-12-21',until:'2026-12-23',percent:50}}],
 settings:{weekTargets:{'عمل':1100},dailyCaps:{'عمل':220},lightToday:true}},'two');
 assert.equal((await s.save(edit)).state,'saved');
 const d=await s.call(context);
 assert.equal(d.tasks[1].after,undefined);assert.equal(d.tasks[1].importance,5);assert.equal(d.tasks[1].notes,'تعديل');
 assert.equal(d.goals[0].milestones[0].notes,'تعديل المرحلة');assert.equal(d.goals[0].notes,'تعديل الهدف');
 assert.equal(d.settings.weekTargets['عمل'],1100);assert.equal(d.summary.workReductions[0].percent,50);
 assert.equal(s.doc.data.tasks[1].preferredStart,'08:00');
 assert.equal(s.doc.data.tasks[1].due,'2026-12-24');
 assert.ok(s.doc.data.tasks[1].repeat);
 const app=restoreShared({local:'unchanged'},s.doc.data);
 assert.equal(app.local,'unchanged');assert.equal(app.tasks.length,2);assert.equal(app.entries[0].title,'PRIVATE');
 if(process.env.TASKY_UI_FIXTURE){
  const {writeFileSync}=await import('node:fs');writeFileSync(process.env.TASKY_UI_FIXTURE,JSON.stringify({...seed(),...app,entries:[],demo:false,onboarded:true,firstRun:false}));
 }
 const del=await s.plan({changes:[{type:'task',op:'archive',id:a.id},{type:'task',op:'delete',id:b.id,policy:'series'}]},'three');
 assert.equal(del.review.removals.length,2);assert.equal((await s.save(del)).state,'saved');
 assert.equal(s.doc.data.tasks.length,0);assert.equal(s.doc.planningArchive[0].record.notes,'ملاحظة');
});
test('a general confirmation cannot authorize cascading removal',async()=>{
 const s=setup({confirm:r=>({accepted:true,reviewId:r.reviewId})});
 await s.save(await s.plan(fields));
 const goal=s.doc.data.goals[0];
 const p=await s.plan({changes:[{type:'goal',op:'delete',id:goal.id,policy:'all'}]},'remove');
 assert.ok(p.review.removals.includes('task/'+s.doc.data.tasks[0].id));
 await assert.rejects(s.save(p),/confirmation/);
 assert.equal(s.writes,1);assert.equal(s.doc.data.tasks.length,2);
});
test('storage loss is never reported as verified, a revoked grant stops commit',async()=>{
 const lost=setup({write:async()=>{}});
 assert.equal((await lost.save(await lost.plan(fields))).state,'verify_again');
 const s=setup({confirm:r=>{delete s.doc.agent;return yes(r)}});
 await assert.rejects(s.save(await s.plan(fields)),/authorized/);assert.equal(s.writes,0);
});
test('a phone edit invalidates a review and preserves progress and new notes',async()=>{
 const s=setup();
 await s.save(await s.plan(fields));
 const t=s.doc.data.tasks[0];
 const p=await s.plan({changes:[{op:'update',type:'task',id:t.id,set:{importance:5}}]},'edit');
 t.notes='تعديل الهاتف';t.doneMinutes=10;s.doc.version++;
 const fresh=await s.save(p);assert.equal(fresh.state,'review_required');
 assert.notEqual(fresh.review.reviewId,p.review.reviewId);assert.equal(s.writes,1);
 assert.equal((await s.save(fresh)).state,'saved');
 assert.equal(s.doc.data.tasks[0].doneMinutes,10);assert.equal(s.doc.data.tasks[0].notes,'تعديل الهاتف');
});
test('deny missing consent, wrong agent, user text flag, invalid scope and invalid budget',async()=>{
 assert.throws(()=>setup({id:'other'}));
 for(const opt of [{consent:undefined},{hash:'desktop'}])await assert.rejects(setup(opt).call(context),/authorized/);
 const s=setup({confirm:undefined});
 await assert.rejects(s.call(apply,{batch:{},approved:true,reviewId:'x'}));
 await assert.rejects(s.plan({changes:[{type:'entry',op:'delete',id:'1'}]}),/scope/);
 await assert.rejects(s.plan({settings:{weekTargets:{'عمل':2500}}}),/budget/);
 await assert.rejects(s.save(await s.plan({settings:{dailyLimit:240}})),/confirmation/);
 assert.equal(s.writes,0);
});
test('stale review, changed request, race during confirmation and storage conflict cannot write',async()=>{
 const s=setup({confirm:r=>{s.doc.version++;return yes(r)}});
 const p=await s.plan(fields);
 const changed=copy(p);changed.batch.tasks[0].minutes++;
 assert.equal((await s.save(changed)).state,'review_required');
 assert.equal((await s.save(p)).state,'review_required');
 const newer=await s.save(p);assert.notEqual(newer.review.reviewId,p.review.reviewId);assert.equal(s.writes,0);
 const conflict=setup({write:async()=>{throw Object.assign(Error(),{httpStatus:409})}});
 assert.equal((await conflict.save(await conflict.plan(fields))).state,'review_required');
});
