import {validTaskDate} from '../src/task-links.mjs';

export const statuses={ready:'جاهزة',running:'قيد التنفيذ',delegated:'مفوّضة',person:'بانتظار شخص',decision:'بانتظار قرار',condition:'بانتظار شرط',done:'مكتملة'};
export const memoryKinds={profile:'معلوماتي',project:'مشاريعي',people:'فريق العمل',tool:'الأدوات',decision:'قرارات',preference:'تفضيلات',correction:'تصحيحات'};
export const check=(ok,message)=>{if(!ok)throw Error(message)};
export const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
export const label=v=>typeof v==='string'&&v.trim()&&v.length<=120;
export function dependencies(rule){
 if(!rule)return [];
 if(rule.all||rule.any)return (rule.all||rule.any).flatMap(dependencies);
 return rule.task?[rule.task]:[];
}
export function validateRule(rule,depth=0){
 check(plain(rule)&&depth<=5&&Object.keys(rule).length===1,'تحقق من بنية شرط الإطلاق');
 const [k]=Object.keys(rule),v=rule[k];
 if(k==='any'||k==='all'){
  check(Array.isArray(v)&&v.length>0&&v.length<=30,'اختر من شرط واحد إلى ٣٠ شرطًا');
  v.forEach(r=>validateRule(r,depth+1));
 }else if(k==='count'){
  check(plain(v)&&Object.keys(v).length===2&&label(v.name)&&Number.isSafeInteger(v.target)&&v.target>0,'حدّد اسم العدّاد والعدد المطلوب');
 }else if(k==='date')check(validTaskDate(v),'تاريخ الشرط غير صالح');
 else check(['approval','task','flag'].includes(k)&&label(v),'شرط غير معروف أو فارغ');
}
export function validateWorkflow(t){
 check(!t.owner||label(t.owner),'حدّد المسؤول');
 check(!t.hold||['person','decision','condition'].includes(t.hold),'حالة الانتظار غير صالحة');
 if(!t.gate&&!t.owner&&!t.hold)return;
 check(!t.repeat&&!t.anchor&&!t.fixedDay&&!t.urgentSlot&&!t.calendarSlot&&!t.anytime&&!t.relationship,'استخدم مهمة مرنة غير متكررة للتفويض والشروط');
 if(t.gate)validateRule(t.gate);
}
export function passes(r,t,data,day){
 if(!r)return true;
 if(r.all)return r.all.every(x=>passes(x,t,data,day));
 if(r.any)return r.any.some(x=>passes(x,t,data,day));
 if(r.date)return day>=r.date;
 if(r.task)return !!data.tasks.find(x=>x.id===r.task)?.completed;
 const value=t.signals?.[signalKey(r)];
 return r.count?Number(value||0)>=r.count.target:value===true;
}
export const signalKey=r=>r.count?'count:'+r.count.name:r.approval?'approval:'+r.approval:'flag:'+r.flag;
export function status(t,data,day){
 if(t.completed)return 'done';
 if(t.hold)return t.hold;
 if(t.owner)return 'delegated';
 if(!passes(t.gate,t,data,day))return 'condition';
 if(data.activeSession?.timers?.some(x=>x.taskId===t.id))return 'running';
 return 'ready';
}
export const blocked=(t,data,day)=>['person','delegated','decision','condition'].includes(status(t,data,day));
export function pausedIds(data,day){
 const ids=new Set(data.tasks.filter(t=>blocked(t,data,day)).map(t=>t.id));
 if(!ids.size)return ids;
 let grew=true;
 while(grew){
  grew=false;
  for(const t of data.tasks){
   if(ids.has(t.id)||t.completed||t.anchor||t.urgentSlot)continue;
   const stages=t.milestoneId&&data.goals.find(g=>g.id===t.goalId)?.milestones;
   const idx=stages?stages.findIndex(s=>s.id===t.milestoneId):-1;
   if(ids.has(t.dependsOn)||idx>0&&data.tasks.some(p=>ids.has(p.id)&&p.goalId===t.goalId&&stages.slice(0,idx).some(m=>m.id===p.milestoneId))){
    ids.add(t.id);grew=true;
   }
  }
 }
 return ids;
}
export function validateLinks(data){
 const map=new Map(data.tasks.map(t=>[t.id,t])),seen=new Set(),stack=new Set();
 function visit(t){
  if(!t||seen.has(t.id)||t.completed)return;
  check(!stack.has(t.id),'حلقة في شروط المهمة · '+t.title);
  stack.add(t.id);
  const refs=dependencies(t.gate);
  for(const id of refs){
   const p=map.get(id);
   check(p&&!p.repeat&&!p.anytime,'شرط يحتاج مهمة مجدولة أو مفوّضة غير متكررة · '+t.title);
   visit(p);
  }
  visit(map.get(t.dependsOn));
  const stages=t.milestoneId&&data.goals.find(g=>g.id===t.goalId)?.milestones;
  const i=stages?stages.findIndex(m=>m.id===t.milestoneId):-1;
  if(i>0)for(const p of data.tasks)if(p.goalId===t.goalId&&stages.slice(0,i).some(m=>m.id===p.milestoneId))visit(p);
  stack.delete(t.id);seen.add(t.id);
 }
 for(const t of data.tasks)if(t.gate)visit(t);
}
export function describe(r,t,data){
 if(!r)return '';
 if(r.all||r.any)return '('+(r.all||r.any).map(x=>describe(x,t,data)).join(r.all?' و ':' أو ')+')';
 if(r.task)return 'إتمام '+(data.tasks.find(x=>x.id===r.task)?.title||'مهمة غير متاحة');
 if(r.count)return r.count.name+' '+(t.signals?.[signalKey(r)]||0)+' / '+r.count.target;
 if(r.date)return 'بلوغ '+r.date;
 return r.approval?'موافقتك · '+r.approval:r.flag;
}
