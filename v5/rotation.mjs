// Use local calendar dates. Counting milliseconds between local midnights would drift at DST.
export const launch='2026-12-19';
export const defaultAnchor='2026-12-15';
export const cycle=['A','read','B','read','C','read'];
export const sessionNames={review:'محاسبة الأسبوع',A:'جسم كامل · أ',B:'جسم كامل · ب',C:'جسم كامل · ج',read:'أدب وكتابة'};
export function phase(day,anchor=defaultAnchor){
 const n=(Date.parse(day+'T00:00Z')-Date.parse(anchor+'T00:00Z'))/86400000;
 if(anchor===launch&&n>=0)return cycle[n%7]||'review';
 return cycle[((n%6)+6)%6];
}
export function morningBlock(day,anchor){
 const code=phase(day,anchor),reading=code==='read';
 return {id:'am'+new Date(day+'T00:00Z').getUTCDay(),title:sessionNames[code],
   kind:reading?'study':code==='review'?'review':'training',start:{prayer:'fajr',edge:'end'},duration:120,
   automaticMorning:true,categoryIds:reading?['adab']:[]};
}
// Movement, planned sets, lower and upper reps, primary muscle.
export const routines={
 A:[
  ['ضغط صدر مائل',3,6,10,'الصدر'],['تجديف الحصان',3,6,10,'الظهر'],
  ['ضغط الأرجل',3,6,10,'الفخذ الأمامي'],['ثني الركبة جالسًا',2,8,12,'الفخذ الخلفي'],
  ['رفرفة جانبية',2,10,20,'الكتف الجانبي'],['ثني الذراع',2,8,12,'البايسبس'],['رفع السمانة',2,8,15,'السمانة']
 ],
 B:[
  ['رفعة رومانية',3,6,10,'الفخذ الخلفي'],['ضغط صدر أفقي',3,6,10,'الصدر'],
  ['سحب علوي',3,6,10,'الظهر'],['قرفصاء بلغارية',2,8,12,'الفخذ الأمامي'],
  ['رفرفة جانبية',2,10,20,'الكتف الجانبي'],['مدّ الترايسبس',2,8,12,'الترايسبس'],
  ['رفرفة خلفية',2,10,15,'الكتف الخلفي'],['البطن',2,10,15,'البطن']
 ],
 C:[
  ['ضغط صدر مائل',2,6,10,'الصدر'],['تجديف جالس',2,6,10,'الظهر'],
  ['ضغط الأرجل',3,6,10,'الفخذ الأمامي'],['ثني الركبة جالسًا',1,8,12,'الفخذ الخلفي'],
  ['رفرفة جانبية',2,10,20,'الكتف الجانبي'],['رفرفة خلفية',2,10,15,'الكتف الخلفي'],
  ['ثني الذراع',2,8,12,'البايسبس'],['مدّ الترايسبس',2,8,12,'الترايسبس'],
  ['رفع السمانة',2,8,15,'السمانة'],['البطن',2,10,15,'البطن']
 ]
};
export const setKeys=['first','second','third','fourth'];
export function volumeFor(logs,day,code,row,light=false){
 const [name,base,low,high,muscle]=row;
 const previous=Object.keys(logs).filter(d=>d<day&&logs[d][name]&&logs[d].session===code&&!logs[d].light)
  .sort().reverse().map(d=>({...logs[d][name],date:d}));
 const planned=previous[0]?.planned??base;
 const sets=light?1:logs[day]?.[name]?.planned??planned;
 const result=(suggested,reason)=>({sets,suggested,reason});
 if(light)return result(1,'تخفيف الحصة · مجموعة واحدة لكل حركة.');
 const last=previous.slice(0,3);
 const latest=last[0];
 const gap=d=>(Date.parse(day)-Date.parse(d))/86400000;

 const related=Object.keys(logs).filter(d=>d<=day&&gap(d)<=7).flatMap(d=>
  (routines[logs[d].session]||[]).filter(r=>r[4]===muscle).map(r=>logs[d][r[0]]).filter(Boolean));
 if(related.some(e=>e.pain))return result(sets,'سُجّل انزعاج مؤخرًا. أوقف الحركة المؤلمة ولا ترفع الحمل.');
 if(related.some(e=>e.recovery==='tired'))return result(Math.max(1,planned-1),'تعافٍ غير كافٍ. خفّف مجموعة مؤقتًا.');
 if(!latest||gap(latest.date)>=14)return result(base,'ابدأ بالخطة الأساسية وراقب التعافي.');
 const matching=last.filter(e=>e.planned===planned&&e.kg!==''&&e.kg!=null&&+e.kg>=0&&+e.kg===+latest.kg&&
   setKeys.slice(0,planned).every(k=>Number.isInteger(+e[k])&&+e[k]>0)&&!e.pain);
 if(matching.length===3&&gap(last[2].date)<=21){
   const totals=last.map(e=>setKeys.slice(0,planned).reduce((n,k)=>n+Number(e[k]),0));
   if(totals[0]<totals[1]&&totals[1]<totals[2])return result(Math.max(1,planned-1),'تراجع الأداء مرتين على التوالي. جرّب مجموعة أقل.');
   if(totals.every(n=>n===totals[0])&&last.every(e=>e.recovery==='good'&&e.reserve&&
     setKeys.slice(0,planned).every(k=>+e[k]>=low)&&setKeys.slice(0,planned).some(k=>+e[k]<high))&&planned<Math.min(4,base+1))
     return result(planned+1,'ثبات الأداء في ثلاث حصص مماثلة مع تعافٍ جيد. جرّب مجموعة إضافية.');
 }
 return result(planned,'حافظ على الحجم وراقب التكرارات والحمل.');
}
export function intervalGoal(logs,day,light=false){
 const entries=Object.keys(logs).filter(d=>d<day&&(logs[d]?.interval?.rounds>0||logs[d]?.interval?.pain)&&logs[d].interval.confirmed)
  .sort().reverse().map(d=>({...logs[d].interval,day:d,light:logs[d].light}));
 const latest=entries[0];
 const base={rounds:4,fast:20,easy:100};
 if(light||latest?.pain&&Date.parse(day)-Date.parse(latest.day)<14*86400000)return {...base,rounds:0,reason:light?'تخفيف · مشي أو جري سهل فقط':'توقّف عن الجري الشديد وراجع الانزعاج قبل العودة.'};
 const history=entries.filter(e=>!e.light);
 const last=history[0];
 if(!last||Date.parse(day)-Date.parse(last.day)>=14*86400000)return {...base,reason:'بداية تدريجية لمن اعتاد الجري. يمكنك اختيار الجري السهل.'};
 const rounds=Math.max(4,Math.min(6,+last.target||4));
 const stable=history.length>=2&&history.slice(0,2).every(e=>!e.pain&&e.controlled&&+e.target===rounds&&+e.rounds>=rounds);
 const next=stable?Math.min(6,rounds+1):rounds;
 return {...base,rounds:next,reason:next>rounds?'اكتملت حصتان بتحكّم. أضف جولة واحدة فقط.':rounds===6?'حافظ على ست جولات بنفس الجهد.':'ثبّت الجولات حتى تكمل حصتين بتحكّم.'};
}
