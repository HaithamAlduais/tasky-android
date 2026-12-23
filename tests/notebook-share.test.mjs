import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { archiveNotebookFiles, shareNotebook } from '../src/notebook-share.mjs';

test('folder export keeps UTF-8 text, hierarchy and notes with the same name', async () => {
  const zip = await archiveNotebookFiles([
    { path: 'مشاريع/الاجتماع.txt', text: 'الساعة ١٫٥\nSend Agenda — مساءً' },
    { path: 'مشاريع/الاجتماع.txt', text: 'ملاحظة ثانية' },
    { path: '../CON.txt', text: 'قيم آمنة' },
  ]);
  const files = unzipSync(zip);
  assert.equal(strFromU8(files['مشاريع/الاجتماع.txt']), 'الساعة ١٫٥\nSend Agenda — مساءً');
  assert.equal(strFromU8(files['مشاريع/الاجتماع (2).txt']), 'ملاحظة ثانية');
  assert.equal(strFromU8(files['ملاحظة/_CON.txt']), 'قيم آمنة');
});

test('native note export and clipboard receive the original text and a portable filename', async () => {
  const text = 'خطط 2026\nالعربية والإنجليزية';
  const bridge = {
    exportNote(name, mime, bytes) {
      assert.equal(name, 'خطط-هذا الأسبوع.txt');
      assert.equal(mime, 'text/plain');
      assert.equal(Buffer.from(bytes, 'base64').toString('utf8'), text);
      return true;
    },
    copyNote(value) {
      assert.equal(value, text);
      return true;
    },
  };
  assert.equal(await shareNotebook({ action: 'export', title: 'خطط/هذا الأسبوع', text }, bridge), true);
  assert.equal(await shareNotebook({ action: 'copy', text }, bridge), true);
  await assert.rejects(shareNotebook({ action: 'export', text }, { exportNote: () => false }), /تعذّر/);
});
