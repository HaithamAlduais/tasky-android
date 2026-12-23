import { shiftDate, taskDeadlineRisks, taskTimeLimits, timestampForMinute } from './schedule.mjs';
import { instanceLogs } from './task-occurrences.mjs';

const routineRoutes = { quran: 'quran', training: 'training', habit: 'habits', muhasaba: 'muhasaba' };

const occurrenceKey = booking => `${booking.taskId}:${booking.occurrenceDay ?? ''}`;
const fixedBooking = (task, booking) => task?.calendarSlot || booking?.urgent || booking?.fallback;

function workFor(task, booking) {
  const log = booking?.occurrenceDay ? task?.occurrenceProgress?.[booking.occurrenceDay] : task;
  const total = log?.estimateMinutes ?? task?.minutes ?? 0;
  const done = log?.doneMinutes ?? 0;
  return { total, done, remaining: task?.completed ? 0 : Math.max(0, total - done) };
}

function predecessorReady(task, booking, plan) {
  const scheduled = plan.tasks[task.id];
  const status = booking.occurrenceDay ? scheduled?.occurrences?.[booking.occurrenceDay] : scheduled;
  return status ? !status.waitingOn && status.reason !== 'dependency' && status.reason !== 'cycle' : !task.dependsOn;
}

export function nextAgendaBooking(state, plan, today, now) {
  const instant = new Date(now).getTime();
  const day = plan.days.find(entry => entry.date === today);
  if (!day || !Number.isFinite(instant)) return null;
  const tasks = new Map(state.tasks.map(task => [String(task.id), task]));
  for (const booking of day.bookings) {
    if (!Number.isFinite(booking.endsAt) || booking.endsAt <= instant) continue;
    const task = tasks.get(String(booking.taskId));
    if (!task || task.completedDay || task.occurrenceProgress?.[booking.occurrenceDay]?.completedDay ||
      !workFor(task, booking).remaining || !predecessorReady(task, booking, plan)) continue;
    return { booking, task, underway: booking.startsAt <= instant, fixed: Boolean(fixedBooking(task, booking)) };
  }
  return null;
}

export function focusFor(state, plan, today, now) {
  const instant = new Date(now).getTime();
  const day = plan.days.find(item => item.date === today);
  const at = minute => timestampForMinute(today, minute, day?.timeZone);
  const period = day?.blocks.find(block => at(block.start) <= instant && instant < at(block.end));
  const active = state.activeFocus;
  const tasks = state.tasks ?? [];
  const findTask = item => tasks.find(task => task.id === item?.taskId && workFor(task, item).remaining > 0);
  const current = period ? day.bookings.filter(booking => booking.blockId === period.id &&
    booking.start >= period.start && booking.end <= period.end && booking.endsAt > instant) : [];
  const first = current.find(booking => {
    const task = findTask(booking);
    return task && predecessorReady(task, booking, plan) && (!fixedBooking(task, booking) || booking.startsAt <= instant);
  });
  const runningTask = active && findTask(active);
  const activeTask = runningTask && predecessorReady(runningTask, active, plan) ? runningTask : null;
  const booking = activeTask ? active : first;
  const task = activeTask || (first && findTask(first));
  const { total, done, remaining } = workFor(task, booking);
  const checklist = new Map();
  for (const part of activeTask ? [active, ...current] : current) {
    const item = findTask(part);
    if (!item) continue;
    const key = occurrenceKey(part);
    const saved = checklist.get(key);
    // The live focus already represents its reservation in the rebuilt plan.
    if (saved && (!activeTask || key !== occurrenceKey(active))) saved.minutes += part.minutes;
    else if (!saved) checklist.set(key, { key, task: item, booking: part, minutes: part.minutes, remaining: workFor(item, part).remaining });
  }
  const hardEnd = current.find(item => item.startsAt > instant && fixedBooking(findTask(item), item))?.startsAt;
  const room = period ? Math.min(at(period.end), hardEnd ?? Infinity) : undefined;
  const overflowParts = booking?.urgent && task?.urgentSlot?.overflow ? plan.tasks[task.id]?.bookings : undefined;
  const slotEnd = !activeTask && fixedBooking(task, booking) ? overflowParts?.at(-1)?.endsAt ?? booking?.endsAt : room;
  const slotMinutes = Number.isFinite(slotEnd) ? Math.max(0, Math.floor((slotEnd - instant) / 60_000)) : 0;
  const budget = Math.min(remaining, overflowParts?.reduce((minutes, part) => minutes + part.minutes, 0) ?? booking?.minutes ?? 0,
    activeTask ? Infinity : slotMinutes);
  const elapsed = activeTask ? Math.max(0, Math.min(remaining, Math.floor((instant - active.startedAt) / 60_000))) : 0;
  const next = current.find(part => part.taskId !== task?.id);
  const choices = new Map();
  if (day?.flexible && !activeTask && !fixedBooking(task, booking) && slotMinutes > 0) {
    for (const part of current) {
      if (first && occurrenceKey(first) === occurrenceKey(part)) continue;
      const option = findTask(part);
      if (!option || fixedBooking(option, part) || !predecessorReady(option, part, plan)) continue;
      const left = workFor(option, part).remaining;
      const minutes = Math.min(part.minutes, slotMinutes, left);
      if (minutes >= Math.min(left, taskTimeLimits(option).minimum) && (!option.contiguous || minutes >= left)) {
        choices.set(occurrenceKey(part), { task: option, booking: part, budget: minutes, currentEnd: room });
      }
    }
  }
  const suggestedExtra = Math.min(30, Math.max(5, taskTimeLimits({ ...task, minutes: total }).maximum - Math.min(total, 60) || 15));
  return { period, task, booking, next, done, remaining, budget, elapsed, suggestedExtra, active: activeTask ? active : null,
    checklist: [...checklist.values()], alternatives: [...choices.values()].slice(0, 3),
    due: Boolean(activeTask && instant >= active.dueAt), route: routineRoutes[period?.kind],
    currentEnd: slotEnd };
}

