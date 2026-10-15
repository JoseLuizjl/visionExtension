class CaptureSequence {
  constructor(maxPages = 6) { this.maxPages = maxPages; this.pages = new Map(); }
  add(sequenceId, page) {
    const pages = this.pages.get(sequenceId) || [];
    if (pages.length >= this.maxPages) throw new Error(`Limite de ${this.maxPages} páginas atingido.`);
    pages.push(page); this.pages.set(sequenceId, pages); return pages;
  }
  take(sequenceId) { const pages = this.pages.get(sequenceId) || []; this.pages.delete(sequenceId); return pages; }
  discard(sequenceId) { this.pages.delete(sequenceId); }
  get(sequenceId) { return this.pages.get(sequenceId) || []; }
}
module.exports = { CaptureSequence };
