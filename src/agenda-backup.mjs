import { planningProfile, prepareProfile } from './profile.mjs';
import { buildPlan } from './schedule.mjs';
import { localDay } from './state.mjs';
import { validTaskDate } from './task-links.mjs';

const format = 'tasky-agenda';
const version = 1;
export const agendaBackupLimit = 2 * 1024 * 1024;
const settingsFields = ['location', 'weekStart', 'workDays', 'schedules', 'overrides', 'automaticSchedule',
  'flexibleTime', 'prayerMinutes', 'muhasaba', 'taskGoalOrder', 'nightSixthsFrom', 'automaticMorningFrom', 'recoveryDays'];
const routineFields = ['habits', 'quran', 'training', 'worship'];
const disallowedKeys = new Set(['constructor', 'prototype', '__proto__']);
const shapeIssue = 'ملف الأجندة غير مكتمل أو يحتوي بيانات غير صالحة.';
const largeIssue = 'حجم نسخة الأجندة يتجاوز ٢ ميغابايت.';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const defined = (value, check) => value === undefined || check(value);
const weekdays = value => Array.isArray(value) && value.every(day => Number.isInteger(day) && day >= 0 && day <= 6);
const validTemplateStart = value => value === false || validTaskDate(value);
const allowed = (source, fields) => Object.fromEntries(fields.filter(key => Object.hasOwn(source ?? {}, key)).map(key => [key, source[key]]));
const idValue = value => (typeof value === 'string' && value.trim() || Number.isSafeInteger(value)) && !disallowedKeys.has(value);

function namedRecords(value, validate = () => true) {
  return Array.isArray(value) && value.every(item => object(item) && idValue(item.id) &&
    typeof item.title === 'string' && validate(item)) && new Set(value.map(item => String(item.id))).size === value.length;
}

function treeIsSafe(value, depth = 0) {
  if (depth > 32) return false;
  if (!Array.isArray(value) && !object(value)) return value !== undefined;
  return Object.entries(value).every(([key, child]) => !disallowedKeys.has(key) && treeIsSafe(child, depth + 1));
}

function validLocation(location) {
  if (location === null) return true;
  if (!object(location) || typeof location.timeZone !== 'string' || !location.timeZone ||
      typeof location.title !== 'string' || !location.title.trim() ||
      !defined(location.provisional, value => typeof value === 'boolean') ||
      !Number.isFinite(Number(location.latitude)) || Math.abs(Number(location.latitude)) > 90 ||
      !Number.isFinite(Number(location.longitude)) || Math.abs(Number(location.longitude)) > 180) return false;
  try { new Intl.DateTimeFormat('ar', { timeZone: location.timeZone }); return true; }
  catch { return false; }
}

function validSettings(settings) {
  return object(settings) && weekdays(settings.workDays) && defined(settings.recoveryDays, weekdays) && object(settings.schedules) &&
    namedRecords(settings.schedules.work) && namedRecords(settings.schedules.rest) && object(settings.overrides) &&
    Object.values(settings.overrides).every(day => object(day) && defined(day.blocks, namedRecords) && defined(day.location, validLocation)) &&
    defined(settings.location, validLocation) && defined(settings.nightSixthsFrom, validTemplateStart) &&
    defined(settings.automaticMorningFrom, validTemplateStart);
}

function validRoutines(routines) {
  return object(routines) && Object.values(routines).every(object) &&
    defined(routines.habits?.items, records => Array.isArray(records) && records.every(item =>
      object(item) && idValue(item.id) && typeof item.name === 'string' &&
      defined(item.plans, plans => Array.isArray(plans) && plans.every(object)))) &&
    defined(routines.quran?.tracks, records => Array.isArray(records) && records.every(object)) &&
    defined(routines.training?.settings, object);
}

