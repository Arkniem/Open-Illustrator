/* Adoby Illistrator — Type tool: point text, area text, inline contenteditable editing,
   Type menu commands (Create Outlines via bitmap tracing, Type on a Path).
   Owns: tool 'type', commands 'type.createOutlines', 'type.typeOnPath'.
   Exposes AI.typeEditing() and AI.typeTool {isEditing, node, insertText} for the
   typography panels / Glyphs panel. */
(function () {
'use strict';

const ICON_TYPE =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
  '<path d="M3.5 5.5v-2h9v2"/><path d="M8 3.5v9"/><path d="M6 12.5h4"/></svg>';

let editState = null;   /* { nodeId, isNew, prevText, el } */
let gesture = null;     /* { start:{x,y}, moved, rect } */

/* ---- contenteditable="plaintext-only" support ---- */
const supportsPlain = (function () {
  try {
    const d = document.createElement('div');
    d.contentEditable = 'plaintext-only';
    return d.contentEditable === 'plaintext-only';
  } catch (e) { return false; }
})();

function normText(s) { return String(s == null ? '' : s).replace(/\r\n?/g, '\n'); }

function newTextStyle() {
  const ts = (window.AI && AI.typeDefaults) ? AI.util.clone(AI.typeDefaults) : AI.model.defaultTextStyle();
  if (ts.leadingAuto) ts.leading = ts.fontSize * 1.2;
  return ts;
}

/* Expose the node currently being edited inline (typography panel targets it). */
AI.typeEditing = function () {
  return editState ? AI.model.byId(editState.nodeId) : null;
};

/* ---- caret bookkeeping: remember the last selection inside the inline editor so
   panel clicks (e.g. the Glyphs panel) can insert at the caret even if focus moved ---- */
let savedRange = null;
document.addEventListener('selectionchange', () => {
  if (!editState) return; /* cheap when idle */
  const s = window.getSelection();
  if (s && s.rangeCount) {
    const r = s.getRangeAt(0);
    if (editState.el.contains(r.startContainer)) savedRange = r.cloneRange();
  }
});

/* Public hook for other modules (Glyphs panel): insert text at the caret of the
   active inline editor. Returns false when no editor is open. */
AI.typeTool = {
  isEditing: () => !!editState,
  node: () => (editState ? AI.model.byId(editState.nodeId) : null),
  insertText(str) {
    if (!editState || !str) return false;
    const ed = editState.el;
    try { ed.focus({ preventScroll: true }); } catch (e) { ed.focus(); }
    const sel = window.getSelection();
    /* restore the last caret position if the live selection left the editor */
    const live = (sel && sel.rangeCount) ? sel.getRangeAt(0) : null;
    if (!(live && ed.contains(live.startContainer))) {
      if (savedRange && ed.contains(savedRange.startContainer)) {
        sel.removeAllRanges();
        sel.addRange(savedRange);
      } else {
        placeCaretEnd(ed);
      }
    }
    let ok = false;
    try { ok = document.execCommand('insertText', false, str); } catch (e) { ok = false; }
    if (!ok) {
      /* manual range insertion fallback */
      const s2 = window.getSelection();
      if (s2 && s2.rangeCount && ed.contains(s2.getRangeAt(0).startContainer)) {
        const r = s2.getRangeAt(0);
        r.deleteContents();
        const tn = document.createTextNode(str);
        r.insertNode(tn);
        r.setStartAfter(tn);
        r.collapse(true);
        s2.removeAllRanges();
        s2.addRange(r);
      } else {
        ed.append(document.createTextNode(str));
        placeCaretEnd(ed);
      }
      /* run the editor's input logic (re-anchor centered/right point text) */
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  }
};

/* ============================== inline editor ============================== */

function pathTextStart(node) {
  try {
    const sps = AI.geom.parsePathD(node.pathText.d);
    if (sps && sps[0] && sps[0].points && sps[0].points[0]) {
      return { x: sps[0].points[0].x, y: sps[0].points[0].y };
    }
  } catch (e) { /* ignore */ }
  return { x: node.x, y: node.y };
}

function styleEditor() {
  if (!editState) return;
  const node = AI.model.byId(editState.nodeId);
  if (!node) return;
  const ed = editState.el;
  const ts = node.textStyle;
  const z = AI.canvas.zoom;
  const lead = AI.model.leading(ts);
  const fpx = ts.fontSize * z;

  ed.style.fontFamily = ts.fontFamily;
  ed.style.fontSize = fpx + 'px';
  ed.style.fontWeight = ts.fontWeight || 'normal';
  ed.style.fontStyle = ts.fontStyle || 'normal';
  ed.style.lineHeight = (lead * z) + 'px';
  ed.style.letterSpacing = (((ts.tracking || 0) / 1000) * fpx) + 'px';
  ed.style.textAlign = ts.align || 'left';
  ed.style.textTransform = (ts.textTransform && ts.textTransform !== 'none') ? ts.textTransform : 'none';
  const deco = [];
  if (ts.underline) deco.push('underline');
  if (ts.strikethrough) deco.push('line-through');
  ed.style.textDecoration = deco.join(' ');

  let color = '#000000';
  const fill = node.style && node.style.fill;
  if (fill && fill.type === 'color') color = AI.color.css(fill.color, fill.alpha);
  ed.style.color = color;
  ed.style.caretColor = color;

  if (node.areaBox) {
    ed.style.whiteSpace = 'pre-wrap';
    ed.style.wordBreak = 'normal';
    ed.style.width = (Math.max(node.areaBox.w, 1) * z) + 'px';
    ed.style.minHeight = (Math.max(node.areaBox.h, 1) * z) + 'px';
    ed.style.minWidth = '';
  } else {
    ed.style.whiteSpace = 'pre';
    ed.style.width = 'auto';
    ed.style.minWidth = Math.max(8, fpx * 0.3) + 'px';
    ed.style.minHeight = (lead * z) + 'px';
  }

  /* local (pre-matrix) top-left so the first baseline of the editor lands on node.y.
     The editor's first baseline sits ~ (lineHeight-fontSize)/2 + ascent below its top. */
  const baselineOff = (lead - ts.fontSize) / 2 + ts.fontSize * 0.8;
  let lx = node.x, ly = node.y - baselineOff;
  if (node.pathText) {
    const p0 = pathTextStart(node);
    lx = p0.x; ly = p0.y - baselineOff;
  } else if (!node.areaBox && (ts.align === 'center' || ts.align === 'right')) {
    const src = normText(ed.isConnected ? ed.innerText : node.text);
    let w = 0;
    for (const line of src.split('\n')) w = Math.max(w, AI.model.measureText(line, ts));
    lx -= ts.align === 'center' ? w / 2 : w;
  }

  const p = node.matrix ? AI.geom.apply(node.matrix, { x: lx, y: ly }) : { x: lx, y: ly };
  const client = AI.canvas.toClient(p);
  const vr = AI.canvas.viewport.getBoundingClientRect();
  ed.style.left = (client.x - vr.left) + 'px';
  ed.style.top = (client.y - vr.top) + 'px';
  /* the linear part of the node matrix commutes with the (scalar) zoom, so applying
     it as a CSS transform on the zoom-scaled content is exact */
  ed.style.transform = node.matrix
    ? 'matrix(' + node.matrix[0] + ',' + node.matrix[1] + ',' + node.matrix[2] + ',' + node.matrix[3] + ',0,0)'
    : '';
}

function placeCaretEnd(ed) {
  try {
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  } catch (e) { /* ignore */ }
}
function placeCaretAt(ed, clientX, clientY) {
  try {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(clientX, clientY);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(clientX, clientY);
      if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); }
    }
    if (range && ed.contains(range.startContainer)) {
      range.collapse(true);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(range);
      return;
    }
  } catch (e) { /* ignore */ }
  placeCaretEnd(ed);
}

