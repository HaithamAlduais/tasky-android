import {workCeiling,returnedMinutes,percentOn,reducedDay} from './work-rules.mjs';
import {elapsedDay} from './clock-ledger.mjs';
import {weekStartFor,shiftDate} from '../src/schedule.mjs';
import {categoryRule,categoryWeek} from './category-planning.mjs';
import {effortLogs} from './learning.mjs';

export const weeklyMinutes={'عمل':1200,'علم':360,'علاقات':840};
export const flexibleRelationships=data=>data.weekTargets?.['علاقات']===0;
export const budgetArea=(data,area)=>flexibleRelationships(data)&&area==='علاقات'?'أخرى':area;
export const targetFor=(data,a)=>categoryRule(data,a)?categoryWeek(categoryRule(data,a)):data.weekTargets?.[a]??weeklyMinutes[a]??0;
export const monthLimit=(data,a,days)=>flexibleRelationships(data)&&a==='علاقات'?0:data.monthCaps?.[a]||Math.ceil(targetFor(data,a)*days/7);
export const normalDaily=(data,area)=>categoryRule(data,area)?(categoryRule(data,area).archived?Infinity:categoryRule(data,area).minutes):flexibleRelationships(data)&&area==='علاقات'?Infinity:data.dailyCaps?.[area]||({'عمل':240,'علم':60,'علاقات':120}[area]||Infinity);
export function span(today,unit){
 const start=unit==='week'?weekStartFor(today,6):unit==='month'?today.slice(0,7)+'-01':unit==='year'?today.slice(0,4)+'-01-01':today;
 const year=+start.slice(0,4),month=+start.slice(5,7);
 const days=unit==='year'?(new Date(Date.UTC(year,1,29)).getUTCMonth()===1?366:365):
  unit==='month'?new Date(Date.UTC(year,month,0)).getUTCDate():unit==='week'?7:1;
 return {start,end:shiftDate(start,days-1),days};
}
// Only the future portion of a reservation competes with remaining capacity.
// Keep past slots on the calendar. Focus, never wall-clock passage, earns credit.
export function futureMinutes(b,plan){
 const at=plan.focusClock?.at;
 if(at==null)return b.minutes;
 if(b.day<plan.today)return 0;
 if(b.day>plan.today)return b.minutes;
 const elapsed=plan.days.find(d=>d.date===b.day)?.elapsedMinute;
 if(elapsed!=null)return Math.max(0,b.end-Math.max(b.start,elapsed));
 return b.endsAt?Math.max(0,Math.min(b.minutes,Math.ceil((b.endsAt-at)/60000))):b.minutes;
}
export function timeBudget(data,plan,today,unit='week'){
 const {start,end,days}=span(today,unit);
 const within=day=>day>=start&&day<=end;
 const targets={...weeklyMinutes,...data.weekTargets,...Object.fromEntries(Object.entries(data.categoryRules||{}).map(([id,r])=>[id,categoryWeek(r)]))};
 const groups=new Map();
 function group(area){
  if(!groups.has(area))groups.set(area,{area,target:unit==='month'?monthLimit(data,area,days):unit==='day'&&Number.isFinite(normalDaily(data,area))?adjustedCap(data,today,normalDaily(data,area)):Math.round((targets[area]||0)*days/7),done:0,booked:0,count:0,reserve:0,borrowed:0,planned:new Set()});
  return groups.get(area);
 }
 for(const area of Object.keys(targets))if(budgetArea(data,area)===area)group(area);
 const clock=plan.focusClock;
 if(clock)for(const [d,entries] of Object.entries(clock.minutes)){
  if(within(d))for(const [area,n] of Object.entries(entries))group(budgetArea(data,area)).done+=n;
 }
 for(const t of data.tasks){
  const g=group(budgetArea(data,t.area||'شخصي'));
  if(!clock)g.done+=effortLogs(t).reduce((n,l)=>n+(within(l.day)?l.minutes:0),0);
  for(const r of t.repeat?Object.values(t.occurrenceProgress||{}):[t]){
    if(within(r.completedDay)){
     g.count++;
     if(!clock&&!r.progressLog?.length)g.done+=r.doneMinutes||t.minutes||0;
    }
  }
  for(const b of plan.tasks[t.id]?.bookings||[]){
   if(!within(b.day))continue;
   // Fixed reservations keep their full interval while in progress.
   const occurrence=b.occurrenceDay||'once';
   const future=futureMinutes(b,plan);
   if(!future)continue;
   g.planned.add(t.id+'|'+occurrence);
   g.booked+=future;
   g.borrowed+=b.borrowedMinutes||0;
   g.reserve+=b.reserveMinutes||0;
  }
  if(t.anchor&&!clock){
   const seen=new Set();
   for(const b of plan.tasks[t.id]?.bookings||[]){
    if(!within(b.day)||seen.has(b.occurrenceDay))continue;
    seen.add(b.occurrenceDay);
    const row=b.occurrenceDay?t.occurrenceProgress?.[b.occurrenceDay]:t;
    const total=plan.tasks[t.id].bookings.filter(x=>x.occurrenceDay===b.occurrenceDay&&within(x.day)).reduce((n,x)=>n+x.minutes,0);
    g.booked-=Math.min(total,row?.doneMinutes||0);
   }
  }
 }
 const released=returnedMinutes(data,start,end);
 const work=groups.get('عمل');
 if(work&&(released||unit==='day'&&percentOn(data,today))){
  work.baseTarget=work.target;
  work.target=unit==='day'?Math.min(work.target,reducedDay(data,today)):Math.max(0,work.target-released);
 }
 const rows=[...groups.values()].filter(r=>r.target||r.booked||r.done||r.count||r.baseTarget).map(r=>({...r,planned:r.planned.size,remaining:Math.max(0,r.target-r.done),gap:Math.max(0,r.target-r.done-r.booked),share:100*(r.done+r.booked)/(days*1440)}));
 return {start,end,days,rows,done:rows.reduce((n,r)=>n+r.done,0),booked:rows.reduce((n,r)=>n+r.booked,0),released,rest:(data.restFloor||720)*days+released};
}


