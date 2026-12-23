import {futureMinutes} from './time-budget.mjs';
import {canStart,allowedMinute,waitingFor,percentOn,workWeek,reducedDay} from './work-rules.mjs';
import {shiftDate,weekStartFor,timestampForMinute} from '../src/schedule.mjs';
import {evidence,effortLogs} from './learning.mjs';
import {rankRelationships} from '../src/relationships.mjs';
import {relations,skills} from './social.mjs';

export const key=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[^a-z0-9ء-ي]+/g,' ').trim();
const sum=(a,f)=>a.reduce((n,v)=>n+f(v),0);
const diff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const active=t=>!t.completed&&!t.anytime&&!t.repeat;

export function sequence(title,tasks){
 const match=key(title).match(/^(.*(?:شابتر|الفصل|الدرس|الحلقه|قسم|chapter|lesson|episode)) (\d+)(.*)$/);
 if(!match||+match[2]<2)return;
 const prior=match[1]+' '+(+match[2]-1)+match[3];
 const choices=tasks.filter(t=>active(t)&&key(t.title)===prior);
 return choices.length===1?choices[0]:undefined;
}
export function suggestions(title,tasks){
 const text=key(title);
 if(text.length<3)return [];
 return [...new Set(tasks.slice().reverse().filter(t=>!t.meetPerson&&key(t.title).startsWith(text)&&key(t.title)!==text).map(t=>t.title))].slice(0,3);
}
export function graph(data,today){
 const list=data.tasks.filter(active),goals=new Map(data.goals.map(g=>[g.id,g]));
 const by=new Map(list.map(t=>[t.id,t])),children=new Map(),memo=new Map();
 const add=(a,b)=>{if(a&&by.has(a)&&a!==b){if(!children.has(a))children.set(a,new Set());children.get(a).add(b)}};
 for(const t of list){
  add(t.dependsOn,t.id);
  const stages=goals.get(t.goalId)?.milestones||[];
  const i=stages.findIndex(m=>m.id===t.milestoneId);
  if(i>0)for(let j=i-1;j>=0;j--){
   const parents=list.filter(p=>p.goalId===t.goalId&&p.milestoneId===stages[j].id);
   if(parents.length){parents.forEach(p=>add(p.id,t.id));break}
  }
 }
 function visit(id,stack=new Set()){
  if(stack.has(id))return {path:[],cost:0,count:0};
  if(memo.has(id))return memo.get(id);
  const t=by.get(id),g=goals.get(t.goalId),m=g?.milestones?.find(s=>s.id===t.milestoneId);
  stack.add(id);
  const next=[...(children.get(id)||[])].map(c=>visit(c,stack));stack.delete(id);
  const cost=Math.max(0,t.minutes-(t.doneMinutes||0));
  const due=[t.due,t.fixedDay,m?.due,g?.due,...next.map(c=>c.due)].filter(Boolean).sort()[0];
  const tail=next.filter(c=>c.due===due).sort((a,b)=>b.cost-a.cost)[0];
  const age=Math.max(0,diff(t.earliest||today,today));
  const n=next.length,chain=cost+(tail?.cost||0);
  const days=due?Math.max(1,diff(today,due)+1):Infinity;
  const score=Math.round(30*Math.min(1,(t.urgent?1:2/days))+20*Math.min(1,n/3)+15*(t.importance||3)/5+15*Math.min(1,chain/(days*360))+10*Math.min(1,age/10)+10*(t.goalId?1:0));
  const value={path:[id,...(tail?.path||[])],cost:chain,count:n,due,score};
  memo.set(id,value);return value;
 }
 list.forEach(t=>visit(t.id));return memo;
}

