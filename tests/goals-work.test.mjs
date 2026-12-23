import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goalWorkPlace, legacyDomainId, legacyProjectId, migrateWorkStructure, parseTags, placeGoalForSave, removeDomain,
  removeProject, saveDomain, saveProject, taskWorkPlace, workStructure, workTree } from '../src/goals-work.mjs';
import { estimateTaskMinutes } from '../src/task-backlog.mjs';

const legacy = () => ({
  goals: [
    { id: 'g1', title: 'إطلاق Skilltree', workDomain: 'هندسة البرمجيات', track: 'Skilltree', goalType: 'practical', due: '2027-01-01' },
    { id: 'g2', title: 'تعلم Rust', workDomain: ' هندسة  البرمجيات ', goalType: 'learning' },
    { id: 'g3', title: 'نشر المؤامرة', workDomain: 'الأدب', track: 'المؤامرة' },
    { id: 'g4', title: 'هدف قديم' },
    { id: 'g5', title: 'مسار بلا مجال', track: 'SalesUp' },
  ],
});

test('migration turns free-text domain and track into records without losing the text', () => {
  const state = legacy();
  const next = migrateWorkStructure(state);
  assert.deepEqual(next.workDomains.map(item => item.title), ['هندسة البرمجيات', 'الأدب']);
  assert.deepEqual(next.workProjects.map(item => [item.title, item.domainId]),
    [['Skilltree', legacyDomainId('هندسة البرمجيات')], ['المؤامرة', legacyDomainId('الأدب')], ['SalesUp', '']]);
  assert.equal(next.goals[0].projectId, legacyProjectId('هندسة البرمجيات', 'Skilltree'));
  assert.equal(next.goals[0].track, 'Skilltree');
  assert.equal(next.goals[0].workDomain, 'هندسة البرمجيات');
  assert.equal(next.goals[1].domainId, legacyDomainId('هندسة البرمجيات'));
  assert.equal(next.goals[3], state.goals[3], 'unplaced goals are untouched');
  assert.equal(state.workDomains, undefined, 'input is not mutated');
  assert.equal(migrateWorkStructure(next), next, 'migration is idempotent');
  assert.deepEqual(workStructure(state), workStructure(next));
});

test('legacy text joins an existing record with the same title', () => {
  const state = { workDomains: [{ id: 'd1', title: 'الأدب' }], workProjects: [], goals: [{ id: 'g', workDomain: 'الأدب', goalType: 'distribution' }] };
  assert.equal(workStructure(state).goals[0].domainId, 'd1');
});

test('domains and projects are added, renamed and removed only when empty', () => {
  let ids = 0;
  const makeId = () => `id${++ids}`;
  let result = saveDomain({ goals: [] }, { title: 'الأدب' }, makeId);
  assert.equal(result.domain.id, 'id1');
  assert.equal(saveDomain(result.state, { title: ' الأدب ' }, makeId).error, 'يوجد النوع بهذا الاسم.');
  assert.equal(saveDomain(result.state, { title: '' }, makeId).error, 'أدخل اسم النوع.');
  result = saveProject(result.state, { title: 'العرق الأسمى', domainId: 'id1' }, makeId);
  assert.deepEqual(result.project, { id: 'id2', title: 'العرق الأسمى', domainId: 'id1' });
  assert.equal(saveProject(result.state, { title: 'x', domainId: 'missing' }, makeId).error, 'النوع لم يعد متاحًا.');
  assert.match(removeDomain(result.state, 'id1').error, /فئات/);
  const withGoal = { ...result.state, goals: [{ id: 'g', projectId: 'id2', goalType: 'practical' }] };
  assert.match(removeProject(withGoal, 'id2').error, /أهداف/);
  const empty = removeProject(result.state, 'id2').state;
  assert.deepEqual(removeDomain(empty, 'id1').state.workDomains, []);
  const renamed = saveDomain(result.state, { id: 'id1', title: 'الروايات' }, makeId);
  assert.equal(renamed.state.workDomains[0].title, 'الروايات');
});

