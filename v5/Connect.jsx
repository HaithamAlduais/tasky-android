import {useState,useRef,useEffect} from 'react';
import {createAgendaSync,readSyncPairing,forgetSyncPairing,pairDevice,registerSyncOrigin} from '../src/agenda-sync.mjs';
import {agendaOf,receiveAgenda} from './connection.mjs';
import {Link2,Check,RefreshCw,Shield,WifiOff} from 'lucide-react';

export function useLink(data,store){
 const ref=useRef(data);ref.current=data;
 const [status,change]=useState({state:'unpaired',conflicts:[]});
 const [engine]=useState(()=>createAgendaSync({getProfile:()=>agendaOf(ref.current),
  applyProfile:fn=>{
    const before=agendaOf(ref.current),next=fn(before);
    if(before===next)return;
    const merged=receiveAgenda(ref.current,next);
    ref.current=merged;store(merged);
  },onChange:change}));
 const enabled=data.onboarded&&!data.demo;
 useEffect(()=>{
  if(!enabled)return;
  const run=()=>{if(!document.hidden&&readSyncPairing())engine.sync({force:false})};
  engine.reload();run();
  const id=setInterval(run,15000);
  window.addEventListener('online',run);window.addEventListener('baytna-resume',run);document.addEventListener('visibilitychange',run);
  return()=>{clearInterval(id);window.removeEventListener('online',run);window.removeEventListener('baytna-resume',run);document.removeEventListener('visibilitychange',run)}
 },[enabled]);
 useEffect(()=>{
  if(enabled&&readSyncPairing()){const id=setTimeout(()=>engine.sync(),1200);return()=>clearTimeout(id)}
 },[data,enabled]);
 return {status,engine};
}
export default function Connect({link:{status,engine},data}){
 const pair=readSyncPairing();
 const [address,url]=useState(globalThis.TASKY_PAIR_HOST||''),[pin,code]=useState(''),[note,message]=useState(''),[busy,set]=useState(false);
 const ready=status.state==='idle'&&!!status.lastSyncAt;
 const waiting=busy||status.state==='syncing';
 const I=ready?Check:status.state==='offline'?WifiOff:Link2;
 async function test(){
   set(true);message('');
   try{
    if(!registerSyncOrigin(address))throw Error('تحقّق من عنوان Tailscale الآمن.');
    const res=await fetch(new URL('/v1/health',address),{signal:AbortSignal.timeout(8000)});
    if(!res.ok||(await res.json()).service!=='tasky-sync')throw Error();
    message('خادم تاسكي يستجيب. أكمل الاقتران بالرمز.');
   }catch{message('لم نصل إلى خادم تاسكي. تحقّق من عنوان الحاسوب واتصال Tailscale.')}
   finally{set(false)}
 }
 async function connect(e){
   e.preventDefault();if(waiting||data.demo)return;
   set(true);message('');
   try{await pairDevice(address,pin);code('');engine.reload();await engine.sync()}
   catch(error){message(error.message)}
   finally{set(false)}
 }
 return <div className="stack connect5">
  <div className="link-state"><I/><div><b>{waiting?'جارٍ الاتصال…':!pair?'اربط أجندتك بالحاسوب':ready?'الأجندة متزامنة':'بانتظار المزامنة'}</b>
   <small>{ready?'آخر تحديث '+new Date(status.lastSyncAt).toLocaleString('ar-SA')+' · v'+status.version:status.message||'الهاتف يزامن المهام، والوكيل يتصل بخادم MCP على الحاسوب.'}</small></div></div>
  {pair?<><small dir="ltr">{pair.endpoint}</small>
    <button className="primary" disabled={waiting} onClick={()=>engine.sync()}><RefreshCw/> مزامنة الآن</button>
    {status.conflicts?.map((c,i)=><div className="stack" key={i}><b>تعارض · {c.title||c.path?.join(' / ')}</b>
      {c.kind==='value'&&<button className="soft" onClick={()=>engine.useMine(i)}>اعتماد نسختي</button>}
      <button className="quiet" onClick={()=>engine.dismissConflict(i)}>تمت المراجعة</button></div>)}
    <button className="quiet" disabled={waiting} onClick={()=>{forgetSyncPairing();engine.reload();message('أُلغي الربط على هذا الهاتف.')}}>فصل الهاتف</button>
  </>:<form className="stack" onSubmit={connect}>
   <label className="field">عنوان خادم تاسكي<input required dir="ltr" type="url" value={address} placeholder="https://…ts.net:8444" onChange={e=>{url(e.target.value.trim());message('')}}/></label>
   <button className="soft" type="button" disabled={waiting||!address} onClick={test}>اختبار الاتصال</button>
   <label className="field">رمز الاقتران<input required dir="ltr" autoComplete="one-time-code" value={pin} placeholder="XXXXX-XXXXX" onChange={e=>code(e.target.value.trim())}/></label>
   <small><Shield/> تشمل المزامنة المهام والأهداف ومواعيدها وموقع الصلاة ورسائل الوكيل. تبقى سجلات المال والمحاسبة الخاصة على الهاتف.</small>
   {data.demo&&<small>اخرج من بيانات التجربة قبل ربط أجندتك.</small>}
   <button className="primary" disabled={waiting||data.demo||!pin||!address}>ربط الأجندة</button>
  </form>}
  {note&&<p role="status">{note}</p>}
  <details><summary>كيف يعمل الربط؟</summary><p>شغّل Tailscale على الجهازين. افتح أداة اقتران تاسكي على الحاسوب لعرض رمز صالح ١٥ دقيقة. يقرأ الوكيل المتصل عبر MCP آخر نسخة متزامنة. تتم المزامنة عند فتح تاسكي وأثناء استخدامه.</p></details>
  {data.inbox?.slice(-5).reverse().map(m=><div className="paper" key={m.id}><b>{m.title}</b><p>{m.body}</p></div>)}
 </div>
}
