import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from './model.mjs';

test('permission to show full-screen UI must not change scheduled prayer audio',async()=>{
 const queue=[];
 let permission='full-screen';
 globalThis.BaytnaAndroid={
  notificationPermissionStatus:()=> 'granted',
  alarmPermissionStatus:()=>permission,
  replaceReminders:payload=>{queue.push(JSON.parse(payload));return true}
 };
 try{
  const {schedulePhone}=await import('./native.mjs?test=alarm');
  const clock=new Date('2026-12-22T01:00:00Z');
  const state={...seed(),freedom:true,calendarOnly:true,onboarded:true,demo:false,reminders:true,adhan:true,tasks:[],goals:[],entries:[]};
  schedulePhone(state,clock);
  const ringing=queue.at(-1).filter(x=>x.alarm);
  assert.ok(ringing.length>=5);
  assert.ok(ringing.every(x=>x.exact&&x.kind==='prayer'&&x.route==='worship'));
  assert.deepEqual(ringing.slice(0,5).map(r=>r.target),['fajr','dhuhr','asr','maghrib','isha']);
  permission='granted';
  schedulePhone({...state,adhan:false},clock);
  assert.ok(queue.at(-1).some(x=>x.kind==='prayer'));
  assert.equal(queue.at(-1).filter(x=>x.alarm).length,0);
  schedulePhone({...state,reminders:false},clock);
  assert.deepEqual(queue.at(-1),[]);
 }finally{delete globalThis.BaytnaAndroid}
});
