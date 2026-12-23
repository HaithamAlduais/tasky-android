import { useEffect, useRef, useState } from 'react';
import { Archive, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, BellRing, ChevronDown,
  HandCoins, History, Inbox, MessageSquare, RotateCcw } from 'lucide-react';
import { Dialog, FinanceAmount, FinanceButton } from './FinanceFields.jsx';
import { Sheet } from './components.jsx';
import { visibleBankCaptures } from './finance-setup.mjs';
import './bank-capture.css';

const bankLabels = { stc: 'STC Bank', barq: 'برق', rajhi: 'الراجحي' };
const typeLabels = {
  purchase: 'شراء', income: 'مبلغ وارد', transfer: 'تحويل', refund: 'استرداد', declined: 'مرفوضة', review: 'غير مؤكدة',
};
const sourceLabels = { sms: 'SMS', app: 'إشعار التطبيق', both: 'SMS وإشعار التطبيق' };
const intentLabels = { expense: 'مصروف', income: 'دخل', debt: 'دفعة لدين قائم', transfer: 'تحويل بين حساباتي', refund: 'استرداد' };
const intentIcons = { expense: ArrowUpRight, income: ArrowDownLeft, debt: HandCoins, transfer: ArrowLeftRight, refund: RotateCcw };
const emptyPage = { items: [], nextOffset: null };

function nativeRead(action) {
  try { return JSON.parse(action()); } catch { return null; }
}

function allowedIntents(item) {
  if (item.type === 'declined') return [];
  if (item.type === 'refund') return ['refund', 'income', 'debt', 'transfer'];
  if (item.type === 'transfer' && !item.direction) return ['transfer', 'expense', 'income', 'debt'];
  if (item.direction === 'in') return ['income', 'debt', 'transfer', 'refund'];
  return ['expense', 'debt', 'transfer'];
}

function BankReview({ item, onReview, archive, ignored }) {
  const [preferred, ...secondary] = allowedIntents(item);
  const canAdvance = preferred && item.direction !== 'in' && item.type !== 'refund';
  const alternatives = secondary.filter(intent => intent !== 'debt' || canAdvance);
  return <article className="bank-capture-item">
    <div className="bank-capture-item-head">
      <div>
        <strong dir="auto">{item.merchant || bankLabels[item.bank]}</strong>
        <small>{item.merchant && <>{bankLabels[item.bank]} · </>}{typeLabels[item.type]} · <bdi>{item.date} {item.time}</bdi></small>
      </div>
      {item.amount != null && <strong className="bank-capture-amount"><FinanceAmount value={item.amount} currency={item.currency} /></strong>}
    </div>
    {!ignored && preferred && <div className="bank-capture-actions">
      <FinanceButton icon={intentIcons[preferred]} className="finance-primary" onClick={() => onReview(item, preferred)}>
        تسجيل {intentLabels[preferred]}
      </FinanceButton>
      {canAdvance && <FinanceButton icon={HandCoins} className="finance-quiet"
        onClick={() => onReview(item, 'advance')}>دفعت بالنيابة</FinanceButton>}
      {!canAdvance && secondary.includes('debt') && <FinanceButton icon={HandCoins} className="finance-quiet"
        onClick={() => onReview(item, 'debt')}>{intentLabels.debt}</FinanceButton>}
    </div>}
    {ignored && <FinanceButton icon={RotateCcw} className="finance-quiet" onClick={() => archive(item.id, false)}>استعادة للمراجعة</FinanceButton>}
    <details className="bank-capture-details">
      <summary>{alternatives.length && !ignored ? 'طرق تسجيل أخرى والتفاصيل' : 'تفاصيل العملية'}</summary>
      {!ignored && <div className="bank-capture-actions">
        {alternatives.map(intent => <FinanceButton key={intent} icon={intentIcons[intent]} className="finance-quiet"
          onClick={() => onReview(item, intent)}>{intentLabels[intent]}</FinanceButton>)}
        <FinanceButton icon={Archive} className="finance-quiet" onClick={() => archive(item.id, true)}>تجاهل العملية</FinanceButton>
      </div>}
      <small>{sourceLabels[item.source]}</small>
      <p className="bank-capture-original" dir="auto">{item.raw}</p>
    </details>
  </article>;
}

