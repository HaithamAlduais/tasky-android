import { useEffect, useState } from 'react';
import { ArrowRightLeft, Check, CircleStop, Dumbbell, EyeOff, Flame, ListChecks, Pencil, Timer, TrendingUp, Undo2, X } from 'lucide-react';
import { ActionMenu, IconButton } from './components.jsx';
import {
  closeTrainingShort, latestTrainingSet, recordTrainingSet, routineDateLabel, routineNumber, undoTrainingSet, workoutSession,
} from './routines.mjs';
import { equipmentNames, loadModeNames, movementNames, quickSetActual, venueDefaults, warmupPlan, weightFor, weightKg } from './workout-adaptive.mjs';

const num = routineNumber;
const makeId = () => globalThis.crypto?.randomUUID?.() ?? 'set-' + Date.now() + '-' + Math.random().toString(36).slice(2);
const read = value => value == null || value === '' ? undefined : Number(value);
const kgUnits = { kg: 'كجم', lb: 'رطل' };
const closureNames = {
  minimum: 'بلغت الحد الأدنى', time: 'الوقت المتاح', equipment: 'توفر الأجهزة', discomfort: 'انزعاج سجّلته', choice: 'إنهاء مبكر',
};

function WorkoutAction({ children, icon: Icon, primary = false, ...props }) {
  return <button type="button" className={`routine-button routine-button-icon ${primary ? 'routine-primary' : 'routine-secondary'}`} {...props}>
    <Icon size={17} aria-hidden="true" /><span>{children}</span>
  </button>;
}

function SetField({ title, onChange, ...props }) {
  return <label className="routine-field"><span>{title}</span>
    <input {...props} onChange={event => onChange(event.target.value)} /></label>;
}

function exerciseDose(reps, kg, unit) {
  return [reps != null && num(reps) + ' تكرار', kg != null && num(weightFor(kg, unit)) + ' ' + kgUnits[unit]].filter(Boolean).join(' · ');
}

function SetDetails({ row, venue, kind, close, save, latest }) {
  const initial = kind === 'work' ? quickSetActual(row) : { reps: 5, kg: undefined };
  const [form, setForm] = useState({ ...initial, kg: initial.kg == null ? '' : weightFor(initial.kg, venue.unit) });
  const [started, setStarted] = useState(null);
  const patch = (key, value) => setForm(fields => ({ ...fields, [key]: value }));
  const number = (key, title, options = {}) =>
    <SetField key={key} title={title} type="number" value={form[key] ?? ''} onChange={value => patch(key, value)} {...options} />;
  function submit(event) {
    event.preventDefault();
    const now = Date.now();
    const work = started == null ? 0 : Math.round((now - started) / 1000);
    const before = started == null || !latest ? 0 : Math.round((started - latest.at) / 1000);
    const same = latest?.exerciseId === row.id;
    save({
      reps: read(form.reps), kg: form.kg === '' || row.loadMode === 'bodyweight' ? undefined : weightKg(Number(form.kg), venue.unit),
      rir: read(form.rir), leftReps: read(form.leftReps), rightReps: read(form.rightReps), discomfort: form.discomfort,
      ...(work >= 5 && work <= 300 && { workSeconds: work }),
      ...(same && before >= 15 && before <= 600 && { restSeconds: before }),
      ...(!same && before >= 10 && before <= 900 && { transitionSeconds: before }),
    });
  }
  const warmup = kind === 'warmup' && warmupPlan(row, venue, row.recommendation.kg ?? row.kg);
  const suggested = row.recommendation;
  return <form className="routine-form routine-card workout-form" onSubmit={submit}>
    <div className="routine-help-title"><h3>{kind === 'warmup' ? 'مجموعة إحماء' : 'التسجيل الفعلي'} · {row.name}</h3>
      </div>
    <div className="routine-grid">
      {number('reps', 'التكرارات الفعلية', { min: 1, max: 300 })}
      {row.loadMode !== 'bodyweight' && number('kg', loadModeNames[row.loadMode] + ' (' + kgUnits[venue.unit] + ')',
        { min: 0, max: venue.unit === 'lb' ? 3306 : 1500, step: '0.01' })}
      {kind === 'work' && number('rir', 'تكرارات كانت لا تزال ممكنة · اختياري', { min: 0, max: 9 })}
      {row.unilateral && number('rightReps', 'تكرار اليمين', { min: 1, max: 300 })}
      {row.unilateral && number('leftReps', 'تكرار اليسار', { min: 1, max: 300 })}
    </div>
    {kind === 'work' && <label className="routine-check"><input type="checkbox" checked={Boolean(form.discomfort)}
      onChange={event => patch('discomfort', event.target.checked)} />شعرت بانزعاج في هذه المجموعة</label>}
    {warmup?.length > 0 && <div className="routine-actions" aria-label="أوزان الإحماء المقترحة">
      {warmup.map(({ load, perSide }) => <WorkoutAction key={load} icon={Dumbbell}
        onClick={() => patch('kg', load)}>{num(load)} {kgUnits[venue.unit]}{perSide != null && ` · ${num(perSide)} لكل جهة`}</WorkoutAction>)}
    </div>}
    {kind === 'work' && (suggested.reps !== initial.reps || suggested.kg !== initial.kg) &&
      <WorkoutAction icon={TrendingUp} onClick={() => setForm(fields => ({
        ...fields, reps: suggested.reps, kg: suggested.kg == null ? '' : weightFor(suggested.kg, venue.unit),
      }))}>استخدم الاقتراح · {exerciseDose(suggested.reps, suggested.kg, venue.unit)}</WorkoutAction>}
    <div className="routine-actions">
      <WorkoutAction icon={Timer} disabled={started != null} onClick={() => setStarted(Date.now())}>
        {started == null ? 'قِس وقت المجموعة' : 'قياس المجموعة جارٍ'}
      </WorkoutAction>
      <WorkoutAction icon={Check} type="submit" primary>حفظ المجموعة</WorkoutAction>
      <WorkoutAction icon={X} onClick={close}>إلغاء</WorkoutAction>
    </div>
  </form>;
}

