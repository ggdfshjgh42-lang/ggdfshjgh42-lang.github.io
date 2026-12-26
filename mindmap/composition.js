// One coordinate system for the node, editable preview and PNG export.
const BoardComposition = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const clamp = n => Math.max(0, Math.min(1, n));
  function measure(item, text, hasText) {
    const list = BoardData.photos(item), kind = item.shape || item.nodeShape;
    const factor = kind === 'diamond' ? 2 : ['ellipse','oval','pill'].includes(kind) ? Math.SQRT2 : 1;
    const loose = item.picture.loose && !hasText;
    const pad = loose ? 0 : item.shape ? 7 : 12;
    const lines = hasText ? text.lines : [], caption = lines.length * text.lh;
    const tw = hasText ? text.content : 0, gap = hasText ? 8 : 0;
    const mode = item.arrange || 'above', side = ['left','right'].includes(mode);
    const cols = side ? 1 : Math.ceil(Math.sqrt(list.length)), rows = Math.ceil(list.length / cols);
    const cw = ((item.w || 0) / factor - pad * 2 - (side ? tw + gap : 0) - (cols - 1)*8) / cols;
    const ch = ((item.h || 0) / factor - pad * 2 - (side ? 0 : caption + gap) - (rows - 1)*8) / rows;
    const pictures = list.map(p => {
      const ratio = (item.shape ? Math.min(Math.max(36,cw) / p.w, Math.max(36,ch) / p.h)
        : p.size / Math.max(p.w,p.h)) * (p.zoom || 1);
      return { id:p.id, w:p.w * ratio, h:p.h * ratio };
    });
    const cellW = Math.max(...pictures.map(p => p.w)), cellH = Math.max(...pictures.map(p => p.h));
    const gw = cols * (cellW+8)-8, gh = rows * (cellH+8)-8;
    const natural = key => Math.max(...pictures.map((p,i) => p[key]/(list[i].zoom || 1)));
    // In manual mode shrinking a photo should leave room for moving it.
    const manualW = mode === 'free' ? cols*(natural('w')+8) + 24 : 0;
    const manualH = mode === 'free' ? rows*(natural('h')+8) + caption + gap + 24 : 0;
    const iw = Math.max(manualW, (item.w || 0)/factor - 2*pad, side ? gw + gap + tw : Math.max(tw,gw));
    const ih = Math.max(manualH, (item.h || 0)/factor - 2*pad, side ? Math.max(gh,caption) : gh + caption + gap);
    const w = (iw+2*pad)*factor, h = (ih+2*pad)*factor;
    const sign = ['below','right'].includes(mode) ? -1 : 1;
    const position = (target, x, y, width, height) => {
      if (mode === 'free' && Number.isFinite(target.px) && Number.isFinite(target.py)) {
        x = (target.px - .5) * (iw - width);
        y = (target.py - .5) * (ih - height);
      }
      return { x,y };
    };
    pictures.forEach((p,i) => {
      const col = i % cols, row = Math.floor(i/cols);
      const n = Math.min(cols, list.length - row*cols);
      const x = (col - (n-1)/2) * (cellW+8) - (side ? sign*(tw+gap)/2 : 0);
      const y = (row - (rows-1)/2) * (cellH+8) - (side ? 0 : sign*(caption+gap)/2);
      Object.assign(p,position(list[i],x,y,p.w,p.h));
    });
    const t = position(item,side ? sign*(gw+gap)/2 : 0,side ? 0 : sign*(gh+gap)/2,tw,caption);
    const radius = loose || item.paperShape ? 0 : kind === 'rect' ? 1 : kind === 'pill' ? h/2 : text.radius;
    return { ...text, lines, content:tw, w,h,iw,ih,radius,pictures,textX:t.x,textY:t.y };
  }
  function paint(el, sz) {
    const place = (child,x,y) => {
      child.style.left = 'calc(50% + '+x+'px)';
      child.style.top = 'calc(50% + '+y+'px)';
    };
    place(el.firstElementChild,sz.textX,sz.textY);
    const images = [...el.querySelectorAll('img')];
    sz.pictures.forEach((p,i) => {
      let img = images[i];
      if (!img) {
        img = new Image();
        img.draggable = false;
        el.append(img);
      }
      if (img.dataset.picture !== p.id) {
        img.alt = '配图 ' + (i+1);
        img.dataset.picture = p.id;
        img.dataset.index = i;
        BoardPictures.source(p.id).then(url => {
          if (img.dataset.picture === p.id) img.src = url;
        }).catch(() => { img.alt = '图片丢失，请从备份恢复'; });
      }
      img.style.width = p.w+'px';
      img.style.height = p.h+'px';
      place(img,p.x,p.y);
    });
    images.slice(sz.pictures.length).forEach(img => img.remove());
  }
  function open(item, index, layout, boxStyle, apply) {
    const dialog = $('composition'), preview = $('sample-area'), sample = $('sample-content');
    const draft = structuredClone(item), list = BoardData.photos(draft);
    const table = draft.type === 'table';
    const color = table ? {text:'#344359',fill:'#fff'} : boxStyle(draft);
    const initial = table ? (draft.fontWeight || 400)+' '+(draft.fontSize || 16)+'px' : layout(draft).font;
    const [weight,size] = initial.split(' ');
    $('font-size').value = parseInt(size);
    $('font-weight').value = weight;
    const defaultColor = color.text.length === 4 ? '#' + [...color.text.slice(1)].map(c=>c+c).join('') : color.text;
    $('font-color').value = draft.fontColor || defaultColor;
    $('photo-layout').hidden = !list.length;
    $('arrange').value = draft.arrange || 'above';
    $('reset-font').onclick = () => {
      draft.fontColor = draft.fontWeight = draft.fontSize = undefined;
      const initial = table ? '400 16px' : layout(draft).font;
      $('font-size').value = parseInt(initial.split(' ')[1]);
      $('font-weight').value = initial.split(' ')[0];
      $('font-color').value = defaultColor;
      update();
    };
    let sz, zoom, drag;
    const move = (target, rect, x, y) => {
      target.px = clamp(.5 + x / Math.max(1,sz.iw - rect.w));
      target.py = clamp(.5 + y / Math.max(1,sz.ih - rect.h));
    };
    function update() {
      if (sample.childElementCount === 0) sample.append(document.createElement('span'));
      sample.style.background = color.fill;
      sample.style.color = draft.fontColor || color.text;
      if (table) {
        sample.firstChild.textContent = draft.cells.flat().find(Boolean) || '表格文字';
        sample.style.font = (draft.fontWeight || 400)+' '+(draft.fontSize || 16)+'px system-ui';
        return;
      }
      sz = layout(draft);
      zoom = Math.min(1, (preview.clientWidth-18)/sz.w, (preview.clientHeight-18)/sz.h);
      Object.assign(sample.style,{width:sz.w+'px',height:sz.h+'px',font:sz.font,lineHeight:sz.lh+'px',
        transform:'scale('+zoom+')', borderRadius: ['ellipse','oval'].includes(draft.shape || draft.nodeShape) ? '50%' : sz.radius+'px'});
      sample.firstChild.textContent = sz.lines.join('\n');
      if (list.length) {
        paint(sample,sz);
        $('photo-choice').value = index;
        $('scale-photo').value = Math.round((list[index].zoom || 1) * 100);
        $('scale-value').textContent = $('scale-photo').value + '%';
        $('previous-slot').disabled = !index;
        $('next-slot').disabled = index >= list.length-1;
        $('drag-instructions').hidden = draft.arrange !== 'free';
        sample.classList.toggle('manual', draft.arrange === 'free');
        for (const img of sample.querySelectorAll('img')) img.classList.toggle('current', +img.dataset.index === index);
      }
    }
    sample.style.cssText = '';
    sample.className = list.length ? 'with-picture' : '';
    sample.replaceChildren();
    $('photo-choice').replaceChildren(...list.map((_,i) => new Option('第 '+(i+1)+' 张',i)));
    $('photo-choice').onchange = e => { index = +e.target.value; update(); };
    $('font-size').oninput = e => { if (e.target.validity.valid && e.target.value) {draft.fontSize=+e.target.value;update();} };
    $('font-weight').onchange = e => { draft.fontWeight=+e.target.value; update(); };
    $('font-color').oninput = e => { draft.fontColor=e.target.value; update(); };
    $('scale-photo').oninput = e => { list[index].zoom=+e.target.value/100; update(); };
    for (const [id,delta] of [['previous-slot',-1],['next-slot',1]]) $(id).onclick = () => {
      const next = index+delta;
      const a = list[index], b = list[next];
      [a.px,b.px] = [b.px,a.px];
      [a.py,b.py] = [b.py,a.py];
      [list[index],list[next]] = [b,a];
      index = next;
      BoardData.replace(draft,list);
      update();
    };
    $('arrange').onchange = e => {
      if (e.target.value === 'free') {
        for (const [i,p] of sz.pictures.entries()) move(list[i],p,p.x,p.y);
        move(draft,{w:sz.content,h:sz.lines.length*sz.lh},sz.textX,sz.textY);
      }
      draft.arrange = e.target.value;
      update();
    };
    sample.onpointerdown = e => {
      if (!list.length || e.target === sample) return;
      const image = e.target.tagName === 'IMG';
      if (image) { index = +e.target.dataset.index; update(); }
      if (draft.arrange !== 'free') return;
      sample.setPointerCapture(e.pointerId);
      const rect = image ? sz.pictures[index] : {x:sz.textX,y:sz.textY,w:sz.content,h:sz.lines.length*sz.lh};
      drag = {target:image ? list[index] : draft, rect, x:e.clientX,y:e.clientY};
    };
    sample.onpointermove = e => {
      if (!drag || !sample.hasPointerCapture(e.pointerId)) return;
      move(drag.target, drag.rect, drag.rect.x + (e.clientX-drag.x)/zoom,drag.rect.y+(e.clientY-drag.y)/zoom);
      update();
    };
    sample.onlostpointercapture = () => { drag=null; };
    $('apply-layout').onsubmit = e => {
      e.preventDefault(); dialog.close();
      apply(draft,index);
    };
    $('cancel-layout').onclick = () => dialog.close();
    dialog.onclose = () => sample.replaceChildren();
    dialog.showModal();
    update();
  }
  return {measure,paint,open};
})();
