/* Adoby Illistrator — core runtime: namespace, events, app state, selection, history, commands, tools, color utils */
(function () {
'use strict';

const AI = window.AI = { version: '1.0.0' };

/* ============================== events ============================== */
const listeners = {};
AI.on = function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return fn; };
AI.off = function (ev, fn) {
  const a = listeners[ev]; if (!a) return;
  const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
};
AI.emit = function (ev, data) {
  const a = listeners[ev]; if (!a) return;
  a.slice().forEach(fn => {
    try { fn(data); } catch (err) { console.error('[AI] listener for "' + ev + '" threw', err); }
  });
};

/* ============================== util ============================== */
AI.util = {
  clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
  clone: (o) => (o === undefined ? undefined : structuredClone(o)),
  debounce(fn, ms) {
    let t = null;
    return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
  },
  fmt(n, prec) {
    if (typeof n !== 'number' || !isFinite(n)) return '0';
    const p = prec === undefined ? 2 : prec;
    return String(Math.round(n * Math.pow(10, p)) / Math.pow(10, p));
  },
  parseNum(s, fallback) {
    const v = parseFloat(String(s).replace(/[^\d.eE+-]/g, ''));
    return isFinite(v) ? v : (fallback || 0);
  },
  el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'style' && typeof attrs[k] === 'object') Object.assign(e.style, attrs[k]);
      else if (k.startsWith('on') && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  },
  svgEl(tag, attrs) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
};

/* ============================== color utils ============================== */
AI.color = {
  parse(hex) { // '#rgb' or '#rrggbb' -> {r,g,b} 0-255
    if (!hex || typeof hex !== 'string') return { r: 0, g: 0, b: 0 };
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    if (!isFinite(n)) return { r: 0, g: 0, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  },
  toHex(r, g, b) {
    const c = (v) => ('0' + Math.round(AI.util.clamp(v, 0, 255)).toString(16)).slice(-2);
    return '#' + c(r) + c(g) + c(b);
  },
  css(hex, alpha) {
    const { r, g, b } = AI.color.parse(hex);
    const a = alpha === undefined ? 1 : alpha;
    return a >= 1 ? AI.color.toHex(r, g, b) : 'rgba(' + r + ',' + g + ',' + b + ',' + AI.util.fmt(a, 3) + ')';
  },
  rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s: max ? d / max : 0, v: max };
  },
  hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360;
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  },
  rgbToCmyk(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const k = 1 - Math.max(r, g, b);
    if (k >= 1) return { c: 0, m: 0, y: 0, k: 1 };
    return { c: (1 - r - k) / (1 - k), m: (1 - g - k) / (1 - k), y: (1 - b - k) / (1 - k), k };
  },
  cmykToRgb(c, m, y, k) {
    return { r: 255 * (1 - c) * (1 - k), g: 255 * (1 - m) * (1 - k), b: 255 * (1 - y) * (1 - k) };
  }
};

/* ============================== app state ============================== */
AI.state = {
  tool: null,
  fill: { type: 'color', color: '#ffffff', alpha: 1 },
  stroke: { type: 'color', color: '#000000', alpha: 1 },
  strokeWidth: 1,
  paintTarget: 'fill',          // 'fill' | 'stroke'
  viewMode: 'preview',          // 'preview' | 'outline'
  lastTransform: null,          // {matrix, label} for Transform Again (Ctrl+D)
  prefs: {
    units: 'px', keyboardIncrement: 1,
    snap: true, snapToGrid: false, snapToPoint: true, smartGuides: true,
    showRulers: true, showGrid: false, showGuides: true, lockGuides: false, hideEdges: false,
    gridSize: 20, gridSubdiv: 4,
    trimView: false, undoDepth: 100
  }
};
AI.isolation = null;   /* installed by the isolation module (js/wave2/isolation.js) */
AI.liveShapes = null;  /* installed by the live-shapes module */
AI.strokeGeom = null;  /* installed by the width/stroke-geometry module */

AI.getActivePaint = function () {
  return AI.state.paintTarget === 'fill' ? AI.state.fill : AI.state.stroke;
};
/* Set the current fill or stroke paint. Applies to the current selection too (like Illustrator).
   Does NOT commit history — callers commit at the end of a gesture. */
AI.setActivePaint = function (paint, target) {
  const t = target || AI.state.paintTarget;
  AI.state[t] = AI.util.clone(paint);
  const sel = AI.selection.get().filter(n => n.style);
  if (sel.length) AI.model.setStyle(sel, t === 'fill' ? { fill: AI.util.clone(paint) } : { stroke: AI.util.clone(paint) });
  AI.emit('color:changed');
};
AI.swapPaints = function () {
  const f = AI.state.fill; AI.state.fill = AI.state.stroke; AI.state.stroke = f;
  const sel = AI.selection.get().filter(n => n.style);
  if (sel.length) {
    AI.model.setStyle(sel, { fill: AI.util.clone(AI.state.fill), stroke: AI.util.clone(AI.state.stroke) });
    AI.commit('Swap Fill & Stroke');
  }
  AI.emit('color:changed');
};
AI.defaultPaints = function () {
  AI.state.fill = { type: 'color', color: '#ffffff', alpha: 1 };
  AI.state.stroke = { type: 'color', color: '#000000', alpha: 1 };
  AI.state.strokeWidth = 1;
  AI.emit('color:changed');
};

