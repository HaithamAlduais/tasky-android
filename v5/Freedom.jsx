import {DailyReading} from './DailyReading.jsx';
import {nightRoom} from './time-budget.mjs';
import {ImportSleep} from './Manager.jsx';
import {wellbeing,sessionsAdvice} from './manager.mjs';
import {useState} from 'react';
import {Strip} from './Strip.jsx';
import {dateLabel,num,mins,weekStartFor,shiftDate,clockLabel} from './model.mjs';
import {areas} from './freedom.mjs';
import {Moon,BookOpen,Dumbbell,Utensils,ChevronLeft,Sunrise,Sun,CloudSun,Sunset,BookMarked,ChartNoAxesColumn,Library as Shelf,NotebookPen,BookmarkCheck} from 'lucide-react';
import Training from './Training.jsx';
const prayers=[['fajr','الفجر'],['dhuhr','الظهر'],['asr','العصر'],['maghrib','المغرب'],['isha','العشاء']];
const options=[['clock','الساعة'],['qiyam','القيام'],...prayers.flatMap(([key,name])=>[[key,'أذان '+name],[key+':end','بعد '+name],...(key==='fajr'?[['sunrise','الشروق']]:[])]),
 ...[['1/6','السدس الأول'],['1/4','الربع الأول'],['1/3','الثلث الأول'],['1/2','منتصف الليل'],['2/3','الثلثين'],['3/4','الربع الثالث'],['5/6','خمسة أسداس']].map(([v,t])=>['night:'+v,v==='1/2'?t:'نهاية '+t])];
