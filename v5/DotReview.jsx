import {useState} from 'react';
const labels={task:'مهمة',milestone:'مرحلة',goal:'هدف',block:'فترة',workReduction:'تخفيف',notes:'الملاحظات',title:'الاسم',minutes:'المدة',due:'التسليم',importance:'الأولوية',after:'بعد',area:'الفئة',urgent:'عاجلة',preferredStart:'الوقت المفضّل',notBeforeTime:'أبكر وقت',repeatDays:'التكرار',remaining:'المتبقي',credited:'المنجز',goalId:'الهدف',milestoneId:'المرحلة',status:'الحالة',nextBooking:'الحجز القادم',weekTargets:'الأسبوع',dailyCaps:'سقف اليوم',monthCaps:'سقف الشهر',restFloor:'الراحة',dailyLimit:'حد اليوم',lightToday:'تخفيف اليوم'};
const text=v=>v==null?'—':typeof v==='object'?JSON.stringify(v):String(v);
function Delta({a={},b={}}){
 return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>text(a[k])!==text(b[k])).map(k=>
  <div key={k}><small>{labels[k]||k}</small> <bdi>{text(a[k])}</bdi> ← <bdi>{text(b[k])}</bdi></div>);
}
export function DotReview({request,version,blocked}){
 const [state,set]=useState(null),[checked,tick]=useState([]),[busy,wait]=useState(false);
 async function run(op){
  if(busy||blocked)return;
  wait(true);
  try{
   const reply=await request(op,{version,sequence:state?.sequence,reviewId:state?.review?.reviewId||state?.reviewId,
    ...(op==='reviewApprove'?{items:state.items}:{} )});
   set(reply);tick([]);
  }catch{set({state:'error'})}finally{wait(false)}
 }
 const r=state?.review,can=r?.baseVersion===version&&state?.state==='waiting';
 const names=new Map(r?.diff.map(d=>[d.key.split('/').slice(1).join('/'),d.title||d.after?.title||d.before?.title]));
 const slots=rows=>rows?.map(([id,start,end])=>(names.get(id)||id)+' '+start+'–'+end).join('، ')||'—';
 return <section className="stack" style={{overflowWrap:'anywhere'}}>
  <button className="soft" disabled={blocked||busy} onClick={()=>run('reviewGet')}>مراجعة خطة Dot</button>
  {state&&<small role="status">{{none:'لا توجد خطة بانتظارك أو انتهت صلاحيتها.',error:'تعذرت المراجعة. زامن الجهاز ثم أعد المحاولة.',approved:'اعتمدت الخطة. يمكن للمساعد الآن تنفيذ هذه الدفعة فقط.',rejected:'أُلغيت الدفعة.',stale:'تغيّر الجدول. ألغِ الطلب واطلب معاينة جديدة.',waiting:can?'راجع التغييرات قبل السماح بتنفيذها.':'زامن هذا الجهاز أولًا.'}[state.state]}</small>}
  {r&&<>
   <b>دفعة <bdi>{r.batchId}</bdi> · نسخة {version}</b>
   <small>تنتهي في {new Date(state.expires).toLocaleTimeString('ar')}</small>
   {r.diff.map(d=><article key={d.key}><b>{!d.after?'إزالة':!d.before?'إضافة':'تعديل'} · {labels[d.key.split('/')[0]]} · <bdi>{d.title||d.after?.title||d.before?.title||d.key}</bdi></b>
    <Delta a={d.before} b={d.after}/></article>)}
   <Delta a={r.settings[0]} b={r.settings[1]}/>
   <Delta a={{الفئات:r.categories[0]}} b={{الفئات:r.categories[1]}}/>
   {[...r.warnings||[],...r.notices||[]].map((s,i)=><small key={i}>{s}</small>)}
   {r.unplaced?.length>0&&<div>مهام لم تُحجز بالكامل · {r.unplaced.map(id=>names.get(id)||id).join('، ')}</div>}
   <details><summary>تغيّر الحجوزات · {r.schedule.length}</summary>
    {r.schedule.map(d=><p key={d.key}>{d.key}<br/>{slots(d.before?.bookings)} ← {slots(d.after?.bookings)}</p>)}
    <div>العجز قبل وبعد</div><bdi>{text(r.shortfalls)}</bdi>
   </details>
   {can&&state.items.map((item,i)=><label key={i}><input type="checkbox" checked={checked.includes(i)} onChange={e=>tick(e.target.checked?[...checked,i]:checked.filter(x=>x!==i))}/> أوافق صراحة على <bdi>{item}</bdi></label>)}
   {can&&<button className="primary" disabled={blocked||busy||checked.length!==state.items.length} onClick={e=>{if(e.nativeEvent.isTrusted)run('reviewApprove')}}>اعتماد هذه الدفعة فقط</button>}
  </>}
  {state?.sequence&&<button className="soft" disabled={busy||blocked} onClick={()=>run('reviewReject')}>إلغاء الطلب</button>}
 </section>
}
