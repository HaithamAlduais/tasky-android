import {useState,useEffect,useRef} from 'react';
import {DotReview} from './DotReview.jsx';
import {Cloud,ChevronLeft,RefreshCw,Copy} from 'lucide-react';
import {cloudOrigin,shared,restoreShared,meaningful} from './cloud-contract.mjs';
import {taskRecordVersion} from '../src/task-actions.mjs';
import {native} from './native.mjs';
const key='tasky8-device',backupKey='tasky8-before-merge';
const stamp=d=>taskRecordVersion(JSON.parse(JSON.stringify(shared(d))));
const read=()=>JSON.parse(localStorage.getItem(key)||'null');
const store=value=>localStorage.setItem(key,JSON.stringify(value));
const activation=!native&&location.hash.startsWith('#activate=')?location.hash.slice(10):'';
if(activation)history.replaceState(null,'',location.pathname);
async function send(op,value={},token){
 const response=await fetch(cloudOrigin+'/api/tasky',{method:'POST',cache:'no-store',credentials:'omit',
  headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  body:JSON.stringify({op,...value}),signal:AbortSignal.timeout(25000)});
 const r=await response.json();
 if(!response.ok)throw Object.assign(Error(r.error),{code:response.status});
 return r;
}
const friendly=e=>e.code===401?'الرمز غير صالح أو انتهت صلاحية الربط':e.code===409?'تغيّرت النسخة أو استُخدم الرمز. أعد المزامنة':e.code===413?'تجاوزت الأجندة سعة المزامنة':e.code===400?'تعذّر التحقق من البيانات':'تعذّرت المزامنة. بقيت التغييرات على الجهاز.';
export function useCloud(data,persist,sheet,show){
 const [device,setDevice]=useState(read),[message,say]=useState(''),[busy,setBusy]=useState(false);
 const [remote,conflict]=useState(null),[pending,proposal]=useState(null),[meta,info]=useState({});
 const [code,issue]=useState(null),[last,mark]=useState(null);
 const ref=useRef({}),lock=useRef(false);
 ref.current={data,persist,sheet,remote,device};
 const bind=(token,version,hash)=>{
  const value={token,version,hash};store(value);setDevice(value);
 };
 async function run(op,input){
  if(lock.current)return 'جارٍ إجراء المزامنة';
  lock.current=true;setBusy(true);
  const {data:d,device:dev}=ref.current;
  const token=dev?.token;
  const accept=r=>{info({devices:r.devices,dot:r.dot,reviewAvailable:!!r.reviewAvailable,categoryCatalog:!!r.categoryCatalog,archivedCategories:r.archivedCategories||{}});proposal(r.pending||null);mark(new Date());say('')};
  try{
   if(op==='disconnect'){
    localStorage.removeItem(key);setDevice(null);issue(null);conflict(null);proposal(null);say('انفصل هذا الجهاز. تبقى النسخة المحلية.');return;
   }
   if(op==='activate'||op==='join'){
    if(d.activeSession){say('أنهِ جلسة التركيز أولًا');return}
    const r=await send(op,{code:input,...(op==='activate'?{data:shared(d)}:{})});
    const local=ref.current.data;
    if(op==='activate'||!meaningful(r.data)&&meaningful(local)){
     bind(r.token,r.version,stamp(r.data));accept(r);return;
    }
    if(meaningful(local)&&stamp(local)!==stamp(r.data)){
     bind(r.token,r.version,'unresolved');conflict(r);return;
    }
    const next=restoreShared(local,r.data);
    ref.current.persist(next);bind(r.token,r.version,stamp(next));accept(r);return;
   }
   if(!token)return;
   if(op==='download'){
    if(d.activeSession)return 'أنهِ جلسة التركيز أولًا';
    const r=await send('pull',{version:0},token);
    const live=ref.current;
    if(!r.data||!Array.isArray(r.data.tasks)||!Array.isArray(r.data.goals)||!Number.isInteger(r.version)||r.version<dev.version)throw Error('invalid snapshot');
    if(live.device?.token!==token||live.data.activeSession||live.sheet&&!['prefs','cloud'].includes(live.sheet.type))return 'أعد المزامنة بعد إغلاق النافذة';
    const current=stamp(live.data),incoming=stamp(r.data);
    if(current!==incoming&&current!==dev.hash){
     conflict(r);return 'توجد تغييرات محلية · اختر النسخة التي تريد الاحتفاظ بها';
    }
    if(current!==incoming){
     localStorage.setItem(backupKey,JSON.stringify(shared(live.data)));
     live.persist(restoreShared(live.data,r.data));
    }
    bind(token,r.version,stamp(restoreShared(live.data,r.data)));conflict(null);accept(r);
    return current===incoming?'أنت على أحدث نسخة':'تم تحديث الأجندة من الويب';
   }
   if(op==='revoke'||op==='pair'||op==='dot'||op==='reject'){
    const r=await send(op,op==='reject'?{id:pending.id}:{},token);
    if(r.code)issue({kind:op,code:r.code});
    else{issue(null);accept(r)}
    return;
   }
   if(op==='local'||op==='cloud'){
    const r=ref.current.remote;
    if(!r||d.activeSession)return;
    localStorage.setItem(backupKey,JSON.stringify(op==='local'?r.data:shared(d)));
    if(op==='cloud'){
     const next=restoreShared(d,r.data);
     ref.current.persist(next);bind(token,r.version,stamp(next));accept(r);
    }else{
     const result=await send('push',{version:r.version,data:shared(d)},token);
     bind(token,result.version,stamp(d));accept(result);
    }
    conflict(null);return;
   }
   if(ref.current.remote||d.activeSession||document.hidden)return;
   const dirty=stamp(d)!==dev.hash;
   if(dirty&&dev.hash!=='unresolved'){
    const r=await send('push',{version:dev.version,data:shared(d)},token);
    bind(token,r.version,stamp(d));accept(r);
   }else{
    const r=await send('pull',{version:dev.hash==='unresolved'?0:dev.version},token);
    if(r.data){
     const live=ref.current;
     if(live.data.activeSession||live.sheet&&!['prefs','cloud'].includes(live.sheet.type))return;
     if(stamp(live.data)!==dev.hash&&stamp(live.data)!==stamp(r.data)){conflict(r);return}
     const next=restoreShared(live.data,r.data);
     live.persist(next);bind(token,r.version,stamp(next));
    }
    accept(r);
   }
  }catch(e){
   if(e.code===409&&token){
    try{
     const r=await send('pull',{version:0},token);
     if(stamp(r.data)===stamp(ref.current.data)){bind(token,r.version,stamp(r.data));conflict(null);accept(r)}
     else conflict(r);
    }catch{say(friendly(e))}
   }else say(friendly(e));
  }finally{lock.current=false;setBusy(false)}
 }
 const execute=useRef();execute.current=run;
 useEffect(()=>{if(activation&&!device)show('cloud')},[]);
 useEffect(()=>{
  if(!device)return;
  const refresh=()=>execute.current('sync');
  const timer=setInterval(refresh,30000);
  window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{clearInterval(timer);window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh)};
 },[device?.token]);
 useEffect(()=>{
  if(!device||remote)return;
  const id=setTimeout(()=>execute.current('sync'),850);
  return()=>clearTimeout(id);
 },[data,device?.token,remote,device?.hash]);
 return {device,remote,pending,code,issue,meta,run,busy,message,last};
}
export function CloudSettings({cloud,data,show}){
 const {device,remote,pending,code,issue,meta,run,busy,message,last}=cloud;
 const [value,write]=useState(activation),[confirm,ask]=useState(''),[copied,copy]=useState('');
 const act=(op,label)=>confirm===op?<div className="pair"><button disabled={busy} className="primary" onClick={()=>{ask('');run(op)}}>تأكيد · {label}</button><button onClick={()=>ask('')}>إلغاء</button></div>:<button className="soft" disabled={busy} onClick={()=>ask(op)}>{label}</button>;
 return <div className="stack cloud8">
 <div className="row"><b><Cloud/> {device?'تاسكي الخاص':'ربط هذا الجهاز'}</b>
 {device&&<button disabled={busy||!!remote} className="icon" aria-label="مزامنة الآن" onClick={()=>run('sync')}><RefreshCw/></button>}</div>
 {!device?<><p>يمكنك استخدام تاسكي دون حساب. أدخل رمز التفعيل الخاص للجهاز الأول أو رمز الربط من جهازك الآخر.</p>
 <small>المزامنة تنقل الأجندة والمدينة والذاكرة والمال والعلاقات والصحة والأوراد إلى مساحة خاصة. تبقى الصلاحيات والمؤقّت وإعدادات الهاتف محلية.</small>
 <input aria-label="رمز الربط" type="password" autoComplete="off" dir="ltr" placeholder="رمز الربط" value={value} onChange={e=>write(e.target.value.trim())}/>
 <button className="primary" disabled={busy||!value} onClick={()=>run(value.split('.')[1]?.length===32?'activate':'join',value)}>ربط ومزامنة</button></>:
 <>
 <small>{data.activeSession?'تُستأنف المزامنة عند إنهاء التركيز':busy?'جارٍ الاتصال…':last?'آخر اتصال '+last.toLocaleTimeString('ar-EG')+' · نسخة '+device.version:'بانتظار الاتصال'}</small>
 {meta.reviewAvailable&&<DotReview key={device.version} version={device.version} blocked={busy||!!remote||!!data.activeSession||stamp(data)!==device.hash} request={(op,args)=>send(op,args,device.token)}/>}
 {remote?<><b>تغييرات على جهازين</b><p>توقفت الكتابة لمنع فقدان التقدم. اختيار نسخة يستبدل الأخرى بالكامل ويحفظ نسخة احتياطية محليًا.</p>
 <small>المحلي · {data.tasks.length} مهمة، {data.tasks.filter(t=>t.completed).length} مكتملة</small>
 <small>السحابي · {remote.data.tasks.length} مهمة، {remote.data.tasks.filter(t=>t.completed).length} مكتملة</small>
 {act('cloud','اعتماد السحابة')}{act('local','اعتماد هذا الجهاز')}</>:<>
 <button className="line" disabled={busy} onClick={()=>run('pair')}>ربط جهاز آخر<ChevronLeft/></button>
 <button className="line" disabled={busy} onClick={()=>run('dot')}>ربط Dot {meta.dot?'· متصل':''}<ChevronLeft/></button>
 {code&&<div className="stack"><small>{code.kind==='dot'?'أدخل الرمز في نافذة تفويض ChatGPT فقط.':'أدخل الرمز على جهازك الآخر.'} صالح مرة واحدة لعشر دقائق. لا ترسله في المحادثة.</small>
 <code dir="ltr">{code.code}</code>
 <button className="soft" onClick={async()=>{try{if(native){if(!native.copyTaskyText(code.code))throw Error()}else await navigator.clipboard.writeText(code.code);copy(code.code)}catch{copy('')}}}><Copy/>{copied===code.code?'تم النسخ':'نسخ الرمز'}</button>
 <button onClick={()=>issue(null)}>إخفاء</button></div>}
 {pending&&<><button className="primary" onClick={()=>show('transfer',{mode:'in',batch:pending.raw})}>مراجعة مقترح Dot</button>{act('reject','رفض المقترح')}</>}
 {act('revoke','إلغاء ربط الأجهزة الأخرى وDot')}
 </>}
 {act('disconnect','فصل هذا الجهاز')}</>}
 {message&&<small role="status">{message}</small>}
 </div>
}
