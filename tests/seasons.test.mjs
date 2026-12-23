import assert from 'node:assert/strict';
import test from 'node:test';
import { hijriParts, hijriPresetFor, hijriPresets, isRamadan, matchesHijri } from '../src/hijri.mjs';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';
import { endTravel, setTravel, travelDays } from '../src/travel.mjs';

const located = now => prepareProfile({ ...freshState(), settings: { ...freshState().settings, location: cityLocation('riyadh') } }, now);

test('the Umm al-Qura calendar drives Hijri repeats and Ramadan', () => {
  assert.deepEqual(hijriParts('2026-02-18'), { day: 1, month: 9, year: 1447 });
  assert.equal(isRamadan('2026-02-18'), true);
  assert.equal(isRamadan('2026-03-25'), false);
  const white = hijriPresets.find(item => item.value === 'white-days').rule;
  assert.equal(hijriPresetFor(white), 'white-days');
  const days = Array.from({ length: 31 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`).filter(day => matchesHijri(white, day));
  assert.deepEqual(days.map(day => hijriParts(day).day), [13, 14, 15]);
});

test('a task repeated on the white days is booked on those three days only', () => {
  const now = new Date('2026-12-01T01:00:00+03:00');
  const base = located(now);
  const rule = hijriPresets.find(item => item.value === 'white-days').rule;
  const state = { ...base, tasks: [{ id: 'fast', title: 'نية الصيام', minutes: 5, created: '2026-11-30T00:00:00.000Z',
    repeat: { from: '2026-12-01', days: [0, 1, 2, 3, 4, 5, 6], hijri: rule } }] };
  const plan = buildPlan(planningProfile(state, '2026-12-01'), { from: '2026-12-01', days: 31, now });
  const booked = [...new Set(plan.days.filter(day => day.bookings.some(part => part.taskId === 'fast')).map(day => day.date))];
  assert.equal(booked.length, 3);
  assert.ok(booked.every(day => matchesHijri(rule, day)));
});

test('Ramadan keeps an hour of taraweeh after Isha', () => {
  const now = new Date('2026-02-20T01:00:00+03:00');
  const plan = buildPlan(planningProfile(located(now), '2026-02-20'), { from: '2026-02-20', days: 2, now });
  for (const day of plan.days) {
    const taraweeh = day.blocks.find(block => block.kind === 'taraweeh');
    assert.equal(taraweeh.start, day.prayers.isha + day.prayerMinutes.isha);
    assert.equal(taraweeh.end - taraweeh.start, 60);
  }
  const later = new Date('2026-04-01T01:00:00+03:00');
  assert.ok(!buildPlan(planningProfile(located(later), '2026-04-01'), { from: '2026-04-01', days: 1, now: later }).days[0].blocks.some(block => block.kind === 'taraweeh'));
});

test('travel makes the days light and follows the city of travel, and ending it restores them', () => {
  const settings = { overrides: { '2026-12-20': { skipRoutines: true } } };
  const away = setTravel(settings, { from: '2026-12-19', until: '2026-12-21', city: 'jeddah' });
  assert.deepEqual(travelDays(away, '2026-12-12'), ['2026-12-19', '2026-12-20', '2026-12-21']);
  assert.equal(away.overrides['2026-12-20'].skipRoutines, true);
  assert.equal(away.overrides['2026-12-19'].reduced, true);
  assert.equal(away.overrides['2026-12-19'].location.title, 'جدة');
  const back = endTravel(away, '2026-12-12');
  assert.deepEqual(back.overrides, settings.overrides);
  assert.throws(() => setTravel(settings, { from: '2026-12-21', until: '2026-12-19' }));
});
