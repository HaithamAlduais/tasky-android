import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan,shiftDate} from './model.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';
import {timedTask} from './freedom.mjs';
const date='2026-12-22';
const base={...seed(),tasks:[],goals:[],freedom:true};
const task={id:'a',area:'عمل',title:'عمل',minutes:60,importance:3,priority:4};
const run=(tasks=[],more={},at='02:00')=>makePlan({...base,...more,tasks},date,new Date(date+'T'+at+':00Z'));
const fixed={...task,anchor:{start:{id:'maghrib:end'}},minutes:120,fixedDay:date};
const repeat={from:date,days:[0,1,2,3,4,5,6]};
test('only qiyam and prayers are preinstalled',()=>{
 for(const d of run().days){
 assert.equal(d.blocks.length,6);assert.equal(d.blocks.filter(b=>b.prayer).length,5);
 assert.ok(d.blocks.find(b=>b.kind==='muhasaba'));
 }
});
test('Riyadh late start preserves progress, prayer and fixed bookings',()=>{
 const p=run([recordTaskMinutes(task,undefined,20,date),{...fixed,id:'b'}],{},'09:35');
 const d=p.days[0];
 assert.equal(p.tasks.a.bookings[0].start,755);
 assert.equal(p.tasks.a.bookings[0].minutes,40);
 assert.equal(p.tasks.b.bookings.length,2);
 assert.equal(p.tasks.b.bookings.reduce((n,b)=>n+b.minutes,0),120);
 for(const b of d.bookings)for(const block of d.blocks)assert.ok(b.end<=block.start||b.start>=block.end)
});
test('contiguous appointment across Isha is rejected, as is a start at adhan',()=>{
 assert.ok(run([{...fixed,contiguous:true}]).tasks.a.unscheduled);
 assert.ok(run([{...fixed,anchor:{start:{id:'fajr'}}}]).tasks.a.unscheduled);
});
test('recurring appointment follows changing Maghrib and excludes completed date',()=>{
 const t={...fixed,fixedDay:undefined,repeat};
 const p=run([t]);
 for(const d of p.days)assert.equal(d.bookings[0].start,d.blocks.find(b=>b.prayer==='maghrib').end);
 const done=run([recordTaskMinutes(t,date,120,date)]);
 assert.equal(done.days[0].bookings.length,0);assert.equal(done.days[1].bookings.length,2);
});
test('natural end calculated from sunset to next fajr, Isha excluded',()=>{
 const t={...fixed,anchor:{...fixed.anchor,end:{id:'night:1/4'}}};
 const p=run([t]),d=p.days[0];
 assert.equal(d.bookings.at(-1).end,d.prayers.maghrib+Math.round((1440+p.days[1].prayers.fajr-d.prayers.maghrib)/4));
 assert.equal(timedTask(t,p,date).minutes,d.bookings.reduce((n,b)=>n+b.minutes,0));
});
test('two categories in an optional period, unassigned work remains free',()=>{
 const window={id:'w',title:'تعلم',window:true,areas:['علم','أدب'],fixedDay:date,anchor:{start:{id:'fajr:end',offset:15},end:{id:'dhuhr'}}};
 const d=run([task,{...task,id:'b',area:'علم'},{...task,id:'c',area:'أدب'}],{windows:[window]}).days[0];
 assert.equal(d.bookings.filter(b=>b.blockId==='w').length,2);
 assert.deepEqual(d.bookings.filter(b=>b.taskId==='a').map(b=>b.minutes),[15,45]);
});
test('light mode honors minimum and never records fictional progress',()=>{
 const p=run([{...task,min:38}],{light:true});
 assert.deepEqual(p.tasks.a.bookings.map(b=>b.minutes),[38,22]);
 assert.equal(p.tasks.a.remaining,60);
});
test('deadlines unlock spare time without crossing sleep quota',()=>{
 const p=run([{...task,minutes:900,due:date}]);
 assert.ok(p.tasks.a.bookings.some(b=>b.automaticReserve));
 assert.equal(p.tasks.a.unscheduled,900-(1440-420-p.days[0].occupied));
});
test('recurring anytime is excluded from timed agenda',()=>assert.equal(run([{...task,anytime:true,repeat}]).days[0].bookings.length,0));
test('deadline inherited from milestone and prerequisites retained',()=>{
 const p=run([task,{...task,id:'b',goalId:'g',milestoneId:'m',dependsOn:'a'}],{goals:[{id:'g',title:'g',milestones:[{id:'m',title:'m',due:date}]}]});
 assert.equal(p.tasks.b.due,date);assert.ok(p.tasks.b.bookings[0].start>=p.tasks.a.bookings[0].end)
});

import {assist} from './freedom.mjs';
test('unique goal match only, median duration stays a suggestion',()=>{
 const goal={id:'g',title:'مئة بائع نشط في سيلزاب',milestones:[{id:'m',title:'تجهيز بيئة العمل'}]};
 const samples=[20,35,200].map(minutes=>({...task,title:'إعلان جديد',completed:true,minutes}));
 const hint=assist('تجهيز إعلان سيلزاب',[goal],samples,'عمل',date);
 assert.equal(hint.match.m.id,'m');assert.equal(hint.minutes,35);
 assert.equal(assist('اعلان سيلزاب',[goal,goal],samples,'عمل',date).match,null);
});
