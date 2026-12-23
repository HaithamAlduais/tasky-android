import {areas,areasOf,applies} from './freedom.mjs';
import {linkedTo} from './deletion.mjs';
import {key} from './manager.mjs';
import {uid,shiftDate} from './model.mjs';
import {validTaskDate,milestoneDateBounds} from '../src/task-links.mjs';

export const routeOfArea=a=>a==='علاقات'?'عائلتي':a;
export const areaOfGoal=g=>['أسرتي','عائلتي'].includes(g.route)?'علاقات':g.route;
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const nameOf=s=>String(s??'').trim().replace(/\s+/g,' ');
const normalized=s=>nameOf(s).normalize('NFKC').toLowerCase().replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا');
const duplicate=(list,record,title)=>list.some(r=>r!==record&&normalized(r.title)===normalized(title));

export function categoryUse(data,name){
 return {tasks:data.tasks.filter(t=>t.area===name),goals:data.goals.filter(g=>areaOfGoal(g)===name),
  blocks:(data.windows||[]).filter(w=>w.areas.includes(name))};
}
export function changeArea(data,original,value,remove=false){
 const custom=data.customAreas||[],name=nameOf(value);
 const exists=original!=null;
 if(exists)check(custom.includes(original)&&!areas.includes(original),'الفئة الأساسية محمية أو لم تعد موجودة.');
 const used=exists?categoryUse(data,original):null;
 const linked=used&&(used.tasks.length||used.goals.length||used.blocks.length);
 if(remove){
  check(exists,'الفئة غير موجودة.');
  if(linked)check(name!==original&&areasOf(data).includes(name),'اختر الفئة التي ستنتقل إليها العناصر.');
  if(used.goals.length)check(!data.goals.some(g=>areaOfGoal(g)===name&&duplicate(used.goals,null,g.title)),'يوجد هدف بالاسم نفسه في الفئة البديلة. اختر فئة أخرى أو عدّل اسم الهدف.');
 }else{
  check(name.length<=32&&key(name)&&!['دين','حر','عائلتي','أسرتي','__proto__','prototype','constructor','new'].includes(name),'اختر اسمًا صالحًا للفئة.');
  check(!areasOf(data).some(a=>a!==original&&key(a)===key(name)),'هذه الفئة موجودة.');
 }
 if(!exists)return {...data,customAreas:[...custom,name]};
 const next={...data,customAreas:remove?custom.filter(a=>a!==original):custom.map(a=>a===original?name:a)};
 next.goals=data.goals.map(g=>g.route===original?{...g,route:routeOfArea(name)}:g);
 next.tasks=data.tasks.map(t=>t.area===original?{...t,area:name}:t);
 next.windows=(data.windows||[]).map(w=>!w.areas.includes(original)?w:
  {...w,areas:[...new Set(w.areas.map(a=>a===original?name:a))]});
 if(data.areaBlocks&&Object.hasOwn(data.areaBlocks,original)){
  const {[original]:rules,...rest}=data.areaBlocks;
  next.areaBlocks=remove?rest:{...rest,[name]:rules};
 }
 if(data.activeSession?.area===original)next.activeSession={...data.activeSession,area:name||null};
 for(const field of ['weekTargets','dailyCaps','monthCaps']){
  if(!Object.hasOwn(data[field]||{},original))continue;
  const {[original]:old,...rest}=data[field];
  next[field]=remove?rest:{...rest,[name]:old};
 }
 return next;
}

export function saveRecord(data,{kind,id,goalId},draft,today){
 if(kind==='area')return changeArea(data,id,draft.title);
 check(['goal','stage'].includes(kind),'نوع غير صالح.');
 const isGoal=kind==='goal',editing=id!=null;
 const g=data.goals.find(g=>g.id===(isGoal?id:goalId));
 if(!isGoal||editing)check(g,'الهدف غير موجود.');
 const original=isGoal?g:g.milestones?.find(m=>m.id===id);
 if(editing)check(original,'لم يعد العنصر موجودًا.');
 const title=nameOf(draft.title),due=draft.due||'';
 check(title&&title.length<=(isGoal?100:90),'اكتب اسمًا صالحًا.');
 check(!due||validTaskDate(due),'تاريخ غير صالح.');
 const item={...original,id:original?.id??uid(),title,due,notes:draft.notes??original?.notes??''};
 const dueChanged=due!==(original?.due||'');
 if(due&&dueChanged){
  check(due>=today,'اختر موعدًا من اليوم فصاعدًا.');
  check(!original?.startDate||due>=original.startDate,'الموعد يسبق البداية.');
  if(editing){
   const later=data.tasks.find(t=>!t.completed&&linkedTo(t,g.id,isGoal?undefined:id)&&[t.earliest,t.fixedDay,t.urgentSlot?.day,t.due].some(d=>d&&d>due));
   check(!later,'الموعد يسبق موعد مهمة مرتبطة · '+later?.title);
  }
 }
 if(!isGoal){
  const stages=g.milestones||[];
  check(!duplicate(stages,original,title),'توجد مرحلة بهذا الاسم في الهدف.');
  if(due&&dueChanged){
   const bounds=milestoneDateBounds(g,id);
   check((!bounds.min||due>=bounds.min)&&(!bounds.max||due<=bounds.max),'راجع ترتيب المراحل وموعد الهدف.');
  }
  const milestones=editing?stages.map(m=>m===original?item:m):[...stages,item];
  return {...data,goals:data.goals.map(x=>x===g?{...g,milestones}:x)};
 }
 const area=draft.area||areaOfGoal(g||{})||'عمل';
 check(areasOf(data).includes(area)||g&&areaOfGoal(g)===area,'فئة غير متاحة.');
 check(!duplicate(data.goals.filter(goal=>areaOfGoal(goal)===area),g,title),'يوجد هدف بهذا الاسم في الفئة.');
 check(!due||!dueChanged||!(g?.milestones||[]).some(m=>m.due&&m.due>due),'توجد مرحلة تنتهي بعد موعد الهدف.');
 item.route=areaOfGoal(g||{})===area?g.route:routeOfArea(area);
 item.milestones=g?.milestones||[];
 item.project=nameOf(draft.project??g?.project);
 const goals=editing?data.goals.map(v=>v===g?item:v):[...data.goals,item];
 const tasks=editing&&areaOfGoal(g)!==area?data.tasks.map(t=>String(t.goalId)===String(id)?{...t,area}:t):data.tasks;
 return {...data,goals,tasks};
}

export function nextBlockDay(w,today){
 if(!w.repeat)return;
 const from=[today,w.earliest,w.repeat.from].filter(Boolean).sort().at(-1);
 for(let i=0;i<366;i++){
  const day=shiftDate(from,i);
  if(applies(w,day))return day;
 }
}
export function removeBlock(data,id,day){
 const item=(data.windows||[]).find(w=>w.id===id);
 check(item,'الفترة غير موجودة.');
 if(!day)return {...data,windows:data.windows.filter(w=>w!==item)};
 check(item.repeat&&validTaskDate(day)&&applies(item,day),'تاريخ غير صالح لهذه الفترة.');
 return {...data,windows:data.windows.map(w=>w===item?{...w,skippedOccurrences:[...(w.skippedOccurrences||[]),day]}:w)};
}
