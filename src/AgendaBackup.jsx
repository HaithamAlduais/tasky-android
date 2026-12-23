import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Sheet } from './components.jsx';
import { agendaBackupCounts, agendaBackupLimit, agendaBackupSnapshot, createAgendaBackup, readAgendaBackup } from './agenda-backup.mjs';
import { id, num } from './state.mjs';
import './agenda-backup.css';

const reviewFields = [['tasks', 'المهام'], ['goals', 'الأهداف'], ['periods', 'الفترات'], ['habits', 'العادات'], ['relationships', 'العلاقات']];
const filenameFor = now => `tasky-agenda-${now.toISOString().slice(0, 10)}.txt`;
const fileDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' });

function exportAgenda(state, bridge) {
  const now = new Date();
  const payload = createAgendaBackup(state, now);
  const filename = filenameFor(now);
  if (bridge) {
    const bytes = new TextEncoder().encode(payload);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    if (!bridge.exportNote?.(filename, 'text/plain', btoa(binary))) throw Error('تعذّر فتح الحفظ على هذا الجهاز.');
    return 'اختر مكان حفظ ملف الأجندة.';
  }
  const url = URL.createObjectURL(new Blob([payload], { type: 'text/plain;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'أُرسل ملف الأجندة للتنزيل.';
}

function BackupComparison({ current, agenda }) {
  const before = agendaBackupCounts(current);
  const after = agendaBackupCounts(agenda);
  return <table className="agenda-backup-comparison">
    <thead><tr><th scope="col">البيانات</th><th scope="col">الحالية</th><th scope="col">من الملف</th></tr></thead>
    <tbody>{reviewFields.map(([field, label]) => <tr key={field}><th scope="row">{label}</th>
      <td>{num(before[field])}</td><td>{num(after[field])}</td></tr>)}</tbody>
  </table>;
}

export function AgendaBackupSheet({ state, close, restore }) {
  const bridge = globalThis.BaytnaAndroid;
  const fileInput = useRef(null);
  const selection = useRef(null);
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState(null);

  const receive = (raw, expected) => {
    setNotice(null);
    setReview(null);
    setConfirmed(false);
    try { setReview({ ...readAgendaBackup(raw), expected }); }
    catch (error) { setNotice({ error: error.message }); }
  };

  useEffect(() => {
    if (!bridge?.chooseAgendaBackup) return;
    const handle = ({ detail }) => {
      const chosen = selection.current;
      if (!chosen || chosen.id !== detail?.id) return;
      selection.current = null;
      setPending(false);
      if (detail.cancelled) return;
      if (!detail.payload) {
        setNotice({ error: 'تعذّرت قراءة الملف. تحقّق من حجمه ونوعه.' });
        return;
      }
      try {
        const bytes = Uint8Array.from(atob(detail.payload), value => value.charCodeAt(0));
        receive(new TextDecoder('utf-8', { fatal: true }).decode(bytes), chosen.expected);
      } catch { setNotice({ error: 'تعذّرت قراءة ترميز الملف.' }); }
    };
    window.addEventListener('tasky-agenda-backup-file', handle);
    return () => window.removeEventListener('tasky-agenda-backup-file', handle);
  }, [bridge]);

  function choose() {
    setNotice(null);
    setReview(null);
    setConfirmed(false);
    selection.current = { id: id(), expected: agendaBackupSnapshot(state) };
    if (!bridge) { fileInput.current?.click(); return; }
    if (!bridge.chooseAgendaBackup?.(selection.current.id)) {
      selection.current = null;
      setNotice({ error: 'تعذّر فتح منتقي الملفات على هذا الجهاز.' });
      return;
    }
    setPending(true);
  }

  async function selectFile(event) {
    const file = event.target.files?.[0];
    const chosen = selection.current;
    selection.current = null;
    event.target.value = '';
    if (!file || !chosen) return;
    if (file.size > agendaBackupLimit) { setNotice({ error: 'حجم نسخة الأجندة يتجاوز ٢ ميغابايت.' }); return; }
    setPending(true);
    try { receive(await file.text(), chosen.expected); }
    catch { setNotice({ error: 'تعذّرت قراءة الملف.' }); }
    finally { setPending(false); }
  }

  function confirmRestore() {
    const error = restore(review.agenda, review.expected);
    if (error) { setNotice({ error }); return; }
    setReview(null);
    setConfirmed(false);
    setNotice({ message: 'استُعيدت الأجندة.' });
  }

  return <Sheet title="النسخ الاحتياطي" close={close}>
    <div className="stack agenda-backup-sheet">
      <p className="muted">يشمل الملف الأجندة وإعداداتها وسجلات العادات والعلاقات.</p>
      <div className="inline-actions">
        <button className="button button-quiet" type="button" onClick={() => {
          try { setNotice({ message: exportAgenda(state, bridge) }); }
          catch (error) { setNotice({ error: error.message }); }
        }}><ActionIcon action="save" />حفظ نسخة</button>
        {restore && (!bridge || bridge.chooseAgendaBackup) && <button className="button button-quiet" type="button" onClick={choose} disabled={pending}>
          <ActionIcon action="folder" />اختر ملفًا للاستعادة
        </button>}
      </div>
      {!bridge && <input ref={fileInput} type="file" accept=".json,.txt,application/json,text/plain" onChange={selectFile} hidden />}
      {pending && <span className="muted" role="status">جارٍ فتح الملف…</span>}
      {review && <section className="stack" aria-label="معاينة الاستعادة">
        <h3>معاينة الاستعادة</h3>
        <time className="muted" dateTime={review.savedAt}>{fileDate.format(Date.parse(review.savedAt))}</time>
        <BackupComparison current={state} agenda={review.agenda} />
        <label className="check-line"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />أوافق على استبدال بيانات الأجندة الحالية</label>
        <div className="inline-actions">
          <button className="button button-primary" type="button" disabled={!confirmed} onClick={confirmRestore}>استعادة الأجندة</button>
          <button className="button button-quiet" type="button" onClick={() => { setReview(null); setConfirmed(false); setNotice(null); }}>إلغاء</button>
        </div>
      </section>}
      {notice && <p className={notice.error ? 'error' : 'muted'} role={notice.error ? 'alert' : 'status'}>{notice.error ?? notice.message}</p>}
    </div>
  </Sheet>;
}
