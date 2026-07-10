/* Adoby Illistrator — wave 2: Symbols.
   Symbols panel (thumbnail grid, create/place/break/delete/rename), Edit-Master via
   isolation (dblclick an instance), and Object > Symbols commands.
   Core provides: doc.symbols, node kind 'instance', AI.model.symbols helpers and
   instance rendering/bounds/hit/transform. This module is pure UI + workflows on top. */
(function () {
'use strict';

const el = (...a) => AI.util.el(...a);

/* ============================== icons (original, 16×16) ============================== */
const ICONS = {
  symbol: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 2.2 13.8 8 8 13.8 2.2 8Z"/><path d="M8 5.6 10.4 8 8 10.4 5.6 8Z"/></svg>',
  add: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 2.2 13.8 8 8 13.8 2.2 8Z"/><path d="M8 5.7v4.6M5.7 8h4.6"/></svg>',
  place: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 5.4 13.6 11.2 8 14.4 2.4 11.2Z"/><path d="M8 1.4v6.4M5.8 5.6 8 7.8l2.2-2.2"/></svg>',
  unlink: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="1.7" y="8.9" width="6.6" height="4.2" rx="2.1" transform="rotate(-45 5 11)"/><rect x="7.7" y="2.9" width="6.6" height="4.2" rx="2.1" transform="rotate(-45 11 5)"/><path d="M9.4 4.4 8.2 3.2M11.6 6.6l-1.2-1.2" transform="rotate(90 10 5)"/></svg>',
  trash: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.2 4.8h9.6M6.5 4.8V3.4h3v1.4M4.6 4.8l.7 8.6h5.4l.7-8.6"/><path d="M7 7.2v4M9 7.2v4"/></svg>'
};

/* ============================== panel CSS ============================== */
const CSS = [
  '.sym-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(42px,1fr));gap:4px;max-height:230px;min-height:52px;overflow-y:auto;overflow-x:hidden;padding:3px;border:1px solid var(--c-border);background:var(--c-panel);}',
  '.sym-tile{position:relative;display:flex;align-items:center;justify-content:center;height:42px;background:#fff;border:1px solid var(--c-border-lt);border-radius:2px;cursor:pointer;overflow:hidden;}',
  '.sym-tile.selected{outline:2px solid var(--c-accent);outline-offset:-2px;}',
  '.sym-tile svg{display:block;pointer-events:none;}',
  '.sym-tile-glyph{color:var(--c-text-dim);display:inline-flex;}',
  '.sym-name{position:absolute;left:0;right:0;bottom:0;font-size:9px;line-height:11px;padding:0 2px;background:rgba(0,0,0,.65);color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;transition:opacity .12s;pointer-events:none;}',
  '.sym-tile:hover .sym-name{opacity:1;}',
  '.sym-empty{grid-column:1/-1;color:var(--c-text-dim);padding:10px 6px;text-align:center;}',
  '.sym-bar{display:flex;align-items:center;gap:3px;padding-top:6px;}',
  '.sym-count{flex:1;color:var(--c-text-dim);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}',
  '.sym-bar .ai-icon-btn:disabled{opacity:.35;pointer-events:none;}',
  '.sym-editbar{display:inline-flex;align-items:center;gap:6px;margin-left:10px;}',
  '.sym-editbar-label{color:var(--c-text-dim);white-space:nowrap;}'
].join('\n');

function injectCSS() {
  if (document.getElementById('symbols-panel-css')) return;
  document.head.append(el('style', { id: 'symbols-panel-css' }, CSS));
}

/* ============================== module state ============================== */
let gridEl = null, countEl = null, btnNew = null, btnPlace = null, btnBreak = null, btnDel = null;
let selectedTile = null;              /* symbol id highlighted in the panel */

/* edit-master session (ids only — never node refs across commits) */
let session = null;                   /* {groupId, instanceId, symbolId, matrix:[6]|null} */
let finishing = false;                /* re-entry guard for finalize/cancel */
let editBar = null;                   /* controlbar element while editing */

/* thumbnail cache: symbol id -> <svg> element (or null when unbuildable) */
let thumbCache = new Map();
let thumbsDirty = true;
let thumbTimer = null;
let lastThumbTime = 0;

/* ============================== small helpers ============================== */
function reIdDeep(n) {
  n.id = AI.model.uid();
  if (n.children) n.children.forEach(reIdDeep);
  return n;
}
function selInstances() {
  return AI.selection.get().filter(n => n && n.kind === 'instance');
}
function hasArtSelection() {
  return AI.selection.get().some(n => n && n.kind !== 'layer');
}
/* keep only nodes whose ancestors are not also in the set */
function topLevelOnly(nodes) {
  const set = new Set(nodes.map(n => n.id));
  return nodes.filter(n => {
    let p = AI.model.getParent(n);
    while (p) { if (set.has(p.id)) return false; p = AI.model.getParent(p); }
    return true;
  });
}
/* order nodes bottom -> top in document draw order */
function inDrawOrder(nodes) {
  const ids = new Set(nodes.map(n => n.id));
  const out = [];
  AI.model.walk(n => { if (ids.has(n.id)) out.push(n); });
  return out;
}
function symBounds(sym) {
  const nodes = (sym && sym.nodes) || [];
  if (!nodes.length) return null;
  return AI.model.bounds({ kind: 'group', children: nodes, visible: true }, { stroke: true });
}
/* does any node in `nodes` (following nested symbol definitions) reference symbol targetId? */
function refsSymbol(nodes, targetId, seen) {
  for (const n of nodes || []) {
    if (n.kind === 'instance') {
      if (n.symbolId === targetId) return true;
      if (n.symbolId && !seen.has(n.symbolId)) {
        seen.add(n.symbolId);
        const s = AI.model.symbols.get(n.symbolId);
        if (s && refsSymbol(s.nodes, targetId, seen)) return true;
      }
    }
    if (n.children && refsSymbol(n.children, targetId, seen)) return true;
  }
  return false;
}
/* remove instances that would make symbol symId contain itself; returns removed count */
function stripSelfRefs(list, symId) {
  let removed = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const n = list[i];
    if (n.kind === 'instance' && refsSymbol([n], symId, new Set())) { list.splice(i, 1); removed++; continue; }
    if (n.children) removed += stripSelfRefs(n.children, symId);
  }
  return removed;
}

/* ============================== thumbnails ============================== */
function buildThumbFor(sym) {
  try {
    const nodes = (sym && sym.nodes) || [];
    if (!nodes.length) return null;
    const wrap = {
      id: 'symthumb-' + sym.id, kind: 'group', name: '', visible: true, locked: false,
      children: nodes, clip: false, opacity: 1, blendMode: 'normal'
    };
    const b = AI.model.bounds(wrap, { stroke: true });
    if (!b || !isFinite(b.x + b.y + b.w + b.h)) return null;
    const w = Math.max(b.w, 0.01), h = Math.max(b.h, 0.01);
    const pad = Math.max(w, h) * 0.08;
    const svg = AI.util.svgEl('svg', {
      viewBox: (b.x - pad) + ' ' + (b.y - pad) + ' ' + (w + pad * 2) + ' ' + (h + pad * 2),
      width: 28, height: 28, preserveAspectRatio: 'xMidYMid meet'
    });
    const defs = AI.util.svgEl('defs', {});
    svg.append(defs);
    const built = AI.canvas.buildNode(wrap, { forExport: true, defs });
    if (!built) return null;
    svg.append(built);
    return svg;
  } catch (err) { return null; }
}
function invalidateThumbs() { thumbsDirty = true; }
function thumbsPending() {
  if (thumbsDirty) return true;
  for (const s of AI.model.symbols.all()) if (!thumbCache.has(s.id)) return true;
  return false;
}
/* regenerate at most every 300 ms; stale thumbs stay visible until replaced */
function ensureThumbs() {
  if (!AI.doc || thumbTimer || !thumbsPending()) return;
  const wait = Math.max(0, lastThumbTime + 300 - Date.now());
  thumbTimer = setTimeout(() => {
    thumbTimer = null;
    if (!AI.doc) return;
    lastThumbTime = Date.now();
    const fresh = new Map();
    for (const s of AI.model.symbols.all()) {
      if (!thumbsDirty && thumbCache.has(s.id)) fresh.set(s.id, thumbCache.get(s.id));
      else fresh.set(s.id, buildThumbFor(s));
    }
    thumbCache = fresh;
    thumbsDirty = false;
    renderGrid();
  }, wait);
}

/* ============================== panel ============================== */
function iconBtn(title, icon, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: icon });
  b.addEventListener('click', onClick);
  return b;
}

