import {useState,useMemo} from 'react';
import {Strip} from './Strip.jsx';
import {uid,mins,num,dateLabel,makePlan} from './model.mjs';
import {setReductions,capacityRows,shortages} from './work-rules.mjs';

export function StartChoice({draft,change}){
 const time=draft.notBeforeTime||draft.preferredStart;
 const kind=draft.notBeforeTime?'hard':time?'soft':'none';
 const choose=(k,v=time||'08:00')=>change({preferredStart:k==='soft'?v:undefined,notBeforeTime:k==='hard'?v:undefined});
 return <details className="start78"><summary>وقت البدء · {kind==='none'?'تلقائي':(kind==='hard'?'من ':'أفضّل ')+time}</summary>
  <Strip label="وقت البدء" value={kind} options={[['none','تلقائي'],['soft','أفضّل'],['hard','لا أبدأ قبل']]} change={v=>choose(v)}/>
  {time&&<><input type="time" aria-label="ساعة البدء المرنة" required value={time} onChange={e=>choose(kind,e.target.value)}/>
  <small>{kind==='soft'?'يمكن البدء قبلها أو بعدها. إذا فاتت، يُجدول المتبقي في أقرب وقت مناسب.':draft.repeat?'ينطبق الحد على كل يوم تكرار.':'ينطبق الحد على تاريخ البداية فقط. غيّر اليوم من «تبدأ من».'}</small></>}
 </details>
}
export function ReductionSheet({data,today,save,close,message}){
 const ranges=data.workReductions||[];
 const [draft,set]=useState(null),[error,fail]=useState('');
 const edit=x=>{fail('');set(x)};
 const preview=useMemo(()=>{
  if(!draft)return null;
  try{
   const rest=ranges.filter(r=>r.id!==draft.id);
   const {remove,...range}=draft;
   if(!remove&&range.until<today)throw Error('اختر نهاية اليوم أو بعده.');
   const next={...data,workReductions:setReductions(remove?rest:[...rest,range])};
   const plan=makePlan({...next,tasks:data.tasks.filter(t=>!t.anytime)},today,new Date());
   return {next,rows:capacityRows(next,range),risks:shortages(next,plan)};
  }catch(e){return {error:e.message}}
 },[draft,data,today]);
 function commit(){
  try{save(preview.next);close();message(draft.remove?'حُذفت الفترة':'حُفظ التخفيف')}
  catch{fail('تعذّر الحفظ. حاول مجددًا.')}
 }
 return <section className="range78">
 <small>يعود ما خُفّض من ميزانية العمل إلى الراحة دون ترحيل. يبقى تخفيف اليوم مستقلًا.</small>
 {!draft?<>{ranges.map(r=><button key={r.id} className="line" onClick={()=>edit(r)}><span>{dateLabel(r.from,true)} – {dateLabel(r.until,true)}</span><b>{num(r.percent)}٪</b></button>)}
 <button className="primary" onClick={()=>edit({id:uid(),from:today,until:today,percent:50})}>إضافة فترة</button></>:<>
 {!draft.remove?<><div className="pair78">{[['from','من'],['until','حتى']].map(([k,label])=><label key={k}>{label}<input type="date" value={draft[k]} onChange={e=>{const v=e.target.value;edit({...draft,[k]:v,...(k==='from'&&v>draft.until?{until:v}:{})})}}/></label>)}</div>
 <label>نسبة التخفيف ٪<input type="number" min="1" max="100" value={draft.percent||''} onChange={e=>edit({...draft,percent:Number(e.target.value)})}/></label>
 <Strip label="نسبة التخفيف" value={draft.percent} options={[25,50,75,100].map(n=>[n,num(n)+'٪'])} change={percent=>edit({...draft,percent})}/>
 </>:<strong>حذف تخفيف {dateLabel(draft.from,true)} – {dateLabel(draft.until,true)}؟</strong>}
 {preview.error?<p role="alert">{preview.error}</p>:<>
 <b>العمل المتاح لكل أسبوع</b>
 {preview.rows.map(w=><div key={w.from}><span>{dateLabel(w.from,true)} – {dateLabel(w.until,true)} · {mins(w.effective)||'٠ د'}</span>
 {!draft.remove&&<small>للراحة من هذه الفترة · {mins(w.releasedByRange)||'٠ د'}</small>}</div>)}
 {preview.risks.map(r=><small className="risks78" key={JSON.stringify([r.id,r.day])}>{r.title} · ينقص {mins(r.missing)} قبل {dateLabel(r.due,true)}</small>)}
 </>}
 {error&&<p role="alert">{error}</p>}
 <div className="pair78"><button className="primary" disabled={!preview.next} onClick={commit}>{draft.remove?'تأكيد الحذف':'حفظ الفترة'}</button><button onClick={()=>edit(null)}>إلغاء</button></div>
 {!draft.remove&&ranges.some(r=>r.id===draft.id)&&<button onClick={()=>edit({...draft,remove:true})}>حذف الفترة</button>}
 </>}
 </section>
}
