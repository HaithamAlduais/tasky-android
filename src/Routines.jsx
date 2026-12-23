import React, { useId, useState } from 'react';
import { Archive, Bookmark, CalendarClock, Check, ChevronLeft, ChevronRight, Dumbbell, History,
  Pause, Pencil, Plus, Settings2, Target, Timer, Trash2, Undo2, X } from 'lucide-react';
import { ActionMenu, HeaderAdd, IconButton, Sheet } from './components.jsx';
import {
  archiveHabit, habitProgress, habitStreak, prayerNames, quranCheckIn, quranDaySlots, quranRhythm, quranSessionLimits, quranSlotLabel, quranSlotLog, recordQuran,
  recordTraining, referenceLabel, removeExercise, removeQuranTrack, routineBounds, routineDateLabel, routineNumber, saveExercise, saveHabit,
  saveQuranTrack, saveTrainingSettings, shiftRoutineDate, surahs, trackNames, trainingCheckIn, trainingOccurrence, trainingRhythm, trainingTargets, trainingWeekProgress,
  undoQuran, undoTraining, verseReference, weekDays,
} from './routines.mjs';
import WorkoutSession from './WorkoutSession.jsx';
import { quranAmountLabel, quranAssignedSlot, quranSlotConfigurations, quranUnits } from './quran-sessions.mjs';
import { equipmentNames, loadModeNames, movementNames, venueDefaults, workoutVenue } from './workout-adaptive.mjs';
import './routines.css';

const num = routineNumber;
const dateText = (day, today) => day === today ? 'اليوم' : routineDateLabel(day);
const allDays = weekDays.map(([day]) => day);
const createId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const valueOf = value => Number(String(value).replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replace('٫', '.'));
const optionalNumber = value => value == null || String(value).trim() === '' ? undefined : valueOf(value);

function verseCount(value, dual = 'آيتان') {
  if (value === 1) return 'آية واحدة';
  if (value === 2) return dual;
  return `${num(value)} ${value >= 3 && value <= 10 ? 'آيات' : 'آية'}`;
}

function LimitsFields({ minimum, maximum, target, change, unit, limit, reducing = false, fixedMaximum = false }) {
  const bounds = routineBounds(optionalNumber(target), limit, {
    minimum: optionalNumber(minimum), maximum: optionalNumber(maximum), direction: reducing ? 'reduce' : 'increase', fixedMaximum,
  });
  const customized = optionalNumber(minimum) != null || optionalNumber(maximum) != null;
  return <details className="routine-disclosure"><summary className="routine-options"><span>الحدود</span>
    <small>{limitsText(bounds.minimum, bounds.maximum) || 'تُحسب من الهدف'}</small>
  </summary><div className="routine-grid">
    {!reducing && <Field label={`الحد الأدنى (${unit})`}><Numeric value={minimum} placeholder={bounds.minimum} onChange={value => change({ minimum: value })} min={1} max={limit} required={false} /></Field>}
    <Field label={`السقف (${unit})`}><Numeric value={maximum} placeholder={bounds.maximum} onChange={value => change({ maximum: value })} min={reducing ? 0 : 1} max={limit} required={false} /></Field>
  </div>{customized && <Action secondary icon={Undo2} onClick={() => change({ minimum: '', maximum: '' })}>استعد الحساب التلقائي</Action>}</details>;
}

function limitsText(minimum, maximum) {
  return [minimum != null && `أدنى ${num(minimum)}`, maximum != null && `سقف ${num(maximum)}`].filter(Boolean).join(' · ');
}

function anchorText(anchor) {
  if (!anchor) return 'بدون وقت محدد';
  if (typeof anchor === 'string') return <bdi dir="ltr">{anchor}</bdi>;
  if (!anchor.offset) return `مع ${prayerNames[anchor.prayer]}`;
  return `${anchor.offset < 0 ? 'قبل' : 'بعد'} ${prayerNames[anchor.prayer]} بـ${num(Math.abs(anchor.offset))} د`;
}

function slotText(plan, date, id, anchor) {
  const block = plan?.days?.find(item => item.date === date)?.blocks?.find(item => item.id === id || item.blockId === id);
  const minute = block?.fromMinute ?? block?.startMinute ?? block?.start;
  if (!Number.isFinite(minute)) return anchorText(anchor);
  const hours = `${Math.floor(minute / 60)}`.padStart(2, '0');
  const minutes = `${minute % 60}`.padStart(2, '0');
  return <bdi dir="ltr">{hours}:{minutes}</bdi>;
}

function SlotProblem({ plan, date, id, anchor }) {
  const selected = plan?.days?.find(item => item.date === date);
  const conflict = selected?.warnings?.find(item => item.blockId === id);
  const prayerUnavailable = selected && anchor && typeof anchor !== 'string' && !Number.isFinite(selected.prayers?.[anchor.prayer]);
  if (prayerUnavailable || conflict?.reason === 'anchor-unavailable') {
    return <small className="routine-warning">وقت الصلاة غير متاح. اضبط مدينتك أو اختر ساعة ثابتة.</small>;
  }
  return conflict?.reason === 'overlap' ? <small className="routine-warning">موعدك يتداخل مع فترة محجوزة. اختر وقتًا آخر إذا احتجت كامل المدة.</small> : null;
}

function Action({ children, icon: Icon, secondary = false, className = '', ...props }) {
  return <button className={`routine-button ${secondary ? 'routine-secondary' : 'routine-primary'} ${Icon ? 'routine-button-icon' : ''} ${className}`} type="button" {...props}>
    {Icon ? <><Icon size={17} aria-hidden="true" /><span>{children}</span></> : children}
  </button>;
}

function Field({ label, children, className = '' }) {
  const id = useId();
  return <label className={`routine-field ${className}`} htmlFor={id}><span id={`${id}-label`}>{label}</span>
    {React.cloneElement(children, { id, 'aria-labelledby': `${id}-label` })}</label>;
}

function Numeric({ value, onChange, min = 0, max, step = 1, required = true, ...props }) {
  return <input {...props} inputMode={step < 1 ? 'decimal' : 'numeric'} type="number" min={min} max={max} step={step}
    value={value ?? ''} onChange={event => onChange(event.target.value)} required={required} />;
}

function DayButtons({ days, onChange, allowed, optional = false, weekStart }) {
  const first = weekDays.findIndex(([day]) => day === weekStart);
  const displayedDays = first < 0 ? weekDays : [...weekDays.slice(first), ...weekDays.slice(0, first)];
  return <fieldset className="routine-week"><legend>{optional ? 'أيام هذا التمرين · اتركها فارغة لكل الحصص' : 'الأيام'}</legend>
    <div className="routine-list">{displayedDays.filter(([day]) => !allowed || allowed.includes(day)).map(([day, label]) =>
      <button key={day} className="routine-day" type="button" aria-pressed={days.includes(day)}
        onClick={() => onChange(days.includes(day) ? days.filter(item => item !== day) : [...days, day])}>{label}</button>)}</div>
  </fieldset>;
}

function Anchor({ value, onChange, optional = false }) {
  const kind = typeof value === 'string' ? 'clock' : value?.prayer ?? 'none';
  return <div className="routine-grid">
    <Field label="التوقيت"><select value={kind} onChange={event => {
      const next = event.target.value;
      onChange(next === 'none' ? null : next === 'clock' ? '18:00' : { prayer: next, offset: 20 });
    }}>
      {optional && <option value="none">بدون وقت محدد</option>}
      <option value="clock">ساعة ثابتة</option>
      {Object.entries(prayerNames).map(([key, label]) => <option key={key} value={key}>مع {label}</option>)}
    </select></Field>
    {kind === 'clock' && <Field label="الساعة"><input type="time" value={value} onChange={event => onChange(event.target.value)} required /></Field>}
    {kind !== 'clock' && kind !== 'none' && <div className="routine-field-with-help">
      <Field label="الدقائق بعد الصلاة"><Numeric value={value.offset} min={-180} max={180}
        onChange={offset => onChange({ prayer: value.prayer, offset })} /></Field>
    </div>}
  </div>;
}

function cleanAnchor(value) {
  return typeof value === 'object' && value ? { prayer: value.prayer, offset: valueOf(value.offset) } : value;
}

function Recurrence({ form, patch, optional = false, weekStart }) {
  return <>
    <Field label="يبدأ من"><input type="date" value={form.startsOn} onChange={event => patch({ startsOn: event.target.value })} required /></Field>
    <DayButtons days={form.days} onChange={days => patch({ days })} weekStart={weekStart} />
    <Anchor optional={optional} value={form.anchor} onChange={anchor => patch({ anchor })} />
  </>;
}

