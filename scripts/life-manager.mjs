import { readFileSync } from 'node:fs';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { localDay, prepareNightSchedule } from '../src/state.mjs';
import { prepareTaskAction, taskActionList, taskRecordVersion } from '../src/task-actions.mjs';
import { validTaskDate } from '../src/task-links.mjs';

const usage = 'node scripts/life-manager.mjs <profile.json> <request.json>';

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function inspect(snapshot, request) {
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.tasks) || !Array.isArray(snapshot.categories) ||
      !Array.isArray(snapshot.goals) || !Array.isArray(snapshot.modules) || !snapshot.settings || !snapshot.routines) {
    throw new Error('Supply a version 1 Tasky profile snapshot.');
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Supply a JSON request object.');
  const zone = snapshot.settings.location?.timeZone || snapshot.settings.timeZone;
  if (!zone) throw new Error('Configure the Tasky profile time zone before previewing a schedule.');
  const now = request.now === undefined ? new Date() : new Date(request.now);
  const explicitOffset = typeof request.now === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(request.now);
  if (!Number.isFinite(now.getTime()) || (request.now !== undefined && !explicitOffset)) {
    throw new Error('Supply now as an ISO timestamp with a UTC offset.');
  }
  const profile = prepareProfile({ ...snapshot, settings: prepareNightSchedule(snapshot.settings) }, now);
  const today = localDay(profile.settings, now);
  const context = { mode: 'preview', persisted: false, evaluatedAt: now.toISOString(), today };

  if (request.operation === 'tasks') {
    return { ...context, ok: true, tasks: taskActionList(profile, {
      now, query: request.query, includeCompleted: request.includeCompleted === true,
      occurrenceDay: request.occurrenceDay, lifeArea: request.lifeArea,
    }) };
  }
  if (request.operation === 'agenda') {
    const day = request.day ?? today;
    if (!validTaskDate(day) || day < today) throw new Error('Choose a valid agenda date from today onward.');
    const plan = buildPlan(planningProfile(profile, today), { now, from: day, days: 1 });
    if (day > plan.through) throw new Error(`Choose an agenda date through ${plan.through}.`);
    return { ...context, ok: true, timeZone: profile.settings.overrides?.[day]?.location?.timeZone || zone,
      day: plan.days[0], deadlineWarnings: plan.deadlineWarnings };
  }
  if (request.operation === 'task-change') {
    const result = prepareTaskAction(profile, request.command, { now });
    if (!result.ok) return { ...context, ok: false, code: result.code, error: result.error };
    const task = result.task && { id: result.task.id, title: result.task.title, version: taskRecordVersion(result.task) };
    return { ...context, ok: true, task, occurrenceDay: result.occurrenceDay, loggedMinutes: result.loggedMinutes,
      replayed: result.replayed, projection: result.projection };
  }
  throw new Error('Use operation tasks, agenda, or task-change.');
}

try {
  const [profileFile, requestFile, ...rest] = process.argv.slice(2);
  if (!profileFile || !requestFile || rest.length) throw new Error(usage);
  const result = inspect(readJson(profileFile), readJson(requestFile));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  const message = error instanceof SyntaxError ? 'Invalid JSON in the supplied file.' : error.message;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