function CaptureSettings({ current, save, close, problem }) {
  const [draft, setDraft] = useState(() => ({
    smsEnabled: current.smsEnabled, aliases: current.aliases,
    appBanks: current.appBanks ?? (current.appEnabled ? Object.keys(bankLabels) : []),
  }));
  const [bank, setBank] = useState(() => draft.appBanks[0] ?? 'stc');
  const appEnabled = draft.appBanks.includes(bank);
  return <Dialog title="إشعارات البنك" close={close} submit={event => {
    event.preventDefault();
    save({ ...draft, appEnabled: draft.appBanks.length > 0 });
  }}>
    <label className="finance-field">البنك
      <select value={bank} onChange={event => setBank(event.target.value)}>
        {Object.entries(bankLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
    </label>
    <label className="bank-capture-option">
      <input type="checkbox" checked={appEnabled} onChange={event => setDraft({
        ...draft, appBanks: event.target.checked ? [...draft.appBanks, bank] : draft.appBanks.filter(key => key !== bank),
      })} />
      اقرأ إشعارات تطبيق {bankLabels[bank]}
    </label>
    <label className="bank-capture-option">
      <input type="checkbox" checked={draft.smsEnabled} onChange={event => setDraft({ ...draft, smsEnabled: event.target.checked })} />
      الرسائل النصية (SMS)
    </label>
    {draft.smsEnabled && <label className="finance-field">
      اسم مرسل الرسائل كما يظهر في الجوال
      <input maxLength={40} dir="auto" autoComplete="off" value={draft.aliases[bank] ?? ''}
        onChange={event => setDraft({ ...draft, aliases: { ...draft.aliases, [bank]: event.target.value } })} />
    </label>}
    <p className="finance-helper">تظهر الدفعات الملتقطة في الوارد البنكي لتختار كيف تسجّلها.</p>
    {problem && <p className="bank-capture-error" role="alert">{problem}</p>}
  </Dialog>;
}

export function BankCapturePanel({ processedIds = [], financeState, onReview, focus = false, showInbox, configuring, closeConfiguration }) {
  const bridge = window.BaytnaAndroid;
  const available = typeof bridge?.bankCaptureStatus === 'function';
  const panel = useRef(null);
  const [open, setOpen] = useState(focus);
  const [mode, setMode] = useState('review');
  const [status, setStatus] = useState(null);
  const [page, setPage] = useState(emptyPage);
  const [problem, setProblem] = useState('');
  const [requestedSms, setRequestedSms] = useState(false);
  const followUpPermission = useRef(false);
  const ignored = mode === 'ignored';
  const ready = Boolean(status?.aliases);

  useEffect(() => {
    if (!available || !ready) return;
    function showReview() {
      setOpen(true);
      setMode('review');
      panel.current?.scrollIntoView({ block: 'nearest' });
    }
    if (focus) showReview();
    window.addEventListener('baytna-bank-focus', showReview);
    return () => window.removeEventListener('baytna-bank-focus', showReview);
  }, [available, focus, ready]);

  useEffect(() => {
    if (!available) return;
    function refresh(event) {
      const next = nativeRead(() => bridge.bankCaptureStatus());
      setStatus(next);
      setPage(nativeRead(() => bridge.bankInbox(ignored, 0)) ?? emptyPage);
      if (event?.type === 'baytna-notification-permission' && followUpPermission.current) {
        followUpPermission.current = false;
        if (next?.alertPermission && next.appEnabled && !next.appPermission) bridge.openBankNotificationAccess();
        else if (next?.alertPermission && next.smsEnabled && !next.smsPermission) bridge.requestBankSmsPermission();
      }
    }
    refresh();
    const events = ['baytna-resume', 'baytna-bank-capture', 'baytna-notification-permission'];
    for (const event of events) window.addEventListener(event, refresh);
    return () => { for (const event of events) window.removeEventListener(event, refresh); };
  }, [available, bridge, ignored]);

  if (!available || !ready) return configuring && <Sheet title="إشعارات البنك" close={closeConfiguration}>
    <p>التقاط إشعارات البنك متاح في تطبيق بيتنا على أندرويد.</p>
  </Sheet>;

  const items = visibleBankCaptures(page.items, processedIds, financeState);
  const loadMore = () => {
    const older = nativeRead(() => bridge.bankInbox(ignored, page.nextOffset));
    if (!Array.isArray(older?.items)) return;
    const visible = new Set(page.items.map(item => item.id));
    setPage({ ...older, items: [...page.items, ...older.items.filter(item => !visible.has(item.id))] });
  };
  const archive = (id, hide) => {
    if (!bridge.setBankCaptureIgnored(id, hide)) {
      setProblem('تعذّر تحديث العملية.');
      return;
    }
    setProblem('');
    setPage(previous => ({ ...previous, items: previous.items.filter(item => item.id !== id) }));
  };
  const save = draft => {
    if (!bridge.configureBankCapture(JSON.stringify(draft))) {
      setProblem('أدخل اسم مرسل مختلفًا لكل بنك، واسمًا واحدًا على الأقل لتفعيل الرسائل.');
      return;
    }
    const next = nativeRead(() => bridge.bankCaptureStatus());
    setStatus(next);
    setProblem('');
    closeConfiguration();
    setOpen(true);
    if (!next || (!next.appEnabled && !next.smsEnabled)) return;
    if (!next.alertPermission) {
      followUpPermission.current = true;
      bridge.requestNotificationPermission();
    } else if (next.appEnabled && !next.appPermission) {
      bridge.openBankNotificationAccess();
    } else if (next.smsEnabled && !next.smsPermission) {
      setRequestedSms(true);
      bridge.requestBankSmsPermission();
    }
  };

  return <>
    {configuring && <CaptureSettings current={status} save={save} problem={problem}
      close={() => { setProblem(''); closeConfiguration(); }} />}
    {showInbox && <section className="bank-capture" ref={panel} aria-label="العمليات البنكية">
    <button type="button" className="bank-capture-toggle" aria-expanded={open} aria-controls="bank-capture-content" onClick={() => setOpen(!open)}>
      <BellRing size={19} aria-hidden="true" />
      <span>الوارد البنكي</span>
      {!ignored && items.length > 0 && <small>{items.length.toLocaleString('ar')}</small>}
      <ChevronDown size={19} className={open ? 'bank-capture-chevron-open' : ''} aria-hidden="true" />
    </button>
    {open && <div className="bank-capture-content" id="bank-capture-content">
      <div className="bank-capture-actions bank-capture-toolbar">
        <FinanceButton icon={ignored ? Inbox : Archive} className="finance-quiet" onClick={() => {
          setMode(ignored ? 'review' : 'ignored'); setPage(emptyPage); setProblem('');
        }}>{ignored ? 'العمليات الجديدة' : 'العمليات المتجاهلة'}</FinanceButton>
      </div>
      {!configuring && problem && <p className="bank-capture-error" role="alert">{problem}</p>}
        {!ignored && <div className="bank-capture-actions">
          {status.smsEnabled && !status.smsPermission && <FinanceButton icon={MessageSquare} className="finance-quiet" onClick={() => {
            setRequestedSms(true); bridge.requestBankSmsPermission();
          }}>السماح بالرسائل</FinanceButton>}
          {status.appEnabled && !status.appPermission && <FinanceButton icon={BellRing} className="finance-quiet"
            onClick={() => bridge.openBankNotificationAccess()}>السماح بقراءة الإشعارات</FinanceButton>}
          {(status.appEnabled || status.smsEnabled) && !status.alertPermission && <FinanceButton icon={Bell} className="finance-quiet"
            onClick={() => bridge.requestNotificationPermission()}>السماح بتنبيهات بيتنا</FinanceButton>}
        </div>}
        {!ignored && requestedSms && status.smsEnabled && !status.smsPermission && <div className="finance-help-heading">
          <span>إذن الرسائل غير مفعّل.</span>
        </div>}
        {!items.length && <p>{ignored ? 'لا توجد عمليات متجاهلة.' : status.smsEnabled || status.appEnabled
          ? 'لا توجد عمليات جديدة للمراجعة.' : 'الالتقاط متوقّف.'}</p>}
        {items.map(item => <BankReview key={item.id} item={item} ignored={ignored} onReview={onReview} archive={archive} />)}
        {page.nextOffset != null && <FinanceButton icon={History} className="finance-quiet" onClick={loadMore}>عمليات أقدم</FinanceButton>}
    </div>}
    </section>}
  </>;
}
