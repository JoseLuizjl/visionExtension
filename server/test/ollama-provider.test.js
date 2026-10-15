const assert = require('node:assert/strict');
const test = require('node:test');
const { makeOllamaGenerateRequest } = require('../ollama-provider');

test('disables model thinking so a vision answer is emitted in response', () => {
  const request = makeOllamaGenerateRequest({
    model: 'qwen3.5:0.8b',
    system: 'Leia imagens.',
    prompt: 'O que aparece?',
    images: ['base64-image'],
    numCtx: 8192,
    numPredict: 512
  });

  assert.equal(request.think, false);
  assert.equal(request.stream, true);
  assert.deepEqual(request.images, ['base64-image']);
});
