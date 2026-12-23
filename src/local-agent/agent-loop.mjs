// The built-in agent: a small model on this device thinks, Tasky's own tool layer acts.
// Same operations, rules and approvals as Hermes (src/tasky-operations.mjs), through tools shaped for a small
// model (agent-tools.mjs), plus a memory of what it learns about the owner.
import { createAgentToolbox, agentToolDefinitions } from './agent-tools.mjs';
import { agentGuides, agentSystemPrompt, guideNames } from './agent-skills.mjs';

const staleCodes = new Set(['proposal-unavailable', 'stale-proposal']);
const resultLimit = 6000;

const localTools = [
  { name: 'tasky_read_guide', description: 'Read the built-in guide for one kind of work before doing it (planner, goals and skill trees, money, deen, health, relations, workflows).',
    parameters: { type: 'object', properties: { area: { type: 'string', enum: guideNames } }, required: ['area'], additionalProperties: false } },
  { name: 'tasky_remember', description: 'Save one short fact the owner told you about HIMSELF (a preference, a rule for his time, a correction) for later conversations. Never for tasks, progress, goals or links between them: those have their own tools. No approval needed.',
    parameters: { type: 'object', properties: { note: { type: 'string', maxLength: 200 } }, required: ['note'], additionalProperties: false } },
];

/** The tools the model sees, in the OpenAI function format that llama.cpp and LiteRT-LM both accept. */
export const agentTools = [...agentToolDefinitions, ...localTools].map(({ name, description, parameters }) => ({
  type: 'function', function: { name, description, parameters },
}));

const previewTools = agentTools.filter(tool => tool.function.name !== 'tasky_apply_change');

// An explicit yes, in the owner's own message. Anything else (questions, edits, «لا») is not approval.
const approvalPattern = /^(?:\s*(?:نعم|ايوه|أيوه|إيه|ايه|أوافق|اوافق|موافق|وافقت|تمام|اعتمد|اعتمده|اعتمدها|طبّق|طبق|طبقها|نفّذ|نفذ|أكيد|اكيد|ok|okay|yes|yep|sure)[\s.!،,]*)+$/iu;
export const isApproval = text => approvalPattern.test(String(text ?? '').trim().replace(/[ً-ْ]/g, ''));

// «تم/سجلت/أضفت…» in a reply means something was saved; if nothing was, the model is sent back once to do it properly.
const claimPattern = /(?:^|[\s«"(])(?:تم(?!\s+(?:إعداد|اعداد|تجهيز))|تمت|سجّلت|سجلت|أضفت|اضفت|أُضيفت|أضيفت|حفظت|حُفظت|أجّلت|أجلت|حذفت|عدّلت|عدلت|خفّفت|خففت)(?=$|[\s.،!»")])/u;
const honestyNudge = '(من التطبيق: لم يُحفظ شيء في هذا الدور، فلا تقل «تم» أو «سجلت». إن كان المطلوب تغييرًا فاستدعِ أداة المعاينة المناسبة الآن، ثم اعرضها واسأل «أوافق؟». وإن لم يكن تغييرًا فأجب دون ادعاء الحفظ.)';

const previewNudge = '(من التطبيق: هذه معاينة فقط ولم يُحفظ شيء بعد. أعد كتابة ردك: اعرض ما سيحدث بصيغة «سأضيف…/سأسجّل…» دون «تم» أو «سجّلت»، ثم اسأل «أوافق؟». لا تستدعِ أي أداة.)';

// A plan laid out in text (milestones and steps) that never reached Tasky's plan tool.
const planText = text => /المراحل|المرحلة الأولى|المرحلة ١|المرحلة 1/.test(text) && (text.match(/\n\s*(?:[-*•]|\d+[.)]|[١-٩][.)])/g) ?? []).length >= 3;
const planNudge = '(من التطبيق: كتبت الخطة نصًا فلم تُعرض في Tasky. استدعِ tasky_plan_goal الآن بهذه الخطة نفسها: المراحل في milestones والمهام في tasks مع milestone وafter وrepeatDays، ثم لخّصها واسأل «أوافق؟».)';

