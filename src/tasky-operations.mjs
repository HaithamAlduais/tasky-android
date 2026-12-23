import {v5Plan} from '../v5/connection.mjs';
import { lifeSuggestions } from './assistant-suggestions.mjs';
import { adjustEstimate } from './duration-learning.mjs';
import { financeAmountInput, financeSummary } from './finance.mjs';
import { planningProfile } from './profile.mjs';
import { relationshipBranchLabel, relationshipEntries, relationshipOverdueDays, nextRelationshipContact } from './relationships.mjs';
import { buildPlan, clockLabel } from './schedule.mjs';
import { localDay } from './state.mjs';
import { checkAvailability, describeAvailability, describeOpenings, findOpenings } from './task-availability.mjs';
import { prepareTaskAction, taskActionList, taskRecordVersion } from './task-actions.mjs';
import { activeTaskHabitProgress } from './task-habits.mjs';
import { linksForTask } from './task-links.mjs';
import { taskyWorkflows } from '../scripts/tasky-skill-catalog.mjs';
import { addInboxMessage, inboxList, inboxListing } from './agent-inbox.mjs';

const ttl = 5 * 60_000;
const maxPending = 32;
// Tasky's tool layer, shared by the Hermes MCP server (Node) and the built-in agent (browser and phone): no Node-only APIs.
const digest = value => JSON.stringify(value);
const randomUUID = () => globalThis.crypto.randomUUID();
const fail = (code, message) => ({ ok: false, code, message });
const skillId = 'personal-life-manager';
const skillVersion = '3';
const skillFiles = ['SKILL.md', 'references/tasky.md', 'references/life-areas.md'];
const readGrants = ['tasks:read', 'agenda:read', 'goals:read', 'habits:read', 'relationships:read', 'money:read', 'inbox:read', 'skills:read'];
export const approvalModes = ['every-write', 'auto-apply'];
const changeTools = { tasky_create_goal: 'create-goal', tasky_create_milestone: 'create-milestone', tasky_log_habit: 'log-habit',
  tasky_set_reduced_day: 'reduced-day', tasky_delete_task: 'delete', tasky_delete_goal: 'delete-goal', tasky_plan_goal: 'plan-goal' };

// start/end stay in minutes from midnight for existing clients; from/to are the same times as a clock («10:00»).
function booking({ taskId, day, occurrenceDay, start, end }) {
  return { taskId, day, occurrenceDay, start, end, from: clockLabel(start), to: clockLabel(end) };
}

function taskView(task) {
  const { id, title, version, occurrenceDay, minutes, done, remaining, importance, lifeArea, due, goalId, milestoneId, bookings, unplanned, reason } = task;
  return { id, title, version, occurrenceDay, minutes, done, remaining, importance, urgent: task.priority === 0 || undefined, lifeArea, due,
    goalId: goalId || undefined, milestoneId: milestoneId || undefined, bookings: bookings.map(booking), unplanned, reason };
}

function timeZone(profile, day) {
  return profile.settings.overrides?.[day]?.location?.timeZone ?? profile.settings.location?.timeZone ?? profile.settings.timeZone;
}

function projection(value) {
  if (!value) return null;
  return { remaining: value.remaining, unplaced: value.unscheduled, due: value.due || null,
    reason: value.reason || null, bookings: value.bookings.map(booking) };
}

function scheduleChanges(result, baseline) {
  const changed = [];
  for (const task of result.state.tasks) {
    const before = baseline.tasks[task.id];
    const after = result.plan.tasks[task.id];
    const days = new Set([...Object.keys(before?.occurrences ?? {}), ...Object.keys(after?.occurrences ?? {})]);
    for (const day of days.size ? days : [undefined]) {
      // A longer goal window stretches the new plan past the baseline's horizon: days the baseline never planned are not changes.
      if (day && baseline.through && day > baseline.through) continue;
      const previous = projection(day ? before?.occurrences?.[day] : before);
      const next = projection(day ? after?.occurrences?.[day] : after);
      if (JSON.stringify(previous) !== JSON.stringify(next)) changed.push({ taskId: task.id, title: task.title, occurrenceDay: day, before: previous, after: next });
    }
  }
  return changed;
}

