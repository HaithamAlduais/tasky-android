import { retireHabits } from './habit-retire.mjs';
import { withReadingQuota } from './daily-quotas.mjs';
import { withWeeklyReview } from './weekly-review.mjs';
import { withReligionType } from './religion.mjs';
import { validTaskDate } from './task-links.mjs';
import { routineBlocks } from './routines.mjs';
import { syncRelationshipFollowUps } from './relationships.mjs';
import { automaticMuhasaba, automaticPrayerMinutes, defaultSettings,
  nightSixthsBoundaries, prayerScheduleForDay, shiftDate } from './schedule.mjs';
import { cityLocation, localDay } from './state.mjs';
import { worshipMealBlocks } from './worship.mjs';

const defaultModules = ['worship', 'finance'];
const adabId = 'android-adab';
const inactiveModules = new Set(['quran', 'training']);
const personalPrayerEdges = {
  'android-afternoon-work': 'asr', 'android-thursday-afternoon': 'asr', 'android-friday-afternoon': 'asr',
  'android-evening': 'maghrib',
};

function migrateAdab(state) {
  const { settings } = state;
  const isLegacyAdab = block => block.id === adabId && block.start?.prayer === 'fajr' && block.end?.prayer === 'fajr';
  const schedules = Object.entries(settings.schedules);
  const source = schedules.flatMap(([, blocks]) => blocks).find(isLegacyAdab);
  if (!source) return state;
  // Adab is now a day of the Fajr → sunrise rotation; the old period is simply removed.
  return { ...state, settings: { ...settings,
    schedules: Object.fromEntries(schedules.map(([type, blocks]) => [type, blocks.filter(block => !isLegacyAdab(block))])),
    overrides: Object.fromEntries(Object.entries(settings.overrides ?? {}).map(([date, override]) =>
      [date, override.blocks ? { ...override, blocks: override.blocks.filter(block => !isLegacyAdab(block)) } : override])),
  } };
}

function personalAfterPrayer(block) {
  const prayer = personalPrayerEdges[block.id];
  return prayer && block.start?.prayer === prayer && !block.start.edge && block.start.offset === 30 ?
    { ...block, start: { prayer, edge: 'end' } } : block;
}

function prepareSchedule(settings) {
  const fixed = settings.automaticSchedule === true;
  const prayersMatch = Object.entries(automaticPrayerMinutes).every(([key, value]) => settings.prayerMinutes?.[key] === value);
  const reviewMatches = Object.entries(automaticMuhasaba).every(([key, value]) => settings.muhasaba?.[key] === value);
  if (fixed && settings.weekStart === defaultSettings.weekStart && settings.flexibleTime === true && prayersMatch && reviewMatches) return settings;
  const next = { ...settings, automaticSchedule: true, weekStart: defaultSettings.weekStart, flexibleTime: true,
    prayerMinutes: automaticPrayerMinutes, muhasaba: automaticMuhasaba };
  if (fixed) return next;
  // Earlier personal editions encoded these specific prayer-end anchors as offsets of thirty minutes.
  next.schedules = Object.fromEntries(Object.entries(settings.schedules ?? {}).map(([type, blocks]) => [type, blocks.map(personalAfterPrayer)]));
  next.overrides = Object.fromEntries(Object.entries(settings.overrides ?? {}).map(([date, override]) =>
    [date, override.blocks ? { ...override, blocks: override.blocks.map(personalAfterPrayer) } : override]));
  return next;
}

// The universal day (night sixths and the after-Fajr block) is always on. It starts with the night that
// began yesterday evening, so the first day already shows qiyam, sleep and the morning block.
function prepareAutomaticPeriods(state, today) {
  const settings = state.settings;
  if (!settings.location) return state;
  const schedule = prayerScheduleForDay(today, settings);
  if (!schedule) return state;
  const next = { ...settings };
  const yesterday = shiftDate(today, -1);
  if (!validTaskDate(settings.nightSixthsFrom) && nightSixthsBoundaries(yesterday, settings)) next.nightSixthsFrom = yesterday;
  if (!validTaskDate(settings.automaticMorningFrom) && Number.isFinite(schedule.times.sunrise)) next.automaticMorningFrom = today;
  // Rest/compensation days default to Thursday, Friday and Saturday until the user picks their own.
  if (settings.recoveryDays === undefined) next.recoveryDays = [4, 5, 6];
  return next.nightSixthsFrom === settings.nightSixthsFrom && next.automaticMorningFrom === settings.automaticMorningFrom &&
    next.recoveryDays === settings.recoveryDays ?
    state : { ...state, settings: next };
}
export function prepareProfile(state, now = new Date()) {
  const today = localDay(state.settings, now);
  const optedIn = ['quran', 'training'].filter(key => state.routineScheduling?.[key] === true);
  const allowed = state.modules.filter(key => !inactiveModules.has(key) || optedIn.includes(key));
  const enabled = [...new Set([...allowed, ...defaultModules, ...optedIn])].filter(key => key !== 'habits');
  const modules = enabled.length === state.modules.length && enabled.every((key, index) => key === state.modules[index])
    ? state.modules : enabled;
  const migrated = withReligionType(retireHabits(migrateAdab(state), today));
  const settings = prepareSchedule(migrated.settings);
  const prepared = migrated.onboarded && migrated.reminders === true && modules === migrated.modules && settings === migrated.settings ? migrated :
    { ...migrated, onboarded: true, reminders: true, modules, settings };
  return withRelationshipFollowUps(prepareAutomaticPeriods(prepared, today), today);
}

// Each person with a desired frequency keeps one live follow-up task, booked into their night quarter by the scheduler.
function withRelationshipFollowUps(state, today) {
  if (!Array.isArray(state.relationships) || !state.relationships.length) return state;
  const { tasks, records } = syncRelationshipFollowUps(state.tasks, state.relationships, today);
  return tasks === state.tasks && records === state.relationships ? state : { ...state, tasks, relationships: records };
}

// The app's own start: the profile, plus the daily quotas it keeps (reading; meals and sleep are planned).
export function prepareAppAgenda(state, now = new Date()) {
  const located = state.settings.location != null ? state :
    { ...state, settings: { ...state.settings, location: { ...cityLocation('riyadh'), provisional: true } } };
  const prepared = prepareProfile(located, now);
  const today = localDay(prepared.settings, now);
  return withWeeklyReview(withReadingQuota(prepared, today), today);
}

export function confirmPrayerLocation(location) {
  if (location?.provisional !== true) return location;
  const confirmed = { ...location };
  delete confirmed.provisional;
  return confirmed;
}

export function planningProfile(state, today) {
  const { modules, routines } = state;
  return { ...state,
    routineBlocks: routineBlocks({
      ...(modules.includes('habits') && { habits: routines.habits }),
      ...(modules.includes('quran') && { quran: routines.quran }),
      ...(modules.includes('training') && { training: routines.training }),
    }, { today }),
    worshipMealBlocks: modules.includes('worship') ? (day, durations) => worshipMealBlocks(routines.worship, day, durations) : null,
  };
}
