import { useState } from 'react';
import { Clock3, LayoutGrid, LockKeyhole, Moon, SlidersHorizontal, Trash2 } from 'lucide-react';
import { ActionIcon, DaysPicker, Field, Header, HeaderAdd, IconButton, Sheet } from './components.jsx';
import { PeriodCategoryChips, PeriodRepeatPicker, RelativePeriodForm } from './RelativePeriodForm.jsx';
import { ScheduleChoices, SchedulePicker } from './SchedulePicker.jsx';
import { clockLabel, defaultMuhasaba, defaultSettings, linkedPeriods, periodReferences, prayerScheduleForDay, previewBlockTimes, reflowPeriodAppointments, reviewPeriodPlacement, shiftDate, weekday } from './schedule.mjs';
import { blockNames, cities, cityLocation, dateLabel, id, localDay, mins, names, palette, prayerNames } from './state.mjs';
import { calendarPeriodClocks } from './period-preview.mjs';
import { planningProfile } from './profile.mjs';
import './setup.css';

const methods = [['UmmAlQura', 'أم القرى'], ['MuslimWorldLeague', 'رابطة العالم الإسلامي'], ['Egyptian', 'الهيئة المصرية'],
  ['NorthAmerica', 'أمريكا الشمالية'], ['Dubai', 'دبي'], ['Kuwait', 'الكويت'], ['Qatar', 'قطر'], ['Karachi', 'كراتشي'], ['Singapore', 'سنغافورة']];
const prayers = Object.keys(prayerNames).filter(key => key !== 'sunrise');
const nightNames = { nightStart: 'بداية الليل', quarter: 'بداية الربع الثاني من الليل', half: 'منتصف الليل الشرعي',
  lastThird: 'بداية الثلث الأخير', thirdQuarter: 'بداية الربع الرابع من الليل', nightEnd: 'نهاية الليل' };
const allDays = [0, 1, 2, 3, 4, 5, 6];
const timeString = (value, references = []) => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return clockLabel(value);
  const name = value?.period != null
    ? `${value.edge === 'end' ? 'نهاية' : 'بداية'} ${references.find(period => String(period.id) === String(value.period))?.title || 'الفترة المرتبطة'}`
    : value?.edge === 'end' ? `نهاية فترة ${prayerNames[value.prayer]}` : nightNames[value?.night] ?? prayerNames[value?.prayer];
  return value?.offset ? `${value.offset < 0 ? 'قبل' : 'بعد'} ${name} بـ${mins(Math.abs(value.offset))}` : name;
};
const genericZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
function previewDay(settings, window, referenceDay) {
  if (window.startsOn && window.startsOn === window.endsOn) return window.startsOn;
  const allowedDays = window.days ?? (window.kind === 'work' ? settings.workDays : undefined);
  if (!allowedDays?.length) return referenceDay;
  return Array.from({ length: 7 }, (_, index) => shiftDate(referenceDay, index))
    .find(day => allowedDays.includes(weekday(day))) ?? referenceDay;
}

function TimePreview({ preview }) {
  if (preview.reason === 'anchor-unavailable') return <p className="muted setup-time-preview">تحتاج هذه الفترة إلى مواقيت صلاة متاحة للمدينة.</p>;
  if (preview.reason === 'linked-period-unavailable') return <p className="muted setup-time-preview">الفترة المرجعية غير متاحة في هذا اليوم.</p>;
  if (preview.reason === 'period-cycle') return <p className="muted setup-time-preview">هذا الربط يجعل كل فترة تعتمد على الأخرى.</p>;
  if (preview.reason) return <p className="muted setup-time-preview">تحقّق من ترتيب البداية والنهاية.</p>;
  if (preview.skipped) return <p className="muted setup-time-preview">الفترة غير متاحة اليوم.</p>;
  return <p className="muted setup-time-preview"><Clock3 size={16} />
    <bdi dir="ltr">{clockLabel(preview.start)}–{clockLabel(preview.end)}</bdi>
    <span>{preview.end >= 1440 && preview.start < 1440 ? 'إلى اليوم التالي' : mins(preview.end - preview.start)}</span></p>;
}

function MuhasabaSetting({ settings, update }) {
  const reflection = { ...defaultMuhasaba, ...settings.muhasaba };
  return <details className="setup-reflection">
    <summary>{reflection.enabled ? `محاسبة القيام · قبل الفجر بـ${mins(reflection.beforeFajr)}` : 'محاسبة القيام'}</summary>
    {settings.location ? <div className="stack detail-fields">
      <label className="check-line"><input type="checkbox" checked={reflection.enabled}
        onChange={event => update({ ...reflection, enabled: event.target.checked })} />أضف المحاسبة قبل الفجر</label>
      {reflection.enabled && <>
        <div className="form-grid">
          <Field label="كم دقيقة قبل الفجر؟"><input inputMode="numeric" type="number" min="5" max="180" required value={reflection.beforeFajr}
            onChange={event => update({ ...reflection, beforeFajr: Number(event.target.value) })} /></Field>
          <Field label="مدّة المحاسبة بالدقائق"><input inputMode="numeric" type="number" min="5" max={Math.min(30, Math.max(5, reflection.beforeFajr))} required value={reflection.minutes}
            onChange={event => update({ ...reflection, minutes: Number(event.target.value) })} /></Field>
        </div>
      </>}
    </div> : <p className="muted detail-fields">اختر المدينة لحساب الوقت قبل الفجر.</p>}
  </details>;
}

