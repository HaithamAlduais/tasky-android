// «هل أقدر أطلع الليلة الساعة ٩؟» and «متى أقدر …؟» answered from the real plan. Read-only: nothing here changes state.
import { planningProfile } from './profile.mjs';
import { buildPlan, clockLabel, protectedWorshipBlock, shiftDate } from './schedule.mjs';
import { localDay } from './state.mjs';

const dayMinutes = 1440;
const startStamp = day => Date.parse(`${day}T00:00:00Z`);
const daysBetween = (from, to) => Math.round((startStamp(to) - startStamp(from)) / 86_400_000);
const overlap = (first, second) => Math.max(0, Math.min(first.end, second.end) - Math.max(first.start, second.start));

function minuteNow(profile, now, day) {
  const zone = profile.settings?.overrides?.[day]?.location?.timeZone ?? profile.settings?.location?.timeZone ?? 'UTC';
  try {
    const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(now).split(':').map(Number);
    return hour * 60 + minute;
  } catch { return now.getUTCHours() * 60 + now.getUTCMinutes(); }
}

/** One plan covering today through the asked day (and the next morning, for windows that cross midnight). */
export function availabilityPlan(profile, now, through) {
  const today = localDay(profile.settings, now);
  const days = Math.max(1, Math.min(22, daysBetween(today, through ?? today) + 2));
  return { today, plan: buildPlan(planningProfile(profile, today), { now, from: today, days }) };
}

function blockKind(block) {
  if (protectedWorshipBlock(block)) return 'prayer';
  if (block.nightPhase === 'sleep' || block.kind === 'sleep') return 'sleep';
  // The first half of the night («العلاقات والراحة») is the owner's time for family, relatives and friends.
  if (block.kind === 'family' && block.nightPhase === 'relationships') return 'relationships';
  if (block.kind === 'family') return 'family';
  if (['work', 'commute', 'study'].includes(block.kind)) return 'work';
  if (['meal', 'training'].includes(block.kind)) return 'routine';
  return 'free';
}

const hardKinds = new Set(['prayer', 'family', 'sleep']);

/** Splits a window into per-day pieces (a 21:00–01:00 outing touches tonight and tomorrow morning). */
function pieces(day, start, minutes) {
  const parts = [];
  let current = day;
  let from = start;
  let left = minutes;
  while (left > 0) {
    const end = Math.min(dayMinutes, from + left);
    parts.push({ day: current, start: from, end });
    left -= end - from;
    current = shiftDate(current, 1);
    from = 0;
  }
  return parts;
}

function spareBefore(plan, due, window) {
  let total = 0;
  for (const entry of plan.days) {
    if (entry.date > due) continue;
    for (const slot of entry.free ?? []) {
      const cut = window.filter(part => part.day === entry.date).reduce((sum, part) => sum + overlap(slot, part), 0);
      total += Math.max(0, slot.end - slot.start - cut);
    }
  }
  return total;
}

function windowReport(plan, parts, { nowDay, nowMinute }) {
  const conflicts = [];
  const tasks = new Map();
  let relationships = 0;
  for (const part of parts) {
    const entry = plan.days.find(item => item.date === part.day);
    if (!entry) return { outside: true };
    for (const block of entry.blocks) {
      const minutes = overlap(block, part);
      if (!minutes) continue;
      const kind = blockKind(block);
      if (kind === 'relationships') relationships += minutes;
      if (kind === 'free' || kind === 'relationships') continue;
      conflicts.push({ kind, title: block.title, day: part.day, start: Math.max(block.start, part.start), end: Math.min(block.end, part.end),
        hard: hardKinds.has(kind) });
    }
    for (const booking of entry.bookings) {
      const minutes = overlap(booking, part);
      if (!minutes || booking.taskId == null) continue;
      const key = String(booking.taskId);
      const row = tasks.get(key) ?? { taskId: booking.taskId, title: booking.taskTitle ?? booking.title, minutes: 0, day: part.day, start: booking.start };
      row.minutes += minutes;
      tasks.set(key, row);
    }
  }
  const past = parts[0].day < nowDay || parts[0].day === nowDay && parts[0].start < nowMinute;
  const booked = [...tasks.values()].map(row => {
    const projection = plan.tasks?.[row.taskId];
    const due = projection?.due || projection?.occurrences?.[row.day]?.due || '';
    const spare = due ? spareBefore(plan, due, parts) : Infinity;
    return { ...row, due: due || undefined, atRisk: Boolean(due) && spare < row.minutes, spare: Number.isFinite(spare) ? spare : undefined };
  });
  return { conflicts, booked, relationships, past };
}

