import { buildPlan, clockLabel, planDisplacements, reviewTaskChange, taskPriority } from './schedule.mjs';
import { dateLabel } from './state.mjs';
import { categoriesForTask, linksForTask, validTaskDate } from './task-links.mjs';
import { calendarEditSlot, canEditCalendarBooking } from './calendar-edit.mjs';
import { catchUpFor, catchUpMoveIssue, catchUpSlots } from './catch-up.mjs';
import { compareTaskImportance } from './task-priority.mjs';

const sameId = (a, b) => String(a) === String(b);
const firstBooking = projection => projection?.bookings[0];
const hasReservation = task => task.urgentSlot || task.calendarSlot || task.fixedDay;
const stop = message => ({ blocked: true, message });
const reviewMessages = {
  dependency: 'هذا الربط يتعارض مع اعتماد أو ترتيب مرحلة موجود.',
  assignment: 'وقت المرحلة أو الهدف لا يتّسع لهذه المهمة.',
  capacity: 'الوقت المتاح لا يكفي للحجز المقترح.',
};

export function canOrderTasksTogether(first, second, scope) {
  if (!first || !second || sameId(first.id, second.id)) return false;
  if (scope?.kind === 'category') {
    return categoriesForTask(first).includes(String(scope.id)) && categoriesForTask(second).includes(String(scope.id));
  }
  const firstGoals = linksForTask(first).map(link => link.goalId);
  const secondGoals = linksForTask(second).map(link => link.goalId);
  if (scope?.kind === 'goal') return firstGoals.includes(String(scope.id)) && secondGoals.includes(String(scope.id));
  if (scope?.kind === 'unlinked') return !firstGoals.length && !secondGoals.length;
  return !firstGoals.length && !secondGoals.length || firstGoals.some(goal => secondGoals.includes(goal));
}

