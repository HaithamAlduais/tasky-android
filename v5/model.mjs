import {chapterOrder,workCeiling} from './work-rules.mjs';
import {pausedIds} from './coordination.mjs';
import {focusClock,timerProgress} from './clock-ledger.mjs';
import {graph,wellbeing,effectiveReserve} from './manager.mjs';
import {evidence,productiveTime,safeChange} from './learning.mjs';
import {freedom,areasOf} from './freedom.mjs';
import {morningBlock,launch} from './rotation.mjs';
import { buildPlan, shiftDate, weekStartFor, clockLabel, generalCategoryId, nightCategoryIds } from '../src/schedule.mjs';
import { freshState, cityLocation, localDay, dateLabel, names, mins, num } from '../src/state.mjs';
import { goalTree } from '../src/skill-tree.mjs';
import { religionCategoryId } from '../src/religion.mjs';
import {areaOf,restDays} from './week.mjs';

export { shiftDate, weekStartFor, clockLabel, cityLocation, localDay, dateLabel, names, mins, num, goalTree };
export const categories = ['عمل', 'علم', 'دين', 'علاقات', 'صحة', 'أدب', 'شخصي'];

export const uid = () => crypto.randomUUID();
const seedDefaults=city=>({city,goals:[],tasks:[],demo:false,weeklyQuran:true,onboarded:false,iqama:20,maghrib:15,meals:2,people:[],banks:[],entries:[],records:{},age:'',sex:'',activity:'moderate',weight:'',height:'',objective:'المحافظة',theme:'light',reminders:false});
export function seed() {
  const city = cityLocation('riyadh');
  if(typeof TASKY_PUBLIC_PROFILE!=='undefined'&&TASKY_PUBLIC_PROFILE)return seedDefaults(city);
  const today = localDay({ location: city });
  const stage = (id, title) => ({ id, title });
  const goals = [
    {
      id: 'course',
      title: 'إطلاق دورة هياكل البيانات',
      lifeArea: 'work',
      project: 'Skilltree',
      due: shiftDate(today, 12),
      milestones: [
        stage('prep', 'تصميم المنهج'),
        stage('record', 'إنتاج الدروس'),
        stage('release', 'النشر والتقييم'),
      ],
    },
    {
      id: 'reach',
      title: 'توسيع حضور المنصّة',
      lifeArea: 'work',
      project: 'Skilltree',
      due: shiftDate(today, 22),
      milestones: [stage('share', 'حملة الإطلاق')],
    },
    {
      id: 'study',
      title: 'إتقان المونتاج',
      lifeArea: 'learning',
      project: 'صناعة المحتوى',
      due: shiftDate(today, 30),
      milestones: [stage('apply', 'التطبيق العملي')],
    },
    {
      id: 'sales',
      title: 'تحسين صفحة التسجيل',
      lifeArea: 'work',
      project: 'SalesUp',
      due: shiftDate(today, 6),
      milestones: [stage('launch', 'إطلاق النسخة')],
    },
  ];
  const task = (
    id,
    title,
    minutes,
    importance,
    milestoneId,
    dependsOn = '',
    doneMinutes = 0,
    goalId = 'course',
    area = 'عمل',
  ) => ({
    id,
    title,
    minutes,
    importance,
    milestoneId,
    goalId,
    area,
    dependsOn,
    doneMinutes,
    completed: minutes === doneMinutes,
    priority: 4,
  });
  const tasks = [
    task('map', 'تحديد محاور الدورة', 45, 4, 'prep', '', 45),
    task('quiz', 'كتابة أسئلة التقييم', 30, 3, 'prep', 'map', 30),
    task('outline', 'إعداد شرائح الدرس الأول', 60, 5, 'record', 'map', 20),
    task('examples', 'تجهيز الأمثلة البرمجية', 45, 4, 'record', 'map'),
    task('video', 'تسجيل الدرس الأول', 60, 4, 'record', 'outline'),
    task('upload', 'رفع الدرس على المنصّة', 25, 3, 'release', 'video'),
    task('feedback', 'مراجعة آراء المتعلّمين', 30, 2, 'release', 'upload'),
    task('campaign', 'تصميم إعلان الدورة', 40, 3, 'share', '', 0, 'reach'),
    task('cut', 'تطبيق الانتقالات', 30, 2, 'apply', '', 0, 'study', 'علم'),
    task('form', 'اختبار نموذج التسجيل', 35, 4, 'launch', '', 0, 'sales'),
    task('family', 'وقت مع الأسرة', 120, 3, '', '', 0, '', 'علاقات'),
  ];
  tasks.at(-1).repeat = { from: today, days: [0, 1, 2, 3, 4, 5, 6] };
  tasks.at(-1).nightPeriod = 'any';
  return {
    city,
    goals,
    tasks,
    demo: true,
    weeklyQuran: true,
    onboarded: false,
    iqama: 20,
    maghrib: 15,
    meals: 3,
    people: ['الوالدة', 'سارة'],
    banks: [],
    entries: [],
    records: {},
    age: '',
    sex: '',
    activity: 'moderate',
    weight: '',
    height: '',
    objective: 'المحافظة',
    theme: 'light',
    reminders: false,
  };
}
// Mifflin–St Jeor resting estimate, with editable activity and goal assumptions.
export function nutrition({ weight, height, age, sex, objective, activity = 'moderate' }) {
  const w = Number(weight), h = Number(height), years = Number(age);
  const factor = { low: 1.2, light: 1.375, moderate: 1.55, high: 1.725 }[activity];
  if (!weight || !height || !age || !sex) return { hint: 'أكمل بيانات الجسم لحساب السعرات والماكروز تلقائيًا.' };
  if (!Number.isInteger(years) || years < 18 || years > 100 || !(w >= 30 && w <= 300 && h >= 120 && h <= 230)
    || !['male','female'].includes(sex) || !Number.isFinite(factor))
    return { hint: 'تحقّق من بيانات الجسم. التقدير مخصّص للبالغين فقط.' };
  const cut = objective === 'خفض الوزن', bulk = objective === 'زيادة الوزن';
  const resting = 10*w + 6.25*h - 5*years + (sex === 'male' ? 5 : -161);
  const cal = Math.round(resting * factor * (cut ? .9 : bulk ? 1.1 : 1));
  const protein = Math.round(w * (cut ? 2 : bulk ? 1.8 : 1.6));
  const fat = Math.round(cal * .30 / 9);
  const carbs = Math.round((cal - 4*protein - 9*fat)/4);
  if (cal < 1200 || (cut && w / (h/100)**2 < 18.5) || protein*4 > cal*.35 || carbs < 0)
    return { hint: 'هذا الهدف يحتاج تقديرًا فرديًا من مختص تغذية.' };
  return { cal, protein, carbs, fat };
}
export function makePlan(data, date, now) {
  const state = freshState();
  const prayerMinutes = Object.fromEntries(
    ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map((key) => [
      key,
      20 + Number(key === 'maghrib' ? data.maghrib : data.iqama),
    ]),
  );
  if(data.freedom){
    const areas=areasOf(data);
    const clock=data.focusDays?focusClock(data,now??Date.now()):null;
    const live=clock?timerProgress(data,now??Date.now()):[];
    const samples=evidence(data.tasks);
    const today=localDay({location:data.city},now);
    const paused=pausedIds(data,today);
    if(paused.size){
      const active=makePlan({...data,tasks:data.tasks.filter(t=>!paused.has(t.id))},date,now);
      for(const t of data.tasks)if(paused.has(t.id)){
        active.tasks[t.id]={bookings:[],remaining:Math.max(0,t.minutes-(t.doneMinutes||0)),unscheduled:0,reason:'waiting',due:t.due};
      }
      return active;
    }
    const priority=graph(data,today);
    const debt=wellbeing(data,today).debt;
    const lightDay=data.lightDay===localDay({location:data.city},now)?data.lightDay:null;
    const reserve=Math.max(0,...areas.filter(a=>data.tasks.some(t=>!t.completed&&t.area===a&&!t.anchor)).map(a=>effectiveReserve(samples,a)));
    const contexts=new Map();
    const tasks=data.tasks.filter(t=>!t.anytime).map(t=>{
      const timer=live.find(v=>v.taskId===t.id);
      if(timer?.elapsedMinutes&&!t.anchor&&!t.urgentSlot&&!t.calendarSlot){
       const day=timer.occurrenceDay;
       const row=day?t.occurrenceProgress?.[day]:t;
       const doneMinutes=Math.max(row?.doneMinutes||0,Math.min(t.minutes,(timer.done||0)+timer.elapsedMinutes));
       t=day?{...t,occurrenceProgress:{...t.occurrenceProgress,[day]:{...row,doneMinutes}}}:{...t,doneMinutes};
      }
      const anchor=t.anchor||(t.urgentSlot?{start:{id:'clock',minute:t.urgentSlot.start}}:undefined);
      const group=t.goalId||t.area;
      if(!contexts.has(group))contexts.set(group,contexts.size);
      return {...t,batchOrder:contexts.get(group),adaptiveRank:priority.get(t.id)?.score||0,anchor,fixedDay:anchor&&!t.repeat?(t.fixedDay||t.urgentSlot?.day):undefined,
       categoryIds:[],nightPeriod:undefined,urgentSlot:undefined,categoryId:areas.includes(t.area)?t.area:'شخصي',
       allowRecovery:true,workDaysOnly:false,reducedPlanMinutes:anchor||t.contiguous?t.minutes:Math.max(t.min||1,Math.ceil(t.minutes/2))};
    });
    const settings={...state.settings,automaticSchedule:false,location:data.city,prayerMinutes,qiyamOnly:true,
     iqamahOverrides:Object.fromEntries(Object.keys(prayerMinutes).map(k=>[k,k==='maghrib'?data.maghrib:data.iqama])),
     nightSixthsFrom:'2000-01-01',schedules:{work:[],rest:[]},recoveryDays:[],
     overrides:data.balanced?{}:data.light?Object.fromEntries(Array.from({length:366},(_,i)=>[shiftDate(localDay({location:data.city},now),i),{reduced:true}])):lightDay?{[lightDay]:{reduced:true}}:{}};
    const project=(items,fastDays,overrun=0,rescueIds)=>buildPlan({...state,settings,tasks:items,goals:data.goals,freedom:freedom({...data,fastDays,overrun,rescueIds,balanced:data.balanced||!!data.workReductions?.length,focusClock:clock,lightDay,today,reserve,sleepBuffer:Math.min(120,Math.floor(debt*60))},items),
     categories:areas.map(id=>({id,title:id,linkedOnly:true,minPart:data.balanced&&id==='عمل'?15:1}))},{now,from:date,days:data.previewDays||42,deadlineForecast:false});

    function schedule(items){
      if(!data.balanced)return project(items);
      const fastDays=new Set();
      const deficits=p=>Object.entries(p.tasks).flatMap(([id,row])=>
        Object.entries(row.occurrences||{once:row}).flatMap(([day,r])=>
          r.unscheduled>0&&r.due>=today&&r.due<=p.through?[{id,day,due:r.due,missing:r.unscheduled}]:[]));
      const improves=(old,next)=>{
        const gaps=new Map(old.map(g=>[g.id+'|'+g.day,g.missing]));
        return next.every(g=>g.missing<=(gaps.get(g.id+'|'+g.day)||0))&&
          next.reduce((n,g)=>n+g.missing,0)<old.reduce((n,g)=>n+g.missing,0);
      };
      const links=chapterOrder(items);
      const ordered=links.size?items.map(t=>links.has(t.id)?{...t,dependsOn:links.get(t.id)}:t):items;
      let best=project(ordered);
      let gaps=deficits(best);
      if(!gaps.length)return best;
      const workIds=new Set(items.filter(t=>t.area==='عمل'&&!t.anchor).map(t=>t.id));
      const expand=()=>{
        for(const gap of gaps.filter(g=>workIds.has(g.id))){
          const first=weekStartFor(gap.due,6);
          for(let d=first<today?today:first;d<=gap.due;d=shiftDate(d,1))fastDays.add(d);
        }
      };
      expand();
      if(fastDays.size){
        const fast=project(ordered,fastDays),remaining=deficits(fast);
        if(improves(gaps,remaining)){best=fast;gaps=remaining}
      }
      // Soft sequence must not manufacture a deadline emergency.
      if(links.size&&gaps.length){
        for(const alternate of [project(items),project(items,fastDays)]){
          const next=deficits(alternate);
          if(improves(gaps,next)){best=alternate;gaps=next}
        }
      }
      if(!gaps.some(g=>workIds.has(g.id)))return best;
      // Increase only for a measurable deadline gain. Find the smallest
      // daily excess that achieves the rescue, preserving every occurrence.
      const rescueIds=new Set(gaps.filter(g=>workIds.has(g.id)).map(g=>g.id));
      // Leave unrelated days and tasks at their normal ceiling, even in rescue.
      const emergency=project(ordered,fastDays,1440,rescueIds);
      const target=deficits(emergency);
      if(!improves(gaps,target))return best;
      const totals=new Map();
      for(const t of items.filter(t=>t.area==='عمل')){
        for(const b of emergency.tasks[t.id]?.bookings||[]){
          totals.set(b.day,(totals.get(b.day)||0)+b.minutes);
        }
      }
      let low=0,high=1,answer=emergency;
      for(const [day,minutes] of totals){
        high=Math.max(high,minutes+(clock?.minutes[day]?.['عمل']||0)-workCeiling(data));
      }
      const limits=new Map(target.map(g=>[g.id+'|'+g.day,g.missing]));
      while(high-low>1){
        const mid=Math.floor((high+low)/2);
        const trial=project(ordered,fastDays,mid,rescueIds);
        if(deficits(trial).every(g=>g.missing<=(limits.get(g.id+'|'+g.day)||0))){
          answer=trial;high=mid;
        }else low=mid;
      }
      return answer;
    }
    const explicit=tasks.some(t=>t.preferredStart);
    let baseline=schedule(explicit?tasks.map(t=>t.preferredStart?{...t,preferredStart:undefined}:t):tasks);
    if(explicit){
     const preferred=schedule(tasks);
     if(safeChange(baseline,preferred))baseline=preferred;
    }
    // Rescue a dependent deadline without persisting a fictitious parent deadline.
    // A projected gain cannot come at the cost of another task or occurrence.
    const accelerated=tasks.map(t=>{
      const n=priority.get(t.id);
      if(!n?.due||t.anchor||n.due<today||n.due>baseline.through||
         !n.path.slice(1).some(id=>baseline.tasks[id]?.unscheduled>0)||
         baseline.tasks[t.id]?.bookings.at(-1)?.day<=n.due)return t;
      return {...t,due:n.due,preferredStart:undefined};
    });
    if(accelerated.some((t,i)=>t!==tasks[i])){
      const rescue=schedule(accelerated);
      let improved=false;
      const safe=Object.entries(baseline.tasks).every(([id,old])=>{
        const next=rescue.tasks[id];
        function better(a,b){
          if(!b||b.unscheduled>a.unscheduled)return false;
          if(b.unscheduled<a.unscheduled)improved=true;
          return true;
        }
        return old.occurrences?Object.entries(old.occurrences).every(([day,r])=>better(r,next?.occurrences?.[day])):better(old,next);
      });
      if(safe&&improved)baseline=rescue;
    }
    if(clock)baseline.focusClock=clock;
    if(samples.length<3)return baseline;
    const candidates=tasks.map(t=>({...t,productiveMinute:!t.completed&&!t.preferredStart?productiveTime(t,samples,data.city.timeZone):undefined}));
    if(!candidates.some(t=>t.productiveMinute!=null))return baseline;
    const trial=schedule(candidates);
    if(clock)trial.focusClock=clock;
    return safeChange(baseline,trial)?trial:baseline;
  }
  const periods=[
    {id:'work-am',title:'العمل',kind:'work',start:{prayer:'fajr',edge:'end',offset:120},end:{prayer:'dhuhr'},skipIfEmpty:true,categoryIds:['work',generalCategoryId]},
    {id:'midday-rest',title:'راحة',kind:'work',fallback:true,categoryIds:['work'],start:{prayer:'dhuhr',edge:'end'},end:{prayer:'asr'},skipIfEmpty:true},
    {id:'learn-pm',title:'التعلّم',kind:'study',start:{prayer:'asr',edge:'end'},end:{prayer:'maghrib'},skipIfEmpty:true,categoryIds:['learning']}
  ];
  const simple=data.calendarOnly&&data.planStart===launch;
  if(simple){
    periods[1]={...periods[1],kind:'work',fallback:false,categoryIds:['free-time','noon']};
    periods[2]={...periods[2],title:'التعلّم والتعليم',days:[6,0,1,2,3]};
    periods.push({id:'afternoon-rest',title:'راحة',kind:'work',days:[4,5],categoryIds:['free-time','afternoon'],start:{prayer:'asr',edge:'end'},end:{prayer:'maghrib'},skipIfEmpty:true});
  }else if(data.calendarOnly){
    periods[2].title='التعلّم والتعليم';
    const regular=[6,0,1,2,3];
    for(const block of periods)block.days=regular;
    for(const weekday of [4,5]){
      const category=weekday===4?nightCategoryIds.first:nightCategoryIds.second;
      for(const block of periods.slice(0,3)){
        const rest=block.id==='midday-rest';
        periods.push({...block,id:block.id+'-'+weekday,days:[weekday],title:rest?'علاقات':weekday===4?'أسرتي':'عائلتي',
          kind:'family',fallback:false,categoryIds:rest?Object.values(nightCategoryIds):[category]});
      }
    }
  }
  const settings = {
    familyQuarters:!!data.calendarOnly&&!simple,
    weeklyLife:simple,
    ...state.settings,
    location: data.city,
    automaticSchedule: false,
    qiyamOnly: true,
    deadlineRestBlockId: 'midday-rest',
    prayerMinutes,
    iqamahOverrides: {
      fajr: data.iqama,
      dhuhr: data.iqama,
      asr: data.iqama,
      maghrib: data.maghrib,
      isha: data.iqama,
    },
    nightSixthsFrom: '2000-01-01',
    schedules: { work: periods, rest: periods },
    recoveryDays: data.calendarOnly?[4,5]:restDays(data),
    overrides:data.light?Object.fromEntries(Array.from({length:42},(_,i)=>[shiftDate(date,i),{reduced:true}])):{},
  };
  const tasks=data.tasks.map(t=>{
    const area=areaOf(data,t);
    const fixed=t.urgentSlot||t.calendarSlot;
    return {...t,area,categoryIds:[],
      ...(simple&&!fixed&&(!t.earliest||t.earliest<launch)?{earliest:launch}:{}),
      workDaysOnly:!simple&&area==='عمل'&&!t.exact&&!t.repeat,
      allowRecovery:simple||['علم','أدب','دين'].includes(area),
      reducedPlanMinutes:t.contiguous?t.minutes:t.min||undefined,
      categoryId:area==='حر'?(t.freeWindow||'free-time'):({'دين':religionCategoryId,'عمل':'work','علم':'learning','أدب':'adab'})[area]||'',
      nightPeriod:area==='علاقات'?(simple?'any':t.familySlot||'any'):undefined};
  });
  const categories=[{id:religionCategoryId,linkedOnly:true,minPart:5},
    ...Object.values(nightCategoryIds).map(id=>({id,linkedOnly:true,title:'علاقات',builtIn:true})),
    ...['work','learning','adab',...(simple?['free-time','noon','afternoon']:[])].map(id=>({id,linkedOnly:true,title:id,minPart:data.light?1:10})),
    {id:generalCategoryId,title:'عام',name:'عام',builtIn:true,minPart:5}];
  return buildPlan({...state,settings,tasks,goals:data.goals,categories,morningForDay:d=>morningBlock(d,simple?launch:data.trainingAnchor)},
    {now,from:date,days:42,deadlineForecast:false});
}
export function dayItems(data, plan, date) {
  const day = plan.days.find((d) => d.date === date);
  if (!day) return [];
  const events = day.blocks
    .filter((b) => !b.general && b.kind !== 'family' && !['work-am','learn-pm'].includes(b.id))
    .map((b) => ({
      ...b,
      area:
        b.categoryIds?.includes('adab')?'أدب':b.kind === 'prayer' || b.kind === 'muhasaba' || b.kind === 'study'
          ? 'دين'
          : b.kind === 'training'
            ? 'صحة'
            : 'شخصي',
    }))
    .flatMap(block=>{
      if(block.id!=='midday-rest'&&block.area!=='أدب')return [block];
      return day.bookings.reduce((pieces,b)=>pieces.flatMap(piece=>{
        if(b.end<=piece.start||b.start>=piece.end)return [piece];
        return [piece.start<b.start&&{...piece,end:b.start},b.end<piece.end&&{...piece,start:b.end}].filter(Boolean);
      }),[block]);
    });
  for (const slot of day.free) {
    if (!slot.general && slot.kind !== 'family' && !['work-am','learn-pm'].includes(slot.blockId)) continue;
    if (slot.end - slot.start < 5) continue;
    const family = slot.kind === 'family';
    events.push({
      ...slot,
      id: slot.blockId + '-' + slot.start,
      free: true,
      title: family ? 'العلاقات والراحة' : slot.blockId==='learn-pm'?'وقت متاح للتعلّم':day.recovery ? 'مهام أخرى وتعويض' : 'وقت متاح للعمل',
      area: family ? 'علاقات' : slot.blockId==='learn-pm'?'علم':'عمل',
    });
  }
  for (const booking of day.bookings) {
    const task = data.tasks.find((t) => t.id === booking.taskId);
    if (!task) continue;
    events.push({ ...booking, id: booking.taskId, title: task.title, task, area: areaOf(data,task) });
  }
  return events.sort((a, b) => a.start - b.start);
}
export const loadAreas=['عمل','علم','علاقات'];
export function calendarLoad(data,plan,date){
 const day=plan.days.find(d=>d.date===date);
 const byType=new Map(),ids=new Set();
 let minutes=0,free=0;
 for(const b of day?.bookings??[]){
  const task=data.tasks.find(t=>t.id===b.taskId);
  if(!task)continue;
  const area=areaOf(data,task),duration=b.end-b.start;
  if(!loadAreas.includes(area)||duration<=0)continue;
  minutes+=duration;
  ids.add(task.id);
  byType.set(area,(byType.get(area)||0)+duration);
 }
 // A shared gap contributes to each eligible row but only once to total time.
 const spare=new Map(loadAreas.map(a=>[a,0]));
 for(const gap of day?.free??[]){
  const eligible=Array.isArray(gap.categoryIds)?gap.categoryIds:
   gap.kind==='family'?['علاقات']:gap.blockId==='learn-pm'?['علم']:
   gap.blockId==='work-am'?['عمل']:gap.general?loadAreas:[];
  const areas=loadAreas.filter(a=>eligible.includes(a));
  if(areas.length)free+=gap.end-gap.start;
  for(const area of areas)spare.set(area,spare.get(area)+gap.end-gap.start);
 }
 const share=(n,idle)=>n?Math.max(1,Math.round(100*n/(n+idle))):0;
 const rows=loadAreas.map(area=>{
  const minutes=byType.get(area)||0,percent=share(minutes,spare.get(area));
  return {area,minutes,percent,level:percent>=75?3:percent>=40?2:percent?1:0};
 });
 const kinds=[...byType.keys()].sort((a,b)=>byType.get(b)-byType.get(a));
 return {rows,kinds,count:ids.size,minutes,percent:share(minutes,free)};
}
export function balance(entries) {
  const cash = entries.reduce(
    (n, e) => n + (e.kind === 'income' ? e.amount : e.kind === 'expense' ? -e.amount : 0),
    0,
  );
  const saving = Math.round(cash * 0.3);
  return { cash, saving, investment: saving, spending: cash - 2 * saving };
}
