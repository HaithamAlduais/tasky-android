import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetHermes, hermesConfigured, hermesPreamble, hermesProblem, normalizeHermesUrl, readHermesSettings, registerHermesOrigin,
  saveHermesSettings, sendToHermes, startNewHermesConversation, testHermes } from '../src/hermes-client.mjs';

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

function sse(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); controller.close(); } });
}

const settings = { url: 'https://pc.tail.ts.net:8445', apiKey: 'test-key-123456', device: 'd1', sessionId: 'tasky-d1', sessionKey: 'tasky:owner:d1' };

test('only tailnet HTTPS or this machine is accepted, and a trailing /v1 is dropped', () => {
  assert.equal(normalizeHermesUrl('https://pc.tail.ts.net:8445/v1/'), 'https://pc.tail.ts.net:8445');
  assert.equal(normalizeHermesUrl('http://127.0.0.1:8642'), 'http://127.0.0.1:8642');
  assert.equal(normalizeHermesUrl('http://pc.tail.ts.net:8445'), null);
  assert.equal(normalizeHermesUrl('https://user:pw@pc.tail.ts.net'), null);
  assert.equal(normalizeHermesUrl('nonsense'), null);
});

test('settings keep one device session and memory key; a new conversation keeps the memory key', () => {
  const storage = memoryStorage();
  assert.equal(hermesConfigured(readHermesSettings(storage)), false);
  assert.throws(() => saveHermesSettings({ url: 'http://example.com', apiKey: 'test-key-123456' }, storage), /https/);
  assert.throws(() => saveHermesSettings({ url: 'https://pc.tail.ts.net', apiKey: 'short' }, storage), /مفتاح/);
  const first = saveHermesSettings({ url: 'https://pc.tail.ts.net:8445', apiKey: ' test-key-123456 ' }, storage);
  assert.equal(first.apiKey, 'test-key-123456');
  assert.ok(first.sessionId.startsWith('tasky-') && first.sessionKey.startsWith('tasky:owner:'));
  const again = saveHermesSettings({ url: 'https://pc.tail.ts.net:8445', apiKey: 'test-key-abcdef' }, storage);
  assert.deepEqual([again.device, again.sessionId, again.sessionKey], [first.device, first.sessionId, first.sessionKey]);
  const fresh = startNewHermesConversation(storage);
  assert.notEqual(fresh.sessionId, first.sessionId);
  assert.equal(fresh.sessionKey, first.sessionKey);
  forgetHermes(storage);
  assert.deepEqual(readHermesSettings(storage), {});
});

test('the preamble tells Hermes it is inside Tasky, the date and time zone, and to use the tasky tools', () => {
  const text = hermesPreamble({ today: '2026-12-09', timeZone: 'Asia/Riyadh', now: new Date('2026-12-09T10:05:00Z') });
  assert.match(text, /Tasky/);
  assert.match(text, /2026-12-09/);
  assert.match(text, /13:05/);
  assert.match(text, /tasky_\*/);
});

test('a streamed reply is assembled from deltas, tool progress is reported, keepalives are skipped', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(sse([
      ': keepalive\n\n',
      'event: hermes.tool.progress\ndata: {"tool":"tasky_get_agenda"}\n\n',
      'data: {"choices":[{"delta":{"content":"أول "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"مهمة"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const deltas = [];
  const tools = [];
  const reply = await sendToHermes(settings, 'ما مهمتي التالية؟', { context: { today: '2026-12-09', timeZone: 'Asia/Riyadh' },
    requestId: 'r1', fetchImpl, onDelta: (delta, all) => deltas.push(all), onTool: tool => tools.push(tool.tool) });
  assert.equal(reply, 'أول مهمة');
  assert.deepEqual(deltas, ['أول ', 'أول مهمة']);
  assert.deepEqual(tools, ['tasky_get_agenda']);
  const { url, init } = calls[0];
  assert.equal(url, 'https://pc.tail.ts.net:8445/v1/chat/completions');
  assert.equal(init.headers.authorization, 'Bearer test-key-123456');
  assert.equal(init.headers['x-hermes-session-id'], 'tasky-d1');
  assert.equal(init.headers['x-hermes-session-key'], undefined, 'Hermes CORS does not allow this header');
  assert.equal(init.headers['idempotency-key'], 'tasky-r1');
  const body = JSON.parse(init.body);
  assert.equal(body.stream, true);
  assert.deepEqual(body.messages.map(item => item.role), ['system', 'user']);
});

test('failures map to plain Arabic states: bad key, model unavailable, offline, conflict in-stream', async () => {
  const unauthorized = await sendToHermes(settings, 'x', { fetchImpl: async () => new Response('{"error":{"message":"invalid key"}}', { status: 401 }) })
    .catch(hermesProblem);
  assert.equal(unauthorized.state, 'unauthorized');
  const model = await sendToHermes(settings, 'x', { fetchImpl: async () => new Response(sse([
    'data: {"choices":[{"delta":{},"finish_reason":"error"}],"error":{"message":"ChatGPT or Codex Subscription rejected your sign-in (HTTP 401)"}}\n\n',
  ]), { status: 200 }) }).catch(hermesProblem);
  assert.equal(model.state, 'model');
  assert.match(model.message, /نموذجه غير متاح/);
  const offline = await sendToHermes(settings, 'x', { fetchImpl: async () => { throw new TypeError('fetch failed'); } }).catch(hermesProblem);
  assert.equal(offline.state, 'offline');
  const conflict = await sendToHermes(settings, 'x', { fetchImpl: async () => new Response(sse([
    'data: {"choices":[{"delta":{},"finish_reason":"error"}],"error":{"message":"admission_conflict"}}\n\ndata: [DONE]\n\n',
  ]), { status: 200 }) }).catch(hermesProblem);
  assert.equal(conflict.state, 'conflict');
});

test('the connection test reads capabilities without a model turn', async () => {
  const ok = await testHermes(settings, { fetchImpl: async url => {
    assert.equal(url, 'https://pc.tail.ts.net:8445/v1/capabilities');
    return Response.json({ model: 'hermes-agent', features: { chat_completions: true } });
  } });
  assert.deepEqual(ok, { ok: true, model: 'hermes-agent' });
  const bad = await testHermes(settings, { fetchImpl: async () => new Response('', { status: 401 }) });
  assert.equal(bad.state, 'unauthorized');
});

test('the Android bridge registers only the Hermes origin, and is a no-op elsewhere', () => {
  const seen = [];
  assert.equal(registerHermesOrigin('https://pc.tail.ts.net:8445', { setHermesOrigin: origin => { seen.push(origin); return true; } }), true);
  assert.equal(registerHermesOrigin('', { setHermesOrigin: origin => { seen.push(origin); return true; } }), true);
  assert.deepEqual(seen, ['https://pc.tail.ts.net:8445', '']);
  assert.equal(registerHermesOrigin('https://x.ts.net', {}), true);
});
