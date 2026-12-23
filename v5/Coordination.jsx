import {useState} from 'react';
import {Strip} from './Strip.jsx';
import {num,uid} from './model.mjs';
import {signalKey,passes,describe,statuses,status,memoryKinds} from './coordination.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';
import {waitingFor,canStart} from './work-rules.mjs';

export function Memory({data,save}){
 const entries=data.planningMemory||[];
 const [item,set]=useState(null),[error,fail]=useState('');
 function commit(next){
  try{save({...data,planningMemory:next});set(null);fail('')}
  catch{fail('تعذّر حفظ الذاكرة')}
 }
 return <details className="planning-memory"><summary>ذاكرة التخطيط · {num(entries.length)}</summary>
 <div className="stack">
 <small>محفوظة على هذا الجهاز. لا تدخل في الحالة إلا إذا اخترت مشاركتها.</small>
 {entries.map(x=><button key={x.id} className="line" onClick={()=>set({...x})}><span>{memoryKinds[x.kind]} · {x.text}</span></button>)}
 {item?<><Strip label="نوع المعلومة" options={Object.entries(memoryKinds)} value={item.kind} change={kind=>set({...item,kind})}/>
 <textarea maxLength={800} aria-label="المعلومة" rows={3} value={item.text} onChange={e=>set({...item,text:e.target.value})}/>
 <div className="pair"><button className="primary" disabled={!item.text.trim()} onClick={()=>commit([...entries.filter(x=>x.id!==item.id),{...item,text:item.text.trim()}])}>حفظ المعلومة</button>
 <button className="soft" onClick={()=>set(null)}>إلغاء</button></div>
 {entries.some(x=>x.id===item.id)&&<button className="quiet" onClick={()=>commit(entries.filter(x=>x.id!==item.id))}>حذف المعلومة</button>}
 </>:<button className="soft" onClick={()=>set({id:uid(),kind:'decision',text:''})}>إضافة قرار أو تفضيل</button>}
 {error&&<small role="alert">{error}</small>}</div></details>
}

export function Assignment({draft,change,data,today}){
 const [kind,choose]=useState('task'),[value,type]=useState(''),[target,count]=useState(1);
 const mode=draft.gate?.any?'any':'all';
 const rules=draft.gate?.[mode]||(draft.gate?[draft.gate]:[]);
 const setRules=(items,m=mode)=>change({gate:items.length?{[m]:items}:undefined,signals:undefined});
 const options=data.tasks.filter(t=>t.id!==draft.id&&!t.repeat);
 const label=value.trim();
 const add=()=>{
  const r=kind==='count'?{count:{name:label,target}}:{[kind]:label};
  setRules([...rules,r]);type('');
 };
 return <details className="assignment"><summary>المسؤول وشروط البدء{draft.owner?' · '+draft.owner:''}</summary>
 <div className="stack">
 <input aria-label="المسؤول" maxLength={100} placeholder="أنا · أو اكتب اسم الشخص أو الوكيل" value={draft.owner||''} onChange={e=>change({owner:e.target.value||undefined})}/>
 <Strip label="الانتظار" value={draft.hold||''} options={[[ '',draft.owner?'مفوّضة':'جاهزة'],['person','شخص'],['decision','قرار'],['condition','شرط']]} change={v=>change({hold:v||undefined})}/>
 <small>التفويض والانتظار يوقفان حجز وقتك. لا يرسل تاسكي شيئًا إلى المسؤول.</small>
 {rules.length>0&&<Strip label="تحقق الشروط" value={mode} options={[[ 'all','كل الشروط'],['any','أحد الشروط']]} change={m=>setRules(rules,m)}/>}
 {rules.map((r,i)=><div key={i} className="row"><span>{describe(r,draft,data)}</span><button type="button" className="subtle" onClick={()=>setRules(rules.filter((_,j)=>i!==j))}>إزالة</button></div>)}
 <Strip label="نوع الشرط" value={kind} options={[[ 'task','مهمة'],['count','عدد'],['date','تاريخ'],['approval','موافقة'],['flag','تحقّق']]} change={v=>{choose(v);type('')}}/>
 {kind==='task'?(options.length?<Strip label="المهمة المطلوبة" value={value} options={options.map(t=>[t.id,t.title])} change={type}/>:<small>لا توجد مهمة أخرى متاحة</small>):
 <input type={kind==='date'?'date':'text'} aria-label="قيمة الشرط" maxLength={120} placeholder="اسم الشرط" value={value} onChange={e=>type(e.target.value)}/>}
 {kind==='count'&&<input aria-label="العدد المطلوب" type="number" min="1" value={target||''} onChange={e=>count(+e.target.value)}/>}
 <button type="button" className="soft" disabled={!label||kind==='count'&&(!Number.isSafeInteger(target)||target<1)} onClick={add}>إضافة شرط</button>
 {draft.id&&draft.gate&&<small>تعديل الشروط يتطلب إعادة تأكيدها.</small>}
 </div></details>
}

