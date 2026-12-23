import {Results,ScopeRemoval} from './Manage.jsx';
import {useState,useRef,useEffect} from 'react';
import {Check,Pencil,Plus,Trash2,X} from 'lucide-react';
import {num,dateLabel} from './model.mjs';
import {Strip} from './Strip.jsx';
import {removal} from './deletion.mjs';

const names={task:'المهمة',goal:'الهدف',stage:'المرحلة',area:'الفئة',block:'الفترة'};
export function Trash({ask,kind='task',item,goalId,day}){
 return <button type="button" className="trash73" aria-label={'حذف '+names[kind]+' '+item.title}
   onClick={()=>ask({kind,id:item.id,goalId,day})}><Trash2 size={18}/></button>
}

export function DeletePanel(props){
 const {target,cancel}=props;
 const group=['area','block'].includes(target.kind);
 const ref=useRef(null);
 useEffect(()=>{
  const d=ref.current;
  const back=e=>{e.preventDefault();e.stopImmediatePropagation();cancel()};
  d.showModal();
  window.addEventListener('baytna-back',back,true);
  return ()=>{window.removeEventListener('baytna-back',back,true);d.close()};
 },[]);
 const heading='حذف '+names[target.kind];
 return <dialog className="confirm73" ref={ref} aria-label={heading} onCancel={e=>{e.preventDefault();cancel()}} onClick={e=>{if(e.target===ref.current)cancel()}}>
  <article>
   <header><h2>{heading}</h2><button type="button" className="icon" aria-label="إغلاق التأكيد" onClick={cancel}><X size={18}/></button></header>
   {group?<ScopeRemoval {...props}/>:<RecordRemoval {...props} heading={heading}/>}
  </article>
 </dialog>
}

