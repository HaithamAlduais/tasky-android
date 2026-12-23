import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareProfile } from '../src/profile.mjs';
import { createTaskyOperations } from './tasky-local-actions.mjs';
import { makeTaskyLocalFixture, taskyTestTime } from './tasky-local-fixture.mjs';
import { parseTaskyCall } from './tasky-mcp-tools.mjs';
import { createBackupFileStore } from './tasky-profile-store.mjs';
import { createSyncAgendaStore, syncToken } from './tasky-sync-store.mjs';

export const taskyLocalOwner = 'tasky-test';
const host = '127.0.0.1';
const apiPrefix = '/_tasky/';
const mediaTypes = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const newSecret = () => randomBytes(32).toString('base64url');

function safeEqual(actual, expected) {
  if (typeof actual !== 'string') return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function testCredentials(supplied) {
  const { ownerPassword = newSecret(), readToken = newSecret(), writeToken = newSecret() } = supplied ?? {};
  const values = [ownerPassword, readToken, writeToken];
  if (new Set(values).size !== values.length || values.some(value => typeof value !== 'string' || !/^[A-Za-z0-9_-]{24,128}$/.test(value))) {
    throw Error('Use three distinct local test credentials with 24–128 URL-safe characters each.');
  }
  return { ownerPassword, readToken, writeToken };
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function fail(response, status, code, error) {
  return json(response, status, { ok: false, code, error });
}

function readJson(request, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    request.resume();
    return Promise.reject({ status: 415, code: 'invalid-content-type', message: 'أرسل الطلب بتنسيق JSON.' });
  }
  return new Promise((accept, reject) => {
    const parts = [];
    const tooLarge = { status: 413, code: 'request-too-large', message: 'حجم الطلب أكبر من الحد المسموح.' };
    let length = 0;
    let rejected = false;
    if (Number(request.headers['content-length']) > limit) {
      reject(tooLarge);
      request.resume();
      return;
    }
    request.on('data', part => {
      if (rejected) return;
      length += part.length;
      if (length > limit) {
        rejected = true;
        parts.length = 0;
        reject(tooLarge);
      } else parts.push(part);
    });
    request.on('error', reject);
    request.on('end', () => {
      if (rejected) return;
      try { accept(JSON.parse(Buffer.concat(parts, length).toString('utf8'))); }
      catch { reject({ status: 400, code: 'invalid-json', message: 'تعذّرت قراءة الطلب.' }); }
    });
  });
}

function createStore(now) {
  const folder = mkdtempSync(join(tmpdir(), 'tasky-local-fixture-'));
  const statePath = join(folder, 'state.json');
  const stagingPath = join(folder, 'state.next');
  let version = 1;
  let profile = makeTaskyLocalFixture(now());
  const revision = () => `r${version}`;

  function persist(next, nextRevision) {
    try {
      writeFileSync(stagingPath, JSON.stringify({ profile: next, revision: nextRevision }), { mode: 0o600, flush: true });
      renameSync(stagingPath, statePath);
    } finally {
      if (existsSync(stagingPath)) unlinkSync(stagingPath);
    }
  }

  const read = () => ({ profile: structuredClone(profile), revision: revision() });
  function commit(expectedRevision, next) {
    if (expectedRevision !== revision()) return null;
    if (JSON.stringify(next) === JSON.stringify(profile)) return read();
    persist(next, `r${version + 1}`);
    profile = structuredClone(next);
    version += 1;
    return read();
  }

  persist(profile, revision());
  return { read, commit, close() { unlinkSync(statePath); rmdirSync(folder); } };
}

function validateProfile(profile) {
  return isObject(profile) && profile.version === 1 && isObject(profile.settings) &&
    isObject(profile.routines) && Array.isArray(profile.tasks) && Array.isArray(profile.goals) &&
    Array.isArray(profile.categories) && Array.isArray(profile.modules);
}

function browserSnapshot({ profile, revision }, now) {
  const { taskyMcpReceipts: _, ...visibleProfile } = profile;
  return { ok: true, profile: visibleProfile, revision, now: now().toISOString() };
}

function isInside(root, file) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('../') && !path.startsWith('..\\') && !isAbsolute(path);
}

