import { hijriPresetFor, hijriPresets } from './hijri.mjs';
import { minutesPerPage } from './daily-quotas.mjs';
import { anyTimeDone } from './any-time.mjs';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarRange, Check, ChevronLeft, Clock3, List, ListPlus, ListTodo, Percent, Pencil, Repeat, Trash2, X, Zap } from 'lucide-react';
import { ActionIcon, DaysPicker, Field, IconButton, Sheet } from './components.jsx';
import { buildPlan, canSetTaskDependency, clockLabel, hasPeriodReservation, reservedPeriods, reviewTaskChange, shiftDate, taskInheritedWindow, taskPriority, weekday } from './schedule.mjs';
import { dateLabel, id, mins, names, num } from './state.mjs';
import { validRoutineDate } from './routines.mjs';
import { applyOccurrenceProgress, confirmProgress, setProgress } from './task-occurrences.mjs';
import { backlogGroups, estimateTaskMinutes, orderedTaskGoals, taskProgressTotals } from './task-backlog.mjs';
import { goalWorkPlace, parseTags, placeGoalForSave, removeDomain, removeProject, saveDomain, saveProject, taskTags, taskWorkPlace, workStructure, workTree } from './goals-work.mjs';
import { importanceValues, legacyTaskImportance, taskImportance, validImportance } from './task-priority.mjs';
import { agendaModes } from './agenda-scope.mjs';
import { canOrderTasksTogether } from './agenda-move.mjs';
import { categoriesForTask, linksForTask, milestoneDateBounds } from './task-links.mjs';
import { validateTaskHabit } from './task-habits.mjs';
import { lifeAreas, validLifeArea } from './life-areas.mjs';
import { goalDetails, goalPhases, goalTypes, isDomainGoalType, milestoneDetails, milestonePlanDateProblem } from './goal-structure.mjs';
import { CalendarSlotNote } from './WeekCalendar.jsx';
import { TaskPicker } from './TaskPicker.jsx';
import { TaskBatchMove } from './TaskBatchMove.jsx';
import { inlineTaskCategory } from './inline-task.mjs';
import { urgentSlotHelp } from './urgent-slot-help.mjs';
import { wholePeriodAlternatives, wholePeriodPicker } from './whole-period-help.mjs';
import './task-list.css';
import './tasky-task-form.css';

export const reasons = { capacity: 'الوقت المتاح لا يكفي', approval: 'تحتاج فترة بديلة', horizon: 'خارج نطاق الجدولة الحالي',
  category: 'اختر تصنيفًا أو اربطها بفترة', dependency: 'بانتظار المهمة السابقة', cycle: 'راجع ترتيب المهام المرتبطة', deadline: 'لا يوجد وقت مناسب قبل الموعد',
  'calendar-slot': 'الوقت المحدد غير متاح لهذه المهمة', 'urgent-slot': 'الوقت العاجل المحدد غير متاح', 'repeat-capacity': 'بعض أيام التكرار تحتاج وقتًا',
  'priority-day': 'يحتاج اختيار يوم الحجز مجددًا' };
const isUrgentPriority = priority => Number(priority) === 1 || Number(priority) === 3;
const priorityScale = [...importanceValues].sort((a, b) => a - b);
const taskPriorityLabel = task => taskPriority(task) === 0 ? 'الآن' : `أولوية ${num(taskImportance(task))}`;
const taskLifeAreaOptions = [{ value: '', label: 'بدون تحديد' }, ...lifeAreas.map(([value, label]) => ({ value, label }))];
const planningTaskLifeAreaOptions = taskLifeAreaOptions.filter(({ value }) => value !== 'money');
const goalPhaseOptions = Object.entries(goalPhases).map(([value, label]) => ({ value, label }));
function minuteForInput(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}
const timeRange = (start, end) => `${clockLabel(start)}–${clockLabel(end)}`;
const reservationModes = [['time', 'وقت محدد'], ['period', 'فترات كاملة'], ['day', 'يوم كامل']];
const allDayBookingLabel = 'حجز يوم كامل';
const reservationPeriodKey = ({ blockId, start, end, partial }) => JSON.stringify([String(blockId), start, end, Boolean(partial)]);
const disjointPeriodChoice = ({ period }, selected) => selected.every(({ period: other }) =>
  period.end <= other.start || period.start >= other.end);
