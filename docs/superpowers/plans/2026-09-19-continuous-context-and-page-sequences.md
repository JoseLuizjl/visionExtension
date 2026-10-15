# Conversa contínua e sequências de páginas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preservar o contexto de conversa entre capturas e permitir que várias fotos roladas sejam analisadas como uma única sequência verificável.

**Architecture:** O histórico passa a representar um turno com várias imagens, e um módulo puro monta o contexto textual de turnos anteriores sem reutilizar imagens velhas como evidência. Um controlador de sequência no servidor guarda páginas ainda não analisadas; quando o usuário escolhe analisar, ele cria uma única solicitação ao Ollama com as imagens ordenadas. A Página B controla a sequência e restaura turnos de uma ou mais fotos do histórico.

**Tech Stack:** Node.js 18+, Express, WebSocket (`ws`), JavaScript de navegador sem framework, `node:test`.

**Spec:** `docs/superpowers/specs/2026-09-19-continuous-context-and-page-sequences-design.md`

## Global Constraints

- Não adicionar dependências de produção nem enviar capturas para fora do servidor local.
- Manter compatibilidade com extensões Chrome/Chromium e Firefox.
- Limitar a sequência a 6 páginas e apresentar o limite na Página B.
- Preservar entradas antigas de uma imagem ao carregar o histórico.
- Só as imagens da sequência atual são evidência visual; turnos anteriores são contexto textual não verificável.
- A resposta deve indicar `[Página N]` para conclusões baseadas numa sequência e declarar ausência de evidência quando necessário.

## Review Focus

- Histórico antigo com apenas `imageFilename` deve aparecer como um turno de uma página e continuar baixável.
- Uma sequência com páginas em ordem 1, 2 e 3 deve chegar ao modelo e ao histórico exatamente nessa ordem.
- Uma sétima página não pode entrar silenciosamente na sequência; a interface deve informar o limite.
- Uma sequência descartada ou uma captura cancelada não pode criar turno persistido nem afetar o contexto posterior.
- Um novo pedido com palavras diferentes não pode anexar imagens de turnos antigos; somente texto selecionado por relevância pode acompanhá-lo.

---

### Task 1: Histórico de turnos com múltiplas imagens

**Files:**
- Modify: `server/history-store.js`
- Modify: `server/test/history-store.test.js`
- Modify: `server/test/history-api.test.js`

**Interfaces:**
- Consumes: data URLs `image/png`, `image/jpeg` ou `image/webp`.
- Produces: `HistoryStore.save({ id, at, model, prompt, answer, images })`, `HistoryStore.list()`, `HistoryStore.imagePath(id, pageIndex)` e `HistoryStore.clear()`.

- [ ] **Step 1: Write failing migration and ordering tests**

```js
test('loads a legacy one-image entry as a one-page turn', () => {
  writeLegacyIndex(directory, [{ id: 'old', imageFilename: 'old.png', answer: 'ok' }]);
  assert.equal(new HistoryStore(directory).list()[0].images.length, 1);
});

test('persists pages in capture order and exposes each image path', () => {
  store.save({ id: 'turn-1', at: '2026-09-19T12:00:00.000Z', model: 'vision', prompt: 'resuma', answer: 'ok', images: [png('one'), png('two')] });
  assert.deepEqual(store.list()[0].images, [{ index: 0 }, { index: 1 }]);
  assert.equal(fs.readFileSync(store.imagePath('turn-1', 1), 'utf8'), 'two');
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test server/test/history-store.test.js`

Expected: FAIL because legacy entries have no `images` list and `save` accepts only `image`.

- [ ] **Step 3: Implement a normalized multi-image index**

```js
normalizeEntry(entry) {
  const images = entry.images || (entry.imageFilename ? [{ filename: entry.imageFilename }] : []);
  return { ...entry, images: images.map((image) => typeof image === 'string' ? { filename: image } : image) };
}

imagePath(id, pageIndex = 0) {
  const image = this.entries.find((entry) => entry.id === id)?.images[pageIndex];
  return image ? path.join(this.imagesDirectory, image.filename) : null;
}
```

Write files as `${safeId}-${index + 1}.${extension}` and return public `images: [{ index: 0 }, ...]` without filesystem names.

- [ ] **Step 4: Extend the HTTP history test before adding routes**

