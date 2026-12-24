import {workCeiling,workWeek,percentOn,reducedDay,clipStart,clockMinute} from './work-rules.mjs';
import {targetFor,monthLimit,normalDaily,protectedMinutes,adjustedCap,dayRoom,flexibleRelationships} from './time-budget.mjs';
import {publicCatalog} from './public-profile.mjs';
import {categoryRule,categoryEligible} from './category-planning.mjs';
import {effortLogs} from './learning.mjs';
import {shiftDate,weekStartFor,taskTimeLimits} from '../src/schedule.mjs';

export const areas=['عمل','علم','أدب','علاقات','شخصي','صحة'];
const length=s=>s.end-s.start;
const weekday=d=>new Date(d+'T12:00Z').getUTCDay();
export function applies(item,date){
 const r=item.repeat;
 if(item.completed||date<item.earliest||item.due&&date>item.due||item.skippedOccurrences?.includes(date))return false;
 return r?r.days.includes(weekday(date))&&date>=r.from&&(!r.until||date<=r.until):date===item.fixedDay;
}
export function point(spec,day,next){
 const {prayers:p,prayerMinutes:dur}=day;
 const id=spec.id;
 let value;
 if(id==='clock')value=spec.minute;
 else if(id.startsWith('night:')){
  const [a,b]=id.slice(6).split('/').map(Number);
  value=p.maghrib+Math.round((1440+next.prayers.fajr-p.maghrib)*a/b);
 }else if(id==='qiyam')value=day.blocks.find(b=>b.kind==='muhasaba')?.start;
 else value=p[id.split(':')[0]]+(id.endsWith(':end')?dur[id.split(':')[0]]:0);
 return value+Number(spec.offset||0);
}
function minus(slots,block){
 return slots.flatMap(s=>s.end<=block.start||s.start>=block.end?[s]:
  [{...s,end:block.start},{...s,start:block.end}].filter(x=>length(x)>0));
}
function holiday(day){
 const blocks=day.blocks.filter(b=>['prayer','muhasaba'].includes(b.kind));
 const gaps=blocks.concat(day.gap||[]).reduce(minus,[{start:0,end:1440}]);
 return {blocks,gaps};
}
// A fixed end means elapsed civil time. A duration means productive minutes,
// so a divisible appointment pauses over a prayer and resumes afterwards.
function spans(t,day,next){
 if(!day.prayers||!next.prayers)return [];
 const start=point(t.anchor.start,day,next);
 let end=t.anchor.end?point(t.anchor.end,day,next):start+1440;
 if(end<start)end+=1440;
 if(!Number.isFinite(start+end)||start<0||end<=start||end-start>1440||end>2880)return [];
 const free=[...holiday(day).gaps,...holiday(next).gaps.map(s=>({start:s.start+1440,end:s.end+1440}))];
 let left=t.anchor.end?Infinity:t.minutes;
 const parts=[];
 for(const s of free){
  const a=Math.max(s.start,start),b=Math.min(s.end,end,a+left);
  if(b<=a)continue;
  if(!parts.length&&a!==start&&!t.window)return [];
  parts.push({start:a,end:b});left-=b-a;
 }
 if(!t.anchor.end&&left>0||t.contiguous&&(parts.length!==1||t.anchor.end&&parts[0].end!==end))return [];
 return parts;
}
export const areasOf=data=>publicCatalog(data,[...areas,...((flexibleRelationships(data)||Object.keys(data.categoryRules||{}).length)?['أخرى']:[])]);
export function freedom(data,tasks){
 const areas=areasOf(data);
 const windows=data.windows||[];
 const anchored=tasks.filter(t=>t.anchor);
 
 const templates=new Map(),ranges=new Map();
 function shape(day,read){
  const date=day.date;
  const {blocks,gaps}=holiday(day);
  const claimed=[],custom=[],issues=[];
  let open=gaps.map(s=>({...s,day:date,blockId:'free:'+s.start,title:'وقت متاح',kind:'free',categoryIds:areas,general:true,fallback:false}));
  const eligible=areas.filter(a=>categoryEligible(data,a,date));
  const assigned=new Set();
  const scoped=[];
  for(const origin of [shiftDate(date,-1),date]){
   const next=shiftDate(origin,1);
   for(const t of [...anchored,...windows]){
    if(!applies(t,origin)||t.occurrenceProgress?.[origin]?.completedDay)continue;
    const key=t.id+'@'+origin;
    if(!ranges.has(key))ranges.set(key,spans(t,read(origin),read(next)));
    const parts=ranges.get(key);
    const offset=date===origin?0:1440;
    if(!parts.length&&origin===date)issues.push(t.id);
    for(const part of parts){
     const start=Math.max(0,part.start-offset),end=Math.min(1440,part.end-offset);
     if(end<=start)continue;
     const slot={start,end,day:date,blockId:t.id,title:t.title,kind:t.window?'work':'fixed',fallback:false,origin};
     if(t.window){
      const categoryIds=t.areas.filter(a=>{
       const rule=categoryRule(data,a);
       return !rule||(rule.mode==='fixed'?t.categoryRule===a&&categoryEligible(data,a,date,true):categoryEligible(data,a,date));
      });
      if(!categoryIds.length)continue;
      for(const area of categoryIds)assigned.add(area);
      scoped.push({...slot,categoryIds});
     }else{
      if(claimed.some(c=>c.start<end&&c.end>start)){issues.push(t.id);continue}
      claimed.push(slot);
      open=minus(open,slot);
     }
    }
   }
  }
  // Dedicated periods accept only selected categories. Other areas stay outside.
  for(const s of scoped){
   if(custom.some(c=>c.start<s.end&&c.end>s.start)){issues.push(s.blockId);continue}
   const parts=claimed.reduce(minus,[s]);
   custom.push(...parts);open=minus(open,s);
  }
  open=open.map(s=>({...s,categoryIds:eligible.filter(a=>!assigned.has(a))}));
  for(const s of custom)blocks.push({...s,id:s.blockId,custom:true});
  blocks.sort((a,b)=>a.start-b.start);
  const afterFajr=blocks.find(b=>b.prayer==='fajr')?.end??1440;
  const openings=[...open,...custom].map(s=>s.general?{...s,start:Math.max(afterFajr,s.start)}:s).filter(s=>length(s)>0).sort((a,b)=>a.start-b.start);
  const occupied=claimed.concat(blocks.filter(b=>!b.custom)).reduce((sum,b)=>sum+length(b),0);
  const elapsedMinute=date===data.today&&data.focusClock?Number(new Intl.DateTimeFormat('en-GB',{timeZone:day.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(data.focusClock.at).split(':').reduce((n,v)=>n*60+Number(v),0)):0;
  const value={...day,open:openings,blocks,claimed,issues,occupied,elapsedMinute};
  templates.set(date,value);
  return value;
 }
 function fixed(task,days,remaining,lower){
  const id=task.seriesId||task.id,origin=task.occurrenceDay||task.fixedDay;
  if(!origin)return [];
  const slots=[origin,shiftDate(origin,1)].flatMap(d=>days.get(d)?.claimed.filter(s=>s.blockId===id&&s.origin===origin)||[]);
  const expected=ranges.get(id+'@'+origin);
  if(!expected?.length||slots.reduce((v,s)=>v+length(s),0)!==expected.reduce((v,s)=>v+length(s),0))return [];
  if(lower&&(slots[0].day<lower.day||slots[0].day===lower.day&&slots[0].start<lower.end))return [];
  return slots;
 }
 return {shape,fixed,ledger:()=>budget(tasks,templates,data)};
}

// Count each minute once against all nested horizons. Project locally because
// the scheduler evaluates alternatives before committing a reservation.
function budget(tasks,templates,data){
 const usage=new Map(),keys=new Map(),displaced=new Map();
 const clock=data.focusClock;
 const usedByArea=clock?Object.entries(clock.minutes).flatMap(([day,values])=>
   Object.entries(values).map(([area,minutes])=>({area,day,minutes}))):null;
 const futureLength=(s,d)=>!clock?length(s):Math.max(0,s.end-Math.max(s.start,d.elapsedMinute||0));

 const reserved=new Map(),areaById=new Map(tasks.map(t=>[t.id,t.area]));
 const areaKeys=(area,day)=>[area+'|d'+day,area+'|w'+weekStartFor(day,6),area+'|m'+day.slice(0,7)];
 const areaCharge=(map,a,d,n)=>{for(const k of areaKeys(a,d))map.set(k,(map.get(k)||0)+n)};
 const areaLimits=new Map();
 function areaRoom(a,day,extra,level){
  if(!data.balanced&&!categoryRule(data,a))return Infinity;
  const cache=a+'|'+day;
  if(!areaLimits.has(cache)){
   const days=new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7),0)).getUTCDate();
   const target=targetFor(data,a);
   const ids=areaKeys(a,day);
   const regular=normalDaily(data,a);
   const cap=adjustedCap(data,day,regular);
   const week=a==='عمل'?workWeek(data,day):null;
   const rule=categoryRule(data,a);
   const dayHard=week&&percentOn(data,day)?Math.min(rule?regular:Infinity,reducedDay(data,day,regular)):rule?regular:Infinity;
   const weekHard=week?.released?week.effective:rule?target:Infinity;
   areaLimits.set(cache,{ids,limits:[Math.min(cap,dayHard),Math.min(target||Infinity,weekHard),monthLimit(data,a,days)||Infinity],hard:[dayHard,weekHard,Infinity]});
  }
  const {ids,limits,hard}=areaLimits.get(cache);
  return Math.min(...ids.map((k,i)=>(i<level?hard[i]:limits[i])-(reserved.get(k)||0)-(extra.get(k)||0)));
 }
 if(data.balanced||Object.keys(data.categoryRules||{}).length){
  for(const [day,d] of templates)for(const s of d.claimed||[])areaCharge(reserved,areaById.get(s.blockId),day,futureLength(s,d));
  if(clock)for(const log of usedByArea)areaCharge(reserved,log.area,log.day,log.minutes);
  else for(const t of tasks)for(const log of effortLogs(t)){
   if(log.day&&log.minutes>0&&(!t.anchor||!templates.get(log.day)?.claimed.some(s=>s.blockId===t.id)))areaCharge(reserved,t.area,log.day,log.minutes);
  }
 }
 function limits(day){
  if(!keys.has(day)){
   const y=day.slice(0,4),m=day.slice(0,7),week=weekStartFor(day,6);
   const n=new Date(Date.UTC(+y,+m.slice(-2),0)).getUTCDate();
   const yearDays=new Date(Date.UTC(+y,1,29)).getUTCMonth()===1?366:365;
   const claims=templates.get(day)?.claimed||[];
   const fixed=claims.reduce((n,s)=>n+futureLength(s,templates.get(day)),0);
   const fullFixed=claims.reduce((n,s)=>n+length(s),0);
   const occupied=templates.get(day)?.occupied||0;
   const ordinary=data.balanced?dayRoom(data,day,Math.max(0,occupied-fullFixed)).normal-fixed:840-occupied;
   const normal=Math.max(0,ordinary-(data.reserve||0)-(day===data.today&&!data.balanced?data.sleepBuffer||0:0));
   const unit=525; // Legacy aggregate caps, raised if needed to allow configured weekly targets.
   const weekly=data.balanced?areasOf(data).reduce((v,a)=>v+targetFor(data,a),0):0;
   keys.set(day,[[day,normal],['w'+week,Math.max(5*unit,weekly)],[m,Math.max(Math.floor(n*5/7-3)*unit,Math.ceil(weekly*n/7))],[y,Math.max(Math.floor((yearDays-30)*5/7-33)*unit,Math.ceil(weekly*yearDays/7))]]);
  }
  return keys.get(day);
 }
 const charge=(map,day,n)=>{for(const [k] of limits(day))map.set(k,(map.get(k)||0)+n)};
 // Daily room already excludes fixed time. Count it once in longer horizons too.
 if(data.balanced)for(const [day,d] of templates)for(const slot of d.claimed||[]){
  const n=futureLength(slot,d);
  for(const [k] of limits(day).slice(1))usage.set(k,(usage.get(k)||0)+n);
 }
 if(clock)for(const log of usedByArea)charge(usage,log.day,log.minutes);
 else for(const t of tasks.filter(t=>!t.anchor)){
  for(const log of effortLogs(t))if(log.day&&log.minutes>0){charge(usage,log.day,log.minutes)}
 }
 return {
  commit(task,part){
   if(task.anchor)return;
   charge(usage,part.day,length(part));
   if(!data.balanced&&!categoryRule(data,task.area))return;
   areaCharge(reserved,task.area,part.day,length(part));
   const week=weekStartFor(part.day,6);
   if(part.borrowedMinutes||part.reserveMinutes)displaced.set(week,true);
  },
  fit(slots,task,project,due,through,needed){
   slots=clipStart(task,slots);
   const tryLevel=(level,catchup=false,candidates=slots)=>{
    const extra=new Map(),trimmed=[];
    let left=needed;
    const perDay=data.balanced&&!task.contiguous&&!due&&!task.urgent?taskTimeLimits(task).target:Infinity;
    const work=data.balanced&&task.area==='عمل';
    const minPiece=work?Math.min(needed,15):1;
    for(const s of candidates){
     const caps=limits(s.day);
     const available=i=>caps[i][1]-(usage.get(caps[i][0])||0)-(extra.get(caps[i][0])||0);
     // 0 normal; 1 transfer daily category shares; 2 use open time within weekly quotas;
     // 3+ recover deadlines beyond longer targets. Logged rest is never reusable.
     const attempt=catchup&&!displaced.has(weekStartFor(s.day,6))?0:level;
     const workKey='عمل|d'+s.day;
     const fast=work&&data.fastDays?.has(s.day);
     const areaLevel=attempt===0?(fast?1:0):attempt<=2?1:attempt-1;
     let areaLeft=areaRoom(task.area,s.day,extra,areaLevel);
     if(work){
      const emergency=due&&due<=through&&data.rescueIds?.has(task.seriesId||task.id);
      const limit=workCeiling(data)+(emergency?data.overrun:0);
      areaLeft=Math.min(areaLeft,limit-(reserved.get(workKey)||0)-(extra.get(workKey)||0));
     }
     const tier=data.balanced?Math.max(0,attempt-1):attempt;
     const absolute=clock?Infinity:1440-(data.balanced?protectedMinutes(data,s.day):60*(data.sleepGoal||7))-(templates.get(s.day)?.occupied||0)-(usage.get(s.day)||0)-(extra.get(s.day)||0);
     const room=Math.max(0,Math.min(absolute,areaLeft,...caps.slice(tier).map((_,i)=>available(i+tier))));
     let amount=Math.min(length(s),room,Math.max(0,perDay-(extra.get(s.day)||0)));
     if(work&&!task.contiguous){
      if(left>amount&&left-amount<minPiece)amount=left-minPiece;
      if(amount<minPiece)continue;
     }
     if(!amount||task.contiguous&&amount<needed)continue;
     const ordinary=Math.max(0,Math.min(areaRoom(task.area,s.day,extra,0),...caps.map((_,i)=>available(i))));
     const normalRoom=Math.max(0,Math.min(available(0),areaRoom(task.area,s.day,extra,1)));
     const reserve=ordinary<amount;
     trimmed.push({...s,end:s.start+amount,...(reserve?{automaticReserve:true,normalMinutes:ordinary,normalRoom,level}:{})});
     const take=Math.min(amount,left, !data.balanced&&(data.light||data.lightDay===s.day)&&!task.contiguous?Math.max(0,task.reducedPlanMinutes-(extra.get(s.day)||0)):Infinity);
     charge(extra,s.day,take);if(data.balanced||categoryRule(data,task.area))areaCharge(extra,task.area,s.day,take);left-=take;
    }
    const result=project(trimmed);
    for(const b of result.parts){
     if(b.automaticReserve){
      b.reserveMinutes=Math.max(0,length(b)-b.normalMinutes);
      if(data.balanced&&b.reserveMinutes){
       b.borrowedMinutes=Math.max(0,Math.min(length(b),b.normalRoom)-b.normalMinutes);
       b.reserveMinutes-=b.borrowedMinutes;
      }
      if(!b.reserveMinutes)delete b.automaticReserve;
     }
    }
    return result;
   };
   let best=tryLevel(0);
   if((due&&due<=through)||task.urgent){
    for(let i=1;i<=(data.balanced?5:4);i++){
     if(!best.unscheduled&&(!task.urgent||best.parts.at(-1)?.day===slots[0]?.day))break;
     const alt=tryLevel(i);
     if(alt.unscheduled<best.unscheduled||alt.unscheduled===best.unscheduled&&alt.parts.at(-1)?.day<best.parts.at(-1)?.day)best=alt;
    }
   }
   if(data.balanced&&displaced.size&&['علم','علاقات'].includes(task.area)&&!task.urgent&&!task.anchor){
    // Try to make up a displaced weekly commitment within regular capacity
    // first. Only then use unspent rest. Never exceed its weekly target here.
    for(const week of displaced.keys()){
     const end=shiftDate(week,6);
     if(end<data.today||week>through)continue;
     const placed=r=>r.parts.reduce((v,b)=>v+(b.day<=end?length(b):0),0);
     for(const level of [1,2]){
      if(placed(best)>=needed)break;
      const alt=tryLevel(level,true);
      if(alt.unscheduled<=best.unscheduled&&placed(alt)>placed(best))best=alt;
     }
    }
   }
   // An explicit start is a preference, never a reservation. Reproject
   // all caps after clipping, so a later first piece can still cross prayers.
   if(task.preferredStart&&!task.doneMinutes&&best.parts.length){
    const day=best.parts[0].day,minute=clockMinute(task.preferredStart);
    const possible=slots.some(s=>s.day===day&&s.start<=minute&&minute<s.end);
    if(possible&&best.parts[0].start<minute){
     const preferred=slots.filter(s=>s.day>day||s.day===day&&s.end>minute)
      .map(s=>s.day===day?{...s,start:Math.max(minute,s.start)}:s);
     const alt=tryLevel(0,false,preferred);
     if(alt.parts[0]?.day===day&&alt.parts[0].start===minute&&alt.unscheduled<=best.unscheduled&&alt.parts.at(-1).day<=best.parts.at(-1).day)best=alt;
    }
   }
   // Prefer the learned hour only within the already chosen day and a single
   // available window. Never split a booking or use extra reserve to get it.
   const b=best.parts[0],at=task.productiveMinute;
   if(!task.preferredStart&&at!=null&&best.parts.length===1&&!best.unscheduled&&!b.automaticReserve&&!b.borrowedMinutes){
    const slot=slots.find(s=>s.day===b.day&&s.start<=at&&s.end>=at+length(b));
    if(slot&&at>b.start)best.parts=[{...slot,start:at,end:at+length(b),learnedTime:true}];
   }
   return best;
  }
 };
}

