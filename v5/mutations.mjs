import {validateProgress,checkStart,setReductions,capacityRows} from './work-rules.mjs';
import {z} from 'zod';
import {taskRecordVersion,recordTaskMinutes} from '../src/task-actions.mjs';
import {validateWorkflow,memoryKinds,passes,describe} from './coordination.mjs';
import {waitingFor,canStart} from './work-rules.mjs';
import {saveRelationship,removeRelationship,recordContact} from '../src/relationships.mjs';
import {refreshContacts} from './contact-plan.mjs';
import {areaOfGoal,changeArea,removeBlock,saveRecord} from './manage.mjs';
import {removal} from './deletion.mjs';
import {key,finance,defaultSplit} from './manager.mjs';
import {areasOf} from './freedom.mjs';
import {uid,clockLabel,shiftDate} from './model.mjs';
import {skills,relations} from './social.mjs';

const id=z.string().trim().min(1).max(128),title=z.string().trim().min(1).max(110);
const date=z.iso.date(),optionalDate=date.nullable(),area=z.string().trim().min(1).max(32);
const person=z.string().trim().min(1).max(60);
const ratio=z.int().min(0).max(100);
const entry=z.strictObject({title,kind:z.enum(['income','expense','payable','receivable']),amount:z.int().min(1).max(999999999999),
 date,category:area.optional(),subscription:z.boolean().optional(),renew:optionalDate.optional(),person:person.nullable().optional(),mode:z.enum(['هدية','دين','مستحقات']).nullable().optional()});
const contact=z.strictObject({title:person,intention:z.string().max(160).optional(),preference:z.string().max(300).optional(),
 relation:z.enum(['',...Object.keys(relations)]).optional(),tags:z.array(area).max(24).optional(),cadenceDays:z.int().min(1).max(365).optional(),
 minutes:z.int().min(5).max(600).optional(),importance:z.int().min(1).max(5).optional(),reserve:z.boolean().optional(),
 lastContactDay:optionalDate.optional(),nextDay:optionalDate.optional(),slot:z.enum(['first','second']).optional(),
 mbti:z.string().regex(/^([IE][NS][TF][JP])?$/).optional(),disc:z.enum(['','D','I','S','C','DI','DC','ID','IS','SI','SC','CS','CD']).optional(),
 source:z.enum(['','أخبرني بنفسه','نتيجة اختبار','انطباع قابل للتصحيح']).optional()});