function updateBar(symCount) {
  if (countEl) countEl.textContent = symCount ? (symCount + (symCount === 1 ? ' symbol' : ' symbols')) : '';
  if (btnNew) btnNew.disabled = !hasArtSelection();
  if (btnPlace) btnPlace.disabled = !selectedTile;
  if (btnBreak) btnBreak.disabled = !selInstances().length;
  if (btnDel) btnDel.disabled = !selectedTile;
}
/* select a tile WITHOUT rebuilding the grid — rebuilding between the two clicks of a
   double-click would replace the element and swallow the dblclick (rename) */
function markSelectedTile() {
  if (!gridEl) return;
  for (const t of gridEl.children) {
    t.classList.toggle('selected', t.dataset && t.dataset.symId === selectedTile);
  }
}

function renderGrid() {
  if (!gridEl || !AI.doc) return;
  const syms = AI.model.symbols.all();
  if (selectedTile && !AI.model.symbols.get(selectedTile)) selectedTile = null;

  gridEl.textContent = '';
  if (!syms.length) {
    gridEl.append(el('div', { class: 'sym-empty' }, 'No symbols. Select artwork and click New Symbol (F8).'));
  }
  for (const sym of syms) {
    const tile = el('div', {
      class: 'sym-tile' + (sym.id === selectedTile ? ' selected' : ''),
      title: sym.name || 'Symbol',
      'data-sym-id': sym.id
    });
    const th = thumbCache.get(sym.id);
    if (th) tile.append(th);
    else tile.append(el('span', { class: 'sym-tile-glyph', html: ICONS.symbol }));
    tile.append(el('div', { class: 'sym-name' }, sym.name || ''));
    tile.addEventListener('click', () => { selectedTile = sym.id; markSelectedTile(); updateBar(AI.model.symbols.all().length); });
    tile.addEventListener('dblclick', () => renameSymbol(sym.id));
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectedTile = sym.id;
      markSelectedTile();
      updateBar(AI.model.symbols.all().length);
      tileMenu(sym.id, e.clientX, e.clientY);
    });
    gridEl.append(tile);
  }
  updateBar(syms.length);
  ensureThumbs();
}

