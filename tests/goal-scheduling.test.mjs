import assert from 'node:assert/strict';
import test from 'node:test';
import * as schedule from '../src/schedule.mjs';
import { planReminders } from '../src/reminders.mjs';
import { deadlineRiskFor, focusFor } from '../src/today-flow.mjs';
import { buildWidgetSnapshot } from '../src/widget-model.mjs';

const day = '2026-11-22';
const tomorrow = '2026-11-23';
const options = { from: day, now: `${day}T08:00:00Z`, days: 2 };
const allDays = [0, 1, 2, 3, 4, 5, 6];
const block = { id: 'work', title: 'العمل', kind: 'work', start: '09:00', end: '13:00', categoryIds: ['work'] };
const goal = { id: 'goal', title: 'الهدف', milestones: [{ id: 'stage', title: 'المرحلة' }] };
const inGoal = { goalId: goal.id };
const inStage = { ...inGoal, milestoneId: 'stage' };
const task = (id, detail = {}) => ({ id, title: id, categoryId: 'work', priority: 1, minutes: 30, ...detail });

function profile(tasks, blocks = [block], goals = [goal]) {
  return {
    tasks, goals, routines: {}, modules: [],
    categories: [{ id: 'work', title: 'العمل', days: allDays, split: true, minPart: 15 }],
    settings: { ...schedule.defaultSettings, flexibleTime: true, location: { timeZone: 'UTC' },
      workDays: allDays, schedules: { work: blocks, rest: [] } },
  };
}

const queue = (plan, index = 0) => plan.days[index].bookings.map(item => item.taskId);

test('linking and unlinking the second equally important task reorders the calendar, Today, widget and reminders', () => {
  const later = task('second');
  const input = profile([task('first'), later], [{ ...block, end: '10:00' }]);
  const original = structuredClone(input);
  const before = schedule.buildPlan(input, options);
  assert.deepEqual(queue(before), ['first', 'second']);

  const linked = { ...later, ...inStage };
  const { plan, conflict } = schedule.reviewTaskChange(input, linked, options);
  assert.equal(conflict, null);
  assert.deepEqual(queue(plan), ['second', 'first']);
  assert.ok(plan.tasks.second.order < plan.tasks.first.order);
  assert.equal(plan.goals.goal.milestones.stage.total, 1);
  assert.deepEqual(input, original);

  const updated = { ...input, tasks: [input.tasks[0], linked] };
  const opening = `${day}T09:00:00Z`;
  const currentPlan = schedule.buildPlan(updated, { ...options, now: opening });
  assert.equal(focusFor(updated, currentPlan, day, opening).task.id, 'second');
  assert.equal(buildWidgetSnapshot(updated, new Date(opening)).sections.today.rows[0].title, 'second');
  const reminders = planReminders({ state: updated, plan, now: options.now });
  assert.deepEqual(reminders.filter(item => item.kind === 'task').map(item => [item.target, item.at]), [
    ['second', Date.parse(opening)], ['first', Date.parse(`${day}T09:30:00Z`)],
  ]);

  const unlinked = schedule.reviewTaskChange(updated, later, options);
  assert.equal(unlinked.conflict, null);
  assert.deepEqual(queue(unlinked.plan), ['first', 'second']);
});

test('valid milestones rank above goals, stale links do not create priority, and equivalent tasks keep their order', () => {
  const input = profile([
    task('deleted-goal', { goalId: 'deleted', milestoneId: 'stage' }),
    task('direct', inGoal), task('stage-first', inStage), task('stage-second', inStage),
    task('deleted-stage', { ...inGoal, milestoneId: 'deleted' }), task('ordinary'),
  ]);
  const plan = schedule.buildPlan(input, options);
  const ordered = ['stage-first', 'stage-second', 'direct', 'deleted-stage', 'deleted-goal', 'ordinary'];
  assert.deepEqual(queue(plan), ordered);
  const allocationOrder = ordered.map(id => plan.tasks[id].order);
  assert.ok(allocationOrder.every((rank, index) => Number.isInteger(rank) && (index === 0 || rank > allocationOrder[index - 1])));
});

