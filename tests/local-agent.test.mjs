import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { createTaskyOperations } from '../src/tasky-operations.mjs';
import { agentTools, createAgentSession, isApproval } from '../src/local-agent/agent-loop.mjs';
import { agentSystemPrompt } from '../src/local-agent/agent-skills.mjs';

const now = new Date(taskyTestTime);

function setup(script) {
  let profile = makeTaskyLocalFixture(now); let revision = 1;
  const ops = createTaskyOperations({ read: () => ({ profile, revision }), commit: (rev, next) => rev === revision && ((profile = next), revision++, true),
    now: () => now, approval: 'auto-apply' });
  const notes = [];
  const memory = { list: () => notes.map(text => ({ text })), add: text => (notes.push(text), { ok: true }) };
  const seen = [];
  // A scripted model: each step returns the next scripted answer, built from what the conversation holds so far.
  const model = { async complete({ messages }) { seen.push(messages); return script.shift()(messages); } };
  const session = createAgentSession({ model, ops, memory, clock: () => ({ today: '2026-12-09', time: '09:30', timeZone: 'Asia/Riyadh' }) });
  return { session, notes, seen, profile: () => profile };
}
const lastProposal = messages => JSON.parse(messages.filter(item => item.role === 'tool').at(-1).content).proposal.id;
const call = (name, args) => ({ content: '', toolCalls: [{ id: `c-${name}`, name, arguments: JSON.stringify(args) }] });
const say = content => () => ({ content, toolCalls: [] });
const create = { title: 'تمرين', minutes: 30 };

test('approval words: only an explicit yes counts', () => {
  for (const yes of ['نعم', 'أوافق', 'موافق', 'تمام', 'نعم أوافق', 'yes', 'اعتمدها!']) assert.ok(isApproval(yes), yes);
  for (const no of ['لا', 'نعم لكن غيّر المدة', 'هل أوافق؟', 'أضف مهمة', '']) assert.ok(!isApproval(no), no);
});

test('the agent cannot apply in the same turn it previewed, even if the model tries', async () => {
  const { session, profile } = setup([
    () => call('tasky_add_task', create),
    messages => call('tasky_apply_change', { proposalId: lastProposal(messages), requestId: 'r1' }),
    say('المعاينة جاهزة. أوافق؟'),
  ]);
  const before = profile().tasks.length;
  const turn = await session.send('أضف تمرين نص ساعة');
  assert.equal(turn.trace[1].result.code, 'owner-approval-required');
  assert.equal(profile().tasks.length, before, 'nothing saved');
  assert.equal(turn.applied.length, 0);
});

test('after the owner says yes, the earlier preview is applied', async () => {
  let proposal;
  const { session, profile } = setup([
    messages => call('tasky_add_task', create),
    messages => { proposal = lastProposal(messages); return { content: 'أوافق؟', toolCalls: [] }; },
    () => call('tasky_apply_change', { proposalId: proposal, requestId: 'r1' }),
    say('أُضيفت.'),
  ]);
  const before = profile().tasks.length;
  await session.send('أضف تمرين نص ساعة');
  const yes = await session.send('نعم');
  assert.equal(yes.applied.length, 1);
  assert.equal(profile().tasks.length, before + 1);
});

test('a reply that is not a yes never applies', async () => {
  let proposal;
  const { session, profile } = setup([
    () => call('tasky_add_task', create),
    messages => { proposal = lastProposal(messages); return { content: 'أوافق؟', toolCalls: [] }; },
    () => call('tasky_apply_change', { proposalId: proposal, requestId: 'r1' }),
    say('حسنًا.'),
  ]);
  const before = profile().tasks.length;
  await session.send('أضف تمرين');
  const turn = await session.send('غيّر المدة لساعة');
  assert.equal(turn.trace[0].result.code, 'owner-approval-required');
  assert.equal(profile().tasks.length, before);
});

test('guides, memory and the tool list', async () => {
  const { session, notes, seen } = setup([
    () => call('tasky_read_guide', { area: 'goals' }),
    () => call('tasky_remember', { note: 'لا يعمل بعد العشاء' }),
    say('حفظت ذلك.'),
    say('تمام.'),
  ]);
  const first = await session.send('أنا ما أشتغل بعد العشاء');
  assert.equal(first.trace[0].result.ok, true);
  assert.deepEqual(notes, ['لا يعمل بعد العشاء']);
  await session.send('شكرًا');
  assert.match(seen.at(-1)[0].content, /لا يعمل بعد العشاء/, 'memory goes into the next system prompt');
  const names = agentTools.map(tool => tool.function.name);
  assert.ok(names.includes('tasky_plan_goal') && names.includes('tasky_read_guide') && names.includes('tasky_add_task') && !names.includes('tasky_get_skill'));
  assert.match(agentSystemPrompt({ today: '2026-12-09' }), /أوافق؟/);
});

test('honesty: a reply that claims a save with nothing saved is sent back once', async () => {
  const { session } = setup([
    say('سجلت لك ٢٠ دقيقة.'),
    messages => { assert.match(messages.at(-1).content, /لم يُحفظ شيء/); return call('tasky_record_progress', { task: 'إعداد المسودة التجريبية', minutes: 20 }); },
    say('هذه المعاينة'),
  ]);
  const turn = await session.send('اشتغلت ٢٠ دقيقة على المسودة');
  assert.equal(turn.nudged, true);
  assert.equal(turn.trace[0].result.ok, true, JSON.stringify(turn.trace[0].result));
  assert.match(turn.reply, /أوافق؟/, 'a preview always ends with the question');
});

