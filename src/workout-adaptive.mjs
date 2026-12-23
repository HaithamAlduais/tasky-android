import { timestampForMinute } from './schedule.mjs';

export const movementNames = {
  push: 'دفع', pull: 'سحب', squat: 'ركبة', hinge: 'ورك', core: 'جذع', carry: 'حمل', conditioning: 'لياقة', other: 'أخرى',
};
export const equipmentNames = {
  any: 'أي جهاز', barbell: 'بار', dumbbell: 'دمبل', cable: 'كيبل', machine: 'جهاز', bodyweight: 'وزن الجسم', band: 'مطاط',
};
export const loadModeNames = {
  load: 'وزن الحمل', added: 'وزن مضاف للجسم', assisted: 'وزن المساعدة', bodyweight: 'تكرارات وزن الجسم',
};
export const venueDefaults = {
  gym: { name: 'النادي', equipment: ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight', 'band'], step: 2.5, unit: 'kg' },
  home: { name: 'المنزل', equipment: ['dumbbell', 'bodyweight', 'band'], step: 1, unit: 'kg' },
  travel: { name: 'السفر', equipment: ['bodyweight', 'band'], step: 1, unit: 'kg' },
};
const poundKg = 0.45359237;
const dayMs = 86_400_000;

const round = value => Math.round(value * 1000) / 1000;
export const weightKg = (weight, unit) => unit === 'lb' ? round(weight * poundKg) : weight;
export const weightFor = (kg, unit) => unit === 'lb' ? Math.round(kg / poundKg * 100) / 100 : kg;

export function quickSetActual(row) {
  const last = row.actualSets?.findLast(set => set.kind === 'work' && (set.reps != null || set.kg != null)) ?? row.recommendation?.previous;
  return { reps: last?.reps ?? row.reps, kg: row.loadMode === 'bodyweight' ? undefined : last?.kg ?? row.kg ?? undefined };
}

export function workoutVenue(settings, id) {
  const key = Object.hasOwn(venueDefaults, id) ? id : 'gym';
  const venue = { id: key, ...venueDefaults[key], ...settings?.venues?.[key] };
  return { ...venue, barMass: venue.barMass ?? (venue.unit === 'lb' ? 45 : 20) };
}

export function exerciseVariant(exercise, venue, substitute) {
  const equipment = substitute?.equipment ?? exercise.equipment ?? 'any';
  const loadMode = substitute?.loadMode ?? exercise.loadMode ?? 'load';
  const name = substitute?.name?.trim() || exercise.name;
  return {
    ...exercise,
    name, equipment, loadMode, venue: venue.id,
    variantKey: [venue.id, equipment, loadMode, substitute ? name.toLocaleLowerCase() : ''].join('|'),
    available: equipment === 'any' || venue.equipment.includes(equipment),
    ...(substitute && { substitutedFor: exercise.substitutedFor ?? exercise.name, kg: null, increment: undefined }),
  };
}

const originalKey = row => [row.venue ?? 'gym', row.equipment ?? 'any', row.loadMode ?? 'load', ''].join('|');
const workingSets = row => (row?.actualSets ?? []).filter(item => item.kind !== 'warmup');
const elapsedDays = (from, to) => (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / dayMs;
const median = values => {
  if (!values.length) return undefined;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function comparableHistory(state, exercise, day) {
  const key = exercise.variantKey ?? originalKey(exercise);
  return (state?.logs ?? []).filter(log => log.day < day && !log.skipped)
    .flatMap(log => log.exercises.filter(row => row.id === exercise.id && (row.variantKey ?? originalKey(row)) === key)
      .map(row => ({ row, day: log.day, deload: log.deload })))
    .sort((first, second) => second.day.localeCompare(first.day));
}

export function workoutRecommendation(state, exercise, day, venue, deload = false) {
  const history = comparableHistory(state, exercise, day);
  const measured = history.flatMap(({ row, day: date, deload: easy }) => {
    const sets = workingSets(row);
    const actual = sets.findLast(set => set.reps != null && (exercise.loadMode === 'bodyweight' || set.kg != null));
    const legacy = row.actualReps != null && (exercise.loadMode === 'bodyweight' || row.actualKg != null) &&
      !sets.some(set => set.reps != null || set.kg != null) ? { reps: row.actualReps, kg: row.actualKg } : null;
    const set = actual ?? legacy;
    return set ? [{ ...set, date, easy, enough: row.performed >= (row.minimumSets ?? Math.ceil(row.sets / 2)),
      discomfort: sets.some(set => set.discomfort) }] : [];
  });
  const recent = measured.filter(item => !item.easy);
  const latest = recent[0] ?? measured[0];
  const load = exercise.loadMode === 'bodyweight' ? undefined : latest?.kg ?? exercise.kg ?? undefined;
  const repsMax = exercise.repsMax ?? exercise.reps;
  const step = exercise.increment ?? weightKg(venue.step, venue.unit);
  const assisted = exercise.loadMode === 'assisted';
  const result = (reason, fields = {}) => ({ kg: load, reps: exercise.reps, reason, previous: latest, ...fields });
  const markedDiscomfort = workingSets(exercise).some(set => set.discomfort) ||
    history.slice(0, 2).some(({ row }) => workingSets(row).some(set => set.discomfort));
  if (markedDiscomfort) return result('سُجّل انزعاج مؤخرًا. ثبّت الحمل أو خفّفه حسب شعورك.');
  if (deload) return result('حصة تخفيف. ابدأ بحمل أقل إذا احتجت، مع مجموعات أقل.');
  if (!latest) return result('ابدأ بالإعداد المخطّط لهذا الجهاز.');
  if (elapsedDays(latest.date, day) >= 14) {
    return result('عودة بعد انقطاع. ابدأ بخطوة أخف وسجّل الأداء.', {
      ...(load != null && { kg: round(Math.min(1500, Math.max(0, load + (assisted ? step : -step)))) }),
    });
  }
  const stable = recent.slice(0, 2);
  if (stable.length === 2 && stable.every(item => item.enough && item.reps >= repsMax && (item.rir == null || item.rir >= 2) &&
      (exercise.loadMode === 'bodyweight' || item.kg === load))) {
    if (exercise.loadMode === 'bodyweight') return result('بلغت أعلى التكرارات في حصتين. يمكنك زيادة تكرار واحد.', { reps: Math.min(100, repsMax + 1) });
    if (load != null && (assisted ? load >= step : load + step <= 1500)) {
      return result('بلغت أعلى التكرارات في حصتين. جرّب خطوة الجهاز التالية.', { kg: round(load + (assisted ? -step : step)) });
    }
  }
  if (load != null && recent.length >= 3 && recent.slice(0, 3).every(item => item.reps < exercise.reps && item.kg === load)) {
    return result('انخفضت التكرارات في ثلاث حصص مماثلة. جرّب خطوة أخف وابدأ بالحد الأدنى لهذا التمرين.', {
      kg: round(Math.min(1500, Math.max(0, load + (assisted ? step : -step)))),
      targetedDeload: true,
    });
  }
  return result('ثبّت الحمل حتى تتكرر نتيجة أعلى في ظروف مماثلة.');
}

export function warmupPlan(exercise, venue, workingKg) {
  if (!(workingKg > 0) || exercise.loadMode === 'bodyweight' || exercise.loadMode === 'assisted') return [];
  const step = exercise.increment != null ? weightFor(exercise.increment, venue.unit) : venue.step;
  const working = weightFor(workingKg, venue.unit);
  const base = exercise.equipment === 'barbell' ? venue.barMass : 0;
  const loads = [0.4, 0.6, 0.8].map(factor => round(base + Math.max(0, Math.floor((working * factor - base) / step)) * step));
  return [...new Set(loads)].filter(load => load > 0 && load < working)
    .map(load => ({ load, ...(base > 0 && { perSide: round((load - base) / 2) }) }));
}

export function comparableWorkoutProgress(state, exercise, day) {
  const comparable = comparableHistory(state, exercise, day).flatMap(({ row, day: date, deload }) => {
    if (deload) return [];
    const actual = workingSets(row).findLast(set => set.reps != null && (exercise.loadMode === 'bodyweight' || set.kg != null));
    const reps = actual?.reps ?? row.actualReps;
    const kg = actual?.kg ?? row.actualKg;
    return reps != null && (exercise.loadMode === 'bodyweight' || kg != null) ? [{ date, kg, reps }] : [];
  }).slice(0, 5);
  return comparable.length > 1 ? comparable : [];
}

export function workoutPace(state, exercise, day) {
  const rows = comparableHistory(state, exercise, day).slice(0, 5);
  const sets = [...workingSets(exercise), ...rows.flatMap(({ row }) => workingSets(row))];
  const observed = (key, minimum, maximum) => median(sets.map(set => set[key]).filter(value => value >= minimum && value <= maximum));
  return {
    work: Math.round(observed('workSeconds', 5, 300) ?? Math.min(120, Math.max(20, exercise.reps * 4 + 5))),
    rest: Math.round(Math.max(exercise.restSeconds ?? 60, observed('restSeconds', 15, 600) ?? exercise.restSeconds ?? 90)),
    transition: Math.round(observed('transitionSeconds', 10, 900) ?? 75),
  };
}

function protectedIntervals(model, date) {
  const day = model?.days?.find(item => item.date === date);
  if (!day) return null;
  // Booking timestamps originate from the same local-day appointment calculations.
  const toTime = minute => timestampForMinute(date, minute, day.timeZone);
  const barrier = [...(day.blocks ?? []).filter(block => block.protected && block.kind !== 'training'), ...(day.bookings ?? [])]
    .map(block => ({ start: toTime(block.start), end: toTime(block.end) })).filter(block => block.end > block.start)
    .sort((first, second) => first.start - second.start);
  const workout = (day.blocks ?? []).filter(block => block.kind === 'training')
    .map(block => ({ start: toTime(block.start), end: toTime(block.end) })).filter(block => block.end > block.start);
  return { day, barrier, workout, toTime };
}

export function availableWorkoutTime(settings, model, day, now, minimumSeconds = 60) {
  const current = protectedIntervals(model, day);
  const instant = new Date(now).getTime();
  const maximum = (settings?.minutes ?? 45) * 60;
  if (!current || !Number.isFinite(instant)) return { seconds: maximum };
  const { barrier, workout, toTime } = current;
  if (current.day.skipRoutines) return { seconds: 0 };
  const wallEnd = toTime(1440);
  if (!Number.isFinite(wallEnd)) return { seconds: 0 };
  const currentBlock = barrier.find(interval => interval.start <= instant && interval.end > instant);
  const nextBlock = barrier.find(interval => interval.start > instant);
  const reserved = workout.find(interval => interval.start <= instant && interval.end > instant);
  const end = Math.min(wallEnd, nextBlock?.start ?? wallEnd, reserved?.end ?? wallEnd);
  const seconds = currentBlock ? 0 : Math.max(0, Math.min(maximum, Math.floor((end - instant) / 1000)));
  if (seconds >= minimumSeconds) return { seconds, until: end };
  const candidates = [...barrier.map(interval => interval.end), ...workout.map(interval => interval.start)]
    .filter(time => time > instant).sort((first, second) => first - second);
  const nextGap = candidates.find(time => {
    if (barrier.some(interval => interval.start <= time && interval.end > time)) return false;
    const later = barrier.find(interval => interval.start > time);
    return (Math.min(later?.start ?? wallEnd, wallEnd) - time) / 1000 >= minimumSeconds;
  });
  const future = nextGap ?? model.days.filter(item => item.date > day && !item.skipRoutines).flatMap(item =>
    protectedIntervals(model, item.date)?.workout ?? []).find(interval => (interval.end - interval.start) / 1000 >= minimumSeconds)?.start;
  return { seconds, gap: future, until: end };
}

export function workoutSetCost(row, pace, previousId) {
  return pace.work + pace.rest + (previousId && row.id !== previousId ? pace.transition : 0);
}

export function planWorkoutSets(exercises, paceFor, availableSeconds, short = false, previousId) {
  const rows = exercises.filter(row => row.available !== false).map(row => ({
    ...row, performed: row.performed ?? 0, nextSets: 0, pace: paceFor(row),
  }));
  const minimum = rows.reduce((sum, row) => sum + (row.minimumSets ?? Math.ceil(row.sets / 2)), 0);
  const goal = rows.reduce((sum, row) => sum + row.sets, 0);
  const maximum = rows.reduce((sum, row) => sum + (row.maximumSets ?? row.sets), 0);
  let seconds = availableSeconds;
  let last = previousId;
  const fill = limit => {
    for (const row of rows) {
      const count = Math.max(0, limit(row) - row.performed - row.nextSets);
      for (let index = 0; index < count; index++) {
        const cost = workoutSetCost(row, row.pace, last);
        if (cost > seconds) break;
        seconds -= cost;
        row.nextSets++;
        last = row.id;
      }
    }
  };
  fill(row => row.minimumSets ?? Math.ceil(row.sets / 2));
  if (!short) fill(row => row.sets);
  const next = rows.find(row => row.nextSets > 0);
  const availableSets = rows.reduce((sum, row) => sum + row.nextSets, 0);
  return {
    rows, next, minimum, goal, maximum, availableSets,
    duration: Math.max(0, Math.round(availableSeconds - seconds)),
  };
}