```js
const secondImage = await fetch(`${base}/api/history/turn-1/image/1?token=${token}`);
assert.equal(secondImage.status, 200);
assert.equal(await secondImage.text(), 'two');
```

- [ ] **Step 5: Update `/api/history/:id/image/:pageIndex` and preserve page-zero compatibility**

```js
app.get('/api/history/:id/image/:pageIndex?', requireToken, (req, res) => {
  const imagePath = historyStore.imagePath(req.params.id, Number(req.params.pageIndex || 0));
  if (!imagePath) return res.status(404).json({ error: 'imagem não encontrada no histórico' });
  res.download(imagePath, path.basename(imagePath));
});
```

- [ ] **Step 6: Run focused storage and API tests**

Run: `node --test server/test/history-store.test.js server/test/history-api.test.js`

Expected: PASS, including legacy migration, image ordering, per-page download and clearing the image directory.

- [ ] **Step 7: Commit the independent storage change**

```bash
git add server/history-store.js server/test/history-store.test.js server/test/history-api.test.js
git commit -m "feat: persist multi-page history turns"
```

### Task 2: Deterministic conversation-context selection

**Files:**
- Create: `server/conversation-context.js`
- Create: `server/test/conversation-context.test.js`
- Modify: `server/server.js`

**Interfaces:**
- Consumes: persisted entries shaped as `{ id, at, model, prompt, answer }` and a current prompt.
- Produces: `buildConversationContext(entries, currentPrompt, { recentEntries, relevantEntries, maxChars })` returning formatted text only.

- [ ] **Step 1: Write failing selection tests**

```js
test('includes the most recent conversation turns even when the new prompt has no overlap', () => {
  const context = buildConversationContext(entries, 'continue', { recentEntries: 3, relevantEntries: 2, maxChars: 10_000 });
  assert.match(context, /Última resposta/);
});

test('adds older related turns without duplicating recent turns', () => {
  const context = buildConversationContext(entries, 'retome o contrato', { recentEntries: 1, relevantEntries: 2, maxChars: 10_000 });
  assert.equal((context.match(/contrato/g) || []).length, 1);
});

test('does not claim historic images are visual evidence', () => {
  assert.match(buildConversationContext(entries, 'continue', options), /CONTEXTO TEXTUAL NÃO VERIFICÁVEL/);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test server/test/conversation-context.test.js`

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement text-only context selection**

```js
function buildConversationContext(entries, currentPrompt, options) {
  const recent = entries.slice(-options.recentEntries);
  const related = rankRelated(entries.slice(0, -options.recentEntries), currentPrompt).slice(0, options.relevantEntries);
  return fitToBudget(uniqueById([...recent, ...related]).sort(byOriginalOrder), options.maxChars)
    .map(formatTurn)
    .join('\n\n---\n\n');
}
```

Use only prompt and answer fields in `formatTurn`; never include history image data or state that it was visually confirmed.

- [ ] **Step 4: Replace server-local context helpers and strengthen the system prompt**

```js
const conversationContext = buildConversationContext(memoryEntries, prompt, conversationOptions);
const pageNote = pageImages.length > 1
  ? `As imagens atuais são uma sequência: Página 1 a Página ${pageImages.length}.`
  : 'A imagem atual é Página 1.';
```

Add explicit rules requiring `[Página N]` citations for visual claims and `Não é possível confirmar pelas páginas fornecidas.` for unsupported claims.

- [ ] **Step 5: Run focused context tests**

Run: `node --test server/test/conversation-context.test.js`

Expected: PASS with context budget, no duplicate turns, recent continuation and textual-evidence label covered.

- [ ] **Step 6: Commit the context change**

```bash
git add server/conversation-context.js server/test/conversation-context.test.js server/server.js
git commit -m "feat: retain verified conversation context"
```

### Task 3: Capture-sequence controller and server protocol

**Files:**
- Create: `server/capture-sequence.js`
- Create: `server/test/capture-sequence.test.js`
- Modify: `server/server.js`
- Modify: `extension/pageA.js`
- Modify: `extension-firefox/pageA.js`

