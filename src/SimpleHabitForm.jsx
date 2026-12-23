import { useLayoutEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { ActionIcon, DaysPicker, Field, IconButton, Sheet } from './components.jsx';
import { ScheduleChoices, SchedulePicker } from './SchedulePicker.jsx';
import { habitNightNames, prayerNames, validRoutineDate } from './routines.mjs';
import { clockLabel, configuredPeriodsForDay, weekday } from './schedule.mjs';
import { id, mins, names, num } from './state.mjs';
import './habit-timing.css';

const weekdays = [0, 1, 2, 3, 4, 5, 6];
const dayTimes = { sunrise: 'الشروق' };
const isEveryDay = days => weekdays.every(day => days.includes(day));
const modeFor = ({ periodId, anchor }) => periodId ? 'period' : typeof anchor === 'string' ? 'clock' :
  anchor?.night ? 'night' : anchor?.prayer ? 'prayer' : 'none';

function selectablePeriods(settings, today) {
  const periods = new Map();
  const add = (period, day) => {
    if (period?.id == null) return;
    const value = String(period.id);
    const option = periods.get(value) ?? { value, label: period.title, days: new Set() };
    option.days.add(day);
    periods.set(value, option);
  };
  for (const day of weekdays) {
    const type = settings.workDays.includes(day) ? 'work' : 'rest';
    for (const period of settings.schedules?.[type] ?? []) {
      if (!Array.isArray(period?.days) || period.days.includes(day)) add(period, day);
    }
  }
  for (const date of Object.keys(settings.overrides ?? {})) {
    if (date >= today && validRoutineDate(date)) {
      for (const period of configuredPeriodsForDay(settings, date)) add(period, weekday(date));
    }
  }
  return [...periods.values()].map(item => ({ ...item, days: [...item.days] }));
}

function timeLabel(draft, periods) {
  switch (modeFor(draft)) {
    case 'period': {
      const period = periods.find(item => item.value === draft.periodId);
      return period ? `${draft.periodEdge === 'end' ? 'بعد' : 'داخل'} ${period.label}` : 'الفترة السابقة';
    }
    case 'clock': return <bdi dir="ltr">{draft.anchor}</bdi>;
    case 'night': return habitNightNames[draft.anchor.night];
    case 'prayer': return dayTimes[draft.anchor.prayer] ?? `${draft.afterPrayer ? 'بعد ' : ''}${prayerNames[draft.anchor.prayer]}`;
    default: return 'بدون موعد';
  }
}

function HabitTime({ draft, periods, patch, location, openLocation }) {
  const controls = useRef(null);
  const mode = modeFor(draft);
  const current = mode === 'period' ? `period:${draft.periodId}` : mode === 'prayer' ? `prayer:${draft.anchor.prayer}` :
    mode === 'night' ? `night:${draft.anchor.night}` : mode;
  const groups = [
    { options: [{ value: 'none', label: 'بدون موعد' }, { value: 'clock', label: 'ساعة محددة' }] },
    { label: 'الفترات', options: periods.map(item => ({ ...item, value: `period:${item.value}` })) },
    { label: 'بعد الصلاة', options: Object.entries(prayerNames).map(([key, label]) => ({ value: `prayer:${key}`, label: `بعد ${label}` })) },
    { label: 'مواقيت اليوم', options: [{ value: 'prayer:sunrise', label: dayTimes.sunrise },
      ...Object.entries(habitNightNames).map(([key, label]) => ({ value: `night:${key}`, label }))] },
  ];
  useLayoutEffect(() => { controls.current?.scrollIntoView({ block: 'nearest' }); }, [current]);

  function choose(key) {
    const separator = key.indexOf(':');
    const next = separator < 0 ? key : key.slice(0, separator);
    const value = separator < 0 ? '' : key.slice(separator + 1);
    const period = next === 'period' ? periods.find(item => item.value === value) : null;
    if (key === current) return;
    patch({
      anchor: next === 'clock' ? '08:00' : next === 'prayer' ? { prayer: value, offset: 0 } : next === 'night' ? { night: value, offset: 0 } : undefined,
      afterPrayer: (next === 'prayer' && value !== 'sunrise') || undefined,
      periodId: period?.value, periodOffset: period ? 0 : undefined, periodEdge: period && mode === 'period' ? draft.periodEdge : undefined,
      minutes: next === 'none' ? undefined : (draft.minutes || 10),
      ...(period?.days.length && isEveryDay(draft.days) ? { days: period.days } : {}),
    });
  }

  return <SchedulePicker label="الموعد" valueLabel={timeLabel(draft, periods)}>{finish => <>
    {mode === 'clock' && <div ref={controls} className="habit-timing-options">
      <Field label="الساعة"><input type="time" dir="ltr" required value={draft.anchor}
        onChange={event => patch({ anchor: event.target.value })} /></Field>
      <button type="button" className="button button-primary" disabled={!draft.anchor} onClick={finish}>تم</button>
    </div>}
    {mode === 'period' && <div ref={controls} className="habit-timing-options">
      <div className="habit-timing-segments" role="group" aria-label="العلاقة بالفترة">
        <button type="button" aria-pressed={draft.periodEdge !== 'end'} onClick={() => patch({ periodEdge: undefined })}>داخل الفترة</button>
        <button type="button" aria-pressed={draft.periodEdge === 'end'} onClick={() => patch({ periodEdge: 'end' })}>بعد الفترة</button>
      </div>
      {draft.periodOffset > 0 && <Field label="الفاصل بالدقائق"><input type="number" inputMode="numeric" min="0" max="1439"
        value={draft.periodOffset} onChange={event => patch({ periodOffset: Number(event.target.value) })} /></Field>}
      <button type="button" className="button button-primary" onClick={finish}>تم</button>
    </div>}
    {(mode === 'prayer' || mode === 'night') && !location && openLocation &&
      <button type="button" onClick={() => { finish(); openLocation(); }} className="button button-quiet"><MapPin size={17} /> اختيار المدينة</button>}
    {(mode === 'prayer' || mode === 'night') && draft.anchor.offset !== 0 && <Field label="الفاصل بالدقائق"><input type="number" inputMode="numeric"
      min={draft.afterPrayer ? 0 : -180} max="180" value={draft.anchor.offset ?? 0}
      onChange={event => patch({ anchor: { ...draft.anchor, offset: Number(event.target.value) } })} /></Field>}
    <ScheduleChoices groups={groups} value={current} choose={key => {
      choose(key);
      if (!(key === 'clock' || key.startsWith('period:'))) finish();
    }} />
  </>}</SchedulePicker>;
}

function HabitDays({ draft, settings, patch }) {
  const rest = weekdays.filter(day => !settings.workDays.includes(day));
  const matches = days => days.length > 0 && days.length === draft.days.length && days.every(day => draft.days.includes(day));
  const label = isEveryDay(draft.days) ? 'كل يوم' : matches(settings.workDays) ? 'أيام العمل' : matches(rest) ? 'أيام الراحة' :
    draft.days.length === 1 ? names[draft.days[0]] : `${num(draft.days.length)} أيام`;
  return <SchedulePicker label="الأيام" valueLabel={label}>{finish => <>
    <div className="habit-timing-segments" role="group" aria-label="تكرار العادة">
      {[[weekdays, 'كل يوم'], [settings.workDays, 'أيام العمل'], [rest, 'أيام الراحة']].filter(([days]) => days.length > 0)
        .map(([days, title]) => <button key={title} type="button" aria-pressed={matches(days)} onClick={() => patch({ days })}>{title}</button>)}
    </div>
    <DaysPicker label="أيام التكرار" days={draft.days} update={days => patch({ days })} names={names} start={settings.weekStart} />
    <Field label="يبدأ التكرار"><input type="date" required value={draft.startsOn} onChange={event => patch({ startsOn: event.target.value })} /></Field>
    <button type="button" className="button button-primary" disabled={!draft.days.length || !validRoutineDate(draft.startsOn)} onClick={finish}>تم</button>
  </>}</SchedulePicker>;
}

export function SimpleHabitForm({ original, defaults, state, today, close, save, remove, openLocation }) {
  const previous = original?.plans?.at(-1);
  const periods = selectablePeriods(state.settings, today);
  const [draft, setDraft] = useState(() => {
    const context = defaults?.calendarSlot;
    const selected = context && periods.find(item => item.value === String(context.blockId));
    const initial = context ? {
      minutes: Math.min(10, context.end - context.start),
      ...(selected ? { periodId: selected.value, periodOffset: Math.max(0, context.offset ?? 0) } : { anchor: clockLabel(context.start) }),
    } : {};
    return { id: original?.id ?? id(), name: original?.name ?? defaults?.title ?? '', notes: original?.notes ?? '', simple: true,
      startsOn: defaults?.habitStartDay ?? context?.day ?? today, days: selected?.days.length ? selected.days : weekdays,
      unit: 'check', target: 1, kind: 'build', ...initial, ...previous };
  });
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const scheduling = modeFor(draft) !== 'none';
  function patch(fields) {
    setDraft(current => ({ ...current, ...fields }));
    setError('');
  }
  function submit(event) {
    event.preventDefault();
    if (!draft.name.trim()) { setError('أدخل اسم العادة.'); return; }
    if (!validRoutineDate(draft.startsOn) || !draft.days.length) { setError('اختر بداية التكرار ويومًا واحدًا على الأقل.'); return; }
    if (typeof draft.anchor === 'object' && draft.anchor && !state.settings.location) { setError('اختر المدينة لحساب وقت العادة.'); return; }
    if (draft.periodId && draft.periodId !== previous?.periodId && !periods.some(item => item.value === draft.periodId)) {
      setError('اختر فترة متاحة أو اترك العادة بدون موعد.'); return;
    }
    const problem = save(draft);
    if (problem) setError(problem);
  }
  return <><Sheet title={original ? 'تعديل العادة' : 'إضافة عادة'} close={close} onSubmit={submit} className="simple-habit-editor"
    headerAction={original && remove && <IconButton title="حذف العادة" onClick={() => setConfirm(true)}><ActionIcon action="remove" /></IconButton>}
    footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />حفظ العادة</button>}>
    <div className="stack quick-habit-fields">
      <Field label="اسم العادة"><input autoFocus required maxLength={90} dir="auto" value={draft.name} placeholder="مثل شرب الماء"
        onChange={event => patch({ name: event.target.value })} /></Field>
      <div className="schedule-picker-row" style={{ '--schedule-fields': scheduling ? 3 : 2 }}>
        <HabitTime {...{ draft, periods, patch, openLocation }} location={state.settings.location} />
        {scheduling && <label className="schedule-picker habit-duration-field">
          <span>المدة بالدقائق</span><input type="number" inputMode="numeric" required min="1" max="360"
            value={draft.minutes ?? ''} onChange={event => patch({ minutes: Number(event.target.value) || '' })} />
        </label>}
        <HabitDays {...{ draft, patch }} settings={state.settings} />
      </div>
      {scheduling && !draft.minutes && <small className="muted">حدّد مدة العادة.</small>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>{confirm && <Sheet title="حذف العادة" close={() => { setConfirm(false); setError(''); }}>
    <div className="stack"><p dir="auto">{original.name}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="button button-danger" onClick={() => setError(remove() ?? '')}><ActionIcon action="remove" />تأكيد الحذف</button></div>
  </Sheet>}</>;
}
