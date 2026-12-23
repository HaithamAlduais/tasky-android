import assert from 'node:assert/strict';
import test from 'node:test';
import { cityLocation, freshState } from '../src/state.mjs';
import { prepareProfile } from '../src/profile.mjs';
import { prayerTimesForDay, timestampForMinute } from '../src/schedule.mjs';
import { buildWidgetSnapshot } from '../src/widget-model.mjs';
import { syncWidgetProfile } from '../src/widget-sync.mjs';

test('widget commands are acknowledged after a durable save and replay safely', () => {
  const base = freshState();
  const date = '2026-11-23';
  const location = cityLocation('riyadh');
  const now = new Date(timestampForMinute(date, prayerTimesForDay(date, location).fajr + 1, location.timeZone));
  const state = { ...base, onboarded: true, modules: ['worship', 'finance'], settings: { ...base.settings, location } };
  const prayer = buildWidgetSnapshot(prepareProfile(state, now), now).sections.worship.rows[0].actions.find(item => item.label === 'صلّيت');
  const complete = { id: 'first', token: prayer.token };
  const invalid = { id: 'second', token: 'expired' };
  const formerExpense = { id: 'third', token: `expense:${JSON.stringify({ title: 'Test', amount: '12.50', nonce: 'expense-1' })}` };
  const responses = [];
  const bridge = {
    widgetCommands: () => JSON.stringify({ requestId: 'batch', commands: [complete, invalid, formerExpense] }),
    widgetResult: raw => responses.push(JSON.parse(raw)),
  };
  assert.throws(() => syncWidgetProfile(bridge, state, () => { throw Error('Storage unavailable'); }, now), /Storage unavailable/);
  assert.equal(responses.length, 0);

  let saved;
  syncWidgetProfile(bridge, state, next => { saved = next; }, now);
  assert.equal(saved.routines.worship.days[date].prayers.fajr, true);
  // Money is on by default, so the widget's quick expense is recorded once.
  assert.deepEqual(saved.finance.transactions.map(item => [item.id, item.kind, item.amount]), [['widget-expense-1', 'expense', 1250]]);
  assert.equal(responses[0].requestId, 'batch');
  assert.deepEqual(responses[0].acknowledged, ['first', 'second', 'third']);
  assert.deepEqual(responses[0].outcomes.map(({ ok }) => ok), [true, false, true]);

  syncWidgetProfile(bridge, saved, () => assert.fail('A delivered command should never save twice'), now);
  assert.deepEqual(responses[1].outcomes, responses[0].outcomes);
  assert.equal(saved.routines.worship.days[date].prayers.fajr, true);
});
