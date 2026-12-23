#!/usr/bin/env node
// Tasky sync service: one agenda document shared by the paired devices (phone, Hermes MCP, browser).
// Listens on 127.0.0.1 only. Expose it to the tailnet with `tailscale serve` (never funnel). See TASKY_SYNC_API.md.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const syncHost = '127.0.0.1';
export const defaultSyncPort = 8790;
export const documentLimit = 8 * 1024 * 1024;
const pairingLifetime = 15 * 60 * 1000;
const pairingAttempts = 5;
const backupsKept = 200;
const requestsKept = 1000;
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const disallowedKeys = new Set(['__proto__', 'constructor', 'prototype']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = text => createHash('sha256').update(text).digest('hex');

export function defaultDataDirectory(env = process.env) {
  if (env.TASKY_SYNC_DIR) return resolve(env.TASKY_SYNC_DIR);
  if (env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'Tasky', 'sync');
  return join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'tasky', 'sync');
}

function treeIsSafe(value, depth = 0) {
  if (depth > 48) return false;
  if (!Array.isArray(value) && !isObject(value)) return true;
  return Object.entries(value).every(([key, child]) => !disallowedKeys.has(key) && treeIsSafe(child, depth + 1));
}

export function validAgendaDocument(document) {
  return isObject(document) && document.version === 1 && Array.isArray(document.tasks) &&
    Array.isArray(document.categories) && isObject(document.settings) && treeIsSafe(document);
}

function writeAtomic(path, text) {
  const staging = `${path}.${process.pid}.next`;
  try {
    writeFileSync(staging, text, { mode: 0o600, flush: true });
    renameSync(staging, path);
  } finally {
    if (existsSync(staging)) unlinkSync(staging);
  }
}

const readJsonFile = (path, fallback) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;

function newPairingCode() {
  const bytes = randomBytes(10);
  const raw = [...bytes].map(byte => alphabet[byte % alphabet.length]).join('');
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}
const normalizeCode = code => String(code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

export function createSyncStore(directory, { now = () => new Date() } = {}) {
  mkdirSync(join(directory, 'backups'), { recursive: true, mode: 0o700 });
  const paths = {
    agenda: join(directory, 'agenda.json'), log: join(directory, 'changes.log'), devices: join(directory, 'devices.json'),
    pairing: join(directory, 'pairing.json'), requests: join(directory, 'requests.json'), backups: join(directory, 'backups'),
  };
  let current = readJsonFile(paths.agenda, { version: 0, updatedAt: null, updatedBy: null, document: null });
  let requests = readJsonFile(paths.requests, []);

  const devices = () => readJsonFile(paths.devices, []);
  const saveDevices = list => writeAtomic(paths.devices, JSON.stringify(list, null, 2));

  function addDevice(name) {
    const token = randomBytes(32).toString('base64url');
    const device = { id: randomUUID(), name: String(name || 'device').slice(0, 60), tokenHash: sha256(token),
      createdAt: now().toISOString(), lastSeenAt: null };
    saveDevices([...devices(), device]);
    return { device, token };
  }

  function authenticate(header) {
    const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header ?? '');
    if (!match) return null;
    const supplied = Buffer.from(sha256(match[1]), 'hex');
    return devices().find(device => timingSafeEqual(supplied, Buffer.from(device.tokenHash, 'hex'))) ?? null;
  }

  function touch(deviceId) {
    const list = devices();
    const device = list.find(item => item.id === deviceId);
    if (!device) return;
    const stamp = now().toISOString();
    if (device.lastSeenAt && Date.parse(stamp) - Date.parse(device.lastSeenAt) < 60_000) return;
    device.lastSeenAt = stamp;
    saveDevices(list);
  }

  function startPairing() {
    const code = newPairingCode();
    writeAtomic(paths.pairing, JSON.stringify({ codeHash: sha256(normalizeCode(code)),
      expiresAt: new Date(now().getTime() + pairingLifetime).toISOString(), attemptsLeft: pairingAttempts }));
    return { code, expiresAt: new Date(now().getTime() + pairingLifetime) };
  }

  function redeemPairing(code, name) {
    const pending = readJsonFile(paths.pairing, null);
    if (!pending || Date.parse(pending.expiresAt) < now().getTime() || pending.attemptsLeft <= 0) {
      if (pending) unlinkSync(paths.pairing);
      return { status: 410, code: 'pairing-unavailable' };
    }
    const expected = Buffer.from(pending.codeHash, 'hex');
    if (!timingSafeEqual(expected, Buffer.from(sha256(normalizeCode(code)), 'hex'))) {
      pending.attemptsLeft -= 1;
      if (pending.attemptsLeft <= 0) unlinkSync(paths.pairing);
      else writeAtomic(paths.pairing, JSON.stringify(pending));
      return { status: 403, code: 'pairing-code-wrong', attemptsLeft: Math.max(0, pending.attemptsLeft) };
    }
    unlinkSync(paths.pairing);
    const { device, token } = addDevice(name);
    return { status: 200, deviceId: device.id, token };
  }

  function revoke(id) {
    const list = devices();
    const next = list.filter(device => device.id !== id && device.name !== id);
    saveDevices(next);
    return list.length - next.length;
  }

  const read = () => structuredClone(current);

  function write({ expectedVersion, document, requestId, deviceId }) {
    if (requestId) {
      const seen = requests.find(entry => entry.requestId === requestId);
      if (seen) return { status: 200, replayed: true, version: seen.version, updatedAt: seen.at };
    }
    if (expectedVersion !== current.version) return { status: 409, current: read() };
    const text = JSON.stringify(document);
    const hash = sha256(text);
    if (current.document && sha256(JSON.stringify(current.document)) === hash) {
      return { status: 200, unchanged: true, version: current.version, updatedAt: current.updatedAt };
    }
    if (current.version > 0) {
      writeAtomic(join(paths.backups, `agenda-v${String(current.version).padStart(8, '0')}.json`), JSON.stringify(current));
      const backups = readdirSync(paths.backups).filter(name => name.startsWith('agenda-v')).sort();
      for (const old of backups.slice(0, Math.max(0, backups.length - backupsKept))) unlinkSync(join(paths.backups, old));
    }
    const at = now().toISOString();
    const next = { version: current.version + 1, updatedAt: at, updatedBy: deviceId, document };
    writeAtomic(paths.agenda, JSON.stringify(next));
    appendFileSync(paths.log, `${JSON.stringify({ version: next.version, previous: current.version, at, deviceId,
      requestId: requestId ?? null, sha256: hash, bytes: Buffer.byteLength(text), tasks: document.tasks.length })}\n`, { mode: 0o600 });
    current = next;
    if (requestId) {
      requests = [...requests, { requestId, version: next.version, at }].slice(-requestsKept);
      writeAtomic(paths.requests, JSON.stringify(requests));
    }
    return { status: 200, version: next.version, updatedAt: at };
  }

  function changes(since = 0) {
    if (!existsSync(paths.log)) return [];
    return readFileSync(paths.log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
      .filter(entry => entry.version > since);
  }

  return { directory, paths, read, write, changes, devices, addDevice, authenticate, touch, startPairing, redeemPairing, revoke };
}

const securityHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match, X-Request-Id',
  'Access-Control-Expose-Headers': 'ETag', 'Access-Control-Max-Age': '600',
};