function customLocation(value) {
  return value ?? { key: 'custom', title: '', latitude: '', longitude: '', timeZone: genericZone(), method: 'MuslimWorldLeague' };
}

export function validLocation(value) {
  if (!value) return true;
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }); } catch { return false; }
  return !!String(value.title ?? '').trim() && String(value.latitude ?? '').trim() !== '' && String(value.longitude ?? '').trim() !== '' &&
    Number.isFinite(Number(value.latitude)) && Math.abs(Number(value.latitude)) <= 90 &&
    Number.isFinite(Number(value.longitude)) && Math.abs(Number(value.longitude)) <= 180;
}

export function LocationFields({ value, update }) {
  return <>
    <Field label="المدينة ومواقيت الصلاة"><select value={value?.key ?? ''} onChange={event => {
      const key = event.target.value;
      update(key === 'custom' ? customLocation(value && { ...value, key: 'custom' }) : cityLocation(key));
    }}><option value="">اختر مدينة</option>
      {value?.key === 'device' && <option value="device">{value.title}</option>}
      {cities.map(([key, name]) => <option key={key} value={key}>{name}</option>)}<option value="custom">مدينة أخرى</option></select></Field>
    {value?.key === 'custom' && <div className="form-grid">
      <Field label="اسم المدينة"><input value={value.title} onChange={event => update({ ...value, title: event.target.value })} /></Field>
      <Field label="المنطقة الزمنية"><input dir="ltr" value={value.timeZone} onChange={event => update({ ...value, timeZone: event.target.value.trim() })} /></Field>
      <Field label="خط العرض"><input type="number" step="any" min="-90" max="90" value={value.latitude} onChange={event => update({ ...value, latitude: event.target.value })} /></Field>
      <Field label="خط الطول"><input type="number" step="any" min="-180" max="180" value={value.longitude} onChange={event => update({ ...value, longitude: event.target.value })} /></Field>
    </div>}
    {value && <details><summary>حساب مواقيت الصلاة</summary><Field label="طريقة حساب المواقيت"><select value={value.method} onChange={event => update({ ...value, method: event.target.value })}>
      {methods.map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select></Field></details>}
  </>;
}

function WeekFields({ value, update }) {
  return <>
    <Field label="أول يوم في الأسبوع"><select value={value.weekStart} onChange={event => update({ ...value, weekStart: Number(event.target.value) })}>
      {names.map((name, day) => <option key={day} value={day}>{name}</option>)}
    </select></Field>
    <DaysPicker label="أيام العمل" names={names} days={value.workDays} start={value.weekStart} update={workDays => update({ ...value, workDays })} />
  </>;
}

function TimeAnchorPicker({ label, value, update, location, fixedFallback, references, duration, updateDuration, children }) {
  const [editing, setEditing] = useState(null);
  const anchor = value?.period != null ? `period-${value.edge === 'end' ? 'end' : 'start'}:${value.period}`
    : value?.night ? `night:${value.night}` : value?.prayer ? `${value.edge === 'end' ? 'prayerEnd' : 'prayer'}:${value.prayer}` : 'clock';
  const mode = duration ? 'duration' : anchor;
  const fixed = mode === 'clock';
  const clockOption = Number.isFinite(fixedFallback) ? clockLabel(fixedFallback % 1440) : '08:00';
  const clockValue = typeof value === 'number' ? clockLabel(value % 1440) : value;
  const groups = [
    { options: [{ value: 'clock', label: 'ساعة محددة' }, ...(updateDuration ? [{ value: 'duration', label: 'مدة بالدقائق' }] : [])] },
    { label: 'الصلاة', options: [...Object.entries(prayerNames).map(([key, name]) =>
      ({ value: `prayer:${key}`, label: name, disabled: !location })), ...prayers.map(key =>
      ({ value: `prayerEnd:${key}`, label: `نهاية فترة ${prayerNames[key]}`, disabled: !location }))] },
    { label: 'الفترات الموجودة', options: references.flatMap(period => [
      { value: `period-start:${period.id}`, label: `بداية ${period.title}` },
      { value: `period-end:${period.id}`, label: `نهاية ${period.title}` },
    ]) },
    { label: 'أرباع الليل', options: Object.entries(nightNames).map(([key, name]) => ({ value: `night:${key}`, label: name, disabled: !location })) },
  ];
  const valueLabel = mode === 'duration' ? `بعد ${mins(duration)}` : timeString(value, references) ?? 'اختيار';
  return <SchedulePicker label={label} valueLabel={valueLabel}>{close => <>
    {(fixed || mode === 'duration') && <div className="period-picker-input">
      {fixed ? <Field label={`الساعة، ${label}`}><input type="time" value={clockValue ?? ''} required
        onChange={event => update(event.target.value)} /></Field> :
        <Field label="المدة بالدقائق"><input type="number" min="1" max="1440" inputMode="numeric" value={editing ?? duration}
          onChange={event => { setEditing(event.target.value); }} /></Field>}
      <button className="button button-primary" type="button" disabled={fixed ? !clockValue :
        !(Number(editing ?? duration) >= 1 && Number(editing ?? duration) <= 1440 && Number.isInteger(Number(editing ?? duration)))} onClick={() => {
        if (mode === 'duration' && editing !== null) updateDuration(Number(editing));
        setEditing(null); close();
      }}>تم</button>
    </div>}
    <ScheduleChoices groups={groups} value={mode} choose={key => {
      setEditing(null);
      if (key === 'duration') { if (mode !== 'duration') updateDuration(60); return; }
      if (key === 'clock') { if (mode !== 'clock') update(clockOption); return; }
      if (key !== mode) {
        const [type, ...parts] = key.split(':');
        const name = parts.join(':');
        update(type === 'period-start' || type === 'period-end' ? { period: name, edge: type === 'period-end' ? 'end' : 'start', offset: 0 }
          : type === 'prayerEnd' ? { prayer: name, edge: 'end' } : { [type]: name });
      }
      close();
    }} />
    {children}
  </>}</SchedulePicker>;
}

export function BlockForm({ original, categories, location, close, save, remove, recurring = false, weekStart = 6,
  settings = { location, workDays: allDays }, referenceDay = localDay(settings) }) {
  const [value, setValue] = useState(original ?? { id: id(), title: '', kind: 'free',
    start: settings.location ? { prayer: 'fajr', edge: 'end' } : '08:00',
    end: settings.location ? { prayer: 'fajr', edge: 'end', offset: 60 } : '09:00', categoryIds: [], fallback: false,
    ...(recurring && { days: [weekday(referenceDay)] }) });
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [repeat, setRepeat] = useState(original?.followPeriodDays ? 'reference' : original?.repeatBasis ??
    (original?.days?.length === 7 ? 'all' : 'custom'));
  const allowed = ['free', 'work', 'study', 'family'].includes(value.kind);
  const linkedIds = value.categoryIds ?? [];
  const date = recurring ? previewDay(settings, value, referenceDay) : referenceDay;
  const preview = previewBlockTimes(date, value, settings);
  const patch = fields => { setValue(item => ({ ...item, ...fields })); setError(''); };
  const references = referencePeriods(settings, date, value.id, recurring);
  const repeatOptions = [{ value: 'custom', label: 'أيام محددة' }, { value: 'all', label: 'كل يوم' },
    ...(settings.workDays.length ? [{ value: 'work', label: 'أيام العمل' }] : []),
    ...(settings.workDays.length < 7 ? [{ value: 'rest', label: 'أيام الراحة' }] : []),
    ...(periodReferences(value).length || repeat === 'reference' ? [{ value: 'reference', label: 'أيام الفترة المرتبطة' }] : [])];
  function chooseDays(mode) {
    setRepeat(mode);
    const days = mode === 'all' ? allDays : mode === 'work' ? settings.workDays : mode === 'rest'
      ? allDays.filter(day => !settings.workDays.includes(day)) : value.days;
    patch({ days: mode === 'reference' ? undefined : days, followPeriodDays: mode === 'reference' || undefined,
      repeatBasis: ['work', 'rest'].includes(mode) ? mode : undefined });
  }
  function submit(event) {
    event.preventDefault();
    if (!value.title.trim()) { setError('أدخل اسم الفترة.'); return; }
    if (recurring && value.days?.length === 0) { setError('اختر يومًا واحدًا على الأقل.'); return; }
    if (preview.reason && changedPeriodTime(original, value)) { setError(periodMessage(preview)); return; }
    const problem = save({ ...value, title: value.title.trim(), categoryIds: allowed ? linkedIds : [] }, null);
    if (problem) setError(problem);
  }
  return <Sheet title={original ? 'تعديل الفترة' : 'فترة جديدة'} close={close} className="relative-period-sheet" onSubmit={submit}
    footer={<div className="actions relative-period-footer"><button className="button button-primary" type="submit"><ActionIcon action="save" />حفظ الفترة</button>
      {remove && <button className="button button-quiet relative-period-delete" type="button" aria-label={confirm ? 'تأكيد الحذف' : 'حذف الفترة'}
        onClick={() => confirm ? setError(remove() || '') : setConfirm(true)}><Trash2 size={16} aria-hidden="true" />{confirm && 'تأكيد الحذف'}</button>}</div>}>
    <div className="relative-period-fields">
      <Field label="اسم الفترة"><input required value={value.title} placeholder="مثل جلسة قراءة" maxLength={80} dir="auto"
        onChange={event => patch({ title: event.target.value })} /></Field>
      <div className="schedule-picker-row">
        <TimeAnchorPicker label="البداية" value={value.start} update={start => patch({ start, startFloor: undefined, skipIfEmpty: undefined })}
          location={settings.location} fixedFallback={preview.start} references={references} />
        <TimeAnchorPicker label="النهاية" value={value.end} duration={value.duration}
          updateDuration={duration => patch({ duration })} update={end => patch({ end, duration: undefined,
            skipIfEmpty: undefined, endNextDay: end?.period == null ? value.endNextDay : undefined })}
          location={settings.location} fixedFallback={preview.end} references={references}>
          {!value.duration && value.end?.period == null && (preview.reason === 'invalid-block' || value.endNextDay) && <label className="check-line">
            <input type="checkbox" checked={value.endNextDay === true} onChange={event => patch({ endNextDay: event.target.checked || undefined })} />
            ينتهي في اليوم التالي
          </label>}
        </TimeAnchorPicker>
        <PeriodRepeatPicker repeat={repeat} options={repeatOptions} days={value.days ?? allDays} changeRepeat={chooseDays}
          changeDays={days => patch({ days })} weekStart={weekStart} date={!recurring ? referenceDay : undefined} />
      </div>
      {allowed && <PeriodCategoryChips categories={categories} selected={linkedIds} change={categoryIds => patch({ categoryIds })} />}
      <TimePreview preview={preview} />
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  </Sheet>;
}

const categoryDraft = (today, count) => ({
  id: id(), title: '', startDate: today, days: allDays, split: true, minPart: 15, color: palette[count % palette.length],
});

function CategoryForm({ original, categories, today, weekStart, flexible, close, save, remove }) {
  const [value, setValue] = useState(original ? { startDate: today, days: allDays, minPart: 15, ...original } : categoryDraft(today, categories.length));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const patch = fields => setValue(item => ({ ...item, ...fields }));
  return <Sheet title={original ? 'تعديل الفئة' : 'فئة جديدة'} close={close}><form className="stack" onSubmit={event => {
    event.preventDefault();
    const title = value.title.trim();
    if (!title || !value.days.length) { setError('أدخل اسم الفئة واختر يومًا واحدًا على الأقل.'); return; }
    if (categories.some(category => category.id !== value.id && category.title.trim() === title)) { setError('هذه الفئة موجودة بالفعل.'); return; }
    save({ ...value, title });
  }}>
    <Field label="اسم الفئة"><input autoFocus value={value.title} required maxLength={80} onChange={event => patch({ title: event.target.value })} placeholder="مثل الدراسة أو العمل" /></Field>
    <details><summary>الأيام والفترات</summary><div className="stack detail-fields">
      <Field label="تبدأ من"><input type="date" value={value.startDate} required onChange={event => patch({ startDate: event.target.value })} /></Field>
      <DaysPicker label={flexible && !value.daysOnly ? 'الأيام المفضلة' : 'الأيام المسموحة'} days={value.days} names={names} start={weekStart} update={days => patch({ days })} />
      {flexible && <><label className="check-line"><input type="checkbox" checked={Boolean(value.daysOnly)} onChange={event => patch({ daysOnly: event.target.checked })} />احصر الفئة في هذه الأيام</label>
        <label className="check-line"><input type="checkbox" checked={Boolean(value.linkedOnly)} onChange={event => patch({ linkedOnly: event.target.checked })} />احجز فقط في الفترات المرتبطة بالفئة</label></>}
    </div></details>
    <label className="check-line"><input type="checkbox" checked={value.split} onChange={event => patch({ split: event.target.checked })} />قسّم المهام الطويلة عند الحاجة</label>
    {value.split && <Field label="أقل مدة للجزء بالدقائق"><input type="number" min="5" max="240" required value={value.minPart} onChange={event => patch({ minPart: Number(event.target.value) })} /></Field>}
    <details><summary>حدود الوقت لهذه الفئة</summary><div className="stack detail-fields">
      <Field label="السقف اليومي بالدقائق"><input type="number" min="1" max="1440" value={value.dailyMaxMinutes ?? ''}
        onChange={event => patch({ dailyMaxMinutes: Number(event.target.value) || undefined })} /></Field>
      <Field label="السقف الأسبوعي بالدقائق"><input type="number" min="1" max="10080" value={value.weeklyMaxMinutes ?? ''}
        onChange={event => patch({ weeklyMaxMinutes: Number(event.target.value) || undefined })} /></Field>
    </div></details>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button type="submit" className="button button-primary"><ActionIcon action="save" />حفظ الفئة</button>
      {original && remove && <button type="button" className="button button-danger" onClick={() => confirm ? remove() : setConfirm(true)}><ActionIcon action="remove" />{confirm ? 'تأكيد الحذف' : 'حذف الفئة'}</button>}</div>
  </form></Sheet>;
}

const replace = (list, item) => list.some(entry => entry.id === item.id) ? list.map(entry => entry.id === item.id ? item : entry) : [...list, item];

const scheduleType = (day, workDays) => workDays.includes(day) ? 'work' : 'rest';
const dateForWeekday = (today, day) => shiftDate(today, (day - weekday(today) + 7) % 7);
const matchesWeekday = (entry, day) => !Array.isArray(entry.days) || entry.days.includes(day);

function referencePeriods(settings, date, excludedId, recurring) {
  const catalog = new Map();
  for (const day of recurring ? allDays : [weekday(date)]) {
    const override = !recurring && settings.overrides?.[date];
    const mode = override?.type ?? scheduleType(day, settings.workDays ?? defaultSettings.workDays);
    const entries = (override?.blocks ?? settings.schedules?.[mode] ?? []).filter(entry => matchesWeekday(entry, day));
    const byId = new Map(entries.map(entry => [String(entry.id), entry]));
    const followsActivePeriod = (entry, seen = new Set()) => {
      if (!entry?.followPeriodDays) return !!entry;
      if (seen.has(entry)) return false;
      const visited = new Set([...seen, entry]);
      return periodReferences(entry).every(id => followsActivePeriod(byId.get(id), visited));
    };
    for (const entry of entries) {
      const id = String(entry.id);
      if (id === String(excludedId) || !followsActivePeriod(entry)) continue;
      if (!catalog.has(id)) catalog.set(id, { id, title: entry.title || blockNames[entry.kind] || 'فترة', days: [] });
      catalog.get(id).days.push(day);
    }
  }
  return [...catalog.values()];
}

function placeRecurringPeriod(schedules, value, workDays) {
  const basis = value.repeatBasis;
  const boundToDayType = basis === 'work' || basis === 'rest';
  const types = boundToDayType ? new Set([basis]) : new Set((value.days ?? allDays).map(day => scheduleType(day, workDays)));
  const period = boundToDayType ? { ...value, days: undefined } : value;
  return { ...schedules, ...Object.fromEntries(['work', 'rest'].map(type => [type, types.has(type)
    ? replace(schedules[type] ?? [], period) : (schedules[type] ?? []).filter(entry => entry.id !== value.id)])) };
}

export function withWorkDays(settings, workDays) {
  if (allDays.every(day => workDays.includes(day) === settings.workDays.includes(day))) return settings;
  const pinned = new Map(Object.values(settings.schedules).flat()
    .filter(entry => entry.weekdaysPinned && !entry.repeatBasis).map(entry => [entry.id, entry]));
  let schedules = settings.schedules;
  for (const period of pinned.values()) schedules = placeRecurringPeriod(schedules, period, workDays);
  return { ...settings, workDays, schedules };
}

const compactWeekDays = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

export function WeekSetupSheet({ settings, locationControl, continueToPeriod, close, save }) {
  const [chosen, choose] = useState(undefined);
  const [workDays, setWorkDays] = useState(settings.workDays);
  const [problem, setProblem] = useState('');
  const location = chosen === undefined ? settings.location : chosen;
  const orderedDays = allDays.map(index => (settings.weekStart + index) % 7);
  function submit(event) {
    event.preventDefault();
    if (!location || !validLocation(location)) {
      setProblem('اختر مدينة أو تحقّق من الإحداثيات والمنطقة الزمنية.');
      return;
    }
    setProblem(save({ location, workDays }, continueToPeriod) ?? '');
  }
  return <Sheet title="المدينة وأيام العمل" className="week-setup-sheet" close={close} onSubmit={submit}
    footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />
      {continueToPeriod ? 'احفظ وأضف فترة' : 'حفظ'}</button>}>
    <div className="week-setup-fields">
      <div className="week-setup-location">
        <LocationFields value={location} update={value => { choose(value); setProblem(''); }} />
        {locationControl && <button type="button" className="button button-quiet" disabled={locationControl.pending}
          onClick={() => { choose(undefined); setProblem(''); locationControl.refresh(); }}>
          {locationControl.pending ? 'جارٍ تحديد الموقع…' : 'استخدم موقعي'}</button>}
        {chosen === undefined && locationControl?.error && <small className="muted" role="status">{locationControl.error}</small>}
      </div>
      <fieldset className="day-field">
        <legend>أيام العمل</legend>
        <div className="week-setup-days">
          {orderedDays.map(day => <button type="button" key={day} aria-label={names[day]} aria-pressed={workDays.includes(day)}
            onClick={() => {
              setWorkDays(days => days.includes(day) ? days.filter(value => value !== day) : [...days, day]);
              setProblem('');
            }}>{compactWeekDays[day]}</button>)}
        </div>
      </fieldset>
      {problem && <p role="alert" className="error">{problem}</p>}
    </div>
  </Sheet>;
}

