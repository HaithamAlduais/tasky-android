import { habitProgress, recordHabit, shiftRoutineDate, validRoutineDate } from './routines.mjs';
import { taskGoalWindow } from './task-links.mjs';
import { applyOccurrenceProgress, confirmProgress } from './task-occurrences.mjs';

const maximumTarget = { check: 1, count: 10000, minutes: 1440 };
const within = (value, minimum, maximum) => Number.isInteger(value) && value >= minimum && value <= maximum;
const taskWindow = (task, goals) => taskGoalWindow(task, new Map(goals.map(goal => [String(goal.id), goal])));

export function validateTaskHabit(task, goals = []) {
  const habit = task?.habit;
  if (!habit) return '';
  const goal = task.goalId && goals.find(item => String(item.id) === String(task.goalId));
  if (!goal || !task.milestoneId || !goal.milestones?.some(item => String(item.id) === String(task.milestoneId))) {
    return 'اختر هدفًا ومرحلة للعادة.';
  }

  const repeat = task.repeat;
  if (!validRoutineDate(repeat?.from) || !Array.isArray(repeat.days) || !repeat.days.length ||
      repeat.days.some(day => !within(day, 0, 6)) || repeat.until && (!validRoutineDate(repeat.until) || repeat.until < repeat.from)) {
    return 'اختر بداية التكرار وأيام العادة.';
  }

  const { unit, target, minimum, maximum, kind = 'build', direction = 'increase' } = habit;
  const limit = maximumTarget[unit];
  if (!Object.hasOwn(maximumTarget, unit) || !['build', 'avoid'].includes(kind) ||
      !['increase', 'reduce'].includes(direction) || unit === 'check' && direction === 'reduce' ||
      !within(target, direction === 'reduce' ? 0 : 1, limit) ||
      minimum != null && (direction === 'reduce' || !within(minimum, 1, target)) ||
      maximum != null && !within(maximum, target, limit)) {
    return 'اختر قياسًا وحدودًا صالحة للعادة.';
  }
  return '';
}

function taskHabitPlan(task, goals) {
  const { repeat } = task;
  if (!Array.isArray(repeat?.days) || !repeat.days.length) return null;
  const window = taskWindow(task, goals);
  const startsOn = [repeat.from, task.earliest, task.calendarSlot?.day, task.fixedDay, window.start]
    .filter(validRoutineDate).sort().at(-1);
  if (!startsOn) return null;
  const from = validRoutineDate(task.habitPlanSince) && task.habitPlanSince > startsOn ? task.habitPlanSince : startsOn;
  const until = [repeat.until, task.due, window.end].filter(validRoutineDate).sort()[0];
  if (until && until < from) return null;
  const endsBefore = until && until < '9999-12-31' ? shiftRoutineDate(until, 1) : undefined;
  const { unit, target, direction = 'increase', minimum, maximum } = task.habit;
  return { from, startsOn, endsBefore, days: [...new Set(repeat.days)].sort(), unit, target, direction, minimum, maximum };
}

export function taskHabitState(task, goals = []) {
  if (!task?.habit) return { items: [], logs: [] };
  const current = taskHabitPlan(task, goals);
  const plans = [...(task.habitHistory ?? []), ...(current ? [current] : [])];
  const endedOn = plans.at(-1)?.endsBefore;
  const { kind = 'build' } = task.habit;
  return { items: [{ id: task.id, name: task.title, kind, plans, endedOn }], logs: task.habitLogs ?? [] };
}

export function activeTaskHabitProgress(task, day, goals = []) {
  if (!task?.habit || task.completed || task.skippedOccurrences?.includes(day)) return null;
  const adapter = taskHabitState(task, goals);
  const progress = habitProgress(adapter, adapter.items[0], day);
  return progress.settings && !progress.resting ? progress : null;
}

export function preserveTaskHabitHistory(previous, task, today, goals = []) {
  if (!previous?.habit || !task?.habit || !validRoutineDate(today)) return task;
  const prior = taskHabitPlan(previous, goals);
  const next = taskHabitPlan(task, goals);
  if (JSON.stringify(prior) === JSON.stringify(next)) return task;

  const habitHistory = (previous.habitHistory ?? []).filter(plan => plan.from < today);
  const endsBefore = prior?.endsBefore && prior.endsBefore < today ? prior.endsBefore : today;
  if (prior && prior.from < endsBefore) habitHistory.push({ ...prior, endsBefore });
  return { ...task, habitPlanSince: today, habitHistory };
}

export function recordTaskHabit(task, { day, today, type, amount, goals = [] }) {
  if (!validRoutineDate(day) || !validRoutineDate(today)) throw Error('اختر يومًا صالحًا لتسجيل العادة.');
  const before = taskHabitState(task, goals);
  const habit = before.items[0];
  if (!habit) throw Error('لا توجد عادة لهذه المهمة.');
  const wasResting = before.logs.some(log => log.day === day && log.id === task.id && log.resting);
  const skipped = task.skippedOccurrences ?? [];
  if (skipped.includes(day) && !wasResting) throw Error('هذا اليوم خارج خطة العادة.');

  const after = recordHabit(before, { id: task.id, day, today, type, amount });
  const progress = habitProgress(after, habit, day);
  const next = { ...task, habitLogs: after.logs };
  if (progress.resting) return { ...next, skippedOccurrences: [...new Set([...skipped, day])] };
  if (wasResting) next.skippedOccurrences = skipped.filter(skippedDay => skippedDay !== day);

  const estimate = task.occurrenceProgress?.[day]?.estimateMinutes ?? task.minutes;
  const minutes = progress.completed ? estimate : progress.direction === 'reduce' || progress.unit === 'check' ? 0 :
    Math.max(0, Math.min(estimate - 1, Math.floor(estimate * progress.total / progress.target)));
  return applyOccurrenceProgress(task, next, day, minutes, today, confirmProgress);
}
