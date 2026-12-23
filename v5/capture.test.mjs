import test from 'node:test';
import assert from 'node:assert/strict';
import {capture,timingHint,previousHint} from './capture.mjs';
import {applies} from './freedom.mjs';
const today='2026-12-20';
const goal={id:'g',route:'عمل',title:'مئة بائع نشط في سيلزاب',milestones:[{id:'m',title:'تجهيز بيئة العمل'}]};
const read=(title,more={})=>capture({today,earliest:today,title,goals:[goal],tasks:[],...more});
test('project and sole active stage picked with no clicks',()=>{
 const {fields,route}=read('اجتماع سيلزاب عاجل ٤٠ دقيقة');
 assert.equal(route,'عمل');assert.equal(fields.minutes,40);assert.equal(fields.importance,5);
 assert.equal(fields.goalId,'g');assert.equal(fields.milestoneId,'m');assert.equal(fields.contiguous,true);
});
test('ties, expired goals and deliberate standalone tasks remain unlinked',()=>{
 for(const options of [{goals:[goal,{...goal,id:'g2'}]},{goals:[{...goal,due:'2026-12-18'}]},{locked:{goalId:''}},{routeChoice:'أدب'}])assert.equal(read('سيلزاب',options).fields.goalId,'');
});
test('stage matching accounts for status, multiple milestones and earliest due',()=>{
 const goals=[{...goal,milestones:[...goal.milestones,{id:'launch',title:'إطلاق المنصة',due:'2026-12-21'}]}];
 assert.equal(read('سيلزاب',{goals}).fields.milestoneId,'');
 const result=read('إطلاق المنصة',{goals}).fields;
 assert.equal(result.milestoneId,'launch');assert.equal(result.importance,4);
});
test('time from completed estimates, explicit words override',()=>{
 const tasks=[30,60,70].map(minutes=>({title:'تجربة سيلزاب',area:'عمل',minutes,completed:true}));
 assert.equal(read('سيلزاب',{tasks}).fields.minutes,60);
 assert.equal(read('سيلزاب ٢٥ دقيقة',{tasks}).fields.minutes,25);
});
test('short titles and explicit deadlines',()=>{
 assert.equal(read('اتصال مع أمي').route,'عائلتي');
 assert.equal(read('تطبيق درس بايثون').route,'علم');
 assert.equal(read('قراءة رواية').route,'أدب');
 assert.equal(read('جري').route,'صحة');
 assert.equal(read('تسليم غداً').fields.due,'2026-12-21');
 assert.equal(read('غير عاجل').fields.urgent,false);
});
test('timing and dependency require unambiguous selection',()=>{
 const tasks=[{id:'t',title:'تصميم الموقع'}];
 assert.equal(previousHint('نشر الموقع بعد إنجاز تصميم الموقع',tasks).id,'t');
 assert.equal(previousHint('نشر الموقع بعد إنجاز تصميم الموقع',[...tasks,...tasks]),undefined);
 assert.deepEqual(timingHint('كل جمعة بعد صلاة الظهر').days,[5]);
 assert.equal(timingHint('كل يوم بعد المغرب').start.id,'maghrib:end');
 assert.equal(applies({fixedDay:today,due:''},today),true);
});
