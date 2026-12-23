import {scheduleToday,shiftDate,timestampForMinute,prayerTimesForDay,nightSixthsBoundaries} from '../src/schedule.mjs';
import {pauseFocusSession,focusSessionView,workAt,elapsedForWork} from '../src/focus-session.mjs';

const minute=60000;
const local=(city,ms)=>scheduleToday({location:city},new Date(ms));
const stamp=(city,day,m)=>timestampForMinute(day,m,city.timeZone);
const cache=new Map();

// Independent of the visible calendar range: a background session must still
// stop at the first protected boundary, including after an app restart.
export function worshipSpans(data,day){
 const {city,iqama=20,maghrib=15}=data;
 const key=JSON.stringify([day,city,iqama,maghrib]);
 if(cache.has(key))return cache.get(key);
 const result=[];
 const before=shiftDate(day,-1);
 for(const date of [before,day]){
  const times=prayerTimesForDay(date,city);
  if(!times)continue;
  for(const name of ['fajr','dhuhr','asr','maghrib','isha']){
   const start=stamp(city,date,times[name]);
   const end=stamp(city,date,times[name]+20+Number(name==='maghrib'?maghrib:iqama));
   if(start!=null&&end>start)result.push([start,end]);
  }
  const night=nightSixthsBoundaries(date,{location:city});
  if(night){
   const start=stamp(city,date,night.lastSixth),end=stamp(city,date,night.dawn);
   if(start!=null&&end>start)result.push([start,end]);
  }
 }
 const merged=[];
 for(const [a,b] of result.sort((x,y)=>x[0]-y[0])){
  const last=merged.at(-1);
  if(last&&last[1]>=a)last[1]=Math.max(last[1],b);
  else merged.push([a,b]);
 }
 if(cache.size>96)cache.clear();
 cache.set(key,merged);
 return merged;
}
export function nextPrayer(data,at){
 const date=local(data.city,at);
 const next=worshipSpans(data,date).find(([,b])=>b>at);
 return next?Math.max(at,next[0]):Infinity;
}
export function capSession(data,at){
 const s=data.activeSession;
 if(s?.runningSince==null)return s;
 const end=Math.min(s.stopAt??Infinity,nextPrayer(data,s.runningSince));
 if(at<end)return s;
 const paused=pauseFocusSession(s,Math.max(s.runningSince,end));
 return {...paused,prayerPause:true};
}

// A checkpoint covers one uninterrupted run with constant timer membership.
// Split at Pomodoro breaks, local midnight, extension and timer boundaries.
function accrue(data,at){
 const s=data.activeSession;
 const days={...(data.focusDays||{})};
 if(s?.runningSince==null||s.runningSince>=at||!s.timers.length)return days;
 const timers=s.timers.map(t=>({...t,area:t.focusArea||data.tasks.find(v=>v.id===t.taskId)?.area||'شخصي'}));
 const maxWork=Math.max(...timers.map(t=>t.workOffsetMs+t.minutes*minute));
 const origin=s.runningSince-s.elapsedMs;
 const until=Math.min(at,s.stopAt??Infinity,nextPrayer(data,s.runningSince),origin+elapsedForWork(maxWork,s.cycle));
 let cursor=s.runningSince;
 while(cursor<until){
  const day=local(data.city,cursor);
  const midnight=stamp(data.city,shiftDate(day,1),0);
  const elapsed=cursor-origin,work=workAt(elapsed,s.cycle);
  const phase=elapsed%(30*minute);
  const resting=s.cycle&&phase>=25*minute;
  const boundary=s.cycle?cursor+(resting?30:25)*minute-phase:Infinity;
  const live=timers.filter(t=>t.workOffsetMs<=work&&work<t.workOffsetMs+t.minutes*minute);
  const stop=Math.min(until,midnight>cursor?midnight:Infinity,boundary,
    ...live.map(t=>cursor+t.minutes*minute+t.workOffsetMs-work));
  if(stop<=cursor)break;
  if(!resting&&live.length){
   const areas=[...new Set(live.map(t=>t.area))];
   const counts=Object.assign(Object.create(null),days[day]);
   for(const area of areas)counts[area]=(counts[area]||0)+(stop-cursor)/areas.length;
   days[day]=counts;
  }
  cursor=stop;
 }
 return days;
}

