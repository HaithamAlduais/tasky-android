import {canonicalProject,keyFor} from '../v5/week.mjs';
import {v5Plan} from '../v5/connection.mjs';
import { reviewAgendaMove } from './agenda-move.mjs';
import { removeFocusTimer } from './focus-session.mjs';
import { buildInlineTask } from './inline-task.mjs';
import { taskLifeArea, validLifeArea } from './life-areas.mjs';
import { planningProfile, prepareProfile } from './profile.mjs';
import { buildPlan, canSetTaskDependency, planDisplacements, reviewTaskChange, taskPriority, timestampForMinute } from './schedule.mjs';
import { localDay } from './state.mjs';
import { detachCompletedGoalLinks, linksForTask, validTaskDate } from './task-links.mjs';
import { applyOccurrenceProgress, confirmProgress, setProgress } from './task-occurrences.mjs';
import { legacyTaskImportance, taskImportance, validImportance } from './task-priority.mjs';
import { learnDuration } from './duration-learning.mjs';
import { recordTaskHabit } from './task-habits.mjs';
import { milestoneDateBounds } from './task-links.mjs';
import { validGoalLifeArea } from './life-areas.mjs';
import { id as newRecordId } from './state.mjs';
import { isReducedDay, setReducedDay } from './reduced-day.mjs';

const fail = (code, error) => ({ ok: false, code, error });
const sameId = (first, second) => String(first) === String(second);
const estimate = (task, occurrenceDay) => task.occurrenceProgress?.[occurrenceDay]?.estimateMinutes ?? task.minutes;
const completed = (task, occurrenceDay) => task.completed || (occurrenceDay ?
  Boolean(task.occurrenceProgress?.[occurrenceDay]?.completedDay) : Boolean(task.completedDay));
const done = (task, occurrenceDay) => completed(task, occurrenceDay) ? estimate(task, occurrenceDay) :
  (occurrenceDay ? task.occurrenceProgress?.[occurrenceDay]?.doneMinutes : task.doneMinutes) ?? 0;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

// Optimistic tokens for the local profile, independent of property order and JSON round trips.
function fingerprint(value) {
  const data = new TextEncoder().encode(JSON.stringify(canonical(value)));
  let hash = 0xcbf29ce484222325n;
  for (const byte of data) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}

export const taskRecordVersion = task => `t1-${fingerprint(task)}`;

function clockFor(profile, now, days = 21) {
  const current = new Date(now);
  return { now: current, from: localDay(profile.settings, current), days };
}

function projectionFor(plan, taskId, occurrenceDay) {
  const task = plan.tasks[taskId];
  return occurrenceDay ? task?.occurrences?.[occurrenceDay] : task;
}

function planned(profile, clock) {
  if(profile.taskyPlan===5)return v5Plan(profile,clock.now,clock.from,clock.days);
  return buildPlan(planningProfile(profile, clock.from), clock);
}

export function recordTaskMinutes(task, occurrenceDay, absoluteMinutes, today, categoryId) {
  return occurrenceDay ? applyOccurrenceProgress(task, task, occurrenceDay, absoluteMinutes, today, confirmProgress, categoryId) :
    confirmProgress(task, setProgress(task, absoluteMinutes), today, categoryId);
}

function goalLinkProblem(profile, goalId, milestoneId) {
  const goal = (profile.goals ?? []).find(item => sameId(item.id, goalId));
  if (!goal) return 'الهدف غير موجود.';
  if (milestoneId != null && milestoneId !== '' && !(goal.milestones ?? []).some(stage => sameId(stage.id, milestoneId))) return 'المرحلة غير موجودة في هذا الهدف.';
  return '';
}

// The skill-tree fields of a task: the task it comes after, more goals it serves, and the weekdays it repeats on.
function withTreeFields(profile, task, { after, also, repeatDays, repeatUntil } = {}, clock) {
  const next = { ...task };
  if (after != null && after !== '') {
    const parent = profile.tasks.find(item => sameId(item.id, after));
    if (!parent || sameId(parent.id, task.id)) return fail('not-found', 'المهمة السابقة غير موجودة.');
    next.dependsOn = String(parent.id);
  } else if (after === null) next.dependsOn = '';
  if (also !== undefined) {
    if (!Array.isArray(also) || also.length > 5) return fail('invalid-goal', 'اختر حتى خمسة أهداف إضافية.');
    const extra = [];
    for (const link of also) {
      const problem = goalLinkProblem(profile, link?.goalId, link?.milestoneId);
      if (problem) return fail('invalid-goal', problem);
      extra.push({ goalId: String(link.goalId), milestoneId: link.milestoneId != null ? String(link.milestoneId) : '' });
    }
    const all = linksForTask({ ...next, goalLinks: [...(next.goalLinks ?? []), ...extra] });
    next.goalId = all[0]?.goalId ?? '';
    next.milestoneId = all[0]?.milestoneId ?? '';
    next.goalLinks = all.slice(1);
  }
  if (repeatDays !== undefined) {
    const days = [...new Set(Array.isArray(repeatDays) ? repeatDays : [])];
    if (!days.length || days.some(day => !Number.isInteger(day) || day < 0 || day > 6)) return fail('invalid-repeat', 'اختر أيام التكرار من ٠ (الأحد) إلى ٦ (السبت).');
    if (repeatUntil !== undefined && (!validTaskDate(repeatUntil) || repeatUntil < clock.from)) return fail('invalid-date', 'اختر نهاية تكرار صالحة ابتداءً من اليوم.');
    if (next.priority === 0 || next.fixedDay) return fail('invalid-repeat', 'المهمة العاجلة أو المثبّتة في يوم لا تتكرر.');
    next.repeat = { days: days.sort((a, b) => a - b), from: clock.from, ...(repeatUntil && { until: repeatUntil }) };
  } else if (repeatUntil !== undefined) return fail('invalid-repeat', 'حدّد أيام التكرار أولًا.');
  const others = profile.tasks.filter(item => !sameId(item.id, next.id));
  if (next.dependsOn && !canSetTaskDependency([...others, next], next.id, next.dependsOn, profile.goals ?? [])) {
    return fail('dependency-cycle', 'هذا الترتيب يجعل المهام تنتظر بعضها في دائرة؛ اختر مهمة سابقة أخرى.');
  }
  return { ok: true, task: next };
}

