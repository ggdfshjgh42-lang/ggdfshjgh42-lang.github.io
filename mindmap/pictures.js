// Only small references go into the board and its undo history. Image bytes stay
// in the browser, with one blob per picture, shared by duplicate boxes.
const BoardPictures = (() => {
  'use strict';
  const urls = new Map();
  const maxSide = 2560;
  let database;

  function open() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const req = indexedDB.open('qingtu.pictures.v1', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('pictures');
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); database = null; };
          resolve(db);
        };
        req.onerror = () => reject(req.error);
      }).catch(error => { database = null; throw error; });
    }
    return database;
  }
  async function transaction(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pictures', mode);
      const request = work(tx.objectStore('pictures'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || Error('图片存储不可用'));
    });
  }
  async function read(id) {
    const blob = await transaction('readonly', store => store.get(id));
    if (!blob) throw Error('图片已丢失');
    return blob;
  }
  async function write(entries) {
    if (!entries.size) return;
    await transaction('readwrite', store => {
      for (const [id, blob] of entries) store.add(blob, id);
    });
  }
  async function discard(ids) {
    if (!ids.length) return;
    for (const id of ids) {
      urls.get(id)?.then(url => URL.revokeObjectURL(url), () => {});
      urls.delete(id);
    }
    await transaction('readwrite', store => { for (const id of ids) store.delete(id); });
  }
  function source(id) {
    if (!urls.has(id)) {
      urls.set(id, read(id).then(blob => URL.createObjectURL(blob)).catch(error => {
        urls.delete(id);
        throw error;
      }));
    }
    return urls.get(id);
  }

  function rasterData(data) {
    const type = data.slice(5, data.indexOf(';'));
    const bytes = atob(data.slice(data.indexOf(',') + 1));
    const buffer = new Uint8Array(bytes.length);
    for (let i = 0; i < buffer.length; i++) buffer[i] = bytes.charCodeAt(i);
    return new Blob([buffer], { type });
  }
  function fromTransfer(data) {
    if (!data) return;
    const raster = f => f && f.type.startsWith('image/') && f.type !== 'image/svg+xml';
    const file = Array.from(data.files || []).find(raster);
    if (file) return file;
    const entry = Array.from(data.items || []).find(i => i.kind === 'file' && raster(i));
    if (entry) return entry.getAsFile();
    // Some editors put only an embedded image in the HTML clipboard format.
    // Never load remote URLs or intercept ordinary rich-text pastes.
    if (data.getData('text/plain').trim()) return;
    const html = data.getData('text/html');
    const match = /<img\b[^>]*?\ssrc\s*=\s*["'](data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+)["']/i.exec(html);
    if (match && match[1].length <= 45 * 1024 * 1024) {
      try { return rasterData(match[1]); } catch { return; }
    }
  }
  async function clipboard() {
    if (!navigator.clipboard?.read) throw Error('请直接粘贴，或点「选择图片」');
    let items;
    try { items = await navigator.clipboard.read(); }
    catch { throw Error('无法读取剪贴板，请直接粘贴或选择图片'); }
    for (const item of items) {
      const type = item.types.find(t => t.startsWith('image/') && t !== 'image/svg+xml');
      if (type) return item.getType(type);
    }
    throw Error('剪贴板里没有图片，请先复制图片');
  }
  async function decode(blob, use) {
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return await use(image, image.naturalWidth, image.naturalHeight);
    } finally { URL.revokeObjectURL(url); }
  }
  // Flatten to a static raster locally, stripping file metadata. Keep small
  // screenshots lossless and bound the resolution of high-megapixel photos.
  async function prepare(file) {
    if (!file || !/^image\/(png|jpeg|jpg|webp|gif|bmp|avif|heic|heif|x-png|pjpeg)$/i.test(file.type))
      throw Error('请选择 PNG、JPG 等常用图片');
    if (file.size > 32 * 1024 * 1024) throw Error('图片超过 32 MB，请压缩后重试');
    try {
      return await decode(file, async (img, w, h) => {
        if (!w || !h || w * h > 80000000) throw Error();
        const ratio = Math.min(1, maxSide / Math.max(w, h));
        const surface = document.createElement('canvas');
        surface.width = Math.max(1, Math.round(w * ratio));
        surface.height = Math.max(1, Math.round(h * ratio));
        const ctx = surface.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, surface.width, surface.height);
        const lossless = /png/i.test(file.type) && file.size < 1500000;
        const blob = await new Promise(resolve => surface.toBlob(resolve, lossless ? 'image/png' : 'image/webp', .94));
        if (!blob) throw Error();
        return { blob, w: surface.width, h: surface.height };
      });
    } catch { throw Error('图片无法打开，请换用较小的 PNG 或 JPG 图片'); }
  }

  async function pack(ids) {
    const result = Object.create(null);
    for (const id of ids) {
      const blob = await read(id);
      result[id] = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    return result;
  }
  // Never resolve a URL from an imported document. Validate each referenced
  // raster and give it a fresh local ID before atomically storing the batch.
  async function restore(boards, images, uid) {
    const entries = new Map(), mapped = new Map();
    for (const board of boards) for (const item of board.items) {
      const p = item.picture;
      if (!p) continue;
      if (!mapped.has(p.id)) {
        const data = images?.[p.id];
        if (typeof data !== 'string' || !/^data:image\/(png|webp);base64,/.test(data)) throw Error();
        const blob = rasterData(data);
        const id = uid();
        await decode(blob, (_, w, h) => {
          if (!w || !h || Math.max(w, h) > maxSide) throw Error();
          mapped.set(p.id, { id, w, h });
        });
        entries.set(id, blob);
      }
      Object.assign(p, mapped.get(p.id));
    }
    await write(entries);
  }
  return { source, write, discard, fromTransfer, clipboard, prepare, pack, restore };
})();
