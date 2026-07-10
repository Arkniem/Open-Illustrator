/* Adoby Illistrator — Layers panel: tree view of the document, visibility/lock toggles,
   layer colors, thumbnails, inline rename, selection targets, pointer-drag reordering,
   and layer management actions (new / duplicate / merge / flatten / delete / options). */
(function () {
'use strict';

const el = (...a) => AI.util.el(...a);

/* ============================== constants ============================== */
const LAYER_COLORS = ['#3f8ae0', '#e04f4f', '#3fe06a', '#e0c63f', '#b03fe0', '#e08a3f', '#3fd6e0', '#8a8a8a'];
const THUMB_NODE_LIMIT = 200;   /* above this many nodes, thumbnails become kind glyphs */

const ICONS = {
  disc: '<svg viewBox="0 0 10 10" width="9" height="9"><path d="M3 1.8L7.2 5 3 8.2z" fill="currentColor"/></svg>',
  eye: '<svg viewBox="0 0 16 16" width="13" height="13"><path d="M1.8 8C3.6 5.1 5.7 3.7 8 3.7s4.4 1.4 6.2 4.3c-1.8 2.9-3.9 4.3-6.2 4.3S3.6 10.9 1.8 8z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/></svg>',
  lock: '<svg viewBox="0 0 16 16" width="11" height="11"><rect x="4" y="7.2" width="8" height="5.6" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.7 7V5.4a2.3 2.3 0 0 1 4.6 0V7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  layer: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 2.6l5.4 3L8 8.6l-5.4-3z"/><path d="M3 8.6L8 11.4l5-2.8"/><path d="M3 11.2L8 14l5-2.8"/></svg>',
  group: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 5a1.2 1.2 0 0 1 1.2-1.2h2.6l1.5 1.5h5.5A1.2 1.2 0 0 1 14 6.5v5.2a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.7z"/></svg>',
  path: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M2.6 12.4C5 5.2 11 5.4 13.4 9.6" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="1.2" y="11" width="2.8" height="2.8" fill="currentColor"/><rect x="12" y="8.2" width="2.8" height="2.8" fill="currentColor"/></svg>',
  text: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.5 5V3.5h9V5M8 3.5v9M6.3 12.5h3.4"/></svg>',
  image: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1"/><circle cx="6" cy="6.6" r="1.1"/><path d="M4 11.4l2.9-3.2 2.2 2.4 1.7-1.8 1.9 2.3"/></svg>',
  newLayer: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2.8" y="2.8" width="10.4" height="10.4" rx="1"/><path d="M8 5.4v5.2M5.4 8h5.2"/></svg>',
  trash: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3 4.6h10M6.4 4.6V3.2h3.2v1.4M4.4 4.6l.7 8.8h5.8l.7-8.8"/><path d="M6.8 7v4.4M9.2 7v4.4"/></svg>',
  locate: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="8" cy="8" r="3.1"/><path d="M8 1.6v2.6M8 11.8v2.6M1.6 8h2.6M11.8 8h2.6"/></svg>'
};

const CSS = [
  '.layers-tree{position:relative;max-height:320px;min-height:48px;overflow-y:auto;overflow-x:hidden;border:1px solid var(--c-border);background:var(--c-panel);}',
  '.layers-row{gap:4px;padding:2px 5px 2px 3px;}',
  '.layers-row.active-layer{box-shadow:inset 2px 0 0 var(--c-accent);}',
  '.layers-row.dimmed .layers-name{opacity:.45;font-style:italic;}',
  '.layers-indent{flex:none;height:1px;}',
  '.layers-disc{flex:none;width:11px;height:11px;display:inline-flex;align-items:center;justify-content:center;color:var(--c-text-dim);cursor:pointer;}',
  '.layers-disc svg{transition:transform .08s ease;}',
  '.layers-disc.expanded svg{transform:rotate(90deg);}',
  '.layers-disc.empty{visibility:hidden;}',
  '.layers-eye,.layers-lock{flex:none;width:15px;height:15px;padding:0;display:inline-flex;align-items:center;justify-content:center;color:var(--c-text-dim);border-radius:2px;}',
  '.layers-eye:hover,.layers-lock:hover{background:var(--c-hover);color:var(--c-text);}',
  '.layers-chip{flex:none;width:8px;height:8px;border-radius:1px;border:1px solid rgba(0,0,0,.45);cursor:pointer;}',
  '.layers-thumb{flex:none;width:18px;height:18px;background:#fff;border:1px solid var(--c-border-lt);display:inline-flex;align-items:center;justify-content:center;overflow:hidden;border-radius:1px;}',
  '.layers-thumb svg{display:block;}',
  '.layers-thumb.glyph{background:transparent;border-color:transparent;color:var(--c-text-dim);}',
  '.layers-row.selected .layers-thumb.glyph{color:#fff;}',
  '.layers-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
  '.layers-row.active-layer .layers-name{font-weight:600;}',
  '.layers-rename{flex:1;min-width:0;height:16px;padding:0 3px;}',
  '.layers-target{flex:none;width:9px;height:9px;border:1px solid var(--c-text-dim);cursor:pointer;border-radius:1px;}',
  '.layers-target:hover{outline:1px solid var(--c-accent);}',
  '.layers-dropline{position:absolute;right:2px;height:2px;background:var(--c-accent);pointer-events:none;z-index:6;border-radius:1px;}',
  '.layers-row.layers-drop-into{box-shadow:inset 0 0 0 1.5px var(--c-accent);background:rgba(63,138,224,.18);}',
  '.layers-row.layers-drag-src{opacity:.45;}',
  '.layers-tree.layers-dragging{cursor:grabbing;}',
  '.layers-bar{display:flex;align-items:center;gap:3px;padding-top:6px;}',
  '.layers-count{flex:1;color:var(--c-text-dim);}',
  '.layers-bar .ai-icon-btn:disabled{opacity:.35;pointer-events:none;}',
  '.layers-palette{position:fixed;z-index:220;background:var(--c-panel2);border:1px solid var(--c-border-lt);box-shadow:0 6px 18px rgba(0,0,0,.45);padding:6px;border-radius:3px;width:88px;}'
].join('\n');

/* ============================== module state ============================== */
const expand = new Map();       /* node id -> bool (default: layers expanded, groups collapsed) */
const layerSel = new Set();     /* layer ids selected via panel rows (for merge/delete) */
let treeEl = null, countEl = null, btnLocate = null;
let paletteEl = null;
let renameActive = false;
let drag = null;                /* {id,startX,startY,active,drop} */
let dropUI = { lineEl: null, intoRow: null, key: null };
let nodeTotal = 0;
let ancSel = new Set();         /* ids of ancestors of selected nodes */

function isExpanded(n) {
  const v = expand.get(n.id);
  return v === undefined ? n.kind === 'layer' : v;
}
function rowById(id) {
  return treeEl ? treeEl.querySelector('.layers-row[data-id="' + id + '"]') : null;
}
function isAncestorOf(a, b) {
  let p = AI.model.getParent(b);
  while (p) { if (p.id === a.id) return true; p = AI.model.getParent(p); }
  return false;
}
function countNodes() {
  let c = 0;
  AI.model.walk(() => { c++; });
  return c;
}
function selectedAncestors() {
  const set = new Set();
  for (const id of AI.selection.ids()) {
    let p = AI.model.getParent(id);
    while (p) { set.add(p.id); p = AI.model.getParent(p); }
  }
  return set;
}
function selectedLayers() {
  if (!AI.doc) return [];
  return AI.doc.layers.filter(l => layerSel.has(l.id));
}
function pruneState() {
  for (const id of [...layerSel]) {
    const n = AI.model.byId(id);
    if (!n || n.kind !== 'layer') layerSel.delete(id);
  }
  if (expand.size > 600) {
    for (const id of [...expand.keys()]) if (!AI.model.byId(id)) expand.delete(id);
  }
}
function closePalette() {
  if (paletteEl) { paletteEl.remove(); paletteEl = null; }
}

/* ============================== thumbnails ============================== */
function buildThumb(node) {
  try {
    const b = AI.model.bounds(node, { stroke: true });
    if (!b || !isFinite(b.x + b.y + b.w + b.h)) return null;
    const w = Math.max(b.w, 0.01), h = Math.max(b.h, 0.01);
    const pad = Math.max(w, h) * 0.08;
    const svg = AI.util.svgEl('svg', {
      viewBox: (b.x - pad) + ' ' + (b.y - pad) + ' ' + (w + pad * 2) + ' ' + (h + pad * 2),
      width: 16, height: 16, preserveAspectRatio: 'xMidYMid meet'
    });
    const defs = AI.util.svgEl('defs', {});
    svg.append(defs);
    const clone = structuredClone(node);
    clone.visible = true;   /* buildNode skips invisible nodes */
    const built = AI.canvas.buildNode(clone, { forExport: true, defs });
    if (!built) return null;
    svg.append(built);
    return svg;
  } catch (err) { return null; }
}
function makeThumbCell(node) {
  if (AI.model.isDrawable(node) && nodeTotal <= THUMB_NODE_LIMIT) {
    const svg = buildThumb(node);
    if (svg) {
      const cell = el('span', { class: 'layers-thumb' });
      cell.append(svg);
      return cell;
    }
  }
  return el('span', { class: 'layers-thumb glyph', html: ICONS[node.kind] || ICONS.path });
}

/* ============================== rename ============================== */
function startRename(node, nameSpan) {
  if (renameActive) return;
  renameActive = true;
  const input = el('input', { class: 'ai-input layers-rename', type: 'text', value: node.name || '' });
  nameSpan.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commitIt) => {
    if (done) return;
    done = true;
    renameActive = false;
    const v = input.value.trim();
    const live = AI.model.byId(node.id);
    if (commitIt && live && v && v !== live.name) {
      live.name = v;
      AI.model.touch();
      AI.commit('Rename');
    } else {
      rebuild();
    }
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
}

/* ============================== layer color palette ============================== */
function openPalette(chipEl, layerId) {
  closePalette();
  const r = chipEl.getBoundingClientRect();
  paletteEl = el('div', { class: 'layers-palette' });
  const grid = el('div', { class: 'swatch-grid' });
  for (const c of LAYER_COLORS) {
    const s = el('span', { class: 'swatch', title: c, style: { background: c } });
    s.addEventListener('click', (e) => {
      e.stopPropagation();
      const l = AI.model.byId(layerId);
      if (l) {
        l.color = c;
        AI.model.touch();
        AI.commit('Layer Color');
      }
      closePalette();
    });
    grid.append(s);
  }
  paletteEl.append(grid);
  paletteEl.style.left = Math.max(4, Math.min(r.left, innerWidth - 100)) + 'px';
  paletteEl.style.top = (r.bottom + 4) + 'px';
  document.body.append(paletteEl);
  setTimeout(() => document.addEventListener('click', closePalette, { once: true }), 0);
}

/* ============================== selection from rows ============================== */
function rowSelect(e, node) {
  const live = AI.model.byId(node.id);
  if (!live) return;
  if (live.kind === 'layer') {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      layerSel.has(live.id) ? layerSel.delete(live.id) : layerSel.add(live.id);
    } else {
      layerSel.clear();
      layerSel.add(live.id);
    }
    if (!live.locked) AI.doc.activeLayerId = live.id;
    rebuild();
    return;
  }
  layerSel.clear();
  if (live.locked) {
    AI.ui.hint('Item is locked — unlock it to select');
    rebuild();
    return;
  }
  if (e.ctrlKey || e.metaKey) AI.selection.toggle(live);
  else if (e.shiftKey) AI.selection.add(live);
  else AI.selection.set(live);
  /* make the containing layer active, like Illustrator */
  let p = AI.model.getParent(live);
  while (p && p.kind !== 'layer') p = AI.model.getParent(p);
  if (p && !p.locked) AI.doc.activeLayerId = p.id;
}

/* ============================== drag & drop reorder ============================== */
function startRowDrag(e, node) {
  drag = { id: node.id, startX: e.clientX, startY: e.clientY, active: false, drop: null };
  document.addEventListener('pointermove', onDragMove);
  document.addEventListener('pointerup', onDragUp);
  document.addEventListener('pointercancel', onDragUp);
}
function onDragMove(e) {
  if (!drag) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
    drag.active = true;
    if (treeEl) treeEl.classList.add('layers-dragging');
    const src = rowById(drag.id);
    if (src) src.classList.add('layers-drag-src');
  }
  autoScroll(e);
  showDrop(dropAt(e.clientX, e.clientY));
}
function onDragUp() {
  document.removeEventListener('pointermove', onDragMove);
  document.removeEventListener('pointerup', onDragUp);
  document.removeEventListener('pointercancel', onDragUp);
  const d = drag;
  drag = null;
  clearDropMarks();
  if (treeEl) {
    treeEl.classList.remove('layers-dragging');
    const src = d ? rowById(d.id) : null;
    if (src) src.classList.remove('layers-drag-src');
  }
  if (d && d.active && d.drop) performDrop(d.id, d.drop);
}
function autoScroll(e) {
  if (!treeEl) return;
  const r = treeEl.getBoundingClientRect();
  if (e.clientY < r.top + 14) treeEl.scrollTop -= 10;
  else if (e.clientY > r.bottom - 14) treeEl.scrollTop += 10;
}
/* Locate the row under the pointer and classify the drop position (visual terms:
   'before' = above the row, 'after' = below it, 'into' = inside a container). */
