import assert from 'node:assert/strict';
import test from 'node:test';
import { edgePath, goalTree, stageKey, treeLayout, withSavedPositions } from '../src/skill-tree.mjs';

const state = () => ({
  goals: [
    { id: 'novel', title: 'إنهاء الرواية', goalType: 'practical', due: '2027-02-15', milestones: [{ id: 'm1', title: 'المسودة' }, { id: 'm2', title: 'التحرير' }] },
    { id: 'channel', title: 'قناة الكتابة', goalType: 'distribution', milestones: [] },
  ],
  tasks: [
    { id: 1, title: 'الفصل ١', minutes: 60, completed: true, goalId: 'novel', milestoneId: 'm1' },
    { id: 2, title: 'الفصل ٢', minutes: 60, dependsOn: 1, goalId: 'novel', milestoneId: 'm1' },
    { id: 3, title: 'الفصل ٣', minutes: 90, dependsOn: 2, goalId: 'novel', milestoneId: 'm1' },
    { id: 4, title: 'مراجعة', minutes: 30, goalId: 'novel', milestoneId: 'm2' },
    { id: 5, title: 'دورة', minutes: 45, goalId: 'novel', milestoneId: 'm2', goalLinks: [{ goalId: 'channel' }] },
    { id: 6, title: 'عادة', habit: true, goalId: 'novel' },
  ],
});

test('states follow «after» links and milestone gates', () => {
  const tree = goalTree(state(), 'novel', { today: '2026-12-11' });
  const at = key => tree.nodes.get(key).state;
  assert.equal(at('1'), 'done');
  assert.equal(at('2'), 'open');
  assert.equal(at('3'), 'locked');
  assert.deepEqual(tree.nodes.get('3').waitingFor, { task: 'الفصل ٢' });
  assert.equal(at('4'), 'locked', 'the second milestone waits for the first');
  assert.deepEqual(tree.nodes.get('4').waitingFor, { stage: 'المسودة' });
  assert.equal(tree.nodes.has('6'), false, 'habits are not tree nodes');
  assert.deepEqual(tree.nodes.get('5').otherGoals, [{ id: 'channel', title: 'قناة الكتابة' }]);
  assert.deepEqual(tree.progress, { done: 1, total: 5, percent: 20 });
});

test('the next step is the open task the plan books first, and the path follows its chain', () => {
  const plan = { tasks: { 2: { bookings: [{ startsAt: 100, day: '2026-12-12' }] }, 3: { bookings: [{ startsAt: 200, day: '2026-12-20' }] }, 4: { bookings: [{ day: '2027-01-03' }] } } };
  const tree = goalTree(state(), 'novel', { plan, today: '2026-12-11' });
  assert.equal(tree.next, '2');
  assert.deepEqual(tree.path, ['2', '3']);
  assert.equal(tree.opens, 1);
  assert.equal(tree.finish, '2027-01-03');
  assert.equal(tree.late, false);
});

test('a finished milestone opens the next one', () => {
  const data = state();
  for (const task of data.tasks) if (task.milestoneId === 'm1') task.completed = true;
  const tree = goalTree(data, 'novel', { today: '2026-12-11' });
  assert.equal(tree.nodes.get('4').state, 'open');
  assert.equal(tree.stages[0].complete, true);
});

test('layout gives every node a place, branches out from the centre, and keeps dragged positions', () => {
  const tree = goalTree(state(), 'novel', { today: '2026-12-11' });
  const layout = treeLayout(tree);
  for (const key of tree.nodes.keys()) assert.ok(layout.positions[key], key);
  for (const stage of tree.stages) assert.ok(layout.positions[stageKey(stage)]);
  const [a, b, c] = ['1', '2', '3'].map(key => layout.positions[key]);
  const angle = point => Math.atan2(point.y, point.x);
  const radius = point => Math.hypot(point.x, point.y);
  assert.ok(Math.abs(radius(a) - radius(c)) < 1 && radius(a) > 250, 'tasks sit on the outer ring');
  assert.ok(angle(a) < angle(b) && angle(b) < angle(c), 'a chain runs around the ring in order');
  const [d, e] = ['4', '5'].map(key => layout.positions[key]);
  assert.ok(Math.hypot(d.x - e.x, d.y - e.y) > 100, 'side-by-side tasks do not overlap');
  const moved = withSavedPositions(layout, { 2: { x: 5, y: 6 }, gone: { x: 1, y: 1 }, hub: { x: 9, y: 9 } });
  assert.deepEqual(moved.positions['2'], { x: 5, y: 6 });
  assert.equal(moved.positions.gone, undefined);
  assert.deepEqual(moved.positions.hub, { x: 0, y: 0 });
});

test('edges stop at the edge of each node', () => {
  assert.equal(edgePath({ x: 0, y: 0 }, { x: 0, y: 100 }, { trimStart: 10, trimEnd: 20 }), 'M0 10 L0 80');
});
