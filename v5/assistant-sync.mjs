import {taskRecordVersion} from '../src/task-actions.mjs';
import {check,plain,label,memoryKinds,status,describe} from './coordination.mjs';
import {revisions} from './mutations.mjs';
import {snapshot} from './exchange.mjs';

const digest=v=>taskRecordVersion(JSON.parse(JSON.stringify(v)));
const fields=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>o[k]!=null).map(k=>[k,o[k]]));
export function aliases(data){
 const goals=new Map(),stages=new Map(),tasks=new Map();
 for(const g of data.goals){
  goals.set('G'+(goals.size+1),g);
  for(const m of g.milestones||[])stages.set('M'+(stages.size+1),{...m,goalId:g.id});
 }
 data.tasks.forEach((t,i)=>tasks.set('T'+(i+1),t));
 return {goals,stages,tasks};
}
function mapGate(r,resolve){
 if(!plain(r))return r;
 return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,k==='task'?resolve(v):Array.isArray(v)?v.map(x=>mapGate(x,resolve)):v]));
}
export const commandsFormat='tasky/actions-1';
export function expandCommands(data,raw){
 const {batchId,revision,commands}=raw;
 check(Object.keys(raw).every(k=>['format','batchId','revision','commands'].includes(k)),'حقول غير معروفة في دفعة الأوامر');
 check(label(batchId)&&batchId===batchId.trim(),'batchId مطلوب');
 check(!(data.planImports||[]).includes(batchId),'هذه الدفعة محفوظة مسبقًا.');
 check(revisions(data).revision===revision,'تغيّرت بيانات الأجندة. استخدم أحدث حالة أو فرق.');
 check(Array.isArray(commands)&&commands.length&&commands.length<=100,'أرسل بين ١ و١٠٠ أمر');
 const refs=aliases(data),updates=new Map(),tasks=[],changes=[];
 const additions=new Set();
 for(const cmd of commands){
  if(cmd?.[0]!=='add'||cmd[4]?.as===undefined)continue;
  const name=cmd[4].as;
  check(typeof name==='string'&&/^A[1-9]\d{0,2}$/.test(name)&&!additions.has(name),'استخدم اسمًا مؤقتًا فريدًا مثل A1');
  additions.add(name);
 }
 function get(kind,id){
  check(typeof id==='string'&&refs[kind].has(id),'مرجع غير معروف · '+String(id));
  return refs[kind].get(id);
 }
 const task=id=>get('tasks',id);
 function patch(id,set){
  const old=task(id);
  const prior=updates.get(old.id)||{};
  for(const [k,v] of Object.entries(set)){
   check(!(k in prior)||JSON.stringify(prior[k])===JSON.stringify(v),'تعديلان متعارضان · '+id+' · '+k);
  }
  updates.set(old.id,{...prior,...set});
 }
 function options(v,adding=false){
  check(plain(v)&&!('id' in v)&&!('contactId' in v),'راجع خيارات المهمة');
  const set={...v};
  if(set.goalId!=null)set.goalId=get('goals',set.goalId).id;
  if(set.milestoneId!=null){
   const m=get('stages',set.milestoneId);
   check(set.goalId===undefined||set.goalId===m.goalId,'المرحلة خارج الهدف');
   set.milestoneId=m.id;set.goalId=m.goalId;
  }
  const resolve=id=>adding&&additions.has(id)?id:task(id).id;
  if(set.after!=null)set.after=resolve(set.after);
  if(set.gate)set.gate=mapGate(set.gate,resolve);
  if(adding&&set.as!==undefined){set.id=set.as;delete set.as}
  return set;
 }
 for(const [index,row] of commands.entries()){
  try{
   check(Array.isArray(row),'الأمر صف');
   const [op,a,b,c,d]=row;
   if(op==='add'){
    check(row.length>=2&&row.length<=5&&label(a),'راجع عنوان المهمة');
    const extra=options(d===undefined?{}:d,true);
    check(!('title' in extra||'minutes' in extra||c!=null&&('goalId' in extra||'milestoneId' in extra)),'خيارات إضافة متعارضة');
    tasks.push({...extra,title:a,...(b==null?{}:{minutes:b}),...(c==null?{}:options({milestoneId:c}))});
   }else if(op==='move'||op==='set'){
    check(row.length===3,'راجع عدد الحقول');
    const ids=Array.isArray(a)?a:[a];
    check(ids.length&&ids.length<=100&&new Set(ids).size===ids.length,'قائمة فارغة أو مكررة');
    for(const id of ids){
     if(op==='move')check(!task(id).anchor&&!task(id).urgentSlot&&!task(id).calendarSlot,'تغيير الموعد الثابت يحتاج تعديلًا صريحًا');
     patch(id,op==='move'?{earliest:b}:options(b));
    }
   }else if(op==='order'){
    const m=get('stages',a);
    check(row.length===3&&Array.isArray(b)&&b.length>=2&&b.length<=100&&new Set(b).size===b.length,'راجع ترتيب المهام');
    b.forEach((id,i)=>{
     const t=task(id);
     check(t.goalId===m.goalId&&t.milestoneId===m.id&&!t.repeat&&!t.completed,'راجع مهام المرحلة');
     if(i)patch(id,{after:task(b[i-1]).id});
     else if(b.some(x=>task(x).id===t.dependsOn))patch(id,{after:null});
    });
   }else if(op==='delete'){
    const current=task(a);
    check(current.repeat?((b==='series'&&row.length===3)||(b==='once'&&row.length===4&&typeof c==='string')):(row.length===3&&b==='keep'),'حدّد حذف المهمة فقط أو تكرارًا واحدًا أو السلسلة');
    changes.push({type:'task',op:'delete',id:current.id,policy:b,...(b==='once'?{day:c}:{})});
   }else if(op==='remember'){
    check(row.length===4,'راجع حقول الذاكرة');
    changes.push({type:'memory',op:'put',id:b,set:{kind:a,text:c}});
   }else if(op==='progress'){
    check(row.length===3,'راجع دقائق التقدّم');
    changes.push({type:'credit',op:'record',id:task(a).id,minutes:b});
   }else throw Error('أمر غير معروف');
  }catch(e){throw Error('أمر '+(index+1)+' · '+e.message)}
 }
 for(const [id,set] of updates){
  check(!changes.some(c=>c.type==='credit'&&c.id===id),'افصل تعديل المهمة عن تسجيل تقدمها');
  changes.push({type:'task',op:'update',id,set});
 }
 return {version:2,batchId,revision,tasks,changes};
}

