import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, timestampForMinute } from '../src/schedule.mjs';
import { planReminders } from '../src/reminders.mjs';
import { dailyEngagement } from '../src/engagement.mjs';
import {
  ensureQuranPlan, quranCanRecord, quranCheckIn, quranDaySlots, quranOccurrence, quranOpportunity, quranRhythm, quranSessionLimits, quranSlotLog, recordQuran,
  routineBlocks, saveQuranTrack, undoQuran, verseIndex,
} from '../src/routines.mjs';
import { quranPortionSize } from '../src/quran-sessions.mjs';

const friday = '2026-11-20';
const today = '2026-11-21';
const tomorrow = '2026-11-22';
const zone = 'Asia/Riyadh';
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: zone, method: 'UmmAlQura' };
const nowAt = (time, day = today) => new Date(day + 'T' + time + ':00+03:00');
const base = {
  id: 'reading', startsOn: today, days: [6, 0, 1, 2, 3, 4, 5], anchor: { prayer: 'fajr', offset: 30 },
  amount: 4, minutes: 12, surah: 2, verse: 4,
};
const sunset = { id: 'evening', anchor: { prayer: 'maghrib', offset: 25 }, amount: 3, minutes: 10 };
const fixture = (quran, now, from = today, days = 2) => {
  const state = { modules: ['quran'], routines: { quran }, settings: { location, workDays: [], schedules: { work: [], rest: [] } },
    routineBlocks: routineBlocks({ quran }) };
  return { state, plan: buildPlan(state, { now, from, days }) };
};

test('the shared reading uses ten prayer slots and memorization has five distinct post-prayer slots', () => {
  const personal = { quran: saveQuranTrack({}, base), habits: { items: [] } };
  assert.equal(ensureQuranPlan(personal, today), personal);
  const routines = ensureQuranPlan({ habits: personal.habits }, today);
  assert.equal(routines.habits, personal.habits);
  assert.equal(ensureQuranPlan(routines, tomorrow), routines);
  const [track, memory] = routines.quran.tracks;
  assert.equal(track.sharedPlan, true);
  assert.deepEqual(track.portionLimits, { minimum: 1, maximum: 3 });
  assert.equal(memory.sharedPlan, true);
  assert.deepEqual(memory.portionLimits, { minimum: 1, maximum: 4 });
  const now = nowAt('11:00');
  const { state } = fixture(routines.quran, now);
  const overrides = { [today]: { prayerMinutes: { dhuhr: 45 } } };
  const day = buildPlan({ ...state, settings: { ...state.settings, overrides } }, { now, from: today, days: 1 }).days[0];
  const reading = quranDaySlots(track, today, { days: [day] });
  const memorySlots = quranDaySlots(memory, today, { days: [day] });
  assert.deepEqual(reading.map(slot => [slot.anchor.prayer, slot.phase, slot.amount]),
    ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].flatMap(prayer => ['before', 'after'].map(phase => [prayer, phase, ['asr', 'maghrib'].includes(prayer) ? 1 : 2])));
  assert.equal(memorySlots.length, 5);
  for (const slot of memorySlots) {
    const prayer = day.blocks.find(block => block.prayer === slot.anchor.prayer);
    const related = reading.filter(item => item.anchor.prayer === slot.anchor.prayer);
    assert.equal(related[0].endsAt, timestampForMinute(today, prayer.start, zone));
    assert.equal(slot.startsAt, timestampForMinute(today, prayer.end, zone));
    assert.equal(related[1].startsAt, slot.endsAt);
    assert.equal(slot.amountUnit, 'quarterPage');
    assert.equal(slot.amount, 2);
  }
});

