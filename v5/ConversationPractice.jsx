import {useState} from 'react';
import {Strip} from './Strip.jsx';

const scenarios={
 normal:['طال انقطاعكما، وتريد الاطمئنان عليه.',[
  ['وينك؟ ليه ما تتصل؟','قد يشعر بأنه مطالب بالدفاع عن نفسه. ابدأ بالاطمئنان عليه.',false],
  ['اشتقت لك، يناسبك نتكلم اليوم أو تختار وقتًا ثانيًا؟','عبّرت عن اهتمامك وأعطيته فرصة لاختيار الوقت.',true]]],
 anger:['يقول لك «كل مرة أتكلم تقاطعني».',[
  ['خلّني أسمعك للآخر. متى حسّيت إني قاطعتك؟','أعطيته فرصة يصف الموقف. انتظر حتى ينتهي ثم لخّص ما فهمت.',true],
  ['أنت فهمتني غلط، خلني أشرح لك.','بدأت بالدفاع قبل أن تفهم اعتراضه. جرّب الاستماع أولًا.',false]]],
 joy:['أخبرك أنه حقق شيئًا كان ينتظره.',[
  ['ممتاز، بس وش خطتك بعدها؟','انتقلت إلى التخطيط سريعًا. أعطه وقتًا للفرح أولًا.',false],
  ['مبروك! وش أكثر لحظة فرحتك؟','شاركت فرحته وفتحت المجال لسرد التجربة.',true]]],
 request:['تحتاج منه رأيًا في مشروعك هذا الأسبوع.',[
  ['تقدر تعطيني عشر دقائق الخميس؟ عادي إذا وقتك ما يسمح.','وضحت الوقت والمطلوب وتركت حرية الاعتذار.',true],
  ['لازم تفضى لي، أنت الوحيد اللي يقدر.','قد يفهم ذلك كضغط. حدّد طلبًا يقبل الاعتذار.',false]]],
};
const suggestions={
 I:'اسأله إن كان يفضل التفكير وحده قبل الرد.',E:'اعرض نقاشًا مباشرًا إن كان الوقت مناسبًا.',
 S:'ابدأ بمثال محدد.',N:'اسأله عن الفكرة الأوسع.',
 T:'وضّح سبب طلبك.',F:'اسأله كيف أثّر الموقف عليه.',
 J:'اقترح موعدًا واضحًا.',P:'اترك له خيارًا آخر.',
 D:'جرّب بدء الحوار بالنتيجة المطلوبة.',C:'أرسل التفاصيل التي يحتاجها قبل القرار.'
};
export default function ConversationPractice({person,scene,select,update}){
 const [answer,pick]=useState(null);
 const [question,options]=scenarios[scene];
 const cues=[...(person.mbti||'')].map(k=>suggestions[k]);
 const disc={D:suggestions.D,I:'ابدأ بمشاركة ما يحمّسك للحوار.',S:'امنحه مهلة واتفقا على خطوة واحدة.',C:suggestions.C}[person.disc?.[0]];
 const result=options[answer];
 const history=person.practice?.[scene];
 return <>
  <Strip label="الموقف" value={scene} change={k=>{select(k);pick(null)}} options={[[ 'normal','التواصل'],['anger','الخلاف'],['joy','الفرح'],['request','طلب']]} />
  <div className="nutrition"><b>{person.title||'الشخص'} · كيف تبدأ؟</b><p>{question}</p>
    {(person.preference||cues.length>0||disc)&&<small>{person.preference?'تفضيله المسجّل · '+person.preference:'جرّب واسأله · '+[...cues,disc].filter(Boolean).join(' ')}</small>}
  </div>
  {options.map(([line],i)=><button key={i} type="button" className="response53" aria-pressed={i===answer} onClick={()=>{
    pick(i);update({practice:{...person.practice,[scene]:{last:i,attempts:(history?.attempts||0)+1}}})
  }}>{line}</button>)}
  {result?<p className="hint" role="status">{result[2]?'بداية موفقة. ':''}{result[1]}</p>:history&&<small>آخر محاولة · {options[history.last]?.[1]}</small>}
  <label className="field">بكلماتك أنت<textarea placeholder="كيف ستردّ عليه؟" value={person.replies?.[scene]||''} onChange={e=>update({replies:{...person.replies,[scene]:e.target.value}})}/></label>
  <label className="field">بعد اللقاء<input placeholder="ما الذي نجح معه فعلًا؟" value={person.scenes?.[scene]||''} onChange={e=>update({scenes:{...person.scenes,[scene]:e.target.value}})}/></label>
  <textarea aria-label="ما أريد تحسينه" placeholder="ما الذي أريد تحسينه في تعاملي معه؟" maxLength={500} value={person.weakPoints||''} onChange={e=>update({weakPoints:e.target.value})}/>
 </>;
}
