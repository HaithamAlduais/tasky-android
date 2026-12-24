import {Settings,Alerts} from './Settings.jsx';
import {areaOf as bookingArea} from './week.mjs';
import {Assignment,FollowUp} from './Coordination.jsx';
import {LocalPlanning} from './LocalPlanning.jsx';
import {CloudSettings,useCloud} from './Cloud.jsx';
import {RefreshCw as SyncAgenda} from 'lucide-react';
import {validateWorkflow,validateLinks,blocked,status,statuses} from './coordination.mjs';
import {areaVisuals} from './TimeViews.jsx';
import {checkStart,canStart,shortages,waitingFor,inSession,validateProgress} from './work-rules.mjs';
import {StartChoice,ReductionSheet} from './WorkSettings.jsx';
import {lighten,lightDates} from './time-budget.mjs';
import {Budget,BudgetLine,RestPanel} from './Budget.jsx';
import {CategorySettings} from './CategorySettings.jsx';
import {categoryName,categoryVisible} from './category-planning.mjs';
import {EditRecord} from './Manage.jsx';
import {DeletePanel,FindList,Trash} from './Delete.jsx';
import {occurrenceFor} from './deletion.mjs';
import {FileInput,FileOutput} from 'lucide-react';
import {Transfer} from './Transfer.jsx';
import {Next,Risk} from './Manager.jsx';
import {key as titleKey,sequence,suggestions,titleDate} from './manager.mjs';
import {transition,initializeClock,capSession} from './clock-ledger.mjs';

import {cadence,nextHabit,learnedParent,lighterToday} from './learning.mjs';
import {capture,timingHint,previousHint} from './capture.mjs';
import {timedTask} from './freedom.mjs';
import {TimeRules,Types,Habits,Track} from './Freedom.jsx';
import WirdLibrary from './WirdLibrary.jsx';
import {planLink} from './social.mjs';
import {Reference,Meeting} from './DayGuide.jsx';
import People,{refreshContacts} from './People.jsx';
import {recordContact} from '../src/relationships.mjs';