export function prepareInlineTaskAction(profile, input, context = {}, { now = new Date(), makeId } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !context || typeof context !== 'object') {
    return fail('invalid-task', 'أدخل معلومات صالحة للمهمة.');
  }
  const clock = { ...clockFor(profile, now), deadlineForecast: false };
  const { task, error } = buildInlineTask(profile, input, context, { now: clock.now, makeId });
  if (error) return fail('invalid-task', error);
  const { due, contiguous, fixedDay, lifeArea, relatedPersonId } = input;
  if (relatedPersonId !== undefined && !(profile.relationships ?? []).some(person => sameId(person.id, relatedPersonId))) {
    return fail('invalid-person', 'هذا الشخص غير موجود في قائمة العلاقات.');
  }
  if (due !== undefined && due !== '' && (!validTaskDate(due) || due < clock.from)) {
    return fail('invalid-date', 'اختر موعدًا نهائيًا صالحًا ابتداءً من اليوم.');
  }
  if (fixedDay !== undefined && fixedDay !== '' && (!validTaskDate(fixedDay) || fixedDay < clock.from || due && fixedDay > due)) {
    return fail('invalid-date', 'اختر يومًا صالحًا للمهمة ابتداءً من اليوم وقبل انتهاء موعدها.');
  }
  if (contiguous !== undefined && typeof contiguous !== 'boolean') return fail('invalid-task', 'اختر ما إذا كانت المهمة متصلة.');
  if (lifeArea !== undefined && lifeArea !== '' && !validLifeArea(lifeArea)) return fail('invalid-area', 'اختر مجالًا صالحًا للمهمة.');
  if (input.project && !task.goalId) task.project=canonicalProject(profile,input.project);
  if (due) task.due = due;
  if (fixedDay) task.fixedDay = fixedDay;
  if (contiguous !== undefined) task.contiguous = contiguous;
  if (lifeArea) task.lifeArea = lifeArea;
  if (relatedPersonId !== undefined) task.relatedPersonId = String(relatedPersonId);
  const tree = withTreeFields(profile, task, { after: input.after, also: context.goalLinks, repeatDays: input.repeatDays, repeatUntil: input.repeatUntil }, clock);
  if (!tree.ok) return tree;
  Object.assign(task, tree.task);
  if (due || contiguous || fixedDay) {
    const review = reviewTaskChange(planningProfile(profile, clock.from), task, clock);
    if (review.conflict) {
      return fail(review.conflict, review.affected.length ? `تضيّق هذه المهمة وقت «${review.affected[0].title}».` :
        'لا يتّسع الجدول لهذا الموعد أو لهذه المدة المتصلة. راجع تفاصيل الحجز.');
    }
  }
  const state = prepareProfile({ ...profile, tasks: [...profile.tasks, task] }, clock.now);
  const before = planned(profile, clock);
  const plan = planned(state, clock);
  const projection = projectionFor(plan, task.id);
  if (taskPriority(task) === 0 && (!projection?.bookings.length || projection.unscheduled > 0)) {
    return fail('capacity', 'لا يوجد وقت كافٍ لحجزها اليوم. عدّل المدة أو اختر أولوية أخرى.');
  }
  const affected = planDisplacements(profile.tasks, before, plan)[0];
  if (affected) return fail('displaced', `تضيّق هذه المهمة وقت «${affected.task.title}». جرّب مدة أقصر.`);
  return { ok: true, state, task, plan, projection };
}

function occurrenceProjection(profile, plan, taskId, day, clock) {
  if (day >= clock.from) return projectionFor(plan, taskId, day);
  const zone = profile.settings.overrides?.[day]?.location?.timeZone ?? profile.settings.location?.timeZone;
  const at = timestampForMinute(day, 0, zone);
  if (!Number.isFinite(at)) return undefined;
  const historical = planned(profile, { now: new Date(at), from: day, days: 1, deadlineForecast: false });
  return projectionFor(historical, taskId, day);
}

