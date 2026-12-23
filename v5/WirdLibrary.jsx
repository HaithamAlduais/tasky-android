import {useState,useRef,useMemo} from 'react';
import {DailyReading} from './DailyReading.jsx';
import {WeeklyReading,Archive} from './ReadingProgress.jsx';
import {currentReading,prayers,names} from './reading.mjs';
import {num,dateLabel,clockLabel,makePlan} from './model.mjs';
import {BookOpen,Library,BookmarkCheck,ChevronLeft,Sunrise,Moon,Sun,CloudSun,Sunset,Stars,BookMarked,NotebookPen,ChartNoAxesColumn,Check} from 'lucide-react';
import Reader from './Reader.jsx';
import {Reference} from './Devotions.jsx';

const icons=[Sunrise,Sun,CloudSun,Sunset,Moon];
export default function WirdLibrary({data,patch,today,day,plan,Sheet,Period,show}){
 const [date,select]=useState(day),[panel,open]=useState(null);
 const focus=useRef(null);
 const push=p=>{focus.current=document.activeElement;open(p)};
 const back=()=>{open(null);requestAnimationFrame(()=>focus.current?.focus({preventScroll:true}))};
 const week=currentReading(data,date,today,plan);
 const dayPlan=useMemo(()=>plan.days.some(d=>d.date===date)?plan:makePlan({...data,tasks:[],previewDays:1},date,new Date(plan.focusClock?.at??Date.now())),[plan,date,data]);
 const events=dayPlan.days.find(d=>d.date===date)?.blocks||[];
 const selected=week.slots.filter(s=>s.day===date);
 const next=selected.find(s=>!s.done)?.prayer||'fajr';
 const reader=(title,tab,options={})=>push({title,tab,day:date,prayer:next,...options});
 const choose=d=>{select(d);requestAnimationFrame(()=>document.querySelector('.wlib82')?.closest('article')?.scrollTo(0,0))};
 const shortcuts=[['القرآن',BookOpen,()=>reader('القرآن','quran')],['حصن المسلم',Library,()=>reader('حصن المسلم','hisn',{hisnOnly:true})],['أخطائي',BookmarkCheck,()=>reader('أخطائي','marks')]];
 const event=b=>push({title:b.title,event:b});
 return <div className="wlib82">
  <div className="short71">{shortcuts.map(([text,Icon,click])=><button key={text} onClick={click}><Icon/>{text}</button>)}</div>
  <small>اقرأ ورد كل صلاة، وتصفّح الأذكار، وراجع الكلمات التي علّمتها في المصحف.</small>
  <WeeklyReading week={week}/>
  <DailyReading {...{data,today,day:date}}/>
  <Archive data={data} week={currentReading(data,today,today,plan)} select={choose}/>
  <div className="row"><b>أوراد جميع الصلوات</b>{date!==today&&<button className="subtle" onClick={()=>choose(today)}>اليوم</button>}</div>
  <div className="cycle82">{Array.from({length:7},(_,i)=>{
   const d=week.slots[i*5].day;
   const completed=week.slots.slice(i*5,i*5+5).filter(s=>s.done).length;
   return <button key={d} aria-label={dateLabel(d)} aria-pressed={d===date} onClick={()=>select(d)}><span>{['أحد','اثن','ثلا','أرب','خمي','جمع','سبت'][new Date(d).getUTCDay()]}</span><b>{num(+d.slice(-2))}</b><i style={{'--done':completed*20+'%'}}/></button>
  })}</div>
  {week.debt.length>0&&<small>{week.unassigned.length?'متبقٍ بلا صلاة قادمة · '+num(week.unassigned.length)+' ربعًا. افتح الصلاة السابقة لإتمامه.':'وُزّع الفائت على بقية الأسبوع · '+num(week.debt.length)+' ربعًا'}</small>}
  <div className="rows71">{selected.map((slot,i)=>{
   const b=events.find(b=>b.prayer===slot.prayer);
   const I=slot.done?Check:icons[i];
   const base=slot.part.end-slot.part.start+1;
   return <button key={slot.prayer} data-prayer={slot.prayer} aria-label={'صلاة '+names[i]} onClick={()=>event(b||{id:'prayer:'+slot.prayer,title:'صلاة '+names[i],kind:'prayer',prayer:slot.prayer})}>
    <I/><span>{names[i]}<small>{slot.done?'تمّ':num(slot.missing.length)+' من '+num(base)+' متبقية'}{slot.extra.length>0&&<strong> + {num(slot.extra.length)} تعويض</strong>}</small></span>
    {b&&<bdi>{clockLabel(b.start)}</bdi>}<ChevronLeft/>
   </button>
  })}
  {events.filter(b=>b.kind==='muhasaba').map(b=><button key={b.id} onClick={()=>event(b)}><Stars/><span>{b.title}</span><bdi>{clockLabel(b.start)}</bdi><ChevronLeft/></button>)}</div>
  <div className="sun71">{[Sunrise,Moon].map((I,i)=><button key={i} onClick={()=>reader(i?'أذكار المساء':'أذكار الصباح','hisn',{hisnOnly:true,chapter:27,prayer:i?'asr':'fajr'})}><I/>{i?'أذكار المساء':'أذكار الصباح'}</button>)}</div>
  <div className="rows71">{[['الأدعية الجامعة',BookMarked,12],['دليل السنن والأذكار',NotebookPen,16],['محاسبة الأسبوع',ChartNoAxesColumn]].map(([title,I,page])=>
   <button key={title} onClick={()=>page?push({title,page}):event({title,kind:'review'})}><I/><span>{title}</span><ChevronLeft/></button>)}</div>
  {panel&&<Sheet presentation="wird" title={panel.title} close={back}>
   <div className="w-child82">
    {panel.event?<Period data={data} patch={patch} today={today} day={date} plan={dayPlan} event={panel.event} close={back} show={show}/>:
     panel.page?<Reference data={data} patch={patch} day={date} initial={panel.page} close={back}/>:
     <Reader {...{data,patch,today,plan:dayPlan}} entry={panel}/>}
   </div>
  </Sheet>}
 </div>
}
