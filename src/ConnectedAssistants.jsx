import { useState } from 'react';
import { Plug, ShieldCheck } from 'lucide-react';
import { Sheet } from './components.jsx';
import './connected-assistants.css';

const grants = [
  ['tasks:read', 'قراءة المهام'],
  ['agenda:read', 'قراءة التقويم'],
  ['skills:read', 'قراءة مهارات Tasky'],
  ['tasks:write', 'تغييرات المهام المعتمدة'],
];

const verifiedDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh',
});

export function ConnectedAssistantsDetails({ connection, revoke }) {
  const [revoking, setRevoking] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [message, setMessage] = useState('');
  const verified = connection?.verified === true;
  const scopes = Array.isArray(connection?.scopes) ? connection.scopes : [];
  const label = typeof connection?.label === 'string' && connection.label.trim() || 'عميل MCP';
  const verification = typeof connection?.verifiedAt === 'string' ? Date.parse(connection.verifiedAt) : NaN;
  const canRevoke = verified && typeof revoke === 'function';

  async function revokeAccess() {
    setRevoking(true);
    setMessage('');
    try {
      const result = await revoke();
      if (result === false || result?.ok === false) throw new Error('revocation-failed');
      setConfirmation(false);
      setMessage('أُرسل طلب إلغاء الوصول. تُعرض النتيجة عند تحديث حالة الاتصال.');
    } catch {
      setMessage('تعذّر إلغاء الوصول. حاول مرة أخرى.');
    } finally {
      setRevoking(false);
    }
  }

  return <div className="connected-assistants">
    <div className="connected-assistants-state">
      <span className="connected-assistants-icon">{verified ? <ShieldCheck size={22} aria-hidden="true" /> : <Plug size={22} aria-hidden="true" />}</span>
      <div>
        <strong>{verified ? 'اتصال متحقق منه' : 'لا يوجد اتصال متحقق منه'}</strong>
        <p>{verified && connection.local ? 'الاتصال متاح في بيئة الاختبار المحلية.' : verified
          ? 'يستخدم المساعد أجندة Tasky ضمن الصلاحيات الممنوحة.'
          : 'يمكنك استخدام المهام والتقويم والتقدّم على هذا الجهاز.'}</p>
      </div>
    </div>
    {verified && <dl className="connected-assistants-grants">
      <div><dt>المساعد</dt><dd><bdi>{label}</bdi></dd></div>
      <div><dt>آخر تحقق ناجح</dt><dd>{Number.isFinite(verification) ? <time dateTime={connection.verifiedAt}><bdi>{verifiedDate.format(verification)}</bdi></time> : 'الوقت غير متاح'}</dd></div>
      {grants.map(([scope, label]) => <div key={scope}>
        <dt>{label}</dt><dd>{scopes.includes(scope) ? 'مسموح' : 'غير مسموح'}</dd>
      </div>)}
    </dl>}
    {!verified && <p className="connected-assistants-help">ربط مساعد خارجي يتطلب عميل MCP مصرحًا له. تظهر هويته وصلاحياته هنا بعد التحقق من الاتصال.</p>}
    {canRevoke && (confirmation ? <div className="connected-assistants-confirm" role="group" aria-label="تأكيد إلغاء الوصول">
      <p>هل تريد منع هذا المساعد من الوصول إلى الأجندة؟</p>
      <div className="inline-actions">
        <button type="button" className="button button-quiet" onClick={revokeAccess} disabled={revoking}>{revoking ? 'جارٍ إلغاء الوصول…' : 'أكد إلغاء الوصول'}</button>
        <button type="button" className="button button-quiet" onClick={() => setConfirmation(false)} disabled={revoking}>رجوع</button>
      </div>
    </div> : <button type="button" className="button button-quiet" onClick={() => { setMessage(''); setConfirmation(true); }}>إلغاء الوصول</button>)}
    {message && <p role="status" className="connected-assistants-help">{message}</p>}
  </div>;
}

export function ConnectedAssistantsSheet({ close, connection, revoke }) {
  return <Sheet title="المساعدون المتصلون" close={close}>
    <ConnectedAssistantsDetails connection={connection} revoke={revoke} />
  </Sheet>;
}