const core={title:title.optional(),due:optionalDate.optional(),notes:z.string().max(4000).optional()};
const edit=(type,patch,extra={})=>z.strictObject({type:z.literal(type),op:z.literal('update'),id,...extra,set:patch.refine(v=>Object.keys(v).length>0)});
const remove=(type,extra={})=>z.strictObject({type:z.literal(type),op:z.literal('delete'),id,...extra});
const create=(type,set,extra={})=>z.strictObject({type:z.literal(type),op:z.literal('create'),set,...extra});
export const hhmm=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const range=z.strictObject({from:date,until:date,percent:z.int().min(1).max(100)});
export const meetingFields={contactId:id.optional(),softSkill:z.enum(Object.keys(skills)).optional()};
export function operationSchema(taskDef,blockDef){
 const taskEdit=taskDef.omit({id:true}).partial().extend({preferredStart:hhmm.nullable().optional(),notBeforeTime:hhmm.nullable().optional(),due:optionalDate.optional(),after:id.nullable().optional(),min:z.int().min(1).max(1440).nullable().optional(),
  goalId:id.nullable().optional(),milestoneId:id.nullable().optional(),contactId:id.nullable().optional(),softSkill:meetingFields.softSkill.nullable(),repeatUntil:optionalDate.optional(),repeatDays:z.array(z.int().min(0).max(6)).min(1).max(7).nullable().optional()});
 const policy=z.enum(['keep','all']);
 return z.array(z.union([
  z.strictObject({type:z.literal('memory'),op:z.literal('put'),id,set:z.strictObject({kind:z.enum(Object.keys(memoryKinds)),text:z.string().trim().min(1).max(800)})}),
  z.strictObject({type:z.literal('credit'),op:z.literal('record'),id,minutes:z.int().min(1).max(1440)}),
  create('workReduction',range),edit('workReduction',range.partial()),remove('workReduction'),
  edit('goal',z.strictObject({...core,area:area.optional(),project:z.string().max(65).optional()})),remove('goal',{policy}),
  edit('milestone',z.strictObject(core),{goalId:id}),remove('milestone',{goalId:id,policy}),
  edit('task',taskEdit),remove('task',{policy:z.enum(['keep','all','once','series']),day:date.optional()}),
  edit('block',blockDef.omit({id:true}).partial().extend({due:optionalDate.optional(),repeatUntil:optionalDate.optional(),repeatDays:z.array(z.int().min(0).max(6)).min(1).max(7).nullable().optional()})),remove('block',{day:date.optional()}),
  edit('category',z.strictObject({title:area})),remove('category',{moveTo:area.optional()}),
  create('entry',entry),edit('entry',entry.partial()),remove('entry'),
  z.strictObject({type:z.literal('entry'),op:z.literal('settle'),id,date}),
  z.strictObject({type:z.literal('split'),op:z.literal('update'),set:z.strictObject({saving:ratio,investing:ratio,spending:ratio})}),
  create('payee',z.strictObject({title:person})),edit('payee',z.strictObject({title:person})),remove('payee'),
  create('contact',contact,{id:id.optional()}),edit('contact',contact.partial()),remove('contact'),
  z.strictObject({type:z.literal('contact'),op:z.literal('contacted'),id,date})
 ])).max(100);
}
const digest=x=>taskRecordVersion(JSON.parse(JSON.stringify(x)));
export const revisions=data=>({
 revision:digest([data.tasks,data.goals,data.windows||[],data.customAreas||[],...(Object.keys(data.categoryRules||{}).length?[data.categoryRules]:[]),...(data.cleanCategories||data.hiddenCategories?.length?[[!!data.cleanCategories,data.hiddenCategories||[]]]:[]),data.weekTargets||{},data.dailyCaps||{},data.monthCaps||{},...(data.workReductions?.length?[data.workReductions]:[]),...(data.planningMemory?.length?[data.planningMemory]:[])]),
 moneyRevision:digest([data.entries||[],data.people||[],data.moneySplit||defaultSplit]),
 peopleRevision:digest([data.contacts||[],data.tags||[]])
});
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const byId=(rows,id)=>{const record=rows?.find(r=>String(r.id)===id);check(record,'المعرّف غير موجود. صدّر نسخة حديثة · '+id);return record};
const moneyTypes=['entry','payee','split'];
const labels={workReduction:'تخفيف العمل',goal:'هدف',milestone:'مرحلة',block:'فترة',task:'مهمة',category:'فئة',entry:'حركة',contact:'علاقة',payee:'شخص مالي',split:'توزيع'};
const verbs={create:'إضافة',update:'تعديل',delete:'حذف',settle:'تسوية',contacted:'تواصل'};
const amount=v=>(v/100).toFixed(2)+' ر.س';
const ledgerName=e=>[({expense:'مصروف',income:'دخل',payable:'عليّ',receivable:'لي'})[e.kind],e.title,amount(e.amount),e.date,e.category,e.person,e.mode,e.subscription&&('تجديد '+e.renew)].filter(Boolean).join(' · ');
const titles={preferredStart:'وقت مفضّل',notBeforeTime:'لا يبدأ قبل',title:'الاسم',due:'التسليم',earliest:'البداية',minutes:'الدقائق',min:'الحد الأدنى',importance:'الأهمية',project:'المشروع',tags:'الوسوم',area:'الفئة',areas:'الفئات',reserve:'الحجز التلقائي',intention:'هدف التواصل',cadenceDays:'الفاصل بالأيام',nextDay:'التواصل المقبل',lastContactDay:'آخر تواصل',preference:'يفضّل',relation:'العلاقة',urgent:'عاجلة',contiguous:'متصلة',notes:'الملاحظات',start:'من',end:'إلى',repeatDays:'أيام التكرار',softSkill:'المهارة',after:'المهمة السابقة',goalId:'الهدف',milestoneId:'المرحلة',contactId:'الشخص'};
const summary=o=>Object.entries(o).map(([k,v])=>(titles[k]||k)+' · '+(v===null?'مسح':v===true?'نعم':v===false?'لا':Array.isArray(v)?v.join('، '):v)).join('، ');