function tileMenu(symId, x, y) {
  AI.ui.contextMenu([
    { label: 'Place Instance', click: () => placeInstance(symId) },
    {
      label: 'Select All Instances', click: () => {
        const list = AI.model.symbols.instancesOf(symId);
        if (list.length) AI.selection.set(list);
        else AI.ui.toast('No instances of this symbol');
      }
    },
    null,
    { label: 'Rename…', click: () => renameSymbol(symId) },
    { label: 'Delete…', click: () => deleteSymbol(symId) }
  ], x, y);
}

AI.panels.register({
  id: 'symbols', title: 'Symbols', order: 340, open: false,
  build(body) {
    injectCSS();
    gridEl = el('div', { class: 'sym-grid' });
    countEl = el('span', { class: 'sym-count' }, '');
    btnNew = iconBtn('New Symbol from selection (F8)', ICONS.add, () => newSymbolFromSelection());
    btnPlace = iconBtn('Place Instance of selected symbol', ICONS.place, () => { if (selectedTile) placeInstance(selectedTile); });
    btnBreak = iconBtn('Break Link on selected instances', ICONS.unlink, () => breakLinkSelected());
    btnDel = iconBtn('Delete Symbol…', ICONS.trash, () => { if (selectedTile) deleteSymbol(selectedTile); });
    body.append(gridEl, el('div', { class: 'sym-bar' }, countEl, btnNew, btnPlace, btnBreak, btnDel));
    renderGrid();
  },
  refresh() { renderGrid(); },
  menuItems() {
    return [
      { label: 'New Symbol…', disabled: !hasArtSelection(), click: () => newSymbolFromSelection() },
      { label: 'Place Instance', disabled: !selectedTile, click: () => placeInstance(selectedTile) },
      { label: 'Rename Symbol…', disabled: !selectedTile, click: () => renameSymbol(selectedTile) },
      { label: 'Delete Symbol…', disabled: !selectedTile, click: () => deleteSymbol(selectedTile) },
      null,
      { label: 'Break Link to Symbol', disabled: !selInstances().length, click: () => breakLinkSelected() },
      {
        label: 'Select All Instances', disabled: !selectedTile, click: () => {
          const list = selectedTile ? AI.model.symbols.instancesOf(selectedTile) : [];
          if (list.length) AI.selection.set(list); else AI.ui.toast('No instances of this symbol');
        }
      }
    ];
  }
});

