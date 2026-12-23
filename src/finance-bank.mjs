import { entryDate, entryTime, financeAccountFor, financeAmountInput, posted, setFinanceCurrency, saveFinanceAdvance, saveFinanceTransaction, withFinanceDefaults } from './finance.mjs';
import { allocateFinancePayment, saveFinanceRefund, saveFinanceTransfer } from './finance-ledger.mjs';

const banks = { rajhi: 'الراجحي', stc: 'STC Bank', barq: 'برق' };
export const financeBanks = banks;
const captureTypes = new Set(['purchase', 'income', 'transfer', 'refund', 'declined', 'review']);

export function isBankCapture(capture) {
  return capture && /^[A-Za-z0-9_.-]{1,150}$/.test(capture.id) && Object.hasOwn(banks, capture.bank) && captureTypes.has(capture.type) &&
    ['in', 'out', ''].includes(capture.direction) && ['sms', 'app', 'both'].includes(capture.source) && capture.currency === 'SAR' &&
    (capture.amount === null || (Number.isSafeInteger(capture.amount) && capture.amount > 0 && capture.amount <= 99_999_999_999)) &&
    typeof capture.raw === 'string' && capture.raw.length <= 12000 && typeof capture.merchant === 'string';
}

export function bankCaptureTitle(capture) {
  return capture.merchant.trim().slice(0, 100) || `حركة من ${banks[capture.bank]}`;
}

export function bankCaptureProcessed(value) {
  const state = withFinanceDefaults(value);
  const ids = new Set();
  const record = row => {
    if (row?.bankCapture?.id) ids.add(row.bankCapture.id);
    for (const item of row?.bankCaptures ?? []) if (item?.id) ids.add(item.id);
  };
  for (const row of state.transactions) {
    record(row);
    for (const leg of row.receipts ?? []) record(leg);
  }
  for (const item of state.payments) record(item.receipt);
  return ids;
}

function checkedCapture(value, capture) {
  if (!isBankCapture(capture)) throw Error('تعذّر قراءة بيانات الحركة البنكية.');
  if (capture.type === 'declined') throw Error('الحركة البنكية مرفوضة. تبقى في الوارد للمراجعة.');
  if (bankCaptureProcessed(value).has(capture.id)) throw Error('هذه الحركة مسجّلة بالفعل.');
  const { id, bank, type, direction, amount, currency, merchant, raw, reference, card, source } = capture;
  return { id, bank, type, direction, amount, currency, merchant: merchant.slice(0, 100), raw,
    reference: String(reference ?? '').slice(0, 150), card: String(card ?? '').slice(0, 12), source,
    date: entryDate(capture.date), time: entryTime(capture.time) };
}

function addedTransaction(before, after, capture) {
  const old = new Set(before.transactions.map(row => row.id));
  const row = after.transactions.find(item => !old.has(item.id));
  if (!row) throw Error('هذه الحركة مرتبطة بسجل موجود. راجع الوارد.');
  return { ...after, transactions: after.transactions.map(item => item.id === row.id ?
    { ...item, id: `bank:${capture.id}`, bankCapture: capture } : item) };
}

export function recordBankTransaction(value, capture, draft) {
  const state = withFinanceDefaults(value);
  const receipt = checkedCapture(state, capture);
  if (draft.id) throw Error('أضف حركة جديدة من الوارد.');
  if (draft.accountId) financeAccountFor(state, draft.accountId, receipt.currency);
  const prepared = state.currency === receipt.currency ? state : setFinanceCurrency(state, receipt.currency);
  const next = saveFinanceTransaction(prepared, { title: bankCaptureTitle(receipt), date: receipt.date, time: receipt.time,
    amount: receipt.amount == null ? '' : financeAmountInput(receipt.amount, receipt.currency), ...draft });
  return addedTransaction(state, { ...next, currency: state.currency || receipt.currency }, receipt);
}

export function allocateBankPayment(value, capture, draft) {
  const state = recordBankTransaction(value, capture, { kind: draft.direction === 'receivable' ? 'income' : 'expense',
    amount: draft.amount, date: draft.date || capture.date, time: draft.time || capture.time,
    accountId: draft.accountId, person: draft.person, note: draft.note });
  return allocateFinancePayment(state, { ...draft, transactionId: `bank:${capture.id}` });
}

export function recordBankReceivable(value, capture, draft) {
  if (capture?.direction === 'in') throw Error('اختر عملية دفع صادرة.');
  const next = recordBankTransaction(value, capture, { kind: 'expense', status: 'posted',
    title: draft.title || bankCaptureTitle(capture), ...(draft.amount && { amount: draft.amount }),
    accountId: draft.accountId, person: draft.person, note: draft.note });
  return saveFinanceAdvance(next, `bank:${capture.id}`, draft);
}

export function recordBankRefund(value, capture, draft) {
  const state = withFinanceDefaults(value);
  const receipt = checkedCapture(state, capture);
  if (!state.transactions.some(row => row.id === draft.originalId && row.currency === receipt.currency)) throw Error('اختر مصروفًا بنفس عملة الاسترداد.');
  return addedTransaction(state, saveFinanceRefund(state, draft), receipt);
}

export function recordBankTransfer(value, capture, draft) {
  const state = withFinanceDefaults(value);
  const receipt = checkedCapture(state, capture);
  const relevant = receipt.direction === 'in' ? draft.toAccountId : draft.accountId;
  if (!financeAccountFor(state, relevant, receipt.currency)) throw Error('اختر الحساب الذي تصله الرسالة البنكية.');
  return addedTransaction(state, saveFinanceTransfer(state, draft), receipt);
}

export function possibleBankTransferLinks(value, capture) {
  const state = withFinanceDefaults(value);
  if (!isBankCapture(capture) || !capture.direction || !capture.amount || bankCaptureProcessed(state).has(capture.id)) return [];
  const incoming = capture.direction === 'in';
  return state.transactions.filter(row => row.kind === 'transfer' && posted(row) &&
    (incoming ? row.toCurrency === capture.currency && row.received === capture.amount : row.currency === capture.currency && row.amount + (row.fee ?? 0) === capture.amount) &&
    (row.bankCapture?.direction !== capture.direction) && !(row.bankCaptures ?? []).some(item => item.direction === capture.direction) &&
    Math.abs(Date.parse(`${incoming ? row.receivedDate ?? row.date : row.date}T${incoming ? row.receivedTime || row.time || '00:00' : row.time || '00:00'}Z`) -
      Date.parse(`${capture.date}T${capture.time || '00:00'}Z`)) <= 15 * 60_000);
}

export function linkBankTransferEvidence(value, capture, transferId) {
  const state = withFinanceDefaults(value);
  const receipt = checkedCapture(state, capture);
  if (!possibleBankTransferLinks(state, receipt).some(row => row.id === transferId)) throw Error('تغيّرت الحركة المحفوظة. راجع بيانات التحويل.');
  return { ...state, transactions: state.transactions.map(row => row.id === transferId ?
    { ...row, bankCaptures: [...(row.bankCaptures ?? []), receipt] } : row) };
}
