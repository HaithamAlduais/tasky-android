import {useState} from 'react';
import {areasOf} from './freedom.mjs';
import {normalDaily,targetFor} from './time-budget.mjs';
import {categoryRule,categoryName,categoryWeek,savedCategory} from './category-planning.mjs';
import {makePlan,mins} from './model.mjs';

const dayNames=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const dateTime=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const readTime=s=>s.split(':').reduce((n,m)=>n*60+Number(m),0);
function CategoryEditor({id,data,today,patch,close}){
 const rule=categoryRule(data,id);
 const cap=normalDaily(data,id), defaultMinutes=Number.isFinite(cap)?cap:60;
 const defaultDays=id==='عمل'?[6,0,1,2,3]:id==='علم'?[6,0,1,2,3,4]:[6,0,1,2,3,4,5];
 const [form,edit]=useState(rule||{name:id||'',minutes:defaultMinutes,days:defaultDays,mode:'flexible',start:480});
 const [error,fail]=useState('');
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
  {id&&id!=='أخرى'&&!rule?.archived&&<button type="button" className="soft" onClick={()=>save(true)}>أرشفة الفئة دون حذف مهامها</button>}
 </form>;
}
export function CategorySettings({data,today,patch,selected}){
 const [edit,open]=useState(selected??null);
 const areas=areasOf(data);
 const [error,fail]=useState('');
 function preset(){
  try{
   let profile=data;
   for(const [id,minutes,days,archived] of [['عمل',300,[6,0,1,2,3],false],['علم',180,[6,0,1,2,3,4],false],['علاقات',120,[0,1,2,3,4,5,6],true]]){
    const current=categoryRule(profile,id);
    const next=savedCategory(profile,id,{name:current?.name||id,minutes,days,mode:'flexible',archived},today,areasOf(profile));
    profile={...profile,...next};
   }
   const {categoryRules,weekTargets,dailyCaps,monthCaps,windows}=profile;
   patch({categoryRules,weekTargets,dailyCaps,monthCaps,windows,customAreas:[...new Set([...(profile.customAreas||[]),'أخرى'])]});
   fail('');
  }catch(e){fail(e.message||'تعذّر تطبيق التوزيع.')}
 }
 if(edit!==null)return <CategoryEditor key={edit} id={edit} {...{data,today,patch}} close={()=>open(null)}/>;
 return <div className="stack">
  <small>أنشئ فئة وحدّد مدتها وأيامها وطريقة جدولتها. الأرشفة تخفي الفئة من المهام الجديدة دون حذف أي سجل.</small>
  <button className="primary" onClick={()=>open('')}>إضافة فئة</button>
  <button className="soft" onClick={preset}>تطبيق توزيع ٥ ساعات عمل و٣ ساعات علم</button>
  {error&&<div role="alert">{error}</div>}
  {areas.map(id=>{const r=categoryRule(data,id);return <button className="row soft" key={id} onClick={()=>open(id)}>
   <b>{categoryName(data,id)}</b><small>{r?.archived?'مؤرشفة':r?(r.mode==='fixed'?'ثابتة':'مرنة')+' · '+mins(categoryWeek(r))+' أسبوعيًا':targetFor(data,id)?mins(targetFor(data,id))+' أسبوعيًا':'بلا حصة'}</small></button>})}
 </div>;
}
