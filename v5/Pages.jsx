import {useRef,useState} from 'react';
import {ZoomIn,ZoomOut} from 'lucide-react';
import boxes from './word-boxes.json';
import {num} from './model.mjs';

function Paper({p,part,marks,highlight,choose,focus}){
 const raw=document.getElementById('paper-'+p);
 const all=boxes[p];
 const words=all;
 function hit(e){
  const rect=e.currentTarget.getBoundingClientRect();
  const x=(e.clientX-rect.left)*900/rect.width,y=(e.clientY-rect.top)*1437/rect.height;
  let best=Infinity,found;
  for(const [i,n,a,b,w,h] of words){
    const dx=Math.max(a-x,x-a-w,0),dy=Math.max(b-y,y-b-h,0);
    const score=dx*dx+dy*dy+0.0001*((x-a-w/2)**2+(y-b-h/2)**2);
    if(score<best){best=score;found=[i,n]}
  }
  if(found && best<100)choose(...found);
 }
 return <div className="folio">
   <img alt={'صفحة '+num(p)} draggable="false" src={raw?'data:image/webp;base64,'+raw.textContent:'./mushaf/'+p+'.webp'}/>
   <svg viewBox="0 0 900 1437" onClick={hit} className="wordmap">
     {words.map(([i,n,x,y,w,h])=>{
       const key=i+':'+n;
       return <rect key={key} id={n===1?'verse-'+i:undefined} x={x} y={y} width={w} height={h} rx="6"
         fill={marks[key]||marks[i]?'#ee454657':highlight===key||i===focus?'#e8b44155':i===part.first||i===part.last?'#10b98130':'transparent'}/>
     })}
   </svg>

 </div>
}
export default function Pages({page,go,part,marks,patch,focus,caption,single,full,word:key,onWord}){
 const [zoom,setZoom]=useState(1),start=useRef(null);
 const right=page%2?page:page-1;

 const frame=useRef(null);
 const magnify=level=>{
   const el=frame.current;
   const x=(el.clientWidth/2-el.scrollLeft)/el.scrollWidth;
   const y=(el.clientHeight/2+el.scrollTop)/el.scrollHeight;
   setZoom(level);
   requestAnimationFrame(()=>{el.scrollLeft=el.clientWidth/2-x*el.scrollWidth;el.scrollTop=y*el.scrollHeight-el.clientHeight/2})
 };
 const change=n=>go(n);
 const [i,n]=key?.split(':').map(Number)||[];
 const choose=(v,w)=>onWord(v,w);
 const props={marks,part,choose,highlight:key,focus};
 return <>
  <div ref={frame} className={single?"folio-frame single":"folio-frame"} key={single?page:right}
    onTouchStart={e=>{start.current=e.touches.length===1?e.touches[0]:null}}
    onTouchMove={e=>{if(e.touches.length>1)start.current=null}}
    onTouchEnd={e=>{
       if(!start.current||zoom!==1||window.visualViewport?.scale>1)return;
       const t=e.changedTouches[0],dx=t.clientX-start.current.clientX;
       if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(t.clientY-start.current.clientY)*1.5)change(single?page+Math.sign(dx):right+2*Math.sign(dx));
    }}>
    <div className={zoom===1?"folio-spread":"folio-spread enlarged"} style={{width:(zoom*100)+'%'}}>{single?<Paper p={page} {...props}/>: [right,right+1].map(n=><Paper key={n} p={n} {...props}/>)}</div>
  </div>
  <div className="row folio-tools">
   <button className="icon" aria-label="تكبير" disabled={zoom>=4} onClick={()=>magnify(zoom+1)}><ZoomIn/></button>
   <button className="icon" aria-label="تصغير" disabled={zoom===1} onClick={()=>magnify(zoom-1)}><ZoomOut/></button>
   {zoom>1&&<button className="fit72" onClick={()=>magnify(1)}>احتواء</button>}
   {key?<button className="soft" onClick={()=>patch({quranMistakes:{...marks,[key]:!marks[key]}})}>{marks[key]?'إزالة الخطأ':'تسجيل خطأ'} · كلمة {num(n)}</button>:!full&&<small>المس كلمة لتحديد موضعك</small>}
  </div>
 </>
}