export function reviewAgendaMove(state, move, options) {
  const { source: origin, target } = move;
  const catchUp = move.placement === 'catch-up';
  const placement = catchUp ? 'slot' : move.placement === 'slot' && target.kind === 'period' ? 'period' : move.placement;
  const source = state.tasks.find(task => sameId(task.id, origin.taskId));
  if (!source || source.completed || source.doneMinutes >= source.minutes) return stop('المهمة مكتملة أو غير موجودة.');
  if (state.activeFocus && sameId(state.activeFocus.taskId, source.id)) return stop('أوقف جلسة التركيز قبل نقل المهمة.');
  if (placement === 'calendar-move' || placement === 'calendar-resize') {
    return reviewCalendarEdit(state, source, origin, target, placement === 'calendar-resize', options);
  }
  const clock = { ...options, includeAlternatives: !catchUp && (placement === 'slot' || placement === 'assignment') };
  const previous = options.baseline ?? buildPlan(state, clock);
  const recovery = catchUp ? catchUpFor(source, origin.occurrenceDay, previous) : null;
  let recoverySlot;
  if (catchUp) {
    if (!recovery) return stop('تغيّر تقدّم المهمة. افتح تدارك الوقت من جديد.');
    const issue = catchUpMoveIssue(recovery, state);
    if (issue) return stop(issue);
    const chosen = target.calendarSlot;
    recoverySlot = catchUpSlots(recovery, previous).find(slot => slot.day === chosen?.day &&
      sameId(slot.blockId, chosen.blockId) && slot.start === chosen.start && slot.end === chosen.end);
    if (!recoverySlot) return stop('تغيّر الوقت المتاح. افتح تدارك الوقت لاختيار موعد جديد.');
  }
  const parent = state.tasks.find(task => sameId(task.id, target.taskId));
  if (parent && sameId(parent.id, source.id)) return stop('اختر مهمة أخرى.');
  const scopedOrder = Boolean(origin.orderScope) && (placement === 'before' || placement === 'after');
  if (!scopedOrder && (placement === 'before' || placement === 'after')) {
    if (!parent || parent.completed) return stop('اختر مهمة مفتوحة لتغيير الترتيب.');
    if (source.repeat || parent.repeat) return stop('عدّل موعد التكرار من خيارات المهمة.');
    if (hasReservation(source) || hasReservation(parent) || compareTaskImportance(source, parent) !== 0) {
      return stop('هذا الترتيب مقيد بحجز ثابت أو أولوية. يمكنك اختيار وقت متاح أو تعديل الأولوية.');
    }
    const ordered = state.tasks.filter(task => !sameId(task.id, source.id))
      .sort((a, b) => (previous.tasks[a.id]?.order ?? Infinity) - (previous.tasks[b.id]?.order ?? Infinity));
    const position = ordered.findIndex(task => sameId(task.id, parent.id)) + Number(placement === 'after');
    ordered.splice(position, 0, source);
    const ranks = new Map(ordered.map((task, index) => [task.id, index]));
    const tasks = state.tasks.map(task => task.agendaRank === ranks.get(task.id) ? task : { ...task, agendaRank: ranks.get(task.id) });
    const plan = buildPlan({ ...state, tasks }, clock);
    const a = firstBooking(plan.tasks[source.id]);
    const b = firstBooking(plan.tasks[parent.id]);
    const first = placement === 'before' ? a : b;
    const second = placement === 'before' ? b : a;
    if (a && b && first.startsAt >= second.startsAt ||
        (!a || !b) && (plan.tasks[source.id].order < plan.tasks[parent.id].order) !== (placement === 'before')) {
      return stop('موعد أو اعتماد موجود يحدد ترتيب هاتين المهمتين.');
    }
    const displaced = planDisplacements(tasks, previous, plan, null, { protectFlexible: true });
    return displaced.length ? stop(`سيفقد «${displaced[0].task.title}» جزءًا من وقتها المحجوز.`) :
      summarize(tasks, previous, plan, source, 'تغيير ترتيب المهمة', false);
  }

  let draft, title;
  let changed = source;
  if (placement === 'depends-on' || scopedOrder) {
    if (!parent || parent.completed || parent.doneMinutes >= parent.minutes) return stop('اختر مهمة مفتوحة أخرى للربط.');
    if (!canOrderTasksTogether(source, parent, origin.orderScope)) {
      const scope = origin.orderScope?.kind;
      return stop(scope === 'category' ? 'اختر مهمة في الفئة نفسها.' : scope === 'goal' ? 'اختر مهمة في الهدف نفسه.' :
        'لترتيب مهمتين من هدفين مختلفين، افتح الفئة المشتركة بينهما.');
    }
    if (scopedOrder && placement === 'before') changed = parent;
    const predecessor = changed === source ? parent : source;
    if (sameId(changed.dependsOn, predecessor.id)) return stop('هذا الترتيب محفوظ بالفعل.');
    if (state.activeFocus && sameId(state.activeFocus.taskId, changed.id)) return stop('أوقف جلسة التركيز قبل تغيير ترتيب المهمة.');
    draft = { ...changed, dependsOn: predecessor.id };
    title = changed.dependsOn ? `تغيير المهمة السابقة لـ «${changed.title}» إلى «${predecessor.title}»` :
      `«${changed.title}» بعد اكتمال «${predecessor.title}»`;
  } else if (placement === 'clear-dependency') {
    if (!source.dependsOn) return stop('هذه المهمة لا تنتظر مهمة أخرى.');
    draft = { ...source, dependsOn: '' };
    title = 'إلغاء ترتيب المهمة المرتبط';
  } else if (placement === 'assignment' || placement === 'link') {
    const goal = state.goals.find(item => sameId(item.id, target.goalId));
    const milestone = goal?.milestones?.find(item => sameId(item.id, target.milestoneId));
    if (!goal || target.milestoneId && !milestone) return stop('لم تعد هذه المرحلة متاحة.');
    const link = { goalId: goal.id, milestoneId: milestone?.id ?? '' };
    const links = linksForTask(source);
    const exists = links.some(item => sameId(item.goalId, link.goalId) && sameId(item.milestoneId, link.milestoneId));
    if (placement === 'link' && exists ||
        placement === 'assignment' && sameId(source.goalId, link.goalId) && sameId(source.milestoneId || '', link.milestoneId)) {
      return stop('هذه المهمة مرتبطة بهذا المكان بالفعل.');
    }
    draft = placement === 'link' ? { ...source, goalLinks: [...(source.goalLinks ?? []), link] } :
      { ...source, ...link, goalLinks: (source.goalLinks ?? []).filter(item =>
        !sameId(item.goalId, link.goalId) || !sameId(item.milestoneId, link.milestoneId)) };
    title = `${placement === 'link' ? 'ربط بـ' : 'نقل إلى'} «${milestone?.title ?? goal.title}»`;
  } else if (placement === 'postpone') {
    const day = target.day;
    if (!validTaskDate(day) || source.repeat || hasReservation(source) || source.approvedSlot || taskPriority(source) === 0) {
      return stop('غيّر هذا الحجز من خيارات الجدولة.');
    }
    const earliest = source.earliest && source.earliest > day ? source.earliest : day;
    draft = { ...source, earliest, preferredSlot: undefined };
    title = 'تأجيل المهمة';
  } else if (placement === 'slot' || placement === 'period') {
    const slot = recoverySlot ?? target.calendarSlot;
    if (!validTaskDate(slot?.day) || !Number.isInteger(slot.start) || !Number.isInteger(slot.end) ||
        slot.start >= slot.end || slot.end > 1440 || slot.start < 0 ||
        source.repeat || source.urgentSlot || source.fixedDay || taskPriority(source) === 0) {
      return stop('استخدم خيارات الجدولة لتغيير هذا الحجز أو التكرار.');
    }
    const allowed = slot.categoryIds ?? [];
    const category = categoriesForTask(source).find(id => !allowed.length || allowed.some(item => sameId(item, id)));
    if (!category) return stop('الفترة المختارة غير متاحة لفئة المهمة.');
    const remaining = previous.tasks[source.id]?.remaining ?? source.minutes;
    const fits = remaining <= slot.end - slot.start;
    if (!fits && source.contiguous) return stop('هذه المهمة لا تقبل التقسيم. اختر وقتًا أطول.');
    const offset = Number.isFinite(slot.offset) ? slot.offset - (source.doneMinutes ?? 0) : undefined;
    // Fixed bookings include the completed minutes in their offset and window.
    const exact = placement === 'slot' && fits;
    draft = { ...source, calendarSlot: exact ? {
      day: slot.day, blockId: slot.blockId, start: slot.start, end: slot.end + (source.doneMinutes ?? 0), offset,
      ...(slot.anchorBasis && { anchorBasis: slot.anchorBasis }),
    } : undefined, preferredSlot: exact ? undefined : { day: slot.day, blockId: slot.blockId } };
    title = exact ? 'حجز في الوقت المحدّد' : 'البدء في الفترة المختارة';
  } else return stop('اختر مكانًا للنقل.');

  const review = reviewTaskChange(state, draft, clock);
  if (review.conflict) {
    const affected = review.affected[0];
    return { ...stop(affected ? `سيفقد «${affected.title}» جزءًا من حجوزاتها.` : reviewMessages[review.conflict] ?? reviewMessages.capacity),
      alternatives: review.task.alternatives };
  }
  if (placement === 'postpone' && !review.task.bookings.length) return stop('لا يوجد وقت متاح بعد التأجيل ضمن موعد المهمة.');
  if (placement === 'slot' || placement === 'period') {
    const part = firstBooking(review.task);
    const slot = recoverySlot ?? target.calendarSlot;
    if (!part || part.day !== slot.day || !sameId(part.blockId, slot.blockId) ||
        part.start < slot.start || part.start >= slot.end || draft.calendarSlot && part.start !== slot.start ||
        review.task.unscheduled > (previous.tasks[source.id]?.unscheduled ?? 0)) {
      return { ...stop('تعذّر بدء المهمة في المكان المختار. اختر فترة أخرى.'), alternatives: review.task.alternatives };
    }
  }
  const scopedDependency = placement === 'depends-on' && Boolean(origin.orderScope);
  const result = summarize(state.tasks.map(task => task === changed ? draft : task), previous, review.plan, changed, title, !scopedDependency);
  if (catchUp) {
    if (review.task.unscheduled || result.sessions.length !== 1 || result.sessions[0].end !== recoverySlot.end) {
      return stop('الوقت المختار لا يتّسع لكل المدة المتبقية ضمن شروط المهمة.');
    }
    const before = previous.tasks[source.id]?.bookings ?? [];
    const details = { title: source.title, total: recovery.total, done: recovery.done, remaining: recovery.remaining, before,
      beforeUnplaced: recovery.placement?.unscheduled ?? recovery.remaining, due: review.task.due };
    const ripple = catchUpRipple(state.tasks, previous, review.plan, source.id);
    const signature = JSON.stringify([details, result.sessions, ripple]);
    return { ...result, title: 'معاينة التدارك', message: `حُفظ موعد التدارك · ${clockLabel(recoverySlot.start)}`,
      catchUp: details, catchUpSignature: signature, ripple, confirm: true };
  }
  return scopedDependency ? { ...result, message: `ستبدأ «${source.title}» بعد اكتمال «${parent.title}».` } : result;
}

