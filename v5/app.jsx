import Wird from './Wird.jsx';
import {areaVisuals} from './TimeViews.jsx';
import {canStart,waitingFor,inSession} from './work-rules.mjs';
import {Inbox,Forecast} from './Manager.jsx';
import {weightTrend,mealTotals,finance,defaultSplit,key as merchantKey} from './manager.mjs';
import {timedTask} from './freedom.mjs';
import {PrayerGuide,QiyamGuide} from './DayGuide.jsx';
import {Strip,MinuteStrip} from './Strip.jsx';
import Connect,{useLink} from './Connect.jsx';
import {native,loadPhone,savePhone,syncWidgets,phoneLocation,schedulePhone} from './native.mjs';
import {restDays,projectNames,projectOf,canonicalProject,keyFor,goalArea,areaOf,cleanName} from './week.mjs';
import {Week} from './Week.jsx';
import {Focus,useBlock} from './Focus.jsx';
import { useState, useEffect, useRef, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CalendarDays,
  GitFork,
  Target,
  ChartNoAxesColumn,
  Plus,
  X,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Check,
  CheckCheck,
  Flag,
  LockKeyhole,
  BookOpen,
  CircleDashed,
  ArrowLeft,
  ArrowUpLeft,
  Moon,
  Sun,
  Play,
  Pause,
  Wallet,
  ArrowDownLeft,
  Bell,
  MapPin,
  ArrowDown,
  Link2,
  Pencil,
  RotateCcw,
  CircleAlert,
  Utensils,
  Users,
  AlarmClock,
  SlidersHorizontal,
  Landmark,
  Circle,
  GraduationCap,
  Megaphone,
  Receipt,
  CalendarClock,
  Layers,
  Route,
  BookMarked,
  HeartPulse,
  BriefcaseBusiness,
} from 'lucide-react';
import {
  seed,
  uid,
  categories,
  dateLabel,
  cityLocation,
  localDay,
  mins,
  num,
  names,
  shiftDate,
  weekStartFor,
  clockLabel,
  makePlan,
  goalTree,
  dayItems,
  calendarLoad,
  nutrition,
  balance,
} from './model.mjs';
import { cities } from '../src/state.mjs';
import { prayerMethods } from '../src/schedule.mjs';
import { recordTaskMinutes } from '../src/task-actions.mjs';
import Reader,{PrayerReadings} from './Reader.jsx';
import {portion} from './reading.mjs';
import Training from './Training.jsx';
import People,{refreshContacts} from './People.jsx';
import {recordContact} from '../src/relationships.mjs';

const key = 'tasky-5-interactive-v1';
const modes = [
  ['calendar', 'التقويم', CalendarDays],
  ['tree', 'الشجرة', GitFork],
  ['goals', 'الأهداف', Target],
  ['priority', 'الأولوية', ChartNoAxesColumn],
];

