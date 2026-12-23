import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlan,seed,shiftDate} from './model.mjs';
import {previewPlan,snapshot} from './exchange.mjs';
import {revisions} from './mutations.mjs';
import {timeBudget,nightRoom,workPace,protectedMinutes,span} from './time-budget.mjs';
import {fromProfile,toProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
const today='2027-01-02',now=new Date(today+'T03:00Z');
const base={...seed(),freedom:true,balanced:true,demo:false,onboarded:true,goals:[{id:'g',title:'إطلاق',route:'عمل',milestones:[{id:'m',title:'أولى'}]}],readAnchor:today,
 tasks:[{id:'t',title:'تصوير',area:'عمل',goalId:'g',milestoneId:'m',minutes:60,doneMinutes:20,importance:3,priority:4}],
 entries:[{id:'e',title:'راتب',amount:100000,category:'راتب',date:today,kind:'income'}],people:[],contacts:[],windows:[{id:'w',title:'صباح',window:true,areas:['عمل'],anchor:{start:{id:'fajr:end'},end:{id:'dhuhr'}},fixedDay:today,earliest:today}]};
const batch=(changes,d=base,fields={})=>({batchId:crypto.randomUUID(),version:2,...revisions(d),changes,...fields});
const preview=(b,d=base)=>previewPlan(d,JSON.stringify(b),now);
const apply=(b,d=base)=>({...d,...preview(b,d).fields});
const del=(type,id,props={})=>({type,id,op:'delete',...props});
const edit=(type,id,set,props={})=>({type,id,op:'update',set,...props});
test('combined goal and stage edits, task reschedule, block removal, expense and contact are atomic',()=>{
 const b=batch([edit('goal','g',{title:'دورة جديدة'}),edit('milestone','m',{title:'مرحلة ١'},{goalId:'g'}),edit('task','t',{minutes:90,importance:5}),del('block','w'),
 {op:'create',type:'entry',set:{title:'كتاب',amount:1250,kind:'expense',date:today}},
 {op:'create',type:'contact',id:'p',set:{title:'أحمد',relation:'صداقة',tags:['صديق'],reserve:true,minutes:45,cadenceDays:7,disc:'D',mbti:'ENTJ'}}]);
 const r=preview(b);assert.equal(r.funds.after.cash,98750);assert.equal(r.destructive,true);
 assert.equal(base.goals[0].title,'إطلاق');assert.equal(base.tasks[0].minutes,60);
 const next=fromProfile(toProfile(freshState(),{...base,...r.fields}));
 assert.equal(next.goals[0].title,'دورة جديدة');assert.equal(next.goals[0].milestones[0].title,'مرحلة ١');
 assert.equal(next.tasks[0].doneMinutes,20);assert.equal(next.tasks[0].minutes,90);assert.equal(next.windows.length,0);
 assert.equal(next.tasks.at(-1).relationship.personId,next.contacts[0].id);
 assert.equal(next.entries.length,2);assert.throws(()=>preview(b,next));
});
test('prior progress, money and contact changes invalidate their respective edits; scope revisions opt-in',()=>{
 const s=snapshot(base,{},now).summary;
 assert.ok(s.revision&&!s.moneyRevision&&!s.peopleRevision);
 const b=batch([edit('task','t',{title:'changed'})]);
 assert.throws(()=>preview(b,{...base,tasks:[{...base.tasks[0],doneMinutes:30}]}));
 assert.throws(()=>preview(batch([del('entry','e')],base,{moneyRevision:'outdated'})));
 assert.throws(()=>preview(batch([{op:'delete',type:'contact',id:'missing'}],base,{peopleRevision:'old'})));
 assert.throws(()=>preview(batch([del('goal','g',{policy:'keep'}),edit('task','t',{minutes:1})])));
 assert.equal(base.goals.length,1);
});
test('deleting goals with keep and all, deleting milestone, calendars and repeated dates',()=>{
 const kept=apply(batch([del('goal','g',{policy:'keep'})]));
 assert.equal(kept.tasks[0].goalId,'');assert.equal(kept.tasks[0].doneMinutes,20);
 const gone=apply(batch([del('goal','g',{policy:'all'})]));
 assert.equal(gone.tasks.length,0);
 assert.equal(apply(batch([del('milestone','m',{goalId:'g',policy:'keep'})])).tasks[0].goalId,'g');
 assert.equal(apply(batch([del('task','t',{policy:'keep'})])).tasks.length,0);
 const d={...base,tasks:[{...base.tasks[0],repeat:{days:[6],from:today},doneMinutes:0}]};
 assert.deepEqual(apply(batch([del('task','t',{policy:'once',day:today})],d),d).tasks[0].skippedOccurrences,[today]);
 assert.throws(()=>preview(batch([del('block','prayer:fajr')])));
 assert.throws(()=>preview(batch([edit('block','w',{start:'isha',end:'isha'})])));
 const fixed=apply(batch([edit('task','t',{mode:'fixed',start:'maghrib:end'})]));
 assert.equal(fixed.tasks[0].anchor.start.id,'maghrib:end');
});
test('money supports cents, payees, debt, renewals, settlement and split; rejects dangerous fields',()=>{
 const d=apply(batch([{op:'update',type:'split',set:{saving:25,investing:25,spending:50}},{op:'create',type:'entry',set:{kind:'expense',amount:5000,person:'علي',mode:'دين',date:today,title:'قرض'}},{op:'create',type:'entry',set:{kind:'expense',amount:9000,subscription:true,renew:'2027-02-02',date:today,title:'اشتراك'}}]));
 assert.ok(d.people.includes('علي'));assert.equal(d.moneySplit.spending,50);
 const credit=d.entries[1];
 const b=batch([{op:'settle',type:'entry',id:credit.id,date:today},edit('entry',d.entries[0].id,{subscription:false}),edit('payee','علي',{title:'أخي'})],d);
 const n=apply(b,d);assert.equal(n.entries[0].amount,5000);assert.equal(n.entries[0].kind,'income');assert.equal(n.entries[1].renew,undefined);
 assert.equal(n.entries[2].person,'أخي');
 assert.throws(()=>preview(batch([{op:'update',type:'split',set:{saving:20,investing:30,spending:60}}])));
 assert.throws(()=>preview(batch([edit('entry','e',{amount:3.14})])));
 assert.throws(()=>preview(batch([edit('entry','e',{bankId:'fake'})])));
 assert.throws(()=>preview(batch([edit('task','t',{doneMinutes:60})])));
});
test('contact aliases, last contact, optional skill, follow-up and deletion preserve meeting',()=>{
 const d=apply(batch([{type:'contact',op:'create',id:'p',set:{title:'أحمد',reserve:true}}],base,{tasks:[{title:'استماع',contactId:'p',softSkill:'الاستماع'}]}));
 const id=d.contacts[0].id;assert.equal(d.tasks.at(-1).meetPerson,id);
 const updated=apply(batch([edit('contact',id,{title:'أحمد ٢',preference:'رسالة',minutes:45})],d),d);
 const n=apply(batch([{op:'contacted',type:'contact',id,date:today}],updated),updated);
 assert.equal(n.tasks.find(t=>t.relationship).earliest,'2027-01-09');
 const gone=apply(batch([del('contact',id)],n),n);
 assert.equal(gone.contacts.length,0);assert.equal(gone.tasks.length,2);assert.equal(gone.tasks[1].meetPerson,undefined);
});
const items=(n,area='عمل',minutes=60)=>Array.from({length:n},(_,i)=>({id:area+i,title:'Example '+i,minutes,area,priority:4,importance:3}));
const sample=tasks=>({...base,tasks,windows:[],goals:[]});
const run=d=>makePlan(d,today,now);
const sum=day=>day.bookings.reduce((n,b)=>n+b.minutes,0);
test('automatic weekly defaults and missed day forecasts for a 20 hour target',()=>{
 const d=sample(items(30)),p=run(d);
 assert.deepEqual(p.days.slice(0,7).map(sum),[240,240,240,240,240,0,0]);
 const pace=workPace(d,p,today);assert.equal(pace.ordinary.free,2);assert.equal(pace.after.free,1);assert.equal(pace.afterFast.free,2);
 assert.equal(timeBudget(d,p,today).rows[0].planned,20);
 assert.equal(timeBudget(d,p,today).rows[0].booked,1200);
 assert.equal(span(today,'year').days,365);
});
test('daily swaps, emergency reserve, meals and nap, prayer and seasonal flexibility',()=>{
 const d=sample(items(1,'عمل',300));d.tasks[0].due=today;
 const p=run(d);assert.equal(sum(p.days[0]),300);
 assert.ok(p.tasks['عمل0'].bookings.some(b=>b.borrowedMinutes>0));assert.ok(!p.tasks['عمل0'].bookings.some(b=>b.automaticReserve));
 const late=sample(items(1,'عمل',510));late.tasks[0].due=today;
 const day=run(late).days[0];assert.ok(day.bookings.some(b=>b.automaticReserve));
 assert.equal(sum(day),510);
 assert.equal(protectedMinutes({...d,records:{[today]:{sleep:5,napMinutes:20}}},today),320);
 const summer=makePlan(d,'2027-06-21',new Date('2027-06-21T02:00Z'));
 assert.ok(summer.days[0].occupied<day.occupied);
 assert.ok(nightRoom(summer,'2027-06-21').missing>0);
 assert.equal(nightRoom(p,today).missing,0);
});
test('monthly override, explicit daily override, sleep does not shrink in light mode',()=>{
 const d={...sample(items(20)),dailyCaps:{'عمل':120},monthCaps:{'عمل':240}};
 const p=run(d);assert.equal(sum(p.days[0]),120);
 assert.equal(p.days.slice(0,30).reduce((n,x)=>n+sum(x),0),240);
 assert.equal(protectedMinutes({...d,light:true},today),protectedMinutes(d,today));
});


import {adjustedCap,dayRoom,lighten} from './time-budget.mjs';
test('light mode shifts caps only; prayer and qiyam remain identical even if deadlines fail',()=>{
 const data=sample(items(1,'عمل',120));
 const lighter={...data,...lighten(data,today,true)};
 const p=run(lighter),ordinary=run(data);
 assert.equal(adjustedCap(lighter,today,240),120);
 assert.equal(adjustedCap(lighter,shiftDate(today,1),240),260);
 assert.equal(p.tasks['عمل0'].bookings[0].minutes,120);
 assert.equal(data.tasks[0].minutes,120);
 assert.equal(timeBudget(lighter,p,today).rows[0].target,1200);
 const impossible=run({...lighter,tasks:[{...data.tasks[0],minutes:1400,due:today,urgent:true}]});
 assert.ok(impossible.tasks['عمل0'].unscheduled);
 assert.deepEqual(impossible.days[0].blocks,ordinary.days[0].blocks);
 for(const b of impossible.days[0].bookings)for(const x of impossible.days[0].blocks)assert.ok(b.end<=x.start||b.start>=x.end);
 const fri='2027-01-08';
 assert.equal(adjustedCap(lighten(data,fri,true),'2027-01-09',240),360);
});
test('12 hour rest pool is shared; sleep goal never charged twice and recorded rest cannot be reclaimed',()=>{
 const d=sample([{...base.tasks[0],goalId:'',milestoneId:'',minutes:1100,urgent:true,due:today,doneMinutes:0}]);
 const normal=dayRoom(d,today,300);
 assert.equal(normal.normal,420);assert.equal(normal.pool,720);
 for(const sleep of [2,7,12]){
  const current={...d,records:{[today]:{sleep}}};
  assert.equal(dayRoom(current,today,300).normal,420);
  const p=run(current),day=p.days[0];
  assert.ok(sum(day)<=1440-day.occupied-sleep*60);
  assert.equal(current.sleepGoal,d.sleepGoal);
 }
});
test('displaced learning is made up within the week before spending the rest pool',()=>{
 const cases=[1,2];
 for(const missed of cases){
  const fixed=Array.from({length:missed},(_,i)=>({id:'w'+i,area:'عمل',title:'تسليم',minutes:405,earliest:shiftDate(today,i),due:shiftDate(today,i),priority:3,importance:4}));
  const d=sample([...fixed,{id:'study',title:'دروس',area:'علم',minutes:360,priority:4,importance:3}]);
  const p=run(d),study=p.tasks.study.bookings;
  assert.equal(study.reduce((n,b)=>n+b.minutes,0),360);
  assert.ok(study.every(b=>b.day<=shiftDate(today,6)&&!b.automaticReserve));
 }
});
test('when no ordinary time remains, the unspent pool rescues learning',()=>{
 const data=sample([{id:'work',area:'عمل',title:'التزامات',minutes:410,priority:3,importance:5,due:'2027-01-08',earliest:'2027-01-08'},
 {id:'study',title:'مراجعة',area:'علم',minutes:60,priority:4,importance:3,earliest:'2027-01-08'}]);
 const p=run(data);assert.equal(p.tasks.study.bookings[0].day,'2027-01-08');
 assert.ok(p.tasks.study.bookings.some(b=>b.automaticReserve));
});


import {restBalance,restElapsed} from './time-budget.mjs';
test('rest center deducts sleep, nap, workouts, meals and only overflow above normal room',()=>{
 const d={...sample([]),records:{[today]:{sleep:7,napMinutes:20,mealMinutes:35,restOther:25}},training:{[today]:{finished:true,duration:90}}};
 const r=restBalance(d,run(d),today,360);
 assert.equal(r.used,590);assert.equal(r.remaining,130);
 assert.equal(restBalance(d,run(d),today,1420).remaining,20);
 const late={...sample([{...items(1)[0],minutes:510,due:today,urgent:true}])};
 const report=restBalance(late,run(late),today,360);
 assert.equal(report.borrowed,510-report.nominal);
 assert.equal(report.balance,720-report.borrowed);
 assert.equal(restElapsed({restTimer:{day:today,start:1000,end:601000}},today,901000),10);
});