function verdictOf(report) {
  if (report.outside) return 'unknown';
  if (report.past) return 'past';
  if (report.conflicts.some(item => item.hard) || report.booked.some(item => item.atRisk)) return 'conflict';
  if (report.conflicts.length || report.booked.length) return 'tight';
  return 'free';
}

function score(report, distance) {
  if (report.outside || report.past) return Infinity;
  if (report.conflicts.some(item => item.hard) || report.booked.some(item => item.atRisk)) return Infinity;
  const soft = report.conflicts.reduce((sum, item) => sum + item.end - item.start, 0) + report.booked.reduce((sum, item) => sum + item.minutes, 0);
  return soft * 4 + distance;
}

function suggestion(plan, { day, start, minutes, clock }) {
  const candidates = new Set();
  for (const offset of [0, 1]) {
    const date = shiftDate(day, offset);
    const entry = plan.days.find(item => item.date === date);
    if (!entry) continue;
    for (let minute = 0; minute + Math.min(minutes, 60) <= dayMinutes; minute += 15) candidates.add(`${date}|${minute}`);
    for (const block of entry.blocks) if (hardKinds.has(blockKind(block))) candidates.add(`${date}|${block.end}`);
  }
  let best = null;
  for (const key of candidates) {
    const [date, value] = key.split('|');
    const minute = Number(value);
    if (minute >= dayMinutes) continue;
    const parts = pieces(date, minute, minutes);
    const report = windowReport(plan, parts, clock);
    const distance = Math.abs(daysBetween(day, date) * dayMinutes + minute - start);
    const value_ = score(report, distance);
    if (value_ < (best?.score ?? Infinity)) best = { score: value_, day: date, start: minute, end: minute + minutes, report };
  }
  return best && { day: best.day, start: best.start, end: best.end, verdict: verdictOf(best.report),
    booked: best.report.booked.map(({ title, minutes: shared }) => ({ title, minutes: shared })) };
}

/**
 * Checks one window against the plan: protected prayer, a family period, sleep, work periods, booked tasks
 * and the deadlines those tasks would put at risk. Returns a verdict and the nearest safer window.
 */
export function checkAvailability(profile, { day, start, minutes = 120, now = new Date() }) {
  const current = new Date(now);
  const { today, plan } = availabilityPlan(profile, current, day);
  const clock = { nowDay: today, nowMinute: minuteNow(profile, current, today) };
  const parts = pieces(day, start, minutes);
  const report = windowReport(plan, parts, clock);
  const verdict = verdictOf(report);
  return {
    day, start, end: start + minutes, minutes, verdict,
    conflicts: report.conflicts ?? [], booked: report.booked ?? [], relationshipsMinutes: report.relationships ?? 0,
    suggestion: verdict === 'free' ? null : suggestion(plan, { day, start, minutes, clock }),
  };
}

