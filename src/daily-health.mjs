import { validRoutineDate } from './routines.mjs';
import { recordWorshipMeal, worshipDay, worshipFast } from './worship.mjs';

export const sleepQualityChoices = [['low', 'متقطّع'], ['mid', 'متوسط'], ['high', 'مريح']];
export const energyChoices = [['low', 'منخفضة'], ['mid', 'متوسطة'], ['high', 'مرتفعة']];

function checkDay(day, today) {
  if (!validRoutineDate(day) || !validRoutineDate(today) || day > today) throw Error('اختر اليوم أو تاريخًا سابقًا.');
}

export function dailyHealthFor(profile, day) {
  const record = validRoutineDate(day) && profile.routines?.dailyHealth?.[day];
  return record && typeof record === 'object' ? record : {};
}

export function recordDailyHealth(profile, day, today, draft) {
  checkDay(day, today);
  const { sleepHours, quality, energy } = draft;
  const record = {};
  if (sleepHours != null && String(sleepHours).trim() !== '') {
    const hours = Number(sleepHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw Error('أدخل مدة نوم بين ٠ و٢٤ ساعة.');
    record.sleepMinutes = Math.round(hours * 60);
  }
  if (sleepQualityChoices.some(([value]) => value === quality)) record.quality = quality;
  if (energyChoices.some(([value]) => value === energy)) record.energy = energy;
  const dailyHealth = { ...profile.routines?.dailyHealth };
  if (Object.keys(record).length) dailyHealth[day] = record;
  else delete dailyHealth[day];
  return { ...profile, routines: { ...profile.routines, dailyHealth } };
}

export function recordDailyMeal(profile, day, today, slot, meal) {
  checkDay(day, today);
  const worship = recordWorshipMeal(profile.routines?.worship, day, slot, meal);
  return { ...profile, routines: { ...profile.routines, worship } };
}

// Meal plan (requirement D): the user picks 2 or 3 meals a day; eat whenever, but the day stays open until each is logged.
export const mealPlanChoices = [2, 3];
const ordinarySlots = { 2: ['lunch', 'dinner'], 3: ['breakfast', 'lunch', 'dinner'] };
const allowedSlots = new Set(['breakfast', 'lunch', 'dinner', 'snack']);

export function mealPlanFor(profile) {
  const plan = profile?.routines?.mealPlan;
  const count = mealPlanChoices.includes(plan?.count) ? plan.count : 3;
  const slots = Array.isArray(plan?.slots) && plan.slots.length === count && plan.slots.every(slot => allowedSlots.has(slot)) &&
    new Set(plan.slots).size === count ? plan.slots : ordinarySlots[count];
  return { count, slots, chosen: Boolean(plan) };
}

export function saveMealPlan(profile, { count, slots }) {
  const value = Number(count);
  if (!mealPlanChoices.includes(value)) throw Error('اختر وجبتين أو ثلاثًا.');
  const chosen = slots ?? ordinarySlots[value];
  if (!Array.isArray(chosen) || chosen.length !== value || new Set(chosen).size !== value || chosen.some(slot => !allowedSlots.has(slot))) {
    throw Error(`اختر ${value === 2 ? 'وجبتين مختلفتين' : 'ثلاث وجبات مختلفة'}.`);
  }
  return { ...profile, routines: { ...profile.routines, mealPlan: { count: value, slots: [...chosen] } } };
}

/**
 * Which meals the day still needs. A meal counts once it is logged, eaten or not.
 * On a fasting day the required meals are suhoor and iftar.
 * Stage 2's day-close flow should refuse to close while `closed` is false.
 */
export function mealDayStatus(profile, day) {
  const worship = profile?.routines?.worship;
  const fasting = validRoutineDate(day) && worshipFast(worship, day).meals;
  const required = fasting ? ['suhoor', 'iftar'] : mealPlanFor(profile).slots;
  const meals = validRoutineDate(day) ? worshipDay(worship, day).meals ?? {} : {};
  const logged = required.filter(slot => meals[slot] && typeof meals[slot] === 'object');
  const missing = required.filter(slot => !logged.includes(slot));
  return { required, logged, missing, fasting, closed: missing.length === 0 };
}
