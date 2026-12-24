import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,makePlan} from './model.mjs';
import {areasOf} from './freedom.mjs';
import {cleanProfile} from './public-profile.mjs';
import {fromProfile,toProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
import {categoryReferences,deletedCategory,savedCategory} from './category-planning.mjs';
const today='2027-01-02', now=new Date(today+'T03:00Z');

test('a blank review profile contains no demo data or personal quotas',()=>{
 const d=cleanProfile(seed(),today);
 assert.deepEqual(areasOf(d),['أخرى']);
 for(const field of ['goals','tasks','people','contacts','entries','banks','windows','customAreas'])assert.deepEqual(d[field],[]);
 assert.deepEqual(d.categoryRules,{});
 assert.deepEqual(d.weekTargets,{'عمل':0,'علم':0,'علاقات':0});
 assert.equal(d.firstRun,true);assert.equal(d.demo,false);assert.equal(d.reminders,false);
 assert.equal(makePlan({...d,freedom:true,balanced:true,previewDays:2},today,now).days[0].bookings.length,0);
});
test('native entry preserves existing data and pairing fields through an upgrade',()=>{
 const old=freshState(), baseline=cleanProfile(seed(),today);
 assert.deepEqual(areasOf(fromProfile(old)),['أخرى']);
 const marker={id:'test',title:'Synthetic upgrade marker',minutes:30,area:'عمل',progressLog:[],doneMinutes:7};
 const before=toProfile(old,{...baseline,onboarded:true,firstRun:false,tasks:[marker],cloudDevice:{token:'synthetic-test',version:3},categoryRules:{'عمل':{name:'عمل',days:[6],minutes:60}}});
 const transformed=fromProfile({...before,onboarded:undefined});
 assert.equal(transformed.tasks[0].doneMinutes,7);
 assert.equal(transformed.tasks[0].title,marker.title);
 assert.deepEqual(transformed.cloudDevice,before.tasky5.cloudDevice);
 assert.deepEqual(transformed.categoryRules,before.tasky5.categoryRules);
});
test('explicit category deletion protects linked task, goal, period and focus history',()=>{
 const id='وقت خاص', empty=cleanProfile(seed(),today);
 const newer={...empty,...savedCategory(empty,null,{name:id,minutes:60,days:[6],mode:'fixed',start:600},today,areasOf(empty))};
 const refs={...newer,goals:[{route:id}],tasks:[{area:id}],windows:[...newer.windows,{id:'manual',areas:[id]}],focusDays:{[today]:{[id]:3600000}}};
 assert.deepEqual(categoryReferences(refs,id),{tasks:1,goals:1,windows:1,history:1,settings:0,archives:0,active:0});
 assert.throws(()=>deletedCategory(refs,id),/أرشف/);
 assert.throws(()=>deletedCategory(newer,'أخرى'),/مساحة مرنة/);
 const deleted={...newer,...deletedCategory(newer,id)};
 assert.deepEqual(areasOf(deleted),['أخرى']);
 assert.equal(deleted.windows.length,0);
 assert.equal(deleted.tasks,newer.tasks);
 const restored={...deleted,...savedCategory(deleted,null,{name:id,minutes:60,days:[6],mode:'flexible'},today,areasOf(deleted))};
 assert.ok(areasOf(restored).includes(id));
});