const earliestDate = (...dates) => dates.filter(Boolean).sort()[0];
const latestDate = (...dates) => dates.filter(Boolean).sort().at(-1);
const upsert = (entries, value) => entries.some(entry => entry.id === value.id) ? entries.map(entry => entry.id === value.id ? value : entry) : [...entries, value];
const orderedAfterStep = (entries, index, step) => {
  const ids = entries.map(entry => entry.id);
  [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
  return ids;
};
const isDone = task => task.completed || !task.anyTime && (task.doneMinutes || 0) >= task.minutes;
const pickerOptions = items => items.map(({ id, title }) => ({ value: id, label: title }));

const arabicDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Date control that always reads in Arabic (no mm/dd/yyyy) and aligns right; the native picker still does the choosing.
export function DateInput({ value, onChange, min, max, required, disabled, id: controlId, placeholder = 'بدون تاريخ', ...aria }) {
  const input = useRef(null);
  const valid = validRoutineDate(value);
  function openPicker() {
    const element = input.current;
    if (!element || disabled) return;
    try { element.showPicker(); } catch { element.focus(); }
  }
  return <span className="arabic-date" data-empty={!valid || undefined}>
    <button type="button" id={controlId} className="arabic-date-value" disabled={disabled} onClick={openPicker} {...aria}>
      <CalendarRange size={16} aria-hidden="true" /><span>{valid ? arabicDate.format(new Date(`${value}T12:00:00Z`)) : placeholder}</span>
    </button>
    {valid && !required && !disabled && <button type="button" className="arabic-date-clear" aria-label="امسح التاريخ"
      onClick={() => onChange({ target: { value: '' } })}><X size={14} aria-hidden="true" /></button>}
    <input ref={input} type="date" tabIndex={-1} aria-hidden="true" className="arabic-date-native" value={value ?? ''}
      min={min} max={max} disabled={disabled} onChange={onChange} />
  </span>;
}

export { confirmProgress, setProgress } from './task-occurrences.mjs';

export function TaskRow({ task, placement, projection, category, open, toggle, showDate, completion, occurrenceDay, priorityLabel, taskActions, predecessorTitle,
  agendaDrag, openActions, timeline = false, list = false, rowScope = '', orderScope }) {
  const part = placement || projection?.bookings[0];
  occurrenceDay ??= completion?.occurrenceDay ?? part?.occurrenceDay;
  const occurrence = occurrenceDay ? task.occurrenceProgress?.[occurrenceDay] : undefined;
  const done = task.anyTime ? (occurrenceDay ? anyTimeDone(task, occurrenceDay) : Boolean(task.completed)) : occurrenceDay ? Boolean(occurrence?.completedDay) || (occurrence?.doneMinutes ?? 0) >= (occurrence?.estimateMinutes ?? task.minutes) : isDone(task);
  const canToggle = Boolean(task.habit) || !task.repeat || Boolean(occurrenceDay);
  const minutes = placement?.minutes ?? projection?.remaining ?? task.minutes;
  const priority = taskPriority(task);
  const allDay = task.urgentSlot?.allDay;
  const reason = reasons[projection?.reason];
  const detail = [!list && (priorityLabel ?? (priority === 0 && 'الآن')), part?.allDay && allDayBookingLabel,
    part?.wholePeriod && (part.partialPeriod ? 'وقت محجوز من الفترة' : 'حجز فترة كاملة'),
    part?.urgent && !part.overflowPrefix && !part.allDay && !part.wholePeriod && 'حجز عاجل',
    !part && !done && reason, task.anyTime ? 'خلال اليوم' : task.repeat ? 'متكررة' : undefined,
    done ? 'مكتملة' : (!allDay || part) && Number.isFinite(minutes) && mins(minutes)].filter(Boolean).join(' · ');
  const visibleDay = completion?.day ?? (showDate && (part?.day ?? occurrenceDay));
  const date = visibleDay ? dateLabel(visibleDay, true) : null;
  const time = !completion && part ? timeRange(part.start, part.end) : null;
  const scheduled = Boolean(time && placement && !list);
  const detailsId = useId();
  const timeId = `${detailsId}-time`;
  const payload = { taskId: task.id, title: task.title, occurrenceDay, booking: placement, orderScope };
  const hasActions = Boolean(openActions);
  const tags = taskTags(task);
  // No «…» menu: a long press (or right click) on the row opens the task's actions directly.
  const longPress = hasActions ? { onContextMenu: event => { event.preventDefault(); openActions(payload); } } : {};
  const rowProps = !done && agendaDrag?.rowProps(`${rowScope}:${task.id}:${occurrenceDay ?? ''}:${placement?.day ?? ''}:${placement?.start ?? ''}`,
    payload, { source: !task.habit });
  return <div className={`task-row${list ? ' task-list-row' : ''}${done ? ' is-done' : ''}`} data-habit={task.habit ? '' : undefined}
    data-timed={scheduled || undefined} data-timeline-task={timeline || undefined} data-agenda-actions={hasActions && timeline && placement ? true : undefined} {...longPress} {...rowProps}>
    {hasActions && timeline && placement && <button type="button" className="agenda-task-menu" aria-label={`إجراءات ${task.title}`} aria-haspopup="dialog"
      onClick={() => openActions(payload)}><bdi className="agenda-timeline-time" id={timeId} dir="ltr">{clockLabel(placement.start)}</bdi></button>}
    {timeline && <span className="agenda-dot agenda-timeline-dot" aria-hidden="true" />}
    <button type="button" className="task-check" disabled={!canToggle} aria-label={task.habit ? `سجّل ${task.title}` : done ? `أعد فتح ${task.title}` : `أكمل ${task.title}`}
      aria-haspopup={task.habit ? 'dialog' : undefined} aria-pressed={task.habit ? undefined : done} onClick={() => toggle(task, occurrenceDay)}>
      {task.habit ? <Repeat size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
    </button>
    <button type="button" className="task-copy" aria-label={`تعديل ${task.title}`}
      aria-describedby={scheduled && (!timeline || hasActions) ? `${timeId} ${detailsId}` : detailsId} aria-haspopup="dialog"
      onClick={() => open(task, occurrenceDay)}>
      {scheduled && !timeline && <bdi id={timeId} className="task-rail-time" dir="ltr">{clockLabel(part.start)}–<wbr />{clockLabel(part.end)}</bdi>}
      <span className="task-copy-text"><strong dir="auto">{task.title}</strong>
        <small id={detailsId} className="task-meta">
          {date && <span>{date}</span>}{time && !scheduled && <bdi dir="ltr">{time}</bdi>}
          {category && <bdi>{category.title}</bdi>}
          {detail && <span>{detail}</span>}
          {list && priorityLabel && <b className="task-priority-label" data-priority={priority === 0 ? 0 : undefined}>{priorityLabel}</b>}
          {tags.length > 0 && <span className="task-tags">{tags.map(tag => <bdi key={tag}>#{tag}</bdi>)}</span>}
          {predecessorTitle && <span className="task-predecessor">بعد <bdi>{predecessorTitle}</bdi></span>}
        </small>
      </span>
    </button>
    {(!hasActions || list || !(timeline && placement)) && taskActions}
  </div>;
}

function TaskEntries({ entries, plan, categories, open, toggle, renderTaskActions, showPriority, showDate = true, taskTitles,
  agendaDrag, openActions, rowScope, orderScope }) {
  return <div className="task-group-entries">
    {entries.map(({ task, completion, placement, occurrenceDay, projection }) =>
      <TaskRow task={task} placement={placement} completion={completion} occurrenceDay={occurrenceDay} list
        key={`${task.id}:${occurrenceDay ?? ''}`} agendaDrag={agendaDrag} openActions={openActions} rowScope={rowScope} orderScope={orderScope}
        category={categories.find(item => String(item.id) === String(task.categoryId))}
        predecessorTitle={task.dependsOn ? taskTitles?.get(String(task.dependsOn)) : undefined}
        projection={projection ?? plan.tasks[task.id]} open={open} toggle={toggle} showDate={showDate}
        taskActions={!completion && renderTaskActions?.(task, placement, occurrenceDay)}
        priorityLabel={showPriority ? taskPriorityLabel(task) : undefined} />)}
  </div>;
}

function TaskCompletion({ status }) {
  const { completed = 0, total = 0, recurring = 0 } = status ?? {};
  return <span className="task-completion">
    {total > 0 && <span><strong>{num(completed)} من {num(total)}</strong> مكتملة</span>}
    {recurring > 0 && <span>{num(recurring)} متكررة</span>}
  </span>;
}

export function AgendaToolbar({ mode, setMode }) {
  const calendar = mode === 'period';
  return <header className="agenda-toolbar agenda-workspace-control">
    <div className="agenda-workspace-switch" role="group" aria-label="مساحة العمل">
      <button type="button" aria-pressed={calendar} onClick={() => setMode('period')}><CalendarRange size={16} aria-hidden="true" />التقويم</button>
      <button type="button" aria-pressed={!calendar} onClick={() => calendar && setMode('goals')}><ListTodo size={16} aria-hidden="true" />المهام</button>
    </div>
    {!calendar && <div className="agenda-grouping" role="group" aria-label="ترتيب المهام">
      {agendaModes.filter(([key]) => key !== 'period').map(([key, label]) =>
        <button type="button" key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
    </div>}
  </header>;
}

export function AgendaScopeSwitch({ view, changeView, mode }) {
  return <div className="agenda-scope-switch" role="group" aria-label="نطاق الجدول">
    {(mode === 'period' ? [['day', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر']] : [['day', 'اليوم'], ['week', 'الأسبوع'], ['all', 'الكل']]).map(([value, label]) =>
      <button type="button" key={value} aria-pressed={value === view} onClick={() => changeView(value)}>{label}</button>)}
  </div>;
}

const goalTypeShort = { practical: 'عملي', learning: 'تعلّمي', distribution: 'انتشاري' };

function WorkNode({ nodeKey, level, title, badge, meta, expanded, setExpanded, onOpen, destination, actions, children }) {
  const isOpen = expanded.has(nodeKey);
  return <details className="work-node" data-level={level} open={isOpen} onToggle={event => {
    const next = event.currentTarget.open;
    if (next !== isOpen) setExpanded(nodeKey, next);
    if (next && !isOpen) onOpen?.();
  }}>
    <summary {...destination}>
      <ChevronLeft className="work-node-chevron" size={16} aria-hidden="true" />
      <span className="work-node-text">
        <span className="work-node-title"><bdi dir="auto">{title}</bdi>{badge && <small className="work-node-badge">{badge}</small>}</span>
        {meta && <small className="work-node-meta">{meta}</small>}
      </span>
      {actions && isOpen && <span className="work-node-actions" onClickCapture={event => event.preventDefault()}>{actions}</span>}
    </summary>
    <div className="work-node-body">
      {children}
    </div>
  </details>;
}

function NodeActions({ label, edit, remove }) {
  return <>
    {edit && <IconButton title={`تعديل ${label}`} onClick={edit}><Pencil size={16} aria-hidden="true" /></IconButton>}
    {remove && <IconButton title={`حذف ${label}`} onClick={remove}><Trash2 size={16} aria-hidden="true" /></IconButton>}
  </>;
}

export function WorkRecordForm({ kind, original, domains = [], domainId = '', close, save }) {
  const project = kind === 'project';
  const [title, setTitle] = useState(original?.title ?? '');
  const [parent, setParent] = useState(String(original?.domainId ?? domainId ?? ''));
  const [error, setError] = useState('');
  const label = project ? 'الفئة' : 'النوع';
  return <Sheet title={original ? `تعديل ${label}` : project ? 'فئة جديدة' : 'نوع جديد'} close={close} className="goal-sheet" onSubmit={event => {
    event.preventDefault();
    setError(save({ id: original?.id, title, ...(project && { domainId: parent }) }) || '');
  }} footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />حفظ</button>}>
    <div className="stack goal-form">
      <Field label={project ? 'اسم الفئة' : 'اسم النوع'}><input required autoFocus dir="auto" maxLength={100} value={title}
        placeholder={project ? 'مثل: Skilltree أو رواية المؤامرة' : 'مثل: هندسة البرمجيات أو الأدب'}
        onChange={event => { setTitle(event.target.value); setError(''); }} /></Field>
      {project && <TaskPicker label="النوع" value={parent} placeholder="بدون نوع" onChange={value => { setParent(value); setError(''); }}
        options={[{ value: '', label: 'بدون نوع' }, ...pickerOptions(domains)]} />}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}

export function TaskScreen({ state, plan, today, view, mode, scope, open, toggle, createdBranch, createdCategoryId, openGoal,
  addMilestone, editMilestone, removeGoal, removeMilestone, moveSelectedTasks, editCategory, renderTaskActions,
  agendaDrag, onCreationContext, saveWork, createRequest, onCreateHandled, addTask }) {
  const [batchMove, setBatchMove] = useState(null);
  const [categorySelection, setCategorySelection] = useState(null);
  const [expanded, setExpandedSet] = useState(() => new Set());
  const [focus, setFocus] = useState({});
  const [workSheet, setWorkSheet] = useState(null);
  const [notice, setNotice] = useState('');
  const filterRail = useRef(null);
  const { scheduled, completed } = scope;
  const relevant = [...new Map([...scheduled, ...completed].map(({ task }) => [task.id, task])).values()];
  const progress = taskProgressTotals(relevant, state.goals, today);
  const structure = useMemo(() => workStructure(state), [state]);
  const displayedGoals = useMemo(() => orderedTaskGoals(structure.goals, state.settings.taskGoalOrder), [structure, state.settings.taskGoalOrder]);
  const tree = useMemo(() => workTree(structure, displayedGoals), [structure, displayedGoals]);
  const taskTitles = useMemo(() => new Map(state.tasks.map(task => [String(task.id), task.title])), [state.tasks]);
  const groups = backlogGroups(scheduled, state, plan, mode);
  const groupsById = new Map(groups.map(group => [group.id, group]));
  const rowProps = { plan, categories: mode === 'category' ? [] : state.categories, open, toggle, renderTaskActions, agendaDrag,
    showDate: view !== 'day', showPriority: mode !== 'priority', taskTitles };
  const withinList = (rows, rowScope, orderScope) => <TaskEntries entries={rows} {...rowProps} rowScope={rowScope} orderScope={orderScope} />;
  const destination = (goalId, milestoneId, title) => agendaDrag?.destinationProps(`destination:${goalId}:${milestoneId ?? ''}`,
    { goalId, milestoneId, title });
  const batchRows = useMemo(() => {
    const rows = new Map();
    for (const row of [...scheduled, ...(view === 'all' ? [] : scope.withoutTime ?? [])]) {
      const { task } = row;
      const id = String(task.id);
      if (task.habit || isDone(task) || String(state.activeFocus?.taskId) === id || rows.has(id)) continue;
      rows.set(id, row);
    }
    return [...rows.values()];
  }, [scheduled, scope.withoutTime, state.activeFocus?.taskId, view]);
  const batchAvailable = Boolean(moveSelectedTasks && state.goals.length && batchRows.length > 1);

  const setExpanded = useCallback((key, isOpen) => setExpandedSet(current => {
    if (current.has(key) === isOpen) return current;
    const next = new Set(current);
    if (isOpen) next.add(key); else next.delete(key);
    return next;
  }), []);
  // A newly created goal or milestone opens its branch so the user sees where it went.
  const [shownBranch, setShownBranch] = useState(null);
  if (createdBranch && createdBranch !== shownBranch) {
    setShownBranch(createdBranch);
    const goal = structure.goals.find(item => String(item.id) === String(createdBranch.goalId));
    if (goal) {
      const { domain, project } = goalWorkPlace(structure, goal);
      setExpandedSet(current => new Set([...current, domain && `domain:${domain.id}`, project && `project:${project.id}`, `goal:${goal.id}`,
        createdBranch.milestoneId && `stage:${goal.id}:${createdBranch.milestoneId}`].filter(Boolean)));
      setFocus({ domainId: domain?.id, projectId: project?.id, goalId: String(goal.id), milestoneId: createdBranch.milestoneId });
    }
  }

  const selectedCategoryId = categorySelection?.createdCategoryId === createdCategoryId ? categorySelection?.id : createdCategoryId;
  const chooseCategory = id => setCategorySelection({ id, createdCategoryId });
  const category = selectedCategoryId === '' ? null : state.categories.find(item => item.id === selectedCategoryId) ??
    state.categories.find(item => groupsById.has(`category:${item.id}`)) ?? state.categories[0];
  const categoryScope = category ? `category:${category.id}` : 'unclassified';
  const categoryRows = groupsById.get(categoryScope)?.sections[0].entries ?? [];
  useEffect(() => {
    filterRail.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [mode, category?.id]);

  const focusGoal = mode === 'goals' && structure.goals.some(item => String(item.id) === String(focus.goalId)) ? String(focus.goalId) : undefined;
  const focusStage = focusGoal && structure.goals.find(item => String(item.id) === focusGoal)?.milestones?.some(item => String(item.id) === String(focus.milestoneId))
    ? String(focus.milestoneId) : undefined;
  const focusProject = mode === 'goals' && structure.projects.some(item => item.id === focus.projectId) ? focus.projectId : undefined;
  const focusDomain = mode === 'goals' && structure.domains.some(item => item.id === focus.domainId) ? focus.domainId : undefined;
  const taskContext = mode === 'goals' ? { goalId: focusGoal, milestoneId: focusStage } : mode === 'category' ? { categoryId: category?.id } : {};
  const categoryDefault = mode === 'category' && !category ? '' : inlineTaskCategory(state, taskContext);
  const goalDefaults = focusProject ? { goalType: 'practical', projectId: focusProject } : focusDomain ? { domainId: focusDomain } : {};
  const creation = {
    task: { ...taskContext, categoryId: categoryDefault }, goal: goalDefaults, milestoneGoalId: focusGoal,
    domainId: focusDomain, projectId: focusProject,
    kinds: ['task', 'errand', 'goal', ...(focusGoal ? ['milestone'] : []), 'project', 'domain'],
  };
  const creationKey = JSON.stringify(creation);
  useEffect(() => { onCreationContext?.(JSON.parse(creationKey)); }, [onCreationContext, creationKey]);

  function runWork(change) {
    const result = change(state);
    if (result.error) { setNotice(result.error); return result.error; }
    setNotice('');
    saveWork?.(current => {
      const next = change(current);
      return next.error ? current : next.state;
    });
    return '';
  }
  const create = {
    domain: () => setWorkSheet({ kind: 'domain' }),
    project: () => setWorkSheet({ kind: 'project', domainId: focusDomain ?? '' }),
    goal: () => openGoal(goalDefaults),
    milestone: () => addMilestone(focusGoal ?? state.goals[0]?.id),
    task: () => addTask?.({ ...taskContext, categoryId: categoryDefault }),
    errand: () => addTask?.({}),
  };
  useEffect(() => {
    if (!createRequest?.kind) return;
    onCreateHandled?.();
    create[createRequest.kind]?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest]);

  const goalMeta = goal => {
    const status = progress.goals[goal.id];
    return [goal.goalType && goalTypeShort[goal.goalType], validRoutineDate(goal.due) && dateLabel(goal.due, true),
      status?.total > 0 && `${num(status.completed)} من ${num(status.total)}`].filter(Boolean).join(' | ');
  };
  const notify = problem => { if (problem) setNotice(problem); };
  const renderGoal = (goal, context) => {
    const goalKey = `goal:${goal.id}`;
    const sections = groupsById.get(goalKey)?.sections ?? [];
    const direct = sections.find(section => section.id === 'direct');
    const milestones = goal.milestones ?? [];
    return <WorkNode key={goalKey} nodeKey={goalKey} level="goal" title={goal.title} meta={goalMeta(goal)}
      badge={goal.goalPhase && goal.goalPhase !== 'active' ? goalPhases[goal.goalPhase] : undefined}
      expanded={expanded} setExpanded={setExpanded} destination={destination(goal.id, undefined, goal.title)}
      onOpen={() => setFocus({ ...context, goalId: String(goal.id) })}
      actions={<NodeActions label={goal.title} edit={() => openGoal(goal)} remove={() => notify(removeGoal(goal))} />}>
      {milestones.map(stage => {
        const stageKey = `stage:${goal.id}:${stage.id}`;
        const rows = sections.find(section => section.id === `stage:${stage.id}`)?.entries ?? [];
        const stageStatus = progress.goals[goal.id]?.stages[stage.id];
        return <WorkNode key={stageKey} nodeKey={stageKey} level="stage" title={stage.title}
          meta={[validRoutineDate(stage.due) && dateLabel(stage.due, true), stageStatus?.total > 0 && `${num(stageStatus.completed)} من ${num(stageStatus.total)}`].filter(Boolean).join(' | ')}
          expanded={expanded} setExpanded={setExpanded} destination={destination(goal.id, stage.id, stage.title)}
          onOpen={() => setFocus({ ...context, goalId: String(goal.id), milestoneId: String(stage.id) })}
          actions={<NodeActions label={stage.title} edit={() => editMilestone(goal.id, stage.id)} remove={() => notify(removeMilestone(goal.id, stage.id))} />}>
          {rows.length ? withinList(rows, `${goalKey}:stage:${stage.id}`, { kind: 'goal', id: goal.id }) :
            <p className="work-node-empty muted">لا توجد مهام في هذه المرحلة</p>}
        </WorkNode>;
      })}
      {direct?.entries.length > 0 && withinList(direct.entries, `${goalKey}:direct`, { kind: 'goal', id: goal.id })}
      {!milestones.length && !direct?.entries.length && <p className="work-node-empty muted">أضف مرحلة من زر + في الأعلى</p>}
    </WorkNode>;
  };
  const renderProject = (project, domainId) => <WorkNode key={project.id} nodeKey={`project:${project.id}`} level="project" title={project.title}
    meta={project.goals.length ? `${num(project.goals.length)} ${project.goals.length > 2 && project.goals.length < 11 ? 'أهداف' : 'هدف'}` : undefined}
    expanded={expanded} setExpanded={setExpanded} onOpen={() => setFocus({ domainId, projectId: project.id })}
    actions={<NodeActions label={project.title} edit={() => setWorkSheet({ kind: 'project', original: project })}
      remove={() => runWork(current => removeProject(current, project.id))} />}>
    {project.goals.map(goal => renderGoal(goal, { domainId, projectId: project.id }))}
    {!project.goals.length && <p className="work-node-empty muted">لا توجد أهداف عملية بعد</p>}
  </WorkNode>;
  const errands = groupsById.get('unlinked')?.sections[0].entries ?? [];
  const treeEmpty = !tree.domains.length && !tree.looseProjects.length && !tree.looseGoals.length && !errands.length;

  return <div className="calendar-backlog agenda-list" role="region" aria-label="المهام في الجدول">
    {mode === 'category' && state.categories.length > 0 && <div className="task-board-switch">
      <div className="task-board-rail" role="group" aria-label="الفئات" ref={filterRail}>
        {state.categories.map(item => <button type="button" className="task-board-chip" key={item.id} aria-pressed={category?.id === item.id}
          onClick={() => chooseCategory(item.id)}><bdi>{item.title}</bdi></button>)}
        <button type="button" className="task-board-chip" aria-pressed={!category} onClick={() => chooseCategory('')}>بدون تصنيف</button>
      </div>
      {category && <IconButton title={`تعديل تصنيف ${category.title}`} className="icon-button task-tree-menu"
        onClick={() => editCategory(category)}><Pencil size={16} aria-hidden="true" /></IconButton>}
    </div>}
    {notice && <p className="notice work-notice" role="alert">{notice}</p>}
    <section className="task-list-board" aria-label={mode === 'goals' ? 'المهام حسب الهدف' : 'قائمة المهام'}>
      {mode === 'goals' && <div className="work-tree" aria-label="الأنواع والفئات والأهداف">
        {tree.domains.map(domain => <WorkNode key={domain.id} nodeKey={`domain:${domain.id}`} level="domain" title={domain.title}
          meta={[domain.projects.length && `${num(domain.projects.length)} فئة`, domain.goals.length && `${num(domain.goals.length)} هدف للنوع`].filter(Boolean).join(' | ')}
          expanded={expanded} setExpanded={setExpanded} onOpen={() => setFocus({ domainId: domain.id })}
          actions={<NodeActions label={domain.title} edit={() => setWorkSheet({ kind: 'domain', original: domain })}
            remove={() => runWork(current => removeDomain(current, domain.id))} />}>
          {domain.goals.length > 0 && <div className="work-group"><h3>أهداف النوع</h3>{domain.goals.map(goal => renderGoal(goal, { domainId: domain.id }))}</div>}
          {domain.projects.length > 0 && <div className="work-group"><h3>الفئات</h3>{domain.projects.map(project => renderProject(project, domain.id))}</div>}
          {!domain.goals.length && !domain.projects.length && <p className="work-node-empty muted">أضف فئة أو هدفًا انتشاريًا أو تعلّميًا من زر +</p>}
        </WorkNode>)}
        {tree.looseProjects.map(project => renderProject(project, undefined))}
        {tree.looseGoals.length > 0 && <WorkNode nodeKey="loose-goals" level="domain" title="أهداف بلا نوع" meta={num(tree.looseGoals.length)}
          expanded={expanded} setExpanded={setExpanded} onOpen={() => setFocus({})}>
          {tree.looseGoals.map(goal => renderGoal(goal, {}))}
        </WorkNode>}
        <WorkNode nodeKey="errands" level="errands" title="مهام الحلقات" meta={errands.length ? num(errands.length) : undefined}
          expanded={expanded} setExpanded={setExpanded} onOpen={() => setFocus({})} destination={destination('', undefined, 'مهام الحلقات')}>
          {errands.length ? withinList(errands, 'unlinked', { kind: 'unlinked' }) :
            <p className="work-node-empty muted">{view === 'all' ? 'لا توجد مهام عامة' : 'لا توجد مهام عامة في هذا النطاق'}</p>}
        </WorkNode>
        {treeEmpty && <p className="task-board-empty muted">ابدأ من زر + في الأعلى: نوعك الوظيفي (مثل هندسة البرمجيات أو الأدب)، ثم فئاته، ثم الأهداف ومراحلها.</p>}
      </div>}
      {mode === 'category' && withinList(categoryRows, categoryScope, category && { kind: 'category', id: category.id })}
      {mode === 'priority' && groups.map(({ id, title, sections }) => <section key={id} className="task-board-section">
        <h3>{title}</h3>
        {withinList(sections[0].entries, id)}
      </section>)}
      {mode !== 'goals' && !(mode === 'category' ? categoryRows.length : groups.length) &&
        <p className="task-board-empty muted">{view === 'all' ? 'لا توجد مهام هنا' : 'لا توجد مهام مجدولة لهذا النطاق'}</p>}
    </section>
    {batchAvailable && <button type="button" className="button button-quiet task-batch-trigger"
      aria-haspopup="dialog" onClick={() => setBatchMove({})}><List size={17} aria-hidden="true" />حدد مهامًا</button>}
    {batchMove && <TaskBatchMove rows={batchRows} goals={state.goals} initialTarget={batchMove.target}
      apply={moveSelectedTasks} close={() => setBatchMove(null)} />}
    {workSheet && <WorkRecordForm key={workSheet.original?.id ?? workSheet.kind} kind={workSheet.kind} original={workSheet.original}
      domains={structure.domains} domainId={workSheet.domainId} close={() => setWorkSheet(null)} save={input => {
        if (!saveWork) return 'تعذّر الحفظ: لم يُربط الحفظ بعد.';
        const recordId = input.id ?? id();
        const change = current => workSheet.kind === 'project' ? saveProject(current, input, () => recordId) : saveDomain(current, input, () => recordId);
        const problem = runWork(change);
        if (problem) return problem;
        setWorkSheet(null);
        setFocus(workSheet.kind === 'project' ? { domainId: input.domainId || undefined, projectId: recordId } : { domainId: recordId });
        setExpandedSet(current => new Set([...current, workSheet.kind === 'project' ? `project:${recordId}` : `domain:${recordId}`,
          ...(input.domainId ? [`domain:${input.domainId}`] : [])]));
      }} />}
  </div>;
}

export function AgendaBacklog({ scope, state, plan, view, open, toggle, renderTaskActions, openActions, agendaDrag }) {
  const props = { plan, categories: state.categories, open, toggle, renderTaskActions, openActions, agendaDrag, showPriority: true };
  const untimed = view !== 'all' && scope.withoutTime.length > 0;
  if (!untimed && !scope.completed.length) return null;
  return <div className="agenda-tail">
    {untimed && <section aria-label="مهام بدون وقت" className="task-priority-group">
      <h3>بدون وقت</h3><TaskEntries entries={scope.withoutTime} {...props} rowScope="unbooked" />
    </section>}
    {scope.completed.length > 0 && <details className="agenda-fold"><summary>المهام المنجزة <bdi>{num(scope.completed.length)}</bdi></summary>
      <TaskEntries entries={scope.completed.map(completion => ({ ...completion, completion }))} {...props} rowScope="completed" />
    </details>}
  </div>;
}

export { SimpleHabitForm } from './SimpleHabitForm.jsx';

function TaskProgressControls({ actual, estimate, extended, byPercent, extra, changeActual, changeExtra, togglePercent, fixedDuration = false }) {
  return <fieldset className="task-progress-editor">
    <legend>التقدّم</legend>
    <div className="task-progress-fields" data-fixed-duration={fixedDuration || undefined}>
      <Field label="الدقائق المنجزة"><input type="number" inputMode="numeric" min="0" max={fixedDuration ? estimate : 1440} value={actual} onChange={event => changeActual(event.target.value)} /></Field>
      {!fixedDuration && <>
      <Field label={byPercent ? 'المنجز ٪' : 'دقائق إضافية'}><input type="number" inputMode="numeric" min={byPercent ? 1 : 0} max={byPercent ? 99 : Math.max(0, 1440 - estimate)}
        value={extra} onChange={event => changeExtra(event.target.value)} /></Field>
      <IconButton title={byPercent ? 'أدخل وقتًا إضافيًا بالدقائق' : 'قدّر الوقت من النسبة المنجزة'} aria-pressed={byPercent} onClick={togglePercent}><Percent size={16} aria-hidden="true" /></IconButton>
      </>}
    </div>
    {extended > estimate && <small className="task-progress-estimate" role="status">
      <span>التقدير الجديد <bdi>{mins(extended)}</bdi></span>
      <span>بقي <bdi>{mins(Math.max(0, extended - Number(actual)))}</bdi></span>
    </small>}
  </fieldset>;
}

const milestoneKey = ({ goalId, milestoneId }) => JSON.stringify([goalId, milestoneId]);
const taskPickerSummary = (values, options) => values.length ?
  [options.find(option => String(option.value) === values[0])?.label, values.length > 1 ? `+${num(values.length - 1)}` : ''].filter(Boolean).join(' ') : undefined;

function taskLinksPatch(links) {
  const [first, ...goalLinks] = links;
  return { goalId: first?.goalId ?? '', milestoneId: first?.milestoneId ?? '', goalLinks };
}

export function TaskForm({ original, defaults, occurrenceDay, state, engineState, now, today, bookingDay = today, close, save, saveBatch, remove, editPlan }) {
  const [value, setValue] = useState(() => {
    if (original) return { ...original, doneMinutes: original.doneMinutes ?? (original.completed ? original.minutes : 0) };
    const urgentSlot = defaults?.urgentSlot;
    const calendarSlot = urgentSlot ? undefined : defaults?.calendarSlot;
    const slotCategories = new Set((calendarSlot?.categoryIds ?? []).map(String));
    const available = state.categories.filter(category => !slotCategories.size || slotCategories.has(String(category.id)));
    const known = categoryId => available.some(category => String(category.id) === String(categoryId));
    const inContext = defaults?.goalId && state.tasks.findLast(task => known(task.categoryId) && linksForTask(task).some(link =>
      link.goalId === String(defaults.goalId) && (!defaults.milestoneId || link.milestoneId === String(defaults.milestoneId))));
    const recent = state.tasks.findLast(task => known(task.categoryId));
    const categoryId = known(defaults?.categoryId) ? defaults.categoryId : inContext?.categoryId ??
      recent?.categoryId ?? (available.length === 1 ? available[0].id : '');
    const pinSlot = defaults?.pinCalendarSlot || !state.settings.flexibleTime;
    const suggestedMinutes = defaults?.minutes ?? estimateTaskMinutes(state.tasks, { goalId: defaults?.goalId, milestoneId: defaults?.milestoneId, categoryId });
    const chosenPriority = Number(defaults?.priority);
    const defaultPriority = [1, 2, 3, 4].includes(chosenPriority) ? chosenPriority : 4;
    const priority = urgentSlot && !isUrgentPriority(defaultPriority) ? 3 : defaultPriority;
    const importance = validImportance(defaults?.importance) ? defaults.importance : [1, 2, 3].includes(chosenPriority) ? legacyTaskImportance(defaultPriority) : 3;
    return { id: id(), title: '', categoryId, minutes: calendarSlot ? Math.min(suggestedMinutes, calendarSlot.end - calendarSlot.start) : suggestedMinutes,
      doneMinutes: 0, earliest: '', due: '', priority, importance, ...(urgentSlot ? { urgentSlot } : pinSlot ? { calendarSlot } : { preferredSlot: calendarSlot }),
      ...(!urgentSlot && defaults?.repeat && { repeat: defaults.repeat }),
      ...(defaults?.lifeArea !== 'money' && validLifeArea(defaults?.lifeArea) && { lifeArea: defaults.lifeArea }),
      dependsOn: '', goalId: defaults?.goalId ?? '', milestoneId: defaults?.milestoneId ?? '' };
  });
  const [batch, setBatch] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [doneDraft, setDoneDraft] = useState(undefined);
  const [extension, setExtension] = useState('');
  const [byPercent, setByPercent] = useState(false);
  const [timedReservationStart, setTimedReservationStart] = useState(null);
  const [previousPeriodSelection, setPreviousPeriodSelection] = useState(null);
  const [title, setTitle] = useState(original?.title ?? defaults?.title ?? '');
  const [confirm, setConfirm] = useState(false);
  const [removeProblem, setRemoveProblem] = useState('');
  const [durationDetails, setDurationDetails] = useState(Boolean(defaults?.showRepeat));
  const [minutesTouched, setMinutesTouched] = useState(() => Boolean(original) || defaults?.minutes != null);
  const [tagsText, setTagsText] = useState(() => taskTags(original ?? defaults ?? {}).join('، '));
  const structure = useMemo(() => workStructure(state), [state]);
  const [exactTime, setExactTime] = useState('');
  const [error, setError] = useState('');
  const [acceptRisk, setAcceptRisk] = useState(false);
  const patch = (fields, resetApproval = false) => {
    setAcceptRisk(false);
    setError('');
    setValue(item => ({ ...item, ...(resetApproval ? { approvedSlot: undefined } : {}), ...fields }));
  };
  const goal = state.goals.find(item => String(item.id) === String(value.goalId));
  const milestone = goal?.milestones?.find(item => String(item.id) === String(value.milestoneId));
  const reservation = value.urgentSlot;
  const priorityNow = taskPriority(value) === 0;
  const overflow = reservation?.overflow;
  const urgentSlot = overflow ? undefined : reservation;
  const allDay = Boolean(urgentSlot?.allDay);
  const wholePeriod = hasPeriodReservation(urgentSlot);
  const fixedDuration = allDay || wholePeriod;
  const reservationMode = allDay ? 'day' : wholePeriod ? 'period' : 'time';
  const urgentDay = urgentSlot?.day;
  const directReservation = defaults?.directCalendar === true;
  const directLimit = directReservation && urgentSlot && urgentDay === defaults.urgentSlot?.day &&
    urgentSlot.start === defaults.urgentSlot?.start && Number.isInteger(defaults.directCalendarEnd)
    ? Math.max(1, defaults.directCalendarEnd - urgentSlot.start) : 1440;
  const { categoryId, categoryIds } = value;
  const allowedCategoryIds = useMemo(() => categoriesForTask({ categoryId, categoryIds }), [categoryId, categoryIds]);
  const wholePicker = useMemo(() => wholePeriod ? wholePeriodPicker(engineState, urgentDay, {
    now, categories: allowedCategoryIds, taskId: value.id,
  }) : null, [allowedCategoryIds, engineState, now, urgentDay, value.id, wholePeriod]);
  const chosenPeriods = reservedPeriods(urgentSlot).filter(period => period?.blockId != null);
  const chosenKeys = chosenPeriods.map(reservationPeriodKey);
  const savedSlot = original?.urgentSlot;
  const savedKeys = savedSlot?.day === urgentDay ? reservedPeriods(savedSlot).filter(period => period?.blockId != null).map(reservationPeriodKey) : [];
  const entries = [...(wholePicker?.periods ?? []), ...(wholePicker?.remaining ?? [])];
  const periodOptions = entries.map(({ id, title, start, end, started, occupied, fixed, partial, saved }) => {
    const period = { blockId: String(id), start, end, ...(partial && { partial: true }) };
    const key = reservationPeriodKey(period);
    const disabled = !partial && Boolean(started || fixed) && !(savedKeys.includes(key) && chosenKeys.includes(key));
    const note = partial ? saved ? 'وقت محجوز' : 'وقت متبقٍ' :
      started ? 'بدأت الفترة' : fixed ? 'فيها حجز ثابت' : occupied ? 'فيها مهام مجدولة' : '';
    return { value: key, label: title, disabled, period, detailDirection: 'rtl',
      detail: `⁦${timeRange(start, end)}⁩${note ? ` · ${note}` : ''}` };
  });
  for (const [index, period] of chosenPeriods.entries()) {
    const key = chosenKeys[index];
    if (!periodOptions.some(option => option.value === key)) periodOptions.push({ value: key, label: period.partial ? 'وقت تغيّر' : 'فترة تغيرت',
      detail: `⁦${timeRange(period.start, period.end)}⁩ · لم تعد متاحة`, disabled: true, period });
  }
  periodOptions.sort((first, second) => Number(first.disabled) - Number(second.disabled) || first.period.start - second.period.start);
  const hasPeriodChoice = periodOptions.some(option => !option.disabled);
  const validPeriodSelection = chosenKeys.length > 0 && chosenKeys.every(key => savedKeys.includes(key) ||
    periodOptions.some(option => option.value === key && !option.disabled));
  const partialSelection = chosenPeriods.some(period => period.partial);
  const periodSummary = chosenKeys.length === 2 ? (partialSelection ? 'موعدان' : 'فترتان') :
    chosenKeys.length > 2 ? `${num(chosenKeys.length)} ${partialSelection ? chosenKeys.length > 10 ? 'موعدًا' : 'مواعيد' :
      chosenKeys.length > 10 ? 'فترة' : 'فترات'}` :
    periodOptions.find(option => option.value === chosenKeys[0])?.label;
  const urgentContext = urgentSlot && defaults?.urgentSlot?.day === urgentSlot.day && defaults.urgentSlot.start === urgentSlot.start ? defaults.urgentTitle : '';
  const storedSlot = urgentSlot ? undefined : value.calendarSlot;
  const storedPreference = storedSlot ?? (urgentSlot || priorityNow ? undefined : value.preferredSlot);
  const exactDay = value.fixedDay || value.earliest || today;
  const exactStart = !reservation && !value.repeat && !batch ? minuteForInput(exactTime) : undefined;
  const exactSlot = useMemo(() => {
    if (!Number.isInteger(exactStart) || !allowedCategoryIds.length || !validRoutineDate(exactDay) || exactDay < today) return undefined;
    const plan = buildPlan({ ...engineState, tasks: [], goals: [] }, { now, from: exactDay, days: 1, includeAlternatives: false, deadlineForecast: false });
    const day = plan.days.find(item => item.date === exactDay);
    const slot = day?.free.find(item => item.start <= exactStart && exactStart < item.end &&
      item.categoryIds.some(id => allowedCategoryIds.includes(String(id))));
    return slot && { day: exactDay, blockId: slot.blockId, start: exactStart, end: slot.end,
      windowStart: slot.start, categoryIds: slot.categoryIds, title: slot.title, anchorBasis: slot.anchorBasis };
  }, [allowedCategoryIds, exactDay, exactStart, engineState, now, today]);
  const exactProblem = Number.isInteger(exactStart) && !exactSlot;
  const calendarSlot = exactSlot ?? storedSlot;
  const preference = calendarSlot ?? storedPreference;
  const availableCategories = state.categories.filter(category => !storedSlot?.categoryIds?.length ||
    storedSlot.categoryIds.some(id => String(id) === String(category.id)));
  const linkedCategories = state.categories.filter(category => allowedCategoryIds.includes(String(category.id)));
  const categoryOptions = [...pickerOptions(availableCategories), ...allowedCategoryIds.filter(id =>
    !availableCategories.some(category => String(category.id) === id)).map(id => ({ value: id, label: 'فئة غير متاحة', disabled: true }))];
  const fixedContinuity = Boolean(calendarSlot || linkedCategories.length && linkedCategories.every(category => category.split === false));
  const repeatFrom = value.repeat?.from || latestDate(calendarSlot?.day || value.earliest || today, value.habit && goal?.startDate, value.habit && milestone?.startDate);
  const repeating = Boolean(value.repeat);
  const dayChoice = !reservation && !repeating && !value.habit && !batch && !storedPreference && !priorityNow && !value.completed;
  const fixedDate = calendarSlot?.day ?? value.fixedDay;
  const nowPriorityBlock = reservation || exactTime ? 'اترك الموعد للجدول لتقديمها اليوم' :
    repeating || value.habit ? 'متاحة للمهام التي تُنفّذ مرة واحدة' :
    fixedDate && fixedDate !== bookingDay ? 'المهمة مثبتة في يوم آخر' : '';
  const repeatDays = value.repeat?.days ?? [];
  const instance = Boolean(repeating && occurrenceDay);
  const occurrence = instance ? value.occurrenceProgress?.[occurrenceDay] : undefined;
  const hasProgress = original && !value.habit && (!repeating || instance);
  const actual = hasProgress ? doneDraft ?? (instance ? occurrence?.doneMinutes ?? 0 : value.doneMinutes) : 0;
  const estimate = occurrence?.estimateMinutes ?? value.minutes;
  const estimateBeforeReservation = fixedDuration ? urgentSlot.flexibleMinutes ?? (chosenPeriods.length ? value.minutes : 30) : value.minutes;
  const flexibleMinutes = Number.isInteger(estimateBeforeReservation) && estimateBeforeReservation > 0 ? estimateBeforeReservation : 30;
  const percent = byPercent ? Number(extension) : 0;
  const extensionValid = fixedDuration || !hasProgress || (Number.isInteger(Number(extension)) &&
    (byPercent ? !extension || percent > 0 && percent < 100 && Number(actual) > 0 : Number(extension) >= 0));
  const extended = estimate + (fixedDuration || !hasProgress ? 0 : byPercent
    ? Math.max(0, percent > 0 ? Math.ceil(Number(actual) * 100 / percent) - estimate : 0)
    : Number(extension));
  const occurrenceMinutes = instance && (doneDraft !== undefined || extended !== estimate) ? Number(actual) : undefined;
  const draft = useMemo(() => {
    if (!repeating) {
      const scheduled = urgentSlot || exactSlot ? { ...value, calendarSlot: exactSlot, preferredSlot: undefined, fixedDay: undefined, approvedSlot: undefined } : value;
      return setProgress({ ...scheduled, minutes: extended }, Number(actual));
    }
    if (value.habit) return { ...value, repeat: { ...value.repeat, from: repeatFrom } };
    if (!instance || extended === estimate) return value;
    return { ...value, occurrenceProgress: { ...value.occurrenceProgress, [occurrenceDay]: { ...occurrence, estimateMinutes: extended } } };
  }, [actual, estimate, exactSlot, extended, instance, occurrence, occurrenceDay, repeatFrom, repeating, urgentSlot, value]);
  const invalidReducedDuration = !value.habit && draft.reducedPlanMinutes != null &&
    (!Number.isInteger(draft.reducedPlanMinutes) || draft.reducedPlanMinutes < 1 || draft.reducedPlanMinutes > draft.minutes);
  const dailyLimitsChanged = ['minimumMinutes', 'dailyMaxMinutes'].some(key => value[key] !== original?.[key]);
  const invalidDailyLimits = dailyLimitsChanged && (
    [value.minimumMinutes, value.dailyMaxMinutes].some(limit => limit != null &&
      (!Number.isInteger(Number(limit)) || Number(limit) < 0 || Number(limit) > 1440)) ||
    value.minimumMinutes != null && value.dailyMaxMinutes != null && Number(value.minimumMinutes) > Number(value.dailyMaxMinutes));
  const inherited = taskInheritedWindow(state, draft);
  const inheritedChanged = String(value.goalId ?? '') !== String(original?.goalId ?? '') ||
    String(value.milestoneId ?? '') !== String(original?.milestoneId ?? '') ||
    JSON.stringify(value.goalLinks ?? []) !== JSON.stringify(original?.goalLinks ?? []);
  const startBounds = { min: inherited.start, max: earliestDate(inherited.end, value.due) };
  const endBounds = { min: latestDate(inherited.start, value.earliest), max: inherited.end };
  const dayBounds = { min: latestDate(today, inherited.start, value.earliest), max: earliestDate(inherited.end, value.due) };
  const dayChanged = inheritedChanged || ['fixedDay', 'earliest', 'due'].some(key => (value[key] ?? '') !== (original?.[key] ?? ''));
  const invalidDayChoice = dayChoice && dayChanged && value.fixedDay &&
    (!validRoutineDate(value.fixedDay) || value.fixedDay < dayBounds.min || dayBounds.max && value.fixedDay > dayBounds.max);
  const repeatStartBounds = { min: latestDate(inherited.start, value.earliest), max: earliestDate(inherited.end, value.due, value.repeat?.until) };
  const repeatEndBounds = { min: latestDate(inherited.start, repeatFrom), max: earliestDate(inherited.end, value.due) };
  const urgentBounds = { min: latestDate(original?.urgentSlot?.day < today ? original.urgentSlot.day : today, inherited.start, value.earliest),
    max: earliestDate(inherited.end, value.due) };
  const outside = (date, prior, { min, max }) => date && (inheritedChanged || date !== prior) && (min && date < min || max && date > max);
  const dateProblem = invalidDayChoice || outside(value.earliest, original?.earliest, startBounds) || outside(value.due, original?.due, endBounds) ||
    outside(value.repeat?.from, original?.repeat?.from, repeatStartBounds) || outside(value.repeat?.until, original?.repeat?.until, repeatEndBounds) ||
    outside(urgentSlot?.day, original?.urgentSlot?.day, urgentBounds);
  const maximumDuration = storedSlot ? Math.min(directLimit, storedSlot.end - storedSlot.start) : directLimit;
  const candidate = !exactProblem && (value.anyTime && repeating || Number.isInteger(value.minutes) && value.minutes > 0 && (fixedDuration || value.minutes <= maximumDuration)) && extensionValid && extended <= 1440 &&
    Number.isInteger(Number(actual)) && Number(actual) >= 0 && Number(actual) <= extended &&
    (urgentSlot ? !!urgentSlot.day && Number.isInteger(urgentSlot.start) && isUrgentPriority(value.priority) &&
      (!wholePeriod || validPeriodSelection) : !(calendarSlot && !value.categoryId));
  const habitProblem = validateTaskHabit(draft, state.goals);
  const reviewed = useMemo(() => repeating ? applyOccurrenceProgress(original, draft, occurrenceDay, occurrenceMinutes, today, confirmProgress) :
    original ? confirmProgress(original, draft, today) : draft, [draft, occurrenceDay, occurrenceMinutes, original, repeating, today]);
  const previewFrom = reservationMode === 'time' && urgentDay ? urgentDay : today;
  const preview = useMemo(() => candidate ? reviewTaskChange(engineState, reviewed, { now, from: previewFrom, days: 1 }) : null,
    [candidate, engineState, now, reviewed, previewFrom]);
  const urgentHelp = useMemo(() => reservationMode === 'time' && !dateProblem ? urgentSlotHelp(engineState, reviewed, preview, now) : null,
    [dateProblem, engineState, now, preview, reservationMode, reviewed]);
  const stalePeriodSelection = wholePeriod && chosenKeys.length > 0 && !validPeriodSelection;
  const showWholeHelp = Boolean(wholePicker?.current && (!hasPeriodChoice || preview?.conflict));
  const wholeHelp = useMemo(() => showWholeHelp ? wholePeriodAlternatives(engineState, reviewed, wholePicker, {
    now, minutes: Math.max(Number(actual), flexibleMinutes), min: urgentBounds.min, max: urgentBounds.max,
  }) : null, [actual, engineState, flexibleMinutes, now, reviewed, showWholeHelp, urgentBounds.max, urgentBounds.min, wholePicker]);
  const goalLinks = linksForTask(value);
  const selectedGoals = [...new Set(goalLinks.map(link => link.goalId))];
  const selectedStages = goalLinks.filter(link => link.milestoneId).map(milestoneKey);
  const workPlace = taskWorkPlace(structure, value);
  const goalOptions = [...structure.goals.map(goal => {
    const place = goalWorkPlace(structure, goal);
    return { value: goal.id, label: goal.title, detail: place.project?.title ?? place.domain?.title };
  }), ...selectedGoals.filter(id =>
    !state.goals.some(goal => String(goal.id) === id)).map(id => ({ value: id, label: 'هدف غير متاح', disabled: true }))];
  const stageOptions = state.goals.filter(goal => selectedGoals.includes(String(goal.id))).flatMap(goal =>
    (goal.milestones ?? []).map(stage => ({ goalId: String(goal.id), milestoneId: String(stage.id), label: stage.title,
      detail: selectedGoals.length > 1 ? goal.title : undefined })));
  const milestoneOptions = [
    ...stageOptions.map(option => ({ ...option, value: milestoneKey(option) })),
    ...goalLinks.filter(link => link.milestoneId && !stageOptions.some(option => milestoneKey(option) === milestoneKey(link)))
      .map(link => ({ ...link, value: milestoneKey(link), label: 'مرحلة غير متاحة', disabled: true })),
  ];
  const selectedDependency = String(value.dependsOn ?? '');
  const predecessors = useMemo(() => {
    if (!durationDetails || !original) return [];
    const taskList = [...state.tasks.filter(item => String(item.id) !== String(draft.id)), draft];
    return state.tasks.filter(item => !isDone(item) && canOrderTasksTogether(draft, item) &&
      canSetTaskDependency(taskList, draft.id, item.id, state.goals));
  }, [draft, original, durationDetails, state.tasks, state.goals]);
  const previousDependency = selectedDependency && state.tasks.find(item => String(item.id) === selectedDependency);
  const nextTasks = original && durationDetails ? state.tasks.filter(item => String(item.dependsOn ?? '') === String(original.id)) : [];
  const projection = preview?.task;
  const instanceProjection = occurrenceDay ? projection?.occurrences?.[occurrenceDay] : undefined;
  const visibleProjection = instanceProjection ?? projection;
  const continuousRoom = Number.isFinite(visibleProjection?.continuousLimit)
    ? Math.max(0, visibleProjection.continuousLimit - Number(actual)) : undefined;
  const canSaveAtRisk = state.settings.flexibleTime && preview?.conflict === 'capacity' && !preview.strict && !calendarSlot && !reservation && !value.fixedDay;
  const allowed = projection?.reason !== 'cycle' && (!preview?.conflict || canSaveAtRisk && acceptRisk);
  const first = visibleProjection?.bookings[0];
  const bookedDays = new Set(visibleProjection?.bookings.map(part => part.day));
  const repeatedPreview = repeating && projection?.occurrences && Object.keys(projection.occurrences).length > 0;
  const firstConflict = repeatedPreview && !instanceProjection ? Object.entries(projection.occurrences).find(([, entry]) => entry.unscheduled > 0) : undefined;
  const reservationLabel = directReservation ? 'وقت محدد' : 'وقت عاجل';
  const bookingLabel = overflow ? 'الحجز جاهز' : allDay ? allDayBookingLabel : wholePeriod ? (partialSelection ? 'الأوقات محجوزة' : 'الفترات محجوزة') :
    urgentSlot && !directReservation ? 'الحجز العاجل' : calendarSlot || urgentSlot ? 'الحجز المحدد' : priorityNow ? 'حجز اليوم' : 'الحجز المقترح';
  const proposedEnd = overflow && reservation.start + extended - overflow.credited;
  const overflowNeedsApproval = overflow && Number.isFinite(overflow.until) && proposedEnd > overflow.until;
  const continuationEnd = overflowNeedsApproval ? overflow.until : proposedEnd;
  const remainingStart = overflow && reservation.start + Math.max(0, Number(actual) - overflow.credited);
  const continuationStart = overflow && Math.max(overflow.end, remainingStart);
  let status = first ? bookingLabel : 'مكتملة';
  if (visibleProjection?.unscheduled) status = reasons[visibleProjection.reason] ?? 'تحتاج وقتًا إضافيًا';
  if (directReservation && visibleProjection?.reason === 'urgent-slot') status = reasons['calendar-slot'];
  if (firstConflict) status = reasons['repeat-capacity'];
  if (preview?.conflict === 'assignment') status = 'الهدف أو المرحلة لا تتّسع للمهمة';
  if (preview?.conflict === 'dependency') status = reasons[projection.reason] ?? 'راجع ترتيب المهام المرتبطة';
  if (wholePeriod && preview?.conflict === 'displaced') status = 'تتعارض إحدى الفترات مع حجز قائم';
  else if (partialSelection && visibleProjection?.reason === 'urgent-slot') status = 'تغيّر الوقت المتبقي. راجع الأوقات المختارة.';
  if (priorityNow && preview?.conflict === 'displaced') status = 'حجز اليوم يؤثر في موعد قائم';
  else if (priorityNow && visibleProjection?.reason === 'capacity') status = 'الوقت المتاح اليوم لا يكفي';
  else if (priorityNow && ['deadline', 'priority-day'].includes(visibleProjection?.reason)) {
    if (value.priorityDay < bookingDay) status = 'انتهى يوم الحجز';
    else if (visibleProjection.reason === 'deadline') status = 'اليوم خارج المواعيد المتاحة للمهمة';
  }
  const urgentConflict = urgentHelp?.conflict;
  const urgentExplanation = urgentConflict ? <>
    يتداخل الموعد مع «<bdi>{urgentConflict.title || 'حجز قائم'}</bdi>» حتى <bdi dir="ltr">{clockLabel(urgentConflict.end)}</bdi>.
  </> : urgentHelp?.past ? 'وقت البداية قد مضى.' : null;
  const suggestedUrgentAction = urgentHelp?.next && <button type="button" className="button button-quiet fit"
    onClick={() => patch({ urgentSlot: urgentHelp.next }, true)}>
    <Clock3 size={16} aria-hidden="true" />استخدم <bdi dir="ltr">{clockLabel(urgentHelp.next.start)}</bdi>
  </button>;
  function selectRepeat(enable) {
    const start = latestDate(repeatFrom, inherited.start, dayChoice && value.fixedDay);
    if (enable) setExactTime('');
    patch({ repeat: enable ? { days: [weekday(start)], from: start } : undefined,
      ...(enable && dayChoice && { fixedDay: undefined }) });
  }
  function chooseExecutionDay(enabled) {
    if (!enabled) { patch({ fixedDay: undefined }, true); return; }
    if (!validRoutineDate(bookingDay) || bookingDay < dayBounds.min || dayBounds.max && bookingDay > dayBounds.max) {
      setDurationDetails(true);
      setError('اختر يوم التنفيذ من التواريخ المتاحة للمهمة.');
      return;
    }
    patch({ fixedDay: bookingDay }, true);
  }

  function changeStart(time) {
    const start = minuteForInput(time);
    if (start == null || start < (calendarSlot.windowStart ?? 0) || start >= calendarSlot.end) return;
    const offset = Number.isFinite(calendarSlot.offset) ? calendarSlot.offset + start - calendarSlot.start : undefined;
    patch({ calendarSlot: { ...calendarSlot, start, offset } }, true);
  }
  function prioritizeToday() {
    patch({ importance: taskImportance(value), priority: 0, priorityDay: bookingDay }, true);
  }
  function clearTodayPriority() {
    patch({ importance: taskImportance(value), priority: 4, priorityDay: undefined }, true);
  }
  function bookPeriods(selection, day = urgentDay) {
    const periods = [...selection].sort((a, b) => a.start - b.start);
    const minutes = periods.reduce((total, { start, end }) => total + end - start, 0);
    patch({ minutes: minutes || Math.max(Number(actual), flexibleMinutes), urgentSlot: {
      day, start: periods[0]?.start, periods, flexibleMinutes,
    } }, true);
  }
  function changeReservationMode(mode) {
    if (mode === reservationMode) return;
    if (reservationMode === 'time') setTimedReservationStart(urgentSlot.start);
    if (wholePeriod) setPreviousPeriodSelection({ day: urgentDay, periods: chosenPeriods });
    if (mode === 'day') {
      patch({ minutes: 1440, urgentSlot: { day: urgentDay, start: 0, allDay: true, flexibleMinutes } }, true);
    } else if (mode === 'period') {
      const start = reservationMode === 'time' ? urgentSlot.start : timedReservationStart;
      const existing = previousPeriodSelection?.day === urgentDay ? previousPeriodSelection.periods : null;
      const block = !existing && Number.isInteger(start) && wholePeriodPicker(engineState, urgentDay, {
        now, categories: allowedCategoryIds, taskId: value.id,
      })?.periods.find(item => !item.started && !item.fixed && item.start <= start && start < item.end);
      bookPeriods(existing ?? (block ? [{ blockId: String(block.id), start: block.start, end: block.end }] : []));
    } else {
      patch({ minutes: Math.max(Number(actual), flexibleMinutes),
        urgentSlot: { day: urgentDay, start: timedReservationStart ?? (wholePeriod ? urgentSlot.start : undefined) } }, true);
    }
  }
  function cancelUrgent() {
    patch({ importance: taskImportance(value), priority: 4, urgentSlot: undefined, calendarSlot: undefined, preferredSlot: undefined, fixedDay: undefined,
      ...(fixedDuration && { minutes: Math.max(Number(actual), flexibleMinutes) }) }, true);
  }
  function setCategories([categoryId = '', ...categoryIds]) {
    patch({ categoryId, categoryIds }, true);
  }
  // While the user has not typed a duration, it follows similar tasks in the chosen goal, milestone or tags.
  function estimated(fields) {
    if (minutesTouched || fixedDuration || storedSlot || reservation) return fields;
    const next = { ...value, ...fields };
    const [link] = linksForTask(next);
    return { ...fields, minutes: estimateTaskMinutes(state.tasks.filter(task => task.id !== next.id),
      { goalId: link?.goalId, milestoneId: link?.milestoneId, tags: next.tags ?? [], categoryId: next.categoryId }) };
  }
  function setGoals(ids) {
    patch(estimated(taskLinksPatch(ids.flatMap(goalId => {
      const links = goalLinks.filter(link => link.goalId === goalId);
      return links.length ? links : [{ goalId, milestoneId: '' }];
    }))), true);
  }
  function setMilestones(_keys, options) {
    patch(estimated(taskLinksPatch(selectedGoals.flatMap(goalId => {
      const links = options.filter(option => option.goalId === goalId).map(({ milestoneId }) => ({ goalId, milestoneId }));
      return links.length ? links : [{ goalId, milestoneId: '' }];
    }))), true);
  }
  function changeTags(text) {
    setTagsText(text);
    const tags = parseTags(text);
    patch(estimated({ tags: tags.length ? tags : undefined }));
  }
  function adjustDuration(minutes) {
    setMinutesTouched(true);
    patch({ minutes });
  }
  function closeRemove() {
    setConfirm(false);
    setRemoveProblem('');
  }
  function taskProblem(name) {
    if (exactProblem) return 'لا توجد فترة تناسب الفئة في الموعد المحدد.';
    if (invalidReducedDuration) return 'اختر مدة مخفّفة من دقيقة إلى مدة المهمة الأساسية.';
    if (invalidDailyLimits) return 'أدخل حدودًا يومية من ٠ إلى ١٤٤٠ دقيقة، واجعل الأدنى ضمن الأقصى.';
    if (!name || !candidate) {
      return wholePeriod ? 'أدخل اسم المهمة واختر فترة متاحة على الأقل.' :
        urgentSlot ? 'أدخل اسم المهمة والمدة واليوم ووقت البداية.' : 'أدخل اسم المهمة والمدة.';
    }
    if (name.length > 120) return 'اجعل اسم المهمة ١٢٠ حرفًا أو أقل.';
    if (habitProblem) return habitProblem;
    if (dateProblem) return 'اختر تاريخًا ضمن الفترة المتاحة للمهمة.';
    if (repeating && !value.repeat.days.length) return 'اختر يومًا واحدًا على الأقل لتكرار المهمة.';
    if (repeating && value.repeat.until && value.repeat.until < repeatFrom) return 'اختر نهاية للتكرار بعد بدايته.';
    if (value.earliest && value.due && value.earliest > value.due) return 'اختر آخر موعد بعد بداية المهمة.';
    if (!allowed) return 'عدّل المدة أو الموعد أو اعتمد فترة بديلة حتى تتّسع المهمة.';
    if (overflowNeedsApproval) return 'ألغِ الزيادة العاجلة ثم اعتمد المدة الجديدة.';
    return '';
  }
  const batchTitles = batch ? batchText.split(/\r?\n/).map(line => line.trim()).filter(Boolean) : [];
  const batchAvailable = Boolean(saveBatch && !original && !preference && !reservation && !repeating && !value.fixedDay);
  const ready = allowed && candidate && !overflowNeedsApproval && !dateProblem && !invalidReducedDuration && !invalidDailyLimits && !habitProblem && (!repeating || repeatDays.length > 0);
  function submit(event) {
    event.preventDefault();
    const taskTitle = batch ? batchTitles[0] ?? '' : title.trim();
    const reason = taskProblem(taskTitle);
    if (reason) { setError(reason); return; }
    if (batch && batchTitles.some(name => name.length > 120)) {
      setError('اجعل كل اسم ١٢٠ حرفًا أو أقل.');
      return;
    }
    const pending = { ...draft, title: taskTitle };
    const problem = batch ? saveBatch(batchTitles.map((name, index) => ({
      ...pending, id: index === 0 ? pending.id : id(), title: name,
    })), acceptRisk) : save(pending, repeating ? occurrenceDay : undefined, repeating ? occurrenceMinutes : undefined, acceptRisk);
    if (problem) setError(problem);
  }
  function toggleBatch() {
    if (!batch && !batchText.trim() && title.trim()) setBatchText(title);
    if (batch && !title.trim() && batchTitles.length) setTitle(batchTitles[0]);
    setError('');
    setBatch(!batch);
  }
  const timeDetailsId = `task-timing-${value.id}`;
  return <><Sheet title={original ? 'المهمة' : batch ? 'إضافة مهام' : 'إضافة مهمة'} className="task-editor tasky-task-editor" close={close} onSubmit={submit} headerAction={<>
    {(batchAvailable || batch) && <button type="button" className="button button-quiet tasky-batch-toggle" onClick={toggleBatch}>
      <ListPlus size={16} aria-hidden="true" />{batch ? 'مهمة واحدة' : 'عدة مهام'}
    </button>}
    {original && <IconButton title="حذف المهمة" className="icon-button task-delete" onClick={() => setConfirm(true)}><Trash2 size={18} aria-hidden="true" /></IconButton>}
  </>} footer={
    <button type="submit" className="button button-primary tasky-task-save" aria-label={batch ? 'حفظ المهام' : 'حفظ المهمة'}
      disabled={!ready || (batch ? !batchTitles.length : !title.trim())}><ActionIcon action="save" />{batch ? `حفظ المهام ${num(batchTitles.length)}` : 'حفظ'}</button>
  }><div className="task-editor-fields">
    {batch ? <Field label="اسم مهمة في كل سطر"><textarea autoFocus required rows={4} dir="auto" value={batchText}
      onChange={event => { setBatchText(event.target.value); setError(''); }} /></Field> :
      <Field label="اسم المهمة"><input autoFocus required maxLength={120} dir="auto" placeholder="ماذا ستفعل؟" value={title}
        onChange={event => { setTitle(event.target.value); setError(''); }} /></Field>}
    <div className="tasky-priority-row">
      <div className="segments tasky-priority" role="group" aria-label="الأولوية">
        {priorityScale.map(level => <button key={level} type="button" aria-pressed={taskImportance(value) === level}
          aria-label={`الأولوية ${num(level)}`} onClick={() => patch({ importance: level }, true)}>{num(level)}</button>)}
      </div>
      <label className="tasky-urgent"><input type="checkbox" checked={Boolean(reservation) || value.urgent === true} disabled={batch || Boolean(value.habit)}
        onChange={event => event.target.checked ? patch({ urgent: true, due: validRoutineDate(value.due) ? value.due : today }, true) :
          reservation ? cancelUrgent() : patch({ urgent: undefined }, true)} />عاجلة</label>
    </div>
    <Field label="التاريخ"><DateInput value={value.due ?? ''} {...endBounds} onChange={event => patch({ due: event.target.value })} /></Field>
    <div className="task-field-pair">
      <TaskPicker label="الهدف" multiple value={selectedGoals} summary={taskPickerSummary(selectedGoals, goalOptions)}
        disabled={!goalOptions.length} placeholder={goalOptions.length ? 'بدون هدف' : 'أضف هدفًا من +'} onChange={setGoals} options={goalOptions} />
      <TaskPicker label="المرحلة" multiple value={selectedStages} summary={taskPickerSummary(selectedStages, milestoneOptions)}
        disabled={!milestoneOptions.length} placeholder={selectedGoals.length ? 'بدون مرحلة' : 'اختر هدفًا أولًا'}
        onChange={setMilestones} options={milestoneOptions} />
    </div>
    {(workPlace.project || workPlace.domain) && <small className="tasky-work-place">
      {[workPlace.domain?.title, workPlace.project?.title].filter(Boolean).map((title, index) => <span key={index}>{index > 0 && ' ← '}<bdi>{title}</bdi></span>)}
    </small>}
    {!batch && <Field label="الوسوم"><input dir="auto" value={tagsText} maxLength={200} placeholder="مثل: بحث، كتابة"
      onChange={event => changeTags(event.target.value)} /></Field>}
    <details className="tasky-task-details" open={durationDetails} onToggle={event => setDurationDetails(event.currentTarget.open)}>
      <summary>تفاصيل</summary>
      <div id={timeDetailsId} className="tasky-duration-details">
      {value.quota === 'reading' && <Field label="عدد الصفحات كل يوم" aside={<small>أي كتاب</small>}>
        <input type="number" inputMode="numeric" min="1" max="300" value={value.pages || ''}
          onChange={event => { const pages = Math.max(0, Math.round(Number(event.target.value) || 0)); patch({ pages, minutes: Math.max(1, pages * minutesPerPage) }); }} />
      </Field>}
      <Field label={batch ? 'المدة لكل مهمة' : 'المدة التقديرية'} aside={!fixedDuration && <small>دقيقة · تلقائية</small>}>
        {fixedDuration ? <output className="tasky-duration-value">{mins(value.minutes)}</output> :
          <input type="number" inputMode="numeric" min="1" max={maximumDuration} value={value.minutes || ''}
            onChange={event => adjustDuration(Number(event.target.value))} />}
      </Field>
      {categoryOptions.length > 0 && <TaskPicker label="التصنيف" multiple value={allowedCategoryIds} summary={taskPickerSummary(allowedCategoryIds, categoryOptions)}
        placeholder="بدون تصنيف" onChange={setCategories} options={categoryOptions} />}
      <TaskPicker label="مجال الحياة" value={value.lifeArea} placeholder="بدون تحديد"
      onChange={lifeArea => patch({ lifeArea: lifeArea || undefined })}
      options={original?.lifeArea === 'money' ? taskLifeAreaOptions : planningTaskLifeAreaOptions} />
      {!value.habit && <Field label="المدة في الخطة المخفّفة" aside={<small>دقيقة</small>}>
        <input type="number" inputMode="numeric" min="1" max={draft.minutes || undefined} value={value.reducedPlanMinutes ?? ''}
          aria-invalid={invalidReducedDuration || undefined}
          onChange={event => patch({ reducedPlanMinutes: event.target.value ? Number(event.target.value) : undefined })} />
      </Field>}
      {/* Daily limits are decided by the scheduler; only tasks that already carry manual limits can still edit them. */}
      {!value.habit && !reservation && !calendarSlot && (original?.minimumMinutes != null || original?.dailyMaxMinutes != null) && <div className="task-field-pair">
        <Field label="الحد الأدنى اليومي" aside={<small>دقيقة</small>}><input type="number" inputMode="numeric" min="0" max="1440"
          value={value.minimumMinutes ?? ''} aria-invalid={invalidDailyLimits || undefined}
          onChange={event => patch({ minimumMinutes: event.target.value === '' ? undefined : Number(event.target.value) }, true)} /></Field>
        <Field label="الحد الأقصى اليومي" aside={<small>دقيقة</small>}><input type="number" inputMode="numeric" min="0" max="1440"
          value={value.dailyMaxMinutes ?? ''} aria-invalid={invalidDailyLimits || undefined}
          onChange={event => patch({ dailyMaxMinutes: event.target.value === '' ? undefined : Number(event.target.value) }, true)} /></Field>
      </div>}
      {storedPreference && !overflow && <button className="button button-quiet fit" type="button"
        onClick={() => patch({ calendarSlot: undefined, preferredSlot: undefined }, true)}><ActionIcon action="calendar" />اترك الموعد للجدول</button>}
      {dayChoice ? <Field label="يوم التنفيذ"><DateInput value={value.fixedDay ?? ''} {...dayBounds}
        onChange={event => patch({ fixedDay: event.target.value || undefined }, true)} /></Field> : value.fixedDay && !reservation && <div className="task-field-pair"><Field label="اليوم المعتمد"><DateInput value={value.fixedDay} {...endBounds}
        onChange={event => patch({ fixedDay: event.target.value || undefined, ...(value.due === value.fixedDay && { due: event.target.value }) })} /></Field>
        <button className="button fit" type="button" onClick={() => patch({ fixedDay: undefined })}>اجعل الحجز مرنًا</button></div>}
      <div className="task-field-pair">
        <Field label="ابدأ من"><DateInput value={value.earliest ?? ''} {...startBounds} onChange={event => patch({ earliest: event.target.value })} /></Field>
      </div>
      {!batch && !value.completed && (priorityNow || !nowPriorityBlock) && <button type="button" className="button button-quiet fit"
        onClick={priorityNow ? clearTodayPriority : prioritizeToday}>
        <ActionIcon action="calendar" />{priorityNow ? 'ألغِ تقديمها اليوم' : 'قدّمها اليوم'}
      </button>}
      {!reservation && !repeating && !storedPreference && !batch && !priorityNow &&
        <Field label="وقت محدد" hint={!value.earliest && !value.fixedDay ? `اليوم، ${dateLabel(today, true)}` : undefined}>
          <input type="time" dir="ltr" value={exactTime} onChange={event => { setExactTime(event.target.value); setAcceptRisk(false); setError(''); }} />
        </Field>}
      {(inherited.start || inherited.end) && <small className="task-date-window">نافذة الحجز {inherited.start && `من ${dateLabel(inherited.start, true)}`} {inherited.end && `حتى ${dateLabel(inherited.end, true)}`}</small>}
      {!value.habit && !batch && <div className="segments tasky-repeat" role="group" aria-label="التكرار">
        <button type="button" aria-pressed={!repeating} onClick={() => selectRepeat(false)}>مرة واحدة</button>
        <button type="button" aria-pressed={repeating} disabled={priorityNow || Boolean(reservation) || !repeating && original?.completed}
          onClick={() => !repeating && selectRepeat(true)}>تكرار</button>
      </div>}
      {repeating && <>
        <TaskPicker label="التكرار حسب" value={hijriPresetFor(value.repeat?.hijri)} placeholder="أيام الأسبوع"
          options={[{ value: '', label: 'أيام الأسبوع' }, ...hijriPresets.map(({ value: key, label }) => ({ value: key, label }))]}
          onChange={key => { const preset = hijriPresets.find(item => item.value === key);
            patch({ repeat: { ...value.repeat, days: preset ? [0, 1, 2, 3, 4, 5, 6] : repeatDays, hijri: preset?.rule } }); }} />
        {!value.repeat?.hijri && <DaysPicker label="أيام التكرار" days={repeatDays} names={names} start={state.settings.weekStart} update={days => patch({ repeat: { ...value.repeat, days } })} />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(value.anyTime)}
          onChange={event => patch(event.target.checked ? { anyTime: true, minutes: 0 } : { anyTime: undefined, minutes: original?.minutes || 30 })} />
          بلا وقت محدد، أنجزها خلال اليوم</label>
        <div className="task-field-pair">
          {!calendarSlot && <Field label="يبدأ التكرار"><DateInput value={repeatFrom} {...repeatStartBounds} onChange={event => patch({ repeat: { ...value.repeat, from: event.target.value } })} /></Field>}
          <Field label="ينتهي التكرار"><DateInput {...repeatEndBounds} value={value.repeat.until ?? ''}
            onChange={event => patch({ repeat: { ...value.repeat, until: event.target.value } })} /></Field>
        </div>
      </>}
      {original && (predecessors.length > 0 || selectedDependency) && <TaskPicker label="بعد مهمة" value={selectedDependency} onChange={dependsOn => patch({ dependsOn })}
        options={[{ value: '', label: 'بدون' },
          ...(selectedDependency && !predecessors.some(item => String(item.id) === selectedDependency) ? [{ value: selectedDependency, disabled: true,
            label: previousDependency && isDone(previousDependency) ? 'المهمة السابقة مكتملة' : 'المهمة السابقة غير متاحة' }] : []),
          ...pickerOptions(predecessors)]} />}
      {nextTasks.length > 0 && <p className="task-date-window">تليها {nextTasks.map((task, index) =>
        <span key={task.id}>{index > 0 && '، '}<bdi>{task.title}</bdi></span>)}</p>}
    <div className="tasky-task-flags" data-day-choice={dayChoice || undefined} role="group" aria-label="خيارات التنفيذ">
      <label><input type="checkbox" checked={fixedContinuity || Boolean(urgentSlot) || Boolean(value.contiguous)} disabled={fixedContinuity || Boolean(urgentSlot)}
        onChange={event => patch({ contiguous: event.target.checked })} />مهمة متصلة</label>
      {dayChoice && <label><input type="checkbox" checked={validRoutineDate(value.fixedDay)} disabled={Boolean(exactTime)}
        onChange={event => chooseExecutionDay(event.target.checked)} />خلال اليوم</label>}
    </div>
      <Field label="ملاحظات"><textarea rows={1} dir="auto" value={value.notes ?? ''} maxLength={1500}
      placeholder="اختياري" onChange={event => setValue(current => ({ ...current, notes: event.target.value }))} /></Field>
      </div>
    </details>
    {priorityNow && value.priorityDay !== bookingDay && !value.completed && <button type="button" className="button button-quiet fit"
      disabled={Boolean(nowPriorityBlock)} onClick={prioritizeToday}><ActionIcon action="calendar" />احجزها اليوم</button>}
    {storedPreference && !overflow && <div className="calendar-task-slot">
      <CalendarSlotNote slot={storedPreference} />
      {state.settings.flexibleTime && <div className="with-help"><label className="check-line"><input type="checkbox" checked={Boolean(calendarSlot)}
        onChange={event => patch(event.target.checked ? { calendarSlot: storedPreference, preferredSlot: undefined } : { preferredSlot: storedPreference, calendarSlot: undefined }, event.target.checked)} />ثبّت هذا الموعد</label>
        </div>}
      {calendarSlot && <Field label={occurrenceDay ? 'موعد السلسلة' : 'البدء في'}><input type="time" dir="ltr" min={clockLabel(calendarSlot.windowStart ?? 0)} max={clockLabel(calendarSlot.end - 1)}
        value={clockLabel(calendarSlot.start)} onChange={event => changeStart(event.target.value)} /></Field>}
    </div>}
    {overflow ? <div className="urgent-task-slot" role="group" aria-label="حجز متصل مع امتداد عاجل">
      <div className="task-editor-line"><strong>حجز متصل مع امتداد عاجل</strong>
        <IconButton title="ألغِ الزيادة العاجلة" onClick={() => patch({ urgentSlot: undefined })}><ActionIcon action="undo" /></IconButton>
      </div>
      <small>{dateLabel(reservation.day, true)}</small>
      <dl className="task-overflow-times">
        <div><dt>الوقت العادي</dt><dd>{remainingStart < overflow.end ? <bdi dir="ltr">{timeRange(remainingStart, overflow.end)}</bdi> : 'أُنجز'}</dd></div>
        <div><dt>الامتداد العاجل</dt><dd>{continuationEnd > continuationStart ? <>
          <bdi dir="ltr">{timeRange(continuationStart, continuationEnd)}</bdi>{continuationEnd >= 1440 && <> · {dateLabel(shiftDate(reservation.day, 1), true)}</>}
        </> : continuationEnd <= overflow.end ? 'يكفي الوقت العادي' : 'أُنجز'}</dd></div>
      </dl>
      {overflowNeedsApproval && <small role="status">ألغِ الزيادة العاجلة ثم اعتمد المدة الجديدة.</small>}
    </div> : urgentSlot ? <div className="urgent-task-slot" role="group" aria-label={reservationLabel}>
      <div className="segments urgent-reservation-modes" role="group" aria-label="نطاق الحجز">
        {reservationModes.map(([mode, label]) => <button key={mode} type="button" aria-pressed={reservationMode === mode}
          onClick={() => changeReservationMode(mode)}>{label}</button>)}
      </div>
      <div className="task-field-pair">
        <Field label={directReservation ? 'يوم الحجز' : 'يوم المهمة العاجلة'}><DateInput required value={urgentSlot.day} {...urgentBounds}
          onChange={event => {
            const day = event.target.value;
            if (wholePeriod) bookPeriods([], day);
            else patch({ urgentSlot: { ...urgentSlot, day } }, true);
          }} /></Field>
        {reservationMode === 'time' && <Field label={directReservation ? 'وقت البداية' : 'بدء المهمة العاجلة'}><input type="time" dir="ltr" required value={Number.isInteger(urgentSlot.start) ? clockLabel(urgentSlot.start) : ''}
          onChange={event => patch({ urgentSlot: { ...urgentSlot, start: minuteForInput(event.target.value) } })} /></Field>}
        {wholePeriod && <TaskPicker label="الفترات" multiple value={chosenKeys} summary={periodSummary}
          disabled={!periodOptions.length}
          placeholder={hasPeriodChoice ? 'اختر فترة أو وقتًا متبقيًا' : periodOptions.length ? 'عرض الفترات' : 'لا توجد فترات مطابقة'}
          options={periodOptions} freezeOptionsWhileOpen canSelect={disjointPeriodChoice}
          onChange={(keys, selections) => {
            if (keys.length === chosenKeys.length && keys.every(key => chosenKeys.includes(key))) return;
            if (keys.some(key => !savedKeys.includes(key) && !periodOptions.some(option => option.value === key && !option.disabled))) {
              setError('تغيّر الوقت المتاح. افتح الفترات واختر من جديد.');
              return;
            }
            bookPeriods(selections.map(option => option.period));
          }} />}
      </div>
      {stalePeriodSelection && <p className="error" role="status">تغيّر أحد الأوقات المختارة. افتح الفترات وأعد اختياره.</p>}
      {showWholeHelp && <div className="task-period-help">
        <p role="status">{hasPeriodChoice ? 'الوقت المختار غير متاح لهذا الحجز.' :
          wholePicker.reason === 'closed' ? 'حجز المهام متوقف في هذا اليوم.' :
          wholePicker.reason === 'category' ? <>لا توجد فترة كاملة تقبل فئة <bdi>{linkedCategories.map(category => category.title).join('، ')}</bdi> في هذا اليوم.</> :
          wholePicker.reason === 'none' ? 'لا توجد فترات قابلة للحجز في هذا اليوم.' :
          wholePicker.periods.every(period => period.started) ? 'الفترات المطابقة بدأت ولا يظهر فيها وقت متبقٍ للحجز.' :
          wholePicker.periods.every(period => period.fixed && !period.started) ? 'الفترات المطابقة فيها حجوزات ثابتة.' :
          'الفترات المطابقة بدأت أو فيها حجز ثابت.'}</p>
        {wholeHelp?.timed && <button type="button" className="button button-quiet" onClick={() => {
          setTimedReservationStart(wholeHelp.timed.slotStart);
          patch({ minutes: Math.max(Number(actual), flexibleMinutes),
            urgentSlot: { day: wholeHelp.timed.day, start: wholeHelp.timed.slotStart } }, true);
        }}>أول وقت متاح <bdi dir="ltr">{timeRange(wholeHelp.timed.start, wholeHelp.timed.end)}</bdi></button>}
        {wholeHelp?.next && <button type="button" className="button button-quiet"
          onClick={() => bookPeriods([], wholeHelp.next.day)}>أقرب يوم بفترة كاملة <span>{dateLabel(wholeHelp.next.day, true)}</span></button>}
      </div>}
      {allDay && <small>طوال اليوم باستثناء الصلوات وساعة المحاسبة.</small>}
      {chosenPeriods.length > 0 && <div className="urgent-period-summary">
        {chosenPeriods.map(period => <small key={reservationPeriodKey(period)}><bdi dir="ltr">{timeRange(period.start, period.end)}</bdi></small>)}
        <small>المجموع {mins(value.minutes)}</small>
      </div>}
      {reservationMode === 'time' && urgentContext && <small>{urgentContext}</small>}
    </div> : null}
    {hasProgress && !allDay && <TaskProgressControls actual={actual} estimate={estimate} extended={extended} byPercent={byPercent} extra={extension} fixedDuration={Boolean(wholePeriod)}
      changeActual={next => { setDoneDraft(next); setAcceptRisk(false); }}
      changeExtra={next => { setExtension(next); setAcceptRisk(false); }}
      togglePercent={() => { setByPercent(!byPercent); setExtension(''); setAcceptRisk(false); }} />}
    {extended > 1440 && <p className="error" role="alert">قسّم المهمة إذا تجاوز تقديرها يومًا كاملًا.</p>}
    {Number(actual) > extended && <p className="error" role="alert">أدخل مدة تتّسع للدقائق المسجّلة.</p>}
    {invalidReducedDuration && <p className="error" role="alert">اختر مدة مخفّفة من دقيقة إلى مدة المهمة الأساسية.</p>}
    {invalidDailyLimits && <p className="error" role="alert">أدخل حدودًا يومية من ٠ إلى ١٤٤٠ دقيقة، واجعل الأدنى ضمن الأقصى.</p>}
    {visibleProjection && (!batch || preview?.conflict) && <div className="availability task-editor-preview" aria-live="polite">
      <div className="task-editor-line task-editor-booking"><strong>{status}</strong>
        {first && !overflow && !wholePeriod && <span>{dateLabel(first.day, true)}{!allDay && <> · <bdi dir="ltr">{timeRange(first.start, first.end)}</bdi>{!repeatedPreview && bookedDays.size > 1 ? ` · ${num(bookedDays.size)} أيام` : ''}</>}</span>}
      </div>
      {visibleProjection.due && !calendarSlot && !urgentSlot && <small>قبل نهاية {dateLabel(visibleProjection.due, true)}</small>}
      {urgentExplanation && <small>{urgentExplanation}</small>}
      {suggestedUrgentAction}
      {firstConflict && <small>{dateLabel(firstConflict[0], true)} · {reasons[firstConflict[1].reason] ?? 'تحتاج وقتًا إضافيًا'}</small>}
      {visibleProjection.unscheduled > 0 && !allDay && !repeatedPreview && <small>{mins(visibleProjection.remaining - visibleProjection.unscheduled)} محجوزة · {mins(visibleProjection.unscheduled)} تحتاج وقتًا</small>}
      {!calendarSlot && !reservation && continuousRoom != null && <small>{continuousRoom > 0
        ? <>أطول مدة متصلة متاحة {mins(continuousRoom)}{Number(actual) > 0 && ` · ${mins(visibleProjection.continuousLimit)} مع المنجز`}</>
        : 'لا يوجد وقت متصل متاح'}</small>}
      {!batch && !reservation && visibleProjection.overflowOption && <button type="button" className="button" onClick={() => patch({ contiguous: true, urgentSlot: visibleProjection.overflowOption })}>
        <Zap size={17} aria-hidden="true" />حوّل الزيادة إلى حجز عاجل</button>}
      {value.approvedSlot ? <button type="button" className="button" onClick={() => patch({ approvedSlot: undefined })}><ActionIcon action="undo" />ألغِ اعتماد الفترة</button> :
        projection.alternatives.slice(0, 2).map(part => <button className="button" type="button" key={`${part.day}:${part.start}`} onClick={() => patch({ approvedSlot: { ...part, approvedAt: Date.now() } })}>
          <ActionIcon action="calendar" />استخدم {part.title} · {dateLabel(part.day, true)} · <bdi dir="ltr">{timeRange(part.start, part.end)}</bdi></button>)}
      {!!preview.affected?.length && <small>يتأثّر حجز <bdi>{preview.affected[0].title}</bdi>{preview.affected.length > 1 && ` و${num(preview.affected.length - 1)} أخرى`}.</small>}
      {canSaveAtRisk && <label className="check-line"><input type="checkbox" checked={acceptRisk} onChange={event => setAcceptRisk(event.target.checked)} />احفظ المهمة وأظهر الوقت الناقص في «اليوم»</label>}
    </div>}
    {(error || dateProblem || exactProblem || repeating && !repeatDays.length) && <p className="error" role="alert">{error || (dateProblem ?
      'اختر تاريخًا ضمن الفترة المتاحة للمهمة.' : exactProblem ? 'لا توجد فترة تناسب الفئة في الموعد المحدد.' : 'اختر يومًا واحدًا على الأقل لتكرار المهمة.')}</p>}
  </div></Sheet>
    {confirm && <Sheet title="حذف المهمة" close={closeRemove}><div className="stack">
      <p dir="auto">{original.title}{original.repeat && ' · سلسلة التكرار'}</p>
      {removeProblem && <p className="error" role="alert">{removeProblem}</p>}
      <div className="actions"><button type="button" className="button button-danger" onClick={() => setRemoveProblem(remove() ?? '')}><Trash2 size={17} aria-hidden="true" />تأكيد الحذف</button>
        <button type="button" className="button" onClick={closeRemove}>إلغاء</button></div>
    </div></Sheet>}
  </>;
}

const goalDate = value => validRoutineDate(value) ? value : undefined;

function milestoneDateProblem(value, { min, max }, goal, milestone) {
  if (!goalDate(value)) return '';
  if (max && value > max) return max === goalDate(goal?.due) ? 'موعد المرحلة بعد آخر موعد للهدف.' : 'موعد المرحلة بعد موعد مرحلة تليها.';
  if (min && value < min) return [goalDate(goal?.startDate), goalDate(milestone?.startDate)].includes(min) ?
    'موعد المرحلة يسبق البداية المحددة.' : 'موعد المرحلة يسبق موعد مرحلة قبلها.';
  return '';
}

function GoalDateField({ label, value, onChange, min, max, required }) {
  return <Field label={label}><DateInput value={value} min={min} max={max} required={required} onChange={event => onChange(event.target.value)} /></Field>;
}

export function MilestoneForm({ goals, goalId, milestoneId, close, save }) {
  const [selected, setSelected] = useState(() => String(goalId ?? goals[0]?.id ?? ''));
  const goal = goals.find(item => String(item.id) === selected);
  const editing = milestoneId != null;
  const original = editing ? goal?.milestones?.find(item => String(item.id) === String(milestoneId)) : undefined;
  const [goalTitle, setGoalTitle] = useState('');
  const [title, setTitle] = useState(original?.title ?? '');
  const [due, setDue] = useState(original?.due ?? '');
  const [details, setDetails] = useState(() => milestoneDetails(original));
  const [error, setError] = useState('');
  const hasGoals = goals.length > 0;
  const range = milestoneDateBounds(goal ?? {}, milestoneId);
  const dueChanged = !editing || due !== (original?.due ?? '');
  const dateProblem = milestoneDateProblem(due, range, goal, original);
  const latestPlanDate = earliestDate(goalDate(due), goalDate(goal?.due));
  const datePlanProblem = milestonePlanDateProblem(details, latestPlanDate);
  const datePlanChanged = dueChanged || details.primaryDate !== (original?.primaryDate ?? '') || details.fallbackDate !== (original?.fallbackDate ?? '');
  const planError = datePlanChanged ? datePlanProblem : '';
  const fixedGoal = goal && (goalId != null || goals.length === 1);
  function patchDetails(key, value) {
    setDetails(current => ({ ...current, [key]: value }));
    setError('');
  }
  const selectGoal = next => {
    const parent = goals.find(item => String(item.id) === next);
    if (milestoneDateProblem(due, milestoneDateBounds(parent ?? {}), parent)) setDue('');
    setSelected(next);
    setError('');
  };
  const submit = event => {
    event.preventDefault();
    if (editing && !original) { setError('المرحلة غير متاحة.'); return; }
    if (!title.trim() || (hasGoals ? !goal : !goalTitle.trim())) { setError('أدخل اسم المرحلة واختر هدفها.'); return; }
    if (dueChanged && dateProblem || planError) return;
    const parent = goal ?? { id: id(), title: goalTitle.trim() };
    const stage = { ...original, ...milestoneDetails(details), id: original?.id ?? id(), title: title.trim(), ...(dueChanged && { due }) };
    setError(save({ ...parent, milestones: upsert(parent.milestones ?? [], stage) }) || '');
  };
  return <Sheet title={editing ? 'تعديل المرحلة' : 'مرحلة جديدة'} close={close} className="goal-sheet" onSubmit={submit}
 footer={
    <button type="submit" className="button button-primary" disabled={Boolean(dueChanged && dateProblem || planError || editing && !original)}><ActionIcon action="save" />حفظ المرحلة</button>
  }><div className="stack goal-form">
    {hasGoals ? fixedGoal ? <p className="muted" dir="auto">{goal.title}</p> :
      <TaskPicker label="الهدف" value={selected} placeholder="اختر هدفًا" onChange={selectGoal} options={pickerOptions(goals)} /> :
      <Field label="اسم الهدف"><input required autoFocus value={goalTitle} maxLength={100} onChange={event => { setGoalTitle(event.target.value); setError(''); }} /></Field>}
    <Field label="اسم المرحلة"><input required autoFocus={hasGoals} value={title} maxLength={90} onChange={event => { setTitle(event.target.value); setError(''); }} /></Field>
    <GoalDateField label="آخر موعد للمرحلة" value={due} {...(!dueChanged && dateProblem ? {} : range)} onChange={date => { setDue(date); setError(''); }} />
    <details className="goal-form-details">
      <summary>دليل الاكتمال ومواعيد التخطيط</summary>
      <div className="stack">
        <Field label="دليل اكتمال المرحلة"><textarea rows={2} dir="auto" maxLength={500} value={details.completionEvidence}
          onChange={event => patchDetails('completionEvidence', event.target.value)} /></Field>
        <div className="task-field-pair">
          <GoalDateField label="موعد أساسي مقترح" value={details.primaryDate} max={datePlanProblem ? undefined : latestPlanDate}
            onChange={value => patchDetails('primaryDate', value)} />
          <GoalDateField label="موعد احتياطي مقترح" value={details.fallbackDate} max={datePlanProblem ? undefined : latestPlanDate}
            onChange={value => patchDetails('fallbackDate', value)} />
        </div>
      </div>
    </details>
    {(dueChanged && dateProblem || planError || error) && <p className="error" role="alert">{dueChanged && dateProblem || planError || error}</p>}
  </div></Sheet>;
}

const NEW = '__new__';

export function GoalForm({ original, close, save, work }) {
  const editing = original?.id != null;
  // Until the parent passes the whole profile as `work`, the goal's own placement still shows.
  const structure = useMemo(() => workStructure(work ?? { goals: original?.id != null ? [original] : [] }), [work, original]);
  const placed = editing ? structure.goals.find(item => String(item.id) === String(original.id)) ?? original : original ?? {};
  const [goalId] = useState(() => original?.id ?? id());
  const [title, setTitle] = useState(original?.title ?? '');
  const [due, setDue] = useState(original?.due ?? '');
  const [goalType, setGoalType] = useState(() => goalDetails(original).goalType || 'practical');
  const [domainId, setDomainId] = useState(() => String(placed.domainId ?? '') ||
    (placed.projectId ? structure.projects.find(item => item.id === String(placed.projectId))?.domainId ?? '' : '') ||
    (structure.domains.length ? '' : NEW));
  const [projectId, setProjectId] = useState(() => String(placed.projectId ?? '') || (structure.projects.length ? '' : NEW));
  const [newDomain, setNewDomain] = useState('');
  const [newProject, setNewProject] = useState('');
  const [details, setDetails] = useState(() => goalDetails(original));
  const [error, setError] = useState('');
  const domainGoal = isDomainGoalType(goalType);
  const stages = original?.milestones ?? [];
  const minimum = latestDate(goalDate(original?.startDate), ...stages.flatMap(stage => [goalDate(stage.startDate), goalDate(stage.due)]));
  const dueChanged = due !== (original?.due ?? '');
  const outside = minimum && goalDate(due) && due < minimum;
  const dateError = dueChanged && outside ? `اختر موعدًا في ${dateLabel(minimum, true)} أو بعده.` : '';
  const domainOptions = [...pickerOptions(structure.domains), { value: NEW, label: 'نوع جديد…' }];
  const projectOptions = [...structure.projects.map(project => ({ value: project.id, label: project.title,
    detail: structure.domains.find(item => item.id === project.domainId)?.title })), { value: NEW, label: 'فئة جديدة…' }];
  const clear = () => setError('');
  function patchDetails(key, value) {
    setDetails(current => ({ ...current, [key]: value }));
    clear();
  }
  function submit(event) {
    event.preventDefault();
    if (!title.trim()) { setError('أدخل اسم الهدف.'); return; }
    if (dateError) return;
    const choice = { goalType, due: editing && !dueChanged ? original.due : due,
      domainId: domainId === NEW ? '' : domainId, newDomain: domainId === NEW ? newDomain : '',
      projectId: projectId === NEW ? '' : projectId, newProject: projectId === NEW ? newProject : '' };
    const base = { ...original, successCriteria: details.successCriteria || undefined, minimumOutcome: details.minimumOutcome || undefined,
      goalPhase: details.goalPhase === 'active' ? undefined : details.goalPhase, id: goalId, title: title.trim(), milestones: stages };
    const { goal, error: problem } = placeGoalForSave(structure, base, choice);
    if (problem) { setError(problem); return; }
    setError(save(goal) || '');
  }
  return <Sheet title={editing ? 'تعديل الهدف' : 'هدف جديد'} close={close} className="goal-sheet" onSubmit={submit}
    footer={<button type="submit" className="button button-primary" disabled={Boolean(dateError)}><ActionIcon action="save" />حفظ الهدف</button>}>
    <div className="stack goal-form">
      <Field label="اسم الهدف"><input required autoFocus dir="auto" value={title} maxLength={100} onChange={event => { setTitle(event.target.value); clear(); }} /></Field>
      <div className="segments goal-type-choice" role="group" aria-label="نوع الهدف">
        {Object.entries(goalTypes).map(([value, label]) => <button key={value} type="button" aria-pressed={goalType === value}
          onClick={() => { setGoalType(value); clear(); }}>{label}</button>)}
      </div>
      <small className="muted goal-type-hint">{domainGoal ? 'يخص النوع كله وتشترك فيه كل فئاته.' : 'يخص فئة واحدة داخل النوع.'}</small>
      {domainGoal ? <>
        <TaskPicker label="النوع" value={domainId} placeholder="اختر النوع" options={domainOptions} onChange={value => { setDomainId(value); clear(); }} />
        {domainId === NEW && <Field label="اسم النوع الجديد"><input dir="auto" maxLength={100} value={newDomain} placeholder="مثل: هندسة البرمجيات أو الأدب"
          onChange={event => { setNewDomain(event.target.value); clear(); }} /></Field>}
      </> : <>
        <TaskPicker label="الفئة" value={projectId} placeholder="اختر الفئة" options={projectOptions} onChange={value => { setProjectId(value); clear(); }} />
        {projectId === NEW && <div className="task-field-pair">
          <Field label="اسم الفئة الجديدة"><input dir="auto" maxLength={100} value={newProject} placeholder="مثل: Skill Tree أو المؤامرة"
            onChange={event => { setNewProject(event.target.value); clear(); }} /></Field>
          <TaskPicker label="نوعها" value={domainId === NEW ? NEW : domainId} placeholder="بدون نوع"
            options={[{ value: '', label: 'بدون نوع' }, ...domainOptions]} onChange={value => { setDomainId(value); clear(); }} />
        </div>}
        {projectId === NEW && domainId === NEW && <Field label="اسم النوع الجديد"><input dir="auto" maxLength={100} value={newDomain}
          onChange={event => { setNewDomain(event.target.value); clear(); }} /></Field>}
      </>}
      <GoalDateField label="آخر موعد للهدف" required value={due} min={dueChanged || !outside ? minimum : undefined} onChange={date => { setDue(date); clear(); }} />
      <details className="goal-form-details">
        <summary>تفاصيل</summary>
        <div className="stack">
          <TaskPicker label="حالة الهدف" value={details.goalPhase} options={goalPhaseOptions} onChange={value => patchDetails('goalPhase', value)} />
          <Field label="مقياس النجاح"><textarea rows={2} dir="auto" maxLength={500} value={details.successCriteria}
            onChange={event => patchDetails('successCriteria', event.target.value)} /></Field>
          <Field label="الحد الأدنى للنتيجة"><textarea rows={2} dir="auto" maxLength={500} value={details.minimumOutcome}
            onChange={event => patchDetails('minimumOutcome', event.target.value)} /></Field>
        </div>
      </details>
      {(dateError || error) && <p className="error" role="alert">{dateError || error}</p>}
    </div>
  </Sheet>;
}