function openEditor(node, opts) {
  opts = opts || {};
  if (editState) commitEditor();

  const ed = document.createElement('div');
  ed.className = 'text-edit-overlay';
  ed.setAttribute('contenteditable', supportsPlain ? 'plaintext-only' : 'true');
  ed.setAttribute('spellcheck', 'false');
  ed.textContent = normText(node.text);

  editState = { nodeId: node.id, isNew: !!opts.isNew, prevText: normText(node.text), el: ed };
  savedRange = null;

  /* hide the node so it is not drawn twice while editing */
  node.visible = false;
  AI.selection.clear();
  AI.model.touch();

  /* keep viewport pointer/keyboard handlers away from the editor */
  ed.addEventListener('pointerdown', (e) => e.stopPropagation());
  ed.addEventListener('dblclick', (e) => e.stopPropagation());
  ed.addEventListener('contextmenu', (e) => e.stopPropagation());
  ed.addEventListener('keydown', (e) => {
    e.stopPropagation(); /* global shortcuts / tool switching must not fire while typing */
    if (e.key === 'Escape') {
      e.preventDefault();
      commitEditor();
      if (AI.tools.get('select')) AI.tools.activate('select');
    }
  });
  if (!supportsPlain) {
    ed.addEventListener('paste', (e) => {
      e.preventDefault();
      const txt = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (txt) document.execCommand('insertText', false, txt);
    });
  }
  ed.addEventListener('input', () => {
    if (!editState || editState.el !== ed) return;
    const n = AI.model.byId(editState.nodeId);
    if (n && !n.areaBox && n.textStyle.align !== 'left') styleEditor(); /* keep centered/right text anchored */
  });

  styleEditor();
  AI.canvas.viewport.appendChild(ed);
  try { ed.focus({ preventScroll: true }); } catch (e) { ed.focus(); }
  if (opts.clientX !== undefined && normText(node.text)) placeCaretAt(ed, opts.clientX, opts.clientY);
  else placeCaretEnd(ed);
  AI.ui.hint('Editing text — Esc or click elsewhere to commit');
}