function ledger(d,c,today,row,warnings){
 const people=d.people||[],entries=d.entries||[];
 if(c.type==='split'){
  const {saving,investing,spending}=c.set;
  check(saving+investing+spending===100,'يجب أن يكون مجموع نسب المال ١٠٠٪.');
  row.title='ادخار / استثمار / صرف';
  const old=d.moneySplit||defaultSplit;
  row.detail=[old.saving,old.investing,old.spending].join(' / ')+' ← '+[saving,investing,spending].join(' / ')+' %';
  return {...d,moneySplit:c.set};
 }
 if(c.type==='payee'){
  check(!c.id||people.includes(c.id),'الشخص المالي غير موجود');
  const name=c.set?.title;
  check(!name||!people.some(p=>p!==c.id&&key(p)===key(name)),'الاسم المالي مكرّر');
  row.title=c.id||name;row.detail=c.op==='delete'?'تبقى الحركات السابقة باسم صاحبها':name;
  if(c.op==='create')return {...d,people:[...people,name]};
  if(c.op==='delete')return {...d,people:people.filter(p=>p!==c.id)};
  return {...d,people:people.map(p=>p===c.id?name:p),entries:entries.map(e=>e.person===c.id?{...e,person:name}:e)};
 }
 const old=c.id?byId(entries,c.id):null;
 if(c.op==='delete'){
  row.title=old.title;row.detail=ledgerName(old);
  return {...d,entries:entries.filter(e=>e!==old)};
 }
 let next={...old,...c.set,id:old?.id||uid()};
 if(c.op==='settle'){
  check(c.date<=today,'التسوية بتاريخ اليوم أو قبله.');
  if(old.kind==='expense'&&old.mode==='دين'&&!old.settledOn){
   check(c.date>=old.date,'لا يمكن تسجيل ردّ الدين قبل دفعه.');
   const refund={id:uid(),title:'استرداد · '+old.title,date:c.date,amount:old.amount,kind:'income',category:'استرداد',repaymentFor:old.id};
   row.title=refund.title;row.detail=ledgerName(refund);
   return {...d,entries:[refund,...entries.map(e=>e===old?{...e,mode:'مستحقات',settledOn:c.date}:e)]};
  }
  check(['payable','receivable'].includes(old.kind),'هذه الحركة غير قابلة للتسوية.');
  next={...old,date:c.date,kind:old.kind==='payable'?'expense':'income',settledOn:c.date};
 }
 if(next.kind==='expense'||next.kind==='income')check(next.date<=today,'للمبالغ المستقبلية استخدم لي أو عليّ.');
 if(next.kind!=='expense'){
  check(!c.set?.subscription&&!c.set?.mode&&!c.set?.person,'الاشتراك وتصنيف الشخص للمصروف فقط.');
  next.subscription=false;next.person='';next.mode='';
 }
 if(!next.person){check(!c.set?.mode,'حدّد الشخص أولًا.');next.mode=''}
 else check(next.mode,'حدّد نوع الدفع للشخص.');
 if(next.subscription)check(next.renew&&next.renew>=next.date,'حدّد موعد تجديد صحيحًا.');
 else {check(!c.set?.renew,'التجديد للاشتراك فقط.');delete next.renew}
 next.category=next.category||'أخرى';
 check(!entries.some(e=>e!==old&&e.kind===next.kind&&e.date===next.date&&key(e.title)===key(next.title)&&e.amount===next.amount&&(e.person||'')===(next.person||'')),'حركة مالية مطابقة موجودة · '+next.title);
 row.title=next.title;
 row.detail=(old?ledgerName(old)+' ← ':'')+ledgerName(next);
 return {...d,entries:old?entries.map(e=>e===old?next:e):[next,...entries],people:next.person&&!people.includes(next.person)?[...people,next.person]:people};
}
function relationship(d,c,today,row,refs,warnings){
 const contacts=d.contacts||[],old=c.op==='create'?null:byId(contacts,c.id);
 check(old?.kind!=='group','اختر شخصًا لا مجموعة.');
 const pid=old?.id||uid();
 if(!old&&c.id){check(!refs.has(c.id)&&!contacts.some(p=>p.id===c.id),'معرّف شخص مكرّر');refs.set(c.id,pid)}
 let records,person;
 if(c.op==='delete'){
  records=removeRelationship(contacts,pid);
  row.detail='إلغاء المتابعة التلقائية وفك ربط اللقاءات المستقلة دون حذفها.';
 }else if(c.op==='contacted'){
  check(c.date<=today&&(!old.lastContactDay||c.date>old.lastContactDay),'تاريخ التواصل غير صالح أو مسجّل بالفعل.');
  records=recordContact(contacts,pid,c.date);row.detail='آخر تواصل · '+c.date;
 }else{
  person={cadenceDays:7,importance:3,minutes:30,...old,...c.set,id:pid};
  if(!old)check(!contacts.some(p=>key(p.title)===key(person.title)),'يوجد شخص بهذا الاسم. استخدم معرّفه.');
  check(!person.nextDay||!person.lastContactDay||person.nextDay>person.lastContactDay,'موعد التواصل التالي يسبق آخر لقاء.');
  const saved=saveRelationship(contacts,person,today);
  check(!saved.issue,saved.issue);
  records=saved.records.map(p=>p.id===pid?{...p,tags:person.tags||[],relation:person.relation,reserve:!!person.reserve,preference:person.preference,
   nextDay:person.nextDay||'',slot:person.slot||'second',disc:person.disc,mbti:person.mbti,source:person.source,codeDraft:person.mbti||'----'}:p);
  row.detail=summary(c.set);
 }
 row.title=old?.title||person.title;
 const prior=d.tasks.find(t=>t.relationship?.personId===pid);
 const refreshed=refreshContacts(d,records,today);
 const linked={contacts:refreshed.contacts,tasks:d.tasks.filter(t=>t.relationship?.personId!==pid).concat(refreshed.tasks.filter(t=>t.relationship?.personId===pid))};
 const follow=linked.tasks.find(t=>t.relationship?.personId===pid);
 if(prior)check(!d.activeSession?.timers?.some(x=>x.taskId===prior.id),'أوقف جلسة التركيز قبل تغيير العلاقة.');
 if(prior?.doneMinutes)check(follow&&follow.minutes>=prior.doneMinutes&&follow.doneMinutes===prior.doneMinutes,'أكمل حجز التواصل الجاري قبل تعديله.');
 if(follow)row.detail+=' · حجز تلقائي '+follow.earliest+' · '+follow.minutes+' د';
 if(prior&&!follow){
  row.detail+=' · سيُلغى الحجز التلقائي';
  linked.tasks=linked.tasks.map(t=>t.dependsOn===prior.id?{...t,dependsOn:''}:t);
 }
 if(c.op==='delete'){
  linked.tasks=linked.tasks.map(t=>t.meetPerson===pid?{...t,meetPerson:undefined,guided:false}:t);
  linked.goals=d.goals.map(g=>g.contactId===pid?{...g,contactId:undefined}:g);
 }
 return {...d,...linked,tags:[...new Set([...(d.tags||[]),...(person?.tags||[])])]};
}