export function transition(data,patch,at=Date.now()){
 if(!Object.hasOwn(patch,'activeSession'))return {...data,...patch};
 const prior=data.activeSession;
 let next=patch.activeSession;
 const same=prior&&next&&prior.startedAt===next.startedAt;
 const end=same&&prior.runningSince!=null&&next.runningSince==null?
  Math.min(at,prior.runningSince+next.elapsedMs-prior.elapsedMs):at;
 const focusDays=accrue(data,end);
 if(next){
  if(same&&prior.runningSince!=null){
   const capped=capSession(data,end);
   if(capped.prayerPause)next=capped;
   else if(next.runningSince!=null)next={...next,elapsedMs:prior.elapsedMs+Math.max(0,end-prior.runningSince),runningSince:end};
  }
  const timers=next.timers.map(t=>({...t,focusArea:t.focusArea||data.tasks.find(v=>v.id===t.taskId)?.area||'شخصي'}));
  next={...next,timers,stopAt:next.runningSince!=null?nextPrayer(data,next.runningSince):undefined};
  if(next.stopAt<=at)next={...pauseFocusSession(next,next.runningSince),prayerPause:true};
 }
 return {...data,...patch,focusDays,activeSession:next};
}

export function initializeClock(data,now=Date.now()){
 if(data.focusDays)return data;
 // Previous versions did not record pauses or overlaps. Preserve only reliable
 // solo-session totals for past dates, not estimated checkbox durations.
 const days={},today=local(data.city,now);
 for(const t of data.tasks){
  for(const s of Object.values(t.focusEvidence||{})){
   if(!s.day||s.day>today||!Number.isFinite(s.actual)||s.actual<=0||s.actual>1440)continue;
   const area=t.area||'شخصي';
   const group=days[s.day]??=Object.create(null);group[area]=(group[area]||0)+s.actual*minute;
  }
 }
 return {...data,focusDays:days,restTimer:null};
}

export function focusClock(data,now=Date.now()){
 const at=Number(now),days=accrue(data,at),minutes={};
 for(const [day,counts] of Object.entries(days)){
  // Round once per day, then allocate remaining whole minutes by remainder.
  const rows=Object.entries(counts).map(([a,v])=>[a,v/minute]);
  let extra=Math.floor(rows.reduce((n,[,v])=>n+v,0)+1e-8)-rows.reduce((n,[,v])=>n+Math.floor(v),0);
  rows.sort((a,b)=>b[1]%1-a[1]%1);
  minutes[day]=Object.fromEntries(rows.map(([a,v])=>[a,Math.floor(v)+Number(extra-- > 0)]));
 }
 return {at,minutes,days};
}

export function elapsedDay(data,day,clock){
 const from=stamp(data.city,day,0),until=stamp(data.city,shiftDate(day,1),0);
 const end=Math.max(from,Math.min(until,clock.at));
 const elapsed=Math.floor((end-from)/minute);
 const protectedMs=worshipSpans(data,day).reduce((n,[a,b])=>n+Math.max(0,Math.min(b,end)-Math.max(a,from)),0);
 const worship=Math.floor(protectedMs/minute);
 const total=Object.values(clock.minutes[day]||{}).reduce((a,b)=>a+b,0);
 const focus=Math.min(total,Math.max(0,elapsed-worship));
 return {elapsed,worship,focus,rest:Math.max(0,elapsed-worship-focus),length:(until-from)/minute};
}
export function timerProgress(data,now){
 const session=capSession(data,Number(now));
 return focusSessionView(session,Number(now))?.timers||[];
}