function SubstitutionForm({ venue, close, save }) {
  const [name, setName] = useState('');
  const [equipment, setEquipment] = useState('bodyweight');
  const [loadMode, setLoadMode] = useState('bodyweight');
  return <form className="routine-form routine-card workout-form" onSubmit={event => {
    event.preventDefault();
    if (name.trim()) save({ name, equipment, loadMode });
  }}>
    <SetField title="اسم البديل لهذه الحصة" required maxLength={90} value={name} onChange={setName} />
    <label className="routine-field"><span>جهاز البديل</span><select value={equipment} onChange={event => setEquipment(event.target.value)}>
      {['any', ...venue.equipment].map(key => <option key={key} value={key}>{equipmentNames[key]}</option>)}
    </select></label>
    <label className="routine-field"><span>طريقة الحمل</span><select value={loadMode} onChange={event => setLoadMode(event.target.value)}>
      {Object.entries(loadModeNames).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select></label>
    <div className="routine-actions"><WorkoutAction icon={ArrowRightLeft} type="submit" primary>استخدم البديل الآن</WorkoutAction>
      <WorkoutAction icon={X} onClick={close}>إلغاء</WorkoutAction></div>
  </form>;
}

function RestCountdown({ after, hide, now }) {
  const remaining = Math.max(0, Math.ceil((after - now) / 1000));
  if (!remaining) return null;
  return <div className="routine-highlight workout-rest">
    <span>راحة المجموعة · <bdi role="timer">{num(Math.floor(remaining / 60))}:{num(remaining % 60).padStart(2, '٠')}</bdi></span>
    <WorkoutAction icon={EyeOff} onClick={hide}>إخفاء العدّاد</WorkoutAction>
  </div>;
}

export default function WorkoutSession({ state, today, plan, commit, now }) {
  const [venueChoice, setVenueChoice] = useState('gym');
  const [short, setShort] = useState(false);
  const [substitutions, setSubstitutions] = useState({});
  const [form, setForm] = useState(null);
  const [section, setSection] = useState(null);
  const [hiddenRest, setHiddenRest] = useState(null);
  const [finishReason, setFinishReason] = useState('time');
  const [instant, setInstant] = useState(() => new Date(now).getTime());
  const snapshot = state.logs?.find(log => log.day === today);
  const lastSaved = latestTrainingSet(snapshot);
  const expires = lastSaved?.kind === 'work' ? lastSaved.at + lastSaved.restAfter * 1000 : 0;
  const liveRest = hiddenRest !== lastSaved?.id && state.settings.autoRest !== false && expires > instant;
  useEffect(() => {
    const timer = setInterval(() => setInstant(Date.now()), liveRest ? 1_000 : 15_000);
    return () => clearInterval(timer);
  }, [liveRest]);
  const current = Math.max(instant, new Date(now).getTime());
  const details = workoutSession(state, { day: today, plan, now: current, venueId: venueChoice, substitutions, short });
  if (!details) return null;
  const { session, venue, rows, allocation, capacity, latestSet, restUntil } = details;
  const settled = session.complete || session.closed || session.skipped;
  const performed = rows.reduce((total, row) => total + (row.performed ?? 0), 0);
  const next = !settled && allocation.next;
  const allMinimum = rows.every(row => (row.performed ?? 0) >= (row.minimumSets ?? row.sets));
  const hasRecorded = rows.some(row => row.performed || row.actualSets?.length);
  const selected = form && rows.find(row => row.id === form.exerciseId);
  const shown = next ?? rows.find(row => row.available !== false);
  const clock = (timestamp, withDate = false) => new Intl.DateTimeFormat('ar-SA', {
    hour: 'numeric', minute: '2-digit', ...(withDate && { month: 'short', day: 'numeric' }),
    timeZone: plan?.days?.find(day => day.date === today)?.timeZone ?? 'Asia/Riyadh',
  }).format(timestamp);
  const set = (row, kind, actual) => {
    const entry = { today, plan, now: Date.now(), expectedRevision: state.revision ?? 0, exerciseId: row.id, venueId: venue.id, substitutions,
      id: makeId(), kind, ...actual };
    commit(currentState => recordTrainingSet(currentState, entry), () => { setForm(null); setInstant(Date.now()); },
      kind === 'warmup' ? 'حُفظ الإحماء.' : 'حُفظت المجموعة.');
  };
  const undo = () => commit(currentState => undoTrainingSet(currentState, { today, expectedRevision: state.revision ?? 0 }),
    () => { setForm(null); setInstant(Date.now()); }, 'تراجعت عن المجموعة الأخيرة.');
  const finish = reason => commit(currentState => closeTrainingShort(currentState, { today, expectedRevision: state.revision ?? 0, reason }),
    () => setForm(null), 'حُفظ ما أنجزته من الحصة.');
  const toggleSection = name => setSection(current => current === name ? null : name);

  return <section className="routine-card workout-session" aria-label="حصة اليوم">
    <div className="routine-heading"><div><h2>{settled ? session.skipped ? 'حصة فائتة' : 'حُفظت حصة اليوم' : 'حصة اليوم'}</h2>
      <p>المجموعات المنجزة · {num(performed)}{session.deload ? ' · تخفيف' : ''}{session.closure ? ' · ' + closureNames[session.closure] : ''}</p></div>
      {!settled && next && <span className="workout-tag">{short ? 'مختصرة' : 'كاملة'}</span>}
    </div>
    {next && <div className="routine-highlight workout-now">
      <div><strong>{next.name}</strong><small>المجموعة {num(next.performed + 1)} من {num(next.sets)} · {exerciseDose(quickSetActual(next).reps, quickSetActual(next).kg, venue.unit)}</small></div>
      <WorkoutAction icon={Check} primary onClick={() => set(next, 'work', quickSetActual(next))}>سجّل المجموعة</WorkoutAction>
    </div>}
    {!settled && rows.length > 0 && !next && <div className="routine-highlight">
      <strong>{allocation.goal > 0 ? 'لا توجد مجموعة إضافية متاحة الآن.' : 'الأجهزة المناسبة غير متاحة هنا.'}</strong>
      {capacity.gap && <small>أقرب وقت مناسب {clock(capacity.gap, true)}.</small>}
    </div>}
    {!settled && !rows.length && <p className="routine-muted">أضف تمرينًا لهذه الحصة من البرنامج.</p>}
    {liveRest && restUntil && !settled && <RestCountdown after={restUntil} now={current} hide={() => setHiddenRest(latestSet.id)} />}
    {(!settled && rows.length > 0 || latestSet) && <div className="routine-actions routine-main-actions">
      {settled && latestSet ? <IconButton title="تراجع عن آخر مجموعة" onClick={undo}><Undo2 size={18} aria-hidden="true" /></IconButton> : <ActionMenu label="خيارات الحصة" icon="settings">
        {next && <WorkoutAction icon={Pencil} onClick={() => setForm({ exerciseId: next.id, kind: 'work' })}>عدّل تفاصيل المجموعة</WorkoutAction>}
        {next && <WorkoutAction icon={Flame} onClick={() => setForm({ exerciseId: next.id, kind: 'warmup' })}>إحماء</WorkoutAction>}
        {!settled && rows.length > 0 && <WorkoutAction icon={Timer} aria-expanded={section === 'details'} onClick={() => toggleSection('details')}>وقت الحصة وتمارينها</WorkoutAction>}
        {!settled && shown && <WorkoutAction icon={TrendingUp} aria-expanded={section === 'load'} onClick={() => toggleSection('load')}>اقتراح الحمل والتقدّم</WorkoutAction>}
        {!settled && performed > 0 && <WorkoutAction icon={CircleStop} aria-expanded={section === 'finish'} onClick={() => toggleSection('finish')}>إنهاء الحصة</WorkoutAction>}
        {latestSet && <WorkoutAction icon={Undo2} onClick={undo}>تراجع عن آخر مجموعة</WorkoutAction>}
      </ActionMenu>}
    </div>}
    {selected && form.kind === 'substitute' && <SubstitutionForm key={selected.id} venue={venue} close={() => setForm(null)}
      save={substitute => { setSubstitutions(values => ({ ...values, [selected.id]: substitute })); setForm(null); }} />}
    {selected && form.kind !== 'substitute' && <SetDetails key={selected.id + form.kind} row={selected} venue={venue} kind={form.kind}
      save={actual => set(selected, form.kind, actual)} close={() => setForm(null)} latest={latestSet} />}
    {!settled && rows.length > 0 && section === 'details' && <section className="routine-option-panel" aria-label="وقت الحصة وتمارينها">
      <div className="routine-help-title"><h3>وقت الحصة وتمارينها</h3></div>
      <p className="routine-muted">الحد الأدنى {num(allocation.minimum)} · الهدف {num(allocation.goal)} · السقف {num(allocation.maximum)} مجموعة</p>
      <p className="routine-muted">يتّسع الوقت لـ{num(allocation.availableSets)} مجموعات إضافية مع الراحة والتنقّل · نحو {num(Math.ceil(allocation.duration / 60))} د</p>
      <div className="routine-actions">
        <WorkoutAction icon={ListChecks} aria-pressed={!short} onClick={() => setShort(false)}>حصة كاملة</WorkoutAction>
        <WorkoutAction icon={Timer} aria-pressed={short} onClick={() => setShort(true)}>حصة مختصرة</WorkoutAction>
      </div>
      {!hasRecorded && <label className="routine-field"><span>مكان التمرين</span>
        <select value={venue.id} onChange={event => { setVenueChoice(event.target.value); setSubstitutions({}); setForm(null); }}>
          {Object.entries(venueDefaults).map(([key, { name }]) => <option key={key} value={key}>{name}</option>)}
        </select></label>}
      {rows.map(row => <div className="routine-log" key={row.id}>
        <div><strong>{row.name}</strong><small>{movementNames[row.movement ?? 'other']} · {num(row.performed ?? 0)} من {num(row.sets)} مجموعات{row.primary ? ' · أساسي' : ''}{row.carry ? ' · أولوية قريبة' : ''}</small>
          {!row.available && <small>جهاز غير متاح هنا</small>}{row.substitutedFor && <small>بديل {row.substitutedFor}</small>}</div>
        <div className="routine-actions">
          {row.available && (row.performed ?? 0) < (row.maximumSets ?? row.sets) && <WorkoutAction icon={Check}
            aria-label={'سجّل مجموعة منجزة لـ' + row.name} onClick={() => setForm({ exerciseId: row.id, kind: 'work' })}>سجّل منجزًا</WorkoutAction>}
          {!row.actualSets?.length && !row.performed && <WorkoutAction icon={ArrowRightLeft}
            aria-label={'بديل ' + row.name} onClick={() => setForm({ exerciseId: row.id, kind: 'substitute' })}>بديل مؤقّت</WorkoutAction>}
        </div>
      </div>)}
    </section>}
    {!settled && shown && section === 'load' && <section className="routine-option-panel" aria-label="اقتراح الحمل والتقدّم">
      <div className="routine-help-title"><h3>اقتراح الحمل والتقدّم</h3></div>
      <p>{shown.name} · {exerciseDose(shown.recommendation.reps, shown.recommendation.kg, venue.unit)}</p>
      {shown.trend.length > 1 && shown.trend.map(item => <div className="routine-log" key={item.date}>
        <span>{routineDateLabel(item.date)}</span><strong>{exerciseDose(item.reps, item.kg, venue.unit)}</strong>
      </div>)}
    </section>}
    {!settled && performed > 0 && section === 'finish' && <section className="routine-option-panel" aria-label="إنهاء الحصة">
      <h3>إنهاء الحصة</h3><div className="routine-actions">
        {allMinimum && <WorkoutAction icon={Check} primary onClick={() => finish('minimum')}>اكتفِ بالحد الأدنى</WorkoutAction>}
        <label className="routine-field"><span>سبب الإنهاء المبكر</span><select value={finishReason} onChange={event => setFinishReason(event.target.value)}>
          {Object.entries(closureNames).filter(([key]) => key !== 'minimum').map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
        <WorkoutAction icon={Check} onClick={() => finish(finishReason)}>احفظ ما أُنجز</WorkoutAction>
      </div>
    </section>}
  </section>;
}