const json = value => {
  const text = JSON.stringify(value);
  return text.length > resultLimit ? `${text.slice(0, resultLimit)}…(قُطع الناتج؛ اطلب جزءًا أصغر)` : text;
};

function parseArguments(raw) {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || '{}'); } catch { return null; }
}

const randomId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/**
 * One conversation with the built-in agent.
 * model.complete({ messages, tools, signal }) → { content, toolCalls: [{ id, name, arguments }] }
 * ops: createTaskyOperations(...) with approval 'auto-apply' (the owner's «نعم» in chat is the approval, enforced here).
 * memory: { list() → [{ text }], add(text) → { ok } }; clock() → { today, time, timeZone, weekday }.
 */
// Small models sometimes guess a tool's name; these are the guesses seen so far.
const toolAliases = { tasky_get_guide: 'tasky_read_guide', tasky_guide: 'tasky_read_guide', tasky_read_agenda: 'tasky_get_agenda',
  tasky_agenda: 'tasky_get_agenda', tasky_get_tasks: 'tasky_list_tasks', tasky_get_goals: 'tasky_list_goals',
  tasky_get_context_info: 'tasky_get_context', tasky_find_free_time: 'tasky_find_time', tasky_create_task: 'tasky_add_task' };
const brokenCall = /parse tool|tool call|INVALID_ARGUMENT/i;
const repairNudge = 'نداء الأداة السابق كان معطوبًا. استخدم اسم أداة من القائمة حرفيًا، واكتب وسائطها JSON كاملًا، أو أجب بلا أداة.';

