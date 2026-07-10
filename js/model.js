/* Adoby Illistrator — document model: nodes, tree ops, styles, bounds, text measurement.
   Node kinds: 'layer' | 'group' | 'path' | 'text' | 'image'
   Documents are plain JSON-safe objects; history deep-clones them. Never hold node
   references across a commit/undo — re-fetch by id after 'doc:changed'. */
(function () {
'use strict';
const M = AI.model = {};
const G = () => AI.geom;

let seq = 0;
M.uid = () => 'n' + Date.now().toString(36) + '-' + (++seq).toString(36) + Math.floor(Math.random() * 1296).toString(36);

/* ============================== defaults ============================== */
M.defaultStyle = () => ({
  fill: AI.util.clone(AI.state.fill),
  stroke: AI.util.clone(AI.state.stroke),
  strokeWidth: AI.state.strokeWidth,
  cap: 'butt', join: 'miter', miterLimit: 10,
  dash: [], dashOffset: 0,
  fillRule: 'nonzero',
  opacity: 1, blendMode: 'normal',
  markerStart: null, markerEnd: null,
  effects: []
});
M.defaultTextStyle = () => ({
  fontFamily: 'Arial', fontSize: 12, fontWeight: 'normal', fontStyle: 'normal',
  leadingAuto: true, leading: 14.4, tracking: 0, align: 'left',
  underline: false, strikethrough: false, textTransform: 'none', baselineShift: 0,
  kerning: true, horizontalScale: 100, verticalScale: 100,
  indentLeft: 0, indentRight: 0, indentFirst: 0, spaceBefore: 0, spaceAfter: 0
});

/* ============================== node factory ============================== */
let layerCount = 0;
M.create = (kind, props) => {
  const base = { id: M.uid(), kind, name: '', visible: true, locked: false };
  let node;
  switch (kind) {
    case 'layer':
      node = Object.assign(base, { name: 'Layer ' + (++layerCount), children: [], color: '#3f8ae0' });
      break;
    case 'group':
      node = Object.assign(base, { name: 'Group', children: [], clip: false, opacity: 1, blendMode: 'normal' });
      break;
    case 'path':
      node = Object.assign(base, { name: '<Path>', subpaths: [], style: M.defaultStyle(), shape: null });
      break;
    case 'text':
      node = Object.assign(base, {
        name: '<Text>', x: 0, y: 0, text: '',
        textStyle: M.defaultTextStyle(),
        style: Object.assign(M.defaultStyle(), { fill: { type: 'color', color: '#000000', alpha: 1 }, stroke: { type: 'none' } }),
        areaBox: null,   /* {w,h} for area text, null for point text */
        pathText: null,  /* {d} to flow text along a path (rendered with <textPath>) */
        matrix: null
      });
      break;
    case 'image':
      node = Object.assign(base, { name: '<Image>', x: 0, y: 0, w: 0, h: 0, href: '', matrix: null, style: { opacity: 1, blendMode: 'normal', effects: [] } });
      break;
    case 'instance':
      node = Object.assign(base, { name: '<Instance>', symbolId: null, matrix: null, opacity: 1 });
      break;
    default:
      node = base;
  }
  return Object.assign(node, props || {});
};

M.newDocument = (opts) => {
  opts = opts || {};
  layerCount = 0;
  const layer = M.create('layer');
  const abW = opts.w || 1920, abH = opts.h || 1080;
  const artboards = opts.artboards || [{ id: M.uid(), name: 'Artboard 1', x: 0, y: 0, w: abW, h: abH }];
  AI.doc = {
    title: opts.title || 'Untitled-1',
    units: 'px', colorMode: 'RGB',
    artboards,
    activeArtboardId: artboards[0].id,
    layers: [layer],
    activeLayerId: layer.id,
    guides: [],           /* {axis:'x'|'y', pos:number} */
    swatches: opts.swatches || [],
    symbols: [],          /* {id, name, nodes:[Node]} */
    meta: {}
  };
  AI.emit('doc:changed');
  return AI.doc;
};

M.isDrawable = (n) => !!n && (n.kind === 'path' || n.kind === 'text' || n.kind === 'image' || n.kind === 'instance');

/* ============================== tree traversal ============================== */
M.walk = (fn, root) => {
  const visit = (node, parent, index) => {
    if (fn(node, parent, index) === false) return;
    if (node.children) node.children.forEach((c, i) => visit(c, node, i));
  };
  if (root) visit(root, null, 0);
  else (AI.doc ? AI.doc.layers : []).forEach((l, i) => visit(l, null, i));
};
M.byId = (id) => {
  if (!id || !AI.doc) return null;
  let found = null;
  M.walk(n => { if (n.id === id) { found = n; return false; } });
  return found;
};
M.getParent = (nodeOrId) => {
  const id = typeof nodeOrId === 'string' ? nodeOrId : nodeOrId && nodeOrId.id;
  if (!id) return null;
  let found = null;
  M.walk((n, parent) => { if (n.id === id) { found = parent; return false; } });
  return found;
};
M.indexOf = (node) => {
  const parent = M.getParent(node);
  const list = parent ? parent.children : (AI.doc ? AI.doc.layers : []);
  return list.indexOf(node.id ? (list.find(c => c.id === node.id) || node) : node);
};
/* drawable leaf nodes bottom -> top painting order */
M.drawables = (opts) => {
  opts = opts || {};
  const out = [];
  const layerOk = {};
  M.walk((n, parent) => {
    if (n.kind === 'layer') {
      layerOk[n.id] = (n.visible || opts.includeHidden) && (!n.locked || opts.includeLocked);
      if (!layerOk[n.id]) return false;
      return;
    }
    if (!n.visible && !opts.includeHidden) return false;
    if (n.locked && !opts.includeLocked) return false;
    if (M.isDrawable(n)) out.push(n);
  });
  return out;
};
M.activeLayer = () => {
  let l = M.byId(AI.doc.activeLayerId);
  if (!l || l.kind !== 'layer' || l.locked) l = AI.doc.layers.find(x => !x.locked) || AI.doc.layers[0];
  return l;
};

/* ============================== mutation ============================== */
M.touch = () => AI.emit('doc:changed');

M.add = (node, parent, index) => {
  /* while isolation mode is active, new artwork lands inside the isolated container */
  parent = parent
    || (AI.isolation && AI.isolation.active && AI.isolation.container && AI.isolation.container())
    || M.activeLayer();
  const list = parent.children;
  if (index === undefined || index < 0 || index > list.length) list.push(node);
  else list.splice(index, 0, node);
  M.touch();
  return node;
};
M.remove = (nodes) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  for (const n of arr) {
    const parent = M.getParent(n);
    const list = parent ? parent.children : AI.doc.layers;
    const i = list.findIndex(c => c.id === n.id);
    if (i >= 0) list.splice(i, 1);
  }
  M.touch();
};
const reId = (node) => {
  node.id = M.uid();
  if (node.children) node.children.forEach(reId);
  return node;
};
M.duplicate = (nodes) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  const clones = [];
  for (const n of arr) {
    const clone = reId(structuredClone(n));
    if (clone.name && !clone.name.startsWith('<')) clone.name += ' copy';
    const parent = M.getParent(n);
    const list = parent ? parent.children : AI.doc.layers;
    const i = list.findIndex(c => c.id === n.id);
    list.splice(i + 1, 0, clone);
    clones.push(clone);
  }
  M.touch();
  return clones;
};
M.reorder = (node, newParent, index) => {
  const oldParent = M.getParent(node);
  const oldList = oldParent ? oldParent.children : AI.doc.layers;
  const i = oldList.findIndex(c => c.id === node.id);
  if (i < 0) return;
  const [n] = oldList.splice(i, 1);
  const newList = newParent ? newParent.children : AI.doc.layers;
  if (index === undefined || index < 0 || index > newList.length) newList.push(n);
  else newList.splice(index, 0, n);
  M.touch();
};
const zMove = (nodes, mode) => {
  const arr = (Array.isArray(nodes) ? nodes : [nodes]).slice();
  for (const n of arr) {
    const parent = M.getParent(n);
    const list = parent ? parent.children : AI.doc.layers;
    const i = list.findIndex(c => c.id === n.id);
    if (i < 0) continue;
    const [node] = list.splice(i, 1);
    if (mode === 'front') list.push(node);
    else if (mode === 'back') list.unshift(node);
    else if (mode === 'forward') list.splice(Math.min(i + 1, list.length), 0, node);
    else list.splice(Math.max(i - 1, 0), 0, node);
  }
  M.touch();
};
M.bringToFront = (nodes) => zMove(nodes, 'front');
M.sendToBack = (nodes) => zMove(nodes, 'back');
M.bringForward = (nodes) => zMove(nodes, 'forward');
M.sendBackward = (nodes) => zMove(nodes, 'backward');

