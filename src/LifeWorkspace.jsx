import { useEffect, useRef, useState } from 'react';
import { BookOpen, Dumbbell } from 'lucide-react';
import { ActionIcon, Empty } from './components.jsx';
import Routines from './Routines.jsx';
import { routineBlocks } from './routines.mjs';
import { planningProfile, prepareProfile } from './profile.mjs';
import { buildPlan, planDisplacements, reviewPeriodPlacement } from './schedule.mjs';
import { dateLabel, num } from './state.mjs';
import { sessionStatusLabels, weeklyTrainingProgress, workoutKinds } from './workout-week.mjs';

// The weekly model (2 full body + 1 run) is the program; each morning logs from its block in the calendar.
function TrainingWeek({ routines, today, weekStart }) {
  const week = weeklyTrainingProgress(routines, today, weekStart);
  return <section className="card stack life-training-week" aria-label="تمرين الأسبوع">
    <h3>تمرين الأسبوع · {num(week.done)} من {num(week.target)}</h3>
    <ul className="rows">{week.rows.map(row => <li key={row.session.id} className="line-button">
      <Dumbbell size={18} aria-hidden="true" /><span><strong>{row.session.title}</strong>
        <small>{sessionStatusLabels[row.status]}{row.log ? ` · ${dateLabel(row.log.day, true)}` : ''}</small></span>
    </li>)}</ul>
    <small className="muted">{workoutKinds.strength} مرتين و{workoutKinds.cardio} مرة كل أسبوع. سجّل التمرين من زر + في الأعلى.</small>
  </section>;
}

const actions = [['quran', 'الورد'], ['training', 'التمرين']];

export const quranTracks = [['reading', 'التلاوة'], ['memorizing', 'الحفظ'], ['review', 'المراجعة']];

// The Quran and training pages still keep their own add controls; the header + reaches them here so that adding
// happens only from the header. `request` = { id, kind: 'quran' | 'training', track? }.
function useHeaderRequest(container, request) {
  useEffect(() => {
    const element = container.current;
    if (!element || !request) return;
    const frame = requestAnimationFrame(() => {
      const title = request.kind === 'quran' && quranTracks.find(([id]) => id === request.track)?.[1];
      const target = request.kind === 'quran' ? element.querySelector(`button[aria-label="إعداد ${title}"]`) :
        element.querySelector('.life-header-slot button') ?? element.querySelector('.routine-title button');
      target?.click();
    });
    return () => cancelAnimationFrame(frame);
  }, [container, request]);
}

function comparableBlocks(state, mode, today) {
  if (state.routineScheduling?.[mode] !== true) return [];
  return routineBlocks({ [mode]: state.routines[mode] }, { today }).map(({ omitDays, ...fields }) => fields);
}

function checkScheduleChange(previous, next, mode, now, today) {
  const before = new Map(comparableBlocks(previous, mode, today).map(block => [block.id, JSON.stringify(block)]));
  const changed = comparableBlocks(next, mode, today).filter(block => before.get(block.id) !== JSON.stringify(block));
  if (!changed.length) return;
  const engine = planningProfile(prepareProfile(next, now), today);
  for (const block of changed) {
    if (block.start?.prayer && !next.settings.location) throw Error('اختر المدينة قبل حجز موعد مرتبط بالصلاة.');
    const firstDay = block.startsOn > today ? block.startsOn : today;
    const conflict = reviewPeriodPlacement(engine, block.id, firstDay, 31, { requireAnchors: true });
    if (conflict) throw Error(conflict.other ?
      `يتعارض موعد «${block.title}» مع «${conflict.other.title}» في ${dateLabel(conflict.date, true)}.` :
      'تعذّر تحديد موعد لهذا النشاط. راجع وقت البداية.');
  }
  if (previous.tasks.length) {
    const options = { now, from: today, days: 21, deadlineForecast: false };
    const baseline = buildPlan(planningProfile(previous, today), options);
    const candidate = buildPlan(engine, options);
    const [affected] = planDisplacements(previous.tasks, baseline, candidate, null, { protectFlexible: true });
    if (affected) throw Error(`هذا الموعد يضيّق وقت «${affected.task.title}». اختر وقتًا آخر.`);
  }
}

export function LifeWorkspace({ state, today, now, plan, initialTab = 'quran', update, quranSelection, hideNavigation, request }) {
  const [tab, setTab] = useState(initialTab);
  const container = useRef(null);
  const [slot, setSlot] = useState(null);
  useHeaderRequest(container, request);
  const [error, setError] = useState('');
  const active = state.routineScheduling?.[tab] === true;
  const canSchedule = tab === 'quran' ? state.routines.quran?.tracks?.some(track => track.cursor <= track.limit) :
    state.routines.training?.settings && state.routines.training.settings.mode !== 'rolling';

  function updateRoutines(change) {
    update(current => {
      const next = { ...current, routines: change(current.routines) };
      checkScheduleChange(current, next, tab, now, today);
      return next;
    });
  }

  function setScheduling(enabled) {
    setError('');
    try {
      update(current => {
        const next = { ...current, routineScheduling: { ...current.routineScheduling, [tab]: enabled } };
        if (enabled && !comparableBlocks(next, tab, today).length) throw Error('أضف موعدًا أولًا.');
        checkScheduleChange(current, next, tab, now, today);
        return next;
      });
    } catch (problem) { setError(problem.message || 'تعذّر حفظ اختيارك.'); }
  }

  return <div ref={container} className="stack life-workspace" data-tab={tab} dir="rtl">
    <span className="life-header-slot" hidden ref={setSlot} />
    {!hideNavigation && <div className="segments" role="group" aria-label="متابعة حياتي">
      {actions.map(([key, label]) => <button key={key} type="button" aria-pressed={key === tab}
        onClick={() => { setTab(key); setError(''); }}>{label}</button>)}
    </div>}
    <>
      {tab === 'quran' && <div className="life-empty life-empty-quran"><Empty icon={BookOpen} title="لا يوجد ورد بعد"
        detail="اسحب زر التركيز في الأعلى للأسفل ثم اضغط + لإعداد ورد التلاوة أو الحفظ أو المراجعة." /></div>}
      {tab === 'training' && <TrainingWeek routines={state.routines} today={today} weekStart={state.settings?.weekStart ?? 6} />}
      <Routines key={tab} mode={tab} state={state.routines} update={updateRoutines} {...{ today, plan, now }} embedded
        headerAddSlot={slot} quranSelection={tab === 'quran' ? quranSelection : undefined} />
      {(canSchedule || active) && <button type="button" className="button button-quiet" onClick={() => setScheduling(!active)}>
        <ActionIcon action="calendar" />{active ? 'أوقف مواعيد التقويم' : 'أضف المواعيد إلى التقويم'}
      </button>}
      {error && <p role="alert" className="notice">{error}</p>}
    </>
  </div>;
}
