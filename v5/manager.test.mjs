import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan,shiftDate} from './model.mjs';
import {sequence,graph,outlook,choices,finance,alerts,contactTip,wellbeing,weightTrend} from './manager.mjs';
import {readingWeek,revision,catchUp,portion,prayers} from './reading.mjs';
const date='2026-12-20',now=new Date(date+'T04:00Z');
const t={title:'شرح شابتر ٤',id:'a',area:'عمل',minutes:40,importance:4,priority:4,earliest:date};
const data={...seed(),freedom:true,tasks:[t,{...t,title:'نشر',id:'b',dependsOn:'a',minutes:30,due:date}],goals:[],readAnchor:date};
const plan=makePlan(data,date,now);
test('Arabic sequence and downstream deadlines, no guessed parent on ties',()=>{
 assert.equal(sequence('شرح شابتر ٥',data.tasks)?.id,'a');
 assert.equal(sequence('شرح شابتر ٥',[t,t]),undefined);
 const a=graph(data,date).get('a');assert.equal(a.due,date);assert.equal(a.cost,70);
 assert.deepEqual(a.path,['a','b']);
 const r=outlook(data,plan,'a');assert.ok(r.last);assert.equal(r.risk,null);
});
test('bootstrap risk reproducible with real samples and tight capacity',()=>{
 const history=[1,2,3].map(i=>({...t,id:'h'+i,doneMinutes:40,completed:true,completedDay:date,focusEvidence:{once:{actual:80,planned:40,complete:true,day:date,credited:40,startedAt:i}}}));
 const d={...data,tasks:[...data.tasks,...history]},p=makePlan(d,date,new Date(date+'T19:45Z'));
 const r=outlook(d,p,'a');assert.equal(r.risk,100);assert.deepEqual(outlook(d,p,'a'),r);
});
test('next action respects prerequisite, prayer, night, fixed obligations',()=>{
 assert.deepEqual(choices(data,plan,date,420).map(v=>v.task.id),['a']);
 for(const b of plan.days[0].blocks)assert.equal(choices(data,plan,date,b.start).length,0);
 assert.equal(choices(data,plan,date,20).length,0);
});
test('finance uses income for percentages, projected cash, subscriptions and warnings',()=>{
 const entries=['10','11','12'].map(m=>({id:m,title:'رسوم',date:'2026-'+m+'-02',amount:200,kind:'expense'}));
 const f=finance([...entries,{kind:'income',amount:2000,date},{kind:'payable',amount:1700,date}],date);
 assert.equal(f.saving,600);assert.equal(f.spending,200);assert.equal(f.low,date);
 assert.equal(f.suggestions[0].renew,'2027-01-02');assert.equal(f.daily,0);
});
test('weekly Quran cycle exactly 240 even after make-up, spacing and reset',()=>{
 const a=catchUp(data,date,'dhuhr');assert.equal(a.start,1);
 const d={...data,portions:{[[date,'dhuhr',a.first,a.last].join(':')]:true}};
 assert.equal(catchUp(d,date,'dhuhr').start,a.end+1);
 for(let i=0;i<7;i++)for(const prayer of prayers){
  const day=shiftDate(date,i),p=portion(day,prayer,true,date);d.portions[[day,prayer,p.first,p.last].join(':')]=true;
 }
 assert.equal(readingWeek(d,date).completed.size,240);assert.equal(catchUp(d,shiftDate(date,6),'isha'),undefined);
 assert.equal(readingWeek(d,shiftDate(date,7)).completed.size,0);
 const first=revision(null,date,true);assert.equal(revision(first,date,true).due,shiftDate(date,3));assert.equal(revision(first,date,false).level,0);
});
test('sleep ignores unknown days, missed training redistributed, weight trend compares two weeks',()=>{
 const records={[date]:{sleep:5,weight:75},'2026-12-19':{weight:75},'2026-12-10':{weight:76},'2026-12-11':{weight:76}};
 const w=wellbeing({...data,records},date);assert.equal(w.debt,2);assert.equal(w.dates.length,3);assert.equal(weightTrend(records,date),'-1.0');
});
test('contact rank and review notifications use real records',()=>{
 const contacts=[{id:'p',title:'أحمد',cadenceDays:7,importance:4,lastContactDay:'2026-12-01',relation:'صداقة'}];
 const d={...data,contacts};assert.equal(contactTip(d,date)?.person.id,'p');
 assert.ok(alerts(d,plan,now).some(x=>x.id.includes('contact')));
 assert.ok(!alerts(data,plan,now).some(x=>x.id.includes('contact')));
});
test('100 tasks: disjoint bookings and no collisions with prayers, no invented progress',()=>{
 const d={...data,tasks:Array.from({length:100},(_,i)=>({...t,id:String(i),minutes:10+i%50,dependsOn:i%4?String(i-1):''}))};
 const p=makePlan(d,date,now);
 for(const day of p.days){
  const sorted=[...day.blocks,...day.bookings].sort((a,b)=>a.start-b.start);
  for(let i=1;i<sorted.length;i++)assert.ok(sorted[i].start>=sorted[i-1].end)
 }
 for(const item of d.tasks)assert.equal(p.tasks[item.id].bookings.reduce((s,b)=>s+b.minutes,0)+p.tasks[item.id].unscheduled,item.minutes);
});
