import {canStart,waitingFor} from './work-rules.mjs';
import {nextPrayer,capSession} from './clock-ledger.mjs';
import {timedTask} from './freedom.mjs';
import {useState,useEffect} from 'react';
import {startFocusSession,addFocusTimers,focusSessionView,pauseFocusSession,resumeFocusSession,extendFocusTimer} from '../src/focus-session.mjs';
import {saveTimer} from './learning.mjs';
import {num,mins} from './model.mjs';
import {Play,Pause,Check,Shield,Clock3,Plus,ChevronLeft,ArrowRight,Timer,Square,Search} from 'lucide-react';
const bridge=globalThis.BaytnaAndroid;
function access(){
 try{return {status:bridge?.focusBlockingStatus?.(),apps:JSON.parse(bridge?.focusBlockingApps?.()||'[]')}}catch{return {apps:[]}}
}
export function useBlock(session,blocked){
 useEffect(()=>{
  const sync=()=>{
   if(!bridge?.setFocusBlockingSession)return;
   const {apps,status}=access(),v=focusSessionView(session);
   const eligible=apps.filter(a=>blocked?.includes(a.id));
   const payload=status==='enabled'&&eligible.length&&v?.until>Date.now()?{until:Math.min(v.until,session.stopAt??Infinity),cycle:v.nativeCycle,packages:apps.filter(a=>!blocked.includes(a.id)).map(a=>a.id)}:null;
   bridge.setFocusBlockingSession(JSON.stringify(payload));
  };
  sync();window.addEventListener('baytna-resume',sync);return()=>window.removeEventListener('baytna-resume',sync)
 },[session,blocked])
}
const time=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(v=>String(v).padStart(2,'0')).join(':');
export function Focus({data,today,plan,patch,close,initial}){
 const [sel,set]=useState(initial?[initial]:[]),[now,tick]=useState(Date.now),[permissions,refresh]=useState(access);
 const [query,search]=useState('');
 const session=capSession(data,now),view=focusSessionView(session,now);
 const [adding,attach]=useState(false);
 const locked=nextPrayer(data,now)===now;
 useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),1000);const resume=()=>refresh(access());window.addEventListener('baytna-resume',resume);return()=>{clearInterval(timer);window.removeEventListener('baytna-resume',resume)}},[]);
 const activeSession=s=>{tick(Date.now());patch({activeSession:s})};
 const [hh,mm]=new Intl.DateTimeFormat('en-GB',{timeZone:data.city.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(now).split(':').map(Number);
 const list=data.tasks.flatMap(t=>{
  if(!canStart(t,today,hh*60+mm))return [];
  if(view?.timers.some(timer=>timer.taskId===t.id))return [];
  if(t.completed||t.earliest>today||t.relationship||(t.repeat&&(t.skippedOccurrences?.includes(today)||t.due&&t.due<today||!t.repeat.days?.includes(new Date(today).getUTCDay())||t.repeat.from>today||t.repeat.until<today)))return [];
  if(waitingFor(data,t,today,plan))return [];
  const row=t.repeat?t.occurrenceProgress?.[today]:t;
  t=timedTask(t,plan,today);
  const done=row?.doneMinutes||0;
  const booking=plan.tasks[t.id]?.bookings.find(b=>b.day===today&&(!t.repeat||b.occurrenceDay===today));
  const minutes=t.contiguous?t.minutes-done:Math.min(t.minutes-done,booking?.minutes||Infinity);
  return row?.completedDay||done>=t.minutes?[]:[{title:t.title,taskId:t.id,minutes,done,occurrenceDay:t.repeat?today:undefined}];
 });
 const picked=list.filter(t=>sel.includes(t.taskId));
 const area=session?.area||(picked.length===1?data.tasks.find(t=>t.id===picked[0].taskId)?.area:null);
 const blocked=data.areaBlocks?.[area]||data.blocked||[];
 const saveBlocked=list=>patch(area?{areaBlocks:{...data.areaBlocks,[area]:list}}:{blocked:list});
 const [apps,openApps]=useState(false);
 const [taskSearch,filterTasks]=useState('');
 const [selectedTimer,selectTimer]=useState(0);
 const recent=Object.values(data.tasks).flatMap(t=>Object.values(t.focusEvidence||{})).filter(s=>s.complete&&s.day===today).sort((a,b)=>b.startedAt-a.startedAt).slice(0,2);
 const [early,mark]=useState({});
 const [confirm,finish]=useState(false);
 const settings=<button className="block-link" onClick={()=>openApps(true)}>
  <Shield/><span>حجب التطبيقات{area?' · '+area:''}</span><small>{blocked.length?num(blocked.length)+' محدد':'اختيار'}</small><ChevronLeft/>
 </button>;
 if(apps)return <div className="stack focus-pane">
  <button className="block-link" onClick={()=>openApps(false)}><ArrowRight/> العودة للتركيز <small>{num(blocked.length)} محدد</small></button>
  {!permissions.status?<p>يتوفر الحجب داخل تطبيق أندرويد بعد منح الصلاحية.</p>:<>
    {permissions.status!=='enabled'&&<button className="soft" onClick={()=>bridge.openFocusBlockingSettings()}>تفعيل صلاحية التركيز</button>}
    <label className="lens"><Search/><input placeholder="ابحث عن تطبيق" value={query} onChange={e=>search(e.target.value)}/></label>
    <div>{permissions.apps.filter(a=>a.title.toLowerCase().includes(query.toLowerCase())).map(a=><label className="focus-choice" key={a.id}>
      <span dir="auto">{a.title}</span>
      <input className="toggle5" type="checkbox" checked={blocked.includes(a.id)} onChange={e=>saveBlocked(e.target.checked?[...blocked,a.id]:blocked.filter(id=>id!==a.id))}/>
    </label>)}</div>
  </>}
 </div>;
 if(!view||adding)return <div className="focus-pane">
  {adding&&<button className="subtle" onClick={()=>attach(false)}><ArrowRight/>عودة للجلسة</button>}
  {locked&&<p className="hint">وقت الصلاة والقيام محمي. ابدأ بعد انتهاء الفترة.</p>}
  {recent.length===2&&recent.every(s=>s.actual>s.planned*1.2)&&<small>استغرقت آخر مهمتين وقتًا أطول من المتوقع. خذ استراحة قصيرة قبل البدء.</small>}
  {!adding&&<div className="focus-options"><label className="block-link"><Timer/><span>بومودورو</span><small>٢٥ د / ٥ د</small><input className="toggle5" type="checkbox" checked={!!data.cycle} onChange={e=>patch({cycle:e.target.checked})}/></label>
   {settings}</div>}
   <div className="row section-cap"><b>اختر مهام الجلسة</b><small>{picked.length?num(picked.length)+' من '+num(list.length):'يمكن اختيار أكثر من مهمة'}</small></div>
   {list.length>5&&<label className="lens"><Search/><input type="search" aria-label="البحث في مهام التركيز" placeholder="ابحث في المهام" value={taskSearch} onChange={e=>filterTasks(e.target.value)}/></label>}
   <div className="choices71">{list.filter(t=>list.length<=5||t.title.toLowerCase().includes(taskSearch.toLowerCase())).map(t=><button key={t.taskId} className="focus-choice" aria-pressed={sel.includes(t.taskId)} onClick={()=>set(sel.includes(t.taskId)?sel.filter(id=>id!==t.taskId):[...sel,t.taskId])}>
     <i>{sel.includes(t.taskId)&&<Check/>}</i><span>{t.title}</span><small>{mins(t.minutes)}</small></button>)}
   {!list.length&&<div className="empty"><Clock3/><p>لا توجد مهمة جاهزة الآن</p></div>}</div>
   {picked.length>1||adding?<small>لكل مهمة مؤقّتها. يُحسب الوقت المشترك مرة واحدة ويُوزّع بين الفئات.</small>:null}
   <div className="session-bottom"><button className="primary" disabled={locked||!picked.length} onClick={()=>{
     if(adding){
       const joined=addFocusTimers(session,picked);
       activeSession({...joined,area:null});selectTimer(session.timers.length);attach(false);set([]);
     }else activeSession({...startFocusSession(picked,{cycle:data.cycle}),area});
   }}><Play fill="currentColor"/>{adding?'ضم للجلسة':'بدء التركيز'} {picked.length>0&&' · '+mins(Math.max(...picked.map(t=>t.minutes)))}</button></div>
 </div>
 function end(save){
   const tasks=data.tasks.map(t=>{
    const timer=view.timers.find(a=>a.taskId===t.id);
    if(!timer||!timer.elapsedMinutes)return t;
    const timed=timedTask(t,plan,timer.occurrenceDay||today);
    const updated=saveTimer(timed,timer,{today,zone:data.city.timeZone,solo:view.timers.length===1,early:early[t.id]});
    return updated===timed?t:updated;
   });
   patch(save?{tasks,activeSession:null}:{activeSession:null});close()
 }
 const current=view.timers[selectedTimer]||view.timers[0];
 const isBreak=view.phase==='break';
 const remaining=isBreak?view.phaseRemainingMs:current.remainingMs;
 const ratio=1-remaining/(isBreak?300000:current.minutes*60000);
 if(confirm)return <div className="stack focus-pane">
  <h2>حصيلة الجلسة</h2>
  {view.timers.map(t=><div key={t.taskId}><div className="row"><b>{t.title}</b><small>{mins(t.elapsedMinutes)}</small></div>
   {t.elapsedMinutes>0&&!t.due&&<label className="line"><input type="checkbox" checked={!!early[t.taskId]} onChange={e=>mark({...early,[t.taskId]:e.target.checked})}/>أنهيت المهمة قبل انتهاء الوقت</label>}</div>)}
  <small>يتقدّم عدّاد كل مهمة على حدة. يبقى وقت التركيز الفعلي محسوبًا مرة واحدة حتى لو لم تحدّث المهام.</small>
  <button className="primary" onClick={()=>end(true)}>حفظ وإنهاء</button>
  <button className="soft" onClick={()=>{mark({});finish(false)}}>العودة للجلسة</button>
  <button className="quiet" onClick={()=>end(false)}>إنهاء دون تحديث المهام</button></div>;
 return <div className="focus-pane running">
   <div className="clock5" style={{'--elapsed':Math.max(.01,ratio)*360+'deg'}}>
    <div><small>{view.paused?'متوقفة مؤقتًا':isBreak?'استراحة':current.due?'انتهى الوقت':'متبقٍ'}</small><strong dir="ltr">{time(remaining)}</strong>
    <button onClick={()=>activeSession(extendFocusTimer(session,current.taskId,current.occurrenceDay))}><Plus/>٥ دقائق</button></div>
   </div>
   <h2>{current.title}</h2><small className="elapsed71">أنجزت {num(current.elapsedMinutes)} من {num(current.minutes)} دقيقة</small>
   {view.timers.length>1&&<small>يتقدم كل مؤقّت مستقلًا وتُحسب الدقائق المشتركة مرة واحدة.</small>}
   {session.prayerPause&&<small>توقف المؤقت للصلاة. استأنف عند عودتك.</small>}
   <div className="transport">
    <button className="stop5" aria-label="إنهاء الجلسة" onClick={()=>{if(!view.paused)activeSession(pauseFocusSession(session));finish(true)}}><Square fill="currentColor"/></button>
    <button className="play5" disabled={locked&&view.paused} aria-label={view.paused?'استئناف':'إيقاف مؤقت'} onClick={()=>activeSession(view.paused?{...resumeFocusSession(session),prayerPause:false}:pauseFocusSession(session))}>{view.paused?<Play fill="currentColor"/>:<Pause fill="currentColor"/>}</button>
    <button className="stop5" aria-label="حجب التطبيقات" onClick={()=>openApps(true)}><Shield/></button>
   </div>
   {list.length>0&&!locked&&<button className="soft" onClick={()=>{set([]);filterTasks('');attach(true)}}><Plus/>إضافة مهمة للجلسة</button>}
   {view.timers.length>1&&view.timers.map((t,i)=><button key={t.taskId} aria-pressed={current===t} className="focus-choice" onClick={()=>selectTimer(i)}><Clock3/><span>{t.title}</span><bdi>{time(t.remainingMs)}</bdi></button>)}
 </div>
}