/* ============================== styles ============================== */
const PAINT_KEYS = { fill: 1, stroke: 1 };
M.setStyle = (nodes, patch) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  for (const n of arr) {
    if (n.children) { M.setStyle(n.children, patch); continue; }
    if (!n.style) continue;
    for (const k in patch) {
      if (patch[k] !== undefined) n.style[k] = PAINT_KEYS[k] ? AI.util.clone(patch[k]) : patch[k];
    }
  }
  M.touch();
};
M.setTextStyle = (nodes, patch) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  for (const n of arr) {
    if (n.children) { M.setTextStyle(n.children, patch); continue; }
    if (n.kind !== 'text') continue;
    Object.assign(n.textStyle, patch);
    if (patch.fontSize !== undefined && n.textStyle.leadingAuto) n.textStyle.leading = n.textStyle.fontSize * 1.2;
  }
  M.touch();
};
/* representative style of a selection (first styled drawable found) */
M.styleOf = (nodes) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  for (const n of arr) {
    if (n.style && M.isDrawable(n)) return n.style;
    if (n.children) { const s = M.styleOf(n.children); if (s) return s; }
  }
  return null;
};

/* ============================== geometry / bounds ============================== */
M.pathD = (node) => G().toPathD(node.subpaths);

const measureCtx = (() => {
  let ctx = null;
  return () => {
    if (!ctx) ctx = document.createElement('canvas').getContext('2d');
    return ctx;
  };
})();
M.measureText = (str, ts) => {
  const ctx = measureCtx();
  ctx.font = (ts.fontStyle !== 'normal' ? ts.fontStyle + ' ' : '') +
             (ts.fontWeight !== 'normal' ? ts.fontWeight + ' ' : '') +
             ts.fontSize + 'px ' + (ts.fontFamily.includes(' ') ? '"' + ts.fontFamily + '"' : ts.fontFamily);
  const w = ctx.measureText(str).width;
  return w + Math.max(0, str.length - 1) * (ts.tracking / 1000) * ts.fontSize;
};
M.leading = (ts) => ts.leadingAuto ? ts.fontSize * 1.2 : ts.leading;