test('tools find things by the names the owner uses', async () => {
  const { session } = setup([
    () => call('tasky_defer_task', { task: 'اعداد المسوده', day: '2026-12-10' }),
    say('أوافق؟'),
  ]);
  const turn = await session.send('أجل المسودة لبكرة');
  assert.equal(turn.trace[0].result.ok, true, JSON.stringify(turn.trace[0].result));
});

test('a plan reuses a milestone the goal already has', async () => {
  let profile;
  const { session, profile: current } = setup([
    () => call('tasky_create_goal', { title: 'رواية' }),
    say('أوافق؟'),
    () => call('tasky_apply_change', {}),
    say('أُضيف.'),
    () => call('tasky_create_milestone', { goal: 'رواية', title: 'المسودة' }),
    say('أوافق؟'),
    () => call('tasky_apply_change', {}),
    say('أُضيفت.'),
    () => call('tasky_plan_goal', { goal: 'رواية', milestones: [{ title: 'المسودة' }, { title: 'النشر' }],
      tasks: [{ title: 'فصل', minutes: 60, milestone: 0 }, { title: 'إرسال', minutes: 30, milestone: 1, after: 0 }] }),
    say('أوافق؟'),
  ]);
  await session.send('أضف هدف رواية'); await session.send('نعم');
  await session.send('أضف مرحلة المسودة'); await session.send('نعم');
  const turn = await session.send('خطط الرواية');
  assert.equal(turn.trace[0].result.ok, true, JSON.stringify(turn.trace[0].result));
  assert.deepEqual(turn.trace[0].result.proposal.preview.milestones.map(stage => stage.title), ['النشر'], 'only the new milestone is created');
  profile = current();
  assert.equal(profile.goals.find(goal => goal.title === 'رواية').milestones.length, 1);
});

test('the phone engine answers by event, matched by id, and can be stopped', async () => {
  const { phoneModel } = await import('../src/local-agent/app-agent.mjs');
  const target = new EventTarget();
  const sent = [];
  let cancelled = 0;
  const bridge = {
    agentRequest(id, payload) {
      sent.push(JSON.parse(payload));
      setTimeout(() => {
        target.dispatchEvent(Object.assign(new Event('tasky-agent-reply'), { detail: { id: 'someone-else', ok: true, result: { content: 'no' } } }));
        target.dispatchEvent(Object.assign(new Event('tasky-agent-reply'), { detail: { id, ok: true, result: { content: 'جاهز', toolCalls: [] } } }));
      }, 1);
    },
    agentCancel() { cancelled += 1; },
  };
  const model = phoneModel(bridge, target);
  const answer = await model.complete({ messages: [{ role: 'user', content: 'قل: جاهز' }], tools: [] });
  assert.equal(answer.content, 'جاهز');
  assert.equal(sent[0].messages[0].content, 'قل: جاهز');

  const stop = new AbortController();
  const waiting = model.complete({ messages: [], tools: [], signal: stop.signal });
  stop.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(cancelled, 1);
});

test('a preview that the model calls done is labelled as unsaved and asks for approval', async () => {
  const { session } = setup([
    () => call('tasky_add_task', { title: 'كتابة مقال', minutes: 60 }),
    say('تم إضافة المهمة بنجاح.'),
    say('تم إضافة المهمة بنجاح.'),
  ]);
  const turn = await session.send('أضف مهمة كتابة مقال ساعة');
  assert.equal(turn.applied.length, 0);
  assert.match(turn.reply, /^معاينة فقط، لم يُحفظ شيء بعد\./);
  assert.match(turn.reply, /أوافق؟$/);
});

test('changing a task that is still a preview previews it again with the change', async () => {
  const { session, profile } = setup([
    () => call('tasky_add_task', { title: 'كتابة مقال', minutes: 60, importance: 3 }),
    say('أوافق؟'),
    () => call('tasky_edit_task', { task: 'كتابة مقال', minutes: 120 }),
    say('أوافق؟'),
    () => call('tasky_apply_change', {}),
    say('أُضيفت.'),
  ]);
  const before = profile().tasks.length;
  await session.send('أضف مهمة كتابة مقال ساعة أولوية ٣');
  const changed = await session.send('لا، خلها ساعتين');
  assert.equal(changed.trace[0].result.ok, true, JSON.stringify(changed.trace[0].result));
  assert.equal(profile().tasks.length, before);
  await session.send('نعم');
  const saved = profile().tasks.filter(task => task.title === 'كتابة مقال');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].minutes, 120);
});

test('a tool call the engine cannot parse is asked again once, with a reminder', async () => {
  const { session, seen } = setup([
    () => { throw new Error('nativeSendMessage: INVALID_ARGUMENT: Failed to parse tool calls from code block'); },
    () => call('tasky_get_guide', { area: 'planning' }),
    say('قرأت الدليل.'),
  ]);
  const turn = await session.send('كيف أخطط لهدف؟');
  assert.equal(turn.reply, 'قرأت الدليل.');
  assert.match(seen[1].at(-1).content, /معطوبًا/);
  // A guessed tool name reaches the real tool.
  assert.notEqual(turn.trace[0].result.code, 'unknown-tool');
});

test('a second broken call in the same turn is reported, not hidden', async () => {
  const broken = () => { throw new Error('Failed to parse tool calls'); };
  const { session } = setup([broken, broken]);
  await assert.rejects(session.send('وش عندي؟'), /parse tool/);
});

test('reading needs no permission', () => {
  assert.match(agentSystemPrompt({ today: '2026-12-09' }), /القراءة لا تحتاج إذنًا/);
});