const amount = (n) =>
  (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (d) => dateLabel(d, true);
const range = (e) => clockLabel(e.start) + '–' + (e.end === 1440 ? '24:00' : clockLabel(e.end));
const tone = (area) =>
  ['blue', 'teal', 'purple', 'amber', 'rose', 'teal', 'slate'][categories.indexOf(area)] || 'blue';
function Icon({ icon: Icon, label, action, extra = '', disabled = false }) {
  return (
    <button
      type="button"
      className={'icon ' + extra}
      aria-label={label}
      title={label}
      onClick={action}
      disabled={disabled}
    >
      <Icon size={19} />
    </button>
  );
}
function slideControl(node){
 if(!node)return;
 const active=node.querySelector('[aria-pressed=true]');
 if(!active){node.classList.remove('slide-control');return}
 const move=()=>{
   node.classList.add('slide-control');
   node.style.setProperty('--indicator-width',active.offsetWidth+'px');
   node.style.setProperty('--indicator-left',active.offsetLeft+'px')
 };
 move();
 const observer=new ResizeObserver(move);
 observer.observe(node);observer.observe(active);
 return ()=>observer.disconnect()
}
function Seg({ value, options, change }) {
  return (
    <div className="seg" ref={node=>slideControl(node)}>
      {options.map(([id, title, I]) => (
        <button type="button" key={id} aria-pressed={value === id} onClick={() => change(id)}>
          {I && <I size={16} />}
          {title}
        </button>
      ))}
    </div>
  );
}
function Field({ label, children }) {
  if(typeof TASKY_CALENDAR_ONLY!=='undefined'&&TASKY_CALENDAR_ONLY&&[Strip,Seg,Select].includes(children?.type))
    return <div className="field"><span>{label}</span>{children}</div>;
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Select({ value = '', options, change, label }) {
  if(typeof TASKY_CALENDAR_ONLY!=='undefined'&&TASKY_CALENDAR_ONLY)
    return <Strip label={label} options={options} value={value} change={v=>change(String(v))}/>;
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      {options.map((o) =>
        Array.isArray(o) ? (
          <option key={o[0]} value={o[0]}>
            {o[1]}
          </option>
        ) : (
          <option key={o}>{o}</option>
        ),
      )}
    </select>
  );
}
function Sheet({ title, close, children, action, presentation }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    const back=e=>{
      if(e.defaultPrevented||d.querySelector('dialog[open],.book72.immersive'))return;
      e.preventDefault();close()
    };
    window.addEventListener('baytna-back',back);
    return () => {window.removeEventListener('baytna-back',back);d.close()};
  }, []);
  return (
    <dialog
      ref={ref}
      data-panel={title}
      data-presentation={presentation}
      aria-label={title}
      onCancel={e=>{if(e.target===e.currentTarget&&!e.defaultPrevented)close()}}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <header>
          <h2>{title}</h2>
          {action}
          <Icon icon={X} label="إغلاق" action={close} />
        </header>
        {children}
      </article>
    </dialog>
  );
}
function Ring({ value, size = 50 }) {
  return (
    <div
      className="ring"
      style={{
        width: size,
        height: size,
        background: 'conic-gradient(var(--indigo) ' + value + '%, var(--track) 0)',
      }}
    >
      <b>{num(value)}٪</b>
    </div>
  );
}
function Onboarding({ data, patch, finish, trial, alarm, locate, message }) {
  const [step, set] = useState(0);
  const steps = ['يومك في مكان واحد', 'تنبيهاتك', 'أين تقضي يومك؟', 'صحّتك خلال اليوم'];
  return (
    <main className="intro">
      <div className="intro-inner">
        <div className="row">
          <Brand />
          <small>٥٫٠</small>
        </div>
        <div className="dots">
          {steps.map((_, i) => (
            <i key={i} className={i <= step ? 'lit' : ''} />
          ))}
        </div>
        <h1>{steps[step]}</h1>
        {step === 0 && (
          <>
            <p>يجمع تاسكي مواعيدك ومهامك، ويعيد ترتيب ما تبقّى حين يتغيّر يومك.</p>
            <div className="paper features">
              {[
                [Moon, 'دينك وصحّتك', 'الصلاة والقيام والتمرين والنوم والقراءة'],
                [Users, 'علاقاتك ووقتك', 'مساحة للأسرة والأصدقاء والراحة'],
                [Target, 'أهدافك', 'عمل وتعلّم وانتشار وتعليم'],
                [Wallet, 'مالك', 'مصروفات وادخار واستثمار'],
              ].map(([I, t, s]) => (
                <div className="feature" key={t}>
                  <i>
                    <I />
                  </i>
                  <div>
                    <b>{t}</b>
                    <small>{s}</small>
                  </div>
                </div>
              ))}
            </div>
            <p className="hint">
              يمكن ربط وكيل خارجي يدعم MCP بخدمة Tasky لتسجيل التقدّم ومراجعة الجدول. تعمل الجدولة بالحسابات
              داخل التطبيق.
            </p>
          </>
        )}
        {step === 1 && (
          <>
            <p>اختر تنبيهات البداية. جرّب منبّه الكلمات، واضغط «ابدأ» لتحصل على ٣٠ ثانية هادئة لحلّ اللغز.</p>
            <button
              className="line"
              onClick={async () => {
                try {
                  if(native){patch({reminders:true});native.requestNotificationPermission();return}
                  const granted = await Notification.requestPermission();
                  patch({ reminders: granted === 'granted' });
                  message(granted === 'granted' ? 'سُمِح بإشعارات المتصفح' : 'الإشعارات غير متاحة هنا');
                } catch {
                  message('إذن المتصفح غير متاح');
                }
              }}
            >
              <Bell /> {data.reminders ? 'الإشعارات مفعّلة' : 'السماح بالإشعارات'}
              <ArrowUpLeft />
            </button>
            <button className="line" onClick={alarm}>
              <AlarmClock />
              تجربة منبّه الكلمات
              <ChevronLeft />
            </button>
            <p className="hint">
              {native?'فعّل أذان المدينة من جرس التنبيهات بعد الإعداد.':'تعمل التجربة أثناء فتح الملف. إعدادات التنبيه على شاشة القفل تحتاج تطبيق الهاتف.'}
            </p>
          </>
        )}
        {step === 2 && (
          <>
            <p>تتبع مواقيت الصلاة والفترات موقعك. يمكنك تعديل المدينة ووقت الإقامة في أي وقت.</p>
            <button className="line" onClick={locate}>
              <MapPin />
              تحديد موقعي
              <ArrowUpLeft />
            </button>
            <Location {...{ data, patch }} />
          </>
        )}
        {step === 3 && (
          <>
            <p>ساعتان بعد الفجر. يوم تمرين ويوم أدب بالتناوب.</p>
            <HealthSettings {...{ data, patch }} />
          </>
        )}
        <div className="intro-actions">
          <button className="primary" onClick={() => (step === 3 ? finish() : set(step + 1))}>
            {step === 3 ? 'فتح أجندتي' : 'متابعة'}
            <ArrowLeft />
          </button>
          {step === 0 ? (
            <button className="quiet" onClick={trial}>
              استكشف ببيانات تجريبية
            </button>
          ) : (
            <button className="quiet" onClick={() => set(step - 1)}>
              رجوع
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
function Brand() {
  return (
    <div className="brand" dir="ltr">
      <i>
        <CheckCheck size={21} />
      </i>
      Tasky
    </div>
  );
}
function Location({ data, patch, simple=false }) {
  const [swap,selectSwap]=useState(null);
  const labels = [
    'أم القرى',
    'رابطة العالم الإسلامي',
    'الهيئة المصرية',
    'كراتشي',
    'دبي',
    'لجنة رؤية الهلال',
    'أمريكا الشمالية',
    'سنغافورة',
    'تركيا',
    'الكويت',
    'قطر',
  ];
  return (
    <div className="stack">
      <Field label="المدينة">
        <Select
          value={data.city.key}
          options={[
            ...cities.map((c) => [c[0], c[1]]),
            ...(data.city.key === 'gps' ? [['gps', 'موقعي الحالي']] : []),
          ]}
          change={(k) => {
            if (k !== 'gps') patch({ city: cityLocation(k) });
          }}
        />
      </Field>
      <details>
        <summary>{simple?'طريقة حساب الصلاة':'طريقة حساب الصلاة وأيام الراحة'}</summary>
        <div className="stack">
          <Field label="حساب المواقيت">
            <Select
              value={data.city.method}
              options={prayerMethods.map((m, i) => [m, labels[i] || m])}
              change={(method) => patch({ city: { ...data.city, method } })}
            />
          </Field>
          <Field label="وقت العصر">
            <Select
              value={data.city.madhab || 'standard'}
              options={[
                ['standard', 'الجمهور'],
                ['hanafi', 'الحنفي'],
              ]}
              change={(madhab) => patch({ city: { ...data.city, madhab } })}
            />
          </Field>
          {!simple&&<><b>أيام الراحة من العمل والتعويض</b>
          <small>{swap===null?'٣ أيام · اختر يوم راحة لتبديله بيوم عمل':'اختر يوم العمل الذي سيحل محل '+names[swap]}</small>
          <div className="chips">
            {[6, 0, 1, 2, 3, 4, 5].map((day) => {
              const days = restDays(data);
              return (
                <button
                  type="button"
                  key={day}
                  aria-pressed={days.includes(day)}
                  disabled={swap===null&&!days.includes(day)}
                  style={swap===day?{outline:'2px solid var(--indigo)'}:undefined}
                  onClick={()=>{
                    if(days.includes(day))selectSwap(swap===day?null:day);
                    else if(swap!==null){patch({restDays:days.map(d=>d===swap?day:d)});selectSwap(null)}
                  }}
                >
                  {names[day]}
                </button>
              );
            })}
          </div></>}
        </div>
      </details>
      <div className={simple?"stack":"pair"}>
        {[
          ['iqama', 'الإقامة بالدقائق'],
          ['maghrib', 'إقامة المغرب'],
        ].map(([k, t]) => (
          <Field key={k} label={t}>
            <Select
              value={data[k]}
              options={[5, 10, 15, 20, 25, 30].map((v) => [v, num(v)])}
              change={(v) => patch({ [k]: Number(v) })}
            />
          </Field>
        ))}
      </div>
    </div>
  );
}
function Nutrition({data,patch,record}) {
  const target = nutrition(data);
  return <>
    <Seg value={data.objective} change={objective=>patch({objective})}
      options={[[ 'زيادة الوزن','تضخيم'],['المحافظة','تثبيت'],['خفض الوزن','تنشيف']]} />
    <div className="nutrition" aria-live="polite">
      {target.hint ? <small>{target.hint}</small> : <>
        <div className="row"><b>{num(target.cal)} سعرة</b><small>هدف يومي تقديري</small></div>
        {record && <small>{record.cal > target.cal ? 'فوق الهدف ' : 'متبقٍ '}{num(Math.abs(target.cal - (record.cal || 0)))} سعرة</small>}
        <div className="macros">
          {[['protein','بروتين'],['carbs','كربوهيدرات'],['fat','دهون']].map(([k,name])=>
            <div key={k}><small>{name}</small><b>{num(target[k])} غ</b>
            {record && <small>متبقٍ {num(Math.max(0,target[k]-(record[k]||0)))} غ</small>}</div>)}
        </div>
      </>}
    </div>
  </>
}
function HealthSettings({ data, patch }) {
  return (
    <div className="stack">
      <div className="pair">
        {[
          ['weight', 'الوزن · كجم'],
          ['height', 'الطول · سم'],
        ].map(([k, t]) => (
          <Field label={t} key={k}>
            <input type="number" min="1" step="0.1" value={data[k]} onChange={(e) => patch({ [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="pair">
        <Field label="العمر · سنة"><input type="number" min="18" max="100" value={data.age ?? ''} onChange={e=>patch({age:e.target.value})}/></Field>
        <div className="field"><span>الجنس</span><Seg options={[['male','ذكر'],['female','أنثى']]} value={data.sex} change={sex=>patch({sex})}/></div>
      </div>
      <Nutrition data={data} patch={patch}/>
      <Field label="الوجبات">
        <Seg
          options={[
            [2, 'وجبتان'],
            [3, 'ثلاث وجبات'],
          ]}
          value={data.meals}
          change={(meals) => patch({ meals })}
        />
      </Field>
      <details>
        <summary>طريقة الحساب والنشاط</summary>
        <Field label="النشاط الفعلي"><Select value={data.activity || 'moderate'} change={activity=>patch({activity})}
          options={[['low','قليل الحركة'],['light','خفيف'],['moderate','متوسط · تمرين يومًا بعد يوم'],['high','مرتفع']]}/></Field>
        <p className="hint">نقدّر الاحتياج بمعادلة ميفلين ونشاطك، ثم نضيف ١٠٪ للتضخيم أو نخصم ١٠٪ للتنشيف. البروتين لكل كجم ١٫٦ غ للتثبيت، و١٫٨ للتضخيم، و٢ للتنشيف. الدهون ٣٠٪ والباقي للكربوهيدرات. التقدير لا يناسب الحمل والرضاعة.</p>
      </details>
    </div>
  );
}
function Alarm({ close }) {
  const words = ['مكتبة', 'سحابة', 'صباح', 'مفتاح', 'ميدان', 'شروق', 'زيتون', 'مساء'];
  const [round, setRound] = useState(0);
  const word = useMemo(() => words[Math.floor(Math.random() * words.length)], [round]);
  const letters = useMemo(() => {
    const a = Array.from(word);
    do {
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
    } while (a.join('') === word);
    return a;
  }, [word, round]);
  const [chosen, setChosen] = useState([]),
    [until, pause] = useState(0),
    [seconds, tick] = useState(0);
  useEffect(() => {
    let ctx;
    try {
      ctx = new AudioContext();
    } catch {}
    function pulse() {
      if (until > Date.now()) {
        tick(Math.ceil((until - Date.now()) / 1000));
        return;
      }
      if (until) {
        pause(0);
        setChosen([]);
        setRound((n) => n + 1);
        return;
      }
      if (ctx) {
        const o = ctx.createOscillator(),
          g = ctx.createGain();
        o.frequency.value = 660;
        g.gain.value = 0.065;
        o.connect(g);
        g.connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.2);
      }
    }
    pulse();
    const timer = setInterval(pulse, 1000);
    return () => {
      clearInterval(timer);
      ctx?.close();
    };
  }, [until]);
  return (
    <div className="stack center">
      <AlarmClock size={43} />
      {!until ? (
        <button className="primary" onClick={() => pause(Date.now() + 30000)}>
          ابدأ
        </button>
      ) : (
        <>
          <b>رتّب الحروف · {num(seconds)} ثانية</b>
          <h2>{chosen.map((i) => letters[i]).join('') || '…'}</h2>
          <div className="row letters">
            {letters.map((l, i) => (
              <button
                className="soft"
                key={i}
                disabled={chosen.includes(i)}
                onClick={() => {
                  const next = [...chosen, i];
                  setChosen(next);
                  if (next.map((j) => letters[j]).join('') === word && Date.now() < until) close();
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <button className="quiet" onClick={() => setChosen([])}>
            أعد المحاولة
          </button>
        </>
      )}
    </div>
  );
}
function ProjectPick({data,name,onChange}){
  const names=projectNames(data);
  const [writing,write]=useState(false);
  if(writing||!names.length)return <div className="row new-project"><input placeholder="اسم الفئة مثل Skilltree" aria-label="اسم الفئة" required={writing} maxLength={65} value={name||''} onChange={e=>onChange(e.target.value)}/>
    {names.length>0&&<Icon icon={X} label="إلغاء الفئة الجديدة" action={()=>{onChange('');write(false)}}/>}</div>
  return <Select label="الفئة" value={canonicalProject(data,name)} options={[[ '', 'بدون فئة'],[':new','＋ فئة جديدة'],...names]} change={value=>{write(value===':new');onChange(value===':new'?'':value)}}/>
}
function Editor({ data, entry, patch, close, today, message }) {
  const [kind, setKind] = useState(entry.kind || 'task');
  const [t, set] = useState({
    title: '',
    minutes: 30,
    importance: 3,
    area: 'عمل',
    project: '',
    goalId: '',
    milestoneId: '',
    ...entry.item,
    ...(entry.item?.goalId ? {area:areaOf(data,entry.item),project:projectOf(data,entry.item)}:{}),
    ...(entry.kind==='goal' ? {area:goalArea(entry.item)}:{}),
  });
  const [error, fail] = useState('');
  const original=useRef(JSON.stringify(entry.item));
  const change = (v) => {
    set((a) => ({ ...a, ...v }));
    fail('');
  };
  const goal = data.goals.find((g) => g.id === t.goalId);
  const days = t.repeat?.days || [];
  const [areaChosen,chooseArea]=useState(!!entry.item?.area);
  const [newGoal,writeGoal]=useState(''),[newStage,writeStage]=useState('');
  const newGoalMode=t.goalId===':new',newStageMode=t.milestoneId===':new';
  const availableGoals=data.goals.filter(g=>!t.project||keyFor(g.project)===keyFor(t.project));
  const isTask = kind === 'task';
  const options = [
    ['task', 'مهمة'],
    ['goal', 'هدف'],
    ['stage', 'مرحلة'],
  ];
  function submit(e) {
    e.preventDefault();
    if(t.id){
      const latest=kind==='task'?data.tasks.find(a=>a.id===t.id):kind==='goal'?data.goals.find(a=>a.id===t.id):goal?.milestones.find(a=>a.id===t.id);
      if(!latest || (kind==='task'&&JSON.stringify(latest)!==original.current))return fail('تغيّرت البيانات أثناء التعديل. افتح السجل مجددًا لمراجعة آخر نسخة.');
    }
    if (!t.title.trim()) return fail('أدخل الاسم');
    if (kind === 'stage' && !goal) return fail('اختر هدفًا أولًا');
    if (t.due && goal?.due && t.due > goal.due && kind !== 'goal') return fail('الموعد بعد تسليم الهدف');
    if (isTask) {
      if (t.minutes < (t.doneMinutes || 0)) return fail('المدة أقل من المنجز');
      if (t.min && t.min > t.minutes) return fail('الحد الأدنى أكبر من المدة');
      if (t.repeat && !days.length) return fail('حدّد يومًا واحدًا على الأقل');
      const project=canonicalProject(data,t.project);
      if(newGoalMode&&!cleanName(newGoal))return fail('اكتب اسم الهدف');
      if(newStageMode&&!cleanName(newStage))return fail('اكتب اسم المرحلة');
      if(t.goalId&&!newGoalMode&&!goal)return fail('اختر الهدف من جديد');
      let goals=data.goals,goalId=t.goalId,milestoneId=t.milestoneId;
      if(newGoalMode){
        if(data.goals.some(g=>keyFor(g.title)===keyFor(newGoal)&&keyFor(g.project)===keyFor(project)))return fail('هذا الهدف موجود. اختره من قائمة الأهداف.');
        goalId=uid();
        goals=[...goals,{id:goalId,title:cleanName(newGoal),project,lifeArea:t.area==='علم'?'learning':'work',milestones:[]}];
      }
      if(newStageMode){
        if(!goalId)return fail('اختر هدفًا أولًا');
        if(goal?.milestones?.some(m=>keyFor(m.title)===keyFor(newStage)))return fail('هذه المرحلة موجودة. اخترها من القائمة.');
        milestoneId=uid();
        goals=goals.map(g=>g.id===goalId?{...g,milestones:[...(g.milestones||[]),{id:milestoneId,title:cleanName(newStage)}]}:g);
      }
      const record = {
        ...t,goalId,milestoneId,project:goalId?'':project,
        lifeArea:({'عمل':'work','علم':'learning','علاقات':'relationships','دين':'religion','صحة':'health'})[t.area],
        id: t.id || uid(),
        title: t.title.trim(),
        priority: t.urgent || t.exact ? 3 : 4,
        doneMinutes: t.doneMinutes || 0,
      };
      if (t.exact) {
        if (!t.at || !t.on || t.on < today) return fail('اختر يومًا ووقتًا صالحين');
        const [h, m] = t.at.split(':').map(Number);
        record.urgentSlot = { day: t.on, start: h * 60 + m };
      } else delete record.urgentSlot;
      const tasks = t.id ? data.tasks.map((a) => (a.id === t.id ? record : a)) : [...data.tasks, record];
      if (record.urgentSlot) {
        const candidate = makePlan(
          { ...data,goals, tasks: tasks.filter((task) => !task.anytime) },
          record.on,
          new Date(),
        );
        const booking = candidate.tasks[record.id];
        if (
          !booking?.bookings.length ||
          booking.unscheduled ||
          booking.bookings[0].start !== record.urgentSlot.start
        )
          return fail('الوقت يتعارض مع حجز أو تعذّر وضع المهمة كاملة.');
      }
      patch({tasks,goals,...(newGoalMode?{selectedGoal:goalId}:{})});
    } else if (kind === 'goal') {
      if(data.goals.some(g=>g.id!==t.id&&keyFor(g.title)===keyFor(t.title)&&keyFor(g.project)===keyFor(t.project)))return fail('هذا الهدف موجود في الفئة.');
      const record = {
        ...(data.goals.find(g=>g.id===t.id)||{}),
        id: t.id || uid(),
        title: t.title.trim(),
        project: canonicalProject(data,t.project),
        lifeArea:t.area==='علم'?'learning':'work',
        due: t.due,
        milestones: t.milestones || [],
      };
      patch({
        goals: t.id ? data.goals.map((g) => (g.id === t.id ? record : g)) : [...data.goals, record],
        selectedGoal: record.id,
      });
    } else {
      if(goal.milestones.some(m=>m.id!==t.id&&keyFor(m.title)===keyFor(t.title)))return fail('هذه المرحلة موجودة.');
      const stage = { ...goal.milestones.find(m=>m.id===t.id), id: t.id || uid(), title: t.title.trim(), due: t.due };
      patch({
        selectedGoal: goal.id,
        goals: data.goals.map((g) =>
          g.id === goal.id
            ? {
                ...g,
                milestones: t.id
                  ? g.milestones.map((s) => (s.id === t.id ? stage : s))
                  : [...g.milestones, stage],
              }
            : g,
        ),
      });
    }
    close();
    message(t.id ? 'حُفظ التعديل' : 'تمت الإضافة');
  }
  return (
    <form className="stack composer" onSubmit={submit}>
      {!t.id && entry.allowKinds && (
        <Seg
          value={kind}
          options={options}
          change={(v) => {
            setKind(v);change({goalId:'',milestoneId:'',dependsOn:''});
            fail('');
          }}
        />
      )}
      <input
        className="title-input"
        autoFocus
        enterKeyHint="done"
        required
        maxLength={110}
        placeholder={'اسم ' + { task: 'المهمة', goal: 'الهدف', stage: 'المرحلة' }[kind]}
        aria-label="الاسم"
        value={t.title}
        onChange={(e) => change({ title: e.target.value })}
      />
      {isTask && (
        <>
          <div className="quick-fields">
            <span>دقائق</span>
            <Seg value={t.minutes} options={[15,30,45,60].map(n=>[n,num(n)])} change={minutes=>change({minutes})}/>
              <input
                aria-label="المدة بالدقائق"
                required
                min="1"
                max="1440"
                type="number"
                value={t.minutes || ''}
                onChange={(e) => change({ minutes: +e.target.value })}
              />
            <span>الأولوية</span>
            <Seg value={t.importance} options={[1,2,3,4,5].map(n=>[n,num(n)])} change={importance=>change({importance})}/>
            <button type="button" aria-pressed={!!t.urgent} onClick={()=>change({urgent:!t.urgent})}>عاجلة</button>
          </div>
          <div className="pair">
            <Select label="المسار" value={t.area} options={categories.map(a=>[a,a==='علم'?'تعلّم':a])} change={area=>{chooseArea(true);change({area})}}/>
            <ProjectPick data={data} name={t.project} onChange={project=>change({project,goalId:'',milestoneId:'',dependsOn:''})}/>
          </div>
          {['علم','أدب','دين'].includes(t.area)&&!t.exact&&!t.anytime&&<small className="route-note">{({'علم':'بعد صلاة العصر حتى المغرب','أدب':'صباحات الأدب بعد الفجر','دين':'في القيام قبل الفجر فقط'})[t.area]}</small>}
          <div className="pair">
            <Select label="الهدف" value={t.goalId||''} options={[[ '', 'بدون هدف'],[':new','＋ هدف جديد'],...availableGoals.map(g=>[g.id,g.title])]}
              change={goalId=>{const g=data.goals.find(v=>v.id===goalId);change({goalId,milestoneId:'',dependsOn:'',...(g?{project:g.project||'',area:areaChosen?t.area:goalArea(g)}:{})})}}/>
            <select aria-label="المرحلة" disabled={!t.goalId} value={t.milestoneId||''} onChange={e=>change({milestoneId:e.target.value,dependsOn:''})}>
              <option value="">بدون مرحلة</option><option value=":new">＋ مرحلة جديدة</option>
              {(goal?.milestones||[]).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </div>
          {newGoalMode&&<input required maxLength={100} placeholder="اسم الهدف الجديد" aria-label="اسم الهدف الجديد" value={newGoal} onChange={e=>writeGoal(e.target.value)}/>}
          {newStageMode&&<input required maxLength={90} placeholder="اسم المرحلة الجديدة" aria-label="اسم المرحلة الجديدة" value={newStage} onChange={e=>writeStage(e.target.value)}/>}
          <div className="pair deadlines">
            <Seg value={t.due} options={[[today,'اليوم'],[shiftDate(today,1),'غدًا']]} change={due=>change({due:t.due===due?'':due})}/>
            <label className="due-choice">
              <CalendarDays/>{t.due ? short(t.due) : 'التسليم'}
              <input type="date" aria-label="موعد التسليم" value={t.due || ''} onChange={e=>change({due:e.target.value})} onClick={ev=>{try{ev.currentTarget.showPicker?.()}catch{}}}/>
            </label>
          </div>
        </>
      )}
      {!isTask && <div className="stack">
      {kind === 'goal' ? (
        <>
          <ProjectPick data={data} name={t.project} onChange={project=>change({project})}/>
          <Seg value={t.area} options={[[ 'عمل','عمل · صباحًا'],['علم','تعلّم · بعد العصر']]} change={area=>change({area})}/>
        </>
      ) : (
        <div className="pair">
          <Field label="الهدف">
            <Select
              value={t.goalId}
              options={[['', 'بدون هدف'], ...data.goals.map((g) => [g.id, g.title])]}
              change={(goalId) => change({ goalId, milestoneId: '', dependsOn: '' })}
            />
          </Field>
        </div>
      )}
      <Field label="موعد التسليم">
        <input type="date" value={t.due || ''} onChange={(e) => change({ due: e.target.value })} />
      </Field>
      </div>}
      {isTask && (
        <details open={t.repeat || t.exact ? true : undefined}>
          <summary>{t.exact ? 'موعد محدد · '+short(t.on)+' · '+t.at : t.repeat ? 'التكرار · '+num(days.length)+' أيام' : 'التوقيت والتكرار'}</summary>
          <div className="stack">
            <Field label="تبدأ بعد">
              <Select
                value={t.dependsOn || ''}
                options={[
                  ['', 'دون شرط'],
                  ...data.tasks
                    .filter(
                      (a) =>
                        a.id !== t.id &&
                        a.goalId === t.goalId &&
                        a.milestoneId === t.milestoneId &&
                        !a.repeat &&
                        (!t.id || data.tasks.indexOf(a) < data.tasks.findIndex((x) => x.id === t.id)),
                    )
                    .map((a) => [a.id, a.title]),
                ]}
                change={(dependsOn) => change({ dependsOn })}
              />
            </Field>
            <div className="pair">
              <Field label="الحد الأدنى بالدقائق">
                <input
                  type="number"
                  min="1"
                  max={t.minutes}
                  value={t.min || ''}
                  onChange={(e) => change({ min: +e.target.value })}
                />
              </Field>
              <Field label="التوقيت">
                <Select
                  value={t.exact ? 'exact' : t.anytime ? 'any' : t.area === 'علاقات' ? 'family' : 'normal'}
                  options={[
                    ['normal', 'تلقائي'],
                    ['any', 'خلال اليوم'],
                    ['family', 'بعد المغرب'],
                    ['exact', 'موعد محدد'],
                  ]}
                  change={(v) =>
                    change({
                      area: v === 'family' ? 'علاقات' : t.area === 'علاقات' ? 'شخصي' : t.area,
                      anytime: v === 'any',
                      exact: v === 'exact',
                      on: t.on || today,
                      repeat: v === 'exact' ? undefined : t.repeat,
                    })
                  }
                />
              </Field>
            </div>
            {t.exact && (
              <div className="pair">
                <Field label="اليوم">
                  <input
                    type="date"
                    required
                    min={today}
                    value={t.on}
                    onChange={(e) => change({ on: e.target.value })}
                  />
                </Field>
                <Field label="الساعة">
                  <input
                    type="time"
                    required
                    value={t.at || ''}
                    onChange={(e) => change({ at: e.target.value })}
                  />
                </Field>
              </div>
            )}
            <div className="checks">
              {[
                ['contiguous', 'متصلة'],
                ['repeat', 'تتكرر'],
              ].map(([k, label]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    disabled={k === 'repeat' && t.exact}
                    checked={!!t[k]}
                    onChange={(e) =>
                      change({
                        [k]: e.target.checked
                          ? k === 'repeat'
                            ? { from: today, days: [0, 1, 2, 3, 4, 5, 6] }
                            : true
                          : undefined,
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            {t.repeat && (
              <div className="chips">
                {[6, 0, 1, 2, 3, 4, 5].map((i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={days.includes(i)}
                    onClick={() =>
                      change({
                        repeat: {
                          ...t.repeat,
                          days: days.includes(i) ? days.filter((x) => x !== i) : [...days, i],
                        },
                      })
                    }
                  >
                    {names[i]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" aria-label="حفظ"><Check/>حفظ</button>
    </form>
  );
}

function Tree({ data, goal, plan, today, patch, show, openTask }) {
  const [folded, fold] = useState([]);
  if (!goal) return <Empty label="اضغط ＋ وأضف مهمة مع هدف جديد لتظهر شجرتك" />;
  const tree = goalTree(data, goal.id, { plan, today });
  const next = tree.nodes.get(tree.next);
  const stageById = (id) => tree.stages.find((s) => s.id === id);
  return (
    <div className="tree-shell">
      <div className="row tree-select">
        <Select
          label="اختر شجرة الهدف"
          value={goal.id}
          options={data.goals.map((g) => [g.id, g.title + (g.project?' · '+canonicalProject(data,g.project):'')])}
          change={(selectedGoal) => {
            patch({ selectedGoal });
            fold([]);
          }}
        />
      </div>
      <div className="tree-grid">
        <div className="map" style={{ '--zoom': 1 }}>
          <button className="root-node" onClick={() => show('edit', { kind: 'goal', item: goal })}>
            <Ring value={tree.progress.percent} />
            <div>
              <small>
                {num(tree.progress.done)} من {num(tree.progress.total)} مهام مكتملة
              </small>
              <h2>{goal.title}</h2>
            </div>
            <Pencil size={16} />
          </button>
          {tree.stages.map((stage, idx) => {
            const hidden = folded.includes(stage.id);
            return (
              <section
                className={'branch ' + (stage.complete ? 'finished' : stage.open ? 'ready' : 'later')}
                key={stage.id}
              >
                <div className="stage-head">
                  <button
                    onClick={() =>
                      fold(hidden ? folded.filter((x) => x !== stage.id) : [...folded, stage.id])
                    }
                    aria-expanded={!hidden}
                  >
                    <i>{stage.complete ? <Check /> : stage.open ? <Flag /> : <LockKeyhole />}</i>
                    <b>{stage.title}</b>
                    <small>
                      {num(stage.done)} / {num(stage.tasks.length)}
                    </small>
                    {hidden ? <ChevronLeft size={15} /> : <ArrowDown size={14} />}
                  </button>
                  <Icon
                    icon={ArrowUpLeft}
                    label={'مهمة في ' + stage.title}
                    action={() =>
                      show('edit', { kind: 'task', item: { goalId: goal.id, milestoneId: stage.id } })
                    }
                  />
                </div>
                {!hidden && (
                  <div className="leaves">
                    {stage.tasks.map((id) => {
                      const node = tree.nodes.get(id),
                        t = node.task,
                        selected = tree.next === id,
                        waiting = node.state === 'locked';
                      return (
                        <button
                          id={selected ? 'next-node' : undefined}
                          className={'leaf ' + (selected ? 'selected ' : '') + node.state}
                          key={id}
                          onClick={() => openTask(t)}
                        >
                          <div className="row">
                            <i>
                              {node.done ? (
                                <Check />
                              ) : waiting ? (
                                <LockKeyhole />
                              ) : selected ? (
                                <Play />
                              ) : (
                                <CircleDashed />
                              )}
                            </i>
                            <small>
                              {node.done ? 'مكتملة' : waiting ? 'بانتظار' : selected ? 'ابدأ هنا' : 'جاهزة'}
                            </small>
                          </div>
                          <b>{t.title}</b>
                          {!node.done && (
                            <small>
                              {waiting
                                ? node.waitingFor?.task || node.waitingFor?.stage || 'المرحلة السابقة'
                                : mins(node.remaining)}
                            </small>
                          )}
                          {!!t.doneMinutes && !node.done && (
                            <progress max={t.minutes} value={t.doneMinutes} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
          <button
            className="new-stage"
            onClick={() => show('edit', { kind: 'stage', item: { goalId: goal.id } })}
          >
            <Flag />
            مرحلة جديدة
          </button>
        </div>
        <aside className="inspector stack">
          <div className="row">
            <h3>مسار الهدف</h3>
            <span className="tag">
              {num(tree.progress.done)} من {num(tree.progress.total)}
            </span>
          </div>
          {next && (
            <button className="next-task" onClick={() => show('focus',{initial:next.task.id})}>
              <small>الخطوة التالية</small>
              <h2>{next.task.title}</h2>
              <p>
                {mins(next.remaining)} · {stageById(next.stageId)?.title}
              </p>
              <span>
                <Play/> بدء التركيز
              </span>
            </button>
          )}
          <div className="row">
            <small>موعد التسليم</small>
            <b>{goal.due ? short(goal.due) : 'مفتوح'}</b>
          </div>
          <div className="row">
            <small>الانتهاء المتوقع</small>
            <b>
              {tree.finish ? short(tree.finish) : tree.progress.percent === 100 ? 'اكتمل' : 'قيد التخطيط'}
            </b>
          </div>
          {tree.stages.map((s) => (
            <div className="stage-progress" key={s.id}>
              <div className="row">
                <b>{s.title}</b>
                <small>
                  {num(s.done)} / {num(s.tasks.length)}
                </small>
              </div>
              <progress value={s.done} max={s.tasks.length || 1} />
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}
function Empty({ label }) {
  return (
    <div className="empty">
      <Layers />
      <p>{label}</p>
    </div>
  );
}
function Filters({items,value,change,label}) {
  return <div className="filter-strip" ref={node=>slideControl(node)} role="group" aria-label={label}>
    {['',...items].map(t=><button key={t} aria-pressed={t===value} onClick={e=>{
      change(t);
      e.currentTarget.scrollIntoView({block:'nearest',inline:'center'});
    }}>{t || 'الكل'}</button>)}
  </div>
}
function Goals({ data, plan, today, show, switchGoal, filter, set }) {
  return (
    <div className="stack">
      {!!projectNames({goals:data.goals,tasks:[]}).length&&<Filters items={projectNames({goals:data.goals,tasks:[]})} value={filter} change={set} label="الفئة"/>}
      <div className="goals screen-swap" key={filter}>
        {data.goals
          .filter((g) => !filter || keyFor(filter) === keyFor(g.project))
          .map((g) => {
            const tree = goalTree(data, g.id, { plan, today }),
              I = goalArea(g)==='علم'?BookOpen:BriefcaseBusiness;
            return (
              <div className="goal-entry" key={g.id}>
                <button className="goal-body" onClick={()=>switchGoal(g.id)}>
                  <span className="goal-icon"><I/></span>
                  <span className="goal-caption">
                    <b dir="auto">{g.title}</b>
                    <small>{[canonicalProject(data,g.project),g.due&&short(g.due)].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="goal-amount">{num(tree.progress.percent)}٪</span>
                  <progress value={tree.progress.percent} max="100"/>
                  <small>{num(tree.progress.done)} / {num(tree.progress.total)} مهام</small>
                </button>
                <Icon icon={Pencil} label={'تعديل '+g.title} action={()=>show('edit',{item:g,kind:'goal'})}/>
              </div>
            );
          })}
      </div>
      {!data.goals.some((g) => !filter || keyFor(filter) === keyFor(g.project)) && (
        <Empty label="لا توجد أهداف هنا" />
      )}
    </div>
  );
}
function Priority({ data, plan, openTask, today, show, area, set, taskProject,chooseProject,taskGoal,chooseGoal }) {
  const tasks = data.tasks.filter((t) => !t.completed && (!area || area === areaOf(data,t)) && (!taskGoal||t.goalId===taskGoal)&&(!taskProject||keyFor(projectOf(data,t))===keyFor(taskProject)));
  return (
    <div className="stack">
      <div className="task-controls">
        <Select label="تصفية حسب الفئة" value={taskProject} options={[[ '', 'كل الفئات'],...projectNames(data)]} change={p=>{chooseProject(p);chooseGoal('')}}/>
        <Select label="تصفية حسب الهدف" value={taskGoal} options={[[ '', 'كل الأهداف'],...data.goals.filter(g=>!taskProject||keyFor(g.project)===keyFor(taskProject)).map(g=>[g.id,g.title])]} change={chooseGoal}/>
        <Select label="تصفية حسب المسار" value={area} options={[[ '', 'المسار'],...categories]} change={set}/>
      </div>
      {[5, 4, 3, 2, 1].map((score) => {
        const group = tasks
          .filter((t) => t.importance === score)
          .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
        if (!group.length) return null;
        return (
          <section key={score}>
            <div className="row label">
              <h3>أولوية {num(score)}</h3>
              <small>{num(group.length)}</small>
            </div>
            <div className="paper">
              {group.map((t) => (
                <button className="line" key={t.id} onClick={() => openTask(t)}>
                  <TaskGlyph data={data} task={t} />
                  <div>
                    <b>{t.title}</b>
                    <small>
                      {[canonicalProject(data,projectOf(data,t)),areaOf(data,t),mins(t.minutes-(t.doneMinutes||0))].filter(Boolean).join(' · ')}
                      {t.due ? ' · ' + short(t.due) : ''}
                      {t.repeat ? ' · متكررة' : ''}
                    </small>
                  </div>
                  <small>
                    {t.urgent
                      ? 'عاجلة'
                      : plan.tasks[t.id]?.bookings[0]
                        ? short(plan.tasks[t.id].bookings[0].day)
                        : 'خلال اليوم'}
                  </small>
                  <ChevronLeft />
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!tasks.length && <Empty label="لا توجد مهام مفتوحة هنا" />}
    </div>
  );
}
function TaskGlyph({data,task}) {
  const I = areaOf(data,task)==='عمل' ? BriefcaseBusiness :
    ({'علم':BookOpen,'دين':Moon,'علاقات':Users,'صحة':HeartPulse,'أدب':BookMarked,'شخصي':Circle})[areaOf(data,task)] || Circle;
  return <I size={17} aria-hidden="true"/>;
}
function Calendar({ data, patch, plan, today, now, date, setDate, view, setView, show, openTask }) {

  const selectedLoad=calendarLoad(data,plan,date);
  const d = new Date(date + 'T12:00Z');
  const first = date.slice(0, 7) + '-01';
  const start = weekStartFor(view === 'month' ? first : date, 6);
  const items = dayItems(data, plan, date);
  const record = data.records[date] || {};
  const target = nutrition(data);
  const shift = (n) => {
    if (view === 'month') {
      const month = new Date(first + 'T12:00Z');
      month.setUTCMonth(month.getUTCMonth() + n);
      setDate(month.toISOString().slice(0, 10));
    } else setDate(shiftDate(date, n * (view === 'week' ? 7 : 1)));
  };
  const dateStrip = Array.from({ length: view === 'month' ? 42 : 7 }, (_, i) => shiftDate(start, i));
  const during = data.tasks.filter(
    (t) =>
      t.anytime &&
      !t.completed &&
      (!t.repeat || (t.repeat.days?.includes(d.getUTCDay()) && date >= t.repeat.from && (!t.repeat.until||date<=t.repeat.until))),
  );
  const current = items.find(e=>e.task && date===today && e.start<=now && now<e.end) ?? items.find((e) => date === today && e.start <= now && now < e.end);
  function openEvent(e) {
    if(e.task) return openTask(e.task,e.occurrenceDay || date);
    const start = Math.max(e.start,date===today?now+1:0);
    if(e.free && date>=today && start<e.end) return show('edit',{kind:'task',item:{
      area:e.area,exact:true,at:clockLabel(start),on:date,minutes:Math.min(30,e.end-start)
    }});
    show('period',{event:e,day:date});
  }
  return (
    <div className="stack">
      <div className="row calendar-toolbar">
        <Seg
          value={view}
          change={setView}
          options={[
            ['day', 'اليوم'],
            ['week', 'الأسبوع'],
            ['month', 'الشهر'],
          ]}
        />
        <div className="row compact">
          <Icon label="السابق" icon={ChevronRight} action={() => shift(-1)} />
          <button className="plain" onClick={() => setDate(today)} aria-label="العودة إلى اليوم">
            {date === today ? 'اليوم' : short(date)}
          </button>
          <Icon label="التالي" icon={ChevronLeft} action={() => shift(1)} />
        </div>
      </div>
      {view !== 'day' && (
        <div className={'date-grid paper ' + view}>
          {dateStrip.slice(0, 7).map((s) => (
            <small key={s}>
              {['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'][new Date(s).getUTCDay()]}
            </small>
          ))}
          {dateStrip.map((s) => {
            const load = calendarLoad(data, plan, s);
            const description = dateLabel(s) + (load.count ? ' · ' + load.kinds.join('، ') + ' · ' + num(load.count) + ' مهام · ' + mins(load.minutes) + ' · ' + num(load.percent) + '٪ من الوقت القابل للحجز' : ' · لا حجوزات للعمل أو العلم أو العلاقات');
            return (
              <button
                key={s}
                title={description}
                aria-label={description}
                aria-pressed={s === date}
                className={
                  s === date
                    ? 'picked'
                    : s === today
                      ? 'today'
                      : view === 'month' && s.slice(0, 7) !== date.slice(0, 7)
                        ? 'fade'
                        : ''
                }
                onClick={() => setDate(s)}
              >
                <b>{num(+s.slice(-2))}</b>
                <div className="density" aria-hidden="true">{load.rows.map(r=><span key={r.area} data-area={r.area} style={{color:areaVisuals[r.area].color}}>{[1,2,3].map(n=><i key={n} style={{opacity:r.level>=n?1:.16}}/>)}</span>)}</div>
              </button>
            );
          })}
        </div>
      )}
      {view!=='day'&&<div className="density-key">{selectedLoad.rows.map(r=><span key={r.area} style={{color:areaVisuals[r.area].color}}>{r.area} · {mins(r.minutes)} · {num(r.percent)}٪</span>)}</div>}
      <div className="day-layout">
        <div className="stack daily">
          <div className="row">
            <h2>{dateLabel(date)}</h2>
            <button className="subtle" onClick={() => show('location')}>
              <MapPin />
              {data.city.title}
            </button>
          </div>
          <button className="row nourish" onClick={()=>show('daily',{day:date})}><Utensils/> التغذية <small>{num(record.cal||0)}{target.cal?' / '+num(target.cal):''} سعرة</small><ChevronLeft/></button>
          {during.map((t) => (
            <button className="line" key={t.id} onClick={() => openTask(t, date)}>
              <Circle />
              {t.title}
              <small>خلال اليوم</small>
            </button>
          ))}
          {current && (
            <button
              className="now"
              onClick={() =>
                openEvent(current)
              }
            >
              <span>الآن</span>
              <b>{current.title}</b>
              <bdi>{range(current)}</bdi>
            </button>
          )}
          {data.tasks
            .filter((t) => !t.completed && !t.anytime && plan.tasks[t.id]?.unscheduled > 0)
            .map((t) => (
              <button key={t.id} className="risk" onClick={() => openTask(t)}>
                <CircleAlert /> {t.title} · {mins(plan.tasks[t.id].unscheduled)} بلا موعد
              </button>
            ))}
        </div>
        <section className="timeline paper">
          {items.map((e, i) => (
            <button
              key={i}
              className={'event ' + tone(e.area) + (e === current ? ' live' : '')}
              onClick={() =>
                openEvent(e)
              }
            >
              <bdi>{clockLabel(e.start)}</bdi>
              <i />
              <div>
                <b>{e.title}</b>
                <small>
                  {e.id==='midday-rest'?'وقت مرن':e.area==='علم'?'تعلّم':e.area} · {mins(e.end - e.start)}
                  {e.automaticReserve&& (e.blockId==='midday-rest'?' · تعويض وقت الظهر':' · يوم تعويض')}
                  {e.kind === 'muhasaba' && d.getUTCDay() === 5 && ' · مراجعة الأسبوع'}
                </small>
              </div>
              {e.task ? <TaskGlyph data={data} task={e.task}/> : e.free ? <ArrowUpLeft/> : <LockKeyhole />}
            </button>
          ))}
          {!items.length && <p className="hint">لا تتوفر مواقيت لهذا التاريخ.</p>}
        </section>
      </div>
    </div>
  );
}
function Daily({ data, day, patch, close }) {
  const [record, set] = useState(data.records[day] || {});
  const trend=weightTrend(data.records,day);
  const [food,foodSet]=useState('');
  const [foods,foodsSet]=useState(data.usualMeals||[]);
  return (
    <form
      className="stack meal71"
      onSubmit={(e) => {
        e.preventDefault();
        patch({ usualMeals:foods,records: { ...data.records, [day]: record },...(record.weight&&day===localDay({location:data.city})?{weight:record.weight}:{}) });
        close();
      }}
    >
      <p>{dateLabel(day)}</p>
      <label className="line"><input type="checkbox" checked={!!record.fast} onChange={e=>set({...record,fast:e.target.checked})}/>يوم صيام</label>
      {record.fast&&<small>وجباتك بين الإفطار والسحور</small>}
      <Field label="وجبات اليوم"><Seg value={record.meals||0} options={Array.from({length:Math.max(3,data.meals||2)+1},(_,n)=>[n,num(n)])} change={meals=>set({...record,meals})}/></Field>
      <Nutrition data={data} patch={patch} record={record}/>
      <div className="pair">
        {[


          ['cal', 'السعرات', 99999],
          ['protein', 'البروتين · غ', 2000],
          ['carbs', 'الكربوهيدرات · غ', 3000],
          ['fat', 'الدهون · غ', 2000],
        ].map(([k, name, max]) => (
          <Field key={k} label={name}>
            <input
              type="number"
              min="0"
              max={max}
              step="1"
              value={record[k] ?? ''}
              onChange={(e) => set({ ...record, [k]: +e.target.value })}
            />
          </Field>
        ))}
      </div>
      <details><summary>الوزن ووجبات سابقة</summary>
      {trend!==null&&<small>تغيّر متوسط الوزن عن الأسبوع السابق · {trend} كجم. راجع الهدف عند تغيّر الاتجاه.</small>}
      <div className="row"><input placeholder="اسم وجبة لحفظ القيم الحالية" value={food} onChange={e=>foodSet(e.target.value)}/><button type="button" disabled={!food.trim()||!(record.cal>0)} onClick={()=>{foodsSet([{name:food.trim(),...mealTotals(record)},...foods.filter(f=>f.name!==food.trim())]);foodSet('')}}>حفظ القيم</button></div>
      {foods.map(f=><button type="button" key={f.name} className="line" onClick={()=>set({...record,...Object.fromEntries(Object.entries(mealTotals(record)).map(([k,n])=>[k,n+f[k]])),meals:(record.meals||0)+1})}>إضافة {f.name} · {num(f.cal)} سعرة</button>)}
      <label className="field">وزن اليوم بالكيلوغرام<input type="number" min="30" max="300" step="0.1" value={record.weight||''} onChange={e=>set({...record,weight:e.target.value})}/></label>
      {Object.entries(data.records).filter(([d,r])=>d<day&&r.cal>0).sort(([a],[b])=>b.localeCompare(a)).slice(0,3).map(([d,r])=><button type="button" key={d} className="line" onClick={()=>set({...record,cal:r.cal,carbs:r.carbs,protein:r.protein,fat:r.fat,meals:r.meals})}>نسخ إجمالي {dateLabel(d,true)} · {num(r.cal)} سعرة</button>)}
      </details>
      <button className="primary">حفظ اليوم</button>
    </form>
  );
}
function Reflection({ day, data, patch,show,weekly=false }) {
  const friday = new Date(day + 'T12:00Z').getUTCDay() === 5;
  const [tab, change] = useState('day');
  const week = weekly || (!data.planStart&&friday&&tab==='week');
  const id = day + ':muhasaba';
  const log = data.records[id] || {};
  const past = Array.from({ length: 7 }, (_, i) => shiftDate(day, i - 6));
  const notes = past.filter(d => data.records[d + ':muhasaba']?.intention?.trim());
  const done = week ? 'weeklyDone' : 'التوبة ومراجعة الأمس والاستخارة لليوم';
  const save = (k,v) => patch({ records:{...data.records,[id]:{...log,[k]:v}} });
  return <div className="reflection">
    {data.planStart?<b>{weekly?'مراجعة الجمعة':'محاسبة اليوم'}</b>:friday ? <Seg value={tab} change={change} options={[['day','محاسبة اليوم'],['week','مراجعة الأسبوع']]} /> : <b>محاسبة اليوم</b>}
    {week&&!data.calendarOnly&&<button className="soft" onClick={()=>show('week',{day})}>مراجعة ساعات الأسبوع</button>}
    {week && <details>
      <summary>{short(past[0])} – {short(day)} · نوايا الأسبوع ({num(notes.length)})</summary>
      {notes.length ? notes.map(d => <p key={d}>{short(d)} · {data.records[d + ':muhasaba'].intention}</p>) : <small>ستظهر هنا النوايا التي تكتبها في القيام.</small>}
    </details>}
    {!week && data.records[shiftDate(day,-1) + ':muhasaba']?.intention &&
      <small>نيّة الأمس · {data.records[shiftDate(day,-1) + ':muhasaba'].intention}</small>}
    {(week ? [['keep','ما الذي نفعني وأريد الاستمرار عليه؟'],['adjust','ما التغيير الواحد للأسبوع القادم؟']] :
      [['yesterday','ماذا أحسنت بالأمس، وماذا أصحّح؟'],['intention','ما نيّتي اليوم، وفيمَ أستخير الله؟']]).map(([k,label]) =>
      <label key={k}>{label}<textarea rows="2" dir="auto" placeholder="اختياري" value={log[k] || ''} onChange={ev=>save(k,ev.target.value)} /></label>)}
    <label className="line"><input type="checkbox" checked={!!log[done]} onChange={ev=>save(done,ev.target.checked)} />
      {week ? 'راجعت أسبوعي' : 'أتممت المحاسبة والتوبة والاستخارة'}</label>
    <small>تُحفظ الكتابة تلقائيًا على الجهاز.</small>
  </div>;
}
function Period({ event: e, day, data, patch,show,today,plan,close }) {
  if(data.calendarOnly&&['prayer','muhasaba'].includes(e.kind))return <Wird {...{event:e,day,data,patch,today,plan,close}} reflection={<Reflection {...{day,data,patch,show}}/>}/>;
  if(data.planStart&&e.kind==='review')return <div className="stack"><Week {...{data,day,today,plan,patch}}/><Reflection weekly {...{day,data,patch,show}}/></div>;
  if(data.planStart&&e.kind==='prayer')return <PrayerGuide {...{day,data,patch,show,today,plan,event:e}}/>;
  const steps =
    e.kind === 'muhasaba'
      ? ['الشفع والوتر', 'التوبة ومراجعة الأمس والاستخارة لليوم', 'الاستغفار']
      : e.kind === 'prayer'
        ? [
            'الأذان',
            'القرآن حتى الإقامة · ' + mins(e.prayer === 'maghrib' ? data.maghrib : data.iqama),
            'الصلاة',
            'الأذكار',
          ]
        : ['أتممت النشاط'];
  if (e.free)
    return (
      <div className="stack">
        <p>
          {short(day)} · <bdi>{range(e)}</bdi>
        </p>
        <small>
          {e.area === 'علاقات'
            ? 'وقت مفتوح للأسرة والأصدقاء.'
            : 'يمكن للمجدول استخدام هذا الوقت للمهام المناسبة.'}
        </small>
      </div>
    );
  const id = day + ':' + e.id;
  const log = data.records[id] || {};
  const part=e.kind==='prayer' && portion(day,e.prayer,data.weeklyQuran!==false,data.readAnchor||today);
  const portionKey=part&&[day,e.prayer,part.first,part.last].join(':');
  return (
    <div className="stack ritual-details">
      <p>
        {short(day)} · <bdi>{range(e)}</bdi>
      </p>
      {e.id==='midday-rest'&&<p className="hint">هذه الفترة للراحة. يستخدمها الجدول للعمل عند الحاجة للحاق بموعد تسليم.</p>}
      {e.kind==='prayer' && <PrayerReadings prayer={e.prayer} day={day} show={show}/>}
      {e.kind==='training'&&<Training {...{day,data,patch}}/>}
      {e.kind==='muhasaba'&&data.planStart&&<QiyamGuide {...{data,day,show,patch}}/>}
      {e.kind==='muhasaba'&&!data.planStart&&<div className="prayer-links">{[32,33,26].map((chapter,i)=><button key={chapter} onClick={()=>show('reader',{tab:'hisn',chapter,day})}>{['القنوت','بعد الوتر','الاستخارة'][i]}</button>)}</div>}
      {e.id!=='midday-rest'&&steps.map((s,i) => e.kind === 'muhasaba' && i === 1 ?
        <Reflection show={show} key={day} day={day} data={data} patch={patch} /> : (
        <label className="line" key={s}>
          <input
            type="checkbox"
            checked={!!(part&&i===1 ? data.portions?.[portionKey]??log[s] : log[s])}
            onChange={(ev) =>
              part&&i===1 ? patch({portions:{...data.portions,[portionKey]:ev.target.checked},readAnchor:data.readAnchor||today}) :
                patch({ records: { ...data.records, [id]: { ...log, [s]: ev.target.checked } } })
            }
          />
          {s}
        </label>
      ))}
    </div>
  );
}

function TaskDetail({ data, task: original, day, today, plan, patch, show, close, message, focus }) {
  const t=timedTask(original,plan,day);
  const occurrence = t.repeat ? day : undefined;
  const [hour,minute]=new Intl.DateTimeFormat('en-GB',{timeZone:data.city?.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(new Date()).split(':').map(Number);
  const running=inSession(data,t);
  const timeLocked=running||(!occurrence||day===today)&&!canStart(t,today,hour*60+minute);
  const record = occurrence ? t.occurrenceProgress?.[day] : t;
  const done = record?.completedDay || t.completed ? t.minutes : record?.doneMinutes || 0;
  const remaining = t.minutes - done;
  const [value, set] = useState(Math.min(20, remaining));
  const [started, start] = useState(()=>!native&&focus && (!occurrence || day<=today) ? Date.now() : null);
  const [seconds, tick] = useState(0);
  useEffect(() => {
    if (!started) return;
    const timer = setInterval(() => tick(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [started]);
  const waiting = waitingFor(data,t,today,plan);
  const sessions = (plan.tasks[t.id]?.bookings || []).filter(
    (b) => !occurrence || b.occurrenceDay === occurrence,
  );
  function log(minutes) {
    if(JSON.stringify(data.tasks.find(a=>a.id===t.id))!==JSON.stringify(original)){
      close();message('تغيّرت المهمة. افتحها مجددًا لمراجعة التقدّم قبل الحفظ.');return;
    }
    const result = recordTaskMinutes(t, occurrence, minutes, today);
    if(t.meetPerson && minutes===t.minutes && data.contacts?.some(p=>p.id===t.meetPerson))
      patch(refreshContacts(data,recordContact(data.contacts,t.meetPerson,today),today,data.tasks.map(a=>a.id===t.id?result:a)));
    else if(t.relationship?.personId && minutes===t.minutes)
      patch(refreshContacts(data,recordContact(data.contacts,t.relationship.personId,today),today));
    else patch({ tasks: data.tasks.map((a) => (a.id === t.id ? result : a)) });
    close();
    message(
      minutes === t.minutes
        ? 'اكتملت المهمة'
        : minutes === 0
          ? 'أعيد فتح المهمة'
          : 'تم تسجيل التقدّم · بقي ' + mins(t.minutes - minutes),
    );
  }
  return (
    <div className="stack">
      <div className="row">
        <h2>{t.title}</h2>
        <Icon icon={Pencil} label="تعديل" action={() => t.relationship?.personId ? show('contacts',{initial:t.relationship.personId}) : show('edit', { kind: 'task', item: original,day })} />
      </div>
      <small>
        {areaOf(data,t)} · أولوية {num(t.importance)}
        {t.repeat ? ' · ' + short(day) : ''}
        {t.due ? ' · التسليم ' + short(t.due) : ''}
      </small>
      <div className="row">
        <b>المنجز {mins(done)}</b>
        <span>باقي {mins(remaining)}</span>
      </div>
      <progress max={t.minutes} value={done} />
      {running?<button className="soft" onClick={()=>show('focus')}>العودة لجلسة التركيز قبل تعديل التقدّم</button>:timeLocked&&t.earliest>today?<small>تبدأ في {short(t.earliest)}</small>:null}
      {t.preferredStart&&<small>وقت مفضّل · {t.preferredStart} · يمكنك البدء متى تيسر</small>}
      {t.notBeforeTime&&<small>لا يبدأ قبل {t.notBeforeTime} · {t.repeat?'في كل تكرار':t.earliest}</small>}
      {waiting && (
        <p className="risk">
          <LockKeyhole />
          بانتظار {waiting.task || waiting.stage}
        </p>
      )}
      {sessions.slice(0, 5).map((b, i) => (
        <div className="row" key={i}>
          <span>
            <CalendarClock /> {short(b.day)}
          </span>
          <bdi>{range(b)}</bdi>
        </div>
      ))}
      {!sessions.length && remaining > 0 && (
        <small>
          {t.anytime
            ? 'خلال اليوم'
            : waiting
              ? 'تُراجع المواعيد بعد إتمام المتطلّب'
              : 'لا يوجد وقت مناسب ضمن الخطة المعروضة'}
        </small>
      )}
      {remaining > 0 && !timeLocked && !waiting && (!occurrence || day <= today) && (
        <>
          {(native||data.calendarOnly)&&!t.relationship&&(!occurrence||day===today)?
            <button className="soft" onClick={()=>show('focus',{initial:t.id})}><Play/>{data.activeSession?'عرض جلسة التركيز':'التركيز على المهمة'}</button>:
          <button
            className="soft"
            onClick={() => {
              if (started) {
                set(Math.min(remaining, Math.floor(seconds / 60)));
                start(null);
              } else {
                tick(0);
                start(Date.now());
              }
            }}
          >
            {started ? (
              <>
                <Pause />
                {mins(Math.floor(seconds / 60))} · {num(seconds % 60)} ث
              </>
            ) : (
              <>
                <Play />
                بدء التركيز
              </>
            )}
          </button>}
          <div className={data.calendarOnly?'stack':'pair'}>
            {data.calendarOnly?<MinuteStrip label="دقائق إضافية" value={value} change={set} max={remaining} presets={[5,10,15,20,30]}/>:<Field label="دقائق إضافية">
              <input
                type="number"
                min="1"
                max={remaining}
                value={value || ''}
                onChange={(e) => set(+e.target.value)}
              />
            </Field>}
            <button
              disabled={value < 1 || value > remaining || !Number.isInteger(value)}
              className="soft bottom"
              onClick={() => log(done + value)}
            >
              تسجيل التقدّم
            </button>
          </div>
          <button className="primary" onClick={() => log(t.minutes)}>
            <Check />
            أتممت المهمة
          </button>
        </>
      )}
      {remaining === 0 && (
        <button className="soft" onClick={() => log(0)}>
          <RotateCcw />
          إعادة فتح المهمة
        </button>
      )}
    </div>
  );
}
function Money({ data, show, today }) {
  const [filter, set] = useState('all');
  const split=data.moneySplit||defaultSplit;
  const f=finance(data.entries,today,split);
  const b={...f,investment:f.investing};
  const rows = data.entries.filter(
    (e) =>
      filter === 'all' ||
      (filter === 'future' && (e.kind === 'payable' || e.kind === 'receivable' || e.subscription)) ||
      (filter === 'debt' && (e.mode === 'دين' || e.kind === 'receivable' || e.kind === 'payable')),
  );
  const outstanding = data.entries.reduce(
    (n, e) => n + ((e.mode === 'دين' && e.kind === 'expense') || e.kind === 'receivable' ? e.amount : 0),
    0,
  );
  const payable = data.entries.reduce((n, e) => n + (e.kind === 'payable' ? e.amount : 0), 0);
  return (
    <div className="money-grid money71">
      <div className="stack">
        <div className="funds">
          <div className="row">
            <span>صافي الحركات المسجّلة</span>
            <Wallet />
          </div>
          <h1>
            <bdi>{amount(b.cash)}</bdi> <small>ر.س</small>
          </h1>
          <div className="allocation">
            {[split.saving,split.investing,split.spending].map((n,i)=><i key={i} style={{flex:n}}/>)}
          </div>
          <div className="parts">
            {[
              ['ادخار', num(split.saving)+'٪', b.saving],
              ['استثمار', num(split.investing)+'٪', b.investment],
              ['صرف', num(split.spending)+'٪', b.spending],
            ].map(([k, p, n]) => (
              <div key={k}>
                <small>
                  {k} {p}
                </small>
                <bdi>{amount(n)}</bdi>
              </div>
            ))}
          </div>
        </div>
        <Forecast {...{data,show,today}}/>
        <button className="line" onClick={()=>show('transfer',{mode:'out',money:true})}>تصدير المال أو لصق خطة<ChevronLeft/></button><div className="pair money-totals">
          <button onClick={() => set('debt')}>
            <ArrowDownLeft /> لي <bdi>{amount(outstanding)}</bdi>
          </button>
          <button onClick={() => set('future')}>
            <ArrowUpLeft /> عليّ <bdi>{amount(payable)}</bdi>
          </button>
        </div>
        <div className="pair">
          <button className="soft" onClick={() => show('entry', { kind: 'income' })}>
            <ArrowDownLeft />
            دخل
          </button>
          <button className="soft" onClick={() => show('entry', { kind: 'expense' })}>
            <ArrowUpLeft />
            مصروف
          </button>
        </div>
        <button className="line" onClick={() => show('banks')}>
          <Landmark />
          <div>
            <b>الوارد البنكي</b>
            <small>مراجعة العمليات وإدارة الوصول</small>
          </div>
          <ChevronLeft />
        </button>
      </div>
      <div className="stack">
        <div className="row">
          <h2>الحركات</h2>
          <Seg
            options={[
              ['all', 'الكل'],
              ['debt', 'دين'],
              ['future', 'القادم'],
            ]}
            value={filter}
            change={set}
          />
        </div>
        <div className="paper">
          {rows.length === 0 ? (
            <Empty label="لا توجد حركات هنا" />
          ) : (
            rows.map((e) => (
              <button className="line" key={e.id} onClick={() => show('entry', { item: e })}>
                <i className={'tile ' + (e.kind === 'income' ? 'teal' : 'amber')}>
                  <Receipt />
                </i>
                <div>
                  <b>{e.title}</b>
                  <small>
                    {e.person && e.person + ' · '}
                    {e.mode || e.category} · {short(e.date)}
                  </small>
                  {e.subscription && <small>التجديد {short(e.renew)} · تذكير قبل يوم</small>}
                </div>
                <strong>
                  <bdi>
                    {e.kind === 'income' ? '+' : e.kind === 'expense' ? '−' : ''}
                    {amount(e.amount)}
                  </bdi>
                </strong>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
function Entry({ data, patch, close, today, item, kind, example, message }) {
  const [e, set] = useState(
    item
      ? { ...item, amount: item.amount / 100 }
      : {
          title: example ? 'متجر إلكتروني' : '',
          amount: example ? 89 : '',
          kind: kind || 'expense',
          date: today,
          category: 'أخرى',
          person: '',
          mode: '',
          renew: shiftDate(today, 30),
        },
  );
  const [manualCategory,lockCategory]=useState(!!item?.id);
  const change = (v) => {
    if(v.category)lockCategory(true);
    if(v.title&&!manualCategory){
      const past=data.entries.find(x=>merchantKey(x.title)===merchantKey(v.title));
      if(past)v.category=past.category;
    }
    set({ ...e, ...v });
  };
  const expense = e.kind === 'expense';
  return (
    <form
      className="stack"
      onSubmit={(ev) => {
        ev.preventDefault();
        const saved = {
          ...e,
          id: e.id || uid(),
          amount: Math.round(e.amount * 100),
          person: expense ? e.person : '',
          mode: expense && e.person ? e.mode : '',
          subscription: expense && e.subscription,
        };
        if(!e.id&&data.entries.some(x=>e.bankId&&x.bankId===e.bankId||x.amount===saved.amount&&x.date===e.date&&x.kind===e.kind&&merchantKey(x.title)===merchantKey(e.title))&&!confirm('توجد حركة مشابهة. تسجيل حركة أخرى؟'))return;
        if(e.bankId&&data.entries.some(x=>x.bankId===e.bankId&&x.id!==saved.id)){message('سبق تسجيل الإشعار');close();return}
        patch({ entries: [saved, ...data.entries.filter((a) => a.id !== saved.id)] });
        close();
        message('حُفظت الحركة');
      }}
    >
      {example && <small>مثال تجريبي لإشعار شراء</small>}
      <Seg
        options={[
          ['expense', 'مصروف'],
          ['income', 'دخل'],
          ['receivable', 'لي لاحقًا'],
          ['payable', 'عليّ لاحقًا'],
        ]}
        value={e.kind}
        change={(kind) => change({ kind })}
      />
      <Field label="المبلغ بالريال">
        <input
          required
          type="number"
          min=".01"
          step=".01"
          value={e.amount}
          onChange={(ev) => change({ amount: ev.target.value })}
        />
      </Field>
      <Field label="البيان">
        <input required value={e.title} onChange={(ev) => change({ title: ev.target.value })} />
      </Field>
      <div className={data.calendarOnly?"stack":"pair"}>
        <Field label="الفئة">
          <Select
            value={e.category}
            options={[...new Set(['تسوّق', 'طعام', 'تنقّل', 'راتب', 'تعليم', 'أخرى',...data.entries.map(x=>x.category).filter(Boolean)])]}
            change={(category) => change({ category })}
          />
        </Field>
        <Field label="التاريخ">
          <input type="date" required value={e.date} onChange={(ev) => change({ date: ev.target.value })} />
        </Field>
      </div>
      {expense && (
        <>
          <Seg
            options={[
              [false, 'شراء'],
              [true, 'اشتراك'],
            ]}
            value={!!e.subscription}
            change={(subscription) => change({ subscription })}
          />
          {e.subscription && (
            <Field label="موعد التجديد">
              <input
                type="date"
                required
                min={e.date}
                value={e.renew}
                onChange={(ev) => change({ renew: ev.target.value })}
              />
            </Field>
          )}
          <Field label="لمن؟">
            <Select
              value={e.person}
              options={[
                ['', 'لي'],
                ...[...new Set([...data.people, ...(e.person ? [e.person] : [])])].map((p) => [p, p]),
              ]}
              change={(person) => change({ person, mode: person ? 'هدية' : '' })}
            />
          </Field>
          {e.person && (
            <Seg
              value={e.mode}
              options={['هدية', 'دين', 'مستحقات'].map((x) => [x, x])}
              change={(mode) => change({ mode })}
            />
          )}
        </>
      )}
      <button className="primary">حفظ الحركة</button>
      {item && (
        <button
          type="button"
          className="quiet danger"
          onClick={() => {
            if (confirm('حذف الحركة؟')) {
              patch({ entries: data.entries.filter((a) => a.id !== item.id) });
              close();
            }
          }}
        >
          حذف الحركة
        </button>
      )}
    </form>
  );
}
function Banks({ data, patch, show, today }) {
  const [person, set] = useState('');
  return (
    <div className="stack">
      <Inbox {...{data,patch,show,today}}/>
      <h3>الأشخاص</h3>
      <form
        className="row"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (person.trim() && !data.people.includes(person.trim()))
            patch({ people: [...data.people, person.trim()] });
          set('');
        }}
      >
        <input
          aria-label="اسم شخص"
          placeholder="اسم شخص"
          value={person}
          onChange={(e) => set(e.target.value)}
        />
        <button className="soft">أضف</button>
      </form>
      {data.people.map((name) => (
        <div className="row" key={name}>
          <b>{name}</b>
          <Icon
            icon={X}
            label={'حذف ' + name}
            action={() => patch({ people: data.people.filter((p) => p !== name) })}
          />
        </div>
      ))}
    </div>
  );
}
const tourPages = [
  [BookOpen,'وِردك مع كل صلاة','افتح أي صلاة واقرأ وردها وذكرها. المس كلمة في المصحف ثم اختر تسجيل خطأ. تجدها لاحقًا في أخطائي.','افتح المصحف','reader'],
  [ChartNoAxesColumn,'أين ذهب وقتك؟','راجع وقت العمل صباحًا ووقت التعلّم بعد العصر. الأخضر للمنجز والبنفسجي للمحجوز. زر التخفيف يغيّر الوضع حتى تطفئه.','مراقبة الأسبوع','budget'],
  [Play,'ركّز على ما اخترته','اختر مهمة أو أكثر. يتيح بومودورو استراحة خمس دقائق بعد كل ٢٥ دقيقة. تستطيع تمديد كل مؤقّت وحده. حجب التطبيقات يتطلب أندرويد.','اختيار المهام','focus'],
  [Users,'من تودّ أن تتواصل معه؟','اختر الشخص ووتيرة التواصل. يمكنك حجز الوقت تلقائيًا بعد المغرب أو الاكتفاء بالتذكير. سجّل التواصل بعلامة الصح.','افتح العلاقات','contacts'],
  [CalendarDays,'ابدأ من يومك','اضبط موقعك لتظهر الصلوات والقيام. يوزّع تاسكي المهام في الوقت المتاح، وتبقى أوقات الصلاة محمية.','الموقع والإقامة','location'],
  [CalendarClock,'اقرأ أسبوعك بنظرة','الصف العلوي للعمل والسفلي للعلاقات. كلما امتلأت النقاط زاد الانشغال. اختر يومًا لمعرفة الوقت والنسبة.','عرض الأسبوع','week'],
  [Moon,'راجع يومك في القيام','اكتب ما تريد تصحيحه ونيّة اليوم. يوم الجمعة تجد أيضًا نوايا الأسبوع ومساحة لاختيار تغيير واحد.','فتح القيام','night'],
  [Plus,'ابدأ بالاسم','اكتب اسم المهمة واحفظها. المدة المبدئية نصف ساعة. يمكنك ربطها بهدف أو تحديد موعد وتكرار من التفاصيل.','إضافة مهمة','task'],
  [GitFork,'من الهدف إلى خطوة','اختر هدفًا لترى مراحله. افتح المرحلة لإضافة مهمة مرتبطة بها، أو افتح الخطوة التالية لبدء التركيز وتسجيل ما أنجزته.','عرض الشجرة','tree'],
  [Target,'اجمع مشاريعك','اختر الفئة لتظهر أهدافها معًا. اضغط هدفًا لتصل إلى شجرته، واستخدم زر الإضافة لإنشاء هدف.','عرض الأهداف','goals'],
  [ChartNoAxesColumn,'اختر ما يستحق وقتك','الرقم الأعلى يعني أولوية أعلى. اختر فئة للتركيز عليها. عند تسجيل جزء من المهمة يعيد الجدول توزيع المتبقي.','عرض الأولوية','priority'],
  [HeartPulse,'اضبط هدفك الغذائي','أدخل بيانات جسمك واختر التضخيم أو التثبيت أو التنشيف. تتغيّر التقديرات مباشرة. اضغط التغذية في التقويم لتسجيل مجموع ما تناولته.','إعدادات التغذية','health'],
  [Wallet,'رتّب مالك','سجّل دخلك ومصروفاتك والتزاماتك. يقترح تاسكي توزيع الرصيد بين الصرف والادخار والاستثمار. الوارد البنكي هنا محاكاة.','فتح المال','money'],
  [Bell,'اختر تنبيهاتك','جرّب منبّه الكلمات واضبط التذكيرات. في أندرويد، فعّل صلاحيات الإشعار والمنبّه من الجرس.','التنبيهات','alerts'],
  [Link2,'أنت تختار مساعدك','تعمل الجدولة محليًا دون وكيل. اقترن بالحاسوب لمزامنة المهام والأهداف عبر شبكتك الخاصة، ثم استخدم وكيلك المتصل به.','استكشاف الربط','mcp'],
];
function Tour({go,close}) {
  const [index,jump] = useState(0);
  const start = useRef(null);
  const [Glyph,title,body,action,destination]=tourPages[index];
  const last = index === tourPages.length-1;
  return <section className="walk" onTouchStart={e=>start.current=e.touches[0].clientX}
    onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>65)jump(Math.max(0,Math.min(tourPages.length-1,index+Math.sign(dx))))}}>
    <progress value={index+1} max={tourPages.length}/>
    <div aria-live="polite" key={index}>
      <span><Glyph size={30}/></span>
      <small>{num(index+1)} من {num(tourPages.length)}</small>
      <h2>{title}</h2><p>{body}</p>
      <button className="quiet" onClick={()=>go(destination)}>{action}<ArrowUpLeft/></button>
    </div>
    <div className="pair">
      <button className="quiet" onClick={()=>index ? jump(index-1) : close()}>{index ? 'السابق':'تخطّي'}</button>
      <button className="primary" onClick={()=>last ? close() : jump(index+1)}>{last?'إنهاء الجولة':'التالي'}<ArrowLeft/></button>
    </div>
  </section>
}
function App() {
  const [data, store] = useState(() => {
    if(native)return loadPhone();
    try {
      return JSON.parse(localStorage.getItem(key)) || seed();
    } catch {
      return seed();
    }
  });
  const [time, setTime] = useState(() => new Date());
  const link=useLink(data,store);
  useBlock(data.demo&&native?null:data.activeSession,data.blocked);
  const today = localDay({ location: data.city }, time);
  const [date, setDate] = useState(today),
    [view, setView] = useState('day');
  const [mode, setMode] = useState('calendar'),
    [money, setMoney] = useState(false);
  const [taskProject,chooseProject]=useState(''),[taskGoal,chooseGoal]=useState('');
  const [goalFilter,filterGoals]=useState(''), [areaFilter,filterTasks]=useState('');
  useEffect(()=>{
    const names=projectNames(data);
    if(goalFilter&&!projectNames({goals:data.goals,tasks:[]}).includes(goalFilter))filterGoals('');
    if(taskProject&&!names.includes(taskProject))chooseProject('');
    if(taskGoal&&!data.goals.some(g=>g.id===taskGoal))chooseGoal('');
  },[data.goals,data.tasks]);
  const [sheet, setSheet] = useState(null),
    [toast, setToast] = useState(''),
    [volatile, warn] = useState(false);
  const close = () => setSheet(null);
  const show = (type, args = {}) => {
    setToast('');
    setSheet({ type, ...args });
  };
  const patch = (fields) => store((old) => ({ ...old, ...fields }));
  const goal = data.goals.find((g) => g.id === data.selectedGoal) || data.goals[0];
  const start = view === 'month' ? weekStartFor(date.slice(0, 7) + '-01') : weekStartFor(date);
  const plan = useMemo(
    () => makePlan({ ...data, tasks: data.tasks.filter((t) => !t.anytime) }, start, time),
    [data.tasks, data.goals, data.city, data.iqama, data.maghrib, data.restDays,data.light,data.budgets, start, time],
  );
  const openTask = (task, day, focus=false) =>
    show('detail', {
      focus,
      task,
      day: task.repeat ? day || plan.tasks[task.id]?.bookings[0]?.occurrenceDay || today : today,
    });
  const switchGoal = (id) => {
    patch({ selectedGoal: id });
    setMode('tree');
  };
  const [locating, locateBusy] = useState(false);
  const [permission,access]=useState(()=>native?.notificationPermissionStatus?.());
  const [alarmAccess,alarms]=useState(()=>native?.alarmPermissionStatus?.());
  useEffect(()=>{
    if(!native)return;
    const resume=()=>{
      access(native.notificationPermissionStatus());alarms(native.alarmPermissionStatus());setTime(new Date())
    };
    const position=ev=>{
      locateBusy(false);
      const city=phoneLocation(ev.detail,data.city);
      if(city){patch({city});setToast('تحدّثت المواقيت')}
      else setToast('تعذّر تحديد الموقع. اختر المدينة يدويًا.')
    };
    const widgets=()=>syncWidgets(store);
    window.addEventListener('baytna-device-location',position);
    window.addEventListener('baytna-resume',resume);
    window.addEventListener('baytna-notification-permission',resume);
    window.addEventListener('baytna-widget-sync',widgets);
    return ()=>{
      window.removeEventListener('baytna-device-location',position);
      window.removeEventListener('baytna-resume',resume);
      window.removeEventListener('baytna-notification-permission',resume);
      window.removeEventListener('baytna-widget-sync',widgets);
    };
  },[data.city]);
  function locate() {
    if(native){locateBusy(true);native.requestDeviceLocation(true);return}
    if (!navigator.geolocation) {
      setToast('اختر المدينة من القائمة');
      return;
    }
    locateBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        patch({
          city: {
            ...data.city,
            key: 'gps',
            title: 'موقعي',
            latitude: coords.latitude,
            longitude: coords.longitude,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        });
        locateBusy(false);
        setToast('تحدّثت المواقيت');
      },
      () => {
        locateBusy(false);
        setToast('تعذّر تحديد الموقع. اختر المدينة يدويًا.');
      },
      { timeout: 10000 },
    );
  }
  useEffect(() => {
    try {
      if(native)savePhone(data);else localStorage.setItem(key, JSON.stringify(data));
      warn(false);
    } catch {
      warn(true);
    }
    document.documentElement.dataset.theme = data.theme;
  }, [data]);
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 3300);
    return () => clearTimeout(id);
  }, [toast]);
  const zone = data.city.timeZone;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(time)
    .split(':')
    .map(Number);
  const now = parts[0] * 60 + parts[1];
  const alerts = useMemo(
    () => [
      ...plan.days.filter(d=>d.date===today||d.date===shiftDate(today,1)).flatMap(d=>d.bookings
        .filter(b=>b.automaticReserve&&b.blockId==='midday-rest')
        .map(b=>short(d.date)+' · حُجز من راحة الظهر '+mins(b.end-b.start)+' لإنجاز «'+b.taskTitle+'»')),
      ...data.tasks
        .filter((t) => !t.completed && t.due && t.due <= shiftDate(today, 1))
        .map((t) => 'اقترب تسليم ' + t.title),
      ...data.goals
        .filter(
          (g) =>
            g.due &&
            g.due <= shiftDate(today, 1) &&
            goalTree(data, g.id, { today, plan }).progress.percent < 100,
        )
        .map((g) => 'راجع هدف ' + g.title),
      ...data.entries
        .filter((e) => e.subscription && e.renew >= today && e.renew <= shiftDate(today, 1))
        .map((e) => 'تجديد ' + e.title + ' · ' + short(e.renew)),
    ],
    [data, today, plan],
  );
  useEffect(()=>{
    if(!native||!data.onboarded||data.demo)return;
    const timer=setTimeout(()=>{
      try{if(schedulePhone(data,time)===false&&data.reminders)setToast('تعذّر حفظ التنبيهات. راجع الصلاحيات.')}
      catch{setToast('تعذّرت جدولة التنبيهات')}
    },320);
    return ()=>clearTimeout(timer);
  },[data,time,permission,alarmAccess]);
  useEffect(()=>{
    if(!native||!data.onboarded)return;
    const route=()=>{
      if(!location.hash)return;
      const [dest,args]=location.hash.slice(1).split('?'),query=new URLSearchParams(args);
      history.replaceState(null,'',location.pathname);
      const taskId=query.get('task')?.split('~')[0];
      const task=data.tasks.find(t=>String(t.id)===taskId);
      const day=query.get('day')||today;
      setMoney(dest==='finance');setMode('calendar');setDate(day);
      if(task)openTask(task,query.get('task')?.split('~')[1]||day);
      else if(dest==='worship'||dest==='muhasaba'){
        const prayer=query.get('prayer');
        const event=dayItems(data,makePlan(data,day,time),day).find(e=>prayer&&prayer!=='qiyam'?e.prayer===prayer:e.kind==='muhasaba');
        if(event)show('period',{event,day})
      }else if(dest==='quran')show('reader',{day});
    };
    route();window.addEventListener('hashchange',route);
    return ()=>window.removeEventListener('hashchange',route);
  },[data,today]);
  const sent = useRef(new Set());
  useEffect(() => {
    if (
      native || !data.onboarded ||
      !data.reminders ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    )
      return;
    const items = dayItems(data, plan, today);
    for (const label of [...alerts, ...items.filter((e) => e.start === now).map((e) => e.title)]) {
      const id = today + label;
      if (!sent.current.has(id)) {
        sent.current.add(id);
        try {
          new Notification('Tasky', { body: label, tag: id });
        } catch {}
      }
    }
  }, [today, now, alerts, plan, data]);
  const shared = { data, patch, close, show, today, plan, message: setToast, openTask };
  const title = {
    week:'محاسبة الأسبوع',focus:'التركيز',reader:'القرآن والأذكار',
    contacts:'العلاقات',
    edit: sheet?.item?.id ? 'تعديل' : 'إضافة',
    detail: 'تفاصيل المهمة',
    daily: 'تغذية اليوم',
    period: sheet?.event?.title,
    entry: 'حركة مالية',
    settings: 'الإعدادات',
    banks: 'البنوك والأشخاص',
    location: 'الموقع ومواقيت الصلاة',
    alarm: 'منبّه الكلمات',
    health: 'إعدادات التغذية',
    mcp: 'ربط مساعد خارجي',
    about: 'جولة في تاسكي',
    demo: 'بيانات التجربة',
    alerts: 'التنبيهات',
  };
  function newRecord() {
    if (money) show('entry');
    else if(mode==='goals')show('edit',{kind:'goal',allowKinds:true,item:{project:goalFilter}});
    else if(mode==='priority')show('edit',{kind:'task',item:{...(areaFilter?{area:areaFilter}:{}),project:taskProject,goalId:taskGoal}});
    else
      show('edit', {
        kind: 'task',
        item:
          mode === 'tree' && goal
            ? {
                goalId: goal.id,
                milestoneId:
                  goalTree(data, goal.id, { today, plan }).stages.find((s) => s.open && !s.complete)?.id ||
                  '',
              }
            : {},
      });
  }
  function fresh() {
    filterGoals('');filterTasks('');
    patch({
      onboarded: true,
      demo: false,
      tasks: [],
      goals: [],
      people: [],
      tags:[],books:[],book:'',activeSession:null,contacts:[],quranMistakes:{},portions:{},dhikr:{},bookmark:null,readAnchor:today,training:{},
      entries: [],
      records: {},
      selectedGoal: '',
    });
    setMode('calendar');
    setMoney(false);
    setDate(today);
    close();
  }
  useEffect(()=>{
    const direction=e=>{
      const b=e.target.closest?.('.seg button,.filter-strip button,.dock button');
      const old=b?.parentNode.querySelector('[aria-pressed=true]');
      if(old)document.documentElement.style.setProperty('--motion',b.offsetLeft<old.offsetLeft?'-18px':'18px');
    };
    document.addEventListener('click',direction,true);return()=>document.removeEventListener('click',direction,true);
  },[]);
  return (
    <>
      {!data.onboarded ? (
        <Onboarding
          {...shared}
          finish={fresh}
          trial={() => patch({ onboarded: true })}
          alarm={() => show('alarm')}
          locate={locate}
        />
      ) : (
        <>
          <header className="top">
            <div className="wrap topbar">
              <Brand />
              <div className="row compact">
                <Icon icon={Users} label="العلاقات" action={()=>show('contacts')}/>
                <Icon icon={BookOpen} label="القرآن والأذكار" action={()=>{
                  const ps=dayItems(data,makePlan(data,today,time),today).filter(e=>e.kind==='prayer');
                  show('reader',{prayer:ps.find(e=>now<e.end)?.prayer||'isha',day:today,library:true});
                }}/>
                <div className="alert">
                  <Icon icon={Bell} label="التنبيهات" action={() => show('alerts')} />
                  {alerts.length > 0 && <i />}
                </div>
                <Icon icon={Settings2} label="الإعدادات" action={() => show('settings')} />
              </div>
            </div>
            {!money && (
              <div className="wrap mode">
                <Seg value={mode} change={setMode} options={modes} />
              </div>
            )}
          </header>
          <main className="wrap content">
            {!money&&<div className="life-actions">
              <button onClick={()=>show('focus')} className={data.activeSession?'on':''}><Play/>{data.activeSession?'جلسة جارية':'تركيز'}</button>
              <button aria-pressed={!!data.light} onClick={()=>patch({light:!data.light})}><SlidersHorizontal/>{data.light?'مخفّف':'تخفيف'}</button>
              <button onClick={()=>{setDate(today);show('week',{day:today})}}><ChartNoAxesColumn/>المحاسبة</button>
            </div>}
            <div key={money?'money':mode} className="screen-swap">
            {money ? (
              <Money {...shared} />
            ) : mode === 'tree' ? (
              <Tree {...shared} goal={goal} />
            ) : mode === 'goals' ? (
              <Goals {...shared} switchGoal={switchGoal} filter={goalFilter} set={filterGoals}/>
            ) : mode === 'priority' ? (
              <Priority {...shared} area={areaFilter} set={filterTasks} {...{taskProject,chooseProject,taskGoal,chooseGoal}}/>
            ) : (
              <Calendar {...shared} now={now} date={date} setDate={setDate} view={view} setView={setView} />
            )}
          </div></main>
          <div className="floating-tools">
          <nav className="dock" aria-label="التنقل" data-money={money}>
            <button aria-pressed={!money} onClick={() => setMoney(false)}>
              <CalendarDays />
              الأجندة
            </button>
            <button aria-pressed={money} onClick={() => setMoney(true)}>
              <Wallet />
              المال
            </button>
          </nav>
          <Icon icon={Plus} label="إضافة" action={newRecord} extra="create" />
          </div>
        </>
      )}
      {sheet && (
        <Sheet key={sheet.type} title={title[sheet.type]} close={close}>
          {sheet.type==='week'&&<Week {...shared} day={sheet.day}/>}
          {sheet.type==='focus'&&<Focus {...shared} initial={sheet.initial}/>}
          {sheet.type==='reader'  && <Reader {...shared} entry={sheet}/>}
          {sheet.type==='contacts' && <People {...shared} initial={sheet.initial}/>}
          {sheet.type === 'edit' && <Editor {...shared} entry={sheet} />}
          {sheet.type === 'detail' && <TaskDetail {...shared} task={sheet.task} day={sheet.day} focus={sheet.focus} />}
          {sheet.type === 'period' && <Period {...shared} event={sheet.event} day={sheet.day} />}
          {sheet.type === 'daily' && <Daily {...shared} day={sheet.day} />}
          {sheet.type === 'entry' && (
            <Entry {...shared} item={sheet.item} kind={sheet.kind} example={sheet.example} />
          )}
          {sheet.type === 'banks' && <Banks {...shared} />}
          {sheet.type === 'location' && (
            <div className="stack">
              <button className="soft" disabled={locating} onClick={locate}>
                <MapPin />
                تحديد موقعي
              </button>
              <Location {...shared} />
            </div>
          )}
          {sheet.type === 'health' && <HealthSettings {...shared} />}
          {sheet.type === 'alarm' && <Alarm close={close} />}
          {sheet.type === 'about' && <Tour close={close} go={dest=>{
            if(dest==='budget'){setDate(today);return show('week',{day:today})}
            if(dest==='task')return show('edit',{kind:'task'});
            if(['location','health','alerts','mcp','reader','contacts','focus'].includes(dest))return show(dest);
            close();
            setMoney(dest==='money');
            if(dest==='week'||dest==='night'){
              setMode('calendar');setView(dest==='week'?'week':'day');
              if(dest==='night'){
                const event=dayItems(data,plan,date).find(e=>e.kind==='muhasaba');
                if(event)show('period',{event,day:date});
              }
            }else if(dest!=='money')setMode(dest);
            window.scrollTo(0,0);
          }}/>}
          {sheet.type === 'demo' && (
            <div className="stack">
              <p>
                تاسكي ٥٫٠ · بيانات التجربة مؤقتة ومستقلة عن
                حسابك.
              </p>
              {data.demo && (
                <button
                  className="soft"
                  onClick={() => {
                    if (confirm('إزالة بيانات التجربة والتغييرات التي أجريتها داخلها وبدء أجندة فارغة؟'))
                      fresh();
                  }}
                >
                  ابدأ بأجندة فارغة
                </button>
              )}
            </div>
          )}
          {sheet.type === 'alerts' && (
            <div className="stack">
              {native&&<>
                <small>{data.demo?'التنبيهات الفعلية متوقفة في بيانات التجربة':permission==='granted'&&data.reminders?'إشعارات الهاتف مفعّلة':'إشعارات الهاتف متوقفة'}</small>
                <label className="row">أذان المدينة للصلوات<input type="checkbox" checked={!!data.adhan} onChange={e=>{
                  const enabled=e.target.checked;
                  patch({adhan:enabled,...(enabled?{reminders:true}:{})});
                  if(enabled&&permission!=='granted')native.requestNotificationPermission();
                  else if(enabled&&alarmAccess!=='granted')native.requestAlarmPermission();
                }}/></label>
                {data.adhan&&alarmAccess!=='granted'&&<button className="soft" onClick={()=>native.requestAlarmPermission()}>استكمال إذن المنبّه</button>}
                <button className="soft" onClick={()=>setToast(native.previewReminder()?'أُرسل إشعار الاختبار':'راجع إذن الإشعارات')}>تجربة إشعار الهاتف</button>
              </>}
              {alerts.map((a, i) => (
                <p key={i} className="risk">
                  <Bell />
                  {a}
                </p>
              ))}
              {!alerts.length && <p>لا توجد استحقاقات قريبة.</p>}
              <button className="soft" onClick={() => show('alarm')}>
                جرّب منبّه الكلمات
              </button>
              <button
                className="quiet"
                onClick={async () => {
                  if(native){
                    if(data.reminders&&permission==='granted')return patch({reminders:false});
                    patch({reminders:true});if(permission!=='granted')native.requestNotificationPermission();
                    return;
                  }
                  if (data.reminders) return patch({ reminders: false });
                  try {
                    const ok = (await Notification.requestPermission()) === 'granted';
                    patch({ reminders: ok });
                    if (!ok) setToast('إذن الإشعارات غير متاح');
                  } catch {
                    setToast('الإشعارات غير متاحة في هذه البيئة');
                  }
                }}
              >
                {data.reminders && (!native||permission==='granted') ? 'إيقاف الإشعارات' : 'تفعيل الإشعارات'}
              </button>
            </div>
          )}
          {sheet.type==='mcp'&&<Connect data={data} link={link}/>}
          {sheet.type === 'settings' && (
            <div className="stack settings5">
              <label className="row"><b>تخفيف المهام والتمرين</b><input type="checkbox" checked={!!data.light} onChange={e=>patch({light:e.target.checked})}/></label>
              <small>يستمر حتى تطفئه. تتوزّع المهام المرنة بحدّ يومي أقل مع حفظ المتبقي.</small>
              {data.demo&&<button className="line" onClick={()=>show('demo')}><Layers/>بيانات التجربة<ChevronLeft/></button>}
              {native&&!data.demo&&<button className="line" onClick={()=>location.assign('./classic.html')}><Layers/>أدوات الإصدار السابق<ChevronLeft/></button>}
              {[
                [MapPin, 'الموقع والإقامة', 'location'],
                [HeartPulse, 'الصحة والوجبات', 'health'],
                [Bell, 'التنبيهات والمنبّه', 'alerts'],
                [Landmark, 'البنوك والأشخاص', 'banks'],
                [Link2, link.status.state==='idle'&&link.status.lastSyncAt?'MCP · الأجندة متزامنة':'ربط مساعد MCP', 'mcp'],
                [Route, 'عن تاسكي · جولة تفاعلية', 'about'],
              ].map(([I, t, k]) => (
                <button key={t} className="line" onClick={() => show(k)}>
                  <I />
                  {t}
                  <ChevronLeft />
                </button>
              ))}
              <button
                className="soft"
                onClick={() => patch({ theme: data.theme === 'dark' ? 'light' : 'dark' })}
              >
                {data.theme === 'dark' ? <Sun /> : <Moon />}تبديل المظهر
              </button>
            </div>
          )}
          {toast && (
            <div role="status" className="notice">
              {toast}
            </div>
          )}
        </Sheet>
      )}
      {toast && !sheet && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {volatile && <div className="toast">التغييرات مؤقتة لأن التخزين غير متاح.</div>}
    </>
  );
}
export {Sheet,Icon,Seg,Field,Select,Location,HealthSettings,Daily,Period,Money,Entry,Banks,TaskDetail,Alarm};
if(typeof TASKY_CALENDAR_ONLY==='undefined'||!TASKY_CALENDAR_ONLY)createRoot(document.getElementById('root')).render(<App />);
