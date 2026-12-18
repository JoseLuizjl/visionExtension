const assert = require('node:assert/strict');
const test = require('node:test');
const { buildConversationContext } = require('../conversation-context');

const entries = [
  { id: 'one', at: '2026-09-19', model: 'vision', prompt: 'Read the contract', answer: 'The contract says A.' },
  { id: 'two', at: '2026-09-19', model: 'vision', prompt: 'Continue', answer: 'The next section says B.' }
];

test('keeps recent turns as explicitly unverified textual context', () => {
  const context = buildConversationContext(entries, 'continue', { recentEntries: 2, relevantEntries: 1, maxChars: 10_000 });
  assert.match(context, /UNVERIFIED TEXT CONTEXT/);
  assert.match(context, /The next section says B/);
});
