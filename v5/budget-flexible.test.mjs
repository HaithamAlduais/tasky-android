import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetArea,monthLimit,normalDaily,timeBudget} from './time-budget.mjs';
import {capture} from './capture.mjs';
import {areasOf} from './freedom.mjs';

const today='2026-12-25',settings={weekTargets:{'عمل':1500,'علم':1080,'علاقات':0},dailyCaps:{'عمل':300,'علم':180,'علاقات':120},monthCaps:{'علاقات':840},customAreas:['أخرى']};
test('daily work/study caps leave legacy relationships flexible without a duplicate category',()=>{
 assert.equal(normalDaily(settings,'عمل'),300);
 assert.equal(normalDaily(settings,'علم'),180);
 assert.equal(normalDaily(settings,'علاقات'),Infinity);
 assert.equal(monthLimit(settings,'علاقات',30),0);
 assert.equal(normalDaily({},'علاقات'),120);
 assert.equal(budgetArea(settings,'علاقات'),'أخرى');
 assert.equal(areasOf(settings).filter(a=>a==='أخرى').length,1);
});
test('relationship history remains counted under Other without mutating the task',()=>{
 const task={id:'old',title:'زيارة',area:'علاقات',minutes:30,completedDay:today};
 const before=structuredClone(task);
 const data={...settings,tasks:[task]};
 const plan={today,tasks:{},days:[],focusClock:{minutes:{[today]:{'علاقات':30}}}};
 const rows=timeBudget(data,plan,today,'day').rows;
 assert.equal(rows.find(x=>x.area==='أخرى').done,30);
 assert.equal(rows.find(x=>x.area==='أخرى').count,1);
 assert.ok(!rows.some(x=>x.area==='علاقات'));
 assert.deepEqual(task,before);
});
test('unclassified tasks use Other in simplified mode only',()=>{
 const setup={goals:[],tasks:[],today,earliest:today};
 assert.equal(capture({...setup,title:'تذكير إضافي',simpleAreas:true}).route,'أخرى');
 assert.equal(capture({...setup,title:'زيارة عائلة',simpleAreas:true}).route,'أخرى');
 assert.equal(capture({...setup,title:'كورس انجليزي',simpleAreas:true}).route,'علم');
 assert.equal(capture({...setup,title:'تذكير إضافي'}).route,'عمل');
});