export function deadlineRiskFor(state, plan, today) {
  const priority = { shortfall: 0, reserve: 1, 'miss-deadline': 2, 'miss-reserve': 3, overrun: 4 };
  const warning = deadlineWarningsFor(state.tasks ?? [], plan).filter(item => !item.day || item.day >= today)
    .sort((a, b) => priority[a.kind] - priority[b.kind] || a.due.localeCompare(b.due) || b.minutes - a.minutes)[0];
  if (warning) return warning;
  return taskDeadlineRisks(state.tasks ?? [], plan).filter(item => !item.day || item.day >= today)
    .sort((a, b) => a.due.localeCompare(b.due) || b.shortfall - a.shortfall)[0];
}

export function deadlineWarningsFor(tasks, plan) {
  const byId = new Map(tasks.map(task => [String(task.id), task]));
  return (plan.deadlineWarnings ?? []).flatMap(warning => {
    const task = byId.get(String(warning.taskId));
    if (!task || task.completed || task.minutes > 0 && task.doneMinutes >= task.minutes) return [];
    const prerequisite = byId.get(String(warning.waitingOn?.taskId));
    return [{ ...warning, task, day: warning.occurrenceDay ?? warning.day,
      ...(warning.kind === 'shortfall' && { shortfall: warning.minutes, prerequisite: prerequisite?.title }) }];
  });
}

export function reflectionFor(state, plan, today) {
  const yesterday = shiftDate(today, -1);
  const tomorrow = shiftDate(today, 1);
  const worked = (state.tasks ?? []).flatMap(task => {
    const log = instanceLogs(task);
    const minutes = log.minutes.filter(entry => entry.day === yesterday).reduce((sum, entry) => sum + entry.minutes, 0);
    return minutes || log.completions.includes(yesterday) ? [{ title: task.title, minutes, completed: log.completions.includes(yesterday) }] : [];
  });
  const agenda = day => [...new Map((plan.days.find(item => item.date === day)?.bookings ?? []).map(item => [item.taskId, item])).values()];
  return { yesterday, tomorrow, worked, today: agenda(today), next: agenda(tomorrow),
    quran: (state.routines?.quran?.logs ?? []).filter(item => item.day === yesterday).reduce((sum, item) => sum + (item.credited ?? 0), 0),
    training: (state.routines?.training?.logs?.find(item => item.day === yesterday)?.exercises ?? []).reduce((sum, item) => sum + (item.performed ?? 0), 0) };
}