/* ============================== actions ============================== */
async function newSymbolFromSelection() {
  if (!AI.doc) return;
  const picked = AI.selection.get().filter(n => n && n.kind !== 'layer');
  if (!picked.length) { AI.ui.toast('Select some artwork to make a symbol'); return; }
  const ids = topLevelOnly(picked).map(n => n.id);
  const vals = await AI.ui.prompt('New Symbol', [
    { key: 'name', label: 'Name', type: 'text', value: 'Symbol ' + (AI.model.symbols.all().length + 1) }
  ]);
  if (!vals) return;
  /* async gap — re-fetch everything by id */
  const nodes = ids.map(id => AI.model.byId(id)).filter(n => n && n.kind !== 'layer');
  if (!nodes.length) { AI.ui.toast('Selection changed — symbol not created'); return; }
  const ordered = inDrawOrder(nodes);
  const name = (vals.name && String(vals.name).trim()) || ('Symbol ' + (AI.model.symbols.all().length + 1));

  /* create() clones the nodes in place, so an instance with a null (identity) matrix
     renders at exactly the same coordinates — replace originals without any visual move */
  const sym = AI.model.symbols.create(name, ordered);
  const top = ordered[ordered.length - 1];
  const parent = AI.model.getParent(top) || AI.model.activeLayer();
  AI.model.remove(ordered.filter(n => n.id !== top.id));
  const pos = parent.children ? parent.children.findIndex(c => c.id === top.id) : -1;
  AI.model.remove(top);
  const inst = AI.model.symbols.instance(sym.id, null);
  inst.name = sym.name;
  AI.model.add(inst, parent, pos < 0 ? undefined : pos);
  AI.selection.set(inst);
  invalidateThumbs();
  AI.commit('New Symbol');
}

function placeInstance(symId) {
  const sym = AI.model.symbols.get(symId);
  if (!sym) { AI.ui.toast('No symbol selected'); return; }
  if (session && session.symbolId === symId) { AI.ui.toast('Cannot place a symbol inside itself'); return; }
  const ab = AI.model.activeArtboard();
  let m = null;
  if (ab) {
    const cx = ab.x + ab.w / 2, cy = ab.y + ab.h / 2;
    const b = symBounds(sym);
    m = b ? AI.geom.translation(cx - (b.x + b.w / 2), cy - (b.y + b.h / 2)) : AI.geom.translation(cx, cy);
    if (m[4] === 0 && m[5] === 0) m = null; /* already centered — keep identity as null */
  }
  const inst = AI.model.symbols.instance(symId, m);
  inst.name = sym.name;
  AI.model.add(inst); /* default parent: active layer (or isolation container) */
  AI.selection.set(inst);
  AI.commit('Place Symbol Instance');
}