function changedPeriodTime(original, period) {
  return !original || ['start', 'end', 'duration', 'startFloor', 'endNextDay', 'kind', 'repeatBasis', 'days', 'followPeriodDays', 'startsOn', 'endsOn', 'weekdayAnchors'].some(key =>
    JSON.stringify(original[key]) !== JSON.stringify(period[key]));
}

function periodMessage(problem) {
  if (!problem) return '';
  if (problem.reason === 'period-cycle') return 'هذا الربط يجعل الفترات تعتمد على بعضها. اختر فترة مرجعية أخرى.';
  if (problem.reason === 'linked-period-unavailable' || problem.reason === 'linked-period-inactive') {
    return `الفترة المرجعية غير متاحة${problem.date ? ` في ${dateLabel(problem.date, true)}` : ' في اليوم المحدد'}. راجع تكرار الفترتين.`;
  }
  if (problem.reason !== 'overlap') return 'تحقّق من البداية والمدة وفق مواقيت الصلاة.';
  return `تتداخل «${problem.period?.title || 'الفترة'}» مع «${problem.other.title || blockNames[problem.other.kind]}» في ${dateLabel(problem.date, true)}. غيّر البداية أو قلّل المدة.`;
}

export function periodPlacementIssue(state, periodId, from, { today = from, recurring = false } = {}) {
  return periodMessage(reviewPeriodPlacement(planningProfile(state, today), String(periodId), from, recurring ? 366 : 1));
}

