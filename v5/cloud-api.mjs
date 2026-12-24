import {readGrant,showConsent} from './authorize-page.mjs';
import {guide} from './dot-guide.mjs';
import {available,gateway,requestedScopes,tokenScopes} from './dot-gateway.mjs';
// Dormant unless deliberately configured in a reviewed deployment.
const planningMode=process.env.TASKY_PLANNING_MODE||'off';
const planning=(id,hash)=>gateway({mode:planningMode,id,hash,load,write,model,validate});
import {get,put,head} from '@vercel/blob';
import {createHash,randomBytes} from 'node:crypto';
import {mergeCategoryPreferences,shared,cloudOrigin as base} from './cloud-contract.mjs';
import {previewPlan} from './exchange.mjs';
import {assistantState,commandsFormat,expandCommands} from './assistant-sync.mjs';
import skill from '../TASKY_SKILL.md';
const secrets=BOOTSTRAP_HASHES;
const resource=base+'/mcp';
const mobile='https://appassets.androidplatform.net';
const sha=v=>createHash('sha256').update(v).digest('base64url');
const random=()=>randomBytes(32).toString('base64url');
const requireThat=(condition,status=400,reason='invalid_request')=>{if(!condition)throw Object.assign(new Error(reason),{httpStatus:status})};
function parseToken(token){
 const [id,secret,extra]=String(token||'').split('.');
 requireThat(Object.hasOwn(secrets,id)&&secret&&!extra&&secret.length>=20,401,'unauthorized');
 return {id,hash:sha(secret)};
}
const file=id=>'tasky8/'+id+'.json';
async function load(id){
 const item=await get(file(id),{access:'private',useCache:false});
 if(!item)return null;
 const value=await new Response(item.stream).json();
 // A compressed GET can carry a weak representation validator. Only use the
 // strong object ETag after matching it to the revision returned by GET.
 let etag=item.blob.etag;
 if(etag?.startsWith('W/')){
  const original=await head(file(id));
  requireThat(original.etag===etag.slice(2),409,'conflict');
  etag=original.etag;
 }
 return {doc:value,etag};
}
async function write(id,doc,etag,create=false){
 requireThat(create||!!etag,503,'no_version');
 doc.writeId=random();
 const content=JSON.stringify(doc);
 requireThat(Buffer.byteLength(content)<1800000,413,'too_large');
 try{
  await put(file(id),content,{access:'private',contentType:'application/json',addRandomSuffix:false,...(create?{}:{allowOverwrite:true,ifMatch:etag})});
 }catch(e){
  if(/Precondition|Conflict|already exists|condition failed/i.test(e.name+' '+e.message)){
   const latest=await load(id);
   if(latest?.doc?.writeId===doc.writeId)return;
   console.warn('Conditional write declined',e.name,etag===latest?.etag);
   requireThat(false,409,'conflict');
  }
  throw e;
 }
}
function archivedCategoryReferences(doc){
 const counts=Object.create(null);
 for(const {type,record} of doc.planningArchive||[]){
  const raw=type==='goal'?(record?.route||record?.area):type==='task'?record?.area:null;
  const id=['عائلتي','أسرتي'].includes(raw)?'علاقات':raw;
  if(id)counts[id]=(counts[id]||0)+1;
 }
 return counts;
}
function validate(data){
 requireThat(data&&['tasks','goals','entries','contacts'].every(k=>Array.isArray(data[k]))&&data.city?.timeZone&&data.records);
 requireThat(data.tasks.length<=3000&&data.goals.length<=1000&&new Set(data.tasks.map(t=>t.id)).size===data.tasks.length);
 for(const t of data.tasks)requireThat(t?.id&&typeof t.title==='string'&&Number.isFinite(t.minutes));
 requireThat(data.cleanCategories===undefined||typeof data.cleanCategories==='boolean');
 requireThat(data.hiddenCategories===undefined||Array.isArray(data.hiddenCategories)&&data.hiddenCategories.length<=300&&data.hiddenCategories.every(a=>typeof a==='string'&&a.length>0&&a.length<=32&&a!=='أخرى'));
 return shared(data);
}
const model=d=>({...d,calendarOnly:true,demo:false,onboarded:true,freedom:true,balanced:true,weeklyQuran:true});
const authHeader=req=>req.headers.authorization?.match(/^Bearer ([^ ]+)$/i)?.[1];
const view=(doc,version)=>({version:doc.version,...(version===doc.version?{}:{data:doc.data}),pending:doc.pending,categoryCatalog:true,archivedCategories:archivedCategoryReferences(doc),devices:doc.devices.length,dot:!!doc.agent,codex:!!doc.desktopAgent,
 reviewAvailable:planningMode==='commit'&&doc.agent?.review?.expires>Date.now()});
