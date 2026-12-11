import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, textInsights } from '../src/insights.ts';
import { barPercent, formatReadingTime } from '../src/view/format.ts';

test('counts by Unicode rules', () => {
  assert.deepEqual(textInsights(''), { characters: 0, words: 0, sentences: 0, lines: 0, readingSeconds: 0, topWords: [] });
  const english = textInsights('One two.\nThree four five!');
  assert.deepEqual(
    { ...english, topWords: undefined },
    { characters: 25, words: 5, sentences: 2, lines: 2, readingSeconds: 1, topWords: undefined },
  );
  assert.equal(textInsights('你好世界。今天天气很好。', 'zh-CN').sentences, 2);
  assert.ok(textInsights('你好世界', 'zh-CN').words >= 2, 'Chinese words are found without spaces');
  assert.equal(textInsights('👍🏽 café').characters, 6, 'an emoji with a skin tone and an accented letter count once');
});

test('the most frequent words skip one-character words and numbers, and keep first-seen order on ties', () => {
  const { topWords } = textInsights('The cat and the dog. The CAT ran, a dog sat. 2024 2024 2024', 'en');
  assert.deepEqual(topWords.slice(0, 3), [
    { word: 'the', count: 3 },
    { word: 'cat', count: 2 },
    { word: 'dog', count: 2 },
  ]);
  assert.ok(!topWords.some(({ word }) => word === 'a' || word === '2024'));
  assert.ok(textInsights('word '.repeat(20) + Array.from({ length: 20 }, (_, i) => `w${'x'.repeat(i)}`).join(' ')).topWords.length <= 8);
});

test('the text summary reads well with and without words', () => {
  assert.equal(describe(textInsights('')), '0 characters, 0 words, 0 sentences and 0 lines; nothing to read.');
  assert.equal(
    describe(textInsights('hello hello world'), 'en'),
    '17 characters, 3 words, 1 sentence and 1 line; under a minute to read. Most frequent words: hello (2), world (1).',
  );
  assert.match(describe(textInsights('word '.repeat(700), 'en'), 'en'), /; about 3 minutes to read\./);
});

test('view formatting', () => {
  assert.equal(formatReadingTime(20, 'en'), '< 1 min');
  assert.equal(formatReadingTime(150, 'en'), '3 min');
  assert.equal(barPercent(5, 10), 50);
  assert.equal(barPercent(1, 1000), 4, 'a bar never disappears');
  assert.equal(barPercent(0, 0), 0);
});
