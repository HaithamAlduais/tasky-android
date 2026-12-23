import { reminderForecastLimit } from './reminders.mjs';

export const reminderGrace = 90_000;
export const isDeadlinePolicyWarning = id => /^deadline:(?:shortfall|reserve|miss-deadline|miss-reserve|overrun):/.test(id);

export function currentReminderItems(planned, previous, { now, unchanged = false } = {}) {
  const byId = new Map(planned.map(item => [item.id, item]));
  if (unchanged) for (const item of previous) {
    // The fresh prayer forecast certifies its current time, including the playback window.
    if (item.alarm || item.at > now || now - item.at >= reminderGrace || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(0, reminderForecastLimit);
}
