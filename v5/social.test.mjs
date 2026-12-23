import test from 'node:test';
import assert from 'node:assert/strict';
import {skills,relations,practicePlan,planLink} from './social.mjs';

test('Every recommended skill leads to an actionable practice',()=>{
 assert.equal(Object.keys(skills).length,20);
 assert.equal(Object.keys(relations).length,6);
 for(const group of Object.values(relations))for(const name of group)assert.ok(skills[name]);
 for(const name of Object.keys(skills)){
  const {goal,stage,action,example}=practicePlan(null,'زمالة',name);
  assert.ok(goal&&stage&&action&&example);
 }
 assert.equal(practicePlan(null,'',''),undefined);
});
test('A stated preference takes precedence over suggested cues',()=>{
 const p={title:'نور',mbti:'INTP',disc:'D',preference:'رسائل قصيرة'};
 assert.equal(practicePlan(p,'','التفاوض').cue,p.preference);
});
test('Reuse only a matching relationship goal and milestone for the same person',()=>{
 const plan=practicePlan({title:'علي'},'عميل','التفاوض');
 const g={route:'عائلتي',title:plan.goal,id:'g',contactId:'a',milestones:[{title:plan.stage,id:'m'}]};
 assert.deepEqual(planLink([g],plan,'a'),{goalId:'g',milestoneId:'m'});
 assert.equal(planLink([g],plan,'b').goalId,'new');
 assert.equal(planLink([{...g,route:'عمل'}],plan,'a').goalId,'new');
 assert.equal(planLink([g],{...plan,stage:'جديدة'},'a').milestoneId,'new');
});