async function sync(req,body){
 const {op}=body;
 const issue=op==='activate'||op==='join';
 const {id,hash}=parseToken(issue?body.code:authHeader(req));
 if(op==='activate')requireThat(secrets[id]===hash,401,'unauthorized');
 const saved=await load(id);
 if(op==='activate'){
  requireThat(!saved,409,'used');
  const key=random();
  const doc={data:validate(body.data),devices:[sha(key)],version:1,pending:null};
  await write(id,doc,null,true);
  return {...view(doc),token:id+'.'+key};
 }
 const {doc,etag}=saved||{};
 requireThat(doc,401,'unauthorized');
 if(op==='join'){
  requireThat(doc.join?.hash===hash&&doc.join.until>Date.now()&&doc.devices.length<10,401,'invalid_code');
  const key=random();doc.devices.push(sha(key));delete doc.join;
  await write(id,doc,etag);
  return {...view(doc),token:id+'.'+key};
 }
 requireThat(doc.devices.includes(hash),401,'revoked');
 if(['reviewGet','reviewApprove','reviewReject'].includes(op)){
  requireThat(req.headers.origin===mobile,403);
  return planning(id,hash).device(body);
 }
 if(op==='pull')return view(doc,body.version);
 if(op==='pair'||op==='dot'){
  const secret=randomBytes(16).toString('base64url');
  doc[op==='pair'?'join':'grant']={hash:sha(secret),until:Date.now()+600000};
  await write(id,doc,etag);
  return {code:id+'.'+secret};
 }
 if(op==='revoke'){
  doc.devices=[hash];delete doc.join;delete doc.grant;delete doc.agent;delete doc.desktopAgent;delete doc.code;doc.pending=null;
 }else if(op==='reject'){
  requireThat(doc.pending?.id===body.id,409,'conflict');doc.pending=null;
 }else if(op==='push'){
  requireThat(body.version===doc.version,409,'conflict');
  requireThat(body.data&&typeof body.data==='object');
  const next=validate(mergeCategoryPreferences(doc.data,body.data));
  const archives=archivedCategoryReferences(doc);
  requireThat(!(next.hiddenCategories||[]).some(a=>!doc.data.hiddenCategories?.includes(a)&&archives[a]),409,'category_referenced');
  doc.data=next;doc.version++;
  if(doc.pending&&doc.data.planImports?.includes(doc.pending.batchId))doc.pending=null;
 }else requireThat(false);
 await write(id,doc,etag);
 return view(doc,doc.version);
}

