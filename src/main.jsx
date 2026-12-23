import './ui.css';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlarmClock, Bell, ChevronLeft, CalendarClock, CircleHelp, Download, LayoutGrid, MapPin, MonitorSmartphone, Plane } from 'lucide-react';
import { ActionIcon, IconButton, Sheet } from './components.jsx';
import { AppTour } from './Help.jsx';
import { PeriodEditor, WeekSetupSheet, applyPeriodSettings, withWorkDays } from './Setup.jsx';
import { AgendaBacklog, GoalForm, MilestoneForm, SimpleHabitForm, TaskForm, TaskScreen, confirmProgress } from './Planning.jsx';
import { AgendaMovePreview, AgendaTaskActions } from './AgendaTaskActions.jsx';
import { AgendaBottomBar, AgendaContextBar, AgendaHeaderTitle, AgendaHeaderTools, AgendaQuickTask } from './AgendaHeader.jsx';
import { RecoveryDaysSheet } from './RecoveryDaysSheet.jsx';
import { TravelSheet } from './TravelSheet.jsx';
import { travelDays } from './travel.mjs';
import { AgendaBackupSheet } from './AgendaBackup.jsx';
import { applyAgendaBackup } from './agenda-backup.mjs';
import { LifeWorkspace } from './LifeWorkspace.jsx';
import { SkillTree } from './SkillTree.jsx';
import { CalendarLogSheet, DayLogStrip, MealsSheet } from './CalendarLog.jsx';
import { toggleAnyTime } from './any-time.mjs';
import { WeeklyReview } from './WeeklyReview.jsx';
import { reviewKey, saveWeeklyReview } from './weekly-review.mjs';
import { MoneyDecisionSheet } from './MoneyDecision.jsx';
import { reviewMoneySchedule } from './money-decision.mjs';
import { RelationshipTimeSheet } from './RelationshipsWorkspace.jsx';
import { LocalConnectorReview } from './LocalConnectorReview.jsx';
import { useAgendaDrag } from './AgendaDrag.jsx';
import { useAgendaPreview } from './useAgendaPreview.jsx';
import { reviewAgendaMove } from './agenda-move.mjs';
import { reviewCopyDay } from './copy-day.mjs';
import { prepareInlineTaskAction, prepareTaskAction, recordTaskMinutes, taskActionList } from './task-actions.mjs';
import { taskImportance } from './task-priority.mjs';
import { TaskAssistant } from './TaskAssistant.jsx';
import { AgendaCategoryEditor } from './AgendaCategoryEditor.jsx';
import { agendaRows } from './agenda-scope.mjs';
import { MonthCalendar } from './MonthCalendar.jsx';
import { monthCalendarRange, shiftMonth } from './calendar-dates.mjs';
import { buildPlan, canSetTaskDependency, clockLabel, planDisplacements, prayerScheduleForDay, reservedPeriods, reviewGoalChange, reviewPeriodPlacement, reviewTaskChange, shiftDate, taskPriority, timestampForMinute, weekStartFor } from './schedule.mjs';
import { archiveHabit, recordHabit, saveHabit, validRoutineDate } from './routines.mjs';
import { preserveTaskHabitHistory, recordTaskHabit, taskHabitState, validateTaskHabit } from './task-habits.mjs';
import { AgendaCatchUp, AgendaDeadlineRisk, Muhasaba } from './Today.jsx';
import { FocusTriangle, TaskFocusDialog, focusTask, profileFocusSession, useFocusBlocking } from './TaskFocusControls.jsx';
import { addFocusTimers, extendFocusTimer, focusSessionView, focusTimerKey, pauseFocusSession, removeFocusTimer, resumeFocusSession, setFocusCycle, startFocusSession } from './focus-session.mjs';
import { applyOccurrenceProgress } from './task-occurrences.mjs';
import { android, previewNotification, useReminders, useStartupPermissions } from './Notifications.jsx';
import { notificationFragment } from './notification-route.mjs';
import { useDevicePrayerLocation } from './device-location.jsx';
import { planReminders } from './reminders.mjs';
import { HabitTracking } from './Routines.jsx';
import { PrayerSession } from './Worship.jsx';
import { TaskyCalendar } from './TaskyCalendar.jsx';
import { dateLabel, loadState, localDay, mins, persist, prayerNames } from './state.mjs';
import { nextPrayerBoundary, prayerSessionAt, upcomingPrayer } from './prayer-context.mjs';
import { confirmPrayerLocation, planningProfile, prepareAppAgenda, prepareProfile } from './profile.mjs';
import { syncWidgetProfile } from './widget-sync.mjs';
import { isReducedDay, setReducedDay } from './reduced-day.mjs';
import { useAgendaSync } from './agenda-sync.mjs';
import { AgentInbox, AgentInboxBanner, useAgentInboxAlerts } from './AgentInbox.jsx';
import { inboxList, markInboxRead, unreadInbox } from './agent-inbox.mjs';
import { AgendaSyncNotice, AgendaSyncSettings } from './AgendaSyncSettings.jsx';
import { financeNeedsSetup } from './finance-setup.mjs';
import { mealDayStatus } from './daily-health.mjs';
import { watchArabicDateInputs } from './arabic-date-inputs.mjs';
import { detachCompletedGoalLinks, linksForTask } from './task-links.mjs';
import './styles.css';
import './layout.css';
import './agenda.css';

