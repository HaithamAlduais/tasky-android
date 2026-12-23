const collections = ['accounts', 'transactions', 'debts', 'payments', 'categories', 'people', 'obligations', 'rules', 'journal'];
const settings = ['categoryTargets', 'reserve', 'budgets'];

export function hasLegacyFinance(finance) {
  return collections.some(key => Array.isArray(finance?.[key]) && finance[key].length > 0) ||
    settings.some(key => finance?.[key] && Object.keys(finance[key]).length > 0);
}

export function exportLegacyFinance(finance, bridge) {
  if (!hasLegacyFinance(finance)) throw Error('لا توجد بيانات مالية للتصدير.');
  const filename = 'Baytna-Finance.txt';
  const type = 'text/plain';
  const text = JSON.stringify({ finance }, null, 2);
  if (typeof bridge?.exportNote === 'function') {
    const bytes = new TextEncoder().encode(text);
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
    }
    if (!bridge.exportNote(filename, type, btoa(chunks.join('')))) throw Error('تعذّر فتح حفظ الملف.');
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
