import {useState,useRef,useLayoutEffect} from 'react';
import {Pencil,Check,X,Plus,Search} from 'lucide-react';
import {num,dateLabel,shiftDate} from './model.mjs';

export function Strip({label,value,options,change,search=false,addLabel,noSearch=false}){
 const [query,find]=useState(''),[searching,toggle]=useState(false);
 const ref=useRef(null),mounted=useRef(false);
 const items=options.map(o=>Array.isArray(o)?o:[o,o]).filter(([id])=>!addLabel||id!=='new');
 const normalize=s=>String(s).normalize('NFD').replace(/[\p{M}ـ]/gu,'').toLowerCase().trim();
 const visible=query?items.filter(([id,title])=>normalize(title).includes(normalize(query))||(/^\d+$/.test(query)&&String(id)===query)):items;
 const searchable=!noSearch&&(search||items.length>6&&!!addLabel||items.length>10);
 const choose=id=>{change(id);find('');toggle(false)};
 const center=(bar,smooth)=>{
   const active=bar.querySelector('[aria-pressed=true]');
   if(!active||bar.scrollWidth<=bar.clientWidth)return;
   const a=active.getBoundingClientRect(),b=bar.getBoundingClientRect();
   const dx=a.left+a.width/2-b.left-b.width/2;
   if(Math.abs(dx)>1)bar.scrollBy({left:dx,behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
 };
 const contents=JSON.stringify(visible);
 useLayoutEffect(()=>{
   const bar=ref.current;
   const edges=()=>{
     const distance=bar.scrollWidth-bar.clientWidth;
     const offset=Math.abs(bar.scrollLeft);
     bar.dataset.left=String(distance-offset>2);
     bar.dataset.right=String(offset>2);
   };
   const resize=()=>{center(bar,false);edges()};
   center(bar,mounted.current);edges();mounted.current=true;
   const obs=new ResizeObserver(resize);
   obs.observe(bar);
   if(bar.firstElementChild)obs.observe(bar.firstElementChild);
   bar.addEventListener('scroll',edges,{passive:true});
   return ()=>{obs.disconnect();bar.removeEventListener('scroll',edges)};
 },[contents,searching]);
 useLayoutEffect(()=>{center(ref.current,true)},[value]);
 return <div className="strip-wrap">
   <div className="strip-rail">
    {searchable&&<button type="button" aria-label={searching?'إغلاق البحث':'بحث '+(label||'')} className="rail-tool" aria-expanded={searching} onClick={()=>{toggle(!searching);find('')}}>{searching?<X/>:<Search/>}</button>}
    {searching&&<input type="search" autoFocus aria-label={'بحث '+(label||'')} placeholder={'بحث '+(label||'')} value={query} onChange={e=>find(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(visible.length===1)choose(visible[0][0])}if(e.key==='Escape'){e.preventDefault();find('');toggle(false)}}}/>}
    <div ref={ref} className="seg strip scrolling" role="group" aria-label={label} hidden={searching}>
      {!searching&&visible.map(([id,title])=><button type="button" aria-pressed={String(id)===String(value)} key={id} title={String(title)} onClick={()=>{choose(id);if(String(id)===String(value))center(ref.current,true)}}><span>{title}</span></button>)}
    </div>
    {addLabel&&<button type="button" className="rail-tool rail-add" aria-label={addLabel} title={addLabel} aria-pressed={value==='new'} onClick={()=>choose(value==='new'?'':'new')}><Plus/></button>}
   </div>
   {searching&&<div className="strip-results">{visible.map(([id,title])=><button type="button" key={id} onClick={()=>choose(id)}>{title}</button>)}{!visible.length&&<small>لا توجد نتائج</small>}</div>}
 </div>
}

export function MinuteStrip({label,value,change,max=1440,presets=[15,30,45,60,90],optional=false}){
 const [custom,edit]=useState(null);
 const options=presets.filter(n=>n<=max);
 if(value&&value<=max&&!options.includes(value))options.push(value);
 if(!options.length)options.push(max);
 const entries=options.sort((a,b)=>a-b).map(n=>[n,num(n)]);
 if(optional)entries.unshift([0,'تلقائي']);
 function apply(){
   if(Number.isInteger(+custom)&&+custom>=1&&+custom<=max){change(+custom);edit(null)}
 }
 return <div className="unit-strip">
  <div><span>{label}</span>{custom===null&&<button type="button" className="edit-time" aria-label={'تخصيص '+label} onClick={()=>edit(String(value||''))}><Pencil/>تخصيص</button>}</div>
  {custom===null?<Strip label={label} value={value||0} options={entries} change={change}/>:
    <div className="seg custom-time">
     <button type="button" aria-label="إلغاء التخصيص" onClick={()=>edit(null)}><X/></button>
     <input autoFocus aria-label={label} inputMode="numeric" type="number" min="1" max={max} value={custom} onFocus={e=>e.target.select()} onChange={e=>edit(e.target.value)}
       onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply()}}}/>
     <button type="button" aria-label="اعتماد المدة" aria-pressed="true" disabled={!Number.isInteger(+custom)||+custom<1||+custom>max} onClick={apply}><Check/></button>
    </div>}
 </div>
}
export function DateStrip({label,today,value,change,optional=true}){
 const ref=useRef(null),tomorrow=shiftDate(today,1);
 const custom=value&&value!==today&&value!==tomorrow;
 return <div className="field"><span>{label}</span><div className="seg strip" role="group" aria-label={label}>
 {optional&&<button type="button" aria-pressed={!value} onClick={()=>change('')}>بلا موعد</button>}
 <button type="button" aria-pressed={value===today} onClick={()=>change(today)}>اليوم</button>
 <button type="button" aria-pressed={value===tomorrow} onClick={()=>change(tomorrow)}>غدًا</button>
 <label className={'pick-date'+(custom?' selected':'')}>{custom?dateLabel(value,true):'تاريخ آخر'}<input ref={ref} type="date" aria-label={label+' · تاريخ آخر'} value={value||''} onClick={()=>{try{ref.current.showPicker?.()}catch{}}} onChange={e=>{if(optional||e.target.value)change(e.target.value)}}/></label>
 </div></div>
}