function commitEditor() {
  if (!editState) return;
  const st = editState;
  editState = null; /* prevent re-entry via tool deactivate */
  savedRange = null;
  let text = normText(st.el.innerText);
  text = text.replace(/\n$/, ''); /* contenteditable trailing <br> artifact */
  st.el.remove();
  AI.ui.hint('');

  const node = AI.model.byId(st.nodeId);
  if (!node) return;
  node.visible = true;

  if (!text.replace(/\s/g, '').length) {
    /* empty text object: discard it */
    AI.model.remove(node);
    AI.selection.clear();
    if (!st.isNew) AI.commit('Type');
    return;
  }
  if (!st.isNew && text === st.prevText) {
    /* nothing changed — no history entry */
    AI.model.touch();
    AI.selection.set(node);
    return;
  }
  node.text = text;
  const firstLine = text.split('\n')[0].trim().slice(0, 24);
  const prevFirst = st.prevText.split('\n')[0].trim().slice(0, 24);
  if (!node.name || node.name === '<Text>' || node.name === prevFirst) node.name = firstLine || '<Text>';
  AI.model.touch();
  AI.selection.set(node);
  AI.commit('Type');
}

/* reposition / restyle the editor when the view or the document changes */
AI.on('view:changed', () => { if (editState) styleEditor(); });
AI.on('doc:changed', () => {
  if (!editState) return;
  const n = AI.model.byId(editState.nodeId);
  if (!n) { /* node vanished (new doc / undo) — abandon the edit */
    const el = editState.el;
    editState = null;
    savedRange = null;
    el.remove();
    AI.ui.hint('');
    return;
  }
  if (n.visible) n.visible = false; /* e.g. restored visible by an undo mid-edit */
  styleEditor();
});

