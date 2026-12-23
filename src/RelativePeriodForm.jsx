import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Clock3, Trash2 } from 'lucide-react';
import { ActionIcon, Field, Sheet } from './components.jsx';
import { ScheduleChoices, SchedulePicker } from './SchedulePicker.jsx';
import { automaticMuhasaba, buildPlan, clockLabel, linkedPeriods, previewBlockTimes, shiftDate, weekday } from './schedule.mjs';
import { dateLabel, id, mins, names, num } from './state.mjs';
import { datesForPeriod, getPeriodConflict, periodWeekEntries, periodWindowFor, periodWindows, previewWindow, relativePeriodAnchor } from './period-preview.mjs';
import { planningProfile } from './profile.mjs';
import './period-editor.css';

const allDays = [0, 1, 2, 3, 4, 5, 6];
const shortDays = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];
const durationChoices = [[30, 'بعد نصف ساعة'], [45, 'بعد ٤٥ دقيقة'], [60, 'بعد ساعة'], [75, 'بعد ساعة وربع'],
  [90, 'بعد ساعة ونصف'], [120, 'بعد ساعتين']];
const prayerEnds = [['fajr', 'أذان الفجر'], ['dhuhr', 'أذان الظهر'], ['asr', 'أذان العصر'],
  ['maghrib', 'أذان المغرب'], ['isha', 'أذان العشاء']];
const nightEnds = [['quarter', 'نهاية الربع الأول'], ['half', 'منتصف الليل الشرعي'], ['lastThird', 'بداية الثلث الأخير'], ['thirdQuarter', 'نهاية الربع الثالث'],
  ['nightEnd', 'نهاية الليل']];