test('older page-based defaults keep the logged prayer slot and obtain the shared memorization plan', () => {
  const defaultReading = saveQuranTrack({}, { ...base, amount: 1, amountUnit: 'page', loop: true,
    sessions: [{ id: 'dhuhr', anchor: { prayer: 'dhuhr', offset: 20 } }] });
  const logs = [{ id: 'reading', day: today, slotId: 'main', credited: 7, before: 0, lastVerse: 6, target: 7, done: true }];
  const old = { quran: { tracks: [{ ...defaultReading.tracks[0], sharedPlan: true, cursor: 7 }], logs } };
  const updated = ensureQuranPlan(old, today);
  const [reading, memory] = updated.quran.tracks;
  assert.equal(updated.quran.logs, logs);
  assert.equal(reading.cursor, 7);
  assert.equal(reading.anchor.prayer, 'fajr');
  assert.equal(reading.phase, 'after');
  assert.equal(reading.sessions.find(item => item.id === 'dhuhr').phase, 'after');
  assert.equal(memory.id, 'memorizing');
  assert.equal(ensureQuranPlan(updated, tomorrow), updated);
});

test('personal review and memorization keep their starting point, limits and prior records', () => {
  const review = saveQuranTrack({}, { ...base, id: 'reviewing', anchor: { prayer: 'fajr', offset: -15 }, amount: 1,
    amountUnit: 'halfHizb', lastSurah: 10, lastVerse: 1, sessions: [{ id: 'fajr-after', anchor: { prayer: 'fajr', offset: 62 }, minutes: 18 }], loop: true });
  const withMemory = saveQuranTrack(review, { ...base, id: 'memorizing', anchor: { prayer: 'fajr', offset: 45 }, amount: 1, amountUnit: 'halfPage', minutes: 17 });
  const [oldReview, oldMemory] = withMemory.tracks.map(track => ({ ...track, cursor: track.cursor + 2 }));
  const logs = [{ id: 'reviewing', day: today, slotId: 'main', credited: 2, before: oldReview.begin, target: 5 }];
  const quran = ensureQuranPlan({ quran: { tracks: [oldReview, oldMemory], logs } }, today, { fajr: 45 }).quran;
  const [reviewing, memory] = quran.tracks;
  assert.equal(quran.logs, logs);
  assert.deepEqual(quran.tracks.map(({ id, begin, cursor, limit, startsOn, loop }) => [id, begin, cursor, limit, startsOn, loop]),
    [oldReview, oldMemory].map(({ id, begin, cursor, limit, startsOn, loop }) => [id, begin, cursor, limit, startsOn, loop]));
  assert.equal(reviewing.phase, 'before');
  assert.equal(reviewing.sessions.find(item => item.id === 'fajr-after').anchor.offset, 17);
  assert.equal(memory.anchor.offset, 0);
  assert.deepEqual(memory.portionLimits, { minimum: 1, maximum: 4 });
});

test('a managed session rejects a future report, records exact presets and enforces the ceiling', () => {
  const { quran } = ensureQuranPlan({}, today);
  const [reading, memory] = quran.tracks;
  const { plan } = fixture(quran, nowAt('04:00'));
  const [first, next] = quranDaySlots(reading, today, plan);
  const early = first.startsAt - 60_000;
  const now = first.startsAt + 60_000;
  const draft = { id: 'reading', day: today, slotId: first.slotId, today, plan, now };
  assert.equal(quranRhythm(quran, reading, today, plan, early).reading.available, false);
  assert.throws(() => recordQuran(quran, { ...draft, now: early, portion: 'target' }));
  const bounds = quranSessionLimits(reading, first);
  assert.ok(bounds.minimum < bounds.target && bounds.target < bounds.maximum);
  assert.equal(quranRhythm(quran, reading, today, plan, now).recommended, bounds.target);
  assert.equal(quranRhythm(quran, reading, today, plan, first.startsAt + 5 * 60_000).recommended, bounds.minimum);
  assert.equal(quranRhythm(quran, reading, today, plan, first.startsAt + 12 * 60_000).opportunity, undefined);
  assert.throws(() => recordQuran(quran, { ...draft, amount: bounds.maximum + 1 }), /الحد الأعلى/);
  const short = recordQuran(quran, { ...draft, portion: 'minimum' });
  assert.equal(short.tracks[0].cursor, reading.cursor + bounds.minimum);
  assert.equal(short.logs[0].closed, true);
  assert.equal(quranOccurrence(short, short.tracks[0], today, plan, now).slotId, next.slotId);
  assert.deepEqual(undoQuran(short, 'reading'), { ...quran, logs: [] });
  const after = recordQuran(quran, { ...draft, portion: 'maximum' });
  assert.equal(after.tracks[0].cursor, reading.cursor + bounds.maximum);
  assert.equal(after.logs[0].done, true);
  assert.equal(after.tracks[1].cursor, memory.cursor);
  const batch = routineBlocks({ quran: after }, { today });
  assert.equal(batch.filter(block => block.omitDays?.includes(today)).length, 1);
  const [memorySlot] = quranDaySlots(memory, today, plan);
  const memoryBounds = quranSessionLimits(memory, memorySlot);
  const fullPage = recordQuran(quran, { ...draft, id: memory.id, slotId: memorySlot.slotId, now: memorySlot.startsAt, portion: 'maximum' });
  assert.equal(fullPage.tracks[1].cursor, memory.cursor + memoryBounds.maximum);
  assert.equal(fullPage.tracks[0].cursor, reading.cursor);
});