export function workPace(data,plan,today,weekly=timeBudget(data,plan,today)){
 const normal=normalDaily(data,'عمل'),maxWork=workCeiling(data);
 const target=weekly.rows.find(r=>r.area==='عمل')?.target||0;
 const remaining=weekly.rows.find(r=>r.area==='عمل')?.remaining||0;
 const tasks=new Map(data.tasks.map(t=>[t.id,t]));
 const days=Array.from({length:7},(_,i)=>{
  const date=shiftDate(weekly.start,i),d=plan.days.find(d=>d.date===date);
  const done=timeBudget(data,plan,date,'day').rows.find(r=>r.area==='عمل')?.done||0;
  if(!d||date<today)return {date,done,capacity:0,booked:0};
  const booked=d.bookings.filter(b=>tasks.get(b.taskId)?.area==='عمل').reduce((n,b)=>n+futureMinutes(b,plan),0);
  const free=d.free.filter(s=>s.categoryIds?.includes('عمل')).reduce((n,s)=>n+s.end-s.start,0);
  const other=d.bookings.filter(b=>tasks.get(b.taskId)?.area!=='عمل').reduce((n,b)=>n+futureMinutes(b,plan),0);
  const spent=timeBudget(data,plan,date,'day').done;
  const worship=d.blocks.filter(b=>b.prayer||b.kind==='muhasaba').reduce((v,b)=>v+b.end-b.start,0);
  const capacity=Math.max(0,Math.min(maxWork-done,(percentOn(data,date)?Math.min(adjustedCap(data,date,maxWork),reducedDay(data,date)):adjustedCap(data,date,maxWork))-done,free+booked,dayRoom(data,date,worship).normal-spent-other));
  const fixed=d.bookings.filter(b=>b.kind==='fixed'&&tasks.get(b.taskId)?.area==='عمل').reduce((n,b)=>n+futureMinutes(b,plan),0);
  const excess=Math.max(0,done+booked-maxWork);
  return {date,done,capacity,booked,excess,deadlineExtra:Math.min(excess,Math.max(0,booked-fixed))};
 });
 const index=days.findIndex(d=>d.date===today);
 function estimate(skip,max){
  let left=remaining,finish=index-1;
  const pieces=days.map((d,i)=>{
   const take=i<index||skip&&i===index?0:Math.min(left,d.capacity,Math.max(0,max-d.done));
   left-=take;
   if(take>0||d.done||d.booked&&data.tasks.some(t=>t.area==='عمل'&&(t.anchor||t.repeat)&&plan.tasks[t.id]?.bookings.some(b=>b.day===d.date)))finish=i;
   return take;
  });
  return {left,finish,free:left?0:Math.max(0,6-finish),pieces};
 }
 const ordinary=estimate(false,normal),fast=estimate(false,maxWork);
 const after=estimate(true,normal),afterFast=estimate(true,maxWork);
 // Find the smallest level daily workload that still protects Thu and Fri.
 const available=days.slice(index,5);
 let pace=0;
 while(pace<maxWork&&available.reduce((n,d)=>n+Math.min(d.capacity,Math.max(0,pace-d.done)),0)<remaining)pace++;
 const canProtect=available.reduce((n,d)=>n+d.capacity,0)>=remaining&&fast.free>=2;
 const suggested=canProtect?days.map((d,i)=>i>=index&&i<5?Math.min(d.capacity,Math.max(0,pace-d.done)):0):fast.pieces.slice();
 let carry=remaining;
 for(let i=0;i<7;i++){suggested[i]=Math.min(carry,suggested[i]);carry-=suggested[i]}
 // Keep the pace estimate separate from actual reservations. Only fill the
 // uncovered portion of the target, never suggest hours already booked.
 let unbooked=Math.max(0,remaining-days.reduce((n,d)=>n+d.booked,0));
 for(let i=0;i<days.length;i++){
  const d=days[i],fill=Math.min(unbooked,Math.max(0,suggested[i]-d.booked));
  suggested[i]=d.booked+fill;
  unbooked-=fill;
 }
 for(let i=index;i<days.length&&unbooked>0;i++){
  const fill=Math.min(unbooked,Math.max(0,days[i].capacity-suggested[i]));
  suggested[i]+=fill;unbooked-=fill;
 }
 const need=suggested[index]||0;
 const actualLast=days.findLastIndex(d=>d.done||d.booked);
 return {days,remaining,target,index,suggested,maxWork,normal,ordinary,fast,after,afterFast,canProtect,need,actualFree:Math.max(0,6-Math.max(index-1,actualLast))};
}

