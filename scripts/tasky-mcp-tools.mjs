import { z } from 'zod';
import { lifeAreas } from '../src/life-areas.mjs';

const empty = z.strictObject({});
const id = z.union([z.string().trim().min(1).max(128), z.int().nonnegative()]);
const day = z.iso.date();
const lifeArea = z.enum(lifeAreas.map(([value]) => value));
const minutes = z.int().min(1).max(1440);
const taskVersion = z.string().regex(/^t1-[a-f0-9]{16}$/);
// One priority scale for every write: importance 1–5, higher first among equally timed tasks.
const importance = z.int().min(1).max(5);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const goalLink = z.strictObject({ goalId: id, milestoneId: id.optional() });
const weekdays = z.array(z.int().min(0).max(6)).min(1).max(7);

const change = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('create'),
    input: z.strictObject({
      title: z.string().trim().min(1).max(120), minutes: minutes.default(30),
      project: z.string().trim().min(1).max(65).optional(),goalTitle:z.string().trim().min(1).max(100).optional(),
      milestoneTitle:z.string().trim().min(1).max(90).optional(),
      categoryId: id.optional(), importance: importance.optional(), urgent: z.boolean().optional(), lifeArea: lifeArea.optional(),
      due: day.optional(), fixedDay: day.optional(), contiguous: z.boolean().optional(), relatedPersonId: id.optional(),
      after: id.optional(), repeatDays: weekdays.optional(), repeatUntil: day.optional(),
    }),
    context: z.strictObject({ goalId: id.optional(), milestoneId: id.optional(), categoryId: id.optional(), goalLinks: z.array(goalLink).max(5).optional() }).optional(),
  }),
  z.strictObject({
    type: z.literal('edit'), taskId: id, expectedVersion: taskVersion,
    patch: z.strictObject({
      title: z.string().trim().min(1).max(120).optional(), minutes: minutes.optional(),
      importance: importance.optional(), due: z.union([day, z.literal(null)]).optional(),
      after: z.union([id, z.literal(null)]).optional(), alsoGoal: goalLink.optional(),
    }),
  }),
  z.strictObject({ type: z.literal('progress'), taskId: id, expectedVersion: taskVersion, minutes, occurrenceDay: day.optional(),
    complete: z.boolean().optional() }),
  z.strictObject({ type: z.literal('defer'), taskId: id, expectedVersion: taskVersion, day }),
]);

