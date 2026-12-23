import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarLoad, nutrition, dayItems } from './model.mjs';

test('count each split task once and exclude prayer, health and unrelated workspaces',()=>{
  const data={goals:[{id:'g',type:'انتشاري'}],tasks:['عمل','علاقات','صحة','دين','علم'].map((area,id)=>({area,id,goalId:area==='علم'?undefined:'g'}))};
  const plan={days:[{date:'2026-12-14',bookings:[0,0,1,2,3,4].map((taskId,i)=>({taskId,start:i*20,end:i*20+20})),
    free:[{start:120,end:150,general:true},{start:150,end:180,kind:'family'}]}]};
  assert.deepEqual(calendarLoad(data,plan,'2026-12-14'),{rows:[{area:'عمل',minutes:40,percent:57,level:2},{area:'علم',minutes:20,percent:40,level:2},{area:'علاقات',minutes:20,percent:25,level:1}],count:3,minutes:80,percent:57,kinds:['عمل','علاقات','علم']});
});
test('nutrition estimates respond to goal without modifying intake',()=>{
  const data={age:'30',sex:'male',weight:'80',height:'180',records:{today:{cal:850}}};
  const goals=['خفض الوزن','المحافظة','زيادة الوزن'].map(objective=>nutrition({...data,objective}));
  assert.deepEqual(goals.map(g=>g.cal),[2483,2759,3035]);
  for(const t of goals) assert.ok(Math.abs(4*t.protein+4*t.carbs+9*t.fat-t.cal)<=2);
  assert.equal(data.records.today.cal,850);
  assert.ok(nutrition({...data,age:'15'}).hint);
  assert.ok(nutrition({...data,sex:''}).hint);
});

import { readFileSync } from 'node:fs';
import {parseQuran,chapters,prayers,portion} from './reading.mjs';
import {makePlan,seed,shiftDate} from './model.mjs';
import bounds from '../src/quran-boundaries.json' with {type:'json'};
import rawHisn from './hisn-31307.json' with {type:'json'};
test('reader source integrity and coverage of all prayer portions',()=>{
  const rows=parseQuran(readFileSync(new URL('./tanzil-uthmani.txt',import.meta.url),'utf8'));
  assert.equal(rows.length,6236);
  for(const [key,count] of [['page',604],['quarterHizb',240]]){
    assert.equal(bounds[key].length,count);
    assert.equal(bounds[key][0],0);
    bounds[key].forEach((i,n)=>assert(i<6236&&(!n||i>bounds[key][n-1])));
  }
  for(const weekly of [true,false]){
    let next=0;
    const start='2026-12-14';
    for(let d=0;d<(weekly?7:48);d++)for(const p of prayers){
      const part=portion(shiftDate(start,d),p,weekly,start);
      assert.equal(part.first,next);
      next=part.last+1;
    }
    assert.equal(next,6236);
  }
  const index=chapters();
  assert.equal(index.length,133);
  assert.equal(rawHisn.length,151);
  const lines=index.flatMap(c=>c.lines);
  rawHisn.forEach(([id,ref,text],i)=>{
    assert.equal(id,i+1);
    assert.equal(lines.filter(l=>l.id===id).map(l=>l.line).join('\n'),text);
    assert(ref.includes('/31307/'+id+')'));
  });
});
test('reduced mode only reserves outstanding work',()=>{
  const data=seed(),date='2026-12-14';
  const task=data.tasks.find(t=>t.id==='outline');
  const plan=()=>makePlan({...data,light:true,tasks:[{...task,dependsOn:'',goalId:'',milestoneId:''}]},date,new Date(date+'T03:00Z')).tasks.outline;
  assert.deepEqual(plan().bookings.map(b=>b.minutes),[30,10]);
  task.contiguous=true;
  assert.deepEqual(plan().bookings.map(b=>b.minutes),[40]);
});
import {canonicalProject,projectNames,areaOf} from './week.mjs';
import {cityLocation} from './model.mjs';
test('category spelling unifies labels without merging projects or rewriting old goal references',()=>{
 const data={tasks:[{project:'skill tree'}],goals:[{id:'a',project:'SkillTree',type:'انتشاري'},{id:'b',project:'  skillTree ',type:'علمي'}]};
 assert.deepEqual(projectNames(data),['SkillTree']);
 assert.equal(canonicalProject(data,'Skill Tree'),'SkillTree');
 assert.equal(areaOf(data,{goalId:'b'}),'علم');
 assert.equal(areaOf(data,{goalId:'a',area:'عمل'}),'عمل');
});
test('prayer-relative routine, work and learning follow their own slots',()=>{
 for(const city of ['riyadh','jeddah'])for(const date of ['2026-12-12','2027-06-12']){
 const now=new Date(date+'T00:00Z');
 const d={...seed(),city:cityLocation(city),goals:[],tasks:[]};
 for(const area of ['عمل','علم'])for(let i=0;i<18;i++)d.tasks.push({area,id:area+i,title:'test',minutes:60,importance:3});
 for(const light of [false,true]){
  const plan=makePlan({...d,light},date,now);
  const week=plan.days.slice(0,7);let training=0,run=0,study=0,adab=0;
  for(const day of week){
   const find=id=>day.blocks.find(b=>b.id===id);
   const am=find('am'+day.weekday);
   assert(day.free.some(f=>f.kind==='family'&&f.start>=find('prayer:maghrib').end));
   assert.equal(am.start,find('prayer:fajr').end);
   assert.equal(am.end-am.start,120);
   if(am.title.startsWith('جسم كامل'))training++;
   if(am.title.startsWith('جري'))run++;
   if(am.title==='طلب علم شرعي')study++;
   if(am.title==='أدب وكتابة')adab++;
   assert.equal(find('midday-rest').start,find('prayer:dhuhr').end);
   assert.equal(find('midday-rest').end,day.prayers.asr);
   for(const b of day.bookings){
    if(b.taskId.startsWith('عمل'))assert(!day.recovery&&b.start>=am.end&&b.end<=day.prayers.dhuhr);
    else assert(b.start>=find('prayer:asr').end&&b.end<=day.prayers.maghrib);
   }
  }
  assert.equal(study,0);assert([3,4].includes(adab));assert.equal(training,7-adab);assert.equal(run,0);
  const booked=week.flatMap(d=>d.bookings);
  for(const id of ['work-am','learn-pm'])assert(booked.some(b=>b.blockId===id));
 }
 }
});