import {redirectOk,isDesktop} from './cloud-redirect.mjs';
const registered=uri=>(isDesktop(uri)?'codex-':'chatgpt-')+sha(uri);
const resourceMeta={resource,authorization_servers:[base],scopes_supported:['agenda','offline_access'],bearer_methods_supported:['header']};
const authMeta={issuer:base,authorization_endpoint:base+'/authorize',token_endpoint:base+'/token',registration_endpoint:base+'/register',response_types_supported:['code'],scopes_supported:['agenda','offline_access'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],authorization_response_iss_parameter_supported:true};
for(const meta of [resourceMeta,authMeta])meta.scopes_supported.push(...available(planningMode));
function validateAuth(v){
 requireThat(redirectOk(v.redirect_uri)&&v.client_id===registered(v.redirect_uri)&&v.response_type==='code'&&v.code_challenge_method==='S256'&&/^[\w-]{43}$/.test(v.code_challenge)&&v.state&&v.state.length<1500);
 requireThat(!v.resource||v.resource===resource);
 requireThat(!v.scope||v.scope.split(' ').every(k=>authMeta.scopes_supported.includes(k)));
}
async function authorize(req,res,query,body){
 validateAuth(query);
 const client=isDesktop(query.redirect_uri)?'Codex Desktop':'ChatGPT';
 const scopes=requestedScopes(query.scope,planningMode,query.client_id);
 const form=reason=>showConsent(res,client,random(),reason,scopes);
 if(req.method==='GET')return form();
 requireThat(req.method==='POST'&&req.headers.origin===base,403);
 const grant=readGrant(body.grant);
 if(!grant)return form('format');
 const {id,hash}=parseToken(grant);
 requireThat(!scopes.length||(id==='main'&&body.planningConsent===scopes.join(' ')),403);
 const {doc,etag}=await load(id)||{};
 if(doc?.grant?.hash!==hash||doc.grant.until<=Date.now())return form('expired');
 const key=random();
 doc.code={hash:sha(key),challenge:query.code_challenge,client:query.client_id,redirect:query.redirect_uri,until:Date.now()+120000};
 if(scopes.length)doc.code.planningScopes=scopes;
 delete doc.grant;
 await write(id,doc,etag);
 const url=new URL(query.redirect_uri);
 url.searchParams.set('code',id+'.'+key);url.searchParams.set('state',query.state);url.searchParams.set('iss',base);
 res.writeHead(303,{Location:url.href});res.end();
}
async function token(body){
 const refresh=body.grant_type==='refresh_token';
 requireThat(refresh||body.grant_type==='authorization_code');
 const {id,hash}=parseToken(refresh?body.refresh_token:body.code);
 const {doc,etag}=await load(id)||{};
 requireThat(doc&&(!body.resource||body.resource===resource),400,'invalid_grant');
 const slot=String(body.client_id).startsWith('codex-')?'desktopAgent':'agent';
 const source=refresh?doc[slot]:doc.code;
 requireThat(source&&source.client===body.client_id,400,'invalid_client');
 if(refresh)requireThat(source.refresh===hash&&source.refreshUntil>Date.now(),400,'invalid_grant');
 else requireThat(source.hash===hash&&source.until>Date.now()&&source.redirect===body.redirect_uri&&typeof body.code_verifier==='string'&&sha(body.code_verifier)===source.challenge,400,'invalid_grant');
 const scopes=tokenScopes(source,planningMode,slot,id,body.scope);
 const access=random(),renew=random();
 doc[slot]={hash:sha(access),until:Date.now()+3600000,refresh:sha(renew),refreshUntil:Date.now()+30*86400000,client:source.client};
 if(scopes.length)doc[slot].planningScopes=scopes;
 if(!refresh)delete doc.code;
 await write(id,doc,etag);
 return {access_token:id+'.'+access,refresh_token:id+'.'+renew,token_type:'Bearer',expires_in:3600,scope:['agenda','offline_access',...scopes].join(' ')};
}
const empty={type:'object',properties:{},additionalProperties:false};
const tools=[
 ['tasky_skill','Read the Tasky planning skill.'],
 ['tasky_state','Read the current synced agenda, progress and revision.'],
 ['tasky_preview','Preview one tasky/actions-1 batch against live records without writing.'],
 ['tasky_propose','Queue a requested batch for human review in Tasky. Does not apply edits.']
].map(([name,description],i)=>({name,description,inputSchema:i<2?empty:{type:'object',properties:{batch:{type:'string',description:'One JSON object as a string'}},required:['batch'],additionalProperties:false},
 annotations:{readOnlyHint:i<3,destructiveHint:false,openWorldHint:false,idempotentHint:true},securitySchemes:[{type:'oauth2',scopes:['agenda']}]}));
