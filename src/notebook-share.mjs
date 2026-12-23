/*! Note export adapted from Ink by Vanish-Coder, MIT. See /licenses/ink.txt. */
// Ink f0fce3a0706d08bbfe946f2eb4d371fd40199c60, download and exportMarkdown.

const suffixes = { 'text/plain': '.txt', 'application/zip': '.zip' };

function filenamePart(value) {
  const cleaned = String(value ?? '').normalize('NFC')
    .replace(/[/\\:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '-')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const name = Array.from(cleaned).slice(0, 90).join('') || 'ملاحظة';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? '_' + name : name;
}

function fileName(value, mime) {
  const suffix = suffixes[mime];
  const safe = filenamePart(value);
  return safe.toLowerCase().endsWith(suffix) ? safe : safe + suffix;
}

export async function archiveNotebookFiles(files) {
  const { strToU8, zipSync } = await import('fflate');
  const entries = Object.create(null);
  const occupied = new Set();
  for (const file of files) {
    const parts = String(file.path).split('/').map(filenamePart);
    const label = fileName(parts.pop(), 'text/plain');
    const stem = label.slice(0, -4);
    let path = [...parts, label].join('/');
    let copy = 2;
    while (occupied.has(path.toLocaleLowerCase())) path = [...parts, `${stem} (${copy++}).txt`].join('/');
    occupied.add(path.toLocaleLowerCase());
    entries[path] = strToU8(String(file.text ?? ''));
  }
  return zipSync(entries);
}

function toBase64(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(chunks.join(''));
}

function download(bytes, name, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function shareNotebook({ action, title, text = '', filename, files }, bridge = globalThis.BaytnaAndroid) {
  if (action === 'copy') {
    if (bridge?.copyNote) {
      if (!bridge.copyNote(text)) throw Error('تعذّر نسخ النص. يمكنك حفظه كملف.');
    } else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw Error('تعذّر النسخ من هذا المتصفح. يمكنك حفظ الملاحظة كملف.');
    return true;
  }
  if (action === 'share') {
    if (bridge?.shareNote) {
      if (!bridge.shareNote(title, text)) throw Error('تعذّرت مشاركة النص. يمكنك حفظه كملف.');
      return true;
    }
    if (navigator.share) {
      try { await navigator.share({ title, text }); }
      catch (error) { if (error.name === 'AbortError') return false; throw error; }
      return true;
    }
    return shareNotebook({ action: 'copy', text }, bridge);
  }
  if (action !== 'export') return false;
  const mime = files ? 'application/zip' : 'text/plain';
  const bytes = files ? await archiveNotebookFiles(files) : new TextEncoder().encode(text);
  const name = fileName(filename || title, mime);
  if (bridge?.exportNote) {
    if (!bridge.exportNote(name, mime, toBase64(bytes))) throw Error('تعذّر فتح حفظ الملف.');
  } else download(bytes, name, mime);
  return true;
}