/* Rich text layout: absolute per-line positions honoring wrapping, alignment,
   indents (left/right/first-line), paragraph spacing and baseline shift.
   Returns {lines:[{text, x, y, width, para, first}]}. Coordinates are UNSCALED —
   horizontal/verticalScale are applied as a render/bounds transform around (node.x, node.y). */
M.textLayout = (node) => {
  const ts = node.textStyle;
  const lead = M.leading(ts);
  const hs = (ts.horizontalScale || 100) / 100;
  const indentL = ts.indentLeft || 0, indentR = ts.indentRight || 0, indentF = ts.indentFirst || 0;
  const paras = String(node.text || '').split('\n');
  const lines = [];
  let y = node.y;
  paras.forEach((para, pi) => {
    if (pi > 0) y += (ts.spaceBefore || 0);
    let paraLines;
    if (!node.areaBox) {
      paraLines = [para];
    } else {
      paraLines = [];
      const words = para.split(/(\s+)/).filter(s => s.length);
      let line = '', firstLine = true;
      const availFor = (first) => Math.max(8, (node.areaBox.w - indentL - indentR - (first ? indentF : 0)) / (hs || 1));
      for (const w of words) {
        const candidate = line + w;
        if (line && M.measureText(candidate.trimEnd(), ts) > availFor(firstLine)) {
          paraLines.push(line.trimEnd());
          firstLine = false;
          line = w.trimStart();
        } else line = candidate;
      }
      paraLines.push(line.trimEnd());
    }
    paraLines.forEach((lt, li) => {
      const first = li === 0;
      const wUnscaled = M.measureText(lt, ts);
      const w = wUnscaled * hs;
      let x;
      if (node.areaBox) {
        if (ts.align === 'center') x = node.x + (node.areaBox.w - w) / 2;
        else if (ts.align === 'right') x = node.x + node.areaBox.w - indentR - w;
        else x = node.x + indentL + (first ? indentF : 0);
      } else {
        if (ts.align === 'center') x = node.x - w / 2;
        else if (ts.align === 'right') x = node.x - w;
        else x = node.x + indentL + (first ? indentF : 0);
      }
      lines.push({ text: lt, x, y: y - (ts.baselineShift || 0), width: wUnscaled, para: pi, first });
      y += lead;
    });
    y += (ts.spaceAfter || 0);
  });
  return { lines };
};
M.textLines = (node) => M.textLayout(node).lines.map(l => l.text);

