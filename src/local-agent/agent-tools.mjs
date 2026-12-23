// The tools the built-in model sees. A small model does best with one flat tool per action and names instead of
// IDs, so each tool here finds the task, goal or person by what the owner called it, then calls the very
// same Tasky operation Hermes uses (src/tasky-operations.mjs) with its full checks, preview and approval.
import { parseTaskyCall, taskyTools } from '../../scripts/tasky-mcp-tools.mjs';
import { validGoalLifeArea } from '../life-areas.mjs';

const fail = (code, message, extra) => ({ ok: false, code, message, ...extra });
// Arabic spelling variants (أمي/امي, الثالثة/الثالثه) and diacritics should not stop a match.
export const normalize = text => String(text ?? '').normalize('NFKC').toLocaleLowerCase()
  .replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();

const string = (description, extra = {}) => ({ type: 'string', description, ...extra });
const integer = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const day = description => string(`${description} (YYYY-MM-DD)`, { pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const weekdays = { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Weekdays it repeats on: 0 Sunday … 6 Saturday' };
const taskRef = string('The task: its title as the owner said it, or its id');
const goalRef = string('The goal: its title as the owner said it, or its id');

const own = {
  tasky_add_task: { description: 'Preview adding a task. Tasky books the time itself. urgent: true books it today. Link it with goal/milestone, put it after another task, tie it to a person (a visit or call), or repeat it on weekdays.',
    parameters: object({ title: string('Task title'), minutes: integer('Estimated minutes', { minimum: 1, maximum: 1440 }),
      importance: integer('Priority 1–5, higher first', { minimum: 1, maximum: 5 }), urgent: { type: 'boolean', description: 'Must happen today' },
      due: day('Hard deadline'), day: day('A fixed day for it'), goal: goalRef, milestone: string('Milestone title within the goal'),
      after: string('Title of the task it must come after'), person: string('The person it is for, as named in relationships (e.g. أمي)'),
      repeatDays: weekdays, repeatUntil: day('Last day of the repeat'), alsoGoals: { type: 'array', items: { type: 'string' }, description: 'More goals it serves' } }, ['title', 'minutes']) },
  tasky_record_progress: { description: 'Preview recording work the owner did on a task: minutes spent, and finished: true when he says he finished it (minutes are then the real time it took).',
    parameters: object({ task: taskRef, minutes: integer('Minutes of work done', { minimum: 1, maximum: 1440 }), finished: { type: 'boolean' },
      day: day('For a repeating task: which day') }, ['task', 'minutes']) },
  tasky_defer_task: { description: 'Preview postponing a task to a later day.', parameters: object({ task: taskRef, day: day('The new day') }, ['task', 'day']) },
  tasky_edit_task: { description: 'Preview changing a task’s title, minutes, priority or deadline (due: "none" removes it).',
    parameters: object({ task: taskRef, title: string('New title'), minutes: integer('New estimate', { minimum: 1, maximum: 1440 }),
      importance: integer('Priority 1–5', { minimum: 1, maximum: 5 }), due: string('New deadline YYYY-MM-DD, or "none"') }, ['task']) },
  tasky_set_task_order: { description: 'Preview making a task come after another task in the skill tree (after: "none" clears it).',
    parameters: object({ task: taskRef, after: string('Title of the task it comes after, or "none"') }, ['task', 'after']) },
  tasky_link_task_to_goal: { description: 'Preview making an existing task also serve another goal.',
    parameters: object({ task: taskRef, goal: goalRef, milestone: string('Milestone title in that goal') }, ['task', 'goal']) },
  tasky_delete_task: { description: 'Preview deleting a task, or only one day of a repeating task. Always ask before applying.',
    parameters: object({ task: taskRef, day: day('Only this day of a repeating task') }, ['task']) },
  tasky_create_milestone: { description: 'Preview adding a milestone to a goal.', parameters: object({ goal: goalRef, title: string('Milestone title'), due: day('Milestone due date') }, ['goal', 'title']) },
  tasky_plan_goal: { description: 'Preview a whole plan for a goal in one approval: new milestones in order, tasks inside them, and existing tasks linked to it. In tasks, milestone is the index of a new milestone in this plan and after is the index of an earlier task in this plan (use it for every task that needs the one before). minutes are for ONE session; a repeating task uses repeatDays, so 5 hours a week is e.g. 60 minutes on 5 days, never 300 minutes daily.',
    parameters: object({ goal: goalRef,
      milestones: { type: 'array', items: object({ title: string('Milestone title'), due: day('Due') }, ['title']) },
      tasks: { type: 'array', items: object({ title: string('Task title'), minutes: integer('Minutes', { minimum: 1, maximum: 1440 }),
        importance: integer('Priority 1–5', { minimum: 1, maximum: 5 }), milestone: integer('Index of the milestone above', { minimum: 0 }),
        after: integer('Index of an earlier task above', { minimum: 0 }), repeatDays: weekdays, repeatUntil: day('Last day'),
        alsoGoals: { type: 'array', items: { type: 'string' } } }, ['title', 'minutes']) },
      link: { type: 'array', items: object({ task: taskRef, milestone: integer('Index of the milestone above', { minimum: 0 }) }, ['task']) } }, ['goal']) },
  tasky_delete_goal: { description: 'Preview deleting a goal, or only one of its milestones.', parameters: object({ goal: goalRef, milestone: string('Only this milestone') }, ['goal']) },
  tasky_apply_change: { description: 'Save a change the owner approved with an explicit yes in his latest message. proposalId defaults to the last preview.',
    parameters: object({ proposalId: string('From the preview') }) },
};

const passThrough = ['tasky_get_context', 'tasky_list_tasks', 'tasky_get_agenda', 'tasky_check_availability', 'tasky_find_time', 'tasky_suggestions',
  'tasky_list_goals', 'tasky_list_relationships', 'tasky_money_summary', 'tasky_list_inbox', 'tasky_notify',
  'tasky_create_goal', 'tasky_set_reduced_day'];

export const agentToolDefinitions = [
  ...taskyTools.filter(tool => passThrough.includes(tool.name)).map(tool => ({ name: tool.name, description: tool.description, parameters: tool.inputSchema })),
  ...Object.entries(own).map(([name, tool]) => ({ name, ...tool })),
];

/** ops: createTaskyOperations(...). Returns run(name, input) for every tool above except apply (the loop guards that). */
export function createAgentToolbox(ops) {
  const read = (tool, input = {}) => ops.call(tool, input, 'write');

  function pick(items, ref, label, title = item => item.title) {
    const wanted = normalize(ref);
    if (!wanted) return { error: fail('invalid-input', `اذكر ${label}.`) };
    const byId = items.filter(item => String(item.id) === String(ref).trim());
    if (byId.length === 1) return { item: byId[0] };
    const exact = items.filter(item => normalize(title(item)) === wanted);
    const words = text => normalize(text).split(' ').map(word => word.replace(/^(?:وال|بال|لل|ال)(?=..)/, '')).filter(Boolean);
    const sameWords = item => {
      const [mine, theirs] = [words(ref), words(title(item))];
      const [short, long] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine];
      return short.length > 0 && short.every(word => long.includes(word));
    };
    const contains = items.filter(item => normalize(title(item)).includes(wanted) || wanted.includes(normalize(title(item))));
    const close = exact.length ? exact : contains.length ? contains : items.filter(sameWords);
    const unique = [...new Map(close.map(item => [String(item.id), item])).values()];
    if (unique.length === 1) return { item: unique[0] };
    if (!unique.length) return { error: fail('not-found', `لم أجد ${label} «${ref}». اسأل المالك أو اقرأ القائمة.`, { available: items.slice(0, 15).map(title) }) };
    return { error: fail('ambiguous', `أكثر من ${label} يطابق «${ref}»؛ اسأل المالك أيها يقصد.`, { candidates: unique.slice(0, 8).map(title) }) };
  }

  function allTasks(occurrenceDay) {
    const rows = [];
    for (let offset = 0; offset < 1000; offset += 50) {
      const page = read('tasky_list_tasks', { limit: 50, offset, ...(occurrenceDay && { occurrenceDay }) });
      if (!page.ok) break;
      rows.push(...page.tasks);
      if (page.nextOffset == null) break;
    }
    return rows;
  }
  const findTask = (ref, occurrenceDay) => pick(allTasks(occurrenceDay), ref, 'المهمة');
  const goals = () => read('tasky_list_goals', { includeComplete: false }).goals ?? [];
  const findGoal = ref => pick(goals(), ref, 'الهدف');
  const findStage = (goal, ref) => pick(goal.milestones ?? [], ref, 'المرحلة');
  const findPerson = ref => {
    const people = read('tasky_list_relationships').people ?? [];
    const plain = normalize(ref).replace(/^(?:ل|ب)/, '');
    return pick(people, ref, 'الشخص').item ? pick(people, ref, 'الشخص') : pick(people, plain, 'الشخص');
  };
  const goalLinks = names => {
    const links = [];
    for (const name of names ?? []) {
      const found = findGoal(name);
      if (found.error) return found;
      links.push({ goalId: found.item.id });
    }
    return { links };
  };
  const preview = change => {
    const checked = parseTaskyCall('tasky_preview_change', { change }, { explain: true });
    return checked.ok ? read('tasky_preview_change', checked.input) : checked;
  };
  const through = (tool, input) => {
    const checked = parseTaskyCall(tool, input, { explain: true });
    return checked.ok ? read(tool, checked.input) : checked;
  };

  const handlers = {
    tasky_add_task(input) {
      const create = { title: input.title, minutes: input.minutes, ...(input.importance && { importance: input.importance }),
        ...(input.urgent && { urgent: true }), ...(input.due && { due: input.due }), ...(input.day && { fixedDay: input.day }),
        ...(input.repeatDays && { repeatDays: input.repeatDays }), ...(input.repeatUntil && { repeatUntil: input.repeatUntil }) };
      const context = {};
      if (input.goal) {
        const goal = findGoal(input.goal);
        if (goal.error) return goal.error;
        context.goalId = goal.item.id;
        if (input.milestone) {
          const stage = findStage(goal.item, input.milestone);
          if (stage.error) return stage.error;
          context.milestoneId = stage.item.id;
        }
      }
      if (input.after) {
        const before = findTask(input.after);
        if (before.error) return before.error;
        create.after = before.item.id;
      }
      if (input.person) {
        const person = findPerson(input.person);
        if (person.error) return person.error;
        create.relatedPersonId = person.item.id;
      }
      if (input.alsoGoals?.length) {
        const extra = goalLinks(input.alsoGoals);
        if (extra.error) return extra.error;
        context.goalLinks = extra.links;
      }
      return preview({ type: 'create', input: create, ...(Object.keys(context).length && { context }) });
    },
    tasky_record_progress(input) {
      const found = findTask(input.task, input.day);
      if (found.error) return found.error;
      const task = found.item;
      return preview({ type: 'progress', taskId: task.id, expectedVersion: task.version, minutes: input.minutes,
        ...(task.occurrenceDay && { occurrenceDay: task.occurrenceDay }), ...(input.finished && { complete: true }) });
    },
    tasky_defer_task(input) {
      const found = findTask(input.task);
      return found.error ?? preview({ type: 'defer', taskId: found.item.id, expectedVersion: found.item.version, day: input.day });
    },
    tasky_edit_task(input) {
      const found = findTask(input.task);
      if (found.error) return found.error;
      const patch = { ...(input.title && { title: input.title }), ...(input.minutes && { minutes: input.minutes }),
        ...(input.importance && { importance: input.importance }), ...(input.due && { due: input.due === 'none' ? null : input.due }) };
      if (!Object.keys(patch).length) return fail('invalid-input', 'اذكر ما يتغيّر.');
      return preview({ type: 'edit', taskId: found.item.id, expectedVersion: found.item.version, patch });
    },
    tasky_set_task_order(input) {
      const found = findTask(input.task);
      if (found.error) return found.error;
      let after = null;
      if (normalize(input.after) !== 'none') {
        const before = findTask(input.after);
        if (before.error) return before.error;
        after = before.item.id;
      }
      return preview({ type: 'edit', taskId: found.item.id, expectedVersion: found.item.version, patch: { after } });
    },
    tasky_link_task_to_goal(input) {
      const found = findTask(input.task);
      if (found.error) return found.error;
      const goal = findGoal(input.goal);
      if (goal.error) return goal.error;
      let milestoneId;
      if (input.milestone) {
        const stage = findStage(goal.item, input.milestone);
        if (stage.error) return stage.error;
        milestoneId = stage.item.id;
      }
      return preview({ type: 'edit', taskId: found.item.id, expectedVersion: found.item.version,
        patch: { alsoGoal: { goalId: goal.item.id, ...(milestoneId && { milestoneId }) } } });
    },
    tasky_delete_task(input) {
      const found = findTask(input.task, input.day);
      return found.error ?? through('tasky_delete_task', { taskId: found.item.id, expectedVersion: found.item.version, ...(input.day && { occurrenceDay: input.day }) });
    },
    tasky_create_milestone(input) {
      const goal = findGoal(input.goal);
      return goal.error ?? through('tasky_create_milestone', { goalId: goal.item.id, title: input.title, ...(input.due && { due: input.due }) });
    },
    tasky_plan_goal(input) {
      const goal = findGoal(input.goal);
      if (goal.error) return goal.error;
      // A milestone the goal already has is reused, not created twice: its plan index points at the existing one.
      const existing = new Map((goal.item.milestones ?? []).map(stage => [normalize(stage.title), stage.id]));
      const fresh = [];
      const slot = (input.milestones ?? []).map(stage => {
        const id = existing.get(normalize(stage.title));
        if (id) return { milestoneId: id };
        fresh.push(stage);
        return { milestone: fresh.length - 1 };
      });
      const place = index => index == null ? {} : slot[index] ?? { milestone: index };
      const tasks = [];
      for (const item of input.tasks ?? []) {
        const extra = goalLinks(item.alsoGoals);
        if (extra.error) return extra.error;
        const { alsoGoals, milestone, after, ...rest } = item;
        // «after» can only point at an earlier task of this plan; anything else is dropped rather than failing the plan.
        const order = Number.isInteger(after) && after >= 0 && after < tasks.length ? { after } : {};
        tasks.push({ ...rest, ...order, ...place(milestone), ...(extra.links.length && { also: extra.links }) });
      }
      const link = [];
      for (const item of input.link ?? []) {
        const found = findTask(item.task);
        if (found.error) return found.error;
        link.push({ taskId: found.item.id, ...place(item.milestone) });
      }
      return through('tasky_plan_goal', { goalId: goal.item.id, ...(fresh.length && { milestones: fresh }),
        ...(tasks.length && { tasks }), ...(link.length && { link }) });
    },
    tasky_delete_goal(input) {
      const goal = findGoal(input.goal);
      if (goal.error) return goal.error;
      if (!input.milestone) return through('tasky_delete_goal', { goalId: goal.item.id });
      const stage = findStage(goal.item, input.milestone);
      return stage.error ?? through('tasky_delete_goal', { goalId: goal.item.id, milestoneId: stage.item.id });
    },
    tasky_list_tasks(input) {
      const result = through('tasky_list_tasks', input);
      if (!result.ok || result.tasks.length || !input.query) return result;
      // Nothing by exact text: try the same words without «ال» and in any order.
      const { query, ...rest } = input;
      const all = allTasks(input.occurrenceDay);
      const found = pick(all, query, 'المهمة');
      return found.item ? { ...result, tasks: [found.item], note: 'أقرب تطابق بالاسم' } : { ...result, ...(found.error?.candidates && { candidates: found.error.candidates }) };
    },
    tasky_check_availability(input) {
      // Small models often send «21:00:00» or a full timestamp; the clock part is what the owner meant.
      const clock = /(\d{1,2}):(\d{2})/.exec(String(input.start ?? ''));
      const start = clock ? `${clock[1].padStart(2, '0')}:${clock[2]}` : input.start;
      return through('tasky_check_availability', { ...input, start });
    },
  };

  // A compact picture of the owner's Tasky for the system prompt: names only, so the model knows what exists.
  function snapshot() {
    const typeNames = { practical: 'عملي', learning: 'علمي', distribution: 'انتشاري' };
    const goalRows = (read('tasky_list_goals', { includeComplete: false }).goals ?? []).slice(0, 12).map(goal =>
      `${goal.title}${goal.goalType ? ` (${typeNames[goal.goalType] ?? goal.goalType})` : ''}${goal.milestones.length ? `: ${goal.milestones.map(stage => stage.title).join('، ')}` : ''}`);
    const people = (read('tasky_list_relationships').people ?? []).slice(0, 20).map(person => person.title);
    const open = (read('tasky_list_tasks', { limit: 30 }).tasks ?? []).map(task => task.title);
    return [goalRows.length && `الأهداف: ${goalRows.join(' | ')}`,
      people.length && `الأشخاص: ${people.join('، ')}`, open.length && `مهام مفتوحة: ${[...new Set(open)].join('، ')}`].filter(Boolean).join(String.fromCharCode(10));
  }

  return {
    definitions: agentToolDefinitions,
    snapshot,
    run(name, input) {
      if (handlers[name]) return handlers[name](input ?? {});
      // A life area the app does not know is dropped, not a failure: the goal is still worth previewing.
      if (name === 'tasky_create_goal' && input?.lifeArea && !validGoalLifeArea(input.lifeArea)) {
        const { lifeArea, ...rest } = input;
        return through(name, rest);
      }
      if (passThrough.includes(name)) return through(name, input ?? {});
      return fail('unknown-tool', 'الأداة غير مدعومة.');
    },
  };
}
