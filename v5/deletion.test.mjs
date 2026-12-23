import test from 'node:test';
import assert from 'node:assert/strict';
import {removal,occurrenceFor} from './deletion.mjs';
import {seed,makePlan} from './model.mjs';
import {toProfile,fromProfile} from './native.mjs';
import {freshState} from '../src/state.mjs';
import {snapshot} from './exchange.mjs';
import {linksForTask} from '../src/task-links.mjs';

const today='2026-12-20',now=new Date(today+'T06:00Z');
const a={id:'a',goalId:'g',milestoneId:'m',minutes:60,doneMinutes:20,notes:'keep',title:'الدرس',area:'عمل',importance:3,priority:4};
const b={...a,id:'b',milestoneId:'n',dependsOn:'a',title:'التصوير'};
const c={...a,id:'c',goalId:'h',dependsOn:'b',title:'المتابعة'};
const goals=[{id:'g',route:'عمل',title:'الأول',milestones:[{id:'m',title:'أ'},{id:'n',title:'ب'}]},
 {id:'h',title:'الثاني',route:'عمل',milestones:[{id:'m',title:'مشابه'}]}];
const base={...seed(),demo:false,onboarded:true,calendarOnly:true,freedom:true,goals,tasks:[a,b,c],selectedGoal:'g'};
const goal={kind:'goal',id:'g'},stage={kind:'stage',goalId:'g',id:'m'},task={kind:'task',id:'a'};
test('keep tasks on goal deletion, preserving progress, dependencies and independent notes',()=>{
 const {next}=removal(base,goal);
 assert.equal(next.selectedGoal,'');
 assert.equal(next.tasks.length,3);
 assert.equal(next.tasks[0].goalId,'');
 assert.equal(next.tasks[0].milestoneId,'');
 assert.equal(next.tasks[0].doneMinutes,20);
 assert.equal(next.tasks[0].notes,'keep');
 assert.equal(next.tasks[1].dependsOn,'a');
 assert.deepEqual(next.goals,[goals[1]]);
 assert.equal(base.tasks[0].goalId,'g');
 assert.equal(base.goals.length,2);
});
test('remove goal with children, unlink external dependency, persist and export the surviving records',()=>{
 const {next}=removal(base,goal,'all');
 const phone=fromProfile(toProfile(freshState(),next));
 assert.deepEqual(phone.tasks.map(t=>t.id),['c']);
 assert.equal(phone.tasks[0].dependsOn,'');
 assert.equal(phone.goals[0].milestones[0].id,'m');
 assert.equal(snapshot(phone,{},now).summary.taskCounts.total,1);
 assert.ok(!makePlan(phone,today,now).tasks.a);
});
test('milestone belongs to one goal, keep leaves parent goal and sibling untouched',()=>{
 const {next}=removal(base,stage,'keep');
 assert.deepEqual(next.goals[0].milestones.map(m=>m.id),['n']);
 assert.equal(next.tasks[0].goalId,'g');assert.equal(next.tasks[0].milestoneId,'');
 assert.equal(next.tasks[1],b);assert.equal(next.tasks[2],c);
});
test('milestone cascade removes only matching tasks, not the parent or tasks that depend on them',()=>{
 const {next}=removal(base,stage,'all');
 assert.equal(next.goals.length,2);
 assert.deepEqual(next.tasks.map(t=>t.id),['b','c']);assert.equal(next.tasks[0].dependsOn,'');
 assert.equal(next.tasks[1].dependsOn,'b');
});
test('shared tasks preserve other goal links when kept, disclosed when removed',()=>{
 const shared={...a,goalLinks:[{goalId:'h',milestoneId:'m'}]};
 const data={...base,tasks:[shared]};
 assert.deepEqual(linksForTask(removal(data,goal).next.tasks[0]),shared.goalLinks);
 assert.equal(removal(data,stage,'all').shared[0],shared);
 assert.equal(removal(data,goal,'all').next.tasks.length,0);
});
test('task removal can release direct successors or remove them without deleting later work',()=>{
 assert.equal(removal(base,task).next.tasks[0].dependsOn,'');
 const all=removal(base,task,'all');
 assert.deepEqual(all.removed,[a,b]);
 assert.deepEqual(all.unblocked,[c]);
 assert.equal(all.next.tasks[0].dependsOn,'');
 assert.equal(all.next.goals,goals);
});
test('recurring removal skips a single occurrence or removes the entire series',()=>{
 const daily={...a,repeat:{from:today,days:[0,1,2,3,4,5,6]},occurrenceProgress:{[today]:{doneMinutes:10}}};
 const data={...base,tasks:[daily]};
 const target={...task,day:today};
 const single=removal(data,target,'once').next;
 const plan=makePlan(single,today,now);
 assert.equal(plan.days[0].bookings.length,0);
 assert.equal(plan.days[1].bookings[0].taskId,'a');
 assert.equal(occurrenceFor(single.tasks[0],today,plan),'2026-12-21');
 assert.equal(single.tasks[0].occurrenceProgress[today].doneMinutes,10);
 assert.equal(removal(data,target,'series').next.tasks.length,0);
 assert.throws(()=>removal(single,target,'once'));
});
test('guards against deleting an active timer and invalid targets',()=>{
 const data={...base,activeSession:{timers:[{taskId:'a'}]}};
 assert.equal(removal(data,stage,'all').hasTimer,true);
 assert.equal(removal(data,stage,'keep').hasTimer,false);
 assert.throws(()=>removal(base,{...stage,id:'missing'}));
 assert.throws(()=>removal(base,{...goal,id:'unknown'}));
});
test('remove generated contact booking without deleting the person or regenerating the booking',()=>{
 const data={...base,contacts:[{id:'p',reserve:true}],tasks:[{...a,relationship:{personId:'p'}}]};
 const {next}=removal(data,task);
 assert.equal(next.contacts[0].reserve,false);assert.equal(next.contacts[0].id,'p');
});
test('completed and repeating tasks are included in a goal deletion preview',()=>{
 const data={...base,tasks:[{...a,completed:true,doneMinutes:60},{...b,repeat:{from:today,days:[0]}}]};
 const r=removal(data,goal,'all');assert.equal(r.affected.length,2);assert.equal(r.next.tasks.length,0);
 assert.equal(removal(data,goal,'keep').next.tasks[0].completed,true);
});
