import { useEffect, useState } from 'react';
import { Sheet } from './components.jsx';
import { clockLabel } from './schedule.mjs';
import { taskPriorities } from './task-backlog.mjs';

const operations = { create: 'إضافة مهمة', edit: 'تعديل مهمة', progress: 'تسجيل تقدّم', defer: 'تأجيل مهمة' };
const editLabels = { title: 'الاسم', minutes: 'التقدير بالدقائق', priority: 'الأولوية السابقة', importance: 'الأولوية', due: 'موعد التسليم الملزم' };
const priorityLabels = Object.fromEntries(taskPriorities);

function EditValue({ field, value }) {
  return <bdi>{value == null ? 'غير محدّد' : field === 'priority' ? priorityLabels[value] ?? value : value}</bdi>;
}

function Windows({ projection }) {
  if (!projection) return <span>—</span>;
  return <div className="stack">
    {projection.bookings.map(({ day, start, end, occurrenceDay }, index) =>
      <small key={`${day}:${start}:${occurrenceDay}:${index}`}><bdi dir="ltr">{day} {clockLabel(start)}–{clockLabel(end)}</bdi></small>)}
    {!projection.bookings.length && <small>بلا حجز</small>}
    {projection.unplaced > 0 && <small>يتعذّر وضع {projection.unplaced} د{projection.reason && <> ({projection.reason})</>}</small>}
    {projection.due && <small>التسليم <bdi>{projection.due}</bdi></small>}
  </div>;
}

export function LocalConnectorReview({ bridge, onStatus }) {
  const [open, setOpen] = useState(false);
  const [proposals, setProposals] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = proposals.find(item => item.id === selectedId);

  useEffect(() => {
    let active = true;
    let timer;
    async function check() {
      try {
        const [status, pending] = await Promise.all([bridge.api('status'), bridge.api('pending')]);
        if (!active) return;
        onStatus(status.ok && !status.revoked && status.verifiedAt ? {
          verified: true, local: true, label: 'اتصال الاختبار المحلي', verifiedAt: status.verifiedAt, scopes: status.scopes,
        } : null);
        setProposals(pending.ok ? pending.proposals : []);
      } catch {
        if (active) { onStatus(null); setProposals([]); }
      } finally {
        if (active) timer = setTimeout(check, 1_000);
      }
    }
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [bridge, onStatus]);

  async function decide(decision) {
    setBusy(true);
    setFailure('');
    try {
      const result = await bridge.api('decide', { method: 'POST', body: { id: selected.id, decision } });
      if (!result.ok) setFailure(result.message || 'تعذّر حفظ القرار.');
      else setProposals(items => result.proposal ? items.map(item => item.id === result.proposal.id ? result.proposal : item) : items.filter(item => item.id !== selected.id));
    } catch { setFailure('تعذّر الاتصال بخدمة الاختبار.'); }
    finally { setBusy(false); }
  }

  return <>
    <div className="inline-actions screen-wide" aria-label="اتصال Tasky التجريبي">
      <small>أجندة اختبار محلية</small>
      <button className="button button-quiet" type="button" onClick={() => { setFailure(''); setOpen(true); }}>
        مراجعة اقتراحات المساعد{proposals.some(item => item.status === 'pending') ? ' · جديد' : ''}
      </button>
    </div>
    {open && <Sheet title="مراجعة اقتراحات المساعد" close={() => setOpen(false)}>
      <div className="stack">
        {!proposals.length && <p>لا توجد اقتراحات متاحة الآن.</p>}
        {proposals.map(item => <button className="button" type="button" key={item.id} aria-pressed={selectedId === item.id}
          onClick={() => { setFailure(''); setSelectedId(item.id); }}>
          {operations[item.type]} · <bdi>{item.preview.title}</bdi>
          {item.status === 'approved' && <small> · بانتظار التطبيق</small>}
        </button>)}
        {selected && <section className="stack" aria-label="أثر التغيير">
          <h3>{operations[selected.type]} · <bdi>{selected.preview.title}</bdi></h3>
          <p>{selected.preview.actual} د منجزة · {selected.preview.remaining} د متبقية</p>
          {selected.preview.occurrenceDay && <small>تاريخ التكرار <bdi>{selected.preview.occurrenceDay}</bdi></small>}
          {selected.preview.edits?.map(({ field, before, after }) => <div className="notice stack" key={field}>
            <strong>{editLabels[field]}</strong>
            <small>قبل <EditValue field={field} value={before} /></small>
            <small>بعد <EditValue field={field} value={after} /></small>
          </div>)}
          {selected.preview.changes.map(change => <div className="notice stack" key={`${change.taskId}:${change.occurrenceDay ?? ''}`}>
            <strong dir="auto">{change.title}</strong>
            <div className="stack"><span>قبل</span><Windows projection={change.before} /></div>
            <div className="stack"><span>بعد</span><Windows projection={change.after} /></div>
          </div>)}
          {selected.status === 'approved' && <p role="status">تم اعتماد الاقتراح. ينتظر التطبيق من المساعد.</p>}
          <div className="inline-actions">
            <button className="button button-primary" type="button" disabled={busy || selected.status === 'approved'} onClick={() => decide('approve')}>اعتماد الاقتراح</button>
            <button className="button button-quiet" type="button" disabled={busy} onClick={() => decide('reject')}>رفض الاقتراح</button>
          </div>
        </section>}
        {failure && <p role="alert">{failure}</p>}
      </div>
    </Sheet>}
  </>;
}
