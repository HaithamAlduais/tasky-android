import test from 'node:test';
import assert from 'node:assert/strict';
import {routines,volumeFor,phase,sessionNames} from './rotation.mjs';
test('three full-body workouts total 56 direct sets per six days',()=>{
 const list=Object.values(routines);
 assert.deepEqual(list.map(rows=>rows.reduce((n,r)=>n+r[1],0)),[17,19,20]);
 const groups={};
 for(const [name,n,lo,hi,muscle] of list.flat()){
  assert(name&&lo<hi&&n>=1&&n<=3);
  groups[muscle]=(groups[muscle]||0)+n;
 }
 assert.deepEqual(groups,{'الصدر':8,'الظهر':8,'الفخذ الأمامي':8,'الفخذ الخلفي':6,'الكتف الجانبي':6,'البايسبس':4,'السمانة':4,'الترايسبس':4,'الكتف الخلفي':4,'البطن':4});
 assert.equal(sessionNames[phase('2026-12-20','2026-12-16')],'جسم كامل · ج');
});
const row=routines.A[0],name=row[0],day='2026-12-19';
const dates=['2026-12-01','2026-12-07','2026-12-13'];
function history(){
 return Object.fromEntries(dates.map(date=>[date,{session:'A',[name]:{planned:3,kg:'30',first:8,second:8,third:8,recovery:'good',reserve:true}}]));
}
const advice=logs=>volumeFor(logs,day,'A',row).suggested;
test('only comparable plateaus qualify for one extra set',()=>{
 assert.equal(advice(history()),4);
 for(const edit of [{third:9},{kg:32},{third:''},{pain:true},{reserve:false},{recovery:undefined}]){
  const logs=history();Object.assign(logs[dates[2]][name],edit);assert.equal(advice(logs),3);
 }
 const logs=history();logs[dates[2]].light=true;assert.equal(advice(logs),3);
 assert.equal(volumeFor(history(),day,'A',row,true).sets,1);
 assert.equal(volumeFor(history(),'2027-02-15','A',row).suggested,3);
});
test('fatigue and discomfort apply across movements of the same muscle without affecting unrelated muscles',()=>{
 const logs=history();logs['2026-12-15']={session:'B','ضغط صدر أفقي':{recovery:'tired'}};
 assert.equal(advice(logs),2);
 assert.equal(volumeFor(logs,day,'A',routines.A[1]).suggested,3);
 logs['2026-12-15']['ضغط صدر أفقي'].pain=true;
 assert.equal(advice(logs),3);
});
test('repeated declines suggest fewer sets, progression keeps current volume',()=>{
 const logs=history();
 dates.forEach((d,i)=>logs[d][name].third=9-i);
 assert.equal(advice(logs),2);
 dates.forEach((d,i)=>logs[d][name].third=7+i);
 assert.equal(advice(logs),3);
});
