import {useLayoutEffect,useRef,useState} from 'react';
import {DailyReading} from './DailyReading.jsx';
import {BookOpen,Check,ChevronLeft,ChevronRight,Heart,Moon,Sun,Sunrise,Sunset,CloudSun,Stars,ScrollText,Search,ArrowRight,PenLine,RotateCcw,Shuffle,BookMarked,X} from 'lucide-react';
import {Passage,Reference} from './Devotions.jsx';
import Reader from './Reader.jsx';
import {Strip} from './Strip.jsx';
import {prayers,names,currentReading} from './reading.mjs';
import {WeeklyReading,PortionControls} from './ReadingProgress.jsx';
import {num,dateLabel,clockLabel} from './model.mjs';
import guide from './day-guide.json';

const slots=[...prayers,'qiyam'],labels=[...names,'القيام'];
const icons=[Sunrise,Sun,CloudSun,Sunset,Moon,Stars];
const stages=[['before','قبل الصلاة'],['inside','في الصلاة'],['after','بعد السلام']];
const midnight=[['before','الدعاء'],['inside','القنوت'],['after','بعد الوتر']];
const ritual=[[16,'الاستفتاح'],[17,'الركوع'],[18,'الرفع من الركوع'],[19,'السجود'],[20,'بين السجدتين'],[22,'التشهد'],[23,'الصلاة على النبي ﷺ'],[24,'قبل السلام']];
function Horizon({id}){
 return <svg className="horizon" viewBox="0 0 490 140" preserveAspectRatio="xMinYMax slice" aria-hidden="true">
  <defs><radialGradient id="glow"><stop stopColor="#ffe7ad" stopOpacity=".39"/><stop offset="1" stopColor="#f8edbf" stopOpacity="0"/></radialGradient>
   <g id="tower"><path d="M-6 5h12l-2-54 4-7H5l-2-22 2-3-5-17-5 17 2 3-2 22h-3l4 7Z"/><path d="M0-93v-12" stroke="currentColor"/></g>
  </defs>
  <circle cx="124" cy="64" r="88" fill="url(#glow)"/>
  {id===4||id===5?<path fill="#fff0c3" d="M126 34a21 21 0 1 0 19 30 22 22 0 0 1-19-30Z"/>:<circle cx="124" cy="78" r="24" fill="#ffe8b1"/>}
  {[0,1,2].map(i=><circle key={i} cx="124" cy="78" r={36+i*14} stroke="#fff" fill="none" opacity=".15"/>)}
  <path fill="#fff" opacity=".14" d="M0 90Q38 71 82 93T160 96Q219 76 267 110T490 114V140H0Z"/>
  <g fill="currentColor" opacity=".56"><use href="#tower" transform="translate(162 138) scale(.77)"/><use href="#tower" transform="translate(15 137) scale(.74)"/>
   <path d="M0 137Q85 110 115 127Q189 98 266 132L350 140H0Z"/></g>
  <g fill="currentColor"><use href="#tower" transform="translate(55 133) scale(.83)"/><path d="M0 126H65V110Q61 93 90 79Q119 93 115 110V127H125Q123 116 138 109Q153 116 152 127H163L260 140H0Z"/>
   <path d="M90 80v-9M65 111h50" stroke="currentColor" strokeWidth="2"/><circle cx="90" cy="70" r="2"/>
  </g>
  {[72,80,88,96,104].map(x=><path key={x} d={'M'+x+' 125v-6q2-5 4 0v6z'} fill="#ffdda5" opacity=".84"/>)}
 </svg>;
}
function Link({title,icon:I=BookMarked,run,detail}){
 return <button className="wlink" aria-label={title} onClick={run}><I/><span>{title}</span>{detail&&<small>{detail}</small>}<ChevronLeft/></button>
}
export default function Wird({data,patch,day,today,plan,event,close,reflection,demo=false,persisted=true}){
 const [i,change]=useState(()=>event.kind==='muhasaba'?5:Math.max(0,prayers.indexOf(event.prayer))),
 [stage,choose]=useState('before'),[place,location]=useState(0);
 const [panel,open]=useState(null),[at,move]=useState(0),[random,shuffle]=useState(null);
 const dark=data.theme==="dark",theme=value=>patch({theme:value?"dark":"light"});
 const home=useRef(null),dialog=useRef(null),focus=useRef(null);
 useLayoutEffect(()=>{
  if(!panel)return;
  const d=dialog.current;
  focus.current=document.activeElement;
  d.showModal();
  const back=e=>{if(d.querySelector('.immersive'))return;e.preventDefault();e.stopImmediatePropagation();open(null)};
  window.addEventListener('baytna-back',back,true);
  return()=>{window.removeEventListener('baytna-back',back,true);d.close();focus.current?.focus({preventScroll:true})};
 },[panel]);
 const q=i===5,prayer=slots[i],before=stage==='before',inside=stage==='inside';
 const blocks=plan?.days.find(d=>d.date===day)?.blocks||[];
 const block=blocks.find(b=>q?b.kind==='muhasaba':b.prayer===prayer);
 const context=q?'qiyam':prayer;
 const noteKey=q?day:day+':'+prayer;
 const recordKey=day+':'+(block?.id||(q?'muhasaba':'prayer:'+prayer));
 const log=data.records?.[recordKey]||{};
 const flag=(k,text)=><label className="line"><input type="checkbox" checked={!!log[k]} onChange={e=>patch({records:{...data.records,[recordKey]:{...log,[k]:e.target.checked}}})}/>{text}</label>;
 const pins=data.guidePins||[];
 const week=currentReading(data,day,today,plan);
 const slot=week.slots.find(s=>s.day===day&&s.prayer===prayer);
 const progress=slot&&<PortionControls {...{data,patch,week,slot}} open={range=>open({range,title:'ورد '+labels[i]})}/>;
 const friday=new Date(day+'T12:00Z').getUTCDay()===5;
 const rotation=demo?0:Math.floor(Date.parse(day)/86400000)%5;
 const group=q?15:((i+rotation)%5)*3+(before?0:place+1);
 const duas=guide.filter(d=>d.slot===group);
 const entry=duas[at]||duas[0],pinned=pins.includes(entry.id);
 const jump=n=>{move(n);const scroller=home.current?.closest('article');if(scroller)scroller.scrollTop=0;else window.scrollTo(0,0)};
 const select=s=>{choose(s);location(0);jump(0)};
 const chapter=(chapter,title,slot=prayer,offset=0)=>open({chapter,title,slot,offset});
 const reference=(page,title,selected)=>open({page,title,selected});
 const title=q?'قيام الليل':'صلاة '+labels[i];
 const next=()=>{if(inside&&!q&&!place){location(1);jump(0)}else select(stage==='before'?'inside':'after')};
 const where=q?'دعاء القيام':before?'الدعاء بين الأذان والإقامة':place?'الدعاء قبل التسليم':'الدعاء في السجود';
 const prayersList=q?[[32,'القنوت'],[26,'الاستخارة']]:ritual;
 const lead=q?33:25;
 return <div className={demo?"only wirdDemo":"wirdDemo liveWird"} ref={home}>
  <div className="paperDemo">
   <div className="heroDemo" data-period={i}>
    <Horizon id={i}/>
    <div className="mast"><span><i><Check/></i> {demo?'أوراد الصلاة':dateLabel(day,true)}{block&&<bdi>{clockLabel(block.start)}</bdi>}</span>{!demo?<button aria-label="إغلاق الورد" onClick={close}><X/></button>:<button aria-label="تغيير المظهر" onClick={()=>theme(!dark)}>{dark?<Sun/>:<Moon/>}</button>}</div>
    <h1>{title}</h1>
    <span className="heroCaption">{q?'دعاؤك الخاص والشفع والوتر':before?'بين الأذان والإقامة':inside?'للمراجعة قبل أن تصلّي':'أذكار ما بعد الصلاة'}</span>
   </div>
   <nav className="prayersDemo">{labels.map((name,n)=>{const I=icons[n];return <button key={name} aria-pressed={i===n} onClick={()=>{change(n);select('before');shuffle(null)}}><I/>{name}</button>})}</nav>
   <section className="stageDemo"><Strip label="وقت الذكر" value={stage} change={select} options={q?midnight:stages}/></section>
   <div key={prayer+stage+place} className="wbody">
    {before&&!q&&progress}
    {inside&&!q&&<div className="placesDemo">{['السجود','قبل التسليم'].map((t,n)=><button key={t} aria-pressed={place===n} onClick={()=>{location(n);jump(0)}}>{t}</button>)}</div>}
    {(before||inside&&!q)?<>
     <section className="mainDua">
      <div className="rowDua"><h2>{where}</h2><button aria-label="حفظ الدعاء" aria-pressed={pinned} onClick={()=>patch({guidePins:pinned?pins.filter(n=>n!==entry.id):[...pins,entry.id]})}><Heart fill={pinned?'currentColor':'none'}/></button></div>
      <Passage {...{data,patch,at,jump,body:entry.body,total:duas.length}} compact withCounter={false} counter={entry.id}
       onEnd={next} advanceLabel="الدعاء التالي" nextLabel={q?'القنوت':before?'أدعية السجود':!place?'قبل التسليم':'بعد السلام'}
       source={<button className="citeDemo" onClick={()=>reference(entry.p,'مصدر الدعاء',entry.id)}><BookOpen/> {entry.verse?<span>من القرآن · <bdi>{entry.verse}</bdi></span>:'يوم المسلم · ص '+num(entry.p)}<ChevronLeft/></button>}/>
     </section>
     {!q&&before&&<>
      <div className="wlinks">
       <Link title="ماذا أقول عند الأذان؟" run={()=>chapter(15,'ترديد الأذان')}/>
       <Link title="دعائي الخاص" icon={PenLine} run={()=>open({note:true,title:'دعائي الخاص'})}/>
       <Link title="سجود النافلة" run={()=>select('inside')}/>
       {(i===2||i===1&&!friday)&&<Link title="صفحة للصلاة السرية" icon={Shuffle} detail={random?'ص '+num(random):'اختيار'} run={()=>shuffle(1+Math.floor(Math.random()*604))}/>}
      </div>
     </>}
     {q&&<><Link title="دعائي الخاص" icon={PenLine} run={()=>open({note:true,title:'دعائي الخاص'})}/><Link title="أذكار الليل" run={()=>reference(11,'أذكار الليل')}/></>}
     {inside&&<section className="wlinks"><h3>أذكار الصلاة</h3>{prayersList.map(([c,t])=><Link key={c} title={t} run={()=>chapter(c,t,prayer,(Math.floor(Date.parse(day)/86400000)*5+i)%({16:6,17:5,19:7,20:2,24:11}[c]||1))}/>)}</section>}
    </>:<>
      <div className="rowDua"><h2>{inside?'دعاء القنوت':q?'ذكر ما بعد الوتر':'أذكار بعد السلام'}</h2></div>
      <Reader {...{data,patch,today:day}} entry={{day,prayer,hisnOnly:true,chapter:inside?32:lead}}/>
      {q&&<Link title="الاستخارة" run={()=>chapter(26,'الاستخارة')}/>}
      {!q&&[0,2,3,4].includes(i)&&<Link title={i===4?'أذكار النوم':i?'أذكار المساء':'أذكار الصباح'} run={()=>chapter(i===4?28:27,'الأذكار')}/>}
    </>}
    {!demo&&q&&before&&<details className="reflection81"><summary>المحاسبة والشفع والوتر</summary>{flag('الشفع والوتر','الشفع والوتر')}{reflection}{flag('الاستغفار','الاستغفار')}<Link title="الاستخارة" run={()=>chapter(26,'الاستخارة')}/></details>}
    {!q&&stage==='after'&&<div className="record81">{flag('الصلاة','صليت')}{flag('الأذكار','أتممت الأذكار')}</div>}
    <section className="wlinks endDemo">
     <Link title="متابعة الختمة والتعويض" icon={BookOpen} detail={num(week.completed.size)+' / ٢٤٠'} run={()=>open({review:true,title:'الختمة الأسبوعية'})}/>
     <Link title="أدعيتي المحفوظة" icon={Heart} detail={num(pins.length)} run={()=>open({pins:true,title:'أدعيتي المحفوظة'})}/>
     <Link title="حصن المسلم" icon={Search} run={()=>chapter(undefined,'حصن المسلم')}/>
     <Link title="الدليل والسنن والفضائل" icon={ScrollText} run={()=>reference(16,'يوم المسلم')}/>
    </section>
    <small className="disclaimer">توزيع الأدعية للتذكير. يمكنك الدعاء بما شئت.</small>
   </div>
  </div>
  {demo&&<footer className="demoLabel">تاسكي · نموذج تفاعلي ببيانات تجريبية {persisted?'':'· الحفظ غير متاح'}</footer>}
  {panel&&<dialog ref={dialog} aria-label={panel.title} onCancel={e=>{e.preventDefault();e.stopPropagation();open(null)}} onClick={e=>{if(e.target===dialog.current)open(null)}}>
   <article><header><h2>{panel.title}</h2><button className="icon" aria-label="عودة" onClick={()=>open(null)}><X/></button></header>
    {panel.note?<label className="field">ما الذي تريد أن تدعو به؟<textarea autoFocus placeholder="اكتب دعاءك هنا" rows="6" value={data.personalDua?.[noteKey]||''} onChange={e=>patch({personalDua:{...data.personalDua,[noteKey]:e.target.value}})}/><small>{persisted?'يُحفظ محليًا على هذا الجهاز':'مؤقت لهذه الجلسة'}</small></label>
    :panel.range?<Reader {...{data,patch,today,plan}} entry={{day,prayer,range:panel.range}}/>
    :panel.review?<div className="stack"><WeeklyReading week={week}/><DailyReading {...{day,today,data}}/>{progress}</div>
    :panel.pins?<div className="stack">{!pins.length&&<p>اضغط القلب بجوار الدعاء لحفظه هنا.</p>}{guide.filter(r=>pins.includes(r.id)).map(r=><div key={r.id}><div className="prose71" style={{'--reader':(data.readSize||24)+'px'}}>{r.body}</div><button className="subtle" onClick={()=>patch({guidePins:pins.filter(n=>n!==r.id)})}>إزالة من المحفوظات</button></div>)}</div>
    :panel.page?<Reference {...{data,patch,day,context}} initial={panel.page} selected={panel.selected} close={()=>open(null)}/>
    :<Reader {...{data,patch,today:day}} entry={{day,prayer:panel.slot,hisnOnly:true,chapter:panel.chapter,offset:panel.offset}}/>}
   </article></dialog>}
 </div>
}