function validateAgenda(agenda) {
  const validTask = task => Number.isInteger(task.minutes) && task.minutes > 0 && task.minutes <= 1440 &&
    defined(task.doneMinutes, amount => Number.isInteger(amount) && amount >= 0 && amount <= task.minutes) &&
    defined(task.repeat, repeat => repeat === null || object(repeat) && weekdays(repeat.days)) &&
    defined(task.occurrenceProgress, object);
  if (!object(agenda) || !treeIsSafe(agenda) || !namedRecords(agenda.tasks, validTask) ||
      !namedRecords(agenda.goals, goal => defined(goal.milestones, namedRecords)) || !namedRecords(agenda.categories) ||
      !validSettings(agenda.settings) || !validRoutines(agenda.routines) || !object(agenda.routineScheduling) ||
      !object(agenda.reflections) || !namedRecords(agenda.relationships)) throw Error(shapeIssue);

  return agendaFor(agenda);
}

function agendaFor(profile) {
  return {
    tasks: profile.tasks,
    goals: profile.goals,
    categories: profile.categories,
    settings: allowed(profile.settings, settingsFields),
    routines: allowed(profile.routines, routineFields),
    routineScheduling: allowed(profile.routineScheduling, ['quran', 'training']),
    relationships: profile.relationships ?? [],
    reflections: profile.reflections ?? {},
  };
}

export const agendaBackupSnapshot = profile => JSON.stringify(agendaFor(profile));

function checkSize(text) {
  if (typeof text !== 'string' || text.length > agendaBackupLimit || new TextEncoder().encode(text).length > agendaBackupLimit) throw Error(largeIssue);
}

export function createAgendaBackup(profile, now = new Date()) {
  const text = JSON.stringify({ format, version, savedAt: new Date(now).toISOString(), agenda: agendaFor(profile) });
  checkSize(text);
  // Apply the same wire validation as import. undefined fields have now been omitted by JSON encoding.
  readAgendaBackup(text);
  return text;
}

export function readAgendaBackup(text) {
  checkSize(text);
  let record;
  try { record = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw Error('تعذّر قراءة ملف النسخة الاحتياطية.'); }
  if (!object(record) || record.format !== format || record.version !== version ||
      typeof record.savedAt !== 'string' || !Number.isFinite(Date.parse(record.savedAt))) {
    throw Error('اختر ملف نسخة أجندة صدّرها Tasky.');
  }
  return { savedAt: record.savedAt, agenda: validateAgenda(record.agenda) };
}

export function agendaBackupCounts(profile) {
  const templateCount = new Set(Object.values(profile.settings.schedules).flat().map(period => String(period.id))).size;
  const overrideCount = Object.values(profile.settings.overrides).reduce((sum, day) => sum + (day.blocks?.length ?? 0), 0);
  return { tasks: profile.tasks.length, goals: profile.goals.length,
    periods: templateCount + overrideCount,
    habits: (profile.routines?.habits?.items?.length ?? 0) + profile.tasks.filter(task => task.habit).length,
    relationships: profile.relationships?.length ?? 0 };
}

export function applyAgendaBackup(current, candidate, expected, now = new Date()) {
  if (current.activeFocus || current.focusSession?.timers?.length) throw Error('أوقف جلسة التركيز قبل استعادة الأجندة.');
  if (agendaBackupSnapshot(current) !== expected) throw Error('تغيّرت الأجندة. راجع النسخة مرة أخرى قبل الاستعادة.');
  const agenda = validateAgenda(candidate);
  const { settings, routines, ...records } = agenda;
  try {
    const next = prepareProfile({ ...current, ...records, settings: { ...current.settings, ...settings },
      routines: { ...Object.fromEntries(Object.entries(current.routines).filter(([key]) => !routineFields.includes(key))), ...routines } }, now);
    const today = localDay(next.settings, now);
    buildPlan(planningProfile(next, today), { from: today, days: 1, now, deadlineForecast: false });
    return next;
  } catch { throw Error('تعذّر تجهيز تقويم هذه النسخة.'); }
}
