const assert = require('node:assert/strict');
const test = require('node:test');
const { CaptureSequence } = require('../capture-sequence');
test('keeps pages in order and refuses a seventh page', () => {
  const sequences = new CaptureSequence(6);
  for (let i = 1; i <= 6; i++) sequences.add('a', { image: String(i) });
  assert.deepEqual(sequences.take('a').map((page) => page.image), ['1', '2', '3', '4', '5', '6']);
  for (let i = 1; i <= 6; i++) sequences.add('b', { image: String(i) });
  assert.throws(() => sequences.add('b', { image: '7' }), /6 páginas/);
});