function FormActions({ close, label = 'حفظ', icons = false }) {
  return <div className="routine-actions"><Action type="submit" icon={icons ? Check : undefined}>{label}</Action>
    <Action secondary icon={icons ? X : undefined} onClick={close}>إلغاء</Action></div>;
}

function FormBox({ title, onSubmit, children }) {
  return <form className="routine-card routine-form" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    {title && <h2>{title}</h2>}{children}
  </form>;
}

function Position({ prefix, surah, verse, set }) {
  return <div className="routine-grid">
    <Field label={`${prefix} · السورة`}><select value={surah} onChange={event => set({ surah: Number(event.target.value), verse: 1 })}>
      {surahs.map(({ name }, index) => <option key={name} value={index + 1}>{name}</option>)}
    </select></Field>
    <Field label={`${prefix} · الآية`}><Numeric value={verse} onChange={value => set({ verse: value })} min={1} max={surahs[surah - 1].verses} /></Field>
  </div>;
}

function QuranSettings({ id, existing, today, close, commit, plan }) {
  const useRefAt = verseReference(existing?.cursor) ?? verseReference(existing?.begin) ?? { surah: 1, verse: 1 };
  const lastRef = verseReference(existing?.limit) ?? { surah: 114, verse: 6 };
  const schedule = plan?.days?.find(day => day.date === today);
  const anchor = Number.isFinite(schedule?.prayers?.fajr) ? { prayer: 'fajr', offset: schedule.prayerMinutes?.fajr ?? 45 } : '06:00';
  const [form, setForm] = useState(() => ({ startsOn: today, days: allDays, anchor, amount: 10,
    minutes: 15, amountUnit: 'verses', sessions: [], loop: id === 'reviewing', ...existing, restart: !existing, surah: useRefAt.surah, verse: useRefAt.verse,
    lastSurah: lastRef.surah, lastVerse: lastRef.verse }));
  const patch = values => setForm(current => ({ ...current, ...values }));
  const updateSession = (id, fields) => setForm(current => ({ ...current, sessions: current.sessions.map(slot => slot.id === id ? { ...slot, ...fields } : slot) }));
  function addSession() {
    const used = [form.anchor, ...form.sessions.map(slot => slot.anchor)];
    const unusedPrayer = Object.keys(prayerNames).find(prayer => !used.some(value => value?.prayer === prayer));
    const next = unusedPrayer && typeof form.anchor !== 'string' ? { prayer: unusedPrayer, offset: 30 } :
      ['20:00', '08:00', '12:00', '16:00', '21:00'].find(value => !used.includes(value)) ?? '18:00';
    patch({ sessions: [...form.sessions, { id: createId(), anchor: next, startsOn: today }] });
  }
  return <FormBox title={`إعداد ${trackNames[id]}`} onSubmit={() => commit(state => saveQuranTrack(state, {
    ...form, id, anchor: cleanAnchor(form.anchor), amount: valueOf(form.amount), minutes: valueOf(form.minutes),
    sessions: form.sessions.map(slot => ({ ...slot, anchor: cleanAnchor(slot.anchor), minutes: optionalNumber(slot.minutes), amount: optionalNumber(slot.amount) })),
    surah: form.restart ? form.surah : undefined, verse: valueOf(form.verse), lastVerse: valueOf(form.lastVerse),
    minimum: optionalNumber(form.minimum), maximum: optionalNumber(form.maximum),
  }), close, 'حُفظ إعداد الورد.')}>
    <div className="quran-help-row"><Field label={form.amountUnit === 'verses' ? 'الآيات في الموعد' : 'المقدار في الجلسة'}>
      <Numeric value={form.amount} min={1} max={6236} onChange={amount => patch({ amount })} />
    </Field></div>
    <details className="routine-disclosure"><summary>وحدة الورد · {quranUnits[form.amountUnit]}</summary>
      <div className="quran-help-row"><Field label="وحدة المقدار"><select value={form.amountUnit} onChange={event => patch({ amountUnit: event.target.value })}>
        {Object.entries(quranUnits).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></Field></div>
    </details>
    <details className="routine-disclosure"><summary className="routine-options"><span>التذكير والأيام</span><small>{anchorText(form.anchor)}</small></summary>
      <div className="routine-form"><Recurrence form={form} patch={patch} weekStart={plan?.weekStart} />
      <div className="quran-help-row"><Field label="الدقائق المحجوزة"><Numeric value={form.minutes} min={1} max={180} onChange={minutes => patch({ minutes })} /></Field>
        </div>
      </div></details>
    <details className="routine-disclosure"><summary>جلسات إضافية في اليوم{form.sessions.length ? ` · ${num(form.sessions.length)}` : ''}</summary>
      {form.sessions.map((slot, index) => <fieldset className="routine-exercise" key={slot.id}>
        <legend>الجلسة {num(index + 2)}</legend>
        <Anchor value={slot.anchor} onChange={anchor => updateSession(slot.id, { anchor })} />
        <div className="routine-grid">
          <Field label="مدتها بالدقائق · اختياري"><Numeric value={slot.minutes} min={1} max={180} required={false}
            placeholder={form.minutes} onChange={minutes => updateSession(slot.id, { minutes })} /></Field>
          <Field label={`مقدارها (${quranUnits[form.amountUnit]}) · اختياري`}><Numeric value={slot.amount} min={1} max={6236} required={false}
            placeholder={form.amount} onChange={amount => updateSession(slot.id, { amount })} /></Field>
        </div>
        <Action secondary icon={Trash2} onClick={() => patch({ sessions: form.sessions.filter(item => item.id !== slot.id) })}>إزالة هذه الجلسة</Action>
      </fieldset>)}
      <div className="routine-actions"><Action secondary icon={Plus} onClick={addSession}>أضف جلسة</Action>
        </div>
    </details>
    {form.amountUnit === 'verses' && <LimitsFields minimum={form.minimum} maximum={form.maximum} target={form.amount} change={patch} unit="آيات" limit={6236} />}
    {existing && <div className="quran-help-row"><label className="routine-check"><input type="checkbox" checked={form.restart}
      onChange={event => patch({ restart: event.target.checked })} /> تغيير موضع الاستمرار</label>
      </div>}
    {form.restart && <Position prefix="الآية التالية" surah={form.surah} verse={form.verse} set={patch} />}
    <details className="routine-disclosure"><summary>نهاية نطاق الورد</summary>
      <Position prefix="آخر آية في النطاق" surah={form.lastSurah} verse={form.lastVerse}
        set={value => patch({ ...(value.surah && { lastSurah: value.surah }), lastVerse: value.verse })} />
      {id !== 'memorizing' && <label className="routine-check"><input type="checkbox" checked={form.loop} onChange={event => patch({ loop: event.target.checked })} /> أعد النطاق من بدايته عند ختمه</label>}
      <div className="routine-actions"></div>
    </details>
    <FormActions close={close} icons />
  </FormBox>;
}

function QuranReport({ track, target, today, plan, now, close, commit, previous = false, maximum = 6236 }) {
  const reference = verseReference(track.cursor);
  const [mode, setMode] = useState('reference');
  const [amount, setAmount] = useState(previous ? '' : Math.min(maximum, target.suggested ?? target.remaining ?? maximum));
  const [end, setEnd] = useState({ surah: reference.surah, verse: reference.verse });
  const [cursor] = useState(track.cursor);
  const [error, setError] = useState('');
  const save = (fields, message = previous ? 'حُفظ موضعك وحُدّث الورد.' : 'حُفظ موضعك.') => setError(commit(state => recordQuran(state, {
    id: track.id, day: target.date, slotId: target.slotId, today, plan, now, expectedCursor: cursor, ...fields,
  }), close, message) || '');
  return <FormBox title={previous ? 'إلى أين وصلت؟' : track.portionLimits ? 'أين انتهيت؟' : 'كم قرأت؟'} onSubmit={() => save({
    amount: valueOf(amount), end: mode === 'reference' ? { ...end, verse: valueOf(end.verse) } : undefined,
  })}>
    <p className="routine-muted">{trackNames[track.id]} · {dateText(target.date, today)}{target.anchor && ` · ${quranSlotLabel(target.anchor, target.phase)}`}</p>
    <div className="quran-help-row"><Field label="طريقة التسجيل"><select value={mode} onChange={event => setMode(event.target.value)}>
      <option value="amount">عدد الآيات</option><option value="reference">آخر آية أنهيتها</option>
    </select></Field></div>
    {mode === 'amount' ? <Field label="الآيات المنجزة"><Numeric value={amount} min={1} max={maximum} onChange={setAmount} /></Field> :
      <Position prefix="آخر آية أنهيتها" {...end} set={patch => setEnd(old => ({ ...old, ...patch }))} />}
    {error && <p className="routine-warning" role="alert">{error}</p>}
    <FormActions close={close} label="حفظ التقدّم" icons />
    {previous && <Action secondary icon={X} onClick={() => save({ skipped: true }, 'يستمر الورد من آخر موضع.')}>لم أبدأ</Action>}
  </FormBox>;
}

function QuranPortionLimits({ track, session }) {
  const limits = session?.portionLimits ?? track.portionLimits;
  const unit = session?.amountUnit ?? track.amountUnit;
  const values = [['الأدنى', limits.minimum], ['الهدف', session?.amount ?? track.amount], ['الأعلى', limits.maximum]];
  return <dl className="quran-portion-limits" aria-label="مقدار الجلسة">
    {values.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{quranAmountLabel(unit, count)}</dd></div>)}
  </dl>;
}