export function taskActionList(profile, { now = new Date(), query = '', days = 21, includeCompleted = false, occurrenceDay, lifeArea } = {}) {
  const clock = clockFor(profile, now, days);
  const plan = planned(profile, clock);
  const name = String(query).trim().toLocaleLowerCase();
  const summaries = [];
  for (const task of profile.tasks) {
    if (name && !task.title?.toLocaleLowerCase().includes(name)) continue;
    const area = taskLifeArea(task, profile.goals);
    if (lifeArea && area !== lifeArea) continue;
    const projection = projectionFor(plan, task.id);
    const repeating = Boolean(task.repeat?.days?.length);
    const instances = Object.entries(projection?.occurrences ?? {});
    const next = instances.find(([date]) => done(task, date) < estimate(task, date))?.[0];
    const day = repeating ? occurrenceDay ?? next ?? (includeCompleted ? instances[0]?.[0] : undefined) : undefined;
    const instance = day && validTaskDate(day) ? occurrenceProjection(profile, plan, task.id, day, clock) : null;
    if (repeating && !instance || !repeating && occurrenceDay || (!includeCompleted && done(task, day) >= estimate(task, day))) continue;
    const selected = instance ?? projection;
    summaries.push({
      id: task.id, title: task.title, version: taskRecordVersion(task), occurrenceDay: day,
      minutes: estimate(task, day), done: done(task, day), remaining: selected?.remaining ?? Math.max(0, estimate(task, day) - done(task, day)),
      categoryId: task.categoryId, goalId: task.goalId, milestoneId: task.milestoneId, priority: taskPriority(task), importance: taskImportance(task), lifeArea: area,
      due: selected?.due ?? task.due, fixedDay: task.fixedDay, contiguous: Boolean(task.contiguous),
      bookings: selected?.bookings ?? [], unplanned: selected?.unscheduled, reason: selected?.reason,
    });
  }
  return summaries;
}

function selectedRecord(profile, command) {
  const task = profile.tasks.find(item => sameId(item.id, command.taskId));
  if (!task) return fail('not-found', 'لم تعد المهمة موجودة.');
  if (command.expectedVersion !== taskRecordVersion(task)) return fail('stale-task', 'تغيّرت المهمة. راجع حالتها الحالية قبل المتابعة.');
  return { task };
}

const editableTaskFields = ['title', 'minutes', 'priority', 'importance', 'due'];
const treeEditFields = ['after', 'alsoGoal'];

function editAction(profile, command, clock) {
  const selection = selectedRecord(profile, command);
  if (selection.error) return selection;
  const { task } = selection;
  const patch = command.patch;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(key => !editableTaskFields.includes(key) && !treeEditFields.includes(key))) {
    return fail('invalid-edit', 'اختر حقول التعديل المتاحة للمهمة.');
  }
  const { after, alsoGoal, ...plain } = patch;
  const treeOnly = !Object.keys(plain).length && (after !== undefined || alsoGoal !== undefined);
  if (task.habit || Object.hasOwn(command, 'occurrenceDay') || task.repeat?.days?.length && !treeOnly) {
    return fail('unsupported-edit', 'عدّل العادة أو سلسلة التكرار من شاشة المهمة.');
  }
  if (treeOnly) return treeEditAction(profile, task, { after, alsoGoal }, clock);
  if (after !== undefined || alsoGoal !== undefined) return fail('invalid-edit', 'عدّل ترتيب المهمة أو أهدافها في طلب مستقل عن باقي الحقول.');

  const values = { ...plain };
  if (Object.hasOwn(values, 'title')) {
    if (typeof values.title !== 'string' || !values.title.trim() || values.title.trim().length > 120) {
      return fail('invalid-title', 'أدخل اسمًا للمهمة من ١ إلى ١٢٠ حرفًا.');
    }
    values.title = values.title.trim();
  }
  if (Object.hasOwn(values, 'minutes') && (!Number.isInteger(values.minutes) || values.minutes < 1 || values.minutes > 1440)) {
    return fail('invalid-minutes', 'أدخل مدة صحيحة للمهمة من دقيقة إلى ١٤٤٠ دقيقة.');
  }
  if (Object.hasOwn(values, 'priority') && (!Number.isInteger(values.priority) || values.priority < 1 || values.priority > 4)) {
    return fail('invalid-priority', 'اختر إحدى الأولويات المتاحة للمهمة.');
  }
  if (Object.hasOwn(values, 'importance') && !validImportance(values.importance)) {
    return fail('invalid-priority', 'اختر رقم أولوية من ١ إلى ٥.');
  }
  if (Object.hasOwn(values, 'priority') && !Object.hasOwn(values, 'importance') && validImportance(task.importance)) {
    values.importance = legacyTaskImportance(values.priority);
  }
  if (Object.hasOwn(values, 'due') && values.due !== null && (!validTaskDate(values.due) || values.due < clock.from)) {
    return fail('invalid-date', 'اختر موعدًا نهائيًا صالحًا ابتداءً من اليوم.');
  }

  const before = { title: task.title, minutes: task.minutes, priority: taskPriority(task), importance: taskImportance(task), due: task.due || null };
  const edits = editableTaskFields.flatMap(field => Object.hasOwn(values, field) && values[field] !== before[field] ?
    [{ field, before: before[field], after: values[field] }] : []);
  if (!edits.length) return fail('no-change', 'القيم المطلوبة مطابقة لتفاصيل المهمة.');
  const scheduling = edits.some(({ field }) => field !== 'title');
  if (scheduling && (completed(task) || taskPriority(task) === 0 || task.fixedDay || task.calendarSlot || task.urgentSlot || task.approvedSlot ||
      profile.activeFocus && sameId(profile.activeFocus.taskId, task.id) || profile.focusSession?.timers?.some(timer => sameId(timer.taskId, task.id)))) {
    return fail('protected-task', 'عدّل وقت المهمة المثبّتة أو النشطة أو المكتملة من شاشة المهمة.');
  }
  if (edits.some(({ field }) => field === 'minutes') && values.minutes <= done(task)) {
    return fail('progress-conflict', 'اجعل التقدير أكبر من الدقائق المسجّلة، أو سجّل إكمال المهمة من التطبيق.');
  }
  if (edits.some(({ field }) => field === 'minutes') && values.minutes < Number(task.minimumMinutes)) {
    return fail('minimum-conflict', 'التقدير أقصر من المدة الدنيا المحدّدة للمهمة.');
  }
  if (edits.some(({ field }) => field === 'minutes') && Number.isInteger(task.reducedPlanMinutes) && values.minutes < task.reducedPlanMinutes) {
    return fail('reduced-plan-conflict', 'التقدير أقصر من مدة الخطة المخفّفة المحدّدة للمهمة.');
  }

  const updated = { ...task };
  for (const { field, after } of edits) updated[field] = field === 'due' && after === null ? '' : after;
  if (scheduling) {
    const review = reviewTaskChange(planningProfile(profile, clock.from), updated, clock);
    if (review.conflict) return fail(review.conflict, review.affected.length ?
      `التعديل يضيّق وقت «${review.affected[0].title}». راجع الجدول من التطبيق.` :
      'لا يتّسع الجدول للتعديل. راجع وقت المهمة والمهام المرتبطة بها.');
  }
  const state = { ...profile, tasks: profile.tasks.map(item => item === task ? updated : item) };
  const plan = planned(state, clock);
  return { ok: true, state, task: updated, plan, projection: projectionFor(plan, task.id), edits };
}

