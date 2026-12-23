// Server only. The transport owns account identification and user confirmation.
// No plan document or approval is written when generating a review.
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {snapshot,previewPlan} from './exchange.mjs';
import {weeklyMinutes,lighten} from './time-budget.mjs';
import {areasOf} from './freedom.mjs';
import {shared} from './cloud-contract.mjs';
import {localDay} from './model.mjs';

const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const digest=x=>createHash('sha256').update(canonical(x)).digest('hex');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const cap=max=>z.record(z.string(),z.int().min(0).max(max));
const settingsSchema=z.strictObject({weekTargets:cap(2625).optional(),dailyCaps:cap(840).optional(),
 monthCaps:cap(44640).optional(),dailyLimit:z.int().min(0).max(840).optional(),
 restFloor:z.int().min(420).max(1080).optional(),lightToday:z.boolean().optional()});
const config=d=>({weekTargets:{...weeklyMinutes,...d.weekTargets},dailyCaps:d.dailyCaps||{},
 monthCaps:d.monthCaps||{},dailyLimit:d.dailyLimit||0,restFloor:d.restFloor||720,
 lightDays:d.lightDays||[],lightDay:d.lightDay,light:d.light});
function configure(data,values,today){
 const {lightToday,...patch}=settingsSchema.parse(values);
 for(const key of ['weekTargets','dailyCaps','monthCaps']){
  if(!patch[key])continue;
  const map={...data[key]};
  for(const [area,n] of Object.entries(patch[key])){
   check(areasOf(data).includes(area),'unknown area');
   if(n||key==='weekTargets')map[area]=n;else delete map[area];
  }
  patch[key]=map;
 }
 if(lightToday!==undefined)Object.assign(patch,lighten(data,today,lightToday));
 const next={...data,...patch};
 const {weekTargets,dailyLimit,restFloor}=config(next);
 check(Object.values(weekTargets).reduce((a,b)=>a+b,0)<=2625,'weekly budget exceeded');
 check((!dailyLimit||dailyLimit>=60)&&restFloor>=Math.max(420,(data.sleepGoal||7)*60)&&dailyLimit+restFloor<=1440,'invalid daily budget');
 return next;
}
function context(data,now){
 const {summary,sections,fixedBeyond}=snapshot({...data,previewDays:42},{notes:true},now);
 return {summary,goals:sections[1][1],tasks:sections[2][1],blocks:sections[3][1],
  calendar:sections[4][1],fixedBeyond,settings:config(data)};
}
function rows(s){
 const m=new Map();
 const put=(type,record)=>m.set(type+'/'+record.id,{type,...record});
 for(const {milestones,...g} of s.goals){
  put('goal',g);
  for(const item of milestones)put('milestone',{...item,goalId:g.id});
 }
 for(const t of s.tasks)put('task',t);
 for(const b of s.blocks)put('block',b);
 for(const r of s.summary.workReductions)put('workReduction',r);
 return m;
}
function changes(a,b){
 const result=[];
 for(const key of new Set([...a.keys(),...b.keys()])){
  const before=a.get(key),after=b.get(key);
  if(!before||!after)result.push({key,before,after});
  else{
   const fields=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>canonical(before[k])!==canonical(after[k]));
   const subset=r=>Object.fromEntries(fields.map(k=>[k,r[k]??null]));
   if(fields.length)result.push({key,title:after.title,before:subset(before),after:subset(after)});
  }
 }
 return result;
}
const types=['task','goal','milestone','block','workReduction'];
function prepare(doc,request,now,model,validate){
 const data=model(structuredClone(doc.data)),before=context(data,now);
 const {settings={},...input}=structuredClone(request);
 check(input.version===2&&!('format' in input)&&!('title' in input)&&/^[\w-]{1,96}$/.test(input.batchId)&&typeof input.batchId==='string','expected version 2 batch');
 check(input.revision===before.summary.revision,'read latest context');
 check(!doc.pending,'resolve pending proposal first');
 const archive=[];
 for(const op of input.changes||[]){
  check(types.includes(op.type)&&!Object.hasOwn(op.set||{},'contactId'),'outside planning scope');
  if(op.op==='archive'){
   check(['task','goal','milestone'].includes(op.type)&&!op.day&&!op.policy,'archive whole item only');
   const record=op.type==='task'?data.tasks.find(t=>t.id===op.id):op.type==='goal'?data.goals.find(g=>g.id===op.id):
    data.goals.find(g=>g.id===op.goalId)?.milestones.find(m=>m.id===op.id);
   check(record,'unknown archive target');
   archive.push({type:op.type,goalId:op.goalId,record:structuredClone(record),batchId:input.batchId});
   op.op='delete';op.policy=record.repeat?'series':'keep';
  }
 }
 check(!(input.tasks||[]).some(t=>Object.hasOwn(t,'contactId')),'outside planning scope');
 const settingsOnly=Object.keys(input).every(k=>['version','batchId','revision'].includes(k));
 let serial=0;
 const allocate=()=> 'plan-'+digest([input.batchId,++serial]).slice(0,32);
 const preview=settingsOnly?{fields:{planImports:[...(data.planImports||[]),input.batchId]}}:
  previewPlan(data,JSON.stringify(input),now,allocate);
 const adjusted={...data,...preview.fields};
 const next=validate(shared(Object.keys(settings).length?configure(adjusted,settings,before.summary.today):adjusted));
 for(const key of Object.keys(doc.data)){
  if(!['tasks','goals','windows','workReductions','planImports','weekTargets','dailyCaps','monthCaps','dailyLimit','restFloor','lightDay','lightDays','light','customAreas'].includes(key))
   check(canonical(doc.data[key])===canonical(next[key]),'outside planning scope');
 }
 const after=context(model(next),now),diff=changes(rows(before),rows(after));
 const schedule=s=>new Map(s.calendar.map(r=>[r.date,{bookings:r.bookings}]));
 const destructive=(request.changes||[]).filter(x=>['delete','archive'].includes(x.op));
 const removals=diff.filter(d=>!d.after).map(d=>d.key);
 check(!removals.length||destructive.length,'unexpected removal');
 check(diff.length||canonical(before.settings)!==canonical(after.settings)||canonical(before.summary.categories)!==canonical(after.summary.categories),'empty plan');
 const review={batchId:input.batchId,baseVersion:doc.version,day:before.summary.today,diff,
  destructive,removals,schedule:changes(schedule(before),schedule(after)),
  settings:[before.settings,after.settings],categories:[before.summary.categories,after.summary.categories],
  shortfalls:[before.summary.deadlineShortfalls,after.summary.deadlineShortfalls],
  unplaced:after.summary.unplacedIds,warnings:preview.warnings,notices:preview.notices};
 const reviewId=digest([request,doc.data,next,review]);
 return {next,archive,review:{...review,reviewId}};
}