test('goal placement: reach and learning attach to a domain, practical to a project, and a deadline is required', () => {
  const structure = workStructure({ workDomains: [{ id: 'd', title: 'هندسة البرمجيات' }],
    workProjects: [{ id: 'p', title: 'SalesUp', domainId: 'd' }], goals: [] });
  assert.equal(placeGoalForSave(structure, { id: 'g' }, { goalType: 'learning', domainId: 'd' }).error, 'اختر آخر موعد للهدف.');
  assert.equal(placeGoalForSave(structure, { id: 'g' }, { goalType: 'practical', due: '2027-02-01' }).error, 'اختر فئة الهدف العملي.');
  assert.equal(placeGoalForSave(structure, { id: 'g' }, { goalType: 'distribution', due: '2027-02-01' }).error, 'اختر نوع الهدف.');
  const reach = placeGoalForSave(structure, { id: 'g', projectId: 'p' }, { goalType: 'distribution', domainId: 'd', due: '2027-02-01' }).goal;
  assert.equal(reach.domainId, 'd');
  assert.equal(reach.projectId, undefined);
  const practical = placeGoalForSave(structure, { id: 'g' }, { goalType: 'practical', projectId: 'p', due: '2027-02-01' }).goal;
  assert.deepEqual([practical.projectId, practical.track, practical.workDomain], ['p', 'SalesUp', 'هندسة البرمجيات']);
  const fresh = placeGoalForSave(structure, { id: 'n' }, { goalType: 'practical', newProject: 'Skilltree', domainId: 'd', due: '2027-02-01' }).goal;
  const after = workStructure({ ...structure, workDomains: structure.domains, workProjects: structure.projects, goals: [fresh] });
  const { project, domain } = goalWorkPlace(after, fresh);
  assert.equal(project.title, 'Skilltree');
  assert.equal(domain.id, 'd');
});

test('the tree nests domain goals, projects and practical goals; tasks infer their project', () => {
  const structure = workStructure(legacy());
  const tree = workTree(structure);
  const [software, literature] = tree.domains;
  assert.deepEqual(software.goals.map(goal => goal.id), ['g2']);
  assert.deepEqual(software.projects.map(project => [project.title, project.goals.map(goal => goal.id)]), [['Skilltree', ['g1']]]);
  assert.deepEqual(literature.projects[0].goals.map(goal => goal.id), ['g3']);
  assert.deepEqual(tree.looseProjects.map(project => project.title), ['SalesUp']);
  assert.deepEqual(tree.looseGoals.map(goal => goal.id), ['g4']);
  const place = taskWorkPlace(structure, { goalId: 'g1' });
  assert.equal(place.project.title, 'Skilltree');
  assert.equal(place.domain.title, 'هندسة البرمجيات');
  assert.deepEqual(taskWorkPlace(structure, {}), {});
});

test('tags are trimmed, unique and bounded', () => {
  assert.deepEqual(parseTags('#بحث، كتابة, بحث ,, '), ['بحث', 'كتابة']);
  assert.equal(parseTags(Array.from({ length: 20 }, (_, index) => `t${index}`)).length, 12);
});

test('duration estimate comes from similar tasks', () => {
  const tasks = [
    { id: 1, minutes: 50, goalId: 'g', milestoneId: 'm' }, { id: 2, minutes: 70, goalId: 'g', milestoneId: 'm' },
    { id: 3, minutes: 20, tags: ['قراءة'] }, { id: 4, minutes: 25, tags: ['قراءة'] },
  ];
  assert.equal(estimateTaskMinutes(tasks, { goalId: 'g', milestoneId: 'm' }), 50);
  assert.equal(estimateTaskMinutes(tasks, { tags: ['قراءة'] }), 20);
  assert.equal(estimateTaskMinutes(tasks, {}), 30);
});
