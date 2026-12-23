import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const adapter = fileURLToPath(new URL('../scripts/tasky-mcp.mjs', import.meta.url));
const token = 'fixture-token-with-no-personal-access';

test('the official MCP client discovers and calls the bounded local Tasky tools over stdio', async t => {
  const forwarded = [];
  let redirect = false;
  let revoked = false;
  const host = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    forwarded.push({
      path: request.url, method: request.method, authorization: request.headers.authorization,
      payload: JSON.parse(Buffer.concat(chunks).toString('utf8')),
    });
    if (redirect) {
      response.writeHead(302, { location: '/unexpected' }).end();
      return;
    }
    const result = revoked ? { ok: false, code: 'revoked', message: 'The local grant was revoked.' }
      : forwarded.at(-1).payload.tool === 'tasky_apply_change' ? { ok: false, code: 'approval-required' }
        : { ok: true, revision: 7, timeZone: 'Asia/Riyadh' };
    response.writeHead(revoked ? 403 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
  });

  await new Promise((resolve, reject) => host.once('error', reject).listen(0, '127.0.0.1', resolve));
  const client = new Client({ name: 'tasky-protocol-test', version: '1.0.0' });
  t.after(async () => {
    await client.close();
    await new Promise(resolve => host.close(resolve));
  });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [adapter],
    env: { TASKY_MCP_PORT: String(host.address().port), TASKY_MCP_TOKEN: token }, stderr: 'pipe',
  }));

  const listing = await client.listTools();
  assert.deepEqual(listing.tools.map(tool => tool.name), [
    'tasky_get_context', 'tasky_list_tasks', 'tasky_get_agenda', 'tasky_check_availability', 'tasky_find_time',
    'tasky_suggestions', 'tasky_list_goals', 'tasky_list_habits', 'tasky_list_relationships', 'tasky_money_summary',
    'tasky_preview_change', 'tasky_create_goal', 'tasky_create_milestone', 'tasky_log_habit', 'tasky_set_reduced_day',
    'tasky_plan_goal', 'tasky_delete_task', 'tasky_delete_goal', 'tasky_apply_change', 'tasky_notify', 'tasky_list_inbox', 'tasky_list_skills', 'tasky_get_skill',
  ]);
  assert.equal(listing.tools.find(tool => tool.name === 'tasky_apply_change').annotations.destructiveHint, true);
  const create = listing.tools.find(tool => tool.name === 'tasky_preview_change').inputSchema;
  assert.match(JSON.stringify(create), /"importance":{"type":"integer","minimum":1,"maximum":5}/);
  assert.doesNotMatch(JSON.stringify(create), /"priority"/);
  assert.equal(listing.tools.find(tool => tool.name === 'tasky_apply_change').inputSchema.additionalProperties, false);
  const context = await client.callTool({ name: 'tasky_get_context' });
  assert.equal(context.isError, false);
  assert.deepEqual(context.structuredContent, { ok: true, revision: 7, timeZone: 'Asia/Riyadh' });
  assert.deepEqual(forwarded[0], {
    path: '/_tasky/mcp-call', method: 'POST', authorization: `Bearer ${token}`,
    payload: { tool: 'tasky_get_context', input: {} },
  });

  const invalidApply = await client.callTool({ name: 'tasky_apply_change', arguments: {
    proposalId: 'example', requestId: 'test-request', approved: true,
  } });
  assert.equal(invalidApply.isError, true);
  assert.equal(invalidApply.structuredContent.code, 'invalid-input');
  const invalidPreview = await client.callTool({ name: 'tasky_preview_change', arguments: {
    change: { type: 'create', input: { title: 'Synthetic task', minutes: 60, bankAccount: 'extra data' } },
  } });
  assert.equal(invalidPreview.structuredContent.code, 'invalid-input');
  const unknown = await client.callTool({ name: 'tasky_read_private_profiles' });
  assert.equal(unknown.structuredContent.code, 'unknown-tool');
  assert.equal(forwarded.length, 1);

  const unapproved = await client.callTool({ name: 'tasky_apply_change', arguments: {
    proposalId: 'example', requestId: 'test-request',
  } });
  assert.equal(unapproved.isError, true);
  assert.equal(unapproved.structuredContent.code, 'approval-required');

  revoked = true;
  const denied = await client.callTool({ name: 'tasky_get_agenda', arguments: { days: 7 } });
  assert.equal(denied.structuredContent.code, 'revoked');

  redirect = true;
  const blockedRedirect = await client.callTool({ name: 'tasky_get_context' });
  assert.equal(blockedRedirect.structuredContent.code, 'local-unavailable');
  assert.equal(forwarded.length, 4);
});
