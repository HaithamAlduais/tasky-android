// Offline integration harness. The server bundle never loads the Blob SDK,
// bootstrap files or an external process. All identities are inert test labels.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {seed} from './model.mjs';
import {shared,cloudOrigin} from './cloud-contract.mjs';
import {available} from './dot-gateway.mjs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const bearer=label=>'main.'+label.padEnd(25,'_');
const hash=label=>createHash('sha256').update(bearer(label).split('.')[1]).digest('base64url');
export async function fixture(mode='commit',scopes=available(mode)){
 const start={...seed(),demo:false,onboarded:true,firstRun:false,goals:[],tasks:[],entries:[],contacts:[],records:{},planningMemory:[]};
 const store={writes:0,doc:{version:1,data:shared(start),devices:[hash('phone')],agent:{hash:hash('chat'),client:'chatgpt-fixture',until:Date.now()+3600000,planningScopes:scopes}}};
 const io={
  async get(path){
   assert.equal(path,'tasky8/main.json');
   return {stream:JSON.stringify(store.doc),blob:{etag:String(store.writes)}};
  },
  async head(){throw Error('unexpected')},
  async put(path,value,opts){
   assert.equal(path,'tasky8/main.json');
   assert.equal(opts.ifMatch,String(store.writes));store.doc=JSON.parse(value);store.writes++;
  }
 };
 const out=await build({entryPoints:[fileURLToPath(new URL('cloud-api.mjs',import.meta.url))],platform:'node',format:'cjs',bundle:true,write:false,
  loader:{'.md':'text'},external:['@vercel/blob'],define:{BOOTSTRAP_HASHES:'{"main":null}', 'process.env.TASKY_PLANNING_MODE':JSON.stringify(mode)}});
 const mod={exports:{}};
 const mockRequire=name=>{
  if(name==='@vercel/blob')return io;
  if(name==='node:crypto')return {createHash,randomBytes:()=>({toString:()=>String(store.writes)})};
  throw Error('Unexpected import '+name);
 };
 store.now=Date.now();
 class FixtureDate extends Date {
  constructor(...args){super(...(args.length?args:[store.now]))}
  static now(){return store.now}
 }
 new Function('module','exports','require','Date',out.outputFiles[0].text)(mod,mod.exports,mockRequire,FixtureDate);
 async function send(route,body,label,origin=cloudOrigin){
  const reply={code:200,setHeader(){},status(n){this.code=n;return this},json(r){this.data=r},end(){}};
  assert.ok(['mcp','sync'].includes(route));
  if(route==='sync')assert.ok(['reviewGet','reviewApprove','reviewReject','pull','push'].includes(body.op));
  await mod.exports.default({method:'POST',query:{route},headers:{authorization:'Bearer '+bearer(label),origin},body},reply);
  if(reply.code!==200)throw Object.assign(Error(reply.data?.error||'error'),{status:reply.code});
  return reply.data;
 }
 const list=async(label='chat')=>(await send('mcp',{id:1,method:'tools/list'},label)).result.tools.map(t=>t.name);
 const tool=async(name,args={},label='chat')=>{
  const r=await send('mcp',{id:1,method:'tools/call',params:{name:'tasky_'+name,arguments:args}},label);
  const value=r.result.content[0].text;
  if(r.result.isError)throw Error(value);
  return name==='skill'?value:JSON.parse(value);
 };
 const device=(body,label='phone',origin='https://appassets.androidplatform.net')=>send('sync',body,label,origin);
 async function preview(fields={tasks:[{title:'اختبار موافقة الجهاز',area:'عمل',minutes:30,notes:'تجربة محلية'}]},batchId='demo'){
  const c=await tool('planning_context');
  const {batch,review}=await tool('plan_preview',{batch:{version:2,batchId,revision:c.summary.revision,...fields}});
  assert.ok(review);
  return {batch,reviewId:review.reviewId};
 }
 const request=async(...args)=>{
  const p=await preview(...args);
  assert.equal((await tool('plan_request',p)).state,'awaiting_device');
  return p;
 };
 const approval=async()=>{
  const {review,items,sequence}=await device({op:'reviewGet'});
  return {op:'reviewApprove',items,sequence,reviewId:review.reviewId,version:review.baseVersion};
 };
 return {store,start,device,tool,list,preview,request,approval};
}
