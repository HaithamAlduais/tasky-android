import { protectedWorshipBlock, taskPriority } from './schedule.mjs';
import { categoriesForTask } from './task-links.mjs';

const sameId = (first, second) => String(first) === String(second);
const overlaps = (first, second) => first.start < second.end && first.end > second.start;

export function sameCalendarBooking(first, second) {
  return first && second && sameId(first.taskId, second.taskId) && first.day === second.day &&
    first.start === second.start && first.end === second.end && sameId(first.blockId, second.blockId);
}

export function canEditCalendarBooking(task, projection, booking, today) {
  return Boolean(task && booking && booking.day >= today && !task.completed && !task.repeat && !task.habit &&
    !task.urgentSlot && !task.fixedDay && !task.approvedSlot && taskPriority(task) !== 0 &&
    projection?.bookings.length === 1 && !projection.unscheduled && sameCalendarBooking(booking, projection.bookings[0]) &&
    !booking.urgent && !booking.focusing && !booking.fallback && !booking.automaticReserve);
}

export function calendarEditSlot(day, range, origin, task, keepPeriod = false) {
  if (!day || !Number.isInteger(range.start) || !Number.isInteger(range.end) ||
      range.start < 0 || range.end > 1440 || range.start >= range.end) {
    return { issue: 'اختر مدة داخل اليوم.' };
  }
  if (day.blocks.some(block => protectedWorshipBlock(block) && overlaps(block, range))) {
    return { issue: 'هذا الوقت محجوز للصلاة أو محاسبة القيام.' };
  }
  if (day.bookings.some(part => !sameCalendarBooking(part, origin) && overlaps(part, range))) {
    return { issue: 'يتداخل الموعد مع مهمة محجوزة.' };
  }
  const categoryIds = categoriesForTask(task);
  const windows = day.free.filter(slot => slot.categoryIds.some(id => categoryIds.includes(String(id))));
  if (origin.day === day.date) windows.push(origin);
  const block = day.blocks.find(candidate => (!keepPeriod || sameId(candidate.id, origin.blockId)) &&
    !candidate.fallback && candidate.start <= range.start && range.end <= candidate.end &&
    coveredByWindows(range, windows.filter(slot => sameId(slot.blockId, candidate.id))));
  if (!block) return { issue: 'اختر وقتًا متاحًا في فترة تقبل فئة المهمة.' };
  return { slot: { day: day.date, ...range, blockId: block.id, anchorBasis: block.anchorBasis,
    offset: range.start - (block.anchorStart ?? block.start) } };
}

function coveredByWindows(range, windows) {
  let end = range.start;
  for (const window of windows.sort((first, second) => first.start - second.start)) {
    if (window.start > end) break;
    end = Math.max(end, window.end);
    if (end >= range.end) return true;
  }
  return false;
}