function quranSessionName(session) {
  return session?.anchor ? quranSlotLabel(session.anchor, session.phase) : 'متابعة الورد';
}

function quranSessionTime(session, plan) {
  const day = plan?.days?.find(item => item.date === session.date);
  if (!Number.isFinite(session.startsAt) || (session.anchor?.prayer && !Number.isFinite(day?.prayers?.[session.anchor.prayer]))) return null;
  return new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit', timeZone: day?.timeZone }).format(session.startsAt);
}

function QuranSessionSheet({ track, session, entry, reading, previous, close, commit, today, plan, now }) {
  const [manual, setManual] = useState(previous);
  const [error, setError] = useState('');
  const amountUnit = session.amountUnit ?? track.amountUnit;
  const limits = session.portionLimits ?? track.portionLimits;
  const credited = entry?.credited ?? 0;
  const bounds = quranSessionLimits(track, session, entry);
  const max = Math.max(0, bounds.maximum - credited);
  const reachedMinimum = bounds.minimum > 0 && credited >= bounds.minimum && credited < bounds.target;
  const presets = [
    ['target', session.amount ?? track.amount],
    ['minimum', limits.minimum],
    ['maximum', limits.maximum],
  ].filter(([portion], index, options) => bounds[portion] > credited && options.findIndex(([key]) => bounds[key] === bounds[portion]) === index);
  const time = quranSessionTime(session, plan);
  const isMemorizing = track.id === 'memorizing';
  const from = entry?.before ?? track.cursor;
  const canReport = max > 0 && (reading || previous);
  function record(fields) {
    setError(commit(state => recordQuran(state, { id: track.id, day: session.date, slotId: session.slotId, today, plan, now,
      expectedCursor: track.cursor, ...fields }), close, 'حُفظ موضعك.') || '');
  }
  return <Sheet title={quranSessionName(session)} close={close} className="quran-session-sheet routine-form-sheet">
    {manual && canReport ? <QuranReport track={track} target={session} today={today} plan={plan} now={now} close={close}
      commit={commit} previous={previous} maximum={max} /> :
    <div className="routine-page">
      <p className="routine-muted quran-session-meta">{dateText(session.date, today)}{time && ` · ${time}`}</p>
      <QuranPortionLimits track={track} session={session} />
      {reading && <div className="routine-highlight"><strong>{referenceLabel(track.cursor)}</strong>
        {bounds.target > credited && <small>آخر آية في الهدف · {referenceLabel(from + bounds.target - 1)}</small>}</div>}
      {entry?.lastVerse != null && <p className="routine-muted">آخر آية سجّلتها · {referenceLabel(entry.lastVerse)}</p>}
      {canReport ? <div className="routine-actions quran-reading-actions">
        {presets.map(([portion, count]) => <Action key={portion} secondary={portion !== 'target'} icon={Check} onClick={() => record({ portion })}>
          {credited > 0 ? 'حتى ' : ''}{quranAmountLabel(amountUnit, count)}
        </Action>)}
        {reading && reachedMinimum && <Action secondary icon={Check} onClick={() => record({ closeAtMinimum: true })}>اكتفِ بالحد الأدنى</Action>}
        <Action secondary icon={Bookmark} onClick={() => setManual(true)}>آخر آية</Action>
      </div> : <p className="routine-muted">{entry?.skipped ? 'تجاوزت الجلسة' : entry?.done || entry?.closed ? 'أُنجزت الجلسة' :
        session.date > today || session.startsAt > new Date(now).getTime() ? 'يُفتح التسجيل عند بدء الجلسة' : isMemorizing ? 'تابع الحفظ من موضعك المحفوظ' : 'تابع القراءة من موضعك المحفوظ'}</p>}
      {error && <p className="routine-warning" role="alert">{error}</p>}
    </div>}
  </Sheet>;
}

function QuranManagedReading({ state, track, title, rhythm, today, plan, now, commit, preview, select }) {
  const target = rhythm.reading;
  const current = target?.available === false ? null : target;
  const cue = current ?? rhythm.cue;
  const checkIn = quranCheckIn(state, track, today, plan, now);
  const entries = (state.logs ?? []).filter(entry => entry.id === track.id).slice(-10).reverse();
  const date = preview?.date;
  const primary = preview?.primary;
  const picked = primary ? current : preview && date && (date === today ? rhythm.slots : quranDaySlots(track, date, plan))
    .find(slot => preview.blockId ? slot.blockId === preview.blockId : quranAssignedSlot(slot, preview.slotId));
  const matches = (session, other) => Boolean(session && other && session.date === other.date && quranAssignedSlot(session, other.slotId));
  const exact = matches(picked, current);
  const previous = !exact && matches(picked, checkIn);
  const slot = exact ? current : picked;
  const selectedLog = slot && quranSlotLog(state, track.id, slot.date, slot.slotId);
  const unit = track.amountUnit;
  const sessions = rhythm.slots.map(session => ({ session, log: quranSlotLog(state, track.id, today, session.slotId) }));
  const completed = sessions.filter(({ log }) => log?.done || log?.closed).length;
  const dailyAmount = sessions.reduce((sum, { session }) => sum + (session.amountUnit === unit ? session.amount : 0), 0);
  const time = cue && quranSessionTime(cue, plan);
  return <article className="routine-card quran-reading-card" data-help="quran-reading">
    <div className="routine-heading"><div><h2>ورد {title}</h2>
      {dailyAmount > 0 && <p>هدف اليوم · {quranAmountLabel(unit, dailyAmount)}</p>}</div>
    </div>
    {cue ? <>
      <p className="quran-session-caption"><strong>{quranSessionName(cue)}</strong>{time && <small>{time}</small>}
        {cue.date > today && <small>{dateText(cue.date, today)}</small>}</p>
      <QuranPortionLimits track={track} session={cue} />
      <div className="routine-highlight"><strong>{referenceLabel(track.cursor)}</strong><small>الآية التالية</small>
        {current && rhythm.opportunity && rhythm.recommended < current.remaining && <small>يناسب الوقت المتاح · {quranAmountLabel(unit, rhythm.opportunity.portion)}</small>}
      </div>
      {current && <div className="routine-actions quran-reading-actions"><Action icon={Check}
        onClick={() => select({ id: track.id, date: current.date, primary: true })}>سجّل التقدّم</Action></div>}
    </> : <div className="routine-highlight"><strong>{track.cursor > track.limit ? 'أكملت نطاق الورد' : referenceLabel(track.cursor)}</strong></div>}
    {checkIn && <div className="routine-actions quran-reading-actions"><Action secondary icon={History}
      onClick={() => select({ id: track.id, date: checkIn.date, slotId: checkIn.slotId })}>راجع الجلسة السابقة</Action></div>}
    {sessions.length > 0 && <details className="routine-disclosure"><summary>جلسات اليوم · <bdi>{num(completed)} / {num(sessions.length)}</bdi></summary>
      <ul className="quran-session-list">{sessions.map(({ session, log }) => {
        const sessionTime = quranSessionTime(session, plan);
        return <li key={session.slotId}><button className="line-button quran-session-row" type="button" aria-haspopup="dialog"
          onClick={() => select({ id: track.id, date: today, blockId: session.blockId })}>
          <span><strong>{quranSessionName(session)}</strong><small>{log?.done || log?.closed ? 'تمت' : log?.skipped ? 'تجاوزتها' : sessionTime}</small></span>
          <small>{quranAmountLabel(session.amountUnit, session.amount)}</small><ChevronLeft size={17} aria-hidden="true" />
        </button></li>;
      })}</ul>
    </details>}
    {entries.length > 0 && <details className="routine-disclosure"><summary>سجل الورد</summary>
      {entries.map(entry => <div className="routine-log" key={`${entry.day}:${entry.slotId ?? ''}`}>
        <span>{dateText(entry.day, today)}{entry.anchor && ` · ${quranSlotLabel(entry.anchor, entry.phase)}`}</span>
        <strong>{entry.skipped ? 'تجاوزت الجلسة' : referenceLabel(entry.lastVerse)}</strong>
      </div>)}
      <Action secondary icon={Undo2} onClick={() => commit(current => undoQuran(current, track.id), null, 'تراجعت عن التسجيل الأخير.')}>تراجع عن آخر تسجيل</Action>
    </details>}
    {slot && <QuranSessionSheet key={`${slot.date}:${slot.slotId}`} track={track} session={slot} entry={selectedLog} reading={exact && current.available !== false}
      previous={previous} commit={commit} today={today} plan={plan} now={now} close={() => select(null)} />}
  </article>;
}

