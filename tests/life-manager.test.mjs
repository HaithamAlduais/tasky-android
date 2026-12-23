import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cityLocation, freshState } from '../src/state.mjs';

const script = fileURLToPath(new URL('../scripts/life-manager.mjs', import.meta.url));
const now = '2026-12-06T21:10:00Z';
const today = '2026-12-07';

test('Life Manager reads the local agenda and previews a task change without mutating the profile', t => {
  const directory = mkdtempSync(join(tmpdir(), 'tasky-life-manager-'));
  const profileFile = join(directory, 'profile.json');
  const requestFile = join(directory, 'request.json');
  t.after(() => {
    rmSync(requestFile, { force: true });
    rmSync(profileFile, { force: true });
    rmdirSync(directory);
  });
  const study = { id: 'study-period', title: 'الدراسة', kind: 'study', start: '08:00', end: '11:00', categoryIds: ['study'] };
  const state = freshState();
  state.settings = { ...state.settings, location: cityLocation('riyadh'), schedules: { work: [study], rest: [study] } };
  state.categories = [{ id: 'study', title: 'دراسة', days: [0, 1, 2, 3, 4, 5, 6], split: true }];
  state.tasks = [{ id: 'lesson', title: 'تحضير الدرس', categoryId: 'study', minutes: 60, progressLog: [], doneMinutes: 0 }];
  const original = JSON.stringify(state);
  writeFileSync(profileFile, original);

  function run(request, expectedStatus = 0) {
    writeFileSync(requestFile, JSON.stringify({ now, ...request }));
    const result = spawnSync(process.execPath, [script, profileFile, requestFile], { encoding: 'utf8' });
    assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
    const output = JSON.parse(result.stdout);
    assert.equal(output.persisted, false);
    assert.equal(output.today, today);
    assert.equal(readFileSync(profileFile, 'utf8'), original);
    return output;
  }

  const agenda = run({ operation: 'agenda' });
  assert.equal(agenda.timeZone, 'Asia/Riyadh');
  const prayers = agenda.day.blocks.filter(block => block.kind === 'prayer');
  assert.ok(prayers.length >= 5 && prayers.every(block => block.protected));
  assert.ok(agenda.day.bookings.some(booking => booking.taskId === 'lesson'));

  const { tasks: [lesson] } = run({ operation: 'tasks', query: 'تحضير' });
  assert.equal(lesson.remaining, 60);
  const command = { type: 'progress', requestId: 'progress', taskId: lesson.id, expectedVersion: lesson.version, minutes: 20 };
  const changed = run({ operation: 'task-change', command });
  assert.equal(changed.loggedMinutes, 20);
  assert.equal(changed.projection.remaining, 40);
  assert.equal(changed.projection.unscheduled, 0);
  assert.notEqual(changed.task.version, lesson.version);
  const stale = run({ operation: 'task-change', command: { ...command, expectedVersion: changed.task.version } }, 1);
  assert.equal(stale.code, 'stale-task');
  assert.equal(run({ operation: 'tasks' }).tasks[0].remaining, 60);
});
