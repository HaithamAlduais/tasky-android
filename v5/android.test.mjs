import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshState,cityLocation} from '../src/state.mjs';
import {fromProfile,toProfile} from './native.mjs';

test('notes remain scoped to each entity after Android serialization and task progress',async()=>{
 const {recordTaskMinutes}=await import('../src/task-actions.mjs');
 const original={...freshState(),onboarded:true,goals:[{id:'g',title:'هدف',notes:'مشترك',milestones:[
   {id:'s',title:'أولى',notes:'سطر أول\nسطر ثان'},{id:'other',title:'ثانية'}]}],
   tasks:['one','two'].map((id,i)=>({id,title:id,minutes:60,goalId:'g',milestoneId:'s',notes:i?'':'للمهمة الأولى'}))};
 const data=fromProfile(original);
 data.tasks[0]=recordTaskMinutes(data.tasks[0],undefined,20,'2026-12-16');
 const restored=fromProfile(JSON.parse(JSON.stringify(toProfile(original,data))));
 assert.equal(restored.goals[0].notes,'مشترك');
 assert.equal(restored.goals[0].milestones[0].notes,'سطر أول\nسطر ثان');
 assert.equal(restored.goals[0].milestones[1].notes,undefined);
 assert.equal(restored.tasks[0].notes,'للمهمة الأولى');
 assert.equal(restored.tasks[1].notes,'');
 assert.equal(restored.tasks[0].doneMinutes,20);
});

test('no example data enters a migrated device profile, and daily pages do not duplicate tasks',()=>{
 const old={...freshState(),onboarded:true,tasks:[
   {id:'daily-reading',minutes:20,pages:10,quota:'reading',repeat:{days:[1]},occurrenceProgress:{'2026-12-14':{doneMinutes:8}}},
   {id:'habit',habit:true},{id:'work',title:'مسودة',minutes:45,doneMinutes:20}
 ],finance:{transactions:[{id:'a',currency:'SAR',kind:'expense',amount:4230},{id:'b',currency:'USD',kind:'income',amount:1600}]},
 relationships:[{id:'p',title:'أحمد'}],routines:{quran:{position:72}}};
 const data=fromProfile(old);
 assert.equal(data.demo,false);
 assert.equal(data.records['2026-12-14'].pages,4);
 assert.equal(data.tasks.length,1);
 assert.equal(data.entries.length,1);
 assert.equal(data.tasks[0].doneMinutes,20);
 data.records['2026-12-14']={pages:7,books:{book:3}};
 data.quranMistakes={'11:3':true};
 const saved=toProfile(old,data);
 assert.equal(saved.tasks.find(t=>t.quota==='reading').occurrenceProgress['2026-12-14'].doneMinutes,14);
 assert.deepEqual(saved.routines,old.routines);
 assert.deepEqual(saved.finance,old.finance);
 assert.equal(saved.tasks.length,3);
 assert.equal(fromProfile(saved).quranMistakes['11:3'],true);
 assert.equal(fromProfile(saved).contacts[0].id,'p');
});
test('simulated phone scheduler arms only opted-in prayers and stops on opt-out',async()=>{
 const delivered=[];
 globalThis.BaytnaAndroid={replaceReminders:s=>delivered.push(JSON.parse(s)),notificationPermissionStatus:()=> 'granted',alarmPermissionStatus:()=> 'granted'};
 try{
  const phone=await import('./native.mjs?test=bridge');
  const data=fromProfile({...freshState(),onboarded:true,reminders:true});
  const now=new Date('2026-12-14T00:00:00Z');
  data.city=cityLocation('riyadh');
  phone.schedulePhone(data,now);
  assert.ok(delivered[0].some(item=>item.kind==='prayer'));
  assert.ok(!delivered[0].some(item=>item.alarm));
  phone.schedulePhone({...data,adhan:true},now);
  assert.ok(delivered[1].some(item=>item.alarm));
  assert.ok(delivered[1].every(item=>!item.alarm||item.kind==='prayer'));
  phone.schedulePhone({...data,reminders:false},now);
  assert.deepEqual(delivered[2],[]);
 }finally{delete globalThis.BaytnaAndroid}
});