function dropAt(x, y) {
  if (!treeEl || !drag) return null;
  const tr = treeEl.getBoundingClientRect();
  if (x < tr.left - 30 || x > tr.right + 30 || y < tr.top - 30 || y > tr.bottom + 30) return null;
  const rows = [...treeEl.querySelectorAll('.layers-row')];
  if (!rows.length) return null;
  let best = null;
  for (const r of rows) {
    const rect = r.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (y < rect.top) { best = { row: r, t: 0 }; break; }
    if (y <= rect.bottom) { best = { row: r, t: (y - rect.top) / rect.height }; break; }
    best = { row: r, t: 1 };
  }
  if (!best) return null;
  const target = AI.model.byId(best.row.dataset.id);
  if (!target) return null;
  let where;
  if (target.children) where = best.t < 0.3 ? 'before' : (best.t > 0.7 ? 'after' : 'into');
  else where = best.t < 0.5 ? 'before' : 'after';
  return normalizeDrop(drag.id, target, where);
}
/* Enforce structure rules: layers stay top-level siblings; groups/drawables never
   become top-level siblings of layers. Returns {targetId, where} or null. */
function normalizeDrop(dragId, target, where) {
  const dragNode = AI.model.byId(dragId);
  if (!dragNode || !target || dragNode.id === target.id) return null;
  if (isAncestorOf(dragNode, target)) return null;

  if (dragNode.kind === 'layer') {
    /* layer reorder: resolve any nested target to its top-level layer */
    let t = target;
    let p = AI.model.getParent(t);
    if (p) {
      while (p) { t = p; p = AI.model.getParent(t); }
      if (t.id === dragNode.id) return null;
      return { targetId: t.id, where: 'after' };
    }
    if (t.kind !== 'layer') return null;
    if (where === 'into') where = 'before';
    return { targetId: t.id, where };
  }

  /* group / drawable */
  if (target.kind === 'layer') {
    /* below or onto a layer header = drop into that layer (top position) */
    if (where === 'into' || where === 'after') return { targetId: target.id, where: 'into' };
    return null; /* above a layer header would be top-level — invalid */
  }
  if (target.kind === 'group') {
    if (where === 'into') return { targetId: target.id, where: 'into' };
    if (where === 'after' && isExpanded(target) && target.children.length) {
      /* visually just under an expanded group header = its top child */
      return { targetId: target.id, where: 'into' };
    }
    return { targetId: target.id, where };
  }
  if (where === 'into') where = 'after';
  return { targetId: target.id, where };
}
function showDrop(drop) {
  const key = drop ? drop.targetId + ':' + drop.where : null;
  if (drag) drag.drop = drop;
  if (key === dropUI.key) return;
  clearDropMarks();
  dropUI.key = key;
  if (!drop || !treeEl) return;
  const row = rowById(drop.targetId);
  if (!row) return;
  if (drop.where === 'into') {
    row.classList.add('layers-drop-into');
    dropUI.intoRow = row;
    return;
  }
  const line = el('div', { class: 'layers-dropline' });
  const indent = row.querySelector('.layers-indent');
  line.style.left = ((indent ? indent.offsetWidth : 0) + 4) + 'px';
  line.style.top = ((drop.where === 'before' ? row.offsetTop : row.offsetTop + row.offsetHeight) - 1) + 'px';
  treeEl.append(line);
  dropUI.lineEl = line;
}
function clearDropMarks() {
  if (dropUI.lineEl) dropUI.lineEl.remove();
  if (dropUI.intoRow) dropUI.intoRow.classList.remove('layers-drop-into');
  dropUI = { lineEl: null, intoRow: null, key: null };
}
/* Convert the visual drop to a model reorder. Panel list is reversed vs model
   order, so "above row R" = model index indexOf(R)+1, "below" = indexOf(R). */