/* ============================== selection ============================== */
const selIds = new Set();
const selAnchors = new Set();  // keys 'nodeId:spIndex:ptIndex'
function toIdList(x) {
  if (!x) return [];
  const arr = Array.isArray(x) ? x : (x instanceof Set ? [...x] : [x]);
  return arr.map(v => typeof v === 'string' ? v : v && v.id).filter(Boolean);
}
const akey = (nodeId, sp, pt) => nodeId + ':' + sp + ':' + pt;

AI.selection = {
  ids: () => new Set(selIds),
  get: () => [...selIds].map(id => AI.model.byId(id)).filter(Boolean),
  isEmpty: () => selIds.size === 0,
  count: () => selIds.size,
  has: (x) => selIds.has(typeof x === 'string' ? x : x && x.id),
  set(x) { selIds.clear(); selAnchors.clear(); toIdList(x).forEach(id => selIds.add(id)); AI.emit('selection:changed'); },
  add(x) { toIdList(x).forEach(id => selIds.add(id)); AI.emit('selection:changed'); },
  remove(x) { toIdList(x).forEach(id => selIds.delete(id)); AI.emit('selection:changed'); },
  toggle(x) {
    toIdList(x).forEach(id => selIds.has(id) ? selIds.delete(id) : selIds.add(id));
    AI.emit('selection:changed');
  },
  clear() { if (selIds.size || selAnchors.size) { selIds.clear(); selAnchors.clear(); AI.emit('selection:changed'); } },
  bounds(opts) {
    let b = null;
    for (const n of AI.selection.get()) {
      const nb = AI.model.bounds(n, opts);
      if (nb) b = b ? AI.geom.boundsUnion(b, nb) : nb;
    }
    return b;
  },
  /* anchor-level selection (Direct Selection etc.) */
  anchorList: () => [...selAnchors].map(k => {
    const [nodeId, sp, pt] = k.split(':');
    return { nodeId, sp: +sp, pt: +pt };
  }),
  hasAnchor: (nodeId, sp, pt) => selAnchors.has(akey(nodeId, sp, pt)),
  anchorCount: () => selAnchors.size,
  setAnchors(list) {
    selAnchors.clear();
    (list || []).forEach(a => selAnchors.add(akey(a.nodeId, a.sp, a.pt)));
    AI.emit('selection:changed');
  },
  addAnchor(nodeId, sp, pt) { selAnchors.add(akey(nodeId, sp, pt)); AI.emit('selection:changed'); },
  toggleAnchor(nodeId, sp, pt) {
    const k = akey(nodeId, sp, pt);
    selAnchors.has(k) ? selAnchors.delete(k) : selAnchors.add(k);
    AI.emit('selection:changed');
  },
  removeAnchor(nodeId, sp, pt) { selAnchors.delete(akey(nodeId, sp, pt)); AI.emit('selection:changed'); },
  clearAnchors() { if (selAnchors.size) { selAnchors.clear(); AI.emit('selection:changed'); } }
};

/* ============================== history (snapshot undo) ============================== */
const hist = { stack: [], pos: -1, max: 100 };
function histRestore() {
  const s = hist.stack[hist.pos];
  if (!s) return;
  AI.doc = structuredClone(s.doc);
  selIds.clear(); s.sel.forEach(id => selIds.add(id));
  selAnchors.clear();
  AI.emit('doc:changed');
  AI.emit('selection:changed');
  AI.emit('history:changed');
}
AI.history = {
  reset(label) {
    hist.stack = [{ label: label || 'Open Document', doc: structuredClone(AI.doc), sel: [] }];
    hist.pos = 0;
    AI.emit('history:changed');
  },
  entries: () => hist.stack.map(s => s.label),
  position: () => hist.pos,
  canUndo: () => hist.pos > 0,
  canRedo: () => hist.pos < hist.stack.length - 1,
  undoLabel: () => hist.pos > 0 ? hist.stack[hist.pos].label : null,
  redoLabel: () => hist.pos < hist.stack.length - 1 ? hist.stack[hist.pos + 1].label : null,
  undo() { if (hist.pos > 0) { hist.pos--; histRestore(); } },
  redo() { if (hist.pos < hist.stack.length - 1) { hist.pos++; histRestore(); } },
  jump(i) { if (i >= 0 && i < hist.stack.length && i !== hist.pos) { hist.pos = i; histRestore(); } }
};
/* Snapshot the post-mutation document. Call ONCE at the end of each user gesture. */
AI.commit = function (label) {
  hist.stack.splice(hist.pos + 1);
  hist.stack.push({ label: label || 'Edit', doc: structuredClone(AI.doc), sel: [...selIds] });
  const cap = (AI.state.prefs && AI.state.prefs.undoDepth) || hist.max;
  while (hist.stack.length > cap) hist.stack.shift();
  hist.pos = hist.stack.length - 1;
  AI.emit('history:changed');
};
const debCommits = {};
AI.commitDebounced = function (label, ms) {
  const key = label || 'Edit';
  if (!debCommits[key]) debCommits[key] = AI.util.debounce(() => AI.commit(key), ms || 400);
  debCommits[key]();
};

