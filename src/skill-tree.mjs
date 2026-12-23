import { linksForTask, validTaskDate } from './task-links.mjs';

// A goal's skill tree: its milestones in order, each milestone's tasks with their state, the «after» links between them,
// the next task to start, and the finish date the plan already gives. Milestones are gates: a later milestone's tasks
// wait for every earlier milestone, exactly as the scheduler treats them.

const id = value => String(value ?? '').trim();
export const isRecurring = task => Array.isArray(task?.repeat?.days) && task.repeat.days.some(day => Number.isInteger(day) && day >= 0 && day <= 6);

export function taskFinished(task) {
  if (task?.completed === true) return true;
  const minutes = Number(task?.minutes);
  const done = Number(task?.doneMinutes);
  return !isRecurring(task) && Number.isFinite(minutes) && minutes > 0 && Number.isFinite(done) && done >= minutes;
}

const remainingMinutes = task => taskFinished(task) ? 0 : Math.max(0, (Number(task.minutes) || 0) - (isRecurring(task) ? 0 : Number(task.doneMinutes) || 0));

// A recurring task holds its milestone open until its last day has passed.
const recurringOver = (task, today) => validTaskDate(task.repeat?.until) && validTaskDate(today) && task.repeat.until < today;

export function goalTree(state, goalId, { plan, today } = {}) {
  const goal = (state.goals ?? []).find(item => id(item.id) === id(goalId));
  if (!goal) return null;
  const goalKey = id(goal.id);
  const titles = new Map((state.goals ?? []).map(item => [id(item.id), item.title]));
  const stages = (goal.milestones ?? []).map(stage => ({ id: id(stage.id), title: stage.title, due: stage.due, tasks: [] }));
  const loose = { id: '', title: 'عام', tasks: [], loose: true };
  const nodes = new Map();
  for (const task of state.tasks ?? []) {
    if (task.habit) continue;
    const links = linksForTask(task);
    const here = links.find(link => link.goalId === goalKey);
    if (!here) continue;
    const stage = stages.find(item => item.id === here.milestoneId) ?? loose;
    const key = id(task.id);
    stage.tasks.push(key);
    const others = [...new Set(links.map(link => link.goalId).filter(other => other !== goalKey && titles.has(other)))];
    nodes.set(key, { id: key, task, stageId: stage.id, done: taskFinished(task), recurring: isRecurring(task),
      remaining: remainingMinutes(task), otherGoals: others.map(other => ({ id: other, title: titles.get(other) })) });
  }
  const order = [...(loose.tasks.length ? [loose] : []), ...stages];

  // Milestone gates, in order: open while every earlier milestone is finished.
  let gateOpen = true;
  let blocker = null;
  for (const stage of order) {
    stage.open = gateOpen || stage.loose;
    stage.blocker = stage.loose ? null : blocker;
    const members = stage.tasks.map(key => nodes.get(key));
    stage.done = members.filter(node => node.done).length;
    stage.total = members.filter(node => !node.recurring || node.done).length;
    stage.complete = members.length > 0 && members.every(node => node.done || node.recurring && recurringOver(node.task, today));
    if (!stage.loose && members.length && !stage.complete) {
      gateOpen = false;
      blocker ??= stage;
    }
  }

  const edges = [];
  for (const node of nodes.values()) {
    const before = id(node.task.dependsOn);
    if (!before) continue;
    const parent = nodes.get(before);
    if (parent) edges.push({ from: before, to: node.id, cross: parent.stageId !== node.stageId });
    else {
      const outside = (state.tasks ?? []).find(task => id(task.id) === before);
      if (outside) node.outsideAfter = { id: before, title: outside.title, done: taskFinished(outside) };
    }
  }
  const stageOf = new Map(order.map(stage => [stage.id, stage]));
  for (const node of nodes.values()) {
    const before = id(node.task.dependsOn);
    const parent = nodes.get(before);
    const stage = stageOf.get(node.stageId);
    if (node.done) node.state = 'done';
    else if (parent && !parent.done) { node.state = 'locked'; node.waitingFor = { task: parent.task.title }; }
    else if (node.outsideAfter && !node.outsideAfter.done) { node.state = 'locked'; node.waitingFor = { task: node.outsideAfter.title }; }
    else if (!stage.open) { node.state = 'locked'; node.waitingFor = { stage: stage.blocker?.title }; }
    else node.state = 'open';
  }

  const children = key => edges.filter(edge => edge.from === key).map(edge => nodes.get(edge.to));
  const chainMemo = new Map();
  const chain = node => {
    if (chainMemo.has(node.id)) return chainMemo.get(node.id);
    chainMemo.set(node.id, 0);
    const value = node.remaining + Math.max(0, ...children(node.id).map(chain));
    chainMemo.set(node.id, value);
    return value;
  };
  const opens = node => children(node.id).flatMap(child => [child, ...opens(child)]);
  const firstStart = node => plan?.tasks?.[node.id]?.bookings?.[0]?.startsAt ?? Infinity;
  const open = [...nodes.values()].filter(node => node.state === 'open');
  // The next step: the open task the plan books first; ties go to the one that unlocks the longest chain.
  const next = open.sort((a, b) => firstStart(a) - firstStart(b) || chain(b) - chain(a))[0] ?? null;
  const path = [];
  for (let node = next; node && !path.includes(node.id); ) {
    path.push(node.id);
    node = children(node.id).filter(child => !child.done).sort((a, b) => chain(b) - chain(a))[0];
  }

  const counted = [...nodes.values()].filter(node => !node.recurring || node.done);
  const done = counted.filter(node => node.done).length;
  const unfinished = [...nodes.values()].filter(node => !node.done && !node.recurring);
  const lastDays = unfinished.map(node => plan?.tasks?.[node.id]?.bookings?.at(-1)?.day).filter(validTaskDate).sort();
  const unscheduled = unfinished.some(node => (plan?.tasks?.[node.id]?.unscheduled ?? 0) > 0);
  const finish = unfinished.length ? lastDays.at(-1) ?? null : null;
  const due = validTaskDate(goal.due) ? goal.due : null;

  return {
    goal, stages: order, nodes, edges, next: next?.id ?? null, path,
    opens: next ? opens(next).length : 0,
    progress: { done, total: counted.length, percent: counted.length ? Math.round(100 * done / counted.length) : 0 },
    finish, due, unscheduled, late: Boolean(finish && due && finish > due),
  };
}