export function applyPeriodSettings(state, settings, today, now, categories = state.categories) {
  const next = { ...state, settings, categories };
  const tasks = reflowPeriodAppointments(planningProfile(state, today), planningProfile(next, today), now);
  return { ...next, tasks };
}

export function periodRemovalIssue(settings, periodId, date) {
  const dependent = linkedPeriods(settings, periodId, date)[0];
  return dependent ? `الفترة «${dependent.title || blockNames[dependent.kind] || 'فترة'}» مرتبطة بهذا الوقت. غيّر مرجعها قبل الحذف.` : '';
}

export function PeriodEditor({ state, update, today, close, original, referenceDay = today, onSaved,
  anchorPeriod, anchorSide, now, onLocate, onAddAnother, previousPeriod, weeklyDay, calendarSlot, initialKind }) {
  const { settings, categories } = state;
  const prayer = original?.prayer ?? String(original?.id ?? '').match(/^prayer:(\w+)$/)?.[1];
  const calendarClocks = !original && calendarPeriodClocks(calendarSlot);
  const selected = original?.origin ?? calendarClocks?.day ?? anchorPeriod?.origin ?? referenceDay;
  if (calendarSlot && !original && !calendarClocks) return <Sheet title="فترة جديدة" close={close}>
    <p role="alert" className="error">الوقت المحدد غير صالح. اختر وقتًا آخر من التقويم.</p>
  </Sheet>;
  if (prayers.includes(prayer)) {
    const available = prayerScheduleForDay(selected, settings)?.durations?.[prayer] ?? 45;
    return <Sheet title={`فترة ${prayerNames[prayer]}`} close={close}>
      <span className="definition"><span>الوقت المحجوز للصلاة</span><strong>{mins(available)}</strong></span>
    </Sheet>;
  }
  const override = settings.overrides?.[selected];
  const dayPeriod = original?.origin && override?.blocks?.find(entry => entry.id === original.id);
  const singleDay = Boolean(dayPeriod || !original && anchorPeriod &&
    override?.blocks?.some(entry => String(entry.id) === String(anchorPeriod.id)));
  const mode = scheduleType(weekday(referenceDay), settings.workDays);
  const recurring = original && (settings.schedules[mode]?.find(entry => entry.id === original.id) ??
    Object.values(settings.schedules).flat().find(entry => entry.id === original.id));
  const originalPeriod = dayPeriod ?? (recurring && { ...recurring, days: allDays.filter(day => settings.schedules[scheduleType(day, settings.workDays)]
    .some(entry => entry.id === recurring.id && matchesWeekday(entry, day))) });
  const configure = (current, period, location) => {
    const date = singleDay ? selected : period.startsOn === period.endsOn ? period.startsOn : undefined;
    const existing = current.overrides?.[date];
    if (singleDay || existing?.blocks) {
      const type = existing?.type ?? scheduleType(weekday(date), current.workDays);
      const blocks = existing?.blocks ?? current.schedules[type] ?? [];
      return { ...current, location, overrides: { ...current.overrides, [date]: { ...existing, blocks: replace(blocks, period) } } };
    }
    return { ...current, location, schedules: placeRecurringPeriod(current.schedules, { ...period, weekdaysPinned: true }, current.workDays) };
  };
  function save(value, createdCategory, location = settings.location, { addAnother = false } = {}) {
    const canPlan = ['free', 'work', 'study', 'family'].includes(value.kind);
    const categoryIds = canPlan ? value.categoryIds ?? [] : [];
    const period = { ...value, categoryIds, ...(singleDay && !originalPeriod && { extra: true }) };
    const settingsAfter = configure(settings, period, location);
    if (changedPeriodTime(originalPeriod, period) || location !== settings.location) {
      const dated = singleDay ? selected : period.startsOn && period.startsOn === period.endsOn ? period.startsOn : null;
      const problem = periodPlacementIssue({ ...state, settings: settingsAfter }, period.id, dated ?? today,
        { today, recurring: !dated });
      if (problem) return problem;
    }
    const newCategories = createdCategory ? [createdCategory].flat() : [];
    update(current => applyPeriodSettings(current, configure(current.settings, period, location), today, now,
      newCategories.length ? [...current.categories, ...newCategories] : current.categories));
    onSaved?.(period);
    if (addAnother && onAddAnother) onAddAnother(period);
    else close();
    return '';
  }
  function remove() {
    const problem = periodRemovalIssue(settings, originalPeriod.id, dayPeriod ? selected : undefined);
    if (problem) return problem;
    update(current => {
      const config = current.settings;
      const omit = entries => entries.filter(item => item.id !== originalPeriod.id);
      const cut = ([date, entry]) => [date, (!dayPeriod || date === selected) && entry.blocks ? { ...entry, blocks: omit(entry.blocks) } : entry];
      const settingsAfter = { ...config, overrides: Object.fromEntries(Object.entries(config.overrides).map(cut)),
        schedules: dayPeriod ? config.schedules : Object.fromEntries(Object.entries(config.schedules).map(([type, entries]) => [type, omit(entries)])),
      };
      return applyPeriodSettings(current, settingsAfter, today, now);
    });
    close();
  }
  if (!originalPeriod || originalPeriod.simplePeriod) return <RelativePeriodForm state={state} original={originalPeriod} initialKind={initialKind}
    today={today} now={now} referenceDay={singleDay || anchorPeriod || calendarClocks ? selected : referenceDay} close={close} save={save}
    calendarClocks={calendarClocks}
    canAddAnother={!originalPeriod && !singleDay && !calendarClocks && Boolean(onAddAnother)} previousPeriod={previousPeriod} weeklyDay={weeklyDay}
    remove={originalPeriod ? remove : undefined} anchorPeriod={anchorPeriod} anchorSide={anchorSide} singleDay={singleDay}
    references={referencePeriods(settings, selected, originalPeriod?.id, !singleDay)} validLocation={validLocation}
    locationEditor={(location, setLocation) => <LocationFields value={location} update={setLocation} />} onLocate={onLocate} />;
  return <BlockForm original={originalPeriod} categories={categories} recurring={!dayPeriod} referenceDay={referenceDay} weekStart={settings.weekStart}
    settings={dayPeriod ? settings : { ...settings, overrides: {} }} close={close} save={save} remove={remove} />;
}

