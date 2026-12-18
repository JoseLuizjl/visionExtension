const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const test = require('node:test');

const { HistoryStore } = require('../history-store');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((err) => err ? reject(err) : resolve(port));
    });
    server.on('error', reject);
  });
}

function startServer(port, historyDirectory) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), HISTORY_DIRECTORY: historyDirectory }
  });
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Server failed to start: ${output}`)), 5000);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('Server listening')) {
        clearTimeout(timeout);
        resolve(child);
      }
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited before startup (${code}): ${output}`));
    });
  });
}

test('lists persisted captures and serves each photo as a download', async (t) => {
  const historyDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-history-api-'));
  const store = new HistoryStore(historyDirectory);
  store.save({
    id: 'capture-123', at: '2026-09-19T12:00:00.000Z', model: 'qwen-vl',
    prompt: 'Read the title', answer: 'The title is History.',
    image: 'data:image/png;base64,aGVsbG8='
  });
  const port = await getFreePort();
  const child = await startServer(port, historyDirectory);
  t.after(() => {
    child.kill();
    fs.rmSync(historyDirectory, { recursive: true, force: true });
  });

  const tokenResponse = await fetch(`http://127.0.0.1:${port}/token`);
  assert.equal(tokenResponse.headers.get('cache-control'), 'no-store');
  const { token } = await tokenResponse.json();
  const unauthorized = await fetch(`http://127.0.0.1:${port}/api/history`);
  assert.equal(unauthorized.status, 401);
  const historyResponse = await fetch(`http://127.0.0.1:${port}/api/history?token=${encodeURIComponent(token)}`);
  assert.equal(historyResponse.headers.get('cache-control'), 'no-store');
  assert.equal(historyResponse.status, 200);
  assert.deepEqual(await historyResponse.json(), {
    count: 1,
    entries: [{
      id: 'capture-123', at: '2026-09-19T12:00:00.000Z', model: 'qwen-vl',
      prompt: 'Read the title', answer: 'The title is History.', images: [{ index: 0 }]
    }]
  });

  const imageResponse = await fetch(`http://127.0.0.1:${port}/api/history/capture-123/image?token=${encodeURIComponent(token)}`);
  assert.match(imageResponse.headers.get('cache-control'), /no-store/);
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-disposition'), 'attachment; filename="capture-123.png"');
  assert.equal(await imageResponse.text(), 'hello');
});