/* ============================== the tool ============================== */

function normRect(a, b) {
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y)
  };
}

function clickAction(e, pt) {
  const hit = AI.canvas.hit(pt, { deep: true });
  if (hit && hit.leaf && hit.leaf.kind === 'text') {
    openEditor(hit.leaf, { isNew: false, clientX: e.clientX, clientY: e.clientY });
    return;
  }
  /* point text: click sets the first baseline */
  const ts = newTextStyle();
  const node = AI.model.create('text', { x: pt.x, y: pt.y, text: '', textStyle: ts });
  AI.model.add(node);
  openEditor(node, { isNew: true });
}

AI.tools.register({
  id: 'type',
  name: 'Type Tool',
  shortcut: 'T',
  group: 60,
  flyout: 0,
  cursor: 'text',
  selectionUI: 'outline',
  icon: ICON_TYPE,
  activate() {
    AI.ui.hint('Type: click for point text, drag for area text, click a text object to edit');
  },
  deactivate() {
    commitEditor(); /* switching tool commits any live edit */
    gesture = null;
    AI.canvas.drawMarquee(null);
    AI.ui.hint('');
  },
  pointerDown(e, pt) {
    if (editState) {
      /* clicks inside the editor never reach here (propagation stopped),
         so this is a click elsewhere: commit and consume the click */
      commitEditor();
      gesture = null;
      return;
    }
    gesture = { start: pt, moved: false };
  },
  pointerMove(e, pt) {
    if (!gesture) return;
    const dx = pt.x - gesture.start.x, dy = pt.y - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) * AI.canvas.zoom < 4) return;
    gesture.moved = true;
    gesture.rect = { x: gesture.start.x, y: gesture.start.y, w: dx, h: dy };
    AI.canvas.drawMarquee(gesture.rect);
  },
  pointerUp(e, pt) {
    const g = gesture;
    gesture = null;
    if (!g) return;
    if (g.moved) {
      AI.canvas.drawMarquee(null);
      const rect = normRect(g.start, pt);
      if (rect.w * AI.canvas.zoom < 4 || rect.h * AI.canvas.zoom < 4) { clickAction(e, g.start); return; }
      const ts = newTextStyle();
      const node = AI.model.create('text', {
        x: rect.x,
        y: rect.y + ts.fontSize * 0.8, /* first baseline */
        text: '',
        textStyle: ts,
        areaBox: { w: Math.max(rect.w, 1), h: Math.max(rect.h, 1) }
      });
      AI.model.add(node);
      openEditor(node, { isNew: true });
    } else {
      clickAction(e, pt);
    }
  },
  dblClick(e, pt) {
    if (editState) return;
    const hit = AI.canvas.hit(pt, { deep: true });
    if (hit && hit.leaf && hit.leaf.kind === 'text') {
      openEditor(hit.leaf, { isNew: false, clientX: e.clientX, clientY: e.clientY });
    }
  },
  keyDown(e) {
    if (e.key === 'Escape' && gesture) {
      gesture = null;
      AI.canvas.drawMarquee(null);
      return true;
    }
    return false;
  }
});

/* ============================== Type menu commands ============================== */

function collectTextNodes(nodes) {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'text') out.push(n);
    else if (n.children) n.children.forEach(visit);
  };
  (nodes || []).forEach(visit);
  return out;
}

/* ---- Create Outlines: trace rendered glyph bitmaps into filled paths ----
   Real font outline data is not available in the browser, so each line is rendered
   to an offscreen canvas at high resolution, its boundary pixels are traced into
   closed contours and simplified (RDP). Result: an even-odd filled path per line. */