const endOptions = [
  ...prayerEnds.map(([key, title]) => ({ key: `prayer:${key}`, title, anchor: { prayer: key } })),
  ...nightEnds.map(([key, title]) => ({ key: `night:${key}`, title, anchor: { night: key } })),
  { key: 'qiyam', title: 'محاسبة القيام', anchor: { night: 'nightEnd', offset: -automaticMuhasaba.beforeFajr } },
];
const canUseCategories = kind => ['free', 'work', 'study', 'family'].includes(kind);
const labelKey = title => String(title ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
const boundaryKey = anchor => anchor?.prayer ? `prayer:${anchor.prayer}` : anchor?.night ? `night:${anchor.night}` : null;
const periodCollisions = entries => entries.filter(entry => entry.type === 'period');

export function PeriodDays({ days, update, weekStart = 6 }) {
  return <div className="relative-period-days" role="group" aria-label="أيام الفترة">
    {allDays.map(index => (index + weekStart) % 7).map(day => <button key={day} type="button" className="button"
      aria-label={names[day]} aria-pressed={days.includes(day)}
      onClick={() => update(days.includes(day) ? days.filter(item => item !== day) : [...days, day])}>{shortDays[day]}</button>)}
  </div>;
}

export function PeriodCategoryChips({ categories, selected, change }) {
  if (!categories.length) return null;
  return <div className="period-booking-categories">
    <span>فئات الحجز</span>
    <div className="period-category-scroll" role="group" aria-label="فئات الحجز">{categories.map(category => {
      const checked = selected.includes(category.id);
      return <button type="button" key={category.id} aria-pressed={checked}
        onClick={() => change(checked ? selected.filter(id => id !== category.id) : [...selected, category.id])}>
        <bdi>{category.title}</bdi></button>;
    })}</div>
  </div>;
}

export function PeriodRepeatPicker({ repeat, options, days, changeRepeat, changeDays, weekStart, date }) {
  const valueLabel = date ? dateLabel(date, true) : repeat === 'custom' && days.length > 0 ?
    days.length === 1 ? names[days[0]] : days.length === 2 ? 'يومان' : `${num(days.length)} أيام` : options.find(item => item.value === repeat)?.label;
  return <SchedulePicker label="الأيام" valueLabel={valueLabel} disabled={Boolean(date)}>{close => <>
    <ScheduleChoices groups={[{ options }]} value={repeat} choose={value => { changeRepeat(value); if (value !== 'custom') close(); }} />
    {repeat === 'custom' && <>
      <PeriodDays days={days} update={changeDays} weekStart={weekStart} />
      <button type="button" className="button button-primary" disabled={!days.length} onClick={close}>تم</button>
    </>}
  </>}</SchedulePicker>;
}

function endChoiceFor(original) {
  if (original?.relativePlacement?.endMode && original.relativePlacement.endMode !== 'duration') return original.relativePlacement.endMode;
  if (original?.end && !original.duration) return endOptions.find(item =>
    JSON.stringify(item.anchor) === JSON.stringify(original.end))?.key ?? 'existing';
  const minutes = original?.duration ?? 60;
  return durationChoices.some(([value]) => value === minutes) ? `minutes:${minutes}` : 'custom';
}

const asClock = value => typeof value === 'string' ? value : Number.isFinite(value) ? clockLabel(value) : null;
const endClock = minute => minute === 1440 ? '24:00' : clockLabel(minute);

function initialWindow({ original, anchorPeriod, anchorSide, date, settings, previousPeriod }) {
  const old = original?.relativePlacement?.window;
  if (periodWindowFor(old)) return old;
  const start = original?.start ?? anchorPeriod?.startAnchor;
  const prayer = start?.prayer ?? anchorPeriod?.prayer;
  if (prayer === 'sunrise' && start?.offset >= 15) return 'morning:after-sunrise';
  if (prayer) {
    const proposed = `${anchorSide === 'before' || (original && !start?.edge) ? 'before' : 'after'}:${prayer}`;
    if (periodWindowFor(proposed)) return proposed;
  }
  if (start?.night && periodWindowFor(`night:${start.night}`)) return `night:${start.night}`;
  const minute = anchorPeriod?.start;
  if (Number.isFinite(minute)) {
    const match = periodWindows.find(window => {
      const bounds = previewWindow(date, window, settings);
      return bounds && minute >= bounds.start && minute < bounds.end;
    });
    if (match) return match.id;
  }
  if (!original && !anchorPeriod && !previousPeriod?.end?.offset) {
    const lastEnd = previousPeriod?.end;
    const next = lastEnd?.prayer ? `after:${lastEnd.prayer}` : lastEnd?.night ? `night:${lastEnd.night}` : null;
    if (periodWindowFor(next)) return next;
  }
  return 'after:fajr';
}

function firstAvailableWindow(date, plan, settings, periodId) {
  return periodWindows.find(window => {
    const bounds = previewWindow(date, window, settings);
    if (!bounds || bounds.skipped || bounds.end - bounds.start < 60) return false;
    const periods = periodCollisions(periodWeekEntries(plan, date, bounds, periodId, new Set()));
    return !getPeriodConflict({ start: bounds.start, end: bounds.start + 60 }, periods, bounds);
  })?.id;
}

function initialReference(original, anchorPeriod, references) {
  if (original?.relativePlacement?.reference) return original.relativePlacement.reference;
  const period = original?.start?.period ?? (anchorPeriod && !anchorPeriod.prayer ? String(anchorPeriod.id) : null);
  return period == null ? null : { id: String(period), type: 'period',
    title: anchorPeriod?.title ?? references.find(item => item.id === String(period))?.title ?? 'الفترة المرتبطة' };
}

function initialPosition(original, anchorSide) {
  if (original?.relativePlacement) return original.relativePlacement.position;
  if (original) return original.start?.night || original.start?.edge === 'end' || original.start?.prayer === 'sunrise' ? 'after' : 'before';
  return anchorSide === 'before' ? 'before' : 'after';
}

function positionOffset(original) {
  if (!original) return 0;
  if (original.relativePlacement?.offset != null) return original.relativePlacement.offset;
  const offset = original.start?.offset ?? 0;
  if (original.start?.prayer === 'sunrise' && offset >= 15) return offset - 15;
  return original.start?.night || original.start?.edge === 'end' ? offset : Math.max(0, -offset - original.duration);
}

function failureLabel({ date, problem }) {
  const label = dateLabel(date, true);
  if (problem.other?.type === 'clock-gap') return `${label} · هذا الوقت غير موجود بسبب تغيير الساعة`;
  if (problem.reason === 'day-closed') return `${label} · هذا اليوم مغلق للحجز`;
  if (problem.other) return `${label} · يتداخل مع «${problem.other.title}»`;
  if (['linked-period-unavailable', 'linked-period-inactive'].includes(problem.reason)) return `${label} · الفترة المرتبطة غير متاحة`;
  if (problem.reason === 'period-cycle') return `${label} · المرجع مرتبط بهذه الفترة`;
  if (problem.reason === 'window') return `${label} · المدة تتجاوز الوقت المحدد`;
  return `${label} · لم يتوفر موعد البداية`;
}

function availableAlternatives(rows, window, period, settings, routines) {
  const suggestions = new Map();
  for (const row of rows) {
    if (!row.problem || !row.bounds) continue;
    const possible = row.entries.filter(entry => entry.type === 'period' && entry.link)
      .sort((a, b) => Number(b.id === row.problem.other?.id) - Number(a.id === row.problem.other?.id) || a.end - b.end);
    const blocker = possible.find(entry => {
      const start = relativePeriodAnchor({ window, reference: entry, position: 'after', duration: period.duration, offset: 0 });
      const weekdayAnchors = { ...period.weekdayAnchors, [weekday(row.date)]: start };
      const trial = previewBlockTimes(row.date, { ...period, weekdayAnchors }, settings, routines);
      return !getPeriodConflict(trial, periodCollisions(row.entries), row.bounds);
    });
    if (!blocker) continue;
    const value = suggestions.get(blocker.id) ?? { title: blocker.title, anchors: {} };
    value.anchors[weekday(row.date)] = { period: blocker.id, edge: 'end', offset: 0 };
    suggestions.set(blocker.id, value);
  }
  return [...suggestions.values()];
}

export function RelativePeriodForm({ state, original, referenceDay, today, now, close, save, remove, anchorPeriod, anchorSide,
  singleDay, references, validLocation, locationEditor, onLocate, canAddAnother, previousPeriod, weeklyDay, calendarClocks, initialKind }) {
  const { settings } = state;
  const familyReservation = !original && initialKind === 'family';
  const [periodId] = useState(() => original?.id ?? id());
  const [title, setTitle] = useState(original?.title ?? (familyReservation ? 'وقت العائلة' : ''));
  const titleField = useRef(null);
  useLayoutEffect(() => { if (!original) titleField.current?.focus({ preventScroll: true }); }, [original]);
  const [location, setLocation] = useState(settings.location);
  const [reference, setReference] = useState(() => initialReference(original, anchorPeriod, references));
  const [position, setPosition] = useState(() => initialPosition(original, anchorSide));
  const [duration, setDuration] = useState(original?.duration ?? 60);
  const [endChoice, setEndChoice] = useState(() => calendarClocks ? 'fixed' : endChoiceFor(original));
  const [clockStart, setClockStart] = useState(() => calendarClocks?.start ?? asClock(original?.start));
  const [clockEnd, setClockEnd] = useState(() => calendarClocks?.end ?? (original?.end === 1440 ? '24:00' : asClock(original?.end)) ?? '09:00');
  const [offset, setOffset] = useState(() => positionOffset(original));
  const defaultWeekday = weeklyDay ?? weekday(referenceDay);
  const [days, setDays] = useState(original?.days ?? [defaultWeekday]);
  const [repeat, setRepeat] = useState(() => {
    if (calendarClocks) return 'once';
    if (original?.startsOn && original.startsOn === original.endsOn) return 'once';
    if (original) return original.followPeriodDays ? 'reference' : original.repeatBasis ??
      (original.days?.length === 1 && original.days[0] === defaultWeekday ? 'day' : original.days?.length && original.days.length < 7 ? 'custom' : 'all');
    return weeklyDay == null && reference?.type === 'period' ? 'reference' : 'day';
  });
  const [explicitDays, setExplicitDays] = useState(weeklyDay != null);
  const kind = original?.kind ?? (familyReservation ? 'family' : 'free');
  const [categoryIds, setCategoryIds] = useState(original?.categoryIds ?? []);
  const [weekdayAnchors, setWeekdayAnchors] = useState(original?.weekdayAnchors ?? {});
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const chosenLocation = settings.location ?? location;
  const config = useMemo(() => ({ ...settings, location: chosenLocation }), [settings, chosenLocation]);
  const engine = useMemo(() => planningProfile({ ...state, settings: config }, today), [state, config, today]);
  const taskDate = reference?.type === 'booking' ? reference.date : null;
  const dated = taskDate ?? (singleDay ? referenceDay : repeat === 'once' ? original?.startsOn ?? referenceDay : null);
  const firstDate = dated ?? (referenceDay < today ? today : referenceDay);
  const plan = useMemo(() => buildPlan(engine, { now, from: shiftDate(firstDate, -1), days: 9 }), [engine, now, firstDate]);
  const [windowKey, setWindowKey] = useState(() => {
    if (!original && !anchorPeriod && !previousPeriod && !calendarClocks && config.location) {
      const nextDay = dated ?? datesForPeriod(firstDate, [defaultWeekday])[0];
      const available = firstAvailableWindow(nextDay, plan, config, periodId);
      if (available) return available;
    }
    return initialWindow({ original, anchorPeriod, anchorSide, date: referenceDay, settings, previousPeriod });
  });
  const anchorIds = useMemo(() => new Set(references.map(item => item.id)), [references]);
  const ignorePeriods = useMemo(() => linkedPeriods(config, periodId).map(item => String(item.id)), [config, periodId]);
  const directReferences = useMemo(() => {
    const options = new Map(references.map(item => [item.id, { ...item, type: 'period' }]));
    for (const day of plan.days) for (const block of day.blocks) {
      if ((block.origin ?? day.date) !== day.date) continue;
      const id = String(block.id);
      if (!options.has(id) && block.kind === 'habit') options.set(id, { id, title: block.title, type: 'period' });
      const option = options.get(id);
      if (option && option.minute == null) option.minute = block.start;
    }
    return [...options.values()].filter(item => !ignorePeriods.includes(item.id));
  }, [references, plan, ignorePeriods]);
  const referenceDates = plan.days.filter(day => day.blocks.some(block => String(block.id) === reference?.id &&
    (block.origin ?? day.date) === day.date)).map(day => weekday(day.date));
  const relatedDays = directReferences.find(item => item.id === reference?.id)?.days ?? referenceDates;
  const allowedDays = repeat === 'day' ? [defaultWeekday] : repeat === 'custom' ? days : repeat === 'work' ? settings.workDays : repeat === 'rest'
    ? allDays.filter(day => !settings.workDays.includes(day)) : repeat === 'reference' ? relatedDays : allDays;
  const selectedDays = dated ? [weekday(dated)] : allowedDays;
  const visibleDates = dated ? [dated] : datesForPeriod(firstDate, selectedDays);
  const window = periodWindowFor(windowKey);
  const fixed = clockStart !== null;
  const forward = fixed || !window.reverse && (!reference || position === 'after');
  const canAnchorEnd = forward && Boolean(chosenLocation);
  const endSuggested = endOptions.find(item => item.key === endChoice);
  const end = endChoice === 'fixed' && forward ? clockEnd : canAnchorEnd ? endChoice === 'boundary' ? window.end :
    endChoice === 'existing' ? original?.end : endSuggested?.anchor : undefined;
  const endNextDay = Boolean(end && (end.prayer === 'fajr' &&
    (!fixed && (window.start.night || ['maghrib', 'isha'].includes(window.start.prayer))) || endChoice === 'existing' && original?.endNextDay ||
    endChoice === 'fixed' && fixed && end < clockStart));
  const boundsWindow = end ? { ...window, end, endNextDay } : window;
  const startPrayerIndex = prayerEnds.findIndex(([key]) => key === window.start.prayer);
  const availableEnds = endOptions.filter(item => {
    if (fixed) return true;
    if (item.key === endChoice) return true;
    if (item.key === boundaryKey(window.end)) return false;
    if (!item.anchor.prayer) return true;
    if (item.anchor.prayer === 'fajr') return Boolean(window.start.night || startPrayerIndex >= 3);
    return !window.start.night && prayerEnds.findIndex(([key]) => key === item.anchor.prayer) > startPrayerIndex;
  });
  const linkedWithoutLocation = !chosenLocation && reference?.type === 'period';
  const boundsFor = day => fixed || linkedWithoutLocation ? { start: 0, end: fixed && endNextDay ? 2880 : 1440 } : previewWindow(day, boundsWindow, config);
  const timeOffset = Number(offset);
  const minutes = Number(duration);
  const start = clockStart ?? relativePeriodAnchor({ window, reference, position, duration: end ? 0 : minutes, offset: timeOffset,
    bounds: taskDate ? boundsFor(taskDate) : null });
  const validTime = (endChoice === 'fixed' ? forward && Boolean(clockEnd) : Boolean(end) || Number.isInteger(minutes) && minutes >= 1 && minutes <= 720) &&
    Number.isInteger(timeOffset) &&
    timeOffset >= 0 && timeOffset <= 720 && Boolean(start) && Math.abs(start?.offset ?? 0) <= 720;
  const period = { ...original, id: periodId, simplePeriod: true, title: title.trim(), kind, categoryIds, start,
    duration: end ? undefined : minutes, end, endNextDay: endNextDay || undefined, skipIfEmpty: end ? true : undefined,
    startFloor: !reference && !fixed ? window.startFloor : undefined, days: repeat === 'reference' && !dated ? undefined : selectedDays,
    repeatBasis: !dated && ['work', 'rest'].includes(repeat) ? repeat : undefined,
    followPeriodDays: repeat === 'reference' && !dated || undefined,
    startsOn: dated ?? (original?.startsOn !== original?.endsOn ? original?.startsOn : undefined),
    endsOn: dated ?? (original?.startsOn !== original?.endsOn ? original?.endsOn : undefined), weekdayAnchors,
    relativePlacement: { ...(reference && { reference }), position, window: windowKey, offset: timeOffset,
      ...(end && { endMode: endChoice }) } };
  const rows = visibleDates.map(day => {
    const bounds = boundsFor(day);
    if (!bounds) return { date: day, entries: [] };
    const entries = periodWeekEntries(plan, day, bounds, periodId, anchorIds, ignorePeriods, Boolean(calendarClocks));
    if (!validTime) return { date: day, bounds, entries };
    const proposal = previewBlockTimes(day, period, config, engine.routineBlocks);
    const checkBounds = original?.relativePlacement || !original ? bounds : { start: -1440, end: 2880 };
    const periodBlocked = getPeriodConflict(proposal, calendarClocks ? entries : periodCollisions(entries), checkBounds);
    const problem = calendarClocks && plan.days.some(date => date.date === day && date.closed) ? { reason: 'day-closed' }
      : repeat === 'reference' && proposal.reason === 'linked-period-inactive' ? null : periodBlocked;
    return { date: day, bounds, entries, proposal, problem };
  });
  const conflicts = rows.filter(row => row.problem);
  const validDays = rows.filter(row => row.proposal && !row.problem && !row.proposal.reason && !row.proposal.skipped)
    .map(row => weekday(row.date));
  const replacements = calendarClocks ? [] : availableAlternatives(conflicts, window, period, config, engine.routineBlocks);
  const changed = !original || ['start', 'end', 'endNextDay', 'duration', 'startFloor', 'days', 'repeatBasis', 'followPeriodDays', 'startsOn', 'endsOn', 'weekdayAnchors'].some(key =>
    JSON.stringify(period[key]) !== JSON.stringify(original[key]) && !(key === 'weekdayAnchors' && !Object.keys(weekdayAnchors).length));

  function submit(event) {
    event.preventDefault();
    if (!period.title) { setError('أدخل اسم الفترة.'); return; }
    if (!selectedDays.length) { setError(repeat === 'reference' ? 'لا توجد أيام متاحة للفترة المرتبطة.' : 'اختر يومًا واحدًا على الأقل.'); return; }
    if ((!chosenLocation && !reference && !fixed) || !validLocation(chosenLocation)) { setError('حدّث الموقع لحساب مواقيت الصلاة.'); return; }
    if (!validTime || rows.some(row => !row.bounds)) { setError('تحقّق من بداية الفترة ومدتها.'); return; }
    if (changed && conflicts.length) { setError('غيّر الموعد أو اختر الأيام المتاحة.'); return; }
    if (changed && !validDays.length) { setError('لا توجد مساحة بين البداية والنهاية. غيّر الموعد أو قصّر المدة.'); return; }
    const addAnother = canAddAnother && event.nativeEvent.submitter?.value === 'another';
    setError(save(period, null, chosenLocation, { addAnother }) || '');
  }

  function useReference(next, side, chooseWindow = false) {
    if (chooseWindow && chosenLocation) {
      const available = plan.days.flatMap(day => day.blocks.filter(block => String(block.id) === next.id &&
        (block.origin ?? day.date) === day.date).map(block => ({ day: day.date, block })));
      const matched = available.find(entry => entry.day === referenceDay) ?? available[0];
      if (matched) {
        const proposed = initialWindow({ anchorPeriod: matched.block, anchorSide: 'after', date: matched.day, settings: config });
        setWindowKey(proposed);
      }
    }
    setClockStart(null);
    setReference(next);
    setPosition(side);
    setOffset(0);
    setWeekdayAnchors({});
    if (side === 'before' && !endChoice.startsWith('minutes:') && endChoice !== 'custom') chooseEnd('minutes:60');
    if (repeat === 'reference' && next.type === 'booking') setRepeat('day');
    if (!original && next.type === 'period' && !explicitDays) setRepeat('reference');
    setError('');
  }

  function clearReference() {
    setReference(null);
    setPosition('after');
    if (repeat === 'reference') setRepeat('day');
    setWeekdayAnchors({});
    setError('');
  }

  const changeDays = value => { setDays(value); setExplicitDays(true); setError(''); };
  const titleCounts = new Map();
  for (const { title: label } of directReferences) titleCounts.set(labelKey(label), (titleCounts.get(labelKey(label)) ?? 0) + 1);
  function referenceTitle(item) {
    if (titleCounts.get(labelKey(item.title)) < 2) return item.title;
    const sameTitle = directReferences.filter(entry => labelKey(entry.title) === labelKey(item.title));
    const days = item.days?.map(day => shortDays[day]).join('، ');
    const dayClash = sameTitle.some(entry => entry.id !== item.id && entry.days?.some(day => item.days?.includes(day)));
    const time = item.minute == null || days && !dayClash ? null : clockLabel(item.minute);
    return [item.title, [days, time].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  }
  const windowEndTitle = window.endTitle ?? endOptions.find(item => item.key === boundaryKey(window.end))?.title ?? 'نهاية الوقت المحدد';
  const activeRow = rows.find(row => row.date === referenceDay) ?? rows[0];
  const activeProposal = activeRow?.proposal;
  const activeTime = activeProposal && !activeProposal.reason && !activeRow.problem && !activeProposal.skipped ?
    `${clockLabel(activeProposal.start)}–${endClock(activeProposal.end)}` : null;
  const remainingConflicts = conflicts.slice(1);
  const bookingReferences = (plan.days.find(day => day.date === (taskDate ?? referenceDay))?.bookings ?? [])
    .filter(booking => !booking.completed)
    .map(booking => ({ id: String(booking.taskId), title: booking.taskTitle, type: 'booking', date: taskDate ?? referenceDay,
      start: booking.start, end: booking.end }));
  const referenceValue = (item, side) => item.type === 'booking' ? `booking:${side}:${item.id}:${item.start}` : `ref:${side}:${item.id}`;
  const referenceKey = reference && referenceValue(reference, position);
  const relativeLabel = (item, side) => `${side === 'after' ? 'بعد' : 'قبل'} ${item.type === 'period' ? referenceTitle(item) : item.title}`;
  const referenceOptions = items => [...new Map(items.flatMap(item => ['after', 'before'].map(side => {
    const value = referenceValue(item, side);
    return [value, { value, label: relativeLabel(item, side) }];
  }))).values()];
  const startGroups = [
    { options: [{ value: 'fixed', label: 'ساعة محددة' }] },
    ...['الصلاة', 'الصباح', 'أرباع الليل', 'حدود الليل'].map(label => ({ label, options: periodWindows.filter(item => item.group === label)
      .map(item => ({ value: item.id, label: item.title })) })),
    { label: 'قبل الصلاة', options: prayerEnds.map(([key]) => periodWindowFor(`before:${key}`)).map(item => ({ value: item.id, label: item.title })) },
    { label: 'الفترات الموجودة', options: referenceOptions(directReferences) },
    { label: 'المهام المحجوزة', options: referenceOptions(bookingReferences) },
  ];
  const endGroups = [
    { label: 'المدة', options: [...durationChoices.map(([value, label]) => ({ value: `minutes:${value}`, label })),
      { value: 'custom', label: 'مدة مخصصة' }] },
    ...(forward ? [{ options: [{ value: 'fixed', label: 'ساعة محددة' }] }] : []),
    ...(canAnchorEnd ? [{ label: 'المواقيت', options: [
      ...(!fixed ? [{ value: 'boundary', label: `إلى ${windowEndTitle}` }] : []),
      ...availableEnds.map(item => ({ value: item.key, label: `إلى ${item.title}` })),
      ...(endChoice === 'existing' ? [{ value: 'existing', label: 'النهاية المحفوظة' }] : []),
    ] }] : []),
  ];
  const repeatOptions = [{ value: 'day', label: `${names[defaultWeekday]} من كل أسبوع` }, { value: 'once', label: 'هذا اليوم فقط' },
    { value: 'all', label: 'كل يوم' }, { value: 'custom', label: 'أيام محددة' }, { value: 'work', label: 'أيام العمل' },
    { value: 'rest', label: 'أيام الراحة' }, ...(reference?.type === 'period' ? [{ value: 'reference', label: 'أيام الفترة المرتبطة' }] : [])];
  const startOption = fixed ? 'fixed' : referenceKey || windowKey;
  const windowSummary = window.title.replace(/^بعد صلاة /, 'بعد ').replace(/^قبل أذان /, 'قبل ').replace(/ من الليل$/, '');
  const startLabel = fixed ? clockStart : reference ? relativeLabel(reference, position) : windowSummary;
  const endLabel = endChoice === 'fixed' ? clockEnd : endChoice === 'custom' ? mins(minutes || 0) :
    endGroups.flatMap(group => group.options).find(item => item.value === endChoice)?.label ?? `بعد ${mins(minutes)}`;

  function chooseStart(value) {
    if (value === startOption) return;
    if (value === 'fixed') {
      setClockStart(Number.isFinite(activeProposal?.start) ? clockLabel(activeProposal.start % 1440) : '08:00');
      if (endChoice === 'boundary' || endChoice === 'existing') chooseEnd('minutes:60');
      clearReference();
      setOffset(0);
      return;
    }
    if (value.startsWith('booking:')) {
      const [, side] = value.split(':');
      const next = bookingReferences.find(item => referenceValue(item, side) === value);
      if (next) {
        setWindowKey(initialWindow({ anchorPeriod: next, anchorSide: side, date: next.date, settings: config }));
        useReference(next, side);
      }
      return;
    }
    if (value.startsWith('ref:')) {
      const [, side, ...parts] = value.split(':');
      const next = directReferences.find(item => item.id === parts.join(':'));
      if (next) useReference(next, side, true);
      return;
    }
    setClockStart(null);
    setWindowKey(value);
    if (periodWindowFor(value)?.reverse && !endChoice.startsWith('minutes:') && endChoice !== 'custom') chooseEnd('minutes:60');
    clearReference();
    setOffset(0);
  }
  function chooseEnd(value) {
    if (value === endChoice) return;
    if (value === 'fixed' && Number.isFinite(activeProposal?.end)) setClockEnd(endClock(activeProposal.end));
    setEndChoice(value);
    if (value.startsWith('minutes:')) setDuration(Number(value.split(':')[1]));
    setWeekdayAnchors({});
    setError('');
  }
  return <Sheet title={original ? 'تعديل الفترة' : 'فترة جديدة'} close={close} className="relative-period-sheet" onSubmit={submit}
    footer={<div className="actions relative-period-footer"><button type="submit" className="button button-primary"><ActionIcon action="save" />حفظ الفترة</button>
      {remove && <button type="button" className="button button-quiet relative-period-delete" aria-label={confirm ? 'تأكيد الحذف' : 'حذف الفترة'}
        onClick={() => confirm ? setError(remove() || '') : setConfirm(true)}><Trash2 size={16} aria-hidden="true" />{confirm && 'تأكيد الحذف'}</button>}
      {canAddAnother && !original && !singleDay && <button type="submit" className="button button-quiet" value="another">حفظ وإضافة فترة</button>}</div>}>
    <div className="relative-period-fields">
      <Field label="اسم الفترة"><input required ref={titleField} maxLength={80} dir="auto" value={title}
        onChange={event => { setTitle(event.target.value); setError(''); }} placeholder="مثل جلسة قراءة" /></Field>
      <div className="schedule-picker-row">
        <SchedulePicker label="البداية" valueLabel={startLabel}>{closePicker => <>
          {fixed && <div className="period-picker-input"><Field label="ساعة البدء"><input type="time" required value={clockStart}
            onChange={event => { setClockStart(event.target.value); setWeekdayAnchors({}); setError(''); }} /></Field>
            <button type="button" className="button button-primary" disabled={!clockStart} onClick={closePicker}>تم</button></div>}
          <ScheduleChoices groups={startGroups} value={startOption} choose={value => { chooseStart(value); if (value !== 'fixed') closePicker(); }} />
        </>}</SchedulePicker>
        <SchedulePicker label="النهاية" valueLabel={endLabel}>{closePicker => <>
          {['fixed', 'custom'].includes(endChoice) && <div className="period-picker-input">
            {endChoice === 'fixed' ? <Field label="ساعة النهاية"><input type="time" required value={clockEnd === '24:00' ? '00:00' : clockEnd}
              onChange={event => { setClockEnd(calendarClocks && event.target.value === '00:00' ? '24:00' : event.target.value); setError(''); }} /></Field> :
              <Field label="المدة بالدقائق"><input required type="number" min="1" max="720" inputMode="numeric" value={duration}
                onChange={event => { setDuration(event.target.value); setError(''); }} /></Field>}
            <button type="button" className="button button-primary" disabled={endChoice === 'fixed' ? !clockEnd : !validTime} onClick={closePicker}>تم</button>
          </div>}
          <ScheduleChoices groups={endGroups} value={endChoice} choose={value => { chooseEnd(value); if (!['fixed', 'custom'].includes(value)) closePicker(); }} />
        </>}</SchedulePicker>
        <PeriodRepeatPicker repeat={repeat} options={repeatOptions} days={days} changeDays={changeDays} weekStart={settings.weekStart}
          date={singleDay ? referenceDay : taskDate} changeRepeat={value => { setRepeat(value); setExplicitDays(true); setError(''); }} />
      </div>
      {!familyReservation && canUseCategories(kind) && <PeriodCategoryChips categories={state.categories} selected={categoryIds} change={setCategoryIds} />}
      {activeTime && <span className="period-resolved-time"><Clock3 size={15} aria-hidden="true" /><bdi dir="ltr">{activeTime}</bdi></span>}
      {!chosenLocation && !linkedWithoutLocation && !fixed && <div className="relative-period-location">
        {onLocate && <button type="button" className="button button-quiet" onClick={onLocate}>استخدم موقعي</button>}
        {locationEditor && <details className="relative-period-disclosure">
          <summary><span>اختر مدينة</span><ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="relative-period-disclosure-content">{locationEditor(location, setLocation)}</div>
        </details>}
      </div>}
      {!!Object.keys(weekdayAnchors).length && <div className="relative-period-choice"><small>تختلف البداية في بعض الأيام حسب حجوزاتها.</small>
        <button type="button" className="link-button" onClick={() => setWeekdayAnchors({})}>وحّد البداية</button></div>}
      {changed && !!conflicts.length && <div className="relative-period-conflicts">
        <p>{failureLabel(conflicts[0])}</p>
        {remainingConflicts.length > 0 && <details><summary>تعارضات أخرى · {num(remainingConflicts.length)}</summary>
          <ul>{remainingConflicts.map(row => <li key={row.date}>{failureLabel(row)}</li>)}</ul></details>}
        <div className="relative-period-choice">
          {!dated && !!validDays.length && <button type="button" className="button" onClick={() => { setRepeat('custom'); changeDays(validDays); }}>أبقِ الأيام المتاحة</button>}
          {replacements.map(({ title, anchors }) => <button key={Object.keys(anchors).join()} type="button" className="button" onClick={() => {
            setWeekdayAnchors({ ...weekdayAnchors, ...anchors }); setError('');
          }}>بعد {title} في الأيام المتعارضة</button>)}
        </div>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}
