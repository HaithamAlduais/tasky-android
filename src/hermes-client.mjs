// Tasky's chat talks to the owner's Hermes Agent through Hermes's OpenAI-compatible API server
// (reached over the tailnet). One stable session per device keeps the transcript, and one stable
// session key keeps Hermes's long-term memory, so Hermes learns from every conversation here.

const storageKey = 'tasky-hermes-v1';
export const hermesModelName = 'hermes-agent';

const randomId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/** Returns the canonical HTTPS origin of a Hermes URL, or null. Plain http is allowed only for this machine. */
export function normalizeHermesUrl(text) {
  try {
    const url = new URL(String(text ?? '').trim());
    if (url.username || url.password || url.search || url.hash) return null;
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    const path = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

export function readHermesSettings(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(storageKey) ?? 'null');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function writeHermesSettings(value, storage = globalThis.localStorage) {
  storage?.setItem(storageKey, JSON.stringify(value));
  return value;
}

/** Saves the URL and key; keeps (or creates) this device's stable session id and memory key. */
export function saveHermesSettings({ url, apiKey }, storage = globalThis.localStorage) {
  const endpoint = normalizeHermesUrl(url);
  if (!endpoint) throw new Error('العنوان يجب أن يبدأ بـ https:// (عنوان Hermes على شبكة Tailscale).');
  const key = String(apiKey ?? '').trim();
  if (key.length < 8 || /\s/.test(key)) throw new Error('مفتاح Hermes غير صالح.');
  const current = readHermesSettings(storage);
  const device = current.device ?? randomId();
  return writeHermesSettings({ url: endpoint, apiKey: key, device,
    sessionId: current.sessionId ?? `tasky-${device}`, sessionKey: current.sessionKey ?? `tasky:owner:${device}` }, storage);
}

export function forgetHermes(storage = globalThis.localStorage) {
  storage?.removeItem(storageKey);
}

/** Starts a new transcript but keeps the memory key, so Hermes still remembers what it learned. */
export function startNewHermesConversation(storage = globalThis.localStorage) {
  const current = readHermesSettings(storage);
  if (!current.url) return current;
  return writeHermesSettings({ ...current, sessionId: `tasky-${current.device}-${randomId().slice(0, 8)}` }, storage);
}

export const hermesConfigured = settings => Boolean(settings?.url && settings?.apiKey);

/** The context Hermes receives with every message from inside Tasky. */
export function hermesPreamble({ today, timeZone, now = new Date() } = {}) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || undefined, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return [
    'أنت مساعد المالك داخل تطبيق Tasky (مدير أعماله: تحفظ الجداول وتتابع وتتعلّم أسلوبه).',
    `اليوم ${today ?? ''}، الساعة ${time}، المنطقة الزمنية ${timeZone ?? 'Asia/Riyadh'}.`,
    'لأي معلومة عن الأجندة أو أي تغيير فيها استخدم أدوات tasky_* فقط (اقرأ قبل أن تجيب، ومعاينة ثم تطبيق بعد موافقته).',
    'لا تخترع مهامًا أو مواعيد؛ إذا لم تتوفر الأداة قل ذلك. أجب بالعربية باختصار.',
  ].join('\n');
}

/** Maps a failure to one of the chat's states with a plain Arabic message. */
export function hermesProblem(error) {
  const text = String(error?.message ?? error ?? '');
  const status = error?.status;
  if (error?.name === 'AbortError') return { state: 'stopped', message: 'أُوقف الرد.' };
  if (status === 401 || status === 403) return { state: 'unauthorized', message: 'مفتاح Hermes غير مقبول. حدّثه من إعدادات Hermes.' };
  if (/admission_conflict/.test(text)) return { state: 'conflict', message: 'أُرسلت هذه الرسالة من قبل بصيغة مختلفة. أعد كتابتها.' };
  if (/subscription|oauth|sign[- ]?in|api[_ ]?key|provider|model.*(unavailable|not found)|insufficient|quota|credit|401|402|429/i.test(text)) {
    return { state: 'model', message: `Hermes يعمل لكن نموذجه غير متاح الآن (مزوّد النموذج رفض الطلب). أضف مفتاح مزوّد في Hermes ثم أعد المحاولة.\n${text.slice(0, 200)}` };
  }
  if (error instanceof TypeError || /fetch failed|network|Failed to fetch|ECONNREFUSED|timed? ?out/i.test(text) || status === 502 || status === 503 || status === 504) {
    return { state: 'offline', message: 'تعذّر الوصول إلى Hermes. تأكد أن الحاسوب يعمل وأن Tailscale متصل.' };
  }
  return { state: 'error', message: `خطأ من Hermes: ${text.slice(0, 200) || 'غير معروف'}` };
}

function hermesError(message, status) {
  const error = new Error(message);
  if (status) error.status = status;
  return error;
}

function headers(settings, extra = {}) {
  // No X-Hermes-Session-Key: Hermes v1.0.0's CORS allow-list omits it, so the WebView's preflight would
  // fail and every chat would look like "can't reach Hermes". Hermes's own memory works without it.
  return { authorization: `Bearer ${settings.apiKey}`, 'x-hermes-session-id': settings.sessionId, ...extra };
}

/** Checks the URL and key without spending a model turn. */
export async function testHermes(settings, { fetchImpl = globalThis.fetch, signal } = {}) {
  registerHermesOrigin(settings.url);
  try {
    const response = await fetchImpl(`${settings.url}/v1/capabilities`, { headers: { authorization: `Bearer ${settings.apiKey}` }, signal });
    if (!response.ok) throw hermesError(`HTTP ${response.status}`, response.status);
    const body = await response.json();
    if (!body?.features?.chat_completions) throw hermesError('هذا الخادم لا يعلن دعم المحادثة.');
    return { ok: true, model: body.model ?? hermesModelName };
  } catch (error) {
    return { ok: false, ...hermesProblem(error) };
  }
}

/** Parses an SSE body into events: { event, data } with comment/keepalive lines skipped. */
export async function* sseEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';
  let data = [];
  const flush = function* () {
    if (data.length) yield { event, data: data.join('\n') };
    event = 'message';
    data = [];
  };
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (!line) { yield* flush(); continue; }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const content = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') event = content;
      else if (field === 'data') data.push(content);
    }
    if (done) { if (buffer.trim()) { const rest = buffer; buffer = ''; if (rest.startsWith('data:')) data.push(rest.slice(5).trim()); } yield* flush(); return; }
  }
}

