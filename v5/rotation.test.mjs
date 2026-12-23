import test from 'node:test';
import assert from 'node:assert/strict';
import {phase,intervalGoal,routines} from './rotation.mjs';
import {makePlan,seed,shiftDate} from './model.mjs';
import {recordContact,nextRelationshipContact,relationshipFollowUpTask} from '../src/relationships.mjs';
test('calendar and workout follow the same local-day rotation through New Year, regardless of visible range',()=>{
 const day='2026-12-27',data={...seed(),trainingAnchor:day,calendarOnly:true,goals:[],tasks:[]};
 const now=new Date(day+'T01:00Z');
 const plan=makePlan(data,day,now);
 assert.deepEqual(plan.days.slice(0,6).map(d=>phase(d.date,day)),['A','read','B','read','C','read']);
 assert.equal(phase(shiftDate(day,-1),day),'read');
 for(const [i,d] of plan.days.entries()){
   const am=d.blocks.find(b=>b.automaticMorning);
   assert.equal(am.kind,i%2?'study':'training');
   assert.equal(am.end-am.start,120);
   assert.equal(am.start,d.blocks.find(b=>b.prayer==='fajr').end);
 }
 const next=makePlan(data,shiftDate(day,7),now);
 assert.equal(next.days[0].blocks.find(b=>b.automaticMorning).kind,'study');
 assert.equal(routines.A.filter(e=>e[1]===3).length,3);
});
test('HIIT increases one variable only after two matching successful workouts',()=>{
 const d='2026-12-16',row={interval:{confirmed:true,controlled:true,target:4,rounds:4}};
 const logs={'2026-12-04':row,'2026-12-10':row};
 assert.equal(intervalGoal({},d).rounds,4);
 assert.deepEqual([intervalGoal(logs,d).rounds,intervalGoal(logs,d).fast,intervalGoal(logs,d).easy],[5,20,100]);
 assert.equal(intervalGoal(logs,d,true).rounds,0);
 assert.equal(intervalGoal(logs,'2027-01-10').rounds,4);
 logs['2026-12-10']={interval:{...row.interval,controlled:false}};
 assert.equal(intervalGoal(logs,d).rounds,4);
 logs['2026-12-10']={interval:{confirmed:true,pain:true}};
 assert.equal(intervalGoal(logs,d).rounds,0);
});
test('explicit next contact is replaced with cadence after a real contact',()=>{
 const r={id:'1',title:'p',cadenceDays:14,nextDay:'2026-12-21',lastContactDay:'2026-12-04'};
 assert.equal(nextRelationshipContact(r),'2026-12-21');
 assert.equal(relationshipFollowUpTask(r,'2026-12-16').earliest,r.nextDay);
 const next=recordContact([r],r.id,'2026-12-18')[0];
 assert.equal(nextRelationshipContact(next),'2027-01-01');
});
