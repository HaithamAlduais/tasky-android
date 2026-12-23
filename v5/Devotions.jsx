import {useRef,useState} from 'react';
import {ChevronRight,ChevronLeft,Search,RotateCcw,BookOpen,Check,Minus,Plus,ChevronDown,Heart} from 'lucide-react';
import guide from './day-guide.json';
import {num} from './model.mjs';
import {Strip} from './Strip.jsx';

const topics=[[0,'نظرة عامة'],[11,'الاستيقاظ'],[15,'الوضوء'],[21,'الأذان'],[26,'البيت والمسجد'],[33,'الصلاة'],[57,'بعد السلام'],[65,'الصباح والمساء'],[88,'أذكار اليوم'],[98,'المواقف'],[118,'النوم'],[132,'القيام'],[139,'الأدعية الجامعة'],[198,'السنن'],[250,'المصادر']];
const topic=r=>topics.findLast(([n])=>r.id>=n)[0];
const normalize=s=>s.normalize('NFD').replace(/[\p{M}ـ]/gu,'').replace(/ٱ/g,'ا').toLowerCase();
const findPage={1:0,2:15,3:29,4:33,5:57,6:66,7:80,8:88,9:103,10:118,11:132,12:140,13:156,14:169,15:186,16:198,17:215,18:229,19:250};

