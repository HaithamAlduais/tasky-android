import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlan,seed,shiftDate} from './model.mjs';
import {workPace} from './time-budget.mjs';
import {chapterOrder} from './work-rules.mjs';
import {compactHandoff} from './exchange.mjs';
const day='2026-12-22',tomorrow=shiftDate(day,1),fri=shiftDate(day,3);
const now=new Date(day+'T06:47:18.706Z');
const base={...seed(),balanced:true,freedom:true,calendarOnly:true,focusDays:{},records:{},tasks:[],goals:[]};
const t=(id,minutes,due,more={})=>({id:String(id),title:'عمل '+id,earliest:day,area:'عمل',importance:4,priority:4,minutes,due,...more});
function run(tasks,extra={}){
 const data={...base,tasks,...extra},original=JSON.stringify(data);
 const plan=makePlan(data,day,now);
 const pace=workPace(data,plan,day);
 const totals=pace.days.slice(3).map(x=>x.done+x.booked);
 assert.equal(JSON.stringify(data),original);
 return {plan,totals,pace,data};
}
test('four days to Friday: spread 20 hours before using overtime; preserve prayer and order',()=>{
 const tasks=Array.from({length:10},(_,i)=>t(i,120,fri,{title:'مراجعة الشابتر '+(i+1),goalId:'g',milestoneId:'m'})).reverse();
 const {plan,totals,pace}=run(tasks,{goals:[{id:'g',title:'دورة',route:'عمل',due:fri,milestones:[{id:'m',title:'الفصول'}]}]});
 assert.deepEqual(totals,[300,300,300,300]);
 assert.deepEqual(pace.suggested.slice(3),totals);
 for(let i=0;i<10;i++){
  const row=plan.tasks[i];
  assert.equal(row.unscheduled,0);
  assert.ok(row.bookings.every(b=>b.minutes>=15));
  if(i)assert.ok(plan.tasks[i-1].bookings.at(-1).endsAt<=row.bookings[0].startsAt);
 }
});
test('normal, rush, necessary extra and reduction are distinct',()=>{
 assert.deepEqual(run([t(1,480,tomorrow)]).totals,[240,240,0,0]);
 assert.deepEqual(run([t(1,600,tomorrow,{urgent:true})]).totals,[300,300,0,0]);
 const {totals,pace,data}=run([t(1,330,day)]);
 assert.deepEqual(totals,[330,0,0,0]);
 assert.equal(pace.days[3].deadlineExtra,30);
 const report=JSON.parse(compactHandoff(data,{},now));
 assert.equal(report.workPace.days.rows[3].at(-1),30);
 const limited=run([t(1,330,day,{urgent:true})],{workReductions:[{id:'r',from:day,until:fri,percent:50}]});
 assert.equal(limited.totals[0],120);
 assert.equal(limited.plan.tasks['1'].unscheduled,210);
 assert.ok(run([t(1,600,undefined,{urgent:true})]).totals.every(v=>v<=300));
});
test('focus and future appointments count once; no five-hour bypass by late work',()=>{
 const fixed=t('f',60,day,{anchor:{start:{id:'clock',minute:600}},fixedDay:day});
 const {plan,totals}=run([fixed,t(1,360,tomorrow)],{focusDays:{[day]:{'عمل':120*60000}}});
 assert.equal(plan.tasks.f.bookings[0].start,600);
 assert.ok(totals.every(n=>n<=300));
 assert.equal(totals[0]+totals[1],540);
});
test('avoid tiny booking before prayer without losing small tasks and final progress',()=>{
 const late=new Date(day+'T08:49:00Z');
 const plan=makePlan({...base,tasks:[t(1,60,day)]},day,late);
 assert.deepEqual(plan.tasks[1].bookings.map(b=>b.minutes),[60]);
 for(const task of [t(1,8,day),t(1,60,day,{doneMinutes:52})]){
  assert.deepEqual(run([task]).plan.tasks[1].bookings.map(b=>b.minutes),[8]);
 }
});
test('chapter inference respects ambiguity, explicit dependencies and earlier deadlines',()=>{
 const c=(i,label,extra)=>t(i,30,fri,{goalId:'g',milestoneId:'m',title:'مراجعة الشابتر '+label,...extra});
 const first=c(1,'الأول'),second=c(2,'٢');
 assert.equal(chapterOrder([second,first]).get('2'),'1');
 assert.equal(chapterOrder([first,second,c(3,'2')]).size,0);
 for(const opts of [{due:day},{dependsOn:'x'},{milestoneId:'other'}])assert.equal(chapterOrder([first,{...second,...opts}]).size,0);
});
