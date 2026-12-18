(function () {
  const SERVER_ORIGIN = 'http://127.0.0.1:8787';
  const WS_ORIGIN = 'ws://127.0.0.1:8787';

  const statusDot = document.getElementById('statusDot');
  const statusEl = document.getElementById('status');
  const responseEl = document.getElementById('response');
  const thumbEl = document.getElementById('thumb');
  const closeBtn = document.getElementById('closeBtn');
  const contentEl = document.querySelector('.content');

  closeBtn.addEventListener('click', () => window.overlayAPI.close());

  window.overlayAPI.onScrollDown(() => {
    contentEl.scrollBy({ top: 90, behavior: 'smooth' });
  });

  window.overlayAPI.onScrollUp(() => {
    contentEl.scrollBy({ top: -90, behavior: 'smooth' });
  });

  marked.setOptions({ breaks: true, gfm: true });

  marked.use(markedKatex({ throwOnError: false, nonStandard: true }));

  function renderMarkdown(rawText) {
    const html = marked.parse(rawText || '');
    return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
  }

  function highlightCode() {
    responseEl.querySelectorAll('pre code').forEach((block) => hljs.highlightElement(block));
  }

  let rawText = '';
  let renderPending = false;

  function scheduleRender() {
    if (renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => {
      renderPending = false;
      renderNow();
    });
  }

  function renderNow() {
    responseEl.innerHTML = renderMarkdown(rawText);
    highlightCode();
  }

  let ws = null;
  let currentId = null;
  let sequenceId = null;
  let sequencePageCount = 0;

  async function getToken() {
    const res = await fetch(`${SERVER_ORIGIN}/token`);
    if (!res.ok) throw new Error('Local server unavailable.');
    return (await res.json()).token;
  }

  async function connect() {
    let token;
    try {
      token = await getToken();
    } catch {
      statusEl.textContent = 'Waiting for server…';
      setTimeout(connect, 3000);
      return;
    }

    ws = new WebSocket(`${WS_ORIGIN}/ws?role=overlay&token=${encodeURIComponent(token)}`);

    ws.addEventListener('open', () => statusDot.classList.add('live'));

    ws.addEventListener('close', () => {
      statusDot.classList.remove('live');
      setTimeout(connect, 2000);
    });

    ws.addEventListener('error', () => ws.close());

    ws.addEventListener('message', (ev) => handleMessage(JSON.parse(ev.data)));
  }

  function triggerCapture() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);

    currentId = id;
    rawText = '';
    responseEl.innerHTML = '';
    statusEl.textContent = 'Capturing…';
    ws.send(JSON.stringify({ type: 'capture', id }));
  }

  window.overlayAPI.onTriggerCapture(triggerCapture);

  function addSequencePage() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    sequenceId ||= `seq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const id = `${sequenceId}-${sequencePageCount + 1}`;
    statusEl.textContent = 'Saving page…';
    ws.send(JSON.stringify({ type: 'sequence-add', id, sequenceId }));
  }

  function analyzeSequence() {
    if (!sequenceId || !sequencePageCount) return triggerCapture();
    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    currentId = id;
    statusEl.textContent = `Sending pages (${sequencePageCount})…`;
    ws.send(JSON.stringify({ type: 'sequence-analyze', id, sequenceId }));
    sequenceId = null;
    sequencePageCount = 0;
  }

  window.overlayAPI.onTriggerSequenceAdd(addSequencePage);
  window.overlayAPI.onTriggerSequenceAnalyze(analyzeSequence);

  function handleMessage(msg) {
    if (msg.type === 'source-status') return;
    if (msg.type === 'sequence-updated') {
      sequencePageCount = msg.pageCount;
      statusEl.textContent = `Pages saved: ${sequencePageCount}. Press Ctrl+Shift+G to send.`;
      return;
    }

    if (msg.type === 'preview') {
      currentId = msg.id;
      rawText = '';
      responseEl.innerHTML = '';
      thumbEl.src = msg.image;
      thumbEl.classList.remove('hidden');
      statusEl.textContent = 'Captured · joining queue…';
      return;
    }

    if (msg.id !== currentId) return;

    if (msg.type === 'queued') {
      statusEl.textContent = msg.position === 1 ? 'Next in queue…' : `Queued (${msg.position}/${msg.total})`;
    } else if (msg.type === 'analyzing') {
      statusEl.textContent = 'Analyzing…';
    } else if (msg.type === 'retry') {
      statusEl.textContent = `Retrying (${msg.nextAttempt}/${msg.maxAttempts})…`;
    } else if (msg.type === 'token') {
      statusEl.textContent = '';
      rawText += msg.text;
      scheduleRender();
    } else if (msg.type === 'done') {
      statusEl.textContent = '';
      renderNow();
    } else if (msg.type === 'stopped') {
      statusEl.textContent = 'Stopped';
      renderNow();
    } else if (msg.type === 'error') {
      statusEl.textContent = '';
      responseEl.textContent = '⚠ ' + msg.message;
    }
  }

  connect();
})();