function performDrop(dragId, drop) {
  const node = AI.model.byId(dragId);
  const target = AI.model.byId(drop.targetId);
  if (!node || !target) return;
  let parent, idx;
  if (drop.where === 'into') {
    if (!target.children) return;
    parent = target;
    idx = target.children.length;   /* end of model list = top of container visually */
  } else {
    parent = AI.model.getParent(target);   /* null for top-level layers */
    const list = parent ? parent.children : AI.doc.layers;
    const ti = list.findIndex(c => c.id === target.id);
    if (ti < 0) return;
    idx = drop.where === 'before' ? ti + 1 : ti;
  }
  /* structural re-validation */
  if (node.kind === 'layer' && parent !== null) return;
  if (node.kind !== 'layer' && parent === null) return;
  if (parent && isAncestorOf(node, parent)) return;
  if (parent && parent.id === node.id) return;

  const oldParent = AI.model.getParent(node);
  const oldList = oldParent ? oldParent.children : AI.doc.layers;
  const newList = parent ? parent.children : AI.doc.layers;
  const oldIdx = oldList.findIndex(c => c.id === node.id);
  if (oldIdx < 0) return;
  if (oldList === newList) {
    if (oldIdx < idx) idx--;
    if (idx === oldIdx) return;   /* no-op */
  }
  AI.model.reorder(node, parent, idx);
  if (parent) expand.set(parent.id, true);
  if (node.kind === 'layer') AI.doc.activeLayerId = node.id;
  AI.commit('Reorder');
}