/** Open windows of at least `minutes`: free time and the relationships half of the night, without bookings, from now on. */
export function findOpenings(profile, { day, minutes = 60, now = new Date(), days = 7, limit = 3 } = {}) {
  const current = new Date(now);
  const today = localDay(profile.settings, current);
  const from = day && day > today ? day : today;
  const { plan } = availabilityPlan(profile, current, shiftDate(from, days - 1));
  const nowMinute = minuteNow(profile, current, today);
  const openings = [];
  for (const entry of plan.days) {
    if (entry.date < from || openings.length >= limit) continue;
    const open = entry.blocks.filter(block => ['free', 'relationships'].includes(blockKind(block)))
      .map(block => ({ start: Math.max(block.start, entry.date === today ? nowMinute : 0), end: block.end, relationships: blockKind(block) === 'relationships' }))
      .filter(slot => slot.end > slot.start);
    for (const slot of open) {
      const busy = entry.bookings.filter(booking => overlap(booking, slot)).sort((a, b) => a.start - b.start);
      let cursor = slot.start;
      for (const booking of [...busy, { start: slot.end, end: slot.end }]) {
        if (booking.start - cursor >= minutes && openings.length < limit) {
          openings.push({ day: entry.date, start: cursor, end: booking.start, relationships: slot.relationships });
        }
        cursor = Math.max(cursor, booking.end);
      }
    }
    if (day && openings.length && entry.date >= from) break;
  }
  return { minutes, openings };
}

const conflictLabels = { prayer: 'صلاة محمية', family: 'ربع الأسرة', sleep: 'وقت النوم', work: 'وقت عمل', routine: 'روتين' };
const range = (start, end) => `${clockLabel(start)}–${clockLabel(end)}`;

export function describeAvailability(result, { today, assumedMinutes, assumedMeridiem } = {}) {
  const when = `${result.day === today ? 'اليوم' : result.day} ${range(result.start, result.end)}`;
  const notes = [assumedMeridiem && 'فهمت الساعة مساءً', assumedMinutes && `افترضت المدة ${result.minutes} دقيقة`].filter(Boolean);
  const lines = [];
  if (result.verdict === 'unknown') return 'هذا اليوم خارج نطاق الخطة الحالية (٢١ يومًا).';
  if (result.verdict === 'past') lines.push(`${when}: هذا الوقت مضى.`);
  else if (result.verdict === 'free') lines.push(`نعم، ${when} متاح في خطتك ولا يصطدم بشيء.`);
  else if (result.verdict === 'tight') lines.push(`ممكن، لكن ${when} يأخذ من وقت محجوز:`);
  else lines.push(`الأفضل لا، ${when} يتعارض مع:`);
  for (const item of result.conflicts) lines.push(`• ${conflictLabels[item.kind] ?? item.kind}: ${item.title} (${range(item.start, item.end)})`);
  for (const item of result.booked) {
    lines.push(`• مهمة محجوزة: ${item.title} (${item.minutes} د)${item.atRisk ? ` — موعدها ${item.due} في خطر، لا يكفي الوقت الفارغ قبله` :
      item.due ? ` — يمكن نقلها قبل ${item.due}` : ' — ستُعاد جدولتها'}`);
  }
  if (result.relationshipsMinutes && result.verdict !== 'past') lines.push(`• يقع ${result.relationshipsMinutes} د منه في وقت العلاقات والراحة، وهو مناسب للقاء الأهل والأصحاب.`);
  if (result.suggestion) {
    const other = result.suggestion;
    lines.push(`اقتراح: ${other.day === today ? 'اليوم' : other.day} ${range(other.start, other.end)}${other.booked.length ?
      ` (يحرّك ${other.booked.map(item => item.title).join('، ')})` : ' بلا تعارض'}.`);
  } else if (result.verdict !== 'free' && result.verdict !== 'past') lines.push('لم أجد وقتًا أنسب اليوم أو غدًا بالمدة نفسها.');
  if (notes.length) lines.push(`(${notes.join('، ')})`);
  return lines.join('\n');
}

export function describeOpenings(result, { today, assumedMinutes } = {}) {
  if (!result.openings.length) return `لا أجد ${result.minutes} دقيقة متصلة فارغة في الأيام القادمة.`;
  return [`أقرب أوقات فارغة لمدة ${result.minutes} دقيقة${assumedMinutes ? ' (افتراضية)' : ''}:`,
    ...result.openings.map(slot => `• ${slot.day === today ? 'اليوم' : slot.day} ${range(slot.start, slot.end)}${slot.relationships ? ' (وقت العلاقات)' : ''}`)].join('\n');
}
