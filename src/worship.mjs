import { shiftDate, timestampForMinute, weekday } from './schedule.mjs';
import { lunarDate } from './calendar-dates.mjs';
import { worshipItemsForScope, worshipPrayers, worshipRawatib } from './worship-content.mjs';

export { worshipAdhkar, worshipItemsForScope, worshipPrayers, worshipRawatib } from './worship-content.mjs';
export const worshipMeals = Object.freeze({ breakfast: 'الفطور', lunch: 'الغداء', dinner: 'العشاء', suhoor: 'السحور', iftar: 'الإفطار', snack: 'وجبة خفيفة' });
export const mealNutrients = Object.freeze([['calories', 'السعرات'], ['protein', 'البروتين بالغرام'], ['carbs', 'الكربوهيدرات بالغرام'], ['fat', 'الدهون بالغرام']]);
const fastingPlanVersion = 1;
export const defaultWorship = Object.freeze({
  adhkar: true, qiyam: true, fasting: true, ramadan: true, mondayThursday: true, whiteDays: false,
  fastingPlanVersion,
  ramadanStart: '', ramadanLength: 30, meals: false, protectMeals: false,
});

export function validWorshipDate(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const parsed = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === day;
}

export function worshipPreferences(state) {
  const saved = state?.preferences;
  // The two old false defaults were saved even when the user only edited unrelated settings.
  const migration = saved?.fastingPlanVersion == null ? { fasting: true, mondayThursday: true, fastingPlanVersion } : {};
  return { ...defaultWorship, ...saved, ...migration };
}
export const worshipDay = (state, day) => state?.days?.[day] ?? {};

export function saveWorshipPreferences(state, values) {
  const next = { ...worshipPreferences(state), ...values, fastingPlanVersion };
  if ((next.ramadanStart && !validWorshipDate(next.ramadanStart)) || ![29, 30].includes(next.ramadanLength)) throw Error('اختر بداية صحيحة لشهر رمضان.');
  return { ...state, preferences: next };
}

function updateWorshipDay(state, day, update) {
  if (!validWorshipDate(day)) throw Error('تحقّق من تاريخ السجل.');
  return { ...state, days: { ...state?.days, [day]: update(worshipDay(state, day)) } };
}

export function recordWorshipPrayer(state, day, key, done) {
  if (key !== 'qiyam' && !worshipPrayers.some(([id]) => id === key)) throw Error('اختر صلاة معروفة.');
  return updateWorshipDay(state, day, current => ({ ...current, prayers: { ...current.prayers, [key]: Boolean(done) } }));
}

export function recordWorshipWard(state, day, prayer, done) {
  if (!worshipPrayers.some(([id]) => id === prayer)) throw Error('اختر واحدة من الصلوات الخمس.');
  return updateWorshipDay(state, day, current => ({ ...current, ward: { ...current.ward, [prayer]: Boolean(done) } }));
}

const rakahLabel = count => ({ 2: 'ركعتان', 4: 'أربع ركعات' })[count];
// Each prayer's tasks, in order. The wird read inside the prayer is a task under «القرآن», not a step here.
const prayerPhases = Object.freeze(Object.fromEntries(worshipPrayers.map(([key, name]) => [
  key,
  Object.freeze([
    { id: 'adhan', label: 'ترديد الأذان' },
    ...(worshipRawatib[key]?.before ? [{ id: 'sunnah-before', label: `السنّة القبلية، ${rakahLabel(worshipRawatib[key].before)}`, rakahs: worshipRawatib[key].before }] : []),
    { id: 'prayer', label: `صلاة ${name}` },
    { id: 'adhkar', label: 'أذكار الصلاة' },
    ...(worshipRawatib[key]?.after ? [{ id: 'sunnah-after', label: `السنّة البعدية، ${rakahLabel(worshipRawatib[key].after)}`, rakahs: worshipRawatib[key].after }] : []),
    ...(key === 'fajr' ? [{ id: 'morning', label: 'أذكار الصباح' }] : []),
    ...(key === 'asr' ? [{ id: 'evening', label: 'أذكار المساء' }] : []),
  ].map(Object.freeze)),
])));
// The night: Shaf' and Witr, then the muhasaba. Both are fixed.
const qiyamPhases = Object.freeze([
  { id: 'prayer', label: 'الشفع والوتر' },
  { id: 'muhasaba', label: 'المحاسبة' },
].map(Object.freeze));
export const muhasabaSteps = Object.freeze(['التوبة عن الأمس', 'مراجعة الأمس', 'الاستخارة لليوم', 'مراجعة اليوم']);
const emptyPrayerPhases = Object.freeze([]);

export function prayerSessionPhases(prayer) {
  if (prayer === 'qiyam') return qiyamPhases;
  return Object.hasOwn(prayerPhases, prayer) ? prayerPhases[prayer] : emptyPrayerPhases;
}

export function worshipPhaseDone(state, day, prayer, phase) {
  if (!prayerSessionPhases(prayer).some(entry => entry.id === phase)) return false;
  const record = worshipDay(state, day);
  if (phase === 'prayer') return Boolean(record.prayers?.[prayer]);
  if (phase === 'ward') return Boolean(record.ward?.[prayer]);
  const saved = record.prayerPhases?.[prayer]?.[phase];
  if (typeof saved === 'boolean') return saved;
  const items = worshipItemsForScope(prayer);
  return phase === 'adhkar' && items.length > 0 && items
    .every(item => (record.adhkar?.[`${prayer}:${item.id}`] ?? 0) >= item.target);
}

