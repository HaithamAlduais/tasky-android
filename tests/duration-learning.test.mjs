import assert from 'node:assert/strict';
import test from 'node:test';
import { adjustEstimate, describeAdjustment, emptyDurationLearning, learnDuration, titlePattern } from '../src/duration-learning.mjs';

test('the title pattern is the first meaningful word, ignoring spelling variants and filler', () => {
  assert.equal(titlePattern('كتابة الفصل الثالث'), 'كتابه');
  assert.equal(titlePattern('مهمة كتابه المقدمة'), 'كتابه');
  assert.equal(titlePattern('Write the intro'), 'write');
  assert.equal(titlePattern('١٢'), '');
});

test('learns per category and per title pattern without changing the input record', () => {
  const start = emptyDurationLearning();
  const once = learnDuration(start, { title: 'كتابة الفصل الأول', categoryId: 'writing', estimate: 60, actual: 90 });
  assert.deepEqual(start, emptyDurationLearning());
  assert.deepEqual(once.patterns.كتابه, { ratio: 1.5, samples: 1 });
  assert.deepEqual(once.categories.writing, { ratio: 1.5, samples: 1 });
  const twice = learnDuration(once, { title: 'كتابة الفصل الثاني', categoryId: 'writing', estimate: 60, actual: 120 });
  assert.deepEqual(twice.patterns.كتابه, { ratio: 1.75, samples: 2 });
  assert.equal(learnDuration(twice, { title: 'x', estimate: 0, actual: 10 }), twice);
  // Absurd reports are bounded so one typo cannot wreck the next estimate.
  assert.equal(learnDuration(start, { title: 'قراءة', estimate: 10, actual: 1000 }).patterns.قراءه.ratio, 4);
});

test('adjusts a new estimate only with two or more samples and a real difference, preferring the title pattern', () => {
  let learning = learnDuration(undefined, { title: 'كتابة أ', categoryId: 'writing', estimate: 60, actual: 90 });
  assert.equal(adjustEstimate(learning, { title: 'كتابة ب', categoryId: 'writing', minutes: 60 }), null);
  learning = learnDuration(learning, { title: 'كتابة ب', categoryId: 'writing', estimate: 60, actual: 90 });
  const adjusted = adjustEstimate(learning, { title: 'كتابة الفصل الثالث', categoryId: 'writing', minutes: 120 });
  assert.deepEqual(adjusted, { minutes: 180, original: 120, ratio: 1.5, basis: 'pattern', key: 'كتابه', samples: 2 });
  assert.match(describeAdjustment(adjusted), /من 120 إلى 180 دقيقة/);
  assert.equal(adjustEstimate(learning, { title: 'مراجعة', categoryId: 'writing', minutes: 40 }).basis, 'category');
  assert.equal(adjustEstimate(learning, { title: 'مراجعة', categoryId: 'other', minutes: 40 }), null);
  const close = learnDuration(learnDuration(undefined, { title: 'قراءة', estimate: 60, actual: 63 }), { title: 'قراءة', estimate: 60, actual: 63 });
  assert.equal(adjustEstimate(close, { title: 'قراءة', minutes: 60 }), null);
  assert.equal(adjustEstimate({ patterns: { __proto__: null, كتابه: { ratio: -1, samples: 9 } } }, { title: 'كتابة', minutes: 60 }), null);
});