function Signals({rule,t,data,today,set}){
 if(!rule)return null;
 const children=rule.all||rule.any;
 if(children)return <div className="gate-group"><b>{rule.all?'كل الشروط':'أحد الشروط'}</b>
  {children.map((r,i)=><Signals key={i} rule={r} {...{t,data,today,set}}/>)}</div>;
 const yes=passes(rule,t,data,today),key=signalKey(rule);
 const update=v=>set({...t,signals:{...t.signals,[key]:v}});
 const n=t.signals?.[key]||0;
 return <div className="row"><span>{describe(rule,t,data)}</span>
 {rule.count?<div className="row"><button className="soft" disabled={!n} onClick={()=>update(n-1)}>−</button><button className="soft" disabled={n>=rule.count.target} onClick={()=>update(n+1)}>+</button></div>:
 rule.date||rule.task?<small>{yes?'تحقق':'بانتظار'}</small>:<button className="subtle" aria-pressed={yes} onClick={()=>update(!yes)}>{yes?'تراجع':rule.approval?'أوافق':'تحقق'}</button>}</div>
}

export function FollowUp({data,task,today,plan,patch}){
 const t=data.tasks.find(x=>x.id===task.id);
 const [error,fail]=useState('');
 if(!t||t.completed||!(t.owner||t.gate||t.hold))return null;
 const set=next=>patch({tasks:data.tasks.map(x=>x===t?next:x)});
 const copy=async()=>{
  const text=['Task: '+t.title,t.due&&'Due: '+t.due,t.notes,'Prepare the result for my review. Report blockers. No external sending, publishing or financial actions.'].filter(Boolean).join('\n');
  try{
   if(globalThis.BaytnaAndroid){if(!globalThis.BaytnaAndroid.copyTaskyText(text))throw Error()}
   else await navigator.clipboard.writeText(text);
   fail('نُسخت التعليمات دون إرسال')
  }catch{fail('تعذّر النسخ')}
 };
 const active=data.activeSession?.timers?.some(v=>v.taskId===t.id);
 return <section className="stack follow-up"><b>{statuses[status(t,data,today)]} {t.owner&&' · '+t.owner}</b>
 {active?<small>أنهِ جلسة التركيز قبل تغيير الشروط</small>:<>
 <Signals rule={t.gate} {...{t,data,today,plan,set}}/>
 {t.hold&&<button className="soft" onClick={()=>set({...t,hold:null})}>إنهاء الانتظار</button>}
 {t.owner&&<>
 <button className="soft" onClick={copy}>نسخ تعليمات التفويض</button>
 {error&&<small role="status">{error}</small>}
 <button className="primary" disabled={!!waitingFor(data,{...t,owner:null},today,plan)||!canStart(t,today,plan.days.find(d=>d.date===today)?.elapsedMinute??0)} onClick={()=>set(recordTaskMinutes(t,undefined,t.minutes,today))}>استلمت العمل مكتملًا</button>
 </>}
 </>}</section>
}