test('several prayer-protected calendar appointments expose one cursor and independent day-slot events', () => {
  const starts = saveQuranTrack({}, { ...base, sessions: [sunset] });
  const morning = nowAt('04:50');
  const evening = nowAt('17:12');
  const { plan } = fixture(starts, morning);
  const slots = quranDaySlots(starts.tracks[0], today, plan);
  assert.deepEqual(slots.map(slot => [slot.slotId, slot.scheduled, slot.minutes]), [['main', true, 12], ['evening', true, 10]]);
  assert.ok(slots[0].startsAt < slots[1].startsAt);
  assert.equal(plan.days[0].blocks.find(item => item.id === 'quran-reading-evening').start, plan.days[0].prayers.maghrib + 25);
  const morningTarget = quranOccurrence(starts, starts.tracks[0], today, plan, morning);
  assert.equal(morningTarget.slotId, 'main');
  const first = recordQuran(starts, { id: 'reading', day: today, slotId: morningTarget.slotId, today, plan, now: morning, amount: 4 });
  assert.equal(first.tracks[0].cursor, verseIndex(2, 8));
  const next = quranOccurrence(first, first.tracks[0], today, plan, evening);
  assert.equal(next.slotId, 'evening');
  assert.equal(next.remaining, 3);
  const second = recordQuran(first, { id: 'reading', day: today, slotId: next.slotId, today, plan, now: evening, amount: 3 });
  assert.deepEqual(second.logs.map(log => [log.day, log.slotId, log.credited]), [[today, 'main', 4], [today, 'evening', 3]]);
  assert.equal(second.tracks[0].cursor, verseIndex(2, 11));
  assert.deepEqual(undoQuran(second, 'reading'), first);
});

test('earlier reporting is optional and a later direct recording cannot credit the same shared cursor twice', () => {
  const original = saveQuranTrack({}, { ...base, sessions: [sunset] });
  const { plan } = fixture(original, nowAt('15:00'));
  const now = new Date(quranDaySlots(original.tracks[0], today, plan)[1].startsAt + 60_000);
  assert.equal(quranOccurrence(original, original.tracks[0], today, plan, now).slotId, 'evening');
  assert.equal(quranCheckIn(original, original.tracks[0], today, plan, now).slotId, 'main');
  const recovery = recordQuran(original, { id: 'reading', day: today, slotId: 'main', today, plan, now, end: { surah: 2, verse: 5 } });
  assert.equal(recovery.logs[0].credited, 2);
  assert.equal(recovery.tracks[0].cursor, verseIndex(2, 6));
  assert.equal(quranCheckIn(recovery, recovery.tracks[0], today, plan, now), null);
  const direct = recordQuran(original, { id: 'reading', day: today, slotId: 'evening', today, plan, now, amount: 3 });
  assert.equal(direct.logs.length, 1);
  assert.equal(direct.logs[0].before, verseIndex(2, 4));
  assert.equal(quranCheckIn(direct, direct.tracks[0], today, plan, now), null);
  assert.throws(() => recordQuran(direct, { id: 'reading', day: today, slotId: 'main', today, plan, now, amount: 2 }), /اختر ورد اليوم/u);
  assert.throws(() => recordQuran(recovery, { id: 'reading', day: today, slotId: 'evening', today, plan, now,
    expectedCursor: original.tracks[0].cursor, amount: 3 }), /تغيّر موضع/u);
});