/* ============================== commands ============================== */
const commands = new Map();
AI.commands = {
  /* def: {id, title|()=>title, menu:'Edit/Undo' or 'Object/Path/Join' or null, order, accel:'Ctrl+Shift+Z',
          run(), enabled():bool, checked():bool} */
  register(def) {
    if (!def || !def.id) return;
    commands.set(def.id, def);
    AI.emit('commands:changed');
  },
  registerAll(list) { (list || []).forEach(d => commands.set(d.id, d)); AI.emit('commands:changed'); },
  has: (id) => commands.has(id),
  get: (id) => commands.get(id),
  all: () => [...commands.values()],
  run(id) {
    const c = commands.get(id);
    if (!c) return false;
    if (c.enabled && !c.enabled()) return false;
    try { c.run(); } catch (err) { console.error('[AI] command ' + id + ' failed', err); }
    return true;
  },
  title(id) {
    const c = commands.get(id); if (!c) return id;
    return typeof c.title === 'function' ? c.title() : c.title;
  }
};

/* accel normalization */
function normAccel(s) {
  if (!s) return null;
  const parts = String(s).split('+').map(p => p.trim());
  const mods = { ctrl: false, alt: false, shift: false };
  let key = null;
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'ctrl' || l === 'cmd' || l === 'meta') mods.ctrl = true;
    else if (l === 'alt' || l === 'option') mods.alt = true;
    else if (l === 'shift') mods.shift = true;
    else key = p.length === 1 ? p.toUpperCase() : p;
  }
  return (mods.ctrl ? 'Ctrl+' : '') + (mods.alt ? 'Alt+' : '') + (mods.shift ? 'Shift+' : '') + key;
}
AI._normAccel = normAccel;
function accelFromEvent(e) {
  let key = e.key;
  if (key === ' ') key = 'Space';
  if (key === '+') key = '=';
  if (key === '~') key = '`';
  if (key.length === 1) key = key.toUpperCase();
  if (key === 'Ctrl' || key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta') return null;
  return ((e.ctrlKey || e.metaKey) ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + key;
}
AI._accelFromEvent = accelFromEvent;
function isEditingTarget(t) {
  if (!t || !t.closest) return false;
  return !!t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
}
AI.isEditingTarget = isEditingTarget;

/* ============================== tools ============================== */
const tools = new Map();
let activeTool = null;
AI.tools = {
  /* def: {id, name, shortcut, icon:'<svg…>', group:number, flyout:number, cursor,
           selectionUI:'bbox'|'anchors'|'outline'|'none',
           activate(), deactivate(), pointerDown(e,pt), pointerMove(e,pt), pointerUp(e,pt),
           hover(e,pt), dblClick(e,pt), keyDown(e):bool, contextMenu(e,pt):bool} */
  register(def) {
    if (!def || !def.id) return;
    tools.set(def.id, def);
    AI.emit('tools:changed');
  },
  get: (id) => tools.get(id),
  all: () => [...tools.values()],
  active: () => activeTool,
  activeId: () => activeTool ? activeTool.id : null,
  activate(id) {
    const t = tools.get(id);
    if (!t) return false;
    if (t === activeTool) return true;
    if (activeTool && activeTool.deactivate) { try { activeTool.deactivate(); } catch (e) { console.error(e); } }
    activeTool = t;
    AI.state.tool = id;
    if (t.activate) { try { t.activate(); } catch (e) { console.error(e); } }
    if (AI.canvas && AI.canvas.setCursor) AI.canvas.setCursor(t.cursor || 'default');
    AI.emit('tool:changed', { id });
    return true;
  }
};

/* ============================== global keyboard ============================== */
document.addEventListener('keydown', function (e) {
  if (isEditingTarget(e.target)) return;

  /* active tool gets first look */
  if (activeTool && activeTool.keyDown) {
    let handled = false;
    try { handled = activeTool.keyDown(e); } catch (err) { console.error(err); }
    if (handled) { e.preventDefault(); return; }
  }

  const accel = accelFromEvent(e);
  if (!accel) return;

  /* commands */
  for (const c of commands.values()) {
    if (!c.accel) continue;
    const accs = Array.isArray(c.accel) ? c.accel : [c.accel];
    if (accs.some(a => normAccel(a) === accel)) {
      e.preventDefault();
      AI.commands.run(c.id);
      return;
    }
  }

  /* single-key tool shortcuts (no Ctrl/Alt) */
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    for (const t of tools.values()) {
      if (t.shortcut && normAccel(t.shortcut) === accel) {
        e.preventDefault();
        AI.tools.activate(t.id);
        return;
      }
    }
  }
}, false);

})();