export function assistantState(data,opts={},now=new Date()){
 const {summary:s,sections,fixedBeyond}=snapshot(data,opts,now);
 const {tasks,goals,stages}=aliases(data);
 const inverse=map=>new Map([...map].map(([alias,t])=>[t.id,alias]));
 const ids=inverse(tasks),gs=inverse(goals),ms=inverse(stages);
 const identify=id=>ids.get(id)||id;
 const records=Object.fromEntries(sections[2][1].map(t=>[identify(t.id),{
  ...fields(t,'title area minutes credited remaining importance urgent contiguous min earliest due mode start end startOffset endOffset repeatDays repeatUntil skippedOccurrences occurrences preferredStart notBeforeTime nextBooking notes unplaced effectiveDeadline liveUnconfirmed planningRemaining waitingFor'),
  goal:gs.get(t.goalId),stage:ms.get(t.milestoneId),after:identify(t.after)
 }]));
 for(const [alias,t] of tasks){
  const execution=status(t,data,s.today);
  Object.assign(records[alias],{status:execution==='ready'&&records[alias].waitingFor?'condition':execution,owner:t.owner||undefined,hold:t.hold||undefined,
   gate:mapGate(t.gate,identify),signals:t.signals,waiting:t.gate?describe(t.gate,t,data):undefined});
 }
 const budget=b=>b.rows.map(r=>[r.area,r.target,r.done,r.booked,r.remaining,r.gap,r.reserve,r.borrowed]);
 const state={format:'tasky/state-1',version:s.version,revision:s.revision,generatedAt:s.generatedAt,today:s.today,zone:s.zone,
  scope:{memory:!!opts.memory,notes:!!opts.notes},memory:opts.memory?data.planningMemory||[]:null,
  goals:Object.fromEntries([...goals].map(([k,g])=>[k,{...fields(g,'title project due completed'),route:g.route,notes:opts.notes?g.notes:undefined}])),
  stages:Object.fromEntries([...stages].map(([k,m])=>[k,{...fields(m,'title due completed'),goal:gs.get(m.goalId),notes:opts.notes?m.notes:undefined}])),
  tasks:records,areas:s.categories,blocks:sections[3][1],light:s.light,workReductions:s.workReductions,
  budgetColumns:['area','target','done','booked','remaining','gap','reserve','borrowed'],
  day:budget(s.timeBudget.today),week:budget(s.timeBudget.week),pace:s.timeBudget.pace.days,
  next:identify(s.nextCandidate),through:s.planningThrough,
  followUp:Object.entries(records).filter(([,t])=>['person','delegated','decision','condition'].includes(t.status)).map(([id])=>id),
  shortages:s.deadlineShortfalls.map(r=>({...r,id:identify(r.id)})),
  calendar:Object.fromEntries(sections[4][1].slice(0,7).map(d=>[d.date,{protected:d.protected,bookings:d.bookings.map(([id,...rest])=>[identify(id),...rest])}])),
  fixedBeyond:fixedBeyond.map(b=>({...b,id:identify(b.id)}))};
 return JSON.parse(JSON.stringify(state));
}
const maps=['tasks','goals','stages','calendar'];
export function checkpoint(state){
 const hashes={};
 for(const [k,v] of Object.entries(state))hashes[k]=maps.includes(k)?Object.fromEntries(Object.entries(v).map(([id,row])=>[id,digest(row)])):digest(v);
 return {token:digest(state),scope:state.scope,hashes};
}
export function exchangePacket(data,opts,now,delta=false){
 const state=assistantState(data,opts,now),point=checkpoint(state);
 if(!delta)return {text:JSON.stringify({...state,token:point.token}),point};
 const base=data.syncBase;
 check(base?.hashes&&digest(base.scope)===digest(point.scope),'أرسل الحالة أولًا وأكّد استلامها بنفس خيارات المشاركة');
 const set={},remove=[],rows={};
 for(const [k,v] of Object.entries(point.hashes)){
  if(maps.includes(k)){
   const old=base.hashes[k]||{};
   const put=Object.fromEntries(Object.keys(v).filter(id=>v[id]!==old[id]).map(id=>[id,state[k][id]]));
   const drop=Object.keys(old).filter(id=>!(id in v));
   if(drop.length||Object.keys(put).length)rows[k]={put,drop};
  }else if(v!==base.hashes[k])set[k]=state[k];
 }
 for(const k of Object.keys(base.hashes))if(!(k in state))remove.push(k);
 return {text:JSON.stringify({format:'tasky/delta-1',base:base.token,token:point.token,revision:state.revision,set,remove,rows}),point};
}