function catchUpRipple(tasks, before, after, excluded) {
  const describe = bookings => (bookings ?? []).map(({ day, start, end, blockId, occurrenceDay }) => ({ day, start, end, blockId, occurrenceDay }));
  return tasks.flatMap(task => {
    if (sameId(task.id, excluded)) return [];
    const previous = describe(before.tasks[task.id]?.bookings);
    const current = describe(after.tasks[task.id]?.bookings);
    if (JSON.stringify(previous) === JSON.stringify(current)) return [];
    return [{ id: task.id, title: task.title, start: previous[0], next: current[0], previous, current }];
  });
}

function reviewCalendarEdit(state, source, origin, target, resize, options) {
  if (!validTaskDate(target.day) || !validTaskDate(origin.day) || !validTaskDate(options.from)) return stop('اختر يومًا في التقويم.');
  const lastDay = origin.day > target.day ? origin.day : target.day;
  const days = Math.ceil((Date.parse(lastDay) - Date.parse(options.from)) / 86400000) + 1;
  const clock = { ...options, baseline: undefined, days: Math.max(options.days ?? 1, days), includeAlternatives: false };
  const before = buildPlan(state, clock);
  const projection = before.tasks[source.id];
  if (!canEditCalendarBooking(source, projection, origin, before.today)) {
    return stop('تغيّر حجز المهمة أو يتكوّن من عدة جلسات. راجع الحجز من تفاصيل المهمة.');
  }
  const day = before.days.find(entry => entry.date === target.day);
  if (!day || day.date < before.today || resize && day.date !== origin.day) return stop('اختر وقتًا قادمًا في التقويم.');
  const checked = calendarEditSlot(day, { start: target.start, end: target.end }, projection.bookings[0], source, resize);
  if (checked.issue) return stop(checked.issue);
  const slot = checked.slot;
  const done = Number(source.doneMinutes) || 0;
  const duration = slot.end - slot.start;
  if (!resize && duration !== origin.end - origin.start) return stop('اختر وقتًا يتّسع لمدة المهمة.');
  if (resize && (duration + done > 1440 || duration + done < Number(source.minimumMinutes || 0))) {
    return stop('المدة الجديدة خارج حدود وقت المهمة.');
  }
  const draft = { ...source, ...(resize && { minutes: duration + done }), preferredSlot: undefined,
    calendarSlot: { ...slot, end: slot.end + done, offset: slot.offset - done } };
  const review = reviewTaskChange(state, draft, clock);
  const part = firstBooking(review.task);
  if (review.conflict) {
    const affected = review.affected[0];
    return stop(affected ? `سيفقد «${affected.title}» جزءًا من حجوزاتها.` : reviewMessages[review.conflict] ?? reviewMessages.capacity);
  }
  if (!part || part.day !== day.date || part.start !== slot.start || part.end !== slot.end || !sameId(part.blockId, slot.blockId)) {
    return stop('يتعذّر اعتماد الوقت المحدّد ضمن حدود المهمة أو ترتيب الاعتمادات.');
  }
  const title = resize ? 'تغيير مدة المهمة' : 'نقل موعد المهمة';
  const result = summarize(state.tasks.map(task => task === source ? draft : task), before, review.plan, source, title, false);
  return { ...result, confirm: result.ripple.length > 0 };
}

function summarize(tasks, before, after, source, title, confirm) {
  const beforePart = firstBooking(before.tasks[source.id]);
  const afterPart = firstBooking(after.tasks[source.id]);
  const ripple = tasks.flatMap(task => {
    if (task.id === source.id) return [];
    const start = firstBooking(before.tasks[task.id]);
    const next = firstBooking(after.tasks[task.id]);
    return start?.startsAt === next?.startsAt ? [] : [{ id: task.id, title: task.title, start, next }];
  });
  const sessions = after.tasks[source.id]?.bookings ?? [];
  const time = afterPart && (afterPart.day === beforePart?.day ? clockLabel(afterPart.start) :
    `${dateLabel(afterPart.day, true)} · ${clockLabel(afterPart.start)}`);
  const message = time && beforePart?.startsAt !== afterPart.startsAt ? `${title} · ${time}` : title;
  return { blocked: false, title, message, ripple, tasks, beforePart, afterPart, sessions, confirm };
}
