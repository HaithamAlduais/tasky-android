import {useEffect,useRef,useState} from 'react';
import {assistantState} from './assistant-sync.mjs';
import {previewPlan} from './exchange.mjs';

export function LocalPlanning({data,busy,review}){
 const [token,set]=useState(()=>location.hostname==='127.0.0.1'&&location.hash.startsWith('#pair=')?location.hash.slice(6):'');
 const [enabled,enable]=useState(false),[memory,allow]=useState(false),[lost,disconnect]=useState(false);
 const state=useRef();
 state.current={data,busy,review,memory};
 useEffect(()=>{
  if(token)history.replaceState(null,'',location.pathname);
 },[token]);
 useEffect(()=>{
  if(!enabled||!token)return;
  let stopped=false,timer,reply={};
  const poll=async()=>{
   try{
    const response=await fetch('/exchange',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(reply)});
    if(stopped)return;
    if(!response.ok)throw Error();
    const {id,op,input}=await response.json();
    if(stopped)return;
    disconnect(false);
    const live=state.current;
    if(id&&reply.id!==id){
     try{
      if(op==='tasky_state')reply={id,result:assistantState(live.data,{memory:live.memory})};
      else if(op==='tasky_propose'){
       if(live.busy)throw Error('أغلق النافذة المفتوحة أولًا');
       if(JSON.parse(input)?.format!=='tasky/actions-1')throw Error('استخدم tasky/actions-1');
       const proposal=previewPlan(live.data,input);
       live.review(input);
       reply={id,result:{saved:false,reviewRequired:true,rows:proposal.rows,warnings:proposal.warnings,notices:proposal.notices}};
      }
     }catch(e){reply={id,result:{error:e.message}}}
    }else reply={};
   }catch{if(!stopped)disconnect(true)}
   if(!stopped)timer=setTimeout(poll,reply.id?20:700);
  };
  poll();return()=>{stopped=true;clearTimeout(timer)};
 },[enabled,token]);
 if(!token)return null;
 return <div className="local-planning">
  <b>{enabled?lost?'انقطع الاتصال':'مساعد محلي متصل':'اتصال مساعد محلي'}</b>
  {!enabled&&<><small>مشاركة مهام هذا المتصفح والسماح بعرض مقترحات للمراجعة. لا وصول للهاتف أو المال أو الملاحظات.</small>
  <label><input type="checkbox" checked={memory} onChange={e=>allow(e.target.checked)}/> مشاركة الذاكرة</label>
  <button className="soft" onClick={()=>enable(true)}>السماح لهذه الجلسة</button></>}
  <button className="subtle" onClick={()=>{enable(false);set('')}}>{enabled?'قطع الاتصال':'رفض'}</button>
 </div>
}
