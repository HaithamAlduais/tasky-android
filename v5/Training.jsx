import {Strip} from './Strip.jsx';
import {useState} from 'react';
import {workoutRecommendation,venueDefaults} from '../src/workout-adaptive.mjs';
import {num} from './model.mjs';
import {phase,routines,intervalGoal,setKeys,volumeFor} from './rotation.mjs';
import {useEffect} from 'react';
const supersets={A:'بدّل بين ضغط الصدر والتجديف، ثم الرفرفة وثني الذراع.',B:'بدّل بين ضغط الصدر والسحب العلوي، ثم الرفرفة ومدّ الترايسبس.',C:'بدّل بين ضغط الصدر والتجديف، ثم البايسبس والترايسبس.'};
function Intervals({logs,day,saved,update,easing}){
 const goal=intervalGoal(logs,day,easing);
 const rec=saved.interval||{};
 const [start,set]=useState(null),[now,tick]=useState(0);
 const target=rec.confirmed?rec.target:goal.rounds;
 const run=target>0&&!easing&&!rec.pain;
 const seconds=start?Math.max(0,Math.floor((now-start)/1000)):0;
 const lap=goal.fast+goal.easy;
 const round=Math.floor(seconds/lap);
 const fast=seconds%lap<goal.fast;
 const remaining=(fast?goal.fast:lap)-seconds%lap;
 const change=patch=>update({interval:{...rec,...patch,target,confirmed:false}});
 useEffect(()=>{
  if(!start)return;
  if(!run||round>=target){
    if(run)change({rounds:target});
    set(null);return;
  }
  const timer=setInterval(()=>tick(Date.now()),300);
  return ()=>clearInterval(timer);
 },[start,round,target,run]);
 return <>
  <div className="row"><b>الجري</b><small>المؤقّت يعمل والشاشة مفتوحة</small></div>
  <Strip label="الجري" options={[[false,'جري سهل'],[true,'HIIT']]} value={!!saved.hiit&&run} change={hiit=>{set(null);update({hiit})}}/>
  {saved.hiit&&run?<div className="stack">
    <div className="nutrition"><b>{num(target)} جولات · ٢٠ ث سريعة / ١٠٠ ث مشي</b>
     <small>جهد قوي مضبوط دون أقصى سرعة. {goal.reason}</small></div>
    {start&&<div className="row"><b>{fast?'جري سريع':'مشي'} · {num(round+1)} / {num(target)}</b><h2>{num(remaining)} ث</h2></div>}
    <button className="soft" onClick={()=>{if(start){change({rounds:Math.min(target,round+(fast?0:1))});set(null)}else{const at=Date.now();tick(at);set(at)}}}>{start?'إيقاف المؤقّت':'ابدأ الفترات بعد الإحماء'}</button>
    <label className="field">الجولات المنجزة<input type="number" min="0" max={target} step="1" value={rec.rounds??''} onChange={e=>change({rounds:e.target.value})}/></label>
    <label className="row">أنهيت الجولات بتحكّم<input type="checkbox" checked={!!rec.controlled} onChange={e=>change({controlled:e.target.checked})}/></label>
    <button className="soft" disabled={!!start||rec.confirmed||!Number.isInteger(+rec.rounds)||!(+rec.rounds>0&&+rec.rounds<=target)} onClick={()=>update({interval:{...rec,target,confirmed:true}})}>{rec.confirmed?'حُفظت النتيجة':'اعتماد الجولات للتدرّج'}</button>
  </div>:<><small>{!run?'اكتفِ بالحركة المريحة عند التعافي. لا تتدرّب مع الألم.':'جري سهل أو مشي سريع ٢٠–٣٠ دقيقة حسب الاستعداد.'}</small>
    <div className="pair">{[['time','المدة بالدقائق'],['km','المسافة بالكيلومتر']].map(([k,t])=><label key={k} className="field">{t}<input type="number" min="0" value={saved[k]||''} onChange={e=>update({[k]:e.target.value})}/></label>)}</div></>}
  <label className="row">شعرت بانزعاج<input type="checkbox" checked={!!rec.pain} onChange={e=>update({interval:{...rec,pain:e.target.checked,target,confirmed:e.target.checked}})}/></label>
  <small>تهدئة تدريجية ثم حركة للكاحل والورك والكتف ضمن مدى مريح.</small>
 </>
}
export default function Training({day,data,patch,session}){
 const code=session||phase(day,data.trainingAnchor);
 const rows=routines[code]||[];
 const items=rows.map(r=>r[0]);
 const logs=data.training||{},saved=logs[day]||{};
 const [active,set]=useState(items[0]);
 const easing=saved.light??data.light??false;
 const update=v=>patch({training:{...logs,[day]:{...saved,session:code,light:easing,...v}}});
 const exercise=saved[active]||{};
 const row=rows.find(r=>r[0]===active)||rows[0];
 const [,base,lo,hi,muscle]=row;
 const volume=r=>volumeFor(logs,day,code,r,easing);
 const {sets,suggested,reason}=volume(row);
 const count=r=>volume(r).sets;
 const done=(r)=>setKeys.slice(0,count(r)).filter(k=>+saved[r[0]]?.[k]>0).length;
 const total=rows.reduce((s,r)=>s+count(r),0),completed=rows.reduce((s,r)=>s+done(r),0);
 const edit=v=>update({[active]:{...exercise,planned:easing?(exercise.planned??base):sets,...v}});
 const history=Object.entries(logs).filter(([date,r])=>date<day&&r[active])
   .map(([date,r])=>{
     const e=r[active];
     const keys=setKeys.slice(0,e.planned??(e.second?2:1));
     const actual=keys.filter(k=>+e[k]>0&&Number.isInteger(+e[k])&&e.kg!=null&&e.kg!==''&&+e.kg>=0);
     const measured=actual.map(k=>({kind:'work',kg:+e.kg,reps:+e[k],discomfort:e.pain,rir:e.reserve?2:0})).sort((a,b)=>b.reps-a.reps);
     if(e.pain&&!actual.length)measured.push({kind:'work',discomfort:true});
     return {day:date,deload:r.light,exercises:[{id:active,sets:keys.length,minimumSets:keys.length,performed:actual.length,actualSets:measured}]};
   });
 const step=+(exercise.step||data.stepKg||2.5);
 const hold=exercise.pain||exercise.recovery==='tired'||suggested!==sets||reason.includes('انزعاج')||reason.includes('خفّف');
 const advice=workoutRecommendation({logs:history},{id:active,reps:lo,repsMax:hi,sets,increment:step>0?step:2.5},day,venueDefaults.gym,easing||hold);
 const last=advice.previous;
 const next=last&&last.kg===advice.kg&&!easing&&!last.discomfort?Math.min(hi,Math.max(lo,last.reps+(last.rir>=2?1:0))):lo;
 const [tab,section]=useState('strength');
 const totals={};
 for(const list of Object.values(routines))for(const r of list)totals[r[4]]=(totals[r[4]]||0)+r[1];
 return <div className="stack gym54">
   <Strip label="الحصة" value={tab} options={[[ 'strength','الحديد'],['run','الجري'],['plan','الدورة']]} change={section}/>
   <label className="row">تخفيف الحصة<input type="checkbox" checked={easing} onChange={e=>update({light:e.target.checked})}/></label>
   {tab==='strength'&&<>
    <div className="row"><b>جسم كامل · {code}</b><small>{num(completed)} من {num(total)} مجموعة</small></div>
    <progress max={total} value={completed}/>
    <details><summary>إحماء ثم قدرة · قبل الحديد</summary>
      <p>ابدأ بدقيقة هرولة خفيفة ثم تحرّك تدريجيًا لإكمال ٥–١٠ دقائق، ومهّد للحركات بوزن خفيف.</p>
      <p>إذا كنت متمرّسًا ومرتاحًا، جرّب رمي كرة طبية خفيفة من الصدر في مساحة آمنة، مجموعتين × ٣ رميات. استرح حتى تستعيد السرعة وتوقّف إذا هبطت.</p>
      <p>{supersets[code]} خذ راحة كافية قبل تكرار الحركة، خصوصًا مع الوزن الثقيل.</p>
    </details>
    <div className="lift-list">{rows.map(r=>{
      const [name,,a,b]=r;
      const n=count(r);
      return <div key={name}>
       <button type="button" className="row" aria-expanded={name===active} aria-pressed={name===active} onClick={e=>{set(name);const button=e.currentTarget;requestAnimationFrame(()=>button.scrollIntoView({block:"nearest"}))}}>
         <b>{done(r)===n?'✓ ':''}{name}</b><bdi dir="ltr">{num(n)} × {num(a)}–{num(b)}</bdi>
       </button>
       {active===name&&<section className="set-card">
         <small>{muscle}{name==='قرفصاء بلغارية'?' · العدّات لكل رجل':''} · {exercise.pain?'أوقف الحركة المؤلمة.':exercise.recovery==='tired'?'لا ترفع الحمل مع ضعف التعافي.':reason}</small>
         {suggested!==sets&&!exercise.pain&&!easing&&<button type="button" className="soft" disabled={setKeys.slice(suggested).some(k=>+exercise[k]>0)} onClick={()=>edit({planned:suggested})}>اعتماد {num(suggested)} مجموعات</button>}
         {!hold&&!easing&&advice.kg!=null&&<b>{num(advice.kg)} كجم · {num(next)} تكرارات</b>}
         {!hold&&!easing&&<small>{advice.reason}</small>}
         <div className="gym-sets">
          {[['kg','كجم'],...setKeys.slice(0,n).map((k,i)=>[k,'ج '+num(i+1)])].map(([k,t])=>
           <label key={k} className="field"><span>{t}</span><input aria-label={k==='kg'?'الوزن · كجم':'تكرارات المجموعة '+(setKeys.indexOf(k)+1)} type="number" min={k==='kg'?0:1} step={k==='kg'?'any':1} value={exercise[k]??''} onChange={e=>{
            const raw=e.target.value;if(+raw<0||(k!=='kg'&&!Number.isInteger(+raw)))return;
            edit({[k]:raw})}}/></label>)}
         </div>
         <Strip label="التعافي" options={[[ 'good','تعافٍ جيد'],['tired','إرهاق'],['pain','ألم']]} value={exercise.pain?'pain':exercise.recovery||''} change={v=>edit({recovery:v,pain:v==='pain'})}/>
         <label className="row">بقي تكراران أو أكثر<input type="checkbox" checked={!!exercise.reserve} onChange={e=>edit({reserve:e.target.checked})}/></label>
         <details><summary>ضبط المجموعات وخطوة الجهاز</summary>
           <Strip label="عدد المجموعات" options={[1,2,3,4].map(i=>[i,num(i)])} value={sets} change={i=>{if(!easing&&setKeys.slice(i).every(k=>!+exercise[k]))edit({planned:i})}}/>
           <label className="field">أصغر زيادة · كجم<input type="number" min="0.01" step="any" value={exercise.step??data.stepKg??2.5} onChange={e=>{
             const raw=e.target.value;if(+raw<0)return;
             patch({training:{...logs,[day]:{...saved,session:code,light:easing,[active]:{...exercise,step:raw}}},...(+raw>0?{stepKg:+raw}:{})})
           }}/></label>
           <small>الأساس {num(base)}. لا ينخفض العدد إذا كانت المجموعة مسجّلة. عدّل التخفيف من أعلى الحصة.</small>
         </details>
       </section>}
      </div>})}</div>
      <small>يحفظ تاسكي الأرقام تلقائيًا. استخدم نفس الجهاز للمقارنة. اختر التخفيف إن كنت تنتقل من حجم أقل.</small>
      <small>تهدئة تدريجية وحركة مريحة للكاحل والورك والكتف.</small>
   </>}
   {tab==='run'&&<>
    <p>اجعل الجري الشديد في وقت منفصل عن الحديد إن أمكن. ابدأ بإحماء تدريجي، واختر الجري السهل عند التعب.</p>
    <Intervals {...{logs,day,saved,update,easing}}/>
   </>}
   {tab==='plan'&&<>
    <div className="nutrition"><b>٧ أيام · ٣ حصص</b><small>أ ثم ب ثم ج · اختر أيام التمرين وسجّل كل حصة بعد إتمامها.</small></div>
    {Object.entries(routines).map(([key,list])=><details key={key}><summary>{key} · {num(list.reduce((s,r)=>s+r[1],0))} مجموعة</summary>
      {list.map(([name,n,lo,hi])=><div className="row" key={name}>{name}<bdi dir="ltr">{num(n)} × {num(lo)}–{num(hi)}</bdi></div>)}</details>)}
    <b>المجموعات الأساسية المباشرة لكل دورة</b>
    {Object.entries(totals).map(([title,n])=><div className="row" key={title}>{title}<b>{num(n)}</b></div>)}
    <small>توصيات التدرّج تعتمد على سجلّك. زد التكرارات قبل الوزن، ثم أصغر خطوة بعد بلوغ السقف بتحكّم في حصتين. التوصيات قابلة للتعديل.</small>
   </>}
 </div>
}