// Radial layout: the goal at the centre, each milestone a straight branch out of it. Tasks that follow each other inside a
// milestone run outward along the branch; tasks that run side by side sit next to each other. Labels go on the side of
// the node away from the branch line, so no line runs through a name.
export const treeGeometry = { stage: 145, tasks: 255, gap: 130, stagger: 100, stageGap: 190, node: 32 };

// A circular skill tree: the goal in the middle, milestones on the inner ring, every task on the outer ring inside
// its milestone's slice of the circle. Slices grow with the number of tasks, so the whole circle is used. A chain
// runs around the ring in order; crowded slices alternate between two rings. Names sit outside the ring.
export function treeLayout(tree, geometry = treeGeometry) {
  const { stage: stageMin, tasks: taskMin, gap, stagger, stageGap } = geometry;
  const stages = tree.stages;
  const total = stages.reduce((sum, stage) => sum + Math.max(1, stage.tasks.length), 0) || 1;
  const taskCount = stages.reduce((sum, stage) => sum + stage.tasks.length, 0);
  const inner = Math.max(stageMin, stages.length * stageGap / (2 * Math.PI));
  const outer = Math.max(taskMin, inner + 110, taskCount * gap / (2 * Math.PI));
  const point = (radius, theta) => ({ x: round(radius * Math.cos(theta)), y: round(radius * Math.sin(theta)) });
  const positions = { hub: { x: 0, y: 0 } };
  const labels = {};
  let farthest = outer;
  let start = -Math.PI / 2 - Math.PI * Math.max(1, stages[0]?.tasks.length ?? 1) / total;
  for (const stage of stages) {
    const width = 2 * Math.PI * Math.max(1, stage.tasks.length) / total;
    positions[stageKey(stage)] = point(inner, start + width / 2);
    const inStage = new Set(stage.tasks);
    const memo = new Map();
    const depth = key => {
      if (memo.has(key)) return memo.get(key);
      memo.set(key, 0);
      const parent = id(tree.nodes.get(key).task.dependsOn);
      const value = inStage.has(parent) ? depth(parent) + 1 : 0;
      memo.set(key, value);
      return value;
    };
    // Order around the ring: each chain stays together, earlier steps first.
    const children = new Map();
    for (const key of stage.tasks) {
      const parent = id(tree.nodes.get(key).task.dependsOn);
      if (inStage.has(parent) && depth(key) > 0) (children.get(parent) ?? children.set(parent, []).get(parent)).push(key);
    }
    const order = [];
    const visit = key => { order.push(key); for (const child of children.get(key) ?? []) visit(child); };
    for (const key of stage.tasks) if (depth(key) === 0) visit(key);
    for (const key of stage.tasks) if (!order.includes(key)) order.push(key);
    const step = width / Math.max(1, order.length);
    const crowded = outer * step < gap * 0.92;
    order.forEach((key, index) => {
      const theta = start + step * (index + 0.5);
      const radius = crowded && index % 2 ? outer + stagger : outer;
      farthest = Math.max(farthest, radius);
      positions[key] = point(radius, theta);
      // Names are centred under (or, on the top arc, over) their node, so the circle stays narrow enough for a phone.
      labels[key] = { side: Math.sin(theta) < -0.35 ? 'above' : 'below' };
    });
    start += width;
  }
  return { positions, labels, rings: [inner, outer], radius: farthest + 90 };
}