function QuranPage({ state, commit, today, plan, now, embedded, quranSelection }) {
  const [edit, setEdit] = useState(null);
  const [report, setReport] = useState(null);
  const [stopping, setStopping] = useState(null);
  const active = state.tracks ?? [];
  const tracks = Object.entries(trackNames);
  const managed = active.filter(track => track.portionLimits);
  const selectionTrack = quranSelection && managed.find(track => quranSlotConfigurations(track).some(slot => slot.blockId === quranSelection.blockId));
  const [focusedTrack, setFocusedTrack] = useState(selectionTrack?.id);
  const [preview, setPreview] = useState(() => selectionTrack && { ...quranSelection, id: selectionTrack.id });
  const selectedTrack = managed.find(track => track.id === focusedTrack) ?? managed.find(track => track.id !== 'memorizing') ?? managed[0];
  const available = managed.length || active.some(track => track.sharedPlan) ? [] : tracks.filter(([id]) => edit !== id && !active.some(track => track.id === id));
  return <>
    {managed.length > 1 && <div className="segments screen-segments" role="group" aria-label="مسارات الورد">
      {managed.map(track => <button key={track.id} type="button" aria-pressed={selectedTrack.id === track.id}
        onClick={() => { setPreview(null); setFocusedTrack(track.id); }}>{trackNames[track.id]}</button>)}
    </div>}
    {tracks.map(([id, title]) => {
      const track = active.find(item => item.id === id);
      if (edit === id) return <QuranSettings key={id} id={id} existing={track} today={today} close={() => setEdit(null)} commit={commit} plan={plan} />;
      if (!track) return null;
      const rhythm = quranRhythm(state, track, today, plan, now);
      if (track.portionLimits) return selectedTrack.id === id && <QuranManagedReading key={id} state={state} track={track} title={title} rhythm={rhythm}
        today={today} plan={plan} now={now} commit={commit} preview={preview?.id === id ? preview : null} select={setPreview} />;
      const target = rhythm.reading;
      const canQuickLog = target && (!track.sharedPlan || rhythm.remaining > 0);
      const checkIn = quranCheckIn(state, track, today, plan, now);
      const matchesReport = slot => Boolean(slot && report?.id === id && report.day === slot.date && quranAssignedSlot(slot, report.slotId));
      const reviewOpen = matchesReport(checkIn);
      const entries = (state.logs ?? []).filter(entry => entry.id === id).slice(-10).reverse();
      const slots = rhythm?.slots ?? [];
      const cue = rhythm?.cue;
      const nextGap = rhythm?.remaining > 0 && rhythm.room?.nextAt;
      const nextTime = nextGap ? new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit',
        timeZone: plan?.days?.find(day => day.date === today)?.timeZone ?? undefined }).format(nextGap) : '';
      if (target && report?.id === id && report.primary) return <QuranReport key={id} track={track} target={{ ...target, suggested: rhythm.recommended }} today={today}
        plan={plan} now={now} commit={commit} close={() => setReport(null)} />;
      return <article className="routine-card quran-reading-card" key={id}>
        <div className="routine-heading"><div><h2>{track.sharedPlan ? 'ورد اليوم' : title}</h2>
          {rhythm.goal > 0 && <p>الهدف · {num(rhythm.confirmed)} من {verseCount(rhythm.goal)}</p>}</div>
        </div>
          {rhythm.goal > 0 && <small className="quran-target-bounds routine-muted">
            أدنى {verseCount(rhythm.minimum)} · أعلى {verseCount(rhythm.maximum)}
          </small>}
          <div className="routine-highlight">
            {target ? <><strong>{referenceLabel(track.cursor)}</strong>
              <small>{rhythm.goal && !rhythm.remaining ? 'أكملت ورد اليوم' : rhythm.recommended < target.remaining ?
                `${verseCount(rhythm.recommended)} تناسب الوقت المتاح` : 'تابع القراءة من موضعك'}</small></> :
              <strong>{track.cursor > track.limit ? 'أكملت نطاق الورد' : `يبدأ الورد ${dateText(track.startsOn, today)}`}</strong>}
          </div>
          {target && <div className="routine-actions quran-reading-actions">
            {canQuickLog && <Action icon={Check} onClick={() => commit(current => recordQuran(current, {
              id, day: target.date, slotId: target.slotId, today, plan, now, amount: rhythm.recommended, expectedCursor: track.cursor,
            }), () => setReport(null), 'حُفظ موضعك.')}>قرأت {verseCount(rhythm.recommended, 'آيتين')}</Action>}
            <Action secondary icon={Bookmark} onClick={() => { setReport({ id, primary: true }); setEdit(null); }}>آخر آية</Action>
          </div>}
          <ActionMenu label="خيارات الورد" icon="settings">
            {!track.sharedPlan && <Action secondary icon={Settings2} aria-label={`تعديل ${title}`} onClick={() => { setEdit(id); setReport(null); }}>تعديل الورد</Action>}
            {checkIn && <div className="routine-disclosure quran-check-in">
              <Action secondary icon={History} aria-expanded={reviewOpen} onClick={() => setReport(reviewOpen ? null : { id, day: checkIn.date, slotId: checkIn.slotId })}>
                مراجعة الورد السابق · اختياري
              </Action>
              {reviewOpen && <QuranReport key={id + checkIn.date + (checkIn.slotId ?? '')} track={track} target={checkIn} today={today} plan={plan} now={now} previous
                commit={commit} close={() => setReport(null)} />}
            </div>}
            {(slots.length > 0 || cue) && <details className="routine-disclosure"><summary>تذكيرات الورد</summary>
              {nextTime && <p className="routine-muted">أقرب وقت متاح اليوم · {nextTime}</p>}{slots.map(slot => {
              const entry = quranSlotLog(state, id, today, slot.slotId);
              const reservation = slot.blocked?.[0];
              const time = slotText(plan, today, slot.blockId, slot.anchor);
              const cueTime = reservation && !slot.scheduled ? `${reservation.title || 'وقت محمي'} · اقرأ في وقت متاح` :
                <>{time}{reservation && ` · ${num(slot.availableMinutes)} د متاحة`}</>;
              return <div key={slot.slotId} className="routine-log"><strong>{quranSlotLabel(slot.anchor)}</strong>
                <small>{entry?.skipped ? 'تجاوزت التذكير' : entry?.credited ? `المنجز · ${verseCount(entry.credited)}` : cueTime}</small>
              </div>;
            })}{cue?.date > today && <p className="routine-muted">التذكير القادم {dateText(cue.date, today)}</p>}</details>}
            {(entries.length > 0 || !track.sharedPlan) && <details className="routine-disclosure"><summary>{track.sharedPlan ? 'سجل الورد' : 'سجل الورد وإيقافه'}</summary>
              {entries.map(entry => <div className="routine-log" key={entry.day + (entry.slotId ?? '')}><span>{dateText(entry.day, today)}{entry.anchor && ` · ${quranSlotLabel(entry.anchor)}`}</span>
                <strong>{entry.skipped ? 'تجاوز الموعد' : `${verseCount(entry.credited)} · ${referenceLabel(entry.lastVerse)}`}</strong>
                {entry.maximum != null && entry.credited > entry.maximum && <small>فوق سقف الخطة · {num(entry.maximum)}</small>}</div>)}
              <div className="routine-actions">
                {entries.length > 0 && <Action secondary icon={Undo2} onClick={() => commit(current => undoQuran(current, id), null, 'تراجعت عن التسجيل الأخير.')}>تراجع عن آخر تسجيل</Action>}
                {!track.sharedPlan && <Action secondary icon={Pause} aria-expanded={stopping === id} onClick={() => setStopping(stopping === id ? null : id)}>إيقاف الورد</Action>}
                {!track.sharedPlan && stopping === id && <><Action secondary icon={Check} onClick={() => commit(current => removeQuranTrack(current, id), () => setStopping(null), 'أُوقف الورد وبقي سجله.')}>أكد إيقاف الورد</Action>
                  <Action secondary icon={X} onClick={() => setStopping(null)}>إلغاء</Action></>}
              </div>
            </details>}
          </ActionMenu>
      </article>;
    })}
    {available.length > 0 && <div className="routine-actions routine-main-actions" role="group" aria-label="مسارات الورد المتاحة للإعداد">
      {available.map(([id, title]) => <Action key={id} secondary icon={Settings2} aria-label={`إعداد ${title}`} onClick={() => { setEdit(id); setReport(null); }}>{title}</Action>)}
    </div>}
    <small className="routine-muted routine-source">أسماء السور وعدد الآيات من <a href="https://tanzil.net/docs/quran_metadata" target="_blank" rel="noreferrer">بيانات تنزيل</a>.</small>
  </>;
}

