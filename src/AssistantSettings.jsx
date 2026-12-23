import { useEffect, useState } from 'react';
import { Sheet } from './components.jsx';
import { localAgentOn, phoneModelStatus, readLocalAgentSettings, saveLocalAgentSettings, testLocalModel } from './local-agent/app-agent.mjs';

const gigabytes = bytes => new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 2 }).format(bytes / 1e9);
const downloadProblems = { metered: 'أنت على بيانات الجوال. اتصل بـ Wi‑Fi، أو اختر التنزيل على بيانات الجوال.',
  space: 'لا توجد مساحة كافية على الجهاز (يلزم نحو ٣٫٨ جيجابايت).', checksum: 'الملف المنزّل تالف فحُذف. أعد التنزيل.',
  cancelled: 'أُلغي التنزيل. يكمل من حيث توقف عند الضغط مجددًا.' };

/** On the phone: the one-time model download (3.66 GB), with progress, resume and delete. */
function PhoneModelFile({ status, refresh }) {
  const bridge = globalThis.BaytnaAndroid;
  const percent = status.total ? Math.floor((status.received / status.total) * 100) : 0;
  const problem = status.problem && (downloadProblems[status.problem] ?? `تعذّر التنزيل (${status.problem}). اضغط للمتابعة من حيث توقف.`);
  if (status.state === 'ready') return <p className="hermes-settings-ok">النموذج على الجهاز ({gigabytes(status.total)} جيجابايت){status.backend ? ` · يعمل على ${status.backend === 'gpu' ? 'معالج الرسوميات' : 'المعالج'}` : ''}.
    {' '}<button type="button" className="button button-quiet" onClick={() => { bridge.deleteLocalModel(); refresh(); }}>حذف النموذج</button></p>;
  if (status.state === 'downloading' || status.state === 'checking') return <div className="stack">
    <progress max={100} value={percent} aria-label="تنزيل النموذج" />
    <p role="status">{status.state === 'checking' ? 'يتحقق من سلامة الملف…' : `${percent}٪ · ${gigabytes(status.received)} من ${gigabytes(status.total)} جيجابايت`}</p>
    {status.state === 'downloading' && <button type="button" className="button button-quiet" onClick={() => bridge.cancelLocalModelDownload()}>إيقاف التنزيل</button>}
  </div>;
  return <div className="stack">
    <p className="hermes-settings-note">يلزم تنزيل النموذج مرة واحدة: {gigabytes(status.total)} جيجابايت من Hugging Face (Gemma 4 E4B، ترخيص Apache 2.0). بعده يعمل بلا إنترنت.{status.received > 0 && ` نُزّل ${gigabytes(status.received)} جيجابايت؛ يكمل من حيث توقف.`}</p>
    {problem && <p className="error" role="status">{problem}</p>}
    <button type="button" className="button button-primary" onClick={() => { bridge.downloadLocalModel(false); refresh(); }}>تنزيل النموذج على Wi‑Fi</button>
    {status.metered && <button type="button" className="button button-quiet" onClick={() => { bridge.downloadLocalModel(true); refresh(); }}>نزّله على بيانات الجوال</button>}
  </div>;
}

/** The built-in model: on/off, and a check that it answers. Kept on this device only. */
function LocalAgentSection({ changed }) {
  const [settings, setSettings] = useState(() => readLocalAgentSettings());
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const on = localAgentOn(settings);
  const [phone, setPhone] = useState(() => phoneModelStatus());
  useEffect(() => {
    if (!phone) return undefined;
    const update = event => setPhone(event.detail);
    globalThis.addEventListener('tasky-model-status', update);
    return () => globalThis.removeEventListener('tasky-model-status', update);
  }, [Boolean(phone)]);
  const refresh = () => setPhone(phoneModelStatus());
  async function toggle() {
    const next = saveLocalAgentSettings({ ...settings, enabled: !on });
    setSettings(next);
    setStatus(null);
    changed?.();
    if (!next.enabled) return;
    setBusy(true);
    const result = await testLocalModel(next);
    setStatus(result.ok ? { ok: true, text: 'النموذج المدمج يعمل. المحادثة القادمة تذهب إليه دون إنترنت.' } : { ok: false, text: result.message });
    setBusy(false);
  }
  return <section className="stack local-agent-section">
        <p className="hermes-settings-note">مساعد يعمل على هذا الجهاز بلا إنترنت (Gemma 4)، بأدوات Tasky نفسها وموافقتك قبل أي تغيير، ويتذكّر ما يتعلّمه عنك داخل بياناتك.</p>
    {phone && <PhoneModelFile status={phone} refresh={refresh} />}
    <button type="button" className={`button ${on ? 'button-quiet' : 'button-primary'}`} aria-pressed={on} disabled={busy || (phone && phone.state !== 'ready' && !on)} onClick={toggle}>
      {busy ? 'جارٍ الاختبار…' : on ? 'إيقاف النموذج المدمج' : 'تشغيل النموذج المدمج'}</button>
    {status && <p className={status.ok ? 'hermes-settings-ok' : 'error'} role="status" dir="auto">{status.text}</p>}
  </section>;
}

/** The assistant's settings: the built-in model on this device (download on the phone, on/off, delete). */
export function AssistantSettings({ close, changed }) {
  return <Sheet title="المساعد" close={close}>
    <div className="stack"><LocalAgentSection changed={changed} /></div>
  </Sheet>;
}