export const stageKey = stage => `stage:${stage.id}`;
const round = value => Math.round(value * 10) / 10;

// Positions the owner dragged, on top of the default layout; stale ids are ignored.
export function withSavedPositions(layout, saved) {
  if (!saved || typeof saved !== 'object') return layout;
  const positions = { ...layout.positions };
  for (const [key, value] of Object.entries(saved)) {
    if (key in positions && key !== 'hub' && Number.isFinite(value?.x) && Number.isFinite(value?.y)) positions[key] = { x: value.x, y: value.y };
  }
  return { ...layout, positions };
}

// The path between two points, trimmed so it stops at the edge of each node rather than its centre. A trim is a radius
// for a round node or { w, h } half-sizes for a box.
// curve: true bends toward the centre (a link across slices); 'arc' follows the ring around the centre (a chain).
export function edgePath(from, to, { curve = false, trimStart = 0, trimEnd = 0 } = {}) {
  let control = curve === true ? { x: (from.x + to.x) * 0.3, y: (from.y + to.y) * 0.3 } : null;
  if (curve === 'arc') {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const radius = (Math.hypot(from.x, from.y) + Math.hypot(to.x, to.y)) / 2;
    const length = Math.hypot(mid.x, mid.y);
    const k = length > 1 ? Math.min(1.5, radius * radius / (length * length)) : 1;
    if (k > 1.005) control = { x: mid.x * k, y: mid.y * k };
  }
  const toward = (a, b, trim) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const distance = typeof trim === 'number' ? trim : Math.min(trim.w / (Math.abs(ux) || 1e-9), trim.h / (Math.abs(uy) || 1e-9)) + 4;
    return { x: round(a.x + ux * distance), y: round(a.y + uy * distance) };
  };
  const start = toward(from, control ?? to, trimStart);
  const end = toward(to, control ?? from, trimEnd);
  return control ? `M${start.x} ${start.y} Q ${round(control.x)} ${round(control.y)} ${end.x} ${end.y}` : `M${start.x} ${start.y} L${end.x} ${end.y}`;
}