export function trainingMinutes(data,date){
 const {start,end}=span(date,'week');
 const sessions=Object.entries(data.training||{}).filter(([d,r])=>d>=start&&d<=end&&r.finished);
 return {count:sessions.length,minutes:sessions.reduce((n,[,r])=>n+(Number(r.duration)||90),0),estimated:sessions.some(([,r])=>!Number(r.duration))};
}

// Only time already logged by the user is unavailable for emergency recovery.
// Sleep targets are never inferred from (or changed by) a logged short night.
export function protectedMinutes(data,day){
 if(data.focusDays)return 0; // Elapsed time is already excluded by the calendar.
 const record=data.records?.[day]||{};
 const session=data.training?.[day];
 return Math.min(1440,Math.round((Number(record.sleep)||0)*60)+(Number(record.napMinutes)||0)+(Number(record.restOther)||0)+(Number(record.mealMinutes)||0)+
  (session?.finished?Number(session.duration)||90:0));
}
export function lightDates(data){
 return [...new Set([...(data.lightDays||[]),data.lightDay].filter(Boolean))].sort();
}
export function lighten(data,today,on){
 const lightDays=lightDates(data).filter(d=>d!==today&&d>=shiftDate(today,-7));
 if(on)lightDays.push(today);
 return {light:false,lightDay:on?today:null,lightDays};
}
// Redistribute half of a day's cap in whole minutes over the rest of its week.
// On Friday the next available day is Saturday. Weekly targets never change.
export function adjustedCap(data,day,normal){
 if(!Number.isFinite(normal))return normal;
 let value=normal;
 for(const d of lightDates(data)){
  if(d>day)break;
  if(d===day){value=Math.ceil(value/2);break}
  const count=Math.max(1,6-(new Date(d).getUTCDay()+1)%7);
  const offset=Math.round((Date.parse(day)-Date.parse(d))/86400000);
  if(offset>0&&offset<=count){
   const amount=Math.floor(normal/2);
   value+=Math.floor(amount/count)+(offset<=amount%count?1:0);
  }
 }
 return value;
}
export function dayRoom(data,day,worship){
 const pool=(data.restFloor||720)+returnedMinutes(data,day),used=protectedMinutes(data,day);
 const basic=Math.max(0,Math.min(data.dailyLimit||1440,1440-pool-worship));
 const normal=Math.min(adjustedCap(data,day,basic),Math.max(0,1440-used-worship));
 return {pool,used,normal,open:Math.max(0,1440-worship-normal-used)};
}
export function nightRoom(plan,day,goal=7){
 const today=plan.days.find(d=>d.date===day),next=plan.days.find(d=>d.date===shiftDate(day,1));
 const start=today?.blocks.find(b=>b.prayer==='isha')?.end;
 const end=next?.blocks.find(b=>b.kind==='muhasaba')?.start;
 if(start==null||end==null)return null;
 const interval=1440+end-start;
 return {start,end,interval,missing:Math.max(0,goal*60-interval)};
}

