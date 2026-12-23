import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Pause, Play, Plus, Shield, Square, Timer } from 'lucide-react';
import { IconButton } from './components.jsx';
import { mins, num } from './state.mjs';
import './task-focus.css';

function timerText(milliseconds, round = Math.ceil) {
  const seconds = round(Math.max(0, Number(milliseconds) || 0) / 1000);
  const left = Math.floor(seconds / 60);
  const two = value => String(value).padStart(2, '0');
  return left >= 60
    ? `${Math.floor(left / 60)}:${two(left % 60)}:${two(seconds % 60)}`
    : `${two(left)}:${two(seconds % 60)}`;
}

function SessionClock({ session, tasks, run, onTogglePause, onStop }) {
  const next = tasks.reduce((chosen, task) => !task.due && (!chosen || task.remainingMs < chosen.remainingMs) ? task : chosen, null);
  const allDue = !next;
  const isPomodoro = session.pomodoro === true;
  const isBreak = !allDue && isPomodoro && session.phase === 'break';
  const remaining = allDue ? 0 : (isPomodoro ? session.phaseRemainingMs : next.remainingMs) ?? 0;
  const total = isPomodoro ? (isBreak ? 5 : 25) * 60_000 : remaining + (next?.elapsedMs ?? 0);
  const progress = allDue ? 100 : total ? Math.max(0, Math.min(100, Math.floor(100 * (total - remaining) / total))) : 0;
  const stageLabel = allDue ? 'انتهى الوقت' : isBreak ? 'استراحة' : isPomodoro ? 'تركيز' : 'الوقت المتبقي';
  const toggleLabel = session.paused ? 'استئناف الجلسة' : 'إيقاف مؤقت';
  return <section className="focus-clock" data-break={isBreak || undefined} aria-label="مؤقت التركيز">
    <span className="focus-clock-label" aria-live="polite">{stageLabel}</span>
    <bdi dir="ltr" className="focus-clock-time">{timerText(remaining)}</bdi>
    {!allDue && (isPomodoro ? <span className="focus-clock-detail">{isBreak ? '٥ دقائق' : '٢٥ دقيقة'}</span>
      : <bdi className="focus-clock-detail">{next.title}</bdi>)}
    <progress className="focus-clock-progress" value={progress} max={100} aria-label="تقدّم المؤقت" />
    <div className="focus-clock-actions">
      {!allDue && <button type="button" className="button focus-stage-toggle" onClick={() => run(onTogglePause)}>
        {session.paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}{toggleLabel}
      </button>}
      <button type="button" className="button button-quiet" onClick={() => run(onStop)}>
        <Square size={15} aria-hidden="true" />إنهاء الجلسة
      </button>
    </div>
  </section>;
}

function ActiveTasks({ tasks, onExtend, onFinish, run }) {
  return <ul className="focus-active-list" aria-label="مهام الجلسة">
    {tasks.map(task => <li className="focus-active-task" key={task.id}>
      <div className="focus-active-name">
        <strong dir="auto">{task.title}</strong>
        <small className="focus-task-elapsed">مضى <bdi dir="ltr">{timerText(task.elapsedMs, Math.floor)}</bdi></small>
      </div>
      <bdi className="focus-active-time" data-due={task.due || undefined} dir="ltr">
        <span className="visually-hidden">{task.due ? 'انتهى الوقت ' : 'الوقت المتبقي '}</span>{timerText(task.remainingMs)}
      </bdi>
      <div className="focus-task-actions">
        <button className="button button-quiet focus-extend" type="button" aria-label={`أضف ٥ دقائق إلى ${task.title}`}
          onClick={() => run(onExtend, task.id)}>
          <Plus size={15} aria-hidden="true" />٥ د
        </button>
        <IconButton className="icon-button focus-finish" title={`أنهِ ${task.title}`} onClick={() => run(onFinish, task.id)}>
          <Check size={19} aria-hidden="true" />
        </IconButton>
      </div>
    </li>)}
  </ul>;
}

