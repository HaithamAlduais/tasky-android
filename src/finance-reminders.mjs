import { financeObligations } from './finance-ledger.mjs';
import { shiftDate, timestampForMinute, todayKey } from './schedule.mjs';

export const financeReminderTitle = 'دفعة مستحقة';
export const financeReceiptLifetime = 72 * 60 * 60_000;
const reminderGrace = 90_000;
const interval = 15;

function financeReviewTime(day, preferred, quiet, now) {
  const barriers = [...quiet, ...(day.blocks ?? []).filter(block =>
    block.protected || ['sleep', 'family', 'prayer'].includes(block.kind))];
  const nextTime = from => {
    for (let minute = from; minute < 1440;) {
      const blocker = barriers.find(item => item.start <= minute && minute < item.end);
      if (blocker) { minute = blocker.end; continue; }
      const at = timestampForMinute(day.date, minute, day.timeZone);
      if (at != null) return at;
      minute += 1;
    }
    return null;
  };
  const first = nextTime(preferred);
  if (first == null || first >= now - reminderGrace) return first;
  if (todayKey(now, day.timeZone) !== day.date) return null;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: day.timeZone, hour: '2-digit', minute: '2-digit', numberingSystem: 'latn', hourCycle: 'h23',
  });
  const [hour, minute] = clock.format(now).split(':').map(Number);
  const wall = hour * 60 + minute;
  const near = Math.max(preferred, Math.floor(wall / interval) * interval);
  const current = nextTime(near);
  return current != null && current >= now - reminderGrace ? current : nextTime(Math.ceil((wall + 1) / interval) * interval);
}

export function financeReviewSchedule(value, today, days, preferred, quiet, now) {
  const eligible = new Map(days.map(day => [day.date, day]));
  const due = new Map();
  const reviews = new Map();
  const oldest = shiftDate(today, -1);
  for (const entry of financeObligations(value, today, 30)) {
    if (entry.date < oldest || (entry.type !== 'debt' && (entry.kind !== 'expense' || entry.certainty !== 'confirmed'))) continue;
    if (!due.has(entry.date)) due.set(entry.date, []);
    due.get(entry.date).push(entry);
  }
  for (const [date, entries] of due) {
    for (const reviewDate of [date, shiftDate(date, 1)]) {
      const day = eligible.get(reviewDate);
      if (!day) continue;
      const at = financeReviewTime(day, preferred, quiet, now) ??
        (reviewDate !== date ? financeReviewTime(day, 0, quiet, now) : null);
      if (at == null) continue;
      const earlier = reviews.get(reviewDate);
      reviews.set(reviewDate, { at: Math.min(at, earlier?.at ?? at), dates: [...(earlier?.dates ?? []), date],
        entries: [...(earlier?.entries ?? []), ...entries] });
      break;
    }
  }
  return reviews;
}

export function unseenFinanceReminder(item, seen) {
  const dates = (item.financeDueDates ?? []).filter(date => !seen(date));
  if (!item.financeDueDates?.length || dates.length === item.financeDueDates.length) return item;
  if (dates.length) return { ...item, financeDueDates: dates,
    ...(item.route === 'finance' && { body: 'راجع الدفعات المفتوحة في المالية.' }) };
  if (item.route === 'finance') return null;
  return { ...item, kind: item.kindWithoutFinance, financeDueDates: [], body: item.bodyWithoutFinance };
}