function PeriodRows({ entries, prayerTimes, prayerMinutes, open }) {
  const references = entries.map(({ entry }) => entry);
  const timeline = [
    ...(prayerTimes ? prayers.map(key => ({
      key, prayer: true, title: prayerNames[key],
      start: prayerTimes[key], end: prayerTimes[key] + Math.max(1, prayerMinutes?.[key] ?? defaultSettings.prayerMinutes[key]),
    })).filter(item => item.end > item.start) : []),
    ...entries.map(({ entry, preview }) => ({ ...preview, entry, key: entry.id })),
  ].sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));
  if (!timeline.length) return <p className="muted plan-empty">لا توجد فترات</p>;
  return <div className="plan-period-list">{timeline.map(({ key, entry, prayer, title, start, end, reason, skipped }) => {
    const range = !reason && !skipped && <bdi dir="ltr" className="plan-clock">{clockLabel(start)}–{clockLabel(end)}</bdi>;
    if (prayer) return <button className="line-button plan-prayer-row" type="button" key={`prayer:${key}`}
      aria-label={`تعديل فترة ${title}`} onClick={() => open({ id: `prayer:${key}`, prayer: key })}>
      <Moon size={16} aria-hidden="true" /><span>{title}</span>{range}<ActionIcon action="edit" />
    </button>;
    const anchored = typeof entry.start === 'object' || typeof entry.end === 'object';
    return <button key={key} className="line-button plan-period-row" type="button" onClick={() => open(entry)}>
      <span><strong dir="auto">{entry.title}</strong>
        {anchored && <small className="setup-period-time">{[timeString(entry.start, references),
          !entry.duration && timeString(entry.end, references)].filter(Boolean).join(' إلى ')}</small>}
        {(skipped || reason) && <small>{skipped ? 'خارج وقتها اليوم' : reason === 'anchor-unavailable' ? 'مواقيت الصلاة غير متاحة' :
          reason === 'linked-period-inactive' || reason === 'linked-period-unavailable' ? 'الفترة المرجعية غير متاحة اليوم' :
          'وقت البداية أو النهاية غير صالح'}</small>}</span>
      <span className="plan-period-end">{range}{end >= 1440 && start < 1440 && !reason && <small>إلى اليوم التالي</small>}<ActionIcon action="edit" /></span>
    </button>;
  })}</div>;
}

