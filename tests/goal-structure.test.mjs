import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterGoals, goalDetails, goalDomainFilters, goalMetadataForSave, goalScope, goalTrackFilters,
  milestoneDetails, milestonePlanDateProblem } from '../src/goal-structure.mjs';
import { taskGoalWindow } from '../src/task-links.mjs';

test('track and phase views retain the original goal identity and ordering', () => {
  const goals = [
    { id: 'legacy' },
    { id: 'first', track: '  عمل   تجريبي ', goalType: 'practical', goalPhase: 'backlog' },
    { id: 'second', track: 'عمل تجريبي', goalType: 'distribution' },
  ];
  assert.deepEqual(goalTrackFilters(goals), [{ value: 'track:عمل تجريبي', label: 'عمل تجريبي' }]);
  assert.deepEqual(filterGoals(goals, 'track:عمل تجريبي'), [goals[1], goals[2]]);
  assert.deepEqual(filterGoals(goals, 'phase:backlog'), [goals[1]]);
  assert.deepEqual(filterGoals(goals, 'phase:active'), [goals[0], goals[2]]);
  assert.equal(filterGoals(goals, ''), goals);
  assert.equal(goalDetails({ goalType: 'unknown', goalPhase: 'unknown' }).goalType, '');
});

test('project choices scope duplicate track names to their own domains and preserve legacy tracks', () => {
  const goals = [
    { id: 'legacy', track: 'الإطلاق' },
    { id: 'work', workDomain: ' هندسة   البرمجيات ', track: 'الإطلاق', goalType: 'practical' },
    { id: 'learning', workDomain: 'هندسة البرمجيات', goalType: 'learning' },
    { id: 'writing', workDomain: 'الأدب: الرواية', track: 'الإطلاق', goalType: 'practical' },
  ];
  const [software, literature] = goalDomainFilters(goals);
  assert.equal(software.label, 'هندسة البرمجيات');
  assert.deepEqual(filterGoals(goals, software.value), [goals[1], goals[2]]);
  assert.deepEqual(filterGoals(goals, literature.value), [goals[3]]);
  const [legacy, softwareProject, literatureProject] = goalTrackFilters(goals);
  assert.notEqual(softwareProject.value, literatureProject.value);
  assert.deepEqual(filterGoals(goals, legacy.value), [goals[0]]);
  assert.deepEqual(filterGoals(goals, softwareProject.value), [goals[1], goals[2]]);
  assert.deepEqual(filterGoals(goals, literatureProject.value), [goals[3]]);
  assert.equal(goalDetails(goals[0]).workDomain, '');
  assert.equal(goals[1].workDomain, ' هندسة   البرمجيات ');
});

test('learning and distribution are shared across the domain projects without mutating stored links', () => {
  const domain = 'هندسة البرمجيات';
  const savedShared = { id: 'learn', workDomain: domain, goalType: 'learning', track: 'مسار قديم', milestones: [{ id: 'milestone' }] };
  const distribution = { id: 'distribute', workDomain: domain, goalType: 'distribution' };
  const alpha = { id: 'alpha', workDomain: domain, goalType: 'practical', track: 'ألف' };
  const beta = { id: 'beta', workDomain: domain, goalType: 'practical', track: 'باء' };
  const other = { id: 'other', workDomain: 'الأدب', goalType: 'learning' };
  const goals = [savedShared, alpha, distribution, beta, other];
  const [alphaFilter, betaFilter] = goalTrackFilters(goals);
  assert.equal(goalTrackFilters(goals).length, 2);
  assert.deepEqual(filterGoals(goals, alphaFilter.value), [savedShared, alpha, distribution]);
  assert.deepEqual(filterGoals(goals, betaFilter.value), [savedShared, distribution, beta]);
  assert.deepEqual(goalScope(savedShared), { workDomain: domain, track: '', shared: true });
  assert.equal(savedShared.track, 'مسار قديم');
  assert.equal(savedShared.milestones[0].id, 'milestone');
});

test('new shared goals use a work domain while older metadata remains available for later edits', () => {
  const domain = 'الهندسة';
  assert.equal(goalMetadataForSave({ workDomain: domain, track: 'مشروع', goalType: 'distribution' }).metadata.track, undefined);
  assert.equal(goalMetadataForSave({ workDomain: domain, track: 'مشروع', goalType: 'practical' }).metadata.track, 'مشروع');
  assert.ok(goalMetadataForSave({ goalType: 'distribution' }).issue);
  const legacy = { id: 'old', track: 'مسار سابق', goalType: 'learning' };
  assert.equal(goalMetadataForSave(legacy, legacy).metadata.track, legacy.track);
  assert.equal(goalMetadataForSave({ ...legacy, workDomain: domain }, legacy).metadata.track, legacy.track);
  assert.ok(goalMetadataForSave({ ...legacy, goalType: 'distribution' }, legacy).issue);
});

test('milestone planning dates never extend or assign a binding deadline', () => {
  const goal = { id: 'goal', due: '2026-12-20', milestones: [{ id: 'stage', due: '2026-12-12' }] };
  const stage = { ...goal.milestones[0], ...milestoneDetails({ primaryDate: '2026-12-10', fallbackDate: '2026-12-11', completionEvidence: '  ملف تجريبي ' }) };
  assert.equal(stage.completionEvidence, 'ملف تجريبي');
  assert.equal(milestonePlanDateProblem(stage, stage.due), '');
  assert.ok(milestonePlanDateProblem({ ...stage, fallbackDate: '2026-12-14' }, stage.due));
  assert.ok(milestonePlanDateProblem({ ...stage, primaryDate: '2026-02-30' }, stage.due));
  const goals = new Map([['goal', { ...goal, milestones: [stage] }]]);
  assert.equal(taskGoalWindow({ goalId: 'goal', milestoneId: 'stage' }, goals).end, '2026-12-12');
});
