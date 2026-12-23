import {seed} from './model.mjs';
import {format} from './compact.mjs';
import {revisions} from './mutations.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';
export const now=new Date('2026-12-21T05:30:00Z'),today='2026-12-21';
const task={area:'عمل',minutes:60,importance:3,priority:4,doneMinutes:0,earliest:today};
export function exampleState(){
 const repeat=recordTaskMinutes({...task,id:'routine',title:'تقييم نتائج النشر',preferredStart:'08:00',repeat:{from:today,days:[1,3],until:'2027-01-13'}},today,20,today);
 return {...seed(),demo:false,onboarded:true,freedom:true,calendarOnly:true,balanced:true,records:{},focusDays:{},readAnchor:today,entries:[],contacts:[],people:[],
  goals:[{id:'arch',route:'عمل',title:'تجربة توقفت',milestones:[{id:'arch-stage',title:'نسخة قديمة'}]}],
  tasks:[{...task,id:'old',title:'نشر تجريبي قديم',goalId:'arch',milestoneId:'arch-stage'},
  {...task,id:'review',title:'مراجعة الخطة',notes:'تأكيد الموعد مع الفريق',due:'2026-12-24'},
  {...task,id:'demo-meeting',title:'عرض النسخة',fixedDay:'2027-02-05',anchor:{start:{id:'clock',minute:600}},priority:3},
  {...task,id:'late',title:'إعداد التقرير السنوي',minutes:210,earliest:'2027-01-06',due:'2027-01-06'},repeat]};
}
export function mixed(data){
 return {format,batchId:'video-21',revision:revisions(data).revision,
  changes:[{type:'goal',op:'delete',id:'arch',policy:'all'},{type:'task',op:'update',id:'review',set:{importance:5,preferredStart:'08:00'}}],
  reduce:[['2026-12-26','2027-01-15',50]],
  goals:[['g1','تشغيل نشر الفيديو','عمل','سيلز أب','2026-12-25']],
  stages:[['m1','g1','النشر يعمل','2026-12-25']],
  defaults:{goalId:'g1',milestoneId:'m1',earliest:'2026-12-23',mode:'auto',importance:4},
  tasks:[['t1','بناء Agent القنوات',120,{importance:5,notBeforeTime:'08:00'}],['t2','ربط الحساب الشخصي',60,{after:'t1',preferredStart:'19:30'}]]};
}
export function workload(){
 const names=['تحديد النطاق','توثيق الاحتياج','تجهيز البيئة','بناء نموذج','اختبار النموذج','تحسين الأداء','معالجة الملاحظات','تدقيق المحتوى','تسجيل الشرح','نشر النتائج'];
 const defaults={mode:'auto',importance:3,earliest:today,due:'2027-01-14'};
 const compact={format,batchId:'comparison',defaults,goals:[],stages:[],groups:[],reduce:[['2026-12-26','2027-01-15',50]]};
 const classic={version:2,batchId:compact.batchId,goals:[],milestones:[],tasks:[],changes:[{type:'workReduction',op:'create',set:{from:'2026-12-26',until:'2027-01-15',percent:50}}]};
 for(const [i,[project,area]] of [['تطبيق المبيعات','عمل'],['دورة الخوارزميات','علم'],['منصة الفيديو','عمل']].entries()){
  const goalId='g'+i,milestoneId='m'+i,title='إطلاق '+project,stage='النسخة الأولى من '+project;
  compact.goals.push([goalId,title,area,project,defaults.due]);
  compact.stages.push([milestoneId,goalId,stage,defaults.due]);
  classic.goals.push({id:goalId,title,area,project,due:defaults.due});
  classic.milestones.push({id:milestoneId,title:stage,goalId,due:defaults.due});
  const group={defaults:{goalId,milestoneId,importance:4},tasks:[]};
  compact.groups.push(group);
  for(const [j,name] of names.entries()){
   const id='t'+i+'-'+j,minutes=[30,45,60,90][j%4];
   const options=j===0?{importance:5,due:'2026-12-24'}:j===1?{after:'t'+i+'-0'}:j===3?{preferredStart:'08:00'}:undefined;
   group.tasks.push([id,name,minutes,...(options?[options]:[])]);
   classic.tasks.push({id,title:name,minutes,...defaults,...group.defaults,...options});
  }
 }
 return {classic,compact};
}

export function demoState(){
 const fixture=exampleState();
 fixture.workReductions=[{id:'existing',from:'2026-12-21',until:'2026-12-25',percent:25}];
 fixture.tasks.push({id:'one-day',title:'مراجعة الأرقام النهائية',area:'عمل',importance:4,priority:4,minutes:120,earliest:'2027-01-12',due:'2027-01-12',contiguous:true,notBeforeTime:'23:15'});
 return fixture;
}
