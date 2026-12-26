// Shared validation for standalone maps and full site backups. Binary image
// dimensions are taken from decoded pixels during restore.
const BoardData = (() => {
  'use strict';
  const isBlock = item => item?.type === 'box' || item?.type === 'table';
  const isNode = item => item?.type === 'box' && Object.hasOwn(item, 'parentId');
  const topicShapes = ['round', 'rect', 'oval', 'pill', 'diamond'];
  const photos = item => item?.picture ? [item.picture, ...(item.extraPictures || [])] : [];
  const pictureIds = boards => new Set(boards.flatMap(b => b.items.flatMap(i => photos(i).map(p => p.id))));
  function replace(item, pictures) {
    if (pictures.length) item.picture = pictures[0];
    else {
      delete item.picture; delete item.arrange;
      delete item.px; delete item.py;
    }
    if (pictures.length > 1) item.extraPictures = pictures.slice(1);
    else delete item.extraPictures;
  }
  function validate(data, keepIds = false){
    const fail=()=>{throw Error('bad backup')};
    const num=(x,max=1e8)=>Number.isFinite(x)&&Math.abs(x)<=max;
    const str=(x,max)=>typeof x==='string'&&x.length<=max;
    const tone=x=>str(x,30)&&['note','paper','blue','sky','mint','orange','purple'].includes(x);
    const xy=x=>x&&num(x.x)&&num(x.y);
    if(!['qingtu-backup-v1','qingtu-backup-v2'].includes(data?.format)||!Array.isArray(data.boards)||!data.boards.length||data.boards.length>150)fail();
    const ids = new Set();
    return data.boards.map(b=>{
      if(!b||!str(b.name,200)||!Array.isArray(b.items)||b.items.length>7000)fail();
      const by=new Map();
      const items=b.items.map(i=>{
        if(!i||!str(i.id,120)||!i.id||by.has(i.id)||!['box','table','arrow','ink'].includes(i.type))fail();
        if((i.type!=='arrow'&&!xy(i))||(i.type!=='ink'&&!tone(i.tone)))fail();
        let o={id:i.id,type:i.type,tone:i.tone};
        if (i.locked === true) o.locked = true;
        if (isBlock(i)) {
          if (num(i.fontSize,96) && i.fontSize >= 10) o.fontSize = i.fontSize;
          if (num(i.fontWeight,900) && i.fontWeight >= 100) o.fontWeight = i.fontWeight;
          if (str(i.fontColor,7) && /^#[0-9a-f]{6}$/i.test(i.fontColor)) o.fontColor = i.fontColor;
        }
        if(i.type!=='arrow')Object.assign(o,{x:i.x,y:i.y});
        if(i.type==='box'){
          if(!str(i.text,30000))fail();o.text=i.text;
          if(str(i.legacyNote,10000))o.legacyNote=i.legacyNote;
          if(i.shape){if(!['rect','ellipse'].includes(i.shape)||!num(i.w)||!num(i.h)||i.w<=0||i.h<=0||!tone(i.outline)||!num(i.thickness,20)||i.thickness<0)fail();
            Object.assign(o,{shape:i.shape,w:i.w,h:i.h,outline:i.outline,thickness:i.thickness,clearFill:!!i.clearFill,noBorder:!!i.noBorder});
            if(i.paperShape)o.paperShape=true;}
          if(Object.hasOwn(i,'parentId')){if(i.parentId!==null&&!str(i.parentId,120))fail();o.parentId=i.parentId;o.collapsed=!!i.collapsed;
            if(topicShapes.includes(i.nodeShape))o.nodeShape=i.nodeShape;
            if(['cream','teal','night','rose'].includes(i.mindSkin)){o.mindSkin=i.mindSkin;o.mindDepth=Number.isSafeInteger(i.mindDepth)&&i.mindDepth>=0?i.mindDepth:0;
              if(i.mindCustom)o.mindCustom=true;}
            if(i.treeAuto&&!i.parentId)o.treeAuto=true;
            if(num(i.freeX)&&num(i.freeY)){o.freeX=i.freeX;o.freeY=i.freeY}}
          if (i.picture) {
            if (i.extraPictures && !Array.isArray(i.extraPictures)) fail();
            const positions = p => num(p.px,1) && num(p.py,1) && p.px >= 0 && p.py >= 0 ? {px:p.px,py:p.py} : {};
            if (['above','below','left','right','free'].includes(i.arrange)) o.arrange = i.arrange;
            Object.assign(o, positions(i));
            const clean = photos(i).map(p => {
              if (data.format !== 'qingtu-backup-v2' || !p || !str(p.id,120) || !p.id || !num(p.size,8192) || p.size < 32) fail();
              const pic = {id:p.id,size:p.size,loose:!!p.loose && !o.shape && !isNode(o),...positions(p)};
              if (num(p.zoom,2) && p.zoom >= .1) pic.zoom = p.zoom;
              return pic;
            });
            replace(o, clean);
          }
        }else if(i.type==='table'){
          if(!num(i.width,5000)||i.width<1||!Array.isArray(i.cells)||!i.cells.length||i.cells.length>150||!Array.isArray(i.cells[0])||!i.cells[0].length||i.cells[0].length>150||!i.cells.every(row=>Array.isArray(row)&&row.length===i.cells[0].length&&row.every(c=>str(c,30000))))fail();
          Object.assign(o,{width:i.width,cells:i.cells});
        }else if(i.type==='arrow'){
          const point=p=>{if(p&&str(p.id,120)&&p.id)return{id:p.id};if(xy(p))return{x:p.x,y:p.y};fail()};
          Object.assign(o,{from:point(i.from),to:point(i.to),head:i.head!==false});
          if(['straight','curve','elbow'].includes(i.route))o.route=i.route;
        }else{
          if(!num(i.scale,1000)||i.scale<=0||!Array.isArray(i.strokes)||!i.strokes.every(s=>Array.isArray(s)&&s.length===3&&typeof s[0]==='string'&&/^#[0-9a-f]{3,8}$/i.test(s[0])&&num(s[1],1000)&&s[1]>0&&str(s[2],500000)&&/^[MLCQZ0-9 .,+eE-]+$/i.test(s[2])))fail();
          Object.assign(o,{scale:i.scale,strokes:i.strokes});delete o.tone;
        }
        by.set(o.id,o);return o;
      });
      for(const i of items){
        if(i.type==='arrow')for(const e of [i.from,i.to]){if(e.id&&!isBlock(by.get(e.id)))fail()}
        if(isNode(i)){let p=i;const seen=new Set();while(p.parentId){if(seen.has(p.id))fail();seen.add(p.id);p=by.get(p.parentId);if(!isNode(p))fail()}}
      }
      const id = keepIds ? b.id : crypto.randomUUID();
      if (!str(id,120) || !id || ids.has(id)) fail();
      ids.add(id);
      const view = xy(b.view) && num(b.view.s,4) && b.view.s >= .05 ? {x:b.view.x,y:b.view.y,s:b.view.s} : null;
      return {id,name:b.name,items,...(view ? {view} : {}),...(str(b.legacyMapId,128)?{legacyMapId:b.legacyMapId}:{})};
    });
  }
  return { validate, photos, pictureIds, replace };
})();