/* replace instance nodes with re-id'd editable groups; returns the new groups (caller commits) */
function breakLink(instances) {
  const out = [];
  for (const inst of instances || []) {
    if (!inst || inst.kind !== 'instance') continue;
    const parent = AI.model.getParent(inst) || AI.model.activeLayer();
    const idx = parent.children ? parent.children.findIndex(c => c.id === inst.id) : -1;
    const sym = AI.model.symbols.get(inst.symbolId);
    if (!sym || !(sym.nodes || []).length) { AI.model.remove(inst); continue; }
    const kids = structuredClone(sym.nodes).map(reIdDeep);
    const g = AI.model.create('group', { name: sym.name || 'Symbol', children: kids });
    if (inst.opacity !== undefined && inst.opacity < 1) g.opacity = inst.opacity;
    AI.model.add(g, parent, idx < 0 ? undefined : idx + 1);
    if (inst.matrix) AI.model.applyMatrix(g, inst.matrix);
    AI.model.remove(inst);
    out.push(g);
  }
  return out;
}
function breakLinkSelected(label) {
  const list = selInstances();
  if (!list.length) { AI.ui.toast('Select one or more symbol instances'); return; }
  const made = breakLink(list);
  AI.selection.set(made);
  AI.commit(label || 'Break Link to Symbol');
}

function deleteSymbol(symId) {
  const sym = AI.model.symbols.get(symId);
  if (!sym) return;
  if (session && session.symbolId === symId) { AI.ui.toast('Finish editing this symbol first'); return; }
  const doDelete = () => {
    const made = breakLink(AI.model.symbols.instancesOf(symId));
    AI.model.symbols.remove(symId);
    if (selectedTile === symId) selectedTile = null;
    if (made.length) AI.selection.set(made);
    invalidateThumbs();
    AI.commit('Delete Symbol');
  };
  const count = AI.model.symbols.instancesOf(symId).length;
  if (!count) { doDelete(); return; }
  AI.ui.dialog({
    title: 'Delete Symbol',
    width: 320,
    body: el('div', {},
      el('p', {}, 'Delete "' + (sym.name || 'Symbol') + '"?'),
      el('p', {}, count + (count === 1 ? ' instance' : ' instances') + ' in the document will be expanded to regular artwork.')),
    buttons: [
      { label: 'Cancel' },
      { label: 'Delete', primary: true, onClick: doDelete }
    ]
  });
}

async function renameSymbol(symId) {
  const sym = AI.model.symbols.get(symId);
  if (!sym) return;
  const vals = await AI.ui.prompt('Symbol Options', [
    { key: 'name', label: 'Name', type: 'text', value: sym.name || '' }
  ]);
  if (!vals) return;
  const name = (vals.name && String(vals.name).trim()) || '';
  const fresh = AI.model.symbols.get(symId);          /* async gap — re-fetch */
  if (!fresh || !name || fresh.name === name) return;
  fresh.name = name;
  AI.model.touch();
  AI.commit('Rename Symbol');
}

function resetTransform() {
  const list = selInstances().filter(n => n.matrix);
  if (!list.length) return;
  for (const n of list) n.matrix = null;
  AI.model.touch();
  AI.commit('Reset Transform');
}

/* ============================== edit master (isolation) ============================== */
function showEditBar(name) {
  removeEditBar();
  const upd = el('button', { class: 'ai-btn primary small' }, 'Update Symbol');
  upd.addEventListener('click', () => finalizeUpdate());
  const cnc = el('button', { class: 'ai-btn small' }, 'Cancel');
  cnc.addEventListener('click', () => cancelEdit());
  editBar = el('span', { class: 'sym-editbar' },
    el('span', { class: 'sym-editbar-label' }, 'Editing Symbol: ' + (name || '')), upd, cnc);
  /* append (don't replace) so an isolation breadcrumb in the controlbar survives */
  if (AI.controlbar && AI.controlbar.el) AI.controlbar.el.append(editBar);
}
function removeEditBar() {
  if (editBar) { editBar.remove(); editBar = null; }
}

