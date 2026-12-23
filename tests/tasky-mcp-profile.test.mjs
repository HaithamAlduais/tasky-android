import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { makeTaskyLocalFixture } from '../scripts/tasky-local-fixture.mjs';
import { createAgendaBackup, readAgendaBackup } from '../src/agenda-backup.mjs';

const server = fileURLToPath(new URL('../scripts/tasky-mcp.mjs', import.meta.url));

function backup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'tasky-mcp-profile-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'agenda.json');
  writeFileSync(file, createAgendaBackup(makeTaskyLocalFixture(new Date()), new Date()));
  return file;
}

async function connect(t, args, capabilities = {}) {
  const client = new Client({ name: 'tasky-profile-test', version: '1.0.0' }, { capabilities });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server, ...args], stderr: 'pipe' }));
  return client;
}

const result = async (client, name, args) => (await client.callTool({ name, arguments: args })).structuredContent;

test('--profile serves a backup file directly: availability, goal creation and progress land in the file', async t => {
  const file = backup(t);
  const client = await connect(t, ['--profile', file]);
  const { tools } = await client.listTools();
  assert.ok(tools.some(tool => tool.name === 'tasky_check_availability'));
  const context = await result(client, 'tasky_get_context', {});
  assert.deepEqual([context.mode, context.approval], ['backup-file', 'every-write']);
  const can = await result(client, 'tasky_check_availability', { start: '21:00', minutes: 60 });
  assert.equal(can.ok, true);
  assert.match(can.answer, /21:00/);

  const goal = await result(client, 'tasky_create_goal', { title: 'رواية المؤامرة' });
  assert.equal(goal.approvalRequired, true);
  // No elicitation support in this client: the client's own permission prompt for the apply call is the approval.
  const applied = await result(client, 'tasky_apply_change', { proposalId: goal.proposal.id, requestId: 'goal-1' });
  assert.equal(applied.ok, true, applied.message);
  assert.equal(applied.approvedVia, 'client-permission');

  const [task] = (await result(client, 'tasky_list_tasks', { query: 'إعداد' })).tasks;
  const progress = await result(client, 'tasky_preview_change', { change: { type: 'progress', taskId: task.id, expectedVersion: task.version, minutes: 20 } });
  const logged = await result(client, 'tasky_apply_change', { proposalId: progress.proposal.id, requestId: 'progress-1' });
  assert.equal(logged.ok, true, logged.message);
  assert.equal(logged.receipt.actual, 20);
  const again = await result(client, 'tasky_apply_change', { proposalId: progress.proposal.id, requestId: 'progress-1' });
  assert.equal(again.replayed, true);

  const { agenda } = readAgendaBackup(readFileSync(file, 'utf8'));
  assert.deepEqual(agenda.goals.map(item => item.title), ['رواية المؤامرة']);
  assert.equal(agenda.tasks.find(item => item.id === task.id).doneMinutes, 20);
});

test('with elicitation the person confirms each write, and a decline leaves the file unchanged', async t => {
  const file = backup(t);
  const client = await connect(t, ['--profile', file], { elicitation: {} });
  const answers = [];
  client.setRequestHandler(ElicitRequestSchema, request => {
    answers.push(request.params.message);
    return answers.length === 1 ? { action: 'decline' } : { action: 'accept', content: { apply: true } };
  });
  const before = readFileSync(file, 'utf8');
  const first = await result(client, 'tasky_create_goal', { title: 'هدف مرفوض' });
  const declined = await result(client, 'tasky_apply_change', { proposalId: first.proposal.id, requestId: 'no' });
  assert.equal(declined.code, 'rejected');
  assert.equal(readFileSync(file, 'utf8'), before);
  const second = await result(client, 'tasky_create_goal', { title: 'هدف معتمد' });
  const accepted = await result(client, 'tasky_apply_change', { proposalId: second.proposal.id, requestId: 'yes' });
  assert.equal(accepted.approvedVia, 'elicitation');
  assert.match(answers[0], /Create goal «هدف مرفوض»/);
});

test('--approval auto-apply skips the confirm step and --read-only offers no write tools', async t => {
  const file = backup(t);
  const auto = await connect(t, ['--profile', file, '--approval', 'auto-apply']);
  const goal = await result(auto, 'tasky_create_goal', { title: 'تلقائي' });
  assert.equal(goal.approvalRequired, false);
  assert.equal(goal.saved, false, 'an auto-approved preview still saves nothing');
  assert.match(goal.next, /NOT SAVED YET/);
  assert.equal((await result(auto, 'tasky_apply_change', { proposalId: goal.proposal.id, requestId: 'auto' })).ok, true);

  const reader = await connect(t, ['--profile', file, '--read-only']);
  const names = (await reader.listTools()).tools.map(tool => tool.name);
  assert.ok(!names.includes('tasky_apply_change') && !names.includes('tasky_create_goal'));
  assert.equal((await result(reader, 'tasky_create_goal', { title: 'x' })).code, 'unknown-tool');
});

test('tasky_notify on --profile needs no approval and keeps the message in the backup file', async t => {
  const file = backup(t);
  const client = await connect(t, ['--profile', file]);
  const sent = await result(client, 'tasky_notify', { from: 'الأهداف', title: 'الهدف بلا مهمة مفتوحة', requestId: 'goal-nudge-1' });
  assert.equal(sent.ok, true, sent.message);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).taskyMcp.inbox[0].id, 'n-goal-nudge-1');
  const listing = await result(client, 'tasky_list_inbox', {});
  assert.deepEqual(listing.messages.map(item => item.title), ['الهدف بلا مهمة مفتوحة']);
  const readOnly = await connect(t, ['--profile', file, '--read-only']);
  const { tools } = await readOnly.listTools();
  assert.equal(tools.some(tool => tool.name === 'tasky_notify'), false);
  assert.equal(tools.some(tool => tool.name === 'tasky_list_inbox'), true);
});