const calendarViews = new Set(['day', 'week', 'month']);
const Finance = lazy(() => import('./Finance.jsx'));
const quickTaskMinutes = 30;
const financeViews = [['overview', 'الرصيد'], ['ledger', 'الحركات'], ['accounts', 'الحسابات'], ['obligations', 'الالتزامات']];
// Owner's words: «النوع» is the big one (هندسة البرمجيات، الأدب) and «الفئة» sits inside it (Skill Tree، المؤامرة).
const workKinds = [['goal', 'هدف'], ['milestone', 'مرحلة'], ['task', 'مهمة'], ['errand', 'مهمة حلقة'], ['project', 'فئة'], ['domain', 'نوع']];
// «حياتي» is gone: logging happens by tapping a block in the calendar. Only the Quran and gym routines keep a sheet.
const lifeViews = [['quran', 'الورد'], ['training', 'التمرين']];
const emptyFocusSettings = {};
const homeAliases = new Set(['week', 'tasks', 'habits', 'training', 'settings', 'plan', 'more', 'notifications', 'worship', 'quran', 'muhasaba']);
const validTarget = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}(?:~\d{4}-\d{2}-\d{2})?$/.test(value);
const prayerTargets = new Set(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'qiyam']);
const redirectFormerSection = () => {
  if (/^#notes(?:\?|$)/.test(location.hash)) history.replaceState(null, '', '#today');
};
const getLink = () => {
  const [section, query] = location.hash.slice(1).split('?', 2);
  const params = new URLSearchParams(query);
  const target = params.get('task');
  const focus = params.get('view');
  const day = params.get('day');
  const prayer = params.get('prayer');
  const quranSession = params.get('session')?.match(/^(quran-[A-Za-z0-9_-]{1,100})~(\d{4}-\d{2}-\d{2})$/);
  const calendarView = section === 'week' ? 'week' : (section === 'today' || homeAliases.has(section)) && calendarViews.has(focus) ? focus : null;
  const routine = ['quran', 'training'].includes(section) && !validTarget(target)
    ? { kind: 'habits', tab: section, ...(section === 'quran' && validRoutineDate(quranSession?.[2]) && {
      selection: { blockId: quranSession[1], day: quranSession[2] },
    }) } : null;
  return {
    calendar: calendarView ? { view: calendarView, date: validRoutineDate(day) ? day : null } : null,
    money: section === 'finance' || section === 'money',
    routine,
    reflection: section === 'muhasaba', notifications: section === 'notifications', inbox: section === 'inbox',
    prayer: section === 'worship' && prayerTargets.has(prayer) ? prayer : section === 'muhasaba' ? 'qiyam' : null,
    tasks: section === 'tasks' && !validTarget(target),
    target: ['today', 'tasks', 'habits'].includes(section) && validTarget(target) ? target : null,
  };
};

function nextNotificationPermission({ permission, alarmPermission, reminderChannel, requestNotification, requestAlarmPermission, openReminderChannel }) {
  if (permission === 'unsupported') return null;
  if (permission !== 'granted') {
    if (!android() && permission === 'denied') return { key: 'site', title: 'اسمح بالإشعارات من صلاحيات الموقع' };
    return { key: 'notification', title: 'فعّل الإشعارات', detail: 'للمهام والفترات ومواقيت الصلاة', action: requestNotification };
  }
  if (reminderChannel === 'blocked') return { key: 'reminder-channel', title: 'فعّل إشعارات البداية', detail: 'قناة الإشعارات مغلقة في إعدادات أندرويد', action: openReminderChannel };
  const alarmIssue = {
    exact: ['اسمح بالأذان في موعده', 'لتشغيل الأذان عند دخول وقت الصلاة'],
    'full-screen': ['اسمح بعرض الأذان على شاشة القفل', 'لإظهار شاشة الأذان وزر البدء'],
    'alarm-channel': ['فعّل قناة الأذان', 'قناة الأذان مغلقة في إعدادات أندرويد'],
  }[alarmPermission];
  return alarmIssue ? { key: alarmPermission, title: alarmIssue[0], detail: alarmIssue[1], action: requestAlarmPermission } : null;
}

function NotificationCheck({ permissions, issue, close, navigate }) {
  const [result, setResult] = useState('');
  const native = Boolean(android());
  const reminderReady = permissions.permission === 'granted' && permissions.reminderChannel !== 'blocked';
  const alarmReady = permissions.permission === 'granted' && permissions.alarmPermission === 'granted';
  const remindersUnavailable = permissions.permission === 'unsupported';
  const alarmUnavailable = !native || permissions.alarmPermission === 'unsupported';
  const statusLabel = (ready, unavailable) => ready ? 'مفعّل' : unavailable ? 'غير متاح' : 'يحتاج إذنًا';
  const preview = reminderReady && <button type="button" className={`button ${issue ? 'button-quiet' : 'button-primary'}`}
    onClick={async () => setResult(await previewNotification(navigate)
      ? 'أُرسل الإشعار التجريبي.' : 'تعذّر إرسال الإشعار. راجع إذن الإشعارات.')}>جرّب إشعار البداية</button>;
  const footer = (issue?.action || preview) && <>
    {issue?.action && <button type="button" className="button button-primary" onClick={issue.action}>{issue.title}</button>}
    {preview}
    {result && <p className="notification-check-result" role="status">{result}</p>}
  </>;
  return <Sheet title="فحص التنبيهات" className="notification-check" close={close} footer={footer}>
    <ul className="notification-check-list" aria-live="polite">
      <li>
        <span className="notification-check-icon"><Bell size={18} aria-hidden="true" /></span>
        <div><strong>إشعار البداية</strong><small>{native ? 'عند بدء المهمة أو الفترة.' : 'أثناء تشغيل Tasky في المتصفح.'}</small></div>
        <span className="notification-check-status" data-ready={reminderReady}>{statusLabel(reminderReady, remindersUnavailable)}</span>
      </li>
      <li>
        <span className="notification-check-icon"><AlarmClock size={18} aria-hidden="true" /></span>
        <div><strong>أذان الصلاة</strong><small>{native ? permissions.alarmPermission === 'unsupported'
          ? 'الأذان غير متاح على هذا الجهاز.' : 'أذان المسجد النبوي بصوت محمد مروان قصاص.' : 'متاح في تطبيق أندرويد.'}</small></div>
        <span className="notification-check-status" data-ready={alarmReady}>{statusLabel(alarmReady, alarmUnavailable)}</span>
      </li>
    </ul>
    {issue && <p className="notification-check-hint">{issue.action ? issue.detail : issue.title}</p>}
  </Sheet>;
}

const testProfile = globalThis.TaskyTestProfile;
const appNow = () => testProfile?.now() ?? new Date();

function App() {
  const [state, setState] = useState(() => (testProfile ? prepareProfile : prepareAppAgenda)(loadState(), appNow()));
  const currentProfile = useRef(state);
  const [localConnection, setLocalConnection] = useState(null);
  const [calendar, setCalendar] = useState(() => getLink().calendar);
  const scrollToCalendar = useRef(Boolean(calendar));
  const [target, setTarget] = useState(() => getLink().target);
  const [notificationCheck, setNotificationCheck] = useState(() => getLink().notifications);
  const [notifiedPrayer, setNotifiedPrayer] = useState(() => getLink().prayer);
  const [showReflection, setShowReflection] = useState(() => getLink().reflection);
  const [reviewDay, setReviewDay] = useState(null);
  const [lastFocusChange, setLastFocusChange] = useState(null);
  const [focusMessage, setFocusMessage] = useState('');
  const [focusOpen, setFocusOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(() => getLink().inbox ? 'inbox' : false);
  const [assistantDraft, setAssistantDraft] = useState('');
  const [agendaPanel, setAgendaPanel] = useState(() => getLink().routine);
  const [workspace, setWorkspace] = useState(() => getLink().money ? 'money' : null);
  const [moneyView, setMoneyView] = useState('overview');
  const [moneyCreateRequest, setMoneyCreateRequest] = useState(null);
  const consumeMoneyCreate = useCallback(() => setMoneyCreateRequest(null), []);
  const [calendarLog, setCalendarLog] = useState(null);
  const [mealsDay, setMealsDay] = useState(null);
  const [creationContext, setCreationContext] = useState(null);
  const [workRequest, setWorkRequest] = useState(null);
  const consumeWorkRequest = useCallback(() => setWorkRequest(null), []);
  const [assistantReference, setAssistantReference] = useState(null);
  const [now, setNow] = useState(appNow);
  const today = localDay(state.settings, now);
  const selected = calendar?.date ?? today;
  const [taskEditor, showTask] = useState(null);
  const [taskMenu, setTaskMenu] = useState(null);
  const [pendingMove, setPendingMove] = useState(null);
  const [pendingMilestones, setPendingMilestones] = useState(null);
  const [agendaNotice, setAgendaNotice] = useState(null);
  const [habitTracker, showHabit] = useState(null);
  const [habitEditor, showHabitEditor] = useState(null);
  const [periodEditor, showPeriodEditor] = useState(null);
  const [weekSetup, setWeekSetup] = useState(null);
  const [taskView, setTaskView] = useState(() => getLink().tasks ? 'goals' : 'period');
  const [goalEditor, showGoal] = useState(null);
  const [editCategory, setEditCategory] = useState(null);
  const [createdBranch, setCreatedBranch] = useState(null);
  const [createdCategoryId, setCreatedCategoryId] = useState(null);
  const [installation, setInstallation] = useState(null);
  const [problem, setProblem] = useState('');
  const [undoDeletion, setUndoDeletion] = useState(null);
  const [showTour, setShowTour] = useState(false);
  const tourNavigated = useRef(false);
  // While the owner tries a step by hand, their own presses must not close the tour.
  const tourHandsOn = useRef(false);
  // The tour opens by itself once, the first time the app is ready (and once for owners who never saw it).
  useEffect(() => {
    if (!state.onboarded || testProfile) return undefined;
    try { if (localStorage.getItem('tasky-tour-seen')) return undefined; } catch { return undefined; }
    // After the start-up link handling, which closes any open tour.
    const timer = setTimeout(() => {
      try { localStorage.setItem('tasky-tour-seen', '1'); } catch { /* shown again next time */ }
      tourNavigated.current = false;
      setShowTour(true);
    }, 600);
    return () => clearTimeout(timer);
  }, [state.onboarded]);

  const saveProfile = useCallback((next, required = false) => {
    try {
      persist(next);
      setProblem(previous => previous === 'تعذّر حفظ البيانات على هذا الجهاز.' ? '' : previous);
    } catch (error) {
      setProblem('تعذّر حفظ البيانات على هذا الجهاز.');
      if (required) throw error;
      if (testProfile) return;
    }
    currentProfile.current = next;
    setState(next);
  }, []);
  useEffect(() => testProfile?.refresh(() => {
    const fresh = prepareProfile(loadState(), appNow());
    currentProfile.current = fresh;
    setState(fresh);
    setNow(appNow());
  }), []);
  const update = useCallback(fn => {
    const next = prepareProfile(fn(currentProfile.current));
    if (next !== currentProfile.current) saveProfile(next);
  }, [saveProfile]);
  const agendaSync = useAgendaSync(state, update);
  const inbox = useMemo(() => inboxList(state), [state.inbox]);
  const unread = unreadInbox(inbox).length;
  const inboxAlerts = useAgentInboxAlerts(inbox);
  const markRead = useCallback(ids => update(current => markInboxRead(current, ids, appNow())), [update]);
  const saveLocation = useCallback(value => update(current => ({ ...current,
    settings: { ...current.settings, location: confirmPrayerLocation(value) },
  })), [update]);
  const deviceReference = state.settings.location?.provisional ? null : state.settings.location;
  const locationControl = useDevicePrayerLocation({ location: deviceReference, onLocation: saveLocation });
  const permissions = useStartupPermissions();
  const permissionIssue = nextNotificationPermission(permissions);
  const refreshWidget = useCallback(() => {
    try { syncWidgetProfile(android(), currentProfile.current, next => saveProfile(next, true)); }
    catch { /* Keep unacknowledged actions for Android to retry. */ }
  }, [saveProfile]);
  const open = useCallback((next, value, date, keepScroll = false, duringTour = false) => {
    if (next !== 'today' && !homeAliases.has(next)) return;
    if (!duringTour && !tourHandsOn.current) setShowTour(false);
    setShowReflection(next === 'muhasaba');
    if (next === 'notifications' || next === 'settings') setNotificationCheck(true);
    if (next === 'week') setTaskView('period');
    const calendarView = next === 'week' ? 'week' : calendarViews.has(value) ? value : null;
    const calendarDate = calendarView && validRoutineDate(date) ? date : null;
    const exact = ['today', 'tasks', 'habits'].includes(next) && !calendarView && validTarget(value) ? value : null;
    const query = new URLSearchParams();
    if (exact) query.set('task', exact);
    if (calendarView) query.set('view', calendarView);
    if (calendarDate) query.set('day', calendarDate);
    const search = query.toString();
    const hash = `#today${search ? `?${search}` : ''}`;
    if (location.hash !== hash) {
      if (duringTour && tourNavigated.current) history.replaceState(null, '', hash);
      else history.pushState(null, '', hash);
      if (duringTour) tourNavigated.current = true;
    }
    setTarget(exact);
    scrollToCalendar.current = Boolean(calendarView) && !keepScroll;
    setCalendar(calendarView ? { view: calendarView, date: calendarDate } : null);
    if (!keepScroll && !calendarView) document.getElementById('baytna-content')?.scrollTo(0, 0);
  }, []);
  const navigateTour = useCallback(({ route, view, mode }) => {
    setWorkspace(null);
    if (route === 'today') setTaskView(mode ?? 'period');
    open(route, view, null, true, true);
  }, [open]);
  const changeCalendar = (view, date = selected) => {
    if (view !== (calendar?.view ?? 'day')) document.getElementById('baytna-content')?.scrollTo(0, 0);
    open('today', view, date === today ? null : date, true);
  };
  const navigateReminder = useCallback((route, target) => {
    const hash = '#' + notificationFragment(route, target);
    if (location.hash !== hash) location.hash = hash;
    else window.dispatchEvent(new Event('hashchange'));
  }, []);
  useEffect(() => {
    const jump = () => {
      redirectFormerSection();
      const link = getLink();
      setShowTour(false);
      setShowReflection(link.reflection);
      setNotificationCheck(link.notifications);
      if (link.inbox) setAssistantOpen('inbox');
      setNotifiedPrayer(link.prayer);
      setAgendaPanel(link.routine);
      setWorkspace(link.money ? 'money' : null);
      if (link.tasks) setTaskView('goals');
      else if (link.calendar || link.prayer) setTaskView('period');
      scrollToCalendar.current = Boolean(link.calendar);
      setCalendar(link.calendar);
      if (!link.calendar) document.getElementById('baytna-content')?.scrollTo(0, 0);
      setTarget(link.target);
    };
    redirectFormerSection();
    window.addEventListener('popstate', jump);
    window.addEventListener('hashchange', jump);
    return () => { window.removeEventListener('popstate', jump); window.removeEventListener('hashchange', jump); };
  }, []);
  useEffect(() => {
    if (!state.onboarded || !scrollToCalendar.current) return;
    scrollToCalendar.current = false;
    const section = document.getElementById('home-agenda');
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }, [calendar, state.onboarded]);
  useEffect(() => {
    if (!target || !state.onboarded) return;
    const [taskId, occurrenceDay] = target.split('~');
    const entry = state.tasks.find(item => item.id === taskId);
    const legacyId = taskId.startsWith('legacy-habit-') ? taskId.slice('legacy-habit-'.length) : null;
    const legacy = legacyId && state.routines.habits?.items?.find(item => item.id === legacyId);
    if (entry?.habit || legacy) showHabit({ id: legacy?.id ?? taskId, day: occurrenceDay && occurrenceDay <= today ? occurrenceDay : today, legacy: Boolean(legacy) });
    else if (entry) showTask({ original: entry, occurrenceDay });
    else setProblem('تغيّرت المهمة المرتبطة بالتنبيه. يمكنك مراجعة قائمة المهام.');
    setTarget(null);
    if (getLink().target) history.replaceState(null, '', '#today');
  }, [target, state.onboarded, state.routines.habits, state.tasks, today]);
  useEffect(() => {
    const refresh = () => setNow(appNow());
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('baytna-resume', refresh);
    const prompt = event => { event.preventDefault(); setInstallation(event); };
    window.addEventListener('beforeinstallprompt', prompt);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('baytna-resume', refresh); window.removeEventListener('beforeinstallprompt', prompt); };
  }, []);
  useEffect(() => {
    if (!testProfile) saveProfile(prepareAppAgenda(currentProfile.current, appNow()));
  }, [saveProfile]);
  useEffect(() => {
    window.addEventListener('baytna-widget-sync', refreshWidget);
    return () => window.removeEventListener('baytna-widget-sync', refreshWidget);
  }, [refreshWidget]);
  useEffect(() => {
    if (!undoDeletion) return;
    const timer = setTimeout(() => setUndoDeletion(null), 10000);
    return () => clearTimeout(timer);
  }, [undoDeletion]);

  const { activeFocus, categories, goals, modules, routines, settings, tasks, workDomains, workProjects } = state;
  const engineState = useMemo(() => planningProfile({ activeFocus, categories, goals, modules, routines, settings, tasks, workDomains, workProjects }, today),
    [activeFocus, categories, goals, modules, routines, settings, tasks, workDomains, workProjects, today]);
  const reminderState = useMemo(() => ({ ...engineState, reflections: state.reflections,
    reminders: state.reminders, reminderSettings: state.reminderSettings }),
  [engineState, state.reflections, state.reminders, state.reminderSettings]);
  useEffect(() => { refreshWidget(); }, [reminderState, state.widgetReceipts, refreshWidget]);
  const plan = useMemo(() => {
    const view = buildPlan(engineState, { now, from: today, days: 21 });
    return { ...view, skippedRoutineDays: Object.keys(state.settings.overrides).filter(day => state.settings.overrides[day].skipRoutines) };
  }, [engineState, now, state.settings, today]);
  const activePrayer = prayerSessionAt(plan, now);
  const prayerNotice = notifiedPrayer && plan.days.slice(0, 2).flatMap(day => day.blocks.flatMap(block => {
    if ((block.kind === 'muhasaba' ? 'qiyam' : block.prayer) !== notifiedPrayer) return [];
    const at = timestampForMinute(day.date, block.start, day.timeZone);
    return Number.isFinite(at) ? [{ block, day, at }] : [];
  })).sort((a, b) => Math.abs(a.at - now) - Math.abs(b.at - now))[0];
  useEffect(() => {
    if (testProfile) return;
    const boundary = nextPrayerBoundary(plan, now);
    if (!Number.isFinite(boundary)) return;
    const timer = setTimeout(() => setNow(appNow()), Math.max(0, boundary - Date.now()) + 1);
    return () => clearTimeout(timer);
  }, [plan, now]);
  const canReflect = activePrayer?.prayer === 'qiyam';
  const reflectionDay = canReflect ? activePrayer.day : today;
  useEffect(() => { if (showReflection && !canReflect) setShowReflection(false); }, [canReflect, showReflection]);
  useEffect(() => {
    if (!focusMessage) return;
    const timer = setTimeout(() => setFocusMessage(''), 8_000);
    return () => clearTimeout(timer);
  }, [focusMessage]);
  const agendaView = calendar?.view ?? 'day';
  const isPeriodView = taskView === 'period';
  const scopeDate = isPeriodView ? selected : today;
  const agendaRange = isPeriodView ? agendaView : 'all';
  const stepDate = step => {
    const next = agendaView === 'month' ? shiftMonth(selected, step) : shiftDate(selected, step * (agendaView === 'week' ? 7 : 1));
    changeCalendar(agendaView, next);
  };
  const monthRange = useMemo(() => agendaRange === 'month' ? monthCalendarRange(scopeDate, settings.weekStart) : null,
    [agendaRange, scopeDate, settings.weekStart]);
  const calendarStart = monthRange?.start ?? weekStartFor(scopeDate, settings.weekStart);
  const calendarDays = monthRange?.days.length ?? 7;
  const calendarPlan = useMemo(() => buildPlan(engineState, { now, from: calendarStart, days: calendarDays }),
  [calendarDays, calendarStart, engineState, now]);
  const reminderPlan = useMemo(() => state.reminders ? buildPlan(engineState, { now, from: today, days: 30 }) : null, [engineState, now, state.reminders, today]);
  const reminders = useMemo(() => reminderPlan ? planReminders({ state: reminderState, plan: reminderPlan, now, settings: reminderState.reminderSettings }) : [],
    [reminderState, now, reminderPlan]);
  useReminders(permissions.permission, reminders, reminderState, navigateReminder);
  const scopePlan = agendaRange === 'all' ? plan : calendarPlan;
  const scope = useMemo(() => scopePlan && agendaRows(state.tasks, scopePlan, { view: agendaRange, date: scopeDate, today, weekStart: settings.weekStart }),
    [scopePlan, state.tasks, agendaRange, scopeDate, today, settings.weekStart]);
  const focusSession = useMemo(() => profileFocusSession(state), [state]);
  const focusSettings = state.settings.focus ?? emptyFocusSettings;
  const focusAccess = useFocusBlocking(focusSession, focusSettings, focusOpen);
  const focusTasks = useMemo(() => new Map(state.tasks.map(task => [task.id, task])), [state.tasks]);
  const focusOptions = useMemo(() => focusOpen ? state.tasks.flatMap(task => {
    const repeated = task.repeat?.days?.length > 0;
    if (repeated && !plan.tasks[task.id]?.occurrences?.[today]) return [];
    const timer = focusTask(task, repeated ? today : undefined);
    return timer ? [{ ...timer, id: focusTimerKey(timer.taskId, timer.occurrenceDay) }] : [];
  }) : [], [focusOpen, state.tasks, plan.tasks, today]);

  const updatePart = key => fn => update(current => ({ ...current, [key]: fn(current[key]) }));
  const updateWorship = fn => {
    const current = prayerSessionAt(plan, appNow());
    if (!current || current.prayer !== activePrayer?.prayer || current.day !== activePrayer.day) return;
    updatePart('routines')(routines => ({ ...routines, worship: fn(routines.worship) }));
  };
  const editTask = (original, occurrenceDay) => showTask({ original, occurrenceDay });
  // A tap on «العلاقات والراحة» picks a person first, then books their time there like any task.
  const [relationshipTime, setRelationshipTime] = useState(null);
  const addTask = (defaults = null) => defaults?.relationshipTime ? setRelationshipTime(defaults) : showTask({ defaults });
  const addHabit = defaults => showHabitEditor({ defaults });
  const trackHabit = (task, day, legacy = false) => showHabit({ id: task.id, day: day && day <= today ? day : today, legacy });
  const openCalendarRoutine = (kind, target, day) => {
    if (kind === 'training' || kind === 'quran') {
      setAgendaPanel({ kind: 'habits', tab: kind, ...(target && { selection: { blockId: target, day } }) });
      return;
    }
    if (kind !== 'habits' || !target) { open(kind, target, day); return; }
    const [key, occurrence] = (target ?? '').split('~');
    const habit = state.routines.habits?.items?.find(item => `legacy-habit-${item.id}` === key);
    if (habit) trackHabit(habit, occurrence, true);
  };
  const addMilestone = goalId => showGoal({ id: goalId, newMilestone: true });
  const editMilestone = (goalId, stageId) => showGoal({ id: goalId, stageId });
  const editPeriod = (original, day = selected) => showPeriodEditor({ original, day });
  const openWeekSetup = () => setWeekSetup(true);
  function saveCalendarCopy(review) {
    const current = currentProfile.current;
    const timestamp = appNow();
    const today = localDay(current.settings, timestamp);
    const result = review(current, { today, now: timestamp });
    if (result.issue) return result.issue;
    if (result.settings === current.settings) return '';
    try { saveProfile(prepareProfile(applyPeriodSettings(current, result.settings, today, timestamp), timestamp), true); }
    catch { return 'تعذّر حفظ الفترات المنسوخة على هذا الجهاز.'; }
    setNow(timestamp);
    return '';
  }
  const saveCopiedDay = (sourceDate, weekdays) => saveCalendarCopy((current, clock) =>
    reviewCopyDay(current, { sourceDate, weekdays, ...clock }));

  function saveWeekSetup({ location, workDays }) {
    const current = currentProfile.current;
    const timestamp = appNow();
    const config = withWorkDays(current.settings, workDays);
    const confirmed = confirmPrayerLocation(location);
    const settings = config.location === confirmed ? config : { ...config, location: confirmed };
    const day = localDay(settings, timestamp);
    if (!prayerScheduleForDay(day, settings)) return 'تعذّر حساب مواقيت الصلاة. اختر مدينة أو طريقة حساب أخرى.';
    if (config !== current.settings) {
      const repeating = [...new Set(Object.values(settings.schedules).flat().filter(period => period.repeatBasis).map(period => period.id))];
      if (repeating.length) {
        const conflict = reviewPeriodPlacement(planningProfile({ ...current, settings }, day), repeating, day);
        if (conflict) return conflict.other ? `تتداخل «${conflict.period.title}» مع «${conflict.other.title}» في ${dateLabel(conflict.date, true)}.` :
          'تغيير أيام العمل يجعل فترة مرتبطة غير متاحة. راجع ربط الفترة أولًا.';
      }
    }
    try { saveProfile(prepareProfile({ ...current, settings }, timestamp), true); }
    catch { return 'تعذّر حفظ إعداد الأسبوع على هذا الجهاز.'; }
    setWeekSetup(null);
    setNow(timestamp);
  }
  function saveSimpleHabit(draft) {
    try {
      const current = currentProfile.current;
      const timestamp = appNow();
      const day = localDay(current.settings, timestamp);
      const previous = current.routines.habits?.items?.find(item => item.id === draft.id)?.plans?.at(-1);
      const habits = saveHabit(current.routines.habits, draft, day);
      const next = { ...current, routines: { ...current.routines, habits } };
      const revised = habits.items.find(item => item.id === draft.id)?.plans?.at(-1);
      if (revised && revised !== previous && (revised.anchor || revised.periodId)) {
        const from = revised.from > day ? revised.from : day;
        const engine = planningProfile(next, day);
        const blockId = `habit-${draft.id}-${revised.from}`;
        const conflict = reviewPeriodPlacement(engine, blockId, from);
        if (conflict) return conflict.other ? `تتداخل العادة مع «${conflict.other.title}» في ${dateLabel(conflict.date, true)}.` :
          'تحقّق من وقت العادة والفترة المرتبطة.';
        if (revised.periodId && !buildPlan(engine, { now: timestamp, from, days: 8 }).days.some(entry =>
          entry.blocks.some(block => block.id === blockId))) return 'لا توجد مساحة للعادة في الفترة المختارة خلال الأسبوع القادم.';
      }
      saveProfile(prepareProfile(next, timestamp), true);
      showHabitEditor(null);
      setNow(timestamp);
    } catch (error) { return error.message || 'تعذّر حفظ العادة.'; }
  }
  function removeSimpleHabit() {
    const habit = habitEditor.original;
    updatePart('routines')(routines => ({ ...routines, habits: archiveHabit(routines.habits, habit.id, today) }));
    showHabitEditor(null);
  }
  const { newMilestone, stageId, ...originalGoal } = goalEditor ?? {};
  function withProgress(task, occurrenceDay, minutes, categoryId) {
    return recordTaskMinutes(task, occurrenceDay, minutes, today, categoryId);
  }
  const toggle = (task, occurrenceDay) => {
    if (task.quota === 'weekly-review') { setReviewDay(reviewKey(currentProfile.current, occurrenceDay ?? today) ?? occurrenceDay ?? today); return; }
    if (task.habit) { trackHabit(task, occurrenceDay); return; }
    const current = currentProfile.current;
    const item = current.tasks.find(item => item.id === task.id);
    if (!item || item.repeat?.days?.length && !occurrenceDay) return;
    const instance = item.occurrenceProgress?.[occurrenceDay];
    const total = instance?.estimateMinutes ?? item.minutes;
    const done = occurrenceDay ? instance?.doneMinutes >= total : item.completed;
    const part = plan.tasks[item.id]?.bookings.find(booking => booking.occurrenceDay === occurrenceDay && booking.day === today);
    const next = withProgress(item, occurrenceDay, done ? 0 : total, part?.categoryId);
    if (!commitFocus(item, next, occurrenceDay)) return;
    setAgendaNotice(null);
    setFocusMessage(done ? 'أُعيد فتح المهمة.' : 'أُنجزت المهمة وأُتيح وقتها.');
  };
  function saveTask(value, occurrenceDay, minutes, acceptRisk) {
    const current = currentProfile.current;
    const previous = current.tasks.find(item => item.id === value.id);
    if (taskEditor?.original && previous !== taskEditor.original) {
      return 'تغيّرت المهمة أثناء التعديل. أعد فتحها لمراجعة أحدث نسخة.';
    }
    const savedAt = appNow();
    const date = localDay(current.settings, savedAt);
    const edited = occurrenceDay ? applyOccurrenceProgress(previous, value, occurrenceDay, minutes, date, confirmProgress) :
      previous ? confirmProgress(previous, value, date) : value;
    const habitProblem = validateTaskHabit(edited, current.goals);
    if (habitProblem) return habitProblem;
    const draft = preserveTaskHabitHistory(previous, edited, date, current.goals);
    const anchorId = !previous && taskEditor?.defaults?.orderAfter;
    const anchor = anchorId && current.tasks.find(item => item.id === anchorId);
    const ranked = anchor ? [...current.tasks].sort((a, b) => (plan.tasks[a.id]?.order ?? Infinity) - (plan.tasks[b.id]?.order ?? Infinity)) : null;
    const baselineTasks = ranked ? current.tasks.map(item => ({ ...item, agendaRank: ranked.indexOf(item) })) : current.tasks;
    if (ranked) draft.agendaRank = ranked.indexOf(anchor) + .5;
    const review = reviewTaskChange(planningProfile({ ...current, tasks: baselineTasks }, date), draft, { now: savedAt, from: date, days: 1 });
    const riskAccepted = acceptRisk && review.conflict === 'capacity' && !review.strict && current.settings.flexibleTime &&
      !draft.calendarSlot && !draft.urgentSlot && !draft.fixedDay;
    if (review.conflict && !riskAccepted) {
      if (review.affected.length) return `التغيير يضيّق وقت «${review.affected[0].title}». راجع حجزها قبل الحفظ.`;
      if (review.conflict === 'dependency') return 'راجع ترتيب المهام المرتبطة قبل الحفظ.';
      if (review.conflict === 'assignment') return 'الهدف أو المرحلة المختارة لا تتّسع للمهمة حاليًا.';
      if (review.task.reason === 'urgent-slot' && reservedPeriods(draft.urgentSlot).some(period => period?.partial)) {
        setNow(savedAt);
        return 'تغيّر الوقت المتبقي. افتح الفترات واختر من الوقت المتاح الآن.';
      }
      if (taskPriority(draft) === 0) {
        if (draft.priorityDay !== review.plan.today) return 'اختر «احجزها اليوم» لتحديث يوم الحجز.';
        if (review.task.reason === 'deadline') return 'اليوم خارج المواعيد المتاحة للمهمة.';
        return 'الوقت المتاح اليوم تغيّر. راجع حجز اليوم قبل الحفظ.';
      }
      return 'الوقت المتاح تغيّر. راجع الحجز المقترح قبل الحفظ.';
    }
    const tasks = previous ? current.tasks.map(item => item === previous ? draft : item) : [...baselineTasks, draft];
    const active = current.activeFocus;
    const completedFocus = active?.taskId === draft.id && (draft.completed ||
      active.occurrenceDay && draft.occurrenceProgress?.[active.occurrenceDay]?.completedDay);
    const next = prepareProfile({ ...current, tasks, ...(completedFocus && { activeFocus: null }) });
    try { saveProfile(next, true); }
    catch { return 'تعذّر حفظ المهمة على هذا الجهاز.'; }
    setNow(savedAt);
    showTask(null);
  }

  function saveTaskBatch(drafts, acceptRisk) {
    const current = currentProfile.current;
    const timestamp = appNow();
    const date = localDay(current.settings, timestamp);
    let proposed = planningProfile(current, date);
    for (const draft of drafts) {
      if (!draft.title?.trim() || proposed.tasks.some(item => item.id === draft.id)) return 'راجع عناوين المهام قبل الحفظ.';
      const review = reviewTaskChange(proposed, draft, { now: timestamp, from: date, days: 1 });
      const allowedRisk = acceptRisk && review.conflict === 'capacity' && !review.strict && current.settings.flexibleTime;
      if (review.conflict && !allowedRisk) return `لا تتّسع «${draft.title}» للوقت المتاح. عدّل القائمة أو مدتها.`;
      proposed = { ...proposed, tasks: [...proposed.tasks, draft] };
    }
    try { saveProfile(prepareProfile({ ...current, tasks: proposed.tasks }), true); }
    catch { return 'تعذّر حفظ قائمة المهام.'; }
    setNow(timestamp);
    showTask(null);
    setFocusMessage('');
    setAgendaNotice({ message: `أُضيفت ${drafts.length} مهام.` });
  }

  function saveInlineTask(input, context) {
    const current = currentProfile.current;
    const timestamp = appNow();
    const prepared = prepareInlineTaskAction(current, input, context, { now: timestamp });
    if (!prepared.ok) return prepared.error;
    try { saveProfile(prepared.state, true); }
    catch { return 'تعذّر حفظ المهمة على هذا الجهاز.'; }
    setNow(timestamp);
  }

  function readAssistantTasks(occurrenceDay) {
    const current = currentProfile.current;
    const now = appNow();
    return { today: localDay(current.settings, now), tasks: taskActionList(current, { now, includeCompleted: true, occurrenceDay }) };
  }

  function runAssistantAction(command) {
    const now = appNow();
    const prepared = prepareTaskAction(currentProfile.current, command, { now });
    if (!prepared.ok || prepared.replayed) return prepared;
    try { saveProfile(prepared.state, true); }
    catch { return { ok: false, code: 'storage', error: 'تعذّر حفظ الطلب على هذا الجهاز.' }; }
    setNow(now);
    setAgendaNotice(null);
    return prepared;
  }

  function saveHabitProgress(action) {
    const current = currentProfile.current;
    try {
      if (habitTracker.legacy) {
        updatePart('routines')(routines => ({ ...routines, habits: recordHabit(routines.habits, action) }));
      } else {
        const task = current.tasks.find(item => item.id === habitTracker.id);
        if (!task?.habit) return 'تغيّرت العادة. أعد فتحها من المهام.';
        const next = recordTaskHabit(task, { ...action, goals: current.goals });
        update(profile => ({ ...profile, tasks: profile.tasks.map(item => item === task ? next : item) }));
      }
      setNow(appNow());
      return null;
    } catch (error) {
      return error.message;
    }
  }

  function deleteEntry(next, restore, title) {
    setProblem('');
    update(() => next);
    setUndoDeletion({ restore, title });
  }

  function insertAt(items, item, index) {
    if (items.some(entry => String(entry.id) === String(item.id))) return items;
    const next = [...items];
    next.splice(index, 0, item);
    return next;
  }

  function removeFromList(task, occurrenceDay) {
    const current = currentProfile.current;
    const index = current.tasks.findIndex(item => String(item.id) === String(task.id));
    if (index < 0) return;
    const target = current.tasks[index];
    const dependent = current.tasks.find(item => String(item.dependsOn ?? '') === String(target.id) && item.id !== target.id);
    if (dependent) return `غيّر علاقة «${dependent.title}» قبل حذف المهمة السابقة لها.`;
    if (occurrenceDay && target.repeat) {
      const { [occurrenceDay]: record, ...progress } = target.occurrenceProgress ?? {};
      const habitLog = target.habitLogs?.find(log => log.day === occurrenceDay);
      const skippedOccurrences = [...new Set([...(target.skippedOccurrences ?? []), occurrenceDay])];
      const tasks = current.tasks.map(item => item === target ? { ...item, skippedOccurrences, occurrenceProgress: progress,
        ...(habitLog && { habitLogs: item.habitLogs.filter(log => log !== habitLog) }),
      } : item);
      deleteEntry({ ...current, tasks }, profile => ({ ...profile, tasks: profile.tasks.map(item => item.id === target.id ? {
        ...item, skippedOccurrences: (item.skippedOccurrences ?? []).filter(day => day !== occurrenceDay),
        ...(record && { occurrenceProgress: { ...item.occurrenceProgress, [occurrenceDay]: record } }),
        ...(habitLog && { habitLogs: [...(item.habitLogs ?? []).filter(log => log.day !== occurrenceDay), habitLog] }),
      } : item) }), target.title);
      return;
    }
    deleteEntry({ ...current, tasks: current.tasks.filter(item => item !== target),
      ...(current.activeFocus?.taskId === target.id && { activeFocus: null }) },
    profile => ({ ...profile, tasks: insertAt(profile.tasks, target, index) }), target.title);
  }

  function removeTask() {
    const problem = removeFromList(taskEditor.original);
    if (problem) return problem;
    showTask(null);
  }

  function removeGoal(goal) {
    const current = currentProfile.current;
    const index = current.goals.findIndex(item => String(item.id) === String(goal.id));
    if (index < 0) return;
    const target = current.goals[index];
    const change = detachCompletedGoalLinks(current.tasks, target.id);
    if (change.blocked) return `أزل ارتباط «${change.blocked.title}» بالهدف قبل حذفه.`;
    deleteEntry({ ...current, tasks: change.tasks, goals: current.goals.filter(item => item !== target) },
      profile => ({ ...profile, tasks: change.restore(profile.tasks), goals: insertAt(profile.goals, target, index) }), target.title);
  }

  function removeMilestone(goalId, stageId) {
    const current = currentProfile.current;
    const owner = current.goals.find(goal => String(goal.id) === String(goalId));
    const index = owner?.milestones?.findIndex(stage => String(stage.id) === String(stageId)) ?? -1;
    if (index < 0) return;
    const target = owner.milestones[index];
    const change = detachCompletedGoalLinks(current.tasks, goalId, stageId);
    if (change.blocked) return `أزل ارتباط «${change.blocked.title}» بالمرحلة قبل حذفها.`;
    deleteEntry({ ...current, tasks: change.tasks, goals: current.goals.map(goal => goal === owner ? { ...goal, milestones: goal.milestones.filter(stage => stage !== target) } : goal) },
      profile => ({ ...profile, tasks: change.restore(profile.tasks), goals: profile.goals.map(goal => String(goal.id) === String(goalId) ?
        { ...goal, milestones: insertAt(goal.milestones ?? [], target, index) } : goal) }), target.title);
  }

  function restoreDeleted() {
    if (!undoDeletion) return;
    const current = currentProfile.current;
    const restored = undoDeletion.restore(current);
    const now = appNow();
    const date = localDay(current.settings, now);
    const options = { from: date, days: 1, now };
    const before = buildPlan(planningProfile(current, date), options);
    const after = buildPlan(planningProfile(restored, date), options);
    if (planDisplacements(current.tasks, before, after, undefined, { protectFlexible: true }).length) {
      return 'تغيّر الجدول وتعذّرت الاستعادة دون التأثير في حجز قائم.';
    }
    update(() => restored);
    setUndoDeletion(null);
  }

  function startFocus(entries) {
    const current = currentProfile.current;
    const instant = Date.now();
    const existing = profileFocusSession(current);
    const timers = entries.map(item => focusTask(current.tasks.find(task => task.id === item.taskId), item.occurrenceDay, item.categoryId)).filter(Boolean);
    if (!timers.length) return 'اختر مهمة متبقية لتبدأ التركيز.';
    const next = existing ? addFocusTimers(existing, timers, instant) : startFocusSession(timers, { now: instant, cycle: focusSettings.pomodoro !== false });
    if (next !== existing) {
      try { saveProfile({ ...current, focusSession: next }, true); }
      catch { return 'تعذّر بدء جلسة التركيز على هذا الجهاز.'; }
    }
    setTaskMenu(null);
    setFocusOpen(true);
    return '';
  }

  function commitFocus(previous, next, occurrenceDay) {
    const current = currentProfile.current;
    const oldTimer = current.activeFocus;
    const activeFocus = oldTimer?.taskId === previous.id && oldTimer.occurrenceDay === occurrenceDay ? null : oldTimer;
    const focusSession = removeFocusTimer(current.focusSession, previous.id, occurrenceDay);
    try { saveProfile({ ...current, activeFocus, focusSession, tasks: current.tasks.map(task => task.id === next.id ? next : task) }, true); }
    catch { return false; }
    setLastFocusChange({ previous, next, activeFocus: oldTimer, savedActiveFocus: activeFocus });
    setNow(appNow());
    return true;
  }

  function finishFocus(task, occurrenceDay, minutes, categoryId) {
    const current = currentProfile.current;
    const progress = occurrenceDay ? task.occurrenceProgress?.[occurrenceDay] : task;
    const done = progress?.doneMinutes ?? 0;
    const logged = Math.min(minutes, Math.max(0, (progress?.estimateMinutes ?? task.minutes) - done));
    if (logged < 1) return 'لم تنقضِ دقيقة كاملة لتسجيلها.';
    const active = current.activeFocus;
    const next = withProgress(task, occurrenceDay, done + logged,
      categoryId ?? (active?.taskId === task.id && active.occurrenceDay === occurrenceDay ? active.categoryId : undefined));
    if (!commitFocus(task, next, occurrenceDay)) return 'تعذّر حفظ التقدّم.';
    return (occurrenceDay ? next.occurrenceProgress?.[occurrenceDay]?.completedDay : next.completed) ? 'أُنجزت المهمة.' :
      `سُجّلت ${mins(logged)} وأُعيد حجز الباقي.`;
  }

  function adjustFocus(transform, release = false) {
    const current = currentProfile.current;
    const session = profileFocusSession(current);
    const next = transform(session, Date.now());
    if (next === session && !release) return '';
    try { saveProfile({ ...current, focusSession: next, activeFocus: release ? null : current.activeFocus }, true); }
    catch { return 'تعذّر حفظ جلسة التركيز.'; }
    return '';
  }

  function focusTimer(id) {
    const view = focusSessionView(profileFocusSession(currentProfile.current), Date.now());
    return view?.timers.find(timer => focusTimerKey(timer.taskId, timer.occurrenceDay) === id);
  }

  function finishFocusTimer(id) {
    const timer = focusTimer(id);
    const task = timer && currentProfile.current.tasks.find(item => item.id === timer.taskId);
    if (!task) return 'هذه المهمة غير متاحة.';
    if (!timer.elapsedMinutes) return 'لم تنقضِ دقيقة كاملة لتسجيلها.';
    const message = finishFocus(task, timer.occurrenceDay, timer.elapsedMinutes, timer.categoryId);
    if (message === 'تعذّر حفظ التقدّم.') return message;
    setAgendaNotice(null);
    setFocusMessage(message);
    return '';
  }

  function changeFocusSettings(patch) {
    update(current => ({ ...current, settings: { ...current.settings, focus: { ...current.settings.focus, ...patch } } }));
  }

  function changePomodoro(enabled) {
    const current = currentProfile.current;
    const session = profileFocusSession(current);
    try { saveProfile({ ...current, focusSession: setFocusCycle(session, enabled, Date.now()),
      settings: { ...current.settings, focus: { ...current.settings.focus, pomodoro: enabled } } }, true); }
    catch { return 'تعذّر حفظ وضع بومودورو.'; }
    return '';
  }

  function stopFocus() {
    const current = currentProfile.current;
    const view = focusSessionView(profileFocusSession(current), Date.now());
    const changed = new Map();
    let minutes = 0;
    for (const timer of view?.timers ?? []) {
      const task = changed.get(timer.taskId) ?? current.tasks.find(item => item.id === timer.taskId);
      const remaining = focusTask(task, timer.occurrenceDay)?.minutes ?? 0;
      const elapsed = Math.min(timer.elapsedMinutes, remaining);
      if (elapsed < 1) continue;
      const progress = timer.occurrenceDay ? task.occurrenceProgress?.[timer.occurrenceDay] : task;
      changed.set(task.id, withProgress(task, timer.occurrenceDay, (progress?.doneMinutes ?? 0) + elapsed, timer.categoryId));
      minutes += elapsed;
    }
    try { saveProfile({ ...current, activeFocus: null, focusSession: null,
      tasks: current.tasks.map(task => changed.get(task.id) ?? task) }, true); }
    catch { return 'تعذّر إنهاء جلسة التركيز.'; }
    setLastFocusChange(null);
    setAgendaNotice(null);
    setFocusMessage(minutes ? `انتهت الجلسة وسُجّلت ${mins(minutes)}.` : 'انتهت جلسة التركيز.');
    setFocusOpen(false);
    setNow(appNow());
    return '';
  }

  function undoFocus() {
    if (!lastFocusChange) return;
    const { previous, next, activeFocus, savedActiveFocus } = lastFocusChange;
    update(current => current.tasks.includes(next) ? { ...current, activeFocus: current.activeFocus === savedActiveFocus ? activeFocus : current.activeFocus,
      tasks: current.tasks.map(task => task === next ? previous : task) } : current);
    setLastFocusChange(null);
  }
  function renderTaskActions(task, placement, occurrenceDay = placement?.occurrenceDay) {
    const timer = focusTask(task, occurrenceDay, placement?.categoryId);
    if (!timer) return null;
    const active = focusSession?.timers.some(item => item.taskId === task.id && item.occurrenceDay === occurrenceDay);
    return <FocusTriangle className="task-focus-action" label={`${active ? 'عرض تركيز' : 'تركيز'} · ${task.title}`} active={active}
      onClick={() => { const issue = startFocus([timer]); if (issue) setFocusMessage(issue); }} />;
  }
  function inspectMove(move) {
    const current = currentProfile.current;
    const clock = appNow();
    const date = localDay(current.settings, clock);
    const engine = planningProfile(current, date);
    const options = { now: clock, from: date, days: 21 };
    return move.placement === 'money-work' ? reviewMoneySchedule(engine, move, options) : reviewAgendaMove(engine, move, options);
  }
  function applyMove(result, message = 'حُدّث ترتيب الجدول.') {
    const previous = currentProfile.current;
    const changed = new Map(result.tasks.flatMap((next, index) => next !== previous.tasks[index] ?
      [[next.id, { next, previous: previous.tasks[index] }]] : []));
    try { saveProfile(prepareProfile({ ...previous, tasks: result.tasks }), true); }
    catch {
      const issue = 'تعذّر حفظ التغيير على هذا الجهاز.';
      setPendingMove(null);
      setAgendaNotice({ message: issue });
      return issue;
    }
    setNow(appNow());
    setPendingMove(null);
    setFocusMessage('');
    setAgendaNotice({ message, undo: () => {
      const current = currentProfile.current;
      const currentById = new Map(current.tasks.map(task => [task.id, task]));
      if ([...changed].some(([key, { next }]) => currentById.get(key) !== next)) return 'تغيّر الجدول بعد النقل.';
      const tasks = current.tasks.map(task => changed.get(task.id)?.previous ?? task);
      const clock = appNow();
      const date = localDay(current.settings, clock);
      const engine = planningProfile(current, date);
      const options = { now: clock, from: date, days: 7, includeAlternatives: false };
      if (planDisplacements(tasks, buildPlan(engine, options), buildPlan({ ...engine, tasks }, options), null, { protectFlexible: true }).length) {
        return 'يتعارض التراجع مع حجز أحدث.';
      }
      try { saveProfile(prepareProfile({ ...current, tasks }), true); }
      catch { return 'تعذّر حفظ التراجع.'; }
      setNow(clock);
      return 'تم التراجع.';
    } });
  }
  function offerMove(move, manual = false) {
    const result = inspectMove(move);
    if (!result.blocked && !result.confirm && !manual) applyMove(result, result.message);
    else setPendingMove({ move, result });
  }
  function moveSelectedTasks(origins, target) {
    const previous = currentProfile.current;
    const clock = appNow();
    const date = localDay(previous.settings, clock);
    const options = { now: clock, from: date, days: 21 };
    let proposed = planningProfile(previous, date);
    for (const source of origins) {
      const task = proposed.tasks.find(item => String(item.id) === String(source.taskId));
      if (!task) return 'بعض المهام المحددة غير متاحة.';
      if (String(task.goalId) === String(target.goalId) && String(task.milestoneId ?? '') === String(target.milestoneId ?? '')) continue;
      const result = reviewAgendaMove(proposed, { source, target, placement: 'assignment' }, options);
      if (result.blocked) return `«${task.title}» · ${result.message}`;
      proposed = { ...proposed, tasks: result.tasks };
    }
    return applyMove({ tasks: proposed.tasks }, 'نُقلت المهام المحددة.');
  }
  function reviewMilestoneOrder(goalId, ids) {
    const current = currentProfile.current;
    const goal = current.goals.find(item => String(item.id) === String(goalId));
    const stages = new Map((goal?.milestones ?? []).map(item => [String(item.id), item]));
    const proposed = ids.map(id => stages.get(String(id)));
    if (!goal || proposed.length !== stages.size || proposed.includes(undefined) || new Set(proposed).size !== stages.size) {
      return { issue: 'تغيّرت المراحل. أعد فتح الهدف.' };
    }
    const clock = appNow();
    const day = localDay(current.settings, clock);
    const engine = planningProfile(current, day);
    const options = { now: clock, from: day, days: 21, includeAlternatives: false };
    const order = reviewGoalChange(engine, { ...goal, milestones: proposed }, options);
    if (order.conflict) return { issue: order.message ?? `يضيّق الترتيب وقت «${order.affected[0].title}».` };
    const issue = current.tasks.find(task => linksForTask(task).some(link => link.goalId === String(goalId)) &&
      !canSetTaskDependency(current.tasks, task.id, task.dependsOn, order.goals));
    if (issue) return { issue: `يتعارض الترتيب مع اعتماد «${issue.title}».` };
    const before = buildPlan(engine, options);
    const ripple = current.tasks.flatMap(task => {
      const next = order.plan.tasks[task.id]?.bookings[0];
      return before.tasks[task.id]?.bookings[0]?.startsAt === next?.startsAt ? [] : [{ id: task.id, title: task.title, next }];
    });
    return { title: 'تغيير ترتيب المراحل', sequence: proposed.map(stage => stage.title), sessions: [], ripple, goals: order.goals, clock };
  }
  function reorderMilestones(goal, ids) {
    const result = reviewMilestoneOrder(goal.id, ids);
    if (result.issue) return result.issue;
    setPendingMilestones({ id: goal.id, ids, result });
  }
  const previewAgenda = useAgendaPreview();
  const agendaDrag = useAgendaDrag({
    onDrop: offerMove,
    onSwipe: source => setTaskMenu(source),
    previewMove: move => previewAgenda(currentProfile.current, move, candidate => {
      const result = inspectMove(candidate);
      const next = result.ripple?.find(item => item.next);
      return { blocked: result.blocked, message: next ? `${result.message}، «${next.title}» عند ${clockLabel(next.next.start)}` : result.message };
    }),
  });
  const menuTask = taskMenu && state.tasks.find(task => task.id === taskMenu.taskId);
  const openTaskMenu = setTaskMenu;
  function changeWorkspace(mode) {
    setTaskView(mode);
    document.getElementById('baytna-content')?.scrollTo(0, 0);
  }
  function navigateSection(kind) {
    setAgendaPanel(null);
    if (kind === 'calendar' || kind === 'tasks') {
      setWorkspace(null);
      if (kind === 'calendar') changeWorkspace('period');
      else if (taskView === 'period') changeWorkspace('goals');
    } else {
      setWorkspace(kind);
    }
    if (kind !== 'money') setMoneyCreateRequest(null);
    if (kind === 'money' && !getLink().money) history.replaceState(null, '', '#finance');
    if (kind !== 'money' && getLink().money) history.replaceState(null, '', '#today');
    document.getElementById('baytna-content')?.scrollTo(0, 0);
  }
  function createFromHeader(kind, track) {
    closeAgendaSection();
    if (kind === 'habit') addHabit();
    else if (kind === 'goal') showGoal(creationContext?.goal ?? {});
    else if (kind === 'milestone' && creationContext?.milestoneGoalId) addMilestone(creationContext.milestoneGoalId);
    else if (kind === 'category') setEditCategory({});
    else if (kind === 'task') setAgendaPanel({ kind: 'quick-task', context: isPeriodView ? {} : creationContext?.task ?? {} });
  }
  const closeAgendaSection = () => {
    setAgendaPanel(null);
    if (getLink().routine) history.replaceState(null, '', '#today');
  };
  function saveAgendaData(operation) {
    const current = currentProfile.current;
    const next = operation(current);
    if (next !== current) saveProfile(prepareProfile(next, appNow()), true);
  }
  function saveFinanceData(operation) {
    saveAgendaData(current => ({ ...current, finance: operation(current.finance) }));
  }
  function saveRelationships(change) {
    try {
      const current = currentProfile.current;
      const records = change(current.relationships);
      if (records !== current.relationships) saveProfile({ ...current, relationships: records }, true);
      return '';
    } catch (error) {
      return error.message || 'تعذّر حفظ المتابعة.';
    }
  }
  const openGridTask = (task, booking) => {
    if (task) openTaskMenu({ taskId: task.id, title: task.title, occurrenceDay: booking.occurrenceDay, booking });
  };
  useEffect(() => {
    if (!agendaNotice) return;
    const expiry = setTimeout(() => setAgendaNotice(null), 9500);
    return () => clearTimeout(expiry);
  }, [agendaNotice]);
  function saveGoal(value) {
    const current = currentProfile.current;
    const savedAt = appNow();
    const date = localDay(current.settings, savedAt);
    const { goals, conflict, affected, message } = reviewGoalChange(planningProfile(current, date), value, { from: date, days: 1, now: savedAt });
    if (conflict) {
      return message ?? `التغيير يضيّق وقت «${affected[0].title}». اختر موعدًا آخر أو عدّل حجز المهمة.`;
    }
    const previous = current.goals.find(goal => goal.id === value.id);
    const stage = value.milestones?.find(item => !previous?.milestones?.some(saved => saved.id === item.id));
    if (!previous || stage) setCreatedBranch({ goalId: value.id, milestoneId: stage?.id });
    update(current => ({ ...current, goals }));
    setNow(savedAt);
    showGoal(null);
  }
  const trackedTask = habitTracker && !habitTracker.legacy ? state.tasks.find(item => item.id === habitTracker.id) : null;
  const trackedState = trackedTask ? taskHabitState(trackedTask, state.goals) : state.routines.habits;
  const trackedHabit = habitTracker && trackedState?.items?.find(item => item.id === habitTracker.id);
  const notifiedPrayerDay = prayerNotice?.block.origin ?? prayerNotice?.day.date;
  const closePrayerNotice = () => {
    setNotifiedPrayer(null);
    if (getLink().prayer) history.replaceState(null, '', '#today');
  };

  const section = workspace ?? (isPeriodView ? 'calendar' : 'tasks');
  const quickTaskContext = agendaPanel?.kind === 'quick-task' ? agendaPanel.context : null;
  const quickTaskGoal = quickTaskContext && state.goals.find(goal => goal.id === quickTaskContext.goalId);
  const quickTaskLabel = quickTaskGoal && (quickTaskGoal.milestones?.find(stage => stage.id === quickTaskContext.milestoneId)?.title ?? quickTaskGoal.title);
  const addOption = (text, kind, label = `إضافة ${text}`, run = () => createFromHeader(kind)) => ({ text, label, action: run });
  const moneyOption = (kind, text) => addOption(text, kind, `إضافة ${text}`, () => setMoneyCreateRequest({ kind }));
  const headerOptions = section === 'calendar' ? [addOption('مهمة', 'task')] :
    // With no work type yet, the first + is «نوع»: he starts by choosing his work types.
    section === 'tasks' ? taskView === 'goals' ? (state.workDomains?.length ? workKinds : [workKinds[5], ...workKinds.slice(0, 5)])
      .filter(([kind]) => (creationContext?.kinds ?? ['goal', 'task']).includes(kind))
      .map(([kind, text]) => addOption(text, kind, `إضافة ${text}`, () => setWorkRequest({ kind, at: Date.now() }))) :
      taskView === 'category' ? [addOption('مهمة', 'task'), addOption('تصنيف', 'category')] :
      taskView === 'tree' ? [addOption('هدف', 'goal'), addOption('مهمة', 'task')] : [addOption('مهمة', 'task')] :
    section === 'money' ? [...(financeNeedsSetup(state.finance ?? {}) ? [addOption('إعداد', 'setup', 'إعداد المال', () => setMoneyCreateRequest({ kind: 'setup' }))] : []),
      ...(moneyView === 'accounts' ? [moneyOption('account', 'حساب')] :
      moneyView === 'obligations' ? [moneyOption('obligation', 'التزام'), moneyOption('subscription', 'اشتراك')] :
      [moneyOption('expense', 'مصروف'), moneyOption('income', 'دخل'), moneyOption('debt', 'دين'),
        ...((state.finance?.accounts?.length ?? 0) > 1 ? [moneyOption('transfer', 'تحويل')] : []),
        moneyOption('goal', 'هدف ادخار'), moneyOption('purchase', 'مشتريات قادمة'), moneyOption('investment', 'خطة استثمار')])] : [];
  const contextActions = section === 'money' ? financeViews.map(([value, label]) => ({ label, active: value === (moneyView === 'debts' ? 'ledger' : moneyView), action: () => setMoneyView(value) })) : [];
  const location = state.settings.overrides?.[today]?.location ?? state.settings.location;
  const prayerAhead = upcomingPrayer(plan, now);
  const settingsActions = [
    { label: 'المدينة وأيام العمل', icon: MapPin, detail: location?.provisional ? `${location.title} · مبدئي` : location?.title, action: openWeekSetup },
    { label: 'أيام التعويض', icon: CalendarClock, action: () => setAgendaPanel({ kind: 'recovery' }) },
    { label: 'السفر', icon: Plane, detail: travelDays(state.settings, today).length ? 'مسافر' : undefined, action: () => setAgendaPanel({ kind: 'travel' }) },
    { label: 'فحص التنبيهات', icon: Bell, action: () => setNotificationCheck(true) },
    { label: 'النسخ الاحتياطي', icon: Download, action: () => setAgendaPanel({ kind: 'backup' }) },
    { label: 'المزامنة مع الحاسوب', icon: MonitorSmartphone, action: () => setAgendaPanel({ kind: 'sync' }) },
    ...(android()?.pinHomeWidget || installation ? [{ label: 'أضف Tasky إلى الشاشة الرئيسية', icon: LayoutGrid, action: () => {
      if (android()?.pinHomeWidget) android().pinHomeWidget();
      else { void installation.prompt(); setInstallation(null); }
    } }] : []),
    { label: 'جولة Tasky', icon: CircleHelp, action: () => { tourNavigated.current = false; setShowTour(true); } },
  ];

  return <div className={`app-shell app-shell-calendar${state.onboarded ? ' app-shell-ready' : ''}`}><a className="skip-link button button-primary" href="#baytna-content" onClick={event => {
    event.preventDefault();
    document.getElementById('baytna-content')?.focus();
  }}>انتقل إلى المحتوى</a><header className="brand-bar agenda-app-header">
    <div className="agenda-header-top">
      <AgendaHeaderTitle section={section}>
        <AgendaContextBar part="meta" section={section} view={agendaView} date={selected} weekStart={state.settings.weekStart} stepDate={stepDate}
          location={location} provisionalLocation={location?.provisional === true} locate={locationControl.refresh} locating={locationControl.pending}
          reducedDay={isReducedDay(state, selected)}
          toggleReducedDay={() => update(current => setReducedDay(current, selected, !isReducedDay(current, selected)))} />
      </AgendaHeaderTitle>
      <AgendaHeaderTools section={section} unread={unread} assistant={() => setAssistantOpen(unread ? 'inbox' : 'chat')} settings={() => navigateSection('settings')}
        tour={() => { tourNavigated.current = false; setShowTour(true); }} />
    </div>
    <AgendaContextBar part="tabs" section={section} view={agendaView} changeView={changeCalendar} mode={taskView} changeMode={changeWorkspace}
      context={contextActions} />
    <AgentInboxBanner banner={inboxAlerts.banner} open={() => { inboxAlerts.dismiss(); setAssistantOpen('inbox'); }} dismiss={inboxAlerts.dismiss} />
    </header>
    <AgendaSyncNotice sync={agendaSync} open={() => { navigateSection('settings'); setAgendaPanel({ kind: 'sync' }); }} />
    <>
      <main className="main-content" id="baytna-content" tabIndex={-1}>
        {problem && <p role="alert" className="notice">{problem}</p>}
        {locationControl.error && <p role="status" className="notice">{locationControl.error}</p>}
        {testProfile && <LocalConnectorReview bridge={testProfile} onStatus={setLocalConnection} />}
        {undoDeletion && !goalEditor && <div className="notice inline-actions delete-undo" role="status"><span>حُذف «<bdi>{undoDeletion.title}</bdi>».</span>
          <button type="button" className="button button-quiet" onClick={() => { const issue = restoreDeleted(); if (issue) setProblem(issue); }}>تراجع عن الحذف</button></div>}
        {!workspace && <section id="home-agenda" ref={agendaDrag.containerRef} className="home-agenda stack screen-wide" data-view={isPeriodView ? agendaView : 'tasks'} aria-labelledby="home-agenda-title" tabIndex={-1}>
          <h1 id="home-agenda-title" className="visually-hidden">{isPeriodView ? 'التقويم' : 'المهام والأهداف'}</h1>
          {section === 'calendar' && !location && <button className="button button-quiet" type="button" onClick={openWeekSetup}>
            <MapPin size={18} aria-hidden="true" />اختر المدينة لحساب مواقيت الصلاة
          </button>}
          {isPeriodView && agendaView === 'day' && selected === today && <AgendaCatchUp state={state} plan={plan} now={now} openTask={openGridTask}
            move={move => offerMove(move, true)} />}
          {isPeriodView && agendaView === 'day' && <DayLogStrip profile={state} day={selected} today={today} plan={plan}
            openMeals={() => setMealsDay(selected)} toggle={toggle}
            openReview={day => setReviewDay(reviewKey(state, day) ?? day)}
            toggleAnyTime={(task, day) => updatePart('tasks')(tasks => tasks.map(item => item.id === task.id ? toggleAnyTime(item, day) : item))} />}
          {isPeriodView ? agendaView === 'month' ? <MonthCalendar selected={selected} today={today} plan={calendarPlan} state={state} externalDate
            selectMonth={date => changeCalendar('month', date)} openDay={date => changeCalendar('day', date)}
            openTask={(task, _, booking) => openGridTask(task, booking)} /> :
          <TaskyCalendar selected={selected} view={agendaView} changeView={changeCalendar} today={today} now={now} state={state}
            plan={calendarPlan} openTask={openGridTask} addTask={addTask}
            openRoutine={openCalendarRoutine} editPeriod={editPeriod} logBlock={(block, date) => setCalendarLog({ block, date })}
            activePrayer={activePrayer} agendaDrag={agendaDrag} onCalendarMove={offerMove} toggle={toggle}
            prayerTasks={activePrayer && <div key={`${activePrayer.day}:${activePrayer.prayer}`} className="agenda-prayer-tasks" data-help="prayer-tasks">
              <PrayerSession state={state.routines.worship} day={activePrayer.day} prayer={activePrayer.prayer} update={updateWorship} inline
                openReflection={canReflect ? () => setShowReflection(true) : undefined} reflectionDone={Boolean(state.reflections?.[reflectionDay])} />
            </div>} /> :
            taskView === 'tree' ? <SkillTree state={state} plan={plan} today={today} openTask={editTask} toggle={toggle}
              startFocus={startFocus} openGoal={showGoal} addTask={context => setAgendaPanel({ kind: 'quick-task', context })}
              askHermes={text => { setAssistantDraft(text); setAssistantOpen('chat'); }} /> :
            <TaskScreen state={state} plan={scopePlan} today={today} scope={scope} view={agendaRange} mode={taskView} open={editTask} toggle={toggle}
              headerCreation onCreationContext={setCreationContext} saveWork={update} createRequest={workRequest} onCreateHandled={consumeWorkRequest}
              addTask={context => setAgendaPanel({ kind: 'quick-task', context })}
              saveInlineTask={saveInlineTask} createdBranch={createdBranch} createdCategoryId={createdCategoryId} openGoal={showGoal} addMilestone={addMilestone}
              editMilestone={editMilestone} editCategory={setEditCategory}
              reorderGoals={taskGoalOrder => update(current => ({ ...current, settings: { ...current.settings, taskGoalOrder } }))}
              removeGoal={removeGoal} removeMilestone={removeMilestone} reorderMilestones={reorderMilestones}
              moveSelectedTasks={moveSelectedTasks} renderTaskActions={renderTaskActions} agendaDrag={agendaDrag} openActions={openTaskMenu} />}
          {taskView !== 'tree' && <AgendaBacklog state={state} scope={scope} view={agendaRange} plan={scopePlan} open={editTask} toggle={toggle}
            renderTaskActions={renderTaskActions} agendaDrag={agendaDrag} openActions={openTaskMenu} />}
          {scopeDate === today && agendaRange !== 'all' && <AgendaDeadlineRisk state={state} plan={plan} today={today} editTask={editTask} withoutTime={scope.withoutTime} />}
          {agendaDrag.feedback}
        </section>}
        {section === 'money' && <Suspense fallback={<p role="status" className="notice screen-wide">جارٍ فتح المال…</p>}>
          <Finance state={state.finance} update={saveFinanceData} today={today} location={location}
            view={moneyView} onRegisterChange={setMoneyView} createRequest={moneyCreateRequest} onCreateRequestConsumed={consumeMoneyCreate}
            onDecision={draft => setAgendaPanel({ kind: 'money', initialDraft: draft })} />
        </Suspense>}
        {section === 'settings' && <section className="screen-wide stack" aria-label="الإعدادات">
          <div className="divide-y divide-border border-y border-border">{settingsActions.map(({ label, icon: Icon, detail, action }) =>
            <button type="button" key={label} onClick={action} className="flex w-full items-center gap-4 py-4 text-start hover:bg-muted/40">
              {Icon && <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="flex min-w-0 flex-1 flex-col"><span className="font-medium">{label}</span>{detail && <span className="truncate text-sm text-muted-foreground" dir="auto">{detail}</span>}</span>
              <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>)}</div>
        </section>}
      </main>
      <AgendaBottomBar key={`${section}:${section === 'money' ? moneyView : taskView}`} section={section} navigate={navigateSection}
        options={headerOptions} running={Boolean(focusSession)} openFocus={() => setFocusOpen(true)} />
      {(agendaNotice || focusMessage) && <div className="focus-toast"><span role="status">{agendaNotice?.message ?? focusMessage}</span>
        {(agendaNotice?.undo || !agendaNotice && lastFocusChange) && <button type="button" className="button button-quiet" onClick={() => {
          if (agendaNotice?.undo) setAgendaNotice({ message: agendaNotice.undo() });
          else { undoFocus(); setFocusMessage('تم التراجع.'); }
        }}>تراجع</button>}
      </div>}
    </>
    {agendaPanel?.kind === 'travel' && <TravelSheet settings={state.settings} today={today} close={closeAgendaSection} save={settings => {
      try { saveAgendaData(current => ({ ...current, settings })); closeAgendaSection(); return ''; } catch { return 'تعذّر حفظ السفر.'; }
    }} />}
    {agendaPanel?.kind === 'recovery' && <RecoveryDaysSheet settings={state.settings} close={closeAgendaSection} save={days => {
      try {
        saveAgendaData(current => ({ ...current, settings: { ...current.settings, recoveryDays: days } }));
        closeAgendaSection();
        return '';
      } catch { return 'تعذّر حفظ أيام التعويض.'; }
    }} />}
    {quickTaskContext && <AgendaQuickTask context={quickTaskLabel} minutes={quickTaskMinutes} close={closeAgendaSection}
      save={title => {
        const issue = saveInlineTask({ title, minutes: quickTaskMinutes }, quickTaskContext);
        if (issue) return issue;
        closeAgendaSection();
        setAgendaNotice({ message: 'أُضيفت المهمة.' });
        return '';
      }} details={title => { closeAgendaSection(); addTask({ ...quickTaskContext, title }); }} />}
    {agendaPanel?.kind === 'sync' && <Sheet title="المزامنة مع الحاسوب" close={closeAgendaSection}><AgendaSyncSettings sync={agendaSync} /></Sheet>}
    {agendaPanel?.kind === 'backup' && <AgendaBackupSheet state={state} close={closeAgendaSection}
      restore={(agenda, expected) => {
        try {
          const timestamp = appNow();
          const latest = prepareProfile(loadState({ requireSaved: true }), timestamp);
          const next = applyAgendaBackup(latest, agenda, expected, timestamp);
          saveProfile(testProfile ? next : prepareAppAgenda(next, timestamp), true);
          setNow(timestamp);
          return '';
        } catch (error) { return error.message || 'تعذّرت استعادة الأجندة.'; }
      }} />}
    {agendaPanel?.kind === 'habits' && <Sheet title={lifeViews.find(([value]) => value === agendaPanel.tab)?.[1] ?? 'الورد'} close={closeAgendaSection}>
      <LifeWorkspace key={agendaPanel.tab ?? 'quran'} state={state} today={today} now={now} plan={plan} hideNavigation
        initialTab={agendaPanel.tab} quranSelection={agendaPanel.selection}
        update={saveAgendaData} />
    </Sheet>}
    {agendaPanel?.kind === 'money' && <MoneyDecisionSheet state={state} now={now} close={closeAgendaSection} initialDraft={agendaPanel.initialDraft}
      onSchedule={(move, signature) => {
        const result = inspectMove(move);
        if (result.blocked) return result.message;
        if (result.moneySignature !== signature) return 'تغيّر الجدول. راجع المعاينة المحدّثة قبل الاعتماد.';
        const issue = applyMove(result, result.message);
        if (!issue) closeAgendaSection();
        return issue;
      }} />}
    {assistantOpen && <TaskAssistant key={String(assistantOpen)} close={() => { setAssistantOpen(false); setAssistantDraft(''); if (getLink().inbox) history.replaceState(null, '', '#today'); }} read={readAssistantTasks} execute={runAssistantAction}
      readProfile={() => ({ profile: currentProfile.current, now: appNow() })} saveProfile={(next, required) => saveProfile(prepareProfile(next), required)}
      connection={localConnection} revokeConnection={testProfile && (async () => {
        const result = await testProfile.api('revoke', { method: 'POST' });
        if (!result.ok) return false;
        setLocalConnection(null);
        return true;
      })}
      reference={assistantReference} remember={task => setAssistantReference({ id: task.id, occurrenceDay: task.occurrenceDay })}
      initialTab={assistantOpen === 'inbox' ? 'inbox' : 'chat'} unread={unread} initialText={assistantDraft}
      inbox={<AgentInbox inbox={inbox} markRead={markRead} openAction={fragment => {
        setAssistantOpen(false);
        if (window.location.hash !== '#' + fragment) window.location.hash = '#' + fragment; else window.dispatchEvent(new Event('hashchange'));
      }} />} />}
    {focusOpen && <TaskFocusDialog current={focusSession} tasks={focusTasks} options={focusOptions}
      pomodoro={focusSettings.pomodoro !== false} appAccess={focusAccess}
      onStart={ids => startFocus(focusOptions.filter(item => ids.includes(item.id)))}
      onTogglePause={() => adjustFocus((session, time) => session?.runningSince == null ? resumeFocusSession(session, time) : pauseFocusSession(session, time))}
      onStop={stopFocus} onFinish={finishFocusTimer}
      onExtend={id => {
        const timer = focusTimer(id);
        if (!timer || timer.minutes + 5 > 1440) return 'بلغ المؤقت الحد الأقصى.';
        return adjustFocus((session, time) => extendFocusTimer(session, timer.taskId, timer.occurrenceDay, 5, time));
      }}
      onPomodoroChange={changePomodoro}
      onAppAccessRequest={() => android()?.openFocusBlockingSettings?.()}
      onAppFilterChange={blockApps => changeFocusSettings({ blockApps })}
      onAllowedAppsChange={allowedApps => changeFocusSettings({ allowedApps })}
      onClose={() => setFocusOpen(false)} />}
    {weekSetup && <WeekSetupSheet settings={state.settings} locationControl={locationControl}
      save={saveWeekSetup} close={() => setWeekSetup(null)} />}
    {periodEditor && <PeriodEditor key={periodEditor.revision ?? 0} state={state} update={update} today={today} referenceDay={periodEditor.day}
      original={periodEditor.original} anchorPeriod={periodEditor.anchorPeriod} anchorSide={periodEditor.anchorSide} calendarSlot={periodEditor.calendarSlot}
      previousPeriod={periodEditor.previousPeriod} weeklyDay={periodEditor.weeklyDay} initialKind={periodEditor.initialKind}
      onAddAnother={period => showPeriodEditor({ day: periodEditor.day, weeklyDay: periodEditor.weeklyDay,
        previousPeriod: period, revision: (periodEditor.revision ?? 0) + 1 })}
      now={now} onLocate={openWeekSetup} close={() => showPeriodEditor(null)} />}
    {editCategory && <AgendaCategoryEditor state={state} today={today} original={editCategory.id ? editCategory : null}
      update={update} close={() => setEditCategory(null)} onCreate={setCreatedCategoryId} />}
    {habitEditor && <SimpleHabitForm original={habitEditor.original} defaults={habitEditor.defaults} state={state} today={today}
      close={() => showHabitEditor(null)} save={saveSimpleHabit} remove={habitEditor.original ? removeSimpleHabit : undefined}
      openLocation={() => openWeekSetup()} />}
    {notificationCheck && <NotificationCheck permissions={permissions} issue={permissionIssue} navigate={navigateReminder} close={() => {
      setNotificationCheck(false);
      if (getLink().notifications) history.replaceState(null, '', '#today');
    }} />}
    {notifiedPrayer && !(showReflection && canReflect) && <Sheet title={prayerNotice?.block.title ??
      (notifiedPrayer === 'qiyam' ? 'القيام والمحاسبة' : 'صلاة ' + prayerNames[notifiedPrayer])} close={closePrayerNotice}>
      {prayerNotice ? <div className="stack">
        <p className="tasky-event-time">{dateLabel(prayerNotice.day.date, true)}
          <bdi dir="ltr">{clockLabel(prayerNotice.block.start)}–{clockLabel(prayerNotice.block.end)}</bdi></p>
        {/* Qiyam's content (Shaf' and Witr with the du'as, muhasaba, istighfar) can be read at any time. */}
        {(activePrayer?.prayer === notifiedPrayer && activePrayer.day === notifiedPrayerDay || notifiedPrayer === 'qiyam') &&
          <PrayerSession state={state.routines.worship} day={notifiedPrayerDay ?? prayerNotice.day.date} prayer={notifiedPrayer} update={updateWorship} inline
            openReflection={canReflect ? () => setShowReflection(true) : undefined} reflectionDone={Boolean(state.reflections?.[reflectionDay])} />}
      </div> : <p>اضبط المدينة لحساب مواقيت الصلاة.</p>}
    </Sheet>}
    {state.onboarded && showReflection && canReflect && <Muhasaba key={reflectionDay} state={state} plan={plan} today={reflectionDay}
      meals={mealDayStatus(state, reflectionDay)} logMeal={() => {
        setShowReflection(false); setNotifiedPrayer(null);
        setMealsDay(reflectionDay);
      }} close={() => {
      setShowReflection(false);
      setNotifiedPrayer(null);
      if (getLink().reflection) history.replaceState(null, '', '#today');
    }} save={notes => {
      if (!mealDayStatus(currentProfile.current, reflectionDay).closed) return;
      const session = prayerSessionAt(plan, appNow());
      if (session?.prayer !== 'qiyam' || session.day !== reflectionDay) { setShowReflection(false); return; }
      try {
        saveAgendaData(current => ({ ...current, reflections: { ...current.reflections, [reflectionDay]: { ...notes, savedAt: appNow().getTime() } } }));
      } catch { setProblem('تعذّر حفظ المحاسبة.'); return; }
      setShowReflection(false);
      setNotifiedPrayer(null);
      if (getLink().reflection) history.replaceState(null, '', '#today');
    }} />}
    {calendarLog && <CalendarLogSheet key={`${calendarLog.date}:${calendarLog.block.id}`} entry={calendarLog} profile={state} today={today}
      update={saveAgendaData} saveRelationships={saveRelationships} close={() => setCalendarLog(null)}
      openReflection={canReflect ? () => { setCalendarLog(null); setShowReflection(true); } : undefined}
      reflectionDone={Boolean(state.reflections?.[reflectionDay])} />}
    {mealsDay && <MealsSheet profile={state} day={mealsDay} today={today} update={saveAgendaData} close={() => setMealsDay(null)} />}
    {relationshipTime && <RelationshipTimeSheet records={state.relationships} today={today} save={saveRelationships}
      slotLabel={relationshipTime.urgentTitle} close={() => setRelationshipTime(null)} choose={person => {
        const { relationshipTime: _, ...defaults } = relationshipTime;
        setRelationshipTime(null);
        showTask({ defaults: { ...defaults, title: `وقت مع ${person.title}`, lifeArea: 'relationships',
          ...(person.minutes && { minutes: Math.min(person.minutes, (defaults.directCalendarEnd ?? Infinity) - (defaults.urgentSlot?.start ?? 0)) }) } });
      }} />}
    {taskEditor && <TaskForm key={taskEditor.original?.id ?? 'add'} original={taskEditor.original} defaults={taskEditor.defaults} occurrenceDay={taskEditor.occurrenceDay} state={state} engineState={engineState} now={now} today={today} bookingDay={selected < today ? today : selected}
      close={() => showTask(null)} save={saveTask} saveBatch={!taskEditor.defaults?.orderAfter ? saveTaskBatch : undefined}
      editPlan={() => { showTask(null); setEditCategory({}); }} remove={removeTask} />}
    {menuTask && <AgendaTaskActions key={`${menuTask.id}:${taskMenu.occurrenceDay ?? ''}`} task={menuTask} origin={taskMenu} state={state} plan={plan}
      focusAction={renderTaskActions(menuTask, taskMenu.booking, taskMenu.occurrenceDay)} close={() => setTaskMenu(null)}
      toggleCompleted={(!menuTask.repeat || taskMenu.occurrenceDay) && (() => { setTaskMenu(null); toggle(menuTask, taskMenu.occurrenceDay); })}
      move={move => { setTaskMenu(null); offerMove(move, true); }}
      edit={() => { setTaskMenu(null); editTask(menuTask, taskMenu.occurrenceDay); }}
      repeat={() => { setTaskMenu(null); showTask({ original: menuTask, defaults: { showRepeat: true } }); }}
      addAdjacent={() => { setTaskMenu(null); addTask({ orderAfter: menuTask.id, goalId: menuTask.goalId, milestoneId: menuTask.milestoneId,
        categoryId: menuTask.categoryId, priority: Math.max(1, taskPriority(menuTask)), importance: taskImportance(menuTask) }); }}
      progress={minutes => {
        setTaskMenu(null);
        setAgendaNotice(null);
        if (menuTask.habit) trackHabit(menuTask, taskMenu.occurrenceDay);
        else setFocusMessage(finishFocus(menuTask, taskMenu.occurrenceDay, minutes));
      }}
      remove={() => {
        const issue = removeFromList(menuTask, taskMenu.occurrenceDay);
        if (!issue) setTaskMenu(null);
        return issue;
      }} />}
    {pendingMove && <AgendaMovePreview result={pendingMove.result} close={() => setPendingMove(null)} commit={() => {
      const result = inspectMove(pendingMove.move);
      if (result.blocked) setPendingMove(current => ({ ...current, result }));
      else if (result.catchUpSignature && result.catchUpSignature !== pendingMove.result.catchUpSignature) {
        setPendingMove(current => ({ ...current, result: { ...result, refreshNotice: 'تغيّرت الخطة. راجع المعاينة المحدّثة قبل الاعتماد.' } }));
      }
      else applyMove(result, result.message);
    }} />}
    {pendingMilestones && <AgendaMovePreview result={pendingMilestones.result} close={() => setPendingMilestones(null)} commit={() => {
      const result = reviewMilestoneOrder(pendingMilestones.id, pendingMilestones.ids);
      if (result.issue) {
        setPendingMilestones(current => ({ ...current, result: { blocked: true, message: result.issue } }));
        return;
      }
      update(current => ({ ...current, goals: result.goals }));
      setNow(result.clock);
      setPendingMilestones(null);
    }} />}
    {reviewDay && <WeeklyReview key={reviewDay} state={state} reviewDay={reviewDay} close={() => setReviewDay(null)}
      save={notes => { update(current => saveWeeklyReview(current, reviewDay, notes, appNow().getTime())); setReviewDay(null); }} />}
    {trackedHabit && <HabitTracking key={`${habitTracker.legacy}:${habitTracker.id}:${habitTracker.day}`} item={trackedHabit} state={trackedState}
      day={habitTracker.day} today={today} plan={plan} close={() => showHabit(null)} record={saveHabitProgress}
      edit={trackedTask ? () => { showHabit(null); editTask(trackedTask); } : trackedHabit.simple ? () => {
        showHabit(null); showHabitEditor({ original: trackedHabit });
      } : undefined}
      updateLegacy={habitTracker.legacy && !trackedHabit.simple ? operation => updatePart('routines')(routines => ({ ...routines, habits: operation(routines.habits) })) : undefined} />}
    {goalEditor && (newMilestone || stageId != null ? <MilestoneForm key={stageId ?? 'new-stage'} goals={state.goals} goalId={originalGoal.id}
      milestoneId={stageId} close={() => showGoal(null)} save={saveGoal} /> :
      <GoalForm key={originalGoal.id ?? 'new'} original={originalGoal} close={() => showGoal(null)} save={saveGoal} work={state} />)}
    {showTour && <AppTour navigate={navigateTour} handsOn={on => { tourHandsOn.current = on; }} close={() => { tourHandsOn.current = false; setShowTour(false); }} openNotificationCheck={() => {
      setShowTour(false);
      setNotificationCheck(true);
    }} />}
  </div>;
}

watchArabicDateInputs(document);
createRoot(document.getElementById('root')).render(<App />);
if (import.meta.env.PROD && !android() && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(() => {});
