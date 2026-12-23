import {shiftDate} from '../src/schedule.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';

const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^a-zء-ي]+/gu,' ').trim();
const actionGroups=[
 ['تصوير','اصور','صور','filming','shoot'],['تسجيل','اسجل','record'],['مونتاج','تحرير','تعديل','edit','editing'],
 ['نشر','انشر','publish'],['كتابه','اكتب','write','writing'],['مراجعه','راجع','review'],['قراءة','اقرأ','read'],
 ['برمجة','تطوير','تكويد','code','coding'],['تصميم','design'],['اجتماع','meeting'],['تدريب','تمرين','workout']];
const actions=new Map(actionGroups.flatMap(group=>group.map(w=>[clean(w),clean(group[0])])));
const tokens=s=>clean(s).split(' ').map(x=>x.replace(/^ال/,'')).filter(x=>x.length>=3&&!['اليوم','غدا','مهم','عاجل','دقيقه','دقائق','ساعه','بعد','قبل','مهمه','جديد','جديده'].includes(x));
const action=s=>tokens(s).map(w=>actions.get(w)).find(Boolean)||tokens(s)[0];
const same=(a,b)=>a.area===b.area&&(a.meetPerson||'')===(b.meetPerson||'');
const median=list=>{const n=list.length;list.sort((a,b)=>a-b);return Math.round((list[Math.floor(n/2)]+list[Math.floor((n-1)/2)])/2)};

