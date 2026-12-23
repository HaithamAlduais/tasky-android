import { buildPlan, configuredPeriodsForDay, defaultSettings, planDisplacements, protectedWorshipBlock,
  reviewPeriodPlacement, shiftDate, weekday } from './schedule.mjs';
import { dateLabel, id, localDay, names } from './state.mjs';
import { planningProfile } from './profile.mjs';
import { validTaskDate } from './task-links.mjs';

const routineKinds = new Set(['habit', 'training', 'quran']);
const periodName = period => period?.title || 'الفترة';
const weekdayType = (settings, day) => (Array.isArray(settings.workDays) ? settings.workDays : defaultSettings.workDays)
  .includes(day) ? 'work' : 'rest';

export function listCopyableDayPeriods(settings, sourceDate) {
  if (!validTaskDate(sourceDate)) return [];
  return [...new Map(configuredPeriodsForDay(settings, sourceDate)
    .filter(period => !protectedWorshipBlock(period) && period.id !== 'android-qiyam' && !routineKinds.has(period.kind))
    .map(period => [String(period.id), period])).values()];
}

function firstRecurringDate(settings, day, today) {
  let date = shiftDate(today, (day - weekday(today) + 7) % 7);
  const type = weekdayType(settings, day);
  const limit = shiftDate(today, 366);
  for (; date < limit; date = shiftDate(date, 7)) {
    const exception = settings.overrides?.[date];
    if (!exception?.blocks && (!exception?.type || exception.type === type)) return date;
  }
  return null;
}

function anchorKey(anchor) {
  if (!anchor || typeof anchor !== 'object') return anchor ?? null;
  return [anchor.prayer ?? null, anchor.night ?? null, anchor.period == null ? null : String(anchor.period),
    anchor.edge === 'end' ? 'end' : 'start', Number(anchor.offset ?? 0)];
}

function periodKey(period, day) {
  return JSON.stringify([period.title?.trim() ?? '', period.kind ?? 'free',
    anchorKey(period.weekdayAnchors?.[day] ?? period.start), anchorKey(period.startFloor),
    Number(period.duration ?? 0), !period.duration && anchorKey(period.end),
    Boolean(period.endNextDay), Boolean(period.overnight), Boolean(period.skipIfEmpty), Boolean(period.fallback),
    Boolean(period.reserveWorkWindow), [...new Set((period.categoryIds ?? []).map(String))].sort()]);
}

function copyToRecurringDay(periods, existing, sourceDay, day, date) {
  const byId = new Map(periods.map(period => [String(period.id), period]));
  const matches = new Map(existing.filter(period => !period.endsOn && !period.followPeriodDays &&
    !period.omitDays?.some(omitted => omitted >= date)).map(period => [periodKey(period, day), period]));
  const mapped = new Map();
  const added = [];
  const visiting = new Set();
  let issue;

  function retarget(anchor) {
    const parent = anchor?.period == null ? null : byId.get(String(anchor.period));
    if (!parent) return anchor;
    const copy = materialize(parent);
    return copy ? { ...anchor, period: copy.id } : anchor;
  }

  function materialize(period) {
    const key = String(period.id);
    if (mapped.has(key)) return mapped.get(key);
    if (visiting.has(key)) {
      issue = `اعتماد دائري بين الفترات عند نسخ «${periodName(period)}».`;
      return null;
    }
    visiting.add(key);
    const sourceStart = period.weekdayAnchors?.[sourceDay] ?? period.start;
    const start = retarget(sourceStart);
    const end = period.duration ? undefined : retarget(period.end);
    const startFloor = retarget(period.startFloor);
    const copy = { ...period, start, end, startFloor, days: [day], startsOn: date, endsOn: undefined, omitDays: undefined,
      weekdayAnchors: undefined, weekdaysPinned: true, followPeriodDays: undefined, repeatBasis: undefined, extra: undefined };
    const placement = period.relativePlacement;
    if (placement?.reference?.type === 'booking') {
      // The saved anchor already captured its prayer-relative offset on the source day.
      copy.relativePlacement = undefined;
      copy.simplePeriod = false;
    } else if (start?.period != null) {
      const reference = mapped.get(String(sourceStart?.period)) ?? byId.get(String(sourceStart?.period));
      if (placement) {
        const before = start.edge !== 'end';
        const offset = before ? Math.max(0, -(start.offset ?? 0) - (period.duration ?? 0)) : start.offset ?? 0;
        copy.relativePlacement = { ...placement, position: before ? 'before' : 'after', offset,
          reference: { type: 'period', id: String(start.period), title: reference?.title ?? placement.reference?.title ?? 'الفترة المرتبطة' } };
      }
    } else if (placement && (period.weekdayAnchors?.[sourceDay] || placement.reference?.type === 'period')) {
      // The general form preserves the effective anchor when the original window doesn't describe it.
      copy.relativePlacement = undefined;
      copy.simplePeriod = false;
    }
    visiting.delete(key);
    const previous = matches.get(periodKey(copy, day));
    if (previous) {
      mapped.set(key, previous);
      return previous;
    }
    copy.id = id();
    mapped.set(key, copy);
    added.push(copy);
    return copy;
  }
  for (const period of periods) materialize(period);
  return { added, issue };
}