function send(response, status, value, headers = {}) {
  response.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', ...headers });
  response.end(value === undefined ? undefined : JSON.stringify(value));
}

const etag = version => `"v${version}"`;
function parseVersion(header) {
  const match = /^(?:W\/)?"?v?(\d+)"?$/.exec(String(header ?? '').trim());
  return match ? Number(match[1]) : null;
}

function readBody(request, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    request.resume();
    return Promise.reject({ status: 415, code: 'json-required' });
  }
  return new Promise((accept, reject) => {
    const parts = [];
    let length = 0;
    let failed = false;
    request.on('data', part => {
      if (failed) return;
      length += part.length;
      if (length > limit) { failed = true; parts.length = 0; reject({ status: 413, code: 'too-large' }); }
      else parts.push(part);
    });
    request.on('error', reject);
    request.on('end', () => {
      if (failed) return;
      try { accept(JSON.parse(Buffer.concat(parts, length).toString('utf8'))); }
      catch { reject({ status: 400, code: 'invalid-json' }); }
    });
  });
}

// Accept /v1/... and any mount prefix in front of it (e.g. `tailscale serve --set-path /tasky-sync`).
function route(url) {
  const path = new URL(url, 'http://local').pathname;
  const index = path.indexOf('/v1/');
  return index < 0 ? path : path.slice(index);
}

