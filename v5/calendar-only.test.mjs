import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan} from './model.mjs';
function workAt(time,extra={},more=[],day='2026-12-16'){
 const task={id:'work',title:'Urgent work',area:'عمل',minutes:30,priority:3,earliest:day,urgent:true,...extra};
 const data={...seed(),goals:[],tasks:[task,...more],calendarOnly:true};
 return makePlan(data,day,new Date(day+'T'+time+'Z')).tasks.work.bookings;
}
test('urgent work created at 13:00 Riyadh can use rest with no explicit deadline',()=>{
 for(const day of ['2026-12-16','2026-12-17','2026-12-18']){
  const [b]=workAt('10:00',{},[],day);
  assert.equal(b.day,day);
  assert.match(b.blockId,/^midday-rest/);
  assert.equal(b.automaticReserve,true);
  assert.equal(b.start,780);
  assert.equal(b.end,810);
 }
 assert.equal(workAt('04:00')[0].blockId,'work-am');
 assert.equal(workAt('10:00',{urgent:false})[0].blockId,'work-am');
 assert.equal(workAt('10:00',{due:'2026-12-25'})[0].blockId,'midday-rest');
 assert.equal(workAt('10:00',{area:'علم'})[0].blockId,'learn-pm');
 assert.equal(workAt('10:00',{area:'دين'})[0].blockId,'muhasaba');
});
test('urgent work respects active rest boundaries, appointments, continuity and prior progress',()=>{
 const day='2026-12-16';
 const fixed={id:'fixed',area:'عمل',title:'fixed',minutes:30,priority:3,urgentSlot:{day,start:780}};
 const [next]=workAt('10:00',{minutes:60,doneMinutes:20},[fixed]);
 assert.equal(next.start,810);
 assert.equal(next.minutes,40);
 const split=workAt('11:35');
 assert.equal(split[0].end,887);
 assert.equal(split.reduce((sum,b)=>sum+b.minutes,0),30);
 assert.equal(workAt('11:35',{contiguous:true})[0].blockId,'work-am');
 assert.equal(workAt('12:00')[0].blockId,'work-am');
 assert.equal(workAt('09:00')[0].start,749);
});
function build(tasks=[]){
 const data={...seed(),goals:[],tasks,calendarOnly:true};
 return makePlan(data,'2026-12-16',new Date('2026-12-16T00:00Z'));
}
test('one calendar: family exceptions, night quarters and prayer boundaries',()=>{
 const plan=build();
 for(const [i,d] of plan.days.slice(0,7).entries()){
   const block=id=>d.blocks.find(b=>b.id===id);
   const w=d.weekday;
   assert.equal(block('am'+w).end-block('am'+w).start,120);
   if([4,5].includes(w)){
     const expected=w===4?'أسرتي':'عائلتي';
     assert.equal(block('work-am-'+w).title,expected);
     assert.equal(block('learn-pm-'+w).title,expected);
     assert.equal(block('midday-rest-'+w).title,'علاقات');
     assert(!block('work-am')&&!block('learn-pm'));
   }else{
     assert.equal(block('work-am').start,block('am'+w).end);
     assert.equal(block('learn-pm').end,d.prayers.maghrib);
     assert.equal(block('midday-rest').title,'راحة');
   }
   const night=1440+plan.days[i+1].prayers.fajr-d.prayers.maghrib;
   assert.equal(block('extended-family').start,d.prayers.maghrib+Math.round(night/4));
   assert.equal(block('extended-family').end,d.prayers.maghrib+Math.round(night/2));
   assert(d.blocks.every((b,j)=>!j||d.blocks[j-1].end<=b.start));
 }
});
test('Thursday preserves family time and only borrows noon on deadline pressure',()=>{
 const earliest='2026-12-17';
 const work={id:'a',title:'work',area:'عمل',minutes:45,earliest};
 const normal=build([work]);
 assert.equal(normal.tasks.a.bookings[0].day,'2026-12-19');
 const pressure=build([{...work,due:earliest},{id:'b',area:'علاقات',familySlot:'first',title:'home',minutes:60,earliest}]);
 const slot=pressure.tasks.a.bookings[0];
 assert.equal(slot.blockId,'midday-rest-4');
 assert.equal(slot.minutes,45);
 assert.equal(pressure.tasks.b.bookings[0].blockId,'work-am-4');
});
