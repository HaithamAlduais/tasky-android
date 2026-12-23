import test from 'node:test';
import assert from 'node:assert/strict';
import {prayerTimesForDay} from '../src/schedule.mjs';
import {readingPlan,quarterRange,readingId,readingWeek,portion,dailyReading,segmentsOf,currentReading} from './reading.mjs';
const day='2026-12-19',next='2026-12-20';
const data={readAnchor:day,portions:{}};
const blocks=[320,720,910,1050,1140].map((quranUntil,i)=>({prayer:['fajr','dhuhr','asr','maghrib','isha'][i],quranUntil}));
const plan=(d,today=day,minute=320)=>readingPlan(d,today,today,minute,blocks);
const mark=(d,p,prayer='fajr',date=day)=>({...d,portions:{...d.portions,[readingId(date,prayer,p)]:true}});
test('cutoff at iqama, five missed quarters spread to unique slots, late completion cancels shares',()=>{
 const d=mark(data,quarterRange(1));
 assert.deepEqual(plan(d,day,319).debt,[]);
 const a=plan(d),first=a.slots[0];
 assert.deepEqual(a.debt,[2,3,4,5,6]);
 assert.deepEqual(a.slots.flatMap(s=>s.extra),a.debt);
 assert.ok(a.slots.some(s=>s.day>day&&s.extra.length));
 assert.ok(a.slots.every(s=>s.extra.length<=1));
 assert.equal(a.completed.size,1);
 const after=plan(mark(d,first.part));
 assert.equal(after.completed.size,6);
 assert.deepEqual(after.slots[1].part,a.slots[1].part);
 assert.ok(after.slots.every(s=>!s.extra.length));
 assert.equal(Object.keys(d.portions).length,1);
});
test('midnight is not a new cycle, no double-credit for late base or previous make-up',()=>{
 const a=plan(data,day,1200),b=plan(data,next,0);
 assert.deepEqual(a.slots,b.slots);
 assert.equal(a.debt.length,34);
 const d=mark(data,quarterRange(1,2),'fajr',next);
 const e=mark(d,a.slots[0].part);
 assert.equal(plan(e,next,0).completed.size,6);
 assert.equal(dailyReading(d,day).done,2);
 assert.equal(dailyReading(d,next).done,0);
 assert.ok(!plan(e,next,0).slots.flatMap(s=>s.extra).some(q=>q<=6));
});
test('skip completed prayer, support disjoint missing ranges and keep final balance archived',()=>{
 const d=mark(mark(data,quarterRange(3)),portion(day,'dhuhr',true,day),'dhuhr');
 const x=plan(d);
 assert.deepEqual(x.slots[1].extra,[]);
 assert.deepEqual(segmentsOf(x.debt).map(p=>[p.start,p.end]),[[1,2],[4,6]]);
 const last=plan(d,'2026-12-25',1200);
 assert.equal(last.unassigned.length,240-last.completed.size);
 assert.equal(plan(d,'2026-12-26',0).completed.size,0);
 assert.equal(readingWeek(d,day).completed.size,last.completed.size);
 assert.equal(last.slots.flatMap(s=>s.extra).length,0);
});
test('last available prayer receives the exact remaining quarters with no duplicates',()=>{
 const x=plan(data,'2026-12-25',1080);
 assert.equal(x.slots[34].extra.length,233);
 assert.equal(new Set(x.slots.flatMap(s=>s.extra)).size,233);
 assert.equal(x.completed.size,0);
});

test('weekly totals credit recorded reading once after late completion and reload',()=>{
 const initial=plan(data),source=initial.slots[0],other=initial.slots.find(slot=>slot.extra.length);
 const credited=mark(data,quarterRange(other.extra[0]),other.prayer,other.day);
 const late=mark(credited,source.part);
 const repeated=mark(late,source.part);
 const reopened=plan(JSON.parse(JSON.stringify(repeated)));
 assert.deepEqual([initial.done,initial.remaining,initial.target],[0,240,240]);
 assert.equal(plan(credited).done,1);
 assert.deepEqual([reopened.done,reopened.remaining,reopened.target],[6,234,240]);
 assert.ok(reopened.slots.every(slot=>slot.extra.length===0));
 assert.equal(Object.keys(repeated.portions).length,2);
});

test('reading cutoff uses the same local clock as the planned day',()=>{
 const town={...data,city:{timeZone:'Asia/Riyadh'}};
 const focusClock={at:Date.parse(day+'T05:00:00Z')};
 const days=[{date:day,timeZone:'Europe/London',blocks}];
 assert.equal(currentReading(town,day,day,{focusClock,days}).slots[0].expired,false);
 assert.equal(currentReading(town,day,day,{focusClock,days:[{...days[0],timeZone:'Asia/Riyadh'}]}).slots[0].expired,true);
});

test('partial planner blocks retain real cutoff fallback for other prayers',()=>{
 const city={latitude:24.7136,longitude:46.6753,timeZone:'Asia/Riyadh',method:'UmmAlQura'};
 const town={...data,city,iqama:20};
 const dhuhr=prayerTimesForDay(day,city).dhuhr+town.iqama;
 const partial=[{prayer:'fajr',quranUntil:320}];
 assert.equal(readingPlan(town,day,day,dhuhr-1,partial).slots[1].expired,false);
 assert.equal(readingPlan(town,day,day,dhuhr,partial).slots[1].expired,true);
});
