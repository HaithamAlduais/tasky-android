import {alerts} from './manager.mjs';
import {cleanProfile} from './public-profile.mjs';
import {seed,makePlan,localDay} from './model.mjs';
import {freshState} from '../src/state.mjs';
import {planReminders} from '../src/reminders.mjs';
import {prayerLocationFromDevice} from '../src/device-location.mjs';
import {syncWidgetProfile} from '../src/widget-sync.mjs';
import {recordTaskMinutes} from '../src/task-actions.mjs';

export const native=globalThis.BaytnaAndroid;
let current;
const areas={relationships:'علاقات',work:'عمل',learning:'علم',religion:'دين',health:'صحة',personal:'شخصي'};
export function fromProfile(old){
  const base=seed();
  if(!old || (!old.onboarded&&!old.tasky5&&!old.tasks?.length&&!old.goals?.length&&!old.relationships?.length&&!old.finance?.transactions?.length))return cleanProfile(base,localDay({location:base.city}));
  const v=old.tasky5||{};
  const goals=(old.goals||[]).map(g=>({...g,milestones:g.milestones||[]}));
  const tasks=(old.tasks||[]).filter(t=>!t.habit&&t.quota!=='reading').map(t=>({
    ...t,doneMinutes:t.doneMinutes??0,importance:t.importance||3,
    area:t.area||(t.relationship?'علاقات':areas[t.lifeArea]||'عمل'),
    ...(t.relationship&&t.repeat?.everyDays?{repeat:undefined,contactAnchor:t.repeat.from}:{}),
    ...(t.urgentSlot?.day&&Number.isFinite(t.urgentSlot?.start)?{exact:true,on:t.urgentSlot.day,
      at:new Date(t.urgentSlot.start*60000).toISOString().slice(11,16)}:{})
  }));
  const contacts=(old.relationships||[]).map(p=>({...p,reserve:p.reserve??tasks.some(t=>t.relationship?.personId===p.id)}));
  const records={...v.records};
  const reading=(old.tasks||[]).find(t=>t.quota==='reading');
  for(const [day,item] of Object.entries(reading?.occurrenceProgress||{})){
    const count=Math.round((item.doneMinutes||0)*(reading.pages||10)/Math.max(1,reading.minutes));
    if(records[day]?.pages==null)records[day]={...records[day],pages:count};
  }
  const entries=(old.finance?.transactions||[]).filter(t=>t.currency==='SAR'&&(!t.status||t.status==='posted')&&['income','expense'].includes(t.kind))
    .map(t=>({...t,category:typeof t.category==='string'?t.category:'أخرى'}));
  return {...base,entries,people:[],demo:false,contacts,restDays:old.settings?.recoveryDays||[4,5,6],
    reminders:!!old.reminders,city:old.settings?.location||base.city,iqama:old.settings?.iqamahOverrides?.fajr??20,
    maghrib:old.settings?.iqamahOverrides?.maghrib??15,...v,records,tasks,goals,onboarded:true};
}
export function toProfile(old,data){
 const {tasks,goals,contacts=[],...tasky5}=data;
 const retained=old.tasks.filter(t=>t.habit||t.quota==='reading').map(t=>{
   if(t.quota!=='reading')return t;
   let updated=t;
   for(const [day,r] of Object.entries(data.records)){
     if(r.pages==null||r.pages===old.tasky5?.records?.[day]?.pages||!r.books)continue;
     updated=recordTaskMinutes(updated,day,Math.round(r.pages*t.minutes/(t.pages||10)),day);
   }
   return updated;
 });
 const next={...old,tasky5,onboarded:true,tasks:[...tasks,...retained],goals,relationships:contacts,
   settings:{...old.settings,location:data.city,recoveryDays:data.restDays??[4,5,6],automaticSchedule:true,
    iqamahOverrides:{fajr:data.iqama,dhuhr:data.iqama,asr:data.iqama,maghrib:data.maghrib,isha:data.iqama}},
   reminders:data.reminders,modules:[...new Set([...(old.modules||[]),'worship'])]};
 return next;
}
export function loadPhone(){
 const raw=native.readProfile();
 current=raw?JSON.parse(raw):freshState();
 return fromProfile(current);
}
export function savePhone(data){
 if(!data.onboarded||data.demo||!current)return false;
 const next=toProfile(current,data);
 if(!native.writeProfile(JSON.stringify(next)))throw Error('Phone storage');
 current=next;return true;
}
export function syncWidgets(update){
 if(!current?.tasky5||!native?.widgetHasInstances?.())return;
 try{
  syncWidgetProfile(native,current,next=>{
    if(!native.writeProfile(JSON.stringify(next)))throw Error('Widget storage');
    current=next;update(fromProfile(next));
  });
 }catch{/* Preserve pending commands for a retry on the next resume. */}
}
export function phoneLocation(reading,previous){
 return reading?.status==='ready'?prayerLocationFromDevice(reading,previous):null;
}
let sent;
export function schedulePhone(data,now){
 if(!native||!data.onboarded||data.demo)return;
 const today=localDay({location:data.city},now);
 let items=[];
 if(data.reminders&&native.notificationPermissionStatus()==='granted'){
   const plan=makePlan({...data,tasks:data.tasks.filter(t=>!t.anytime)},today,now);
   const state={...freshState(),tasks:data.tasks,goals:data.goals,modules:['worship'],
     settings:{location:data.city,automaticSchedule:true}};
   const alarm=!!data.adhan; // Native checks exact access at firing. Full-screen permission controls presentation only.
   items=planReminders({state,plan,now}).concat(alerts(data,plan,now)).filter(item=>(!data.planStart||localDay({location:data.city},new Date(item.at))>=data.planStart)&&item.at>=now.getTime()-90000&&item.at<=now.getTime()+32*86400000)
      .map(item=>item.alarm&&!alarm?{...item,alarm:false}:item).sort((a,b)=>a.at-b.at);
 }
 const json=JSON.stringify(items);
 if(sent!==json){
   if(native.replaceReminders(json)===false)return false;
   sent=json;
 }
 return true;
}