async function mcp(req,res,v){
 const json=(result,error)=>res.json({jsonrpc:'2.0',id:v.id,...(error?{error}:{result})});
 if(v.method==='initialize')return json({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(v.params?.protocolVersion)?v.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'tasky',version:'8.0.0'}});
 if(v.method?.startsWith('notifications/'))return res.status(202).end();
 if(v.method==='ping')return json({});
 if(v.method==='tools/list'&&(!available(planningMode).length||!req.headers.authorization))return json({tools});
 if(!['tools/list','tools/call'].includes(v.method))return json(null,{code:-32601,message:'Method not found'});
 const {id,hash}=parseToken(authHeader(req));
 const {doc,etag}=await load(id)||{};
 requireThat([doc?.agent,doc?.desktopAgent].some(a=>a?.hash===hash&&a.until>Date.now()),401,'unauthorized');
 const name=v.params?.name;
 const bridge=planning(id,hash);
 if(v.method==='tools/list')return json({tools:[...tools,...bridge.list(doc)]});
 const answer=(r,isError=false)=>json({content:[{type:'text',text:typeof r==='string'?r:JSON.stringify(r)}],isError});
 if(name==='tasky_skill')return answer(guide(skill,bridge.list(doc).map(t=>t.name)));
 if(name==='tasky_planning_context'||name?.startsWith?.('tasky_plan_')){
  try{return answer(await bridge.tool(v.params))}
  catch(e){return answer(e.httpStatus?e.message:'Unable to validate or verify this batch. Read the latest context before retrying.',true)}
 }
 const data=model(doc.data),now=new Date();
 if(name==='tasky_state')return answer({...assistantState(data,{},now),pendingBatch:doc.pending?.batchId});
 if(!['tasky_propose','tasky_preview'].includes(name))return json(null,{code:-32602,message:'Unknown tool'});
 let raw=v.params.arguments?.batch;
 let result,input;
 try{
  requireThat(typeof raw==='string'&&raw.length<=60000);
  input=JSON.parse(raw);requireThat(input?.format===commandsFormat);
  // Older apps already understand version 2. Resolve aliases under the
  // supplied revision so later phone edits cannot retarget a removal.
  if(Array.isArray(input.commands)&&input.commands.some(c=>c?.[0]==='delete')){
   raw=JSON.stringify(expandCommands(data,input));requireThat(raw.length<=60000);
  }
  if(name==='tasky_propose'&&doc.pending){
   if(doc.pending.raw===raw)return answer({reviewRequired:true,saved:false,batchId:doc.pending.batchId});
   return answer('A batch already awaits review.',true);
  }
  result=previewPlan(data,raw,now);
 }catch(e){return answer(e.message,true)}
 if(name==='tasky_propose'){
  doc.pending={id:random(),batchId:input.batchId,raw,at:now.toISOString()};
  await write(id,doc,etag);
 }
 return answer({saved:false,reviewRequired:name==='tasky_propose',batchId:input.batchId,rows:result.rows,warnings:result.warnings,notices:result.notices,moved:result.moved});
}
export default async function handler(req,res){
 const path=req.query.route||'sync';
 // Deployment-specific aliases must not remain alternate paths to the agenda
 // after a rollback. Discovery can still be checked before promotion.
 if(process.env.VERCEL==='1'&&req.headers.host!==new URL(base).host&&
    !['issuer','resource'].includes(path))return res.status(403).json({error:'use_canonical_host'});
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 const origin=req.headers.origin;
 if(origin===mobile||origin===base){
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type,MCP-Protocol-Version');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
 }
 if(req.method==='OPTIONS')return res.status(204).end();
 try{
  requireThat(!origin||origin===mobile||origin===base,403);
  const body=typeof req.body==='string'?Object.fromEntries(new URLSearchParams(req.body)):req.body||{};
  if(path==='resource')return res.json(resourceMeta);
  if(path==='issuer')return res.json(authMeta);
  if(path==='authorize')return await authorize(req,res,req.query,body);
  requireThat(req.method==='POST',405);
  if(path==='token')return res.json(await token(body));
  if(path==='register'){
   requireThat(Array.isArray(body.redirect_uris)&&body.redirect_uris.length===1&&redirectOk(body.redirect_uris[0]));
   return res.status(201).json({client_id:registered(body.redirect_uris[0]),redirect_uris:body.redirect_uris,token_endpoint_auth_method:'none',grant_types:authMeta.grant_types_supported,response_types:['code']});
  }
  if(path==='mcp')return await mcp(req,res,body);
  if(path==='sync'){
   for(let i=0;i<3;i++){
    try{
     const reply=await sync(req,body);
     if(req.headers.origin!==mobile&&reply?.reviewAvailable)delete reply.reviewAvailable;
     return res.json(reply);
    }
    catch(e){
     if(e.httpStatus!==409||i===2||body.op==='activate'||String(body.op).startsWith('review'))throw e;
     await new Promise(resolve=>setTimeout(resolve,250*(1+i)));
    }
   }
  }
  return res.status(404).end();
 }catch(e){
  if(e.httpStatus===401)res.setHeader('WWW-Authenticate','Bearer resource_metadata="'+base+'/.well-known/oauth-protected-resource/mcp"');
  if(path==='authorize'&&req.method==='POST'&&req.headers.origin===base&&(!e.httpStatus||e.httpStatus===409))return showConsent(res,isDesktop(req.query.redirect_uri)?'Codex Desktop':'ChatGPT',random(),e.httpStatus===409?'conflict':'retry');
  if(!e.httpStatus)console.error('Tasky request failed',e.name,String(e.message).slice(0,100));
  return res.status(e.httpStatus||503).json({error:e.httpStatus?e.message:'unavailable'});
 }
}