// Reverse packing with actual eligible time, excluding unrelated bookings.
// Bootstrap the measured duration/estimate ratios with a stable seed.
export function outlook(data,plan,id,nodes=graph(data,plan.today)){
 const info=nodes.get(id);
 if(!info?.due)return null;
 const through=plan.days.at(-1)?.date;
 if(info.due>through||plan.days[0]?.date>plan.today)return {outside:true,...info};
 const chain=info.path.map(i=>data.tasks.find(t=>t.id===i));
 const days=plan.days.filter(d=>d.date>=plan.today&&d.date<=info.due);
 const ratios=evidence(data.tasks);
 const pools=chain.map(t=>ratios.filter(r=>r.task.area===t.area&&r.planned>0).slice(0,24).map(r=>Math.min(3,Math.max(.5,r.actual/r.planned))));
 const limits=new Map(),zones=[];
 const byId=new Map(data.tasks.map(t=>[t.id,t]));
 for(const d of days){
  const w=workWeek(data,d.date),keys=[];
  if(w.released){
   if(!limits.has(w.from)){
    const used=Object.entries(plan.focusClock?.minutes||{}).reduce((n,[date,a])=>date>=w.from&&date<=w.until?n+(a['عمل']||0):n,0);
    const busy=plan.days.filter(x=>x.date>=w.from&&x.date<=w.until).flatMap(x=>x.bookings)
     .filter(b=>byId.get(b.taskId)?.area==='عمل'&&(!info.path.includes(b.taskId)||b.kind==='fixed'));
    limits.set(w.from,w.effective-used-sum(busy,b=>futureMinutes(b,plan)));
   }
   keys.push(w.from);
  }
  if(percentOn(data,d.date)){
   const id='day'+d.date;
   const busy=d.bookings.filter(b=>byId.get(b.taskId)?.area==='عمل'&&(!info.path.includes(b.taskId)||b.kind==='fixed'));
   limits.set(id,reducedDay(data,d.date)-(plan.focusClock?.minutes[d.date]?.['عمل']||0)-sum(busy,b=>futureMinutes(b,plan)));
   keys.push(id);
  }
  zones.push(keys);
 }
 const caps=days.map(d=>plan.focusClock?Infinity:Math.max(0,1440-60*(data.sleepGoal||7)-d.occupied-sum(d.bookings.filter(b=>b.kind!=='fixed'&&!info.path.includes(b.taskId)),b=>b.minutes)));
 const windows=chain.map(t=>days.flatMap((d,i)=>{
  if(d.date<t.earliest||d.date>plan.tasks[t.id]?.due)return [];
  const own=d.bookings.filter(b=>b.taskId===t.id);
  const free=t.anchor?[]:d.free.filter(b=>b.categoryIds?.includes(t.area));
  const slots=[...own,...free].map(s=>({...s,start:Math.max(s.start,allowedMinute(t,d.date))})).filter(s=>s.end>s.start).sort((a,b)=>a.start-b.start);
  const merged=[];
  for(const b of slots){const prior=merged.at(-1);if(prior&&prior.end===b.start)prior.end=b.end;else merged.push({i,start:b.start,end:b.end})}
  return merged;
 }).reverse());
 function pack(factors){
  let cursor=Infinity,last=null;
  const room=[...caps],workRoom=new Map(limits);
  for(let k=chain.length-1;k>=0;k--){
   const t=chain[k];
   let left=Math.ceil((t.minutes-(t.doneMinutes||0))*factors[k]);
   for(const s of windows[k]){
    const end=Math.min(cursor-s.i*1440,s.end);
    const keys=t.area==='عمل'&&!t.anchor?zones[s.i]:[];
    const take=Math.min(left,end-s.start,t.anchor?Infinity:room[s.i],...keys.map(key=>workRoom.get(key)));
    if(take<=0||t.contiguous&&take<left)continue;
    if(!t.anchor)room[s.i]-=take;
    for(const key of keys)workRoom.set(key,workRoom.get(key)-take);
    cursor=s.i*1440+end-take;last={day:days[s.i].date,start:end-take};left-=take;
    if(!left)break;
   }
   if(left>0)return null;
  }
  return last;
 }
 const last=chain.some(t=>plan.tasks[t.id]?.unscheduled)?null:pack(chain.map(()=>1));
 const measured=pools.every(p=>p.length>=3);
 let misses=0,seed=317;
 if(measured)for(let i=0;i<128;i++)if(!pack(pools.map(p=>{seed=seed*16807%2147483647;return p[Math.floor(seed/2147483647*p.length)]})))misses++;
 return {...info,last,risk:measured?Math.round(100*misses/128):null};
}
export function choices(data,plan,today,now){
 const day=plan.days.find(d=>d.date===today);
 if(!day)return [];
 const protectedSlots=[...day.blocks.filter(b=>b.protected||b.prayer||b.kind==='muhasaba'),...day.bookings.filter(b=>b.kind==='fixed')];
 const busy=protectedSlots.find(b=>b.start<=now&&b.end>now);
 if(busy&&!busy.taskId)return [];
 const home=day.blocks.find(b=>b.prayer==='fajr');
 if(home&&now<home.end&&!busy&&!day.blocks.some(b=>b.custom&&b.start<=now&&b.end>now))return [];
 const stop=Math.min(1440,...protectedSlots.filter(b=>b.start>now).map(b=>b.start));
 const scores=graph(data,today),map=new Map(data.tasks.map(t=>[t.id,t]));
 const seen=new Set(),result=[];
 for(const b of day.bookings){
  const t=map.get(b.taskId);
  if(!t||!canStart(t,today,now)||t.completed||seen.has(t.id)||t.relationship||b.end<=now||busy&&busy.taskId!==t.id||
     waitingFor(data,t,today,plan)||t.repeat&&b.occurrenceDay!==today||t.anchor&&b.start>now)continue;
  if(b.start>now+1&&(!b.general||!day.free.some(s=>s.start<=now+1&&s.end>now&&s.categoryIds.includes(t.area))&&!day.bookings.some(s=>s.general&&s.start<=now+1&&s.end>now)))continue;
  const node=scores.get(t.id);
  const block=day.blocks.find(s=>s.custom&&s.start<=now&&s.end>now);
  if(block&&!t.anchor&&b.blockId!==block.id)continue;
  if(t.anchor&&b.start>now||!t.anchor&&b.start>now+1&&b.learnedTime)continue;
  if(!t.anchor&&day.blocks.some(s=>s.custom&&s.start>now&&s.start<b.start))continue;
  const boundary=Math.min(stop,block?.end||1440,...day.blocks.filter(s=>s.custom&&s.start>now).map(s=>s.start));
  const n=Math.min(b.minutes,boundary-now,t.anchor?b.end-now:Infinity);
  if(n<1||t.contiguous&&n<b.minutes||b.start>now+1&&n<b.minutes)continue;
  const first=day.bookings.find(x=>x.end>now);
  const weight=(node?.score||0)+(t.urgent?60:0)+(b===first?100:0)+(b.learnedTime&&b.start<=now+1?10:0);
  result.push({task:t,minutes:n,weight,count:node?.count||0,due:node?.due,until:boundary});seen.add(t.id);
 }
 return result.sort((a,b)=>b.weight-a.weight);
}
export function wellbeing(data,day){
 const recent=Array.from({length:7},(_,i)=>data.records[shiftDate(day,-i)]).filter(Boolean);
 const sleep=recent.filter(r=>r.sleep!=null);
 const debt=Math.max(0,sum(sleep,r=>(data.sleepGoal||7)-Number(r.sleep)));
 const start=weekStartFor(day,6);
 const trained=Object.keys(data.training||{}).filter(d=>d>=start&&d<=day&&data.training[d].finished);
 const needed=Math.max(0,3-trained.length);
 const remaining=Array.from({length:7},(_,i)=>shiftDate(start,i)).filter(d=>d>=day&&!trained.includes(d));
 const dates=[];
 for(let i=0;i<needed&&i<remaining.length;i++)dates.push(remaining[Math.floor(i*remaining.length/needed)]);
 return {debt,trained,dates,needed};
}
export function contactTip(data,today){
 const p=rankRelationships(data.contacts||[],today).find(x=>!data.tasks.some(t=>!t.completed&&(t.meetPerson===x.record.id||t.relationship?.personId===x.record.id)));
 if(!p)return;
 const person=p.record;
 const prior=data.tasks.filter(t=>t.meetPerson===person.id&&t.completed);
 const options=relations[person.relation]||Object.keys(skills);
 const used=key=>prior.filter(t=>t.softSkill===key).reduce((n,t)=>n+(t.retrySkill?-1:1),0);
 const skill=[...options].sort((a,b)=>used(a)-used(b))[0];
 const logs=prior.map(t=>t.focusEvidence?.once?.actual||t.minutes).filter(Boolean).sort((a,b)=>a-b);
 return {person,skill,minutes:logs[Math.floor(logs.length/2)]||person.minutes||30,overdue:p.overdue};
}

