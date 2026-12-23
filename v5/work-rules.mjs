import {goalTree} from '../src/skill-tree.mjs';
import {blocked,status,statuses} from './coordination.mjs';
import {shiftDate,weekStartFor} from '../src/schedule.mjs';
import {validTaskDate} from '../src/task-links.mjs';

export function setReductions(ranges){
 if(!Array.isArray(ranges)||ranges.length>64)throw Error('الحد الأقصى ٦٤ فترة تخفيف.');
 const list=[...ranges].sort((a,b)=>a.from.localeCompare(b.from));
 for(const [i,r] of list.entries()){
  if(!validTaskDate(r.from)||!validTaskDate(r.until)||r.from>r.until||r.until>shiftDate(r.from,365))
   throw Error('راجع تاريخي البداية والنهاية. الحد الأقصى ٣٦٦ يومًا.');
  if(!Number.isInteger(r.percent)||r.percent<1||r.percent>100)throw Error('اختر نسبة من ١ إلى ١٠٠.');
  if(i&&list[i-1].until>=r.from)throw Error('تتداخل فترتا تخفيف. عدّل التواريخ أو ادمجهما.');
  if(list.slice(0,i).some(x=>x.id===r.id))throw Error('معرّف التخفيف مكرر.');
 }
 return list;
}
export const percentOn=(data,day)=>data.workReductions?.find(r=>r.from<=day&&r.until>=day)?.percent||0;
export const workBase=data=>data.weekTargets?.['عمل']??1200;
export const workDaily=data=>data.dailyCaps?.['عمل']||240;
export const reducedDay=(data,day,ordinary=workDaily(data))=>Math.floor(ordinary*(100-percentOn(data,day))/100);
const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
function cut(data,start,end){
 let weighted=0;
 for(const range of data.workReductions||[]){
  if(range.until<start||range.from>end)continue;
  weighted+=days(range.from>start?range.from:start,range.until<end?range.until:end)*range.percent;
 }
 return Math.round(workBase(data)*weighted/700);
}
// Round at the week boundary. Attributing successive differences makes the
// sum exact even when two adjacent ranges share a week or span New Year.
export function returnedMinutes(data,from,to=from){
 if(!data.workReductions?.length)return 0;
 let minutes=0;
 for(let start=weekStartFor(from,6);start<=to;start=shiftDate(start,7)){
  const end=shiftDate(start,6);
  minutes+=cut(data,start,end<to?end:to);
  if(start<from)minutes-=cut(data,start,shiftDate(from,-1));
 }
 return minutes;
}
export function workWeek(data,date){
 const from=weekStartFor(date,6),until=shiftDate(from,6),base=workBase(data);
 const released=cut(data,from,until);
 return {from,until,base,released,effective:base-released};
}
export function capacityRows(data,range){
 const rows=[];
 for(let d=weekStartFor(range.from,6);d<=range.until;d=shiftDate(d,7)){
  const week=workWeek(data,d);
  const start=d<range.from?range.from:d,end=week.until>range.until?range.until:week.until;
  rows.push({...week,coveredDays:days(start,end),releasedByRange:returnedMinutes(data,start,end)});
 }
 return rows;
}
export const validClock=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const clockMinute=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
export function checkStart(t){
 if(t.preferredStart&&t.notBeforeTime)throw Error('اختر وقتًا مفضّلًا أو حدّ بدء واحدًا.');
 if(!t.preferredStart&&!t.notBeforeTime)return;
 if(!validClock(t.preferredStart||t.notBeforeTime))throw Error('أدخل وقتًا صالحًا بنظام ٢٤ ساعة.');
 if(t.anchor||t.anytime||t.calendarSlot||t.urgentSlot||t.fixedDay)throw Error('خيارات البدء المرنة لا تجتمع مع الموعد الثابت أو خلال اليوم.');
 if(t.notBeforeTime&&!validTaskDate(t.earliest)&&!t.repeat)throw Error('حدّد تاريخ أول بدء مسموح.');
}
export function allowedMinute(t,day){
 if(!t.notBeforeTime)return 0;
 if(!t.repeat&&t.earliest&&day>t.earliest)return 0;
 return clockMinute(t.notBeforeTime);
}
export function canStart(t,day,minute){
 if(t.earliest&&day<t.earliest)return false;
 if(t.repeat&&(!t.repeat.days?.includes(new Date(day).getUTCDay())||day<t.repeat.from||day>t.repeat.until||t.skippedOccurrences?.includes(day)))return false;
 return minute>=allowedMinute(t,day);
}
export function clipStart(t,slots){
 if(!t.notBeforeTime)return slots;
 return slots.map(s=>({...s,start:Math.max(s.start,allowedMinute(t,s.day))})).filter(s=>s.start<s.end);
}
export function shortages(data,plan){
 const result=[];
 for(const t of data.tasks){
  if(t.completed||t.anytime)continue;
  const row=plan.tasks[t.id];if(!row)continue;
  const occurrences=row.occurrences?Object.entries(row.occurrences):[[null,row]];
  for(const [day,r] of occurrences){
   if(r.unscheduled>0&&r.due&&r.due<=plan.through)
    result.push({id:t.id,title:t.title,day,due:r.due,missing:r.unscheduled,reason:r.reason});
  }
 }
 return result.sort((a,b)=>a.due.localeCompare(b.due));
}

