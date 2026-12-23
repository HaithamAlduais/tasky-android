import {DailyReading} from './DailyReading.jsx';
import {Passage} from './Devotions.jsx';
import {revision,readingPosition,currentReading,segmentsOf} from './reading.mjs';
import {WeeklyReading} from './ReadingProgress.jsx';
import {Strip} from './Strip.jsx';
import {Maximize2,Minimize2,Sunrise,Moon,Sunset,Sun,CloudSun,RotateCcw,SlidersHorizontal,BookMarked,Type,Heart,Compass,HandHeart,SunMedium,Bell} from 'lucide-react';
import Pages from './Pages.jsx';
import {useState,useEffect,useRef} from 'react';
import {BookOpen, ChevronLeft, ChevronRight, Bookmark, Check, Search} from 'lucide-react';
import quran from './tanzil-uthmani.txt';
import chaptersMeta from '../src/quran-metadata.json';
import limits from '../src/quran-boundaries.json';
import duas from './prayer-duas.json';
import {parseQuran,chapters,indexOfPage,indexOfQuarter,prayers,names,portion} from './reading.mjs';
import {num} from './model.mjs';

const verses=parseQuran(quran), hisn=chapters();
const clean=s=>s.normalize('NFD').replace(/[\p{M}ـ]/gu,'').replace(/ى/g,'ي');
const caption=i=>chaptersMeta[+verses[i][0]-1].name+' '+num(+verses[i][1]);
function Source({refText}){
  const [,label,url]=refText.match(/^\[(.*)\]\((.*)\)$/);
  return <a className="book-source" href={url} rel="noopener noreferrer" target="_blank">{label}</a>
}
export function PrayerReadings({prayer,day,show}){
  const i=prayers.indexOf(prayer);
  const open=(tab,chapter)=>show('reader',{day,prayer,tab,chapter,hisnOnly:true});
  return <div className="prayer-links">

    <button onClick={()=>open('hisn',25)}>بعد الصلاة</button>
    <button onClick={()=>open('hisn',15)}>الأذان</button>
    <button onClick={()=>open('hisn',19)}>السجود</button>
    {[0,2,3].includes(i)&&<button onClick={()=>open('hisn',27)}>{i===0?'الصباح':'المساء'}</button>}
    {i===4&&<button onClick={()=>open('hisn',28)}>النوم</button>}
    <details><summary>دعاء مقترح للتذكّر قبل الصلاة</summary>
      <p className="dua">{duas[i][1]}</p><Source refText={duas[i][0]}/>
      <small>توزيع تنظيمي للتذكير، دون تخصيص شرعي لهذه الصلاة.</small>
    </details>
  </div>
}
function Hisn({initial,day,data,patch,prayer,offset=0}){
  const [id,set]=useState(initial),[query,find]=useState('');
  const chapter=hisn[id];
  const text=useRef(null);
  const open=n=>{index(0);set(n);if(text.current)text.current.closest('article').scrollTop=0};
  const key=day+':'+(id===27?(prayer==='fajr'?'morning':'evening'):prayer)+':'+id;
  const counts=data.dhikr||{};
  const [part,choose]=useState(prayer==='fajr'?'morning':'evening');
  const session=id===27 ? day+':'+part+':27':key;
  const [at,index]=useState(offset);
  const chunks=[];
  for(const {line} of chapter?.lines.slice(id?1:0)||[]){
    if(!line.trim())continue;
    if(!chunks.length||/^[٠-٩]+\s*[-–]/.test(line))chunks.push([]);
    chunks.at(-1).push(line);
  }
  const cursor=Math.min(at,Math.max(0,chunks.length-1));
  const counterId=session+':'+cursor;
  const original=chunks[cursor]?.join(' ')||'';
  const passage=original.replace(/^[٠-٩]+\s*[-–]\s*(?:\([٠-٩]+\)\s*)?/,'').replace(/\s*\([٠-٩]+\)\s*([.،]?)$/,'$1').replaceAll('((','«').replaceAll('))','»');
  const count=counts[counterId]??(cursor===0?counts[session]:0)??0;
  function jump(to){index(to);text.current.closest('article').scrollTop=0}
  const update=n=>patch({dhikr:{...counts,[counterId]:n}});
  const titleOf=t=>t.replace(/^[٠-٩]+\s*[-–]\s*/,'');
  const list=hisn.map((item,i)=>({...item,i})).filter(c=>!query||c.lines.some(l=>clean(l.line).includes(clean(query))));
  const fav=data.dhikrPins||[];
  return <div className={chapter?"stack athkar5 chapter5":"stack athkar5"} ref={text}>
    {chapter ? <>
      <div className="row"><button className="subtle" onClick={()=>open(undefined)}><ChevronRight/>الفهرس</button>
      <button className="icon" aria-label="حفظ الباب" aria-pressed={fav.includes(id)} onClick={()=>patch({dhikrPins:fav.includes(id)?fav.filter(x=>x!==id):[...fav,id]})}><Heart fill={fav.includes(id)?'currentColor':'none'}/></button></div>
      {id===27&&<div className="seg">{['morning','evening'].map(k=><button key={k} aria-pressed={part===k} onClick={()=>choose(k)}>{k==='morning'?'عدّاد الصباح':'عدّاد المساء'}</button>)}</div>}
      <Passage {...{data,patch,count,update}} counter={counterId} at={cursor} total={chunks.length||1} jump={jump} heading={titleOf(chapter.title)} body={passage}
        nextLabel="الباب التالي" onEnd={()=>open((id+1)%hisn.length)}
        source={<details key={counterId}><summary>النص الأصلي · المكتبة الشاملة</summary><p>{original}</p>
        {[...new Set(chapter.lines.map(l=>l.ref))].map(ref=><Source key={ref} refText={ref}/>)}
      </details>}/>
    </>:<>
      <label className="lens"><Search/><input type="search" placeholder="ابحث في حصن المسلم" value={query} onChange={e=>find(e.target.value)}/></label>
      {!query&&<div className="dhikr-grid">{[27,25,28,15,19,32].map((n,i)=>{
        const I=[Sunrise,SunMedium,Moon,Bell,HandHeart,CloudSun][i];
        return <button key={n} onClick={()=>open(n)}><I/>{['الصباح والمساء','بعد الصلاة','النوم','الأذان','السجود','الوتر'][i]}</button>
      })}</div>}
      <div className="row"><b>{query?'نتائج البحث':'جميع الأبواب'}</b><small>{query?num(list.length)+" نتيجة":"١٣٢ بابًا"}</small></div>
      <div>{list.sort((a,b)=>Number(fav.includes(b.i))-Number(fav.includes(a.i))).map(({title,i})=>
        <button className="line" key={i} onClick={()=>open(i)}><small>{fav.includes(i)?<Heart fill="currentColor"/>:num(i)}</small>{titleOf(title)}<ChevronLeft/></button>)}</div>
      <small>حصن المسلم · سعيد القحطاني · المكتبة الشاملة، دون الحواشي.</small>
    </>}
  </div>
}
export default function Reader(props){
 if(props.entry.hisnOnly)return <Hisn {...props} day={props.entry.day||props.today} prayer={props.entry.prayer||'fajr'} initial={props.entry.chapter} offset={props.entry.offset}/>;
 return <Library {...props}/>;
}
function useReadingScreen(ref){
 const [full,expand]=useState(false);
 const [portrait,rotate]=useState(()=>matchMedia('(orientation: portrait)').matches);
 const owned=useRef(false);
 const toggleScreen=()=>{
  if(full){
   expand(false);
   if(owned.current&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  }else{
   expand(true);
   if(!window.BaytnaAndroid&&!document.fullscreenElement&&document.fullscreenEnabled){
    owned.current=true;
    document.documentElement.requestFullscreen({navigationUI:'hide'}).catch(()=>{owned.current=false});
   }
  }
 };
 useEffect(()=>{
  const mq=matchMedia('(orientation: portrait)');
  const resize=()=>rotate(mq.matches);
  const screen=()=>{if(owned.current&&!document.fullscreenElement){owned.current=false;expand(false)}};
  mq.addEventListener('change',resize);document.addEventListener('fullscreenchange',screen);
  return ()=>{mq.removeEventListener('change',resize);document.removeEventListener('fullscreenchange',screen);
   if(owned.current&&document.fullscreenElement)document.exitFullscreen().catch(()=>{})};
 },[]);
 useEffect(()=>{
  if(!full)return;
  const dialog=ref.current.closest('dialog');
  dialog.querySelector('article').scrollTop=0;
  window.BaytnaAndroid?.setReadingScreen?.(true);
  const back=e=>{e.preventDefault();e.stopImmediatePropagation();toggleScreen()};
  const arrows=e=>{if(e.target.tagName==='INPUT')return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')dialog.querySelector(e.key==='ArrowLeft'?'[aria-label="الصفحة التالية"]':'[aria-label="الصفحة السابقة"]')?.click()};
  dialog.addEventListener('cancel',back,true);window.addEventListener('baytna-back',back,true);window.addEventListener('keydown',arrows);
  return ()=>{dialog.removeEventListener('cancel',back,true);window.removeEventListener('baytna-back',back,true);window.removeEventListener('keydown',arrows);window.BaytnaAndroid?.setReadingScreen?.(false)};
 },[full]);
 return {full,portrait,toggleScreen};
}
function Position({page,verse,full,toggleScreen,progress}){
 const pos=readingPosition(page,verse);
 const heading=pos.i===verse?'':'بداية الصفحة';
 return <div className="position72">
  <div aria-live="polite" aria-atomic="true">
   {progress}
   <strong>سورة {pos.surah} <span>· {heading&&heading+' · '}آية {num(pos.ayah)}</span></strong>
   <small>صفحة {num(page)} · الجزء {num(pos.juz)} · الحزب {num(pos.hizb)} · الربع {num(pos.quarter)} <bdi>({num(pos.rub)}/٢٤٠)</bdi></small>
  </div>
  <button className="screen72" aria-label={full?'الخروج من ملء الشاشة':'ملء الشاشة'} onClick={toggleScreen}>
   {full?<Minimize2/>:<Maximize2/>}<span>{full?'عودة':'ملء الشاشة'}</span>
  </button>
 </div>
}
function Library({data,patch,today,entry,plan}){
  const day=entry.day||today, [tab,select]=useState(entry.tab||'quran');
  const [prayer,pick]=useState(entry.prayer||'fajr');
  const anchor=data.readAnchor||today;
  useEffect(()=>{if(!data.readAnchor)patch({readAnchor:anchor})},[]);
  const weekly=data.planStart?true:data.weeklyQuran!==false;
  const week=currentReading(data,day,today,plan);
  const [specific,chooseRange]=useState(entry.range);
  const slot=week.slots.find(s=>s.day===day&&s.prayer===prayer);
  const part=specific||portion(day,prayer,weekly,anchor);
  const [page,turn]=useState(part.from);
  const [paper,view]=useState(true);
  const [options,configure]=useState(false);
  const ref=useRef(null);
  const {portrait,full,toggleScreen}=useReadingScreen(ref);
  const single=portrait;
  const [word,setWord]=useState(null);
  const [editing,mark]=useState(false);
  const [focus,point]=useState(part.first);
  const [draft,input]=useState(String(page));
  const onWord=(i,n)=>{setWord(i+':'+n);const p=indexOfPage(i);turn(p);input(String(p));point(null)};
  useEffect(()=>{
    const article=ref.current.closest('article');
    if(word)return;
    article.scrollTop=0;
    if(focus!==null&&!paper) requestAnimationFrame(()=>document.getElementById('verse-'+focus)?.scrollIntoView({block:'center'}));
  },[page,focus,tab,prayer,weekly]);
  const go=(n,i=null)=>{setWord(null);const p=Math.max(1,Math.min(604,Math.trunc(+n)||page));input(String(p));turn(p);point(i)};
  const marks=data.quranMistakes||{};
  const flagged=Object.keys(marks).filter(k=>marks[k]).sort((a,b)=>(data.reviews?.[a]?.due||'').localeCompare(data.reviews?.[b]?.due||''));
  const grade=(id,ok)=>patch({reviews:{...data.reviews,[id]:revision(data.reviews?.[id],today,ok)}});
  const toggle=i=>patch({quranMistakes:{...marks,[i]:!marks[i]}});
  const readId=[day,prayer,part.first,part.last].join(':');
  const read=data.portions?.[readId];
  const completed=week.completed.size;
  function leaf(p){
    const start=limits.page[p-1],end=limits.page[p]??6236;
    return <section key={p} className="mushaf">
      <div className="row"><small>{chaptersMeta[+verses[start][0]-1].name}</small><small>صفحة {num(p)}</small><small>الجزء {num(Math.ceil(indexOfQuarter(start)/8))}</small></div>
      <div className="ayat">{verses.slice(start,end).map(([s,v,t],offset)=>{
        const i=start+offset;
        return <span key={i}>{v==='1'&&<strong>سورة {chaptersMeta[+s-1].name}</strong>}
        <span id={'verse-'+i} className={[marks[i]?'flagged':'',i===focus?'pointed':'',i>=part.first&&i<=part.last?'assigned':''].join(' ')}
          role="button" tabIndex={0} aria-pressed={editing?!!marks[i]:undefined}
          onClick={()=>{setWord(null);point(i);if(editing)toggle(i)}} onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();setWord(null);point(i);if(editing)toggle(i)}}}>{t} <em>﴿{num(+v)}﴾</em></span>{' '}</span>
      })}</div>
    </section>
  }
  return <div ref={ref} className={'stack library'+(tab==='quran'?' book72':'')+(full?' immersive':'')}>
    <div className="seg">{[['quran','المصحف'],['hisn','حصن المسلم'],['marks','أخطائي · '+num(flagged.length)]].map(([key,title])=>
      <button key={key} aria-pressed={tab===key} onClick={()=>select(key)}>{title}</button>)}</div>
    {tab==='hisn'?<Hisn {...{data,patch,day,prayer}} initial={entry.chapter} offset={entry.offset}/> : tab==='marks'?
      <div>{!flagged.length&&<p>المس الكلمة ثم اختر «تسجيل خطأ». ستجدها هنا عند المراجعة.</p>}
        {flagged.map(key=>{const [i,n]=key.split(':').map(Number);return <div className="stack" key={key}>
          <button className="line" onClick={()=>{select('quran');view(!!n);go(indexOfPage(i),i);mark(!n)}}>
          <div><b>{caption(i)} · ص {num(indexOfPage(i))}{n?' · كلمة '+num(n):''}</b><p className="marked-excerpt">{verses[i][2]}</p></div><ChevronLeft/></button>
          <small>{data.reviews?.[key]?.due>today?'المراجعة '+data.reviews[key].due:'حان وقت المراجعة'} · أخطاء المراجعة {num(data.reviews?.[key]?.misses||0)}</small>
          <div className="seg"><button onClick={()=>grade(key,false)}>أخطأت</button><button disabled={data.reviews?.[key]?.due>today} onClick={()=>grade(key,true)}>أتقنت</button><button onClick={()=>toggle(key)}>إزالة</button></div></div>})}</div>
    :<>
      {weekly&&<WeeklyReading week={week}/>}
      <div className="prayer-tabs">{prayers.map((p,i)=>{
        const I=[Sunrise,Sun,CloudSun,Sunset,Moon][i],v=portion(day,p,weekly,anchor);
        const completed=weekly?week.slots.find(s=>s.day===day&&s.prayer===p)?.done:data.portions?.[[day,p,v.first,v.last].join(':')];
        return <button key={p} aria-pressed={p===prayer} onClick={()=>{
          chooseRange(null);pick(p);go(v.from,v.first);configure(false)
        }}>{completed?<Check/>:<I/>}{names[i]}</button>
      })}</div>
      {weekly&&slot&&(slot.extra.length>0||specific)&&<div className="read-shares82">
       <button aria-pressed={!specific} onClick={()=>{chooseRange(null);go(slot.part.from,slot.part.first)}}>الأساسي · {num(slot.part.end-slot.part.start+1)} أرباع</button>
       {segmentsOf(slot.extra).map(p=><button key={p.first} aria-pressed={specific?.first===p.first} onClick={()=>{chooseRange(p);go(p.from,p.first)}}>تعويض · {num(p.end-p.start+1)} ربع</button>)}
       {specific&&<small>{read?'تمّ تسجيل القراءة':'ص '+num(part.from)+' – '+num(part.to)}</small>}
      </div>}
      <div className="reading-head">
        <button onClick={()=>go(part.from,part.first)}><b>{caption(part.first)} ← {caption(part.last)}</b><small>{specific&&part.end<portion(day,prayer,weekly,anchor).start?'تعويض الفائت':weekly?'الختمة الأسبوعية':'ورد الصلاة'} · ص {num(part.from)} – {num(part.to)}</small></button>
        <button className="icon" aria-label="حفظ الصفحة" aria-pressed={data.bookmark===page} onClick={()=>patch({bookmark:page})}><Bookmark fill={data.bookmark===page?'currentColor':'none'}/></button>
        <button className="icon" aria-label="خيارات القراءة" aria-expanded={options} onClick={()=>configure(!options)}><SlidersHorizontal/></button>

      </div>
      {options&&<div className="reading-options stack">
        {!data.planStart&&<Strip label="خطة الورد" options={[[ 'week','ختمة أسبوعية'],['quarter','ربع لكل صلاة']]} value={weekly?'week':'quarter'} change={v=>{
          const w=v==='week';patch({weeklyQuran:w});const next=portion(day,prayer,w,anchor);go(next.from,next.first)
        }}/>}
        <Strip label="أسلوب العرض" options={[[true,'المصحف'],[false,'نص']]} value={paper} change={v=>{if(word)point(Number(word.split(':')[0]));setWord(null);view(v)}}/>
        <Strip label="السورة" value={verses[focus??limits.page[page-1]][0]} options={chaptersMeta.map((s,i)=>[String(i+1),s.name])} change={v=>{
          const i=verses.findIndex(a=>a[0]===v);go(indexOfPage(i),i)
        }}/>
        {!paper&&<button className="subtle" aria-pressed={editing} onClick={()=>mark(!editing)}>{editing?'إنهاء التحديد':'تحديد الأخطاء'}</button>}
      <details className="read-options"><summary>الربع {num(indexOfQuarter(limits.page[page-1]))} من ٢٤٠ · خيارات القراءة</summary>
        <div className="stack"><Strip label="الربع" value={indexOfQuarter(focus??limits.page[page-1])} options={limits.quarterHizb.map((_,n)=>[n+1,num(n+1)])} change={v=>{
          const i=limits.quarterHizb[v-1];go(indexOfPage(i),i)
        }}/>
        {data.bookmark&&<button className="subtle" onClick={()=>go(data.bookmark)}>علامتي · {num(data.bookmark)}</button>}</div>
        {!data.planStart&&<label className="field">تاريخ بدء الخطة<input type="date" value={anchor} onChange={e=>{
          if(!e.target.value||!e.target.validity.valid)return;
          const next=portion(day,prayer,weekly,e.target.value);patch({readAnchor:e.target.value});go(next.from,next.first)
        }}/></label>}
      </details>
      </div>}
      {!paper&&editing&&<small role="status">المس الآية لتعليمها بالأحمر أو لإزالة العلامة.</small>}
      <Position {...{page,full,toggleScreen}} progress={<DailyReading {...{data,day,today}} compact/>} verse={word?Number(word.split(':')[0]):focus}/>
      {paper?<Pages key={single?page:page%2?page:page-1} {...{page,go,part,marks,patch,focus,caption,single,full,word,onWord}}/>:<div className={'spread'+(editing?' editing':'')}>{leaf(page)}</div>}
      <div className="read-counter">
        <button className="icon" aria-label="الصفحة السابقة" disabled={page<=(paper&&!single?2:1)} onClick={()=>go(paper&&!single?page-(page%2?2:3):page-1)}><ChevronRight/></button>
        <input aria-label="رقم الصفحة" type="number" min={1} max={604} value={draft} onChange={e=>input(e.target.value)} onBlur={()=>go(draft)} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}}/>
        <button className="icon" aria-label="الصفحة التالية" disabled={page>=(paper&&!single?603:604)} onClick={()=>go(paper&&!single?page+(page%2?2:1):page+1)}><ChevronLeft/></button>
        <button className="soft" aria-pressed={!!read} onClick={()=>{
          patch({portions:{...data.portions,[readId]:!read}})
        }}>{read&&<Check/>}{read?'تم الورد':'أتممت الورد'}</button>
      </div>
      <details><summary>المصادر وخطة القراءة</summary>
        <p>ختمة الأسبوع · {num(completed)} من ٢٤٠ ربعًا</p>
        <p>صفحات حفص وفق تخطيط QCF الأول، برسم مجمع الملك فهد وإحداثيات <a href="https://github.com/ahmedabdalharith/Quran-Mushaf-Data">Quran Mushaf Data</a>.</p><p>في وضع النص، النص العثماني من <a href="https://tanzil.net" target="_blank" rel="noreferrer">Tanzil Project</a> بخط أميري قرآن. التقسيم على ٦٠٤ صفحات، ويختلف التفاف السطور بحسب الشاشة. تبدأ الدورة من {anchor}. يتغير الورد المخطط مع اليوم ويظل الإنجاز يدويًا.</p>
        <pre dir="ltr">{quran.slice(quran.indexOf('# PLEASE'))}</pre>
      </details>
    </>}
  </div>
}