export const defaultSplit={saving:30,investing:30,spending:40};
export function finance(entries,today,split=defaultSplit){
 const paid=entries.filter(e=>e.kind==='expense'||e.kind==='income');
 const income=sum(paid.filter(e=>e.kind==='income'),e=>e.amount);
 const spent=sum(paid.filter(e=>e.kind==='expense'),e=>e.amount);
 const cash=income-spent,saving=Math.round(income*split.saving/100),investing=Math.min(income-saving,Math.round(income*split.investing/100));
 const upcoming=entries.filter(e=>['payable','receivable'].includes(e.kind)||e.kind==='expense'&&e.subscription)
 .map(e=>({...e,when:e.subscription?e.renew:e.date})).filter(e=>e.when&&e.when<=shiftDate(today,30)).sort((a,b)=>a.when.localeCompare(b.when));
 let forecast=cash,low=null;
 for(const e of upcoming){forecast+=e.amount*(e.kind==='receivable'?1:-1);if(!low&&forecast<0)low=e.when}
 const reserved=sum(upcoming.filter(e=>e.kind!=='receivable'),e=>e.amount);
 const suggestions=[],unusual=[];
 const groups=new Map();
 for(const e of paid.filter(e=>e.kind==='expense')){
  const id=key(e.title);if(!id)continue;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(e);
 }
 for(const group of groups.values()){
  const [latest,...old]=group.sort((a,b)=>b.date.localeCompare(a.date));
  if(old.length>=3&&latest.amount>2*sum(old,e=>e.amount)/old.length)unusual.push(latest);
  const same=old.filter(e=>e.amount===latest.amount);
  const gaps=[latest,...same].slice(0,3).map((e,i,a)=>i?diff(e.date,a[i-1].date):0).slice(1);
  if(!group.some(e=>e.subscription)&&gaps.length===2&&gaps.every(n=>n>=26&&n<=33)){
   const d=new Date(latest.date+'T12:00Z'),n=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
   d.setUTCDate(Math.min(n,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));
   suggestions.push({...latest,subscription:true,renew:d.toISOString().slice(0,10)});
  }
 }
 return {upcoming,forecast,low,suggestions,unusual,cash,income,spent,saving,investing,spending:cash-saving-investing,daily:Math.max(0,Math.floor((cash-saving-investing-reserved)/30))};
}
export function alerts(data,plan,now){
 const today=plan.today,zone=data.city.timeZone;
 const result=[];
 const notify=(id,day,minute,title,body,target='')=>{
  const at=timestampForMinute(day,minute,zone);
  if(plan.days.find(d=>d.date===day)?.blocks.some(b=>(b.prayer||b.kind==='muhasaba')&&b.start<=minute&&minute<b.end))return;
  if(at>now.getTime())result.push({id:'v7:'+id,at,title,body,target,route:target?'tasks':'today',kind:'deadline'});
 };
 const graphNow=graph(data,today);
 for(const t of data.tasks.filter(active)){
  const first=plan.tasks[t.id]?.bookings[0],info=graphNow.get(t.id);
  if(!info?.due)continue;
  if(first&&first.day<=shiftDate(today,2)&&first.start>=10){
   const risk=outlook(data,plan,t.id,graphNow);
   if(risk?.last?.day===first.day&&risk.last.start-first.start<30||risk?.risk>=40||!risk?.outside&&!risk?.last)
    notify(t.id,first.day,first.start-10,'اقترب آخر وقت للبدء',t.title+(info.count?' · تتأثر '+info.count+' مهام':''),t.id);
  }
  if(plan.tasks[t.id]?.unscheduled&&info.due>=today)notify('short'+t.id,info.due,540,'وقت غير كافٍ',t.title,t.id);
 }
 const money=finance(data.entries||[],today,data.moneySplit);
 if(money.low)notify('cash',money.low<=today?today:shiftDate(money.low,-1),660,'راجع التزاماتك','قد لا يكفي الرصيد المسجّل للالتزامات المقبلة');
 const person=contactTip(data,today);
 if(person)notify('contact'+person.person.id,today,960,'حان وقت التواصل','راجع اقتراح العلاقات في الأجندة');
 for(const e of money.upcoming)notify('money'+e.id,shiftDate(e.when,-1),600,'تذكير مالي',e.subscription?'اشتراك يتجدّد غدًا':'موعد مالي غدًا');
 for(const d of plan.days.slice(0,7)){
  const first=d.bookings.find(b=>b.automaticReserve);
  if(first&&first.start>15)notify('spare'+d.date,d.date,first.start-15,'وقت احتياطي',first.taskTitle+' · راجع حجوزات اليوم');
  if(d.weekday===5)notify('review'+d.date,d.date,960,'محاسبة الأسبوع','راجع إنجازك وخطة الأسبوع المقبل');
 }
 return result;
}

