import { useCallback, useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { android } from './Notifications.jsx';
import { focusSessionView, focusTimerKey, startFocusSession } from './focus-session.mjs';
import { TaskFocusScreen } from './TaskFocusScreen.jsx';

export function focusTask(task, occurrenceDay, categoryId) {
  if (!task || task.habit || task.completed || task.completedDay || (task.repeat?.days?.length && !occurrenceDay)) return null;
  const progress = occurrenceDay ? task.occurrenceProgress?.[occurrenceDay] : task;
  const remaining = Math.floor((progress?.estimateMinutes ?? task.minutes) - (progress?.doneMinutes ?? 0));
  if (progress?.completedDay || !(remaining > 0)) return null;
  return { taskId: task.id, occurrenceDay, categoryId: categoryId ?? task.categoryId, title: task.title, minutes: Math.min(1440, remaining) };
}

export function profileFocusSession(profile) {
  const previous = profile.activeFocus;
  const legacyTimer = previous && focusTask(profile.tasks.find(task => task.id === previous.taskId), previous.occurrenceDay, previous.categoryId);
  const session = profile.focusSession ?? (legacyTimer && previous.startedAt > 0 ? startFocusSession([
    { ...legacyTimer, minutes: Math.min(legacyTimer.minutes, previous.minutes ?? legacyTimer.minutes) },
  ], { now: previous.startedAt }) : null);
  if (!session?.timers?.length) return null;
  const tasks = new Map(profile.tasks.map(task => [task.id, task]));
  const timers = session.timers.filter(timer => focusTask(tasks.get(timer.taskId), timer.occurrenceDay));
  return timers.length === session.timers.length ? session : timers.length ? { ...session, timers } : null;
}

export function FocusTriangle({ label, active, onClick, className = '' }) {
  return <button type="button" className={`focus-triangle ${className}`} aria-label={label} title={label}
    aria-haspopup="dialog" data-running={active || undefined} onClick={onClick}>
    <Play size={19} aria-hidden="true" />
  </button>;
}

function blockingAccess(includeApps = false) {
  const bridge = android();
  try {
    const status = bridge?.focusBlockingStatus?.() ?? 'unsupported';
    const apps = includeApps ? JSON.parse(bridge?.focusBlockingApps?.() ?? '[]') : [];
    return { status, apps: Array.isArray(apps) ? apps : [] };
  } catch { return { status: 'unsupported', apps: [] }; }
}

export function useFocusBlocking(session, settings, open) {
  const [access, setAccess] = useState(blockingAccess);
  const refresh = useCallback(() => setAccess(blockingAccess(open)), [open]);
  useEffect(() => {
    refresh();
    window.addEventListener('baytna-resume', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('baytna-resume', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (access.status === 'unsupported') return;
    const view = focusSessionView(session, Date.now());
    const running = settings.blockApps && access.status === 'enabled' && view?.until > Date.now();
    const payload = running ? { packages: settings.allowedApps ?? [], until: view.until, cycle: view.nativeCycle } : null;
    try { android()?.setFocusBlockingSession?.(JSON.stringify(payload)); }
    catch { /* A missing or revoked native service leaves other apps accessible. */ }
  }, [session, settings, access]);

  const allowed = settings.allowedApps ?? [];
  return { supported: access.status !== 'unsupported', granted: access.status === 'enabled', enabled: Boolean(settings.blockApps),
    apps: access.apps.map(app => ({ ...app, allowed: allowed.includes(app.id) })) };
}

export function TaskFocusDialog({ current, tasks, options, ...actions }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    const clock = setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('baytna-resume', refresh);
    return () => {
      clearInterval(clock);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('baytna-resume', refresh);
    };
  }, []);
  const view = focusSessionView(current, now);
  const activeTasks = (view?.timers ?? []).map(timer => ({ ...timer,
    id: focusTimerKey(timer.taskId, timer.occurrenceDay), title: tasks.get(timer.taskId)?.title ?? timer.title }));
  return <TaskFocusScreen {...actions} taskOptions={options} activeTasks={activeTasks}
    session={view && { ...view, pomodoro: current.cycle }} />;
}