function fontString(ts, px) {
  const fam = /[ ,"]/.test(ts.fontFamily) ? '"' + ts.fontFamily.replace(/"/g, '') + '"' : ts.fontFamily;
  return (ts.fontStyle && ts.fontStyle !== 'normal' ? ts.fontStyle + ' ' : '') +
         (ts.fontWeight && ts.fontWeight !== 'normal' ? ts.fontWeight + ' ' : '') +
         px + 'px ' + fam;
}

/* trace the boundary of a binary bitmap into closed pixel-edge loops */
function traceBinary(bin, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : bin[y * w + x];
  const startMap = new Map(); /* "x,y" -> [[ex,ey], ...] directed boundary edges */
  const key = (x, y) => x + ',' + y;
  const addEdge = (x1, y1, x2, y2) => {
    const k = key(x1, y1);
    const arr = startMap.get(k);
    if (arr) arr.push([x2, y2]); else startMap.set(k, [[x2, y2]]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!bin[y * w + x]) continue;
      if (!at(x, y - 1)) addEdge(x, y, x + 1, y);           /* top */
      if (!at(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);   /* right */
      if (!at(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);   /* bottom */
      if (!at(x - 1, y)) addEdge(x, y + 1, x, y);           /* left */
    }
  }
  const loops = [];
  for (const [k, arr] of startMap) {
    while (arr.length) {
      const sxy = k.split(',');
      const sx = +sxy[0], sy = +sxy[1];
      let end = arr.pop();
      const pts = [[sx, sy]];
      let guard = 4 * w * h;
      while (guard-- > 0) {
        pts.push(end);
        if (end[0] === sx && end[1] === sy) break; /* closed */
        const nArr = startMap.get(key(end[0], end[1]));
        if (!nArr || !nArr.length) break;
        end = nArr.pop();
      }
      const last = pts[pts.length - 1];
      if (pts.length > 2 && last[0] === sx && last[1] === sy) pts.pop();
      if (pts.length >= 3) loops.push(pts);
    }
  }
  return loops;
}

/* drop points in the middle of straight axis-aligned runs (staircase edges keep corners) */
function collapseCollinear(loop) {
  const n = loop.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = loop[(i + n - 1) % n], b = loop[i], c = loop[(i + 1) % n];
    if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) continue;
    out.push({ x: b[0], y: b[1] });
  }
  if (out.length >= 3) return out;
  return loop.map(p => ({ x: p[0], y: p[1] }));
}

function traceLine(str, ts, leftX, baseY, wDoc) {
  const F = ts.fontSize;
  let s = Math.min(8, Math.max(0.5, 160 / F)); /* render glyphs at ~160px tall */
  const MAXW = 8192;
  if ((wDoc + F) * s > MAXW) s = Math.max(0.1, MAXW / (wDoc + F));
  const padX = Math.ceil(0.35 * F * s) + 2;
  const above = Math.ceil(1.25 * F * s) + 2;
  const below = Math.ceil(0.5 * F * s) + 2;
  const cw = Math.max(4, Math.ceil(wDoc * s) + padX * 2);
  const ch = above + below;

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.font = fontString(ts, F * s);
  if ('letterSpacing' in ctx) ctx.letterSpacing = (((ts.tracking || 0) / 1000) * F * s) + 'px';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(str, padX, above);
  const barH = Math.max(1, Math.round(0.06 * F * s));
  if (ts.underline) ctx.fillRect(padX, above + Math.round(0.1 * F * s), Math.ceil(wDoc * s), barH);
  if (ts.strikethrough) ctx.fillRect(padX, above - Math.round(0.3 * F * s), Math.ceil(wDoc * s), barH);

  const img = ctx.getImageData(0, 0, cw, ch).data;
  const bin = new Uint8Array(cw * ch);
  for (let i = 0, n = cw * ch; i < n; i++) bin[i] = img[i * 4 + 3] > 127 ? 1 : 0;

  const loops = traceBinary(bin, cw, ch);
  const sps = [];
  for (const loop of loops) {
    let pts = collapseCollinear(loop);
    pts = AI.geom.rdp(pts, 0.75);
    if (pts.length >= 2) {
      const a = pts[0], b = pts[pts.length - 1];
      if (a.x === b.x && a.y === b.y) pts.pop();
    }
    if (pts.length < 3) continue;
    /* discard specks */
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX < 1.5 && maxY - minY < 1.5) continue;
    const doc = pts.map(p => ({ x: leftX + (p.x - padX) / s, y: baseY + (p.y - above) / s }));
    sps.push(AI.geom.polylineToSubpath(doc, true));
  }
  return sps;
}

