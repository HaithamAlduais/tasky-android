import {useState} from 'react';
import {areasOf} from './freedom.mjs';
import {normalDaily,targetFor} from './time-budget.mjs';
import {categoryRule,categoryName,categoryWeek,savedCategory,categoryReferences,deletedCategory} from './category-planning.mjs';
import {makePlan,mins} from './model.mjs';

const dayNames=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const dateTime=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const readTime=s=>s.split(':').reduce((n,m)=>n*60+Number(m),0);
function CategoryEditor({id,data,today,patch,close,canDelete}){
 const rule=categoryRule(data,id);
 const cap=normalDaily(data,id), defaultMinutes=Number.isFinite(cap)?cap:60;
 const defaultDays=id==='عمل'?[6,0,1,2,3]:id==='علم'?[6,0,1,2,3,4]:[6,0,1,2,3,4,5];
 const [form,edit]=useState(rule||{name:id||'',minutes:defaultMinutes,days:defaultDays,mode:'flexible',start:480});
 const [error,fail]=useState('');
 const [deleting,confirmDelete]=useState(false);
 const references=id?categoryReferences(data,id):null;
 const linked=references&&Object.values(references).some(Boolean);
 const set=(key,value)=>edit(x=>({...x,[key]:value}));
 function save(archive=false){
  try{
   const update=savedCategory(data,id,{...form,archived:archive},today,areasOf(data));
   if(form.mode==='fixed'&&!archive){
    const window=update.windows.find(w=>w.categoryRule===(id||form.name.trim().replace(/\s+/g,' ')));
    const p=makePlan({...data,...update,previewDays:14},today,new Date());
    if(p.days.some(d=>d.issues?.includes(window.id))||!p.days.some(d=>d.blocks.some(b=>b.id===window.id)))throw Error('الفترة تتداخل مع فترة موجودة أو لا توفر وقتًا متاحًا.');
   }
   patch(update);close();
  }catch(e){fail(e.message||'تعذّر حفظ الفئة.')}
 }
 if(deleting)return <div className="stack">
  <b>حذف فئة «{categoryName(data,id)}»؟</b>
  <small>المهام {references.tasks} · الأهداف {references.goals} · فترات التقويم {references.windows} · أيام سجل التركيز {references.history}{references.archives>0?' · سجلات مؤرشفة '+references.archives:''}</small>
  {linked?<p role="alert">هذه الفئة مرتبطة بسجلات أو إعدادات. انقل المهام أو استخدم الأرشفة بدل الحذف.</p>:<small>يُزال تعريف الفئة وحدودها وفترتها التلقائية دون حذف أي مهمة أو هدف.</small>}
  {error&&<small role="alert">{error}</small>}
  <div className="pair">{!linked&&<button className="remove73" type="button" onClick={()=>{try{patch(deletedCategory(data,id));close()}catch(e){fail(e.message)}}}>تأكيد حذف الفئة</button>}<button type="button" className="soft" onClick={()=>confirmDelete(false)}>رجوع</button></div>
 </div>;
 return <form className="stack" onSubmit={e=>{e.preventDefault();save(false)}}>
  <label className="field">اسم الفئة<input required maxLength={32} value={form.name} onChange={e=>set('name',e.target.value)}/></label>
  <label className="field">المدة اليومية (بالدقائق)<input required type="number" min="15" max="840" step="1" value={form.minutes} onChange={e=>set('minutes',e.target.value)}/></label>
  <fieldset><legend>أيام الفئة</legend><div className="pair" style={{flexWrap:'wrap'}}>
   {dayNames.map((day,i)=><label key={day}><input type="checkbox" checked={form.days.includes(i)} onChange={e=>set('days',e.target.checked?[...form.days,i]:form.days.filter(n=>n!==i))}/> {day}</label>)}
  </div></fieldset>
  <label className="field">طريقة الجدولة<select value={form.mode} onChange={e=>set('mode',e.target.value)}><option value="flexible">مرنة · في الأوقات المتاحة</option><option value="fixed">ثابتة · في فترة محددة</option></select></label>
  {form.mode==='fixed'&&<label className="field">وقت البداية<input required type="time" value={dateTime(form.start??480)} onChange={e=>set('start',e.target.value?readTime(e.target.value):NaN)}/></label>}
  <small>الحد الأسبوعي: {mins((+form.minutes||0)*form.days.length)}. {form.mode==='fixed'?'الوقت الثابت للفئة فقط، ولا يتجاوز الصلاة أو يحجز خارج الفترة.':'يوزع Tasky مهام الفئة في الفراغات غير المحجوزة في أيامها.'}</small>
  {error&&<div role="alert">{error}</div>}
  <div className="pair"><button className="primary">{rule?.archived?'استعادة الفئة':'حفظ الفئة'}</button><button type="button" className="soft" onClick={close}>إلغاء</button></div>
  {id&&id!=='أخرى'&&<details><summary>إدارة الفئة</summary><div className="pair">{!rule?.archived&&<button type="button" className="soft" onClick={()=>save(true)}>أرشفة</button>}<button type="button" className="remove73" disabled={!canDelete} onClick={()=>confirmDelete(true)}>حذف</button>{!canDelete&&<small>يتاح الحذف بعد تحديث خدمة المزامنة؛ الأرشفة لا تمس سجلاتك.</small>}</div></details>}
 </form>;
}
export function CategorySettings({data,today,patch,selected,canDelete=true}){
 const [edit,open]=useState(selected??null);
 const areas=areasOf(data);
 if(edit!==null)return <CategoryEditor key={edit} id={edit} {...{data,today,patch,canDelete}} close={()=>open(null)}/>;
 return <div className="stack">
  <button className="primary" onClick={()=>open('')}>إضافة فئة</button>
  {areas.includes('أخرى')&&<small>أخرى · وقت مرن بلا حصة ثابتة</small>}
  {areas.filter(id=>id!=='أخرى').map(id=>{const r=categoryRule(data,id);return <button className="row soft" key={id} onClick={()=>open(id)}>
   <b>{categoryName(data,id)}</b><small>{r?.archived?'مؤرشفة':r?(r.mode==='fixed'?'ثابتة':'مرنة')+' · '+mins(categoryWeek(r))+' أسبوعيًا':targetFor(data,id)?mins(targetFor(data,id))+' أسبوعيًا':'بلا حصة'}</small></button>})}
 </div>;
}
