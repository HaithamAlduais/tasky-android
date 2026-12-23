import {Report} from './Manager.jsx';

import {weekly} from './week.mjs';
import {dateLabel,shiftDate,weekStartFor,num,mins,names} from './model.mjs';
export function Week({data,patch,today,plan,day=today}){
 const from=weekStartFor(day,6),to=shiftDate(from,6);
 const sums=weekly(data,plan,day);
 return <div className="stack">
  <div className="row"><b>{dateLabel(from,true)} – {dateLabel(to,true)}</b><small>{data.light?'مخفّف':'عادي'}</small></div>
  {data.freedom?<div className="time71">{sums.map(r=><div key={r.type}><b>{r.type==='علم'?'التعلّم':'العمل'}</b><small>{mins(r.done)} منجزة · {mins(r.planned)} محجوزة</small></div>)}</div>:sums.map(r=><div key={r.type} className="week-meter">
   <div className="row"><b>{r.type==='علم'?'التعلّم':'العمل'}</b><small>وقت الفترة {mins(r.cap)}</small></div>
   <div className="meter"><i style={{width:r.done/Math.max(1,r.cap)*100+'%'}}/><i style={{width:r.planned/Math.max(1,r.cap)*100+'%'}}/></div>
   <small>أنجزت {mins(r.done)} · محجوز {mins(r.planned)} · {r.cap<r.done+r.planned?'إضافي':'متاح'} {mins(Math.abs(r.cap-r.done-r.planned))}</small>
  </div>)}
  {data.freedom&&<Report {...{data,day,plan}}/>}
  <details><summary>الأسابيع الأربعة · الإنجاز الفعلي</summary>
   {[0,1,2,3].map(i=>{const d=shiftDate(from,-7*i);return <div key={d} className="week-meter"><b>{dateLabel(d,true)} – {dateLabel(shiftDate(d,6),true)}</b>
    <small>{weekly(data,plan,d).map(r=>r.type+' '+mins(r.done)).join(' · ')}</small></div>})}
   <small>تظهر فقط الدقائق المسجّلة بتاريخ. لا يشمل الملخص الساعات المخططة.</small>
  </details>
  {!data.freedom&&<small>الأخضر للمنجَز والبنفسجي للمحجوز. يعتمد الوقت على مواقيت اليوم، دون حصص ثابتة للأنواع.</small>}
 </div>
}