export function timedTask(task,plan,day){
 if(!task.anchor?.end)return task;
 const estimateMinutes=task.occurrenceProgress?.[day]?.estimateMinutes||
 (plan.tasks[task.id]?.bookings||[]).filter(b=>!task.repeat||b.occurrenceDay===day).reduce((n,b)=>n+b.minutes,0);
 if(!estimateMinutes)return task;
 if(!task.repeat)return {...task,minutes:estimateMinutes};
 return {...task,minutes:estimateMinutes,occurrenceProgress:{...task.occurrenceProgress,[day]:{...task.occurrenceProgress?.[day],estimateMinutes}}};
}

const words=text=>new Set(String(text||'').normalize('NFKC').toLowerCase()
 .replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا').split(/[^a-z0-9ء-ي٠-٩]+/u)
 .map(w=>w.replace(/^ال/u,'')).filter(w=>w.length>=3&&!['على','الي','اليوم','مهمة','بعد','قبل','جديد','تجهيز'].includes(w)));
export function assist(title,goals,tasks,area,today){
 const tokens=words(title);
 const score=text=>[...words(text)].filter(w=>tokens.has(w)).length;
 const ranked=goals.filter(g=>!g.completed&&(!g.due||g.due>=today)).flatMap(g=>{
  const stages=(g.milestones||[]).filter(m=>!m.completed&&(!m.due||m.due>=today));
  const options=stages.map(m=>({m,n:score(m.title)})).sort((a,b)=>b.n-a.n);
  const n=score(g.title)+Number(options[0]?.n||0);
  const m=options.length===1||options[0]?.n>options[1]?.n?options[0]?.m:null;
  return n?[{g,m,n}]:[];
 }).sort((a,b)=>b.n-a.n);
 const match=ranked[0]?.n===ranked[1]?.n?null:ranked[0];
 const samples=tasks.filter(t=>t.completed&&t.area===area&&score(t.title)>0&&t.minutes>0&&!t.anchor).slice(-9).map(t=>t.minutes).sort((a,b)=>a-b);
 const minutes=samples.length>=2?samples[Math.floor(samples.length/2)]:null;
 return {match,minutes};
}