/* ============================== actions ============================== */
function newLayer() {
  if (!AI.doc) return;
  const layer = AI.model.create('layer');
  const act = AI.model.byId(AI.doc.activeLayerId);
  let idx = act ? AI.doc.layers.findIndex(l => l.id === act.id) : -1;
  if (idx < 0) idx = AI.doc.layers.length - 1;
  AI.doc.layers.splice(idx + 1, 0, layer);   /* above the active layer */
  AI.doc.activeLayerId = layer.id;
  layerSel.clear();
  layerSel.add(layer.id);
  AI.model.touch();
  AI.commit('New Layer');
}
function duplicateLayer() {
  if (!AI.doc) return;
  const targets = selectedLayers();
  const list = targets.length ? targets : [AI.model.activeLayer()].filter(Boolean);
  if (!list.length) return;
  const clones = AI.model.duplicate(list);
  if (clones.length) {
    AI.doc.activeLayerId = clones[clones.length - 1].id;
    layerSel.clear();
    clones.forEach(c => layerSel.add(c.id));
    AI.commit('Duplicate Layer');
  }
}
function deleteAction() {
  if (!AI.doc) return;
  const selNodes = AI.selection.get().filter(n => n.kind !== 'layer');
  if (selNodes.length) {
    AI.model.remove(selNodes);
    AI.selection.clear();
    AI.commit('Delete');
    return;
  }
  /* layers: panel-selected layers, layers in AI.selection, or the active layer */
  const ids = new Set(layerSel);
  AI.selection.get().forEach(n => { if (n.kind === 'layer') ids.add(n.id); });
  let layers = AI.doc.layers.filter(l => ids.has(l.id));
  if (!layers.length) layers = [AI.model.activeLayer()].filter(Boolean);
  if (!layers.length) return;
  if (AI.doc.layers.length - layers.length < 1) {
    AI.ui.toast('Cannot delete the last layer');
    return;
  }
  const doDelete = () => {
    AI.model.remove(layers);
    layers.forEach(l => layerSel.delete(l.id));
    if (!AI.model.byId(AI.doc.activeLayerId)) {
      AI.doc.activeLayerId = AI.doc.layers[AI.doc.layers.length - 1].id;
    }
    AI.selection.clear();
    AI.commit(layers.length > 1 ? 'Delete Layers' : 'Delete Layer');
  };
  if (layers.some(l => l.children.length)) {
    const label = layers.length > 1 ? 'The selected layers contain artwork.' : '"' + (layers[0].name || 'Layer') + '" contains artwork.';
    AI.ui.dialog({
      title: 'Delete Layer',
      body: el('div', {}, label + ' Delete anyway?'),
      buttons: [
        { label: 'Cancel' },
        { label: 'Delete', primary: true, onClick: doDelete }
      ]
    });
  } else {
    doDelete();
  }
}
function mergeSelected() {
  if (!AI.doc) return;
  const layers = selectedLayers();   /* in model (bottom -> top) order */
  if (layers.length < 2) {
    AI.ui.toast('Select two or more layers to merge (Ctrl-click layer rows)');
    return;
  }
  const target = layers[layers.length - 1];   /* topmost selected */
  const combined = [];
  for (const l of layers) { combined.push(...l.children); l.children = []; }
  target.children = combined;   /* preserves global paint order */
  AI.doc.layers = AI.doc.layers.filter(l => l === target || !layerSel.has(l.id));
  AI.doc.activeLayerId = target.id;
  layerSel.clear();
  layerSel.add(target.id);
  AI.model.touch();
  AI.commit('Merge Layers');
}
function flattenArtwork() {
  if (!AI.doc || AI.doc.layers.length < 2) return;
  let target = AI.model.byId(AI.doc.activeLayerId);
  if (!target || target.kind !== 'layer') target = AI.doc.layers[AI.doc.layers.length - 1];
  const combined = [];
  for (const l of AI.doc.layers) combined.push(...l.children);
  target.children = combined;
  AI.doc.layers = [target];
  AI.doc.activeLayerId = target.id;
  layerSel.clear();
  layerSel.add(target.id);
  AI.model.touch();
  AI.commit('Flatten Artwork');
}
function layerOptions(node) {
  if (!AI.doc) return;
  const l = node && node.kind === 'layer' ? node : AI.model.byId(AI.doc.activeLayerId);
  if (!l || l.kind !== 'layer') return;
  AI.ui.prompt('Layer Options', [
    { key: 'name', label: 'Name', type: 'text', value: l.name || '' },
    { key: 'color', label: 'Color', type: 'color', value: l.color || '#3f8ae0' },
    { key: 'visible', label: 'Show', type: 'checkbox', value: l.visible !== false },
    { key: 'locked', label: 'Lock', type: 'checkbox', value: !!l.locked }
  ]).then((vals) => {
    if (!vals) return;
    const live = AI.model.byId(l.id);
    if (!live) return;
    if (vals.name && vals.name.trim()) live.name = vals.name.trim();
    live.color = vals.color || live.color;
    live.visible = !!vals.visible;
    live.locked = !!vals.locked;
    AI.model.touch();
    AI.commit('Layer Options');
  });
}
function locateObject() {
  const n = AI.selection.get()[0];
  if (!n) { AI.ui.hint('Nothing selected'); return; }
  let p = AI.model.getParent(n);
  while (p) { expand.set(p.id, true); p = AI.model.getParent(p); }
  rebuild();
  const row = rowById(n.id);
  if (row) row.scrollIntoView({ block: 'center' });
}