export function createSyncHandler(store, { log = () => {} } = {}) {
  return async (request, response) => {
    try {
      if (request.method === 'OPTIONS') return send(response, 204);
      const path = route(request.url);
      if (path === '/v1/health' && request.method === 'GET') return send(response, 200, { ok: true, service: 'tasky-sync', api: 1 });
      if (path === '/v1/pair' && request.method === 'POST') {
        const body = await readBody(request, 4096);
        const result = store.redeemPairing(body?.code, body?.name);
        if (result.status !== 200) log(`pairing refused (${result.code})`);
        else log(`paired device ${result.deviceId}`);
        return send(response, result.status, result.status === 200 ? { ok: true, deviceId: result.deviceId, token: result.token }
          : { ok: false, code: result.code, attemptsLeft: result.attemptsLeft });
      }
      const device = store.authenticate(request.headers.authorization);
      if (!device) return send(response, 401, { ok: false, code: 'unauthorized' });
      store.touch(device.id);

      if (path === '/v1/agenda' && request.method === 'GET') {
        const current = store.read();
        if (current.version > 0 && parseVersion(request.headers['if-none-match']) === current.version) {
          return send(response, 304, undefined, { ETag: etag(current.version) });
        }
        return send(response, 200, { ok: true, ...current }, { ETag: etag(current.version) });
      }
      if (path === '/v1/agenda' && request.method === 'PUT') {
        const expectedVersion = parseVersion(request.headers['if-match']);
        if (expectedVersion === null) return send(response, 428, { ok: false, code: 'if-match-required' });
        const requestId = request.headers['x-request-id'];
        if (requestId !== undefined && !/^[A-Za-z0-9_.:-]{8,100}$/.test(requestId)) {
          return send(response, 400, { ok: false, code: 'invalid-request-id' });
        }
        const body = await readBody(request, documentLimit + 1024);
        if (!validAgendaDocument(body?.document)) return send(response, 422, { ok: false, code: 'invalid-document' });
        const result = store.write({ expectedVersion, document: body.document, requestId, deviceId: device.id });
        if (result.status === 409) {
          log(`conflict from ${device.name}: expected v${expectedVersion}, have v${result.current.version}`);
          return send(response, 409, { ok: false, code: 'version-conflict', ...result.current }, { ETag: etag(result.current.version) });
        }
        if (!result.replayed && !result.unchanged) log(`v${result.version} from ${device.name}`);
        return send(response, 200, { ok: true, version: result.version, updatedAt: result.updatedAt,
          replayed: Boolean(result.replayed), unchanged: Boolean(result.unchanged) }, { ETag: etag(result.version) });
      }
      if (path === '/v1/changes' && request.method === 'GET') {
        const since = Number(new URL(request.url, 'http://local').searchParams.get('since') ?? 0);
        return send(response, 200, { ok: true, changes: store.changes(Number.isFinite(since) ? since : 0) });
      }
      return send(response, 404, { ok: false, code: 'not-found' });
    } catch (error) {
      if (error?.status) return send(response, error.status, { ok: false, code: error.code });
      log(`error: ${error?.message ?? error}`);
      return send(response, 500, { ok: false, code: 'server-error' });
    }
  };
}

export function startSyncServer({ directory = defaultDataDirectory(), port = defaultSyncPort, log = () => {}, now } = {}) {
  const store = createSyncStore(directory, { now });
  const server = createServer(createSyncHandler(store, { log }));
  server.requestTimeout = 30_000;
  return new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(port, syncHost, () => accept({
      store, server, url: `http://${syncHost}:${server.address().port}`,
      close: () => new Promise(done => server.close(() => done())),
    }));
  });
}

function printPairing(store, publicUrl) {
  const { code, expiresAt } = store.startPairing();
  console.log('\n  رمز الاقتران (صالح ١٥ دقيقة، مرة واحدة):');
  console.log(`\n      ${code}\n`);
  if (publicUrl) console.log(`  عنوان المزامنة: ${publicUrl}`);
  console.log(`  ينتهي ${expiresAt.toLocaleTimeString()} — افتح Tasky ← المزامنة، والصق العنوان والرمز.\n`);
}

function options(argv) {
  const result = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item.startsWith('--')) {
      const [key, inline] = item.slice(2).split('=');
      result[key] = inline ?? (argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[++index] : true);
    } else result._.push(item);
  }
  return result;
}

async function main() {
  const args = options(process.argv.slice(2));
  const command = args._[0] ?? 'serve';
  const directory = args.data ? resolve(args.data) : defaultDataDirectory();
  const publicUrl = args['public-url'] || process.env.TASKY_SYNC_PUBLIC_URL || '';
  if (command === 'pair') return printPairing(createSyncStore(directory), publicUrl);
  if (command === 'token') {
    const { device, token } = createSyncStore(directory).addDevice(args.name || 'hermes');
    console.log(token);
    console.error(`device ${device.id} (${device.name}) — store this token privately; it is not shown again.`);
    return;
  }
  if (command === 'devices') {
    for (const device of createSyncStore(directory).devices()) console.log(`${device.id}  ${device.name}  paired ${device.createdAt}  seen ${device.lastSeenAt ?? '—'}`);
    return;
  }
  if (command === 'revoke') {
    console.log(`revoked ${createSyncStore(directory).revoke(args._[1])} device(s)`);
    return;
  }
  if (command !== 'serve') throw Error(`Unknown command ${command}. Use serve | pair | token --name X | devices | revoke <id>.`);
  const port = Number(args.port ?? process.env.TASKY_SYNC_PORT ?? defaultSyncPort);
  const stamp = () => new Date().toISOString().slice(11, 19);
  const running = await startSyncServer({ directory, port, log: line => console.log(`[${stamp()}] ${line}`) });
  console.log(`Tasky sync on ${running.url} (loopback only). Data: ${directory}`);
  if (!running.store.devices().length || args.pair) printPairing(running.store, publicUrl);
  const stop = () => running.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