// A projected predecessor booking is not proof of completion.
export function waitingFor(data,t,today,plan){
 if(blocked(t,data,today))return {task:[statuses[status(t,data,today)],t.owner].filter(Boolean).join(' · ')};
 if(t.dependsOn){
  const parent=data.tasks.find(x=>String(x.id)===String(t.dependsOn));
  if(!parent?.completed)return {task:parent?.title||'مهمة سابقة غير موجودة'};
 }
 return t.goalId?goalTree(data,t.goalId,{today,plan})?.nodes.get(t.id)?.waitingFor:undefined;
}
export const inSession=(data,t)=>data.activeSession?.timers?.some(x=>x.taskId===t.id);
export function validateProgress(old,next){
 if(!old)return;
 if(Boolean(old.repeat)!==Boolean(next.repeat)&&(old.doneMinutes||Object.keys(old.occurrenceProgress||{}).length))
   throw Error('سُجّل تقدّم سابق. أنشئ مهمة منفصلة لتغيير نوع التكرار.');
 for(const [date,r] of Object.entries(old.occurrenceProgress||{})){
  if(!r.doneMinutes||r.completedDay)continue;
  if(!canStart(next,date,1439)||next.due&&date>next.due||next.minutes<r.doneMinutes)
   throw Error('يوجد تقدم غير مكتمل في '+date+' خارج التعديل. أكمل هذه المرة أولًا.');
 }
}

// Daily target, then one extra hour. A smaller explicit overall limit wins.
export function workCeiling(data){
 const target=workDaily(data);
 return Math.min(data.dailyLimit||1440,target+60);
}

// Infer ordering only for unambiguous sibling chapters. Never persist links.
export function chapterOrder(tasks){
 const groups=new Map(),links=new Map();
 const ordinals=['الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر'];
 for(const t of tasks){
  if(!t.milestoneId||!t.goalId||t.repeat||t.anchor||t.anytime||t.completed||t.urgentSlot)continue;
  const text=t.title.trim().toLowerCase().replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  const match=text.match(/^(.*?(?:شابتر|فصل|chapter))\s+(\d+|ال\S+)(?:\s|$)/u);
  if(!match)continue;
  const n=Number(match[2])||ordinals.indexOf(match[2])+1;
  if(!n)continue;
  const key=JSON.stringify([t.area,t.goalId,t.milestoneId,match[1]]);
  if(!groups.has(key))groups.set(key,new Map());
  const group=groups.get(key);
  group.set(n,group.has(n)?null:t);
 }
 for(const group of groups.values())for(const [n,t] of group){
  const prior=group.get(n-1);
  if(t&&prior&&!t.dependsOn&&!prior.dependsOn&&!t.urgent&&(!t.due||!prior.due||prior.due<=t.due))links.set(t.id,prior.id);
 }
 return links;
}