function placementMessage(problem) {
  if (!problem) return null;
  const date = dateLabel(problem.date, true);
  if (problem.reason === 'overlap') {
    return `تتداخل «${periodName(problem.period)}» مع «${periodName(problem.other)}» في ${date}.`;
  }
  if (problem.reason === 'linked-period-unavailable') return `المرجع الزمني لفترة «${problem.title || 'الفترة'}» غير موجود في ${date}.`;
  if (problem.reason === 'anchor-unavailable') return `تعذّر حساب موعد «${problem.title || 'الفترة'}» في ${date}. تحقّق من المدينة والمرجع.`;
  return `وقت «${problem.title || 'الفترة'}» غير صالح في ${date}.`;
}

function protectBookings(before, updated, today, now) {
  if (!before.tasks?.some(task => !task.completed)) return null;
  const options = { now, from: today, days: 21, includeAlternatives: false };
  const original = buildPlan(before, options);
  const revised = buildPlan(updated, options);
  const affected = planDisplacements(before.tasks, original, revised, undefined, { protectFlexible: true });
  return affected.length ? `يضيّق النسخ وقت «${affected[0].task.title}». غيّر الفترات أو الأيام المختارة.` : null;
}

function asEngine(state, today) {
  return state.modules && state.routines && !state.routineBlocks ? planningProfile(state, today) : state;
}

export function reviewCopyDay(state, { sourceDate, weekdays, today, now = new Date() }) {
  const settings = state.settings;
  const referenceDay = validTaskDate(today) ? today : localDay(settings, new Date(now));
  const periods = listCopyableDayPeriods(settings, sourceDate);
  const targetDays = [];
  const rejected = issue => ({ settings, issue, targetDays, periods, changed: false });
  if (!periods.length) return rejected('أضف فترة إلى اليوم الذي تريد نسخه.');
  const sourceDay = weekday(sourceDate);
  const selected = [...new Set(weekdays ?? [])].filter(day => Number.isInteger(day) && day >= 0 && day <= 6 && day !== sourceDay);
  if (!selected.length) return rejected('اختر يومًا آخر على الأقل.');
  const schedules = { ...settings.schedules };
  const added = [];
  for (const day of selected) {
    const date = firstRecurringDate(settings, day, referenceDay);
    if (!date) return rejected(`لا يتوفر موعد أسبوعي ليوم ${names[day]} خلال السنة القادمة.`);
    const existing = listCopyableDayPeriods(settings, date);
    const result = copyToRecurringDay(periods, existing, sourceDay, day, date);
    if (result.issue) return rejected(result.issue);
    const type = weekdayType(settings, day);
    schedules[type] = [...(schedules[type] ?? []), ...result.added];
    added.push(...result.added);
    targetDays.push({ weekday: day, date, added: result.added.length, existing: periods.length - result.added.length });
  }
  if (!added.length) return rejected(null);
  const proposed = { ...settings, schedules };
  const before = asEngine(state, referenceDay);
  const next = { ...before, settings: proposed };
  const conflict = reviewPeriodPlacement(next, added.map(period => period.id), referenceDay, 366, { requireAnchors: true });
  const issue = placementMessage(conflict) ?? protectBookings(before, next, referenceDay, now);
  return issue ? rejected(issue) : { settings: proposed, periods, targetDays, changed: true, issue: null };
}

export function reviewRepeatDayOverride(state, sourceDate, through, { today, now = new Date() } = {}) {
  const settings = state.settings;
  const override = settings.overrides?.[sourceDate];
  const end = validTaskDate(sourceDate) && shiftDate(sourceDate, 60);
  if (!override || !validTaskDate(through) || through <= sourceDate || through > end) {
    return { settings, issue: 'اختر تاريخًا صالحًا للنسخ.' };
  }
  const overrides = { ...settings.overrides };
  const dates = [];
  const periods = override.blocks && listCopyableDayPeriods(settings, sourceDate);
  for (let date = shiftDate(sourceDate, 1); date <= through; date = shiftDate(date, 1)) {
    if (overrides[date]) continue;
    if (periods) {
      const { added, issue } = copyToRecurringDay(periods, [], weekday(sourceDate), weekday(date), date);
      if (issue) return { settings, issue };
      overrides[date] = { ...override, blocks: added.map(period => ({ ...period, endsOn: date, extra: true })) };
    } else overrides[date] = { ...override };
    dates.push(date);
  }
  if (!dates.length) return { settings, issue: 'كل الأيام المختارة لها ترتيب خاص.' };
  const proposed = { ...settings, overrides };
  const referenceDay = validTaskDate(today) ? today : localDay(settings, new Date(now));
  const before = asEngine(state, referenceDay);
  const next = { ...before, settings: proposed };
  const affected = [...new Set(dates.flatMap(date => configuredPeriodsForDay(proposed, date).map(period => period.id)))];
  const conflict = affected.length ? reviewPeriodPlacement(next, affected, dates[0], 60, { requireAnchors: true, dates }) : null;
  const issue = placementMessage(conflict) ?? protectBookings(before, next, referenceDay, now);
  return { settings: issue ? settings : proposed, issue };
}