function scheduleEdit(d,c,today,row,calendarFields,refs,checkTasks,checkBlocks){
 const block=c.type==='block',old=byId(block?d.windows:d.tasks,c.id),v=c.set;
 check(!old.relationship,'عدّل الحجز التلقائي من خلال الشخص.');
 check(block||!d.activeSession?.timers?.some(x=>x.taskId===old.id),'أنهِ جلسة التركيز قبل تعديل المهمة.');
 const t={...old,...v};
 if('gate' in v){delete t.signals}
 validateWorkflow(t);
 if(v.due===null)delete t.due;
 const changing=['mode','earliest','start','end','startOffset','endOffset','repeatDays','repeatUntil','minutes'].some(k=>Object.hasOwn(v,k));
 check(!old.completed||!(changing||"preferredStart" in v||"notBeforeTime" in v),'لا تغيّر وقت مهمة مكتملة.');
 if(changing){
  const point=p=>p?.id==='clock'?clockLabel(p.minute):p?.id;
  const prior=old.anchor||(old.urgentSlot?{start:{id:'clock',minute:old.urgentSlot.start}}:null);
  const mode=block?'fixed':v.mode||(v.start||prior?'fixed':old.anytime?'anytime':'auto');
  check(mode==='fixed'||!(v.start||v.end||v.startOffset||v.endOffset),'التوقيت يحتاج وضعًا محددًا.');
  const days=v.repeatDays===undefined?old.repeat?.days:v.repeatDays;
  check(!!days===!!old.repeat||!Object.keys(old.occurrenceProgress||{}).length&&!old.doneMinutes,'لا يمكن تغيير نوع التكرار بعد تسجيل تقدم.');
  const end=mode==='fixed'?(v.end??(v.minutes?undefined:point(prior?.end))):undefined;
  const time={title:t.title,mode,earliest:t.earliest||old.fixedDay||old.urgentSlot?.day||today,due:t.due,
   repeatDays:days,repeatUntil:v.repeatUntil===undefined?(days?old.repeat?.until:undefined):v.repeatUntil,
   start:mode==='fixed'?v.start||point(prior?.start):undefined,end,minutes:end?v.minutes:t.minutes,
   startOffset:mode==='fixed'?v.startOffset??(v.start?0:Number(prior?.start?.offset||0)):0,
   endOffset:end?v.endOffset??(v.end?0:Number(prior?.end?.offset||0)):0};
  check(!block||end,'حدّد نهاية الفترة.');
  check(!v.endOffset||end,'لا يوجد وقت نهاية للإزاحة.');
  const earliest=time.earliest;
  if(earliest<today&&(!v.earliest||days))time.earliest=today;
  Object.assign(t,calendarFields(time,today,block));
  if(earliest<today&&(days||mode!=='fixed')){t.earliest=earliest;if(days)t.repeat.from=earliest}
  for(const k of ['start','end','startOffset','endOffset','mode','repeatDays','repeatUntil','urgentSlot','calendarSlot'])delete t[k];
 }
 row.title=old.title;row.detail=summary(v);
 if(block){
  check(t.areas.every(a=>areasOf(d).includes(a)),'الفترة تتضمن فئة غير معروفة.');
  checkBlocks.add(t.id);
  return {...d,windows:d.windows.map(w=>w===old?t:w)};
 }
 if(t.notBeforeTime&&!t.earliest)t.earliest=today;
 checkStart(t);validateProgress(old,t);validateWorkflow(t);
 if('gate' in v)row.detail+=' · '+(v.gate?describe(v.gate,t,d):'إزالة الشروط');
 if('after' in v){t.dependsOn=v.after||'';delete t.after}
 if('contactId' in v){t.meetPerson=refs.get(v.contactId)||v.contactId||'';delete t.contactId}
 if('goalId' in v&&v.goalId!==old.goalId&&!('milestoneId' in v))t.milestoneId='';
 const g=t.goalId?byId(d.goals,t.goalId):null;
 const m=t.milestoneId?byId(g?.milestones,t.milestoneId):null;
 if(g&&'goalId' in v&&!v.area)t.area=areaOfGoal(g);
 check(!g||!g.completed&&!m?.completed||g.id===old.goalId&&t.milestoneId===old.milestoneId,'لا يمكن الربط بهدف أو مرحلة مكتملة.');
 check(!g||areaOfGoal(g)===t.area,'فئة الهدف لا تطابق المهمة');
 check(!v.area||areasOf(d).includes(v.area),'فئة غير موجودة.');
 check(!t.meetPerson||t.area==='علاقات'&&d.contacts?.some(p=>p.id===t.meetPerson),'راجع الشخص وفئة العلاقات.');
 check(!t.softSkill||t.area==='علاقات','المهارة تخص العلاقات.');
 check(!t.min||t.min<=t.minutes,'الحد الأدنى أكبر من المدة.');
 check(t.minutes>=(t.doneMinutes||0)&&Object.values(t.occurrenceProgress||{}).every(o=>o.completedDay||o.doneMinutes<=t.minutes),'المدة أقل من الوقت المنجز.');
 check((!t.due||t.due>=(t.earliest||''))&&[g?.due,m?.due].every(end=>!end||(t.due||t.earliest||'')<=end),'موعد المهمة خارج النطاق.');
 check(!(t.anytime||t.repeat)||!d.tasks.some(p=>p.dependsOn===t.id),'توجد مهام تنتظر هذه المهمة.');
 t.priority=t.urgent||t.anchor?3:4;
 checkTasks.add(t.id);
 return {...d,tasks:d.tasks.map(x=>x===old?t:x)};
}