test('fixed weeks keep inherited deadlines, manual priority and the explicit start advantage ahead of a goal tie-breaker', () => {
  const datedGoal = { ...goal, due: tomorrow, milestones: [{ id: 'earlier-stage', due: day }, ...goal.milestones] };
  const input = profile([
    task('linked', { ...inStage, due: tomorrow, priority: 2 }),
    task('urgent', { due: tomorrow }),
    task('explicit-start', { earliest: day, due: tomorrow, priority: 2 }),
    task('earlier-stage', { ...inGoal, milestoneId: 'earlier-stage', priority: 4 }),
  ], [block], [datedGoal]);
  const plan = schedule.buildPlan({ ...input, settings: { ...input.settings, flexibleTime: false } }, options);
  assert.deepEqual(queue(plan), ['earlier-stage', 'urgent', 'explicit-start', 'linked']);
  assert.equal(plan.tasks['earlier-stage'].due, day);
  assert.equal(plan.tasks.linked.due, tomorrow);
});

test('goal and milestone start and end dates constrain task placement', () => {
  const later = '2026-11-24';
  const bounded = { ...goal, startDate: tomorrow, due: later,
    milestones: [{ ...goal.milestones[0], startDate: later, due: later }] };
  const input = profile([task('stage', inStage), task('direct', inGoal), task('impossible', { ...inStage, due: tomorrow })], [block], [bounded]);
  const plan = schedule.buildPlan(input, { ...options, days: 3 });
  assert.deepEqual(queue(plan), []);
  assert.deepEqual(queue(plan, 1), ['direct']);
  assert.deepEqual(queue(plan, 2), ['stage']);
  assert.equal(plan.tasks.impossible.reason, 'deadline');
});

test('goal priority flows through its prerequisite and respects fixed and active reservations', () => {
  const urgentSlot = { day, start: 540 };
  const calendarSlot = { day, start: 570, end: 600, blockId: block.id, offset: 30 };
  const input = profile([task('ordinary'), task('linked', { ...inStage, dependsOn: 'prerequisite' }),
    task('prerequisite', { priority: 4 }), task('pinned', { priority: 4, calendarSlot }), task('appointment', { priority: 3, urgentSlot })]);
  const plan = schedule.buildPlan(input, options);
  assert.deepEqual(queue(plan), ['appointment', 'pinned', 'prerequisite', 'linked', 'ordinary']);
  assert.equal(plan.tasks.appointment.bookings[0].start, urgentSlot.start);
  assert.equal(plan.tasks.pinned.bookings[0].start, calendarSlot.start);
  assert.ok(plan.tasks.prerequisite.bookings[0].endsAt <= plan.tasks.linked.bookings[0].startsAt);

  const now = `${day}T10:05:00Z`;
  const activeFocus = { taskId: 'ordinary', day, blockId: block.id, minutes: 30,
    startedAt: Date.parse(`${day}T10:00:00Z`), dueAt: Date.parse(`${day}T10:30:00Z`) };
  const focused = schedule.buildPlan({ ...input, activeFocus }, { ...options, now });
  assert.equal(focused.tasks.ordinary.bookings[0].focusing, true);
  assert.ok(focused.tasks.ordinary.bookings[0].endsAt <= focused.tasks.linked.bookings[0].startsAt);
});

test('a milestone deadline edit flags an older recurring commitment even if its first occurrence still fits', () => {
  const repeating = task('repeating', { priority: 3, repeat: { days: [0, 1], from: day, until: tomorrow } });
  const linked = task('linked', { ...inStage, earliest: tomorrow });
  const input = profile([repeating, linked], [{ ...block, end: '09:30' }]);
  const before = schedule.buildPlan(input, options);
  assert.deepEqual(queue(before), ['repeating']);
  assert.deepEqual(queue(before, 1), ['repeating']);

  const draft = { ...goal, milestones: [{ ...goal.milestones[0], due: tomorrow }] };
  const reviewed = schedule.reviewGoalChange(input, draft, options);
  assert.ok(reviewed.conflict);
  assert.deepEqual(reviewed.affected.map(item => item.id), ['repeating']);
  assert.equal(reviewed.plan.tasks.repeating.occurrences[day].unscheduled, 0);
  assert.equal(reviewed.plan.tasks.repeating.occurrences[tomorrow].unscheduled, 30);
  assert.equal(input.goals[0].milestones[0].due, undefined);
  const risk = deadlineRiskFor(input, reviewed.plan, day);
  assert.deepEqual([risk.task.id, risk.day, risk.due, risk.shortfall], ['repeating', tomorrow, tomorrow, 30]);
  const notification = planReminders({ state: input, plan: reviewed.plan, now: options.now, settings: { financeTime: '08:45' } })
    .find(item => item.kind === 'deadline');
  assert.equal(notification?.target, `repeating~${tomorrow}`);
});