function outlineTextNode(node) {
  const ts = node.textStyle;
  const lines = AI.model.textLines(node);
  const lead = AI.model.leading(ts);
  const xf = (str) => ts.textTransform === 'uppercase' ? str.toUpperCase()
    : (ts.textTransform === 'lowercase' ? str.toLowerCase() : str);
  const paths = [];
  lines.forEach((line, i) => {
    if (!line || !line.trim()) return;
    const baseY = node.y + i * lead;
    let anchorX = node.x;
    if (node.areaBox) {
      if (ts.align === 'center') anchorX = node.x + node.areaBox.w / 2;
      else if (ts.align === 'right') anchorX = node.x + node.areaBox.w;
    }
    const w = Math.max(AI.model.measureText(line, ts), 1);
    const leftX = anchorX - (ts.align === 'center' ? w / 2 : (ts.align === 'right' ? w : 0));
    const sps = traceLine(xf(line), ts, leftX, baseY, w);
    if (!sps.length) return;
    const style = AI.util.clone(node.style) || AI.model.defaultStyle();
    style.fillRule = 'evenodd';
    paths.push(AI.model.create('path', {
      name: line.trim().slice(0, 24),
      subpaths: sps,
      style
    }));
  });
  if (!paths.length) return null;
  if (node.matrix) for (const p of paths) AI.geom.transformSubpaths(p.subpaths, node.matrix);

  let parent = AI.model.getParent(node);
  if (!parent) parent = AI.model.activeLayer();
  const idx = parent.children.findIndex(c => c.id === node.id);
  const group = AI.model.create('group', {
    name: (node.name && node.name !== '<Text>') ? node.name : 'Text Outlines'
  });
  group.children = paths;
  AI.model.add(group, parent, idx < 0 ? undefined : idx);
  AI.model.remove(node);
  return group;
}

AI.commands.register({
  id: 'type.createOutlines',
  title: 'Create Outlines',
  menu: 'Type',
  order: 300,
  accel: 'Ctrl+Shift+O',
  enabled: () => collectTextNodes(AI.selection.get()).length > 0,
  run() {
    const texts = collectTextNodes(AI.selection.get());
    if (!texts.length) return;
    const created = [];
    for (const t of texts) {
      try {
        const g = outlineTextNode(t);
        if (g) created.push(g);
      } catch (err) { console.error('[type] createOutlines failed for node', t.id, err); }
    }
    if (created.length) {
      AI.selection.set(created);
      AI.commit('Create Outlines');
      AI.ui.toast('Create Outlines is approximated (no font outline data in the browser)');
    } else {
      AI.ui.toast('Nothing to outline');
    }
  }
});

AI.commands.register({
  id: 'type.typeOnPath',
  title: 'Type on a Path',
  menu: 'Type',
  order: 310,
  enabled() {
    const s = AI.selection.get();
    return s.some(n => n.kind === 'text') && s.some(n => n.kind === 'path');
  },
  run() {
    const s = AI.selection.get();
    const text = s.find(n => n.kind === 'text');
    const path = s.find(n => n.kind === 'path');
    if (!text || !path) return;
    text.pathText = { d: AI.model.pathD(path), startOffset: 0 };
    text.areaBox = null;
    AI.model.remove(path);
    AI.selection.set(text);
    AI.commit('Type on a Path');
  }
});

})();
