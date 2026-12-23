import {makePlan} from './model.mjs';
import {freshState} from '../src/state.mjs';
import {restDays,areaOf} from './week.mjs';

// Only the agenda crosses the pairing boundary. Never serialize the phone's private v5 store here.
export function agendaOf(data){
 const base=freshState();
 return {...base,version:1,onboarded:true,modules:[],taskyPlan:5,
   tasks:data.tasks.map(t=>({...t,lifeArea:({'عمل':'work','علم':'learning','علاقات':'relationships','صحة':'health','دين':'religion'})[areaOf(data,t)]||t.lifeArea})),
   goals:data.goals, inbox:data.inbox||[],taskyMcp:data.taskyMcp,
   settings:{...base.settings,trainingAnchor:data.trainingAnchor,location:data.city,recoveryDays:restDays(data),light:!!data.light,
     iqamahOverrides:{fajr:data.iqama,dhuhr:data.iqama,asr:data.iqama,maghrib:data.maghrib,isha:data.iqama}}};
}
export function receiveAgenda(data,doc){
 const settings=doc.settings||{};
 const area={work:'عمل',learning:'علم',relationships:'علاقات',religion:'دين',health:'صحة'};
 return {...data, tasks:doc.tasks.map(t=>({...t,area:t.area||area[t.lifeArea]||'عمل',importance:t.importance||3,doneMinutes:t.doneMinutes||0})),
   goals:(doc.goals||[]).map(g=>({...g,milestones:g.milestones||[]})),
   trainingAnchor:settings.trainingAnchor||data.trainingAnchor,city:settings.location||data.city,restDays:settings.recoveryDays||data.restDays,
   light:settings.light??data.light,iqama:settings.iqamahOverrides?.fajr??data.iqama,maghrib:settings.iqamahOverrides?.maghrib??data.maghrib,
   taskyMcp:doc.taskyMcp,inbox:doc.inbox||[]};
}

export function v5Plan(doc,now,day,days=21){
 const data=receiveAgenda({},doc);
 const plan=makePlan({...data,tasks:data.tasks.filter(t=>!t.anytime)},day,now);
 return {...plan,days:plan.days.slice(0,days)};
}