export function applyChanges(source,input,today,calendarFields,minute=0,allocate=uid){
 const ops=input.changes||[],rows=[],warnings=[],refs=new Map(),checkTasks=new Set(),checkBlocks=new Set();
 let d=source;
 const money=ops.some(c=>moneyTypes.includes(c.type)),people=ops.some(c=>c.type==='contact'||c.set?.contactId!==undefined)||input.tasks.some(t=>t.contactId);
 const destructive=ops.some(c=>c.op==='delete');
 if(ops.length||people){
  check(input.version===2&&input.batchId,'استخدم الإصدار 2 ورقم دفعة فريد.');
  const r=revisions(source);
  const verify=(k,label)=>check(input[k]===r[k],'تغيّرت بيانات '+label+' أو لم تُصدّر. صدّر ملفًا جديدًا وأعد الطلب.');
  if(ops.some(c=>!moneyTypes.includes(c.type)&&c.op!=='create'))verify('revision','الأجندة');
  if(ops.some(c=>moneyTypes.includes(c.type)&&c.op!=='create'))verify('moneyRevision','المال');
  if(ops.some(c=>c.type==='contact'&&c.op!=='create')||input.tasks.some(t=>t.contactId&&!ops.some(c=>c.type==='contact'&&c.op==='create'&&c.id===t.contactId))||ops.some(c=>c.set?.contactId))verify('peopleRevision','العلاقات');
 }
 const seen=new Set();
 for(const [index,c] of ops.entries()){
  try{
  const label=labels[c.type],row={kind:verbs[c.op]+' '+label,title:c.id,detail:'',deleted:c.op==='delete'};
  const target=JSON.stringify([c.type,c.goalId,c.id]);
  if(c.op!=='create'){check(!seen.has(target),'تكرر التعديل على العنصر نفسه. اجمعه في عملية واحدة.');seen.add(target)}
  if(c.type==='memory'){
   row.kind='حفظ في الذاكرة';row.detail=memoryKinds[c.set.kind]+' · '+c.set.text;
   d={...d,planningMemory:[...(d.planningMemory||[]).filter(x=>x.id!==c.id),{id:c.id,...c.set}]};
  }else if(c.type==='credit'){
   const t=byId(d.tasks,c.id);
   check(!t.repeat&&!t.completed&&!t.relationship&&!d.activeSession?.timers?.some(v=>v.taskId===t.id),'لا يمكن تعديل تقدّم هذه المهمة');
   check(canStart(t,today,minute)&&!t.hold&&passes(t.gate,t,d,today)&&!waitingFor(d,{...t,owner:null},today),'المهمة بانتظار وقت أو شرط أو قرار');
   check(c.minutes>(t.doneMinutes||0)&&c.minutes<=t.minutes,'أرسل إجمالي الدقائق المنجزة حتى الآن');
   row.kind='تسجيل إنجاز';row.title=t.title;row.detail=c.minutes+' من '+t.minutes+' د · لا يضيف وقت تركيز';
   d={...d,tasks:d.tasks.map(x=>x===t?recordTaskMinutes(t,undefined,c.minutes,today):x)};
  }else if(c.type==='workReduction'){
   const old=c.id?byId(d.workReductions,c.id):null;
   const item={...old,...c.set,id:old?.id||allocate()};
   const ranges=(d.workReductions||[]).filter(x=>x!==old);
   if(c.op!=='delete'){
    check(item.until>=today,'نطاق التخفيف انتهى. حدّد نهاية اليوم أو بعده.');
    ranges.push(item);
   }
   d={...d,workReductions:setReductions(ranges)};
   row.title=item.from+' — '+item.until;
   row.detail=item.percent+'٪'+(c.op==='delete'?'':' · يعود للراحة '+capacityRows(d,item).reduce((n,x)=>n+x.releasedByRange,0)+' د');
  }else if(moneyTypes.includes(c.type))d=ledger(d,c,today,row,warnings);
  else if(c.type==='contact')d=relationship(d,c,today,row,refs,warnings);
  else if(c.type==='category'){
   d=changeArea(d,c.id,c.set?.title||c.moveTo||'',c.op==='delete');
   row.detail=c.set?.title||(c.moveTo?'نقل العناصر إلى '+c.moveTo:'فئة فارغة');
  }else if(c.op==='delete'&&c.type==='block'){
   row.title=byId(d.windows,c.id).title;row.detail=c.day||'كامل الفترة مع إبقاء المهام';
   d=removeBlock(d,c.id,c.day);
  }else if(c.op==='delete'){
   const kind=c.type==='milestone'?'stage':c.type;
   const item=c.type==='task'?byId(d.tasks,c.id):null;
   check(!item||!!item.repeat===['once','series'].includes(c.policy),'اختر once أو series للمهام المتكررة فقط.');
   check(c.policy==='once'?!!c.day:!c.day,'تحقق من تاريخ التكرار.');
   const target={kind,id:c.id,goalId:c.goalId,day:c.day};
   const result=removal(d,target,c.policy==='all'&&!removal(d,target).affected.length?'keep':c.policy);
   check(!result.hasTimer,'توجد جلسة نشطة ضمن الحذف.');
   row.title=result.item.title;
   row.detail=c.policy==='once'?c.day:c.policy==='series'?'كل تكرارات المهمة':c.policy==='all'?'مع المهام المرتبطة':'الاحتفاظ بالمهام الأخرى';
   if(result.goal&&!result.stage)row.detail+=' · حذف المراحل '+(result.goal.milestones||[]).map(m=>m.title).join('، ');
   if(result.removed.length)row.detail+=' · المهام المحذوفة '+result.removed.map(t=>t.title).join('، ');
   if(result.shared.length)warnings.push('مهام مشتركة ستُحذف من ارتباطاتها الأخرى · '+result.shared.map(t=>t.title).join('، '));
   if(result.unblocked.length)warnings.push('فك شرط البدء · '+result.unblocked.map(t=>t.title).join('، '));
   d=result.next;
  }else if(c.type==='goal'||c.type==='milestone'){
   const g=byId(d.goals,c.goalId||c.id),old=c.goalId?byId(g.milestones,c.id):g;
   row.title=old.title;row.detail=summary(c.set);
   d=saveRecord(d,{kind:c.type==='goal'?'goal':'stage',id:c.id,goalId:c.goalId},{...old,...c.set,due:('due' in c.set?c.set.due:old.due)||''},today);
  }else d=scheduleEdit(d,c,today,row,calendarFields,refs,checkTasks,checkBlocks);
  rows.push(row);
  }catch(e){throw Error('changes '+(index+1)+' · '+(c.set?.title||c.id||c.type)+' · '+e.message)}
 }
 let funds;
 if(money){
  const total=v=>finance(v.entries||[],today,v.moneySplit);
  funds={before:total(source),after:total(d)};
  if(funds.after.cash<0)warnings.push('الرصيد بعد التعديل سالب.');
 }
 return {data:d,rows,warnings,refs,checkTasks,checkBlocks,funds,destructive,people};
}