export function createAgentSession({ model, ops, memory, clock, maxSteps = 8 }) {
  const toolbox = createAgentToolbox(ops);
  let history = [];
  const proposals = new Map();
  let lastProposal = null;
  let lastAdd = null;
  let turn = 0;

  function runTool(called, input, state) {
    const name = toolAliases[called] ?? called;
    if (name === 'tasky_read_guide') {
      const guide = agentGuides[input.area];
      return guide ? { ok: true, area: input.area, title: guide.title, guide: guide.text } : { ok: false, code: 'not-found', message: `الأدلة المتاحة: ${guideNames.join('، ')}` };
    }
    if (name === 'tasky_remember') {
      const note = String(input.note ?? '').trim();
      if (!note) return { ok: false, code: 'invalid-input', message: 'اكتب الملاحظة.' };
      const saved = memory?.add(note) ?? { ok: false, code: 'unavailable', message: 'الذاكرة غير متاحة.' };
      if (saved.ok) state.remembered = true;
      return saved;
    }
    if (name === 'tasky_apply_change') {
      const proposalId = input.proposalId && proposals.has(input.proposalId) ? input.proposalId : lastProposal;
      const known = proposals.get(proposalId);
      const fromEarlierTurn = known !== undefined && known < turn;
      const retry = known === turn && state.retryAllowed;
      if (!state.approved || !(fromEarlierTurn || retry)) {
        return { ok: false, code: 'owner-approval-required',
          message: 'لم يوافق المالك على هذه المعاينة بعد. لا تطبّق. اعرض المعاينة باختصار، واسأل «أوافق؟»، وأنهِ ردك.' };
      }
      const result = ops.call('tasky_apply_change', { proposalId, requestId: `agent-${randomId()}` }, 'write');
      if (!result.ok && staleCodes.has(result.code)) state.retryAllowed = true;
      if (result.ok) { state.applied.push(result.receipt); proposals.delete(proposalId); if (lastProposal === proposalId) lastProposal = null; }
      return result;
    }
    // «No, make it two hours» about a task that is still only a preview: preview it again with the change.
    if (name === 'tasky_edit_task' && lastAdd && lastProposal === lastAdd.proposalId) {
      const { task, ...changes } = input;
      if (!toolbox.run('tasky_list_tasks', { query: String(task ?? '') }).tasks?.length || task === lastAdd.input.title) {
        const redone = toolbox.run('tasky_add_task', { ...lastAdd.input, ...changes });
        if (redone?.proposal?.id) {
          proposals.delete(lastAdd.proposalId);
          proposals.set(redone.proposal.id, turn);
          lastProposal = redone.proposal.id;
          lastAdd = { proposalId: redone.proposal.id, input: { ...lastAdd.input, ...changes } };
          state.previewed = true;
          return { ...redone, note: 'المهمة لم تُحفظ بعد، فأُعيدت معاينتها بالتعديل.' };
        }
        return redone;
      }
    }
    const result = toolbox.run(name, input);
    if (name === 'tasky_add_task' && result?.proposal?.id) lastAdd = { proposalId: result.proposal.id, input };
    if (result?.proposal?.id) {
      proposals.set(result.proposal.id, turn);
      lastProposal = result.proposal.id;
      state.previewed = true;
    }
    return result ?? { ok: false, code: 'unknown-tool', message: 'الأداة غير مدعومة.' };
  }

  async function send(text, { onEvent, signal } = {}) {
    turn += 1;
    const state = { approved: isApproval(text), retryAllowed: false, applied: [], previewed: false, nudged: false };
    const system = { role: 'system', content: agentSystemPrompt({ ...clock(), memory: memory?.list() ?? [], snapshot: toolbox.snapshot() }) };
    const added = [{ role: 'user', content: text }];
    const trace = [];
    for (let step = 0; step < maxSteps; step += 1) {
      // Saving is offered only when the owner's message is a yes: without one the model cannot even try.
      const tools = state.approved ? agentTools : previewTools;
      let answer;
      try {
        answer = await model.complete({ messages: [system, ...history, ...added], tools, signal });
      } catch (error) {
        // The engine could not read the model's tool call: ask once more, with a reminder, before giving up.
        if (error.name === 'AbortError' || state.repaired || !brokenCall.test(error.message ?? '')) throw error;
        state.repaired = true;
        onEvent?.({ type: 'nudge' });
        answer = await model.complete({ messages: [system, ...history, ...added, { role: 'user', content: repairNudge }], tools, signal });
      }
      const calls = answer.toolCalls ?? [];
      const content = (answer.content ?? '').trim();
      added.push({ role: 'assistant', content, ...(calls.length && {
        tool_calls: calls.map(call => ({ id: call.id, type: 'function', function: { name: call.name, arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}) } })) }) });
      if (!calls.length) {
        if (!state.previewed && !state.planNudged && planText(content)) {
          state.planNudged = true;
          added.push({ role: 'user', content: planNudge });
          onEvent?.({ type: 'nudge' });
          continue;
        }
        if (!state.applied.length && !state.remembered && !state.nudged && claimPattern.test(content)) {
          state.nudged = true;
          added.push({ role: 'user', content: state.previewed ? previewNudge : honestyNudge });
          onEvent?.({ type: 'nudge' });
          continue;
        }
        // A preview is never left without the question that makes it a decision.
        // Last line of defence: a preview never reads as saved, whatever the model wrote.
        const unsaved = state.previewed && !state.applied.length;
        const honest = unsaved && claimPattern.test(content) ? `معاينة فقط، لم يُحفظ شيء بعد.\n\n${content}` : content;
        const reply = unsaved && !/[؟?]\s*$/.test(honest) ? `${honest}\n\nأوافق؟`.trim() : honest;
        history = [...history, ...added.filter(item => ![honestyNudge, previewNudge, planNudge].includes(item.content))];
        return { reply, trace, applied: state.applied, nudged: state.nudged };
      }
      for (const call of calls) {
        const input = parseArguments(call.arguments);
        onEvent?.({ type: 'tool', name: call.name, input });
        const result = input === null ? { ok: false, code: 'invalid-input', message: 'وسائط الأداة ليست JSON صالحًا.' } : runTool(call.name, input, state);
        trace.push({ name: call.name, input, result });
        added.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: json(result) });
      }
    }
    history = [...history, ...added];
    return { reply: 'توقفت قبل أن أنهي: الطلب احتاج خطوات كثيرة. جرّب طلبًا أصغر.', trace, applied: state.applied, exhausted: true };
  }

  return {
    send,
    get history() { return history; },
    reset() { history = []; proposals.clear(); lastProposal = null; },
  };
}