// «after» and one more goal: where the task sits in the skill tree. Both change the order the planner books things in.
function treeEditAction(profile, task, { after, alsoGoal }, clock) {
  if (alsoGoal !== undefined && linksForTask(task).some(link => sameId(link.goalId, alsoGoal?.goalId) && sameId(link.milestoneId, alsoGoal?.milestoneId ?? ''))) {
    return fail('no-change', 'المهمة مرتبطة بهذا الهدف بالفعل.');
  }
  if (after !== undefined && String(after ?? '') === String(task.dependsOn ?? '')) return fail('no-change', 'المهمة في هذا الترتيب بالفعل.');
  const tree = withTreeFields(profile, task, { after, also: alsoGoal === undefined ? undefined : [alsoGoal] }, clock);
  if (!tree.ok) return tree;
  const updated = tree.task;
  if (!completed(task)) {
    const review = reviewTaskChange(planningProfile(profile, clock.from), updated, clock);
    if (review.conflict) return fail(review.conflict, review.affected.length ? `الترتيب الجديد يضيّق وقت «${review.affected[0].title}».` : 'لا يتّسع الجدول لهذا الترتيب.');
  }
  const edits = [
    ...(after !== undefined ? [{ field: 'after', before: task.dependsOn || null, after: updated.dependsOn || null }] : []),
    ...(alsoGoal !== undefined ? [{ field: 'goals', before: linksForTask(task), after: linksForTask(updated) }] : []),
  ];
  const state = { ...profile, tasks: profile.tasks.map(item => item === task ? updated : item) };
  const plan = planned(state, clock);
  return { ok: true, state, task: updated, plan, projection: projectionFor(plan, task.id), edits };
}

function progressAction(profile, command, clock) {
  const selection = selectedRecord(profile, command);
  if (selection.error) return selection;
  const { task } = selection;
  const { occurrenceDay, minutes, complete = false, measured = true } = command;
  if (!Number.isInteger(minutes) || minutes < 1) return fail('invalid-minutes', 'أدخل عددًا صحيحًا من الدقائق المنجزة.');
  if (typeof complete !== 'boolean' || typeof measured !== 'boolean') return fail('invalid-progress', 'طلب الإنجاز غير صالح.');
  if (task.habit || task.urgentSlot?.allDay) return fail('unsupported-progress', 'سجّل إنجاز هذا النوع من شاشة المهمة.');
  if (task.repeat?.days?.length) {
    if (!validTaskDate(occurrenceDay) || occurrenceDay > clock.from) return fail('invalid-occurrence', 'اختر تاريخًا صالحًا لتكرار المهمة حتى اليوم.');
    const before = planned(profile, clock);
    if (!occurrenceProjection(profile, before, task.id, occurrenceDay, clock)) return fail('invalid-occurrence', 'ليس للمهمة تكرار في هذا اليوم.');
  } else if (occurrenceDay !== undefined) return fail('invalid-occurrence', 'هذه المهمة غير متكررة.');
  const current = done(task, occurrenceDay);
  const planned_ = estimate(task, occurrenceDay);
  const loggedMinutes = complete ? planned_ - current : Math.min(minutes, planned_ - current);
  if (!Number.isFinite(loggedMinutes) || loggedMinutes < 1) return fail('already-completed', 'المهمة مكتملة بالفعل.');
  const active = profile.activeFocus;
  const isActive = active && sameId(active.taskId, task.id) && active.occurrenceDay === occurrenceDay;
  // Real minutes are kept apart from planned progress, so overruns and early finishes teach the next estimate.
  const actualBefore = occurrenceDay ? current : Number.isInteger(task.actualMinutes) ? task.actualMinutes : current;
  const actualMinutes = measured ? actualBefore + minutes : actualBefore + loggedMinutes;
  let next = recordTaskMinutes(task, occurrenceDay, current + loggedMinutes, clock.from, isActive ? active.categoryId : undefined);
  if (!occurrenceDay && measured) next = { ...next, actualMinutes };
  const finished = current + loggedMinutes >= planned_;
  const learn = finished && measured;
  const durationLearning = learn ? learnDuration(profile.durationLearning, {
    title: task.title, categoryId: task.categoryId, estimate: planned_, actual: actualMinutes,
  }) : profile.durationLearning;
  const state = { ...profile, tasks: profile.tasks.map(item => item === task ? next : item),
    activeFocus: isActive ? null : active, focusSession: removeFocusTimer(profile.focusSession, task.id, occurrenceDay),
    ...(durationLearning !== undefined && { durationLearning }) };
  const plan = planned(state, clock);
  return { ok: true, state, task: next, plan, projection: projectionFor(plan, task.id, occurrenceDay), occurrenceDay, loggedMinutes,
    ...(learn && { learned: { estimate: planned_, actual: actualMinutes, ratio: Math.round(actualMinutes / planned_ * 100) / 100 } }) };
}

