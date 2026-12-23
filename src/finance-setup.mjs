import {
  currencyCode, entryDate, posted, registerLabel, saveFinanceDebt, setFinanceCurrency, withFinanceDefaults,
} from './finance.mjs';
import { cycleDay, saveFinanceAccount, saveFinanceObligation } from './finance-ledger.mjs';
import { financeBanks } from './finance-bank.mjs';
import { saveSubscription } from './finance-plans.mjs';

const clean = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
const keyFor = value => clean(value).toLocaleLowerCase('ar');
const filled = row => Object.values(row ?? {}).some(value => clean(value));

// In/out tags: each category remembers whether it labels money coming in or going out.
export function saveFinanceTag(value, { title, direction }) {
  const state = withFinanceDefaults(value);
  if (!['in', 'out'].includes(direction)) throw Error('اختر اتجاه الوسم: داخل أو خارج.');
  const [categories, label] = registerLabel(state.categories, title);
  if (!label) throw Error('أدخل اسم الوسم.');
  if (categories === state.categories && state.tagDirections[label] === direction) throw Error('هذا الوسم موجود بالفعل.');
  return { ...state, categories, tagDirections: { ...state.tagDirections, [label]: direction } };
}

export const tagDirectionFor = kind => kind === 'income' ? 'in' : 'out';

export function financeTagsFor(value, kind) {
  const state = withFinanceDefaults(value);
  const direction = tagDirectionFor(kind);
  return state.categories.filter(label => !state.tagDirections[label] || state.tagDirections[label] === direction);
}

// The first use of a category on income or spending fixes its direction; a later opposite use leaves it as it was.
export function rememberTagDirection(value, category, kind) {
  const state = withFinanceDefaults(value);
  const label = state.categories.find(item => keyFor(item) === keyFor(category));
  if (!label || state.tagDirections[label] || !['income', 'expense'].includes(kind)) return state;
  return { ...state, tagDirections: { ...state.tagDirections, [label]: tagDirectionFor(kind) } };
}

// Which bank apps Tasky reads. Undefined means every supported bank, as before this choice existed.
const bankNames = { rajhi: 'مصرف الراجحي', stc: 'بنك إس تي سي', barq: 'برق' };
export const financeBankChoices = Object.keys(financeBanks).map(id => ({ id, label: bankNames[id] ?? financeBanks[id] }));

export function setFinanceBankSources(value, ids) {
  if (!Array.isArray(ids) || ids.some(id => !Object.hasOwn(financeBanks, id))) throw Error('اختر تطبيقات بنوك معروفة.');
  return { ...withFinanceDefaults(value), bankSources: [...new Set(ids)] };
}

export const financeBankSources = value => Array.isArray(value?.bankSources) ? value.bankSources : financeBankChoices.map(row => row.id);
export const financeBankSourceAllowed = (value, capture) => financeBankSources(value).includes(capture?.bank);

// The bank inbox shows captures not yet recorded, from the bank apps the person chose.
export function visibleBankCaptures(items, processedIds, value) {
  const processed = processedIds instanceof Set ? processedIds : new Set(processedIds ?? []);
  return (items ?? []).filter(item => !processed.has(item.id) && !processed.has(`bank:${item.id}`) && financeBankSourceAllowed(value, item));
}

export const financeNeedsSetup = value => {
  const state = withFinanceDefaults(value);
  return !state.setupDone && !state.accounts.length && !state.transactions.length && !state.debts.length && !state.obligations.length;
};

export function finishFinanceSetup(value, { currency, accounts = [], debts = [], expenses = [], bankSources, today }) {
  const day = entryDate(today);
  let state = setFinanceCurrency(withFinanceDefaults(value), currency || value?.currency);
  const code = currencyCode(state.currency);
  const accountRows = accounts.filter(filled);
  if (!accountRows.length && !state.accounts.length) throw Error('أضف حسابًا واحدًا على الأقل برصيده الحالي.');
  for (const account of accountRows) {
    state = saveFinanceAccount(state, { title: account.title, currency: code, openingBalance: account.balance, today: day });
  }
  for (const debt of debts.filter(filled)) {
    const direction = debt.direction === 'receivable' ? 'receivable' : 'payable';
    const title = clean(debt.title || debt.person) || (direction === 'receivable' ? 'دين لي' : 'دين عليّ');
    // Debts that existed before setup are already reflected in the balances entered above.
    state = saveFinanceDebt(state, { title, person: debt.person, direction, amount: debt.amount, date: day, due: debt.due || '' });
  }
  for (const expense of expenses.filter(filled)) {
    const repeat = expense.repeat || 'monthly';
    const draft = { title: expense.title, amount: expense.amount, repeat, nextDate: expense.nextDate || day, currency: code };
    state = expense.subscription ? saveSubscription(state, draft) : saveFinanceObligation(state, { ...draft, kind: 'expense' });
  }
  if (bankSources) state = setFinanceBankSources(state, bankSources);
  return { ...state, setupDone: true };
}

