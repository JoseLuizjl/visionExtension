const assert = require('node:assert/strict');
const test = require('node:test');
const { CODEX_MODELS, cliModelName, isCodexModel, makeCodexArgs } = require('../codex-provider');

test('keeps ChatGPT subscription models separate from Ollama model names', () => {
  assert.equal(isCodexModel('chatgpt:gpt-5.6'), true);
  assert.equal(isCodexModel('gpt-5.6'), false);
  assert.equal(cliModelName('chatgpt:gpt-6-astra'), 'gpt-6-astra');
  assert.equal(CODEX_MODELS.length, 3);
});

test('runs Codex in an isolated read-only, ephemeral session', () => {
  const args = makeCodexArgs({
    model: 'chatgpt:gpt-5.6', imagePaths: ['C:\\temp\\page-1.png'],
    outputPath: 'C:\\temp\\answer.txt', prompt: 'Read the image.'
  });
  assert.deepEqual(args.slice(0, 7), [
    'exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config',
    '--sandbox', 'read-only', '--model'
  ]);
  assert.equal(args.includes('--ask-for-approval'), false);
  assert.ok(args.includes('--image'));
  assert.equal(args.at(-1), 'Read the image.');
});
