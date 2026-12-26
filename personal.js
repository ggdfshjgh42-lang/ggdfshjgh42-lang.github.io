// Books stay in the browser. Each annotation has its own key so independent
// reading windows can add entries without overwriting each other's lists.
const Personal = (() => {
  'use strict';
  let connection;
  function open() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('fm-personal-v1', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('books', { keyPath: 'path' });
        db.createObjectStore('marks', { keyPath: 'id' }).createIndex('book', 'book');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  async function run(stores, write, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, write ? 'readwrite' : 'readonly');
      tx.onabort = () => reject(tx.error || Error('无法写入本机存储'));
      let request;
      tx.oncomplete = () => resolve(request?.result);
      try { request = action(...stores.map(s => tx.objectStore(s))); }
      catch (error) { tx.abort(); reject(error); }
    });
  }
  const isLocal = path => /^books\/@local\/[a-f0-9]{64}\.(epub|pdf|txt)$/.test(path);
  async function prepare(file, name) {
    const format = name.split('.').pop().toLowerCase();
    if (!['txt','epub','pdf'].includes(format)) throw Error('请选择 EPUB、PDF 或 TXT 文件');
    if (!file.size || file.size > 100 * 1024 * 1024) throw Error('文件为空或超过 100 MB');
    const bytes = await file.arrayBuffer();
    const header = new TextDecoder().decode(bytes.slice(0,1024));
    if ((format === 'pdf' && !header.includes('%PDF-')) || (format === 'epub' && !header.startsWith('PK')))
      throw Error('文件内容与扩展名不符');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const id = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
    const [title, ...authors] = name.slice(0, -format.length-1).split(' - ');
    const type = { epub:'application/epub+zip', txt:'text/plain', pdf:'application/pdf' }[format];
    const path = 'books/@local/' + id + '.' + format;
    return { path, name, title:title.trim() || name, author:authors.join(' - '), category:'本机导入',
      format, size:file.size, blob:new Blob([bytes], { type }) };
  }
  const allBooks = () => run(['books'], false, s => s.getAll());
  const book = path => run(['books'], false, s => s.get(path));
  const removeBook = path => run(['books'], true, s => s.delete(path));
  const allMarks = path => run(['marks'], false, s => path ? s.index('book').getAll(path) : s.getAll());
  const removeMark = id => run(['marks'], true, s => s.delete(id));
  const saveMark = mark => run(['marks'], true, s => s.put(mark));
  const insert = (books, marks = []) => run(['books','marks'], true, (b,m) => {
    for (const entry of books) b.add(entry);
    for (const mark of marks) m.add(mark);
  });
  return { isLocal, prepare, book, allBooks, removeBook, allMarks, removeMark, saveMark, insert };
})();