export function restBalance(data,plan,day,now=0){
 const d=plan.days.find(r=>r.date===day);
 if(!d)return null;
 const record=data.records?.[day]||{},log=data.training?.[day];
 const sleep=Math.round((record.sleep||0)*60),nap=Number(record.napMinutes)||0;
 const workout=log?.finished?Number(log.duration)||90:0;
 const other=Number(record.restOther)||0,meals=Number(record.mealMinutes)||0;
 const used=sleep+nap+workout+other+meals;
 const worship=d.blocks.filter(b=>b.prayer||b.kind==='muhasaba');
 const total=worship.reduce((v,b)=>v+b.end-b.start,0);
 const pool=(data.restFloor||720)+returnedMinutes(data,day);
 if(plan.focusClock){
  const {elapsed,focus,worship:prayed,rest,length}=elapsedDay(data,day,plan.focusClock);
  const balance=Math.max(0,pool-rest);
  const available=Math.max(0,length-elapsed-(total-prayed));
  const future=d.bookings.reduce((n,b)=>n+Math.max(0,b.end-Math.max(now,b.start)),0);
  return {pool,used:rest,elapsed,focus,prayed,total,available,balance,remaining:balance,
    freeLater:Math.max(0,available-future),over:Math.max(0,rest-pool)};
 }
 const tasks=timeBudget(data,plan,day,'day');
 const nominal=Math.max(0,1440-total-pool);
 const borrowed=Math.max(0,tasks.done+tasks.booked-nominal);
 const balance=Math.max(0,pool-used-borrowed);
 const future=[...worship,...d.bookings].reduce((n,b)=>n+Math.max(0,b.end-Math.max(now,b.start)),0);
 const available=Math.max(0,1440-now-future);
 const remaining=Math.min(available,balance);
 return {pool,used,sleep,nap,workout,estimated:!!log?.finished&&!Number(log.duration),meals,other,borrowed,balance,available,remaining,total,nominal};
}
export function restElapsed(data,day,now){
 const t=data.restTimer;
 if(!t||t.day!==day)return 0;

 return Math.max(0,Math.floor((Math.min(now,t.end||now)-t.start)/60000));
}