M.textBounds = (node) => {
  const ts = node.textStyle;
  const hs = (ts.horizontalScale || 100) / 100, vs = (ts.verticalScale || 100) / 100;
  const ascent = ts.fontSize * 0.8, descent = ts.fontSize * 0.25;
  let b;
  if (node.areaBox) {
    b = { x: node.x, y: node.y - ascent, w: node.areaBox.w, h: node.areaBox.h };
  } else {
    const L = M.textLayout(node);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of L.lines) {
      x0 = Math.min(x0, l.x); x1 = Math.max(x1, l.x + l.width * hs);
      y0 = Math.min(y0, l.y - ascent); y1 = Math.max(y1, l.y + descent);
    }
    if (!L.lines.length) { x0 = node.x; x1 = node.x + 1; y0 = node.y - ascent; y1 = node.y + descent; }
    b = { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) };
  }
  /* horizontal/vertical scale around the anchor point */
  if (hs !== 1 || vs !== 1) {
    b = {
      x: node.x + (b.x - node.x) * hs, y: node.y + (b.y - node.y) * vs,
      w: b.w * hs, h: b.h * vs
    };
  }
  return b;
};

const applyMatrixToBounds = (b, m) => {
  if (!b || !m) return b;
  const pts = [
    G().apply(m, { x: b.x, y: b.y }), G().apply(m, { x: b.x + b.w, y: b.y }),
    G().apply(m, { x: b.x, y: b.y + b.h }), G().apply(m, { x: b.x + b.w, y: b.y + b.h })
  ];
  return G().pointsBounds(pts);
};

M.bounds = (node, opts) => {
  opts = opts || {};
  if (!node) return null;
  let b = null;
  switch (node.kind) {
    case 'path':
      b = G().subpathsBounds(node.subpaths);
      if (b && opts.stroke && node.style && node.style.stroke && node.style.stroke.type !== 'none') {
        b = G().boundsInflate(b, (node.style.strokeWidth || 0) / 2);
      }
      break;
    case 'text':
      b = M.textBounds(node);
      b = applyMatrixToBounds(b, node.matrix);
      break;
    case 'image':
      b = { x: node.x, y: node.y, w: node.w, h: node.h };
      b = applyMatrixToBounds(b, node.matrix);
      break;
    case 'instance': {
      const sym = ((AI.doc && AI.doc.symbols) || []).find(s => s.id === node.symbolId);
      b = sym ? M.bounds({ kind: 'group', children: sym.nodes, visible: true }, opts) : null;
      b = applyMatrixToBounds(b, node.matrix);
      break;
    }
    case 'group':
    case 'layer':
      for (const c of node.children || []) {
        if (!c.visible) continue;
        b = G().boundsUnion(b, M.bounds(c, opts));
      }
      break;
  }
  return b;
};

/* Apply a matrix to nodes. Paths get their anchors baked; text/images compose their matrix;
   groups/layers recurse into children. */