// Keep measured effort separate from credited progress. A finished-early task
// can have 30 planned minutes and 18 measured minutes. Never infer the latter
// from ticking a checkbox or from wall time while the app is backgrounded.
export function saveTimer(task,timer,{today,zone,early=false,solo=true}){
 const day=timer.occurrenceDay;
 const row=day?task.occurrenceProgress?.[day]:task;
 const done=row?.doneMinutes||0;
 const planned=row?.estimateMinutes||task.minutes;
 if(!timer.elapsedMinutes||row?.completedDay||task.completed||done!==(timer.done||0))return task;
 const total=early?planned:Math.min(planned,done+timer.elapsedMinutes);
 if(total<=done)return task;
 const updated=recordTaskMinutes(task,day,total,today);
 const key=day||'once';
 const logs=task.focusEvidence||{};
 const last=done?logs[key]:null;
 if(done&&(!last||last.credited!==done||last.complete)||!solo||!timer.startedAt){
  const copy={...logs};delete copy[key];return {...updated,focusEvidence:copy};
 }
 const startedAt=last?.startedAt||timer.startedAt;
 const [h,m]=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(startedAt).split(':').map(Number);
 const sample={startedAt,zone,minute:h*60+m,actual:(last?.actual||0)+timer.elapsedMinutes,
  credited:total,planned,complete:total===planned,sessions:(last?.sessions||0)+1,day:today};
 return {...updated,focusEvidence:{...logs,[key]:sample}};
}
export function evidence(tasks){
 return tasks.flatMap(task=>Object.entries(task.focusEvidence||{}).flatMap(([key,s])=>{
  const row=key==='once'?task:task.occurrenceProgress?.[key];
  if(!s.complete||!(row?.completedDay||row?.completed)||row.completedDay!==s.day||row.doneMinutes!==s.credited||s.actual<1||s.actual>1440)return [];
  return [{...s,task}];
 })).sort((a,b)=>b.startedAt-a.startedAt);
}
// Keep progressLog immutable: undo uses credited minutes. Only substitute
// measured effort in reports and in the daily/weekly capacity ledger.
export function effortLogs(task){
 const entries=[[task,'once'],...Object.entries(task.occurrenceProgress||{}).map(([day,row])=>[row,day])];
 return entries.flatMap(([row,key])=>{
  const log=row?.progressLog||[],s=task.focusEvidence?.[key];
  if(!s?.complete||s.credited!==row.doneMinutes||row.completedDay!==s.day||log.at(-1)?.day!==s.day)return log;
  return [...log.slice(0,-1),{...log.at(-1),minutes:Math.max(0,log.at(-1).minutes+s.actual-s.credited)}];
 });
}
export function learnedMinutes(target,tasks){
 if(!action(target.title))return;
 const candidates=evidence(tasks).filter(s=>same(s.task,target)&&action(target.title)===action(s.task.title));
 const exact=candidates.filter(s=>clean(s.task.title)===clean(target.title));
 const picked=(exact.length>=2?exact:candidates).slice(0,9);
 if(picked.length>=2)return median(picked.map(s=>s.actual));
}
export function productiveTime(target,samples,zone){
 if(target.anchor||target.urgent||target.urgentSlot||target.calendarSlot||target.anytime||target.preferredSlot)return;
 const group=samples.filter(s=>same(s.task,target)&&s.zone===zone&&s.actual>=5&&!s.task.anchor);
 const similar=group.filter(s=>action(s.task.title)===action(target.title));
 const bins=new Map();
 for(const s of (similar.length>=3?similar:group).slice(0,32)){
  const bin=Math.floor(s.minute/180);
  if(!bins.has(bin))bins.set(bin,[]);
  bins.get(bin).push(s);
 }
 const scored=[...bins.values()].filter(list=>new Set(list.map(s=>s.day)).size>=3).map(list=>({
  minute:median(list.map(s=>s.minute)),
  score:median(list.map(s=>Math.min(150,100*s.planned/s.actual)/Math.sqrt(s.sessions)))+Math.min(list.length,8)
 })).sort((a,b)=>b.score-a.score);
 if(scored[0]&&(!scored[1]||scored[0].score>scored[1].score+3))return scored[0].minute;
}
export function cadence(target,tasks,today){
 if(target.repeat||!clean(target.title)||target.relationship)return;
 const matches=tasks.filter(t=>same(t,target)&&clean(t.title)===clean(target.title)&&(!target.goalId||t.goalId===target.goalId));
 if(matches.some(t=>!t.completed&&t.id!==target.id&&(!t.repeat?.until||t.repeat.until>=today)))return;
 const dates=[...new Set(matches.filter(t=>!t.repeat&&t.completed&&t.completedDay&&t.completedDay<=today).map(t=>t.completedDay))].sort().slice(-3);
 if(dates.length!==3)return;
 for(const n of [1,7]){
  if(shiftDate(dates[0],n)!==dates[1]||shiftDate(dates[1],n)!==dates[2]||shiftDate(dates[2],n)<today)continue;
  return {label:n===1?'يوميًا':'أسبوعيًا',days:n===1?[0,1,2,3,4,5,6]:[new Date(dates[2]).getUTCDay()],next:shiftDate(dates[2],n)};
 }
}
export function nextHabit(tasks,today){
 const recent=tasks.filter(t=>t.completed&&!t.repeat&&t.completedDay>=shiftDate(today,-7)&&!t.relationship&&!t.anchor).sort((a,b)=>b.completedDay.localeCompare(a.completedDay));
 for(const task of recent){
  const pattern=cadence(task,tasks,today);
  if(pattern)return {task,pattern};
 }
}
export function learnedParent(target,tasks){
 const key=action(target.title);
 if(!key||target.dependsOn)return;
 const votes=new Map(),ids=new Map(tasks.map(t=>[t.id,t]));
 const finished=tasks.filter(t=>t.completed&&same(t,target)&&!t.repeat);
 for(const t of finished.filter(t=>action(t.title)===key)){
  let parent=ids.get(t.dependsOn);
  if(!parent&&!t.dependsOn&&t.goalId&&t.completedDay){
   // Use only a unique immediately preceding stage of work, never array order.
   const before=finished.filter(p=>p.goalId===t.goalId&&p.completedDay<t.completedDay&&p.completedDay>=shiftDate(t.completedDay,-7)).sort((a,b)=>b.completedDay.localeCompare(a.completedDay));
   if(before[0]&&before[0].completedDay!==before[1]?.completedDay)parent=before[0];
  }
  const from=action(parent?.title);
  if(!from||from===key||!parent.completed||!same(t,parent))continue;
  if(!votes.has(from))votes.set(from,new Set());
  votes.get(from).add(parent.id);
 }
 const ranked=[...votes].sort((a,b)=>b[1].size-a[1].size);
 if(!ranked.length||ranked[0][1].size<2||ranked[0][1].size===ranked[1]?.[1].size)return;
 const parents=tasks.filter(t=>same(t,target)&&t.id!==target.id&&!t.completed&&!t.repeat&&!t.anytime&&action(t.title)===ranked[0][0]&&
   (t.goalId||'')===(target.goalId||'')&&(!target.milestoneId||t.milestoneId===target.milestoneId));
 if(parents.length===1)return parents[0];
}
const spare=r=>r.bookings.reduce((n,b)=>n+(b.reserveMinutes||0),0);
export function safeChange(base,trial,allowLater=false){
 for(const [id,row] of Object.entries(base.tasks)){
  const changed=trial.tasks[id];
  for(const [day,old] of (row.occurrences?Object.entries(row.occurrences):[[null,row]])){
   const next=row.occurrences?changed?.occurrences?.[day]:changed;
   if(!next||next.unscheduled>old.unscheduled||spare(next)>spare(old))return false;
   if(!allowLater&&next.bookings.at(-1)?.day>old.bookings.at(-1)?.day)return false;
  }
 }
 return true;
}
export function lighterToday(plan,today,simulate){
 const day=plan.days.find(d=>d.date===today);
 if(!day)return;
 const load=d=>d.bookings.filter(b=>b.kind!=='fixed').reduce((n,b)=>n+b.minutes,0);
 const minutes=load(day);
 const free=day.free.reduce((n,s)=>n+s.end-s.start,0);
 const capacity=Math.max(1,Math.min(free+minutes,840-day.occupied));
 if(minutes<30||minutes<capacity*.85&&!spare(day))return;
 const trial=simulate(),other=trial.days.find(d=>d.date===today);
 const saved=minutes-load(other);
 if(saved>=15&&safeChange(plan,trial,true))return saved;
}
