/* Adoby Illistrator — wave 2: PATTERN PAINTS + PATTERN EDIT MODE.
   Object > Pattern > Make / Edit Pattern… / Scale Pattern…

   Core already renders the paint {type:'pattern', def:{nodes,w,h}, scale?, rotation?}.
   This module adds authoring on top of it:
   - patternId : stable identity stamped on the paint so tile edits propagate to every
                 object (fills, strokes, appearance stacks, symbols, swatches, app state)
                 that was painted from the same pattern.
   - base      : the authored single tile {nodes,w,h} (nodes in tile-local coordinates).
   - brick     : 'none' | 'row'. 'row' bakes a doubled w×2h def whose second row is offset
                 by w/2 (plus the wrapped copy, so the seam tiles perfectly).
   Edit mode needs AI.isolation (wave-2 module slot); without it the same options are
   editable through a plain dialog. Ghost tiles are drawn by a render decorator that
   bails in one check while no session is active.
   Pattern swatch thumbnails: wraps AI.ui.paintPreviewCss (single owner: this module). */
(function () {
'use strict';

const el = (...a) => AI.util.el(...a);
const svgEl = (t, a) => AI.util.svgEl(t, a);
const clone = (o) => AI.util.clone(o);
const SVGNS = 'http://www.w3.org/2000/svg';

/* ============================== helpers ============================== */

function isPattern(p) { return !!p && p.type === 'pattern' && !!p.def; }

/* fresh ids on a detached node forest (clones must never collide with live ids) */
function reIdAll(nodes) {
  const visit = (n) => { n.id = AI.model.uid(); if (n.children) n.children.forEach(visit); };
  (nodes || []).forEach(visit);
  return nodes;
}

function translateNodes(nodes, dx, dy) {
  if (!nodes || !nodes.length || (!dx && !dy)) return nodes;
  AI.model.applyMatrix(nodes, AI.geom.translation(dx, dy));
  return nodes;
}

/* def = what core tiles; base = the authored tile. 'row' bakes a doubled tile:
   original at (0,0), second row at (+w/2,h) plus the wrap copy at (-w/2,h) since
   SVG patterns clip (not wrap) content outside the tile rect. */
function bakeDef(base, brick) {
  const def = { nodes: [], w: base.w, h: base.h };
  const push = (dx, dy) => {
    const copies = reIdAll(clone(base.nodes));
    translateNodes(copies, dx, dy);
    for (const n of copies) def.nodes.push(n);
  };
  push(0, 0);
  if (brick === 'row') {
    def.h = base.h * 2;
    push(base.w / 2, base.h);
    push(-base.w / 2, base.h);
  }
  return def;
}

function stylePaintRefs(st) {
  const out = [];
  if (!st) return out;
  if (st.fill) out.push(st.fill);
  if (st.stroke) out.push(st.stroke);
  for (const f of st.extraFills || []) if (f && f.paint) out.push(f.paint);
  for (const s of st.extraStrokes || []) if (s && s.paint) out.push(s.paint);
  return out;
}

/* visit every paint that can live in the document: node styles (layers + symbol
   definitions), swatches, and the app fill/stroke state */
function forEachDocPaint(fn) {
  if (!AI.doc) return;
  const visitNode = (n) => { if (n.style) stylePaintRefs(n.style).forEach(fn); };
  AI.model.walk(visitNode);
  for (const sym of AI.doc.symbols || []) {
    for (const root of sym.nodes || []) AI.model.walk(visitNode, root);
  }
  for (const sw of AI.doc.swatches || []) if (sw && sw.paint) fn(sw.paint);
  if (AI.state.fill) fn(AI.state.fill);
  if (AI.state.stroke) fn(AI.state.stroke);
}

function findSwatch(patternId) {
  return ((AI.doc && AI.doc.swatches) || []).find(
    s => s && isPattern(s.paint) && s.paint.patternId === patternId) || null;
}

function patternSwatchCount() {
  return ((AI.doc && AI.doc.swatches) || []).filter(s => s && isPattern(s.paint)).length;
}

/* legacy / imported pattern paints carry no patternId — stamp one identity across
   every structurally-equal def in the document so future edits stay in sync */
function ensurePatternId(paint) {
  if (paint.patternId) return paint.patternId;
  const id = AI.model.uid();
  let key = null;
  try { key = JSON.stringify(paint.def); } catch (err) { /* huge/odd def — stamp just this one */ }
  if (key !== null) {
    forEachDocPaint(p => {
      if (isPattern(p) && !p.patternId) {
        try { if (JSON.stringify(p.def) === key) p.patternId = id; } catch (err) { }
      }
    });
  }
  paint.patternId = id;
  return id;
}

/* selection's top-level nodes in document draw order (never descends into a match) */
function topOrdered(ids) {
  const set = new Set(ids);
  const out = [];
  AI.model.walk(n => {
    if (n.kind !== 'layer' && set.has(n.id)) { out.push(n); return false; }
  });
  return out;
}

function collectPatternPaints(nodes, out) {
  for (const n of nodes || []) {
    if (n.style) for (const p of stylePaintRefs(n.style)) if (isPattern(p)) out.push(p);
    if (n.children) collectPatternPaints(n.children, out);
  }
  return out;
}

/* ============================== swatch thumbnails ============================== */
/* Core's paintPreviewCss has no pattern branch. Wrap it (this module is the single
   owner of that wrap): a pattern paint becomes a data-URI SVG of one tile. The css is
   a multi-layer background whose trailing linear-gradient doubles as a white backdrop
   and keeps the string compatible with the swatches panel's checker compositing. */
const previewCache = new WeakMap();   /* def object -> css | null */

function patternPreviewCss(paint) {
  const def = paint.def;
  if (!def || !def.nodes || !def.nodes.length || !(def.w > 0) || !(def.h > 0)) return null;
  if (previewCache.has(def)) return previewCache.get(def);
  let css = null;
  try {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('xmlns', SVGNS);
    svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    svg.setAttribute('viewBox', '0 0 ' + def.w + ' ' + def.h);
    svg.setAttribute('width', def.w);
    svg.setAttribute('height', def.h);
    const defs = document.createElementNS(SVGNS, 'defs');
    svg.append(defs);
    svg.append(svgEl('rect', { x: 0, y: 0, width: def.w, height: def.h, fill: '#ffffff' }));
    for (const n of def.nodes) {
      const nEl = AI.canvas.buildNode(n, { forExport: true, defs });
      if (nEl) svg.append(nEl);
    }
    const str = new XMLSerializer().serializeToString(svg);
    css = 'url("data:image/svg+xml,' + encodeURIComponent(str) + '") center / contain no-repeat, linear-gradient(#ffffff, #ffffff)';
  } catch (err) { css = null; }
  previewCache.set(def, css);
  return css;
}

const origPaintPreviewCss = AI.ui.paintPreviewCss;
AI.ui.paintPreviewCss = function (paint) {
  if (paint && paint.type === 'pattern') return isPattern(paint) ? patternPreviewCss(paint) : null;
  return origPaintPreviewCss(paint);
};

/* ============================== edit session ============================== */
let session = null;   /* {patternId, groupId, origin, w, h, brick, scale, rotation, name,
                          prevView, toolListener, closing} */

function ghostOffsets(brick) {
  const offs = [];
  if (brick === 'row') {
    offs.push([-1, 0], [1, 0]);
    for (const dy of [-1, 1]) for (const dx of [-1.5, -0.5, 0.5, 1.5]) offs.push([dx, dy]);
  } else {
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (dx || dy) offs.push([dx, dy]);
  }
  return offs;
}

function stripDataIds(root) {
  if (root.removeAttribute) root.removeAttribute('data-id');
  if (root.querySelectorAll) root.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
}

/* ghost-tile decorator — bails immediately while no session is active */
AI.canvas.decorators.push(function (contentG) {
  if (!session) return;
  /* isolation was exited underneath us (Esc / breadcrumb / dblclick) → apply + wrap up */
  if (AI.isolation && !AI.isolation.active && !session.closing) {
    session.closing = true;
    setTimeout(() => finishSession(true), 0);
    return;
  }
  const group = AI.model.byId(session.groupId);
  if (!group) return;
  const w = session.w, h = session.h;
  if (!(w > 0) || !(h > 0)) return;
  const outline = AI.state.viewMode === 'outline';
  const wrap = svgEl('g', { opacity: '0.3', 'pointer-events': 'none' });
  wrap.dataset.patternGhost = '1';
  for (const off of ghostOffsets(session.brick)) {
    let g = null;
    try { g = AI.canvas.buildNode(group, { outline }); } catch (err) { g = null; }
    if (!g) continue;
    stripDataIds(g);
    g.setAttribute('transform', 'translate(' + off[0] * w + ' ' + off[1] * h + ')');
    wrap.append(g);
  }
  contentG.insertBefore(wrap, contentG.firstChild);   /* ghosts under the live tile */
  const z = AI.canvas.zoom || 1;
  const frame = svgEl('rect', {
    x: session.origin.x, y: session.origin.y, width: w, height: h,
    fill: 'none', stroke: '#19b7ff', 'stroke-width': 1 / z,
    'stroke-dasharray': (4 / z) + ' ' + (4 / z), 'pointer-events': 'none'
  });
  frame.dataset.patternGhost = '1';
  contentG.append(frame);
  /* other modules (isolation breadcrumbs) reclaim the control bar on doc changes —
     put the session bar back whenever it was displaced (renders follow every change) */
  assertSessionBar();
});

function assertSessionBar() {
  if (!session) return;
  const bar = AI.controlbar;
  if (!bar || !bar.el) return;
  if (session.barEl && bar.el.contains(session.barEl)) return;   /* still ours — keep focus */
  session.barEl = buildSessionBar();
  bar.set(session.barEl);
}

function buildSessionBar() {
  const s = session;
  const bar = [el('span', { class: 'ai-label' }, 'Pattern:')];
  const nameIn = el('input', { type: 'text', class: 'ai-input', style: { width: '110px' }, value: s.name });
  nameIn.addEventListener('change', () => { s.name = nameIn.value; });
  bar.push(nameIn);
  bar.push(AI.ui.numInput({
    label: 'W', value: s.w, min: 0.1, step: 1, width: 52,
    onChange: (v) => { s.w = Math.max(0.1, v); AI.canvas.render(); }
  }));
  bar.push(AI.ui.numInput({
    label: 'H', value: s.h, min: 0.1, step: 1, width: 52,
    onChange: (v) => { s.h = Math.max(0.1, v); AI.canvas.render(); }
  }));
  const brickSel = el('select', { class: 'ai-input', title: 'Brick offset' },
    el('option', { value: 'none' }, 'No offset'),
    el('option', { value: 'row' }, 'Brick ½ by row'));
  brickSel.value = s.brick === 'row' ? 'row' : 'none';
  brickSel.addEventListener('change', () => {
    s.brick = brickSel.value === 'row' ? 'row' : 'none';
    AI.canvas.render();
  });
  bar.push(brickSel);
  bar.push(AI.ui.numInput({
    label: 'Scale', value: (s.scale || 1) * 100, min: 1, max: 10000, step: 5, unit: '%', width: 52,
    onChange: (v) => { s.scale = Math.max(0.01, v / 100); }
  }));
  bar.push(AI.ui.numInput({
    label: 'Rot', value: s.rotation || 0, step: 5, unit: '°', width: 46,
    onChange: (v) => { s.rotation = v || 0; }
  }));
  const done = el('button', { class: 'ai-btn primary' }, 'Done');
  done.addEventListener('click', () => finishSession(true));
  const cancel = el('button', { class: 'ai-btn' }, 'Cancel');
  cancel.addEventListener('click', () => finishSession(false));
  bar.push(done, cancel);
  return bar;
}

function enterEditMode(swatch) {
  if (session || !AI.doc) return;
  const paint = swatch.paint;
  const hasBase = !!(paint.base && paint.base.nodes && paint.base.nodes.length && paint.base.w > 0 && paint.base.h > 0);
  const base = clone(hasBase ? paint.base : paint.def);
  if (!base || !base.nodes || !base.nodes.length) { AI.ui.toast('This pattern has no artwork to edit'); return; }

  /* materialize the tile as a temp group near the artboard origin */
  const ab = AI.model.activeArtboard();
  const origin = { x: ab ? ab.x : 0, y: ab ? ab.y : 0 };
  const members = reIdAll(clone(base.nodes));
  translateNodes(members, origin.x, origin.y);
  const group = AI.model.create('group', { name: 'Pattern: ' + (swatch.name || 'Pattern') });
  group.children = members;
  AI.model.add(group);
  AI.selection.clear();

  let entered = false;
  try {
    AI.isolation.enter(group);
    entered = !!AI.isolation.active;
  } catch (err) { entered = false; }
  if (!entered) {
    /* isolation refused — drop the temp group and degrade to the dialog */
    AI.model.remove(group);
    editViaDialog(swatch);
    return;
  }

  session = {
    patternId: paint.patternId,
    groupId: group.id,
    origin,
    w: base.w, h: base.h,
    brick: hasBase && paint.brick === 'row' ? 'row' : 'none',
    scale: paint.scale || 1,
    rotation: paint.rotation || 0,
    name: swatch.name || 'Pattern',
    prevView: { zoom: AI.canvas.zoom, panX: AI.canvas.panX, panY: AI.canvas.panY },
    toolListener: null,
    closing: false
  };
  /* tools replace the control bar when activated — re-assert ours during the session */
  session.toolListener = AI.on('tool:changed', () => {
    setTimeout(() => { if (session) AI.controlbar.set(buildSessionBar()); }, 0);
  });
  AI.controlbar.set(buildSessionBar());
  AI.canvas.fitBounds({ x: origin.x - base.w, y: origin.y - base.h, w: base.w * 3, h: base.h * 3 }, 60);
  AI.ui.hint('Pattern edit mode — artwork in the dashed frame is the tile. Done / Cancel in the control bar.');
  AI.canvas.render();
}

function insideGroup(node, groupId) {
  let cur = node, guard = 0;
  while (cur && guard++ < 64) {
    if (cur.id === groupId) return true;
    cur = AI.model.getParent(cur);
  }
  return false;
}

function finishSession(apply) {
  if (!session) return;
  const s = session;
  session = null;                        /* stop the decorator + block re-entry first */
  if (s.toolListener) AI.off('tool:changed', s.toolListener);
  AI.controlbar.clear();
  AI.ui.hint('');

  /* step out of isolation, but only the levels inside our temp group */
  if (AI.isolation && AI.isolation.active) {
    let guard = 0;
    while (AI.isolation.active && guard++ < 16) {
      const c = AI.isolation.container && AI.isolation.container();
      if (c && !insideGroup(c, s.groupId)) break;
      try { AI.isolation.exit(); } catch (err) { break; }
    }
  }

  const group = AI.model.byId(s.groupId);
  let applied = false;
  if (apply && group && group.children && group.children.length) {
    /* re-capture the (possibly edited) tile back into tile-local coordinates */
    const captured = reIdAll(clone(group.children));
    translateNodes(captured, -s.origin.x, -s.origin.y);
    const base = { nodes: captured, w: Math.max(0.1, s.w), h: Math.max(0.1, s.h) };
    const def = bakeDef(base, s.brick);
    let swatch = findSwatch(s.patternId);
    if (!swatch) {  /* swatch vanished (undo etc.) — re-register it */
      swatch = {
        name: s.name || 'Pattern',
        paint: { type: 'pattern', patternId: s.patternId, def: clone(def), base: clone(base), brick: s.brick, scale: s.scale, rotation: s.rotation }
      };
      AI.doc.swatches.push(swatch);
    }
    swatch.name = s.name || swatch.name;
    swatch.paint.scale = s.scale;         /* scale/rotation live on the swatch paint */
    swatch.paint.rotation = s.rotation;
    /* propagate the new tile to every paint carrying this patternId */
    forEachDocPaint(p => {
      if (isPattern(p) && p.patternId === s.patternId) {
        p.def = clone(def);
        p.base = clone(base);
        p.brick = s.brick;
      }
    });
    applied = true;
  } else if (apply) {
    AI.ui.toast('Pattern not updated — the tile is empty or missing');
  }
  if (group) AI.model.remove(group);
  AI.selection.clear();
  AI.canvas.setZoom(s.prevView.zoom);
  AI.canvas.setPan(s.prevView.panX, s.prevView.panY);
  AI.model.touch();
  if (applied) {
    AI.emit('color:changed');
    AI.commit('Edit Pattern');
    AI.ui.toast('Pattern "' + (s.name || 'Pattern') + '" updated');
  }
}

/* no-isolation fallback: the same options through a plain dialog */
function editViaDialog(swatch) {
  const paint = swatch.paint;
  const hasBase = !!(paint.base && paint.base.nodes && paint.base.nodes.length && paint.base.w > 0 && paint.base.h > 0);
  const src = hasBase ? paint.base : paint.def;
  AI.ui.prompt('Pattern Options', [
    { key: 'name', label: 'Name', type: 'text', value: swatch.name || 'Pattern' },
    { key: 'w', label: 'Tile Width', type: 'number', value: src.w, min: 0.1, unit: 'px' },
    { key: 'h', label: 'Tile Height', type: 'number', value: src.h, min: 0.1, unit: 'px' },
    {
      key: 'brick', label: 'Brick Offset', type: 'select',
      value: hasBase && paint.brick === 'row' ? 'row' : 'none',
      options: [{ value: 'none', label: 'None' }, { value: 'row', label: 'Brick ½ by row' }]
    },
    { key: 'scale', label: 'Scale', type: 'number', value: (paint.scale || 1) * 100, min: 1, unit: '%' },
    { key: 'rotation', label: 'Rotation', type: 'number', value: paint.rotation || 0, unit: '°' }
  ], { width: 320 }).then(v => {
    if (!v) return;
    const sw = findSwatch(paint.patternId) || swatch;   /* re-fetch across the async gap */
    const p = sw.paint;
    const srcNow = (p.base && p.base.nodes && p.base.nodes.length) ? p.base : p.def;
    const base = clone(srcNow);
    base.w = Math.max(0.1, v.w);
    base.h = Math.max(0.1, v.h);
    const brick = v.brick === 'row' ? 'row' : 'none';
    const def = bakeDef(base, brick);
    sw.name = v.name || sw.name;
    p.scale = Math.max(0.01, (v.scale || 100) / 100);
    p.rotation = v.rotation || 0;
    forEachDocPaint(px => {
      if (isPattern(px) && px.patternId === p.patternId) {
        px.def = clone(def);
        px.base = clone(base);
        px.brick = brick;
      }
    });
    AI.model.touch();
    AI.emit('color:changed');
    AI.commit('Pattern Options');
  });
}

/* ============================== commands ============================== */

AI.commands.register({
  id: 'object.pattern.make', title: 'Make', menu: 'Object/Pattern', order: 100,
  enabled: () => !session && !!AI.doc && AI.selection.get().some(n => n.kind !== 'layer'),
  run() {
    if (session || !AI.doc) return;
    const ids = [...AI.selection.ids()];
    if (!topOrdered(ids).length) return;
    const dfltName = 'Pattern ' + (patternSwatchCount() + 1);
    AI.ui.prompt('Make Pattern', [
      { key: 'name', label: 'Name', type: 'text', value: dfltName },
      { key: 'sh', label: 'H Spacing', type: 'number', value: 0, min: 0, unit: 'px' },
      { key: 'sv', label: 'V Spacing', type: 'number', value: 0, min: 0, unit: 'px' }
    ]).then(v => {
      if (!v) return;
      const live = topOrdered(ids);                      /* re-fetch across the dialog */
      if (!live.length) { AI.ui.toast('The selection is gone'); return; }
      let b = null;
      for (const n of live) b = AI.geom.boundsUnion(b, AI.model.bounds(n, { stroke: true }));
      if (!b) { AI.ui.toast('The selection has no bounds'); return; }
      const sh = Math.max(0, v.sh || 0), sv = Math.max(0, v.sv || 0);
      /* originals stay in place; the def gets normalized clones (tile-local coords,
         artwork centered inside the spacing) */
      const tile = reIdAll(clone(live));
      translateNodes(tile, sh / 2 - b.x, sv / 2 - b.y);
      const base = { nodes: tile, w: Math.max(0.1, b.w + sh), h: Math.max(0.1, b.h + sv) };
      const def = bakeDef(base, 'none');
      const paint = { type: 'pattern', patternId: AI.model.uid(), def, base, brick: 'none', scale: 1, rotation: 0 };
      const swatch = { name: v.name || dfltName, paint };
      AI.doc.swatches.push(swatch);
      AI.model.touch();
      AI.commit('Make Pattern');
      AI.ui.toast('Pattern "' + swatch.name + '" added to Swatches');
      if (AI.isolation && typeof AI.isolation.enter === 'function') enterEditMode(swatch);
    });
  }
});

AI.commands.register({
  id: 'object.pattern.edit', title: 'Edit Pattern…', menu: 'Object/Pattern', order: 101,
  enabled: () => !session && !!AI.doc && isPattern(AI.getActivePaint()),
  run() {
    if (session || !AI.doc) return;
    const paint = AI.getActivePaint();
    if (!isPattern(paint)) {
      AI.ui.toast('The active ' + AI.state.paintTarget + ' is not a pattern');
      return;
    }
    ensurePatternId(paint);
    let swatch = findSwatch(paint.patternId);
    if (!swatch) {   /* pattern arrived without a swatch (import / paste) — register one */
      swatch = { name: 'Pattern ' + (patternSwatchCount() + 1), paint: clone(paint) };
      AI.doc.swatches.push(swatch);
      AI.model.touch();
      AI.commit('Add Pattern Swatch');
    }
    if (AI.isolation && typeof AI.isolation.enter === 'function') enterEditMode(swatch);
    else editViaDialog(swatch);
  }
});

AI.commands.register({
  id: 'object.pattern.scale', title: 'Scale Pattern…', menu: 'Object/Pattern', order: 102,
  enabled: () => !session && !!AI.doc && collectPatternPaints(AI.selection.get(), []).length > 0,
  run() {
    if (!AI.doc) return;
    const paints = collectPatternPaints(AI.selection.get(), []);
    if (!paints.length) { AI.ui.toast('Select artwork painted with a pattern'); return; }
    const first = paints[0];
    AI.ui.prompt('Scale Pattern', [
      { key: 'scale', label: 'Scale', type: 'number', value: (first.scale || 1) * 100, min: 1, unit: '%' },
      { key: 'rotation', label: 'Rotation', type: 'number', value: first.rotation || 0, unit: '°' }
    ]).then(v => {
      if (!v) return;
      const target = collectPatternPaints(AI.selection.get(), []);   /* re-fetch */
      if (!target.length) return;
      for (const p of target) {
        p.scale = Math.max(0.01, (v.scale || 100) / 100);
        p.rotation = v.rotation || 0;
      }
      AI.model.touch();
      AI.commit('Scale Pattern');
    });
  }
});

/* ============================== swatch double-click ============================== */
/* The swatches panel belongs to another module, so no DOM hooks into its internals:
   the first click of a double-click already APPLIED the swatch (it became the active
   paint), so a dblclick anywhere on a swatch grid with a pattern active = edit it. */
document.addEventListener('dblclick', function (e) {
  if (session) return;
  const t = e.target;
  if (!t || !t.closest) return;
  const sw = t.closest('.swatch');
  if (!sw || !sw.closest('.swatch-grid')) return;
  if (!isPattern(AI.getActivePaint())) return;
  AI.commands.run('object.pattern.edit');
});

/* ============================== tiny public surface ============================== */
AI.patterns = {
  isEditing: () => !!session,
  previewCss: (paint) => (isPattern(paint) ? patternPreviewCss(paint) : null),
  edit(patternId) {
    const sw = findSwatch(patternId);
    if (!sw) return false;
    if (AI.isolation && typeof AI.isolation.enter === 'function') enterEditMode(sw);
    else editViaDialog(sw);
    return true;
  }
};

})();