const definitions = {
  tasky_get_context: {
    description: 'Read the current Tasky session: clock, revision, data source, approval mode and grants.', schema: empty, readOnly: true,
  },
  tasky_list_tasks: {
    description: 'Read a bounded slice of Tasky tasks. Use the returned record version and occurrence date to preview a change.',
    schema: z.strictObject({
      query: z.string().trim().max(120).optional(), occurrenceDay: day.optional(), lifeArea: lifeArea.optional(),
      limit: z.int().min(1).max(50).optional(), offset: z.int().min(0).max(10000).optional(),
    }), readOnly: true,
  },
  tasky_get_agenda: {
    description: 'Read the Tasky planner’s confirmed, protected and available time by local date.',
    schema: z.strictObject({ day: day.optional(), days: z.int().min(1).max(7).optional() }), readOnly: true,
  },
  tasky_check_availability: {
    description: 'Answer “can I go?” for one local time window from the real plan: protected prayer, family quarter, sleep, work periods, booked tasks and deadlines put at risk, plus the nearest safer window.',
    schema: z.strictObject({ day: day.optional(), start: clock, minutes: minutes.optional() }), readOnly: true,
  },
  tasky_find_time: {
    description: 'Answer “when can I …?”: the nearest open windows of at least the given minutes, from now or from a given day.',
    schema: z.strictObject({ minutes, day: day.optional(), limit: z.int().min(1).max(10).optional() }), readOnly: true,
  },
  tasky_suggestions: {
    description: 'Read proactive suggestions from the real plan: deadlines at risk, people due for contact, habits not logged today, estimates the learned durations would change, goals without an open task. Some include a ready change to preview.',
    schema: z.strictObject({ limit: z.int().min(1).max(20).optional() }), readOnly: true,
  },
  tasky_list_goals: {
    description: 'Read goals with their milestones, due dates and open task counts.',
    schema: z.strictObject({ includeComplete: z.boolean().optional() }), readOnly: true,
  },
  tasky_list_habits: {
    description: 'Read habits with today’s progress. Use the task ID and version to log one.', schema: empty, readOnly: true,
  },
  tasky_list_relationships: {
    description: 'Read the relationship list with branch, importance, cadence and days overdue for contact.', schema: empty, readOnly: true,
  },
  tasky_money_summary: {
    description: 'Read a summary of this month’s money: income, expenses and open debts by currency. Read-only.',
    schema: z.strictObject({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }), readOnly: true,
  },
  tasky_preview_change: {
    description: 'For create, a title is enough (30 minutes by default). Supply project, goalTitle and milestoneTitle to reuse matching records or create missing links in one proposal. Use lifeArea learning for the Asr window, work for morning. Preview a task creation, task edit, progress report (complete: true marks it finished and the minutes are the real time spent) or defer with the Tasky planner. Priority is importance 1–5 on create and edit; urgent: true books a new task today. Skill tree: on create, input.after is the task ID it comes after, repeatDays are weekdays (0 Sunday … 6 Saturday) with optional repeatUntil, and context.goalLinks adds more goals the task serves besides context.goalId. On edit, patch.after (or null) changes the task it comes after and patch.alsoGoal links it to one more goal; send them without other fields. Saving needs approval unless the session auto-applies previewed changes.',
    schema: z.strictObject({ change }),
  },
  tasky_create_goal: {
    description: 'Preview a new goal, optionally with milestone titles, a due date and a life area (work or learning). Apply it with tasky_apply_change.',
    schema: z.strictObject({ title: z.string().trim().min(1).max(100), project:z.string().trim().min(1).max(65).optional(), due: day.optional(), lifeArea: z.enum(['work', 'learning']).optional(),
      milestones: z.array(z.string().trim().min(1).max(90)).max(20).optional() }),
  },
  tasky_create_milestone: {
    description: 'Preview a new milestone on an existing goal. Apply it with tasky_apply_change.',
    schema: z.strictObject({ goalId: id, title: z.string().trim().min(1).max(90), due: day.optional() }),
  },
  tasky_log_habit: {
    description: 'Preview logging a habit for a day: toggle a check habit, or add a count or minutes. Apply it with tasky_apply_change.',
    schema: z.strictObject({ taskId: id, expectedVersion: taskVersion, day: day.optional(),
      action: z.enum(['toggle', 'add', 'undo', 'rest']).optional(), amount: z.int().min(1).max(10000).optional() }),
  },
  tasky_set_reduced_day: {
    description: 'Preview turning a day into a reduced day («يوم مخفّف»: every task gets only its minimum share, nothing drops to zero) or back to a normal day. Apply it with tasky_apply_change.',
    schema: z.strictObject({ day, reduced: z.boolean() }),
  },
  tasky_plan_goal: {
    description: 'Preview a whole plan for an existing goal in one approval: new milestones in order (a later milestone waits for the earlier ones), tasks inside them, and existing tasks linked to the goal. Each task: milestone is the index of a new milestone in this plan (or milestoneId for an existing one); after is the index of an earlier task in this plan (or afterTaskId for an existing task); repeatDays (0 Sunday … 6 Saturday) with optional repeatUntil for a rhythm; also lists more goals the task serves. link adds existing tasks (e.g. a course another goal already has) to this goal, with milestone index or milestoneId. Show the preview, ask «أوافق؟», and apply it with tasky_apply_change only after a yes.',
    schema: z.strictObject({
      goalId: id,
      milestones: z.array(z.strictObject({ title: z.string().trim().min(1).max(90), due: day.optional() })).max(8).optional(),
      tasks: z.array(z.strictObject({
        title: z.string().trim().min(1).max(120), minutes, importance: importance.optional(),
        milestone: z.int().min(0).max(7).optional(), milestoneId: id.optional(), after: z.int().min(0).max(29).optional(), afterTaskId: id.optional(),
        repeatDays: weekdays.optional(), repeatUntil: day.optional(), also: z.array(goalLink).max(5).optional(),
      })).max(30).optional(),
      link: z.array(z.strictObject({ taskId: id, milestone: z.int().min(0).max(7).optional(), milestoneId: id.optional() })).max(10).optional(),
    }),
  },
  tasky_delete_task: {
    description: 'Preview deleting a task (use the ID and version from tasky_list_tasks). For a repeating task, pass occurrenceDay to drop only that day; without it the whole task and its series go. Refused while another task depends on it. There is no undo after apply, so always show the preview and ask first. Apply it with tasky_apply_change.',
    schema: z.strictObject({ taskId: id, expectedVersion: taskVersion, occurrenceDay: day.optional() }),
  },
  tasky_delete_goal: {
    description: 'Preview deleting a goal, or only one of its milestones when milestoneId is given. Refused while an unfinished task is still linked to it; finished tasks are unlinked and kept. Apply it with tasky_apply_change.',
    schema: z.strictObject({ goalId: id, milestoneId: id.optional() }),
  },
  tasky_apply_change: {
    description: 'Apply the exact approved, current proposal in Tasky. Reuse the same request ID if the result is lost.',
    schema: z.strictObject({
      proposalId: z.string().trim().min(1).max(128),
      requestId: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/),
    }),
    destructive: true,
  },
  tasky_notify: {
    description: 'Send the owner a message that arrives in Tasky as a phone notification and in the in-app inbox («رسائل المساعد»). Use it for proactive messages: a morning brief, a deadline at risk, a person due for contact, a money warning. `from` is the agent’s Arabic name (e.g. «مدير الحياة», «المال»). Optional action opens a task, goal, day or the money space. Pass a requestId (e.g. "brief-2026-12-09") so a retry or a second run never sends twice. Adds a message only; nothing else in the agenda changes. Check tasky_list_inbox first to avoid repeating yourself.',
    schema: z.strictObject({
      from: z.string().trim().min(1).max(40), title: z.string().trim().min(1).max(120), body: z.string().trim().max(1000).optional(),
      action: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('task'), id, label: z.string().trim().max(40).optional() }),
        z.strictObject({ kind: z.literal('goal'), id, label: z.string().trim().max(40).optional() }),
        z.strictObject({ kind: z.literal('day'), day, label: z.string().trim().max(40).optional() }),
        z.strictObject({ kind: z.literal('money'), label: z.string().trim().max(40).optional() }),
      ]).optional(),
      requestId: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/).optional(),
    }),
    additive: true,
  },
  tasky_list_inbox: {
    description: 'Read the messages agents already sent the owner (newest first), with whether each was read. Use it before tasky_notify so you do not repeat a message.',
    schema: z.strictObject({ from: z.string().trim().min(1).max(40).optional(), unreadOnly: z.boolean().optional(),
      since: z.iso.datetime({ offset: true }).optional(), limit: z.int().min(1).max(50).optional() }),
    readOnly: true,
  },
  tasky_list_skills: {
    description: 'Read the versioned Tasky skill catalog. Skills do not grant access.', schema: empty, readOnly: true,
  },
  tasky_get_skill: {
    description: 'Read a specific approved Tasky skill by ID and optionally version.',
    schema: z.strictObject({ id: z.string().regex(/^[a-z0-9-]{1,64}$/), version: z.string().regex(/^[A-Za-z0-9_.-]{1,32}$/).optional() }),
    readOnly: true,
  },
};

