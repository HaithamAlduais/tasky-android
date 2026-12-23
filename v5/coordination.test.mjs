import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan} from './model.mjs';
import {assistantState,exchangePacket,checkpoint,commandsFormat} from './assistant-sync.mjs';
import {previewPlan} from './exchange.mjs';
import {waitingFor} from './work-rules.mjs';
import {status} from './coordination.mjs';
import {timeBudget} from './time-budget.mjs';
const day='2026-12-22',now=new Date(day+'T05:00Z');
const base={...seed(),balanced:true,calendarOnly:true,freedom:true,focusDays:{},goals:[],tasks:[],contacts:[],entries:[],records:{}};
const preview=(d,input)=>previewPlan(d,JSON.stringify(input),now);
const saved=(d,input)=>({...d,...preview(d,input).fields});
const batch=(revision,batchId,commands)=>({format:commandsFormat,revision,batchId,commands});
const state=d=>assistantState(d,{},now);
const plan=d=>makePlan(d,day,now);
const initial=saved(base,{goals:[{id:'g',title:'إطلاق',area:'عمل'}],milestones:[{id:'m',goalId:'g',title:'الإنتاج'}],tasks:['تصميم','مراجعة','نشر'].map(title=>({title,minutes:30,goalId:'g',milestoneId:'m'}))});
test('one batch delegates then releases a personal review only after confirmation',()=>{
 const d=saved(base,batch(state(base).revision,'new',[
  ['add','إعداد نسختين',60,null,{owner:'Hermes',as:'A1'}],
  ['add','مراجعة النسختين',15,null,{gate:{task:'A1'}}]
 ]));
 assert.equal(d.tasks[1].gate.task,d.tasks[0].id);
 assert.equal(timeBudget(d,plan(d),day).booked,0);
 const next=saved(d,batch(state(d).revision,'finish',[['progress','T1',60]]));
 assert.equal(timeBudget(next,plan(next),day).booked,15);
});
test('one batch combines moves, explicit ordering, memory and new delegated work',()=>{
 const source=JSON.stringify(initial);
 const request=batch(state(initial).revision,'combined',[
  ['move',['T1','T2','T3'],'2026-12-23'],['order','M1',['T3','T2','T1']],
  ['remember','decision','flow','دفعة واحدة'],['add','مونتاج',90,'M1',{owner:'Hermes'}]]);
 const draft=preview(initial,request);
 assert.equal(JSON.stringify(initial),source);
 const d={...initial,...draft.fields},[one,two,three,agent]=d.tasks;
 assert.ok(draft.changed);
 assert.equal(one.dependsOn,two.id);assert.equal(two.dependsOn,three.id);
 assert.equal(one.earliest,'2026-12-23');
 assert.equal(agent.milestoneId,one.milestoneId);
 assert.equal(state(d).memory,null);
 assert.equal(assistantState(d,{memory:true},now).memory[0].text,'دفعة واحدة');
 assert.equal(plan(d).tasks[agent.id].bookings.length,0);
 assert.throws(()=>preview(d,request),/مسبق/);
 assert.throws(()=>preview(d,{...request,batchId:'new'}),/تغيّرت/);
 assert.throws(()=>preview(initial,batch(request.revision,'bad',[['move','T9',day]])),/T9/);
 assert.throws(()=>preview(initial,batch(request.revision,'bad',[['move','T2',day],['move','T2','2027-01-01']])),/متعارضان/);
});
test('release requires delegated result, count, date and personal approval. No fake focus',()=>{
 const data=saved(base,{tasks:[
  {id:'delegated',title:'الفيديو',minutes:90,owner:'Hermes'},
  {title:'مراجعة الفيديو',minutes:15,gate:{all:[{task:'delegated'},{date:day},{count:{name:'مقاطع',target:3}},{any:[{approval:'موافقة'},{flag:'تأكيد'}]}]}}
 ]});
 const [agent,review]=data.tasks;
 assert.equal(timeBudget(data,plan(data),day).booked,0);
 assert.ok(waitingFor(data,review,day,plan(data)));
 const done=saved(data,batch(state(data).revision,'credit',[['progress','T1',90]]));
 assert.ok(done.tasks[0].completed);
 assert.equal(status(review,done,day),'condition');
 const ready={...done,tasks:[done.tasks[0],{...review,signals:{'approval:موافقة':true,'count:مقاطع':3}}]};
 assert.equal(plan(ready).tasks[review.id].bookings[0].minutes,15);
 assert.equal(timeBudget(ready,plan(ready),day).done,0);
 assert.equal(status(ready.tasks[1],ready,'2026-12-21'),'condition');
 assert.equal(agent.completed,undefined);
 assert.throws(()=>preview(data,batch(state(data).revision,'bad',[['set','T2',{signals:{}}]])));
 assert.throws(()=>preview(data,batch(state(data).revision,'bad',[['set','T1',{gate:{task:'T2'}}]])),/حلقة/);
});
test('delta replaces only changed rows, handles removal and rejects scope drift',()=>{
 const first=exchangePacket(initial,{},now),old=JSON.parse(first.text);
 assert.throws(()=>exchangePacket(initial,{},now,true));
 const d=saved({...initial,syncBase:first.point},batch(old.revision,'delta',[['set','T2',{title:'تدقيق'}]]));
 const next=exchangePacket(d,{},now,true),delta=JSON.parse(next.text);
 assert.ok(next.text.length<first.text.length);
 assert.equal(delta.base,old.token);
 assert.equal(delta.rows.tasks.put.T2.title,'تدقيق');
 assert.throws(()=>exchangePacket(d,{memory:true},now,true));
 function apply(s,delta){
  const updated={...s,...delta.set};delete updated.token;
  for(const k of delta.remove)delete updated[k];
  for(const [key,{put,drop}] of Object.entries(delta.rows)){
   updated[key]={...s[key],...put};
   for(const id of drop)delete updated[key][id];
  }
  return updated;
 }
 const rebuilt=apply(old,delta);
 assert.deepEqual(rebuilt,state(d));
 assert.equal(checkpoint(rebuilt).token,delta.token);
 const removed={...d,syncBase:next.point,tasks:d.tasks.slice(0,2)};
 const gone=JSON.parse(exchangePacket(removed,{},now,true).text);
 assert.deepEqual(gone.rows.tasks.drop,['T3']);
 assert.deepEqual(apply(rebuilt,gone),state(removed));
});