function sendAsset(response, root, requested) {
  if (requested === '/sw.js') return fail(response, 404, 'not-found', 'الخادم التجريبي يتطلب اتصالًا محليًا.');
  const filename = decodeURIComponent(requested);
  if (filename.includes('\\')) return fail(response, 404, 'not-found', 'الملف غير متاح.');
  const path = resolve(root, `.${filename}`);
  if (!isInside(root, path) || !existsSync(path) || !isInside(root, realpathSync(path))) {
    return fail(response, 404, 'not-found', 'الملف غير متاح.');
  }
  const type = mediaTypes[extname(path)];
  if (!type) return fail(response, 404, 'not-found', 'الملف غير متاح.');
  response.writeHead(200, { 'Content-Type': type });
  response.end(readFileSync(path));
}

function requireLocalRequest(request, origin) {
  return request.headers.host === new URL(origin).host && request.socket.remoteAddress === host;
}

export async function startTaskyLocalHost({ port = 0, now: requestedClock = taskyTestTime, credentials: supplied,
  assetsDirectory = fileURLToPath(new URL('../dist/', import.meta.url)), profilePath, storeUrl, storeToken, approval = 'every-write' } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Choose a valid local port.');
  const indexFile = join(assetsDirectory, 'index.html');
  if (!existsSync(indexFile)) throw Error('Build Tasky with npm run build before starting the isolated local host.');
  const root = realpathSync(assetsDirectory);
  const credentials = testCredentials(supplied);
  const basic = `Basic ${Buffer.from(`${taskyLocalOwner}:${credentials.ownerPassword}`).toString('base64')}`;
  const now = typeof requestedClock === 'function' ? () => new Date(requestedClock()) : () => new Date(requestedClock);
  if (!Number.isFinite(now().getTime())) throw Error('Choose a valid reference date for the local fixture.');
  const index = readFileSync(indexFile, 'utf8').replace('<head>', '<head><script src="/_tasky/bootstrap.js"></script>');
  const bootstrap = readFileSync(new URL('./tasky-local-profile.js', import.meta.url));
  if (profilePath && storeUrl) throw Error('Use either a backup file or a sync service, not both.');
  const store = storeUrl ? createSyncAgendaStore(storeUrl, { token: storeToken ?? syncToken(), now }) :
    profilePath ? createBackupFileStore(profilePath, { now }) : createStore(now);
  const operations = createTaskyOperations({ read: store.read, commit: store.commit, now, approval,
    mode: storeUrl ? 'sync-service' : profilePath ? 'backup-file' : 'local-synthetic' });
  // The sync store refreshes before an operation and pushes its write after it; the other stores work in place.
  const execute = (operation, requestId) => store.run ? store.run(operation, requestId) : operation();
  let origin;
  let revoked = false;
  let verifiedAt = null;
  const verifiedGrants = new Set();

  async function handle(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');

    if (!requireLocalRequest(request, origin) || !request.url?.startsWith('/') || request.url.startsWith('//')) {
      return fail(response, 403, 'local-only', 'الخادم متاح محليًا فقط.');
    }
    const target = new URL(request.url, origin);
    if (target.origin !== origin) return fail(response, 403, 'scope-denied', 'هذا المصدر غير مصرح به.');
    const { pathname } = target;
    const method = request.method;

    if (pathname === apiPrefix + 'mcp-call') {
      if (method !== 'POST') return fail(response, 405, 'invalid-method', 'طريقة الطلب غير متاحة.');
      if (request.headers.origin && request.headers.origin !== origin) {
        return fail(response, 403, 'scope-denied', 'هذا المصدر غير مصرح به.');
      }
      const auth = request.headers.authorization;
      const scope = safeEqual(auth, `Bearer ${credentials.readToken}`) ? 'read' :
        safeEqual(auth, `Bearer ${credentials.writeToken}`) ? 'write' : null;
      if (!scope) return fail(response, 401, 'unauthorized', 'اعتماد المساعد غير صالح.');
      if (revoked) return fail(response, 403, 'revoked', 'أُلغيت صلاحيات المساعد.');
      const body = await readJson(request, 16 * 1024);
      if (!isObject(body) || typeof body.tool !== 'string' || body.tool.length > 80 ||
          body.input !== undefined && !isObject(body.input)) {
        return fail(response, 400, 'invalid-request', 'طلب المساعد غير صالح.');
      }
      if (revoked) return fail(response, 403, 'revoked', 'أُلغيت صلاحيات المساعد.');
      const call = parseTaskyCall(body.tool, body.input ?? {});
      if (!call.ok) return json(response, 400, call);
      const result = await execute(() => operations.call(call.tool, call.input, scope),
        call.tool === 'tasky_apply_change' ? call.input.requestId : undefined);
      if (result?.ok && !revoked) {
        for (const grant of ['tasks:read', 'agenda:read', 'goals:read', 'habits:read', 'relationships:read', 'money:read', 'skills:read']) {
          verifiedGrants.add(grant);
        }
        if (scope === 'write') verifiedGrants.add('tasks:write');
        verifiedAt = new Date().toISOString();
      }
      return json(response, 200, result);
    }

    if (!safeEqual(request.headers.authorization, basic)) {
      response.setHeader('WWW-Authenticate', 'Basic realm="Tasky local test profile", charset="UTF-8"');
      return fail(response, 401, 'unauthorized', 'افتح حساب الاختبار المحلي أولًا.');
    }
    if (['POST', 'PUT'].includes(method) && request.headers.origin !== origin) {
      return fail(response, 403, 'scope-denied', 'هذا المصدر غير مصرح به.');
    }

    if (pathname === apiPrefix + 'profile') {
      if (method === 'GET') {
        const loaded = await execute(() => ({ ok: true }));
        return loaded.ok ? json(response, 200, browserSnapshot(store.read(), now)) : json(response, 503, loaded);
      }
      if (method !== 'PUT') return fail(response, 405, 'invalid-method', 'طريقة الطلب غير متاحة.');
      const body = await readJson(request, 1024 * 1024);
      if (!isObject(body) || typeof body.revision !== 'string' || !validateProfile(body.profile)) {
        return fail(response, 400, 'invalid-profile', 'ملف الاختبار غير صالح.');
      }
      const written = await execute(() => {
        const { profile: current, revision } = store.read();
        if (body.revision !== revision) return { ok: false, code: 'stale-profile' };
        const { taskyMcpReceipts: _, ...candidate } = body.profile;
        if (current.taskyMcpReceipts !== undefined) candidate.taskyMcpReceipts = current.taskyMcpReceipts;
        return store.commit(body.revision, prepareProfile(candidate, now())) ? { ok: true } : { ok: false, code: 'stale-profile' };
      });
      if (!written.ok) return fail(response, 409, 'stale-profile', 'تغيّرت الأجندة. حدّث الصفحة وراجع التغيير.');
      return json(response, 200, browserSnapshot(store.read(), now));
    }

    if (pathname === apiPrefix + 'pending' && method === 'GET') {
      const pending = await execute(() => operations.listPending());
      return json(response, 200, Array.isArray(pending) ? { ok: true, proposals: pending } : pending);
    }
    if (pathname === apiPrefix + 'decide' && method === 'POST') {
      const body = await readJson(request, 8 * 1024);
      if (!isObject(body) || typeof body.id !== 'string' || body.id.length > 128 || !['approve', 'reject'].includes(body.decision)) {
        return fail(response, 400, 'invalid-decision', 'القرار غير صالح.');
      }
      if (revoked) return fail(response, 403, 'revoked', 'أُلغيت صلاحيات المساعد.');
      return json(response, 200, await execute(() => operations.decide(body.id, body.decision)));
    }
    if (pathname === apiPrefix + 'status' && method === 'GET') {
      return json(response, 200, { ok: true, revoked, verifiedAt, scopes: [...verifiedGrants] });
    }
    if (pathname === apiPrefix + 'revoke' && method === 'POST') {
      await readJson(request, 8 * 1024);
      revoked = true;
      verifiedAt = null;
      verifiedGrants.clear();
      return json(response, 200, { ok: true, revoked });
    }
    if (pathname === apiPrefix + 'bootstrap.js' && method === 'GET') {
      response.writeHead(200, { 'Content-Type': mediaTypes['.js'] });
      return response.end(bootstrap);
    }
    if (pathname.startsWith(apiPrefix)) return fail(response, 404, 'not-found', 'طلب غير متاح.');
    if (method !== 'GET') return fail(response, 405, 'invalid-method', 'طريقة الطلب غير متاحة.');
    if (pathname === '/' || pathname === '/index.html') {
      response.writeHead(200, { 'Content-Type': mediaTypes['.html'] });
      return response.end(index);
    }
    return sendAsset(response, root, pathname);
  }

  const server = createServer({ requestTimeout: 8000, headersTimeout: 5000 }, (request, response) => {
    void handle(request, response).catch(error => {
      if (response.headersSent) return response.destroy();
      if (error?.status && error?.code) return fail(response, error.status, error.code, error.message);
      return fail(response, 500, 'unavailable', 'تعذّر إكمال الطلب على خادم الاختبار.');
    });
  });
  try {
    await new Promise((ready, error) => {
      server.once('error', error);
      server.listen(port, host, () => {
        origin = `http://${host}:${server.address().port}`;
        server.off('error', error);
        ready();
      });
    });
  } catch (error) {
    store.close();
    throw error;
  }
  let stopping;
  const close = () => stopping ??= new Promise((done, reject) => {
    server.close(error => {
      if (error) return reject(error);
      try { store.close(); done(); }
      catch (problem) { reject(problem); }
    });
  });
  return { origin, credentials, close };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { TASKY_TEST_OWNER_PASSWORD: ownerPassword, TASKY_TEST_READ_TOKEN: readToken, TASKY_TEST_WRITE_TOKEN: writeToken } = process.env;
    if (!ownerPassword || !readToken || !writeToken) throw Error('Set TASKY_TEST_OWNER_PASSWORD, TASKY_TEST_READ_TOKEN and TASKY_TEST_WRITE_TOKEN before starting.');
    const option = name => {
      const index = process.argv.indexOf(name);
      return index > 0 ? process.argv[index + 1] : undefined;
    };
    const profilePath = option('--profile');
    const storeUrl = option('--store');
    const app = await startTaskyLocalHost({
      port: Number(process.env.TASKY_TEST_PORT ?? 0),
      // A real backup runs on the real clock; the synthetic fixture keeps its fixed date unless TASKY_TEST_NOW is set.
      now: process.env.TASKY_TEST_NOW ?? (profilePath || storeUrl ? () => Date.now() : taskyTestTime),
      credentials: { ownerPassword, readToken, writeToken },
      profilePath, storeUrl, storeToken: storeUrl ? syncToken({ file: option('--store-token-file') }) : undefined,
      approval: option('--approval') ?? 'every-write',
    });
    process.stdout.write(`Tasky local ${storeUrl ? 'sync service' : profilePath ? 'backup file' : 'test profile'}: ${app.origin}\nBrowser user: ${taskyLocalOwner}\n`);
    process.once('SIGINT', () => void app.close());
    process.once('SIGTERM', () => void app.close());
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