test('a goal deadline cannot create a shortfall for its own linked work', () => {
  const input = profile([task('linked', { ...inStage, minutes: 60 })], [{ ...block, end: '09:30' }]);
  const draft = { ...goal, due: day };
  const reviewed = schedule.reviewGoalChange(input, draft, options);
  assert.ok(reviewed.conflict);
  assert.equal(reviewed.plan.tasks.linked.unscheduled, 30);
  assert.equal(reviewed.plan.goals.goal.milestones.stage.unscheduled, 30);
});

test('a newly shortened stage reports which approved time would be lost', () => {
  const reserve = { id: 'family', title: 'الأسرة', kind: 'family', start: '17:00', end: '18:00', fallback: true };
  const approvedSlot = { day: tomorrow, start: 1020, end: 1050, blockId: reserve.id };
  const input = profile([task('linked', { ...inStage, approvedSlot })], [reserve]);
  assert.equal(schedule.buildPlan(input, options).tasks.linked.bookings[0].fallback, true);
  const draft = { ...goal, milestones: [{ ...goal.milestones[0], due: day }] };
  const review = schedule.reviewGoalChange(input, draft, options);
  assert.equal(review.conflict, 'displaced');
  assert.deepEqual(review.affected.map(item => item.id), ['linked']);
  assert.deepEqual(input.tasks[0].approvedSlot, approvedSlot);
});

test('a milestone start outside the default horizon is reached even without an end date', () => {
  const start = schedule.shiftDate(day, 120);
  const later = { ...goal, milestones: [{ ...goal.milestones[0], startDate: start }] };
  const input = profile([task('linked', inStage)], [block], [later]);
  const plan = schedule.buildPlan(input, options);
  assert.equal(plan.tasks.linked.bookings[0]?.day, start);
  assert.equal(plan.tasks.linked.unscheduled, 0);
});

test('urgent work advances today when milestone work can still finish by its deadline', () => {
  const dated = { ...goal, milestones: [{ ...goal.milestones[0], due: tomorrow }] };
  const input = profile([task('linked', { ...inStage, priority: 2, minutes: 60 }), task('urgent', { minutes: 60 })],
    [{ ...block, end: '10:00' }], [dated]);
  const plan = schedule.buildPlan(input, options);
  assert.deepEqual(queue(plan), ['urgent']);
  assert.deepEqual(queue(plan, 1), ['linked']);
  assert.equal(plan.tasks.linked.unscheduled, 0);
});

test('urgent work waits when advancing it would break a milestone deadline', () => {
  const dated = { ...goal, milestones: [{ ...goal.milestones[0], due: day }] };
  const input = profile([task('linked', { ...inStage, priority: 2, minutes: 60 }), task('urgent', { minutes: 60 })],
    [{ ...block, end: '10:00' }], [dated]);
  const plan = schedule.buildPlan(input, options);
  assert.deepEqual(queue(plan), ['linked']);
  assert.deepEqual(queue(plan, 1), ['urgent']);
  assert.equal(plan.tasks.linked.unscheduled, 0);
});

test('equally urgent milestone work retains its earlier place even when it has extra time before its deadline', () => {
  const dated = { ...goal, milestones: [{ ...goal.milestones[0], due: tomorrow }] };
  const input = profile([task('ordinary', { minutes: 60 }), task('linked', { ...inStage, minutes: 60 })],
    [{ ...block, end: '10:00' }], [dated]);
  const plan = schedule.buildPlan(input, options);
  assert.deepEqual(queue(plan), ['linked']);
  assert.deepEqual(queue(plan, 1), ['ordinary']);
  assert.equal(plan.tasks.linked.unscheduled, 0);
});

test('several urgent candidates can use only the time left before a split milestone deadline', () => {
  const dated = { ...goal, milestones: [{ ...goal.milestones[0], due: tomorrow }] };
  const input = profile([task('linked', { ...inStage, priority: 2, minutes: 90 }), task('first'), task('second')],
    [{ ...block, end: '10:00' }], [dated]);
  const plan = schedule.buildPlan(input, { ...options, days: 3 });
  assert.deepEqual(queue(plan), ['first', 'linked']);
  assert.deepEqual(queue(plan, 1), ['linked']);
  assert.deepEqual(queue(plan, 2), ['second']);
  assert.equal(plan.tasks.linked.unscheduled, 0);
  assert.deepEqual(plan.tasks.linked.bookings.map(part => [part.day, part.minutes]), [[day, 30], [tomorrow, 60]]);
});

