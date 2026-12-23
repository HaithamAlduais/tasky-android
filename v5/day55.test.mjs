import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan,shiftDate} from './model.mjs';
import {launch} from './rotation.mjs';
import {portion,prayers} from './reading.mjs';
const start=launch;
const setup=tasks=>({...seed(),tasks,goals:[],calendarOnly:true,planStart:start,trainingAnchor:start});
const planFor=tasks=>makePlan(setup(tasks),start,new Date(start+'T00:00Z'));
test('weekly program starts Saturday, resets after Friday and protects every prayer',()=>{
 const plan=planFor([]);
 for(const [n,d] of plan.days.entries()){
  const block=id=>d.blocks.find(b=>b.id===id);
  const morning=block('am'+d.weekday);
  assert.equal(morning.kind,['training','study','training','study','training','study','review'][n%7]);
  assert.equal(morning.start,block('prayer:fajr').end);
  assert.equal(block('work-am').start,morning.end);
  assert.equal(block('work-am').end,d.prayers.dhuhr);
  assert.equal(block('midday-rest').title,'راحة');
  assert.equal(block('midday-rest').start,block('prayer:dhuhr').end);
  assert.equal(block('midday-rest').end,d.prayers.asr);
  const afternoon=block(n%7>=5?'afternoon-rest':'learn-pm');
  assert.equal(afternoon.start,block('prayer:asr').end);
  assert.equal(afternoon.end,d.prayers.maghrib);
  assert(block('night-sixths-relationships'));
  assert(!d.free.some(b=>b.blockId.startsWith('prayer:')));
 }
});
test('35 prayer portions cover every quarter and every verse once and reset Saturday',()=>{
 let quarter=1,verse=0;
 for(let day=0;day<7;day++)for(const prayer of prayers){
   const p=portion(shiftDate(start,day),prayer,true,start);
   assert.equal(p.start,quarter);assert.equal(p.first,verse);
   assert([6,7].includes(p.end-p.start+1));
   quarter=p.end+1;verse=p.last+1;
 }
 assert.equal(quarter,241);assert.equal(verse,6236);
 assert.equal(portion(shiftDate(start,7),'fajr',true,start).first,0);
});
test('Thursday afternoon supports explicit free time and learning deadline while work stays in morning',()=>{
 const earliest='2026-12-24';
 const tasks=['عمل','حر','علم','علاقات'].map((area,i)=>({id:'t'+i,title:area,area,minutes:35,priority:4,earliest,due:earliest,freeWindow:'afternoon'}));
 const plan=planFor(tasks);
 const assigned=tasks.map(t=>plan.tasks[t.id].bookings[0]?.blockId);
 assert.equal(assigned[0],'work-am');
 assert.equal(assigned[1],'afternoon-rest');
 assert(['midday-rest','afternoon-rest'].includes(assigned[2]));
 assert.equal(assigned[3],'night-sixths-relationships');
});