/* ============================== rows ============================== */
function stopEvts(elm) {
  elm.addEventListener('pointerdown', (e) => e.stopPropagation());
  elm.addEventListener('click', (e) => e.stopPropagation());
  elm.addEventListener('dblclick', (e) => e.stopPropagation());
}
function makeRow(node, depth, inh) {
  const isLayer = node.kind === 'layer';
  const isContainer = !!node.children;
  const selected = AI.selection.has(node.id) || (isLayer && layerSel.has(node.id));
  const row = el('div', {
    class: 'row-item layers-row'
      + (selected ? ' selected' : '')
      + (AI.doc && node.id === AI.doc.activeLayerId ? ' active-layer' : '')
      + ((inh.hidden || !node.visible) ? ' dimmed' : ''),
    'data-id': node.id
  });
  row.append(el('span', { class: 'layers-indent', style: { width: (depth * 12) + 'px' } }));

  /* disclosure */
  const hasKids = isContainer && node.children.length > 0;
  const disc = el('span', {
    class: 'layers-disc' + (hasKids ? (isExpanded(node) ? ' expanded' : '') : ' empty'),
    html: ICONS.disc
  });
  if (hasKids) {
    stopEvts(disc);
    disc.addEventListener('click', () => {
      expand.set(node.id, !isExpanded(node));
      rebuild();
    });
  }
  row.append(disc);

  /* visibility eye */
  const eye = el('button', {
    class: 'layers-eye',
    title: node.visible ? 'Toggle Visibility (visible)' : 'Toggle Visibility (hidden)',
    html: node.visible ? ICONS.eye : ''
  });
  stopEvts(eye);
  eye.addEventListener('click', () => {
    const live = AI.model.byId(node.id);
    if (!live) return;
    live.visible = !live.visible;
    AI.model.touch();
    AI.commitDebounced('Toggle Visibility');
  });
  row.append(eye);

  /* lock */
  const lock = el('button', {
    class: 'layers-lock',
    title: node.locked ? 'Unlock' : 'Lock',
    html: node.locked ? ICONS.lock : ''
  });
  stopEvts(lock);
  lock.addEventListener('click', () => {
    const live = AI.model.byId(node.id);
    if (!live) return;
    live.locked = !live.locked;
    if (live.locked && AI.selection.has(live.id)) AI.selection.remove(live);
    AI.model.touch();
    AI.commitDebounced('Toggle Lock');
  });
  row.append(lock);

  /* layer color chip */
  if (isLayer) {
    const chip = el('span', {
      class: 'layers-chip',
      title: 'Layer color — double-click to change',
      style: { background: node.color || '#3f8ae0' }
    });
    chip.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      openPalette(chip, node.id);
    });
    row.append(chip);
  }

  /* thumbnail / glyph */
  row.append(makeThumbCell(node));

  /* name */
  const name = el('span', { class: 'layers-name', title: node.name || '' }, node.name || ('<' + node.kind + '>'));
  name.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    startRename(node, name);
  });
  row.append(name);

  /* selection target indicator */
  const color = isLayer ? (node.color || '#3f8ae0') : inh.color;
  const target = el('span', { class: 'layers-target', title: 'Click to select (Shift adds)' });
  target.style.borderColor = color;
  if (AI.selection.has(node.id)) {
    target.style.background = color;
  } else if (isContainer && ancSel.has(node.id)) {
    target.style.background = color;
    target.style.boxShadow = 'inset 0 0 0 2px var(--c-panel)';
  }
  stopEvts(target);
  target.addEventListener('click', (e) => {
    const live = AI.model.byId(node.id);
    if (!live) return;
    if (live.kind === 'layer') { layerSel.clear(); layerSel.add(live.id); }
    if (e.shiftKey) AI.selection.add(live);
    else AI.selection.set(live);
  });
  row.append(target);

  /* row interactions: select + potential drag */
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    rowSelect(e, node);
    startRowDrag(e, node);
  });
  row.addEventListener('dblclick', () => {
    if (isLayer) layerOptions(AI.model.byId(node.id));
    else startRename(node, name);
  });
  return row;
}

