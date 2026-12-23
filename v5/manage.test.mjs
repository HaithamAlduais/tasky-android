import test from 'node:test';
import assert from 'node:assert/strict';
import {changeArea,saveRecord,removeBlock,nextBlockDay,categoryUse} from './manage.mjs';
import {seed,makePlan} from './model.mjs';
import {toProfile,fromProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
import {snapshot} from './exchange.mjs';
const today='2026-12-20',now=new Date(today+'T01:00Z');
const block={id:'w',title:'استديو',window:true,earliest:today,repeat:{from:today,days:[0,1,2,3,4,5,6]},anchor:{start:{id:'fajr:end'},end:{id:'dhuhr'}},areas:['إنتاج','عمل']};
const task={id:'t',area:'إنتاج',title:'تصوير',minutes:60,doneMinutes:20,importance:4,priority:4,goalId:'g',milestoneId:'m',notes:'keep'};
const goal={id:'g',route:'إنتاج',title:'برنامج',due:'2027-02-20',milestones:[{id:'m',title:'الحلقة الأولى',due:'2027-01-05'}]};
const data={...seed(),goals:[goal],tasks:[task],windows:[block],customAreas:['إنتاج'],areaBlocks:{'إنتاج':['app1'],'عمل':['app2']},freedom:true,calendarOnly:true,onboarded:true,demo:false};
const plan=d=>makePlan(d,today,now);

test('direct goal edits preserve IDs, validate milestone dates and update primary task area',()=>{
 const target={kind:'goal',id:'g'};
 const draft={title:'برنامج جديد',project:'المكتبة',due:'2027-03-01',notes:'أفكار',area:'علم'};
 const n=saveRecord(data,target,draft,today);
 assert.equal(n.goals[0].title,draft.title);assert.equal(n.goals[0].project,draft.project);
 assert.equal(n.tasks[0].area,'علم');assert.equal(n.tasks[0].doneMinutes,20);
 assert.equal(n.goals[0].milestones[0].id,'m');assert.equal(n.goals[0].notes,draft.notes);
 assert.throws(()=>saveRecord(data,target,{...draft,due:'2027-01-01'},today));
 assert.equal(goal.title,'برنامج');assert.equal(task.area,'إنتاج');
});
test('direct milestone edits are parent scoped and support clearing deadlines',()=>{
 const other={...goal,id:'other'};
 const target={kind:'stage',id:'m',goalId:'g'};
 const n=saveRecord({...data,goals:[goal,other]},target,{title:'مقدمة',due:'',notes:'نص'},today);
 assert.equal(n.goals[1],other);assert.equal(n.goals[0].milestones[0].due,'');
 assert.equal(n.goals[0].milestones[0].notes,'نص');assert.equal(n.tasks[0].milestoneId,'m');
 assert.throws(()=>saveRecord(data,target,{title:'مقدمة',due:'2027-02-21'},today));
 assert.throws(()=>saveRecord({...data,tasks:[{...task,due:'2027-01-04'}]},target,{title:'مقدمة',due:'2027-01-03'},today));
});
test('rename carries focus rules, blocks and links through Android storage and export',()=>{
 const next=changeArea(data,'إنتاج','تصوير');
 const phone=fromProfile(toProfile(freshState(),next));
 assert.deepEqual(phone.areaBlocks['تصوير'],['app1']);assert.equal(phone.areaBlocks['إنتاج'],undefined);
 assert.equal(phone.tasks[0].area,'تصوير');assert.equal(phone.goals[0].route,'تصوير');
 assert.deepEqual(phone.windows[0].areas,['تصوير','عمل']);
 assert.equal(plan(phone).tasks.t.bookings[0].blockId,'w');
 assert.ok(snapshot(phone,{},now).summary.categories.includes('تصوير'));
 assert.equal(categoryUse(next,'إنتاج').tasks.length,0);
});
test('category removal requires a valid destination and removes duplicate block memberships',()=>{
 assert.throws(()=>changeArea(data,'إنتاج','',true));
 assert.throws(()=>changeArea(data,'إنتاج','غير موجود',true));
 const merged=changeArea(data,'إنتاج','عمل',true);
 assert.deepEqual(merged.customAreas,[]);assert.deepEqual(merged.windows[0].areas,['عمل']);
 assert.equal(merged.tasks[0].goalId,'g');assert.equal(merged.tasks[0].notes,'keep');assert.equal(merged.tasks[0].doneMinutes,20);
 assert.deepEqual(merged.areaBlocks['عمل'],['app2']);
 assert.equal(merged.goals[0].route,'عمل');
 const family=changeArea(data,'إنتاج','علاقات',true);
 assert.equal(family.goals[0].route,'عائلتي');assert.equal(family.tasks[0].area,'علاقات');
});
test('protect built-ins, duplicates and colliding goal names',()=>{
 assert.throws(()=>changeArea(data,'عمل','',true));assert.throws(()=>changeArea(data,null,'  إنتاج '));
 assert.throws(()=>changeArea({...data,goals:[goal,{...goal,id:'g2',route:'عمل'}]},'إنتاج','عمل',true));
 assert.throws(()=>changeArea(data,'إنتاج','__proto__'));
 const extra=changeArea(data,null,'أبحاث');assert.deepEqual(changeArea(extra,'أبحاث','',true).customAreas,['إنتاج']);
});
test('removing one or all blocks reflows tasks and preserves prayer and fixed times',()=>{
 const fixed={...task,id:'fixed',goalId:'',milestoneId:'',minutes:25,doneMinutes:0,fixedDay:today,anchor:{start:{id:'maghrib:end'}}};
 const original={...data,tasks:[task,fixed]};
 const skip=removeBlock(original,'w',today);
 assert.equal(nextBlockDay(skip.windows[0],today),'2026-12-21');
 assert.throws(()=>removeBlock(skip,'w',today));assert.throws(()=>removeBlock(data,'prayer:fajr'));
 const cleared=removeBlock(original,'w');
 const before=plan(original),after=plan(cleared);
 assert.equal(before.tasks.t.bookings[0].blockId,'w');assert.notEqual(after.tasks.t.bookings[0].blockId,'w');
 assert.equal(after.tasks.t.remaining,40);
 assert.equal(after.tasks.fixed.bookings[0].start,before.tasks.fixed.bookings[0].start);
 assert.deepEqual(after.days[0].blocks.filter(b=>b.prayer),before.days[0].blocks.filter(b=>b.prayer));
 assert.equal(cleared.tasks,original.tasks);
});