function RecordRemoval({source,target,current,cancel,commit,heading}){
 const [mode,select]=useState(null),[error,fail]=useState('');
 const {item,goal,stage,task,choice,modes,hasTimer,affected,removed,unblocked,shared,stopReserve,next}=removal(source,target,mode);
 const explains={
  once:['هذا التكرار فقط',target.day?dateLabel(target.day)+' · تبقى بقية التواريخ وسجل الإنجاز.':''],
  series:['المهمة وكل تكراراتها','يُحذف سجل التكرارات والتقدّم المرتبط بها.'],
  keep:task?['هذه المهمة فقط','تبقى المهام التالية دون شرط البدء بعد هذه المهمة.']:
   ['الاحتفاظ بالمهام',stage?'تبقى المهام تحت الهدف دون هذه المرحلة.':'تُحذف مراحل الهدف وتبقى المهام مع تقدّمها وملاحظاتها.'],
  all:task?['مع المهام التالية مباشرة','يشمل المهام التي تشترط إتمام هذه المهمة فقط.']:
   ['الحذف مع المهام المرتبطة','يشمل المهام المكتملة والتكرارات وملاحظاتها.']
 };
 const changed=source!==current;
 const note=task?'ستُحذف المهمة وملاحظاتها.':stage?'سيبقى الهدف وبقية المراحل.':'يشمل الحذف مراحل الهدف وملاحظاتها.';
 return <div className="stack">
    <div className="title73"><b dir="auto">{item.title}</b><small>{stage?goal.title+' · ':''}{target.kind==='goal'?num(goal.milestones?.length||0)+' مراحل · ':''}{task?.repeat?'مهمة متكررة':affected.length?'مهام مرتبطة · '+num(affected.length):note}</small></div>
    {(modes.length>1||task?.repeat)&&<div className="options73">
     {modes.map(k=><button key={k} aria-pressed={choice===k} onClick={()=>select(k)}><i>{choice===k&&<Check size={15}/>}</i><div><b>{explains[k][0]}</b><small>{explains[k][1]}</small></div></button>)}
    </div>}
    {affected.length>0&&<details className="list73"><summary>{task?'المهام التالية':choice==='all'?'المهام التي ستُحذف':'المهام التي ستبقى'} · {num(affected.length)}</summary>
     {affected.map(t=><div key={t.id} className="row"><span dir="auto">{t.title}</span><small>{t.repeat?'متكررة':t.completed?'مكتملة':''}</small></div>)}
    </details>}
    {goal&&affected.length>0&&choice==='all'&&<small>{note}</small>}
    {(removed.length>1||!task&&removed.length>0)&&<small>عدد المهام التي ستُحذف · {num(removed.length)}{removed.some(t=>t.repeat)?' مع كل تكراراتها':''}</small>}
    {shared.length>0&&<p className="risk">ستُحذف هذه المهام أيضًا من ارتباطاتها الأخرى · {shared.map(t=>t.title).join('، ')}</p>}
    {unblocked.length>0&&<small>سيُزال شرط البدء عن {unblocked.map(t=>t.title).join('، ')}</small>}
    {stopReserve&&<small>سيتوقف حجز التواصل التلقائي. يبقى الشخص في علاقاتك.</small>}
    {(error||changed||hasTimer)&&<p role="alert" className="risk">{error||(changed?'تغيّرت الأجندة. أغلق التأكيد وراجعها مجددًا.':'أنهِ جلسة التركيز أولًا حتى لا تفقد وقتك.')}</p>}
    <div className="pair foot73"><button type="button" className="remove73" disabled={changed||hasTimer} onClick={()=>{
      try{commit(next)}catch{fail('تعذّر الحفظ. لم يتم الحذف.')}
    }}><Trash2 size={17}/>{choice==='once'?'حذف التكرار':choice==='series'?'حذف السلسلة':choice==='all'?'حذف الكل':heading}</button>
    <button type="button" className="soft" onClick={cancel}>إلغاء</button></div>
   </div>
}
export function FindList({data,query,plan,today,pending,identity,relatedNotes,label,detail,ask,add,manage,tab,setTab}){
 const matches=s=>s.toLowerCase().includes(query.trim().toLowerCase());
 const items=tab==='task'?(pending||data.tasks).filter(t=>matches(t.title+' '+identity(data,t)+' '+label(t)+' '+relatedNotes(data,t))).map(t=>{
  const next=plan.tasks[t.id]?.bookings[0],day=next?.occurrenceDay||today;
  return <div className="result73" key={t.id}>
    <button className="line" onClick={()=>detail(t,day)}><div><b dir="auto">{t.title}</b><small>{identity(data,t)||label(t)}</small></div>
    <small>{t.completed?'تمّت':next?dateLabel(next.day,true):t.anytime?'خلال اليوم':'بانتظار وقت'}</small></button>
    <button className="pencil74" aria-label={'تعديل المهمة '+t.title} onClick={()=>manage('task',t,day)}><Pencil size={16}/></button>
    <Trash ask={ask} item={t} day={day}/>
  </div>;
 }):null;
 const labels={task:'مهمة جديدة',goal:'هدف جديد',stage:'مرحلة جديدة',area:'فئة جديدة',block:'فترة جديدة'};
 return <>
  {!pending&&<Strip label="نتائج البحث" value={tab} change={setTab} options={[[ 'task','المهام'],['goal','الأهداف'],['stage','المراحل'],['area','الفئات'],['block','الفترات']]}/>}
  <div>{tab==='task'?items.length?items:<p className="empty73">{query?'لا توجد نتائج':'لا توجد مهام'}</p>:<Results kind={tab} {...{data,matches,ask,manage,Trash}}/>}</div>
  {tab==='stage'&&!data.goals.length?<button className="soft" onClick={()=>manage('goal')}>أنشئ هدفًا أولًا</button>:
   <button className="soft create74" onClick={()=>tab==='task'?add('عمل',{title:query.trim()}):manage(tab)}><Plus size={17}/>{labels[tab]}</button>}
 </>
}