function effect(result, baseline, command) {
  const changes = scheduleChanges(result, baseline);
  if (command.type === 'create-goal' || command.type === 'create-milestone') {
    const { goal, milestone } = result;
    return { goalId: goal.id, title: goal.title, due: goal.due ?? null,
      milestones: (milestone ? [milestone] : goal.milestones).map(({ id, title, due }) => ({ id, title, due: due ?? null })), changes };
  }
  if (command.type === 'reduced-day') return { ...result.reducedDay, title: result.reducedDay.day, changes };
  if (command.type === 'delete' || command.type === 'delete-goal') return { deleted: result.deleted, title: result.deleted.title, changes };
  if (command.type === 'plan-goal') {
    // The new tasks are listed in full; «changes» keeps only what moves for tasks that already existed.
    const { milestones, tasks, linked } = result.planned;
    const fresh = new Set(tasks.map(task => String(task.id)));
    const titles = new Map(result.state.tasks.map(task => [String(task.id), task.title]));
    const stageTitles = new Map((result.goal.milestones ?? []).map(stage => [String(stage.id), stage.title]));
    const lastDays = tasks.map(task => result.plan.tasks[task.id]?.bookings?.at(-1)?.day).filter(Boolean).sort();
    return { goalId: result.goal.id, title: result.goal.title, due: result.goal.due ?? null,
      milestones: milestones.map(({ id, title, due }) => ({ id, title, due: due ?? null })),
      tasks: tasks.map(task => ({ id: task.id, title: task.title, minutes: task.minutes, milestone: stageTitles.get(String(task.milestoneId)) ?? null,
        after: task.dependsOn ? titles.get(String(task.dependsOn)) ?? null : null, repeatDays: task.repeat?.days ?? null,
        alsoGoals: linksForTask(task).length - 1 || undefined, unplaced: result.plan.tasks[task.id]?.unscheduled || undefined })),
      linked: linked.map(task => ({ id: task.id, title: task.title })),
      lastBookedDay: lastDays.at(-1) ?? null,
      changes: changes.filter(change => !fresh.has(String(change.taskId))) };
  }
  const task = result.task;
  const occurrence = result.occurrenceDay ? task.occurrenceProgress?.[result.occurrenceDay] : task;
  const estimate = occurrence?.estimateMinutes ?? task.minutes;
  const actual = task.completed || occurrence?.completedDay ? estimate : occurrence?.doneMinutes ?? 0;
  return { taskId: task.id, title: task.title, occurrenceDay: result.occurrenceDay, loggedMinutes: result.loggedMinutes, edits: result.edits,
    actual, remaining: result.projection?.remaining ?? Math.max(0, estimate - actual), learned: result.learned, changes };
}

function estimatePlan(profile, now, day, days = 21) {
  if(profile.taskyPlan===5)return v5Plan(profile,now,day,days);
  return buildPlan(planningProfile(profile, localDay(profile.settings, now)), { now, from: day, days });
}

function toCommand(tool, input) {
  if (tool === 'tasky_preview_change') {
    const change = structuredClone(input.change);
    if (change.type === 'create') {
      const { urgent, ...rest } = change.input;
      change.input = { ...rest, ...(urgent && { priority: 0 }) };
    }
    return change;
  }
  const type = changeTools[tool];
  if (type === 'reduced-day') return { type, day: input.day, reduced: input.reduced };
  if (type === 'delete') return { type, taskId: input.taskId, expectedVersion: input.expectedVersion, ...(input.occurrenceDay && { occurrenceDay: input.occurrenceDay }) };
  if (type === 'delete-goal') return { type, goalId: input.goalId, ...(input.milestoneId != null && { milestoneId: input.milestoneId }) };
  if (type === 'plan-goal') return { type, goalId: input.goalId, milestones: input.milestones ?? [], tasks: input.tasks ?? [], link: input.link ?? [] };
  if (type === 'log-habit') {
    const { taskId, expectedVersion, day, action, amount } = input;
    return { type, taskId, expectedVersion, ...(day && { day }), ...(action && { action }), ...(amount !== undefined && { amount }) };
  }
  return { type, input: { ...input } };
}

function goalView(goal, tasks) {
  const open = tasks.filter(task => !task.completed && (task.doneMinutes ?? 0) < task.minutes &&
    linksForTask(task).some(link => String(link.goalId) === String(goal.id)));
  return { id: goal.id, title: goal.title, project:goal.project, due: goal.due || null, phase: goal.goalPhase ?? 'active', lifeArea: goal.lifeArea || undefined, goalType: goal.goalType || undefined,
    openTasks: open.length, openMinutes: open.reduce((sum, task) => sum + task.minutes - (task.doneMinutes ?? 0), 0),
    milestones: (goal.milestones ?? []).map(stage => ({ id: stage.id, title: stage.title, due: stage.due || null, completed: Boolean(stage.completed) })) };
}