**Interfaces:**
- Consumes: frame messages `{ id, image, memory, thumb }`, a `sequenceId`, prompt and model.
- Produces: `CaptureSequence.addPage(sequenceId, frame)`, `CaptureSequence.take(sequenceId)`, `CaptureSequence.discard(sequenceId)` and list records `{ id, pageCount, thumbs }`.

- [ ] **Step 1: Write failing sequence-controller tests**

```js
test('keeps pages in their arrival order until the sequence is taken for analysis', () => {
  sequences.addPage('seq-1', frame('one'));
  sequences.addPage('seq-1', frame('two'));
  assert.deepEqual(sequences.take('seq-1').map((page) => page.image), ['one', 'two']);
  assert.equal(sequences.get('seq-1'), null);
});

test('rejects a seventh page without modifying the first six', () => {
  for (let i = 0; i < 6; i++) sequences.addPage('seq-1', frame(String(i)));
  assert.throws(() => sequences.addPage('seq-1', frame('seven')), /6 páginas/);
  assert.equal(sequences.get('seq-1').length, 6);
});

test('discard removes every pending page', () => {
  sequences.addPage('seq-1', frame('one'));
  sequences.discard('seq-1');
  assert.equal(sequences.get('seq-1'), null);
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test server/test/capture-sequence.test.js`

Expected: FAIL because `capture-sequence.js` does not exist.

- [ ] **Step 3: Implement the bounded in-memory sequence controller**

```js
class CaptureSequence {
  constructor(maxPages = 6) { this.maxPages = maxPages; this.pagesBySequence = new Map(); }
  addPage(sequenceId, frame) { /* create array, enforce maxPages, append frame */ }
  take(sequenceId) { /* return pages and delete map entry */ }
  discard(sequenceId) { this.pagesBySequence.delete(sequenceId); }
}
```

The controller stores full, memory-size and thumbnail image variants until analysis. It does not write history or mutate conversation memory.

- [ ] **Step 4: Add WebSocket messages and queue integration**

```js
// viewer -> server: { type: 'sequence-add-page', id, sequenceId, maxDim }
// server -> viewer: { type: 'sequence-updated', sequenceId, pageCount, thumbs }
// viewer -> server: { type: 'sequence-analyze', id, sequenceId, prompt, model }
// viewer -> server: { type: 'sequence-discard', sequenceId }
```

On `sequence-analyze`, take the pages, enqueue a single job with `images`, `memoryImages`, `thumbs` and `pageCount`. Do not send an Ollama request while adding pages. Reuse the source's existing `grab` message, adding `sequenceId` to correlate the returning frame.

- [ ] **Step 5: Change analysis to accept page arrays and persist one turn**

```js
await runAnalysis(job.viewerSocket, job.id, job.images, job.prompt, job.model, currentJob);
rememberAnalysis({ id, at, model, prompt, answer: full.trim() }, job.images);
```

Build the Ollama `images` array from the current sequence only. Pass the page count to the analysis prompt so it names pages in order.

- [ ] **Step 6: Run focused sequence and regression tests**

Run: `node --test server/test/capture-sequence.test.js server/test/history-store.test.js server/test/history-api.test.js server/test/conversation-context.test.js`

Expected: PASS; a discarded sequence produces no history entry, and a six-page sequence persists one multi-image turn after a completed response.

- [ ] **Step 7: Commit the protocol change**

```bash
git add server/capture-sequence.js server/test/capture-sequence.test.js server/server.js extension/pageA.js extension-firefox/pageA.js
git commit -m "feat: analyze ordered capture sequences"
```

### Task 4: Página B sequence workflow and multi-page history

**Files:**
- Modify: `server/public/index.html`
- Modify: `server/public/pageB.js`
- Modify: `server/public/pageB.css`
- Modify: `server/public/history-utils.js`
- Create: `server/test/history-view-model.test.js`

**Interfaces:**
- Consumes: `sequence-updated` payload and history entries `{ id, at, model, prompt, answer, images: [{ index }] }`.
- Produces: `renderSequence(sequence)`, `addHistoryCard(entry)` with multiple thumbnails and `historyImageUrl(id, pageIndex)`.

- [ ] **Step 1: Write a failing pure view-model test**

