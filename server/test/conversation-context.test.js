const assert = require('node:assert/strict');
const test = require('node:test');
const { buildConversationContext } = require('../conversation-context');

const entries = [
  { id: 'one', at: '2026-09-19', model: 'vision', prompt: 'Leia o contrato', answer: 'O contrato diz A.' },
  { id: 'two', at: '2026-09-19', model: 'vision', prompt: 'Continue', answer: 'A continuação diz B.' }
];

test('keeps recent turns as explicitly unverified textual context', () => {
  const context = buildConversationContext(entries, 'continue', { recentEntries: 2, relevantEntries: 1, maxChars: 10_000 });
  assert.match(context, /CONTEXTO TEXTUAL NÃO VERIFICÁVEL/);
  assert.match(context, /A continuação diz B/);
});
