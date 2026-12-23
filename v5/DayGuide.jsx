import {DailyReading} from './DailyReading.jsx';
import {currentReading,segmentsOf,partEdges} from './reading.mjs';
import {skills,relations,practicePlan} from './social.mjs';
import {useState} from 'react';
import {ChevronLeft,Shuffle,Check,HelpCircle,Sunrise,Moon} from 'lucide-react';
import {Strip} from './Strip.jsx';
import {num,shiftDate,weekStartFor,mins} from './model.mjs';
import {prayers,names,portion} from './reading.mjs';

import {Extract} from './Devotions.jsx';
export {Reference} from './Devotions.jsx';
export function QiyamGuide({show,day,data,patch}){
 const value=data.personalDua?.[day]||'';
 return <div className="stack">
  <div className="prayer-links">{[32,33,26].map((chapter,i)=><button key={chapter} onClick={()=>show('reader',{tab:'hisn',chapter,day,hisnOnly:true})}>{['القنوت','بعد الوتر','الاستخارة'][i]}</button>)}</div>
  <details open><summary>الدعاء باسم الله الأعظم</summary><Extract index={15} context="qiyam" {...{show,day,data,patch}}/></details>
  <label className="field">دعائي الخاص<textarea dir="auto" value={value} placeholder="ما أريد أن أدعو به الليلة" onChange={e=>patch({personalDua:{...data.personalDua,[day]:e.target.value}})}/></label>
  <button className="soft" onClick={()=>show('guide',{page:11,day,context:'qiyam'})}>أذكار القيام والليل</button>
 </div>
}
function Tip({label,children}){
 const [open,set]=useState(false);
 return <div className="tip55"><button aria-expanded={open} onClick={()=>set(!open)}><HelpCircle/>{label}</button>{open&&<p>{children}</p>}</div>
}
export function Meeting({data,draft,change,manage,adopt,patch}){
 const people=(data.contacts||[]).filter(p=>p.kind!=='group');
 const person=people.find(p=>p.id===(draft.meetPerson||draft.relationship?.personId));
 const relation=draft.relation??person?.relation??'';
 const skill=draft.softSkill||'';
 const ordered=[...new Set([...(relations[relation]||[]),...Object.keys(skills)])];
 const suggestion=practicePlan(person,relation,skill,draft.meetName);
 if(!change&&!skill&&!person&&!draft.meetName)return null;
 const edit=fields=>change({...fields,...(draft.guided?{goalId:'',milestoneId:'',guided:false}:{})});
 return <div className="stack meeting55">
  {change?<><div className="row"><b>مع من؟</b><button type="button" className="subtle" onClick={()=>manage()}>الأشخاص والمواعيد<ChevronLeft/></button></div>
   <Strip addLabel="إضافة شخص" label="الأشخاص" value={draft.meetPerson||''} options={[[ '', 'بدون تحديد'],...people.map(x=>[x.id,x.title]),['other','لقاء عابر']]} change={id=>id==='new'?manage('new'):edit({meetPerson:id,relation:undefined,meetName:''})}/>
   {draft.meetPerson==='other'&&<input aria-label="اسم الضيف" placeholder="اسم الشخص" value={draft.meetName||''} onChange={e=>edit({meetName:e.target.value})}/>}
   {person&&<div className="row"><button type="button" className="subtle" onClick={()=>manage(person.id,'pattern')}>{[person.mbti,person.disc].filter(Boolean).join(' · ')||'النمط والتفضيلات'}</button><button className="subtle" type="button" onClick={()=>manage(person.id,'scenes')}>تدرّب على الحوار</button></div>}
   <Strip label="سياق اللقاء" options={[[ '', 'أخرى'],...Object.keys(relations)]} value={relation} change={v=>edit({relation:v})}/>
   <b>مهارة اللقاء</b>
   <Strip label="مهارة اللقاء" options={[[ '', 'بدون تدريب'],...ordered]} value={skill} change={softSkill=>edit({softSkill})}/>
  </>:<b>{[person?.title||draft.meetName,relation,skill].filter(Boolean).join(' · ')}</b>}
  {suggestion&&<div className="skill-plan">
    <b>{suggestion.goal}</b><small>{suggestion.stage}</small>
    <p>{suggestion.action}</p>
    {suggestion.cue&&<small>{person?.preference?'تفضيله المسجّل':'اقتراح قابل للتصحيح'} · {suggestion.cue}</small>}
    <details><summary>جرّب هذه العبارة</summary><p>{suggestion.example}</p></details>
    {adopt&&!draft.goalId&&<button type="button" className="soft" onClick={()=>adopt(suggestion,person)}>اعتماد الهدف والمرحلة</button>}
    {!change&&patch&&<label className="field">ماذا نجح بعد اللقاء؟<textarea dir="auto" value={draft.meetingReflection||''} onChange={e=>patch({tasks:data.tasks.map(t=>t.id===draft.id?{...t,meetingReflection:e.target.value}:t)})}/></label>}
  </div>}
 </div>
}
function PageRange({part}){
 const {start,end,partial}=partEdges(part);
 return <div className="range75">
  <b>{part.from===part.to?'صفحة '+num(part.from):'من صفحة '+num(part.from)+' إلى '+num(part.to)}</b>
  {partial&&<small>من {start.surah} {num(start.ayah)} إلى {end.surah} {num(end.ayah)}</small>}
 </div>;
}
export function PrayerGuide({day,data,patch,event:e,show,today,plan}){
 const prayer=e.prayer,i=prayers.indexOf(prayer),friday=new Date(day+'T12:00Z').getUTCDay()===5;
 const [step,choose]=useState('before');
 const [random,randomize]=useState(null);
 const order=Math.floor(Date.parse(day)/86400000)*5+i;
 const part=portion(day,prayer,true,data.readAnchor);
 const id=[day,prayer,part.first,part.last].join(':');
 const read=data.portions?.[id];
 const main=day+':'+e.id;
 const log=data.records[main]||{};
 const flag=(k,t)=><label className="line" key={k}><input type="checkbox" checked={!!log[k]} onChange={ev=>patch({records:{...data.records,[main]:{...log,[k]:ev.target.checked}}})}/>{t}</label>;
 const open=(chapter,offset=0)=>show('reader',{day,prayer,tab:'hisn',chapter,offset,hisnOnly:true});
 const guide=page=>show('guide',{page,day,context:prayer});

 const assigned=currentReading(data,day,today,plan).slots.find(s=>s.day===day&&s.prayer===prayer)?.extra||[];
 const missed=segmentsOf(assigned)[0];
 const [last,setLast]=useState(null);
 const toggle=(key,value)=>patch({portions:{...data.portions,[key]:value}});
 const rotation=Math.floor(Date.parse(day)/86400000)%5;
 const dua=(n,title)=><details className="dua55" onToggle={e=>{const d=e.currentTarget;if(d.open)d.scrollIntoView({block:'start',behavior:'instant'})}}><summary>{title}</summary><Extract context={prayer} {...{show,day,data,patch}} index={((i+rotation)%5)*3+n}/>
   <small>توزيع للتذكير. بعض الصيغ مجموعة من روايات، وتخصيصها بهذا الوقت اختيار تنظيمي.</small></details>;
 return <div className="stack guide55">
  <Strip label="مراحل الصلاة" value={step} options={[[ 'before','قبل الصلاة'],['inside','في الصلاة'],['after','بعد السلام']]} change={choose}/>
  {step==='before'&&<>
    <div className="row"><b>ترديد الأذان</b><button className="subtle" onClick={()=>open(15)}>ماذا أقول؟<ChevronLeft/></button></div>
    <Tip label="فضل الترديد">ورد فضل دخول الجنة لمن أجاب المؤذن من قلبه على الصفة الواردة. وبعد الأذان تصلّي على النبي ﷺ وتسأل له الوسيلة. <a href="https://sunnah.com/muslim:385">مسلم ٣٨٥</a> · <a href="https://sunnah.com/muslim:384">مسلم ٣٨٤</a></Tip>
    <div className="wird75">
     <DailyReading data={data} day={day} today={today}/>
     <div className="row"><small>ورد {names[i]}</small><small>حتى الإقامة · {mins(e.quranUntil-e.start)}</small></div>
     <div className="row"><PageRange part={part}/><button type="button" aria-label={read?'إلغاء إتمام الورد':'أتممت الورد'} aria-pressed={!!read} onClick={()=>toggle(id,!read)}><Check/>{read?'تمّ':'أتممت'}</button></div>
    </div>
    {(missed||last)&&<details className="missed75"><summary>تعويض ما فات · {num(assigned.length)} من الأرباع</summary>
     {missed&&<div className="row"><PageRange part={missed}/><button className="soft" onClick={()=>{const key=[day,prayer,missed.first,missed.last].join(':');setLast(key);toggle(key,true)}}>أتممت التعويض</button></div>}
     {last&&data.portions?.[last]&&<button className="subtle" onClick={()=>{toggle(last,false);setLast(null)}}>تراجع عن آخر تعويض</button>}
    </details>}
    {dua(0,'الدعاء بين الأذان والإقامة')}
    <Tip label="فضل الدعاء هنا">ورد أن الدعاء بين الأذان والإقامة لا يُردّ. <a href="https://sunnah.com/abudawud/2/131">أبو داود ٥٢١</a></Tip>
    <div className="prayer-links"><button onClick={()=>guide(16)}>السنن والرواتب</button><button onClick={()=>guide(2)}>الوضوء</button><button onClick={()=>guide(3)}>المسجد</button></div>
    <small>النافلة بين الأذان والإقامة لمن شاء، وتختلف الرواتب باختلاف الصلاة. <a href="https://sunnah.com/bukhari:627">البخاري ٦٢٧</a></small>
    {dua(1,'الدعاء في سجود النافلة')}
    {(i===2||i===1&&!friday)&&<button className="soft" onClick={()=>{const page=1+Math.floor(Math.random()*604);randomize(page)}}><Shuffle/>{random?'صفحة '+num(random)+' · تغيير':'صفحة عشوائية للقراءة السرية'}</button>}
  </>}
  {step==='inside'&&<>
   <small>راجع الصيغ قبل الصلاة. تتنوّع الاختيارات تلقائيًا، ويمكنك تصفّح باقي الصيغ.</small>
   {[[16,'الاستفتاح',6],[17,'الركوع',5],[18,'الرفع من الركوع',1],[19,'السجود',7],[20,'بين السجدتين',2],[22,'التشهد',1],[23,'الصلاة على النبي ﷺ',1],[24,'الدعاء قبل السلام',11]].map(([ch,title,count])=>
     <button className="line" key={ch} onClick={()=>open(ch,order%count)}>{title}<ChevronLeft/></button>)}
   {dua(1,'دعاء السجود')}
   {dua(2,'الدعاء قبل التسليم')}
   <Tip label="فضل الدعاء في السجود">ورد الحثّ على الإكثار من الدعاء في السجود. <a href="https://sunnah.com/muslim:482">مسلم ٤٨٢</a></Tip>
   <button className="soft" onClick={()=>guide(4)}>دليل الصلاة وفضائل الأذكار</button>
  </>}
  {step==='after'&&<>
    <button className="soft" onClick={()=>open(25)}>أذكار ما بعد السلام</button>
    {i===0&&<button className="line" onClick={()=>open(27)}><Sunrise/>أذكار الصباح<ChevronLeft/></button>}
    {[2,3].includes(i)&&<button className="line" onClick={()=>open(27)}><Moon/>أذكار المساء<ChevronLeft/></button>}
    {i===4&&<button className="line" onClick={()=>open(28)}>أذكار النوم<ChevronLeft/></button>}
    {flag('الصلاة','صليت')}{flag('الأذكار','أتممت الأذكار')}
    <button className="line" onClick={()=>guide(5)}>الأذكار وفضائلها<ChevronLeft/></button>
    <button className="line" onClick={()=>guide(8)}>أذكار اليوم والمواقف<ChevronLeft/></button>
  </>}
  <div className="prayer-links"><button onClick={()=>open(undefined)}>حصن المسلم</button><button onClick={()=>guide(1)}>يوم المسلم</button></div>
 </div>
}