function deferAction(profile, command, clock) {
  const selection = selectedRecord(profile, command);
  if (selection.error) return selection;
  const { task } = selection;
  if (!validTaskDate(command.day) || command.day < clock.from) return fail('invalid-date', 'اختر موعدًا للتأجيل ابتداءً من اليوم.');
  if (command.occurrenceDay !== undefined || task.repeat?.days?.length) return fail('protected-task', 'عدّل التكرار من خيارات الجدولة.');
  if (profile.focusSession?.timers?.some(timer => sameId(timer.taskId, task.id) && timer.occurrenceDay === command.occurrenceDay)) {
    return fail('move-blocked', 'أوقف جلسة التركيز قبل نقل المهمة.');
  }
  const reviewed = reviewAgendaMove(planningProfile(profile, clock.from), {
    source: { taskId: task.id }, target: { day: command.day }, placement: 'postpone',
  }, clock);
  if (reviewed.blocked) return fail('move-blocked', reviewed.message);
  const state = prepareProfile({ ...profile, tasks: reviewed.tasks }, clock.now);
  const updated = state.tasks.find(item => sameId(item.id, task.id));
  const plan = planned(state, clock);
  return { ok: true, state, task: updated, plan, projection: projectionFor(plan, task.id) };
}

const sameTitle = (first, second) => String(first ?? '').trim().toLocaleLowerCase() === String(second ?? '').trim().toLocaleLowerCase();