test('legacy one-day logs stay intact when appointments are added or removed', () => {
  const original = saveQuranTrack({}, base);
  const finished = recordQuran(original, { id: 'reading', day: today, today, amount: 4 });
  const upgraded = saveQuranTrack(finished, { ...base, surah: undefined, sessions: [sunset] });
  const { plan } = fixture(upgraded, nowAt('15:00'));
  const now = new Date(quranDaySlots(upgraded.tracks[0], today, plan)[1].startsAt + 60_000);
  assert.deepEqual(upgraded.logs, finished.logs);
  assert.equal(quranSlotLog(upgraded, 'reading', today, 'main').credited, 4);
  assert.equal(quranOccurrence(upgraded, upgraded.tracks[0], today, plan, now).slotId, 'evening');
  const dual = recordQuran(upgraded, { id: 'reading', day: today, slotId: 'evening', today, plan, now, amount: 3 });
  assert.deepEqual(dual.logs[0], finished.logs[0]);
  const restored = saveQuranTrack(dual, { ...base, surah: undefined, sessions: [] });
  assert.equal(restored.logs.length, 2);
  assert.equal(quranOccurrence(restored, restored.tracks[0], today, plan, now).date, tomorrow);
  assert.equal(restored.tracks[0].cursor, verseIndex(2, 11));
});

test('new appointments respect their start, skip overrides, and validation without backfilling earlier sessions', () => {
  const existing = saveQuranTrack({}, { ...base, startsOn: friday });
  const fridayOnly = recordQuran(existing, { id: 'reading', day: friday, today: friday, amount: 4 });
  const quran = saveQuranTrack(fridayOnly, {
    ...base, startsOn: friday, surah: undefined, sessions: [{ ...sunset, startsOn: today }],
  });
  const plan = { skippedRoutineDays: [today] };
  assert.deepEqual(quranDaySlots(quran.tracks[0], friday, plan).map(slot => slot.slotId), ['main']);
  assert.equal(quranCheckIn(quran, quran.tracks[0], today, plan, nowAt('18:00')), null);
  assert.equal(quranOccurrence(quran, quran.tracks[0], today, plan, nowAt('18:00')).date, tomorrow);
  assert.throws(() => saveQuranTrack({}, { ...base, sessions: [{ ...sunset, anchor: base.anchor }] }), /وقتًا مختلفًا/u);
});

test('a slot crossing midnight remains one occurrence at its originating day and can be credited once after midnight', () => {
  const initial = saveQuranTrack({}, { ...base, startsOn: friday, anchor: '23:57', minutes: 10, sessions: [sunset] });
  const clock = nowAt('00:03');
  const { plan } = fixture(initial, clock);
  const target = quranOccurrence(initial, initial.tracks[0], today, plan, clock);
  assert.equal(target.date, friday);
  assert.equal(target.slotId, 'main');
  assert.equal(quranCanRecord(target, today, clock), true);
  const saved = recordQuran(initial, { id: 'reading', day: friday, slotId: 'main', today, plan, now: clock, amount: 4 });
  assert.equal(saved.logs.length, 1);
  assert.equal(saved.logs[0].day, friday);
  assert.equal(quranOccurrence(saved, saved.tracks[0], today, plan, clock).slotId, 'evening');
});

