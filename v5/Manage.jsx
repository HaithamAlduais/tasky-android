import {useRef,useState} from 'react';
import {Check,Pencil,Tag,Clock3,Target,Flag,LockKeyhole,Trash2} from 'lucide-react';
import {Strip,DateStrip} from './Strip.jsx';
import {areas,areasOf} from './freedom.mjs';
import {num,dateLabel,clockLabel} from './model.mjs';
import {linkedTo} from './deletion.mjs';
import {areaOfGoal,categoryUse,changeArea,removeBlock,saveRecord,nextBlockDay} from './manage.mjs';

const labels={goal:'الهدف',stage:'المرحلة',area:'الفئة',block:'الفترة'};
const icons={goal:Target,stage:Flag,area:Tag,block:Clock3};
const byName=(title,id)=>({title,id});
const anchorNames={qiyam:'القيام',sunrise:'الشروق',fajr:'الفجر',dhuhr:'الظهر',asr:'العصر',maghrib:'المغرب',isha:'العشاء'};
function pointLabel(p){
 if(!p)return '';
 const [key,edge]=p.id.split(':');
 const label=key==='clock'?clockLabel(p.minute):key==='night'?edge+' من الليل':(edge==='end'?'بعد ':'')+(anchorNames[key]||key);
 return label+(Number(p.offset)?' '+(+p.offset>0?'+':'')+p.offset+' د':'');
}
function itemRows(data,kind){
 if(kind==='area')return [...(data.customAreas||[]),...areas].map(a=>{
  const used=categoryUse(data,a);
  const protectedArea=areas.includes(a);
  return {item:byName(a,a),locked:protectedArea,summary:[protectedArea?'أساسية':'',num(used.tasks.length)+' مهام',num(used.goals.length)+' أهداف',num(used.blocks.length)+' فترات'].filter(Boolean).join(' · ')};
 });
 if(kind==='block')return (data.windows||[]).filter(w=>!w.categoryRule).map(w=>({item:w,summary:[w.areas.join('، '),pointLabel(w.anchor.start)+' – '+pointLabel(w.anchor.end),w.repeat?'متكررة':w.fixedDay].filter(Boolean).join(' · ')}));
 return data.goals.flatMap(g=>(kind==='goal'?[g]:g.milestones||[]).map(item=>{
  const stage=kind==='stage';
  const count=data.tasks.filter(t=>linkedTo(t,g.id,stage?item.id:undefined)).length;
  return {item,goalId:g.id,project:g.project,summary:[stage?g.title:g.project,areaOfGoal(g),num(count)+' مهام',!stage&&num(g.milestones?.length||0)+' مراحل',item.due&&dateLabel(item.due,true)].filter(Boolean).join(' · ')};
 }));
}
export function Results({kind,data,matches,ask,manage,Trash}){
 const I=icons[kind];
 const list=itemRows(data,kind).filter(({item,summary,project})=>matches([item.title,item.notes,summary,project].join(' ')));
 if(!list.length)return <p className="empty73">لا توجد نتائج</p>;
 return list.map(({item,goalId,summary,locked})=>{
  const content=<><I size={18}/><div><b dir="auto">{item.title}</b><small>{summary}</small></div></>;
  return <div className="result73" key={JSON.stringify([goalId,item.id])}>
   {locked?<div className="group73 locked74">{content}<LockKeyhole size={15} aria-label="فئة أساسية"/></div>:
   <><button className="group73 edit74" aria-label={'تعديل '+labels[kind]+' '+item.title} onClick={()=>manage(kind,item,goalId)}>{content}<Pencil size={16}/></button>
    <Trash ask={ask} kind={kind} item={item} goalId={goalId}/></>}
  </div>
 });
}