function fallbackDialog(inst) {
  if (!inst) return;
  const id = inst.id;
  AI.ui.dialog({
    title: 'Edit Symbol',
    width: 360,
    body: el('div', {},
      el('p', {}, 'Isolation mode is not available, so symbols cannot be edited in place.'),
      el('p', {}, 'Use "Break Link" to turn this instance into editable artwork (it will no longer update with the symbol). You can then edit it and create a new symbol from the result.')),
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Break Link', primary: true, onClick: () => {
          const n = AI.model.byId(id);
          if (n && n.kind === 'instance') {
            const made = breakLink([n]);
            AI.selection.set(made);
            AI.commit('Break Link to Symbol');
          }
        }
      }
    ]
  });
}

function startEdit(instanceId) {
  const inst = AI.model.byId(instanceId);
  if (!inst || inst.kind !== 'instance') return;
  const sym = AI.model.symbols.get(inst.symbolId);
  if (!sym) { AI.ui.toast('This instance has no symbol definition'); return; }
  if (!(AI.isolation && typeof AI.isolation.enter === 'function')) { fallbackDialog(inst); return; }
  if (session) { AI.ui.toast('Already editing a symbol — Update or Cancel first'); return; }

  /* materialize an editing group: clone of the definition, placed at the instance position */
  const parent = AI.model.getParent(inst) || AI.model.activeLayer();
  const idx = parent.children ? parent.children.findIndex(c => c.id === inst.id) : -1;
  const g = AI.model.create('group', {
    name: (sym.name || 'Symbol') + ' (editing)',
    children: structuredClone(sym.nodes || [])
  });
  AI.model.add(g, parent, idx < 0 ? undefined : idx + 1);
  if (inst.matrix) AI.model.applyMatrix(g, inst.matrix);
  inst.visible = false;
  AI.selection.clear();
  AI.model.touch();

  /* NOTE: session is assigned only after enter() succeeds — the canvas:rendered
     watcher must not observe a session while isolation is still mid-transition */
  const pending = {
    groupId: g.id,
    instanceId: inst.id,
    symbolId: sym.id,
    matrix: inst.matrix ? inst.matrix.slice() : null
  };
  let entered = false;
  try {
    AI.isolation.enter(g);
    entered = !!AI.isolation.active;
  } catch (err) { console.error('[symbols] isolation.enter failed', err); }
  if (!entered) {
    /* roll the materialization back and fall back to the dialog */
    const g2 = AI.model.byId(g.id);
    if (g2) AI.model.remove(g2);
    const i2 = AI.model.byId(instanceId);
    if (i2) i2.visible = true;
    AI.model.touch();
    fallbackDialog(AI.model.byId(instanceId));
    return;
  }
  session = pending;
  AI.commit('Enter Symbol Editing');
  showEditBar(sym.name);
  AI.ui.hint('Editing symbol "' + (sym.name || '') + '" — Update Symbol applies changes to all instances');
}

/* apply the edit back into the definition (all instances update) */
function finalizeUpdate() {
  if (!session || finishing) return;
  finishing = true;
  const s = session;
  session = null;
  removeEditBar();
  try { if (AI.isolation && AI.isolation.active) AI.isolation.exit(); } catch (err) { console.error(err); }
  const g = AI.model.byId(s.groupId);
  const sym = AI.model.symbols.get(s.symbolId);
  if (g) {
    /* strip the instance transform that was baked in at materialization time */
    if (s.matrix) {
      try { AI.model.applyMatrix(g, AI.geom.inv(s.matrix)); } catch (err) { console.error(err); }
    }
    if (sym) {
      const captured = structuredClone(g.children || []);
      const removed = stripSelfRefs(captured, s.symbolId);
      if (removed) AI.ui.toast('Removed ' + removed + ' self-referencing instance(s)');
      sym.nodes = captured;
    }
    AI.model.remove(g);
  }
  const inst = AI.model.byId(s.instanceId);
  if (inst) { inst.visible = true; AI.selection.set(inst); }
  AI.model.touch();
  invalidateThumbs();
  AI.commit('Edit Symbol');
  AI.ui.hint('');
  finishing = false;
}