test('local mushaf boundaries set page, half-page and half-hizb targets without affecting verse-based tracks', () => {
  const start = { ...base, surah: 1, verse: 1, amount: 1 };
  const verses = saveQuranTrack({}, start).tracks[0];
  assert.equal(quranPortionSize(verses), 1);
  const page = saveQuranTrack({}, { ...start, amountUnit: 'page' }).tracks[0];
  assert.equal(quranPortionSize(page), 7);
  assert.equal(quranPortionSize({ ...page, limit: verseIndex(1, 5) }), 5);
  const halfPage = saveQuranTrack({}, { ...start, amountUnit: 'halfPage' }).tracks[0];
  assert.ok(quranPortionSize(halfPage) > 0 && quranPortionSize(halfPage) < quranPortionSize(page));
  const halfHizb = saveQuranTrack({}, { ...start, amountUnit: 'halfHizb' }).tracks[0];
  assert.equal(quranPortionSize(halfHizb), verseIndex(2, 44));
});

test('distinct upcoming prayers get distinct reminders and daily progress counts each recorded slot once', () => {
  const starting = saveQuranTrack({}, { ...base, sessions: [sunset] });
  const now = nowAt('04:52');
  const { state, plan } = fixture(starting, now);
  const alerts = planReminders({ state, plan, now, settings: { quietEnabled: false } });
  const wards = alerts.filter(row => row.kind === 'quran' && row.id.includes(today));
  assert.deepEqual(wards.map(row => row.id), ['quran:reading:' + today, 'quran:reading:' + today + ':evening']);
  assert.match(wards[0].body, /البقرة/u);
  assert.match(wards[1].body, /موضعك المحفوظ/u);
  const record = recordQuran(starting, { id: 'reading', day: today, slotId: 'main', today, plan, now, amount: 4 });
  const update = { ...state, routines: { quran: record } };
  const alertsAfter = planReminders({ state: update, plan, now, settings: { quietEnabled: false } });
  assert.ok(!alertsAfter.some(row => row.id === wards[0].id));
  assert.ok(alertsAfter.some(row => row.id === wards[1].id));
  const progress = dailyEngagement(update, plan, today).find(row => row.kind === 'quran');
  assert.deepEqual([progress.done, progress.total], [4, 7]);
});

test('the last prayer cue can expire without blocking reading or adding a debt tomorrow', () => {
  const original = saveQuranTrack({}, { ...base, minimum: 2, sessions: [sunset] });
  const now = nowAt('21:15');
  const { plan } = fixture(original, now);
  const first = quranRhythm(original, original.tracks[0], today, plan, now);
  assert.equal(first.cue.date, tomorrow);
  assert.equal(first.reading.date, today);
  assert.equal(first.goal, 7);
  assert.equal(first.minimum, 2);
  const reading = { id: 'reading', day: first.reading.date, slotId: first.reading.slotId, today, plan, now };
  const partial = recordQuran(original, { ...reading, amount: 2 });
  const current = quranRhythm(partial, partial.tracks[0], today, plan, now);
  assert.equal(current.minimumMet, true);
  assert.equal(current.remaining, 5);
  assert.equal(partial.tracks[0].cursor, verseIndex(2, 6));
  const continued = recordQuran(partial, { ...reading, end: { surah: 2, verse: 6 } });
  assert.deepEqual(undoQuran(continued, 'reading'), partial);
  const next = quranRhythm(partial, partial.tracks[0], tomorrow, plan, nowAt('06:00', tomorrow));
  assert.equal(next.confirmed, 0);
  assert.equal(next.remaining, 7);
});

