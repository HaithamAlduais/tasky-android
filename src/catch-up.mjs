import { taskPriority } from './schedule.mjs';
import { categoriesForTask } from './task-links.mjs';

const sameId = (a, b) => String(a) === String(b);

export function catchUpFor(task, occurrenceDay, plan) {
  if (!task || task.completed || task.habit || task.urgentSlot?.allDay || task.repeat && !occurrenceDay) return null;
  const record = occurrenceDay ? task.occurrenceProgress?.[occurrenceDay] : task;
  const total = record?.estimateMinutes ?? task.minutes;
  const done = record?.doneMinutes ?? 0;
  const remaining = total - done;
  if (done <= 0 || remaining <= 0 || record?.completedDay) return null;
  const taskPlan = plan.tasks[task.id];
  const placement = occurrenceDay ? taskPlan?.occurrences?.[occurrenceDay] : taskPlan;
  return { task, occurrenceDay, total, done, remaining, placement };
}

export function todayCatchUp(state, plan) {
  const today = plan.days.find(day => day.date === plan.today);
  const tasks = new Map(state.tasks.map(task => [String(task.id), task]));
  for (const booking of today?.bookings ?? []) {
    const item = catchUpFor(tasks.get(String(booking.taskId)), booking.occurrenceDay, plan);
    if (item) return item;
  }
  for (const task of state.tasks) {
    const day = task.repeat ? plan.today : undefined;
    const item = catchUpFor(task, day, plan);
    const record = day ? task.occurrenceProgress?.[day] : task;
    if (item && record?.progressLog?.some(entry => entry.day === plan.today)) return item;
  }
  return null;
}

export function catchUpMoveIssue(item, state) {
  const { task, placement } = item;
  const focusing = sameId(state.activeFocus?.taskId, task.id) ||
    state.focusSession?.timers?.some(timer => sameId(timer.taskId, task.id));
  if (focusing || placement?.bookings.some(part => part.focusing)) return 'أوقف جلسة التركيز قبل تغيير الموعد.';
  if (task.repeat || task.calendarSlot || task.urgentSlot || task.approvedSlot || task.fixedDay ||
      taskPriority(task) === 0 || placement?.bookings.some(part => part.automaticReserve || part.fallback)) {
    return 'غيّر موعد هذه المهمة من خيارات الجدولة.';
  }
  return '';
}

export function catchUpSlots(item, plan) {
  const { task, remaining, done, placement } = item;
  const categories = new Set(categoriesForTask(task));
  const first = placement?.bookings[0];
  const earliest = first?.day ?? plan.today;
  const due = placement?.due ?? task.due;
  const slots = [];
  for (const day of plan.days) {
    if (day.closed || day.date < earliest || due && day.date > due ||
        day.conflicts?.some(item => item.reason === 'prayer-unavailable')) continue;
    for (const slot of day.free) {
      const end = slot.start + remaining;
      if (day.date === first?.day && slot.start <= first.start ||
          end > slot.end || end + done > 1440 || !slot.categoryIds.some(id => categories.has(String(id)))) continue;
      const block = day.blocks.find(block => sameId(block.id, slot.blockId) && !block.protected && !block.fallback &&
        block.start <= slot.start && end <= block.end);
      if (!block) continue;
      slots.push({ day: day.date, blockId: block.id, start: slot.start, end, title: block.title,
        offset: slot.start - (slot.anchorStart ?? block.anchorStart ?? block.start), categoryIds: slot.categoryIds, anchorBasis: block.anchorBasis });
    }
  }
  return slots;
}
