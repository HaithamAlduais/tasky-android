import { timestampForMinute } from './schedule.mjs';

const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function protectedWindows(plan) {
  return (plan?.days ?? []).flatMap(day => (day.blocks ?? []).flatMap(block => {
    const prayer = block.kind === 'muhasaba' ? 'qiyam' : block.kind === 'prayer' && prayers.includes(block.prayer) && block.prayer;
    if (!prayer || !block.protected) return [];
    const startAt = timestampForMinute(day.date, block.start, day.timeZone);
    const endAt = timestampForMinute(day.date, block.end, day.timeZone);
    return Number.isFinite(startAt) && Number.isFinite(endAt) && endAt > startAt
      ? [{ prayer, day: block.origin ?? day.date, startAt, endAt }]
      : [];
  }));
}

export function prayerSessionAt(plan, now) {
  const instant = Number(now);
  return protectedWindows(plan).find(window => window.startAt <= instant && instant < window.endAt) ?? null;
}

export function nextPrayerBoundary(plan, now) {
  return Math.min(Infinity, ...protectedWindows(plan).flatMap(window => [window.startAt, window.endAt]).filter(at => at > Number(now)));
}

export function upcomingPrayer(plan, now) {
  for (const day of plan.days) {
    for (const key of prayers) {
      const minute = day.prayers?.[key];
      const at = timestampForMinute(day.date, minute, day.timeZone);
      if (at !== null && at > Number(now)) return { key, minute, day: day.date };
    }
  }
  return null;
}