test('a short opportunity fits before prayer, never nudges during prayer, and uses confirmed day readings', () => {
  const original = saveQuranTrack({}, { ...base, sessions: [sunset] });
  const { plan } = fixture(original, nowAt('04:50'));
  const schedule = plan.days[0];
  const asr = timestampForMinute(today, schedule.prayers.asr, zone);
  const short = quranOpportunity(original, today, plan, asr - 120_000);
  assert.equal(short.route, 'quran');
  assert.equal(short.reference, 'البقرة · ٤');
  assert.equal(short.minutes, 2);
  assert.equal(short.amount, 1);
  assert.equal(quranOpportunity(original, today, plan, asr + 60_000), null);

  const morning = nowAt('04:50');
  const extra = recordQuran(original, { id: 'reading', day: today, slotId: 'main', today, plan, now: morning, amount: 6 });
  const evening = quranDaySlots(extra.tracks[0], today, plan)[1].startsAt + 60_000;
  const next = quranRhythm(extra, extra.tracks[0], today, plan, evening);
  assert.equal(next.goal, 7);
  assert.equal(next.remaining, 1);
  assert.equal(next.reading.slotId, 'evening');
  assert.equal(next.recommended, 1);
  const saved = recordQuran(extra, { id: 'reading', day: today, slotId: 'evening', today, plan, now: evening, amount: 1 });
  assert.equal(quranOpportunity(saved, today, plan, evening), null);
});

test('reading the whole day early suppresses only that day’s remaining prayer alerts', () => {
  const quran = saveQuranTrack({}, { ...base, sessions: [sunset] });
  const now = nowAt('04:50');
  const { state, plan } = fixture(quran, now);
  const early = recordQuran(quran, { id: 'reading', day: today, slotId: 'main', today, plan, now, amount: 7 });
  const alerts = planReminders({ state: { ...state, routines: { quran: early } }, plan, now, settings: { quietEnabled: false } });
  assert.equal(alerts.some(item => item.id === 'quran:reading:' + today + ':evening'), false);
  assert.equal(alerts.some(item => item.id === 'quran:reading:' + tomorrow + ':evening'), true);
});

test('confirmed full-day reading releases that date’s planned Quran windows and protects the next day’s cues', () => {
  const original = saveQuranTrack({}, { ...base, startsOn: friday, sessions: [sunset] });
  const now = nowAt('04:50');
  const { state, plan } = fixture(original, now, friday, 3);
  const read = amount => recordQuran(original, { id: 'reading', day: today, slotId: 'main', today, plan, now, amount });
  const build = quran => buildPlan({ ...state, routineBlocks: routineBlocks({ quran }, { today }) }, { now, from: friday, days: 3 });
  const slots = day => day.blocks.filter(block => block.kind === 'quran').length;
  const partial = build(read(2));
  assert.equal(slots(partial.days[1]), 2);
  const complete = build(read(7));
  assert.deepEqual(complete.days.map(slots), [2, 0, 2]);
});

test('an evening cue in protected family time stays explanatory and manual without duplicating its alert', () => {
  const quran = saveQuranTrack({}, { ...base, anchor: '06:00', sessions: [{ ...sunset, anchor: '18:10' }] });
  const now = nowAt('18:11');
  const { state } = fixture(quran, now);
  const family = { id: 'family', title: 'وقت الأسرة', kind: 'family', start: '18:00', end: '18:25' };
  const settings = { ...state.settings, flexibleTime: true, schedules: { work: [family], rest: [family] } };
  const plan = buildPlan({ ...state, settings }, { now, from: today, days: 1 });
  const slot = quranDaySlots(quran.tracks[0], today, plan).find(item => item.slotId === 'evening');
  assert.equal(slot.scheduled, false);
  assert.equal(slot.availableMinutes, 0);
  assert.deepEqual(slot.blocked.map(item => item.id), [family.id]);
  assert.equal(quranOpportunity(quran, today, plan, now), null);
  const reading = quranRhythm(quran, quran.tracks[0], today, plan, now).reading;
  const saved = recordQuran(quran, { id: 'reading', day: reading.date, slotId: reading.slotId, today, plan, now, amount: 1 });
  assert.equal(saved.tracks[0].cursor, verseIndex(2, 5));
  const alerts = planReminders({ state, plan, now, settings: { quietEnabled: false } });
  assert.equal(alerts.some(item => item.id === 'quran:reading:' + today + ':evening'), false);
});
