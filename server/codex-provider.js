const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CODEX_MODEL_PREFIX = 'chatgpt:';
const CODEX_MODELS = [
  { name: `${CODEX_MODEL_PREFIX}gpt-5.5`, label: 'ChatGPT · GPT-5.5', isVision: true },
  { name: `${CODEX_MODEL_PREFIX}gpt-5.6`, label: 'ChatGPT · GPT-5.6', isVision: true },
  { name: `${CODEX_MODEL_PREFIX}gpt-6-astra`, label: 'ChatGPT · GPT-6 Astra', isVision: true }
];

function isCodexModel(model) {
  return typeof model === 'string' && model.startsWith(CODEX_MODEL_PREFIX);
}

function cliModelName(model) {
  if (!isCodexModel(model)) throw new Error('Modelo ChatGPT inválido.');
  return model.slice(CODEX_MODEL_PREFIX.length);
}

function getCodexExecutable() {
  return process.env.CODEX_CLI_PATH || 'codex';
}

function inspectCodexLogin() {
  try {
    const result = spawnSync(getCodexExecutable(), ['login', 'status'], {
      encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024
    });
    if (result.error && result.error.code === 'ENOENT') return { installed: false, authenticated: false, method: 'none' };
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.status === 0 && /Logged in using ChatGPT/i.test(output)) {
      return { installed: true, authenticated: true, method: 'chatgpt' };
    }
    if (result.status === 0 && /API key/i.test(output)) {
      return { installed: true, authenticated: false, method: 'api-key' };
    }
    return { installed: result.error?.code !== 'ENOENT', authenticated: false, method: 'none' };
  } catch {
    return { installed: false, authenticated: false, method: 'none' };
  }
}

function makeCodexArgs({ model, imagePaths, prompt, outputPath }) {
  return [
    'exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config',
    '--sandbox', 'read-only',
    '--model', cliModelName(model), '--image', ...imagePaths,
    '--output-last-message', outputPath, '--color', 'never', prompt
  ];
}

function imageBuffer(image, index) {
  const match = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
  if (!match) throw new Error(`Imagem ${index + 1} tem formato inválido.`);
  return { extension: match[2] === 'jpeg' ? 'jpg' : match[2], buffer: Buffer.from(match[3], 'base64') };
}

function runCodexAnalysis({ model, images, prompt, signal }) {
  return new Promise((resolve, reject) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-codex-'));
    const outputPath = path.join(directory, 'answer.txt');
    let child;
    let settled = false;
    let output = '';
    let errors = '';

    const cleanup = () => fs.rmSync(directory, { recursive: true, force: true });
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };

    try {
      const imagePaths = images.map((image, index) => {
        const decoded = imageBuffer(image, index);
        const filePath = path.join(directory, `page-${index + 1}.${decoded.extension}`);
        fs.writeFileSync(filePath, decoded.buffer);
        return filePath;
      });
      const args = makeCodexArgs({ model, imagePaths, prompt, outputPath });
      child = spawn(getCodexExecutable(), args, {
        cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      finish(() => reject(err));
      return;
    }

    const abort = () => {
      child.kill();
      finish(() => reject(Object.assign(new Error('Análise cancelada.'), { name: 'AbortError' })));
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });

    child.stdout.on('data', (chunk) => { output = (output + chunk).slice(-8_000); });
    child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-8_000); });
    child.once('error', (err) => finish(() => reject(err)));
    child.once('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (settled) return;
      const answer = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8').trim() : '';
      if (code === 0 && answer) return finish(() => resolve(answer));
      const detail = (errors || output || `Codex encerrou com código ${code}.`).trim();
      finish(() => reject(new Error(detail.slice(-2_000))));
    });
  });
}

function startCodexLogin(onFinished) {
  const child = spawn(getCodexExecutable(), ['login'], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  const append = (chunk) => { output = (output + chunk).slice(-4_000); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.once('error', (err) => onFinished({ ok: false, message: err.code === 'ENOENT' ? 'Codex CLI não está instalado.' : err.message }));
  child.once('close', (code) => {
    if (code === 0) return onFinished({ ok: true });
    onFinished({ ok: false, message: output.trim().slice(-1_000) || `Login do Codex encerrou com código ${code}.` });
  });
  return child;
}

module.exports = {
  CODEX_MODELS, isCodexModel, cliModelName, inspectCodexLogin,
  makeCodexArgs, runCodexAnalysis, startCodexLogin
};