export const taskyToolNames = Object.keys(definitions);
export const taskyReadOnlyTools = new Set(Object.entries(definitions).filter(([, item]) => item.readOnly).map(([name]) => name));
// Writes that only add a message: no preview, no per-write approval (TASKY_MCP_SETUP.md).
export const taskyAdditiveTools = new Set(Object.entries(definitions).filter(([, item]) => item.additive).map(([name]) => name));

export const taskyTools = Object.entries(definitions).map(([name, { description, schema, readOnly, destructive }]) => ({
  name, description, inputSchema: z.toJSONSchema(schema, { io: 'input' }),
  annotations: { ...(readOnly && { readOnlyHint: true }), ...(destructive && { destructiveHint: true }), openWorldHint: false },
}));

export function parseTaskyCall(tool, input, { explain = false } = {}) {
  if (typeof tool !== 'string' || !Object.hasOwn(definitions, tool)) {
    return { ok: false, code: 'unknown-tool', message: 'This Tasky tool is not available.' };
  }
  const parsed = definitions[tool].schema.safeParse(input);
  if (!parsed.success) {
    // The built-in agent gets the exact problems, so a small model can fix its call on the next step.
    const problems = explain ? parsed.error.issues.slice(0, 5).map(issue => `${issue.path.join('.') || '(root)'}: ${issue.message}`) : undefined;
    return { ok: false, code: 'invalid-input', message: 'Use the input schema advertised for this Tasky tool.', ...(problems && { problems }) };
  }
  return { ok: true, tool, input: parsed.data };
}
