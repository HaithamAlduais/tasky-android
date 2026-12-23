const minuteMs = 60_000;
const focusMs = 25 * minuteMs;
const breakMs = 5 * minuteMs;
const cycleMs = focusMs + breakMs;
const maximumMinutes = 1440;

export const focusTimerKey = (taskId, occurrenceDay) => JSON.stringify([String(taskId), occurrenceDay || '']);

function elapsedAt(session, now) {
  return session.elapsedMs + (session.runningSince == null ? 0 : Math.max(0, Number(now) - session.runningSince));
}

export function workAt(elapsed, cycle) {
  if (!cycle) return elapsed;
  return Math.floor(elapsed / cycleMs) * focusMs + Math.min(focusMs, elapsed % cycleMs);
}

export function elapsedForWork(work, cycle) {
  // Finishing on the focus boundary does not wait for the following break.
  const breaks = cycle ? Math.max(0, Math.ceil(work / focusMs) - 1) : 0;
  return work + breaks * breakMs;
}

export function startFocusSession(timers, { now = Date.now(), cycle = false } = {}) {
  const startedAt = Number(now);
  if (!Number.isFinite(startedAt) || !Array.isArray(timers)) return null;
  return addFocusTimers({ startedAt, cycle: cycle === true, elapsedMs: 0, runningSince: startedAt, timers: [] }, timers, startedAt);
}

export function addFocusTimers(session, timers, now = Date.now()) {
  if (!session || !Array.isArray(timers)) return session;
  const instant = Number(now);
  if (!Number.isFinite(instant)) return session;
  const existing = new Set(session.timers.map(timer => focusTimerKey(timer.taskId, timer.occurrenceDay)));
  const workOffsetMs = workAt(elapsedAt(session, instant), session.cycle);
  const added = [];
  for (const timer of timers) {
    if (!(typeof timer?.taskId === 'string' && timer.taskId.trim() || Number.isFinite(timer?.taskId))) continue;
    const minutes = Number(timer.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > maximumMinutes) continue;
    const key = focusTimerKey(timer.taskId, timer.occurrenceDay);
    if (existing.has(key)) continue;
    existing.add(key);
    added.push({ ...timer, minutes, startedAt: instant, workOffsetMs });
  }
  if (!added.length) return session.timers.length ? session : null;
  return { ...session, timers: [...session.timers, ...added] };
}

export function focusSessionView(session, now = Date.now()) {
  const instant = Number(now);
  if (!session?.timers?.length || !Number.isFinite(instant)) return null;
  const elapsed = elapsedAt(session, instant);
  const work = workAt(elapsed, session.cycle);
  const paused = session.runningSince == null;
  const timers = session.timers.map(timer => {
    const targetMs = timer.minutes * minuteMs;
    const elapsedMs = Math.min(targetMs, Math.max(0, work - timer.workOffsetMs));
    const due = elapsedMs >= targetMs;
    const end = elapsedForWork(timer.workOffsetMs + targetMs, session.cycle);
    return { ...timer, elapsedMs, elapsedMinutes: Math.floor(elapsedMs / minuteMs), remainingMs: targetMs - elapsedMs,
      dueAt: paused ? null : session.runningSince + end - session.elapsedMs, due };
  });
  const inCycle = elapsed % cycleMs;
  const phase = session.cycle && inCycle >= focusMs ? 'break' : 'focus';
  const phaseRemainingMs = session.cycle ? (phase === 'break' ? cycleMs : focusMs) - inCycle : null;
  const until = paused ? null : timers.reduce((latest, timer) => !timer.due ? Math.max(latest, timer.dueAt) : latest, 0);
  const nativeCycle = session.cycle && until > 0
    ? { startsAt: session.runningSince - session.elapsedMs, workMs: focusMs, breakMs } : null;
  const transition = nativeCycle && nativeCycle.startsAt + elapsed + phaseRemainingMs;
  const nextPhaseAt = transition && transition < until ? transition : null;
  return { paused, phase, phaseRemainingMs, nextPhaseAt, nativeCycle, until, timers };
}

export function setFocusCycle(session, enabled, now = Date.now()) {
  const cycle = enabled === true;
  if (!session || session.cycle === cycle) return session;
  const view = focusSessionView(session, now);
  if (!view) return session;
  // Start the new phase clock while carrying over each timer's credited work.
  const timers = session.timers.map((timer, index) => ({ ...timer, workOffsetMs: -view.timers[index].elapsedMs }));
  return { ...session, timers, cycle, elapsedMs: 0, runningSince: view.paused ? null : Number(now) };
}

export function pauseFocusSession(session, now = Date.now()) {
  if (session?.runningSince == null || !Number.isFinite(Number(now))) return session;
  return { ...session, elapsedMs: elapsedAt(session, now), runningSince: null };
}

export function resumeFocusSession(session, now = Date.now()) {
  if (!session || session.runningSince != null || !Number.isFinite(Number(now))) return session;
  return { ...session, runningSince: Number(now) };
}

export function extendFocusTimer(session, taskId, occurrenceDay, minutes = 5, now = Date.now()) {
  if (!session || !Number.isInteger(minutes) || minutes <= 0 || !Number.isFinite(Number(now))) return session;
  const key = focusTimerKey(taskId, occurrenceDay);
  const timer = session.timers.find(item => focusTimerKey(item.taskId, item.occurrenceDay) === key);
  if (!timer || timer.minutes + minutes > maximumMinutes) return session;
  const work = workAt(elapsedAt(session, now), session.cycle);
  const extension = { ...timer, minutes: timer.minutes + minutes, workOffsetMs: Math.max(timer.workOffsetMs, work - timer.minutes * minuteMs) };
  return { ...session, timers: session.timers.map(item => item === timer ? extension : item) };
}

export function removeFocusTimer(session, taskId, occurrenceDay) {
  if (!session) return session;
  const key = focusTimerKey(taskId, occurrenceDay);
  const timers = session.timers.filter(timer => focusTimerKey(timer.taskId, timer.occurrenceDay) !== key);
  return timers.length === session.timers.length ? session : timers.length ? { ...session, timers } : null;
}
