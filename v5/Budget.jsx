import {TimeView} from './TimeViews.jsx';
import {useState,useMemo} from 'react';
import {ChevronLeft,Plus,ChartNoAxesColumn} from 'lucide-react';
import {Strip} from './Strip.jsx';
import {num,mins,makePlan,dateLabel} from './model.mjs';
import {timeBudget,span,weeklyMinutes,workPace,trainingMinutes,normalDaily,dayRoom,restBalance,flexibleRelationships} from './time-budget.mjs';
import {areasOf} from './freedom.mjs';

export function BudgetLine({data,today,plan,show,now}){
 return <TimeView {...{data,today,plan,show,now}}/>
}

export function Budget({data,today,plan,patch,close,add,show}){
 const [unit,choose]=useState('week');
 const [custom,configure]=useState(false);
 const [caps,change]=useState({...weeklyMinutes,...data.weekTargets});
 const [dayCaps,daysSet]=useState(data.dailyCaps||{});
 const [months,monthsSet]=useState(data.monthCaps||{});
 const [daily,limit]=useState(data.dailyLimit||0),[rest,floor]=useState(data.restFloor||720);
 const [scope,scopeSet]=useState('week');
 const [error,fail]=useState('');
 const simpleAreas=flexibleRelationships({weekTargets:caps});
 const budgetAreas=areasOf({...data,weekTargets:caps}).filter(a=>!simpleAreas||a!=='علاقات');
 const full=useMemo(()=>unit==='year'&&plan.through<span(today,unit).end?makePlan({...data,previewDays:366},today,new Date()):plan,[unit,data,today,plan]);
 const budget=timeBudget(data,full,today,unit);
 if(custom)return <form className="stack" onSubmit={e=>{
  e.preventDefault();
  const weekTargets=Object.fromEntries(Object.entries(caps).filter(([,n])=>n!=null).map(([a,n])=>[a,Number(n)]));
  if(Object.values(weekTargets).reduce((n,h)=>n+h,0)>2625)return fail('المجموع يتجاوز ٤٣ ساعة و٤٥ دقيقة في الأسبوع.');
  if((daily&&daily<60)||rest<Math.max(420,(data.sleepGoal||7)*60)||rest+daily>1440)return fail('راجع سقف المهام وساعات الراحة والنوم.');
  const clean=values=>Object.fromEntries(Object.entries(values).filter(([,n])=>n>0));
  patch({weekTargets,balanced:true,dailyCaps:clean(dayCaps),monthCaps:clean(months),dailyLimit:daily,restFloor:rest,...(simpleAreas?{customAreas:[...new Set([...(data.customAreas||[]),'أخرى'])]}:{})});configure(false)
 }}>
 <b>الساعات · الخطة الموصى بها تلقائية</b>
 <Strip label="تخصيص الحدود" value={scope} change={scopeSet} options={[[ 'week','هدف الأسبوع'],['day','سقف اليوم'],['month','سقف الشهر']]}/>
 {budgetAreas.map(a=>{
  const [values,update]=scope==='day'?[dayCaps,daysSet]:scope==='month'?[months,monthsSet]:[caps,change];
  return <label key={a} className="row">{a}<input aria-label={'ساعات '+a} style={{width:115}} type="number" min="0" max={scope==='week'?43.75:scope==='day'?14:744} step="0.25" value={values[a]==null?'':values[a]/60} placeholder={scope==='day'&&Number.isFinite(normalDaily({},a))?num(normalDaily({},a)/60):scope==='week'?'0':'تلقائي'} onChange={e=>update({...values,[a]:e.target.value===''?undefined:Number(e.target.value)*60})}/></label>
 })}
 <div className="pair">
 <label className="field">سقف المهام اليومي<input type="number" min="1" placeholder="حسب المواقيت" max="14" step="0.25" value={daily?daily/60:''} onChange={e=>limit(Number(e.target.value)*60)}/></label>
 <label className="field">رصيد الراحة اليومي<input required type="number" min="7" max="18" step="0.25" value={rest/60} onChange={e=>floor(Number(e.target.value)*60)}/></label>
 </div>
 <small>رصيد راحة واحد ١٢ ساعة، والنوم جزء منه. التخفيف ينقل نصف سعة اليوم للأيام التالية ولا يغيّر مدد المهام. الباقي بعد الصلاة والقيام يتغيّر يوميًا. نبدأ بأربع ساعات عمل وساعة تعلّم وساعتين للعلاقات. عند خطر التسليم تتبادل الفئات الوقت أولًا، ثم يستخدم الجدول من الهامش مع حماية النوم والاحتياجات. حذف قيمة السقف يعيد الحساب التلقائي. الهدف صفر يعني عدم فرض حصة للفئة.</small>
 <button type="button" className="soft" onClick={()=>{change(x=>({...x,'عمل':1500,'علم':1080,'علاقات':0}));daysSet(x=>({...x,'عمل':300,'علم':180,'علاقات':undefined}));monthsSet(x=>({...x,'علاقات':undefined}));scopeSet('day');fail('')}}>٥ ساعات عمل و٣ ساعات علم يوميًا</button>
 {simpleAreas&&<small>هذه سقوف يومية وليست حجوزات. الأهداف الأسبوعية منفصلة. وقت العلاقات ضمن «أخرى» بدون حصة خاصة.</small>}
 <button type="button" className="soft" onClick={()=>{change({...weeklyMinutes});daysSet({});monthsSet({});limit(0);floor(720);fail('')}}>استعادة القيم الموصى بها</button>
 {error&&<p role="alert">{error}</p>}<div className="pair"><button className="primary">حفظ الميزانية</button><button type="button" className="soft" onClick={()=>{change({...weeklyMinutes,...data.weekTargets});daysSet(data.dailyCaps||{});monthsSet(data.monthCaps||{});limit(data.dailyLimit||0);floor(data.restFloor||720);fail('');configure(false)}}>إلغاء</button></div>
 </form>
 const pace=workPace(data,plan,today);
 const trained=trainingMinutes(data,today);

 const work=plan.days.filter(d=>d.date>=today&&d.date<=span(today,'week').end).flatMap(d=>d.bookings.filter(b=>data.tasks.find(t=>t.id===b.taskId)?.area==='عمل'));
 const last=work.at(-1);
 const worship=plan.days.find(d=>d.date===today)?.blocks.filter(b=>b.prayer||b.kind==='muhasaba').reduce((n,b)=>n+b.end-b.start,0)||0;
 const room=dayRoom(data,today,worship);
 const restInfo=restBalance(data,plan,today);
 return <div className="stack budget75">
 <Strip label="الفترة" value={unit} change={choose} options={[[ 'day','اليوم'],['week','الأسبوع'],['month','الشهر'],['year','السنة']]}/>
 <div className="row"><small>{dateLabel(budget.start,true)} – {dateLabel(budget.end,true)}</small><button className="subtle" onClick={()=>configure(true)}>الأهداف والحدود</button></div>
 <button className="line" onClick={()=>show('reductions')}><span>تخفيف العمل لفترة</span><small>{budget.released?'عاد للراحة '+mins(budget.released):'تحديد التواريخ'}</small><ChevronLeft/></button>
 <Strip label="عرض الميزانية" value={data.budgetView||'circle'} options={[[ 'circle','الدائرة'],['pace','نهاية الأسبوع'],['bars','الأشرطة']]} change={budgetView=>patch({budgetView})}/>
 {unit==='week'&&<div className="nutrition"><b>{!pace.target?(budget.released?'العمل مخفّض بالكامل':'لا يوجد هدف عمل') :pace.remaining?'هدف العمل المتبقي · '+mins(pace.remaining):'أكملت ساعات العمل'}</b>
 <small>{last?'آخر حجز عمل فعلي · '+dateLabel(last.day,true):'لا حجوزات عمل متبقية'}</small>
 {pace.days.filter(d=>d.excess>0).map(d=><small key={d.date}>{dateLabel(d.date,true)} · فوق السقف المعتاد {mins(d.excess)}{d.deadlineExtra>0?' · لإنقاذ موعد تسليم '+mins(d.deadlineExtra):' · وقت مسجّل أو موعد ثابت'}</small>)}
 {pace.remaining>0&&<><small>المحجوز اليوم · {mins(pace.days[pace.index].booked)} · المقترح المتبقي اليوم {mins(pace.need)}</small>
 <small>إذا أجّلت اليوم · {pace.after.left?'عجز '+mins(pace.after.left):num(pace.after.free)+' أيام أخيرة بلا عمل'} بالوتيرة العادية</small>
 <small>مع رفع الوتيرة إلى {mins(pace.maxWork)} · {pace.afterFast.left?'عجز '+mins(pace.afterFast.left):num(pace.afterFast.free)+' أيام أخيرة بلا عمل'}</small></>}
 <small>التقدير للساعات المتاحة فقط. الحجوزات الفعلية تراعي التسليم وشروط المهام.</small></div>}
 {unit==='day'&&<div className="nutrition"><b>الصلوات والقيام · {mins(worship)}</b><small>الراحة · {mins(room.pool)} منها نوم {mins((data.sleepGoal||7)*60)}</small><small>سعة المهام المعتادة · {mins(room.normal)}</small><small>استخدمت من الراحة · {mins(restInfo.used)} · متاح منها {mins(restInfo.remaining)}</small></div>}
 {unit==='week'&&<small>التمرين · {num(trained.count)} من ٣ حصص · {mins(trained.minutes)} من ٤ س ٣٠ د {trained.estimated?'(٩٠ د تقديريًا للحصة غير المؤقتة)':''}</small>}
 {budget.rows.map(r=><section key={r.area}>
  <div className="row"><b>{r.area} · {mins(r.done)}{r.target?' من '+mins(r.target):''}</b><button className="icon" aria-label={'إضافة إلى '+r.area} onClick={()=>add(r.area==='علاقات'?'عائلتي':r.area,{area:r.area,earliest:today})}><Plus size={17}/></button></div>
  {r.target>0&&<div className="rail75"><i style={{width:Math.min(100,r.done/r.target*100)+'%'}}/><i style={{width:Math.min(100,r.booked/r.target*100)+'%'}}/></div>}
  <small>أُنجزت {num(r.count)} · مجدولة {num(r.planned)} ({mins(r.booked)}) · {r.share.toFixed(1)}٪ من الوقت</small>
  {(r.reserve>0||r.borrowed>0)&&<small>ضمن المحجوز · تبادل {mins(r.borrowed)} · سعة إضافية {mins(r.reserve)}</small>}
  {r.target>0&&<small>{r.remaining?'باقٍ للهدف '+mins(r.remaining):'اكتمل الهدف'}{r.gap?' · بلا حجز '+mins(r.gap):''}</small>}
 </section>)}
 <small>يعرض شريط العمل المنجز مع المقترح المتبقي، ويشمل المقترح الحجوزات. السعة الإضافية تلقائية ومحسوبة ضمن الحجوزات. لا تحجز وقتًا للطوارئ. الأخضر للمنجز، والبنفسجي للمحجوز. حصص اليوم إرشادية، والأساس هو الأسبوع. تُحسب أهداف الشهر والسنة بنسبة عدد الأيام. الدقائق من مؤقّت التركيز فقط. تُقسّم الدقيقة المشتركة بالتساوي بين الفئات.</small>
 <button className="soft" onClick={()=>show('rest',{day:today})}>تفاصيل راحة اليوم</button>
 <b>رصيد الراحة · {(100*budget.rest/(budget.days*1440)).toFixed(1)}٪</b>
 <small>{mins(budget.rest)} للفترة المختارة تشمل النوم والاحتياجات الشخصية. تتقدم المواعيد الثابتة على الحدود المرنة.</small>
 </div>
}
export function RestPanel({data,plan,today,now,show}){
 const r=restBalance(data,plan,today,now);
 return <div className="stack rest76">
  <div className="nutrition"><small>المتبقي من رصيد {mins(r.pool)}</small><h2>{mins(r.balance)}</h2>
  <small>{r.over?'تجاوزت الرصيد بمقدار '+mins(r.over):'يُحسب تلقائيًا من منتصف الليل'}</small></div>
  <div className="row"><b>الوقت المنقضي</b><b>{mins(r.elapsed)}</b></div>
  <div className="row"><span>الصلاة والقيام</span><b>{mins(r.prayed)}</b></div>
  <div className="row"><span>التركيز الفعلي</span><b>{mins(r.focus)}</b></div>
  <div className="row"><span>الراحة المستخدمة</span><b>{mins(r.used)}</b></div>
  <small>كل دقيقة خارج الصلاة والقيام والتركيز تُحسب راحة، حتى عند إغلاق التطبيق. النوم والوجبات والتمرين والقيلولة مؤشرات مستقلة ولا تُخصم مرة أخرى.</small>
  <small>الوقت المتاح حتى منتصف الليل بعد الحجوزات · {mins(r.freeLater)}</small>
  <button className="soft" onClick={()=>show('budget',{day:today})}>ميزانية الوقت</button>
 </div>
}