export function recordWorshipPhase(state, day, prayer, phase, done) {
  if (!validWorshipDate(day)) throw Error('تحقّق من تاريخ السجل.');
  if (typeof done !== 'boolean' || !prayerSessionPhases(prayer).some(entry => entry.id === phase)) throw Error('اختر عملًا معروفًا في هذه الصلاة.');
  if (worshipPhaseDone(state, day, prayer, phase) === done) return state;
  if (phase === 'prayer') return recordWorshipPrayer(state, day, prayer, done);
  if (phase === 'ward') return recordWorshipWard(state, day, prayer, done);
  return updateWorshipDay(state, day, current => ({
    ...current,
    prayerPhases: {
      ...current.prayerPhases,
      [prayer]: { ...current.prayerPhases?.[prayer], [phase]: done },
    },
  }));
}

export function recordWorshipRemembrance(state, day, scope, key, change) {
  const reminder = worshipItemsForScope(scope).find(row => row.id === key);
  if (!reminder || ![-1, 1].includes(change)) throw Error('اختر ذكرًا معروفًا.');
  const id = `${scope}:${key}`;
  return updateWorshipDay(state, day, current => ({ ...current, adhkar: { ...current.adhkar,
    [id]: Math.max(0, Math.min(reminder.target, (current.adhkar?.[id] ?? 0) + change)),
  } }));
}

export function worshipFast(state, day) {
  const preference = worshipPreferences(state);
  const result = worshipDay(state, day).fasting ?? null;
  if (!preference.fasting || !validWorshipDate(day)) return { kind: 'ordinary', result, meals: false };
  const { day: lunar, month, year } = lunarDate(day);
  const start = validWorshipDate(preference.ramadanStart) ? preference.ramadanStart : '';
  const end = start && shiftDate(start, preference.ramadanLength === 29 ? 29 : 30);
  const localSeason = start ? lunarDate(start).year : undefined;
  const useConfirmation = start && ((day >= start && day <= end) || (localSeason != null && year === localSeason));
  let kind = 'ordinary';
  if ((month === 12 && lunar >= 10 && lunar <= 13) || (useConfirmation ? day === end : month === 10 && lunar === 1)) kind = 'pause';
  else if (preference.ramadan && (useConfirmation ? day >= start && day < end : month === 9)) kind = 'ramadan';
  else if (preference.mondayThursday && [1, 4].includes(weekday(day))) kind = 'weekly';
  else if (preference.whiteDays && lunar >= 13 && lunar <= 15) kind = 'white-days';
  return { kind, result, meals: kind !== 'pause' && (result != null ? result === 'fasted' : kind !== 'ordinary') };
}

export function recordWorshipFast(state, day, result) {
  if (![null, 'fasted', 'skipped'].includes(result)) throw Error('اختر حالة الصيام.');
  return updateWorshipDay(state, day, current => ({ ...current, fasting: result }));
}

export function worshipMealSlots(state, day) {
  const planned = worshipFast(state, day).meals ? ['suhoor', 'iftar', 'snack'] : ['breakfast', 'lunch', 'dinner', 'snack'];
  return [...new Set([...planned, ...Object.keys(worshipDay(state, day).meals ?? {})])].filter(slot => Object.hasOwn(worshipMeals, slot));
}

export function recordWorshipMeal(state, day, slot, entry) {
  if (!Object.hasOwn(worshipMeals, slot)) throw Error('اختر وجبة معروفة.');
  const name = String(entry?.name ?? '').trim();
  const time = entry?.time || '';
  if (name.length > 100 || (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) throw Error('تحقّق من وصف الوجبة ووقتها.');
  const nutrition = Object.fromEntries(mealNutrients.flatMap(([key]) => {
    const input = entry?.nutrition?.[key];
    if (input == null || input === '') return [];
    const value = Number(input);
    if (!Number.isFinite(value) || value < 0) throw Error('أدخل قيمة غير سالبة للمقدار الغذائي.');
    return [[key, value]];
  }));
  const saved = { name, time, eaten: Boolean(entry?.eaten), ...(Object.keys(nutrition).length && { nutrition }) };
  return updateWorshipDay(state, day, current => ({ ...current, meals: { ...current.meals, [slot]: saved } }));
}

export function worshipMealTotals(state, day) {
  const eaten = Object.values(worshipDay(state, day).meals ?? {}).filter(entry => entry.eaten);
  return mealNutrients.map(([key, label]) => {
    const known = eaten.flatMap(entry => Number.isFinite(entry.nutrition?.[key]) ? [entry.nutrition[key]] : []);
    return { key, label, known: known.length, eaten: eaten.length, amount: known.reduce((sum, value) => sum + value, 0) };
  }).filter(item => item.known);
}

export function worshipMealBlocks(state, day, prayerMinutes = {}) {
  const preferences = worshipPreferences(state);
  if (!preferences.meals || !preferences.protectMeals || !worshipFast(state, day).meals) return [];
  const afterPrayer = Number.isFinite(prayerMinutes.maghrib) ? Math.min(180, Math.max(0, prayerMinutes.maghrib)) : 15;
  return [
    { id: 'worship-suhoor', title: 'السحور', kind: 'meal', start: { prayer: 'fajr', offset: -30 }, duration: 25 },
    { id: 'worship-iftar', title: 'الإفطار', kind: 'meal', start: { prayer: 'maghrib', offset: afterPrayer }, duration: 25 },
  ];
}

export function activeWorshipPeriod(dayPlan, now) {
  if (!dayPlan) return null;
  const instant = +now;
  return (dayPlan.blocks ?? []).find(block => {
    const starts = timestampForMinute(dayPlan.date, block.start, dayPlan.timeZone);
    const ends = timestampForMinute(dayPlan.date, block.end, dayPlan.timeZone);
    return starts != null && ends != null && starts <= instant && instant < ends;
  }) ?? null;
}
