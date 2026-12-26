'use strict';
// Chapter and PDF anchors use offsets in the original text, not screen pixels.
function createAnnotations({state, frame, frameRatio, toast, showChapter, setReaderControls, persist}) {
  const $ = id => document.getElementById(id);
  const bar = $('selection-tools'), panel = $('notes-panel'), editor = $('note-editor');
  const labels = {line:'划线', quote:'摘录', note:'批注', bookmark:'书签'};
  const markerStyle = '::highlight(fm-line){background-color:#f7ca484d;text-decoration:underline #d89f13}::highlight(fm-note){background-color:#53c5a456;text-decoration:underline #48a48b}';
  let records = [], picked = null, writing = null, timer, unavailable = false;
  function tag(name, text) {
    const node = document.createElement(name);
    node.textContent = text;
    return node;
  }
  function button(text, action) {
    const el = tag('button',text);
    el.type = 'button';
    el.onclick = action;
    return el;
  }
  function position(page) {
    const pdf = state.pdfReader?.position();
    const chapter = state.chapter;
    return { book:state.book.path, chapter, page:page || pdf?.page || 1,
      label:pdf ? '第 ' + (page || pdf.page) + ' 页' : state.chapters[chapter]?.title || '正文',
      offset:pdf ? (page && page !== pdf.page ? 0 : pdf.offset) : frameRatio(), horizontal:pdf?.horizontal || 0 };
  }
  function locate(root, mark) {
    if (!mark.raw) return null;
    const text = root.textContent;
    let start = mark.start;
    if (!text.startsWith(mark.raw, start)) {
      start = text.indexOf(mark.raw);
      if (start < 0 || text.indexOf(mark.raw, start+1) !== -1) return null;
    }
    const doc = root.ownerDocument, walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    const end = start + mark.raw.length;
    let n = 0, found = false;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (!found && n + node.length > start) {
        range.setStart(node, start-n);
        found = true;
      }
      if (found && n + node.length >= end) { range.setEnd(node,end-n); return range; }
      n += node.length;
    }
    return null;
  }
  function rootOf(mark) {
    if (state.pdf) return document.querySelector('.pdf-page[data-page="' + Number(mark.page) + '"] .pdf-text-layer');
    return mark.chapter === state.chapter ? frame.contentDocument?.body : null;
  }
  function paint() {
    const win = state.pdf ? window : frame.contentWindow;
    if (!win) return;
    const highlights = win.CSS?.highlights;
    if (!highlights) {
      // Non-destructive fallback for browsers without custom highlights.
      for (const root of state.pdf ? document.querySelectorAll('.pdf-text-layer') : [frame.contentDocument.body]) {
        root?.querySelectorAll('i[data-fm-stripe]').forEach(el => el.remove());
      }
    }
    for (const kind of ['line','note']) {
      const ranges = [];
      for (const mark of records) {
        if (mark.kind !== kind || !mark.raw) continue;
        const root = rootOf(mark);
        const range = root && locate(root,mark);
        if (!range) continue;
        if (highlights) ranges.push(range);
        else for (const rect of range.getClientRects()) {
          const stripe = root.ownerDocument.createElement('i');
          stripe.dataset.fmStripe = '';
          const box = state.pdf ? root.getBoundingClientRect() : {x:-win.scrollX,y:-win.scrollY};
          Object.assign(stripe.style, {position:'absolute', left:(rect.left-box.x)+'px', top:(rect.top-box.y)+'px',
            width:rect.width+'px',height:rect.height+'px',background:kind==='line'?'#f7ca4855':'#53c5a455',pointerEvents:'none'});
          root.append(stripe);
        }
      }
      if (highlights) highlights.set('fm-'+kind, new win.Highlight(...ranges));
    }
  }
  function clear() {
    clearTimeout(timer);
    picked = null;
    bar.hidden = true;
  }
  function dismiss() {
    (state.pdf ? document : frame.contentDocument)?.getSelection()?.removeAllRanges();
    clear();
  }
  function inspect(doc) {
    if (!state.ready || panel.open || editor.open || !guide.hidden) return;
    const selection = doc.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return clear();
    const range = selection.getRangeAt(0);
    const pdf = doc === document;
    const start = range.startContainer;
    const root = pdf ? (start.nodeType === 1 ? start : start.parentElement).closest('.pdf-text-layer') : doc.body;
    if (!root || !root.contains(range.endContainer)) {
      if (root) toast('请在同一页内选取文字');
      return clear();
    }
    const lead = doc.createRange();
    lead.selectNodeContents(root);
    lead.setEnd(start,range.startOffset);
    const raw = range.toString(), quote = selection.toString().trim();
    if (!raw || raw.length > 100000) return clear();
    picked = {...position(pdf ? Number(root.parentElement.dataset.page) : null), start:lead.toString().length, raw, quote};
    const rect = range.getBoundingClientRect(), outer = pdf ? {top:0,left:0} : frame.getBoundingClientRect();
    bar.hidden = false;
    const x = outer.left + rect.left + rect.width/2 - bar.offsetWidth/2;
    const below = rect.bottom + outer.top + 14;
    const y = below + bar.offsetHeight < innerHeight - 10 ? below : rect.top + outer.top - bar.offsetHeight - 14;
    bar.style.left = Math.max(8, Math.min(innerWidth-bar.offsetWidth-8,x)) + 'px';
    bar.style.top = Math.max(8, Math.min(innerHeight-bar.offsetHeight-8,y)) + 'px';
  }
  // Two taps also work when the mobile selection handles are unavailable.
  // Resolve each tap to a character, including both endpoints in either order.
  const guide = $('pick-guide');
  let first;
  function stopPicking() {
    first = null;
    guide.hidden = true;
  }
  $('pick-text').onclick = () => {
    dismiss();
    setReaderControls(false);
    guide.firstElementChild.textContent = '点选第一个字';
    guide.hidden = false;
  };
  $('cancel-pick').onclick = () => { stopPicking(); dismiss(); };
  function letterAt(doc, root, x, y) {
    const caret = doc.caretPositionFromPoint?.(x,y);
    const hit = caret ? null : doc.caretRangeFromPoint?.(x,y);
    const node = caret?.offsetNode || hit?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !root.contains(node)) return;
    const index = caret?.offset ?? hit.startOffset;
    let best, distance = 12;
    for (let i of [index,index-1]) {
      if (i < 0 || i >= node.length) continue;
      if (i && /[\uDC00-\uDFFF]/.test(node.data[i])) i--;
      const range = doc.createRange();
      range.setStart(node,i);
      range.setEnd(node,i+(node.data.codePointAt(i)>65535 ? 2 : 1));
      const r = range.getBoundingClientRect();
      const gap = Math.max(0,r.left-x,x-r.right,r.top-y,y-r.bottom);
      if (r.height && gap < distance) { best = range; distance = gap; }
    }
    return best;
  }
  function pick(event) {
    if (guide.hidden) return;
    const doc = event.currentTarget, pdf = doc === document;
    if (pdf && !event.target.closest('#pdf-view')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const root = pdf ? event.target.closest('.pdf-text-layer') : doc.body;
    const hit = root && letterAt(doc,root,event.clientX,event.clientY);
    if (!hit) return toast(pdf ? '请点可选文字，扫描页可用当前位置批注' : '请点在正文文字上');
    const sel = doc.getSelection();
    sel.removeAllRanges();
    if (!first || !root.contains(first.startContainer)) {
      first = hit;
      sel.addRange(hit);
      guide.firstElementChild.textContent = pdf ? '点同页最后一个字' : '点选最后一个字';
      return;
    }
    const [start,end] = first.compareBoundaryPoints(Range.START_TO_START,hit) > 0 ? [hit,first] : [first,hit];
    const range = doc.createRange();
    range.setStart(start.startContainer,start.startOffset);
    range.setEnd(end.endContainer,end.endOffset);
    stopPicking();
    sel.addRange(range);
    inspect(doc);
  }
  function watch(doc) {
    doc.addEventListener('click',pick,true);
    doc.addEventListener('keydown',e => {
      if (!guide.hidden && e.key === 'Escape') $('cancel-pick').click();
    },true);
    doc.addEventListener('selectionchange', () => {
      if (doc === document && !state.pdf) return;
      clearTimeout(timer);
      timer = setTimeout(() => inspect(doc), 110);
    });
    doc.addEventListener('scroll', clear, {passive:true,capture:true});
  }
  function bindChapter(doc) {
    stopPicking();
    clear();
    doc.head.append(tag('style',markerStyle));
    watch(doc);
    paint();
    doc.fonts?.ready.then(() => { if (doc === frame.contentDocument) paint(); });
  }
  async function pdfLayer(box,text,viewport) {
    if (!text.items.length) return;
    const layer = tag('div','');
    layer.className = 'pdf-text-layer';
    layer.style.setProperty('--total-scale-factor',String(viewport.scale * (viewport.userUnit || 1)));
    box.append(layer);
    const textLayer = new state.TextLayer({container:layer,textContentSource:text,viewport});
    await textLayer.render();
    if (layer.isConnected) paint();
  }
  function sorted() {
    return records.slice().sort((a,b) => a.page-b.page || a.chapter-b.chapter || a.offset-b.offset || a.created-b.created);
  }
  async function save(mark) {
    if (unavailable) return false;
    const next = {id:crypto.randomUUID(),created:Date.now(), ...mark, updated:Date.now()};
    try { await Personal.saveMark(next); }
    catch { toast('无法保存笔记，请检查本机存储'); return false; }
    records = [...records.filter(m => m.id !== next.id),next];
    dismiss();
    paint();
    if (panel.open) render();
    toast(labels[next.kind]+'已保存');
    return true;
  }
  async function jump(mark) {
    panel.close();
    persist();
    setReaderControls(false);
    if (state.pdf) {
      await state.pdfReader.goTo(mark.page,mark.offset,mark.horizontal);
    } else await showChapter(mark.chapter,mark.offset);
    if (!mark.raw) return;
    // The virtualized PDF layer becomes available just after its page canvas.
    for (let i=0; i<30 && !rootOf(mark); i++) await new Promise(r => setTimeout(r,40));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const root = rootOf(mark), range = root && locate(root,mark);
      if (!range) return toast('已返回原页，未找到完全匹配的文字');
      const rect = range.getBoundingClientRect();
      const view = state.pdf ? $('pdf-view') : frame.contentDocument.scrollingElement;
      view.scrollTop += rect.top - view.clientHeight*.35;
      if (state.pdf && (rect.left < 0 || rect.right > view.clientWidth)) view.scrollLeft += rect.left - 24;
      if (mark.kind === 'quote') {
        const sel = root.ownerDocument.getSelection();
        sel.removeAllRanges(); sel.addRange(range);
      }
    }));
  }
  function edit(mark) {
    writing = mark;
    $('note-selection').textContent = mark.quote || mark.label;
    $('note-body').value = mark.note || '';
    editor.showModal();
    $('note-body').focus();
  }
  function render() {
    const list = $('note-entries');
    list.replaceChildren();
    $('export-notes').disabled = !records.length;
    if (!records.length) list.append(tag('p','选中文字后可以划线、写批注或摘录。没有可选文字的页面也能添加书签和批注。'));
    for (const mark of sorted()) {
      const article = document.createElement('article');
      const link = button(labels[mark.kind]+' · '+mark.label+' ↗', () => jump(mark).catch(() => toast('无法返回该位置')));
      article.append(link);
      if (mark.quote) article.append(tag('blockquote',mark.quote));
      if (mark.note) article.append(tag('p',mark.note));
      if (mark.kind === 'note') article.append(button('编辑',()=>edit(mark)));
      else if (mark.quote) article.append(button('写批注',()=>edit({ ...mark, id:crypto.randomUUID(), kind:'note' })));
      article.append(button('删除', async () => {
        if (!confirm('删除这条'+labels[mark.kind]+'？')) return;
        try { await Personal.removeMark(mark.id); }
        catch { return alert('删除失败，请重试'); }
        records = records.filter(m => m.id !== mark.id);
        render(); paint();
      }));
      list.append(article);
    }
  }
  bar.addEventListener('pointerdown', e => e.preventDefault());
  $('dismiss-selection').onclick = dismiss;
  for (const btn of bar.querySelectorAll('[data-kind]')) btn.onclick = () => {
    if (!picked) return;
    const mark = {...picked,kind:btn.dataset.kind};
    if (mark.kind === 'note') { clear(); edit(mark); }
    else save(mark);
  };
  $('note-form').onsubmit = async e => {
    e.preventDefault();
    const note = $('note-body').value.trim();
    if (note && await save({...writing,kind:'note',note})) editor.close();
  };
  $('cancel-note').onclick = () => editor.close();
  $('page-note').onclick = () => edit(position());
  $('notes-toggle').onclick = async () => {
    dismiss();
    try { records = await Personal.allMarks(state.book.path); }
    catch { return toast('无法读取本机笔记'); }
    render();
    panel.showModal();
  };
  $('close-notes').onclick = () => panel.close();
  $('add-bookmark').onclick = () => {
    const pos = position();
    if (records.some(m => m.kind==='bookmark' && m.page===pos.page && m.chapter===pos.chapter && Math.abs(m.offset-pos.offset)<.001)) return toast('这里已有书签');
    save({...pos,kind:'bookmark',label:pos.label+' · '+Math.round(pos.offset*100)+'%'});
  };
  $('export-notes').onclick = () => {
    const contents = ['# '+state.book.title, ...sorted().map(m=>'## '+labels[m.kind]+' · '+m.label+'\n\n'+
      (m.quote ? '> '+m.quote.replaceAll('\n','\n> ')+'\n\n' : '')+(m.note||''))].join('\n\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([contents],{type:'text/markdown;charset=utf-8'}));
    a.download = state.book.title.replace(/[\\/:*?"<>|]/g,'-')+'-阅读笔记.md';
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  document.head.append(tag('style',markerStyle));
  watch(document);
  return {bindChapter, pdfLayer, async load() {
    try { records = await Personal.allMarks(state.book.path); }
    catch { unavailable=true; toast('本机存储不可用，笔记功能已暂停'); }
  }, ready() {
    if (state.ready && !unavailable) $('pick-text').disabled = $('add-bookmark').disabled = $('notes-toggle').disabled = false;
  }};
}