import {native,loadPhone,savePhone,schedulePhone,phoneLocation,syncWidgets} from './native.mjs';
import {useBlock} from './Focus.jsx';
import {Strip,MinuteStrip,DateStrip} from './Strip.jsx';
import {NotebookPen} from 'lucide-react';
import {useState,useEffect,useRef,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {Plus,Check,CalendarDays,BookOpen,Wallet,SlidersHorizontal,Sunrise,Sun,Sunset,Moon,CloudSun,Feather,Dumbbell,GraduationCap,BriefcaseBusiness,Heart,Users,ChevronRight,ChevronLeft,ChevronDown,Play,MapPin,Search,Leaf,Target,Flag,Utensils,Clock3,Trash2,Pencil,X,Repeat,AlarmClock,ArrowLeft,Undo2} from 'lucide-react';
import {Sheet,Icon,Seg,Field,Select,Location,HealthSettings,Daily,Period,Money,Entry,Banks,TaskDetail} from './app.jsx';
import {Focus} from './Focus.jsx';
import Reader from './Reader.jsx';
import {seed,makePlan,dateLabel,shiftDate,weekStartFor,localDay,clockLabel,num,mins,names,uid,calendarLoad,goalTree} from './model.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';

const key='tasky-calendar-independent-1';
const simpleRoutes=[['عمل','العمل'],['علم','التعلّم والتعليم'],['أخرى','أخرى']];
const routes=[['عمل','العمل'],['علم','التعلّم والتعليم'],['أدب','الأدب'],['عائلتي','علاقات'],['شخصي','شخصي'],['صحة','صحة']];
const label=v=>routes.find(r=>r[0]===v)?.[1]||v;
const taskRoute=t=>t.area==='علاقات'?'عائلتي':t.area;
const taskFields=route=>['أسرتي','عائلتي'].includes(route)?{area:'علاقات',familySlot:'any'}:{area:route,anytime:false};
const periodRoute=b=>b.id.endsWith('-rest')?'حر':b.kind==='family'?(b.title==='أسرتي'?'أسرتي':'عائلتي'):b.kind==='muhasaba'?'دين':b.kind==='study'?(b.id==='learn-pm'?'علم':'أدب'):b.kind==='work'?'عمل':null;
const glyph=b=>({fajr:Sunrise,dhuhr:Sun,asr:CloudSun,maghrib:Sunset,isha:Moon})[b.prayer]||({training:Dumbbell,muhasaba:Moon,sleep:Moon,review:Flag})[b.kind]||(b.id.endsWith('-rest')?Leaf:({'علم':GraduationCap,'عمل':BriefcaseBusiness,'أدب':Feather,'أسرتي':Heart,'عائلتي':Users})[periodRoute(b)])||Clock3;

function initial(){
 const base=seed();
 const today=localDay({location:base.city});
 return {...base,onboarded:true,demo:false,meals:2,people:[],entries:[],calendarOnly:true,goals:[],tasks:[],readAnchor:today};
}
function adaptPhone(profile){
 if(!profile.onboarded)return {...profile,meals:2,onboarded:true,demo:false,calendarOnly:true,tasks:[],goals:[],people:[],contacts:[],entries:[],selectedGoal:'',firstRun:true};
 return {...profile,freedom:true,calendarOnly:true,goals:profile.goals.map(g=>({...g,route:g.route||taskRoute(profile.tasks.find(t=>t.goalId===g.id)||{})||(g.lifeArea==='learning'?'علم':'عمل')}))};
}
function loadCalendar(){
 if(native)return adaptPhone(loadPhone());
 const raw=localStorage.getItem(key);
 if(raw==null)return initial();
 const value=JSON.parse(raw);
 if(!value||!Array.isArray(value.tasks)||!Array.isArray(value.goals))throw Error('Invalid saved agenda');
 return value
}
function restore(){
 const saved=initializeClock(loadCalendar());
 const today=localDay({location:saved.city});
 return {...saved,...lighten(saved,today,!!saved.light||lightDates(saved).includes(today)),balanced:true,freedom:true,planStart:saved.planStart||today,trainingAnchor:saved.trainingAnchor||today,readAnchor:saved.readAnchor||saved.planStart||today,weeklyQuran:true};
}
const titles={categories:'الفئات والجدولة',alerts:'الأذان والتنبيهات',cloud:'المزامنة وDot',reductions:'تخفيف العمل لفترة',rest:'راحة اليوم',budget:'ميزانية الوقت',manage:'تعديل',transfer:'تبادل الخطة',library:'الأذكار والأوراد',sleep:'النوم',gym:'تمرين الأسبوع',book:'القراءة',guide:'يوم المسلم',contacts:'العلاقات',edit:'مهمة',period:'الفترة',detail:'المهمة',reader:'القرآن والأذكار',focus:'التركيز',prefs:'الإعدادات',location:'الموقع والصلاة',health:'التغذية',daily:'تغذية اليوم',money:'المال',entry:'حركة مالية',banks:'البنوك والأشخاص',find:'بحث في التقويم',block:'الفترة'};
function dayKey(date){return new Date(date+'T12:00Z').getUTCDay()}
function noteFields(task,goal,stage){
 const rows=[['task','المهمة',task]];
 if(goal)rows.push(['goal:'+goal.id,'الهدف',goal]);
 if(stage)rows.push(['stage:'+goal.id+':'+stage.id,'المرحلة',stage]);
 return rows;
}
function Notes({rows,drafts,write,live=false}){
 const [selected,select]=useState('');
 const valueOf=([k,,item])=>drafts[k]??(typeof item.notes==='string'?item.notes:'');
 const filled=rows.filter(row=>valueOf(row).trim());
 const current=rows.find(([k])=>k===selected)||filled[0]||rows[0];
 const [id,title,item]=current;
 const [expanded,expand]=useState(live&&filled.length>0);
 return <div className="notes6">
   <button className="link6" type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
    <NotebookPen/><span>الملاحظات</span>{filled.length>0&&<small>{num(filled.length)}</small>}<ChevronDown/>
   </button>
   {expanded&&<div className="notes-body6">
    {rows.length>1&&<Strip label="ملاحظات" value={id} options={rows.map(row=>[row[0],row[1]+(valueOf(row).trim()?' •':'')])} change={select}/>}
    {id!=='task'&&<small>{item.title||title} · مشتركة بين المهام المرتبطة</small>}
    <textarea key={id} dir="auto" rows="4" aria-label={'ملاحظات '+title} placeholder={'اكتب ملاحظات '+title+'…'} value={valueOf(current)} onChange={e=>{select(id);write(id,e.target.value)}}/>
    {live&&<small>تُحفظ التغييرات تلقائيًا على الجهاز</small>}
   </div>}
 </div>;
}
function Form({data,patch,entry,today,close,message,plan,show}){
 const [manager,manage]=useState(null);
 const src=entry.item||{};
 const original=useRef(src.id?JSON.stringify(src.window?data.windows?.find(w=>w.id===src.id):data.tasks.find(t=>t.id===src.id)):null);
 const [manual,put]=useState({earliest:src.urgentSlot?.day||src.fixedDay||src.repeat?.from||today,title:'',dependsOn:'',...src});
 const simpleAreas=data.weekTargets?.['علاقات']===0;
 const visibleRoute=r=>simpleAreas&&!['عمل','علم','دين','حر',...(data.customAreas||[])].includes(r)?'أخرى':r;
 const legacyRoute=src.id?taskRoute(src):null;
 const [choice,setRoute]=useState(src.id||src.goalId||src.area?(src.id?entry.route||legacyRoute:visibleRoute(entry.route||taskRoute(src))):undefined);
 const [goalText,goalName]=useState(''),[stageText,stageName]=useState(''),[goalDue,finish]=useState(''),[stageDue,deadline]=useState('');
 const [err,fail]=useState('');
 const [links,expand]=useState(false);
 const [mode,modeSet]=useState(entry.newBlock||src.window?'window':src.anchor||src.urgentSlot?'fixed':src.anytime?'any':'auto');
 const isWindow=mode==='window',fixed=isWindow||mode==='fixed';
 const [anchor,anchorSet]=useState(src.anchor||(entry.newBlock?{start:{id:'fajr:end'},end:{id:'dhuhr'}}:null)||{start:src.urgentSlot?{id:'clock',minute:src.urgentSlot.start}:{id:'fajr:end'}});
 const [types,typesSet]=useState(src.areas||['عمل']);
 const [warning,confirmPlan]=useState('');

 const {route:rawRoute,fields,history,actual}=useMemo(()=>src.id||isWindow?
  {route:choice||'عمل',fields:{minutes:30,importance:3,goalId:'',milestoneId:''}}:
  capture({title:manual.title,tasks:data.tasks,goals:data.goals,today,earliest:manual.earliest||today,locked:manual,routeChoice:choice,person:manual.meetPerson,simpleAreas:simpleAreas||Object.keys(data.categoryRules||{}).length>0}),
  [choice,manual,isWindow,today,data.tasks,data.goals,data.categoryRules,simpleAreas]);
 const route=src.id||categoryVisible(data,taskFields(rawRoute).area)?rawRoute:'أخرى';
 const draft=useMemo(()=>({...fields,...(route!==rawRoute&&!src.id?{goalId:'',milestoneId:''}:{}),...manual}),[fields,manual,route,rawRoute,src.id]);
 const target={...draft,area:taskFields(route).area};
 const pattern=!src.id&&!isWindow&&!manual.repeat&&cadence(target,data.tasks,today);
 const previous=!src.id&&mode==='auto'&&!draft.dependsOn&&(previousHint(draft.title,data.tasks)||sequence(draft.title,data.tasks)||learnedParent(target,data.tasks));
 const timing=!src.id&&mode==='auto'&&!manual.repeat&&timingHint(draft.title);
 const pinLink=()=>{setRoute(route);put(x=>({...x,goalId:draft.goalId,milestoneId:draft.milestoneId}))};
 const change=v=>{confirmPlan('');put(x=>({...x,...v}));fail('')};
 const goal=data.goals.find(g=>g.id===draft.goalId);
 const stages=goal?.milestones||[];
 const options=data.goals.filter(g=>g.route===route);
 const days=draft.repeat?.days||[];
 const stage=stages.find(m=>m.id===draft.milestoneId);
 const deadlineAt=[draft.due,stageDue||stage?.due,goalDue||goal?.due].filter(Boolean).sort()[0];

 const [panel,choosePanel]=useState('date');
 const [estimate,estimateSet]=useState('');
 useEffect(()=>{
   if(!draft.title.trim()||mode==='window'||mode==='any'){estimateSet('');return}
   const timer=setTimeout(()=>{
    const id=src.id||'capacity-preview';
    const candidate={...draft,preferredStart:fixed?undefined:draft.preferredStart,notBeforeTime:fixed?undefined:draft.notBeforeTime,id,area:taskFields(route).area,anytime:false,due:deadlineAt,anchor:fixed?anchor:undefined,urgentSlot:undefined,fixedDay:fixed&&!draft.repeat?draft.earliest:undefined,priority:fixed||draft.urgent?3:4};
    const sample=makePlan({...data,tasks:[...data.tasks.filter(t=>t.id!==id),candidate]},today,new Date());
    const result=sample.tasks[id];
    const first=result?.bookings[0];
    const reserve=result?.bookings.filter(b=>!draft.repeat||b.occurrenceDay===first?.occurrenceDay).reduce((v,b)=>v+(b.reserveMinutes||0),0);
    const last=result?.bookings.filter(b=>!draft.repeat||b.occurrenceDay===first?.occurrenceDay).at(-1);
    const displaced=data.tasks.some(t=>t.id!==id&&sample.tasks[t.id]?.unscheduled>(plan.tasks[t.id]?.unscheduled||0));
    estimateSet(!result?'':result.unscheduled?(fixed?'هذا الوقت غير متاح':'بلا حجز · '+mins(result.unscheduled)):displaced?'يؤثر الموعد على مهام أخرى':reserve?'ضمن الحجز سعة إضافية تلقائية · '+mins(reserve):first?(first.learnedTime?'وقت تركيزك · ':'')+dateLabel(first.day,true)+' · '+clockLabel(first.start)+' – '+(last.day===first.day?'':dateLabel(last.day,true)+' · ')+clockLabel(last.end)+(deadlineAt?' · التسليم '+dateLabel(deadlineAt,true):''):'');
   },280);
   return ()=>clearTimeout(timer);
 },[deadlineAt,draft,mode,route,anchor]);
 const [notes,setNotes]=useState({});
 const noteGoal=draft.goalId==='new'?{id:'new',title:goalText}:goal;
 const noteStage=draft.milestoneId==='new'?{id:'new',title:stageText}:stage;
 const noteRows=noteFields(draft,noteGoal,noteStage);
 function submit(e){
  e.preventDefault();
  const editor=e.currentTarget.querySelector('.custom-time input');
  if(editor){
    const k=editor.getAttribute('aria-label')==='المدة بالدقائق'?'minutes':'min';
    const number=Number(editor.value);
    if(!Number.isInteger(number)||number<1||number>Number(editor.max))return fail('أدخل مدة صالحة بالدقائق');
    return submitValues({...draft,[k]:number});
  }
  submitValues(draft);
 }
 function submitValues(draft){
  if(src.id&&inSession(data,src))return fail('أنهِ جلسة التركيز قبل التعديل.');
  if(src.id&&original.current!==JSON.stringify(src.window?data.windows?.find(w=>w.id===src.id):data.tasks.find(t=>t.id===src.id)))return fail('تغيّرت المهمة، أعد فتحها قبل التعديل.');
  const partner=data.contacts?.find(p=>p.id===draft.meetPerson)?.title||draft.meetName;
  const title=draft.title.trim()||(route==='عائلتي'&&partner?'لقاء مع '+partner:'');
  if(!title)return fail(isWindow?'اكتب اسم الفترة':'اكتب اسم المهمة');
  if(draft.minutes<(draft.doneMinutes||0)||draft.min>draft.minutes)return fail('راجع المدة والحد الأدنى.');
  if(draft.due&&draft.earliest&&draft.due<draft.earliest)return fail('موعد التسليم يسبق يوم البدء.');
  if(draft.repeat&&!days.length)return fail('اختر أيام التكرار.');
  const startDay=draft.earliest||today;
  if(draft.repeat){
   const until=[draft.due,draft.repeat.until].filter(Boolean).sort()[0];
   if(until&&!days.some(d=>shiftDate(startDay,(d-dayKey(startDay)+7)%7)<=until))return fail('لا يوجد يوم تكرار بين البداية والنهاية.');
  }
  if(mode==='any'&&draft.dependsOn)return fail('للترتيب بعد مهمة أخرى اختر الجدولة التلقائية أو أزل شرط البدء.');
  if(draft.dependsOn&&data.tasks.find(t=>t.id===draft.dependsOn)?.anytime)return fail('اختر مهمة سابقة مجدولة.');
  if((mode==='any'||draft.repeat)&&data.tasks.some(t=>t.dependsOn===src.id&&src.id))return fail('توجد مهمة تنتظر هذه المهمة، عدّل ارتباطها أولًا.');
  if(fixed&&anchor.start.id==='clock'&&!Number.isInteger(anchor.start.minute))return fail('اختر ساعة البداية.');
  if(fixed&&(!draft.repeat&&startDay<today||!anchor.start||isWindow&&!anchor.end))return fail('راجع تاريخ البداية والنهاية.');
  if(isWindow){
   if(!types.length)return fail('اختر فئة واحدة على الأقل.');
   const item={...src,id:src.id||uid(),title,window:true,areas:types,anchor,earliest:startDay,repeat:draft.repeat,fixedDay:draft.repeat?undefined:startDay,due:draft.due};
   const windows=src.id?(data.windows||[]).map(w=>w.id===item.id?item:w):[...(data.windows||[]),item];
   const sample=makePlan({...data,windows,previewDays:item.repeat?366:2},startDay<today?today:startDay,new Date());
   if(sample.days.some(d=>d.issues?.includes(item.id)||d.blocks.some(b=>b.id===item.id)&&d.issues?.some(id=>windows.some(w=>w.id===id)))||!sample.days.some(d=>d.blocks.some(b=>b.id===item.id)))return fail('الفترة غير متاحة. راجع حدودها والفترات الأخرى.');
   try{entry.saveWindow?entry.saveWindow(windows):patch({windows})}catch{return fail('تعذّر حفظ الفترة.')}
   close();message('حُفظت الفترة');return;
  }
  let goals=data.goals,goalId=draft.goalId,milestoneId=draft.milestoneId;
  if(goalId==='new'){
    if(!goalText.trim())return fail('اكتب النتيجة التي تريد الوصول إليها.');
    if(options.some(g=>g.title.trim()===goalText.trim()))return fail('الهدف موجود، اختره من القائمة.');
    goalId=uid();goals=[...goals,{id:goalId,title:goalText.trim(),route,...(route==='عائلتي'&&draft.meetPerson&&draft.meetPerson!=='other'?{contactId:draft.meetPerson}:{}),due:goalDue,milestones:[]}];
  }
  if(milestoneId==='new'){
    if(!goalId||!stageText.trim())return fail('أضف اسم المرحلة.');
    if(stages.some(m=>m.title===stageText.trim()))return fail('المرحلة موجودة، اخترها من القائمة.');
    if(stageDue&&(goalDue||goal?.due)&&stageDue>(goalDue||goal.due))return fail('موعد المرحلة بعد نهاية الهدف.');
    milestoneId=uid();
    goals=goals.map(g=>g.id!==goalId?g:{...g,milestones:[...g.milestones,{id:milestoneId,title:stageText.trim(),due:stageDue}]});
  }
  const due=[stageDue||stage?.due,goalDue||goal?.due].filter(Boolean).sort()[0];
  if(due&&draft.due&&draft.due>due)return fail('الموعد يتجاوز موعد المرحلة أو الهدف.');
  const task={...draft,id:src.id||uid(),title,goalId,milestoneId,anytime:false,familySlot:undefined,...taskFields(route),priority:fixed||draft.urgent?3:4,doneMinutes:draft.doneMinutes||0};
  if(route!=='عائلتي'){delete task.meetPerson;delete task.softSkill;delete task.meetName;delete task.relation;delete task.guided;delete task.meetingReflection}
  delete task.urgentSlot;delete task.calendarSlot;delete task.fixedDay;delete task.exact;delete task.anchor;
  task.anytime=mode==='any';
  if(mode!=='auto'){delete task.preferredStart;delete task.notBeforeTime}
  if(task.notBeforeTime&&!task.earliest)task.earliest=today;
  try{checkStart(task);validateProgress(src,task)}catch(e){return fail(e.message)}
  if(fixed){task.anchor=anchor;task.exact=true;if(!task.repeat)task.fixedDay=startDay}
  try{validateWorkflow(task)}catch(e){return fail(e.message)}
  if(goalId&&goalId===goal?.id){
    const updated=goals.find(g=>g.id===goalId);
    const goalTitle=goalText.trim()||goal.title;
    if(options.some(g=>g.id!==goalId&&g.title===goalTitle))return fail('يوجد هدف بهذا الاسم.');
    const end=goalDue||goal.due;
    const existing=updated.milestones.map(m=>m.id===stage?.id?{...m,title:stageText.trim()||m.title,due:stageDue||m.due}:m);
    if(end&&existing.some(m=>m.due&&m.due>end))return fail('تنتهي إحدى المراحل بعد الهدف.');
    if(new Set(existing.map(m=>m.title)).size!==existing.length)return fail('توجد مرحلة بهذا الاسم.');
    goals=goals.map(g=>g.id===goalId?{...g,title:goalTitle,due:end,milestones:existing}:g);
  }
  if(notes.task!==undefined)task.notes=notes.task;
  if(goalId){
    const goalNote=notes['goal:'+draft.goalId],stageNote=notes['stage:'+draft.goalId+':'+draft.milestoneId];
    goals=goals.map(g=>g.id!==goalId?g:{...g,...(goalNote!==undefined?{notes:goalNote}:{}),
      milestones:g.milestones.map(m=>m.id===milestoneId&&stageNote!==undefined?{...m,notes:stageNote}:m)});
  }
  const tasks=src.id?data.tasks.map(t=>t.id===src.id?task:t):[...data.tasks,task];
  try{validateLinks({...data,tasks,goals})}catch(e){return fail(e.message)}
  const trial=makePlan({...data,tasks:tasks.filter(t=>!t.anytime),goals},today,new Date());
  const row=trial.tasks[task.id],first=row?.bookings[0];
  if(fixed&&(!first||row.unscheduled||Object.values(row.occurrences||{}).some(o=>o.unscheduled)||!task.repeat&&first.startsAt<Date.now()&&!src.id))return fail('الموعد غير متاح. راجع التاريخ والتداخل مع الصلاة أو حجز آخر.');
  if(fixed&&anchor.end&&first)task.minutes=timedTask(task,trial,first.occurrenceDay||first.day).minutes;
  const newGaps=shortages({...data,tasks},trial).filter(r=>{
    const old=plan.tasks[r.id];
    return r.id===task.id||r.missing>(r.day?old?.occurrences?.[r.day]?.unscheduled||0:old?.unscheduled||0);
  });
  if(tasks.some(t=>t.id!==task.id&&(t.anchor||t.urgentSlot)&&(trial.tasks[t.id]?.unscheduled&&!plan.tasks[t.id]?.unscheduled||newGaps.some(r=>r.id===t.id))))return fail('يتعارض مع موعد ثابت آخر.');
  if(row?.reason==='cycle')return fail('يتعارض الترتيب مع مهمة سابقة.');
  const risk=tasks.filter(t=>!t.anytime&&!t.completed&&trial.tasks[t.id]?.unscheduled&&(t.id===task.id||trial.tasks[t.id].unscheduled>(plan.tasks[t.id]?.unscheduled||0)));
  const buffer=row?.bookings.filter(b=>b.automaticReserve&&(!task.repeat||b.occurrenceDay===first?.occurrenceDay)).reduce((v,b)=>v+(b.reserveMinutes??b.minutes),0);
  const duplicate=!src.id&&tasks.some(t=>t.id!==task.id&&!t.completed&&titleKey(t.title)===titleKey(task.title)&&t.area===task.area&&t.meetPerson===task.meetPerson);
  const note=(duplicate?'توجد مهمة مطابقة غير مكتملة. ':'')+(newGaps.length?'ينقص «'+newGaps[0].title+'» '+mins(newGaps[0].missing)+' قبل '+dateLabel(newGaps[0].due,true):risk.length?'لن يتسع الوقت لكل المهام. راجع موعد «'+risk[0].title+'» · '+mins(trial.tasks[risk[0].id].unscheduled)+' بلا حجز.':buffer?'يشمل الحجز سعة إضافية تلقائية لمدة '+mins(buffer):'');
  if(note&&warning!==note){confirmPlan(note);return}
  patch({tasks,goals});close();
  if(row?.reason==='waiting'){message('حُفظت للمتابعة دون حجز وقتك');return}
  const rest=row?.bookings.find(b=>b.day===first?.day&&b.automaticReserve);
  message(task.anytime?'حُفظت ضمن مهام اليوم':rest?'حُجزت بسعة إضافية تلقائية · '+dateLabel(rest.day,true)+' · '+clockLabel(rest.start):
    first?(task.urgent&&first.day>(task.earliest>today?task.earliest:today)?'أقرب وقت متاح ':'حُجزت ')+dateLabel(first.day,true)+' · '+clockLabel(first.start):'حُفظت ضمن المهام التي تنتظر وقتًا');
 }
 function updateMeeting(fields){
  setRoute('عائلتي');
  if(fields.guided===false){
   goalName('');stageName('');finish('');deadline('');
   setNotes(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!key.includes(':new'))));
   fields={...fields,dependsOn:''};
  }
  change(fields);
 }
 function returnToTask(id){
  manage(null);
  if(id?id!==draft.meetPerson:draft.meetPerson&&draft.meetPerson!=='other'&&!data.contacts?.some(p=>p.id===draft.meetPerson))
   updateMeeting({meetPerson:id||'',meetName:'',relation:undefined,...(draft.guided?{goalId:'',milestoneId:'',guided:false}:{})});
 }
 useEffect(()=>{
  if(!manager)return;
  const back=e=>{e.preventDefault();e.stopImmediatePropagation();returnToTask()};
  window.addEventListener('baytna-back',back,true);
  window.addEventListener('cancel',back,true);
  return ()=>{window.removeEventListener('baytna-back',back,true);window.removeEventListener('cancel',back,true)};
 },[manager,data.contacts]);
 if(manager)return <People data={data} today={today} patch={patch} plan={plan} initial={manager.id} startPanel={manager.panel} returnToTask={returnToTask}/>;
 return <form className="stack quick6"  onSubmit={submit}>
  {!isWindow&&!src.id&&!draft.title&&<div className="transferLinks"><button type="button" onClick={()=>show('transfer',{mode:'in'})}><FileInput/>لصق خطة</button><button type="button" onClick={()=>show('transfer',{mode:'out'})}><FileOutput/>تصدير الأجندة</button></div>}
  <input autoFocus className="name6" required={isWindow||route!=='عائلتي'} aria-label={isWindow?'اسم الفترة':'اسم المهمة'} placeholder={isWindow?'اسم الفترة':route==='عائلتي'?'عنوان اللقاء · اختياري عند اختيار شخص':'ماذا تريد أن تنجز؟'} value={draft.title} maxLength={110} onChange={e=>change({title:e.target.value})}/>
  {!src.id&&!isWindow&&suggestions(draft.title,data.tasks).length>0&&<div className="completion7">{suggestions(draft.title,data.tasks).map(title=><button type="button" key={title} onClick={()=>change({title})}>{title}</button>)}</div>}
  {!isWindow&&<Strip label="الفئة" value={route} options={[...new Map([...(simpleAreas?simpleRoutes:routes),...[...new Set([...(data.customAreas||[]),...(Object.keys(data.categoryRules||{}).length?['أخرى']:[])])].map(a=>[a,a]),...(route==='دين'||route==='حر'||(simpleAreas&&src.id&&route===legacyRoute)?[[route,label(route)]]:[])])].filter(([id])=>id===route&&src.id||categoryVisible(data,taskFields(id).area)).map(([id,t])=>{const area=taskFields(id).area;const name=categoryName(data,area);return [id,name!==area?name:({'عمل':'عمل','علم':'تعلّم','أدب':'أدب','عائلتي':'علاقاتي'})[id]||t]})} change={v=>{setRoute(v);if(v===route)return;put(x=>{const {goalId,milestoneId,meetPerson,relation,meetName,softSkill,...rest}=x;return {...rest,...(src.id?{goalId:'',milestoneId:''}:{}),guided:false}});confirmPlan('');fail('');finish('');deadline('');goalName('');stageName('')}}/>}
  {!entry.newBlock&&!(src.id&&isWindow)&&<Strip label="الجدولة" value={mode} options={[[ 'auto','تلقائي'],['fixed','محدّد'],['any','خلال اليوم'],['window','فترة']].filter(([k])=>!src.id||Boolean(src.window)===(k==='window'))} change={k=>{modeSet(k);fail('');confirmPlan('');if(k==='window'&&!anchor.end)anchorSet({...anchor,end:{id:'dhuhr'}})}}/>}
  {mode==='auto'&&<StartChoice draft={draft} change={change}/>}
  {pattern&&!timing&&<button type="button" className="suggest60" onClick={()=>{const from=draft.earliest>pattern.next?draft.earliest:pattern.next;change({earliest:from,repeat:{days:pattern.days,from}})}}><Repeat/>تكررت ٣ مرات · اجعلها {pattern.label}</button>}
  {!src.id&&!timing&&!isWindow&&draft.earliest===today&&titleDate(draft.title,today)>today&&!draft.due&&<button className="suggest60" type="button" onClick={()=>change({earliest:titleDate(draft.title,today)})}>البدء {dateLabel(titleDate(draft.title,today),true)}</button>}
  {previous&&<button type="button" className="suggest60" onClick={()=>change({dependsOn:previous.id})}><ArrowLeft/>ربط بعد إنجاز {previous.title}</button>}
  {timing&&<button type="button" className="suggest60" onClick={()=>{
   const slot=timing.start&&plan.days.find(d=>d.date===today)?.blocks.find(b=>b.prayer===timing.start.id.split(':')[0]);
   const earliest=titleDate(draft.title,today)||(slot&&draft.earliest===today&&slot.end<=Number(new Intl.DateTimeFormat('en-GB',{timeZone:data.city.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(new Date()).split(':').reduce((n,v)=>n*60+Number(v),0))?shiftDate(today,1):draft.earliest);
   if(timing.start){modeSet('fixed');anchorSet({start:timing.start})}
   change({earliest,...(timing.days?{repeat:{days:timing.days,from:earliest}}:{})});
  }}><Repeat/>اعتماد {timing.label}</button>}
  {isWindow&&<Types custom={data.customAreas} value={types} change={typesSet}/>}
  {fixed&&<><DateStrip label="تبدأ من" optional={false} today={today} value={draft.earliest||today} change={earliest=>change({earliest,...(draft.repeat?{repeat:{...draft.repeat,from:earliest}}:{})})}/><TimeRules anchor={anchor} write={anchorSet} window={isWindow}/></>}
  {!isWindow&&<>
  {route==='عائلتي'&&<Meeting data={data} draft={draft} change={updateMeeting} manage={(id,panel)=>manage({id,panel})} adopt={(suggestion,person)=>{
    const link=planLink(options,suggestion,person?.id);
    goalName(link.goalId==='new'?suggestion.goal:'');stageName(link.milestoneId==='new'?suggestion.stage:'');
    finish('');deadline('');change({...link,guided:true,dependsOn:''});expand(true);
  }}/>}
  {!(fixed&&anchor.end)&&<MinuteStrip label="المدة بالدقائق" value={draft.minutes} change={minutes=>change({minutes})}/>}
  {!src.id&&draft.title.trim()&&<button type="button" className="auto61" aria-label="تعديل الأولوية" onClick={e=>{const d=e.currentTarget.form.querySelector('.settings61');choosePanel('order');d.open=true;d.scrollIntoView({block:'nearest'})}}>
   <SlidersHorizontal/>أولوية {num(draft.importance)}{draft.urgent?' · عاجلة':''}{draft.contiguous?' · متصلة':''}{draft.dependsOn?' · مرتبطة':''}{!manual.minutes&&(actual?' · من وقت تركيزك':history?' · المدة من سجلك':'')}</button>}
  <button type="button" className="link6" aria-expanded={links} onClick={()=>expand(!links)}><Target/><span>{goal?.title||goalText||'ربط بهدف أو مرحلة'}{stage&&<small>{stage.title}</small>}</span><ChevronDown/></button>
  {links&&<div className="stack sub6">
    <Field label="الهدف البعيد"><Strip addLabel="إضافة هدف" label="الهدف البعيد" value={draft.goalId} options={[[ '', 'مهمة مستقلة'],['new','＋ هدف جديد'],...options.map(g=>[g.id,g.title])]} change={goalId=>{setRoute(route);put(x=>{const {milestoneId,...rest}=x;return {...rest,goalId,...(src.id?{milestoneId:''}:{}),dependsOn:'',guided:false}});confirmPlan('');fail('');finish('');deadline('');goalName('');stageName('')}}/></Field>
    {draft.goalId==='new'&&<><input autoFocus placeholder="مثلاً الوصول إلى ١٠٬٠٠٠ مشترك" aria-label="اسم الهدف" value={goalText} onChange={e=>{pinLink();goalName(e.target.value)}}/><DateStrip label="موعد الهدف" today={today} value={goalDue} change={v=>{pinLink();finish(v)}}/></>}
    {draft.goalId&&<Field label="المرحلة القريبة"><Strip addLabel="إضافة مرحلة" label="المرحلة القريبة" value={draft.milestoneId} options={[[ '', 'دون مرحلة'],['new','＋ مرحلة جديدة'],...stages.map(s=>[s.id,s.title])]} change={milestoneId=>{setRoute(route);change({goalId:draft.goalId,milestoneId,dependsOn:''});deadline('');stageName('')}}/></Field>}
    {goal&&<details><summary>تعديل الهدف{stage?' والمرحلة':''}</summary><div className="stack">
      <Field label="الهدف البعيد"><input maxLength={100} placeholder={goal.title} value={goalText} onChange={e=>{pinLink();goalName(e.target.value)}}/></Field>
      <DateStrip label="موعد الهدف" today={today} value={goalDue||goal.due} change={v=>{pinLink();finish(v)}} optional={false}/>
      {stage&&<><Field label="المرحلة القريبة"><input maxLength={90} placeholder={stage.title} value={stageText} onChange={e=>{pinLink();stageName(e.target.value)}}/></Field>
      <DateStrip label="موعد المرحلة" today={today} value={stageDue||stage.due} change={v=>{pinLink();deadline(v)}} optional={false}/></>}
      <small>ينعكس التعديل على جميع المهام المرتبطة.</small>
    </div></details>}
    {draft.milestoneId==='new'&&<><input autoFocus placeholder="مثلاً إطلاق النسخة الأولى" aria-label="اسم المرحلة" value={stageText} onChange={e=>{pinLink();stageName(e.target.value)}}/><DateStrip label="موعد المرحلة" today={today} value={stageDue} change={v=>{pinLink();deadline(v)}}/></>}
  </div>}
  {(mode==='auto'&&!draft.repeat||draft.gate||draft.owner||draft.hold)&&<Assignment {...{draft,change,data,today}}/>}
  <Notes rows={noteRows} drafts={notes} write={(id,v)=>{if(id!=='task')pinLink();setNotes(prev=>({...prev,[id]:v}))}}/>
  </>}
  <details className="settings61" key={String(isWindow)} open={isWindow||!!src.repeat}><summary>{isWindow?'التكرار والنهاية':draft.repeat?'تكرار · '+num(days.length)+' أيام':draft.due?'التسليم · '+dateLabel(draft.due,true):'الموعد والتكرار والأولوية'}</summary><div className="stack sub6">
   {!isWindow&&<Seg value={panel} options={[[ 'date','الموعد'],['order','الترتيب'],['split','التقسيم']]} change={choosePanel}/>}
   {(isWindow||panel==='date')&&<>
   {!fixed&&<DateStrip label="تبدأ من" optional={false} today={today} value={draft.earliest||today} change={earliest=>change({earliest,...(draft.repeat?{repeat:{...draft.repeat,from:earliest}}:{})})}/>
  }
   <DateStrip label={isWindow?"آخر يوم":"التسليم"} today={today} value={draft.due} change={due=>change({due})}/>
   <Strip label="التكرار" value={!!draft.repeat} options={[[false,'مرة واحدة'],[true,'تكرار']]} change={v=>change({repeat:v?{days:[0,1,2,3,4,5,6],from:draft.earliest||today}:undefined})}/>
   {draft.repeat&&<DateStrip label="نهاية التكرار" today={today} value={draft.repeat.until} change={until=>change({repeat:{...draft.repeat,until:until||undefined}})}/>}
   {draft.repeat&&<div className="seg strip">{[6,0,1,2,3,4,5].map(n=><button type="button" key={n} aria-label={names[n]} aria-pressed={days.includes(n)} onClick={()=>change({repeat:{...draft.repeat,days:days.includes(n)?days.filter(d=>d!==n):[...days,n]}})}>{['أحد','اثن','ثلا','أرب','خمي','جمع','سبت'][n]}</button>)}</div>}
   </>}
   {!isWindow&&panel==='order'&&<>
   <div className="field"><span>الأولوية</span><Seg value={draft.importance} options={[1,2,3,4,5].map(n=>[n,num(n)])} change={importance=>change({importance})}/></div>
   <Strip label="الاستعجال" value={!!draft.urgent} options={[[false,'عادية'],[true,'عاجلة']]} change={urgent=>change({urgent})}/>
   {draft.urgent&&!fixed&&route==='عمل'&&<small>يستخدم تاسكي السعة الإضافية تلقائيًا عند الحاجة.</small>}
   <Field label="تبدأ بعد"><Strip label="تبدأ بعد" value={draft.dependsOn||''} options={[[ '', 'بلا شرط'],...data.tasks.filter(t=>t.id!==draft.id&&!t.anytime&&!t.repeat).map(t=>[t.id,t.title])]} change={dependsOn=>change({dependsOn})}/></Field>
   </>}
   {!isWindow&&panel==='split'&&<>
   <Strip label="التقسيم" value={!!draft.contiguous} options={[[false,'قابلة للتقسيم'],[true,'متصلة']]} change={contiguous=>change({contiguous})}/>
   <MinuteStrip label="الحد الأدنى بالدقائق" value={draft.min} change={min=>change({min:min||undefined})} optional max={draft.minutes} presets={[5,10,15,20,30]}/>

   </>}
  </div></details>

  {warning&&<p role="status">{warning}</p>}
  {err&&<p role="alert">{err}</p>}
  <footer className="save6">{estimate&&!warning&&!err&&<small className="estimate60" role="status">{estimate}</small>}<button className="primary"><Check/>{isWindow?"حفظ الفترة":warning?"حفظ رغم التنبيه":"حفظ المهمة"}</button></footer>

 </form>
}
function identity(data,t){
 const goal=data.goals.find(g=>g.id===t.goalId);
 const stage=goal?.milestones.find(s=>s.id===t.milestoneId);
 return [goal?.title,stage?.title].filter(Boolean).join(' · ');
}
function relatedNotes(data,t){
 const goal=data.goals.find(g=>g.id===t.goalId);
 const stage=goal?.milestones.find(m=>m.id===t.milestoneId);
 return [t.notes,goal?.notes,stage?.notes].filter(v=>typeof v==='string'&&v.trim()).join(' ');
}
function CalendarOnly({boot}){
 const [data,store]=useState(boot),[time,tick]=useState(()=>new Date());

 useBlock(data.activeSession,data.areaBlocks?.[data.activeSession?.area]||data.blocked);
 const today=localDay({location:data.city},time);
 const [date,move]=useState(today),[view,switchView]=useState('day'),[sheet,open]=useState(data.firstRun?{type:'location'}:null),[toast,message]=useState(''),[query,search]=useState('');
 const [findTab,tabChange]=useState('task');
 const [volatile,warn]=useState(false);
 const [deleting,confirmDelete]=useState(null),[undo,setUndo]=useState(null);
 useEffect(()=>{
  if(!undo)return;
  if(data!==undo.after){setUndo(null);return}
  const timer=setTimeout(()=>setUndo(null),10000);
  return ()=>clearTimeout(timer);
 },[undo,data]);
 function persistChange(next){
  if(native){if(!savePhone(next))throw Error('save')}
  else localStorage.setItem(key,JSON.stringify(next));
  store(next);
 }
 function commitDelete(next){
  if(!deleting||deleting.source!==data)throw Error('stale');
  validateLinks(next);
  persistChange(next);
  setUndo({before:data,after:next});message('');open(null);confirmDelete(null);
 }


 const start=weekStartFor(view==='month'?date.slice(0,7)+'-01':date,6);
 const plan=useMemo(()=>makePlan({...data,tasks:data.tasks.filter(t=>!t.anytime)},start,time),[data.tasks,data.goals,data.city,data.iqama,data.maghrib,data.light,data.lightDay,data.lightDays,data.workReductions,data.balanced,data.weekTargets,data.dailyLimit,data.restFloor,data.monthCaps,data.dailyCaps,data.customAreas,data.categoryRules,data.trainingAnchor,data.windows,data.sleepGoal,data.records,data.training,data.focusDays,data.activeSession,start,time]);
 const day=plan.days.find(d=>d.date===date);
 const light=lightDates(data).includes(today);
 const recover=useMemo(()=>date===today&&!light&&!data.activeSession&&lighterToday(plan,today,()=>makePlan({...data,lightDay:today},start,time)),[date,light,plan,today,data.activeSession]);
 const habit=useMemo(()=>date===today&&nextHabit(data.tasks,today),[date,today,data.tasks]);
 const priorDay=useRef(today);
 useEffect(()=>{if(date===priorDay.current)move(today);priorDay.current=today},[today]);
 const [h,m]=new Intl.DateTimeFormat('en-GB',{timeZone:data.city.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(time).split(':').map(Number);
 const now=h*60+m;
 const patch=fields=>{
   const at=Date.now();
   store(d=>transition(d,fields,at));
   if(Object.hasOwn(fields,'activeSession'))tick(new Date(at));
 };
 useEffect(()=>{
   const session=data.activeSession;
   if(!session?.runningSince)return;
   const check=()=>{
    const next=capSession(data,Date.now());
    if(next!==session)patch({activeSession:next});
   };
   check();
   const due=session.stopAt-Date.now();
   const timer=due>0&&Number.isFinite(due)?setTimeout(check,due+15):null;
   window.addEventListener('baytna-resume',check);
   return()=>{clearTimeout(timer);window.removeEventListener('baytna-resume',check)};
 },[data.activeSession,data.city,data.iqama,data.maghrib,plan]);
 const [access,permission]=useState(()=>native?.notificationPermissionStatus?.());
 const [alarm,alarmState]=useState(()=>native?.alarmPermissionStatus?.());
 useEffect(()=>{
   if(!native)return;
   const resume=()=>{tick(new Date());permission(native.notificationPermissionStatus());alarmState(native.alarmPermissionStatus())};
   const gps=e=>{const city=phoneLocation(e.detail,data.city);if(city)patch({city});else message('تعذّر تحديد الموقع. اختر المدينة يدويًا.')};
   const widgets=()=>syncWidgets(profile=>store(adaptPhone(profile)));
   window.addEventListener('baytna-resume',resume);
   window.addEventListener('baytna-notification-permission',resume);
   window.addEventListener('baytna-device-location',gps);
   window.addEventListener('baytna-widget-sync',widgets);
   return ()=>{
     window.removeEventListener('baytna-resume',resume);
     window.removeEventListener('baytna-notification-permission',resume);
     window.removeEventListener('baytna-device-location',gps);
     window.removeEventListener('baytna-widget-sync',widgets);
   };
 },[data.city]);
 useEffect(()=>{
   if(!native)return;
   const timer=setTimeout(()=>{try{if(schedulePhone(data,time)===false&&data.reminders)message('تحقق من أذونات التنبيهات')}catch{message('تعذرت جدولة التنبيهات')}},450);
   return()=>clearTimeout(timer);
 },[data,time,access,alarm]);
 useEffect(()=>{document.documentElement.dataset.theme=data.theme;try{if(native){if(!savePhone(data))throw Error('storage')}else localStorage.setItem(key,JSON.stringify(data));warn(false)}catch{warn(true)}},[data]);
 useEffect(()=>{
   let timer;
   function minute(){const at=Date.now();tick(new Date(at));timer=setTimeout(minute,60030-at%60000)}
   timer=setTimeout(minute,60030-Date.now()%60000);
   return()=>clearTimeout(timer)
 },[]);
 useEffect(()=>{if(toast){const id=setTimeout(()=>message(''),3500);return()=>clearTimeout(id)}},[toast]);
 const close=()=>{if(data.firstRun)patch({firstRun:false});open(sheet?.back||null)};
 const show=(type,args={})=>{message('');
   if(type==='find'){tabChange(args.tab||'task');search('')}
   const backToList=sheet?.type==='find'&&['edit','manage','detail','contacts'].includes(type);
   open({type,...args,...((backToList||sheet?.type==='period'&&['reader','guide'].includes(type)||sheet?.type==='library'||sheet?.type==='prefs')?{back:sheet}:{})})};
 const cloud=useCloud(data,persistChange,sheet,show);
 const manage=(kind,item,goalId)=>{
   if(kind==='task'){
    if(item.relationship?.personId)show('contacts',{initial:item.relationship.personId});
    else show('edit',{item,day:goalId});
   }else if(kind==='block')show('edit',{item:item||{title:query.trim(),earliest:today},newBlock:!item});
   else show('manage',{kind,item,goalId,initial:item?'':query.trim()});
 };
 const ask=target=>{
   const t=target.kind==='task'?data.tasks.find(t=>t.id===target.id):null;
   const day=t?.repeat?occurrenceFor(t,target.day||today,plan):undefined;
   confirmDelete({source:data,target:{...target,day}});
 };
 const shared={data,today,day:sheet?.day||date,plan,patch,close,message,show};
 const add=(route='عمل',extra={})=>{const first=[date,today].sort().at(-1);show('edit',{route,day:first,item:{earliest:first,...extra}})};
 const detail=(task,when=date)=>show('detail',{task,day:task.repeat?when:today});
 useEffect(()=>{
   if(!native)return;
   const navigate=()=>{
     if(!location.hash)return;
     const [dest,q]=location.hash.slice(1).split('?'),params=new URLSearchParams(q);
     history.replaceState(null,'',location.pathname);
     const [id,when]=(params.get('task')||'').split('~');
     const task=data.tasks.find(t=>String(t.id)===id);
     const day=params.get('day')||today;
     move(day);
     if(task)detail(task,when||day);
     else if(dest==='finance')show('money');
     else if(dest==='worship'||dest==='muhasaba'){
       const prayer=params.get('prayer');
       const event=makePlan(data,day,time).days[0]?.blocks.find(b=>prayer&&prayer!=='qiyam'?b.prayer===prayer:b.kind==='muhasaba');
       if(event)show('period',{event,day});
     }else if(dest==='quran')show('reader',{day});
   };
   navigate();window.addEventListener('hashchange',navigate);return()=>window.removeEventListener('hashchange',navigate);
 },[data,today]);
 const byId=new Map(data.tasks.map(t=>[t.id,t]));
 const segments=[...(day?.blocks||[]),...(day?.bookings||[]).filter(t=>!day.blocks.some(b=>t.start>=b.start&&t.start<b.end)).map(t=>({...t,id:t.taskId,single:true}))].sort((a,b)=>a.start-b.start);
 const current=segments.find(b=>date===today&&b.start<=now&&now<b.end);
 const anytime=data.tasks.filter(t=>t.anytime&&!t.completed&&(!t.repeat||!t.due||date<=t.due)&&(t.repeat||date===(t.earliest||today)||date===today&&t.earliest<=today)&&(!t.earliest||date>=t.earliest)&&(!t.repeat||t.repeat.days.includes(dayKey(date))&&date>=t.repeat.from&&(!t.repeat.until||date<=t.repeat.until)&&!t.skippedOccurrences?.includes(date)&&!t.occurrenceProgress?.[date]?.completedDay));
 const risks=shortages(data,plan);
 const tracking=data.tasks.filter(t=>!t.completed&&(blocked(t,data,today)||t.gate||t.owner));
 const pending=data.tasks.filter(t=>!t.completed&&!t.anytime&&(plan.tasks[t.id]?.unscheduled||risks.some(r=>r.id===t.id)));
 const upcoming=segments.find(b=>b.prayer&&(date!==today||b.start>now));
 function shift(n){
  if(view==='month'){const d=new Date(date.slice(0,7)+'-01T12:00Z');d.setUTCMonth(d.getUTCMonth()+n);move(d.toISOString().slice(0,10))}
  else move(shiftDate(date,n*(view==='week'?7:1)));
 }
 const drag=useRef(null);
 const swipe={
  onTouchStart:e=>{drag.current=e.touches[0]},
  onTouchEnd:e=>{
   const t=e.changedTouches[0],a=drag.current;
   drag.current=null;
   if(a&&Math.abs(t.clientX-a.clientX)>55&&Math.abs(t.clientY-a.clientY)<40)shift(Math.sign(t.clientX-a.clientX));
  }
 };
 function row(t,b){
  if(!t)return null;
  const waiting=inSession(data,t)||waitingFor(data,t,today,plan)||(!t.repeat||date===today)&&!canStart(t,today,now);
  const occurrence=b?.occurrenceDay||date;
  const partial=t.repeat?t.occurrenceProgress?.[occurrence]?.doneMinutes:t.doneMinutes;
  return <div className="task6" key={t.id+'-'+b?.start}>
   <button className="check6" disabled={!!waiting||!!t.repeat&&occurrence>today} aria-label={'إتمام '+t.title} onClick={()=>{
    if(t.relationship?.personId){
      patch(refreshContacts(data,recordContact(data.contacts,t.relationship.personId,today),today));message('سُجّل التواصل وتجدّد الموعد');return;
    }
    const timed=timedTask(t,plan,occurrence);
    const n=recordTaskMinutes(timed,t.repeat?occurrence:undefined,timed.minutes,today);
    if(t.meetPerson&&data.contacts?.some(p=>p.id===t.meetPerson)){
      patch(refreshContacts(data,recordContact(data.contacts,t.meetPerson,today),today,data.tasks.map(x=>x.id===t.id?n:x)));message('سُجّل اللقاء');return
    }
    patch({tasks:data.tasks.map(x=>x.id===t.id?n:x)});message('أُنجزت '+t.title)
   }}><Check/></button>
   <button className="tasktext6" onClick={()=>detail(t,occurrence)}>
    <span>{t.title}{b?.learnedTime&&<small>وقت تركيزك</small>}{b?.automaticReserve?<small>سعة إضافية</small>:b?.borrowedMinutes>0?<small>تبادل</small>:null}{t.urgent&&<small className="urgent6">عاجلة</small>}{t.repeat&&<Repeat/>}{relatedNotes(data,t)&&<NotebookPen aria-label="توجد ملاحظات"/>}</span>
    {identity(data,t)&&<small>{identity(data,t)}</small>}
   </button>
   <button className="length6" onClick={()=>detail(t,occurrence)}>{b&&<bdi>{clockLabel(b.start)}</bdi>}<small>{mins(b?.minutes||t.minutes-(partial||0))}</small></button>
  </div>
 }
 const openPeriod=b=>{
   if(b.custom){const item=data.windows.find(w=>w.id===b.id);return item?.categoryRule?show('categories',{selected:item.categoryRule}):show('edit',{item});}
   if(b.kind==='prayer'||b.kind==='training'||b.kind==='muhasaba'||b.kind==='sleep'||b.kind==='review')show('period',{event:b,day:date});
   else add(periodRoute(b)||'عمل',b.id.endsWith('-rest')?{freeWindow:b.id==='midday-rest'?'noon':'afternoon'}:{});
 };
 const monthWeeks=view==='month'?Math.ceil((new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getUTCDate()+(dayKey(date.slice(0,7)+'-01')+1)%7)/7):1;
 const allDays=Array.from({length:monthWeeks*7},(_,i)=>shiftDate(start,i));
 const weekGrid=useRef(null);
 useEffect(()=>{
  const grid=weekGrid.current;
  if(!grid)return;
  const focusHour=allDays.includes(today)?Math.max(5,now/60-2):6;
  grid.scrollTop=Math.min(grid.scrollHeight-grid.clientHeight,grid.scrollHeight*focusHour/24);
 },[view,start]);
 const overview=view!=='day';
 const changeView=v=>{
  if(v===view&&v==='day')move(today);
  switchView(v);
  window.scrollTo(0,0);
 };
 const [hiddenDots,hideDots]=useState([]);
 const toggleDots=area=>hideDots(old=>old.includes(area)?old.filter(a=>a!==area):[...old,area]);
 const getLoads=s=>calendarLoad(data,plan,s).rows;
 const selectDay=s=>{
  move(s);
  if(view!=='day')requestAnimationFrame(()=>{
   const panel=document.querySelector('.agenda6');
   panel?.scrollIntoView({block:'start'});
  });
 };
 const goal=sheet?.task&&data.goals.find(g=>g.id===sheet.task.goalId);
 const path=goal?.milestones?.find(s=>s.id===sheet?.task?.milestoneId);
 const deleteTask=sheet?.type==='detail'?sheet.task:sheet?.type==='edit'&&sheet.item?.id&&!sheet.item.window?sheet.item:null;
 const targetTrash=sheet?.type==='manage'&&sheet.item?<Trash ask={ask} kind={sheet.kind} item={sheet.item} goalId={sheet.goalId}/>:
  sheet?.type==='edit'&&sheet.item?.window?<Trash ask={ask} kind="block" item={sheet.item}/>:deleteTask&&<Trash ask={ask} item={deleteTask} day={sheet.day}/>;
 const manageTitle=sheet?.type==='manage'?({area:sheet.item?'تعديل الفئة':'فئة جديدة',stage:sheet.item?'تعديل المرحلة':'مرحلة جديدة',goal:sheet.item?'تعديل الهدف':'هدف جديد'})[sheet.kind]:null;
 const caption=new Intl.DateTimeFormat('ar-EG',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date));
 const chips=<div className={'days6 '+view} style={{'--weeks':monthWeeks}}>
  {view==='month'&&[6,0,1,2,3,4,5].map(i=><small key={i}>{names[i].slice(2,5)}</small>)}
   {allDays.map(s=>{
    const rows=view==='day'?[]:getLoads(s).filter(r=>!hiddenDots.includes(r.area));
    const events=view==='month'?plan.days.find(d=>d.date===s).bookings.flatMap(b=>{
     const t=byId.get(b.taskId);
     if(!t)return [];
     const area=bookingArea(data,t);
     return hiddenDots.includes(area)?[]:[{...b,title:t.title,color:areaVisuals[area]?.color||'var(--muted)'}];
    }):[];
    return <button key={s} data-date={s} aria-pressed={s===date} data-current={s===today} className={view==='month'&&s.slice(0,7)!==date.slice(0,7)?'outside':''} aria-label={[dateLabel(s),...rows.filter(r=>r.minutes).map(r=>r.area+" "+mins(r.minutes))].join(" · ")} onClick={()=>selectDay(s)}>
    {view!=='month'&&<small>{['أحد','اثن','ثلا','أرب','خمي','جمع','سبت'][dayKey(s)]}</small>}
    <b>{num(+s.slice(-2))}</b>
    {view!=='day'&&<span className="load-dots" data-empty={!rows.some(r=>r.level)} aria-hidden="true">{rows.map(r=><span key={r.area} data-area={r.area} style={{color:areaVisuals[r.area].color}}>{[1,2,3].map(k=><i key={k} className={k<=r.level?'lit':''}/>)}</span>)}</span>}
    {events.length>0&&<span className="month-events">
     {events.slice(0,2).map(b=><span key={b.taskId+b.start} style={{'--tint':b.color}} title={clockLabel(b.start)+' · '+b.title}><bdi>{clockLabel(b.start)}</bdi>{b.title}</span>)}
     {events.length>2&&<small className="more-wide" dir="ltr">+{num(events.length-2)}</small>}
     {events.length>1&&<small className="more-tight" dir="ltr">+{num(events.length-1)}</small>}
    </span>}
  </button>})}
 </div>;
 return <div className="only" data-view={view}>
  <header className="bar6"><div>
    <button className="logo6" onClick={()=>{move(today);changeView('day')}}><i><Check/></i>Tasky</button>
    <div className="bar-tools">
      <button className="icon sync-agenda" aria-label="مزامنة من الويب" title="مزامنة من الويب" aria-busy={cloud.busy} onClick={async()=>{
       if(!cloud.device||cloud.remote){show('cloud');return}
       const status=await cloud.run('download');
       if(status)message(status);
      }}><SyncAgenda/></button>

      <Icon icon={BookOpen} label="الأذكار والأوراد" action={()=>show('library',{day:date})}/>
      <Icon icon={Search} label="بحث في التقويم" action={()=>show('find')}/>

      <Icon icon={Wallet} label="المال" action={()=>show('money')}/>
      <Icon icon={SlidersHorizontal} label="الإعدادات" action={()=>show('prefs')}/>
    </div>
  </div></header>
  <LocalPlanning data={data} busy={!!sheet||!!deleting} review={batch=>show('transfer',{mode:'in',batch})}/>
  {cloud.device&&(cloud.remote||cloud.message||cloud.pending||cloud.meta.reviewAvailable)&&<button className="line sync-notice" onClick={()=>show('cloud')}>{cloud.remote?'تغييرات على جهازين · مراجعة':cloud.message||'مقترح من Dot بانتظار مراجعتك'}<ChevronLeft/></button>}
  <main className="layout6">
    <aside className="dates6">
      <div className="date-nav6">
        <button onClick={()=>changeView(view==='month'?'day':'month')}>{caption}<ChevronDown/></button>
        <div><Icon icon={ChevronRight} label="السابق" action={()=>shift(-1)}/><Icon icon={ChevronLeft} label="التالي" action={()=>shift(1)}/></div>
      </div>
      <Seg options={[[ 'day','اليوم'],['week','الأسبوع'],['month','الشهر']]} value={view} change={changeView}/>
      <div className="calendar-surface" {...swipe}>{chips}</div>
      {view==='week'&&<div className="week-scroll" ref={weekGrid} {...swipe}><div className="week60">
       <aside aria-hidden="true" className="hours-axis">{Array.from({length:24},(_,h)=><span key={h}>{num(h)}</span>)}</aside>
       {allDays.map(d=>{
       const column=plan.days.find(x=>x.date===d);
       return <div key={d} data-selected={d===date} onClick={e=>{if(e.target===e.currentTarget)selectDay(d)}}>
        {d===today&&<i className="week-now" style={{top:now/14.4+'%'}}/>}
        {[...column.blocks,...column.bookings].map(b=>{
        const task=byId.get(b.taskId);
        const area=task&&bookingArea(data,task);
        if(hiddenDots.includes(area))return null;
        return <button data-area={area} type="button" key={(b.id||b.taskId)+b.start} aria-label={dateLabel(d)+' '+(b.title&& !b.taskId?b.title:b.taskTitle)+' '+clockLabel(b.start)}
         data-kind={b.prayer?'prayer':b.taskId?'task':'block'} title={(task?.title||b.title)+' · '+clockLabel(b.start)+' – '+clockLabel(b.end)}
         style={{backgroundColor:areaVisuals[area]?.color,top:b.start/14.4+'%',height:(b.end-b.start)/14.4+'%'}}
         onClick={()=>{move(d);if(b.taskId)detail(byId.get(b.taskId),b.occurrenceDay||d);else if(b.custom){const item=data.windows.find(w=>w.id===b.id);if(item?.categoryRule)show('categories',{selected:item.categoryRule});else show('edit',{item});}else show('period',{day:d,event:b})}}>
          {b.end-b.start>=18&&<span>{task?.title||b.title}</span>}{b.end-b.start>=50&&<bdi>{clockLabel(b.start)}</bdi>}</button>})}</div>
      })}</div></div>}
      {view!=='day'&&<div className="legend6" role="group" aria-label="فلتر نقاط التقويم">{getLoads(date).map(({area,minutes})=>{
       const {Icon,color}=areaVisuals[area];
       return <button key={area} data-area={area} aria-pressed={!hiddenDots.includes(area)} onClick={()=>toggleDots(area)} style={{'--badge':color}}>
        <Icon size={15} aria-hidden="true"/><span>{area}</span><bdi>{mins(minutes)}</bdi>
       </button>
      })}</div>}
      <div className="meta6"><button onClick={()=>show('location')}><MapPin/>{data.city.title}</button>
        {upcoming&&<button onClick={()=>openPeriod(upcoming)}>{upcoming.title} <bdi>{clockLabel(upcoming.start)}</bdi></button>}
      </div>
    </aside>
    <section className="agenda6" key={date}>
      <div className="date6"><h1>{dateLabel(date)}</h1>{overview&&<button onClick={()=>window.scrollTo(0,0)}>{view==='month'?'الشهر':'الأسبوع'} ↑</button>}{!overview&&(date===today?<small>اليوم</small>:<button onClick={()=>move(today)}>اليوم</button>)}</div>
      {date===today&&<Next {...{data,plan,today,now,patch,show,add}}/>}
      {date!==today&&<Habits {...{data,day:date,show}}/>}
      {date===today&&<BudgetLine {...{data,today,plan,show,now}}/>}
      {recover>0&&<button className="alert6" onClick={()=>patch(lighten(data,today,true))}><Leaf/>خفّف اليوم فقط · وفّر {mins(recover)}<ChevronLeft/></button>}
      {habit&&data.dismissedHabit!==habit.task.id&&<div className="row habit62"><button onClick={()=>{
       const {task,pattern}=habit;
       add(taskRoute(task),{title:task.title,area:task.area,minutes:task.minutes,importance:task.importance||3,contiguous:!!task.contiguous,anytime:!!task.anytime,min:task.min,meetPerson:task.meetPerson,earliest:pattern.next,repeat:{from:pattern.next,days:pattern.days}});
      }}><Repeat/>تكرار «{habit.task.title}» {habit.pattern.label}؟</button><Icon icon={X} label="تجاهل الاقتراح" action={()=>patch({dismissedHabit:habit.task.id})}/></div>}
      {risks.length>0&&<details className="risks78"><summary>{risks[0].title} · ينقص {mins(risks[0].missing)}{risks.length>1?' · +'+num(risks.length-1):''}</summary>
      {risks.map(r=><button key={JSON.stringify([r.id,r.day])} className="line" onClick={()=>detail(byId.get(r.id),r.day||today)}>{r.title}<small>{dateLabel(r.due,true)} · ينقص {mins(r.missing)}</small></button>)}</details>}
      {date===today&&tracking.length>0&&<details className="tracking"><summary>المتابعة · {num(tracking.length)}</summary>
       {tracking.map(t=><button key={t.id} className="line" onClick={()=>detail(t,today)}><span>{t.title}<small>{[statuses[status(t,data,today)],t.owner,t.due].filter(Boolean).join(' · ')}</small></span><ChevronLeft/></button>)}
      </details>}
      {pending.length>0&&<button className="alert6" onClick={()=>show('find',{pending:true})}>{num(pending.length)} مهام تحتاج وقتًا<ChevronLeft/></button>}
      {anytime.length>0&&<div className="any6"><small>خلال اليوم</small>{anytime.map(t=>row(t))}</div>}
      {segments.map(b=>{
        if(b.single)return <div key={b.id+b.start} className="solo60">{row(byId.get(b.taskId),b)}</div>;
        const I=glyph(b),route=b.custom?'عمل':null;
        const tasks=day.bookings.filter(t=>t.start>=b.start&&t.start<b.end);
        const theme=b.kind==='prayer'?'prayer':b.kind==='sleep'?'sleep':route||b.kind;
        const active=current===b;
        return <section className={'period6'+(active?' present6':'')} key={b.id+b.start} data-area={theme}>
          <time dir="ltr">{clockLabel(b.start)}</time>
          <div className="spine6"><i/></div>
          <div className="body6"><div className="heading6">
           <button className="open6" onClick={()=>openPeriod(b)}>
            <I/><b>{b.title}</b>
            {active&&<small>الآن</small>}
            <span>{mins(b.end-b.start)}</span>
           </button>
           {b.prayer?<button className="wird60" onClick={()=>openPeriod(b)}>ورد الصلاة</button>:route?<Icon icon={Pencil} label={'مهمة في '+b.title} action={()=>route==='دين'?add(route):openPeriod(b)}/>:<Icon icon={ChevronLeft} label={'تفاصيل '+b.title} action={()=>openPeriod(b)}/>}
          </div>
          {tasks.length>0&&<div className="inside6">{tasks.map(t=>row(byId.get(t.taskId),t))}</div>}
          {active&&<div className="pass6"><i style={{width:100*(now-b.start)/(b.end-b.start)+'%'}}/></div>}
          </div>
        </section>
      })}
    
      {!segments.length&&<button className="soft" onClick={()=>show('location')}>حدّد المدينة لحساب يومك</button>}
    </section>
  </main>
  <nav className="dock6">
    <button onClick={()=>add()} className="new6"><Plus/>مهمة</button>
    <button className={data.activeSession?'active':''} onClick={()=>show('focus')}><Play fill="currentColor"/>{data.activeSession?'جلسة جارية':'تركيز'}</button>
    <button aria-pressed={light} onClick={()=>{patch(lighten(data,today,!light));message(light?'عادت سعة اليوم العادية':'خُفّضت سعة اليوم ونُقل الفرق إلى الأيام التالية')}}><Leaf/>{light?'تخفيف اليوم':'تخفيف'}</button>
  </nav>
  {sheet&&<Sheet key={sheet.type} presentation={sheet.type==='library'||sheet.type==='reader'||sheet.type==='period'&&['prayer','muhasaba'].includes(sheet.event?.kind)?'wird':undefined} action={targetTrash} title={sheet.hisnOnly?'حصن المسلم':manageTitle||(sheet.newBlock?'فترة جديدة':sheet.type==='period'?sheet.event.title:sheet.type==='edit'?(sheet.item?.window?'تعديل الفترة':sheet.item?.id?'تعديل المهمة':'مهمة جديدة'):titles[sheet.type])} close={close}>
   {sheet.type==='library'&&<WirdLibrary {...shared} Sheet={Sheet} Period={Period}/>}
   {['sleep','book','gym'].includes(sheet.type)&&<Track {...shared} kind={sheet.type}/>}
   {sheet.type==='manage'&&<EditRecord {...shared} entry={sheet} save={persistChange}/>}
   {sheet.type==='edit'&&<Form {...shared} entry={{...sheet,saveWindow:windows=>persistChange({...data,windows})}}/>}
   {sheet.type==='period'&&<Period {...shared} event={sheet.event}/>}
   {sheet.type==='guide'&&<Reference {...shared} initial={sheet.page} selected={sheet.selected} context={sheet.context}/>}
   {sheet.type==='detail'&&<>
    {sheet.task.area==='علاقات'&&<Meeting data={data} draft={byId.get(sheet.task.id)||sheet.task} patch={patch}/>}

    {goal&&<div className="context6"><div className="related73"><span><Target/>{goal.title}</span><Trash ask={ask} kind="goal" item={goal}/></div>
    {path&&<div className="related73"><small><Flag/>{path.title}{path.due&&' · '+dateLabel(path.due,true)}</small><Trash ask={ask} kind="stage" item={path} goalId={goal.id}/></div>}
    <button onClick={()=>add(goal.route,{goalId:goal.id,milestoneId:path?.id||''})}><Plus/>مهمة مرتبطة</button></div>}
    <Notes live rows={noteFields(byId.get(sheet.task.id)||sheet.task,goal,path)} drafts={{}} write={(id,notes)=>{
      if(id==='task')patch({tasks:data.tasks.map(t=>t.id===sheet.task.id?{...t,notes}:t)});
      else patch({goals:data.goals.map(g=>g.id!==goal.id?g:id.startsWith('goal:')?{...g,notes}:
        {...g,milestones:g.milestones.map(m=>m.id===path.id?{...m,notes}:m)})});
    }}/>
    {sheet.task.meetPerson&&<label className="line"><input type="checkbox" checked={!!byId.get(sheet.task.id)?.retrySkill} onChange={e=>patch({tasks:data.tasks.map(t=>t.id===sheet.task.id?{...t,retrySkill:e.target.checked}:t)})}/>أحتاج تكرار هذه المهارة</label>}
    <FollowUp {...shared} task={sheet.task}/>
    {plan.tasks[sheet.task.id]?.reason!=='waiting'&&<Risk data={data} plan={plan} id={sheet.task.id}/>}
    <TaskDetail {...shared} task={byId.get(sheet.task.id)||sheet.task}/></>}
   {sheet.type==='contacts'&&<People {...shared} initial={sheet.initial} returnToTask={close}/>}
   {sheet.type==='focus'&&<Focus {...shared} initial={sheet.initial}/>}
   {sheet.type==='reader'&&<Reader {...shared} entry={sheet}/>}
   {sheet.type==='location'&&<div className="stack">
     {native&&<button className="soft" onClick={()=>native.requestDeviceLocation(true)}><MapPin/>تحديد موقعي</button>}
     <Location {...shared} simple/>
     <button className="primary" onClick={close}>تم</button>
   </div>}
   {sheet.type==='health'&&<HealthSettings {...shared}/>}
   {sheet.type==='daily'&&<Daily {...shared}/>}
   {sheet.type==='money'&&<Money {...shared}/>}
   {sheet.type==='entry'&&<Entry {...shared} item={sheet.item} kind={sheet.kind} example={sheet.example}/>}
   {sheet.type==='banks'&&<Banks {...shared}/>}

   {sheet.type==='find'&&<div className="stack find73">
    <label className="lens"><Search/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="بحث" placeholder="ابحث بالاسم أو الملاحظة"/></label>
    <FindList tab={sheet.pending?'task':findTab} setTab={tabChange} {...{data,query,plan,today,identity,relatedNotes,detail,ask,add,manage}} pending={sheet.pending?pending:null} label={t=>{const name=categoryName(data,t.area);return name!==t.area?name:label(taskRoute(t))}}/>
   </div>}
   {sheet.type==='rest'&&<RestPanel {...shared} now={now}/>}
   {sheet.type==='reductions'&&<ReductionSheet {...shared} save={persistChange}/>}
   {sheet.type==='categories'&&<CategorySettings {...{data,today,patch}} selected={sheet.selected}/>}
   {sheet.type==='budget'&&<Budget {...shared} add={add}/>}
   {sheet.type==='transfer'&&<Transfer {...shared} batch={sheet.batch} mode={sheet.mode} money={sheet.money} save={persistChange} commit={next=>{persistChange(next);setUndo({before:data,after:next,imported:true});message('');open(null)}}/>}
   {sheet.type==='cloud'&&<CloudSettings {...shared} cloud={cloud}/>}
   {sheet.type==='alerts'&&<Alerts {...{data,patch,access,alarm}}/>}
   {sheet.type==='prefs'&&<div className="stack">
     <Settings {...{data,patch,show,cloud,access,alarm}}/>
     <button className="line" onClick={()=>show('categories')}>الفئات والجدولة <ChevronLeft size={16}/></button>
     {data.demo&&<button className="soft" onClick={()=>{if(confirm('بدء تقويم فارغ في هذا الملف وإزالة بياناته التجريبية؟')){patch({demo:false,tasks:[],goals:[],records:{},people:[],entries:[],activeSession:null});close()}}}>بدء تقويم فارغ</button>}
     {!native&&<small>{data.demo?'تتضمن أمثلة قابلة للتعديل. التغييرات محفوظة في المتصفح.':'التغييرات محفوظة في المتصفح.'}</small>}
   </div>}
  </Sheet>}
  {deleting&&<DeletePanel today={today} {...deleting} current={data} cancel={()=>confirmDelete(null)} commit={commitDelete}/>}
  {undo&&data===undo.after&&!sheet&&!toast&&<div className="toast undo73" role="status">{undo.imported?'طُبقت التغييرات':'تم الحذف'}<button onClick={()=>{
    try{persistChange(undo.before);setUndo(null);message('تم التراجع')}
    catch{message('تعذّر حفظ التراجع')}
   }}><Undo2 size={17}/>تراجع</button></div>}
  {(toast||volatile)&&!sheet&&<div role="status" className="toast">{volatile?'التخزين غير متاح، التغييرات مؤقتة':toast}</div>}
 </div>
}
const root=createRoot(document.getElementById('root'));
try{
 const boot=restore();
 root.render(<CalendarOnly boot={boot}/>);
}catch{
 root.render(<main role="alert">تعذّر فتح الأجندة. لم نكتب فوق النسخة المحفوظة. <button onClick={()=>location.reload()}>إعادة المحاولة</button></main>);
}
