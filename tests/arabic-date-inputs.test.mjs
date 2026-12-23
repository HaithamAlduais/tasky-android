import test from 'node:test';
import assert from 'node:assert/strict';
import { arabicDateText, arabicTimeText } from '../src/arabic-date-inputs.mjs';

test('date inputs read in Arabic with Arabic digits, whatever the device locale', () => {
  const text = arabicDateText('2026-12-09');
  assert.match(text, /ديسمبر/);
  assert.match(text, /٩/);
  assert.match(text, /٢٠٢٦/);
  assert.doesNotMatch(text, /[0-9]|\//);
  assert.equal(arabicDateText(''), 'اختر التاريخ');
  assert.equal(arabicDateText('12/09/2026'), 'اختر التاريخ');
});

test('time inputs read in Arabic and empty ones ask for a time', () => {
  const text = arabicTimeText('08:30');
  assert.match(text, /٨:٣٠/);
  assert.doesNotMatch(text, /[0-9]|AM|PM/);
  assert.equal(arabicTimeText(''), 'اختر الوقت');
  assert.equal(arabicTimeText('25:00'), 'اختر الوقت');
});
