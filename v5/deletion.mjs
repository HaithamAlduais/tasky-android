import {linksForTask,validTaskDate} from '../src/task-links.mjs';
import {applies} from './freedom.mjs';
import {shiftDate} from '../src/schedule.mjs';

const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
export const linkedTo=(task,goalId,milestoneId)=>linksForTask(task).some(l=>
 same(l.goalId,goalId)&&(milestoneId==null||same(l.milestoneId,milestoneId)));

export function occurrenceFor(task,day,plan){
 if(!task.repeat)return;
 const possible=d=>validTaskDate(d)&&applies(task,d)&&!task.occurrenceProgress?.[d]?.completedDay;
 if(possible(day))return day;
 const next=plan.tasks[task.id]?.bookings.find(b=>possible(b.occurrenceDay));
 if(next)return next.occurrenceDay;
 const from=[day,task.earliest,task.repeat.from].filter(validTaskDate).sort().at(-1);
 if(from)for(let i=0;i<366;i++){
  const d=shiftDate(from,i);
  if(possible(d))return d;
 }
}

// A milestone is scoped by its parent goal. Retain unrelated links and
// promote the next link when a task loses its primary goal.
function unlink(task,goalId,stageId){
 const links=linksForTask(task);
 const remaining=links.flatMap(l=>{
  if(!same(l.goalId,goalId))return [l];
  if(stageId==null)return [];
  return [same(l.milestoneId,stageId)?{...l,milestoneId:''}:l];
 });
 const [primary,...extra]=linksForTask({goalLinks:remaining});
 return {...task,goalId:primary?.goalId??'',milestoneId:primary?.milestoneId??'',goalLinks:extra,guided:false};
}

export function removal(data,target,mode){
 const {kind,id,goalId,day}=target;
 if(!['task','goal','stage'].includes(kind)||id==null||id==='')throw Error('طلب حذف غير صالح.');
 const task=kind==='task'?data.tasks.find(t=>same(t.id,id)):null;
 const goal=kind==='task'?null:data.goals.find(g=>same(g.id,kind==='goal'?id:goalId));
 const stage=kind==='stage'?goal?.milestones?.find(m=>same(m.id,id)):null;
 const item=kind==='stage'?stage:goal||task;
 if(!item)throw Error('لم يعد هذا العنصر موجودًا.');
 const related=data.tasks.filter(t=>task?same(t.dependsOn,id)&&!same(t.id,id):linkedTo(t,goal.id,stage?.id));
 const single=!!(task?.repeat&&validTaskDate(day)&&applies(task,day)&&!task.occurrenceProgress?.[day]?.completedDay);
 const modes=task?.repeat?(single?['once','series']:['series']):related.length?['keep','all']:['keep'];
 const choice=mode||modes[0];
 if(!modes.includes(choice))throw Error('تغيّرت خيارات الحذف. راجع العنصر مجددًا.');
 const removed=new Set();
 if(task&&choice!=='once')removed.add(String(task.id));
 if(choice==='all')for(const child of related)removed.add(String(child.id));
 const affected=related;
 const hasTimer=(data.activeSession?.timers||[]).some(timer=>
  removed.has(String(timer.taskId))||choice==='once'&&same(timer.taskId,id)&&timer.occurrenceDay===day);
 const unblocked=[],reserves=new Set(),shared=[];
 const tasks=[];
 for(const t of data.tasks){
  if(removed.has(String(t.id))){
   if(t.relationship?.personId)reserves.add(String(t.relationship.personId));
   if(goal&&linksForTask(t).some(l=>!same(l.goalId,goal.id)||stage&&!same(l.milestoneId,id)))shared.push(t);
   continue;
  }
  let next=t;
  if(choice==='once'&&same(t.id,id)){
   next={...t,skippedOccurrences:[...(t.skippedOccurrences||[]),day]};
  }else if(goal&&linkedTo(t,goal.id,stage?.id)){
   next=unlink(t,goal.id,stage?.id);
  }
  if(t.dependsOn!=null&&removed.has(String(t.dependsOn))){
   next={...next,dependsOn:''};unblocked.push(t);
  }
  tasks.push(next);
 }
 const goals=!goal?data.goals:stage?data.goals.map(g=>g===goal?{...g,milestones:g.milestones.filter(m=>m!==stage)}:g):data.goals.filter(g=>g!==goal);
 const next={...data,tasks,goals};
 if(goal&&!stage&&same(data.selectedGoal,id))next.selectedGoal='';
 if(reserves.size)next.contacts=(data.contacts||[]).map(c=>reserves.has(String(c.id))?{...c,reserve:false}:c);
 return {item,goal,stage,task,affected,choice,modes,next,hasTimer,unblocked,shared,
  removed:data.tasks.filter(t=>removed.has(String(t.id))),stopReserve:reserves.size>0};
}
