import surahs from './quran-metadata.json' with { type: 'json' };
import { flexibleQuranSlot, mainQuranSlot, quranAssignedSlot, quranPortionSize, quranReadingWindow, quranSlotConfigurations, quranUnits, timedQuranSlot } from './quran-sessions.mjs';
import { defaultSettings } from './schedule.mjs';
import {
  availableWorkoutTime, comparableWorkoutProgress, equipmentNames, exerciseVariant, loadModeNames,
  movementNames, planWorkoutSets, venueDefaults, weightKg, workoutPace, workoutRecommendation, workoutVenue,
} from './workout-adaptive.mjs';

const dayLength = 86_400_000;
export const weekDays = [[6, 'السبت'], [0, 'الأحد'], [1, 'الاثنين'], [2, 'الثلاثاء'], [3, 'الأربعاء'], [4, 'الخميس'], [5, 'الجمعة']];
export const prayerNames = { fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
export const habitNightNames = { nightStart: 'بداية الليل', quarter: 'بداية الربع الثاني من الليل', half: 'منتصف الليل الشرعي',
  lastThird: 'بداية الثلث الأخير', thirdQuarter: 'بداية الربع الرابع من الليل', nightEnd: 'نهاية الليل' };
export const trackNames = { reading: 'التلاوة', memorizing: 'الحفظ', reviewing: 'المراجعة' };
export { surahs };

const offsets = [];
const verseCount = surahs.reduce((current, surah) => { offsets.push(current); return current + surah.verses; }, 0);
const dateTime = day => Date.parse(`${day}T00:00:00Z`);
export function validRoutineDate(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(dateTime(day)) && new Date(dateTime(day)).toISOString().slice(0, 10) === day;
}
export const shiftRoutineDate = (day, amount) => new Date(dateTime(day) + dayLength * amount).toISOString().slice(0, 10);
const weekday = day => new Date(dateTime(day)).getUTCDay();
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const positive = (value, max) => inRange(value, 1, max);
const nameIsValid = name => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 90;
const owns = (record, key) => Object.hasOwn(record, key);

function optionalBounds(minimum, target, maximum, limit) {
  if ((minimum != null && !inRange(minimum, 1, target)) || (maximum != null && !inRange(maximum, target, limit))) {
    throw Error('اجعل الحد الأدنى ضمن الهدف، والسقف عند الهدف أو فوقه.');
  }
  return { ...(minimum != null && { minimum }), ...(maximum != null && { maximum }) };
}

export function routineBounds(target, limit, { minimum, maximum, direction = 'increase', fixedMaximum = false } = {}) {
  if (!inRange(target, direction === 'reduce' ? 0 : 1, limit)) return {};
  const cap = maximum ?? (fixedMaximum || direction === 'reduce' ? target : Math.min(limit, target + Math.ceil(target / 4)));
  return direction === 'reduce' ? { maximum: cap } : { minimum: minimum ?? Math.ceil(target / 2), maximum: cap };
}

export function validAnchor(anchor) {
  return typeof anchor === 'string' ? /^([01]\d|2[0-3]):[0-5]\d$/.test(anchor) :
    Boolean(anchor && owns(prayerNames, anchor.prayer) && inRange(anchor.offset, -180, 180));
}

function validHabitAnchor(anchor) {
  return validAnchor(anchor) || Boolean(anchor && (anchor.prayer === 'sunrise' || owns(habitNightNames, anchor.night)) &&
    inRange(anchor.offset ?? 0, -180, 180));
}

function validRecurrence({ startsOn, days, anchor }, anchorRequired, checkAnchor = validAnchor) {
  return validRoutineDate(startsOn) && Array.isArray(days) && days.length > 0 && days.every(day => inRange(day, 0, 6)) &&
    (anchorRequired ? checkAnchor(anchor) : anchor == null || checkAnchor(anchor));
}

export function routineOccursOn(item, day) {
  return !!item && day >= item.startsOn && (!item.endsBefore || day < item.endsBefore) && item.days.includes(weekday(day));
}

const skipRoutineOn = (plan, day) => (plan?.skippedRoutineDays?.includes(day) || plan?.days?.some(item => item.date === day && item.skipRoutines)) ?? false;
const calendarLookout = plan => 7 + ((plan?.skippedRoutineDays?.length ?? 0) + (plan?.days?.filter(item => item.skipRoutines).length ?? 0)) * 7;

export function nextRoutineDay(item, from, plan) {
  if (!item?.days?.length) return null;
  const first = from < item.startsOn ? item.startsOn : from;
  const limit = calendarLookout(plan);
  for (let index = 0; index < limit; index += 1) {
    const day = shiftRoutineDate(first, index);
    if (routineOccursOn(item, day) && !skipRoutineOn(plan, day)) return day;
  }
  return null;
}

function previousRoutineDay(item, today, settledThrough, plan) {
  if (!item?.days?.length || today <= item.startsOn) return null;
  const limit = calendarLookout(plan);
  for (let index = 1; index <= limit; index += 1) {
    const day = shiftRoutineDate(today, -index);
    if (day < item.startsOn || (settledThrough && day <= settledThrough)) break;
    if (routineOccursOn(item, day) && !skipRoutineOn(plan, day)) return day;
  }
  return null;
}

export function verseIndex(surah, verse) {
  if (!inRange(surah, 1, surahs.length) || !inRange(verse, 1, surahs[surah - 1].verses)) throw Error('تحقق من السورة ورقم الآية.');
  return offsets[surah - 1] + verse - 1;
}

export function verseReference(index) {
  if (!inRange(index, 0, verseCount - 1)) return null;
  let surah = offsets.length - 1;
  while (offsets[surah] > index) surah -= 1;
  return { surah: surah + 1, name: surahs[surah].name, verse: 1 + index - offsets[surah] };
}

export function saveQuranTrack(state, draft) {
  const tracks = state?.tracks ?? [];
  const old = tracks.find(track => track.id === draft.id);
  if (!owns(trackNames, draft.id) || !validRecurrence(draft, true)) throw Error('اختر أيام الورد وتاريخ بدايته وتوقيتًا صالحًا.');
  if (!positive(draft.amount, 6236) || !positive(draft.minutes, 180)) throw Error('حدّد عدد الآيات ومدة الورد بالدقائق.');
  const position = draft.surah == null ? null : verseIndex(draft.surah, draft.verse);
  const limit = draft.lastSurah == null ? verseCount - 1 : verseIndex(draft.lastSurah, draft.lastVerse);
  const begin = position ?? old?.begin ?? 0;
  const cursor = position ?? old?.cursor ?? begin;
  if (begin > limit || (position != null && position > limit)) throw Error('يجب أن تكون آية النهاية عند موضع البداية أو بعده.');
  const loop = draft.id !== 'memorizing' && Boolean(draft.loop);
  const { id, startsOn, days, anchor, amount, minutes } = draft;
  const amountUnit = draft.amountUnit ?? old?.amountUnit ?? 'verses';
  if (!owns(quranUnits, amountUnit)) throw Error('اختر وحدة مقدار من وحدات الورد.');
  const sessions = draft.sessions ?? old?.sessions ?? [];
  if (!Array.isArray(sessions) || sessions.some(item => !item || [mainQuranSlot, flexibleQuranSlot].includes(item.id) || !/^[a-z0-9-]{1,40}$/u.test(item.id ?? '') ||
      !validAnchor(item.anchor) || (item.startsOn != null && !validRoutineDate(item.startsOn)) ||
      (item.minutes != null && !positive(item.minutes, 180)) || (item.amount != null && !positive(item.amount, verseCount)) ||
      (item.amountUnit != null && !owns(quranUnits, item.amountUnit))) || new Set(sessions.map(item => item.id)).size !== sessions.length) {
    throw Error('تحقّق من مواعيد الجلسات ومقاديرها.');
  }
  const starts = [anchor, ...sessions.map(item => item.anchor)].map(value => typeof value === 'string' ? value : `${value.prayer}:${value.offset}`);
  if (new Set(starts).size !== starts.length) throw Error('اجعل لكل جلسة وقتًا مختلفًا.');
  const limits = amountUnit === 'verses' ? optionalBounds(draft.minimum, amount, draft.maximum, verseCount) : {};
  const track = { id, startsOn, days: [...new Set(days)], anchor, amount, minutes, begin, cursor, limit, loop, ...limits,
    ...(amountUnit !== 'verses' && { amountUnit }), ...(sessions.length && { sessions: sessions.map(item => ({
      id: item.id, anchor: item.anchor, ...(item.startsOn && { startsOn: item.startsOn }), ...(item.minutes != null && { minutes: item.minutes }),
      ...(item.amount != null && { amount: item.amount }), ...(item.amountUnit != null && { amountUnit: item.amountUnit }),
    })) }) };
  return { ...state, tracks: old ? tracks.map(item => item.id === id ? track : item) : [...tracks, track] };
}

export function removeQuranTrack(state, id) {
  return { ...state, tracks: (state?.tracks ?? []).filter(track => track.id !== id) };
}

const prayers = Object.keys(prayerNames);
const memorizingMinutes = { fajr: 17, dhuhr: 17, asr: 20, maghrib: 10, isha: 17 };
const slotPhase = slot => slot.phase ?? (slot.anchor?.offset < 0 ? 'before' : 'after');
const trackFromSlots = (track, slots) => {
  const [first, ...remaining] = slots;
  const toFields = ({ anchor, minutes, amount, amountUnit, phase }) => ({ anchor, minutes, amount, amountUnit, phase });
  return { ...track, ...toFields(first), sessions: remaining.map(slot => ({
    id: slot.slotId, ...toFields(slot), ...(slot.startsOn && slot.startsOn > track.startsOn && { startsOn: slot.startsOn }),
  })) };
};

function memorizingPlan(track, today, prayerMinutes) {
  if (track?.portionLimits) return track;
  const original = track ?? { id: 'memorizing', startsOn: today, days: weekDays.map(([day]) => day), begin: 0, cursor: 0,
    limit: verseCount - 1, loop: false, sharedPlan: true };
  const slots = track ? quranSlotConfigurations(track) : prayers.map(prayer => ({
    slotId: `${prayer}-memorize`, anchor: { prayer, offset: 0 }, phase: 'after', minutes: memorizingMinutes[prayer],
  }));
  const assigned = slots.map(slot => {
    const prayer = slot.anchor?.prayer;
    const oldOffset = slot.anchor?.offset;
    const after = prayer && slotPhase(slot) === 'after';
    const prayerDuration = prayerMinutes?.[prayer] ?? defaultSettings.prayerMinutes[prayer];
    const anchor = after && !slot.phase ? { prayer, offset: Math.max(0, oldOffset - prayerDuration) } : slot.anchor;
    return { ...slot, anchor, ...(after && { phase: 'after' }), amountUnit: 'quarterPage', amount: 2 };
  });
  return trackFromSlots({ ...original, portionLimits: { minimum: 1, maximum: 4 } }, assigned);
}

function recitationPlan(track, today, memorizing) {
  const previous = track ? quranSlotConfigurations(track) : [];
  const memory = memorizing ? quranSlotConfigurations(memorizing) : [];
  const original = track ?? { id: 'reading', startsOn: today, days: weekDays.map(([day]) => day), begin: 0, cursor: 0,
    limit: verseCount - 1, loop: true, sharedPlan: true };
  const slots = prayers.flatMap(prayer => {
    const short = prayer === 'asr' || prayer === 'maghrib';
    const amount = short ? 1 : 2;
    const matchingMemory = memory.find(slot => slot.anchor?.prayer === prayer && slot.phase === 'after');
    return ['before', 'after'].map(phase => {
      const old = previous.find(slot => slot.anchor?.prayer === prayer && slotPhase(slot) === phase);
      const minutes = old && !track.sharedPlan ? old.minutes : phase === 'before' ? short ? 10 : 15 : short ? 10 : 18;
      const delay = matchingMemory ? matchingMemory.anchor.offset + matchingMemory.minutes : 0;
      return { slotId: old?.slotId ?? `${prayer}-${phase}`, startsOn: old?.startsOn, phase, amount, amountUnit: 'quarterHizb', minutes,
        anchor: { prayer, offset: phase === 'before' ? -minutes : delay } };
    });
  });
  // Keep the original main slot attached to the same prayer and phase for saved logs.
  const main = slots.find(slot => slot.slotId === mainQuranSlot) ?? slots[0];
  return trackFromSlots({ ...original, portionLimits: { minimum: 1, maximum: 3 } }, [main, ...slots.filter(slot => slot !== main)]);
}

export function ensureQuranPlan(routines, today, prayerMinutes) {
  if (!validRoutineDate(today)) return routines;
  const quran = routines?.quran;
  const tracks = quran?.tracks ?? [];
  const memory = tracks.find(track => track.id === 'memorizing');
  const recitation = tracks.find(track => track.id === 'reading' && track.sharedPlan) ?? tracks.find(track =>
    (track.id === 'reading' || track.id === 'reviewing') && track.amountUnit === 'halfHizb' && track.anchor?.prayer);
  const addMemory = !memory && (!tracks.length || recitation?.sharedPlan);
  if (tracks.length && !addMemory && (!memory || memory.portionLimits) && (!recitation || recitation.portionLimits)) return routines;
  const nextMemory = memory || addMemory ? memorizingPlan(memory, today, prayerMinutes) : null;
  const nextTracks = tracks.length ? tracks.map(track => track === memory ? nextMemory : track === recitation && !track.portionLimits ?
    recitationPlan(track, today, nextMemory) : track).concat(addMemory ? [nextMemory] : []) : [recitationPlan(null, today, nextMemory), nextMemory];
  return { ...routines, quran: { ...quran, tracks: nextTracks } };
}

function latestQuranLog(state, track) {
  return state?.logs?.findLast(event => event.id === track.id);
}

export function quranSlotLog(state, id, date, slotId) {
  return state?.logs?.find(entry => entry.id === id && entry.day === date && quranAssignedSlot(entry, slotId));
}

const quranSettled = item => item?.done || item?.skipped || item?.closed;
const quranInstant = now => now == null ? NaN : new Date(now).getTime();

export function quranDaySlots(track, date, plan) {
  if (!routineOccursOn(track, date) || skipRoutineOn(plan, date)) return [];
  return quranSlotConfigurations(track).filter(slot => date >= slot.startsOn)
    .map(slot => timedQuranSlot(slot, date, plan)).sort((first, second) => first.startsAt - second.startsAt);
}

function multiQuranOccurrence(state, track, today, plan, now) {
  const instant = quranInstant(now);
  const count = calendarLookout(plan);
  const first = today < track.startsOn ? track.startsOn : Number.isFinite(instant) ? shiftRoutineDate(today, -1) : today;
  const latest = latestQuranLog(state, track);
  const lastSlot = latest && quranDaySlots(track, latest.day, plan).find(slot => quranAssignedSlot(latest, slot.slotId));
  for (let index = 0; index < count; index += 1) {
    const date = shiftRoutineDate(first, index);
    if (latest && date < latest.day) continue;
    for (const slot of quranDaySlots(track, date, plan)) {
      const logged = quranSlotLog(state, track.id, date, slot.slotId);
      if (quranSettled(logged) || (Number.isFinite(instant) && slot.endsAt != null && slot.endsAt <= instant)) continue;
      if (latest?.day === date && !quranAssignedSlot(latest, slot.slotId) &&
          (slot.startsAt ?? 0) <= (latest.slotStart ?? lastSlot?.startsAt ?? Infinity)) continue;
      const target = track.portionLimits ? quranSessionLimits(track, slot, logged).target : logged?.target ?? quranPortionSize(track, track.cursor, slot);
      const remaining = Math.min(target - (logged?.credited ?? 0), track.limit - track.cursor + 1);
      if (remaining > 0) return { ...slot, remaining, needsReview: false };
    }
  }
  return null;
}

export function quranCheckIn(state, track, today, plan, now) {
  if (track.cursor > track.limit) return null;
  const latest = latestQuranLog(state, track);
  if (track.portionLimits || track.sessions?.length) {
    const instant = quranInstant(now);
    const current = multiQuranOccurrence(state, track, today, plan, now);
    const lastSlot = latest && quranDaySlots(track, latest.day, plan).find(slot => quranAssignedSlot(latest, slot.slotId));
    for (let offset = 0; offset < calendarLookout(plan); offset += 1) {
      const date = shiftRoutineDate(today, -offset);
      if (date < track.startsOn || (latest && date < latest.day)) break;
      const previous = quranDaySlots(track, date, plan).findLast(slot => {
        if (date === today && (!Number.isFinite(instant) || slot.endsAt == null || slot.endsAt > instant)) return false;
        if (current && (slot.startsAt ?? 0) >= (current.startsAt ?? Infinity)) return false;
        const logged = quranSlotLog(state, track.id, date, slot.slotId);
        if (quranSettled(logged) || logged?.reviewed) return false;
        return latest?.day !== date || quranAssignedSlot(latest, slot.slotId) ||
          (slot.startsAt ?? 0) > (latest.slotStart ?? lastSlot?.startsAt ?? Infinity);
      });
      if (previous) return previous;
    }
    return null;
  }
  const date = previousRoutineDay(track, today, latest?.day, plan);
  return date ? { date } : null;
}

export function quranOccurrence(state, track, today, plan, now) {
  if (track.cursor > track.limit) return null;
  if (track.portionLimits || track.sessions?.length) return multiQuranOccurrence(state, track, today, plan, now);
  const latest = state?.logs?.findLast(event => event.id === track.id && quranAssignedSlot(event, mainQuranSlot));
  const settledToday = latest?.day === today && quranSettled(latest);
  const nextDay = nextRoutineDay(track, settledToday ? shiftRoutineDate(today, 1) : today, plan);
  if (!nextDay) return null;
  const current = latest?.day === nextDay ? latest : null;
  const remaining = Math.min((current?.target ?? quranPortionSize(track)) - (current?.credited ?? 0), track.limit - track.cursor + 1);
  return remaining > 0 ? { date: nextDay, needsReview: false, remaining } : null;
}

export function quranCanRecord(target, today, now) {
  if (target?.portionLimits && target.startsAt != null) return target.startsAt <= quranInstant(now);
  return Boolean(target && (target.date <= today || (target.startsAt != null && target.startsAt <= quranInstant(now))));
}

export function quranDailyProgress(state, track, date, plan) {
  const logs = (state?.logs ?? []).filter(item => item.id === track.id && item.day === date);
  const slots = quranDaySlots(track, date, plan);
  const confirmed = logs.reduce((total, log) => total + (log.credited ?? 0), 0);
  const start = logs[0]?.before ?? track.cursor;
  if (track.portionLimits) {
    const sum = amount => {
      let position = start;
      return slots.reduce((total, slot) => {
        const verses = quranPortionSize(track, position, amount === undefined ? slot : { ...slot, amount });
        position += verses;
        if (position > track.limit && track.loop) position = track.begin;
        return total + verses;
      }, 0);
    };
    const goal = sum();
    const minimum = sum(track.portionLimits.minimum);
    const maximum = sum(track.portionLimits.maximum);
    return { goal, confirmed, minimum, maximum, remaining: Math.max(0, goal - confirmed), minimumMet: minimum > 0 && confirmed >= minimum, slots };
  }
  let position = start;
  const portions = slots.map(slot => {
    const amount = quranPortionSize(track, position, slot);
    position += amount;
    if (position > track.limit && track.loop) position = track.begin;
    return amount;
  });
  const goal = portions.reduce((total, amount) => total + amount, 0);
  const firstPortion = portions.find(amount => amount > 0) ?? 0;
  const available = track.loop ? verseCount : track.limit - (logs[0]?.before ?? track.cursor) + 1;
  const { minimum = 0, maximum = 0 } = routineBounds(goal, available, {
    minimum: Math.min(goal, track.minimum ?? (track.sharedPlan ? firstPortion : Math.ceil(firstPortion / 2))),
    maximum: track.maximum == null ? undefined : Math.max(goal, Math.min(available, track.maximum)),
  });
  return { goal, confirmed, minimum, maximum, remaining: Math.max(0, goal - confirmed), minimumMet: minimum > 0 && confirmed >= minimum, slots };
}

export function quranRhythm(state, track, today, plan, now) {
  const progress = quranDailyProgress(state, track, today, plan);
  const cue = quranOccurrence(state, track, today, plan, now);
  if (track.cursor > track.limit || today < track.startsOn) return { ...progress, cue };
  const instant = quranInstant(now);
  if (track.portionLimits) {
    if (!cue) return { ...progress, cue };
    const logged = quranSlotLog(state, track.id, cue.date, cue.slotId);
    const credited = logged?.credited ?? 0;
    const sessionLimits = quranSessionLimits(track, cue, logged);
    const available = quranCanRecord(cue, today, now);
    const room = quranReadingWindow(plan, today, now, new Set([cue.blockId]), cue.minutes);
    const full = Math.max(0, sessionLimits.target - credited);
    const minimum = Math.max(0, sessionLimits.minimum - credited);
    const readingMinutes = cue.minutes - Math.min(2, Math.floor(cue.minutes / 4));
    const fits = Math.floor(room.minutes * sessionLimits.target / readingMinutes);
    const short = minimum > 0 && fits >= minimum && fits < full;
    const recommended = short ? minimum : full;
    const canStart = available && fits >= Math.max(1, minimum) && (short || fits >= full);
    return { ...progress, cue, room, sessionLimits, recommended,
      reading: { ...cue, credited, remaining: full, available },
      opportunity: canStart ? { id: track.id, route: 'quran', title: trackNames[track.id], reference: referenceLabel(track.cursor),
        amount: recommended, portion: short ? track.portionLimits.minimum : cue.amount, amountUnit: cue.amountUnit, minimum,
        minutes: room.minutes, atCue: cue.scheduled && instant < cue.endsAt } : undefined };
  }
  const timedCue = cue?.slotId ? cue : progress.slots.find(slot => slot.date === cue?.date && slot.slotId === mainQuranSlot);
  const cueOngoing = Boolean(timedCue?.scheduled && timedCue.startsAt <= instant && instant < timedCue.endsAt);
  const useCue = quranCanRecord(cue, today, now) && (cue.date === today || cueOngoing) &&
    (progress.remaining > 0 || cue.date < today);
  const flexible = { date: today, slotId: flexibleQuranSlot, startsAt: Number.isFinite(instant) ? instant : undefined };
  const baseline = useCue ? cue.remaining : quranPortionSize(track);
  const full = Math.min(baseline, progress.remaining || baseline);
  if (!(full > 0)) return { ...progress, cue };

  const slot = useCue && cue.slotId ? cue : track;
  const minutes = slot.minutes ?? track.minutes;
  const ownBlocks = new Set(progress.slots.map(item => item.blockId));
  if (cueOngoing && timedCue?.blockId) ownBlocks.add(timedCue.blockId);
  const room = quranReadingWindow(plan, today, now, ownBlocks, minutes);
  const paceAmount = useCue ? quranPortionSize(track, track.cursor, slot) : baseline;
  const fits = room.minutes > 0 ? Math.max(1, Math.floor(room.minutes * paceAmount / minutes)) : 0;
  const minimum = Math.min(full, Math.max(1, progress.minimum - progress.confirmed || 1));
  const shortWindow = fits > 0 && fits < full;
  const recommended = shortWindow ? fits : full;
  return { ...progress, cue, room, recommended, reading: { ...(useCue ? cue : flexible), remaining: full },
    opportunity: fits > 0 && progress.remaining > 0 ? { id: track.id, route: 'quran', title: trackNames[track.id],
      reference: referenceLabel(track.cursor), amount: recommended, minimum, minutes: room.minutes, atCue: cueOngoing } : undefined };
}

export function quranOpportunity(state, today, plan, now) {
  const options = (state?.tracks ?? []).flatMap(track => {
    const opportunity = quranRhythm(state, track, today, plan, now).opportunity;
    return opportunity ? [opportunity] : [];
  });
  return options.sort((first, second) => Number(second.atCue) - Number(first.atCue) || first.minutes - second.minutes)[0] ?? null;
}

export function quranSessionLimits(track, slot = track, previous) {
  if (previous && (!track.portionLimits || previous.portionUnit === slot.amountUnit) &&
      [previous.target, previous.minimum, previous.maximum].every(Number.isFinite)) {
    return { target: previous.target, minimum: previous.minimum, maximum: previous.maximum };
  }
  const left = track.limit - track.cursor + 1;
  const cursor = previous?.before ?? track.cursor;
  const planned = quranPortionSize(track, cursor, slot);
  if (track.portionLimits) {
    const { minimum, maximum } = track.portionLimits;
    const at = amount => quranPortionSize(track, cursor, { ...slot, amount });
    return { target: planned, minimum: at(minimum), maximum: at(maximum) };
  }
  return { target: planned, ...routineBounds(planned, left, {
    minimum: track.minimum == null ? undefined : Math.min(track.minimum, planned),
    maximum: track.maximum == null ? undefined : Math.max(planned, Math.min(track.maximum, left)),
  }) };
}

export function recordQuran(state, { id, day, slotId, amount, end, portion, today, skipped = false, closeAtMinimum = false, plan, now, expectedCursor }) {
  const track = state?.tracks?.find(item => item.id === id);
  if (expectedCursor != null && expectedCursor !== track?.cursor) throw Error('تغيّر موضع الورد. افتح الجلسة الحالية ثم سجّل من جديد.');
  const occurrence = track && quranOccurrence(state, track, today, plan, now);
  const instant = quranInstant(now);
  const lateWindow = occurrence?.startsAt <= instant && occurrence?.endsAt > instant;
  const manual = slotId === flexibleQuranSlot && day === today && track && !track.portionLimits && today >= track.startsOn && track.cursor <= track.limit && !skipped && !closeAtMinimum;
  const current = manual ? { date: day, slotId, startsAt: Number.isFinite(instant) ? instant : undefined } :
    occurrence?.date === day && quranAssignedSlot(occurrence, slotId) && (day >= today || lateWindow) && quranCanRecord(occurrence, today, now) && occurrence;
  const checkIn = !current && track && quranCheckIn(state, track, today, plan, now);
  const previousSlot = checkIn?.date === day && quranAssignedSlot(checkIn, slotId) && checkIn;
  if (!current && !previousSlot) throw Error('اختر ورد اليوم أو الورد الذي يمكنك مراجعته.');
  const target = current || previousSlot;
  const logs = state.logs ?? [];
  const previous = quranSlotLog(state, id, day, slotId);
  const bounds = previous && !track.portionLimits ? { target: previous.target, ...routineBounds(previous.target, verseCount, previous) } :
    quranSessionLimits(track, target.amount == null ? track : target, previous);
  const choosePreset = track.portionLimits && ['minimum', 'target', 'maximum'].includes(portion);
  const minimumPreset = choosePreset && portion === 'minimum';
  const added = skipped || closeAtMinimum ? 0 : choosePreset ? Math.max(0, bounds[portion] - (previous?.credited ?? 0)) :
    end ? verseIndex(end.surah, end.verse) - track.cursor + 1 : amount;
  if ((!skipped && !closeAtMinimum && !minimumPreset && !positive(added, verseCount)) || track.cursor + added > verseCount) throw Error('سجّل آخر آية أنهيتها ضمن المصحف.');
  const credited = (previous?.credited ?? 0) + added;
  if (track.portionLimits && (credited > bounds.maximum || track.cursor + added > track.limit + 1)) throw Error('اختر مقدارًا ضمن الحد الأعلى لهذه الجلسة.');
  if (closeAtMinimum && (bounds.minimum == null || credited < bounds.minimum)) throw Error('سجّل مقدارًا يبلغ الحد الأدنى قبل إنهاء الجلسة.');
  const cursorAfter = track.cursor + added;
  const done = credited >= bounds.target || cursorAfter > track.limit;
  const cursor = cursorAfter > track.limit && track.loop ? track.begin : cursorAfter;
  const event = { id, day, credited, before: previous?.before ?? track.cursor, ...bounds,
    lastVerse: added ? cursorAfter - 1 : previous?.lastVerse, done, skipped,
    ...(track.portionLimits && { portionUnit: target.amountUnit }),
    ...((closeAtMinimum || minimumPreset) && { closed: true }), ...(minimumPreset && added > 0 && { closedWithReading: true }),
    ...(target.slotId && { slotId: target.slotId, slotStart: target.startsAt, anchor: target.anchor, phase: target.phase, ...(previousSlot && { reviewed: true }) }) };
  if (previous && (manual || track.portionLimits)) {
    const { lastChange, ...restored } = previous;
    event.lastChange = { cursor: track.cursor, event: restored };
  }
  return {
    ...state,
    tracks: state.tracks.map(item => item.id === id ? { ...item, cursor } : item),
    logs: [...logs.filter(entry => entry !== previous), event],
  };
}

export function undoQuran(state, id) {
  const entries = state?.logs ?? [];
  const last = entries.findLastIndex(entry => entry.id === id);
  if (last < 0) return state;
  const event = entries[last];
  const track = state?.tracks?.find(item => item.id === id);
  if (!track || event.before < track.begin || event.before > track.limit) throw Error('تم تغيير نطاق الورد منذ هذا التسجيل.');
  const resultingCursor = event.lastVerse == null ? event.before : event.lastVerse >= track.limit && track.loop ? track.begin : event.lastVerse + 1;
  if (resultingCursor !== track.cursor) throw Error('تم تغيير موضع الورد منذ هذا التسجيل.');
  if (event.lastChange) {
    const { cursor, event: restored } = event.lastChange;
    return { ...state, tracks: state.tracks.map(item => item.id === id ? { ...item, cursor } : item),
      logs: entries.map((entry, index) => index === last ? restored : entry) };
  }
  if (event.closed && !event.closedWithReading) return { ...state, logs: entries.map((entry, index) => index === last ? { ...event, closed: false } : entry) };
  return { ...state, tracks: state.tracks.map(item => item.id === id ? { ...item, cursor: event.before } : item),
    logs: entries.filter((_, index) => index !== last) };
}

export function saveTrainingSettings(state, draft) {
  const previousMode = state?.settings && (state.settings.mode ?? 'fixed');
  const mode = draft.mode ?? previousMode ?? (draft.days?.length ? 'fixed' : 'rolling');
  const rolling = mode === 'rolling';
  if (draft.days != null && !Array.isArray(draft.days)) throw Error('تحقق من أيام التدريب.');
  const days = [...new Set(draft.days ?? [])].sort((first, second) => first - second);
  const cadenceLimit = Math.floor(7 / (draft.restDays + 1));
  const savedTarget = draft.sessionsPer7Days ?? state?.settings?.sessionsPer7Days;
  const sessionsPer7Days = savedTarget ?? Math.min(3, cadenceLimit);
  if (!['fixed', 'rolling'].includes(mode) || !validRoutineDate(draft.startsOn) || !days.every(day => inRange(day, 0, 6)) ||
    !positive(draft.minutes, 360) || !inRange(draft.deloadEvery, 0, 24) ||
    draft.deloadEvery === 1 || !inRange(draft.restDays, 0, 6)) throw Error('تحقق من أوقات التدريب والمدة والراحة.');
  if (rolling && !positive(sessionsPer7Days, cadenceLimit)) {
    throw Error('خفّض هدف الحصص أو أيام التعافي ليصبح الإيقاع ممكنًا في كل سبعة أيام.');
  }
  if (!rolling && !validRecurrence({ ...draft, days }, true)) throw Error('اختر أيام الحصص ووقت بدايتها.');
  if (!rolling && days.some((day, index) => (days[index + 1] ?? days[0] + 7) - day <= draft.restDays)) {
    throw Error('اترك أيام راحة كافية بين كل حصتين، حتى عند نهاية الأسبوع.');
  }
  const { startsOn, anchor, minutes, deloadEvery, restDays } = draft;
  const venues = draft.venues && Object.fromEntries(Object.entries(draft.venues).map(([key, profile]) => {
    if (!owns(venueDefaults, key) || !['kg', 'lb'].includes(profile.unit) || !Number.isFinite(profile.step) || profile.step <= 0 || profile.step > 100 ||
      (profile.barMass != null && (!Number.isFinite(profile.barMass) || profile.barMass <= 0 || profile.barMass > 100)) ||
      !Array.isArray(profile.equipment) || profile.equipment.some(item => !owns(equipmentNames, item) || item === 'any')) throw Error('تحقق من الأجهزة ووحدة الوزن وتدرّج الحمل.');
    return [key, { ...profile, equipment: [...new Set(profile.equipment)] }];
  }));
  return { ...state, revision: (state?.revision ?? 0) + 1, settings: { mode, startsOn, days, anchor, minutes, deloadEvery, restDays,
    ...((rolling || positive(savedTarget, 7)) && { sessionsPer7Days }),
    ...(typeof draft.autoRest === 'boolean' && { autoRest: draft.autoRest }), ...(venues && { venues }) } };
}

export function saveExercise(state, draft) {
  if (!nameIsValid(draft.name) || !positive(draft.sets, 20) || !positive(draft.reps, 100)) throw Error('أدخل اسم التمرين والمجموعات والتكرارات.');
  if (draft.kg != null && (!Number.isFinite(draft.kg) || draft.kg < 0 || draft.kg > 1500)) throw Error('تحقق من الوزن.');
  if (!Array.isArray(draft.days) || draft.days.some(day => state?.settings?.mode === 'rolling' ? !inRange(day, 0, 6) : !state?.settings?.days.includes(day))) {
    throw Error('اختر يومًا موجودًا في برنامج التمرين.');
  }
  const { repsMax, equipment, movement, loadMode, increment, restSeconds, primary, unilateral } = draft;
  if ((repsMax != null && !inRange(repsMax, draft.reps, 100)) || (equipment && !owns(equipmentNames, equipment)) ||
    (movement && !owns(movementNames, movement)) || (loadMode && !owns(loadModeNames, loadMode)) ||
    (increment != null && (!Number.isFinite(increment) || increment <= 0 || increment > 100)) ||
    (restSeconds != null && !inRange(restSeconds, 15, 600))) throw Error('تحقق من نطاق التكرار والجهاز وتدرّج الحمل ووقت الراحة.');
  const { minimum, maximum } = optionalBounds(draft.minimumSets, draft.sets, draft.maximumSets, 20);
  const exercise = { id: draft.id, name: draft.name.trim(), sets: draft.sets, reps: draft.reps, kg: draft.kg, days: [...new Set(draft.days)],
    ...(minimum != null && { minimumSets: minimum }), ...(maximum != null && { maximumSets: maximum }),
    ...(repsMax != null && { repsMax }), ...(equipment && { equipment }), ...(movement && { movement }), ...(loadMode && { loadMode }),
    ...(increment != null && { increment }), ...(restSeconds != null && { restSeconds }), ...(primary && { primary: true }), ...(unilateral && { unilateral: true }) };
  return { ...state, revision: (state?.revision ?? 0) + 1, exercises: [...(state?.exercises ?? []).filter(item => item.id !== exercise.id), exercise] };
}

const suggestedExercises = [
  { id: 'preset-squat', name: 'قرفصاء بوزن الجسم', movement: 'squat', reps: 8 },
  { id: 'preset-push', name: 'ضغط مائل على سطح ثابت', movement: 'push', reps: 6 },
  { id: 'preset-hinge', name: 'جسر الورك', movement: 'hinge', reps: 8 },
  { id: 'preset-pull', name: 'سحب لوحي الكتف على البطن', movement: 'pull', reps: 8 },
  { id: 'preset-core', name: 'تمرين الطائر والكلب', movement: 'core', reps: 6 },
];

export function enableSuggestedTraining(routines, today) {
  if (routines?.training?.settings) return routines;
  const training = saveTrainingSettings(routines?.training, {
    startsOn: today, mode: 'rolling', days: [], minutes: 35, deloadEvery: 4, restDays: 1, sessionsPer7Days: 3,
  });
  if (training.exercises?.length) return { ...routines, training };
  return { ...routines, training: suggestedExercises.reduce((current, exercise) => saveExercise(current, {
    ...exercise, sets: 2, days: [], equipment: 'bodyweight', loadMode: 'bodyweight', restSeconds: 60,
  }), { ...training, sharedPlan: true }) };
}

export function removeExercise(state, id) {
  return { ...state, revision: (state?.revision ?? 0) + 1, exercises: (state?.exercises ?? []).filter(item => item.id !== id) };
}

const hasTrainingWork = log => !log.skipped && log.exercises.some(row => (row.performed ?? 0) > 0);
const finishedTraining = log => hasTrainingWork(log) && (log.complete || log.closed);

export function trainingRhythm(state, day, plan) {
  const settings = state?.settings;
  if (settings?.mode !== 'rolling' || !validRoutineDate(day)) return null;
  const logs = state.logs ?? [];
  const target = settings.sessionsPer7Days;
  const from = shiftRoutineDate(day, -6);
  const completed = new Set(logs.filter(log => log.day >= from && log.day <= day && finishedTraining(log)).map(log => log.day)).size;
  const base = { completed, target, eligible: false };
  const current = logs.find(log => log.day === day);
  if (current && finishedTraining(current)) return { ...base, status: 'done' };
  if (day < settings.startsOn) return { ...base, status: 'upcoming', date: settings.startsOn };
  if (skipRoutineOn(plan, day) || current?.skipped) return { ...base, status: 'rest' };
  if (current && !current.closed && !current.complete) return { ...base, status: 'ready', eligible: true };
  const lastWork = logs.findLast(log => log.day < day && hasTrainingWork(log));
  const date = lastWork && shiftRoutineDate(lastWork.day, settings.restDays + 1);
  if (date && date > day) return { ...base, status: 'recovery', date };
  if (completed >= target) return { ...base, status: 'goal' };
  return { ...base, status: 'ready', eligible: true };
}

export function trainingTargets(state, day, plan) {
  const settings = state?.settings;
  const rolling = settings?.mode === 'rolling';
  const saved = state?.logs?.find(log => log.day === day);
  if (saved) {
    if (saved.complete || saved.skipped || saved.closed) return saved;
    return { ...saved, exercises: saved.exercises.map(row => {
      const { minimum, maximum } = routineBounds(row.sets, 20, {
        minimum: row.minimumSets, maximum: row.maximumSets, fixedMaximum: true,
      });
      return { ...row, minimumSets: minimum, maximumSets: maximum };
    }) };
  }
  if (rolling ? !trainingRhythm(state, day, plan)?.eligible : !routineOccursOn(settings, day)) return null;
  const weeks = Math.floor((dateTime(day) - dateTime(settings.startsOn)) / (dayLength * 7)) + 1;
  const deload = settings.deloadEvery > 1 && weeks % settings.deloadEvery === 0;
  const earlier = state.logs?.findLast(log => log.day < day && hasTrainingWork(log));
  const recent = earlier && dateTime(day) - dateTime(earlier.day) <= dayLength * 7;
  const unfinished = new Set(recent ? earlier.exercises.filter(row => row.performed > 0 && row.performed < row.sets).map(row => row.id) : []);
  const scale = sets => deload ? Math.max(1, Math.ceil(sets / 2)) : sets;
  const exercises = (state.exercises ?? []).filter(exercise => rolling || !exercise.days.length || exercise.days.includes(weekday(day)))
    .map(row => {
      const sets = scale(row.sets);
      const { minimum, maximum } = routineBounds(sets, 20, { fixedMaximum: true,
        minimum: row.minimumSets == null ? undefined : scale(row.minimumSets),
        maximum: row.maximumSets == null ? undefined : scale(row.maximumSets),
      });
      return { ...row, sets, minimumSets: minimum, maximumSets: maximum, carry: unfinished.has(row.id) };
    })
    .sort((first, second) => Number(Boolean(second.primary)) - Number(Boolean(first.primary)) || Number(second.carry) - Number(first.carry));
  return { day, week: weeks, deload, exercises };
}

export function trainingOccurrence(state, today, plan) {
  const settings = state?.settings;
  if (!settings) return null;
  if (settings.mode === 'rolling') {
    const first = today < settings.startsOn ? settings.startsOn : today;
    for (let offset = 0; offset <= calendarLookout(plan); offset += 1) {
      const date = shiftRoutineDate(first, offset);
      if (trainingRhythm(state, date, plan)?.eligible) return { date, needsReview: false };
    }
    return null;
  }
  const latest = (state.logs ?? []).at(-1);
  const settledToday = latest?.day === today && (latest.complete || latest.skipped || latest.closed);
  const next = nextRoutineDay(settings, settledToday ? shiftRoutineDate(today, 1) : today, plan);
  return next ? { date: next, needsReview: false } : null;
}

export function trainingCheckIn(state, today, plan) {
  const rolling = state?.settings?.mode === 'rolling';
  const latest = state?.logs?.findLast(log => rolling ? log.day < today && hasTrainingWork(log) : log.skipped || log.closed || log.complete || hasTrainingWork(log));
  const date = rolling ? null : previousRoutineDay(state?.settings, today, latest?.day, plan);
  if (date) return { date, needsReview: true };
  if (latest && latest.day < today && dateTime(today) - dateTime(latest.day) <= dayLength * 7 &&
      !latest.skipped && !latest.closed && !latest.complete && !latest.reviewed && !skipRoutineOn(plan, latest.day)) {
    return { date: latest.day, needsReview: true };
  }
  return null;
}

function storeTrainingLog(state, event, day = event?.day) {
  const logs = (state.logs ?? []).filter(log => log.day !== day);
  if (event) logs.push(event);
  logs.sort((first, second) => first.day.localeCompare(second.day));
  return { ...state, logs, revision: (state.revision ?? 0) + 1 };
}

export function recordTraining(state, { day, today, actual, skipped = false, closeAtMinimum = false, plan }) {
  const occurrence = day === today ? trainingOccurrence(state, today, plan) : day < today && trainingCheckIn(state, today, plan);
  if (!occurrence || occurrence.date !== day) throw Error('سجّل حصة اليوم أو الحصة التي يمكنك مراجعتها.');
  const session = trainingTargets(state, day, plan);
  if (!session.exercises.length && !skipped) throw Error('أضف تمارينك أولًا.');
  if (skipped && session.exercises.some(row => row.performed)) throw Error('الحصة فيها مجموعات مسجّلة. احفظ ما أُنجز منها.');
  const exercises = session.exercises.map(target => {
    const { performed = target.performed ?? 0, reps = target.actualReps, kg = target.actualKg } = skipped ? {} : actual?.[target.id] ?? {};
    const maximum = target.maximumSets ?? target.sets;
    const recorded = (target.actualSets ?? []).filter(set => set.kind !== 'warmup').length;
    if (!inRange(performed, recorded, maximum)) throw Error(`المجموعات في «${target.name}» من ${routineNumber(recorded)} إلى ${routineNumber(maximum)}.`);
    if ((reps != null && !positive(reps, 300)) || (kg != null && (!Number.isFinite(kg) || kg < 0 || kg > 1500))) throw Error('تحقق من التكرارات والوزن.');
    return { ...target, performed, actualReps: performed ? reps : undefined, actualKg: performed ? kg : undefined };
  });
  if (!skipped && !exercises.some(exercise => exercise.performed)) throw Error('سجّل مجموعة واحدة على الأقل أو اختر «لم أبدأ الحصة».');
  if (closeAtMinimum && !exercises.every(exercise => exercise.performed >= (exercise.minimumSets ?? exercise.sets))) {
    throw Error('سجّل ما يبلغ الحد الأدنى لكل تمرين قبل إنهاء الحصة.');
  }
  const event = { ...session, exercises, skipped, complete: !skipped && exercises.every(exercise => exercise.performed >= exercise.sets),
    ...(closeAtMinimum && { closed: true }), ...(day < today && { reviewed: true }) };
  return storeTrainingLog(state, event);
}

export function undoTraining(state) {
  const latest = state?.logs?.at(-1);
  if (!latest) return state;
  if (latest.closed) return storeTrainingLog(state, { ...latest, closed: false, closure: undefined });
  return latestTrainingSet(latest) ? undoTrainingSet(state, { today: latest.day }) : storeTrainingLog(state, null, latest.day);
}

export function latestTrainingSet(session) {
  let latest;
  for (const row of session?.exercises ?? []) {
    for (const item of row.actualSets ?? []) {
      if (!latest || item.sequence > latest.sequence) latest = { ...item, exerciseId: row.id };
    }
  }
  return latest;
}

function trainingVariants(session, settings, venueId, substitutions = {}) {
  const hasWork = session.exercises.some(row => row.performed > 0 || row.actualSets?.length);
  const venue = workoutVenue(settings, session.venue ?? (hasWork ? 'gym' : venueId));
  const exercises = session.exercises.map(row => {
    if (row.actualSets?.length || row.performed > 0) return row.variantKey ? { ...row, available: true } : exerciseVariant(row, venue);
    if (row.variantKey && !substitutions[row.id]) return { ...row, available: row.equipment === 'any' || venue.equipment.includes(row.equipment) };
    return exerciseVariant(row, venue, substitutions[row.id]);
  });
  return { venue, exercises };
}

export function workoutSession(state, { day, plan, now, venueId, substitutions, short = false } = {}) {
  const session = trainingTargets(state, day, plan);
  if (!session) return null;
  const { venue, exercises } = trainingVariants(session, state.settings, venueId, substitutions);
  const rows = exercises.map(row => {
    const recommendation = workoutRecommendation(state, row, day, venue, session.deload);
    const trend = comparableWorkoutProgress(state, row, day);
    return { ...row, recommendation, trend };
  });
  const paceFor = row => workoutPace(state, row, day);
  const pending = rows.filter(row => row.available !== false && (row.performed ?? 0) < row.sets);
  const barrier = availableWorkoutTime(state.settings, plan, day, now,
    pending.length ? Math.min(...pending.map(row => { const pace = paceFor(row); return pace.work + pace.rest; })) : 60);
  const completedCost = rows.reduce((total, row) => {
    const pace = paceFor(row);
    return total + (row.performed ?? 0) * (pace.work + pace.rest);
  }, 0);
  const modeSeconds = Math.max(0, (short ? Math.min(state.settings.minutes, Math.max(6, Math.floor(state.settings.minutes / 2))) :
    state.settings.minutes) * 60 - completedCost);
  const latestSet = latestTrainingSet(session);
  const projected = rows.map(row => row.recommendation.targetedDeload ? { ...row, sets: row.minimumSets ?? Math.ceil(row.sets / 2) } : row);
  const allocation = planWorkoutSets(projected, paceFor, Math.min(barrier.seconds, modeSeconds), short, latestSet?.exerciseId);
  return {
    session, venue, rows, allocation, capacity: barrier, latestSet,
    ...(latestSet?.kind === 'work' && state.settings.autoRest !== false && { restUntil: latestSet.at + latestSet.restAfter * 1000 }),
  };
}

export function trainingOpportunity(state, { day, plan, now }) {
  if (!trainingRhythm(state, day, plan)?.eligible) return null;
  const workout = workoutSession(state, { day, plan, now });
  if (!workout?.allocation.next) return null;
  return { exercise: workout.allocation.next, minutes: Math.ceil(workout.allocation.duration / 60), continuing: workout.rows.some(row => row.performed > 0) };
}

function validateSetRevision(state, expectedRevision) {
  if (expectedRevision != null && expectedRevision !== (state?.revision ?? 0)) throw Error('حدّث عرض الحصة ثم أعد العملية.');
}

function validSubstitution(substitute) {
  return !substitute || (nameIsValid(substitute.name) && owns(equipmentNames, substitute.equipment) &&
    (substitute.loadMode == null || owns(loadModeNames, substitute.loadMode)));
}

export function recordTrainingSet(state, { today, day = today, plan, now, expectedRevision, exerciseId, venueId, substitutions,
  id, kind = 'work', reps, kg, rir, leftReps, rightReps, workSeconds, restSeconds, transitionSeconds, discomfort = false }) {
  validateSetRevision(state, expectedRevision);
  const session = day === today && !skipRoutineOn(plan, day) && trainingTargets(state, day, plan);
  if (!session || session.skipped || session.closed || session.complete) throw Error('افتح حصة اليوم المتاحة للتسجيل.');
  if (!Object.values(substitutions ?? {}).every(validSubstitution)) throw Error('اكتب اسم البديل واختر جهازه.');
  const { venue, exercises } = trainingVariants(session, state.settings, venueId, substitutions);
  const target = exercises.find(row => row.id === exerciseId);
  if (!target || !target.available || !['warmup', 'work'].includes(kind)) throw Error('اختر تمرينًا متاحًا في هذا المكان.');
  const at = new Date(now).getTime();
  if (!Number.isFinite(at) || !nameIsValid(id) || exercises.some(row => row.actualSets?.some(set => set.id === id))) {
    throw Error('لا يمكن تسجيل المجموعة نفسها مرتين.');
  }
  if ([reps, leftReps, rightReps].some(value => value != null && !positive(value, 300)) ||
    (kg != null && (!Number.isFinite(kg) || kg < 0 || kg > 1500)) || (rir != null && !inRange(rir, 0, 9)) ||
    (workSeconds != null && !inRange(workSeconds, 5, 300)) || (restSeconds != null && !inRange(restSeconds, 15, 600)) ||
    (transitionSeconds != null && !inRange(transitionSeconds, 10, 900))) throw Error('تحقق من التكرارات والوزن والجهد.');
  if (kind === 'work' && (target.performed ?? 0) >= (target.maximumSets ?? target.sets)) throw Error('وصلت إلى سقف مجموعات التمرين.');
  const actual = {
    id, kind, at, sequence: (state.revision ?? 0) + 1,
    ...(reps != null && { reps }), ...(kg != null && { kg }), ...(rir != null && { rir }),
    ...(leftReps != null && { leftReps }), ...(rightReps != null && { rightReps }),
    ...(workSeconds != null && { workSeconds }), ...(restSeconds != null && { restSeconds }),
    ...(transitionSeconds != null && { transitionSeconds }), ...(discomfort && { discomfort: true }),
    ...(kind === 'work' && { restAfter: workoutPace(state, target, day).rest }),
  };
  const saved = exercises.map(row => row.id !== exerciseId ? row : {
    ...row, performed: (row.performed ?? 0) + Number(kind === 'work'),
    ...(row.actualSets == null && { legacyReps: row.actualReps, legacyKg: row.actualKg }),
    actualSets: [...row.actualSets ?? [], actual],
    ...(kind === 'work' && reps != null && { actualReps: reps }), ...(kind === 'work' && kg != null && { actualKg: kg }),
  });
  return storeTrainingLog(state, { ...session, venue: venue.id, exercises: saved, skipped: false,
    complete: saved.every(exercise => (exercise.performed ?? 0) >= exercise.sets) });
}

export function undoTrainingSet(state, { today, expectedRevision }) {
  validateSetRevision(state, expectedRevision);
  const session = state?.logs?.find(log => log.day === today);
  const latest = latestTrainingSet(session);
  if (!latest) throw Error('لا توجد مجموعة مسجلة للتراجع عنها.');
  const exercises = session.exercises.map(row => {
    if (row.id !== latest.exerciseId) return row;
    const actualSets = row.actualSets.filter(item => item.id !== latest.id);
    const remaining = actualSets.filter(item => item.kind === 'work');
    return {
      ...row, actualSets, performed: row.performed - Number(latest.kind === 'work'),
      actualReps: remaining.findLast(item => item.reps != null)?.reps ?? row.legacyReps,
      actualKg: remaining.findLast(item => item.kg != null)?.kg ?? row.legacyKg,
    };
  });
  if (!exercises.some(row => row.performed || row.actualSets?.length)) return storeTrainingLog(state, null, today);
  return storeTrainingLog(state, { ...session, exercises, complete: false, closed: false, closure: undefined });
}

export function closeTrainingShort(state, { today, expectedRevision, reason }) {
  validateSetRevision(state, expectedRevision);
  const session = state?.logs?.find(log => log.day === today);
  if (!session || session.closed || session.complete || !session.exercises.some(row => row.performed) ||
    !['minimum', 'time', 'equipment', 'discomfort', 'choice'].includes(reason)) throw Error('سجّل مجموعة على الأقل واختر سبب إنهاء الحصة.');
  const reached = session.exercises.every(row => row.performed >= (row.minimumSets ?? row.sets));
  if (reason === 'minimum' && !reached) throw Error('سجّل الحد الأدنى لكل تمرين قبل اختيار هذا الإنهاء.');
  return storeTrainingLog(state, { ...session, closed: true, closure: reason });
}

export function trainingWeekProgress(state, today, weekStart = 6) {
  if (!state?.settings) return { rows: [], visits: 0, recovery: 0 };
  const rolling = state.settings.mode === 'rolling';
  const start = shiftRoutineDate(today, rolling ? -6 : -((weekday(today) - weekStart + 7) % 7));
  const rows = new Map();
  for (let offset = 0; offset < (rolling ? 1 : 7); offset++) {
    const date = rolling ? (today < state.settings.startsOn ? state.settings.startsOn : today) : shiftRoutineDate(start, offset);
    const projected = trainingTargets({ ...state, logs: [] }, date);
    const multiplier = rolling ? state.settings.sessionsPer7Days : 1;
    for (const exercise of projected?.exercises ?? []) {
      const key = exercise.movement ?? 'other';
      const row = rows.get(key) ?? { id: key, minimum: 0, goal: 0, maximum: 0, actual: 0 };
      row.minimum += (exercise.minimumSets ?? exercise.sets) * multiplier;
      row.goal += exercise.sets * multiplier;
      row.maximum += (exercise.maximumSets ?? exercise.sets) * multiplier;
      rows.set(key, row);
    }
  }
  let visits = 0;
  let recovery = 0;
  for (const log of state.logs ?? []) {
    if (log.day < start || log.day > today || !hasTrainingWork(log)) continue;
    visits++;
    if (log.closed || log.complete || (!rolling && log.deload)) recovery++;
    for (const exercise of log.exercises) {
      const key = exercise.movement ?? 'other';
      const row = rows.get(key) ?? { id: key, minimum: 0, goal: 0, maximum: 0, actual: 0 };
      row.actual += exercise.performed ?? 0;
      rows.set(key, row);
    }
  }
  return { rows: [...rows.values()], visits, recovery };
}

export function saveHabit(state, draft, today) {
  const { id, startsOn, days, anchor, minutes, unit, target } = draft;
  const simple = draft.simple === true;
  const periodId = simple && typeof draft.periodId === 'string' ? draft.periodId.trim() : '';
  const periodOffset = draft.periodOffset ?? 0;
  const periodEdge = periodId && draft.periodEdge === 'end' ? 'end' : undefined;
  const afterPrayer = simple && draft.afterPrayer === true;
  const notes = simple ? String(draft.notes ?? '').trim() : '';
  const direction = unit !== 'check' && draft.direction === 'reduce' ? 'reduce' : 'increase';
  const limit = unit === 'minutes' ? 1440 : 10000;
  if (!nameIsValid(draft.name) || !validRecurrence(draft, false, simple ? validHabitAnchor : validAnchor) || !['check', 'count', 'minutes'].includes(unit) ||
    (unit !== 'check' && !inRange(target, direction === 'reduce' ? 0 : 1, limit)) || ((anchor || periodId) && !positive(minutes, 360)) ||
    (periodId && (anchor || !inRange(periodOffset, 0, 1439))) || (afterPrayer && (!anchor?.prayer || anchor.offset < 0)) || notes.length > 4000) {
    throw Error('أدخل اسم العادة وأيامها وهدفًا صالحًا.');
  }
  const limits = unit === 'check' ? {} : optionalBounds(direction === 'increase' ? draft.minimum : undefined, target, draft.maximum, limit);
  const items = state?.items ?? [];
  const old = items.find(habit => habit.id === id);
  const lastPlan = old?.plans?.at(-1);
  const effective = old ? [startsOn, simple ? today : shiftRoutineDate(today, 1)].sort().at(-1) : startsOn;
  const activeDays = [...new Set(days)];
  if (simple) activeDays.sort();
  const plan = { from: effective, startsOn, days: activeDays, anchor, minutes: anchor || periodId ? minutes : undefined,
    unit, target: unit === 'check' ? 1 : target, ...(direction === 'reduce' && { direction }), ...limits,
    ...(periodId && { periodId, periodOffset }), ...(periodEdge && { periodEdge }), ...(afterPrayer && { afterPrayer }) };
  const samePlan = simple && lastPlan && [...new Set([...Object.keys(lastPlan), ...Object.keys(plan)])]
    .every(key => key === 'from' || JSON.stringify(lastPlan[key]) === JSON.stringify(plan[key]));
  const newPlans = samePlan ? old.plans : lastPlan ? [...old.plans.filter(item => item.from < effective), plan] : [plan];
  const newHabit = { ...old, id, name: draft.name.trim(), kind: draft.kind === 'avoid' ? 'avoid' : 'build', plans: newPlans, endedOn: old?.endedOn,
    ...(simple && { simple, notes }) };
  return { ...state, items: old ? items.map(item => item.id === id ? newHabit : item) : [...items, newHabit] };
}

export function archiveHabit(state, id, today) {
  return { ...state, items: (state?.items ?? []).map(item => item.id === id ? { ...item, endedOn: today } : item) };
}

export function habitSettingsFor(habit, day) {
  if (habit.endedOn && day >= habit.endedOn) return null;
  const settings = habit.plans.findLast(plan => plan.from <= day);
  return routineOccursOn(settings, day) ? settings : null;
}

export function habitOutcome(total, { target, minimum, maximum, direction, confirmed, resting }) {
  const completed = !resting && (direction === 'reduce' ? Boolean(confirmed) && total <= target : total >= target);
  const reachedMinimum = !resting && minimum != null && direction !== 'reduce' && total >= minimum;
  const exceeded = !resting && maximum != null && total > maximum;
  return { completed, reachedMinimum, exceeded };
}

export function habitProgress(state, habit, day) {
  const settings = habitSettingsFor(habit, day);
  const log = (state?.logs ?? []).find(item => item.id === habit.id && item.day === day);
  const entries = log?.entries ?? [];
  const total = entries.reduce((sum, entry) => sum + entry, 0);
  const basis = log ?? settings;
  const target = basis?.target ?? 1;
  const unit = basis?.unit ?? 'check';
  const direction = basis?.direction ?? 'increase';
  const bounds = unit === 'check' ? {} : routineBounds(target, unit === 'minutes' ? 1440 : 10000, { ...basis, direction });
  const values = { target, ...bounds, direction,
    confirmed: log?.confirmed === true, resting: log?.resting === true };
  return { settings, total, unit, entries, ...values, ...habitOutcome(total, values) };
}

export function recordHabit(state, { id, day, today, type, amount }) {
  const habit = state?.items?.find(item => item.id === id);
  const settings = habit && habitSettingsFor(habit, day);
  if (!settings || day > today) throw Error('هذا اليوم خارج خطة العادة.');
  const progress = habitProgress(state, habit, day);
  if (type === 'add' && (progress.unit === 'check' || !positive(amount, progress.unit === 'minutes' ? 1440 : 10000))) throw Error('أدخل مقدارًا صحيحًا.');
  if (!['add', 'undo', 'rest', 'toggle', 'confirm'].includes(type)) throw Error('الإجراء غير معروف.');
  if (type === 'toggle' && progress.unit !== 'check') throw Error('سجّل العدد أو الدقائق لهذه العادة.');
  if (type === 'confirm' && progress.direction !== 'reduce') throw Error('التأكيد متاح لعادات التقليل.');
  let { entries, resting, confirmed } = progress;
  if (type === 'undo') {
    if (resting) resting = false;
    else if (confirmed) confirmed = false;
    else entries = entries.slice(0, -1);
  } else if (type === 'rest') resting = !resting;
  else if (type === 'confirm') { resting = false; confirmed = !confirmed; }
  else {
    resting = false;
    confirmed = false;
    entries = type === 'toggle' ? (progress.completed ? [] : [1]) : [...entries, amount];
  }
  const logs = (state.logs ?? []).filter(entry => entry.id !== id || entry.day !== day);
  if (entries.length || resting || confirmed) logs.push({ id, day, entries, resting, target: progress.target, unit: progress.unit,
    ...(progress.direction === 'reduce' && { direction: 'reduce', confirmed }),
    ...(progress.minimum != null && { minimum: progress.minimum }), ...(progress.maximum != null && { maximum: progress.maximum }) });
  return { ...state, logs };
}

export function habitStreak(state, habit, today) {
  const logs = new Map((state?.logs ?? []).filter(item => item.id === habit.id).map(item => [item.day, item]));
  if (!logs.size) return 0;
  const earliest = habit.plans[0]?.from ?? today;
  const first = habit.endedOn && habit.endedOn <= today ? shiftRoutineDate(habit.endedOn, -1) : today;
  let streak = 0;
  for (let day = first; day >= earliest; day = shiftRoutineDate(day, -1)) {
    if (!habitSettingsFor(habit, day)) continue;
    const log = logs.get(day);
    if (log?.resting) continue;
    if (log && habitOutcome(log.entries.reduce((sum, entry) => sum + entry, 0), log).completed) streak += 1;
    else if (day !== today) break;
  }
  return streak;
}

function block(id, title, kind, { days, startsOn, anchor, minutes }, endsOn) {
  return { id, title, kind, days, startsOn, start: anchor, duration: minutes, ...(endsOn && { endsOn }) };
}

export function quranSlotLabel(anchor, phase) {
  if (typeof anchor === 'string') return anchor;
  if (!anchor) return 'جلسة الورد';
  const name = prayerNames[anchor.prayer];
  const when = phase === 'before' || anchor.offset < 0 ? 'قبل' : phase === 'after' || anchor.offset > 0 ? 'بعد' : 'مع';
  return `${when} ${name}`;
}

export function routineBlocks(state, { today } = {}) {
  const quran = state?.quran;
  const tracks = (quran?.tracks ?? []).filter(track => track.cursor <= track.limit);
  const settings = state?.training?.settings;
  const habits = state?.habits?.items ?? [];
  const trainingBlocks = settings && settings.mode !== 'rolling' ? [block('training', 'التمرين', 'training', settings)] : [];
  return [
    ...tracks.flatMap(track => {
      const progress = today && !track.portionLimits && quranDailyProgress(quran, track, today);
      const complete = progress?.goal > 0 && progress.remaining === 0;
      return quranSlotConfigurations(track).map(slot => {
        const omit = complete || (today && track.portionLimits && quranSettled(quranSlotLog(quran, track.id, today, slot.slotId)));
        return { ...block(slot.blockId, `الورد · ${trackNames[track.id]}${track.sessions?.length ? ` · ${quranSlotLabel(slot.anchor, slot.phase)}` : ''}`,
          'quran', { ...slot, days: track.days }), ...(slot.phase && { prayerPhase: slot.phase }), ...(slot.afterPrayer && { afterPrayer: true }),
          ...(omit && { omitDays: [today] }) };
      });
    }),
    ...trainingBlocks,
    ...habits.flatMap(habit => habit.plans.flatMap((plan, index, plans) => {
      if (!plan.anchor && !plan.periodId) return [];
      const stopsBefore = [plans[index + 1]?.from, habit.endedOn].filter(Boolean).sort()[0];
      const startsOn = plan.startsOn > plan.from ? plan.startsOn : plan.from;
      if (stopsBefore && stopsBefore <= startsOn) return [];
      const activity = block(`habit-${habit.id}-${plan.from}`, habit.name, 'habit',
        { ...plan, startsOn }, stopsBefore && shiftRoutineDate(stopsBefore, -1));
      return [{ ...activity, ...(plan.afterPrayer && { afterPrayer: true }),
        ...(plan.periodId && { periodId: plan.periodId, periodOffset: plan.periodOffset ?? 0 }),
        ...(plan.periodEdge === 'end' && { periodEdge: 'end' }) }];
    })),
  ];
}

const displayNumber = new Intl.NumberFormat('ar-SA');
export const routineNumber = value => displayNumber.format(value);
const displayDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const routineDateLabel = day => displayDate.format(dateTime(day));
export const referenceLabel = index => {
  const ref = verseReference(index);
  return ref ? `${ref.name} · ${routineNumber(ref.verse)}` : '';
};

export function routineSummary(state, today, plan) {
  const tracks = state?.quran?.tracks ?? [];
  const nextTrack = tracks.map(track => ({ track, occurrence: quranOccurrence(state.quran, track, today, plan) }))
    .filter(item => item.occurrence).sort((first, second) => first.occurrence.date.localeCompare(second.occurrence.date))[0];
  const session = trainingOccurrence(state?.training, today, plan);
  const habitRows = (state?.habits?.items ?? []).map(habit => habitProgress(state.habits, habit, today)).filter(item => item.settings);
  const dateLabel = value => value === today ? 'اليوم' : routineDateLabel(value);
  return [
    nextTrack && { kind: 'quran', label: 'ورد القرآن', nextLabel: `${trackNames[nextTrack.track.id]} · ${dateLabel(nextTrack.occurrence.date)}`,
      minutes: nextTrack.occurrence.minutes ?? nextTrack.track.minutes, needsReview: nextTrack.occurrence.needsReview },
    session && { kind: 'training', label: 'التمرين', nextLabel: dateLabel(session.date), minutes: state.training.settings.minutes, needsReview: session.needsReview },
    habitRows.length > 0 && { kind: 'habits', label: 'العادات', nextLabel: `${routineNumber(habitRows.filter(item => item.completed).length)} من ${routineNumber(habitRows.length)} اليوم`, needsReview: false },
  ].filter(Boolean);
}
