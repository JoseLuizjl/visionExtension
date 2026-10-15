const fs = require('fs');
const path = require('path');

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

class HistoryStore {
  constructor(directory) {
    this.directory = directory;
    this.indexFile = path.join(directory, 'history.json');
    this.imagesDirectory = path.join(directory, 'images');
    this.entries = this.load();
  }

  load() {
    try {
      const entries = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
      return Array.isArray(entries)
        ? entries.filter((entry) => entry && entry.id && (entry.imageFilename || entry.images?.length)).map((entry) => ({
          ...entry,
          images: (entry.images || [{ filename: entry.imageFilename }]).map((image) =>
            typeof image === 'string' ? { filename: image } : image)
        }))
        : [];
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('Não foi possível carregar o histórico de capturas:', err.message);
      return [];
    }
  }

  list() {
    return this.entries.map(({ id, at, model, prompt, answer, images }) => ({
      id, at, model, prompt, answer, images: images.map((_, index) => ({ index }))
    }));
  }

  save({ id, at, model, prompt, answer, image, images }) {
    const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) throw new Error('Identificador de captura inválido');

    const dataUrls = images || (image ? [image] : []);
    if (dataUrls.length === 0) throw new Error('Formato de captura inválido');
    fs.mkdirSync(this.imagesDirectory, { recursive: true });
    const savedImages = dataUrls.map((dataUrl, index) => {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
      if (!match) throw new Error('Formato de captura inválido');
      const filename = dataUrls.length === 1
        ? `${safeId}.${IMAGE_TYPES[match[1]]}`
        : `${safeId}-${index + 1}.${IMAGE_TYPES[match[1]]}`;
      fs.writeFileSync(path.join(this.imagesDirectory, filename), Buffer.from(match[2], 'base64'));
      return { filename };
    });

    this.entries = this.entries.filter((entry) => entry.id !== safeId);
    this.entries.unshift({ id: safeId, at, model, prompt, answer, images: savedImages });
    this.saveIndex();
  }

  imagePath(id, pageIndex = 0) {
    const entry = this.entries.find((item) => item.id === id);
    const image = entry?.images[pageIndex];
    return image ? path.join(this.imagesDirectory, image.filename) : null;
  }

  clear() {
    this.entries = [];
    fs.rmSync(this.imagesDirectory, { recursive: true, force: true });
    this.saveIndex();
  }

  saveIndex() {
    fs.mkdirSync(this.directory, { recursive: true });
    const temporary = `${this.indexFile}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.entries, null, 2), 'utf8');
    fs.renameSync(temporary, this.indexFile);
  }
}

module.exports = { HistoryStore };
