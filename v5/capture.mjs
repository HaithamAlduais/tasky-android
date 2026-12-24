import {learnedMinutes} from './learning.mjs';
import {shiftDate} from '../src/schedule.mjs';

const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
 .replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^a-z0-9ء-ي]+/g,' ').trim();
const stop=new Set('الي علي اليوم غدا بكره مهم مهمه عاجل عاجله دقيقه دقائق ساعه مع بعد قبل جديد جديده عمل تجهيز جلسه مراجعه كتابه تسجيل تصوير اعداد اجتماع كل يوم يوميا فجر ظهر عصر مغرب عشاء صلاه urgent today tomorrow the and for'.split(' '));
const terms=s=>new Set(normalize(s).split(' ').map(w=>w.replace(/^ال/,'')).filter(w=>w.length>=3&&!stop.has(w)&&!/^\d+$/.test(w)));
const patterns=[
 ['علم',45,'تعلم دراسة دورة كورس درس دروس مذاكرة كورسات محاضرات شهادة لغة انجليزي تدريبية محاضرة تدرب اختبار study learn course'],
 ['أدب',45,'رواية روايتي أدب قصيدة قراءة كتاب مطالعة قصة فصل novel reading'],
 ['صحة',45,'جري تمرين تمارين نادي حديد سباحة مشي طبيب مستشفى عيادة وجبة فطور غداء عشاء gym workout run'],
 ['عائلتي',60,'أمي والدي والدتي والدة زوجتي زوجي أبنائي أختي أخي صديقي عائلتي أسرتي زيارة عائلة اسرة صلة family wife'],
 ['عمل',45,'مشروع برمجة تطوير اجتماع عميل عملاء مبيعات تسويق إعلان تصميم تصوير تسجيل فاتورة عقد meeting sales client code'],
 ['شخصي',20,'شراء تسديد دفع مقاضي طرد بقالة تسوق غسيل صيانة groceries shopping']
].map(([route,n,words])=>[route,n,new Set(normalize(words).split(' '))]);
const validOther='أخرى';
const routeOf=t=>t.area==='علاقات'?'عائلتي':t.area;
const validRoute=r=>r===validOther||patterns.some(([key])=>key===r);
function unique(rows){
 const sorted=rows.filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
 return sorted[0]?.score> (sorted[1]?.score||0)?sorted[0]:undefined;
}
function duration(text){
 const m=text.match(/(?:^| )(\d+) *(دقائق|دقيقه|د|minutes?|mins?|ساعات|ساعه|س|hours?|h)(?: |$)/);
 if(m){const n=+m[1]*(/^(س|h)/.test(m[2])?60:1);if(n>0&&n<=1440)return n}
 if(/(?:^| )نصف? ساعه(?: |$)/.test(text))return 30;
 if(text.includes('ربع ساعه'))return 15;
 if(text.includes('ساعتين'))return 120;
 if(/ساعه ونصف|ساعه ونص/.test(text))return 90;
 if(/(?:^| )ساعه(?: |$)/.test(text))return 60;
}
export function capture({title,goals,tasks,today,earliest,locked={},routeChoice,person,simpleAreas=false}){
 const text=normalize(title).split(/ بعد (?:انجاز|انهاء|اكمال) /)[0],tokens=terms(text);
 const score=s=>[...terms(s)].filter(w=>tokens.has(w)).length;
 const rows=tasks.filter(t=>t.title&&validRoute(routeOf(t))&&(!t.meetPerson||t.meetPerson===person)).map(t=>({t,score:normalize(t.title)===text&&text?10:score(t.title)})).filter(x=>x.score>0);
 const history=(k,id,goal)=>rows.reduce((sum,x)=>x.t[k]===id&&(!goal||x.t.goalId===goal)?Math.max(sum,x.score):sum,0);
 const finished=(g,m)=>{const list=tasks.filter(t=>t.goalId===g.id&&t.milestoneId===m.id);return list.length&&list.every(t=>t.completed)};
 const available=g=>!g.completed&&(!g.due||g.due>=earliest);
 const ranked=goals.filter(g=>validRoute(g.route)&&available(g)&&(!routeChoice||g.route===routeChoice)&&(!g.contactId||g.contactId===person)).map(g=>{
  const stages=(g.milestones||[]).filter(m=>available(m)&&!finished(g,m));
  const best=unique(stages.map(m=>({m,score:score(m.title)*3+history('milestoneId',m.id,g.id)})));
  return {g,m:best?.m||(stages.length===1?stages[0]:null),score:score(g.title+' '+(g.project||''))*4+(best?.score||0)+history('goalId',g.id)};
 });
 const match=locked.goalId!==undefined?ranked.find(x=>x.g.id===locked.goalId):unique(ranked);
 const words=new Set(text.replace(/بعد (صلاه )?(الفجر|الظهر|العصر|المغرب|العشاء)/g,'').split(' ').map(w=>w.replace(/^ال/,'')));
 const predicted=unique(patterns.map(([key,,set])=>({key,score:[...words].filter(w=>set.has(w)).length*2+Math.min(5,rows.filter(r=>routeOf(r.t)===key).reduce((n,r)=>n+r.score,0))})));
 const suggested=match?.g.route||predicted?.key;
 const route=routeChoice||(simpleAreas?(['عمل','علم'].includes(suggested)?suggested:validOther):suggested||'عمل');
 const similar=rows.filter(r=>routeOf(r.t)===route&&r.t.completed&&!r.t.anchor&&r.t.minutes>0&&r.t.minutes<=1440).sort((a,b)=>b.score-a.score).slice(0,9).map(r=>r.t.minutes).sort((a,b)=>a-b);
 const n=similar.length;
 const median=n>=2?Math.round((similar[Math.floor((n-1)/2)]+similar[Math.floor(n/2)])/2):null;
 const short=/(^| )(اتصال|رساله|اتصل|ارسل|مكالمه|call|email)( |$)/.test(text);
 const actual=!duration(text)&&learnedMinutes({title:text,area:route==='عائلتي'?'علاقات':route,meetPerson:person},tasks);
 const minutes=duration(text)||actual||median||(short?15:predicted||match?patterns.find(([r])=>r===route)?.[1]:30)||30;
 const dueWord=text.match(/(?:^| )(?:التسليم|تسليم|موعد التسليم|اخر موعد|due) (اليوم|غدا|بكره|today|tomorrow)(?: |$)/)?.[1];
 const due=locked.due!==undefined?locked.due:dueWord?(/اليوم|today/.test(dueWord)?today:shiftDate(today,1)):undefined;
 const end=[due,(locked.milestoneId!==undefined?match?.g.milestones?.find(m=>m.id===locked.milestoneId):match?.m)?.due,match?.g.due].filter(Boolean).sort()[0];
 const urgent=locked.urgent??(!/(غير|ليس|مو) عاجل/.test(text)&&/(^| )(عاجله?|ضروريه?|urgent|asap)( |$)/.test(text));
 const priority=text.match(/(?:^| )(?:اولويه|priority) ([1-5])(?: |$)/);
 const recurring=rows.filter(r=>r.score===10&&routeOf(r.t)===route&&r.t.importance>=1&&r.t.importance<=5);
 const usual=recurring.length>=2&&recurring.every(r=>r.t.importance===recurring[0].t.importance)?recurring[0].t.importance:3;
 const importance=priority?+priority[1]:urgent||end&&end<=today?5:end&&end<=shiftDate(today,2)||/(^| )(مهمه جدا|مهم|important)( |$)/.test(text)?Math.max(4,usual):usual;
 return {route,actual,fields:{minutes:Math.max(minutes,locked.min||0),importance,urgent,due,goalId:match?.g.id||'',milestoneId:match?.m?.id||'',
  contiguous:/(^| )(اجتماع|مقابله|مكالمه|بدون انقطاع|meeting|interview)( |$)/.test(text)},history:!!median&&!duration(text)};
}