function cancelEdit() {
  if (!session || finishing) return;
  finishing = true;
  const s = session;
  session = null;
  removeEditBar();
  try { if (AI.isolation && AI.isolation.active) AI.isolation.exit(); } catch (err) { console.error(err); }
  const g = AI.model.byId(s.groupId);
  if (g) AI.model.remove(g);
  const inst = AI.model.byId(s.instanceId);
  if (inst) { inst.visible = true; AI.selection.set(inst); }
  AI.model.touch();
  AI.commit('Cancel Symbol Edit');
  AI.ui.hint('');
  finishing = false;
}

/* watch for the session being torn down from outside:
   - undo/redo removed the edit group  -> silently drop the session
   - user exited isolation another way -> apply the edit (Illustrator behavior) */
AI.on('canvas:rendered', () => {
  if (!session || finishing) return;   /* cheap idle bail-out */
  const g = AI.model.byId(session.groupId);
  if (!g) {
    const s = session;
    session = null;
    removeEditBar();
    try { if (AI.isolation && AI.isolation.active) AI.isolation.exit(); } catch (err) { console.error(err); }
    const inst = AI.model.byId(s.instanceId);
    if (inst && !inst.visible) { inst.visible = true; AI.model.touch(); }
    AI.ui.hint('');
    return;
  }
  if (AI.isolation && !AI.isolation.active) finalizeUpdate();
});

/* dblclick an instance -> edit its master (interceptor, before tool routing) */
AI.canvas.interceptors.push((phase, e, pt) => {
  if (phase !== 'dblclick') return false;   /* single cheap check when idle */
  if (!AI.doc) return false;
  const hit = AI.canvas.hit(pt);
  if (!hit || !hit.node || hit.node.kind !== 'instance') return false;
  if (session) { AI.ui.toast('Already editing a symbol — Update or Cancel first'); return true; }
  startEdit(hit.node.id);
  return true;
});

/* thumbnails go stale whenever history changes (undo/redo/open) or a definition is edited */
AI.on('history:changed', invalidateThumbs);

/* ============================== commands ============================== */
AI.commands.registerAll([
  {
    id: 'object.symbols.new', title: 'New Symbol…', menu: 'Object/Symbols', order: 100, accel: 'F8',
    enabled: hasArtSelection,
    run: () => { newSymbolFromSelection(); }
  },
  {
    id: 'object.symbols.breakLink', title: 'Break Link to Symbol', menu: 'Object/Symbols', order: 200,
    enabled: () => selInstances().length > 0,
    run: () => breakLinkSelected()
  },
  {
    id: 'object.symbols.resetTransform', title: 'Reset Transform', menu: 'Object/Symbols', order: 201,
    enabled: () => selInstances().some(n => n.matrix),
    run: resetTransform
  },
  {
    /* generic Expand for instances — other modules point users here */
    id: 'object.symbols.expand', title: 'Expand Instances', menu: 'Object/Symbols', order: 202,
    enabled: () => selInstances().length > 0,
    run: () => breakLinkSelected('Expand Instances')
  }
]);

/* small cross-module surface (feature-detect as AI.symbols) */
AI.symbols = {
  panelId: 'symbols',
  newFromSelection: newSymbolFromSelection,
  place: placeInstance,
  breakLink: breakLinkSelected,
  edit: startEdit,
  editing: () => !!session
};

})();
