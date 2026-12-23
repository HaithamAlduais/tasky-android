import { reviewAgendaMove } from './agenda-move.mjs';
import { planningProfile } from './profile.mjs';
import { buildPlan, clockLabel } from './schedule.mjs';
import { localDay } from './state.mjs';

let profile;
let cached;

self.addEventListener('message', event => {
  const { id, now, move } = event.data;
  try {
    if (event.data.profile) {
      profile = event.data.profile;
      cached = undefined;
    }
    const date = localDay(profile.settings, new Date(now));
    const minute = Math.ceil(now / 60000);
    const options = { now, from: date, days: 21, includeAlternatives: false };
    if (!cached || cached.minute !== minute || cached.date !== date) {
      const state = planningProfile(profile, date);
      cached = { state, date, minute, baseline: buildPlan(state, options) };
    }
    const result = reviewAgendaMove(cached.state, move, { ...options, baseline: cached.baseline });
    const next = result.ripple?.find(item => item.next);
    const message = next ? `${result.message}، «${next.title}» عند ${clockLabel(next.next.start)}` : result.message;
    self.postMessage({ id, preview: { blocked: result.blocked, message } });
  } catch {
    self.postMessage({ id, failed: true });
  }
});