function addRows(frag, node, depth, inh) {
  frag.append(makeRow(node, depth, inh));
  if (node.children && node.children.length && isExpanded(node)) {
    const childInh = {
      color: node.kind === 'layer' ? (node.color || '#3f8ae0') : inh.color,
      hidden: inh.hidden || !node.visible
    };
    for (let i = node.children.length - 1; i >= 0; i--) {
      addRows(frag, node.children[i], depth + 1, childInh);
    }
  }
}

/* ============================== rebuild ============================== */
function rebuild() {
  if (!treeEl) return;
  if (!AI.doc) { treeEl.textContent = ''; updateBar(); return; }
  pruneState();
  nodeTotal = countNodes();
  ancSel = selectedAncestors();
  const scroll = treeEl.scrollTop;
  treeEl.textContent = '';
  const frag = document.createDocumentFragment();
  for (let i = AI.doc.layers.length - 1; i >= 0; i--) {
    addRows(frag, AI.doc.layers[i], 0, { color: '#3f8ae0', hidden: false });
  }
  treeEl.append(frag);
  treeEl.scrollTop = scroll;
  updateBar();
}
function updateBar() {
  if (!countEl) return;
  const n = AI.doc ? AI.doc.layers.length : 0;
  countEl.textContent = n + (n === 1 ? ' Layer' : ' Layers');
  if (btnLocate) btnLocate.disabled = AI.selection.isEmpty();
}

