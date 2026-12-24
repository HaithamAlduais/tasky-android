import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlan,seed} from './model.mjs';
import {areasOf} from './freedom.mjs';
import {categoryEligible,categoryWeek,savedCategory} from './category-planning.mjs';
import {restoreShared,shared} from './cloud-contract.mjs';
import {revisions} from './mutations.mjs';

const today='2027-01-02',sun='2027-01-03',now=new Date(today+'T03:00Z');
const seedData=()=>({...seed(),freedom:true,calendarOnly:true,balanced:true,demo:false,onboarded:true,goals:[],tasks:[],windows:[],previewDays:8});
const task=(id,area,minutes,more={})=>({id,title:id,area,minutes,doneMinutes:0,importance:5,priority:4,earliest:today,...more});
const add=(data,props,id)=>({...data,...savedCategory(data,id,props,today,areasOf(data))});
const common={name:'بحث شخصي',days:[0],minutes:60,mode:'flexible'};
const summary=(plan,id)=>plan.tasks[id]?.bookings||[];

test('flexible active days determine weekly limit and constrain urgent work even when unbalanced',()=>{
 for(const balanced of [true,false]){
  const d=add({...seedData(),balanced,tasks:[task('متأخر',common.name,180,{due:sun,urgent:true})]},common);
  const r=d.categoryRules[common.name];
  assert.equal(categoryWeek(r),60);assert.equal(d.weekTargets[common.name],60);
  assert.equal(categoryEligible(d,common.name,today),false);
  assert.equal(categoryEligible(d,common.name,sun),true);
  const p=makePlan(d,today,now), b=summary(p,'متأخر');
  assert.ok(b.length>0,'expected real booking');assert.ok(b.every(x=>x.day===sun));
  assert.equal(b.reduce((n,x)=>n+x.minutes,0),60);
 }
});
test('fixed category uses existing recurring windows, obeys fixed appointments and prayer, never leaks to open gaps',()=>{
 const name='تحرير', d=add({...seedData(),tasks:[task('تسجيل',name,480,{due:sun,urgent:true}),task('موعد','شخصي',45,{fixedDay:sun,anchor:{start:{id:'clock',minute:590},end:{id:'clock',minute:635}},exact:true})]}, {name,days:[0],minutes:330,mode:'fixed',start:570});
 assert.equal(d.windows.length,1);assert.deepEqual(d.windows[0].repeat.days,[0]);
 const p=makePlan(d,today,now),b=summary(p,'تسجيل'),fixed=summary(p,'موعد');
 assert.ok(b.length>0);assert.equal(fixed.length,1);
 assert.ok(b.every(x=>x.day===sun&&x.start>=570&&x.end<=900&&!(x.start<635&&x.end>590)));
 const prayers=p.days.find(x=>x.date===sun).blocks.filter(x=>x.prayer);
 assert.ok(prayers.some(x=>x.start>=570&&x.end<=900),'requires a prayer inside the fixed window');
 assert.ok(b.every(x=>prayers.every(pr=>x.end<=pr.start||x.start>=pr.end)));
 assert.throws(()=>add(d,{name:'لقاءات',days:[0],minutes:60,mode:'fixed',start:600}),/تتداخل/);
});
test('renaming and archiving preserve stable task IDs and progress, remove future automatic opportunities',()=>{
 const original=task('زيارة','علاقات',90,{doneMinutes:30});
 const basic={...seedData(),tasks:[original]};
 const d=add(basic,{...common,name:'وقت الأسرة',mode:'fixed',start:600},'علاقات');
 assert.equal(d.tasks[0],original);assert.equal(d.categoryRules['علاقات'].name,'وقت الأسرة');
 const e=add(d,{...d.categoryRules['علاقات'],archived:true},'علاقات');
 assert.equal(e.tasks[0].doneMinutes,30);assert.equal(e.tasks[0].area,'علاقات');
 assert.equal(e.windows.length,0);
 assert.equal(summary(makePlan(e,today,now),'زيارة').length,0);
});
test('cloud fallback preserves local metadata only when an old response omits rules; planning revision tracks rules',()=>{
 const d=add(seedData(),common);
 const {categoryRules,...old}=shared(d);
 assert.deepEqual(restoreShared(d,old).categoryRules,categoryRules);
 assert.deepEqual(restoreShared(d,{...old,categoryRules:{}}).categoryRules,{});
 assert.notEqual(revisions(d).revision,revisions({...d,categoryRules:{}}).revision);
});
