import {Strip,MinuteStrip} from './Strip.jsx';
import ConversationPractice from './ConversationPractice.jsx';
import {useState} from 'react';
import {Check,ChevronLeft,Users} from 'lucide-react';
import {saveRelationship,recordContact,removeRelationship,rankRelationships,relationshipGroupOf,relationshipGroupList,relationshipBranches,nextRelationshipContact,saveRelationshipGroup} from '../src/relationships.mjs';
import {num,uid,dateLabel,mins} from './model.mjs';

import {refreshContacts} from './contact-plan.mjs';
export {refreshContacts};
export default function People({data,patch,today,plan,initial,returnToTask,startPanel}){
  const records=data.contacts||[];
  const [person,set]=useState(()=>{if(initial==='new')return {id:uid(),title:'',tags:[],minutes:30,cadenceDays:7,importance:3};
  const p=records.find(p=>p.id===initial);return p?{...p,tags:p.tags??relationshipGroupList(records).filter(([id])=>id===p.group).map(x=>x[1])}:null});
  const [issue,error]=useState('');
  const [group,rename]=useState('');
  const [filter,choose]=useState('');
  const [search,find]=useState('');
  const [panel,tab]=useState(startPanel||'base');
  const [scene,select]=useState('normal');
  const labels=records.filter(p=>p.kind==='group');
  const people=records.filter(p=>p.kind!=='group').map(p=>({...p,tags:p.tags??[relationshipGroupList(records).find(([id])=>id===p.group)?.[1]].filter(Boolean)}));
  const tags=[...new Set([...(data.tags||[]),...labels.map(g=>g.title),...people.flatMap(p=>p.tags)])];
  const addTag=()=>{const t=group.trim();if(!t)return;patch({tags:[...new Set([...tags,t])]});if(person)update({tags:[...new Set([...(person.tags||[]),t])]});rename('')};
  const tagEntry=<div className="row tag-new"><input aria-label="وسم جديد" placeholder="وسم جديد" maxLength={40} value={group} onChange={e=>rename(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addTag()}}}/><button type="button" className="soft" onClick={addTag}>إضافة وسم</button></div>;
  const rank=rankRelationships(records,today);
  function update(fields){set({...person,...fields});error('')}
  function apply(rows){select('normal');tab('base');rename('');patch(refreshContacts(data,rows,today));set(null);error('')}
  function contact(p){apply(recordContact(records,p.id,today))}
  if(person)return <form className="stack people person-form" onInvalid={e=>{if(e.target.closest(".person-fields"))tab("base")}} onSubmit={ev=>{
    ev.preventDefault();
    if(person.codeDraft&&person.codeDraft!=='----'&&person.codeDraft.includes('-')){tab('pattern');return error('أكمل حروف النمط أو امسح الاختيار.')}
    if(person.nextDay&&person.lastContactDay&&person.nextDay<=person.lastContactDay)return error('اختر موعدًا بعد آخر تواصل.');
    const r=saveRelationship(records,{...person,cadenceDays:person.cadenceDays||7,minutes:person.minutes||30},today);
    if(r.issue)return error(r.issue);
    const old=data.tasks.find(t=>t.relationship?.personId===person.id);
    if(person.reserve && old?.doneMinutes>+person.minutes)return error('المدة أقل من الوقت المسجّل.');
    apply(r.records.map(row=>row.id===person.id?{...row,relation:person.relation,reserve:person.reserve,nextDay:person.nextDay,slot:person.slot||"second",practice:person.practice,replies:person.replies,preference:person.preference,tags:person.tags||[],disc:person.disc,mbti:person.mbti,source:person.source,scenes:person.scenes}:row))
    returnToTask?.(person.id)
  }}>
    <div className="person-heading">
      <button type="button" className="icon" aria-label="العودة للعلاقات" onClick={()=>{tab('base');rename('');set(null);error('')}}><ChevronLeft style={{transform:'rotate(180deg)'}}/></button>
      <b>{person.title||'شخص جديد'}</b><button className="primary" aria-label="حفظ العلاقة">حفظ</button>
    </div>
    <div className="seg person-tabs">{[['base','التواصل'],['pattern','النمط'],['scenes','التدريب']].map(([key,label])=><button type="button" key={key} aria-pressed={key===panel} onClick={()=>tab(key)}>{label}</button>)}</div>
    <section className="person-fields" hidden={panel!=='base'}>
    <label className="field"><span>الاسم</span>
    <input aria-label="اسم الشخص" placeholder="اسم الشخص" required maxLength={60} value={person.title} onChange={e=>update({title:e.target.value})}/></label>
    <Strip label="نوع العلاقة" value={person.relation||''} options={[[ '', 'أخرى'],'أسرة','قرابة','صداقة','زمالة','عميل','تعارف']} change={relation=>update({relation})}/>
    {!!tags.length&&<div className="chips">{tags.map(t=><button type="button" key={t} aria-pressed={person.tags?.includes(t)||false} onClick={()=>update({tags:person.tags?.includes(t)?person.tags.filter(x=>x!==t):[...(person.tags||[]),t]})}>{t}</button>)}</div>}
    {tagEntry}
    <input aria-label="هدف التواصل" placeholder="ما الذي تريد رعايته في هذه العلاقة؟" maxLength={160} value={person.intention||''} onChange={e=>update({intention:e.target.value})}/>
    <MinuteStrip label="التواصل كل كم يوم؟" optional={false} value={+person.cadenceDays||7} max={365} presets={[1,3,7,14,30]} change={cadenceDays=>update({cadenceDays})}/>
    <div className="pair when71"><label className="field">الموعد القادم<input aria-label="الموعد القادم" type="date" value={person.nextDay||nextRelationshipContact(person)||today} onChange={e=>update({nextDay:e.target.value})}/></label>
    <label className="field">آخر تواصل<input type="date" max={today} value={person.lastContactDay||''} onChange={e=>update({lastContactDay:e.target.value})}/></label></div>
    {person.nextDay&&<button type="button" className="quiet" onClick={()=>update({nextDay:''})}>العودة للموعد التلقائي</button>}
    <div className="row"><b>الأهمية</b><div className="seg">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-pressed={person.importance===n} onClick={()=>update({importance:n})}>{num(n)}</button>)}</div></div>

    <label className="row">احجز في التقويم تلقائيًا<input type="checkbox" checked={!!person.reserve} onChange={e=>update({reserve:e.target.checked})}/></label>
    {person.reserve&&<>
      <Strip label="فترة التواصل" value={person.slot||'second'} options={[[ 'first','أسرتي'],['second','عائلتي وعلاقاتي']]} change={slot=>update({slot})}/>
      <MinuteStrip label="الدقائق" value={+person.minutes||30} max={600} change={minutes=>update({minutes})}/>
    </>}
    </section>
    <section hidden={panel!=='pattern'}><b>كيف يفضّل التواصل؟</b>
      <input aria-label="تفضيل التواصل" placeholder="مثلاً، رسالة مختصرة قبل الاتصال" value={person.preference||''} onChange={e=>update({preference:e.target.value})}/>
      <div className="field"><span>16Personalities</span>
      <div className="pair">{['IE','NS','TF','JP'].map((pair,i)=>
        <Strip key={pair} label={pair} value={(person.codeDraft??person.mbti??'----')[i]||'-'} options={pair.split('').map(k=>[k,k])}
          change={letter=>{const value=(person.codeDraft??person.mbti??'----').split('');value[i]=letter;const next=value.join('');update({codeDraft:next,mbti:next.includes('-')?'':next})}}/>)}</div>
      <div className="row"><b dir="ltr">{person.codeDraft||person.mbti||'غير محدد'}</b><button type="button" className="quiet" onClick={()=>update({mbti:'',codeDraft:'----'})}>مسح النمط</button></div></div>
      <div className="field"><span>DISC</span><Strip label="DISC" value={person.disc||''} options={[[ '', 'غير محدد'],'D','I','S','C','DI','DC','ID','IS','SI','SC','CS','CD']} change={disc=>update({disc})}/></div>
      <Strip label="مصدر النمط" value={person.source||''} options={[[ '', 'غير محدد'],'أخبرني بنفسه','نتيجة اختبار','انطباع قابل للتصحيح']} change={source=>update({source})}/>
      <small>النمط اختياري. قدّم ما يفضله الشخص فعلًا على أي انطباع.</small>
    </section>
    <section hidden={panel!=='scenes'}>
      <ConversationPractice key={person.id} {...{person,scene,select,update}}/>
    </section>
    {issue&&<small role="alert">{issue}</small>}

    {returnToTask&&<small>حفظ الشخص يعيدك إلى مسودة اللقاء. الحجز المتكرر مستقل عن مهمة اللقاء.</small>}
    {records.some(p=>p.id===person.id)&&<button type="button" className="quiet" onClick={()=>{if(confirm('حذف العلاقة وحجزها القادم؟'))apply(removeRelationship(records,person.id))}}>حذف العلاقة</button>}
  </form>;
  return <div className="stack people">
    {returnToTask&&<button className="subtle" onClick={()=>returnToTask()}>العودة إلى المهمة</button>}
    <div className="row"><b>{rank.length?'حان التواصل مع '+rank[0].record.title:'دائرة العلاقات'}</b>
      <button className="soft" onClick={()=>set({id:uid(),title:'',tags:filter?[filter]:[],minutes:30,cadenceDays:7,importance:3})}><Users/>إضافة شخص</button></div>
    {!people.length&&<div className="empty"><Users/><h3>مَن تودّ أن تراه أكثر؟</h3><p>ابدأ بشخص واحد وحدّد وتيرة تواصلكما.</p></div>}
    {!!people.length&&<input type="search" placeholder="البحث بالاسم أو الوسم" value={search} onChange={e=>find(e.target.value)}/>}
    {!!tags.length&&<div className="chips">{['',...tags].map(t=><button key={t} aria-pressed={t===filter} onClick={()=>choose(t)}>{t||'الكل'}</button>)}</div>}
    {people.filter(p=>(!filter||p.tags.includes(filter))&&[p.title,...p.tags].join(' ').includes(search)).sort((a,b)=>(nextRelationshipContact(a)||today).localeCompare(nextRelationshipContact(b)||today)||b.importance-a.importance).map(p=>{
      const slot=plan.tasks['relationship:'+p.id]?.bookings[0];
      const due=nextRelationshipContact(p);
      return <div className="row contact" key={p.id}>
        <button className="line" onClick={()=>set(p)}><i className="avatar5">{p.title.slice(0,1)}</i><div><b>{p.title}</b><small>{[p.relation,...p.tags,p.disc,p.mbti].filter(Boolean).join(' · ')}</small>
        <small>{p.intention || p.preference}</small><small>{due&&due<today?'متأخر · ':''}{due&&due!==today?dateLabel(due,true):'اليوم'} · {mins(+p.minutes||30)} {p.reserve?(slot?' · محجوز '+dateLabel(slot.day,true):' · لم يُحجز بعد'):''}</small></div><ChevronLeft/></button>
        <button className="icon" aria-label={'تواصلت مع '+p.title} disabled={p.lastContactDay===today} onClick={()=>contact(p)}><Check/></button>
      </div>})}
    <details><summary>إدارة الوسوم</summary>{tagEntry}{tags.map(t=><div key={t} className="row"><b>{t}</b><button className="quiet" onClick={()=>{
      if(!confirm('حذف وسم «'+t+'» من الجميع مع إبقاء الأشخاص؟'))return;
      patch({tags:tags.filter(x=>x!==t),contacts:[...labels.filter(g=>g.title!==t),...people.map(p=>({...p,tags:p.tags.filter(x=>x!==t)}))]});choose('')
    }}>حذف الوسم</button></div>)}</details>
    <small>علامة الصح تسجّل تواصل اليوم. الحجز اختياري ويتجدّد بعد التواصل.</small>
  </div>
}