export function EditRecord({entry,data,today,save,close}){
 const {kind,item,goalId}=entry;
 const original=useRef(data);
 const [title,name]=useState(item?.title||entry.initial||'');
 const [project,projectName]=useState(item?.project||'');
 const [area,choose]=useState(item&&kind==='goal'?areaOfGoal(item):'عمل');
 const [parent,setParent]=useState(goalId??data.goals[0]?.id);
 const [notes,note]=useState(item?.notes||'');
 const [due,date]=useState(item?.due||'');
 const [error,fail]=useState('');
 const stage=kind==='stage',goal=kind==='goal';
 const label=labels[kind];
 const parentGoal=data.goals.find(g=>g.id===parent);
 const linked=goal&&item?data.tasks.filter(t=>String(t.goalId)===String(item.id)).length:0;
 function submit(e){
  e.preventDefault();
  if(data!==original.current)return fail('تغيّرت البيانات. افتح العنصر مرة أخرى.');
  let next;
  try{next=saveRecord(data,{kind,id:item?.id,goalId:parent},{title,notes,due,project,area},today)}
  catch(e){return fail(e.message)}
  try{save(next);close()}catch{fail('تعذّر الحفظ. لم تُغيّر البيانات.')}
 }
 return <form className="stack editForm74" onSubmit={submit}>
  {stage&&(item?<small>{parentGoal?.title}</small>:<Strip label="الهدف" value={parent} options={data.goals.map(g=>[g.id,g.title])} change={setParent}/>)}
  <input className="name6" dir="auto" required maxLength={goal?100:stage?90:32} value={title} aria-label={'اسم '+label} placeholder={'اسم '+label} onChange={e=>name(e.target.value)}/>
  {goal&&<>
    <Strip label="الفئة" value={area} options={areasOf(data)} change={choose}/>
    {linked>0&&area!==areaOfGoal(item)&&<small>ستنتقل مهام الهدف إلى الفئة المختارة · {num(linked)}</small>}
    <input placeholder="المشروع · اختياري" aria-label="المشروع" dir="auto" maxLength={65} value={project} onChange={e=>projectName(e.target.value)}/>
  </>}
  {kind!=='area'?<>
   <DateStrip today={today} value={due} label={'موعد '+label} change={date}/>
   <textarea aria-label={'ملاحظات '+label} placeholder="ملاحظات" dir="auto" rows={3} value={notes} onChange={e=>note(e.target.value)}/>
  </>:item&&<small>سيُحدّث الاسم في المهام والأهداف والفترات المرتبطة.</small>}
  {error&&<p className="risk" role="alert">{error}</p>}
  <button className="primary"><Check/>حفظ {label}</button>
 </form>
}

export function ScopeRemoval({source,target,current,cancel,commit,today}){
 const [destination,choose]=useState(''),[error,fail]=useState('');
 const category=target.kind==='area';
 const item=category?byName(target.id,target.id):source.windows.find(w=>w.id===target.id);
 const day=category?null:nextBlockDay(item,today);
 const [once,select]=useState(!!day);
 const used=category?categoryUse(source,target.id):null;
 const linked=used&&!!(used.tasks.length||used.goals.length||used.blocks.length);
 const label=labels[target.kind];
 function apply(){
  try{
   const next=category?changeArea(source,target.id,destination,true):removeBlock(source,target.id,once?day:undefined);
   commit(next);
  }catch(e){fail(e.message||'تعذّر الحفظ.')}
 }
 return <div className="stack">
  <div className="title73"><b dir="auto">{item.title}</b>
   {category?<small>{num(used.tasks.length)} مهام · {num(used.goals.length)} أهداف · {num(used.blocks.length)} فترات</small>:<small>{item.areas.join('، ')}</small>}
  </div>
  {linked&&<>
   <div className="field"><span>انقل العناصر إلى</span><Strip label="الفئة البديلة" value={destination} options={areasOf(source).filter(a=>a!==item.id)} change={v=>{choose(v);fail('')}}/></div>
   <small>ستنتقل المهام والأهداف وارتباطات الفترات دون فقدان التقدّم. تبقى إعدادات التركيز للفئة البديلة.</small>
  </>}
  {!category&&<>
   {day&&<div className="options73">{[[true,'هذا التكرار فقط',dateLabel(day)],[false,'كل التكرارات','إزالة الفترة من الجدول']].map(([v,text,hint])=>
    <button key={String(v)} aria-pressed={once===v} onClick={()=>select(v)}><i>{once===v&&<Check size={15}/>}</i><div><b>{text}</b><small>{hint}</small></div></button>
   )}</div>}
   <small>تبقى جميع المهام. يعيد تاسكي جدولة المهام المرنة ويحافظ على المواعيد الثابتة والصلوات.</small>
  </>}
  {(error||current!==source)&&<p role="alert" className="risk">{error||'تغيّرت البيانات. افتح التأكيد من جديد.'}</p>}
  <div className="pair foot73"><button className="remove73" disabled={current!==source||linked&&!destination} onClick={apply}><Trash2 size={17}/>{once?'حذف التكرار':linked?'نقل وحذف':'حذف '+label}</button><button className="soft" onClick={cancel}>إلغاء</button></div>
 </div>
}
