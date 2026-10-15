(function () {
  const params = new URLSearchParams(location.search);
  let token = params.get('token') || localStorage.getItem('token');
  if (params.get('token')) {
    localStorage.setItem('token', params.get('token'));
    history.replaceState({}, '', location.pathname);
  }
  if (!token) {
    document.body.innerHTML =
      '<p style="padding:2rem;font-family:sans-serif">Token ausente. Abra o link mostrado no console do servidor (npm start).</p>';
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
  const cards = new Map(); // id -> card element
  let activeId = null; // id do card que está "Analisando…" agora — é o que o botão Parar afeta
  let toastTimer = null;
  let sequenceId = null;
  let sequencePageCount = 0;

  function updateStopButton() {
    stopBtn.disabled = !activeId;
  }

  function updateMemoryStatus(count) {
    const total = Number(count) || 0;
    memoryCount.textContent = `Histórico salvo · ${total} ${total === 1 ? 'análise' : 'análises'}`;
    clearMemory.disabled = total === 0;
  }

  // Só um newline vira <br> como as pessoas esperam de um chat, não a regra
  // rígida do Markdown puro (que exige duas quebras de linha).
  marked.setOptions({ breaks: true, gfm: true });
  // Modelos costumam responder fórmulas em LaTeX ($...$ e $$...$$) — sem
  // isso elas aparecem como texto cru com barras invertidas soltas.
  // nonStandard: a regra padrão só reconhece o fechamento de "$...$" antes de
  // espaço/pontuação específica — "$-5$)" (comum em intervalos matemáticos)
  // ficava sem converter porque ")" não está nessa lista.
  marked.use(markedKatex({ throwOnError: false, nonStandard: true }));

  // O texto vem de uma IA — sanitiza antes de jogar como innerHTML (a imagem
  // capturada pode conter texto malicioso que o modelo transcreve de volta).
  function renderMarkdown(rawText) {
    const html = marked.parse(rawText || '');
    return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
  }

  function highlightCode(container) {
    container.querySelectorAll('pre code').forEach((block) => hljs.highlightElement(block));
  }

  // Reparsear markdown inteiro a cada token chegaria a dezenas de vezes por
  // segundo; agrupa tudo que chega no mesmo frame num único render.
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
        ? 'Página A conectada'
        : 'Aguardando Página A…'
      : 'sem conexão com o servidor';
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
    modelSelect.innerHTML = '<option>carregando…</option>';
    try {
      const res = await fetch(`/api/models?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'erro');
      const models = data.models || [];
      if (models.length === 0) {
        modelSelect.innerHTML = '<option value="">nenhum modelo encontrado</option>';
        return;
      }
      // Prioridade de ordenação:
      // 1. Visão local (não é nuvem)
      // 2. Visão em nuvem (:cloud)
      // 3. Modelos sem visão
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
          opt.textContent = m.isCloud ? `${m.name} (visão nuvem)` : `${m.name} (visão local)`;
        } else {
          opt.textContent = m.isCloud ? `${m.name} (nuvem)` : m.name;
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
      modelSelect.innerHTML = '<option value="">erro ao carregar modelos</option>';
    }
  }

  async function loadChatGPTStatus() {
    try {
      const res = await fetch(`/api/openai/status?token=${encodeURIComponent(token)}`);
      const status = await res.json();
      if (!status.installed) {
        connectChatGPT.textContent = 'Codex ausente';
        connectChatGPT.disabled = true;
      } else if (status.authenticated) {
        connectChatGPT.textContent = 'ChatGPT conectado';
        connectChatGPT.disabled = false;
      } else if (status.loginInProgress) {
        connectChatGPT.textContent = 'Conclua no navegador';
        connectChatGPT.disabled = true;
      } else {
        connectChatGPT.textContent = 'Entrar ChatGPT';
        connectChatGPT.disabled = false;
      }
      return status;
    } catch {
      connectChatGPT.textContent = 'ChatGPT indisponível';
      connectChatGPT.disabled = true;
      return null;
    }
  }

  async function connectWithChatGPT() {
    connectChatGPT.disabled = true;
    try {
      const res = await fetch(`/api/openai/login?token=${encodeURIComponent(token)}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Não foi possível iniciar o login.');
      if (data.alreadyConnected) return showToast('ChatGPT já está conectado.');
      showToast('Conclua o login do ChatGPT no navegador.');
      const startedAt = Date.now();
      const poll = setInterval(async () => {
        const status = await loadChatGPTStatus();
        if (status?.authenticated) {
          clearInterval(poll);
          showToast('ChatGPT conectado. Modelos atualizados.');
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
        <img class="thumb" alt="Captura — toque para copiar" role="button" tabindex="0"
          title="Toque para copiar a imagem" />
        <div class="meta">
          <div class="model"></div>
          <div class="time"></div>
        </div>
        <div class="card-actions">
          <button class="download" disabled title="Baixar foto">⇩</button>
          <button class="del" title="Ocultar desta tela">🗑</button>
        </div>
      </div>
      <div class="prompt"></div>
      <div class="card-status"></div>
      <div class="response"></div>
    `;
    card.querySelector('.del').addEventListener('click', () => {
      card.remove();
      cards.delete(id);
      // Avisa o servidor: se ainda estava na fila, tira de lá; se era o que
      // estava rodando agora, aborta e deixa a fila seguir pro próximo.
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
    card.querySelector('.prompt').textContent = promptInput.value || '(sem prompt)';
    card.querySelector('.card-status').textContent = 'Capturado — entrando na fila…';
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
      ? (sequencePageCount >= 6 ? 'Limite de 6 páginas atingido. Analise a sequência ou descarte-a.' : `${sequencePageCount} ${sequencePageCount === 1 ? 'página adicionada' : 'páginas adicionadas'} — role e adicione a próxima.`)
      : 'Sequência vazia';
  }

  function onSequenceUpdated(msg) {
    sequencePageCount = msg.pageCount;
    sequencePages.innerHTML = '';
    (msg.thumbs || []).forEach((src, index) => {
      const image = document.createElement('img');
      image.src = src; image.alt = `Página ${index + 1}`; sequencePages.append(image);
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
    card.querySelector('.model').textContent = entry.model || '(modelo não informado)';
    card.querySelector('.time').textContent = new Date(entry.at).toLocaleString();
    card.querySelector('.prompt').textContent = entry.prompt || '(sem prompt)';
    card.querySelector('.card-status').textContent = 'Salvo no histórico';
    card.querySelector('.download').disabled = false;
    (entry.images || []).slice(1).forEach(({ index }) => {
      const image = document.createElement('img');
      image.className = 'thumb';
      image.src = historyImageUrl(entry.id, index);
      image.alt = `Página ${index + 1} — toque para copiar`;
      image.addEventListener('click', () => copyCaptureImage(image.src, image.src, image));
      card.querySelector('.card-top').insertBefore(image, card.querySelector('.card-actions'));
      const download = document.createElement('button');
      download.className = 'download'; download.title = `Baixar página ${index + 1}`; download.textContent = `⇩${index + 1}`;
      download.addEventListener('click', () => downloadCapture(entry.id, index));
      card.querySelector('.card-actions').prepend(download);
    });
    cards.set(entry.id, card);
    renderCardNow(card);
  }

  async function loadHistory() {
    const res = await fetch(`/api/history?token=${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar o histórico');
    updateMemoryStatus(data.count);
    [...(data.entries || [])].reverse().forEach(addHistoryCard);
  }

  function onQueued(id, position, total) {
    const card = cards.get(id);
    if (!card) return;
    card.querySelector('.card-status').textContent =
      position === 1 ? 'Próxima da fila…' : `Na fila (${position}/${total})`;
  }

  function onAnalyzing(id) {
    activeId = id;
    updateStopButton();
    const card = cards.get(id);
    if (!card) return;
    card.querySelector('.card-status').textContent = 'Analisando…';
  }

  function onRetry(id, nextAttempt, maxAttempts, delayMs, message) {
    const card = cards.get(id);
    if (!card) return;
    const espera = delayMs ? ` em ${Math.round(delayMs / 1000)}s` : '';
    const desc = message || 'Servidor ocupado — tentando de novo';
    card.querySelector('.card-status').textContent =
      `${desc}${espera} (${nextAttempt}/${maxAttempts})…`;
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
    // Render final e imediato (não agendado) — garante que o texto completo
    // apareça formatado mesmo que o último frame agendado ainda não tenha rodado.
    renderCardNow(card);
    const statusEl = card.querySelector('.card-status');
    if (!timing) {
      statusEl.textContent = '';
      return;
    }
    const parts = [`${(timing.totalMs / 1000).toFixed(1)}s`];
    if (timing.imageMs) parts.push(`imagem ${(timing.imageMs / 1000).toFixed(1)}s`);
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

  // Servidor confirmando que abortou a análise (botão Parar, ou o card foi
  // apagado enquanto estava rodando). Mantém o que já tinha sido gerado.
  function onStopped(id) {
    if (id === activeId) { activeId = null; updateStopButton(); }
    const card = cards.get(id);
    if (!card) return;
    renderCardNow(card);
    card.querySelector('.card-status').textContent = '⏹ Interrompido';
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
    link.download = `captura-${id}-${pageIndex + 1}.png`;
    document.body.append(link);
    link.click();
    link.remove();
  }

  // A escrita de imagens no clipboard aceita PNG de forma consistente. A
  // captura enviada à IA pode ter outro formato, então normalizamos antes de
  // copiar sem reduzir suas dimensões.
  async function toPng(blob) {
    if (blob.type === 'image/png') return blob;

    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();

    return new Promise((resolve, reject) => {
      canvas.toBlob((png) => png ? resolve(png) : reject(new Error('Não foi possível converter a imagem.')), 'image/png');
    });
  }

  async function copyCaptureImage(imageUrl, thumbSrc, trigger) {
    if (!HistoryUtils.canCopyImage(imageUrl, trigger.classList.contains('copying'))) return;
    trigger.classList.add('copying');
    showToast('Copiando imagem…');

    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('clipboard indisponível');
      }
      // O write começa ainda dentro do gesto de toque. Passar uma Promise ao
      // ClipboardItem evita que Safari/Chrome percam a autorização enquanto a
      // imagem completa é baixada e convertida.
      const png = fetch(imageUrl).then(async (res) => {
        if (!res.ok) throw new Error('imagem não disponível');
        return toPng(await res.blob());
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      showToast('Imagem copiada ✓');
    } catch (err) {
      // Navegadores móveis bloqueiam a API de clipboard em páginas HTTP da
      // rede local. Nesse caso abrimos a imagem cheia: pressionar e segurar
      // oferece a ação "Copiar imagem" do próprio navegador.
      openLightbox(imageUrl, thumbSrc);
      showToast('Pressione e segure a imagem para copiar', true);
    } finally {
      trigger.classList.remove('copying');
    }
  }

  // Mostra a miniatura na hora e troca pela imagem cheia quando ela chega.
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
    if (!sourceConnected || !modelSelect.value) return showToast('Conecte a Página A e selecione um modelo', true);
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
      alert('Página A não está conectada. Abra a extensão no PC e compartilhe a tela.');
      return;
    }
    if (!modelSelect.value) {
      alert('Selecione um modelo.');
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
    if (confirm('Apagar os cards? A memória da IA será mantida.')) {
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
    if (!confirm('Apagar definitivamente todas as fotos, prompts e respostas? Isso não pode ser desfeito.')) return;
    clearMemory.disabled = true;
    try {
      const res = await fetch(`/api/history?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('falha ao apagar');
      updateMemoryStatus(0);
      stack.innerHTML = '';
      cards.clear();
      showToast('Histórico apagado');
    } catch {
      clearMemory.disabled = false;
      showToast('Não foi possível apagar o histórico', true);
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

  // Deixa o modelo já carregado na RAM antes da primeira captura.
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
  loadHistory().catch(() => showToast('Não foi possível carregar o histórico', true));
  connectWS();
})();
