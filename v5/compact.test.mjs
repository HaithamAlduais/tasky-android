import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exampleState,mixed,workload,today,now} from './compact-fixture.mjs';
import {decodePlan,previewPlan,compactHandoff,snapshot} from './exchange.mjs';
import {makePlan} from './model.mjs';
import {alerts} from './manager.mjs';
import {format} from './compact.mjs';
import {planReminders} from '../src/reminders.mjs';
import {freshState} from '../src/state.mjs';
const raw=JSON.stringify,decode=v=>decodePlan(raw(v));
function compare(t,data,a,b){
 assert.deepEqual(decode(a),decode(b));
 let counter=0;
 t.mock.method(crypto,'randomUUID',()=> 'new-id-'+(++counter));
 const project=input=>{
  counter=0;
  const preview=previewPlan(data,raw(input),now);
  const d={...data,...preview.fields},plan=makePlan(d,today,now);
  const state={...freshState(),tasks:d.tasks,goals:d.goals,modules:['worship'],settings:{location:d.city,automaticSchedule:true}};
  return {preview,plan:plan.tasks,calendar:plan.days.map(v=>v.bookings),reminders:planReminders({state,plan,now}),alerts:alerts(d,plan,now),d};
 };
 const first=project(a),second=project(b);
 assert.deepEqual(second,first);
 return first;
}
test('30 tasks, three stages of ten, equivalent expanded values, preview, bookings, alerts and reminders',t=>{
 const {classic,compact}=workload();
 const result=compare(t,exampleState(),classic,compact);
 assert.equal(result.d.tasks.length,35);
 assert.equal(result.d.tasks[5].importance,5);
 assert.equal(result.d.tasks[6].importance,4);
 assert.equal(result.d.tasks[6].due,'2027-01-14');
 assert.ok(result.reminders.length);
});
test('atomic replacement and timing parity including missed recurrence and multiweek reduction',t=>{
 const d=exampleState(),a=mixed(d);
 const b={version:2,batchId:a.batchId,revision:a.revision,changes:[...a.changes,{type:'workReduction',op:'create',set:{from:'2026-12-26',until:'2027-01-15',percent:50}}],
 goals:[{id:'g1',title:'تشغيل نشر الفيديو',area:'عمل',project:'سيلز أب',due:'2026-12-25'}],
 milestones:[{id:'m1',goalId:'g1',title:'النشر يعمل',due:'2026-12-25'}],
 tasks:[{...a.defaults,id:'t1',title:'بناء Agent القنوات',minutes:120,importance:5,notBeforeTime:'08:00'},{...a.defaults,id:'t2',title:'ربط الحساب الشخصي',minutes:60,after:'t1',preferredStart:'19:30'}]};
 const before=raw(d);
 const {preview,d:next,plan,alerts}=compare(t,d,a,b);
 assert.equal(before,raw(d));assert.ok(preview.destructive);
 assert.ok(!next.tasks.some(t=>t.id==='old'));assert.ok(!next.goals.some(g=>g.id==='arch'));
 assert.throws(()=>previewPlan(next,raw(a),now),/مسبق/);
 assert.throws(()=>previewPlan(next,raw({...a,batchId:'other'}),now),/تغيّرت/);
 assert.ok(plan.review.bookings[0].start>=510);
 assert.ok(plan[next.tasks.at(-2).id].bookings[0].start>=480);
 assert.equal(plan.routine.occurrences[today].remaining,40);
 assert.ok(plan.routine.bookings[0].start>=510);
 const out=JSON.parse(compactHandoff(next,{},now));
 assert.equal(out.calendar.length,7);
 assert.equal(out.workReductions[0].weeks.rows[1][3],600);
 assert.ok(out.fixedBeyond.rows.some(r=>r[0]==='2027-02-05'));
 assert.ok(out.shortages.some(r=>r.id==='late'&&r.missing===90));
 assert.ok(alerts.length);
});
test('optional scopes, omitted fields, unknown format and malformed changes fail safely',()=>{
 const d=exampleState(),a=mixed(d);
 const c=JSON.parse(compactHandoff(d,{},now));
 assert.equal(c.people,null);assert.equal(c.money,null);assert.equal(c.health,null);assert.equal(c.notesIncluded,null);
 assert.equal(c.workReductions.length,0);
 assert.ok(!raw(c).includes('تأكيد الموعد'));
 const opt=JSON.parse(compactHandoff(d,{people:true,notes:true},now));
 assert.deepEqual(opt.people.Contacts,[]);assert.ok(raw(opt).includes('تأكيد الموعد'));
 for(const v of [{format:'bad'},{groups:null},{tasks:[['x','bad',0]]},{defaults:{after:'a'}},{defaults:{importance:9}},{tasks:[[null,'bad',60,{id:'bad'}]]},{changes:[{type:'goal',id:'arch',op:'delete'}]},{reduce:[['a','b',77]]}])assert.throws(()=>decode({...a,...v}));
 assert.throws(()=>decode({...a,tasks:[['x','bad',0]]}),/tasks 1.*bad.*minutes/);
 assert.throws(()=>previewPlan(d,raw({...a,tasks:[['x','سيئة',60,{preferredStart:'07:00',notBeforeTime:'08:00'}]]}),now),/tasks 1.*سيئة/);
 const v=decode({format,batchId:'null',defaults:{goalId:'g',due:today},groups:[{defaults:{goalId:null},tasks:[[null,'مستقلة',null,{due:null}]]}]});
 assert.deepEqual(v.tasks,[{title:'مستقلة'}]);
 const legacy=readFileSync(new URL('../Tasky-7.8-Example.json',import.meta.url),'utf8');
 assert.equal(previewPlan(d,legacy,now).fields.workReductions.length,2);
});