function TrainingSettings({ settings, today, commit, close, weekStart }) {
  const [form, setForm] = useState(() => settings ? {
    mode: 'fixed', sessionsPer7Days: Math.min(3, Math.floor(7 / ((settings.restDays ?? 1) + 1))), ...settings,
  } : {
    mode: 'rolling', sessionsPer7Days: 3, startsOn: today, days: [], anchor: '18:00', minutes: 45, deloadEvery: 0, restDays: 1,
  });
  const [venueId, setVenueId] = useState('gym');
  const patch = values => setForm(current => ({ ...current, ...values }));
  const { id: _, ...venue } = workoutVenue(form, venueId);
  const updateVenue = values => patch({ venues: { ...form.venues, [venueId]: { ...venue, ...values } } });
  const rolling = form.mode === 'rolling';
  const allowedSessions = Math.max(1, Math.floor(7 / (Number(form.restDays) + 1)));
  return <FormBox title="برنامج التمرين" onSubmit={() => commit(current => saveTrainingSettings(current, {
    ...form, anchor: cleanAnchor(form.anchor), minutes: valueOf(form.minutes), deloadEvery: valueOf(form.deloadEvery), restDays: valueOf(form.restDays),
    sessionsPer7Days: valueOf(form.sessionsPer7Days),
    ...(form.venues && { venues: Object.fromEntries(Object.entries(form.venues).map(([id, value]) => [id, {
      ...value, step: valueOf(value.step), barMass: optionalNumber(value.barMass),
    }])) }),
  }), close, 'حُفظ برنامج التمرين.')}>
    <div className="routine-help-title"><strong>الحصص والتعافي</strong></div>
    <div className="routine-grid">
      {rolling && <Field label="الحصص في كل سبعة أيام"><Numeric value={form.sessionsPer7Days} min={1} max={allowedSessions}
        onChange={sessionsPer7Days => patch({ sessionsPer7Days })} /></Field>}
      <Field label="أيام التعافي بين الحصص"><Numeric value={form.restDays} max={6} onChange={restDays => patch({ restDays })} /></Field>
      <Field label="مدة الحصة بالدقائق"><Numeric value={form.minutes} min={1} max={360} onChange={minutes => patch({ minutes })} /></Field>
    </div>
    <details className="routine-disclosure" open={!rolling || undefined}><summary className="routine-summary-icon"><CalendarClock size={17} aria-hidden="true" />أيام ووقت ثابتان</summary>
      <label className="routine-check"><input type="checkbox" checked={!rolling} onChange={event => patch(event.target.checked
        ? { mode: 'fixed', anchor: form.anchor ?? '18:00' }
        : { mode: 'rolling', sessionsPer7Days: Math.min(form.sessionsPer7Days || 3, allowedSessions) })} />احجز موعدًا ثابتًا للحصص</label>
      {!rolling && <><DayButtons days={form.days} onChange={days => patch({ days })} weekStart={weekStart} />
        <Anchor value={form.anchor} onChange={anchor => patch({ anchor })} /></>}
    </details>
    <details className="routine-disclosure"><summary className="routine-summary-icon"><Timer size={17} aria-hidden="true" />بداية البرنامج والتخفيف</summary><div className="routine-grid">
      <Field label="يبدأ من"><input type="date" value={form.startsOn} onChange={event => patch({ startsOn: event.target.value })} required /></Field>
      <Field label="التخفيف كل كم أسبوع؟"><Numeric value={form.deloadEvery} max={24} onChange={deloadEvery => patch({ deloadEvery })} /></Field>
    </div>
      <label className="routine-check"><input type="checkbox" checked={form.autoRest !== false}
        onChange={event => patch({ autoRest: event.target.checked })} />شغّل عدّاد الراحة بعد المجموعة تلقائيًا</label>
    </details>
    <details className="routine-disclosure"><summary className="routine-summary-icon"><Dumbbell size={17} aria-hidden="true" />أجهزة النادي والمنزل والسفر</summary>
      <div className="routine-grid"><Field label="المكان"><select value={venueId} onChange={event => setVenueId(event.target.value)}>
        {Object.entries(venueDefaults).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}</select></Field>
        <Field label="وحدة الوزن"><select value={venue.unit} onChange={event => updateVenue({ unit: event.target.value, barMass: undefined })}>
          <option value="kg">كيلوغرام</option><option value="lb">رطل</option></select></Field>
        <Field label="خطوة زيادة الحمل"><Numeric value={venue.step} min={0.01} max={100} step={0.01} onChange={step => updateVenue({ step })} /></Field>
        {venue.equipment.includes('barbell') && <Field label="وزن البار الفارغ"><Numeric value={venue.barMass} min={0.01} max={100} step={0.01}
          onChange={barMass => updateVenue({ barMass })} /></Field>}
      </div>
      <div className="routine-actions">{Object.entries(equipmentNames).filter(([id]) => id !== 'any').map(([id, name]) =>
        <button type="button" className="routine-day" key={id} aria-pressed={venue.equipment.includes(id)} onClick={() => updateVenue({
          equipment: venue.equipment.includes(id) ? venue.equipment.filter(item => item !== id) : [...venue.equipment, id],
        })}>{name}</button>)}</div>
    </details>
    <FormActions close={close} icons />
  </FormBox>;
}

