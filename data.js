import { normalizePattern } from './music-engine.js?v=20261116';
import { validateMap } from './mindmap/graph.js';

const $ = id => document.getElementById(id);
const boardKey = 'qingtu.freeboard.v1', oldKey = 'mindspace.workspace.v1';
const courses = 'optics-roadmap-2026-v1', notes = 'optics-roadmap-notes-2026-v1';
const settings = 'fm-reader-settings-v1', progress = 'fm-reading:';
const music = 'fantastic-matrix.music-board.v1', muted = 'fantastic-matrix-game-muted';
const draft = 'fantasticmatrix-content-draft-v1';
const known = [oldKey,courses,notes,settings,music,muted,draft];
const version = 'fantastic-matrix-personal-v1';
const validBook = path => BookLibrary.validPath(path) && /\.(txt|epub|pdf)$/i.test(path) &&
  (!path.startsWith('books/@local/') || Personal.isLocal(path));
const permitted = key => known.includes(key) || (key.startsWith(progress) && validBook(key.slice(progress.length)));
const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
const string = x => typeof x === 'string';
const natural = n => Number.isSafeInteger(n) && n >= 0;
const uuid = () => crypto.randomUUID();
function ensure(ok) {
  if (!ok) throw Error('数据格式不正确或文件不完整，未恢复。请使用本站下载的 ZIP 备份。');
}
function cleanRecord(key,value) {
  ensure(permitted(key));
  if (key === muted) { ensure(value === 0 || value === 1); return value; }
  ensure(object(value));
  if (key === music) return normalizePattern(value);
  if (key === draft) {
    ensure(string(value.baseSha) && string(value.baseline) && natural(value.savedAt));
    return {data:MatrixContent.validateContent(value.data,false),baseSha:value.baseSha,baseline:value.baseline,savedAt:value.savedAt};
  }
  if (key === oldKey) {
    ensure(Array.isArray(value.maps) && value.maps.length && value.maps.length <= 200);
    const maps = value.maps.map(validateMap);
    ensure(new Set(maps.map(m=>m.id)).size === maps.length);
    const inbox = (value.inbox || []).map(i => {
      ensure(string(i.id) && string(i.text));
      return {id:i.id,text:i.text,createdAt:i.createdAt};
    });
    return {maps,activeId:value.activeId,inbox};
  }
  if (key === courses || key === notes) {
    ensure(Object.entries(value).every(([k,v]) => /^\d+-\d+$/.test(k) && typeof v === (key === notes ? 'string':'boolean')));
    return value;
  }
  if (key === settings) {
    ensure(['light','dark','paper'].includes(value.theme) && Number.isFinite(value.fontSize));
    const style = {theme:value.theme,fontSize:value.fontSize};
    if (['sans','serif'].includes(value.face)) style.face = value.face;
    for (const key of ['lineHeight','paragraphGap','margin']) if (Number.isFinite(value[key])) style[key] = value[key];
    for (const key of ['indent','pageInfo']) if (typeof value[key] === 'boolean') style[key] = value[key];
    return style;
  }
  ensure(value.path === key.slice(progress.length) && natural(value.updatedAt) && Number.isFinite(value.progress));
  const reading = {};
  for (const name of ['path','title','format','chapter','scrollRatio','page','progress','encoding','pdfOffset',
    'pdfHorizontal','pdfZoom','pdfZoomLocked','updatedAt']) {
    const v = value[name];
    if (v !== undefined) {
      ensure(string(v) || Number.isFinite(v) || typeof v === 'boolean');
      reading[name] = v;
    }
  }
  return reading;
}
function cleanMark(m) {
  ensure(m && string(m.id) && m.id && validBook(m.book) && string(m.label) && natural(m.page) && natural(m.chapter)
    && natural(m.created) && natural(m.updated) && Number.isFinite(m.offset) && Number.isFinite(m.horizontal)
    && ['line','note','bookmark','quote'].includes(m.kind));
  const mark = {id:m.id,book:m.book,kind:m.kind,created:m.created,updated:m.updated,chapter:m.chapter,
    page:m.page,offset:m.offset,horizontal:m.horizontal,label:m.label};
  if (m.raw != null) {
    ensure(string(m.raw) && string(m.quote) && natural(m.start));
    Object.assign(mark,{raw:m.raw,start:m.start,quote:m.quote});
  }
  if (m.kind === 'note') { ensure(string(m.note)); mark.note=m.note; }
  return mark;
}
function localRecords() {
  const storage = {};
  for (const key of Object.keys(localStorage)) {
    if (permitted(key)) storage[key] = cleanRecord(key,JSON.parse(localStorage.getItem(key)));
  }
  const canvas = JSON.parse(localStorage.getItem(boardKey) || '{"boards":[]}');
  ensure(Array.isArray(canvas.boards));
  return {storage,canvas};
}
async function current() {
  const [books,marks] = await Promise.all([Personal.allBooks(),Personal.allMarks()]);
  return {...localRecords(),books,marks};
}
async function refresh() {
  const {books,marks,canvas,storage} = await current();
  const names = [music,muted,draft].filter(k=>k in storage).map(k=>k===music?'音乐画板':k===muted?'游戏声音':'博客草稿');
  const bytes = books.reduce((n,b)=>n+b.size,0);
  $('size').textContent = bytes ? '本机书籍 '+(bytes < 1048576 ? Math.ceil(bytes/1024)+' KB' : (bytes/1048576).toFixed(1)+' MB') : '';
  const rows = [
    ['书架',books.length+' 本本地书 · '+Object.keys(storage).filter(k=>k.startsWith(progress)).length+' 条进度'],
    ['阅读笔记',marks.length+' 条记录'],
    ['思维导图',canvas.boards.length+' 张画布 · '+BoardData.pictureIds(canvas.boards).size+' 张图片'],
    ['学习',Object.values(storage[courses] || {}).filter(Boolean).length+' 课完成 · '+Object.values(storage[notes] || {}).filter(Boolean).length+' 条笔记'],
    ['其他',names.join('、') || '暂无记录']
  ];
  $('counts').replaceChildren(...rows.map(([label,count]) => {
    const li = document.createElement('li'), left=document.createElement('strong'), right=document.createElement('span');
    left.textContent=label; right.textContent=count;
    li.append(left,right); return li;
  }));
}
function message(value,error = false) {
  $('message').classList.toggle('error',error);
  $('message').textContent = value;
}
function busy(value) {
  for (const id of ['pick','download','restore','cancel']) $(id).disabled = value;
}
let pending;
function cancel() {
  pending = null;
  $('preview').hidden = true;
  message('');
}
function task(action) {
  return async () => {
    busy(true);
    try { await action(); }
    catch (err) {
      message(err.name === 'QuotaExceededError' ? '本机存储空间不足，未完成恢复。' :
        /[\u3400-\u9fff]/.test(err.message) ? err.message : '无法读取数据，请检查备份文件和浏览器存储权限。',true);
    } finally { busy(false); }
  };
}
$('download').onclick = task(async () => {
  cancel();
  message('正在打包本机数据…');
  const {storage,canvas,books,marks} = await current();
  const zip = new JSZip();
  const images = await BoardPictures.pack(BoardData.pictureIds(canvas.boards));
  const records = books.map(({path,name,blob},i) => {
    zip.file('books/'+i,blob);
    return {path,name};
  });
  const manifest = {format:version,created:Date.now(),storage,canvas,images,books:records,marks:marks.map(cleanMark)};
  verify(manifest);
  zip.file('manifest.json',JSON.stringify(manifest));
  const blob = await zip.generateAsync({type:'blob',compression:'STORE'},info => {
    message('正在打包 '+Math.floor(info.percent)+'%');
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const date = new Date();
  a.download = 'FantasticMatrix-'+new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16).replace(':','-')+'.zip';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  message('备份已生成，请在下载列表中确认文件已保存。');
});
function verify(data) {
  ensure(data?.format === version && natural(data.created) && object(data.storage) && Array.isArray(data.canvas?.boards) &&
    object(data.images) && Array.isArray(data.marks) && Array.isArray(data.books));
  const storage = {};
  for (const [key,v] of Object.entries(data.storage)) storage[key] = cleanRecord(key,v);
  const boards = data.canvas.boards.length ? BoardData.validate({format:'qingtu-backup-v2',boards:data.canvas.boards},true) : [];
  for (const id of BoardData.pictureIds(boards)) ensure(Object.hasOwn(data.images,id) && string(data.images[id]));
  const marks = data.marks.map(cleanMark);
  ensure(new Set(marks.map(m=>m.id)).size === marks.length);
  ensure(new Set(data.books.map(b=>b.path)).size === data.books.length);
  data.books.forEach(b=>ensure(string(b.name) && Personal.isLocal(b.path)));
  return {storage,boards,marks,active:data.canvas.active,images:data.images};
}
$('pick').onclick = () => { $('file').value=''; $('file').click(); };
$('cancel').onclick = cancel;
$('file').onchange = task(async () => {
  const file = $('file').files[0];
  if (!file) return;
  cancel();
  message('正在检查备份…');
  // This site writes uncompressed archives. Reject compressed payloads before
  // decoding, and reject all unexpected paths instead of extracting to disk.
  const bytes = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(bytes);
  let size = 0;
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    ensure(/^(manifest\.json|books\/\d+)$/.test(f.name) && f.name === (f.unsafeOriginalName || f.name));
    ensure(f._data?.compression?.magic === '\x00\x00' && f._data.compressedSize === f._data.uncompressedSize);
    size += f._data.uncompressedSize;
    ensure(size <= file.size);
  }
  ensure(zip.file('manifest.json'));
  await JSZip.loadAsync(bytes,{checkCRC32:true});
  const data = JSON.parse(await zip.file('manifest.json').async('string'));
  const checked = verify(data), books = [];
  for (const [i,book] of data.books.entries()) {
    const entry = zip.file('books/'+i);
    ensure(entry && entry._data.uncompressedSize <= 100*1024*1024);
    const record = await Personal.prepare(await entry.async('blob'),book.name);
    ensure(record.path === book.path);
    books.push(record);
  }
  pending = {...checked,books};
  $('summary').textContent = new Date(data.created).toLocaleString('zh-CN')+' · '+books.length+' 本本地书 · '+
    checked.marks.length+' 条阅读笔记 · '+checked.boards.length+' 张画布 · '+Object.keys(data.images).length+' 张配图';
  $('preview').hidden = false;
  $('preview').scrollIntoView({block:'nearest'});
  message('备份检查通过，确认后才会写入本机。');
});

