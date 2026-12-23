import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {startSyncServer} from '../scripts/tasky-sync-server.mjs';
import {pairDevice,createAgendaSync} from '../src/agenda-sync.mjs';
import {agendaOf,receiveAgenda} from './connection.mjs';
import {seed} from './model.mjs';

test('paired v5 agenda sends only scheduling data and round-trips a real stdio progress command',async t=>{
 const server=await startSyncServer({port:0,directory:mkdtempSync(join(tmpdir(),'tasky-mcp-test-'))});
 const client=new Client({name:'tasky-test',version:'1'});
 t.after(async()=>{await client.close();await server.close()});
 const {token}=server.store.addDevice('test');
 const map=new Map();
 const storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 await pairDevice(server.url,server.store.startPairing().code,{storage});
 let phone={...seed(),onboarded:true,demo:false,tasks:[],goals:[],records:{secret:'test'},blocked:['test']};
 const sync=createAgendaSync({storage,getProfile:()=>agendaOf(phone),applyProfile:fn=>{phone=receiveAgenda(phone,fn(agendaOf(phone)))}});
 await sync.sync();
 assert.equal(sync.status().version,1);
 const doc=server.store.read().document;
 for(const key of ['tasky5','records','contacts','blocked','entries','activeSession'])assert.equal(doc[key],undefined);
 await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../scripts/tasky-mcp.mjs',import.meta.url)),'--store',server.url],env:{TASKY_SYNC_TOKEN:token}}));
 const call=async(name,args={})=>{
   const result=await client.callTool({name,arguments:args});
   assert.equal(result.structuredContent.ok,true,result.structuredContent.message);
   return result.structuredContent
 };
 const apply=async(change,requestId)=>{
   const p=await call('tasky_preview_change',{change});
   return call('tasky_apply_change',{proposalId:p.proposal.id,requestId});
 };
 await apply({type:'create',input:{title:'Round trip',minutes:60,lifeArea:'learning',project:'SkillTree',goalTitle:'New goal',milestoneTitle:'First stage'}},'test-create-1');
 const task=(await call('tasky_list_tasks')).tasks[0];
 await apply({type:'progress',taskId:task.id,expectedVersion:task.version,minutes:20},'test-progress-1');
 await sync.sync();
 assert.equal(phone.tasks.length,1);
 assert.equal(phone.goals[0].project,'SkillTree');
 assert.equal(phone.goals[0].milestones[0].id,phone.tasks[0].milestoneId);
 assert.equal(phone.goals[0].id,phone.tasks[0].goalId);
 assert.equal(phone.tasks[0].doneMinutes,20);
 assert.equal(phone.records.secret,'test');
 phone.tasks[0]={...phone.tasks[0],title:'Edited on phone'};
 await sync.sync();
 const edited=(await call('tasky_list_tasks')).tasks[0];
 assert.equal(edited.title,'Edited on phone');
 assert.equal(edited.remaining,40);
});
