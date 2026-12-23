import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seed,makePlan} from './model.mjs';
import {previewPlan,decodePlan,handoff,snapshot} from './exchange.mjs';
import {fromProfile,toProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
const guide=readFileSync(new URL('../TASKY_AGENT.md',import.meta.url),'utf8');
const samples=guide.split('\n').filter(s=>s.startsWith('{"version"'));
const now=new Date('2026-12-20T02:00Z');
const base={...seed(),freedom:true,calendarOnly:true,demo:false,onboarded:true,tasks:[],goals:[],readAnchor:'2026-12-19'};
const add=(input,d=base)=>previewPlan(d,typeof input==='string'?input:JSON.stringify(input),now);
test('both examples in the exported AI instructions import as written',()=>{
 assert.equal(samples.length,2);
 const draft=add(samples[0]);assert.equal(draft.rows.length,6);
 const {tasks,goals,windows,customAreas}=draft.fields;
 assert.deepEqual(customAreas,['إنتاج']);assert.equal(goals[0].milestones[0].id,tasks[0].milestoneId);
 assert.equal(tasks[1].dependsOn,tasks[0].id);assert.equal(base.tasks.length,0);
 const data={...base,...draft.fields},p=makePlan(data,'2026-12-20',now);
 assert.equal(p.tasks[tasks[0].id].bookings[0].blockId,windows[0].id);
 assert.ok(p.tasks[tasks[1].id].bookings[0].start>=p.tasks[tasks[0].id].bookings[0].end);
 const phone=fromProfile(toProfile(freshState(),data));
 assert.deepEqual(phone.customAreas,customAreas);assert.throws(()=>add(samples[0],phone));
 const family=add(samples[1]);assert.equal(family.fields.tasks[0].area,'علاقات');
 assert.equal(makePlan({...base,...family.fields},'2026-12-20',now).days[0].bookings.length,2)
});
test('bulk validation blocks code, cycles, past, unsupported operations and reference errors',()=>{
 for(const input of ['eval(1)',{title:'bad',script:'test'},{deleteAll:true},{categories:['عمل']},{tasks:[{id:'a',title:'a',after:'b'},{id:'b',title:'b',after:'a'}]},{title:'a',goalId:'missing'},{title:'a',earliest:'2026-10-20'},{title:'conflict',start:'dhuhr'},{title:'negative',minutes:-1},{title:'bad',start:'33:70'},{title:'a',after:'missing'}])assert.throws(()=>add(input));
 assert.equal(base.tasks.length,0)
});
test('one title uses local capture, repeated paste blocked, preserve existing partial progress and notes',()=>{
 const a=add('```json\n{"title":"قراءة رواية ٤٠ دقيقة"}\n```');
 const t=a.fields.tasks[0];assert.equal(t.minutes,40);assert.equal(t.area,'أدب');
 const d={...base,...a.fields,tasks:[{...t,doneMinutes:15,notes:'PRIVATE'}]};
 assert.throws(()=>add({title:t.title},d));
 const x=add({title:'new',after:t.id},d);
 assert.equal(x.fields.tasks[0].doneMinutes,15);
 const report=snapshot(d,{},now);
 assert.equal(report.sections[2][1][0].remaining,25);
 assert.equal(report.summary.today,'2026-12-20');assert.equal(report.summary.time,'05:00');
 assert.equal(report.sections.at(-1)[1].length,42)
});
test('scope is opt in, no raw bank data, contact directory, GPS or other unrelated fields',()=>{
 const d={...base,tasks:[{id:'t',title:'work',minutes:30,area:'عمل',notes:'CONFIDENTIAL'}],contacts:[{title:'FRIEND'}],entries:[{title:'MERCHANT',bankId:'SECRET',amount:5,kind:'expense'}],records:{'2026-12-20':{sleep:7,private:'SECRET'}},blocked:['SECRET']};
 const raw=handoff(d,{},guide,now);
 for(const s of ['CONFIDENTIAL','FRIEND','MERCHANT','24.7136','SECRET'])assert.ok(!raw.includes(s));
 const opt=handoff(d,{people:true,notes:true,money:true,health:true,worship:true},guide,now);
 for(const s of ['CONFIDENTIAL','FRIEND','MERCHANT'])assert.ok(opt.includes(s));
 assert.ok(!opt.includes('SECRET'));
});
test('add to a previously exported milestone by its stable ID',()=>{
 const d={...base,...add(samples[0]).fields},g=d.goals[0];
 const next=add({title:'تسليم الفيديو',goalId:g.id,milestoneId:g.milestones[0].id},d);
 assert.equal(next.fields.tasks.at(-1).area,'إنتاج');assert.equal(next.fields.goals.length,1)
});