export function createTaskyOperations({ read, commit, now, wallClock = Date.now, approval = 'every-write', mode = 'local-synthetic', readSkillFile }) {
  if (!approvalModes.includes(approval)) throw Error(`Choose an approval mode: ${approvalModes.join(' or ')}.`);
  const pending = new Map();
  const proposalView = ({ id, revision, expiresAt, status, type, preview }) => ({ id, revision, expiresAt, status, type, preview });

  function prune() {
    for (const [id, item] of pending) if (item.expiresAt <= wallClock()) pending.delete(id);
  }

  function prepare(profile, command, createdId, current) {
    const result = prepareTaskAction(profile, command, { now: current, makeId: () => createdId });
    if (!result.ok) return fail(result.code, result.error);
    const baseline = estimatePlan(profile, current, localDay(profile.settings, current));
    const preview = effect(result, baseline, command);
    if(command.type==='create' && (command.input.project||command.input.goalTitle||command.input.milestoneTitle)){
      const {project,goalTitle,milestoneTitle}=command.input;
      preview.organization={project,goalTitle,milestoneTitle};
    }
    if (command.type === 'create') {
      const learned = adjustEstimate(profile.durationLearning, { title: command.input.title, categoryId: result.task.categoryId, minutes: command.input.minutes });
      if (learned) preview.learnedEstimate = learned;
    }
    if (preview.changes.length > 50 || JSON.stringify(preview).length > 100_000) {
      return fail('scope-too-large', 'التغيير يمس حجوزات كثيرة. عدّله من التطبيق.');
    }
    return { ok: true, result, preview };
  }

  function readTool(tool, input, profile, revision, current, today, scope) {
    if (tool === 'tasky_get_context') return { ok: true, revision, now: current.toISOString(), today,
      timeZone: timeZone(profile, today), locale: 'ar-SA', mode, approval, skills: [skillId, ...taskyWorkflows.map(item => item.id)],
      grants: scope === 'write' ? [...readGrants, 'tasks:write', 'goals:write', 'habits:write', 'schedule:write', 'inbox:write'] : readGrants };
    if (tool === 'tasky_list_tasks') {
      const { offset = 0, limit = 20 } = input;
      const tasks = taskActionList(profile, { now: current, query: input.query, occurrenceDay: input.occurrenceDay,
        lifeArea: input.lifeArea, includeCompleted: true });
      return { ok: true, revision, tasks: tasks.slice(offset, offset + limit).map(t=>({...taskView(t),project:profile.goals?.find(g=>String(g.id)===String(t.goalId))?.project||profile.tasks.find(x=>String(x.id)===String(t.id))?.project})),
        nextOffset: offset + limit < tasks.length ? offset + limit : null };
    }
    if (tool === 'tasky_get_agenda') {
      const from = input.day ?? today;
      const plan = estimatePlan(profile, current, from, input.days ?? 1);
      const titles = new Map(profile.tasks.map(task => [String(task.id), task.title]));
      if (from < today || !plan.days.length || plan.days.at(-1).date > plan.through) return fail('unavailable', 'الفترة خارج نطاق المعاينة المحلية.');
      return { ok: true, revision, evaluatedAt: current.toISOString(), coverage: 'tasky-local-only', externalAvailability: 'unknown',
        days: plan.days.map(day => ({ date: day.date, timeZone: timeZone(profile, day.date),
          blocks: day.blocks.map(({ kind, title, start, end, protected: protectedTime, fallback }) => ({ kind, title, start, end,
            from: clockLabel(start), to: clockLabel(end), protected: protectedTime, fallback })),
          bookings: day.bookings.map(item => ({ ...booking(item), title: titles.get(String(item.taskId)) })) })) };
    }
    if (tool === 'tasky_check_availability') {
      const day = input.day ?? today;
      if (day < today) return fail('invalid-date', 'اختر اليوم أو يومًا قادمًا.');
      const [hour, minute] = input.start.split(':').map(Number);
      const result = checkAvailability(profile, { day, start: hour * 60 + minute, minutes: input.minutes ?? 120, now: current });
      return { ok: true, revision, ...result, start: clockLabel(result.start), end: clockLabel(result.end),
        answer: describeAvailability(result, { today, assumedMinutes: input.minutes == null }) };
    }
    if (tool === 'tasky_find_time') {
      const result = findOpenings(profile, { day: input.day, minutes: input.minutes, now: current, limit: input.limit ?? 3 });
      return { ok: true, revision, minutes: result.minutes,
        openings: result.openings.map(slot => ({ ...slot, start: clockLabel(slot.start), end: clockLabel(slot.end) })),
        answer: describeOpenings(result, { today }) };
    }
    if (tool === 'tasky_suggestions') return { ok: true, revision, ...lifeSuggestions(profile, { now: current, limit: input.limit ?? 8 }) };
    if (tool === 'tasky_list_goals') {
      const goals = (profile.goals ?? []).filter(goal => input.includeComplete || goal.goalPhase !== 'complete');
      return { ok: true, revision, goals: goals.map(goal => goalView(goal, profile.tasks)) };
    }
    if (tool === 'tasky_list_habits') {
      const habits = profile.tasks.filter(task => task.habit).map(task => {
        const progress = activeTaskHabitProgress(task, today, profile.goals);
        return { id: task.id, title: task.title, version: taskRecordVersion(task), unit: task.habit.unit, target: task.habit.target,
          kind: task.habit.kind ?? 'build', days: task.repeat?.days ?? [], today: progress ? { total: progress.total, completed: Boolean(progress.completed),
            resting: Boolean(progress.resting) } : null };
      });
      const legacy = (profile.routines?.habits?.items ?? []).map(item => ({ id: item.id, title: item.name, legacy: true }));
      return { ok: true, revision, habits: [...habits, ...legacy] };
    }
    if (tool === 'tasky_list_relationships') {
      return { ok: true, revision, people: relationshipEntries(profile.relationships).map(person => ({
        id: person.id, title: person.title, branch: person.branch, branchLabel: relationshipBranchLabel(person.branch) || undefined,
        importance: person.importance ?? 3, cadenceDays: person.cadenceDays ?? null, lastContactDay: person.lastContactDay ?? null,
        nextContact: nextRelationshipContact(person), overdueDays: relationshipOverdueDays(person, today) })) };
    }
    if (tool === 'tasky_money_summary') {
      if (!profile.finance || !Object.keys(profile.finance).length) {
        return { ok: true, revision, available: false, reason: mode === 'backup-file' ?
          'نسخة الأجندة لا تحمل بيانات المال؛ صدّر المال من التطبيق أو اقرأ الملخص من الهاتف.' : 'لا توجد بيانات مالية في هذا الملف.' };
      }
      const month = input.month ?? today.slice(0, 7);
      const summary = financeSummary(profile.finance, today, month);
      // Tasky stores money in minor units (halalas); agents get whole currency units so 34500 is never read as 34,500 riyals.
      const major = (value, currency) => Number(financeAmountInput(value, currency));
      return { ok: true, revision, available: true, month, units: 'currency units (e.g. riyals), not halalas',
        balances: summary.balances.map(({ currency, income, expenses, cashChange, payable, receivable }) => ({ currency, income: major(income, currency), expenses: major(expenses, currency),
          cashChange: major(cashChange, currency), payable: major(payable, currency), receivable: major(receivable, currency) })),
        openDebts: summary.openDebts.length,
        upcomingDebts: summary.upcomingDebts.slice(0, 5).map(({ title, direction, remaining, currency, due, late }) => ({ title, direction, remaining: major(remaining, currency), currency, due, late })) };
    }
    if (tool === 'tasky_list_inbox') return { ok: true, revision, ...inboxListing(inboxList(profile), input) };
    if (tool === 'tasky_list_skills') return { ok: true, skills: [{ id: skillId, version: skillVersion, locale: 'ar' },
      ...taskyWorkflows.map(({ id, version, locale, name, trigger }) => ({ id, version, locale, name, trigger }))] };
    if (tool === 'tasky_get_skill') {
      const workflow = taskyWorkflows.find(item => item.id === input.id && (!input.version || item.version === input.version));
      if (workflow) return { ok: true, ...workflow };
      if (input.id !== skillId || input.version && input.version !== skillVersion) return fail('not-found', 'هذه النسخة من المهارة غير متاحة.');
      if (!readSkillFile) return fail('not-found', 'ملفات هذه المهارة غير متاحة هنا.');
      return { ok: true, id: skillId, version: skillVersion, files: skillFiles.map(path => ({ path, content: readSkillFile(path) })) };
    }
    return null;
  }

  function call(tool, input, scope) {
    if (!['read', 'write'].includes(scope)) return fail('scope-denied', 'الاتصال غير مصرّح به.');
    const { profile, revision } = read();
    const current = now();
    const today = localDay(profile.settings, current);
    const answer = readTool(tool, input, profile, revision, current, today, scope);
    if (answer) return answer;
    if (scope !== 'write') return fail('scope-denied', 'هذا الاتصال للقراءة فقط.');
    prune();
    if (tool === 'tasky_preview_change' || Object.hasOwn(changeTools, tool)) {
      if (pending.size >= maxPending) return fail('too-many-proposals', 'راجع الاقتراحات السابقة أولًا.');
      const id = randomUUID();
      const command = { ...toCommand(tool, input), requestId: `local-mcp:${id}` };
      const createdId = ['create', 'create-goal', 'create-milestone'].includes(command.type) ? randomUUID() : undefined;
      const prepared = prepare(profile, command, createdId, current);
      if (!prepared.ok) return prepared;
      const status = approval === 'auto-apply' ? 'approved' : 'pending';
      const item = { id, revision, status, expiresAt: wallClock() + ttl, type: command.type, command, createdId, preview: prepared.preview };
      pending.set(id, item);
      // A preview never saves anything, even when auto-approved: say so plainly so an agent cannot report it as done.
      return { ok: true, saved: false, approvalRequired: status !== 'approved', proposal: proposalView(item),
        next: `NOT SAVED YET. This is only a preview. STOP HERE: show this preview to the owner, ask «أوافق؟», and end your turn. Only after the owner answers yes in a later message, call tasky_apply_change with proposalId "${id}" (valid 5 minutes; if it expired, preview again and apply). Never say it was added until tasky_apply_change returns ok.` };
    }
    if (tool === 'tasky_notify') {
      const added = addInboxMessage(profile, input, { now: current });
      if (!added.ok) return fail(added.code, added.message);
      if (added.replayed) return { ok: true, replayed: true, message: added.message };
      if (!commit(revision, added.profile)) return fail('stale-proposal', 'تغيّرت الأجندة قبل الحفظ. أعد الإرسال بالمعرّف نفسه.');
      return { ok: true, replayed: false, message: added.message };
    }
    if (tool !== 'tasky_apply_change') return fail('unknown-tool', 'الأداة غير مدعومة.');
    const key = `local-mcp:${input.requestId}`;
    const receipts = profile.taskyMcpReceipts ?? {};
    if (Object.hasOwn(receipts, key)) {
      const receipt = receipts[key];
      return receipt.proposalId === input.proposalId ? { ok: true, replayed: true, receipt } : fail('request-conflict', 'معرّف الطلب مرتبط بتغيير آخر.');
    }
    const item = pending.get(input.proposalId);
    if (!item) return fail('proposal-unavailable', 'الاقتراح غير متاح أو انتهت صلاحيته.');
    if (item.revision !== revision) return fail('stale-proposal', 'تغيّرت الأجندة. اطلب معاينة جديدة.');
    if (item.status !== 'approved') return fail('approval-required', 'اعتمد هذا الاقتراح من Tasky أولًا.');
    const prepared = prepare(profile, item.command, item.createdId, current);
    if (!prepared.ok || digest(prepared.preview) !== digest(item.preview)) return fail('stale-proposal', 'تغيّر أثر الحجز. اطلب معاينة جديدة.');
    const { task, goal, milestone } = prepared.result;
    const receipt = { proposalId: item.id, requestId: input.requestId, appliedAt: wallClock(),
      ...(task && { taskId: task.id, version: taskRecordVersion(task) }), ...(goal && { goalId: goal.id }), ...(milestone && { milestoneId: milestone.id }),
      ...prepared.preview };
    const saved = commit(revision, { ...prepared.result.state, taskyMcpReceipts: { ...receipts, [key]: receipt } });
    if (!saved) return fail('stale-proposal', 'تغيّرت الأجندة قبل الحفظ.');
    pending.delete(item.id);
    return { ok: true, replayed: false, receipt };
  }

  return {
    call,
    approval,
    pendingProposal(id) {
      prune();
      const item = pending.get(id);
      return item ? proposalView(item) : null;
    },
    listPending() {
      prune();
      const { revision } = read();
      return [...pending.values()].filter(item => item.revision === revision).map(proposalView);
    },
    decide(id, decision) {
      prune();
      const item = pending.get(id);
      if (!item || item.revision !== read().revision) return fail('stale-proposal', 'اطلب معاينة جديدة.');
      if (decision === 'reject') { pending.delete(id); return { ok: true }; }
      if (decision !== 'approve') return fail('invalid-decision', 'اختر اعتماد الاقتراح أو رفضه.');
      item.status = 'approved';
      return { ok: true, proposal: proposalView(item) };
    },
  };
}
