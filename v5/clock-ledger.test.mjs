import test from 'node:test';
import assert from 'node:assert/strict';
import {startFocusSession,addFocusTimers,pauseFocusSession,resumeFocusSession,extendFocusTimer,focusSessionView} from '../src/focus-session.mjs';
import {seed,makePlan,shiftDate} from './model.mjs';
import {transition,focusClock,elapsedDay,capSession,initializeClock,worshipSpans} from './clock-ledger.mjs';
import {restBalance,timeBudget} from './time-budget.mjs';
import {saveTimer} from './learning.mjs';
import {fromProfile,toProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
const day='2026-12-21',ms=60000,at=(h,m=0)=>Date.parse(day+'T00:00:00+03:00')+(h*60+m)*ms;
const timers=[{taskId:'a',title:'تصوير',minutes:60,done:0},{taskId:'b',title:'شرح',minutes:60,done:0}];
const base=initializeClock({...seed(),balanced:true,calendarOnly:true,freedom:true,demo:false,onboarded:true,goals:[],tasks:timers.map((v,i)=>({id:v.taskId,area:i?'علم':'عمل',title:v.title,minutes:60,doneMinutes:0,priority:4,importance:3}))},at(8));
const act=(d,activeSession,n)=>transition(d,{activeSession},n);
const begin=(d=base,list=timers,n=at(8),cycle=false)=>act(d,startFocusSession(list,{now:n,cycle}),n);
const clock=(d,n)=>focusClock(d,n);
const sum=(d,n)=>elapsedDay(d,day,clock(d,n));
const run=(d,n)=>makePlan(d,day,new Date(n));
test('midnight through 08:00 subtracts only actual worship, health counters and future bookings never debit rest',()=>{
 const p=run(base,at(8));
 const n=p.days[0].blocks.filter(b=>b.start<480).reduce((x,b)=>x+b.end-b.start,0);
 const r=restBalance(base,p,day,480);
 assert.equal(r.balance,720-(480-n));
 const d={...base,records:{[day]:{sleep:7,napMinutes:20,mealMinutes:50,restOther:120}},training:{[day]:{finished:true,duration:90}}};
 assert.equal(restBalance(d,run(d,at(8)),day,480).balance,r.balance);
 assert.equal(sum(d,at(0)).rest,0);
 assert.equal(sum(d,at(23,59)).rest,1439-sum(d,at(23,59)).worship);
 assert.equal(restBalance(d,run(d,at(23,59)),day,1439).remaining,0);
});
test('a manual check and a partial progress log never count as focused work',()=>{
 const d={...base,tasks:[{...base.tasks[0],completed:true,completedDay:day,doneMinutes:60,progressLog:[{day,minutes:60}]},{...base.tasks[1],doneMinutes:25,progressLog:[{day,minutes:25}]}]};
 const p=run(d,at(8));
 assert.equal(timeBudget(d,p,day).done,0);assert.equal(timeBudget(d,p,day).rows[0].count,1);
 assert.equal(p.tasks.b.remaining,35);
 assert.equal(sum(d,at(8)).focus,0);
});
test('two timers give full progress to each but only one elapsed charge even after a restart',()=>{
 let d=begin();
 d=fromProfile(JSON.parse(JSON.stringify(toProfile(freshState(),d))));
 assert.equal(sum(d,at(8,30)).focus,30);
 const view=focusSessionView(d.activeSession,at(8,30));
 d=transition(d,{tasks:d.tasks.map((t,i)=>saveTimer(t,view.timers[i],{today:day,zone:'Asia/Riyadh',solo:false})),activeSession:null},at(8,30));
 assert.deepEqual(d.tasks.map(t=>t.doneMinutes),[30,30]);
 for(const unit of ['day','week','month','year']){
  const b=timeBudget(d,run(d,at(8,30)),day,unit);
  assert.equal(b.done,30);assert.deepEqual(b.rows.slice(0,2).map(r=>r.done),[15,15]);
 }
 assert.equal(sum(d,at(8,45)).rest,sum(base,at(8)).rest+15);
 assert.equal(sum({...d,tasks:[]},at(8,45)).focus,30);
});
test('two work tasks do not double work, later joining timer shares only its overlap',()=>{
 const same=begin({...base,tasks:base.tasks.map(t=>({...t,area:'عمل'}))});
 assert.equal(clock(same,at(8,30)).minutes[day]['عمل'],30);
 let d=begin(base,[timers[0]]);
 d=act(d,addFocusTimers(d.activeSession,[timers[1]],at(8,10)),at(8,10));
 assert.deepEqual(clock(d,at(8,30)).minutes[day],{'عمل':20,'علم':10});
 assert.deepEqual(focusSessionView(d.activeSession,at(8,30)).timers.map(t=>t.elapsedMinutes),[30,20]);
 assert.equal(sum(d,at(9,20)).focus,70);
 assert.deepEqual(clock(d,at(9,20)).minutes[day],{'عمل':35,'علم':35});
});
test('Pomodoro, pauses, extensions, expiration and same checkpoint all respect real elapsed time',()=>{
 let d=begin(base,[timers[0]],at(8),true);
 assert.equal(sum(d,at(8,29)).focus,25);
 d=act(d,pauseFocusSession(d.activeSession,at(8,35)),at(8,35));
 assert.equal(sum(d,at(8,40)).focus,30);
 d=act(d,resumeFocusSession(d.activeSession,at(8,40)),at(8,40));
 assert.equal(sum(d,at(9,20)).focus,60);
 d=act(d,extendFocusTimer(d.activeSession,'a',undefined,5,at(9,20)),at(9,20));
 assert.equal(sum(d,at(9,25)).focus,65);
 d=act(d,null,at(9,25));assert.equal(sum(d,at(10)).focus,65);
});
test('unattended app pauses at first prayer with no double counting, including during prayer',()=>{
 const d=begin(base,[timers[0]],at(11,40));
 const stop=d.activeSession.stopAt,minutes=(stop-at(11,40))/ms;
 assert.ok(minutes>0&&minutes<30);
 assert.equal(sum(d,stop+10*ms).focus,minutes);
 assert.equal(sum(d,stop+10*ms).rest,sum(d,stop).rest);
 assert.equal(focusSessionView(capSession(d,at(15)),at(15)).timers[0].elapsedMinutes,minutes);
 const inside=begin(base,timers,stop+ms);
 assert.ok(inside.activeSession.prayerPause);assert.equal(sum(inside,at(15)).focus,0);
});
test('midnight splits real focus across two local days and resets the pool',()=>{
 const d=begin(base,[timers[0]],at(23,45));
 const c=clock(d,at(24,25));
 assert.equal(c.minutes[day]['عمل'],15);
 const next=elapsedDay(d,shiftDate(day,1),c);
 assert.equal(next.focus,25);assert.equal(next.rest,0);
});
test('prayer intervals match actual calendar, including summer and winter qiyam',()=>{
 for(const date of ['2026-12-21','2027-06-21']){
  const start=Date.parse(date+'T00:00:00+03:00');
  const p=makePlan(base,date,new Date(start)).days[0];
  const w=worshipSpans(base,date).filter(([a,b])=>b>start&&a<start+86400000);
  for(const b of p.blocks)assert.ok(w.some(([x,y])=>x<=start+b.start*ms&&y>=start+b.end*ms));
  assert.equal(sum(base,at(4)).rest,sum(base,at(5)).rest);
 }
});

