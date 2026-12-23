import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyReading,prayers,portion} from './reading.mjs';
import {shiftDate} from '../src/schedule.mjs';

const anchor='2026-12-21';
test('daily totals follow all 240 quarters across the week and isolate each date',()=>{
 const data={readAnchor:anchor,portions:{}};
 let total=0;
 for(let i=0;i<7;i++){
  const day=shiftDate(anchor,i);
  assert.equal(dailyReading(data,day).done,0);
  for(const p of prayers){
   const {first,last}=portion(day,p,true,anchor);
   data.portions[[day,p,first,last].join(':')]=true;
  }
  const count=dailyReading(data,day);
  assert.equal(count.completed,5);
  assert.equal(count.done,count.total);
  assert.ok([34,35].includes(count.total));
  total+=count.total;
 }
 assert.equal(total,240);
 assert.equal(dailyReading(data,shiftDate(anchor,7)).done,0);
});
test('overlap, undone portions and previous-day catch-up do not inflate daily count',()=>{
 const data={readAnchor:anchor,portions:{}};
 const day=shiftDate(anchor,1);
 const part=portion(day,'fajr',true,anchor);
 const mark=(prayer,part,v)=>{data.portions[[day,prayer,part.first,part.last].join(':')]=v};
 mark('asr',portion(anchor,'isha',true,anchor),true);
 mark('fajr',part,true);
 mark('dhuhr',part,true);
 assert.equal(dailyReading(data,day).done,part.end-part.start+1);
 mark('fajr',part,false);
 assert.equal(dailyReading(data,day).completed,1);
 mark('dhuhr',part,false);
 assert.equal(dailyReading(data,day).done,0);
});