export function Passage({data,patch,counter,count,update,at,total,jump,heading,body,source,nextLabel,advanceLabel='التالي',onEnd,info,pin,compact=false,withCounter=true}){
 const ref=useRef(null),start=useRef();
 const font=data.readSize||24;
 const shown=count??data.dhikr?.[counter]??0;
 const record=update||((v)=>patch({dhikr:{...data.dhikr,[counter]:v}}));
 function move(n){
  if(n<0||n>=total)return;
  jump(n);
  const el=ref.current;
  const page=el.closest('article');
  if(page&&el.getBoundingClientRect().top<page.getBoundingClientRect().top+64)
   page.scrollBy({top:el.getBoundingClientRect().top-page.getBoundingClientRect().top-76});
 }
 return <section ref={ref} className={'passage71'+(compact?' inline71':'')} style={{'--reader':font+'px'}}>
  <div className="tools71">
   <span>{num(at+1)} من {num(total)}</span>
   <button type="button" aria-label="تصغير الخط" disabled={font<=18} onClick={()=>patch({readSize:font-2})}><Minus/></button>
   <b>ع</b>
   <button type="button" aria-label="تكبير الخط" disabled={font>=36} onClick={()=>patch({readSize:font+2})}><Plus/></button>
   {pin}
  </div>
  <progress max={total} value={at+1}/>
  <div className="read71" onTouchStart={e=>{start.current=e.touches[0]}} onTouchEnd={e=>{
    const t=e.changedTouches[0],x=start.current;if(!x||window.getSelection()?.toString())return;
    if(Math.abs(t.clientX-x.clientX)>62&&Math.abs(t.clientY-x.clientY)<36)move(at+Math.sign(t.clientX-x.clientX));
  }}>
   {heading&&<h3>{heading}</h3>}
   <div dir="rtl" key={counter} className="prose71">{body}</div>
  </div>
  {info&&<details key={'info'+counter}><summary>{info.startsWith('الفضل')?'الفضل كما ورد في الدليل':'من الدليل'}</summary><p>{info}</p><small>نقل من «يوم المسلم». لم تُراجع جميع الروايات مراجعة مستقلة.</small></details>}
  {source}
  <div className="readerNav71">
   <button type="button" aria-label="الذكر السابق" disabled={!at} onClick={()=>move(at-1)}><ChevronRight/></button>
   {withCounter&&<><button type="button" className="count71" aria-label="عدّاد الذكر" onClick={()=>record(shown+1)}><Plus/><b aria-live="polite">{num(shown)}</b></button>
   <button type="button" disabled={!shown} aria-label="تصفير" onClick={()=>record(0)}><RotateCcw/></button></>}
   <button type="button" className="forward71" disabled={at+1===total&&!onEnd} onClick={()=>at+1===total?onEnd?.():move(at+1)}>{at+1===total?(nextLabel||'النهاية'):advanceLabel}<ChevronLeft/></button>
  </div>
 </section>
}
function Entry({items,selected,pick,data,patch,day,context,compact,show,end}){
 const at=Math.max(0,items.findIndex(r=>r.id===selected)),r=items[at];
 if(!r)return null;
 const id='guide:'+day+':'+context+':'+r.id;
 const pins=data.guidePins||[];
 const saved=pins.includes(r.id);
 const allowed=r.id>=11&&r.id<198&&![65,139].includes(r.id);
 return <Passage {...{data,patch,at,compact}} total={items.length} jump={n=>pick(items[n].id)} counter={id} withCounter={allowed}
  heading={compact&&r.slot===15?'':r.label} body={r.body} info={r.info} onEnd={end} nextLabel="تم"
  pin={<button aria-label="حفظ في المفضلة" aria-pressed={saved} onClick={()=>patch({guidePins:saved?pins.filter(k=>k!==r.id):[...pins,r.id]})}><Heart fill={saved?'currentColor':'none'}/></button>}
  source={<div className="citation71">
   <button disabled={!compact} onClick={()=>show?.('guide',{page:r.p,selected:r.id,day,context})}><BookOpen/>يوم المسلم · ص {num(r.p)}</button>
   {r.verse&&<bdi>{r.verse}</bdi>}
  </div>}/>
}
export function Extract({index,show,day,data,patch,context}){
 const items=guide.filter(r=>r.slot===index);
 const [at,pick]=useState();
 return <Entry {...{items,selected:at,pick,data,patch,day,context,show}} compact/>;
}
export function Reference({initial=1,selected,data,patch,day,context='general',close}){
 const [id,select]=useState(selected??findPage[initial]??0);
 const [query,filter]=useState(''),[search,open]=useState(false),[pinned,favorites]=useState(false);
 const row=guide.find(r=>r.id===id)||guide[0];
 const group=topic(row);
 const rows=guide.filter(r=>topic(r)===group);
 const results=guide.filter(r=>(!pinned||data.guidePins?.includes(r.id))&&normalize(r.label+' '+r.body+' '+r.info).includes(normalize(query.trim())));
 const top=useRef(null);
 const move=n=>{select(n);open(false);favorites(false);filter('');top.current.closest('article').scrollTop=0};
 return <div className="guide71" ref={top}>
  <div className="bar71">
   {search?<input type="search" autoFocus aria-label="بحث في الدليل" placeholder="ابحث في نص الدليل" value={query} onChange={e=>filter(e.target.value)}/>:<Strip noSearch label="أبواب الدليل" options={topics} value={group} change={move}/>}
   <button aria-label="بحث في يوم المسلم" aria-pressed={search} onClick={()=>{open(!search);favorites(false);filter('')}}>{search?<ChevronRight/>:<Search/>}</button>
  </div>
  {!search&&rows.length>1&&<details className="idx71" key={group+':'+id}><summary>فهرس الباب</summary>
    {rows.map((v,i)=><button key={v.id} onClick={()=>move(v.id)} aria-current={id===v.id?'true':undefined}><small>{num(i+1)}</small><span>{v.label} · {v.body.slice(0,53)}{v.body.length>53?'…':''}</span></button>)}
  </details>}
  {search?<><div className="row"><small>{num(results.length)} نتيجة</small><button className="subtle" aria-pressed={pinned} onClick={()=>favorites(!pinned)}><Heart fill={pinned?'currentColor':'none'}/>المفضلة</button></div>
   <div className="results71">{results.map(r=><button key={r.id} className="line" onClick={()=>move(r.id)}><span><small>{r.label}</small>{r.body.slice(0,80)}{r.body.length>80?'…':''}</span><ChevronLeft/></button>)}</div></>:
   <Entry {...{items:rows,selected:id,pick:move,data,patch,day,context,end:close}}/>}
 </div>
}