export function planningService({read,write,validate,model,authorize,confirm,reviewClock,clock=()=>new Date()}){
 async function current(mode){
  const stored=await read();
  check(stored?.etag&&await authorize(stored.doc,mode)===true,'not authorized');
  return stored;
 }
 async function call(name,args={}){
  const apply=name==='tasky_plan_apply';
  const {doc,etag}=await current(apply?'apply':'read');
  if(name==='tasky_planning_context')return {...context(model(doc.data),clock()),version:doc.version,
   pending:!!doc.pending,archived:(doc.planningArchive||[]).map(a=>({type:a.type,id:a.record.id,title:a.record.title,batchId:a.batchId}))};
  check(apply||name==='tasky_plan_preview','unknown tool');
  const request=structuredClone(args.batch);
  check(request&&canonical(request).length<=60000&&typeof request.revision==='string','invalid batch');
  const batchId=request.batchId,requestHash=digest(request);
  const receipt=doc.planReceipts?.find(r=>r.batchId===batchId);
  if(receipt){
   check(receipt.requestHash===requestHash,'batch id reused');
   return {state:'already_saved',version:receipt.version,currentVersion:doc.version,unchanged:digest(doc.data)===receipt.dataHash};
  }
  check(!doc.data.planImports?.includes(batchId),'already imported');
  const realNow=clock(), reviewedAt=reviewClock?.();
  const data=model(doc.data);
  const now=reviewedAt&&localDay({location:data.city},reviewedAt)===localDay({location:data.city},realNow)?reviewedAt:realNow;
  const latest=context(data,now).summary.revision;
  const stale=request.revision!==latest;
  if(stale)request.revision=latest;
  let draft;
  try{draft=prepare(doc,request,now,model,validate)}
  catch(e){if(stale||apply)return {state:'review_required',reason:e.message};throw e}
  const {review,next,archive}=draft;
  const refresh=()=>({state:'review_required',batch:request,review});
  if(stale||!apply||args.reviewId!==review.reviewId)return refresh();
  // Never accept a caller-supplied "approved" flag or an unsigned message.
  const decision=await confirm?.(structuredClone(review));
  check(decision?.accepted===true&&decision.reviewId===review.reviewId&&
   canonical(decision.destructive||[])===canonical(review.destructive)&&
   canonical(decision.removals||[])===canonical(review.removals),'user confirmation required');
  const fresh=await current('apply');
  const retry=()=>call('tasky_plan_preview',{batch:request});
  const afterCheck=clock();
  if(fresh.etag!==etag||localDay({location:data.city},afterCheck)!==localDay({location:data.city},now)||
    (!reviewClock&&Math.floor(afterCheck.getTime()/60000)!==Math.floor(now.getTime()/60000)))return retry();
  const version=doc.version+1,dataHash=digest(next);
  const updated={...doc,version,data:next,planningArchive:[...(doc.planningArchive||[]),...archive],
   planReceipts:[...(doc.planReceipts||[]),{batchId,version,requestHash,dataHash}]};
  try{await write(updated,etag)}
  catch(e){if(e.httpStatus===409)return retry();throw e}
  const saved=(await current('apply')).doc;
  if(saved.version!==version||digest(saved.data)!==dataHash||digest(saved.planningArchive)!==digest(updated.planningArchive)||
   !saved.planReceipts?.some(r=>r.requestHash===requestHash)||saved.data.planImports.filter(x=>x===batchId).length!==1)
   return {state:'verify_again',batchId,version:saved.version};
  return {state:'saved',version,batchId,verified:true,affected:review.diff.map(d=>d.key)};
 }
 return call;
}
