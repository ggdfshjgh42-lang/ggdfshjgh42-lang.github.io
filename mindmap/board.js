(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('canvas'), paper = $('paper'), format = $('format');
  const svgNS = 'http://www.w3.org/2000/svg';
  const storeKey = 'qingtu.freeboard.v1';
  const uid = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mobile = () => canvas.clientWidth <= 680;
  const isTouch = matchMedia('(pointer:coarse)').matches;
  const make = (tag, attrs, parent) => {
    const el = document.createElementNS(svgNS, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (parent) parent.append(el);
    return el;
  };
  const colors = {
    note:   { name:'奶油黄', fill:'#faf6be', border:'#ddd49c', text:'#403a2b', line:'#96824c', chip:'#faf6be' },
    paper:  { name: '白色', fill: '#ffffff', border: '#d7dfea', text: '#2d394d', line: '#37465a', chip: '#ffffff' },
    blue:   { name: '蓝色', fill: '#237cf4', border: '#1974ee', text: '#ffffff', line: '#247af3', chip: '#247af3' },
    sky:    { name: '浅蓝', fill: '#e3f1ff', border: '#a2cefd', text: '#1d65b9', line: '#6faafa', chip: '#a2cefd' },
    mint:   { name: '薄荷绿', fill: '#dcf7ed', border: '#90dec1', text: '#117d62', line: '#4bc39f', chip: '#7bd8b6' },
    orange: { name: '杏橙', fill: '#ffefd8', border: '#ffce8c', text: '#aa5d0e', line: '#f4a744', chip: '#ffbd66' },
    purple: { name: '紫色', fill: '#f0e9ff', border: '#cdb5fc', text: '#704bb8', line: '#ac88ef', chip: '#c6a4ff' }
  };
  function box(x, y, text, tone = 'paper') {
    return { type: 'box', id: uid(), x, y, text, tone };
  }
  function arrow(from, to, tone = 'paper') {
    return { type: 'arrow', id: uid(), from, to, tone };
  }
  const isBlock = item => item?.type === 'box' || item?.type === 'table';
  const isNode = item => item?.type === 'box' && Object.hasOwn(item, 'parentId');
  const topicShapes = ['round', 'rect', 'oval', 'pill', 'diamond'];
  // Original design presets. Layout families researched in Xmind Structure and MindNode styling guides.
  const mindSkins = {
    cream:{id:'cream',name:'奶油便签',desc:'左右平衡 · 方形便签',split:true,route:'curve',forms:['rect','rect','rect'],panel:'#faf8ef',fills:['#faf6be','#fff4cb','#fffbeb'],ink:'#55482b',line:'#a48743'},
    teal:{id:'teal',name:'青岚曲线',desc:'向右展开 · 圆润曲线',split:false,route:'curve',forms:['pill','pill','round'],panel:'#ecf8f6',fills:['#1e6463','#cdeee8','#eff9f7'],ink:'#153e3d',rootInk:'#fff',line:'#4c9b91'},
    night:{id:'night',name:'夜航双翼',desc:'左右展开 · 深蓝层次',split:true,route:'curve',forms:['round','round','pill'],panel:'#eaf0fa',fills:['#24354d','#384f70','#e1eafa'],ink:'#24354d',rootInk:'#fff',branchInk:'#fff',line:'#748bb6'},
    rose:{id:'rose',name:'雾粉折线',desc:'向右展开 · 几何折线',split:false,route:'elbow',forms:['rect','round','rect'],panel:'#fdf1f1',fills:['#804750','#f4dce0','#fff3f4'],ink:'#61353e',rootInk:'#fff',line:'#b16f7b'}
  };
  function skinOf(item){return Object.hasOwn(mindSkins,item?.mindSkin)?mindSkins[item.mindSkin]:null}
  function styleMind(item,skin,depth){
    item.mindSkin=skin.id;item.mindDepth=depth;
    item.nodeShape=skin.forms[Math.min(2,depth)];
    return item;
  }
  function rootOf(node) {
    if (!isNode(node)) return;
    const seen = new Set();
    while (node.parentId) {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      const p = obj.get(node.parentId);
      if (!isNode(p)) return;
      node = p;
    }
    return node;
  }
  function syncTrees() {
    for (const root of board.items) {
      if (!isNode(root) || root.parentId || !root.treeAuto) continue;
      const split=!!skinOf(root)?.split;
      for(const direction of (split?[1,-1]:[1])){
      const cols=[], ordered=[], kids=new Map(), size=new Map(), depth=new Map();
      const seen=new Set();
      const collect=(node, d)=>{
        if (seen.has(node.id)) return;
        seen.add(node.id); ordered.push(node); depth.set(node.id,d);
        const s=layout(node); size.set(node.id,s);
        cols[d]=Math.max(cols[d]||0,s.w);
        let ns=node.collapsed?[]:(children.get(node.id)||[]);
        if(split&&d===0)ns=ns.filter((_,i)=>(i%2?-1:1)===direction);
        kids.set(node.id,ns.filter(n=>!seen.has(n.id)));
        for(const n of kids.get(node.id)) collect(n,d+1);
      };
      collect(root,0);
      const ys=new Map();
      if (ordered.some(n => n.picture || n.fontSize)) {
        // Only the branch with a picture needs extra height. Allocate its
        // space bottom-up, then center each group of children on its parent.
        const height = new Map(), childHeight = new Map(), gap = 35;
        for (const node of [...ordered].reverse()) {
          const group = kids.get(node.id);
          const total = group.reduce((sum, n) => sum + height.get(n.id), 0) + Math.max(0, group.length - 1) * gap;
          childHeight.set(node.id, total);
          height.set(node.id, Math.max(total, size.get(node.id).h));
        }
        ys.set(root.id, 0);
        for (const node of ordered) {
          let top = ys.get(node.id) - childHeight.get(node.id) / 2;
          for (const child of kids.get(node.id)) {
            ys.set(child.id, top + height.get(child.id) / 2);
            top += height.get(child.id) + gap;
          }
        }
      } else {
        // Keep the original, evenly spaced layout for text-only trees.
        const rowGap = Math.max(40, ...Array.from(size.values(), s => s.h + 35));
        let i = 0;
        function walk(n) {
          const rows = kids.get(n.id).map(walk);
          const y = rows.length ? (rows[0] + rows.at(-1)) / 2 : i++ * rowGap;
          ys.set(n.id, y);
          return y;
        }
        walk(root);
      }
      const y0=ys.get(root.id), x0=root.freeX??root.x, anchorY=root.freeY??root.y;
      const xs=[x0];for(let i=1;i<cols.length;i++)xs[i]=xs[i-1]+direction*((cols[i-1]+cols[i])/2+92);
      for(const n of ordered){n.x=xs[depth.get(n.id)];n.y=anchorY+ys.get(n.id)-y0}
      }
    }
  }
  const shapeTools = ['rect', 'ellipse', 'line', 'connector'];
  const linkTools = ['arrow', 'line', 'connector'];
  function shape(kind, area) {
    return { ...box(area.x, area.y, '', 'note'), shape:kind, paperShape:true,
      w:Math.max(22,area.w), h:Math.max(22,area.h), outline:'note',thickness:2,noBorder:true,clearFill:false };
  }
  function table(p) {
    const width = mobile() ? Math.floor((innerWidth - 48) / 3) : 122;
    return { id: uid(), type: 'table', x: p.x, y: p.y, tone: 'sky', width,
      cells: Array.from({ length: 3 }, () => ['', '', '']) };
  }
  function drawing(x, y, strokes, scale = 1) {
    return { type: 'ink', id: uid(), x, y, strokes, scale };
  }
  function blank(name) {
    return { id: uid(), name, items: [] };
  }

  // The example is made of ordinary editable boxes, connections and pen strokes.
  function sample() {
    const board = blank('周末露营计划'), items = board.items;
    const narrow = mobile();
    const portrait = !narrow && innerWidth < 1000 && innerHeight > innerWidth * .86;
    const center = box(0, 0, '周末露营计划', 'blue');
    items.push(center);
    const branches = [
      [-1, -1, '营地选择', '湖畔草地', '松林营地', 'mint'],
      [ 1, -1, '装备清单', '帐篷和睡袋', '折叠桌椅', 'sky'],
      [-1,  1, '餐饮准备', '三明治', '手冲咖啡', 'orange'],
      [ 1,  1, '户外活动', '沿湖骑行', '看日落', 'purple']
    ];
    for (const [sx, sy, title, a, b, color] of branches) {
      const topic = box(sx * (narrow ? 91 : portrait ? 173 : 280), sy * (narrow ? 115 : portrait ? 167 : 142), title, color);
      items.push(topic, arrow({ id: center.id }, { id: topic.id }, color));
      for (const [i, text] of (narrow ? [a] : [a, b]).entries()) {
        const leaf = portrait ? box(sx * (i ? 262 : 84), sy * 310, text) :
          box(sx * (narrow ? 91 : 491), narrow ? sy * 208 : topic.y + (i ? 55 : -55), text);
        items.push(leaf, arrow({ id: topic.id }, { id: leaf.id }, color));
      }
    }
    // A small freehand camping sketch above the title.
    const night = '#315ea2', sea = '#3887ef', sun = '#ffae2e', pine = '#30aa89';
    items.push(drawing(0, narrow ? -286 : -113, [
      [sun, 2.7, 'M-46 -19 C-47 -33 -26 -34 -26 -20 C-26 -8 -44 -7 -46 -19Z M-36 -37l.6 -5 M-48 -32l-4 -4 M-53 -20l-6 .5 M-48 -9l-4 4 M-23 -33l4 -4 M-19 -21l5 -1'],
      [pine, 2.8, 'M-67 26l1 -16 M-66 -14 Q-70 -4 -77 3l7 -.5 -12 13 8 -1 -10 11q16 -3 34 0l-10 -12 7 .5 -10 -13 6 1Z M65 33l-.5 -14 M65 -3l-10 16 6 -1 -10 11 7 -.7 -9 10q15 -2 30 -1l-8 -10 6 .4 -10 -11 6 1Z'],
      [night, 2.6, 'M-93 39Q-68 36 -38 38 M30 38Q61 36 88 38 M-77 44l23 -.6 M54 43q14 -.7 19 .4'],
      [sea, 3.1, 'M-50 36Q-35 17 -16 -15L22 -18Q36 13 50 34Q33 38 9 38Z M-16 -15Q-7 10 9 38 M-21 -22l5 7 6 -9 M18 -25l4 7 5 -8'],
      [night, 2.7, 'M-38 36Q-22 16 -17 .5Q-14 17 -2 36 M-17 2L-19 36 M-32 31l12 -6 M-13 27l7 4'],
      [sea, 2.3, 'M14 31q16 -1 26 -2 M23 -11l6 14 M1 -10l9 20 M-53 29l-4 12 M51 28l7 12'],
      [night, 2.4, 'M33 -28q5 -2 10 5 4 -9 11 -8 M56 -14q4 -.6 7 4 4 -7 10 -7']
    ], narrow ? .73 : portrait ? .78 : 1));
    if (!narrow) {
      items.push(drawing(portrait ? -262 : -490, portrait ? 344 : 231, [[sun, 3.3, 'M-45 1Q-3 -7 43 -2 M-32 5Q-7 1 16 2']]));
      items.push(drawing(portrait ? 317 : 553, portrait ? -343 : -229, [[sun, 3.5, 'M-7 5l3 -14 M2 9l12 -11 M7 17l14 -3']]));
      items.push(drawing(portrait ? 250 : 368, portrait ? 205 : 182, [['#9972f1', 2.5, 'M-1 -14Q1 -2 12 -1Q2 1 1 14Q-1 3 -12 2Q-3 -2 -1 -14Z M15 -16l1 7m-4 -3 7 -1']]));
    }
    return board;
  }

  let state, board;
  let lockedStorage = false;
  try {
    const raw = localStorage.getItem(storeKey);
    if (raw) {
      const data = JSON.parse(raw);
      if (!Array.isArray(data.boards) || !data.boards.length || !data.boards.every(b =>
        b && typeof b.name === 'string' && Array.isArray(b.items) && b.items.every(i =>
          i && (i.type === 'ink' ? Array.isArray(i.strokes) : Object.hasOwn(colors, i.tone))
        ))) throw Error('Invalid board');
      state = data;
    }
  } catch { lockedStorage = true; }
  if (!state) state = { boards: [sample()] };
  board = state.boards.find(b => b.id === state.active) || state.boards[0];
  const view = { x: 0, y: 0, s: 1 };
  let selected = null, editing = null, tool = 'select', gesture = null, pending = null;
  let space = false, hintTimer, saveTimer, lastTap;
  const hands = new Map(), undoStack = [], redoStack = [];
  const elements = new Map(), sizes = new Map(), obj = new Map();
  let visibleItems = [], paintBorder = false, activeCell = { row: 0, col: 0 };
  const children = new Map();
  const measure = document.createElement('canvas').getContext('2d');
  const family = getComputedStyle(document.body).fontFamily;
  const screen = p => ({ x: p.x * view.s + view.x, y: p.y * view.s + view.y });
  const world = p => ({ x: (p.x - view.x) / view.s, y: (p.y - view.y) / view.s });
  const pointer = e => ({ x: e.clientX, y: e.clientY });
  const point = p => p.x + ' ' + p.y;
  const snapshot = () => JSON.stringify(board.items);
  const { pictureIds, photos } = BoardData;
  const groupIds = new Set();
  let photoIndex = 0, viewTimer, snapEnabled = true;
  const storedPictures = pictureIds(state.boards);
  function releasePictures() {
    const used = pictureIds(state.boards), obsolete = [];
    for (const id of used) storedPictures.add(id);
    for (const id of storedPictures) {
      // Redo, undo and duplicated elements can all point at the same blob.
      if (used.has(id) || editing?.before.includes(id) || undoStack.some(s => s.includes(id)) || redoStack.some(s => s.includes(id))) continue;
      storedPictures.delete(id);
      obsolete.push(id);
    }
    if (obsolete.length) BoardPictures.discard(obsolete).catch(() => {});
  }
  function hint(text, duration = 2200) {
    clearTimeout(hintTimer);
    $('hint').textContent = text;
    $('hint').hidden = !text;
    if (text && duration) hintTimer = setTimeout(() => hint(''), duration);
  }
  function save() {
    clearTimeout(saveTimer);
    state.active = board.id;
    let failed = lockedStorage;
    if (!failed) {
      try { localStorage.setItem(storeKey, JSON.stringify(state)); }
      catch { failed = true; }
    }
    $('saved').classList.toggle('error', failed);
    $('saved').querySelector('.icon').style.display = failed ? 'none' : '';
    $('saved').querySelector('span').textContent = failed ? '未能保存，请导出备份' : '已保存到本机';
    if (!failed && storedPictures.size) releasePictures();
  }
  function historyButtons() {
    $('undo').disabled = !undoStack.length && !editing;
    $('redo').disabled = !redoStack.length || !!editing;
  }
  function commit(before) {
    if (before !== snapshot()) {
      undoStack.push(before);
      if (undoStack.length > 70) undoStack.shift();
      redoStack.length = 0;
    }
    render();
    save();
  }
  function step(from, to) {
    if (editing) finishEdit();
    cancelGesture();
    if (!from.length) return;
    to.push(snapshot());
    board.items = JSON.parse(from.pop());
    selected = null;
    groupIds.clear();
    render();
    save();
  }

  // Text layout is shared by the on-screen editor, connector geometry and PNG export.
  function wrap(text, font, width) {
    measure.font = font;
    const lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const c of paragraph) {
        if (measure.measureText(line + c).width > width && line) {
          lines.push(line);
          line = '';
        }
        line += c;
      }
      lines.push(line);
    }
    return lines;
  }
  // The picture and caption share a center. Inscribe their rectangular content
  // inside curved/diamond shapes so that neither text nor image is cropped.
  function layout(item) {
    let [size, weight, padding, margin, radius] = item.shape ? [17, 500, 12, 9, 5] : item.tone === 'blue' ?
      [23, 600, 29, 17, 18] : item.tone === 'paper' ? [17, 500, 21, 11, 12] : [19, 600, 25, 14, 15];
    size = item.fontSize || size;
    weight = item.fontWeight || weight;
    const font = weight + ' ' + size + 'px ' + family;
    const ellipse = item.shape === 'ellipse';
    const limit = item.shape ? Math.max(68, item.w * (ellipse ? .72 : 1) - 2 * padding - 6) : 310;
    const placeholder = !item.shape || editing?.item === item ? '输入文字' : '';
    const lines = wrap(item.text || placeholder, font, limit);
    let max = 0;
    for (const line of lines) max = Math.max(max, measure.measureText(line).width);
    const lh = Math.round(size * 1.45), content = Math.max(Math.ceil(max) + 5, size * 3.5);
    if (item.picture) return BoardComposition.measure(item, { lines, content, font, lh, radius }, !!item.text || editing?.item === item);
    if (item.shape) {
      const hasText = item.text || editing?.item === item;
      const w = hasText ? Math.max(item.w, (content + 2 * padding) * (ellipse ? 1.25 : 1)) : item.w;
      const h = hasText ? Math.max(item.h, (lines.length * lh + margin * 2) * (ellipse ? 1.25 : 1)) : item.h;
      return { lines, content: hasText ? Math.max(content, limit + 5) : 0, font, lh, radius:item.paperShape?0:radius, w, h };
    }
    const type=isNode(item)?item.nodeShape:null;
    const w=content+2*padding, h=lines.length*lh+margin*2;
    const scale=type==='diamond'?1.85:type==='oval'?1.2:1;
    return {lines,content,font,lh,radius:type==='rect'?1:type==='pill'?h/2:radius,w:w*scale,h:h*scale};
  }
  function boxStyle(item) {
    const color = colors[item.tone];
    if (item.picture?.loose && !item.text && editing?.item !== item) {
      return { ...color, fill: 'transparent', border: 'transparent', thickness: 0 };
    }
    const skin=skinOf(item);
    if(skin){
      const level=Math.min(2,item.mindDepth||0);
      const fill=item.mindCustom?color.fill:skin.fills[level];
      const text=item.mindCustom?color.text:(level===0&&skin.rootInk||level===1&&skin.branchInk||skin.ink);
      return {fill,text,border:fill,thickness:0};
    }
    if (!item.shape) return { ...color, thickness: 1.25 };
    return { fill: item.clearFill ? 'transparent' : color.fill,
      text: item.clearFill ? colors.paper.text : color.text,
      border: colors[item.outline].line, thickness: item.noBorder ? 0 : item.thickness };
  }
  function updateBox(item, el) {
    const sz = layout(item), color = boxStyle(item);
    sizes.set(item.id, sz);
    Object.assign(el.style, {
      left: item.x - sz.w / 2 + 'px', top: item.y - sz.h / 2 + 'px',
      width: sz.w + 'px', height: sz.h + 'px',
      font: sz.font, lineHeight: sz.lh + 'px'
    });
    el.style.setProperty('--radius', item.shape === 'ellipse' || item.nodeShape === 'oval' ? '50%' : sz.radius + 'px');
    if (isNode(item)) el.dataset.nodeShape=item.nodeShape||'round';
    el.style.borderWidth = color.thickness + 'px';
    el.style.setProperty('--line', color.border);
    el.style.setProperty('--fill', color.fill);
    el.style.setProperty('--text', item.fontColor || color.text);
    el.classList.toggle('solid', item.tone === 'blue' && !item.shape && !skinOf(item));
    el.classList.toggle('paper-finish',!!skinOf(item)||!!item.paperShape&&!item.clearFill);
    if (item.shape) { el.classList.add('shape'); el.dataset.shape = item.shape; }
    if (item.legacyNote) el.title = '备注：' + item.legacyNote;
    el.classList.toggle('with-picture', !!item.picture);
    el.classList.toggle('loose-picture', !!item.picture?.loose && !item.text);
    if (item.picture) BoardComposition.paint(el, sz);
    const child = el.firstElementChild;
    if (child.tagName !== 'TEXTAREA') {
      child.textContent = sz.lines.join('\n');
      child.style.whiteSpace = 'pre';
    }
    child.style.width = sz.content + 'px';
    child.style.height = sz.lh * sz.lines.length + 'px';
  }
  function tableSize(item) {
    const width = item.width, size = item.fontSize || 16, lh = Math.round(size * 1.375);
    const fonts = [600,400].map(weight => (item.fontWeight || weight) + ' ' + size + 'px ' + family);
    let h = 0;
    const rows = item.cells.map((cells, r) => {
      const font = fonts[r ? 1 : 0], lines = cells.map(text => wrap(text, font, width - 23));
      const height = Math.max(44, 18 + lh * Math.max(...lines.map(group => group.length)));
      h += height;
      return { lines, font, height, top: h - height };
    });
    return { h, w: width * item.cells[0].length, rows, lh };
  }
  function updateTable(item, el) {
    const sz = tableSize(item), color = colors[item.tone];
    sizes.set(item.id, sz);
    Object.assign(el.style, {
      left: item.x - sz.w / 2 + 'px', top: item.y - sz.h / 2 + 'px',
      width: sz.w + 'px', height: sz.h + 'px',
      gridTemplateRows: sz.rows.map(r => r.height + 'px').join(' '),
      gridTemplateColumns: 'repeat(' + item.cells[0].length + ', ' + item.width + 'px)'
    });
    el.style.setProperty('--line', color.border);
    el.style.setProperty('--fill', color.fill);
    el.style.setProperty('--text', item.fontColor || color.text);
    if (el.childElementCount) {
      if (editing?.item === item) editing.input.style.height = (sz.rows[editing.row].height - 14) + 'px';
      return;
    }
    el.className = 'box grid-table';
    el.setAttribute('role', 'grid');
    sz.rows.forEach(({ lines }, row) => lines.forEach((group, col) => {
      const cell = document.createElement('div');
      cell.className = 'grid-cell' + (row === 0 ? ' header' : '');
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', '第' + (row + 1) + '行第' + (col + 1) + '列');
      cell.dataset.row = row;
      cell.dataset.col = col;
      cell.style.font = sz.rows[row].font;
      cell.style.lineHeight = sz.lh + 'px';
      if (item.fontColor) cell.style.color = item.fontColor;
      cell.textContent = group.join('\n');
      el.append(cell);
    }));
  }
  function bounds(item) {
    if (isBlock(item)) {
      const { w, h } = sizes.get(item.id);
      return { x: item.x - w / 2, y: item.y - h / 2, w, h };
    }
    const r = elements.get(item.id).getBBox();
    if (item.type === 'ink') return {
      x: item.x + r.x * item.scale, y: item.y + r.y * item.scale, w: r.width * item.scale, h: r.height * item.scale
    };
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }
  function extent() {
    if (!visibleItems.length) return null;
    let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
    for (const item of visibleItems) {
      const r = bounds(item);
      x = Math.min(x, r.x); y = Math.min(y, r.y);
      right = Math.max(right, r.x + r.w); bottom = Math.max(bottom, r.y + r.h);
    }
    return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
  }

  // Node links are derived from the tree. Folding a branch never removes user data.
  function subtree(item) {
    const result = [item], seen = new Set([item.id]);
    for (let i = 0; i < result.length; ++i) {
      for (const child of children.get(result[i].id) || []) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        result.push(child);
      }
    }
    return result;
  }
  function indexItems() {
    obj.clear();
    children.clear();
    for (const item of board.items) {
      obj.set(item.id, item);
      if (!isNode(item) || !item.parentId) continue;
      if (!children.has(item.parentId)) children.set(item.parentId, []);
      children.get(item.parentId).push(item);
    }
    const hidden = new Set();
    for (const item of board.items) {
      if (item.collapsed && !hidden.has(item.id)) {
        for (const child of subtree(item).slice(1)) hidden.add(child.id);
      }
    }
    visibleItems = board.items.filter(item => !hidden.has(item.id) &&
      !hidden.has(item.from?.id) && !hidden.has(item.to?.id));
    for (const item of board.items) {
      if (!isNode(item) || !item.parentId || hidden.has(item.id)) continue;
      const skin=skinOf(item);
      const link = { type:'arrow', id:'branch-' + item.id, branch:true, head:false, route:skin?.route, branchColor:skin?.line,
        from:{ id:item.parentId }, to:{ id:item.id }, tone:item.tone === 'paper' ? 'sky' : item.tone };
      visibleItems.push(link);
      obj.set(link.id, link);
    }
    if (hidden.has(selected) || !obj.has(selected)) selected = null;
  }

  // A free point remains independent. Bound ends follow the outline of their object.
  const resolve = end => end.id ? obj.get(end.id) : end;
  function connection(item) {
    const a = resolve(item.from), b = resolve(item.to);
    const dx = b.x - a.x, dy = b.y - a.y;
    const sa = sizes.get(a.id), sb = sizes.get(b.id);
    const gx = Math.abs(dx) - ((sa?.w || 0) + (sb?.w || 0)) / 2;
    const gy = Math.abs(dy) - ((sa?.h || 0) + (sb?.h || 0)) / 2;
    const horizontal = (gx > 15 && (item.branch || Math.abs(dx) * 1.1 >= Math.abs(dy))) || (gy <= 15 && gx > gy);
    const sign = Math.sign(horizontal ? dx : dy) || 1;
    const axis = horizontal ? { x: sign, y: 0 } : { x: 0, y: sign };
    function anchor(origin, size, side) {
      if (!size) return { x: origin.x, y: origin.y };
      const gap = side < 0 && item.head !== false ? 6 : 2;
      const across = horizontal ? clamp(dy * .1, -size.h * .19, size.h * .19) : clamp(dx * .24, -size.w * .31, size.w * .31);
      const fraction = 2 * across / (horizontal ? size.h : size.w);
      const ratio = origin.nodeShape === 'diamond' ? 1-Math.abs(fraction) :
        origin.shape === 'ellipse' || origin.nodeShape === 'oval' ? Math.sqrt(1 - fraction * fraction) : 1;
      const offset = (horizontal ? size.w : size.h) * ratio / 2 + gap;
      return {
        x: origin.x + (horizontal ? axis.x * offset : across) * side,
        y: origin.y + (horizontal ? across : axis.y * offset) * side
      };
    }
    const start = anchor(a, sa, 1), end = anchor(b, sb, -1);
    const len = distance(start, end);
    const bend = item.route === 'curve' || (!item.route && sa && sb && (horizontal ? gx : gy) > 18);
    let d = 'M' + point(start), angle;
    if (item.route === 'elbow') {
      const mid = horizontal ? (start.x + end.x) / 2 : (start.y + end.y) / 2;
      d += horizontal ? ' H' + mid + ' V' + end.y + ' H' + end.x : ' V' + mid + ' H' + end.x + ' V' + end.y;
      angle = Math.atan2(axis.y, axis.x);
    } else if (bend) {
      const reach = clamp((horizontal ? gx : gy) * .55, 0, 190);
      const c1 = { x: start.x + axis.x * reach, y: start.y + axis.y * reach };
      const c2 = { x: end.x - axis.x * reach, y: end.y - axis.y * reach };
      d += ' C' + point(c1) + ' ' + point(c2) + ' ' + point(end);
      angle = Math.atan2(axis.y, axis.x);
    } else {
      d += ' L' + point(end);
      angle = Math.atan2(end.y - start.y, end.x - start.x);
    }
    const wing = delta => ({
      x: end.x - Math.min(len * .4, 10.5) * Math.cos(angle + delta),
      y: end.y - Math.min(len * .4, 10.5) * Math.sin(angle + delta)
    });
    if (item.head !== false) d += ' M' + point(wing(.55)) + ' L' + point(end) + ' ' + point(wing(-.55));
    return { d, start, end };
  }
  function updateArrow(item) {
    const el = elements.get(item.id), { d } = connection(item);
    for (const path of el.children) path.setAttribute('d', d);
    el.firstElementChild.setAttribute('stroke', item.branchColor||colors[item.tone].line);
  }
  function linked(id) {
    for (const i of visibleItems) {
      if (i.type === 'arrow' && (i.from.id === id || i.to.id === id)) updateArrow(i);
    }
  }
  function positionInk(item, el) {
    el.setAttribute('transform', 'translate(' + point(item) + ') scale(' + item.scale + ')');
  }
  function render() {
    elements.clear(); sizes.clear(); indexItems(); syncTrees();
    for (const id of ['boxes', 'arrows', 'ink', 'preview']) $(id).replaceChildren();
    for (const item of visibleItems) {
      if (item.type === 'arrow') continue;
      let el;
      if (isBlock(item)) {
        el = document.createElement('div');
        if (item.type === 'table') updateTable(item, el);
        else {
          el.className = 'box';
          el.append(document.createElement('span'));
          updateBox(item, el);
          if (isNode(item)) {
            el.classList.add('topic');
            if (rootOf(item)?.treeAuto) el.classList.add('topic-auto');
            const add = document.createElement('button');
            add.type = 'button'; add.className = 'node-plus'; add.textContent = '+';
            add.title = '添加子主题'; add.setAttribute('aria-label', '为「' + (item.text||'未命名') + '」添加子主题');
            add.onclick = () => { if(tool==='select') { if(editing)finishEdit(); addTopic(item); } };
            el.append(add);
            if (item.collapsed && children.has(item.id)) {
              const count = document.createElement('button');
              count.className = 'fold-count';
              count.textContent = '+' + (subtree(item).length - 1);
              count.setAttribute('aria-label', '展开分支');
              el.append(count);
            }
          }
        }
        $('boxes').append(el);
      } else {
        el = make('g', {}, $('ink'));
        positionInk(item, el);
        for (const [color, width, d] of item.strokes) {
          make('path', { d, stroke: color, 'stroke-width': width }, el);
          make('path', { d, class: 'hit', 'stroke-width': 13, 'vector-effect': 'non-scaling-stroke' }, el);
        }
      }
      el.dataset.id = item.id;
      elements.set(item.id, el);
    }
    for (const item of visibleItems) {
      if (item.type !== 'arrow') continue;
      const el = make('g', item.branch ? { class: 'branch' } : { 'data-id': item.id }, $('arrows'));
      make('path', { 'stroke-width': 2.4 }, el);
      if (!item.branch) make('path', { class: 'hit', 'stroke-width': 16, 'vector-effect': 'non-scaling-stroke' }, el);
      elements.set(item.id, el);
      updateArrow(item);
    }
    $('title').textContent = board.name;
    document.title = board.name + ' · 轻图';
    $('empty').hidden = !!board.items.length || tool !== 'select';
    updateSelection();
    historyButtons();
  }

  function transform() {
    rememberView();
    paper.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.s + ')';
    paper.style.setProperty('--scale', view.s);
    let step = 24 * view.s;
    while (step < 16) step *= 2;
    while (step > 32) step /= 2;
    canvas.style.backgroundSize = step + 'px ' + step + 'px';
    canvas.style.backgroundPosition = (view.x - step / 2) + 'px ' + (view.y - step / 2) + 'px';
    $('percent').textContent = Math.round(view.s * 100) + '%';
    $('out').disabled = view.s <= .05;
    $('in').disabled = view.s >= 4;
    if (!gesture) updateSelection();
  }
  function fit() {
    const bounds = extent(), w = canvas.clientWidth, h = canvas.clientHeight;
    const top = mobile() ? 76 : 96, bottom = mobile() ? 142 : 78;
    let scale = bounds ? Math.min((w - (mobile() ? 40 : 100)) / bounds.w, (h - top - bottom) / bounds.h, 1.25) : 1;
    if (bounds && w >= 1150) scale = Math.min(scale, Math.max(1, w / 1450));
    if (scale > 1 && scale < 1.16 || board.items.length < 4 && scale > 1) scale = 1;
    view.s = clamp(Math.floor(scale * 100) / 100, .05, 4);
    view.x = w / 2 - (bounds ? (bounds.x + bounds.w / 2) * view.s : 0);
    view.y = (h + top - bottom) / 2 - (bounds ? (bounds.y + bounds.h / 2) * view.s : 0);
    transform();
  }
  function zoom(scale, at = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }) {
    const p = world(at);
    view.s = clamp(scale, .05, 4);
    view.x = at.x - p.x * view.s;
    view.y = at.y - p.y * view.s;
    transform();
  }
  function placeFormat(item) {
    const b = bounds(item), p = screen(b);
    const w = format.offsetWidth, h = format.offsetHeight;
    const minY = mobile() ? 68 : 90, maxX = canvas.clientWidth - w - 6;
    const maxY = Math.max(minY, canvas.clientHeight - (mobile() ? 135 : 76) - h);
    const width = b.w * view.s, height = b.h * view.s;
    if (p.x + width < 0 || p.x > canvas.clientWidth || p.y + height < 0 || p.y > canvas.clientHeight) {
      format.hidden = true;
      return;
    }
    const cx = p.x + (width - w) / 2, cy = p.y + (height - h) / 2;
    const choices = [[cx, p.y - h - 14], [cx, p.y + height + 14],
      [p.x + width + 14, cy], [p.x - w - 14, cy]];
    const obstacles = [];
    for (const block of visibleItems) {
      if (!isBlock(block)) continue;
      const rect = bounds(block), pos = screen(rect);
      obstacles.push({ x:pos.x, y:pos.y, w:rect.w * view.s, h:rect.h * view.s, self:block === item });
    }
    // Prefer the familiar position above the selection, then the least obstructed side.
    let best;
    for (const [left, top] of choices) {
      const x = clamp(left, 6, maxX), y = clamp(top, minY, maxY);
      let score = (Math.abs(x - left) + Math.abs(y - top)) * .2;
      for (const ob of obstacles) {
        const dx = Math.min(x + w, ob.x + ob.w) - Math.max(x, ob.x);
        const dy = Math.min(y + h, ob.y + ob.h) - Math.max(y, ob.y);
        if (dx > 0 && dy > 0) score += dx * dy * (ob.self ? 50 : 1);
      }
      if (!best || score < best.score) best = { x, y, score };
      if (score === 0) break;
    }
    format.style.left = best.x + 'px';
    format.style.top = best.y + 'px';
  }
  function resizeHandles(item) {
    const rect = bounds(item);
    const margin = 4 / view.s, radius = (isTouch ? 7 : 5) / view.s;
    const x = rect.x - margin, y = rect.y - margin;
    const w = rect.w + 2 * margin, h = rect.h + 2 * margin;
    make('rect', { x, y, width:w, height:h, stroke:'#1379f6', 'stroke-width':1.4 / view.s, rx:3 / view.s }, $('preview'));
    for (const corner of ['nw','ne','se','sw']) {
      make('circle', { class:'resize-point', 'data-corner':corner, r:radius, stroke:'#1379f6', 'stroke-width':1.7 / view.s,
        cx:x + (corner[1] === 'e' ? w : 0), cy:y + (corner[0] === 's' ? h : 0) }, $('preview'));
    }
  }
  function updateOptions(item) {
    $('picture-options').hidden = !item.picture;
    const count = photos(item).length;
    photoIndex = clamp(photoIndex, 0, Math.max(0,count-1));
    $('next-picture').hidden = count < 2;
    $('next-picture').textContent = (photoIndex + 1) + ' / ' + count + ' ›';
    $('typeset').hidden = !isBlock(item);
    $('clear-picture').hidden = !!item.picture?.loose && !item.text && count < 2;
    $('palette').hidden = !!item.picture?.loose && !item.text;
    $('shape-options').hidden = !item.shape;
    $('link-options').hidden = item.type !== 'arrow';
    $('mind-options').hidden = !isNode(item);
    $('table-options').hidden = item.type !== 'table';
    if (item.shape) {
      $('fill-mode').setAttribute('aria-pressed', !paintBorder);
      $('border-mode').setAttribute('aria-pressed', paintBorder);
      const cleared = paintBorder ? item.noBorder : item.clearFill;
      $('no-color').textContent = paintBorder ? '无边框' : '无填色';
      $('no-color').setAttribute('aria-pressed', !!cleared);
      $('line-width').textContent = '线宽 ' + item.thickness;
    }
    if (item.type === 'arrow') {
      const route = item.route || (item.from.id && item.to.id ? 'curve' : 'straight');
      for (const b of document.querySelectorAll('[data-route]')) b.setAttribute('aria-pressed', b.dataset.route === route);
      $('arrowhead').setAttribute('aria-pressed', item.head !== false);
    }
    if (isNode(item)) {
      $('topic-shape').value=item.nodeShape||'round';
      const auto=!!rootOf(item)?.treeAuto;
      $('topic-layout').setAttribute('aria-pressed',String(auto));
      $('topic-layout').textContent=auto?'自动树状':'自由拖拽';
      $('sibling').disabled = !item.parentId;
      $('fold').disabled = !children.has(item.id);
      $('fold').textContent = item.collapsed ? '展开' : '折叠';
    }
    if (item.type === 'table') {
      document.querySelector('[data-grid="row-"]').disabled = item.cells.length < 2;
      document.querySelector('[data-grid="col-"]').disabled = item.cells[0].length < 2;
    }
  }
  function updateSelection() {
    if (gesture && gesture.kind !== 'press') return;
    $('preview').replaceChildren();
    const item = obj.get(selected);
    for (const [id, el] of elements) {
      if (isBlock(obj.get(id))) {
        el.classList.toggle('selected', id === selected || groupIds.has(id));
        el.classList.toggle('locked', !!obj.get(id).locked);
      }
    }
    $('boxes').querySelectorAll('.hot').forEach(el => el.classList.remove('hot'));
    if (item?.type === 'table') {
      activeCell.row = clamp(activeCell.row, 0, item.cells.length - 1);
      activeCell.col = clamp(activeCell.col, 0, item.cells[0].length - 1);
      elements.get(item.id).children[activeCell.row * item.cells[0].length + activeCell.col].classList.add('hot');
    }
    format.hidden = !item || !!editing || !!pending;
    const multiple = groupIds.size > 1;
    $('boxes').classList.toggle('multiple',multiple);
    if (format.hidden) return;
    const compact = multiple || !!item.locked;
    format.classList.toggle('compact',compact);
    $('lock-selection').setAttribute('aria-pressed',String(!!item.locked));
    $('lock-selection').setAttribute('aria-label',item.locked ? '解锁' : '锁定');
    $('lock-selection').dataset.tip = item.locked ? '解锁' : '锁定';
    $('lock-selection').querySelector('path').setAttribute('d',item.locked ? 'M7 11V7a5 5 0 0110 0v4' : 'M7 11V7a5 5 0 0110 0');
    $('selection-count').textContent = multiple ? '已选 '+groupIds.size+' 个' : '已锁定';
    $('selection-count').hidden = !compact;
    $('remove').hidden = !!item.locked;
    $('duplicate').hidden = false;
    if (compact) {
      for (const i of chosen()) {
        const b = bounds(i), gap = 4/view.s;
        make('rect',{x:b.x-gap,y:b.y-gap,width:b.w+2*gap,height:b.h+2*gap,rx:gap,stroke:'#237866','stroke-width':1.6/view.s},$('preview'));
      }
      placeFormat(item);
      return;
    }
    if (item.type === 'arrow') {
      const { start, end, d } = connection(item);
      make('path', { d, stroke: '#147dff29', 'stroke-width': 8 / view.s }, $('preview'));
      for (const [key, pt] of [['from', start], ['to', end]]) {
        make('circle', { class: 'end', cx: pt.x, cy: pt.y, r: (isTouch ? 8 : 5.5) / view.s, 'stroke-width': 2 / view.s, 'data-end': key }, $('preview'));
      }
    } else if (item.type === 'ink') {
      const b = bounds(item), gap = 6 / view.s;
      make('rect', { x: b.x - gap, y: b.y - gap, width: b.w + 2 * gap, height: b.h + 2 * gap,
        stroke: '#1379f6', 'stroke-width': 1.5 / view.s, rx: gap, 'stroke-dasharray': 5 / view.s + ' ' + 3 / view.s }, $('preview'));
    }
    if (item.shape || item.picture) resizeHandles(item);
    $('edit').hidden = !isBlock(item);
    $('duplicate').hidden = item.type === 'arrow';
    updateOptions(item);
    const border = item.shape && paintBorder, filling = isBlock(item) && !border;
    const palette = $('palette');
    for (const btn of palette.children) {
      const tone = btn.dataset.tone, color = colors[tone];
      btn.style.setProperty('--sample', filling ? color.chip : color.line);
      btn.setAttribute('aria-label', tone === 'paper' && !filling ? '深灰' : color.name);
      const current = border ? (!item.noBorder && item.outline) : (!item.clearFill && item.tone);
      btn.setAttribute('aria-pressed', item.type === 'ink' ? item.strokes.every(s => s[0] === color.line) : current === tone);
    }
    placeFormat(item);
  }
  function select(id = null) {
    groupIds.clear();
    if (selected !== id) { paintBorder = false; photoIndex = 0; }
    selected = id;
    updateSelection();
  }
  for (const [name, color] of Object.entries(colors)) {
    const btn = document.createElement('button');
    btn.dataset.tone = name;
    btn.onclick = () => {
      const item = obj.get(selected);
      if (!item || item.locked || groupIds.size) return;
      const before = snapshot();
      if (item.type === 'ink') item.strokes.forEach(s => { s[0] = color.line; });
      else if (item.shape && paintBorder) { item.outline = name; item.noBorder = false; }
      else if (item.shape) { item.tone = name; item.clearFill = false; }
      else { item.tone = name; if(skinOf(item))item.mindCustom=true; }
      commit(before);
      focusBoard();
    };
    $('palette').append(btn);
  }

  const focusBoard = () => canvas.focus({ preventScroll: true });
  function changeSelected(change) {
    const item = obj.get(selected);
    if (!item || item.locked || groupIds.size) return;
    const before = snapshot();
    change(item);
    commit(before);
    focusBoard();
  }
  $('fill-mode').onclick = () => { paintBorder = false; updateSelection(); };
  $('border-mode').onclick = () => { paintBorder = true; updateSelection(); };
  $('no-color').onclick = () => changeSelected(item => {
    if (paintBorder) {
      item.noBorder = !item.noBorder;
      if (item.noBorder) item.clearFill = false;
    } else {
      item.clearFill = !item.clearFill;
      if (item.clearFill) item.noBorder = false;
    }
  });
  $('line-width').onclick = () => changeSelected(item => {
    item.noBorder = false;
    item.thickness = item.thickness === 1 ? 2 : item.thickness === 2 ? 4 : 1;
  });
  $('arrowhead').onclick = () => changeSelected(item => { item.head = item.head === false; });
  for (const btn of document.querySelectorAll('[data-route]')) {
    btn.onclick = () => changeSelected(item => { item.route = btn.dataset.route; });
  }
  function chosen() {
    return groupIds.size > 1 ? [...groupIds].map(id => obj.get(id)).filter(Boolean) :
      selected && obj.has(selected) ? [obj.get(selected)] : [];
  }
  function selectMany(ids) {
    const valid = [...new Set(ids)].filter(id => elements.has(id) && !obj.get(id)?.branch);
    select(valid[0]);
    if (valid.length > 1) {
      valid.forEach(id => groupIds.add(id));
      updateSelection();
    }
  }
  function descendants() {
    return [...new Set(chosen().flatMap(subtree))];
  }
  function removeSelected() {
    if (!selected) return;
    const before = snapshot();
    const removed = new Set(descendants().map(item => item.id));
    const affects = item => removed.has(item.id) || removed.has(item.from?.id) || removed.has(item.to?.id);
    if (board.items.some(item => item.locked && affects(item))) return hint('包含锁定对象，请先解锁');
    board.items = board.items.filter(item => !affects(item));
    if (removed.size > 1) hint('已删除 ' + removed.size + ' 个对象，可撤销');
    selected = null;
    groupIds.clear();
    commit(before);
    focusBoard();
  }
  function translate(item, origin, dx, dy) {
    if (item.type === 'arrow') {
      for (const k of ['from','to']) if (!origin[k].id) item[k] = { x:origin[k].x+dx, y:origin[k].y+dy };
    } else {
      item.x = origin.x + dx;
      item.y = origin.y + dy;
      if (Number.isFinite(origin.freeX)) {
        item.freeX = origin.freeX + dx;
        item.freeY = origin.freeY + dy;
      }
    }
  }
  function duplicate() {
    if (!selected) return;
    const before = snapshot(), copied = new Set(descendants());
    for (const link of board.items) {
      if (link.type === 'arrow' && copied.has(obj.get(link.from.id)) && copied.has(obj.get(link.to.id))) copied.add(link);
    }
    const ids = new Map([...copied].map(node => [node.id,uid()]));
    const next = chosen().map(node => ids.get(node.id));
    for (const node of copied) {
      const copy = structuredClone(node);
      copy.id = ids.get(node.id);
      delete copy.locked;
      if (ids.has(node.parentId)) copy.parentId = ids.get(node.parentId);
      if (node.type === 'arrow') {
        for (const end of [copy.from,copy.to]) if (ids.has(end.id)) end.id = ids.get(end.id);
      }
      translate(copy,node,24/view.s,36/view.s);
      board.items.push(copy);
    }
    groupIds.clear();
    selected = next[0];
    commit(before);
    selectMany(next);
    focusBoard();
  }
  $('lock-selection').onclick = () => {
    const before = snapshot(), items = chosen(), lock = !items.every(i => i.locked);
    for (const item of items) {
      // Freeze the current visual positions if an automatic tree would relocate a locked child.
      const root = rootOf(item);
      if (lock && root?.treeAuto) freezeTree(root);
      item.locked = lock;
    }
    commit(before);
    hint(lock ? '已锁定，选中后可解锁' : '已解锁');
    focusBoard();
  };
  function freezeTree(root) {
    root.treeAuto = false;
    for (const node of subtree(root)) {
      delete node.freeX;
      delete node.freeY;
    }
  }
  function marquee(g,p) {
    const x = Math.min(g.p.x,p.x), y = Math.min(g.p.y,p.y);
    const w = Math.abs(p.x-g.p.x), h = Math.abs(p.y-g.p.y);
    $('preview').replaceChildren();
    make('rect',{x,y,width:w,height:h,style:'fill:#327e721c',stroke:'#327e72','stroke-width':1.4/view.s},$('preview'));
    return visibleItems.filter(i => {
      if (i.branch || i.locked) return false;
      const b = bounds(i);
      return b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h;
    }).map(i=>i.id);
  }
  function moveStart(start,item) {
    const parts = descendants().filter(i=>!i.locked);
    if (item.locked || !parts.some(i=>i.type !== 'arrow' || !i.from.id || !i.to.id)) return {...start,kind:'press',item};
    const moving = new Set(parts);
    const blocks = visibleItems.filter(i=>isBlock(i));
    const mobileBlocks = blocks.filter(i=>moving.has(i)).map(bounds);
    const fixed = blocks.filter(i=>!moving.has(i)).map(bounds);
    const axes = (k,length) => {
      if (!mobileBlocks.length) return null;
      const a = Math.min(...mobileBlocks.map(b=>b[k])), z = Math.max(...mobileBlocks.map(b=>b[k]+b[length]));
      return { edge:[a,(a+z)/2,z], targets:fixed.flatMap(b=>[b[k],b[k]+b[length]/2,b[k]+b[length]]) };
    };
    const trees = [...new Set(parts.map(rootOf))].filter(t=>t?.treeAuto && !moving.has(t));
    return {...start,kind:'move',item,before:snapshot(),trees,
      parts:parts.map(node=>({node,origin:{...node}})),x:axes('x','w'),y:axes('y','h')};
  }
  function align(axis,delta,horizontal,disabled) {
    if (!axis || disabled || !snapEnabled) return delta;
    let best = 6/view.s, target, adjusted;
    for (const line of axis.targets) for (const edge of axis.edge) {
      const diff = Math.abs(line - edge - delta);
      if (diff < best) { best = diff; target = line; adjusted = line - edge; }
    }
    if (target === undefined) return delta;
    const a = world({x:0,y:0}), b = world({x:innerWidth,y:innerHeight});
    const coords = horizontal ? {x1:target,x2:target,y1:a.y,y2:b.y} : {x1:a.x,x2:b.x,y1:target,y2:target};
    make('line',{...coords,class:'guide',stroke:'#db7047','stroke-width':1.3/view.s,'stroke-dasharray':5/view.s},$('preview'));
    return adjusted;
  }
  function moveSelection(g,p,disableSnap) {
    format.hidden = true;
    canvas.classList.add('moving');
    $('preview').replaceChildren();
    const dx = align(g.x,p.x-g.p.x,true,disableSnap), dy = align(g.y,p.y-g.p.y,false,disableSnap);
    for (const root of g.trees) if (root.treeAuto) {
      freezeTree(root);
      hint('已保留当前位置，切换为自由拖拽');
    }
    for (const {node,origin} of g.parts) {
      translate(node,origin,dx,dy);
      if (!rootOf(node)?.treeAuto) { delete node.freeX; delete node.freeY; }
      const el = elements.get(node.id);
      if (!el) continue;
      if (isBlock(node)) {
        const sz = sizes.get(node.id);
        el.style.left = node.x - sz.w/2 + 'px';
        el.style.top = node.y - sz.h/2 + 'px';
      } else if (node.type === 'ink') positionInk(node,el);
    }
    for (const link of visibleItems) if (link.type === 'arrow') updateArrow(link);
  }
  function setTool(next, announce = true) {
    if (editing) finishEdit();
    cancelGesture();
    pending = null;
    tool = next;
    hideMenus();
    lastTap = null;
    canvas.dataset.tool = tool;
    $('empty').hidden = !!board.items.length || tool !== 'select';
    for (const b of document.querySelectorAll('button[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === next);
    const isShape = shapeTools.includes(next);
    $('shapes').setAttribute('aria-pressed', isShape);
    $('shapes').querySelector('use').setAttribute('href', '#i-' + (isShape ? next : 'shapes'));
    select();
    focusBoard();
    const tips = {
      marquee:'拖出方框，完整圈住多个对象', text:'点一下画布即可打字', arrow:'从起点拖到终点，靠近图形即可吸附',
      pen:'画完按住半秒，自动修整直线、矩形或圆形',
      rect:'拖出矩形，按住 Shift 画正方形', ellipse:'点击放置正圆，拖动绘制椭圆',
      line:'拖出直线，也可以依次点选两个端点', connector:'从一个对象拖到另一个，随移动自动连接',
      mind:'点空白处新建中心主题，或点文本框开始导图',
      table:'点画布插入 3 × 3 表格，选中后可增删行列'
    };
    hint(announce ? tips[next] || '' : '');
  }
  function addText(p, firstChar) {
    const before = snapshot(), item = box(p.x, p.y, '');
    setTool('select', false);
    board.items.push(item);
    render();
    startEdit(item, before, firstChar);
  }
  function createMind(p, target) {
    if (target?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    const before = snapshot();
    setTool('select', false);
    if (isNode(target)) return addTopic(target);
    if (target?.type === 'box' && !target.shape) {
      if (target.picture) target.picture.loose = false;
      target.parentId = null;
      selected = target.id;
      commit(before);
      hint('已设为中心主题，按 Tab 添加子主题');
      return;
    }
    const root = styleMind({...box(p.x,p.y,'中心主题','note'),parentId:null},mindSkins.cream,0);
    board.items.push(root);
    render();
    startEdit(root, before);
    hint('输入主题后按 Tab 向下展开，按回车完成编辑');
  }
  function addTopic(node, sibling = false) {
    if (node?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    if (!isNode(node)) return;
    const before = snapshot();
    const parent = sibling && node.parentId ? obj.get(node.parentId) : node;
    const relatives = children.get(parent.id) || [];
    const side = parent !== node ? Math.sign(node.x - parent.x) || 1 :
      parent.parentId ? Math.sign(parent.x - obj.get(parent.parentId).x) || 1 :
        relatives.filter(n => n.x >= parent.x).length > relatives.length / 2 ? -1 : 1;
    const tone = parent.parentId ? (parent.tone === 'blue' ? 'sky' : parent.tone) :
      ['sky','mint','orange','purple'][relatives.length % 4];
    const item = { ...box(0, 0, '分支主题', tone), parentId:parent.id };
    if(skinOf(parent))styleMind(item,skinOf(parent),(parent.mindDepth||0)+1);
    const sz = layout(item);
    item.x = parent.x + side * ((sz.w + sizes.get(parent.id).w) / 2 + 82);
    // Try empty slots near the parent. Never reflow manually positioned boxes.
    const occupied = board.items.filter(isBlock).map(b => {
      const s = sizes.get(b.id) || (b.type === 'table' ? tableSize(b) : layout(b));
      return { x:b.x, y:b.y, w:s.w, h:s.h };
    }).filter(b => Math.abs(item.x - b.x) < (b.w + sz.w) / 2 + 12);
    const base = node === parent ? parent.y : node.y + sz.h + 32;
    for (let slot = 0; ; slot++) {
      const offset = slot % 2 ? (slot + 1) / 2 : -slot / 2;
      item.y = base + offset * (sz.h + 32);
      if (!occupied.some(b => Math.abs(item.y - b.y) < (sz.h + b.h) / 2 + 12)) break;
    }
    if(rootOf(parent)?.treeAuto){
      const freeX=parent.freeX??parent.x, freeY=parent.freeY??parent.y;
      item.freeX=freeX+side*((sz.w+(sizes.get(parent.id)?.w||110))/2+82);
      const taken=board.items.filter(isBlock);
      for(let i=0;;i++){
        const y=freeY+(i%2?(i+1)/2:-i/2)*(sz.h+44);
        if(!taken.some(b=>{const bs=sizes.get(b.id)|| (b.type==='table'?tableSize(b):layout(b));return Math.abs((b.freeX??b.x)-item.freeX)<(bs.w+sz.w)/2+15&&Math.abs((b.freeY??b.y)-y)<(bs.h+sz.h)/2+15})){
          item.freeY=y;break;
        }
      }
    }
    parent.collapsed = false;
    board.items.push(item);
    render();
    startEdit(item, before);
  }
  function toggleBranch(node) {
    if (node?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    if (!children.has(node.id)) return;
    const before = snapshot();
    node.collapsed = !node.collapsed;
    selected = node.id;
    commit(before);
    focusBoard();
  }
  $('topic-shape').onchange = e => changeSelected(item=>{if(isNode(item)&&topicShapes.includes(e.target.value))item.nodeShape=e.target.value});
  $('topic-layout').onclick = () => changeSelected(item=>{
    const root=rootOf(item); if(!root)return;
    const all=subtree(root);
    if (all.some(n=>n.locked)) return hint('请先解锁这张导图中的主题');
    if(root.treeAuto){
      root.treeAuto=false;
      for(const n of all){
        if(Number.isFinite(n.freeX)&&Number.isFinite(n.freeY)){n.x=n.freeX;n.y=n.freeY}
        delete n.freeX;delete n.freeY;
      }
      hint('自由拖拽：已恢复手动位置');
    }else{
      for(const n of all){n.freeX=n.x;n.freeY=n.y}
      root.treeAuto=true;
      hint('自动树状：当前导图按层级排版');
    }
  });
  $('child').onclick = () => addTopic(obj.get(selected));
  $('sibling').onclick = () => addTopic(obj.get(selected), true);
  $('fold').onclick = () => toggleBranch(obj.get(selected));

  function addTable(p) {
    const before = snapshot(), item = table(p);
    setTool('select', false);
    activeCell = { row:0, col:0 };
    board.items.push(item);
    selected = item.id;
    commit(before);
    const sz = sizes.get(item.id);
    const at = screen(item), px = Math.min(innerWidth / 2, sz.w * view.s / 2 + 16);
    const py = Math.min(innerHeight / 2, sz.h * view.s / 2 + 105);
    view.x += clamp(at.x, px, innerWidth - px) - at.x;
    view.y += clamp(at.y, py, innerHeight - py) - at.y;
    transform();
    hint('双击单元格编辑，Tab 跳到下一格');
  }
  // Preserve the top left of the grid while changing its rows or columns.
  function changeGrid(item, fn) {
    const was = sizes.get(item.id);
    fn();
    const now = tableSize(item);
    item.x += (now.w - was.w) / 2;
    item.y += (now.h - was.h) / 2;
  }
  function gridAction(action) {
    const item = obj.get(selected);
    if (item?.type !== 'table') return;
    const before = snapshot(), { row, col } = activeCell;
    changeGrid(item, () => {
      const cells = item.cells;
      if (action === 'row+') {
        cells.splice(row + 1, 0, Array(cells[0].length).fill(''));
        activeCell.row++;
      } else if (action === 'row-' && cells.length > 1) cells.splice(row, 1);
      else if (action === 'col+') {
        cells.forEach(line => line.splice(col + 1, 0, ''));
        activeCell.col++;
      } else if (action === 'col-' && cells[0].length > 1) cells.forEach(line => line.splice(col, 1));
    });
    commit(before);
    focusBoard();
  }
  for (const btn of document.querySelectorAll('[data-grid]')) btn.onclick = () => gridAction(btn.dataset.grid);
  function moveCell(item, dy, dx, editingNext = false) {
    const width = item.cells[0].length;
    let row = activeCell.row + dy, col = activeCell.col + dx;
    if (col >= width) { row++; col = 0; }
    if (col < 0) { row--; col = width - 1; }
    if (row < 0 || row >= item.cells.length) return focusBoard();
    activeCell = { row, col };
    updateSelection();
    if (editingNext) editCell(item);
  }
  function pasteGrid(item, value) {
    if (item?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    const { row, col } = activeCell;
    const data = value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(s => s.split('\t'));
    if (editing) finishEdit();
    const before = snapshot();
    changeGrid(item, () => {
      const width = Math.max(item.cells[0].length, col + Math.max(...data.map(r => r.length)));
      for (const line of item.cells) while (line.length < width) line.push('');
      data.forEach((line, index) => {
        if (!item.cells[row + index]) item.cells.push(Array(width).fill(''));
        line.forEach((text, j) => { item.cells[row + index][col + j] = text; });
      });
    });
    commit(before);
    focusBoard();
  }
  function pictureTarget() {
    const item = obj.get(selected);
    if (item?.type !== 'box') return null;
    // Repeated pastes onto empty canvas should leave earlier loose images intact.
    return item.picture?.loose && !item.text && !editing ? null : item;
  }
  function picturePosition() {
    const pos = lastTap && !lastTap.id ? lastTap.at :
      { x: canvas.clientWidth / 2, y: (canvas.clientHeight - (mobile() ? 70 : 0)) / 2 };
    const p = world(pos);
    for (let i = 0; i < 12 && visibleItems.some(item => isBlock(item) && distance(item, p) * view.s < 15); ++i) {
      p.x += 28 / view.s;
      p.y += 28 / view.s;
    }
    return p;
  }
  async function insertPicture(source, target = pictureTarget(), position = picturePosition(), replaceAt = -1) {
    if (target?.locked || groupIds.size > 1) return hint('请先选择一个未锁定的图形');
    const owner = board, id = uid();
    hideMenus();
    let prepared;
    try {
      prepared = await BoardPictures.prepare(await source);
    } catch (error) {
      hint(error.message || '未能读取图片，请重试', 3600);
      return;
    }
    const { blob, w, h } = prepared;
    try {
      await BoardPictures.write(new Map([[id, blob]]));
    } catch {
      hint('图片存储空间不足或不可用，未插入图片', 3800);
      return;
    }
    if (owner !== board || gesture || $('dialog').open || $('picture-viewer').open ||
        (target && (target.locked || obj.get(target.id) !== target || !elements.has(target.id)))) {
      BoardPictures.discard([id]).catch(() => {});
      return hint('画布或选中内容已变化，请重新插入');
    }
    const replacement = !!photos(target)[replaceAt];
    const longest = Math.max(w, h);
    const size = target?.picture?.size || (target ? 180 :
      Math.min(380, canvas.clientWidth * .72 / view.s, canvas.clientHeight * .48 / view.s));
    const picture = { id, w, h, size: clamp(Math.min(size, Math.max(80, longest)), 32, 8192),
      loose: !target || !!target.picture?.loose };
    const attach = () => {
      const list = photos(target);
      if (replacement) list[replaceAt] = { ...list[replaceAt], ...picture };
      else list.push(picture);
      BoardData.replace(target, list);
      photoIndex = list.length - 1;
      if (replacement) photoIndex = replaceAt;
    };
    if (editing && editing.item === target) {
      // Keep the textarea, selection and IME in place. Finish/escape will
      // commit/cancel the image together with this edit.
      storedPictures.add(id);
      attach();
      updateBox(target, editing.el);
      linked(target.id);
      ensureVisible();
      save();
    } else {
      setTool('select', false);
      const before = snapshot();
      storedPictures.add(id);
      if (!target) {
        target = box(position.x, position.y, '');
        board.items.push(target);
      }
      attach();
      selected = target.id;
      commit(before);
      const at = screen(target), sz = sizes.get(target.id);
      const px = Math.min(innerWidth / 2, sz.w * view.s / 2 + 16);
      const py = Math.min(innerHeight / 2, sz.h * view.s / 2 + 90);
      view.x += clamp(at.x, px, innerWidth - px) - at.x;
      view.y += clamp(at.y, py, innerHeight - py) - at.y;
      transform();
    }
    if (!$('saved').classList.contains('error')) {
      hint(replacement ? '已替换图片，可撤销' : '已插入图片，拖动四角可调整大小');
    } else hint('尚未保存，请导出可编辑备份', 4000);
  }
  $('pictures').onclick = () => {
    const open = $('picture-menu').hidden;
    hideMenus();
    if (!open) return;
    const target = pictureTarget();
    $('picture-target').textContent = target
      ? (target.picture ? '追加图片，保留原有图文' : '插入选中的框内，保留文字')
      : '作为独立图片插入画布';
    $('picture-menu').hidden = false;
    $('pictures').setAttribute('aria-expanded', 'true');
  };
  function choosePicture(target, replaceAt = -1) {
    const input = $('picture-file');
    hideMenus();
    input.value = '';
    input.multiple = replaceAt < 0;
    input.onchange = async () => {
      const files = Array.from(input.files);
      for (const file of files) await insertPicture(file, target, undefined, replaceAt);
      input.value = '';
    };
    input.click();
  }
  $('choose-picture').onclick = () => choosePicture(pictureTarget());
  $('paste-picture').onclick = () => insertPicture(BoardPictures.clipboard());
  $('replace-picture').onclick = () => choosePicture(obj.get(selected), photoIndex);
  $('clear-picture').onclick = () => changeSelected(item => {
    const list = photos(item);
    list.splice(photoIndex, 1);
    BoardData.replace(item, list);
  });
  $('next-picture').onclick = () => {
    photoIndex = (photoIndex + 1) % photos(obj.get(selected)).length;
    updateSelection();
  };
  $('typeset').onclick = () => {
    const item = obj.get(selected);
    BoardComposition.open(item, photoIndex, layout, boxStyle, (draft, index) => {
      photoIndex = index;
      changeSelected(original => Object.assign(original, draft));
    });
  };
  const viewer = $('picture-viewer');
  $('view-picture').onclick = async () => {
    const item = obj.get(selected);
    if (!item?.picture) return;
    try {
      const url = await BoardPictures.source(photos(item)[photoIndex].id);
      if (item !== obj.get(selected)) return;
      viewer.querySelector('img').src = url;
      viewer.showModal();
    } catch { hint('图片无法打开，请从备份恢复'); }
  };
  viewer.onclick = e => { if (e.target.tagName !== 'IMG') viewer.close(); };
  viewer.onclose = () => { viewer.querySelector('img').removeAttribute('src'); focusBoard(); };

  const dropBox = e => {
    const item = obj.get(e.target.closest('[data-id]')?.dataset.id);
    return item?.type === 'box' ? item : null;
  };
  canvas.addEventListener('dragover', e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    highlight(dropBox(e));
  });
  canvas.addEventListener('dragleave', e => { if (!canvas.contains(e.relatedTarget)) highlight(); });
  canvas.addEventListener('drop', e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    highlight();
    const file = BoardPictures.fromTransfer(e.dataTransfer);
    if (file) insertPicture(file, dropBox(e), world(pointer(e)));
    else hint('请拖入 PNG、JPG 等常用图片');
  });
  document.addEventListener('paste', e => {
    if ($('composition').open || !finder.hidden || e.defaultPrevented || $('dialog').open || viewer.open || gesture) return;
    const item = obj.get(selected);
    const text = e.clipboardData?.getData('text/plain');
    // Spreadsheet applications may send both a grid and its screenshot.
    if (item?.type === 'table' && text && (!editing || text.includes('\t'))) {
      e.preventDefault();
      return pasteGrid(item, text);
    }
    const file = BoardPictures.fromTransfer(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    insertPicture(file);
  });
  function editCell(item, firstChar) {
    if (item?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    if (editing || item?.type !== 'table') return;
    const { row, col } = activeCell, el = elements.get(item.id);
    const cell = el.children[row * item.cells[0].length + col];
    const input = document.createElement('textarea');
    input.value = item.cells[row][col];
    input.setAttribute('aria-label', cell.getAttribute('aria-label'));
    input.rows = 1;
    editing = { item, el, input, row, col, before:snapshot(), original:input.value };
    cell.replaceChildren(input);
    el.classList.add('editing');
    updateTable(item, el);
    updateSelection();
    historyButtons();
    input.oninput = () => {
      changeGrid(item, () => { item.cells[row][col] = input.value; });
      updateTable(item, el);
      linked(item.id);
      ensureVisible();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 250);
    };
    input.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' || e.key === 'Tab' || e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finishEdit(e.key === 'Escape');
        focusBoard();
        if (e.key === 'Tab') moveCell(item, 0, e.shiftKey ? -1 : 1, true);
        if (e.key === 'Enter') moveCell(item, 1, 0, true);
      }
    };
    input.onblur = () => { if (editing?.input === input) finishEdit(); };
    input.focus({ preventScroll:true });
    input.select();
    if (firstChar !== undefined) { input.value = firstChar; input.oninput(); }
    ensureVisible();
  }
  function startEdit(item, before = snapshot(), firstChar) {
    if (item?.locked || groupIds.size) return hint('请先选择一个未锁定的对象');
    if (item?.type === 'table') return editCell(item, firstChar);
    if (editing || !item || item.type !== 'box') return;
    const el = elements.get(item.id);
    const input = document.createElement('textarea');
    input.value = item.text;
    input.placeholder = '输入文字';
    input.rows = 1;
    input.spellcheck = false;
    input.setAttribute('aria-label', '文本框内容');
    editing = { item, el, input, before, original: item.text };
    el.classList.add('editing');
    el.replaceChildren(input);
    select(item.id);
    updateBox(item, el);
    historyButtons();
    input.addEventListener('input', () => {
      item.text = input.value;
      updateBox(item, el);
      linked(item.id);
      ensureVisible();
      clearTimeout(saveTimer);
      if (item.text.trim()) saveTimer = setTimeout(save, 250);
    });
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' || e.key === 'Enter' && !e.shiftKey || e.key === 'Tab') {
        e.preventDefault();
        finishEdit(e.key === 'Escape');
        focusBoard();
        if (e.key === 'Tab' && isNode(item)) addTopic(item);
      }
    });
    input.addEventListener('blur', () => {
      if (editing?.input === input) finishEdit();
    });
    input.focus({ preventScroll: true });
    input.select();
    if (firstChar !== undefined) {
      input.value = firstChar;
      input.dispatchEvent(new Event('input'));
    }
    ensureVisible();
  }
  function ensureVisible() {
    if (!editing) return;
    const { item } = editing;
    let at = screen(item), size = sizes.get(item.id);
    if (item.type === 'table') {
      const row = size.rows[editing.row];
      at = screen({ x:item.x - size.w / 2 + (editing.col + .5) * item.width,
        y:item.y - size.h / 2 + row.top + row.height / 2 });
      size = { w:item.width, h:row.height };
    }
    const vp = window.visualViewport;
    const x = vp?.offsetLeft || 0, y = vp?.offsetTop || 0;
    const w = vp?.width || innerWidth, h = vp?.height || innerHeight;
    const scale = Math.min(view.s < .7 ? 1 : view.s, (w - 28) / size.w);
    if (Math.abs(scale - view.s) > .001) zoom(scale, at);
    const padding = Math.min(w / 2, size.w * view.s / 2 + 16);
    const top = y + (mobile() ? 72 : 90);
    const bottom = y + h - (mobile() && h > 470 ? 140 : 34);
    const half = size.h * view.s / 2;
    const nextX = clamp(at.x, x + padding, x + w - padding);
    const nextY = top + half < bottom - half ? clamp(at.y, top + half, bottom - half) :
      editing.input.selectionStart === editing.input.value.length ? bottom - half : (top + bottom) / 2;
    if (Math.abs(nextX - at.x) < .01 && Math.abs(nextY - at.y) < .01) return;
    view.x += nextX - at.x;
    view.y += nextY - at.y;
    transform();
  }
  function finishEdit(cancel = false) {
    if (!editing) return;
    const { item, input, before, original } = editing;
    editing = null;
    clearTimeout(saveTimer);
    if (cancel) {
      board.items = JSON.parse(before);
      selected = board.items.some(i => i.id === item.id) ? item.id : null;
      render();
      save();
      return;
    }
    if (item.type === 'table') return commit(before);
    item.text = (input.value.trim() || item.shape || item.picture) ? input.value : original;
    if (!item.text && !item.shape && !item.picture && !isNode(item)) {
      board.items = board.items.filter(i => i !== item);
      selected = null;
    }
    commit(before);
  }

  function snap(p, exclude) {
    const tolerance = (isTouch ? 20 : 13) / view.s;
    for (let i = board.items.length - 1; i >= 0; --i) {
      const item = board.items[i];
      if (!isBlock(item) || item.id === exclude || !sizes.has(item.id)) continue;
      const { w, h } = sizes.get(item.id);
      if (item.shape === 'ellipse' && Math.hypot((p.x - item.x) / (w / 2 + tolerance),
        (p.y - item.y) / (h / 2 + tolerance)) > 1) continue;
      if (Math.abs(p.x - item.x) <= w / 2 + tolerance && Math.abs(p.y - item.y) <= h / 2 + tolerance)
        return { id: item.id };
    }
    return { x: p.x, y: p.y };
  }
  function highlight(...points) {
    $('boxes').querySelectorAll('.target').forEach(el => el.classList.remove('target'));
    for (const p of points) if (p?.id) elements.get(p.id)?.classList.add('target');
  }
  function arrowPreview(g, p) {
    const line = g.line;
    const fixed = g.end === 'from' ? line.to : line.from;
    const tip = snap(p);
    g.invalid = tip.id && tip.id === fixed.id;
    line[g.end] = g.invalid ? p : tip;
    highlight(fixed, line[g.end]);
    if (g.old) elements.get(line.id).style.visibility = 'hidden';
    $('preview').replaceChildren();
    make('path', { d: connection(line).d, stroke: colors[line.tone].line, 'stroke-width': 2.4 }, $('preview'));
  }
  function finishArrow(g) {
    const line = g.line;
    const valid = !g.invalid && (line.from.id && line.to.id || distance(resolve(line.from), resolve(line.to)) * view.s >= 6);
    highlight();
    pending = null;
    if (valid) {
      if (g.old) Object.assign(g.old, line);
      else board.items.push(line);
    }
    selected = null;
    commit(g.before);
    if (g.old) select(g.old.id);
    else {
      setTool('select', false);
      if (valid) select(line.id);
    }
  }
  function areaPreview(kind, area, ink = false) {
    $('preview').replaceChildren();
    const attrs={fill:colors.note.fill,stroke:'none',class:'paper-draft',opacity:.95};
    const { x, y, w, h } = area;
    if (kind === 'rect') make('rect', { ...attrs, x:x - w / 2, y:y - h / 2, width:w, height:h, rx:0 }, $('preview'));
    else make('ellipse', { ...attrs, cx:x, cy:y, rx:w / 2, ry:h / 2 }, $('preview'));
  }
  function shapeArea(g, p, shift) {
    if (!g.moved) return { ...g.p, w:g.shape === 'rect' ? 160 : 116, h:g.shape === 'rect' ? 88 : 116 };
    const area = BoardGeometry.dragBox(g.p, p, shift);
    if (g.shape === 'ellipse' && Math.abs(area.w - area.h) < 6 / view.s) area.w = area.h;
    return area;
  }
  function resizeShape(g, p, shift) {
    const dx = p.x - g.p.x, dy = p.y - g.p.y;
    const item = g.item;
    if (item.shape) {
      let w = Math.max(22, g.rect.w + dx * g.sx), h = Math.max(22, g.rect.h + dy * g.sy);
      if (shift) w = h = Math.max(w, h);
      item.w = w; item.h = h;
    } else {
      const pic = g.origin.picture;
      const delta = (dx * g.sx * pic.w + dy * g.sy * pic.h) * Math.max(pic.w, pic.h) / (pic.w ** 2 + pic.h ** 2);
      const ratio = clamp(pic.size + delta, 32, 8192) / pic.size;
      BoardData.replace(item, photos(g.origin).map(p => ({...p, size:clamp(p.size * ratio,32,8192)})));
    }
    const sz = layout(item);
    item.x = g.origin.x + (sz.w - g.rect.w) * g.sx / 2;
    item.y = g.origin.y + (sz.h - g.rect.h) * g.sy / 2;
    updateBox(item, elements.get(item.id));
    linked(item.id);
    $('preview').replaceChildren();
    resizeHandles(item);
  }
  function recognizeStroke(g) {
    if (gesture !== g) return;
    const fit = BoardGeometry.recognize(g.points, view.s);
    if (!fit) return;
    g.fitted = fit;
    g.hold = g.last;
    if (fit.kind === 'line') {
      g.path.setAttribute('d', 'M' + point(fit.a) + ' L' + point(fit.b));
    } else areaPreview(fit.kind, fit, true);
    hint('已修整为' + ({ line:'直线', rect:'矩形', ellipse:'圆形' })[fit.kind], 1100);
  }
  function rounded(p) {
    return Math.round(p.x * 10) / 10 + ' ' + Math.round(p.y * 10) / 10;
  }
  function trace(g, p) {
    const q = g.last;
    if (g.fitted) {
      if (distance(g.hold, p) < 8 / view.s) return;
      g.fitted = null;
      $('preview').replaceChildren(g.path);
      hint('');
    }
    if (distance(q, p) < 1.2 / view.s) return;
    g.points.push(p);
    g.d += ' Q' + rounded(q) + ' ' + rounded({ x: (q.x + p.x) / 2, y: (q.y + p.y) / 2 });
    g.last = p;
    g.path.setAttribute('d', g.d + ' L' + rounded(p));
    if (distance(g.hold, p) > 3 / view.s) {
      clearTimeout(g.timer);
      g.hold = p;
      g.timer = setTimeout(() => recognizeStroke(g), 480);
    }
  }
  function cancelGesture() {
    const g = gesture;
    clearTimeout(g?.timer);
    gesture = pending = null;
    canvas.classList.remove('moving');
    highlight();
    $('preview').replaceChildren();
    if ((g?.kind === 'move' || g?.kind === 'resize') && g.moved) {
      board.items = JSON.parse(g.before);
      render();
    } else {
      if (g?.old) elements.get(g.old.id).style.visibility = '';
      updateSelection();
    }
  }

  // One pointer moves a single object or the canvas. A second pointer takes over for zooming.
  const touches = () => {
    const [a, b] = hands.values();
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gap: Math.max(1, distance(a, b)) };
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.target.closest('textarea,.node-plus') || e.button > 1) return;
    e.preventDefault();
    const at = pointer(e), p = world(at);
    const id = e.target.closest('[data-id]')?.dataset.id;
    const end = e.target.getAttribute('data-end');
    const corner = e.target.getAttribute('data-corner');
    const cell = e.target.closest('.grid-cell');
    focusBoard();
    canvas.setPointerCapture(e.pointerId);
    hands.set(e.pointerId, at);
    if (hands.size > 1) {
      cancelGesture();
      const { mid, gap } = touches();
      gesture = { kind: 'pinch', center: world(mid), gap, scale: view.s };
      format.hidden = true;
      return;
    }
    const start = { at, p, pid: e.pointerId, moved: false };
    const panOnly = space || e.button === 1;
    if (!panOnly && (tool === 'marquee' || tool === 'select' && e.shiftKey && !id)) {
      select();
      gesture = {...start,kind:'marquee'};
      return;
    }
    if (tool === 'select' && e.shiftKey && id && !panOnly) {
      if (obj.get(id)?.locked) return hint('已锁定');
      const ids = new Set(chosen().filter(i=>!i.locked).map(i=>i.id));
      if (ids.has(id)) ids.delete(id); else ids.add(id);
      selectMany([...ids]);
      lastTap = null;
      return;
    }
    if (panOnly || tool === 'select' && !id && !end && !corner) {
      if (!panOnly) select();
      gesture = { ...start, kind: 'pan', view: { ...view }, panOnly };
      return;
    }
    if (corner) {
      const item = obj.get(selected);
      gesture = { ...start, kind:'resize', item, origin:{ ...item }, rect:bounds(item), before:snapshot(),
        sx:corner[1] === 'e' ? 1 : -1, sy:corner[0] === 's' ? 1 : -1 };
      format.hidden = true;
      return;
    }
    if (cell) activeCell = { row:Number(cell.dataset.row), col:Number(cell.dataset.col) };
    if (tool === 'select' && e.target.closest('.fold-count')) {
      toggleBranch(obj.get(id));
      return;
    }
    if (tool === 'mind') return createMind(p, obj.get(id));
    if (tool === 'table') return addTable(p);
    if (tool === 'rect' || tool === 'ellipse') {
      gesture = { ...start, kind:'shape', shape:tool, before:snapshot() };
      hint('');
      return;
    }
    if (tool === 'text') {
      if (isBlock(obj.get(id))) {
        setTool('select', false);
        select(id);
        startEdit(obj.get(id));
      } else addText(p);
      return;
    }
    if (tool === 'pen') {
      const d = 'M' + rounded(p);
      const path = make('path', { d, stroke: colors.paper.line, 'stroke-width': 2.6 }, $('preview'));
      gesture = { ...start, kind: 'pen', before: snapshot(), path, d, last: p, points:[p], hold:p };
      hint('');
      return;
    }
    if (linkTools.includes(tool) || end) {
      const old = end && obj.get(selected);
      const line = old ? { ...old } : pending?.line || arrow(snap(p), p);
      if (!old && !pending && tool !== 'arrow') {
        line.head = false;
        line.route = tool === 'line' ? 'straight' : 'curve';
      }
      gesture = { ...start, kind: 'arrow', line, end: end || 'to', old, before: snapshot(), second: !!pending };
      pending = null;
      format.hidden = true;
      arrowPreview(gesture, p);
      return;
    }
    const item = obj.get(id);
    if (!item) return;
    if (!groupIds.has(id)) {
      if (selected !== id) photoIndex = 0;
      if (e.target.dataset.index !== undefined) photoIndex = +e.target.dataset.index;
      const which = photoIndex;
      select(id);
      photoIndex = which;
      updateSelection();
    }
    gesture = moveStart(start,item);
  });
  canvas.addEventListener('pointermove', e => {
    const at = pointer(e);
    if (hands.has(e.pointerId)) hands.set(e.pointerId, at);
    const g = gesture;
    if (!g) {
      if (pending) arrowPreview(pending, world(at));
      else if (linkTools.includes(tool) && !space) highlight(snap(world(at)));
      return;
    }
    if (g.kind === 'pinch') {
      if (hands.size < 2) return;
      const { mid, gap } = touches();
      view.s = clamp(g.scale * gap / g.gap, .05, 4);
      view.x = mid.x - view.s * g.center.x;
      view.y = mid.y - view.s * g.center.y;
      transform();
      return;
    }
    if (g.pid !== e.pointerId) return;
    if (distance(at, g.at) > (e.pointerType === 'touch' ? 6 : 3)) g.moved = true;
    if (!g.moved && g.kind !== 'pen') return;
    const p = world(at);
    if (g.kind === 'pan') {
      canvas.classList.add('moving');
      format.hidden = true;
      view.x = g.view.x + at.x - g.at.x;
      view.y = g.view.y + at.y - g.at.y;
      transform();
    } else if (g.kind === 'shape') {
      areaPreview(g.shape, shapeArea(g, p, e.shiftKey));
    } else if (g.kind === 'resize') {
      resizeShape(g, p, e.shiftKey);
    } else if (g.kind === 'move') {
      moveSelection(g,p,e.altKey);
    } else if (g.kind === 'marquee') {
      marquee(g,p);
    } else if (g.kind === 'pen') {
      const events = e.getCoalescedEvents?.();
      if (events?.length) for (const event of events) trace(g, world(pointer(event)));
      else trace(g, p);
    } else if (g.kind === 'arrow') arrowPreview(g, p);
  });
  canvas.addEventListener('pointerup', e => {
    hands.delete(e.pointerId);
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (hands.size < 2) {
        gesture = null;
        updateSelection();
        lastTap = null;
      }
      return;
    }
    if (g.pid !== e.pointerId) return;
    gesture = null;
    canvas.classList.remove('moving');
    const at = pointer(e), p = world(at);
    if (g.moved || tool !== 'select') lastTap = null;
    if (g.kind === 'marquee') {
      const ids = marquee(g,p);
      setTool('select',false);
      selectMany(ids);
      hint(ids.length ? '选中 '+ids.length+' 个对象' : '框内没有可选对象');
      return;
    }
    if (g.kind === 'shape') {
      const item = shape(g.shape, shapeArea(g, p, e.shiftKey));
      setTool('select', false);
      board.items.push(item);
      selected = item.id;
      commit(g.before);
    } else if (g.kind === 'resize') {
      if (g.moved) resizeShape(g, p, e.shiftKey);
      commit(g.before);
    } else if (g.kind === 'pen') {
      trace(g, p);
      clearTimeout(g.timer);
      if (g.fitted?.kind === 'line') {
        board.items.push({ ...arrow(g.fitted.a, g.fitted.b), head:false, route:'straight' });
      } else if (g.fitted) {
        board.items.push(shape(g.fitted.kind,g.fitted));
      } else {
        const tail = g.last === g.p ? { x: p.x + .1, y: p.y } : p;
        board.items.push(drawing(0, 0, [[colors.paper.line, 2.6, g.d + ' L' + rounded(tail)]]));
      }
      commit(g.before);
    } else if (g.kind === 'arrow') {
      if (!g.moved && !g.second && !g.old) {
        pending = g;
        hint('点击连线的终点，按 Esc 取消', 0);
      } else {
        arrowPreview(g, p);
        finishArrow(g);
      }
    } else if (g.moved && g.kind === 'move') commit(g.before);
    else if (!groupIds.size && !g.moved && !g.panOnly && (g.kind === 'pan' || isBlock(g.item))) {
      const now = performance.now();
      if (lastTap && lastTap.id === g.item?.id && now - lastTap.time < 420 && distance(lastTap.at, at) < 11) {
        lastTap = null;
        if (g.item) startEdit(g.item);
        else addText(p);
      } else lastTap = { id: g.item?.id, at, time: now };
    } else updateSelection();
  });
  const abandon = e => {
    if (!hands.delete(e.pointerId)) return;
    cancelGesture();
    lastTap = null;
  };
  canvas.addEventListener('pointercancel', abandon);
  canvas.addEventListener('lostpointercapture', abandon);
  canvas.addEventListener('pointerleave', () => {
    if (!gesture && !pending) highlight();
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (gesture) return;
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    if ((e.shiftKey || Math.abs(e.deltaX) > 1) && !e.ctrlKey && !e.metaKey) {
      view.x -= e.deltaX || dy;
      if (e.deltaX) view.y -= dy;
      transform();
    } else zoom(view.s * Math.exp(clamp(-dy * (e.ctrlKey ? .008 : .0016), -.6, .6)), pointer(e));
    if (pending) arrowPreview(pending, world(pointer(e)));
  }, { passive: false });

  // Draw the same shapes at a higher resolution for an offline, whole-board export.
  function exportTable(ctx, item) {
    const sz = sizes.get(item.id), style = colors[item.tone];
    const { x, y } = bounds(item);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, sz.w, sz.h, 8);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    sz.rows.forEach((row, r) => {
      ctx.font = row.font;
      const top = y + row.top;
      if (!r) {
        ctx.fillStyle = style.fill;
        ctx.fillRect(x, top, sz.w, row.height);
      }
      ctx.fillStyle = item.fontColor || (r ? '#344359' : style.text);
      row.lines.forEach((lines, col) => {
        const left = x + col * item.width;
        ctx.strokeRect(left, top, item.width, row.height);
        lines.forEach((line, i) => ctx.fillText(line, left + 10, top + row.height / 2 + (i - (lines.length - 1) / 2) * sz.lh));
      });
    });
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  async function exportImage() {
    const items = visibleItems, images = new Map();
    try {
      for (const item of items) for (const { id } of photos(item)) {
        if (!id || images.has(id)) continue;
        const image = new Image();
        image.src = await BoardPictures.source(id);
        await image.decode();
        images.set(id, image);
      }
    } catch { return hint('有图片无法读取，未导出。请检查或从备份恢复', 4000); }
    if (items !== visibleItems || gesture || editing) return hint('画布已变化，请重新导出');
    const area = extent();
    if (!area) return hint('画布还是空的');
    const pic = document.createElement('canvas');
    const w = area.w + 112, h = area.h + 112;
    const s = Math.min(2, 8192 / Math.max(w, h), Math.sqrt(16000000 / (w * h)));
    pic.width = Math.ceil(w * s);
    pic.height = Math.ceil(h * s);
    const ctx = pic.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pic.width, pic.height);
    ctx.scale(s, s);
    ctx.translate(56 - area.x, 56 - area.y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const item of visibleItems) {
      if (item.type !== 'arrow') continue;
      ctx.strokeStyle = item.branchColor||colors[item.tone].line;
      ctx.lineWidth = 2.4;
      ctx.stroke(new Path2D(connection(item).d));
    }
    for (const item of visibleItems) {
      if (item.type === 'table') { exportTable(ctx, item); continue; }
      if (item.type !== 'box') continue;
      const style = boxStyle(item), sz = sizes.get(item.id);
      const { x, y, w, h } = bounds(item);
      ctx.beginPath();
      if (item.shape === 'ellipse' || item.nodeShape === 'oval') ctx.ellipse(item.x, item.y, w / 2, h / 2, 0, 0, 2 * Math.PI);
      else if(item.nodeShape==='diamond'){ctx.moveTo(item.x,y);ctx.lineTo(x+w,item.y);ctx.lineTo(item.x,y+h);ctx.lineTo(x,item.y);ctx.closePath()}
      else ctx.roundRect(x, y, w, h, sz.radius);
      ctx.fillStyle = style.fill;
      ctx.strokeStyle = style.border;
      ctx.lineWidth = style.thickness;
      ctx.save();
      if(skinOf(item)||(item.paperShape&&!item.clearFill)){
        ctx.shadowColor='rgba(35,37,39,0.17)';ctx.shadowBlur=20*s;ctx.shadowOffsetY=8*s;
      }
      ctx.fill();
      ctx.restore();
      if (style.thickness) ctx.stroke();
      for (const p of sz.pictures || []) {
        ctx.drawImage(images.get(p.id), item.x + p.x - p.w / 2, item.y + p.y - p.h / 2, p.w, p.h);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = item.fontColor || style.text;
      ctx.font = sz.font;
      sz.lines.forEach((line, i) => ctx.fillText(line, item.x + (sz.textX || 0), item.y + (sz.textY || 0) + (i - (sz.lines.length - 1) / 2) * sz.lh));
      if (item.collapsed && children.has(item.id)) {
        ctx.font = '600 13px ' + family;
        ctx.fillStyle = '#126ad4';
        ctx.fillText('+' + (subtree(item).length - 1), x + w + 14, y + h);
      }
    }
    for (const item of visibleItems) {
      if (item.type !== 'ink') continue;
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(item.scale, item.scale);
      for (const [color, width, d] of item.strokes) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke(new Path2D(d));
      }
      ctx.restore();
    }
    const filename = board.name.replace(/[\\/:*?"<>|]/g, '-') + '.png';
    pic.toBlob(blob => {
      if (!blob) return hint('图片生成失败，请重试');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }

  function hideMenus() {
    $('picture-menu').hidden = true;
    $('pictures').setAttribute('aria-expanded', 'false');
    $('boards').hidden = $('shortcuts').hidden = $('shape-menu').hidden = $('mind-menu').hidden = true;
    $('mind-menu-button').setAttribute('aria-expanded','false');
    $('shapes').setAttribute('aria-expanded', 'false');
    $('board-menu').setAttribute('aria-expanded', 'false');
    $('help').setAttribute('aria-expanded', 'false');
  }
  function restoreView() {
    if (!board.view) return fit();
    view.s = clamp(board.view.s,.05,4);
    view.x = canvas.clientWidth/2 - board.view.x*view.s;
    view.y = canvas.clientHeight/2 - board.view.y*view.s;
    transform();
  }
  function rememberView() {
    board.view = {...world({x:canvas.clientWidth/2,y:canvas.clientHeight/2}),s:view.s};
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => { if (!editing && (!gesture || ['pan','pinch'].includes(gesture.kind))) save(); },350);
  }
  const finder = $('find-panel'), query = $('find-text');
  let matchIndex = 0;
  function findNode(delta) {
    const value = query.value.trim().toLowerCase();
    const matches = value ? board.items.filter(i => isBlock(i) &&
      [i.text,i.legacyNote,...(i.cells?.flat() || [])].some(s=>s?.toLowerCase().includes(value))) : [];
    if (!matches.length) {
      $('find-count').textContent = value ? '无结果' : '';
      return;
    }
    matchIndex = delta ? (matchIndex + delta + matches.length) % matches.length : 0;
    $('find-count').textContent = (matchIndex+1)+' / '+matches.length;
    const item = matches[matchIndex], before = snapshot();
    let p = item;
    while (p?.parentId) { p = obj.get(p.parentId); if (p) p.collapsed = false; }
    if (before !== snapshot()) commit(before);
    if (item.cells) {
      const row = item.cells.findIndex(r=>r.some(c=>c.toLowerCase().includes(value)));
      if (row >= 0) activeCell = {row,col:item.cells[row].findIndex(c=>c.toLowerCase().includes(value))};
    }
    const size = sizes.get(item.id);
    view.s = Math.max(.05,Math.min(Math.max(view.s,.85), (innerWidth-50)/size.w,(innerHeight-165)/size.h));
    view.x = innerWidth/2-item.x*view.s;
    view.y = (window.visualViewport?.height || innerHeight)/2-item.y*view.s;
    select(item.id);
    transform();
  }
  function closeFind() { finder.hidden = true; focusBoard(); }
  $('find-node').onclick = () => {
    setTool('select',false);
    finder.hidden = false;
    query.focus(); query.select();
    if (query.value) findNode(0);
  };
  $('previous-hit').onclick = () => findNode(-1);
  $('next-hit').onclick = () => findNode(1);
  $('close-find').onclick = closeFind;
  query.oninput = e => { if (!e.isComposing) findNode(0); };
  query.oncompositionend = () => findNode(0);
  finder.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') closeFind();
    if (e.key === 'Enter' && e.target === query) { e.preventDefault(); findNode(e.shiftKey?-1:1); }
  };
  $('marquee').onclick = () => setTool('marquee');
  $('snap-enabled').onclick = () => {
    snapEnabled = !snapEnabled;
    $('snap-enabled').setAttribute('aria-pressed',String(snapEnabled));
    $('snap-enabled').textContent = '对齐吸附 · ' + (snapEnabled ? '开' : '关');
  };
  let exitTimer;
  const focusing = () => document.body.classList.contains('focus-mode');
  function revealExit() {
    if (!focusing()) return;
    $('exit-focus').hidden = false;
    clearTimeout(exitTimer);
    exitTimer = setTimeout(() => { $('exit-focus').hidden = true; },2500);
  }
  function leaveFocus() {
    document.body.classList.remove('focus-mode');
    $('exit-focus').hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});
    updateSelection();
  }
  $('focus-mode').onclick = () => {
    setTool('select',false);
    document.body.classList.add('focus-mode');
    document.documentElement.requestFullscreen?.().catch(()=>{});
    hint('轻点空白处可退出专注，电脑按 Esc',3000);
    revealExit();
  };
  $('exit-focus').onclick = leaveFocus;
  document.addEventListener('fullscreenchange', () => {
    if (focusing() && !document.fullscreenElement) leaveFocus();
  });
  canvas.addEventListener('pointermove', e => { if (e.clientY < 44) revealExit(); });
  canvas.addEventListener('pointerdown', e => { if (!e.target.closest('[data-id]')) revealExit(); });
  function openBoard(b) {
    hideMenus();
    cancelGesture();
    undoStack.length = redoStack.length = 0;
    board = b;
    groupIds.clear();
    finder.hidden = true;
    selected = lastTap = null;
    render();
    setTool('select', false);
    restoreView();
    save();
  }
  function createBoard() {
    let name = '未命名画布', index = 1;
    while (state.boards.some(b => b.name === name)) name = '未命名画布 ' + (++index);
    const b = blank(name);
    state.boards.unshift(b);
    openBoard(b);
  }
  function toggleMenu(help) {
    const el = $(help ? 'shortcuts' : 'boards');
    const open = el.hidden;
    hideMenus();
    if (!open) return;
    setTool('select', false);
    if (!help) {
      $('board-list').replaceChildren();
      for (const b of state.boards) {
        const btn = document.createElement('button');
        btn.innerHTML = '<svg class="icon"><use href="#i-board"/></svg><span></span>';
        btn.querySelector('span').textContent = b.name;
        if (b === board) {
          btn.className = 'current';
          btn.insertAdjacentHTML('beforeend', '<svg class="icon"><use href="#i-check"/></svg>');
        }
        btn.onclick = () => b === board ? hideMenus() : openBoard(b);
        $('board-list').append(btn);
      }
    }
    el.hidden = false;
    $(help ? 'help' : 'board-menu').setAttribute('aria-expanded', 'true');
  }
  function showDialog(deleting) {
    hideMenus();
    $('dialog-title').textContent = deleting ? '删除画布？' : '重命名画布';
    $('warning').hidden = !deleting;
    $('warning').textContent = '删除「' + board.name + '」后将无法恢复。';
    $('board-name').hidden = deleting;
    $('board-name').value = board.name;
    $('confirm').textContent = deleting ? '删除' : '确定';
    $('confirm').classList.toggle('destructive', deleting);
    $('dialog').showModal();
    if (deleting) $('cancel').focus();
    else $('board-name').select();
  }
  $('dialog-form').onsubmit = e => {
    e.preventDefault();
    if ($('board-name').hidden) {
      state.boards = state.boards.filter(b => b !== board);
      if (state.boards.length === 0) state.boards.push(blank('未命名画布'));
      openBoard(state.boards[0]);
    } else {
      const title = $('board-name').value.trim();
      if (!title) return $('board-name').focus();
      board.name = title;
      render();
      save();
    }
    $('dialog').close();
  };
  $('cancel').onclick = () => $('dialog').close();
  $('dialog').onclose = focusBoard;
  $('board-menu').onclick = () => toggleMenu(false);
  $('help').onclick = () => toggleMenu(true);
  $('rename').onclick = () => showDialog(false);
  $('delete-board').onclick = () => showDialog(true);
  $('export').onclick = () => { hideMenus(); exportImage(); };

  $('backup-json').onclick = async () => {
    hideMenus();
    const boards = JSON.parse(JSON.stringify(state.boards)), ids = pictureIds(boards);
    const backup = { format: 'qingtu-backup-v1', boards };
    if (ids.size) {
      backup.format = 'qingtu-backup-v2';
      try { backup.images = await BoardPictures.pack(ids); }
      catch { return hint('有图片无法读取，未生成备份。请检查画布中的图片', 4000); }
    }
    const data = JSON.stringify(backup, null, 2);
    const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='轻图-可编辑备份.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    hint('已导出所有画布，可重新导入');
  };
  $('import-json').onclick=()=>{hideMenus();$('backup-file').click()};
  $('backup-file').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      if (f.size > 128 * 1024 * 1024) return hint('备份超过 128 MB，无法导入', 4000);
      const data = JSON.parse(await f.text());
      const added = BoardData.validate(data);
      await BoardPictures.restore(added, data.images, uid);
      for (const id of pictureIds(added)) storedPictures.add(id);
      const names=new Set(state.boards.map(b=>b.name));
      for(const b of added){const base=b.name||'导入画布';let i=1;while(names.has(b.name)||!b.name)b.name=base+'（导入 '+i+++'）';names.add(b.name)}
      state.boards.push(...added);openBoard(added[0]);
      hint($('saved').classList.contains('error') ? '已导入但未能保存，请导出备份' : '已导入 '+added.length+' 张画布，原画布未覆盖');
    } catch (error) {
      hint(error.name === 'QuotaExceededError' ? '存储空间不足，未导入备份' : '请选择轻图导出的有效 JSON 备份', 4000);
    }
  };
  $('new').onclick = createBoard;
  $('undo').onclick = () => step(undoStack, redoStack);
  $('redo').onclick = () => step(redoStack, undoStack);
  $('edit').onclick = () => startEdit(obj.get(selected));
  $('remove').onclick = removeSelected;
  $('duplicate').onclick = duplicate;
  $('out').onclick = () => zoom(view.s / 1.2);
  $('in').onclick = () => zoom(view.s * 1.2);
  $('percent').onclick = () => zoom(1);
  $('fit').onclick = fit;
  $('shapes').onclick = () => {
    const open = $('shape-menu').hidden;
    setTool('select', false);
    $('shape-menu').hidden = !open;
    $('shapes').setAttribute('aria-expanded', open);
  };
  const mindTemplates=Object.values(mindSkins);
  function focusMind(items){
    const bs=items.map(bounds);
    const left=Math.min(...bs.map(b=>b.x)), top=Math.min(...bs.map(b=>b.y));
    const right=Math.max(...bs.map(b=>b.x+b.w)), bottom=Math.max(...bs.map(b=>b.y+b.h));
    const w=canvas.clientWidth,h=canvas.clientHeight,pt=mobile()?78:104,pb=mobile()?125:85;
    view.s=clamp(Math.min(1,(w-48)/Math.max(1,right-left),(h-pt-pb)/Math.max(1,bottom-top)),.05,4);
    view.x=w/2-(left+right)*view.s/2;view.y=(h+pt-pb)/2-(top+bottom)*view.s/2;transform();
  }
  function insertMindTemplate(t){
    setTool('select',false);
    const before=snapshot(), old=extent();
    const center=world({x:canvas.clientWidth/2,y:canvas.clientHeight/2});
    const root=styleMind({...box(center.x,old?old.y+old.h/2:center.y,'中心主题','note'),parentId:null,treeAuto:true},t,0);
    const made=[root];
    for(let i=1;i<=4;i++){
      const n=styleMind({...box(root.x,root.y,'分支 '+i,'note'),parentId:root.id},t,1);
      const sub=styleMind({...box(root.x,root.y,'子节点','note'),parentId:n.id},t,2);
      made.push(n,sub);
    }
    board.items.push(...made);indexItems();syncTrees();
    const dx=old?old.x+old.w+112-Math.min(...made.map(n=>n.x-layout(n).w/2)):0;
    for(const n of made){n.x+=dx;n.freeX=n.x;n.freeY=n.y}
    selected=null;commit(before);focusMind(made);
    hint('已添加「'+t.name+'」，双击节点改文字；可一键撤销',3600);
  }
  function mindPreview(t){
    const el=make('svg',{viewBox:'0 0 180 84','aria-hidden':'true',class:'mind-thumb'},null);
    make('rect',{width:180,height:84,rx:9,fill:t.panel},el);
    const parts=[], rx=t.split?90:38, ry=42, rootW=t.split?32:28;
    const rows=t.split?[[1,22],[-1,22],[1,62],[-1,62]]:[[1,13],[1,32],[1,52],[1,71]];
    for(const [side,y] of rows){
      const x=rx+side*(t.split?39:56), xx=x+side*(t.split?32:52), mid=(rx+x)/2;
      const d=t.route==='elbow'?('M'+rx+' '+ry+' H'+mid+' V'+y+' H'+xx):('M'+rx+' '+ry+' C'+mid+' '+ry+' '+mid+' '+y+' '+x+' '+y+' H'+xx);
      make('path',{d,fill:'none',stroke:t.line,'stroke-width':1.6,'stroke-linecap':'round'},el);
      parts.push([x,y,t.split?24:32,9,1],[xx,y,t.split?16:30,7,2]);
    }
    for(const [x,y,w,h,level] of [[rx,ry,rootW,15,0],...parts]){
      make('rect',{x:x-w/2,y:y-h/2+1.7,width:w,height:h,rx:t.forms[level]==='rect'?0:t.forms[level]==='pill'?h/2:3,fill:'#2e3540',opacity:.13},el);
      make('rect',{x:x-w/2,y:y-h/2,width:w,height:h,rx:t.forms[level]==='rect'?0:t.forms[level]==='pill'?h/2:3,fill:t.fills[level]},el);
    }
    return el;
  }
  for(const t of mindTemplates){
    const b=document.createElement('button');b.type='button';b.dataset.template=t.id;
    const title=document.createElement('strong');title.textContent=t.name;
    const desc=document.createElement('span');desc.textContent=t.desc;
    b.append(mindPreview(t),title,desc);b.onclick=()=>insertMindTemplate(t);$('mind-templates').append(b);
  }
  $('mind-blank').onclick=()=>setTool('mind');
  $('mind-menu-button').onclick=()=>{
    const open=$('mind-menu').hidden;
    setTool('select',false);
    if(open){
      $('mind-menu').hidden=false;$('mind-menu-button').setAttribute('aria-expanded','true');
      $('mind-blank').focus({preventScroll:true});
    }
  };
  for (const btn of document.querySelectorAll('button[data-tool]:not(#mind-menu-button)')) btn.onclick = () => setTool(btn.dataset.tool);
  document.addEventListener('pointerdown', e => {
    if (editing && e.target.closest('.node-plus') && tool==='select') {
      const id=e.target.closest('[data-id]')?.dataset.id;
      e.preventDefault();e.stopPropagation();finishEdit();addTopic(obj.get(id));return;
    }
    if (editing && e.target !== editing.input) finishEdit();
    if (!e.target.closest('.popover,#board-menu,#help,#shapes,#mind-menu-button,#pictures')) hideMenus();
    if (!e.target.closest('#find-panel')) finder.hidden = true;
    if (!e.target.closest('#canvas')) lastTap = null;
  }, true);

  document.addEventListener('keydown', e => {
    if ($('composition').open || e.isComposing || e.keyCode === 229 || editing || $('dialog').open || viewer.open) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'f' && !gesture) { e.preventDefault(); $('find-node').click(); return; }
    if (key === 'escape') {
      if (!finder.hidden) return closeFind();
      if (focusing()) return leaveFocus();
      if (!$('picture-menu').hidden) {
        e.preventDefault(); hideMenus(); focusBoard(); return;
      }
      if(!$('mind-menu').hidden){
        e.preventDefault(); hideMenus();$('mind-menu-button').focus({preventScroll:true});return;
      }
      hideMenus();
      setTool('select', false);
      return;
    }
    if (!$('boards').hidden || !$('shortcuts').hidden || !$('mind-menu').hidden || !$('picture-menu').hidden || gesture) return;
    if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) step(redoStack, undoStack);
      else step(undoStack, redoStack);
      return;
    }
    if (mod && key === 'd' && selected) { e.preventDefault(); duplicate(); return; }
    if (mod || e.altKey || e.target.closest('select,input') || e.target.closest('button') && ['enter', ' '].includes(key)) return;
    const item = obj.get(selected);
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      if (!groupIds.size && item?.type === 'table') changeSelected(i => changeGrid(i, () => { i.cells[activeCell.row][activeCell.col] = ''; }));
      else removeSelected();
      return;
    }
    if (isNode(item) && (key === 'tab' || key === 'enter')) {
      e.preventDefault();
      addTopic(item, key === 'enter');
      return;
    }
    if (item?.type === 'table') {
      const directions = { arrowup:[-1,0], arrowdown:[1,0], arrowleft:[0,-1], arrowright:[0,1], tab:[0,e.shiftKey ? -1 : 1] };
      if (Object.hasOwn(directions, key)) {
        e.preventDefault(); moveCell(item, ...directions[key]); return;
      }
      if (key === 'enter' || key === 'f2' || e.key.length === 1 && e.key !== ' ') {
        e.preventDefault(); editCell(item, e.key.length === 1 ? e.key : undefined); return;
      }
    }
    if (item?.type === 'box' && (key === 'enter' || key === 'f2')) {
      e.preventDefault();
      startEdit(item);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      space = true;
      canvas.classList.add('pan');
      return;
    }
    if (key === '0') { fit(); return; }
    if (key === '?') { toggleMenu(true); return; }
    const tools = { v:'select', t:'text', a:'arrow', p:'pen', r:'rect', o:'ellipse', l:'line', c:'connector', m:'mind', g:'table' };
    if (Object.hasOwn(tools, key)) { e.preventDefault(); setTool(tools[key]); return; }
    if (item?.type === 'box' && e.key.length === 1) {
      e.preventDefault();
      startEdit(item, snapshot(), e.key);
    }
  });
  window.addEventListener('keyup', e => {
    if (e.code === 'Space') { space = false; canvas.classList.remove('pan'); }
  });
  window.addEventListener('blur', () => {
    space = false;
    canvas.classList.remove('pan');
    hands.clear();
    if (gesture) cancelGesture();
  });
  // Never replace a newer copy (including a restore in another tab) with stale state.
  window.addEventListener('pageshow', e => {
    if (e.persisted && !lockedStorage && localStorage.getItem(storeKey) !== JSON.stringify(state)) location.reload();
  });
  window.addEventListener('storage', e => {
    if (e.key !== storeKey || e.newValue === JSON.stringify(state)) return;
    lockedStorage = true;
    hint('另一页面已更新画布，请导出当前修改后刷新',0);
    save();
  });
  window.addEventListener('pagehide', () => {
    if (gesture) cancelGesture();
    if (editing) finishEdit();
    if (!lockedStorage) save();
  });
  window.visualViewport?.addEventListener('resize', ensureVisible);
  let oldWidth = innerWidth, oldHeight = innerHeight;
  window.addEventListener('resize', () => {
    view.x += (innerWidth - oldWidth) / 2;
    view.y += (innerHeight - oldHeight) / 2;
    oldWidth = innerWidth; oldHeight = innerHeight;
    transform();
  });
  $('empty').textContent = isTouch ? '轻点两下空白处，输入第一个想法' : '双击空白处，输入第一个想法';
  openBoard(board);
})();