export function timingHint(title){
 const s=normalize(title);
 const weekday=['الاحد','الاثنين','الثلاثاء','الاربعاء','الخميس','الجمعه','السبت'];
 const day=weekday.findIndex(w=>(' '+s+' ').includes(' كل '+w.slice(2)+' ')||(' '+s+' ').includes(' كل '+w+' '));
 const daily=/(^| )(كل يوم|يوميا|daily|every day)( |$)/.test(s);
 const after=s.match(/(?:^| )بعد (?:صلاه )?(الفجر|الظهر|العصر|المغرب|العشاء)(?: |$)/)?.[1];
 if(!daily&&day<0&&!after)return;
 const key=after&&['fajr','dhuhr','asr','maghrib','isha'][['الفجر','الظهر','العصر','المغرب','العشاء'].indexOf(after)];
 return {days:daily?[0,1,2,3,4,5,6]:day>=0?[day]:null,start:key?{id:key+':end'}:null,
  label:[daily?'يوميًا':day>=0?'كل '+weekday[day]:'',after?'بعد '+after:''].filter(Boolean).join(' · ')};
}

export function previousHint(title,tasks){
 const name=normalize(title).split(/ بعد (?:انجاز|انهاء|اكمال) /)[1];
 if(!name)return;
 const candidates=tasks.filter(t=>!t.anytime&&!t.repeat&&!t.completed&&normalize(t.title)===name);
 return candidates.length===1?candidates[0]:undefined;
}
