const assert = require('node:assert/strict');
const test = require('node:test');

const { canCopyImage } = require('../public/history-utils');

test('allows copying only when an image source exists and the control is idle', () => {
  assert.equal(canCopyImage('', false), false);
  assert.equal(canCopyImage('/api/history/capture-123/image', false), true);
  assert.equal(canCopyImage('/api/history/capture-123/image', true), false);
});
