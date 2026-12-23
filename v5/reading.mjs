import {shiftDate,prayerTimesForDay} from '../src/schedule.mjs';
import limits from '../src/quran-boundaries.json' with { type:'json' };
import surahs from '../src/quran-metadata.json' with { type:'json' };
import pages from './hisn-31307.json' with { type:'json' };
export const prayers=['fajr','dhuhr','asr','maghrib','isha'];
export const names=['الفجر','الظهر','العصر','المغرب','العشاء'];
export const indexOfPage=i=>limits.page.findLastIndex(v=>v<=i)+1;
export const indexOfQuarter=i=>limits.quarterHizb.findLastIndex(v=>v<=i)+1;
export function parseQuran(text){
  const rows=text.split(/\r?\n/).filter(line=>/^\d+\|/.test(line)).map(line=>line.split('|'));
  let i=0;
  surahs.forEach((s,n)=>{
    for(let v=1;v<=s.verses;v++){
      const [chapter,num,body]=rows[i++]||[];
      if(+chapter!==n+1 || +num!==v || !body)throw Error('Verse mismatch '+i);
    }
  });
  if(i!==6236 || rows.length!==i) throw Error('Quran length');
  return rows;
}
export function portion(day,prayer,weekly,anchor){
  const i=Math.max(0,prayers.indexOf(prayer));
  const elapsed=Math.floor((Date.parse(day)-Date.parse(anchor))/86400000);
  const n=((elapsed*5+i)%(weekly?35:240)+(weekly?35:240))%(weekly?35:240);
  const start=weekly?Math.floor(n*240/35):n;
  const end=weekly?Math.floor((n+1)*240/35):n+1;
  const first=limits.quarterHizb[start],last=(limits.quarterHizb[end]??6236)-1;
  return {start:start+1,end,first,last,from:indexOfPage(first),to:indexOfPage(last)};
}
export function chapters(){
  const entries=[{title:'مقدمة الكتاب',lines:[]}];
  for(const [id,ref,page] of pages){
    for(const line of page.split('\n')){
      const heading=line.match(/^([٠-٩]+) *[-–] *[^(٠-٩ ]/);
      if(heading && +heading[1].replace(/[٠-٩]/g,c=>c.charCodeAt(0)-1632)===entries.length)
        entries.push({title:line,lines:[]});
      entries.at(-1).lines.push({id,ref,line});
    }
  }
  return entries;
}

export function revision(previous,day,ok){
 const level=ok?Math.min(5,(previous?.level||0)+1):0;
 return {level,due:shiftDate(day,[1,1,3,7,14,30][level]),misses:(previous?.misses||0)+Number(!ok)};
}
export function cycleStart(data,day){
 const anchor=data.readAnchor||day;
 const offset=((Math.round((Date.parse(day)-Date.parse(anchor))/86400000)%7)+7)%7;
 return shiftDate(day,-offset);
}
export function readingWeek(data,day){
 const start=cycleStart(data,day),end=shiftDate(start,6);
 const completed=new Set();
 for(const [key,value] of Object.entries(data.portions||{})){
  const [d,p,first,last]=key.split(':');
  if(!value||d<start||d>end||!prayers.includes(p)||!first||!last||!Number.isInteger(+first)||!Number.isInteger(+last)||+first<0||+last>=6236||+last<+first)continue;
  for(let q=indexOfQuarter(+first);q<=Math.min(240,indexOfQuarter(+last));q++)
   if(limits.quarterHizb[q-1]>=+first&&(limits.quarterHizb[q]??6236)-1<=+last)completed.add(q);
 }
 return {start,completed};
}
export function quarterRange(start,end=start){
 const first=limits.quarterHizb[start-1],last=(limits.quarterHizb[end]??6236)-1;
 return {start,end,first,last,from:indexOfPage(first),to:indexOfPage(last)};
}
export const readingId=(day,prayer,part)=>[day,prayer,part.first,part.last].join(':');
export function segmentsOf(list){
 const parts=[];
 for(let i=0;i<list.length;i++){
  const first=list[i];
  while(list[i+1]===list[i]+1)i++;
  parts.push(quarterRange(first,list[i]));
 }
 return parts;
}
// One projection for all 35 prayers. Never write assignments into the ledger.
export function readingPlan(data,day,today,minute,blocks=[]){
 const {start,completed}=readingWeek(data,day);
 const end=shiftDate(start,6),debt=[],slots=[],eligible=[];
 const cutoffs=new Map(blocks.filter(b=>prayers.includes(b.prayer)&&Number.isFinite(b.quranUntil)).map(b=>[b.prayer,b.quranUntil]));
 const times=cutoffs.size===prayers.length||!data.city?null:prayerTimesForDay(today,data.city);
 for(let offset=0;offset<7;offset++){
  const date=shiftDate(start,offset);
  for(const prayer of prayers){
   const part=portion(date,prayer,true,start);
   const missing=[];
   for(let q=part.start;q<=part.end;q++)if(!completed.has(q))missing.push(q);
   const until=cutoffs.get(prayer)??
    (Number.isFinite(times?.[prayer])?times[prayer]+Number(prayer==='maghrib'?data.maghrib??15:data.iqama??20):null);
   const expired=date<today||date===today&&until!=null&&minute>=until;
   const slot={day:date,prayer,part,missing,expired,extra:[],done:missing.length===0};
   slots.push(slot);
   if(expired)debt.push(...missing);
   else if(!slot.done)eligible.push(slot);
  }
 }
 // Spread integer quarters over the whole remaining cycle. A prayer that
 // already accepted make-up must not repeatedly absorb the next share.
 const fulfilled=new Set();
 for(const [key,value] of Object.entries(data.portions||{})){
  if(!value)continue;
  const [date,p,a,b]=key.split(':');
  if(date<start||date>end||!prayers.includes(p))continue;
  if(+b<portion(date,p,true,start).first)fulfilled.add(date+':'+p);
 }
 const unused=eligible.filter(s=>!fulfilled.has(s.day+':'+s.prayer));
 const available=unused.length?unused:eligible;
 for(let i=0;i<available.length;i++){
  const cut=j=>Math.ceil(j*debt.length/available.length);
  available[i].extra=debt.slice(cut(i),cut(i+1));
 }
 const target=240,done=completed.size;
 return {start,end,completed,slots,debt,unassigned:available.length?[]:debt,target,done,remaining:target-done};
}
export function currentReading(data,day,today,plan){
 const dayPlan=plan?.days?.find(d=>d.date===today);
 const zone=dayPlan?.timeZone||data.city?.timeZone||'Asia/Riyadh';
 const at=plan?.focusClock?.at??Date.now();
 const minute=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(at).split(':').reduce((a,n)=>a*60+Number(n),0);
 return readingPlan(data,day,today,minute,dayPlan?.blocks);
}
// Legacy callers ask for the first available recovery range as of this prayer.
export function catchUp(data,day,prayer){
 const i=prayers.indexOf(prayer);
 if(i<0)return;
 const schedule=readingPlan(data,day,day,i,prayers.map((p,k)=>({prayer:p,quranUntil:k+1})));
 const first=schedule.slots.find(s=>s.extra.length);
 if(first)return {...segmentsOf(first.extra)[0],backlog:schedule.debt.length};
}
export function readingPace(data){
 const samples=(data.readTimes||[]).filter(v=>v>0).slice(-9).sort((a,b)=>a-b);
 return samples.length>=2?samples[Math.floor(samples.length/2)]:null;
}

// The page and quarter tables contain zero-based global ayah offsets.
export function readingPosition(page,verse=null){
 const start=limits.page[page-1];
 const end=(limits.page[page]??6236)-1;
 const i=Number.isInteger(verse)&&verse>=start&&verse<=end?verse:start;
 const rub=indexOfQuarter(i);
 let number=i+1;
 for(const surah of surahs){
  if(number<=surah.verses)return {i,page,surah:surah.name,ayah:number,juz:Math.ceil(rub/8),hizb:Math.ceil(rub/4),quarter:1+(rub-1)%4,rub};
  number-=surah.verses;
 }
}

export function partEdges(part){
 const start=readingPosition(part.from,part.first),end=readingPosition(part.to,part.last);
 return {start,end,partial:part.first!==limits.page[part.from-1]||part.last+1!==(limits.page[part.to]??6236)};
}

// Derive progress from the same five ranges as the reader and prayer cards.
// Deduplicate quarters, including recovery of a missed portion later that day.
export function dailyReading(data,day){
 const anchor=data.readAnchor||day;
 const weekly=data.planStart?true:data.weeklyQuran!==false;
 const parts=prayers.map(p=>portion(day,p,weekly,anchor));
 const read=weekly?readingWeek(data,day).completed:new Set();
 for(const [id,done] of Object.entries(data.portions||{})){
  if(!done||!id.startsWith(day+':'))continue;
  const [,p,a,b]=id.split(':');
  if(!prayers.includes(p)||!a||!b||!Number.isInteger(+a)||!Number.isInteger(+b)||+a<0||+b>=6236||+a>+b)continue;
  for(let q=indexOfQuarter(+a);q<=indexOfQuarter(+b);q++){
   if(limits.quarterHizb[q-1]>=+a&&(limits.quarterHizb[q]??6236)-1<=+b)read.add(q);
  }
 }
 const counts=parts.map(part=>{
  let done=0;
  for(let q=part.start;q<=part.end;q++)if(read.has(q))done++;
  return {done,total:part.end-part.start+1};
 });
 return {done:counts.reduce((n,p)=>n+p.done,0),total:counts.reduce((n,p)=>n+p.total,0),
  completed:counts.filter(p=>p.done===p.total).length,counts};
}