function AppAccess({ access, onAppAccessRequest, onAppFilterChange, onAllowedAppsChange, run }) {
  const { supported, granted, enabled, apps = [] } = access ?? {};
  const status = !supported ? 'أندرويد فقط' : !granted ? 'تحتاج إذنًا' : enabled ? 'مفعّلة' : 'متوقفة';
  function allow(id, checked) {
    const allowed = apps.filter(app => app.id === id ? checked : app.allowed).map(app => app.id);
    run(onAllowedAppsChange, allowed);
  }
  return <details className="focus-access">
    <summary>
      <Shield size={18} aria-hidden="true" />
      <span>التطبيقات أثناء التركيز</span>
      <small role="status">{status}</small>
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    {supported ? <div className="focus-access-body">
      <p>تستخدم خدمة تسهيل الاستخدام معرّف التطبيق المفتوح فقط أثناء الحماية لمقارنته بقائمة التطبيقات المسموحة. تتم المعالجة على جهازك، وتبقى البيانات عليه.</p>
      {!granted ? <button type="button" className="button focus-access-settings" onClick={() => run(onAppAccessRequest)}>
        متابعة إلى إعدادات أندرويد
      </button> : <>
        <label className="focus-setting">
          <input type="checkbox" checked={Boolean(enabled)} onChange={event => run(onAppFilterChange, event.target.checked)} />
          <span>السماح بتطبيقات محددة</span>
        </label>
        {apps.length > 0 && <fieldset className="focus-allowed">
          <legend>التطبيقات المسموحة</legend>
          {apps.map(app => <label key={app.id}>
            <input type="checkbox" checked={Boolean(app.allowed)} onChange={event => allow(app.id, event.target.checked)} />
            <bdi>{app.title || app.id}</bdi>
          </label>)}
        </fieldset>}
      </>}
    </div> : <p className="focus-access-body">تتوفر الحماية في تطبيق Tasky على أندرويد.</p>}
  </details>;
}

export function TaskFocusScreen({ taskOptions = [], activeTasks = [], session, pomodoro = false,
  appAccess, onStart, onTogglePause, onStop, onFinish, onExtend, onPomodoroChange,
  onAppAccessRequest, onAppFilterChange, onAllowedAppsChange, onClose }) {
  const dialog = useRef(null);
  const [selection, setSelection] = useState([]);
  const [error, setError] = useState('');
  const activeIds = new Set(activeTasks.map(task => task.id));
  const options = taskOptions.filter(task => !activeIds.has(task.id));
  const selected = options.filter(task => selection.includes(task.id)).map(task => task.id);

  useLayoutEffect(() => {
    const screen = dialog.current;
    screen.showModal();
    return () => { if (screen.open) screen.close(); };
  }, []);

  useEffect(() => {
    function onBack(event) {
      if (!dialog.current?.open) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    window.addEventListener('baytna-back', onBack, true);
    return () => window.removeEventListener('baytna-back', onBack, true);
  }, [onClose]);

  function run(action, ...args) {
    const result = action?.(...args);
    const problem = typeof result === 'string' ? result : '';
    setError(problem);
    return problem === '';
  }

  function pick(id, checked) {
    setSelection(ids => checked ? [...ids, id] : ids.filter(value => value !== id));
    setError('');
  }

  function start() {
    if (selected.length && run(onStart, selected)) setSelection([]);
  }

  return <dialog ref={dialog} className="task-focus-screen" aria-label="التركيز" dir="rtl"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="task-focus-layout">
      <header className="task-focus-header">
        <IconButton className="icon-button focus-back" title="الرجوع إلى Tasky" onClick={onClose} autoFocus>
          <ArrowRight size={20} aria-hidden="true" />
        </IconButton>
        <h1>التركيز</h1>
      </header>

      {session && activeTasks.length > 0 && <>
        <SessionClock {...{ session, tasks: activeTasks, run, onTogglePause, onStop }} />
        <ActiveTasks tasks={activeTasks} {...{ onExtend, onFinish, run }} />
      </>}
      {(!session || options.length > 0) && <section className="focus-task-picker" aria-label="اختيار مهام التركيز">
        <div className="focus-picker-heading">
          <h2>مهام التركيز</h2>
          {selected.length > 0 && <small role="status">المحددة {num(selected.length)}</small>}
          <IconButton className="icon-button focus-start" title="ابدأ التركيز" disabled={!selected.length} onClick={start}>
            <Play size={23} fill="none" aria-hidden="true" />
          </IconButton>
        </div>
        {options.length > 0 ? <ul className="focus-choice-list">
          {options.map(task => <li key={task.id}>
            <label>
              <input type="checkbox" checked={selection.includes(task.id)} onChange={event => pick(task.id, event.target.checked)} />
              <bdi>{task.title}</bdi>
              {Number.isFinite(task.minutes) && <small>{mins(task.minutes)}</small>}
            </label>
          </li>)}
        </ul> : <p className="focus-empty">لا توجد مهام جاهزة للتركيز.</p>}
      </section>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="focus-options">
        <label className="focus-pomodoro">
          <Timer size={18} aria-hidden="true" />
          <span>بومودورو<small>٢٥ دقيقة تركيز · ٥ دقائق استراحة</small></span>
          <input type="checkbox" checked={session?.pomodoro ?? pomodoro}
            onChange={event => run(onPomodoroChange, event.target.checked)} />
        </label>
        <AppAccess access={appAccess} {...{ onAppAccessRequest, onAppFilterChange, onAllowedAppsChange, run }} />
      </div>
    </div>
  </dialog>;
}
