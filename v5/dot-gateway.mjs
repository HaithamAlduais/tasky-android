import {planningTools,planningHandler} from './planning-tools.mjs';

const read='planning.read',preview='planning.preview',apply='planning.apply',remove='planning.remove';
const required={
 tasky_planning_context:[read],
 tasky_plan_preview:[read,preview],
 tasky_plan_request:[read,preview,apply],
 tasky_plan_apply:[read,preview,apply]
};
const catalog=[...planningTools,{
 name:'tasky_plan_request',description:'Send the exact reviewed batch to the paired Tasky app for confirmation. Does not apply agenda edits. Never send a device token.',
 inputSchema:planningTools[2].inputSchema,
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
}];
const check=(ok,msg='forbidden',httpStatus=403)=>{if(!ok)throw Object.assign(Error(msg),{httpStatus})};
export const available=mode=>mode==='commit'?[read,preview,apply,remove]:mode==='preview'?[read,preview]:[];
export function requestedScopes(scope,mode,client){
 const values=[...new Set((scope||'').split(' ').filter(x=>x.startsWith('planning.')))];
 check(values.every(s=>client.startsWith('chatgpt-')&&available(mode).includes(s)));
 check(!values.length||values.includes(read));
 check(!values.includes(preview)||values.includes(read));
 check(!values.includes(apply)||values.includes(preview));
 check(!values.includes(remove)||values.includes(apply));
 return values;
}
export function tokenScopes(source,mode,slot,id,requested){
 const granted=(source.planningScopes||[]).filter(s=>available(mode).includes(s));
 const wanted=requested===undefined?granted:requestedScopes(requested,mode,source.client);
 check(wanted.every(s=>granted.includes(s)));
 check(!wanted.length||(id==='main'&&slot==='agent'&&source.client.startsWith('chatgpt-')));
 return wanted;
}
const sensitive=batch=>batch?.changes?.some?.(c=>['delete','archive'].includes(c?.op));
export function gateway({mode='off',id,hash,load,write,model,validate,clock=()=>new Date()}){
 const time=()=>clock().getTime();
 function allowed(doc,name,batch,identity=hash){
  const a=doc?.agent;
  return id==='main'&&!!identity&&a?.hash===identity&&a.until>time()&&a.client?.startsWith('chatgpt-')&&
   !!required[name]&&[...required[name],...(sensitive(batch)&&required[name].includes(apply)?[remove]:[])]
    .every(s=>available(mode).includes(s)&&a.planningScopes?.includes(s));
 }
 function list(doc){
  return catalog.filter(t=>allowed(doc,t.name)).map(t=>({...t,
   securitySchemes:[{type:'oauth2',scopes:['agenda',...required[t.name]]}]}));
 }
 const readDoc=async()=>{
  const state=await load(id);
  check(state?.doc&&state.etag);
  return state;
 };
 // Each call pins a single storage generation. Only the normal service may
 // commit, using its own fresh permission check, If-Match and read-back.
 async function run(state,name,args,owner=false,reviewedAt){
  const {doc,etag}=state;
  const agentHash=owner?doc.agent?.hash:hash;
  const checkScope=other=>owner?other===doc:allowed(other,name,args.batch);
  const action=name==='tasky_plan_request'?'tasky_plan_preview':name;
  const pending=doc.agent?.review;
  let initial=true;
  const handle=planningHandler({id,hash:agentHash,model,validate,clock,
    reviewClock:typeof reviewedAt==='number'?()=>new Date(reviewedAt):undefined,
   load:async()=>{if(initial){initial=false;return state}return readDoc()},
   consent:checkScope,
   confirm:review=>{
    check(!owner&&name==='tasky_plan_apply'&&pending?.decision?.reviewId===review.reviewId&&
     pending.expires>time()&&doc.devices.includes(pending.decision.device),'device_approval_required');
    return pending.decision;
   },
   write:async(_,updated,match)=>{
    check(!owner&&name==='tasky_plan_apply'&&match===etag&&pending?.expires>time()&&allowed(updated,name,args.batch));
    const agent={...updated.agent};delete agent.review;
    await write(id,{...updated,agent},match);
   }});
  const result=await handle({name:action,arguments:args});
  return JSON.parse(result.content[0].text);
 }
 async function tool({name,arguments:args={}}){
  const state=await readDoc(),{doc,etag}=state;
  check(catalog.some(t=>t.name===name)&&allowed(doc,name,args.batch));
  const active=doc.agent.review;
  const pinned=active?.expires>time()&&active.reviewId===args.reviewId?active.reviewedAt:undefined;
  if(name!=='tasky_plan_request')return run(state,name,args,false,name==='tasky_plan_apply'?pinned:undefined);
  check(Object.keys(args).length===2&&typeof args.reviewId==='string'&&args.batch,'invalid_request',400);
  // Bind the review to one server-chosen scheduling time for its short lifetime.
  // Live authorization, data revision and the device decision are still checked.
  const reviewedAt=pinned??time();
  const result=await run(state,name,{batch:args.batch},false,reviewedAt);
  if(!result.review||result.review.reviewId!==args.reviewId)return result;
  if(active?.expires>time()){
   check(active.reviewId===args.reviewId,'another_review_pending',409);
   return {state:active.decision?'approved':'awaiting_device',expires:active.expires};
  }
  const sequence=(doc.reviewSequence||0)+1;
  const review={sequence,batch:result.batch,reviewId:args.reviewId,reviewedAt,expires:Math.min(reviewedAt+600000,doc.agent.until)};
  await write(id,{...doc,reviewSequence:sequence,agent:{...doc.agent,review}},etag);
  return {state:'awaiting_device',expires:review.expires};
 }
 // Called exclusively from the device-authenticated sync route. No MCP
 // method accepts a device identity, approval decision or approval proof.
 async function device(body){
  const state=await readDoc(),{doc,etag}=state;
  check(id==='main'&&mode==='commit'&&!!hash&&doc.devices.includes(hash)&&hash!==doc.agent?.hash);
  const item=doc.agent?.review;
  if(!item||item.expires<=time())return {state:'none'};
  check(allowed(doc,'tasky_plan_request',item.batch,doc.agent.hash));
  if(body.op!=='reviewGet')check(body.sequence===item.sequence,'stale',409);
  if(body.op==='reviewReject'){
   check(body.reviewId===item.reviewId,'stale',409);
   const agent={...doc.agent};delete agent.review;
   await write(id,{...doc,agent},etag);return {state:'rejected'};
  }
  check(['reviewGet','reviewApprove'].includes(body.op),'invalid_request',400);
  const result=await run(state,'tasky_plan_request',{batch:item.batch},true,item.reviewedAt);
  const r=result.review;
  if(!r||r.reviewId!==item.reviewId)return {state:'stale',reviewId:item.reviewId,sequence:item.sequence};
  const items=[...r.destructive.map(x=>[x.op,x.type,x.id,x.day,x.policy].filter(Boolean).join(' · ')),...r.removals];
  if(body.op==='reviewGet')return {state:item.decision?'approved':'waiting',review:r,items,sequence:item.sequence,expires:item.expires};
  check(!item.decision&&body.reviewId===item.reviewId&&body.version===doc.version&&item.expires>time()&&
   JSON.stringify(body.items)===JSON.stringify(items),'stale_or_incomplete',409);
  const decision={device:hash,accepted:true,reviewId:r.reviewId,destructive:r.destructive,removals:r.removals};
  await write(id,{...doc,agent:{...doc.agent,review:{...item,decision}}},etag);
  return {state:'approved',reviewId:r.reviewId};
 }
 return {list,tool,device};
}