/**
 * Sends one message to Hermes and streams the reply. History lives on Hermes (X-Hermes-Session-Id),
 * so only the context preamble and the new message are sent. Returns the full reply text.
 */
export async function sendToHermes(settings, message, { context = {}, requestId = randomId(), onDelta, onTool,
  fetchImpl = globalThis.fetch, signal } = {}) {
  // Android lets the WebView reach only the registered origin; re-register every time so a saved
  // connection from an older build (or a cleared native preference) never blocks the POST.
  registerHermesOrigin(settings.url);
  const response = await fetchImpl(`${settings.url}/v1/chat/completions`, {
    method: 'POST', signal,
    headers: headers(settings, { 'content-type': 'application/json', accept: 'text/event-stream', 'idempotency-key': `tasky-${requestId}` }),
    body: JSON.stringify({ model: hermesModelName, stream: true,
      messages: [{ role: 'system', content: hermesPreamble(context) }, { role: 'user', content: message }] }),
  });
  if (!response.ok) {
    let detail = '';
    try { const body = await response.json(); detail = body?.error?.message ?? body?.error?.code ?? body?.message ?? ''; } catch { /* keep status */ }
    throw hermesError(detail || `HTTP ${response.status}`, response.status);
  }
  if (!response.body) throw hermesError('Hermes لم يرسل ردًا.');
  let text = '';
  for await (const { event, data } of sseEvents(response.body)) {
    if (data === '[DONE]') break;
    let payload;
    try { payload = JSON.parse(data); } catch { continue; }
    if (event === 'hermes.tool.progress') { onTool?.(payload); continue; }
    if (payload?.error) throw hermesError(payload.error.message ?? payload.error.code ?? 'خطأ غير معروف');
    const choice = payload?.choices?.[0];
    const delta = choice?.delta?.content;
    if (delta) { text += delta; onDelta?.(delta, text); }
    if (choice?.finish_reason === 'error') throw hermesError(payload?.error?.message ?? payload?.hermes?.error_code ?? (text || 'خطأ من Hermes'));
    if (choice?.finish_reason === 'cancelled') throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
  }
  return text;
}

// Android only lets the WebView reach origins registered with the native bridge (MainActivity.setHermesOrigin).
export function registerHermesOrigin(url, bridge = globalThis.BaytnaAndroid) {
  if (typeof bridge?.setHermesOrigin !== 'function') return true;
  try { return bridge.setHermesOrigin(url ? new URL(url).origin : '') === true; } catch { return false; }
}