const day='2026-12-14';
function scenario(tasks,now='00:00',goals=[]){
 const data={...seed(),goals,tasks:tasks.map((t,i)=>({id:'task'+i,title:'test',minutes:60,area:'عمل',...t}))};
 const plan=makePlan(data,day,new Date(day+'T'+now+'Z'));
 const first=plan.days[0];
 return {first,plan,items:dayItems(data,plan,day),borrowed:first.bookings.filter(b=>b.blockId==='midday-rest')};
}
test('Dhuhr rest only covers a genuine work shortage, including inherited deadlines',()=>{
 const tomorrow=shiftDate(day,1);
 for(const due of [undefined,tomorrow]){
   assert.equal(scenario([{minutes:270,due}]).borrowed.length,0);
 }
 const {borrowed,items,first}=scenario([{minutes:270,goalId:'g',milestoneId:'m'}],'00:00',[{id:'g',title:'G',due:tomorrow,milestones:[{id:'m',title:'M',due:day}]}]);
 const morning=first.blocks.find(b=>b.id==='work-am');
 assert.equal(borrowed.length,1);
 assert.equal(borrowed[0].minutes,270-(morning.end-morning.start));
 const rest=items.find(b=>b.id==='midday-rest');
 assert.equal(rest.title,'راحة');
 assert.equal(rest.start,borrowed[0].end);
 assert.equal(rest.end,first.prayers.asr);
 assert.equal(scenario([{minutes:270,due:day,contiguous:true}]).borrowed.length,0);
});
test('late work borrows remaining time only, keeps a fixed appointment and reports shortage',()=>{
 const {first,plan,borrowed}=scenario([{minutes:270,due:day},{minutes:30,priority:3,exact:true,urgentSlot:{day,start:780}}],'09:40');
 assert.equal(first.bookings.find(b=>b.taskId==='task1').start,780);
 assert(borrowed.every(b=>b.start>=760&&b.end<=first.prayers.asr));
 assert(borrowed.filter(b=>b.taskId==='task0').every(b=>b.end<=780||b.start>=810));
 assert.equal(plan.tasks.task0.unscheduled,270-(first.prayers.asr-760-30));
});
test('task route wins over linked work goal and prayers never offer time for religion',()=>{
 const {first,plan,borrowed}=scenario(['أدب','دين','علم'].map(area=>({area,goalId:'g',due:day,minutes:165})),'00:00',[{id:'g',title:'work',lifeArea:'work',milestones:[]}]);
 assert.equal(borrowed.length,0);
 for(const [i,block] of ['am1','muhasaba','learn-pm'].entries()){
   const t=plan.tasks['task'+i];
   assert(t.bookings.length&&t.bookings.every(b=>b.blockId===block));
   assert(t.unscheduled>0);
 }
 for(const prayer of first.blocks.filter(b=>b.kind==='prayer')){
   assert(first.bookings.every(b=>b.end<=prayer.start||b.start>=prayer.end));
   assert(!first.free.some(s=>s.blockId===prayer.id));
 }
});
test('Friday literature and dated work, even on recovery days',()=>{
 const friday='2026-12-18';
 const data={...seed(),goals:[],tasks:[{id:'a',area:'أدب',title:'book',minutes:30},{id:'b',area:'عمل',title:'due',minutes:30,due:friday}]};
 const plan=makePlan(data,friday,new Date(friday+'T00:00Z'));
 assert.equal(plan.tasks.a.bookings[0].blockId,'am5');
 assert.equal(plan.tasks.b.bookings[0].blockId,'work-am');
 assert(plan.tasks.b.bookings[0].automaticReserve);
});

test('calendar density reserves a row per category even when another row is saturated',()=>{
 const date='2026-12-21';
 const data={goals:[],tasks:['عمل','علم','علاقات'].map((area,id)=>({area,id}))};
 const bookings=[0,0,0,0,1,2].map((taskId,i)=>({taskId,start:10*i,end:10*i+10}));
 const plan={days:[{date,bookings,free:[{start:60,end:75,categoryIds:['علم']},{start:75,end:90,categoryIds:[],general:true}]}]};
 const result=calendarLoad(data,plan,date);
 assert.deepEqual(result.rows.map(r=>r.level),[3,2,3]);
 assert.equal(result.count,3);
 assert.equal(result.percent,80);
});