function goalAction(profile, command, clock, makeId) {
  const input = command.input;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('invalid-goal', 'أدخل معلومات صالحة للهدف.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 100) return fail('invalid-title', 'أدخل اسم الهدف في ١٠٠ حرف أو أقل.');
  if (input.due !== undefined && input.due !== '' && (!validTaskDate(input.due) || input.due < clock.from)) {
    return fail('invalid-date', 'اختر موعدًا للهدف ابتداءً من اليوم.');
  }
  if (input.lifeArea !== undefined && input.lifeArea !== '' && !validGoalLifeArea(input.lifeArea)) {
    return fail('invalid-area', 'مجال الهدف يكون العمل أو العلم.');
  }
  const goals = profile.goals ?? [];
  if (goals.some(goal => goal.goalPhase !== 'complete' && sameTitle(goal.title, title))) return fail('duplicate-goal', 'يوجد هدف مفتوح بالاسم نفسه.');
  const goalId = String((makeId ?? newRecordId)());
  if (!goalId || goals.some(goal => sameId(goal.id, goalId))) return fail('invalid-goal', 'تعذّر إنشاء معرّف الهدف.');
  const milestones = [];
  for (const name of input.milestones ?? []) {
    const stage = typeof name === 'string' ? name.trim() : '';
    if (!stage || stage.length > 90) return fail('invalid-title', 'أدخل اسم كل مرحلة في ٩٠ حرفًا أو أقل.');
    milestones.push({ id: `${goalId}-m${milestones.length + 1}`, title: stage });
  }
  const goal = { id: goalId, title, milestones, ...(input.project&&{project:canonicalProject(profile,input.project)}), goalPhase: 'active', createdAt: clock.now.getTime(),
    ...(input.due && { due: input.due }), ...(input.lifeArea && { lifeArea: input.lifeArea }) };
  const state = prepareProfile({ ...profile, goals: [...goals, goal] }, clock.now);
  return { ok: true, state, goal, plan: planned(state, clock) };
}

function milestoneAction(profile, command, clock, makeId) {
  const input = command.input;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('invalid-milestone', 'أدخل معلومات صالحة للمرحلة.');
  const goal = (profile.goals ?? []).find(item => sameId(item.id, input.goalId));
  if (!goal) return fail('not-found', 'الهدف غير موجود.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 90) return fail('invalid-title', 'أدخل اسم المرحلة في ٩٠ حرفًا أو أقل.');
  if ((goal.milestones ?? []).some(stage => sameTitle(stage.title, title))) return fail('duplicate-milestone', 'للهدف مرحلة بالاسم نفسه.');
  if (input.due !== undefined && input.due !== '') {
    const bounds = milestoneDateBounds(goal);
    if (!validTaskDate(input.due) || input.due < clock.from || bounds.max && input.due > bounds.max || bounds.min && input.due < bounds.min) {
      return fail('invalid-date', 'اختر موعدًا للمرحلة داخل نافذة الهدف وابتداءً من اليوم.');
    }
  }
  const stageId = String((makeId ?? newRecordId)());
  if (!stageId || (goal.milestones ?? []).some(stage => sameId(stage.id, stageId))) return fail('invalid-milestone', 'تعذّر إنشاء معرّف المرحلة.');
  const milestone = { id: stageId, title, ...(input.due && { due: input.due }) };
  const updated = { ...goal, milestones: [...(goal.milestones ?? []), milestone] };
  const state = prepareProfile({ ...profile, goals: profile.goals.map(item => item === goal ? updated : item) }, clock.now);
  return { ok: true, state, goal: updated, milestone, plan: planned(state, clock) };
}

function habitAction(profile, command, clock) {
  const task = profile.tasks.find(item => sameId(item.id, command.taskId));
  if (!task?.habit) return fail('not-found', 'العادة غير موجودة.');
  if (command.expectedVersion !== undefined && command.expectedVersion !== taskRecordVersion(task)) {
    return fail('stale-task', 'تغيّرت العادة. راجع حالتها الحالية قبل المتابعة.');
  }
  const day = command.day ?? clock.from;
  if (!['toggle', 'add', 'undo', 'rest', 'confirm'].includes(command.action ?? 'toggle')) return fail('invalid-habit', 'إجراء العادة غير معروف.');
  let next;
  try {
    next = recordTaskHabit(task, { day, today: clock.from, type: command.action ?? 'toggle', amount: command.amount, goals: profile.goals });
  } catch (error) {
    return fail('invalid-habit', error.message);
  }
  const state = { ...profile, tasks: profile.tasks.map(item => item === task ? next : item) };
  const plan = planned(state, clock);
  return { ok: true, state, task: next, plan, projection: projectionFor(plan, task.id, day), occurrenceDay: day };
}

// «يوم مخفّف»: the scheduler books every task's minimum share on that day (No Zero).
function reducedDayAction(profile, command, clock) {
  const { day, reduced } = command;
  if (!validTaskDate(day) || day < clock.from) return fail('invalid-date', 'اختر اليوم أو يومًا قادمًا.');
  if (typeof reduced !== 'boolean') return fail('invalid-request', 'حدّد تفعيل اليوم المخفّف أو إلغاءه.');
  if (isReducedDay(profile, day) === reduced) return fail('no-change', reduced ? 'هذا اليوم مخفّف بالفعل.' : 'هذا اليوم ليس مخفّفًا.');
  const state = setReducedDay(profile, day, reduced);
  return { ok: true, state, plan: planned(state, clock), reducedDay: { day, reduced } };
}

// Delete a task, or only one day of a repeating task (it is skipped that day), with the same rules as the app's delete.
function deleteAction(profile, command, clock) {
  const selection = selectedRecord(profile, command);
  if (selection.error) return selection;
  const { task } = selection;
  const dependent = profile.tasks.find(item => String(item.dependsOn ?? '') === String(task.id) && !sameId(item.id, task.id));
  if (dependent) return fail('has-dependent', `غيّر علاقة «${dependent.title}» قبل حذف المهمة السابقة لها.`);
  const day = command.occurrenceDay;
  let state;
  if (day) {
    if (!task.repeat) return fail('invalid-occurrence', 'هذه المهمة لا تتكرر؛ احذفها كلها بلا تاريخ.');
    if (!validTaskDate(day) || day < clock.from) return fail('invalid-date', 'اختر اليوم أو يومًا قادمًا.');
    if (task.skippedOccurrences?.includes(day)) return fail('no-change', 'هذا اليوم محذوف من التكرار بالفعل.');
    const { [day]: _record, ...occurrenceProgress } = task.occurrenceProgress ?? {};
    const next = { ...task, skippedOccurrences: [...(task.skippedOccurrences ?? []), day], occurrenceProgress,
      ...(task.habitLogs && { habitLogs: task.habitLogs.filter(log => log.day !== day) }) };
    state = { ...profile, tasks: profile.tasks.map(item => item === task ? next : item),
      focusSession: removeFocusTimer(profile.focusSession, task.id, day) };
  } else {
    state = { ...profile, tasks: profile.tasks.filter(item => item !== task),
      ...(profile.activeFocus && sameId(profile.activeFocus.taskId, task.id) && { activeFocus: null }),
      focusSession: removeFocusTimer(profile.focusSession, task.id) };
  }
  if (state.focusSession === undefined) delete state.focusSession;
  return { ok: true, state, plan: planned(state, clock), task, occurrenceDay: day, deleted: { kind: 'task', id: task.id, title: task.title, occurrenceDay: day } };
}

// Delete a goal or one milestone. Like the app: refused while an unfinished task is still linked to it.
function deleteGoalAction(profile, command, clock) {
  const goal = (profile.goals ?? []).find(item => sameId(item.id, command.goalId));
  if (!goal) return fail('not-found', 'لم يعد الهدف موجودًا.');
  const stage = command.milestoneId == null ? null : (goal.milestones ?? []).find(item => sameId(item.id, command.milestoneId));
  if (command.milestoneId != null && !stage) return fail('not-found', 'لم تعد المرحلة موجودة.');
  const change = detachCompletedGoalLinks(profile.tasks, goal.id, stage?.id);
  if (change.blocked) return fail('linked-task', `أزل ارتباط «${change.blocked.title}» ${stage ? 'بالمرحلة' : 'بالهدف'} أو أنهِها قبل الحذف.`);
  const goals = stage ? profile.goals.map(item => item === goal ? { ...item, milestones: item.milestones.filter(entry => entry !== stage) } : item) :
    profile.goals.filter(item => item !== goal);
  const state = { ...profile, tasks: change.tasks, goals };
  return { ok: true, state, plan: planned(state, clock),
    deleted: stage ? { kind: 'milestone', id: stage.id, goalId: goal.id, title: stage.title } : { kind: 'goal', id: goal.id, title: goal.title } };
}

// A whole road to a goal in one approval: new milestones in order, tasks inside them (with «after», repeats and extra goals),
// and existing tasks linked to it. Every task goes through the same checks as a single creation; one failure refuses it all.
function planGoalAction(profile, command, clock, makeId) {
  const goal = (profile.goals ?? []).find(item => sameId(item.id, command.goalId));
  if (!goal) return fail('not-found', 'الهدف غير موجود.');
  const newStages = command.milestones ?? [];
  const newTasks = command.tasks ?? [];
  const links = command.link ?? [];
  if (!Array.isArray(newStages) || !Array.isArray(newTasks) || !Array.isArray(links) || newStages.length > 8 || newTasks.length > 30 || links.length > 10) {
    return fail('invalid-plan', 'الخطة تكون حتى ٨ مراحل و٣٠ مهمة و١٠ روابط.');
  }
  if (!newStages.length && !newTasks.length && !links.length) return fail('invalid-plan', 'الخطة فارغة.');
  const base = String((makeId ?? newRecordId)());
  const stages = [];
  for (const [index, stage] of newStages.entries()) {
    const title = typeof stage?.title === 'string' ? stage.title.trim() : '';
    if (!title || title.length > 90) return fail('invalid-title', 'أدخل اسم كل مرحلة في ٩٠ حرفًا أو أقل.');
    if ([...(goal.milestones ?? []), ...stages].some(item => sameTitle(item.title, title))) return fail('duplicate-milestone', `للهدف مرحلة باسم «${title}».`);
    if (stage.due !== undefined && (!validTaskDate(stage.due) || stage.due < clock.from || goal.due && stage.due > goal.due)) {
      return fail('invalid-date', `اختر موعدًا للمرحلة «${title}» داخل نافذة الهدف وابتداءً من اليوم.`);
    }
    stages.push({ id: `${base}-m${index + 1}`, title, ...(stage.due && { due: stage.due }) });
  }
  const updatedGoal = { ...goal, milestones: [...(goal.milestones ?? []), ...stages] };
  let state = { ...profile, goals: profile.goals.map(item => item === goal ? updatedGoal : item) };
  const stageFor = item => item.milestone != null ? stages[item.milestone]?.id : item.milestoneId;
  const created = [];
  for (const [index, item] of newTasks.entries()) {
    if (item?.milestone != null && !stages[item.milestone]) return fail('invalid-plan', `المهمة ${index + 1} تشير إلى مرحلة غير موجودة في الخطة.`);
    if (item?.after != null && (!Number.isInteger(item.after) || item.after < 0 || item.after >= index)) {
      return fail('invalid-plan', `المهمة ${index + 1} تأتي بعد مهمة لم تُذكر قبلها في الخطة.`);
    }
    const milestoneId = stageFor(item);
    const after = item.after != null ? created[item.after].id : item.afterTaskId;
    const input = { title: item.title, minutes: item.minutes, ...(item.importance && { importance: item.importance }),
      ...(after != null && { after }), ...(item.repeatDays && { repeatDays: item.repeatDays }), ...(item.repeatUntil && { repeatUntil: item.repeatUntil }) };
    const context = { goalId: goal.id, ...(milestoneId != null && { milestoneId }), ...(item.also && { goalLinks: item.also }) };
    const result = prepareInlineTaskAction(state, input, context, { now: clock.now, makeId: () => `${base}-t${index + 1}` });
    if (!result.ok) return fail(result.code, `«${item.title ?? `المهمة ${index + 1}`}»: ${result.error}`);
    state = result.state;
    created.push(result.task);
  }
  const linked = [];
  for (const link of links) {
    const task = state.tasks.find(item => sameId(item.id, link?.taskId));
    if (!task) return fail('not-found', 'مهمة للربط غير موجودة.');
    const milestoneId = link.milestone != null ? stages[link.milestone]?.id : link.milestoneId;
    if (link.milestone != null && !milestoneId) return fail('invalid-plan', 'رابط يشير إلى مرحلة غير موجودة في الخطة.');
    if (linksForTask(task).some(entry => sameId(entry.goalId, goal.id))) return fail('no-change', `«${task.title}» مرتبطة بهذا الهدف بالفعل.`);
    const tree = withTreeFields(state, task, { also: [{ goalId: goal.id, ...(milestoneId != null && { milestoneId }) }] }, clock);
    if (!tree.ok) return tree;
    state = { ...state, tasks: state.tasks.map(item => item === task ? tree.task : item) };
    linked.push(tree.task);
  }
  state = prepareProfile(state, clock.now);
  return { ok: true, state, goal: state.goals.find(item => sameId(item.id, goal.id)), plan: planned(state, clock),
    planned: { milestones: stages, tasks: created, linked } };
}

function quickCreate(profile,command,now,makeId){
  const {input}=command;
  if(!input?.goalTitle&&!input?.milestoneTitle)return prepareInlineTaskAction(profile,input,command.context,{now,makeId});
  const context={...command.context};
  const id=String((makeId??newRecordId)());
  const clock=clockFor(profile,now);
  let state=profile;
  if(input.goalTitle){
    if(context.goalId!=null)return fail('invalid-goal','حدّد اسم الهدف أو معرّفه.');
    const matches=(profile.goals||[]).filter(g=>g.goalPhase!=='complete'&&keyFor(g.title)===keyFor(input.goalTitle)&&(!input.project||keyFor(g.project)===keyFor(input.project)));
    if(matches.length>1)return fail('ambiguous-goal','اختر الهدف بالمعرّف.');
    if(matches.length)context.goalId=matches[0].id;
    else {
      const goal=goalAction(state,{input:{title:input.goalTitle,project:input.project,lifeArea:input.lifeArea||'work'}},clock,()=>id+'-g');
      if(!goal.ok)return goal;
      state=goal.state;context.goalId=goal.goal.id;
    }
  }
  if(input.milestoneTitle){
    const goal=state.goals.find(g=>sameId(g.id,context.goalId));
    if(!goal||context.milestoneId!=null)return fail('invalid-milestone','اختر هدفًا للمرحلة.');
    const matches=(goal.milestones||[]).filter(m=>keyFor(m.title)===keyFor(input.milestoneTitle));
    if(matches.length>1)return fail('ambiguous-milestone','اختر المرحلة بالمعرّف.');
    if(matches.length)context.milestoneId=matches[0].id;
    else {
      const stage=milestoneAction(state,{input:{goalId:goal.id,title:input.milestoneTitle}},clock,()=>id+'-m');
      if(!stage.ok)return stage;
      state=stage.state;context.milestoneId=stage.milestone.id;
    }
  }
  return prepareInlineTaskAction(state,input,context,{now,makeId:()=>id});
}

const commandTypes = ['create', 'edit', 'progress', 'defer', 'create-goal', 'create-milestone', 'log-habit', 'reduced-day', 'delete', 'delete-goal', 'plan-goal'];

export function prepareTaskAction(profile, command, { now = new Date(), makeId } = {}) {
  if (!command || !commandTypes.includes(command.type) ||
      typeof command.requestId !== 'string' || !command.requestId.trim() || command.requestId.length > 128) {
    return fail('invalid-request', 'الطلب أو معرّفه غير صالح.');
  }
  const key = command.requestId;
  const signature = fingerprint(command);
  const receipts = profile.taskActionReceipts ?? {};
  const clock = clockFor(profile, now);
  if (Object.hasOwn(receipts, key)) {
    const receipt = receipts[key];
    if (receipt.signature !== signature) return fail('request-conflict', 'معرّف الطلب مستخدم لعملية أخرى.');
    const task = receipt.taskId == null ? null : profile.tasks.find(item => sameId(item.id, receipt.taskId)) ?? null;
    const goal = receipt.goalId == null ? undefined : (profile.goals ?? []).find(item => sameId(item.id, receipt.goalId)) ?? null;
    const plan = planned(profile, clock);
    return { ok: true, replayed: true, state: profile, task, plan, ...(goal !== undefined && { goal }),
      projection: task ? projectionFor(plan, task.id, receipt.occurrenceDay) : null,
      occurrenceDay: receipt.occurrenceDay, loggedMinutes: receipt.loggedMinutes };
  }
  const result = command.type === 'create' ? quickCreate(profile, command, clock.now, makeId) :
    command.type === 'edit' ? editAction(profile, command, clock) :
    command.type === 'progress' ? progressAction(profile, command, clock) :
    command.type === 'create-goal' ? goalAction(profile, command, clock, makeId) :
    command.type === 'create-milestone' ? milestoneAction(profile, command, clock, makeId) :
    command.type === 'log-habit' ? habitAction(profile, command, clock) :
    command.type === 'reduced-day' ? reducedDayAction(profile, command, clock) :
    command.type === 'delete' ? deleteAction(profile, command, clock) :
    command.type === 'delete-goal' ? deleteGoalAction(profile, command, clock) :
    command.type === 'plan-goal' ? planGoalAction(profile, command, clock, makeId) : deferAction(profile, command, clock);
  if (!result.ok) return result;
  const receipt = { signature, taskId: result.task?.id, goalId: result.goal?.id, milestoneId: result.milestone?.id,
    occurrenceDay: result.occurrenceDay, loggedMinutes: result.loggedMinutes };
  return { ...result, replayed: false, state: { ...result.state, taskActionReceipts: { ...receipts, [key]: receipt } } };
}
