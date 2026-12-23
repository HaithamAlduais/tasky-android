import { useState } from 'react';
import { conflictPathLabel, forgetSyncPairing, pairDevice, readSyncPairing } from './agenda-sync.mjs';

const stateLabel = { idle: 'متزامن', syncing: 'جارٍ المزامنة…', offline: 'غير متصل — التغييرات محفوظة وستُرسل لاحقًا', error: 'خطأ', unpaired: 'غير مقترن' };
const timeLabel = value => value ? new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(new Date(value)) : '—';

function conflictText(conflict) {
  if (conflict.kind === 'kept-both') return `«${conflict.title}» تغيّر على الجهازين؛ أُبقيت النسختان (النسخة الثانية تبدأ بـ «تعارض:»).`;
  if (conflict.kind === 'kept-after-delete') return `«${conflict.title}» حُذف على ${conflict.side === 'local' ? 'الجهاز الآخر' : 'هذا الجهاز'} لكنه تغيّر على الآخر؛ أُبقي.`;
  return `«${conflictPathLabel(conflict.path)}» تغيّر على الجهازين؛ اعتُمدت قيمة الحاسوب.`;
}

/** Banner for the main screen: renders nothing unless there is a «تعارض» to review. */
export function AgendaSyncNotice({ sync, open }) {
  if (!sync?.conflicts?.length) return null;
  return <button type="button" className="agenda-sync-notice" onClick={open} dir="rtl">
    تعارض في المزامنة ({sync.conflicts.length}) — راجعه
  </button>;
}

/** Pairing + status. `sync` is the value returned by useAgendaSync(state, update). */
export function AgendaSyncSettings({ sync }) {
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pairing = readSyncPairing();

  async function pair(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await pairDevice(url, code, { name: 'هاتف Tasky' });
      setCode('');
      sync.reload();
      await sync.sync();
      setMessage('تم الاقتران.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  function unpair() {
    forgetSyncPairing();
    sync.reload();
    setMessage('أُلغي الاقتران على هذا الجهاز. بياناتك المحلية باقية.');
  }

  return <section className="agenda-sync" dir="rtl">
    <h3>المزامنة مع الحاسوب</h3>
    {pairing ? <>
      <p>الحالة: {stateLabel[sync.state] ?? sync.state} · الإصدار {sync.version ?? '—'} · آخر مزامنة {timeLabel(sync.lastSyncAt)}</p>
      {sync.message && <p role="status">{sync.message}</p>}
      <p className="agenda-sync-endpoint">{pairing.endpoint}</p>
      <div className="agenda-sync-actions">
        <button type="button" onClick={() => sync.sync()} disabled={sync.state === 'syncing'}>زامن الآن</button>
        <button type="button" onClick={unpair}>إلغاء الاقتران</button>
      </div>
      {sync.conflicts?.length > 0 && <div className="agenda-sync-conflicts">
        <h4>تعارض</h4>
        <ul>{sync.conflicts.map((conflict, index) => <li key={`${index}-${conflict.at}`}>
          <span>{conflictText(conflict)}</span>
          {conflict.kind === 'value' && <button type="button" onClick={() => sync.useMine(index)}>اعتمد نسخة هذا الجهاز</button>}
          <button type="button" onClick={() => sync.dismissConflict(index)}>تم</button>
        </li>)}</ul>
      </div>}
    </> : <form onSubmit={pair}>
      <p>على الحاسوب شغّل خادم المزامنة، ثم الصق العنوان والرمز الظاهر.</p>
      <label>عنوان المزامنة
        <input type="url" dir="ltr" inputMode="url" placeholder="https://….ts.net:8444" value={url} onChange={event => setUrl(event.target.value)} required />
      </label>
      <label>رمز الاقتران
        <input dir="ltr" autoComplete="one-time-code" placeholder="XXXXX-XXXXX" value={code} onChange={event => setCode(event.target.value)} required />
      </label>
      <button type="submit" disabled={busy}>{busy ? 'جارٍ الاقتران…' : 'اقترن'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
