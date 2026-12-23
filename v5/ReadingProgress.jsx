import {useState} from 'react';
import {BookOpen,Check,ChevronLeft} from 'lucide-react';
import {num,dateLabel,shiftDate} from './model.mjs';
import {quarterRange,readingId,segmentsOf,partEdges,names,prayers,readingWeek} from './reading.mjs';

export function WeeklyReading({week}){
 const {done,target,remaining}=week;
 const percent=done===target?100:done?Math.max(1,Math.floor(done*100/target)):0;
 return <section className="weekly82" aria-label="عداد القرآن الأسبوعي">
  <div className="ring82" style={{'--read':done*360/target+'deg'}}><strong>{num(percent)}٪</strong></div>
  <div><b>ختمة الأسبوع</b>
   <small>{dateLabel(week.start,true)} – {dateLabel(week.end,true)}</small>
   <div role="status">قرأت <b>{num(done)}</b> من {num(target)} ربعًا · بقي <b>{num(remaining)}</b></div>
  </div>
 </section>
}
export function Archive({data,week,select}){
 const [expanded,toggle]=useState(false);
 if(!data.readAnchor||week.start<=data.readAnchor)return null;
 const weeks=[];
 for(let start=shiftDate(week.start,-7);start>=data.readAnchor;start=shiftDate(start,-7)){
  const left=240-readingWeek(data,start).completed.size;
  if(left)weeks.push({start,left});
  if(!expanded&&weeks.length===2)break;
 }
 if(!weeks.length)return null;
 return <div className="archive82">
  {weeks.slice(0,expanded?weeks.length:1).map(({start,left})=><button key={start} onClick={()=>select(start)}><span>أسبوع {dateLabel(start,true)} · بقي {num(left)} ربعًا</span><ChevronLeft size={16}/></button>)}
  {weeks.length>1&&<button className="subtle" onClick={()=>toggle(!expanded)}>{expanded?'طيّ الأسابيع':'الأسابيع السابقة'}</button>}
 </div>
}
export function markPortions(data,patch,day,prayer,parts,done){
 const portions={...data.portions};
 for(const part of parts)portions[readingId(day,prayer,part)]=done;
 patch({portions});
}
function ReadRange({part,open,title}){
 const {start,end}=partEdges(part);
 return <button className="read82" onClick={()=>open(part)}><BookOpen size={18}/><span>{title} · ص {num(part.from)}–{num(part.to)}
 <small>{start.surah} {num(start.ayah)} ← {end.surah} {num(end.ayah)}</small></span><ChevronLeft size={16}/></button>
}
export function PortionControls({data,patch,week,slot,open}){
 const {day,prayer,part,missing,extra}=slot;
 const title='ورد '+names[prayers.indexOf(prayer)];
 const id=readingId(day,prayer,part);
 const count=part.end-part.start+1;
 const own=!!data.portions?.[id];
 const mark=(p,value)=>markPortions(data,patch,day,prayer,[p],value);
 const ranges=segmentsOf(missing);
 const extras=segmentsOf(extra);
 const doneExtra=Object.entries(data.portions||{}).flatMap(([key,value])=>{
  if(!value||!key.startsWith(day+':'+prayer+':'))return [];
  const [, ,first,last]=key.split(':');
  return +last<part.first?[key]:[];
 });
 return <div className="portion82">
  <div className="row"><b>{title} · {num(count)} أرباع</b>
   {own||missing.length?<button className="mark82" aria-pressed={own} aria-label={own?'إلغاء إتمام الورد':'أتممت الورد'} onClick={()=>mark(part,!own)}><Check size={16}/>{own?'تمّ':'أتممت'}</button>:<small>تمّت القراءة</small>}
  </div>
  {(ranges.length?ranges:[part]).map(p=><ReadRange key={p.first} part={p} title={missing.length<count&&missing.length?'المتبقي':'الأساسي'} open={open}/>)}
  <details><summary>تحديد الأرباع · {num(count-missing.length)} من {num(count)}</summary>
   <div className="quarters82">{Array.from({length:count},(_,i)=>{
    const q=part.start+i,p=quarterRange(q),key=readingId(day,prayer,p);
    const done=week.completed.has(q);
    return <button key={q} aria-pressed={done} disabled={done&&!data.portions?.[key]&&!own} onClick={()=>{
     if(!own)return mark(p,!done);
     const portions={...data.portions,[id]:false};
     for(let n=part.start;n<=part.end;n++)portions[readingId(day,prayer,quarterRange(n))]=n!==q;
     patch({portions});
    }}>{num(q)}</button>
   })}</div>
  </details>
  {extras.map(p=><div className="extra82" key={p.first}>
   <ReadRange part={p} title={'تعويض · '+num(p.end-p.start+1)} open={open}/>
   <button className="mark82" onClick={()=>mark(p,true)}>أتممت التعويض</button>
  </div>)}
  {doneExtra.map((key,i)=><button key={key} className="subtle" onClick={()=>patch({portions:{...data.portions,[key]:false}})}>تراجع عن التعويض {num(i+1)}</button>)}
 </div>
}