export const skipFinanceSetup = value => ({ ...withFinanceDefaults(value), setupDone: true });

// Mali («مالي») keeps one JSON object under baytna-money-v1. It uses the same ledger rows with a few extras.
const maliBank = identifier => /rajhi/i.test(identifier) ? 'rajhi' : /stc/i.test(identifier) ? 'stc' : /barq/i.test(identifier) ? 'barq' : null;

export function readMaliExport(text) {
  let input;
  try { input = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw Error('تعذّر قراءة ملف مالي.'); }
  const money = input?.money ?? input?.['baytna-money-v1'] ?? input;
  if (!money || typeof money !== 'object' || money.version !== 1 || !Array.isArray(money.transactions) || !Array.isArray(money.accounts)) {
    throw Error('هذا الملف ليس من تطبيق مالي.');
  }
  return money;
}

export function importMaliMoney(value, text) {
  const state = withFinanceDefaults(value);
  if (state.accounts.length || state.transactions.length || state.debts.length || state.payments.length) {
    throw Error('الاستيراد متاح والسجل المالي فارغ فقط، حتى لا تتكرر الأرصدة.');
  }
  const mali = readMaliExport(text);
  const list = field => Array.isArray(mali[field]) ? mali[field] : [];
  const transactions = new Map(list('transactions').map(row => [row.id, row]));
  const dropped = new Set();
  const debts = list('debts').map(({ tagId, sectorId, debtDirection, ...debt }) => {
    const source = transactions.get(debt.sourceTransactionId);
    if (debt.direction === 'payable' && source?.kind === 'income') {
      // Mali logged borrowing as income plus a debt; here the debt itself carries the cash.
      dropped.add(source.id);
      const { sourceTransactionId, ...rest } = debt;
      return { ...rest, moved: true, ...(source.accountId && { accountId: source.accountId }) };
    }
    return debt;
  });
  const obligations = [...list('obligations')];
  const kept = [];
  for (const row of transactions.values()) {
    if (dropped.has(row.id)) continue;
    const { tagId, sectorId, debtDirection, cashEffect, cashEffectRecorded, cashIncludedOn, ...rest } = row;
    if (cashEffect === false) {
      // Setup-time recurring expenses never moved money in Mali; they become monthly scheduled payments.
      if (row.kind === 'expense' && posted(row)) obligations.push({ id: row.id, title: row.title, currency: row.currency, kind: 'expense',
        amount: row.amount, nextDate: cycleDay(row.date, 'monthly', 1), repeat: 'monthly', accountId: row.accountId,
        certainty: 'confirmed', active: true });
      continue;
    }
    kept.push(rest);
  }
  const accounts = list('accounts').map(({ openingAmount, openedOn, ...account }) => {
    const checks = Array.isArray(account.checks) ? account.checks : [];
    if (checks.length || openingAmount == null || !openedOn) return { ...account, checks };
    // Rows Mali counted inside the opening balance are covered by a check placed after the last of them that day.
    const covered = list('transactions').filter(row => row.cashIncludedOn && row.accountId === account.id && row.date === openedOn && row.time)
      .map(row => row.time).sort().at(-1);
    return { ...account, checks: [covered ? { date: openedOn, time: covered, amount: openingAmount } :
      { date: openedOn, time: '00:00', amount: openingAmount, opening: true }] };
  });
  const tagDirections = { ...state.tagDirections };
  let categories = state.categories;
  for (const sector of list('sectors')) {
    const [next, label] = registerLabel(categories, sector.title);
    categories = next;
    const directions = new Set((sector.tags ?? []).map(tag => tag.direction).filter(Boolean));
    if (label && directions.size === 1) tagDirections[label] = [...directions][0];
  }
  for (const label of list('categories')) [categories] = registerLabel(categories, label);
  const sources = list('sources').map(source => maliBank(typeof source === 'string' ? source : `${source.identifier} ${source.label}`)).filter(Boolean);
  return {
    ...state,
    currency: state.currency || mali.currency || '',
    accounts, transactions: kept, debts, payments: list('payments'), obligations,
    people: [...new Set([...state.people, ...list('people')])], categories, tagDirections,
    rules: list('rules'), reserve: { ...mali.reserve, ...state.reserve }, budgets: { ...mali.budgets, ...state.budgets },
    categoryTargets: { ...mali.categoryTargets, ...state.categoryTargets },
    ...(sources.length && { bankSources: [...new Set(sources)] }),
    setupDone: true,
  };
}
