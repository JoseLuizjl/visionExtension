(function () {
  const params = new URLSearchParams(location.search);
  let token = params.get('token') || localStorage.getItem('token');
  if (params.get('token')) {
    localStorage.setItem('token', params.get('token'));
    history.replaceState({}, '', location.pathname);
  }
  if (!token) {
    document.body.innerHTML =
      '<p style="padding:2rem;font-family:sans-serif">Missing token. Open the link printed by the server.</p>';
    return;
  }

  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  const modelSelect = document.getElementById('modelSelect');
  const qualitySelect = document.getElementById('qualitySelect');
  const refreshModels = document.getElementById('refreshModels');
  const connectChatGPT = document.getElementById('connectChatGPT');
  const promptInput = document.getElementById('promptInput');
  const captureBtn = document.getElementById('captureBtn');
  const stopBtn = document.getElementById('stopBtn');
  const stack = document.getElementById('stack');
  const clearAll = document.getElementById('clearAll');
  const memoryCount = document.getElementById('memoryCount');
  const clearMemory = document.getElementById('clearMemory');
  const lastPreview = document.getElementById('lastPreview');
  const lastPreviewImg = document.getElementById('lastPreviewImg');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const toast = document.getElementById('toast');
  const addPageBtn = document.getElementById('addPageBtn');
  const analyzeSequenceBtn = document.getElementById('analyzeSequenceBtn');
  const discardSequenceBtn = document.getElementById('discardSequenceBtn');
  const sequenceStatus = document.getElementById('sequenceStatus');
  const sequencePages = document.getElementById('sequencePages');

  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  let ws;
  let sourceConnected = false;
  const cards = new Map();
  let activeId = null;
  let toastTimer = null;
  let sequenceId = null;
  let sequencePageCount = 0;

  function updateStopButton() {
    stopBtn.disabled = !activeId;
  }

  function updateMemoryStatus(count) {
    const total = Number(count) || 0;
    memoryCount.textContent = `History · ${total} result${total === 1 ? '' : 's'}`;
    clearMemory.disabled = total === 0;
  }

  marked.setOptions({ breaks: true, gfm: true });

  marked.use(markedKatex({ throwOnError: false, nonStandard: true }));

  function renderMarkdown(rawText) {
    const html = marked.parse(rawText || '');
    return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
  }

  function highlightCode(container) {
    container.querySelectorAll('pre code').forEach((block) => hljs.highlightElement(block));
  }

  function scheduleRender(card) {
    if (card._renderPending) return;
    card._renderPending = true;
    requestAnimationFrame(() => {
      card._renderPending = false;
      renderCardNow(card);
    });
  }

  function renderCardNow(card) {
    const respEl = card.querySelector('.response');
    respEl.innerHTML = renderMarkdown(card._rawText);
    highlightCode(respEl);
  }

  function connectWS() {
    ws = new WebSocket(`${wsProto}://${location.host}/ws?role=viewer&token=${encodeURIComponent(token)}`);
    ws.addEventListener('open', () => setConn(true));
    ws.addEventListener('close', () => {
      setConn(false);
      setTimeout(connectWS, 2000);
    });
    ws.addEventListener('error', () => ws.close());
    ws.addEventListener('message', (ev) => handleMessage(JSON.parse(ev.data)));
  }

  function setConn(open) {
    statusText.textContent = open
      ? sourceConnected
        ? 'Screen connected'
        : 'Waiting for screen…'
      : 'Server offline';
    statusDot.classList.toggle('live', open && sourceConnected);
  }

  function handleMessage(msg) {
    if (msg.type === 'source-status') {
      sourceConnected = msg.connected;
      setConn(ws.readyState === WebSocket.OPEN);
    } else if (msg.type === 'history-status') {
      updateMemoryStatus(msg.count);
    } else if (msg.type === 'preview') {
      onPreview(msg.id, msg.image);
    } else if (msg.type === 'sequence-updated') {
      onSequenceUpdated(msg);
    } else if (msg.type === 'queued') {
      onQueued(msg.id, msg.position, msg.total);
    } else if (msg.type === 'analyzing') {
      onAnalyzing(msg.id);
    } else if (msg.type === 'retry') {
      onRetry(msg.id, msg.nextAttempt, msg.maxAttempts, msg.delayMs, msg.message);
    } else if (msg.type === 'token') {
      onToken(msg.id, msg.text);
    } else if (msg.type === 'done') {
      onDone(msg.id, msg.timing);
    } else if (msg.type === 'error') {
      onError(msg.id, msg.message);
    } else if (msg.type === 'stopped') {
      onStopped(msg.id);
    }
  }

  async function loadModels() {
    const savedModel = localStorage.getItem('preferred_model');
    const selectedModel = modelSelect.value || savedModel;
    modelSelect.innerHTML = '<option>Loading…</option>';
    try {
      const res = await fetch(`/api/models?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      const models = data.models || [];
      if (models.length === 0) {
        modelSelect.innerHTML = '<option value="">No models found</option>';
        return;
      }

      models.sort((a, b) => {
        const scoreA = (a.isVision ? 2 : 0) + (a.isVision && !a.isCloud ? 1 : 0);
        const scoreB = (b.isVision ? 2 : 0) + (b.isVision && !b.isCloud ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.name.localeCompare(b.name);
      });

      modelSelect.innerHTML = '';
      let hasSelected = false;
      for (const m of models) {
        const opt = document.createElement('option');
        opt.value = m.name;
        if (m.name === selectedModel) {
          opt.selected = true;
          hasSelected = true;
        }
        if (m.label) {
          opt.textContent = m.label;
        } else if (m.isVision) {
          opt.textContent = m.isCloud ? `${m.name} (cloud vision)` : `${m.name} (local vision)`;
        } else {
          opt.textContent = m.isCloud ? `${m.name} (cloud)` : m.name;
        }
        modelSelect.appendChild(opt);
      }

      if (!hasSelected && modelSelect.options.length > 0) {
        modelSelect.options[0].selected = true;
      }
      if (modelSelect.value) {
        localStorage.setItem('preferred_model', modelSelect.value);
      }
    } catch (err) {
      modelSelect.innerHTML = '<option value="">Could not load models</option>';
    }
  }

  async function loadChatGPTStatus() {
    try {
      const res = await fetch(`/api/openai/status?token=${encodeURIComponent(token)}`);
      const status = await res.json();
      if (!status.installed) {
        connectChatGPT.textContent = 'Codex missing';
        connectChatGPT.disabled = true;
      } else if (status.authenticated) {
        connectChatGPT.textContent = 'ChatGPT connected';
        connectChatGPT.disabled = false;
      } else if (status.loginInProgress) {
        connectChatGPT.textContent = 'Finish in browser';
        connectChatGPT.disabled = true;
      } else {
        connectChatGPT.textContent = 'Sign in to ChatGPT';
        connectChatGPT.disabled = false;
      }
      return status;
    } catch {
      connectChatGPT.textContent = 'ChatGPT unavailable';
      connectChatGPT.disabled = true;
      return null;
    }
  }

  async function connectWithChatGPT() {
    connectChatGPT.disabled = true;
    try {
      const res = await fetch(`/api/openai/login?token=${encodeURIComponent(token)}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start sign-in.');
      if (data.alreadyConnected) return showToast('ChatGPT is already connected.');
      showToast('Finish signing in to ChatGPT in your browser.');
      const startedAt = Date.now();
      const poll = setInterval(async () => {
        const status = await loadChatGPTStatus();
        if (status?.authenticated) {
          clearInterval(poll);
          showToast('ChatGPT connected. Models refreshed.');
          loadModels();
        } else if (Date.now() - startedAt > 180_000) {
          clearInterval(poll);
          loadChatGPTStatus();
        }
      }, 1500);
    } catch (err) {
      showToast(err.message, true);
      loadChatGPTStatus();
    }
  }

  function newCard(id) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-top">
        <img class="thumb" alt="Tap to copy capture" role="button" tabindex="0"
          title="Tap to copy image" />
        <div class="meta">
          <div class="model"></div>
          <div class="time"></div>
        </div>
        <div class="card-actions">
          <button class="download" disabled title="Download image">⇩</button>
          <button class="del" title="Hide result">🗑</button>
        </div>
      </div>
      <div class="prompt"></div>
      <div class="card-status"></div>
      <div class="response"></div>
    `;
    card.querySelector('.del').addEventListener('click', () => {
      card.remove();
      cards.delete(id);

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'cancel', id }));
      }
      if (id === activeId) { activeId = null; updateStopButton(); }
    });
    const thumb = card.querySelector('.thumb');
    thumb.addEventListener('click', () => copyCaptureImage(card._imageUrl || fullImageUrl(id), thumb.src, thumb));
    thumb.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      copyCaptureImage(card._imageUrl || fullImageUrl(id), thumb.src, thumb);
    });
    card.querySelector('.download').addEventListener('click', () => downloadCapture(id));
    card._rawText = '';
    stack.prepend(card);
    return card;
  }

  function onPreview(id, image) {
    const card = newCard(id);
    card.querySelector('.thumb').src = image;
    card.querySelector('.model').textContent = modelSelect.value;
    card.querySelector('.time').textContent = new Date().toLocaleTimeString();
    card.querySelector('.prompt').textContent = promptInput.value || '(no prompt)';
    card.querySelector('.card-status').textContent = 'Captured · joining queue…';
    cards.set(id, card);
    lastPreviewImg.src = image;
    lastPreviewImg.dataset.captureId = id;
    lastPreview.classList.remove('hidden');
  }

  function updateSequenceControls() {
    analyzeSequenceBtn.disabled = sequencePageCount === 0;
    discardSequenceBtn.disabled = sequencePageCount === 0;
    addPageBtn.disabled = sequencePageCount >= 6;
    sequenceStatus.textContent = sequencePageCount
      ? (sequencePageCount >= 6 ? 'Six pages added. Analyze or discard them to continue.' : `Pages added: ${sequencePageCount}. Scroll and add the next page.`)
      : 'No pages added';
  }

  function onSequenceUpdated(msg) {
    sequencePageCount = msg.pageCount;
    sequencePages.innerHTML = '';
    (msg.thumbs || []).forEach((src, index) => {
      const image = document.createElement('img');
      image.src = src; image.alt = `Page ${index + 1}`; sequencePages.append(image);
    });
    updateSequenceControls();
  }

  function resetSequence() {
    sequenceId = null; sequencePageCount = 0; sequencePages.innerHTML = ''; updateSequenceControls();
  }

  function addHistoryCard(entry) {
    if (cards.has(entry.id)) return;
    const card = newCard(entry.id);
    card._imageUrl = historyImageUrl(entry.id);
    card._rawText = entry.answer || '';
    card.querySelector('.thumb').src = card._imageUrl;
    card.querySelector('.model').textContent = entry.model || '(unknown model)';
    card.querySelector('.time').textContent = new Date(entry.at).toLocaleString();
    card.querySelector('.prompt').textContent = entry.prompt || '(no prompt)';
    card.querySelector('.card-status').textContent = 'Saved to history';
    card.querySelector('.download').disabled = false;
    (entry.images || []).slice(1).forEach(({ index }) => {
      const image = document.createElement('img');
      image.className = 'thumb';
      image.src = historyImageUrl(entry.id, index);
      image.alt = `Page ${index + 1} · tap to copy`;
      image.addEventListener('click', () => copyCaptureImage(image.src, image.src, image));
      card.querySelector('.card-top').insertBefore(image, card.querySelector('.card-actions'));
      const download = document.createElement('button');
      download.className = 'download'; download.title = `Download page ${index + 1}`; download.textContent = `⇩${index + 1}`;
      download.addEventListener('click', () => downloadCapture(entry.id, index));
      card.querySelector('.card-actions').prepend(download);
    });
    cards.set(entry.id, card);
    renderCardNow(card);
  }

  async function loadHistory() {
    const res = await fetch(`/api/history?token=${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load history');
    updateMemoryStatus(data.count);
    [...(data.entries || [])].reverse().forEach(addHistoryCard);
  }

  function onQueued(id, position, total) {
    const card = cards.get(id);
    if (!card) return;
    card.querySelector('.card-status').textContent =
      position === 1 ? 'Next in queue…' : `Queued (${position}/${total})`;
  }

  function onAnalyzing(id) {
    activeId = id;
    updateStopButton();
    const card = cards.get(id);
    if (!card) return;
    card.querySelector('.card-status').textContent = 'Analyzing…';
  }

  function onRetry(id, nextAttempt, maxAttempts, delayMs, message) {
    const card = cards.get(id);
    if (!card) return;
    const waitTime = delayMs ? ` in ${Math.round(delayMs / 1000)}s` : '';
    const desc = message || 'Server busy · retrying';
    card.querySelector('.card-status').textContent =
      `${desc}${waitTime} (${nextAttempt}/${maxAttempts})…`;
  }

  function onToken(id, text) {
    const card = cards.get(id);
    if (!card) return;
    const statusEl = card.querySelector('.card-status');
    if (statusEl.textContent) statusEl.textContent = '';
    card._rawText += text;
    scheduleRender(card);
  }

  function onDone(id, timing) {
    if (id === activeId) { activeId = null; updateStopButton(); }
    const card = cards.get(id);
    if (!card) return;
    card._imageUrl = historyImageUrl(id);
    card.querySelector('.download').disabled = false;

    renderCardNow(card);
    const statusEl = card.querySelector('.card-status');
    if (!timing) {
      statusEl.textContent = '';
      return;
    }
    const parts = [`${(timing.totalMs / 1000).toFixed(1)}s`];
    if (timing.imageMs) parts.push(`image ${(timing.imageMs / 1000).toFixed(1)}s`);
    if (timing.tokensPerSec) parts.push(`${timing.tokensPerSec} tok/s`);
    statusEl.textContent = parts.join(' · ');
    statusEl.classList.add('timing');
  }

  function onError(id, message) {
    if (id === activeId) { activeId = null; updateStopButton(); }
    const card = cards.get(id);
    if (card) {
      card.querySelector('.card-status').textContent = '';
      card.querySelector('.response').textContent = '⚠ ' + message;
    } else {
      alert(message);
    }
  }

  function onStopped(id) {
    if (id === activeId) { activeId = null; updateStopButton(); }
    const card = cards.get(id);
    if (!card) return;
    renderCardNow(card);
    card.querySelector('.card-status').textContent = 'Stopped';
  }

  function showToast(message, isError) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', !!isError);
    toast.classList.remove('hidden');
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 2600);
  }

  function fullImageUrl(id) {
    return `/api/image/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`;
  }

  function historyImageUrl(id, pageIndex = 0) {
    const pagePath = pageIndex ? `/${pageIndex}` : '';
    return `/api/history/${encodeURIComponent(id)}/image${pagePath}?token=${encodeURIComponent(token)}`;
  }

  function downloadCapture(id, pageIndex = 0) {
    const link = document.createElement('a');
    link.href = historyImageUrl(id, pageIndex);
    link.download = `capture-${id}-${pageIndex + 1}.png`;
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function toPng(blob) {
    if (blob.type === 'image/png') return blob;

    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();

    return new Promise((resolve, reject) => {
      canvas.toBlob((png) => png ? resolve(png) : reject(new Error('Could not convert image.')), 'image/png');
    });
  }

  async function copyCaptureImage(imageUrl, thumbSrc, trigger) {
    if (!HistoryUtils.canCopyImage(imageUrl, trigger.classList.contains('copying'))) return;
    trigger.classList.add('copying');
    showToast('Copying image…');

    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('Clipboard unavailable');
      }

      const png = fetch(imageUrl).then(async (res) => {
        if (!res.ok) throw new Error('Image unavailable');
        return toPng(await res.blob());
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      showToast('Image copied');
    } catch (err) {

      openLightbox(imageUrl, thumbSrc);
      showToast('Press and hold the image to copy', true);
    } finally {
      trigger.classList.remove('copying');
    }
  }

  function openLightbox(imageUrl, thumbSrc) {
    lightboxImg.src = thumbSrc;
    lightbox.classList.remove('hidden');
    const full = new Image();
    full.onload = () => {
      if (!lightbox.classList.contains('hidden')) lightboxImg.src = full.src;
    };
    full.src = imageUrl;
  }
  lightbox.addEventListener('click', () => lightbox.classList.add('hidden'));

  lastPreviewImg.addEventListener('click', () => {
    copyCaptureImage(fullImageUrl(lastPreviewImg.dataset.captureId), lastPreviewImg.src, lastPreviewImg);
  });
  lastPreviewImg.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    copyCaptureImage(fullImageUrl(lastPreviewImg.dataset.captureId), lastPreviewImg.src, lastPreviewImg);
  });

  addPageBtn.addEventListener('click', () => {
    if (!sourceConnected || !modelSelect.value) return showToast('Connect a screen and select a model', true);
    sequenceId ||= `seq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    ws.send(JSON.stringify({ type: 'sequence-add', id: `${sequenceId}-${sequencePageCount + 1}`, sequenceId, maxDim: Number(qualitySelect.value) }));
  });

  analyzeSequenceBtn.addEventListener('click', () => {
    if (!sequenceId || !sequencePageCount) return;
    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    ws.send(JSON.stringify({ type: 'sequence-analyze', id, sequenceId, prompt: promptInput.value, model: modelSelect.value }));
    resetSequence();
  });

  discardSequenceBtn.addEventListener('click', () => {
    if (sequenceId && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'sequence-discard', sequenceId }));
    resetSequence();
  });

  captureBtn.addEventListener('click', () => {
    if (!sourceConnected) {
      alert('Open the extension on your computer and share your screen.');
      return;
    }
    if (!modelSelect.value) {
      alert('Select a model.');
      return;
    }
    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    ws.send(JSON.stringify({
      type: 'capture',
      id,
      prompt: promptInput.value,
      model: modelSelect.value,
      maxDim: Number(qualitySelect.value)
    }));
  });

  clearAll.addEventListener('click', () => {
    if (stack.children.length === 0) return;
    if (confirm('Hide all results? Saved history stays available.')) {
      stack.innerHTML = '';
      cards.clear();
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'cancel-all' }));
      }
      activeId = null;
      updateStopButton();
    }
  });

  clearMemory.addEventListener('click', async () => {
    if (!confirm('Permanently delete all images, prompts and answers? This cannot be undone.')) return;
    clearMemory.disabled = true;
    try {
      const res = await fetch(`/api/history?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      updateMemoryStatus(0);
      stack.innerHTML = '';
      cards.clear();
      showToast('History deleted');
    } catch {
      clearMemory.disabled = false;
      showToast('Could not delete history', true);
    }
  });

  stopBtn.addEventListener('click', () => {
    if (!activeId) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'cancel', id: activeId }));
    }
  });

  refreshModels.addEventListener('click', loadModels);
  connectChatGPT.addEventListener('click', connectWithChatGPT);

  function preload() {
    if (!modelSelect.value) return;
    fetch(`/api/preload?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelSelect.value })
    }).catch(() => {});
  }
  modelSelect.addEventListener('change', () => {
    if (modelSelect.value) {
      localStorage.setItem('preferred_model', modelSelect.value);
    }
    preload();
  });

  loadChatGPTStatus();
  loadModels().then(preload);
  loadHistory().catch(() => showToast('Could not load history', true));
  connectWS();
})();