export function PlanSettings({ state, update, today, install, pinWidget, editCategory, setEditCategory, manageAlerts, privacy, headerAddSlot }) {
  const { settings, categories } = state;
  const [selectedDay, setSelectedDay] = useState(weekday(today));
  const [section, setSection] = useState(editCategory ? 'categories' : 'periods');
  const [block, setBlock] = useState(null);
  const [week, setWeek] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const referenceDay = dateForWeekday(today, selectedDay);
  const template = { ...settings, overrides: {} };
  const mode = scheduleType(selectedDay, settings.workDays);
  const activeBlocks = settings.schedules[mode].filter(entry => matchesWeekday(entry, selectedDay))
    .map(entry => ({ entry, preview: previewBlockTimes(referenceDay, entry, template) }))
    .filter(({ preview }) => preview.reason !== 'linked-period-inactive');
  const prayerSchedule = settings.location && prayerScheduleForDay(referenceDay, template);
  const updateSettings = fn => update(current => ({ ...current, settings: fn(current.settings) }));
  function openBlock(entry) {
    setBlock({ entry });
  }
  function saveWeek(event) {
    event.preventDefault();
    if (!validLocation(week.location)) { setError('تحقق من الإحداثيات والمنطقة الزمنية واسم المدينة.'); return; }
    updateSettings(value => ({ ...withWorkDays(value, week.workDays), ...week }));
    setWeek(null);
  }
  function openWeek() {
    setWeek({ weekStart: settings.weekStart, workDays: settings.workDays, location: settings.location,
      prayerMinutes: Object.fromEntries(prayers.map(key => [key, Math.max(1, settings.prayerMinutes?.[key] ?? defaultSettings.prayerMinutes[key])])),
      muhasaba: settings.muhasaba, flexibleTime: settings.flexibleTime });
    setError('');
  }
  return <div className="stack screen-wide plan-screen" aria-label="خطتي">
    <HeaderAdd slot={headerAddSlot} label={section === 'periods' ? 'أضف فترة' : 'أضف فئة'} aria-haspopup="dialog"
      onClick={section === 'periods' ? () => openBlock(null) : () => setEditCategory({})} />
    <div className="inline-actions plan-header-actions" role="group" aria-label="أدوات خطتي">
      <IconButton className="icon-button screen-tool" title="تعديل إعدادات الأسبوع" data-help="plan-week" onClick={openWeek}><SlidersHorizontal size={19} aria-hidden="true" /></IconButton>
      {manageAlerts && <IconButton className="icon-button screen-tool" title="إعدادات التنبيهات" onClick={manageAlerts}><ActionIcon action="alerts" /></IconButton>}
      {privacy && <IconButton className="icon-button screen-tool" title="الخصوصية والبيانات" onClick={privacy}><LockKeyhole size={17} aria-hidden="true" /></IconButton>}
      {pinWidget && <IconButton className="icon-button screen-tool" title="أضف ويدجت بيتنا" data-help="plan-widgets" onClick={pinWidget}><LayoutGrid size={18} aria-hidden="true" /></IconButton>}
      {install && <IconButton className="icon-button screen-tool" title="أضف بيتنا إلى الشاشة الرئيسية" onClick={install}><ActionIcon action="install" /></IconButton>}
    </div>
    <div className="segments screen-segments plan-sections" role="group" aria-label="أقسام خطتي">
      {[[ 'periods', 'الفترات', 'calendar' ], [ 'categories', 'الفئات', 'folder' ]].map(([key, label, icon]) =>
        <button type="button" key={key} aria-pressed={section === key} data-help={`plan-${key}`}
          onClick={() => { setSection(key); setMessage(''); }}><ActionIcon action={icon} />{label}</button>)}
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {section === 'periods' && <section className="stack plan-periods">
      <div className="plan-day-picker"><DaysPicker label="يوم من الأسبوع" days={[selectedDay]} names={names} start={settings.weekStart}
        update={days => setSelectedDay(days.at(-1) ?? selectedDay)} /></div>
      <Header className="plan-section-heading" title={dateLabel(referenceDay)} detail={mode === 'work' ? 'يوم عمل' : 'يوم راحة'} />
      {settings.location && <div className="plan-prayer-source"><Moon size={15} aria-hidden="true" />مواقيت الصلاة · <span>{settings.location.title}</span></div>}
      <PeriodRows entries={activeBlocks} prayerTimes={prayerSchedule?.times} prayerMinutes={prayerSchedule?.durations} open={openBlock} />
    </section>}
    {section === 'categories' && <section className="stack" aria-label="فئات المهام">
      {categories.length ? <div className="rows">{categories.map(category => <button className="line-button" type="button" key={category.id} onClick={() => setEditCategory(category)}>
        <span><strong><i className="category-dot" style={{ background: category.color }} />{category.title}</strong><small>{category.startDate && `تبدأ ${dateLabel(category.startDate, true)} · `}{category.split ? 'تقبل التقسيم' : 'وقت متصل'}</small></span>
        <ActionIcon action="edit" />
      </button>)}</div> : <p className="muted plan-empty">لا توجد فئات</p>}
    </section>}
    {editCategory && <CategoryForm original={editCategory.id ? editCategory : null} categories={categories} today={today} weekStart={settings.weekStart} flexible={settings.flexibleTime}
      close={() => setEditCategory(null)} save={item => { update(current => ({ ...current, categories: replace(current.categories, item) })); setEditCategory(null);
        setSection('categories'); setMessage('حُفظت الفئة.'); }}
      remove={editCategory.id && !state.tasks.some(task => task.categoryId === editCategory.id) ? () => {
        update(current => ({ ...current, categories: current.categories.filter(item => item.id !== editCategory.id), settings: { ...current.settings,
          schedules: Object.fromEntries(Object.entries(current.settings.schedules).map(([key, entries]) => [key, entries.map(entry => ({
            ...entry, categoryIds: (entry.categoryIds ?? []).filter(key => key !== editCategory.id),
          }))])) } })); setEditCategory(null);
      } : undefined} />}
    {block && <PeriodEditor state={state} update={update} today={today} original={block.entry} referenceDay={referenceDay}
      close={() => setBlock(null)} onSaved={value => {
        if (value.days?.length && !value.days.includes(selectedDay)) setSelectedDay(value.days[0]);
        setMessage('حُفظت الفترة.');
      }} />}
    {week && <Sheet title="الأسبوع والصلاة" close={() => setWeek(null)}><form className="stack" onSubmit={saveWeek}>
      <LocationFields value={week.location} update={location => setWeek(current => ({ ...current, location }))} /><WeekFields value={week} update={setWeek} />
      <div className="with-help setup-flexible"><label className="check-line"><input type="checkbox" checked={Boolean(week.flexibleTime)}
        onChange={event => setWeek(current => ({ ...current, flexibleTime: event.target.checked }))} />جدولة مرنة</label>
        </div>
      <MuhasabaSetting settings={week} update={muhasaba => setWeek(current => ({ ...current, muhasaba }))} />
      {week.location && <details><summary>مدة الصلاة المحجوزة</summary><div className="form-grid detail-fields">{prayers.map(key => <Field label={prayerNames[key]} key={key}>
        <input type="number" min="1" max="180" value={week.prayerMinutes[key]} required onChange={event => setWeek(current => ({ ...current,
          prayerMinutes: { ...current.prayerMinutes, [key]: Number(event.target.value) },
        }))} /></Field>)}</div></details>}
      {error && <p role="alert" className="error">{error}</p>}<button className="button button-primary" type="submit"><ActionIcon action="save" />حفظ إعدادات الأسبوع</button>
    </form></Sheet>}
  </div>;
}
