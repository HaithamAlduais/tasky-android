import {ChevronLeft,Leaf,Briefcase,GraduationCap,Users} from 'lucide-react';
import {timeBudget,workPace,trainingMinutes,span,restBalance,flexibleRelationships} from './time-budget.mjs';
import {publicCatalog} from './public-profile.mjs';
import {categoryName,categoryVisible} from './category-planning.mjs';
import {loadAreas,num,mins,shiftDate} from './model.mjs';
export const areaVisuals={
 'عمل':{title:'العمل',color:'#6255da',Icon:Briefcase},
 'علم':{title:'التعلّم',color:'#128c7b',Icon:GraduationCap},
 'علاقات':{title:'العلاقات',color:'#cf7130',Icon:Users}
};
const hours=n=>Number((n/60).toFixed(1)).toLocaleString('ar-EG');
const days=['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة'];
const percent=r=>r.target?Math.min(100,100*r.done/r.target):0;
const freeLabel=n=>n===2?'يومان':n===1?'يوم واحد':n?num(n)+' أيام':'لا أيام';
export function TimeView({data,today,plan,show,now,style=data.budgetView||'circle'}){
 const week=timeBudget(data,plan,today);
 const allowedCategories=publicCatalog(data,loadAreas);
 const rows=[...new Set([...loadAreas,...Object.keys(data.categoryRules||{})])].filter(area=>allowedCategories.includes(area)).filter(area=>(!flexibleRelationships(data)||area!=='علاقات')&&categoryVisible(data,area)).map(area=>({area,Icon:Leaf,color:'#5e7188',...areaVisuals[area],title:categoryName(data,area)===area?(areaVisuals[area]?.title||area):categoryName(data,area),target:0,done:0,booked:0,...week.rows.find(r=>r.area===area)}));
 const p=workPace(data,plan,today,week);
 const lastSuggested=p.suggested.findLastIndex(v=>v>0);
 const finish=!p.target?(week.released?'العمل مخفّض بالكامل':'لم تحدّد هدف عمل'):p.fast.left?'الوقت المتاح لا يكفي لهدف العمل':p.remaining===0?'اكتمل هدف العمل':p.canProtect?'أنهِ عمل الأسبوع بحلول الأربعاء':'أقرب إنهاء · '+days[p.fast.finish];
 const trained=trainingMinutes(data,today);
 const start=span(today,'week').start;
 const pages=Array.from({length:7},(_,i)=>data.records[shiftDate(start,i)]?.pages||0).reduce((s,n)=>s+Number(n),0);
 const record=data.records[today]||{};
 const health=[
  {title:'النوم',type:'sleep',done:record.sleep||0,target:data.sleepGoal||7,color:'#597bcb'},
  {title:'وجبات',type:'daily',done:record.meals||0,target:data.meals||2,color:'#bb5b80'},
  {title:'تمرين',type:'gym',done:trained.count,target:3,color:'#ca6417'},
  {title:'صفحات',type:'book',done:pages,target:data.pageGoal||100,color:'#8860ba'}
 ];
 const number=n=>Number(n).toLocaleString('ar-EG',{maximumFractionDigits:1});
 const settings=()=>show('budget',{day:today});
 const rest=restBalance(data,plan,today,now);
 const left=rest.remaining;
 const clock=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
 const line=r=><button key={r.title} onClick={()=>r.type?show(r.type,{day:today}):settings()} aria-label={r.title+' '+(r.type?r.done:r.done/60)+' من '+(r.type?r.target:r.target/60)}>
   <span><i style={{background:r.color}}/>{r.title}<bdi dir="ltr">{number(r.type?r.done:r.done/60)} / {number(r.type?r.target:r.target/60)}</bdi></span>
   {r.type&&<span className="bar76"><i style={{width:percent(r)+'%',background:r.color}}/></span>}</button>;
 const habits=<div className="habitButtons75">{health.map(line)}</div>;
 if(data.cleanCategories&&!rows.length)return <details className="timecard75"><summary>الوقت والعادات</summary><div className="stack"><button className="line" onClick={settings}>ميزانية الوقت <ChevronLeft size={14}/></button><button className="line" onClick={()=>show('rest',{day:today})}>رصيد الراحة <ChevronLeft size={14}/></button>{habits}</div></details>;
 if(style==='circle')return <div className="whole75 metrics60 combined76">
  <div className="circle75">
   {rows.length>0&&<div className="summary76"><small>الأسبوع · س</small>{rows.map(line)}</div>}
   <button className="wheel75" onClick={()=>show('rest',{day:today})} aria-label="رصيد الراحة">
    <svg viewBox="0 0 140 140" aria-hidden="true">{rows.slice(0,5).map((r,i)=>{
     const radius=64-i*10;
     return <g key={r.title} stroke={r.color} strokeWidth="8" fill="none" transform="rotate(-90 70 70)">
      <circle opacity=".14" cx="70" cy="70" r={radius}/>
      {percent(r)>0&&<circle cx="70" cy="70" r={radius} pathLength="100" strokeLinecap="round" strokeDasharray={percent(r)+' 100'}/>}
     </g>
    })}</svg>
    <span><b dir="ltr">{clock}</b><small>{rest.over?'انتهى الرصيد':'راحة متبقية'}</small></span>
   </button>
   <div className="habits76">{health.map(line)}</div>
  </div>
  <button className="pace76" onClick={settings} aria-label="ميزانية الوقت">
    <span className="t75head"><b>العمل · إجمالي اليوم</b><small>{!p.target?finish:p.remaining?(p.need?(p.days[p.index]?.excess?'المتبقي مع التجاوز · ':'المتبقي اليوم ')+mins(p.need):'راجع المتاح'):'اكتمل الهدف'} <ChevronLeft size={13}/></small></span>
    <span className="week75">{p.days.map((d,i)=>{
      const free=i>Math.max(lastSuggested,p.fast.finish)&&!p.fast.left&&!d.booked;
      return <span key={d.date} className={d.date===today?'today75':''}><small>{['سبت','أحد','اثن','ثلا','أرب','خمي','جمع'][i]}</small>
       <b className={d.done?'done75':free?'free75':''}>{d.done?hours(d.done+p.suggested[i]):i<p.index?'–':p.suggested[i]?hours(p.suggested[i]):free?<Leaf size={15}/>:d.booked?hours(d.booked):'–'}</b></span>
    })}</span>
  </button>
 </div>
 return <><button className="timecard75" aria-label="ميزانية الوقت" onClick={()=>show('budget',{day:today})}>
  <span className="t75head"><b>{style==='pace'?'وقت العمل هذا الأسبوع':'أهداف الأسبوع'}</b><small>{style==='pace'?hours(rows.find(r=>r.area==='عمل')?.done||0)+' من '+hours(rows.find(r=>r.area==='عمل')?.target||0)+' س':'التفاصيل'} <ChevronLeft size={14}/></small></span>
  {style==='rings'?<span className="rings75">
    <svg viewBox="0 0 114 114" aria-hidden="true">{rows.slice(0,4).map((row,i)=>{
     const r=50-13*i;
     return <g key={row.area} fill="none" stroke={row.color} strokeWidth="9.5" transform="rotate(-90 57 57)"><circle cx="57" cy="57" r={r} opacity=".14"/>{percent(row)>0&&<circle cx="57" cy="57" r={r} pathLength="100" strokeDasharray={percent(row)+' 100'} strokeLinecap="round"/>}</g>
    })}</svg>
    <span>{rows.map(r=><span className="t75item" key={r.area}><r.Icon size={16} style={{color:r.color}}/>{r.title}<b>{hours(r.done)} من {hours(r.target)} س</b></span>)}</span>
  </span>:style==='bars'?<span className="bars75">
    {rows.map(r=><span key={r.area} className="b75">
     <span className="t75item"><r.Icon size={15} style={{color:r.color}}/>{r.title}<b>{hours(r.done)} من {hours(r.target)} س</b></span>
     <span className="segments75"><i style={{background:r.color,width:percent(r)+'%'}}/><i style={{background:r.color,opacity:.32,width:(r.target?Math.min(100-percent(r),r.booked/r.target*100):0)+'%'}}/></span>
    </span>)}
    <small>داكن للمنجز · فاتح للمحجوز · رمادي بلا حجز</small>
   </span>:<span className="pace75">
    <strong>{finish}</strong>
    <span className="week75">{p.days.map((d,i)=><span key={d.date} className={d.date===today?'today75':''}>
     <small>{['سبت','أحد','اثن','ثلا','أرب','خمي','جمع'][i]}</small>
     <b className={d.done?'done75':i>Math.max(lastSuggested,p.fast.finish)&&!p.fast.left?'free75':''}>{d.done?hours(d.done+p.suggested[i]):i<p.index?'–':p.suggested[i]?hours(p.suggested[i]):i>Math.max(lastSuggested,p.fast.finish)&&!p.fast.left?<Leaf size={15}/>:'–'}</b>
    </span>)}</span>
    <small>{p.remaining?('المتبقي '+mins(p.remaining)+' · '+(p.need?'استهدف اليوم '+mins(p.need):'راجع وقتك المتاح')):'راجع المواعيد الثابتة واستمتع بوقتك.'}</small>
    {p.need>0&&p.ordinary.free>p.after.free&&<small>{p.after.left?'تأجيل اليوم يتجاوز المتاح':'تأجيل اليوم يترك '+freeLabel(p.after.free)+' بلا عمل'} عند {mins(p.normal)} يوميًا</small>}
   </span>}
 </button>{habits}</>
}
