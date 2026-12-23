import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlan,seed} from './model.mjs';
import {previewPlan,snapshot} from './exchange.mjs';
import {revisions} from './mutations.mjs';
import {waitingFor,shortages} from './work-rules.mjs';
import {choices,outlook} from './manager.mjs';
import {timeBudget} from './time-budget.mjs';
import {startFocusSession} from '../src/focus-session.mjs';
import {transition} from './clock-ledger.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';
const day='2026-12-21',at=(hours,minutes=0)=>new Date(Date.UTC(2026,11,21,hours-3,minutes));
const base={...seed(),tasks:[],goals:[],focusDays:{},calendarOnly:true,balanced:true,freedom:true,demo:false,records:{}};
const a={area:'عمل',title:'تجهيز',id:'a',minutes:60,priority:4,importance:3};
const b={...a,id:'b',title:'التسليم',dependsOn:'a',due:day,minutes:30};
const fixed={...a,fixedDay:day,priority:3,anchor:{start:{id:'clock',minute:480}}};
const add=(d,obj)=>previewPlan(d,JSON.stringify(obj),at(8));
const run=(d,now=at(8))=>makePlan(d,day,now);
test('shortfall of dependent rescues longer predecessor without rewriting records',()=>{
 const d={...base,tasks:[{...a,minutes:270},b]};
 const before=JSON.stringify(d);
 const p=run(d);
 assert.equal(p.tasks.b.unscheduled,0);
 assert.equal(p.tasks.a.bookings.at(-1).day,day);
 assert.ok(p.tasks.b.bookings[0].start>=p.tasks.a.bookings.at(-1).end);
 assert.equal(JSON.stringify(d),before);
 assert.equal(waitingFor(d,b,day,p).task,a.title);
 assert.ok(choices(d,p,day,481).every(v=>v.task.id!=='b'));
 const reduced={...d,workReductions:[{from:day,until:day,percent:50,id:'r'}]};
 const q=run(reduced);
 assert.ok(shortages(reduced,q).some(r=>r.id==='b'));
 assert.equal(outlook(reduced,q,'a').last,null);
});
test('fixed time is preserved but only future time is booked and snapshot never recommends elapsed reservation',()=>{
 const d={...base,tasks:[fixed]};
 for(const [hour,minute,left] of [[7,30,60],[8,20,40],[9,30,0]]){
  const now=at(hour,minute),p=run(d,now),s=snapshot(d,{},now);
  assert.equal(p.days[0].bookings[0].start,480);
  assert.equal(timeBudget(d,p,day).booked,left);
  assert.equal(s.summary.timeBudget.today.booked,left);
  assert.equal(s.summary.timeBudget.today.done,0);
  if(!left)assert.equal(s.sections[2][1][0].nextBooking,undefined);
 }
});
test('live dual focus changes planned remainder without committing progress or duplicating time',()=>{
 const d={...base,tasks:[a,{...a,id:'c',title:'تعلم',area:'علم'}]};
 const activeSession=startFocusSession(d.tasks.map(t=>({taskId:t.id,title:t.title,minutes:60,done:0})),{now:+at(8)});
 const active=transition(d,{activeSession},+at(8));
 const s=snapshot(active,{},at(8,20));
 assert.equal(s.summary.timeBudget.week.done,20);
 assert.equal(s.summary.timeBudget.week.booked,80);
 for(const t of s.sections[2][1]){
  assert.equal(t.credited,0);assert.equal(t.liveUnconfirmed,20);assert.equal(t.planningRemaining,40);
 }
 assert.equal(s.summary.nextCandidate,undefined);
});
test('automatic extra capacity and transfers are distinct subsets of booked, never added on top',()=>{
 const d={...base,tasks:[{...a,urgent:true,due:day,minutes:600}]};
 const s=snapshot(d,{},at(8,20)),r=s.summary.timeBudget.week.rows[0];
 assert.equal(r.booked,600);assert.ok(r.borrowed>0&&r.reserve>0);
 assert.equal(r.gap,r.target-600);
 const bookings=s.sections[4][1][0].bookings;
 assert.equal(bookings.reduce((n,b)=>n+b[4],0),r.reserve);
 assert.equal(bookings.reduce((n,b)=>n+b[5],0),r.borrowed);
});
test('edits preserve partial occurrences and reject contradictory plans atomically',()=>{
 const series=recordTaskMinutes({...a,repeat:{from:day,days:[1,3]}},day,20,day);
 const d={...base,tasks:[series]};
 const update=set=>add(d,{version:2,batchId:'x',revision:revisions(d).revision,changes:[{op:'update',type:'task',id:'a',set}]});
 assert.throws(()=>update({repeatDays:[3]}),/تقدم/);
 assert.throws(()=>update({minutes:10}));
 assert.equal(update({importance:5}).fields.tasks[0].occurrenceProgress[day].doneMinutes,20);
 assert.throws(()=>add(base,{title:'فارغة',earliest:day,repeatDays:[3],repeatUntil:day}),/تكرار/);
 assert.throws(()=>add(base,{title:'جمع',start:'08:00',preferredStart:'08:00'}));
 assert.equal(d.tasks[0].occurrenceProgress[day].doneMinutes,20);
});
test('a later recurring occurrence can be short even when the first fits',()=>{
 const d={...base,tasks:[{...a,repeat:{from:day,days:[1,2],until:'2026-12-22'}}],workReductions:[{from:'2026-12-22',until:'2026-12-22',percent:100,id:'r'}]};
 const s=snapshot(d,{},at(8));
 assert.equal(s.summary.deadlineShortfalls[0].day,'2026-12-22');
 assert.deepEqual(s.summary.unplacedIds,['a']);
 assert.equal(s.sections[2][1][0].status,'unplaced or partial');
});
