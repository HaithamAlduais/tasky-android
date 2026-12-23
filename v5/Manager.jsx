import {shortages} from './work-rules.mjs';
import {futureMinutes} from './time-budget.mjs';
import {useState,useEffect,useRef} from 'react';
import {Play,ChevronLeft,RefreshCw,Clock3,Users} from 'lucide-react';
import {choices,contactTip,finance,graph,key,outlook,wellbeing} from './manager.mjs';
import {dateLabel,mins,num,clockLabel,shiftDate,weekStartFor,goalTree} from './model.mjs';
import {evidence,effortLogs} from './learning.mjs';
import {startFocusSession} from '../src/focus-session.mjs';
import {timestampForMinute} from '../src/schedule.mjs';
import {timedTask} from './freedom.mjs';
import {native} from './native.mjs';
import {rankRelationships} from '../src/relationships.mjs';

export function Next({data,plan,today,now,patch,show,add}){
 const [index,pick]=useState(0),touch=useRef(null);
 const available=choices(data,plan,today,now);
 const item=available[index%available.length],p=contactTip(data,today);
 const current=plan.days.find(d=>d.date===today);
 const dayBusy=current?.blocks.some(b=>b.start<=now&&b.end>now&&(b.prayer||b.kind==='muhasaba'));
 const health=wellbeing(data,today);
 if(data.activeSession)return <button className="line next7" onClick={()=>show('focus')}><Play/> {data.activeSession.prayerPause?'استئناف بعد الصلاة':'العودة للتركيز'}<ChevronLeft/></button>;
 if(dayBusy)return null;
 const t=item?.task;
 function start(){
  const task=timedTask(t,plan,today),done=(t.repeat?t.occurrenceProgress?.[today]:task)?.doneMinutes||0;
  const minutes=Math.min(task.minutes-done,item.minutes);
  const session=startFocusSession([{title:t.title,taskId:t.id,minutes,done,occurrenceDay:t.repeat?today:undefined}],{cycle:data.cycle});
  if(session){patch({activeSession:{...session,area:t.area}});show('focus')}
 }
 const switchNext=()=>pick((index+1)%available.length);
 return <div className="seven">
 {item?<div className="next7" onTouchStart={e=>touch.current=e.touches[0].clientX} onTouchEnd={e=>{if(Math.abs(touch.current-e.changedTouches[0].clientX)>50)switchNext()}}>
 <button aria-label="ابدأ الآن" className="start7" onClick={start}><Play fill="currentColor"/></button>
 <button className="now7" onClick={()=>show('detail',{task:t,day:today})}><small>الآن · {mins(item.minutes)}{item.count?' · تفتح '+num(item.count)+' مهام':''}</small><b>{t.title}</b>
 <small>{item.due?'التسليم '+dateLabel(item.due,true):'متاح حتى '+clockLabel(item.until)}</small></button>
 {available.length>1&&<button aria-label="اقتراح آخر" onClick={switchNext}><RefreshCw size={18}/></button>}</div>:null}
 {p&&<button className="line" onClick={()=>add('عائلتي',{area:'علاقات',meetPerson:p.person.id,title:'تواصل مع '+p.person.title,softSkill:p.skill,minutes:p.minutes,importance:p.person.importance||3})}><Users size={16}/>حان التواصل مع {p.person.title}<small>{p.skill}</small></button>}
 {health.dates.includes(today)&&!data.tasks.some(t=>t.area==='صحة'&&!t.completed&&plan.tasks[t.id]?.bookings.some(b=>b.day===today))&&<button className="line" onClick={()=>show('gym',{day:today})}>تمرين اليوم · {num(health.trained.length)} من ٣<ChevronLeft/></button>}
 {health.debt>=1&&<button className="line" onClick={()=>show('sleep',{day:today})}>نقص النوم المسجّل · {mins(Math.round(health.debt*60))}<ChevronLeft/></button>}
 </div>
}
export function Risk({data,plan,id}){
 const info=outlook(data,plan,id);
 if(!info)return null;
 return <details className="risk7"><summary>{info.outside?'الموعد خارج نطاق العرض':info.last?'آخر بدء تقديري · '+dateLabel(info.last.day,true)+' '+clockLabel(info.last.start):'الوقت الحالي لا يكفي ضمن الخطة'}</summary>
 <p>{info.path.map(i=>data.tasks.find(t=>t.id===i)?.title).join(' ← ')}</p>
 <small>المسار الأطول حتى الموعد · {mins(info.cost)}. الحجز الفعلي يراعي القيود الأخرى.</small>
 {!info.outside&&<p>{info.risk!=null?'خطر التأخير التقديري '+num(info.risk)+'٪ · ١٢٨ تجربة باستخدام مددك السابقة.':'يتطلب تقدير المخاطر ثلاث جلسات مكتملة لكل فئة في المسار.'}</p>}</details>
}
export function Report({data,day,plan}){
 const from=weekStartFor(day,6),to=shiftDate(from,6),inside=d=>d>=from&&d<=to;
 const dates=Array.from({length:7},(_,i)=>shiftDate(from,i));
 const done=data.tasks.flatMap(t=>[t,...Object.values(t.occurrenceProgress||{})]).filter(t=>inside(t.completedDay));
 const booked=plan.days.filter(d=>inside(d.date)).flatMap(d=>d.bookings).filter(b=>futureMinutes(b,plan)>0);
 const reserve=booked.reduce((a,b)=>a+(b.reserveMinutes||0),0);
 const records=dates.map(d=>data.records[d]).filter(Boolean);
 const sleeping=records.filter(r=>r.sleep!=null);
 const focus=evidence(data.tasks).filter(s=>inside(s.day));
 const measured=focus.filter(s=>s.sessions===1);
 const planned=measured.reduce((n,s)=>n+s.planned,0),observed=measured.reduce((n,s)=>n+s.actual,0),actual=plan.focusClock?dates.reduce((n,d)=>n+Object.values(plan.focusClock.minutes[d]||{}).reduce((a,b)=>a+b,0),0):focus.reduce((n,s)=>n+s.actual,0);
 const gaps=shortages(data,plan).filter(r=>r.due<=to);
 const late=data.tasks.filter(t=>gaps.some(r=>r.id===t.id));
 const cash=finance(data.entries.filter(e=>inside(e.date)),day,data.moneySplit);
 const people=rankRelationships(data.contacts||[],day);
 const pages=records.reduce((n,r)=>n+Number(r.pages||0),0);
 const owed=Object.keys(data.quranMistakes||{}).filter(k=>data.quranMistakes[k]&&(!data.reviews?.[k]||data.reviews[k].due<=day)).length;
 const read=Object.entries(data.portions||{}).filter(([k,v])=>v&&inside(k.slice(0,10))).length;
 const peak=focus.map(s=>Math.floor(s.minute/60)).sort((a,b)=>focus.filter(x=>Math.floor(x.minute/60)===b).length-focus.filter(x=>Math.floor(x.minute/60)===a).length)[0];
 const active=data.goals.map(g=>({g,rows:data.tasks.filter(t=>t.goalId===g.id)})).filter(x=>x.rows.length);
 const open=new Set(booked.map(b=>b.taskId+'@'+(b.occurrenceDay||''))).size;
 const ratio=done.length+open?Math.round(100*done.length/(done.length+open)):0;
 return <div className="report7">
 <div className="week71"><div style={{'--value':ratio+'%'}}><b>{done.length+open?num(ratio)+'٪':'—'}</b></div><section><b>إنجاز المهام المكتملة والمجدولة للأسبوع</b><small>{num(done.length)} مكتملة · {num(open)} مجدولة متبقية</small></section></div>
 {[
 ['السعة الإضافية ضمن الحجوزات',mins(reserve)],
 ...gaps.slice(0,3).map(r=>[r.title+' · '+r.due,'ينقص '+mins(r.missing)]),
 ['التركيز',actual?mins(actual)+' من المؤقّت':'بانتظار جلسات'],
 ...(peak!=null?[['أكثر ساعة بدءًا',clockLabel(peak*60)]]:[]),
 ...(focus.some(s=>s.sessions>1)?[['الجلسات الإضافية',num(focus.reduce((n,s)=>n+s.sessions-1,0))]]:[]),
 ['النوم',sleeping.length?(sleeping.reduce((n,r)=>n+Number(r.sleep),0)/sleeping.length).toFixed(1)+' س في المتوسط':'غير مسجّل'],
 ['التمرين والقراءة',num(dates.filter(d=>data.training?.[d]?.finished).length)+' حصص · '+num(pages)+' صفحة'],
 ['القرآن',num(read)+' أوراد · '+num(owed)+' للمراجعة'],
 ['التواصل',people.length?num(people.length)+' حان موعدهم':'لا مواعيد مستحقة'],
 ['صافي الأسبوع',(cash.cash/100).toFixed(2)+' ر.س']
 ].map(([k,v],i)=><div className="row" key={i}><small>{k}</small><b>{v}</b></div>)}
 {active.map(({g,rows})=><small key={g.id}>{g.title} · {num(rows.filter(t=>t.completed).length)} من {num(rows.length)} {rows.some(t=>late.includes(t))?'· يحتاج وقتًا':''}</small>)}
 <p>{late.length?'راجع موعد «'+late[0].title+'» قبل إضافة التزامات.':planned&&observed>planned?'استغرقت المهام المقاسة وقتًا أطول من تقديرها. راجع مدتها عند تكرارها.':people.length?'ابدأ الأسبوع بالتواصل مع '+people[0].record.title:'السعة الإضافية تلقائية ولا تحتاج إلى حجز.'}</p>
 </div>
}
const price=n=>(n/100).toFixed(2)+' ر.س';
export function Forecast({data,show,today}){
 const f=finance(data.entries,today,data.moneySplit);
 return <details className="risk7"><summary>المتاح يوميًا · {price(f.daily)}</summary><p>بعد حصتي الادخار والاستثمار والالتزامات خلال ٣٠ يومًا.</p>
 <b>الصافي المتوقع بعد ٣٠ يومًا · {price(f.forecast)}</b>
 {f.low&&<p>عجز محتمل · {dateLabel(f.low,true)}</p>}
 {f.suggestions.map(e=><button className="line" key={e.id} onClick={()=>show('entry',{item:e})}>{e.title} · اشتراك محتمل {dateLabel(e.renew,true)}<ChevronLeft/></button>)}
 {f.unusual.map(e=><p key={e.id}>أعلى من المعتاد · {e.title} · {price(e.amount)}</p>)}</details>
}
const banks={rajhi:'الراجحي',stc:'STC Bank',barq:'برق'};
export function Inbox({data,patch,show,today}){
 const [revision,reload]=useState(0),[err,error]=useState('');
 useEffect(()=>{const f=()=>reload(v=>v+1);window.addEventListener('baytna-resume',f);return()=>window.removeEventListener('baytna-resume',f)},[]);
 if(!native?.bankSettings)return <small>الوارد البنكي متاح على أندرويد.</small>;
 const cfg=JSON.parse(native.bankSettings());
 const selected=cfg.appEnabled?cfg.appBanks:[];
 const results=[];
 for(let offset=0;offset<400;){
   const page=JSON.parse(native.bankItems(offset));results.push(...(page.items||[]));
   if(!page.nextOffset||page.nextOffset<=offset)break;offset=page.nextOffset;
 }
 const rows=results.filter(r=>!data.entries.some(e=>e.bankId===r.id)&&!data.ownTransfers?.includes(r.id)&&r.type!=='declined');
 function choose(id){
  const appBanks=selected.includes(id)?selected.filter(v=>v!==id):[...selected,id];
  if(!native.configureBanks(JSON.stringify({aliases:{},appEnabled:!!appBanks.length,appBanks})))return error('تعذّر حفظ الاختيار');
  reload(revision+1);
 }
 return <div className="stack"><small>عند منح إذن الإشعارات يستطيع أندرويد إتاحة إشعارات التطبيقات. يحفظ تاسكي إشعارات العمليات المدعومة للبنوك المحددة محليًا للمراجعة.</small>
 <div className="seg">{Object.entries(banks).map(([id,title])=><button key={id} aria-pressed={selected.includes(id)} onClick={()=>choose(id)}>{title}</button>)}</div>
 <button className="soft" onClick={()=>native.enableBankAccess()}>{cfg.appPermission?'إدارة إذن الوصول':'منح إذن الوصول للإشعارات'}</button>
 {err&&<p>{err}</p>}{!rows.length&&<small>لا توجد حركات للمراجعة</small>}
 {rows.map(r=>{
  const matches=rows.filter(o=>o.bank!==r.bank&&r.amount&&o.amount===r.amount&&o.direction&&r.direction&&o.direction!==r.direction&&o.date===r.date&&(o.type==='transfer'||r.type==='transfer'));
  const pair=matches.length===1?matches[0]:null;
  const review=kind=>show('entry',{item:{bankId:r.id,title:r.merchant||banks[r.bank],date:r.date||today,amount:r.amount||0,kind,category:data.entries.find(e=>key(e.title)===key(r.merchant))?.category||'أخرى',renew:shiftDate(today,30)}});
  return <div className="nutrition" key={r.id}><b>{banks[r.bank]} · {r.merchant} {r.amount?price(r.amount):''}</b><small>{r.date} · {r.time}</small>
  {pair&&<button className="soft" onClick={()=>patch({ownTransfers:[...(data.ownTransfers||[]),pair.id,r.id]})}>تأكيد تحويل بين حسابيّ · {banks[pair.bank]}</button>}
  <div className="seg"><button onClick={()=>review('expense')}>مصروف</button><button onClick={()=>review('income')}>دخل</button><button onClick={()=>{if(native.ignoreBankItem(r.id))reload(revision+1);else error('تعذّر التجاهل')}}>تجاهل</button></div></div>
 })}</div>
}
export function ImportSleep({day,data,set}){
 const [status,say]=useState('');
 useEffect(()=>{const event=e=>{
   if(e.detail>0){set(Math.round(e.detail/15)/4);say('راجع القيمة ثم احفظها · تقريب لأقرب ربع ساعة')}
   else say(e.detail===0?'لا يوجد نوم مسجّل لهذا اليوم':e.detail===-2?'تحقق من إذن قراءة النوم':'الخدمة غير متاحة على هذا الجهاز');
 };window.addEventListener('tasky-sleep',event);return()=>window.removeEventListener('tasky-sleep',event)},[]);
 return native?.importSleep?<><button type="button" className="soft" onClick={()=>{say('جارٍ طلب مجموع النوم لليوم المحدد');native.importSleep(day,data.city.timeZone)}}>قراءة النوم من Health Connect</button><small>{status||'أندرويد ١٤ فأحدث · قراءة بإذنك وحفظ محلي بعد تأكيدك'}</small></>:null;
}