test('multiple milestones can jointly fill the window without borrowing from another day', () => {
  const dated = { ...goal, milestones: [{ ...goal.milestones[0], due: day }, { id: 'other-stage', due: day }] };
  const urgent = Array.from({ length: 100 }, (_, index) => task(`urgent-${index}`));
  const input = profile([...urgent, task('linked', { ...inStage, priority: 2 }),
    task('linked-other', { ...inGoal, milestoneId: 'other-stage', priority: 2 })], [{ ...block, end: '10:00' }], [dated]);
  const plan = schedule.buildPlan(input, options);
  assert.deepEqual(queue(plan), ['linked', 'linked-other']);
  assert.deepEqual(queue(plan, 1), ['urgent-0', 'urgent-1']);
  assert.equal(plan.goals.goal.unscheduled, 0);
  assert.equal(plan.goals.goal.milestones.stage.available, 0);
  assert.equal(plan.goals.goal.milestones['other-stage'].available, 0);
});

test('many mixed schedules keep reservations disjoint, protect deadlines and preserve prerequisite order', () => {
  let seed = 81017;
  const pick = items => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return items[Math.floor(seed / 2 ** 32 * items.length)];
  };
  const thirdDay = schedule.shiftDate(day, 2);
  for (let sample = 0; sample < 128; sample += 1) {
    const stages = [{ ...goal.milestones[0], due: pick([day, tomorrow, thirdDay]), startDate: pick([undefined, day]) }];
    const dated = { ...goal, due: thirdDay, milestones: stages };
    const secondBlock = { ...block, id: 'shared', start: '11:30', end: '12:30', categoryIds: ['work', 'other'] };
    const tasks = Array.from({ length: 14 }, (_, index) => {
      const link = pick([{}, inGoal, inStage]);
      return task(`task-${index}`, { ...link, categoryId: pick(['work', 'other']), minutes: pick([15, 30, 45, 75, 90]),
        priority: pick([1, 2, 3, 4]), due: pick([undefined, day, tomorrow, thirdDay]), earliest: pick([undefined, day, tomorrow]),
        contiguous: pick([false, false, true]), dependsOn: index > 0 ? pick([undefined, undefined, `task-${index - 1}`]) : undefined });
    });
    const input = profile(tasks, [{ ...block, end: '10:15' }, secondBlock], [dated]);
    input.categories.push({ id: 'other', title: 'فئة ثانية', days: allDays, split: true, minPart: 15 });
    for (const category of input.categories) Object.assign(category, {
      dailyMaxMinutes: pick([undefined, 60, 90]), weeklyMaxMinutes: pick([undefined, 120, 180]),
    });
    const view = { ...options, days: 6 };
    const plan = schedule.buildPlan(input, view);
    const dateFirst = schedule.buildPlan({ ...input, settings: { ...input.settings, flexibleTime: false } }, view);
    const setting = `sample ${sample}`;
    for (const date of plan.days) {
      for (let index = 1; index < date.bookings.length; index += 1) {
        assert.ok(date.bookings[index - 1].end <= date.bookings[index].start, `${setting}: overlap on ${date.date}`);
      }
      for (const category of input.categories) {
        const usage = date.bookings.filter(part => part.categoryId === category.id).reduce((total, part) => total + part.minutes, 0);
        assert.ok(usage <= (category.dailyMaxMinutes ?? Infinity), `${setting}: daily capacity for ${category.id}`);
      }
    }
    for (const item of tasks) {
      const result = plan.tasks[item.id];
      const expectedDue = [item.due, item.goalId && dated.due, item.milestoneId && stages[0].due].filter(Boolean).sort()[0];
      assert.equal(result.due, expectedDue, `${setting}: effective deadline for ${item.id}`);
      if (expectedDue) assert.ok(result.unscheduled <= dateFirst.tasks[item.id].unscheduled, `${setting}: protected shortfall for ${item.id}`);
      assert.ok(result.bookings.every(booking => (!expectedDue || booking.day <= expectedDue) && (!item.earliest || booking.day >= item.earliest)),
        `${setting}: bounds for ${item.id}`);
      assert.equal(result.bookings.reduce((sum, booking) => sum + booking.minutes, result.unscheduled), item.minutes, `${setting}: accounting for ${item.id}`);
      if (item.contiguous) assert.ok(result.bookings.length <= 1, `${setting}: contiguous placement for ${item.id}`);
      if (item.dependsOn && result.bookings.length) {
        const previous = plan.tasks[item.dependsOn];
        assert.equal(previous.unscheduled, 0, `${setting}: prerequisite incomplete for ${item.id}`);
        assert.ok(previous.bookings.at(-1).endsAt <= result.bookings[0].startsAt, `${setting}: prerequisite ordering for ${item.id}`);
      }
    }
  }
});
