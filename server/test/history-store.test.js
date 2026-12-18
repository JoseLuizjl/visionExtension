const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { HistoryStore } = require('../history-store');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vision-history-'));
}

test('persists a capture with its prompt, answer, and downloadable image', () => {
  const directory = makeTempDir();
  try {
    const store = new HistoryStore(directory);
    store.save({
      id: 'capture-123',
      at: '2026-09-19T12:00:00.000Z',
      model: 'qwen-vl',
      prompt: 'Read the title',
      answer: 'The title is History.',
      image: 'data:image/png;base64,aGVsbG8='
    });

    assert.deepEqual(store.list(), [{
      id: 'capture-123',
      at: '2026-09-19T12:00:00.000Z',
      model: 'qwen-vl',
      prompt: 'Read the title',
      answer: 'The title is History.',
      images: [{ index: 0 }]
    }]);
    assert.equal(fs.readFileSync(store.imagePath('capture-123'), 'utf8'), 'hello');

    const reloaded = new HistoryStore(directory);
    assert.deepEqual(reloaded.list(), store.list());
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('loads legacy captures and preserves page order for multi-page turns', () => {
  const directory = makeTempDir();
  try {
    fs.mkdirSync(path.join(directory, 'images'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'images', 'legacy.png'), 'old');
    fs.writeFileSync(path.join(directory, 'history.json'), JSON.stringify([{
      id: 'legacy', at: '2026-09-19T12:00:00.000Z', model: 'qwen-vl', prompt: 'x', answer: 'y', imageFilename: 'legacy.png'
    }]));
    const store = new HistoryStore(directory);
    assert.deepEqual(store.list()[0].images, [{ index: 0 }]);
    assert.equal(fs.readFileSync(store.imagePath('legacy', 0), 'utf8'), 'old');

    store.save({
      id: 'pages', at: '2026-09-19T12:01:00.000Z', model: 'qwen-vl', prompt: 'resuma', answer: 'ok',
      images: ['data:image/png;base64,b25l', 'data:image/png;base64,dHdv']
    });
    assert.deepEqual(store.list()[0].images, [{ index: 0 }, { index: 1 }]);
    assert.equal(fs.readFileSync(store.imagePath('pages', 1), 'utf8'), 'two');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('clearing history removes its entries and capture files', () => {
  const directory = makeTempDir();
  try {
    const store = new HistoryStore(directory);
    store.save({
      id: 'capture-123', at: '2026-09-19T12:00:00.000Z', model: 'qwen-vl',
      prompt: 'x', answer: 'y', image: 'data:image/jpeg;base64,aGVsbG8='
    });

    store.clear();

    assert.deepEqual(store.list(), []);
    assert.equal(fs.existsSync(path.join(directory, 'images')), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
