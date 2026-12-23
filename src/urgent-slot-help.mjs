import { urgentCalendarTime } from './calendar-availability.mjs';
import { protectedBookingBlock, reviewTaskChange } from './schedule.mjs';

const dayEnd = 1440;
const overlaps = (range, block) => range.start < block.end && block.start < range.end;

export function firstFutureMinute(now, zone) {
  let minute;
  try {
    const clock = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const [hour, minutes] = clock.format(now).split(':').map(Number);
    minute = hour * 60 + minutes;
  } catch {
    minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  }
  return minute + Number(now.getUTCSeconds() > 0 || now.getUTCMilliseconds() > 0);
}

export function urgentSlotHelp(state, draft, review, now) {
  const slot = draft.urgentSlot;
  if (review?.task.reason !== 'urgent-slot' || !slot || !Number.isInteger(slot.start)) return null;
  const day = review.plan.days.find(entry => entry.date === slot.day);
  if (!day) return null;

  const done = Math.max(0, draft.doneMinutes ?? 0);
  const remaining = review.task.remaining;
  const start = slot.start + done;
  const requested = { start, end: start + remaining };
  const prayers = day.blocks.filter(protectedBookingBlock);
  const bookings = day.bookings.filter(part => String(part.taskId) !== String(draft.id));
  const prayer = prayers.find(block => overlaps(requested, block));
  const booking = bookings.find(part => overlaps(requested, part));
  const firstAvailable = day.date < review.plan.today ? dayEnd : day.date === review.plan.today ? firstFutureMinute(now, day.timeZone) : 0;
  const conflict = prayer ? { title: prayer.title, end: prayer.end } :
    booking ? { title: booking.taskTitle, end: booking.end } : null;
  const past = start < firstAvailable;
  const checked = { conflict, past, next: null };
  if (!remaining || day.date < review.task.earliest || day.date > (review.task.due ?? day.date)) return checked;

  const previous = review.plan.tasks[review.task.waitingOn?.taskId];
  const prerequisite = previous?.bookings.at(-1);
  if (prerequisite?.day > day.date) return checked;
  const next = Math.max(start, firstAvailable, prerequisite?.day === day.date ? prerequisite.end : 0);
  for (const window of urgentCalendarTime({ ...day, bookings }, next)) {
    if (window.end - window.start < remaining) continue;
    const proposal = { ...slot, start: window.start - done };
    const trial = reviewTaskChange(state, { ...draft, urgentSlot: proposal },
      { now, from: day.date, days: 1, includeAlternatives: false, deadlineForecast: false });
    if (!trial.conflict && !trial.task.unscheduled) return { ...checked, next: proposal };
  }
  return checked;
}
