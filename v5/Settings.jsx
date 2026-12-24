import {useEffect,useState} from 'react';
import {Cloud,ChevronLeft,AlarmClock,CalendarDays,MapPin,Utensils,Leaf,FileOutput,Play,ShieldAlert,Volume2,Tag} from 'lucide-react';
import {Strip} from './Strip.jsx';
import {native} from './native.mjs';
import {num} from './model.mjs';

const hasAdhan=typeof TASKY_NO_BUNDLED_ADHAN==='undefined'||!TASKY_NO_BUNDLED_ADHAN;
const modes=[['off','إيقاف'],['notice','إشعار'],['adhan',hasAdhan?'أذان وتحدٍّ':'منبّه وتحدٍّ']];
const mode=d=>d.reminders?(d.adhan?'adhan':'notice'):'off';
const issues={
 denied:['السماح بالإشعارات','اسمح بإشعارات تاسكي ليظهر التنبيه.'],
 exact:['المنبّهات والتذكيرات','اسمح بتشغيل المنبّهات في وقتها. حتى ذلك الحين قد يتأخر الإشعار.'],
 'alarm-channel':['قناة الأذان','فعّل قناة أذان الصلوات واختر أهمية عالية.'],
 'full-screen':['الظهور على شاشة القفل','يعمل الصوت دون هذا الإذن. اسمح بملء الشاشة لفتح التحدّي عند قفل الهاتف.'],
 unsupported:['غير متاح','لا تتوفر خدمة التنبيه على هذا الجهاز.']
};
function Row({icon:I,label,value,action,warn}){
 return <button className="prefRow" onClick={action}><I/><b>{label}</b>{value&&<small className={warn?'warn8':''}>{value}</small>}<ChevronLeft/></button>
}
export function Settings({data,patch,show,cloud,access,alarm}){
 const enabled=data.reminders&&data.adhan;
 const problem=data.reminders&&(access!=='granted'||enabled&&alarm!=='granted');
 return <div className="prefs8">
  <div className="group8">
   {native&&<Row icon={AlarmClock} label="الأذان والتنبيهات" value={problem?'راجع الإذن':modes.find(m=>m[0]===mode(data))[1]} warn={problem} action={()=>show('alerts')}/>}
   <Row icon={MapPin} label="الموقع والصلاة" value={data.city.title} action={()=>show('location')}/>
  </div>
  <div className="group8">
   <Row icon={Tag} label="الفئات والجدولة" action={()=>show('categories')}/>
   <Row icon={CalendarDays} label="فترات التقويم" action={()=>show('find',{tab:'block'})}/>
   <Row icon={Leaf} label="تخفيف العمل" action={()=>show('reductions')}/>
   <Row icon={Utensils} label="التغذية" action={()=>show('health')}/>
  </div>
  <div className="group8">
   <Row icon={Cloud} label={<>المزامنة مع <bdi>Dot</bdi></>} value={cloud.remote?'تعارض':cloud.device?'مرتبط':'يتطلب رمز ربط'} warn={cloud.remote} action={()=>show('cloud')}/>
   {!cloud.device&&<small>يعمل المخطط بدون حساب. المزامنة اختيارية وتتطلب رمز ربط.</small>}
   <Row icon={FileOutput} label="تبادل الخطة" action={()=>show('transfer',{mode:'out'})}/>
  </div>
  <div className="look8"><b>المظهر</b><Strip label="المظهر" value={data.theme} options={[[ 'light','فاتح'],['dark','داكن']]} change={theme=>patch({theme})}/></div>
 </div>;
}
export function Alerts({data,patch,access,alarm}){
 const [status,refresh]=useState({}),[error,fail]=useState('');
 const on=mode(data),now=Date.now();
 const issue=on==='off'?null:access!=='granted'?'denied':on==='adhan'&&alarm!=='granted'?alarm:null;
 const pending=status.test>now;
 useEffect(()=>{
  function read(){if(native?.alarmDetails)refresh(JSON.parse(native.alarmDetails()))}
  read();const timer=setInterval(read,1000);return()=>clearInterval(timer)
 },[]);
 const fix=()=>issue==='denied'?native.requestNotificationPermission():native.requestAlarmPermission();
 const ready=on==='adhan'&&(!issue||issue==='full-screen');
 const test=()=>{const ok=native?.testPrayerAlarm?.(!pending);fail(ok?'':'تعذّر ضبط التجربة. راجع أذونات المنبّه.');if(native?.alarmDetails)refresh(JSON.parse(native.alarmDetails()))};
 const next=status.next>now?new Intl.DateTimeFormat('ar-SA',{timeZone:data.city.timeZone,hour:'numeric',minute:'2-digit',weekday:'long'}).format(status.next):'';
 return <div className="prefs8">
  <Strip label="التنبيهات" value={on} options={modes} change={v=>{
    if(pending&&v!=='adhan')native.testPrayerAlarm(false);
    fail('');patch({reminders:v!=='off',adhan:v==='adhan'});
    if(v!=='off'&&access!=='granted')native.requestNotificationPermission();
  }}/>
  {on==='adhan'?<div className="tone8">
    <div className="row"><Volume2/><b>{hasAdhan?'أذان المدينة':'صوت المنبّه الافتراضي'}</b><small>{status.volume==null?'':num(status.volume)+'٪'}</small></div>
    <p>للصلوات الخمس فقط. تصلك بقية المواعيد كإشعارات.</p>
    {ready&&<small>{next?'المنبّه التالي · '+next:'لم يتأكّد الحجز التالي بعد'}</small>}
    {status.volume===0&&<b className="warn8">صوت المنبّه مكتوم. ارفعه من إعدادات الصوت.</b>}
  </div>:<small>{on==='notice'?'تصل الصلوات والمهام كإشعارات فقط.':'تنبيهات تاسكي متوقفة على هذا الجهاز.'}</small>}
  {issue&&issues[issue]&&<div className="group8"><Row icon={ShieldAlert} label={issues[issue][0]} value={issue==='unsupported'?'':'فتح'} action={fix}/><p>{issues[issue][1]}</p></div>}
  {on==='adhan'&&<><p>اضغط «ابدأ» ليهدأ الصوت ٣٠ ثانية. رتّب الحروف لإيقافه، وإلا سيعود الرنين. ينتهي التنبيه تلقائيًا بعد ١٠ دقائق كحد أقصى.</p>
   {ready&&<button className="primary" onClick={test}><Play/>{pending?'إلغاء الاختبار · '+num(Math.ceil((status.test-now)/1000)):'اختبار المنبّه بعد ١٠ ثوانٍ'}</button>}
   {ready&&<small>يستخدم الاختبار صوت المنبّه الفعلي لمدة دقيقة كحد أقصى. يمكنك قفل الشاشة لتجربته.</small>}</>}
  {error&&<p role="alert">{error}</p>}
 </div>
}
