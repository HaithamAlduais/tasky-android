// The built-in agent inside the app: Tasky's tool layer over the live profile, the model on this device,
// and a memory kept in the profile itself (so it syncs with the phone like any other Tasky data).
import { createTaskyOperations } from '../tasky-operations.mjs';
import { localDay } from '../state.mjs';
import { createAgentSession } from './agent-loop.mjs';
import { createOpenAIModel } from './openai-model.mjs';

const storageKey = 'tasky-local-agent-v1';
const memoryLimit = 60;
const weekdays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function readLocalAgentSettings(storage = globalThis.localStorage) {
  try { return JSON.parse(storage?.getItem(storageKey) ?? 'null') ?? {}; } catch { return {}; }
}

export function saveLocalAgentSettings(value, storage = globalThis.localStorage) {
  storage?.setItem(storageKey, JSON.stringify(value));
  return value;
}

// On unless the owner turned it off: the built-in model is Tasky's assistant.
export const localAgentOn = settings => settings?.enabled !== false;

/**
 * The phone's engine (LiteRT-LM inside the Android app). A request goes out with an id; the answer comes back as a
 * «tasky-agent-reply» window event with the same id, so the WebView never blocks while the model thinks.
 */
export function phoneModel(bridge, target = globalThis) {
  let next = 0;
  return {
    complete({ messages, tools, signal }) {
      const id = `agent-${Date.now()}-${next++}`;
      return new Promise((resolve, reject) => {
        const done = () => { target.removeEventListener('tasky-agent-reply', onReply); signal?.removeEventListener('abort', onAbort); };
        const onReply = event => {
          if (event.detail?.id !== id) return;
          done();
          if (event.detail.ok) resolve(event.detail.result);
          else reject(new Error(event.detail.message || 'تعذّر تشغيل النموذج على الجهاز.'));
        };
        const onAbort = () => { done(); bridge.agentCancel?.(); reject(Object.assign(new Error('أُوقف.'), { name: 'AbortError' })); };
        target.addEventListener('tasky-agent-reply', onReply);
        signal?.addEventListener('abort', onAbort, { once: true });
        bridge.agentRequest(id, JSON.stringify({ messages, tools }));
      });
    },
  };
}

export const phoneEngine = (bridge = globalThis.BaytnaAndroid) => typeof bridge?.agentRequest === 'function';

/** The phone's model file and engine state, or null off Android. */
export function phoneModelStatus(bridge = globalThis.BaytnaAndroid) {
  if (!phoneEngine(bridge)) return null;
  try { return JSON.parse(bridge.localModelStatus()); } catch { return null; }
}

/** The model behind the agent: the phone's engine inside the Android app, else llama-server on this computer. */
export function localModel(settings, bridge = globalThis.BaytnaAndroid) {
  if (phoneEngine(bridge)) return phoneModel(bridge);
  return createOpenAIModel({ url: settings?.url || 'http://127.0.0.1:8681' });
}

/** Whether the model answers at all: one tiny request, with a plain-language reason when it does not. */
export async function testLocalModel(settings, bridge = globalThis.BaytnaAndroid) {
  const phone = phoneModelStatus(bridge);
  if (phone && phone.state !== 'ready') return { ok: false, message: 'نزّل النموذج أولًا (مرة واحدة)، ثم يعمل بلا إنترنت.' };
  try {
    await localModel(settings, bridge).complete({ messages: [{ role: 'user', content: 'قل: جاهز' }], tools: [] });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: phone ? `النموذج على الجهاز لم يرد: ${error.message}` :
      'لم يرد النموذج المدمج على هذا الحاسوب. شغّل llama-server على 127.0.0.1:8681 ثم أعد المحاولة.' };
  }
}

/**
 * read() → the current profile; save(next) → saves it (throws if it cannot); now() → Date.
 * The profile object itself is the revision: any save in between makes a proposal stale, as with Hermes.
 */
export function createAppAgent({ read, save, now, settings }) {
  const ops = createTaskyOperations({
    read: () => ({ profile: read(), revision: read() }),
    commit: (revision, next) => {
      if (revision !== read()) return false;
      try { save(next); return true; } catch { return false; }
    },
    now, approval: 'auto-apply', mode: 'app',
  });
  const memory = {
    list: () => read().agentMemory ?? [],
    add(text) {
      const profile = read();
      const notes = profile.agentMemory ?? [];
      if (notes.some(note => note.text === text)) return { ok: true, replayed: true };
      try {
        save({ ...profile, agentMemory: [...notes, { id: globalThis.crypto.randomUUID(), text, at: now().getTime() }].slice(-memoryLimit) });
        return { ok: true };
      } catch { return { ok: false, code: 'storage', message: 'تعذّر الحفظ على هذا الجهاز.' }; }
    },
  };
  const clock = () => {
    const current = now();
    const profile = read();
    const timeZone = profile.settings?.location?.timeZone ?? 'Asia/Riyadh';
    const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(current);
    const today = localDay(profile.settings, current);
    return { today, time, timeZone, weekday: weekdays[new Date(`${today}T12:00:00Z`).getUTCDay()] };
  };
  return createAgentSession({ model: localModel(settings), ops, memory, clock });
}