export function mealTotals(log){
 return ['cal','protein','fat','carbs'].reduce((a,k)=>({...a,[k]:Number(log[k]||0)}),{});
}
export function weightTrend(records,day){
 const rows=Object.entries(records).filter(([d,r])=>d<=day&&d>=shiftDate(day,-13)&&r.weight>0).sort();
 const avg=list=>sum(list,r=>Number(r[1].weight))/list.length;
 const current=rows.filter(([d])=>d>=shiftDate(day,-6)),before=rows.filter(([d])=>d<shiftDate(day,-6));
 return current.length>=2&&before.length>=2?(avg(current)-avg(before)).toFixed(1):null;
}

export function titleDate(title,today){
 const names=['الاحد','الاثنين','الثلاثاء','الاربعاء','الخميس','الجمعه','السبت'];
 const words=key(title).split(' ');
 if(words.includes('كل')||words.includes('يوميا'))return;
 if(words.includes('غدا')||words.includes('بكره')||words.includes('tomorrow'))return shiftDate(today,1);
 const weekday=names.findIndex(name=>words.includes(name)||words.includes(name.slice(2)));
 if(weekday>=0)return shiftDate(today,(weekday-new Date(today).getUTCDay()+7)%7);
}
export function effectiveReserve(samples,area){
 const rows=samples.filter(s=>s.task.area===area&&s.planned>0).slice(0,16).map(s=>s.actual/s.planned).sort((a,b)=>a-b);
 if(rows.length<3)return 0;
 return Math.min(90,Math.max(0,Math.round(90*(rows[Math.floor(.8*rows.length)]-1))));
}
export function sessionsAdvice(logs,day){
 const rows=Object.entries(logs||{}).filter(([d,r])=>d<day&&r.finished).sort(([a],[b])=>b.localeCompare(a)).slice(0,6);
 const runs=rows.filter(([,r])=>+r.time>0&&+r.km>0);
 const pace=r=>Math.round(60*r.time/r.km);
 const durations=rows.map(([,r])=>+r.duration).filter(n=>n>0);
 const tired=rows.slice(0,2).filter(([,r])=>Object.values(r).some(x=>x?.recovery==='tired'||x?.pain)).length;
 return {duration:durations.length?Math.round(sum(durations,n=>n)/durations.length):null,deload:tired===2,
  pace:runs.length?pace(runs[0][1]):null,change:runs.length>1?pace(runs[0][1])-pace(runs[1][1]):null};
}