```js
test('creates one image URL per history page in order', () => {
  assert.deepEqual(historyImageUrls('turn-1', [{ index: 0 }, { index: 1 }], 'token'), [
    '/api/history/turn-1/image/0?token=token',
    '/api/history/turn-1/image/1?token=token'
  ]);
});

test('shows the seventh-page limit message', () => {
  assert.equal(sequenceStatus(6, 6), 'Limite de 6 páginas atingido. Analise a sequência ou descarte-a.');
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test server/test/history-view-model.test.js`

Expected: FAIL because the view-model helpers do not exist.

- [ ] **Step 3: Add the sequence controls and state**

```html
<section class="sequence-panel">
  <span id="sequenceStatus">Sequência vazia</span>
  <div id="sequencePages"></div>
  <button id="addPageBtn">Adicionar página</button>
  <button id="analyzeSequenceBtn" disabled>Analisar sequência</button>
  <button id="discardSequenceBtn" disabled>Descartar</button>
</section>
```

Create one browser-side `sequenceId` while pages are pending. Add sends `sequence-add-page`; analyze sends `sequence-analyze` with the current prompt and resets state only after server acceptance; discard sends `sequence-discard` and clears only unsaved thumbnails.

- [ ] **Step 4: Render multi-page historic turns and downloads**

```js
function historyImageUrl(id, pageIndex) {
  return `/api/history/${encodeURIComponent(id)}/image/${pageIndex}?token=${encodeURIComponent(token)}`;
}

function addHistoryCard(entry) {
  const images = entry.images || [{ index: 0 }];
  // create a thumbnail and download action for every page, then render prompt and answer once
}
```

Keep one response card per turn; do not duplicate the prompt or answer for each thumbnail.

- [ ] **Step 5: Add user-visible evidence language**

Use “Páginas da sequência: N” in completed cards. Explain in the sequence panel that only the added pages are evidence for the next answer. Preserve the existing copy-on-tap behavior for every stored thumbnail.

- [ ] **Step 6: Run view-model and full server tests**

Run: `node --test server/test/*.test.js`

Expected: PASS, including URLs for every page, limit text, store/API migrations, context selection and sequence controller.

- [ ] **Step 7: Run syntax and diff checks**

Run: `node --check server/server.js; node --check server/conversation-context.js; node --check server/capture-sequence.js; node --check server/public/pageB.js; git diff --check`

Expected: exit code 0.

- [ ] **Step 8: Commit the interface change**

```bash
git add server/public/index.html server/public/pageB.js server/public/pageB.css server/public/history-utils.js server/test/history-view-model.test.js
git commit -m "feat: add long-page sequence controls"
```

### Task 5: End-to-end acceptance and documentation

**Files:**
- Modify: `README.md`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: the fully integrated local server, extension and Página B.
- Produces: documented steps for adding pages, analyzing a sequence and finding the local history directory.

- [ ] **Step 1: Add manual acceptance instructions**

```markdown
1. Abra a Página A e compartilhe a tela.
2. Na Página B, escreva um pedido e clique em “Adicionar página”.
3. Role a página observada, adicione as próximas páginas e clique em “Analisar sequência”.
4. Reabra a Página B e confirme que um card com todas as miniaturas, o prompt e a resposta foi restaurado.
5. Clique no download de cada miniatura e confirme que cada arquivo chega separado.
```

- [ ] **Step 2: Verify persistent artifacts remain ignored**

Run: `git check-ignore server/.vision-history/history.json server/.vision-memory.json`

Expected: both paths printed by Git as ignored.

- [ ] **Step 3: Run full automated verification**

Run: `node --test server/test/*.test.js`

Expected: PASS with zero failures.

- [ ] **Step 4: Commit documentation**

```bash
git add README.md .gitignore
git commit -m "docs: explain continuous capture sequences"
```

## Self-review

- Spec coverage: Tasks 1 and 3 cover persistent multi-page turns and ordered sequence capture; Task 2 covers continuous textual context and evidence constraints; Task 4 covers the required controls, history restoration and downloads; Task 5 covers operation and ignored local data.
- Placeholder scan: no unresolved implementation or testing placeholders remain.
- Type consistency: `images` is the persisted full-image array; public history entries expose `images: [{ index }]`; `sequenceId` names an in-memory pending collection; only `runAnalysis` consumes the captured page array.
- Review focus coverage: legacy history and image order are Task 1; six-page limit and discard are Task 3 and Task 4; text-only old context is Task 2.
