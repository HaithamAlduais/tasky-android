import test from 'node:test';
import assert from 'node:assert/strict';
import {capture} from './capture.mjs';
import {saveTimer,evidence,learnedMinutes,cadence,nextHabit,learnedParent,lighterToday,productiveTime,safeChange} from './learning.mjs';
import {makePlan,seed,shiftDate} from './model.mjs';
import {startFocusSession,focusSessionView,extendFocusTimer,pauseFocusSession,resumeFocusSession} from '../src/focus-session.mjs';
import {toProfile,fromProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
const today='2026-12-20',zone='Asia/Riyadh',base={...seed(),freedom:true,tasks:[],goals:[]};
const task={title:'تصوير المنتج',area:'عمل',id:'x',minutes:30,doneMinutes:0};
function finish(t,day,n=50,h=9,solo=true){
 const timer={taskId:t.id,startedAt:Date.parse(day+'T'+String(h).padStart(2,'0')+':00:00+03:00'),elapsedMinutes:n,done:0};
 return saveTimer(t,timer,{today:day,zone,early:true,solo});
}
const past=Array.from({length:3},(_,i)=>finish({...task,id:'past'+i},shiftDate(today,-i-1)));
const run=(tasks,extra={})=>makePlan({...base,tasks,...extra},today,new Date(today+'T02:00Z'));
test('extended timer: real 50 vs credited 30, Pomodoro and pause excluded',()=>{
 const now=Date.parse(today+'T06:00Z');
 let s=startFocusSession([{taskId:'x',minutes:30,done:0}],{now,cycle:true});
 for(let i=0;i<4;i++)s=extendFocusTimer(s,'x',undefined,5,now);
 s=resumeFocusSession(pauseFocusSession(s,now+600000),now+900000);
 const timer=focusSessionView(s,now+60*60000).timers[0];
 const saved=saveTimer(task,timer,{zone,today});
 assert.equal(saved.doneMinutes,30);assert.equal(evidence([saved])[0].actual,50);
 assert.equal(saveTimer(saved,timer,{zone,today}),saved);
});
test('sum partial sessions, exclude manual completion and concurrent samples',()=>{
 const startedAt=Date.parse(today+'T06:00Z');
 const part=saveTimer(task,{elapsedMinutes:15,startedAt,done:0},{today,zone});
 assert.equal(evidence([part]).length,0);
 assert.equal(evidence([{...part,completed:true}]).length,0);
 const full=saveTimer(part,{elapsedMinutes:22,startedAt,done:15},{today,zone});
 assert.equal(evidence([full])[0].actual,37);
 assert.equal(evidence([finish(task,today,30,9,false)]).length,0);
 assert.equal(evidence([finish(task,today,15)])[0].actual,15);
});
test('separate recurring evidence and Android round trip',()=>{
 let t={...task,repeat:{days:[0,1,2,3,4,5,6],from:today}};
 for(const n of [0,1]){const day=shiftDate(today,n);t=saveTimer(t,{elapsedMinutes:40,done:0,startedAt:Date.parse(day),occurrenceDay:day},{today:day,zone})}
 const data=fromProfile(toProfile(freshState(),{...base,tasks:[t],onboarded:true}));
 assert.equal(evidence(data.tasks).length,2);
 assert.equal(learnedMinutes(task,data.tasks),40);
});
test('learn duration from similar action, ignore outlier, respect explicit time',()=>{
 const tasks=[...past,finish({...task,id:'large'},today,200)];
 const predict=title=>capture({title,today,goals:[],tasks}).fields.minutes;
 assert.equal(predict('تصوير جديد'),50);
 assert.equal(predict('تصوير ٢٠ دقيقة'),20);
 assert.equal(learnedMinutes({...task,area:'صحة'},tasks),undefined);
});
test('repetition needs distinct dates, avoids duplicate commitment',()=>{
 assert.equal(nextHabit(past,today).pattern.days.length,7);
 assert.equal(nextHabit([...past,task],today),undefined);
 assert.equal(cadence(task,[past[0],past[0],past[1]],today),undefined);
 const weekly=past.map((x,i)=>({...x,completedDay:shiftDate(today,-7*(i+1))}));
 assert.deepEqual(cadence(task,weekly,today).days,[0]);
});
test('learn sequence from repeated recording to editing, require a unique parent',()=>{
 const old=[1,2].flatMap(i=>[{...task,id:'p'+i,title:'تسجيل '+i,completed:true},{...task,id:'m'+i,title:'مونتاج '+i,dependsOn:'p'+i,completed:true}]);
 const target={...task,title:'مونتاج فيديو',id:'m'},current={...task,title:'تسجيل فيديو'};
 assert.equal(learnedParent(target,old),undefined);
 assert.equal(learnedParent(target,[...old,current]),current);
 assert.equal(learnedParent(target,[...old,current,{...current,id:'other'}]),undefined);
});
test('time preference from saved local starts, respects prayers and fixed tasks',()=>{
 assert.equal(productiveTime(task,evidence(past),zone),540);
 assert.equal(productiveTime(task,evidence(past),'Europe/London'),undefined);
 assert.equal(run([...past,task]).tasks.x.bookings[0].start,540);
 assert.equal(run([...past,{...task,urgent:true}]).tasks.x.bookings[0].learnedTime,undefined);
 const fixed={...task,id:'other',anchor:{start:{id:'clock',minute:540}},fixedDay:today};
 assert.notEqual(run([...past,task,fixed]).tasks.x.bookings[0].start,540);
 const noon=past.map((t,i)=>finish({...task,id:t.id},shiftDate(today,-i-1),30,12));
 assert.notEqual(run([...noon,task]).tasks.x.bookings[0].start,720);
});
test('relief requires a simulation that saves time without deadline losses',()=>{
 const tasks=Array.from({length:5},(_,i)=>({...task,id:'b'+i,minutes:100}));
 const normal=run(tasks),light=run(tasks,{lightDay:today});
 assert.ok(lighterToday(normal,today,()=>light)>0);
 assert.equal(lighterToday(run([task]),today,()=>{throw Error('not busy')}),undefined);
 const due=tasks.map(t=>({...t,due:today}));
 assert.equal(safeChange(run(due),run(due,{lightDay:today}),true),false);
 assert.equal(lighterToday(run(due),today,()=>run(due,{lightDay:today})),undefined);
});

import {minutesLogged} from './week.mjs';
test('weekly effort uses actual time without modifying completion or undo records',()=>{
 for(const elapsed of [18,50]){
  const completed=finish(task,today,elapsed);
  assert.equal(minutesLogged(completed,today,today),elapsed);
  assert.equal(completed.doneMinutes,30);
  assert.equal(completed.progressLog[0].minutes,30);
 }
});
test('stronger efficiency beats a slower time cluster and uses local wall time',()=>{
 const faster=past.map((t,i)=>finish({...task,id:'fast'+i},shiftDate(today,-i-4),20,14));
 const samples=evidence([...faster,...past]);
 assert.equal(productiveTime(task,samples,zone),840);
 assert.equal(productiveTime({...task,urgent:true},samples,zone),undefined);
 assert.equal(productiveTime(task,samples.slice(0,2),zone),undefined);
});
test('inferred sequence from repeated dated independent completions in each project',()=>{
 const history=[1,2].flatMap(i=>[
  {...task,goalId:'g'+i,id:'a'+i,title:'تسجيل الدرس',completed:true,completedDay:'2026-12-12'},
  {...task,goalId:'g'+i,id:'b'+i,title:'مونتاج الدرس',completed:true,completedDay:'2026-12-13'}]);
 const parent={...task,goalId:'g3',title:'تسجيل الدرس'};
 assert.equal(learnedParent({...task,id:'child',title:'مونتاج الدرس',goalId:'g3'},[...history,parent]),parent);
});