M.applyMatrix = (nodes, m) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  for (const n of arr) {
    switch (n.kind) {
      case 'path':
        /* the live-shapes module may absorb the transform into shape parameters */
        if (n.shape && AI.liveShapes && AI.liveShapes.applyMatrix && AI.liveShapes.applyMatrix(n, m)) break;
        G().transformSubpaths(n.subpaths, m);
        /* without the live-shapes module, a shape is only preserved under translation */
        if (n.shape && (m[0] !== 1 || m[1] !== 0 || m[2] !== 0 || m[3] !== 1)) n.shape = null;
        else if (n.shape) { n.shape.x = (n.shape.x || 0) + m[4]; n.shape.y = (n.shape.y || 0) + m[5]; }
        break;
      case 'instance':
        n.matrix = G().mul(m, n.matrix || G().mat());
        break;
      case 'text':
      case 'image':
        if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1) {
          /* pure translation */
          if (n.matrix) { n.matrix = G().mul(G().translation(m[4], m[5]), n.matrix); }
          else { n.x += m[4]; n.y += m[5]; }
        } else {
          n.matrix = G().mul(m, n.matrix || G().mat());
        }
        break;
      case 'group':
      case 'layer':
        M.applyMatrix(n.children || [], m);
        break;
    }
  }
  M.touch();
};
M.translate = (nodes, dx, dy) => M.applyMatrix(nodes, G().translation(dx, dy));

/* ============================== grouping ============================== */
M.group = (nodes) => {
  const arr = (Array.isArray(nodes) ? nodes : [nodes]).filter(n => n.kind !== 'layer');
  if (!arr.length) return null;
  /* order members by document draw order */
  const order = [];
  M.walk(n => { if (arr.some(a => a.id === n.id)) order.push(n); });
  const parent = M.getParent(order[order.length - 1]) || M.activeLayer();
  const list = parent.children;
  const idx = list.findIndex(c => c.id === order[order.length - 1].id);
  const g = M.create('group');
  for (const n of order) {
    const p = M.getParent(n);
    const l = p ? p.children : AI.doc.layers;
    const i = l.findIndex(c => c.id === n.id);
    if (i >= 0) l.splice(i, 1);
    g.children.push(n);
  }
  const insertAt = Math.min(idx, list.length);
  list.splice(insertAt < 0 ? list.length : insertAt, 0, g);
  M.touch();
  return g;
};
M.ungroup = (nodes) => {
  const arr = Array.isArray(nodes) ? nodes : [nodes];
  const released = [];
  for (const g of arr) {
    if (g.kind !== 'group') { released.push(g); continue; }
    const parent = M.getParent(g);
    const list = parent ? parent.children : AI.doc.layers;
    const i = list.findIndex(c => c.id === g.id);
    if (i < 0) continue;
    list.splice(i, 1, ...g.children);
    released.push(...g.children);
  }
  M.touch();
  return released;
};

/* ============================== symbols ============================== */
M.symbols = {
  all: () => (AI.doc.symbols = AI.doc.symbols || []),
  get: (id) => (AI.doc && AI.doc.symbols || []).find(s => s.id === id) || null,
  create(name, nodes) {
    const list = M.symbols.all();
    const src = (Array.isArray(nodes) ? nodes : [nodes]).filter(Boolean);
    const sym = { id: M.uid(), name: name || ('Symbol ' + (list.length + 1)), nodes: structuredClone(src) };
    list.push(sym);
    M.touch();
    return sym;
  },
  remove(id) {
    if (!AI.doc.symbols) return;
    AI.doc.symbols = AI.doc.symbols.filter(s => s.id !== id);
    M.touch();
  },
  instance(symbolId, matrix) {
    return M.create('instance', { symbolId, matrix: matrix || null });
  },
  instancesOf(symbolId) {
    const out = [];
    M.walk(n => { if (n.kind === 'instance' && n.symbolId === symbolId) out.push(n); });
    return out;
  }
};

/* ============================== artboards ============================== */
M.activeArtboard = () => AI.doc.artboards.find(a => a.id === AI.doc.activeArtboardId) || AI.doc.artboards[0];
M.addArtboard = (props) => {
  let x = 0;
  for (const a of AI.doc.artboards) x = Math.max(x, a.x + a.w);
  const ab = Object.assign({ id: M.uid(), name: 'Artboard ' + (AI.doc.artboards.length + 1), x: x + 40, y: 0, w: 1920, h: 1080 }, props || {});
  AI.doc.artboards.push(ab);
  AI.doc.activeArtboardId = ab.id;
  M.touch();
  return ab;
};
M.removeArtboard = (id) => {
  if (AI.doc.artboards.length <= 1) return;
  AI.doc.artboards = AI.doc.artboards.filter(a => a.id !== id);
  if (AI.doc.activeArtboardId === id) AI.doc.activeArtboardId = AI.doc.artboards[0].id;
  M.touch();
};

})();
