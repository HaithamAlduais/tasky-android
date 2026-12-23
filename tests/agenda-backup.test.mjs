import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaBackupCounts, agendaBackupLimit, agendaBackupSnapshot, applyAgendaBackup, createAgendaBackup, readAgendaBackup } from '../src/agenda-backup.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { planningProfile, prepareAppAgenda, prepareProfile } from '../src/profile.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const day = '2026-12-09';
const now = new Date(day + 'T09:30:00+03:00');

function example() {
  const base = freshState();
  const period = { id: 'family-1', title: 'وقت الأسرة', kind: 'family', start: '09:00', end: '10:00', categoryIds: [] };
  const study = { id: 'study-1', title: 'علم', kind: 'study', start: '10:00', end: '11:30', categoryIds: ['study'] };
  return prepareProfile({ ...base, settings: { ...base.settings, location: cityLocation('riyadh'),
    schedules: { work: [period, study], rest: [period, study] } },
  categories: [{ id: 'study', title: 'علم', split: true }],
  tasks: [{ id: 'a', title: 'التمرين التجريبي', minutes: 60, doneMinutes: 20, categoryId: 'study' },
    { id: 'b', title: 'المراجعة التجريبية', minutes: 30, categoryId: 'study', dependsOn: 'a' }],
  goals: [{ id: 'goal', title: 'المرحلة التجريبية', milestones: [{ id: 'milestone', title: 'مراجعة' }] }],
  relationships: [{ id: 'person', title: 'متابعة تجريبية', lastContactDay: day }],
  reflections: { [day]: { notes: 'إنجاز تجريبي' } } }, now);
}

test('portable backup previews independently and restores agenda fields into the existing profile', () => {
  const old = { ...example(), finance: { privateMarker: 'financial-data-omitted' }, notes: { privateMarker: 'notes-data-omitted' },
    taskActionReceipts: { privateMarker: 'assistant-receipt-omitted' }, settings: { ...example().settings, focus: { blockApps: ['device-data-omitted'] } } };
  const current = { ...freshState(), finance: { localMarker: 'preserve' }, routines: { other: { localMarker: 'preserve' } },
    settings: { ...freshState().settings, focus: { blockApps: ['current-device-setting'] } } };
  const raw = createAgendaBackup(old, now);
  assert.doesNotMatch(raw, /omitted/);
  const preview = readAgendaBackup(raw);
  assert.equal(preview.savedAt, now.toISOString());
  assert.deepEqual(agendaBackupCounts(preview.agenda), { tasks: 2, goals: 1, periods: 2, habits: 0, relationships: 1 });
  assert.equal(current.tasks.length, 0);
  const restored = applyAgendaBackup(current, preview.agenda, agendaBackupSnapshot(current), now);
  assert.equal(current.tasks.length, 0);
  assert.deepEqual(restored.finance, current.finance);
  assert.deepEqual(restored.routines.other, current.routines.other);
  assert.deepEqual(restored.settings.focus, current.settings.focus);
  assert.equal(restored.tasks[0].doneMinutes, 20);
  assert.equal(restored.reflections[day].notes, 'إنجاز تجريبي');
  assert.equal(restored.relationships[0].title, 'متابعة تجريبية');
  const timeline = buildPlan(planningProfile(restored, day), { from: day, now, days: 1 }).days[0];
  assert(timeline.blocks.some(block => block.protected && block.id === 'family-1' && block.end === 600));
  assert.deepEqual(timeline.bookings.map(({ taskId, start, end }) => [taskId, start, end]), [['a', 600, 640], ['b', 640, 670]]);
});

test('unsafe backup, stale preview, and active focus cannot replace agenda data', () => {
  const old = example();
  const raw = createAgendaBackup(old, now);
  assert.throws(() => readAgendaBackup(raw.replace('"version":1', '"version":2')), /صدّرها Tasky/);
  assert.throws(() => readAgendaBackup(raw.replace('"agenda":{', '"agenda":{"__proto__":{},')), /غير صالحة/);
  assert.throws(() => readAgendaBackup(raw.replace('"minutes":60', '"minutes":"60"')), /غير صالحة/);
  assert.throws(() => readAgendaBackup('أ'.repeat(agendaBackupLimit)), /٢ ميغابايت/);
  const { agenda } = readAgendaBackup(raw);
  const current = freshState();
  const snapshot = agendaBackupSnapshot(current);
  assert.throws(() => applyAgendaBackup({ ...current, tasks: old.tasks }, agenda, snapshot, now), /تغيّرت الأجندة/);
  assert.throws(() => applyAgendaBackup({ ...current, activeFocus: { taskId: 'a' } }, agenda, snapshot, now), /جلسة التركيز/);
  assert.equal(current.tasks.length, 0);
});

test('a portable agenda retains its stored periods and the universal day turns back on after restore', () => {
  const base = example();
  const old = { ...base, settings: { ...base.settings, nightSixthsFrom: false, automaticMorningFrom: day } };
  const { agenda } = readAgendaBackup(createAgendaBackup(old, now));
  const current = example();
  const restored = applyAgendaBackup(current, agenda, agendaBackupSnapshot(current), now);
  assert.equal(typeof restored.settings.nightSixthsFrom, 'string');
  assert.equal(restored.settings.automaticMorningFrom, day);
  assert.equal(typeof prepareProfile(restored, now).settings.nightSixthsFrom, 'string');
});

test('an agenda from an unconfirmed app retains its provisional-location marker on restore', () => {
  const starting = prepareAppAgenda(freshState(), now);
  const { agenda } = readAgendaBackup(createAgendaBackup(starting, now));
  const current = example();
  const restored = applyAgendaBackup(current, agenda, agendaBackupSnapshot(current), now);
  assert.equal(restored.settings.location.provisional, true);
  assert.equal(restored.settings.location.key, 'riyadh');
});