/* ============================== panel ============================== */
function iconBtn(icon, title, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: icon });
  b.addEventListener('click', onClick);
  return b;
}
function build(body) {
  if (!document.getElementById('layers-panel-css')) {
    document.head.append(el('style', { id: 'layers-panel-css' }, CSS));
  }
  treeEl = el('div', { class: 'row-list layers-tree' });
  treeEl.addEventListener('pointerdown', (e) => {
    if (e.target === treeEl) {   /* empty area = deselect */
      layerSel.clear();
      AI.selection.clear();
      rebuild();
    }
  });
  countEl = el('span', { class: 'layers-count' }, '');
  btnLocate = iconBtn(ICONS.locate, 'Locate Object (reveal selection)', locateObject);
  const btnNew = iconBtn(ICONS.newLayer, 'New Layer (Ctrl+L)', newLayer);
  const btnDel = iconBtn(ICONS.trash, 'Delete selection or layer', deleteAction);
  const bar = el('div', { class: 'layers-bar' }, countEl, btnLocate, btnNew, btnDel);
  body.append(treeEl, bar);
  rebuild();
}
function refresh() {
  if (renameActive || (drag && drag.active)) return;
  rebuild();
}
function menuItems() {
  const doc = AI.doc;
  const act = doc ? AI.model.byId(doc.activeLayerId) : null;
  return [
    { label: 'New Layer', click: newLayer, disabled: !doc },
    { label: 'Duplicate Layer', click: duplicateLayer, disabled: !doc },
    { label: 'Delete Layer', click: deleteAction, disabled: !doc },
    null,
    { label: 'Merge Selected', click: mergeSelected, disabled: !doc || selectedLayers().length < 2 },
    { label: 'Flatten Artwork', click: flattenArtwork, disabled: !doc || doc.layers.length < 2 },
    null,
    { label: 'Options for "' + (act && act.name ? act.name : 'Layer') + '"…', click: () => layerOptions(null), disabled: !doc },
    null,
    { label: 'Locate Object', click: locateObject, disabled: !doc || AI.selection.isEmpty() }
  ];
}

AI.panels.register({ id: 'layers', title: 'Layers', order: 100, open: true, build, refresh, menuItems });

AI.commands.register({
  id: 'layers.new', title: 'New Layer', menu: null, accel: 'Ctrl+L',
  enabled: () => !!AI.doc,
  run: newLayer
});

AI.on('app:ready', rebuild);

})();
