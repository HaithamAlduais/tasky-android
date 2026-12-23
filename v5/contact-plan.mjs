import {relationshipFollowUpTask} from '../src/relationships.mjs';
export function refreshContacts(data,records,today,tasks=data.tasks){
  const next=tasks.filter(t=>!t.relationship?.personId);
  for(const person of records.filter(r=>r.kind!=='group'&&r.reserve)){
    const old=tasks.find(t=>t.relationship?.personId===person.id);
    const visit=relationshipFollowUpTask(person,today,old?.contactAnchor||old?.earliest);
    if(!visit)continue;
    const {repeat,...task}=visit;
    const same=old && old.contactAnchor===repeat.from;
    next.push({...(same?old:{}),...task,area:'علاقات',familySlot:person.slot||'second',priority:4,contactAnchor:repeat.from,doneMinutes:same?old.doneMinutes:0});
  }
  return {contacts:records,tasks:next};
}
