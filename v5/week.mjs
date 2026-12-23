import {effortLogs} from './learning.mjs';
import {shiftDate,weekStartFor} from '../src/schedule.mjs';
export const routes=['عمل','علم'];
export const cleanName=text=>String(text??'').normalize('NFKC').trim().replace(/\s+/gu,' ');
export const keyFor=text=>cleanName(text).toLowerCase().replace(/[\sـ\u064b-\u065f]/gu,'');
export function projectNames(data){
 const names=new Map();
 for(const value of [...data.goals.map(g=>g.project),...data.tasks.map(t=>t.project)]){
   const k=keyFor(value);
   if(k&&!names.has(k))names.set(k,cleanName(value));
 }
 return [...names.values()];
}
export function canonicalProject(data,name){
 return projectNames(data).find(p=>keyFor(p)===keyFor(name))||cleanName(name);
}
export const projectOf=(data,t)=>data.goals.find(g=>g.id===t.goalId)?.project??t.project??'';
export const goalArea=g=>g?.lifeArea==='learning'||(!g?.lifeArea&&g?.type==='علمي')?'علم':'عمل';
export function areaOf(data,t){
 const goal=data.goals.find(g=>g.id===t.goalId);
 return t.area || goalArea(goal);
}
export function restDays(data){
 const chosen=[...new Set(data.restDays||[])].filter(d=>Number.isInteger(d)&&d>=0&&d<=6);
 return chosen.length===3?chosen:[4,5,6];
}
export function minutesLogged(t,from,to){
  const entries=effortLogs(t);
  return entries.reduce((n,l)=>n+(l.day>=from&&l.day<=to?l.minutes:0),0);
}
export function weekly(data,plan,day){
  const from=weekStartFor(day,6),to=shiftDate(from,6);
  return routes.map((type,i)=>{
    const group=data.tasks.filter(t=>areaOf(data,t)===type);
    const ids=new Set(group.map(t=>t.id));
    const done=plan.focusClock?Object.entries(plan.focusClock.minutes).reduce((v,[d,areas])=>v+(d>=from&&d<=to?areas[type]||0:0),0):group.reduce((n,t)=>n+minutesLogged(t,from,to),0);
    const planned=plan.days.filter(d=>d.date>=from&&d.date<=to).flatMap(d=>d.bookings).reduce((n,b)=>n+(ids.has(b.taskId)?b.end-b.start:0),0);
    const cap=plan.days.filter(d=>d.date>=from&&d.date<=to&&!(d.recovery&&type==='عمل'&&!data.planStart)).flatMap(d=>d.blocks)
      .filter(b=>b.id===(type==='عمل'?'work-am':'learn-pm')).reduce((n,b)=>n+b.end-b.start,0);
    return {type,done,planned,cap};
  })
}