function Anchor({name,value,write,optional}){
 const [offset,toggle]=useState(!!value?.offset);
 return <div className="stack anchor60">
  <div className="row"><b>{name}</b>{value&&<button className="subtle" type="button" onClick={()=>toggle(!offset)}>{value.offset?num(Math.abs(value.offset))+' د '+(value.offset<0?'قبل':'بعد'):'± دقائق'}</button>}</div>
  <Strip label={name} options={optional?[[null,'حسب المدة'],...options]:options} value={value?.id||null} change={id=>write(id?{id,minute:value?.minute??480}:undefined)}/>
  {value?.id==='clock'&&<input aria-label={'ساعة '+name} required type="time" value={clockLabel(value.minute)} onChange={e=>{const [h,m]=e.target.value.split(':').map(Number);write({...value,minute:h*60+m})}}/>}
  {value&&offset&&<label className="row">قبل (−) أو بعد (+)<input aria-label={'فرق '+name} type="number" min="-240" max="240" value={value.offset??''} placeholder="0" onChange={e=>write({...value,offset:e.target.value})}/></label>}
 </div>
}
export function TimeRules({anchor,write,window}){
 return <div className="stack sub6">
  <Anchor name="البداية" value={anchor.start} write={start=>write({...anchor,start})}/>
  <Anchor name="النهاية" optional={!window} value={anchor.end} write={end=>write({...anchor,end})}/>
  <small>{anchor.end?'تُستثنى الصلاة والقيام من الفترة. تُحسب أجزاء الليل من المغرب إلى فجر الغد.':'تتوقف المهمة القابلة للتقسيم للصلاة وتستأنف بعدها.'}</small>
 </div>
}
export function Types({value,change,custom=[],catalog}){
 return <div className="stack"><small>تستقبل الفترة المهام من الفئات المحددة فقط</small><div className="seg strip">{(catalog||[...areas,...custom]).map(a=><button type="button" key={a} aria-pressed={value.includes(a)} onClick={()=>change(value.includes(a)?value.filter(v=>v!==a):[...value,a])}>{a}</button>)}</div></div>
}
function week(data,day){
 const start=weekStartFor(day,6);
 const days=Array.from({length:7},(_,i)=>shiftDate(start,i));
 return {pages:days.reduce((n,d)=>n+Number(data.records[d]?.pages||0),0),count:days.filter(d=>data.training?.[d]?.finished).length};
}
export function Habits({data,day,show}){
 const r=data.records[day]||{}, {count,pages}=week(data,day);
 return <div className="metrics60">{[
  ['sleep','النوم',Moon,r.sleep||0,data.sleepGoal||7],
  ['daily','وجبات',Utensils,r.meals||0,data.meals||2],
  ['gym','تمرين',Dumbbell,count,3],
  ['book','صفحات',BookOpen,pages,data.pageGoal||100]
 ].map(([id,title,I,value,total])=><button key={id} onClick={()=>show(id,{day})} aria-label={title+' '+value+' من '+total}>
  <I/><span>{title}</span><bdi dir="ltr">{Number(value).toLocaleString('ar-EG')} / {num(total)}</bdi>
  <progress value={value} max={total}/></button>)}</div>
}
export function Track({data,day,patch,close,kind,plan}){
 const record=data.records[day]||{},log=data.training?.[day]||{};
 const sleeping=kind==='sleep',key=sleeping?'sleep':'pages';
 const [total,set]=useState(record[key]??(sleeping?'':0)),[goal,target]=useState(sleeping?data.sleepGoal||7:data.pageGoal||100);
 const [nap,napSet]=useState(record.napMinutes||0);

 const night=sleeping?nightRoom(plan,day,+goal):null;
 const [name,title]=useState(data.book||'');
 const {pages,count}=week(data,day);
 if(kind==='gym'){
  const info=wellbeing(data,day);
  const advice=sessionsAdvice(data.training,day);
  const previous=Object.entries(data.training||{}).filter(([d,v])=>d<day&&v.finished).sort(([a],[b])=>b.localeCompare(a))[0]?.[1]?.session;
  const session=log.session||({A:'B',B:'C',C:'A'})[previous]||'A';
  return <div className="stack">{advice.deload&&<small>سجّلت تعبًا أو انزعاجًا في آخر حصتين. راجع التخفيف قبل البدء.</small>}
  {advice.pace&&<small>متوسط آخر جري · {advice.pace} ثانية/كم {advice.change!=null?' · الفرق '+advice.change+' ث':''}</small>}
  <label className="row">دقائق الحصة<input type="number" min="1" max="1440" placeholder={advice.duration?'متوقّع '+num(advice.duration):'اختياري'} value={log.duration||''} style={{width:'42%'}} onChange={e=>patch({training:{...data.training,[day]:{...log,session,duration:e.target.value}}})}/></label>
  <small>مقترح هذا الأسبوع · {info.dates.map(d=>dateLabel(d,true)).join('، ')||'اكتملت الحصص'}</small><button className="soft" onClick={()=>patch({training:{...data.training,[day]:{...log,session,finished:!log.finished}}})}>{log.finished?'✓ تمّت الحصة · تراجع':'تسجيل إتمام الحصة'} · {num(count)} من ٣ هذا الأسبوع</button><Training {...{data,day,patch,session}}/></div>
 }
 return <form className="stack" onSubmit={e=>{e.preventDefault();patch({records:{...data.records,[day]:{...record,...(sleeping?{...(total!==''?{sleep:+total}:{}),napMinutes:+nap}:{pages:+total,book:name})}},...(sleeping?{sleepGoal:+goal}:{book:name,pageGoal:+goal})});close()}}>
 {sleeping&&night&&<div className="nutrition"><b>من نهاية العشاء إلى قيام الغد · {mins(night.interval)}</b><small>{clockLabel(night.start)} – {clockLabel(night.end)} · قبل أي حجز آخر</small><small>{night.missing?'هذه النافذة أقصر من هدفك بمقدار '+mins(night.missing)+'، راجع وقتك قبل الالتزام.':'نافذة كافية نظريًا لهدف النوم.'}</small></div>}
 {sleeping&&<ImportSleep {...{data,day,set}}/>}
 {!sleeping&&<input aria-label="الكتاب" placeholder="اسم الكتاب" value={name} onChange={e=>title(e.target.value)}/>}
 <div className="pair"><label className="field">{sleeping?'نوم الليل بالساعات':'صفحات اليوم'}<input required={!sleeping} type="number" min="0" max={sleeping?24-Number(nap)/60:9999} step={sleeping?0.25:1} value={total} onChange={e=>set(e.target.value)}/></label>
 <label className="field">{sleeping?'الهدف اليومي':'الهدف الأسبوعي'}<input type="number" required min="1" max={sleeping?24:99999} step={sleeping?0.25:1} value={goal} onChange={e=>target(e.target.value)}/></label></div>
 <div className="seg">{(sleeping?[0.25,0.5,1,2]:[1,5,10,20]).map(n=><button type="button" key={n} onClick={()=>set(+total+n)}>+{n}</button>)}</div>
 {sleeping&&<>
 <Strip label="تقدير بالدورات" value={+goal} options={[[7,'٧ س'],[7.5,'٥ دورات تقريبًا'],[9,'٦ دورات تقريبًا']]} change={target}/>
 <small>تقدير على أساس ٩٠ دقيقة للدورة، وقد تختلف مدتها. عند الاستيراد افصل القيلولة عن مجموع اليوم قبل الحفظ.</small>
 <label className="row">القيلولة · دقائق<input aria-label="دقائق القيلولة" style={{width:92}} type="number" min="0" max={Math.min(1440,Math.round((24-Number(total))*60))} value={nap} onChange={e=>napSet(e.target.value)}/></label>
 <Strip label="القيلولة" value={+nap} options={[[0,'بدون'],[15,'١٥ د'],[20,'٢٠ د'],[90,'٩٠ د']]} change={napSet}/>
 <small>تُسجّل القيلولة منفصلة ولا تخفض هدف نوم الليل.</small>
 </>}
 <small>المتبقي {Math.max(0,goal-total-(sleeping?0:pages-(record.pages||0))).toLocaleString('ar-EG')} {sleeping?'ساعة اليوم':'صفحة هذا الأسبوع'}</small>
 <button className="primary">حفظ</button></form>
}
export function Library({show,day,plan,data,today}){
 const events=plan.days.find(d=>d.date===day)?.blocks||[];
 const go=(tab,opts={})=>show('reader',{day,tab,...opts});
 const quick=[['المصحف',BookOpen,()=>go('quran')],['حصن المسلم',Shelf,()=>go('hisn')],['أخطائي',BookmarkCheck,()=>go('marks')]];
 const markCount=Object.values(data.quranMistakes||{}).filter(Boolean).length;
 return <div className="library71">
  <div className="short71">{quick.map(([name,I,fn])=><button key={name} onClick={fn} aria-label={name}><I/>{name}{name==='أخطائي'&&markCount>0&&<sup>{num(markCount)}</sup>}</button>)}</div>
  <DailyReading {...{data,day,today}}/>
  <div className="sun71">{[Sunrise,Moon].map((I,i)=><button key={i} onClick={()=>go('hisn',{chapter:27,prayer:i?'asr':'fajr'})}><I/>{i?'أذكار المساء':'أذكار الصباح'}</button>)}</div>
  <div className="row"><b>أوراد اليوم</b><small>{dateLabel(day,true)}</small></div>
  <div className="rows71">{events.filter(b=>b.prayer||b.kind==='muhasaba').map(event=>{
   const I=({fajr:Sunrise,dhuhr:Sun,asr:CloudSun,maghrib:Sunset,isha:Moon})[event.prayer]||Moon;
   return <button key={event.id} aria-label={event.title} onClick={()=>show('period',{event,day})}><I/><span>{event.title}</span><bdi>{clockLabel(event.start)}</bdi><ChevronLeft/></button>
  })}</div>
  <div className="rows71">{[['الأدعية الجامعة',BookMarked,'guide',{page:12}],['دليل السنن والأذكار',NotebookPen,'guide',{page:1}],['محاسبة الأسبوع',ChartNoAxesColumn,'period',{event:{kind:'review',title:'محاسبة الأسبوع'}}]].map(([name,I,type,args])=>
   <button key={name} onClick={()=>show(type,{...args,day})}><I/><span>{name}</span><ChevronLeft/></button>)}</div>
 </div>
}