// Do not include the local image keys or camera position in duplicate checks.
// Use a digest per image to compare copies restored under new identifiers.
async function signature(board, images, cache) {
  const b = structuredClone(board);
  delete b.id; delete b.view;
  b.name = b.name.replace(/（恢复副本 \d+）$/,'');
  for (const item of b.items) for (const p of BoardData.photos(item)) {
    if (!cache.has(p.id)) {
      const data = images ? images[p.id] : (await BoardPictures.pack([p.id]))[p.id];
      const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
      cache.set(p.id,Array.from(new Uint8Array(bytes)).join('.'));
    }
    p.id = cache.get(p.id);
  }
  return JSON.stringify(b);
}
async function mergeBoards(canvas, incoming) {
  const added = [], names = new Set(canvas.boards.map(b=>b.name)), ids = new Set(canvas.boards.map(b=>b.id));
  const existing = new Set(), here = new Map(), there = new Map();
  if (incoming.boards.length && canvas.boards.length) {
    const normalized = BoardData.validate({format:'qingtu-backup-v2',boards:canvas.boards},true);
    for (const b of normalized) existing.add(await signature(b,null,here));
  }
  for (const board of incoming.boards) {
    if (existing.has(await signature(board,incoming.images,there))) continue;
    const copy = structuredClone(board);
    if (ids.has(copy.id)) copy.id=uuid();
    let n=1;
    while (names.has(copy.name)) copy.name=board.name.slice(0,170)+'（恢复副本 '+n+++'）';
    added.push(copy);
    names.add(copy.name); ids.add(copy.id);
  }
  if (!canvas.boards.length && added.length) canvas.active = incoming.active || added[0].id;
  canvas.boards.push(...added);
  return added;
}
// Preserve old-format records in their own store without converting them.
function mergeWorkspace(local, incoming) {
  function union(left, right) {
    const all = left.slice(), ids = new Set(left.map(x=>x.id));
    const key = ({id,...content}) => JSON.stringify(content);
    const known = new Set(left.map(key));
    for (const record of right) {
      if (known.has(key(record))) continue;
      const id = ids.has(record.id) ? uuid() : record.id;
      all.push({...record,id});
      known.add(key(record));
      ids.add(id);
    }
    return all;
  }
  const maps = union(local.maps,incoming.maps), inbox = union(local.inbox,incoming.inbox);
  if (maps.length > 200 || inbox.length > 2000) throw Error('合并后将超过旧画布的容量，未写入任何数据。');
  return {maps,inbox,activeId:local.activeId};
}
function mergeStorage(current,extras) {
  const result = {};
  for (const [key,value] of Object.entries(extras)) {
    const local = current[key];
    if (local === undefined || (key.startsWith(progress) && local.updatedAt < value.updatedAt)) result[key] = value;
    else if (key === oldKey) result[key] = mergeWorkspace(local,value);
    else if (key === courses || key === notes) {
      const merged = {...local};
      for (const [id,v] of Object.entries(value)) {
        if (key === courses) merged[id] = local[id] || v;
        else if (!local[id]) merged[id] = v;
        else if (v && !local[id].includes(v)) merged[id] += '\n\n〔从备份合并〕\n'+v;
      }
      result[key] = merged;
    }
  }
  return result;
}
$('restore').onclick = task(async () => {
  if (!pending) return;
  message('正在合并数据…');
  const local = await current(), incoming = pending;
  const old = JSON.stringify({storage:local.storage,canvas:local.canvas});
  const books = incoming.books.filter(b=>!local.books.some(x=>x.path===b.path));
  const ids = new Set(local.marks.map(m=>m.id));
  const markKey = m => JSON.stringify({...cleanMark(m),id:''});
  const existing = new Set(local.marks.map(markKey));
  const marks = incoming.marks.filter(m=>!existing.has(markKey(m))).map(m=>ids.has(m.id)?{...m,id:uuid()}:m);
  const updates = mergeStorage(local.storage,incoming.storage);
  const added = await mergeBoards(local.canvas,incoming);
  let written = [];
  const undo = new Map();
  try {
    await BoardPictures.restore(added,incoming.images,uuid);
    written = [...BoardData.pictureIds(added)];
    if (added.length) updates[boardKey] = local.canvas;
    if (JSON.stringify(localRecords()) !== old) throw Error('其他页面刚刚写入了新内容，请关闭其他编辑页面后重试。');
    for (const [key,value] of Object.entries(updates)) {
      const before = localStorage.getItem(key), after = JSON.stringify(value);
      if (before === after) continue;
      localStorage.setItem(key,after);
      undo.set(key,{before,after});
    }
    await Personal.insert(books,marks);
  } catch (error) {
    // IndexedDB transactions are atomic within each database. Undo staged
    // image records and small settings if a subsequent store rejected a write.
    for (const [key,{before,after}] of [...undo].reverse()) {
      if (localStorage.getItem(key) !== after) continue;
      if (before == null) localStorage.removeItem(key);
      else localStorage.setItem(key,before);
    }
    await BoardPictures.discard(written);
    throw error;
  }
  cancel();
  await refresh();
  message('恢复完成。新增 '+books.length+' 本书、'+marks.length+' 条阅读笔记、'+added.length+' 张画布。重复内容已跳过。');
});
window.addEventListener('pageshow',e => { if (e.persisted) task(refresh)(); });
task(refresh)();
