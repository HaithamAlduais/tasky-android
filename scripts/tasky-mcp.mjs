// Tasky MCP server over stdio. Two ways to run it:
//   node scripts/tasky-mcp.mjs --profile <agenda-backup.json> [--approval every-write|auto-apply] [--read-only]
//       Serves a real exported agenda backup directly and writes approved changes back to that file.
//   TASKY_SYNC_TOKEN=… node scripts/tasky-mcp.mjs --store http://127.0.0.1:8790 [--approval …] [--read-only]
//       Serves the live agenda from the Tasky sync service (TASKY_SYNC_API.md), version-checked on every write.
//   TASKY_MCP_PORT=… TASKY_MCP_TOKEN=… node scripts/tasky-mcp.mjs
//       Forwards every call to a running local Tasky host (scripts/tasky-local-host.mjs), where the browser approves writes.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { approvalModes, createTaskyOperations } from './tasky-local-actions.mjs';
import { parseTaskyCall, taskyAdditiveTools, taskyReadOnlyTools, taskyTools } from './tasky-mcp-tools.mjs';
import { createBackupFileStore } from './tasky-profile-store.mjs';
import { createSyncAgendaStore, syncToken } from './tasky-sync-store.mjs';

const option = name => {
  const index = process.argv.indexOf(name);
  return index > 1 ? process.argv[index + 1] : undefined;
};
const profilePath = option('--profile') ?? process.env.TASKY_PROFILE;
const storeUrl = option('--store') ?? process.env.TASKY_STORE;
const approval = option('--approval') ?? process.env.TASKY_APPROVAL ?? 'every-write';
const readOnly = process.argv.includes('--read-only');
const server = new Server({ name: 'tasky', version: '2.0.0' }, { capabilities: { tools: {} } });

function exit(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function describeProposal(proposal) {
  const preview = proposal.preview ?? {};
  const moved = preview.changes?.length ? ` It changes ${preview.changes.length} booking(s).` : '';
  const what = { create: 'Create task', edit: 'Edit task', progress: 'Record progress on', defer: 'Postpone',
    'create-goal': 'Create goal', 'create-milestone': 'Add a milestone to', 'log-habit': 'Log habit',
    'reduced-day': 'Change reduced-day setting for', delete: 'DELETE task', 'delete-goal': 'DELETE', 'plan-goal': 'Add a plan to goal' }[proposal.type] ?? proposal.type;
  return `${what} «${preview.title ?? ''}».${moved} Apply this change to your Tasky agenda?`;
}

let call;
if (profilePath && storeUrl) exit('Use either --profile or --store, not both.');
if (profilePath || storeUrl) {
  if (!approvalModes.includes(approval)) exit(`--approval must be ${approvalModes.join(' or ')}.`);
  let store;
  try {
    store = storeUrl ? createSyncAgendaStore(storeUrl, { token: syncToken({ file: option('--store-token-file') }) }) : createBackupFileStore(profilePath);
  } catch (error) { exit(error.message); }
  const operations = createTaskyOperations({ read: store.read, commit: store.commit, now: () => new Date(), approval,
    mode: storeUrl ? 'sync-service' : 'backup-file' });
  // A sync store refreshes before each call and pushes the write afterwards; a file store works in place.
  const execute = (operation, requestId) => store.run ? store.run(operation, requestId) : operation();
  const scope = readOnly ? 'read' : 'write';

  // «approve every write»: the person confirms each apply. Clients that support MCP elicitation show a confirm form;
  // otherwise the client's own per-call permission prompt for tasky_apply_change is the approval (see TASKY_MCP_SETUP.md).
  async function approve(input) {
    const proposal = operations.pendingProposal(input.proposalId);
    if (!proposal || proposal.status === 'approved') return { ok: true };
    if (!server.getClientCapabilities()?.elicitation) return { ok: true, id: proposal.id, via: 'client-permission' };
    try {
      const answer = await server.elicitInput({ message: describeProposal(proposal),
        requestedSchema: { type: 'object', properties: { apply: { type: 'boolean', title: 'Apply', default: false } }, required: ['apply'] } });
      if (answer.action !== 'accept' || answer.content?.apply !== true) {
        operations.decide(proposal.id, 'reject');
        return { ok: false, code: 'rejected', message: 'The person did not approve this change.' };
      }
      return { ok: true, id: proposal.id, via: 'elicitation' };
    } catch {
      return { ok: false, code: 'approval-unavailable', message: 'Could not ask for approval. Try again.' };
    }
  }

  call = async (tool, input) => {
    if (tool === 'tasky_apply_change' && scope === 'write' && approval === 'every-write') {
      const decision = await approve(input);
      if (!decision.ok) return decision;
      const result = await execute(() => {
        if (decision.id) operations.decide(decision.id, 'approve');
        return operations.call(tool, input, scope);
      }, input.requestId);
      return decision.via && result.ok ? { ...result, approvedVia: decision.via } : result;
    }
    if (taskyAdditiveTools.has(tool)) {
      // Only adds a message: no approval. A phone write in between (409) just means read again and add again.
      let result;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        result = await execute(() => operations.call(tool, input, scope), input.requestId);
        if (result.code !== 'stale-proposal') break;
      }
      return result;
    }
    return execute(() => operations.call(tool, input, scope), tool === 'tasky_apply_change' ? input.requestId : undefined);
  };
} else {
  const port = Number(process.env.TASKY_MCP_PORT);
  const token = process.env.TASKY_MCP_TOKEN;
  if (!/^[0-9]{1,5}$/.test(process.env.TASKY_MCP_PORT ?? '') || port < 1 || port > 65535 ||
      !/^[A-Za-z0-9._~+/=-]{24,512}$/.test(token ?? '')) {
    exit('Pass --store <sync service URL> or --profile <agenda backup file>, or set TASKY_MCP_PORT and TASKY_MCP_TOKEN for a running local Tasky host.');
  }
  const endpoint = `http://127.0.0.1:${port}/_tasky/mcp-call`;
  const unavailable = () => ({ ok: false, code: 'local-unavailable', message: 'The local Tasky session is not responding.' });
  call = async (tool, input) => {
    try {
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, input }),
      });
      const result = await response.json();
      if (!result || typeof result.ok !== 'boolean' || (!response.ok && result.ok)) return unavailable();
      return result;
    } catch {
      return unavailable();
    }
  };
}

const tools = readOnly ? taskyTools.filter(tool => taskyReadOnlyTools.has(tool.name)) : taskyTools;
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const parsed = readOnly && !taskyReadOnlyTools.has(params.name) ? { ok: false, code: 'unknown-tool', message: 'This Tasky tool is not available.' } :
    parseTaskyCall(params.name, params.arguments ?? {});
  const result = parsed.ok ? await call(parsed.tool, parsed.input) : parsed;
  return {
    isError: !result.ok,
    structuredContent: result,
    content: [{ type: 'text', text: JSON.stringify(result) }],
  };
});

await server.connect(new StdioServerTransport());