function ExerciseSettings({ item, days, commit, close, weekStart, inSheet = false }) {
  const [form, setForm] = useState(item ?? { id: createId(), name: '', sets: 3, reps: 8, kg: '', days: [] });
  const [deleting, setDeleting] = useState(false);
  const patch = values => setForm(current => ({ ...current, ...values }));
  return <FormBox title={inSheet ? undefined : 'تعديل التمرين'} onSubmit={() => commit(current => saveExercise(current, { ...form,
    sets: valueOf(form.sets), reps: valueOf(form.reps), kg: form.kg === '' || form.kg == null ? null : valueOf(form.kg),
    minimumSets: optionalNumber(form.minimumSets), maximumSets: optionalNumber(form.maximumSets),
    repsMax: optionalNumber(form.repsMax), increment: optionalNumber(form.increment), restSeconds: optionalNumber(form.restSeconds),
  }), close, 'حُفظ التمرين.')}>
    <Field label="اسم التمرين"><input value={form.name} onChange={event => patch({ name: event.target.value })} maxLength={90} required /></Field>
    <div className="routine-grid">
      <Field label="المجموعات"><Numeric value={form.sets} min={1} max={20} onChange={sets => patch({ sets })} /></Field>
      <Field label="التكرارات"><Numeric value={form.reps} min={1} max={100} onChange={reps => patch({ reps })} /></Field>
      <Field label="الوزن بالكيلو (اختياري)"><Numeric value={form.kg} max={1500} step={0.01} onChange={kg => patch({ kg })} required={false} /></Field>
    </div>
    <LimitsFields minimum={form.minimumSets} maximum={form.maximumSets} target={form.sets} fixedMaximum
      change={values => patch({ ...('minimum' in values && { minimumSets: values.minimum }), ...('maximum' in values && { maximumSets: values.maximum }) })} unit="مجموعات" limit={20} />
    {!!days?.length && <details className="routine-disclosure"><summary className="routine-summary-icon"><CalendarClock size={17} aria-hidden="true" />تخصيص أيام التمرين</summary>
      <DayButtons days={form.days} allowed={days} onChange={exerciseDays => patch({ days: exerciseDays })} weekStart={weekStart} optional />
    </details>}
    <details className="routine-disclosure"><summary className="routine-summary-icon"><Dumbbell size={17} aria-hidden="true" />الجهاز والحركة وتدرّج الحمل</summary>
      <div className="routine-grid">
        <Field label="نوع الحركة"><select value={form.movement ?? 'other'} onChange={event => patch({ movement: event.target.value })}>
          {Object.entries(movementNames).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></Field>
        <Field label="الجهاز المطلوب"><select value={form.equipment ?? 'any'} onChange={event => patch({ equipment: event.target.value })}>
          {Object.entries(equipmentNames).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></Field>
        <Field label="طريقة الحمل"><select value={form.loadMode ?? 'load'} onChange={event => patch({ loadMode: event.target.value })}>
          {Object.entries(loadModeNames).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></Field>
        <Field label="أعلى التكرارات قبل رفع الحمل"><Numeric value={form.repsMax} min={Number(form.reps)} max={100} required={false}
          onChange={repsMax => patch({ repsMax })} /></Field>
        <Field label="خطوة هذا الجهاز بالكيلو"><Numeric value={form.increment} min={0.01} max={100} step={0.01} required={false}
          onChange={increment => patch({ increment })} /></Field>
        <Field label="الراحة بالثواني"><Numeric value={form.restSeconds} min={15} max={600} required={false}
          onChange={restSeconds => patch({ restSeconds })} /></Field>
      </div>
      <label className="routine-check"><input type="checkbox" checked={Boolean(form.primary)} onChange={event => patch({ primary: event.target.checked })} />تمرين أساسي عند ضيق الوقت</label>
      <label className="routine-check"><input type="checkbox" checked={Boolean(form.unilateral)} onChange={event => patch({ unilateral: event.target.checked })} />سجّل كل جهة على حدة</label>
    </details>
    <FormActions close={close} icons />
    {item && <Action secondary icon={Trash2} onClick={() => deleting ? commit(current => removeExercise(current, item.id), close, 'أزيل التمرين من الحصص القادمة.') : setDeleting(true)}>
      {deleting ? 'أكد إزالة التمرين' : 'إزالة من البرنامج'}
    </Action>}
  </FormBox>;
}

function TrainingReport({ target, state, commit, close, today, plan }) {
  const session = trainingTargets(state, target.date, plan);
  const previous = state.logs?.find(log => log.day === target.date);
  const [actual, setActual] = useState(() => Object.fromEntries((previous?.exercises ?? []).map(item => [item.id,
    { performed: item.performed, reps: item.actualReps, kg: item.actualKg }])));
  const patch = (id, values) => setActual(current => ({ ...current, [id]: { ...current[id], ...values } }));
  const reachedMinimum = session.exercises.some(item => item.minimumSets != null) && session.exercises.every(item =>
    valueOf(actual[item.id]?.performed ?? 0) >= (item.minimumSets ?? item.sets)) && !session.exercises.every(item => valueOf(actual[item.id]?.performed ?? 0) >= item.sets);
  const submit = (closeAtMinimum = false) => commit(current => recordTraining(current, {
    day: target.date, today, plan, closeAtMinimum, actual: Object.fromEntries(Object.entries(actual).map(([id, row]) => [id, {
      performed: valueOf(row.performed ?? 0), reps: row.reps ? valueOf(row.reps) : undefined, kg: row.kg === '' || row.kg == null ? undefined : valueOf(row.kg),
    }])),
  }), close, closeAtMinimum ? 'حُفظت الحصة عند الحد الأدنى.' : 'حُفظت الحصة.');
  return <FormBox title={target.needsReview ? 'ما الذي أنجزته في الحصة السابقة؟' : 'سجّل الحصة'} onSubmit={() => submit()}>
    <p className="routine-muted">{dateText(target.date, today)}{session.deload ? ' · أسبوع تخفيف' : ''}</p>
    {session.exercises.map(item => <fieldset className="routine-exercise" key={item.id}>
      <legend>{item.name}</legend><span className="routine-muted">{num(item.sets)} مجموعات × {num(item.reps)} تكرارات{item.kg != null ? ` · ${num(item.kg)} كجم` : ''}</span>
      {(item.minimumSets != null || item.maximumSets > item.sets) && <small className="routine-muted">{limitsText(item.minimumSets, item.maximumSets === item.sets ? null : item.maximumSets)}</small>}
      <div className="routine-grid">
        <Field label="المجموعات المنجزة"><Numeric value={actual[item.id]?.performed ?? 0} max={item.maximumSets ?? item.sets} onChange={performed => patch(item.id, { performed })} /></Field>
        <Action secondary icon={Check} onClick={() => patch(item.id, { performed: item.sets })}>أتممت الهدف</Action>
      </div>
      <details className="routine-disclosure"><summary className="routine-summary-icon"><Pencil size={17} aria-hidden="true" />تكرارات ووزن فعليان</summary><div className="routine-grid">
        <Field label="التكرارات"><Numeric value={actual[item.id]?.reps} onChange={reps => patch(item.id, { reps })} min={1} max={300} required={false} /></Field>
        <Field label="الوزن بالكيلو"><Numeric value={actual[item.id]?.kg} onChange={kg => patch(item.id, { kg })} max={1500} step={0.01} required={false} /></Field>
      </div></details>
    </fieldset>)}
    {!!session.exercises.length && <FormActions close={close} label="حفظ الحصة" icons />}
    {reachedMinimum && <Action secondary icon={Check} onClick={() => submit(true)}>اكتفِ بالحد الأدنى</Action>}
    {!previous?.exercises.some(item => item.performed) && <Action secondary icon={Pause} onClick={() => commit(current => recordTraining(current, {
      day: target.date, today, plan, skipped: true,
    }), close, 'تمت مراجعة الحصة.')}>لم أبدأ الحصة</Action>}
  </FormBox>;
}

function TrainingPage({ state, commit, today, plan, now, headerAddSlot, status }) {
  const [editing, setEditing] = useState(null);
  const [reviewDate, setReviewDate] = useState(null);
  const settings = state.settings;
  const sharedPlan = state.sharedPlan === true;
  const exercises = state.exercises ?? [];
  const target = trainingOccurrence(state, today, plan);
  const session = target && trainingTargets(state, target.date, plan);
  const rhythm = trainingRhythm(state, today, plan);
  const previous = trainingCheckIn(state, today, plan);
  const latest = state.logs?.at(-1);
  const showToday = (target?.date === today && (exercises.length || !rhythm)) || state.logs?.some(log => log.day === today);
  const weekly = trainingWeekProgress(state, today, plan?.weekStart);
  const rhythmMessage = rhythm?.status === 'goal' ? 'بلغت هدف الحصص.' : rhythm?.status === 'rest' ? 'وقفة اليوم.' :
    rhythm?.status === 'recovery' ? 'وقت التعافي.' : rhythm?.status === 'upcoming' ? 'لم تبدأ الخطة بعد.' : '';
  const close = () => setEditing(null);
  return <>
    {settings && !sharedPlan && <HeaderAdd slot={headerAddSlot} label="إضافة تمرين" aria-haspopup="dialog"
      disabled={Boolean(editing && editing !== 'new')} onClick={() => setEditing('new')} />}
    {editing !== 'new' && status}
    <header className="routine-title" data-tour="training-heading">
      {!sharedPlan && !editing && (settings ? <IconButton className="icon-button screen-tool" title="إعداد البرنامج" onClick={() => setEditing('settings')}><Settings2 size={19} aria-hidden="true" /></IconButton> :
        <Action icon={Settings2} onClick={() => setEditing('settings')}>إعداد البرنامج</Action>)}
    </header>
    {editing === 'settings' && <TrainingSettings settings={settings} today={today} close={close} commit={commit} weekStart={plan?.weekStart} />}
    {rhythm && !editing && <div className="routine-rhythm" role="group" aria-label="إيقاع التمرين">
      <span>حصص آخر سبعة أيام</span><strong>{num(rhythm.completed)} من {num(rhythm.target)}</strong>
      {rhythmMessage && <small>{rhythmMessage}{target?.date > today && ` أول يوم متاح ${dateText(target.date, today)}.`}</small>}
    </div>}
    {settings && showToday && !editing && <WorkoutSession key={today} state={state} today={today} plan={plan} now={now} commit={commit} />}
    {settings && !rhythm && target && target.date > today && !showToday && !editing && <div className="routine-card">
      <div className="routine-heading"><div><h2>الحصة القادمة</h2>
        <p>{dateText(target.date, today)} · {slotText(plan, target.date, 'training', settings.anchor)} · {num(settings.minutes)} د</p></div></div>
      <SlotProblem plan={plan} date={target.date} id="training" anchor={settings.anchor} />
      {!!session.exercises.length && <ul className="routine-targets">{session.exercises.map(item => <li key={item.id}>
        <span>{item.name}{item.carry && <small> · أولوية من الحصة السابقة</small>}
          {(item.minimumSets != null || item.maximumSets > item.sets) && <small className="routine-limits">{limitsText(item.minimumSets, item.maximumSets === item.sets ? null : item.maximumSets)}</small>}</span>
        <strong>{num(item.sets)} × {num(item.reps)}</strong>
      </li>)}</ul>}
      {session.deload && <small className="routine-muted">أسبوع {num(session.week)} · تخفيف</small>}
      {!session.exercises.length && <p className="routine-muted">أضف تمارين لهذه الحصة.</p>}
    </div>}
    {previous && !editing && <div className="routine-history-review">
      <Action secondary icon={History} aria-expanded={reviewDate === previous.date} onClick={() => setReviewDate(reviewDate === previous.date ? null : previous.date)}>
        مراجعة الحصة السابقة · اختياري
      </Action>
      {reviewDate === previous.date && <TrainingReport key={previous.date} target={previous} state={state} commit={commit}
        close={() => setReviewDate(null)} today={today} plan={plan} />}
    </div>}
    {settings && !sharedPlan && editing !== 'settings' && <section className="routine-card">
      <h2>تمارين البرنامج</h2>
      {!exercises.length && <p className="routine-muted">لا توجد تمارين في البرنامج.</p>}
      {exercises.map(item => editing === item.id ? <ExerciseSettings key={item.id} item={item} days={rhythm ? undefined : settings.days} close={close} commit={commit} weekStart={plan?.weekStart} /> :
        <div className="routine-log" key={item.id}><div><strong>{item.name}</strong><small>{num(item.sets)} × {num(item.reps)}{item.kg != null ? ` · ${num(item.kg)} كجم` : ''}</small></div>
          <IconButton title={`تعديل ${item.name}`} onClick={() => setEditing(item.id)}><Pencil size={18} aria-hidden="true" /></IconButton></div>)}
    </section>}
    {settings && !sharedPlan && editing === 'new' && <Sheet title="تمرين جديد" close={close} className="routine-form-sheet">
      {status}<ExerciseSettings days={rhythm ? undefined : settings.days} commit={commit} close={close} weekStart={plan?.weekStart} inSheet />
    </Sheet>}
    {!editing && weekly.rows.length > 0 && <details className="routine-card routine-disclosure routine-history"><summary className="routine-summary-icon"><Target size={17} aria-hidden="true" />{rhythm ? 'توزيع الحركة في آخر سبعة أيام' : 'توزيع الحركة هذا الأسبوع'}</summary>
      <p className="routine-muted">{num(weekly.visits)} حصص لها مجموعات مسجّلة</p>
      {weekly.rows.map(row => <div className="routine-log" key={row.id}><div><strong>{movementNames[row.id]}</strong>
        <small>الحد الأدنى {num(row.minimum)} · الهدف {num(row.goal)} · السقف {num(row.maximum)}</small></div>
        <strong>{num(row.actual)} مجموعات مسجّلة</strong></div>)}
    </details>}
    {latest && !editing && <details className="routine-card routine-disclosure routine-history"><summary className="routine-summary-icon"><History size={17} aria-hidden="true" />سجل الحصص</summary>
      {state.logs.slice(-10).reverse().map(entry => <div className="routine-log" key={entry.day}><span>{dateText(entry.day, today)}</span>
        <strong>{entry.skipped ? 'لم تبدأ' : `${num(entry.exercises.reduce((sum, item) => sum + (item.performed ?? 0), 0))} مجموعات منجزة`}</strong></div>)}
      <Action secondary icon={Undo2} onClick={() => commit(undoTraining, null, 'تراجعت عن تسجيل الحصة الأخيرة.')}>تراجع عن آخر تسجيل</Action>
    </details>}
  </>;
}

function HabitSettings({ item, today, commit, close, weekStart, inSheet = false }) {
  const [form, setForm] = useState(() => ({ id: createId(), name: '', kind: 'build', startsOn: today, days: allDays,
    anchor: null, minutes: 10, unit: 'check', target: 1, direction: 'increase', ...item, ...item?.plans?.at(-1) }));
  const [archiving, setArchiving] = useState(false);
  const patch = values => setForm(current => ({ ...current, ...values }));
  const reducing = form.unit !== 'check' && form.direction === 'reduce';
  const limit = form.unit === 'count' ? 10000 : 1440;
  return <FormBox title={inSheet ? undefined : item ? 'تعديل العادة' : 'عادة جديدة'} onSubmit={() => commit(current => saveHabit(current, {
    ...form, anchor: cleanAnchor(form.anchor), minutes: valueOf(form.minutes), target: valueOf(form.target),
    minimum: optionalNumber(form.minimum), maximum: optionalNumber(form.maximum),
  }, today), close, item ? 'حُفظ التعديل للأيام القادمة.' : 'أُضيفت العادة.')}>
    <Field label="اسم العادة"><input value={form.name} onChange={event => patch({ name: event.target.value })} maxLength={90} required /></Field>
    <div className="routine-help-title"><strong>طريقة المتابعة</strong></div>
    <div className="routine-grid">
      <Field label="النوع"><select value={form.kind} onChange={event => patch({ kind: event.target.value })}>
        <option value="build">عادة أبنيها</option><option value="avoid">عادة أتجنّبها</option>
      </select></Field>
      <Field label="الهدف"><select value={form.unit} onChange={event => patch({ unit: event.target.value })}>
        <option value="check">تسجيل الإنجاز</option><option value="count">بالعدد</option><option value="minutes">بالدقائق</option>
      </select></Field>
      {form.unit !== 'check' && <Field label="الاتجاه"><select value={form.direction} onChange={event => patch({ direction: event.target.value })}>
        <option value="increase">أزيد هذا المقدار</option><option value="reduce">أقلّل هذا المقدار</option>
      </select></Field>}
      {form.unit !== 'check' && <Field label={form.unit === 'count' ? 'العدد المطلوب' : 'الدقائق المطلوبة'}>
        <Numeric value={form.target} min={reducing ? 0 : 1} max={limit} onChange={target => patch({ target })} />
      </Field>}
    </div>
    {form.unit !== 'check' && <LimitsFields minimum={form.minimum} maximum={form.maximum} target={form.target} change={patch}
      unit={form.unit === 'count' ? 'عدد' : 'دقائق'} limit={limit} reducing={reducing} />}
    <details className="routine-disclosure"><summary className="routine-options routine-summary-icon"><CalendarClock size={17} aria-hidden="true" /><span>الأيام والموعد</span>
      <small>{form.days.length === allDays.length ? 'كل يوم' : `${num(form.days.length)} أيام`} · {anchorText(form.anchor)}</small></summary>
      <div className="routine-form"><Recurrence form={form} patch={patch} weekStart={weekStart} optional />
        {form.anchor && <Field label="مدة الفترة المحجوزة"><Numeric value={form.minutes ?? 10} onChange={minutes => patch({ minutes })} min={1} max={360} /></Field>}
      </div></details>
    <FormActions close={close} icons />
    {item && <Action secondary icon={Archive} onClick={() => archiving ? commit(current => archiveHabit(current, item.id, today), close, 'أوقفت العادة وأبقيت سجلها.') : setArchiving(true)}>
      {archiving ? 'أكد إيقاف العادة' : 'إيقاف العادة'}
    </Action>}
  </FormBox>;
}

function HabitCard({ item, state, today, day, plan, record, edit }) {
  const [custom, setCustom] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const progress = habitProgress(state, item, day);
  const streak = habitStreak(state, item, today);
  const rows = (state.logs ?? []).filter(log => log.id === item.id).sort((first, second) => second.day.localeCompare(first.day)).slice(0, 10);
  const canLog = !!progress.settings && day <= today;
  const canEdit = Boolean(edit);
  const canUndo = progress.entries.length > 0 || progress.resting || progress.confirmed;
  const label = progress.unit === 'minutes' ? ' د' : '';
  const reducing = progress.direction === 'reduce';
  const barMaximum = Math.max(1, reducing ? progress.maximum ?? progress.target : progress.target);
  const detail = progress.resting ? 'راحة' : progress.completed ? 'مكتملة' : !progress.settings ? 'خارج أيام هذه العادة' :
    progress.unit === 'check' ? 'تنتظر التسجيل' : reducing ? `سجّلت ${num(progress.total)}${label} · الهدف حتى ${num(progress.target)}${label}` : `${num(progress.total)} من ${num(progress.target)}${label}`;
  const change = (type, amount, close) => { if (!record({ id: item.id, day, today, type, amount })) close?.(); };
  return <article className="routine-card" aria-label={item.name}>
    <div className="routine-heading"><p>{detail}</p>
      {(canEdit || canLog || rows.length > 0) && <ActionMenu label="خيارات العادة" icon="settings">
        {canEdit && <Action secondary icon={Pencil} aria-label={`تعديل ${item.name}`} onClick={edit}>تعديل</Action>}
        {canLog && progress.unit !== 'check' && <Action secondary icon={Pencil} onClick={() => setCustom(custom == null ? '' : null)}>مقدار آخر</Action>}
        {canLog && canUndo && <Action secondary icon={Undo2} onClick={() => change('undo')}>
          {progress.confirmed && !progress.resting ? 'تراجع عن التأكيد' : 'تراجع'}</Action>}
        {canLog && <Action secondary icon={progress.resting ? Undo2 : Pause} onClick={() => change('rest')}>
          {progress.resting ? 'إلغاء الراحة' : 'راحة'}</Action>}
        {rows.length > 0 && <Action secondary icon={History} onClick={() => setHistoryOpen(!historyOpen)}>
          {historyOpen ? 'إخفاء السجل' : 'السجل'}</Action>}
      </ActionMenu>}
    </div>
    {item.notes && <p className="habit-notes" dir="auto">{item.notes}</p>}
    {progress.settings?.anchor && <SlotProblem plan={plan} date={day} id={`habit-${item.id}-${progress.settings.from}`} anchor={progress.settings.anchor} />}
    {progress.settings && progress.unit !== 'check' && <progress className="routine-progress" data-direction={progress.direction} max={barMaximum}
      value={Math.min(progress.total, barMaximum)} aria-label={reducing ? `المقدار المسجّل في ${item.name}` : `تقدّم ${item.name}`} />}
    {progress.exceeded ? <p className="routine-muted">المقدار المسجّل {num(progress.total)}{label} · السقف {num(progress.maximum)}{label}</p> :
      progress.reachedMinimum && !progress.completed && <p className="routine-muted">بلغت الحد الأدنى · {num(progress.minimum)}{label}</p>}
    {reducing && progress.confirmed && !progress.resting && <p className="routine-muted">أكّدت مقدارك · {num(progress.total)}{label}</p>}
    {streak > 0 && <p className="routine-streak">{num(streak)} {streak === 1 ? 'يوم' : 'أيام'} متتالية</p>}
    {canLog && <div className="routine-actions routine-main-actions">
      {progress.unit === 'check' ? <Action icon={progress.completed ? Undo2 : Check} onClick={() => change('toggle')}>{progress.completed ? 'إلغاء الإنجاز' : item.kind === 'avoid' ? 'تجنّبتها' : 'أنجزت'}</Action> : <>
        <Action aria-label={`+${num(1)}`} onClick={() => change('add', 1)}><bdi className="routine-increment" dir="ltr"><Plus size={17} aria-hidden="true" />{num(1)}</bdi></Action>
        <Action secondary aria-label={`+${num(5)}`} onClick={() => change('add', 5)}><bdi className="routine-increment" dir="ltr"><Plus size={17} aria-hidden="true" />{num(5)}</bdi></Action>
        {reducing && !progress.resting && !progress.confirmed && <><Action secondary icon={Check} onClick={() => change('confirm')}>أكّد مقدار اليوم</Action>
          </>}
      </>}
    </div>}
    {canLog && custom != null && <form className="routine-form" onSubmit={event => { event.preventDefault(); change('add', valueOf(custom), () => setCustom(null)); }}>
      <Field label={progress.unit === 'minutes' ? 'الدقائق المنجزة' : 'العدد المنجز'}>
        <Numeric value={custom} min={1} max={progress.unit === 'minutes' ? 1440 : 10000} onChange={setCustom} />
      </Field><FormActions close={() => setCustom(null)} label="سجّل" icons />
    </form>}
    {rows.length > 0 && historyOpen && <section aria-label="السجل">
      {rows.map(log => <div className="routine-log" key={log.day}><span>{dateText(log.day, today)}</span>
        <strong>{log.resting ? 'راحة' : log.unit === 'check' ? 'إنجاز' : log.direction === 'reduce' ?
          `${num(log.entries.reduce((sum, value) => sum + value, 0))} · هدف حتى ${num(log.target)}${log.confirmed ? '' : ' · بانتظار التأكيد'}` :
          `${num(log.entries.reduce((sum, value) => sum + value, 0))} من ${num(log.target)}`}</strong>
      </div>)}
    </section>}
  </article>;
}

export function HabitTracking({ item, state, day: initialDay, today, plan, close, record, edit, updateLegacy }) {
  const [day, setDay] = useState(initialDay);
  const [error, setError] = useState('');
  const [legacyEdit, setLegacyEdit] = useState(false);
  const change = props => {
    const problem = record(props) || '';
    setError(problem);
    return problem;
  };
  const commit = (operation, finish) => {
    try { updateLegacy(operation); finish?.(); return null; }
    catch (problem) { setError(problem.message); return problem.message; }
  };
  const canEditLegacy = updateLegacy && !item.simple && (!item.endedOn || item.endedOn > today);
  return <Sheet title={item.name} close={close} className="habit-tracking-sheet"
>
    {legacyEdit ? <HabitSettings item={item} today={today} commit={commit} close={() => setLegacyEdit(false)} weekStart={plan?.weekStart} inSheet /> : <>
      <div className="routine-days">
        <IconButton title="اليوم السابق" onClick={() => { setDay(shiftRoutineDate(day, -1)); setError(''); }}><ChevronRight size={18} aria-hidden="true" /></IconButton>
        <span>{day === today ? 'اليوم' : dateText(day, today)}</span>
        <IconButton title="اليوم التالي" disabled={day >= today} onClick={() => { setDay(shiftRoutineDate(day, 1)); setError(''); }}><ChevronLeft size={18} aria-hidden="true" /></IconButton>
      </div>
      <HabitCard key={day} item={item} state={state} day={day} today={today} plan={plan} record={change} edit={canEditLegacy ? () => setLegacyEdit(true) : edit} />
    </>}
    {error && <p className="routine-error" role="alert">{error}</p>}
  </Sheet>;
}

export default function Routines({ mode, state, update, today, plan, now, embedded = false, headerAddSlot, quranSelection }) {
  const [notice, setNotice] = useState(null);
  const data = state?.[mode] ?? {};
  const commit = (change, finish, message) => {
    try {
      update(current => {
        return { ...current, [mode]: change(current?.[mode] ?? {}) };
      });
      setNotice(message ? { text: message } : null);
      finish?.();
      return null;
    } catch (error) {
      const text = error?.message || 'تعذّر الحفظ.';
      setNotice({ text, error: true });
      return text;
    }
  };
  const Body = { quran: QuranPage, training: TrainingPage }[mode];
  if (!Body) return null;
  const status = notice && <div className={notice.error ? 'routine-notice routine-error' : 'routine-notice'} role={notice.error ? 'alert' : 'status'}>
    {notice.text}<button type="button" onClick={() => setNotice(null)} aria-label="إغلاق التنبيه">×</button>
  </div>;
  return <section className="routine-page" dir="rtl">
    {mode !== 'training' && status}<Body key={mode} state={data} today={today} commit={commit} plan={plan} now={now} embedded={embedded}
      headerAddSlot={headerAddSlot} status={status} quranSelection={quranSelection} />
  </section>;
}
