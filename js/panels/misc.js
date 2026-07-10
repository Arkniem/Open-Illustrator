/* Adoby Illistrator — misc panels: Properties, Artboards, History, Navigator, Info, Links.
   Registers panels at script load; touches the live document only from build/refresh/handlers. */
(function () {
'use strict';

const el = AI.util.el;
const fmt = AI.util.fmt;

/* ============================== module styles ============================== */
document.head.append(el('style', {},
  '.misc-list { max-height: 190px; overflow-y: auto; }' +
  '.misc-list .row-item { cursor: pointer; }' +
  '.misc-val { color: var(--c-text); }' +
  '.misc-dim { color: var(--c-text-dim); font-size: 10px; flex: none; }' +
  '.misc-name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
  '.misc-wrap { flex-wrap: wrap; }' +
  '.misc-icon:disabled { opacity: .35; pointer-events: none; }' +
  '.misc-hist-redo { opacity: .45; }' +
  '.misc-hist-idx { color: var(--c-text-dim); font-size: 10px; min-width: 14px; text-align: right; flex: none; }' +
  '.misc-nav-box { position: relative; width: 200px; height: 130px; margin: 0 auto 6px;' +
  ' background: #202020; border: 1px solid var(--c-border-lt); overflow: hidden; cursor: crosshair; }' +
  '.misc-nav-img { position: absolute; pointer-events: none; user-select: none; }' +
  '.misc-nav-rect { position: absolute; border: 1px solid #e04f4f; pointer-events: none; }' +
  '.misc-links-thumb { width: 24px; height: 24px; object-fit: contain; background: #fff;' +
  ' border: 1px solid var(--c-border-lt); flex: none; }' +
  '.misc-props-title { margin: 2px 0 6px; color: var(--c-text); font-weight: 600;' +
  ' overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
  '.misc-info-grid { grid-template-columns: 1fr 1fr; }'
));

/* ============================== shared helpers ============================== */
function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor"' +
    ' stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
function iconBtn(title, inner, onClick) {
  const b = el('button', { class: 'ai-icon-btn misc-icon', title, html: icon(inner) });
  b.addEventListener('click', onClick);
  return b;
}
const IC_PLUS = '<path d="M8 3.5v9M3.5 8h9"/>';
const IC_MINUS = '<path d="M3.5 8h9"/>';
const IC_DUP = '<rect x="5.5" y="5.5" width="8" height="8"/><path d="M10.5 3.5h-8v8"/>';
const IC_TRASH = '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9.5h5.8l.6-9.5M6.8 7.2v4.3M9.2 7.2v4.3"/>';
const IC_RELINK = '<path d="M12.8 8a4.8 4.8 0 1 1-1.4-3.4"/><path d="M12.8 2.5v2.8h-2.8"/>';
const IC_GOTO = '<circle cx="8" cy="8" r="3.6"/><path d="M8 1.5v2.6M8 11.9v2.6M1.5 8h2.6M11.9 8h2.6"/>';

function paintLabel(p) {
  if (!p || p.type === 'none') return 'None';
  if (p.type === 'color') {
    const a = p.alpha === undefined ? 1 : p.alpha;
    return String(p.color || '#000000').toUpperCase() + (a < 1 ? ' ' + Math.round(a * 100) + '%' : '');
  }
  if (p.type === 'linear') return 'Linear Gradient';
  if (p.type === 'radial') return 'Radial Gradient';
  return '—';
}

/* ====================================================================== */
/* 1) PROPERTIES (order 50, open)                                          */
/* ====================================================================== */
(function registerProperties() {
  let docSec = null, selSec = null;
  let abName, abSize, abUnits;
  let btnDocSetup, btnRulers, btnGrid;
  let selTitle, inX, inY, inW, inH, inOp;
  let btnUngroup, btnUnite;
  let livePending = false;

  const KIND_LABEL = { path: 'Path', text: 'Text', image: 'Image', group: 'Group', layer: 'Layer' };

  function selNodes() { return AI.selection.get().filter(n => n.kind !== 'layer'); }
  function setIf(w, v) { if (w.input !== document.activeElement) w.setValue(v); }

  function applyMove(axis, v, live) {
    const nodes = selNodes(); if (!nodes.length) return;
    const b = AI.selection.bounds(); if (!b) return;
    const dx = axis === 'x' ? v - b.x : 0;
    const dy = axis === 'y' ? v - b.y : 0;
    const moved = Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9;
    if (moved) { AI.model.translate(nodes, dx, dy); if (live) livePending = true; }
    if (!live && (moved || livePending)) { AI.commit('Move'); livePending = false; }
  }
  function applySize(axis, v, live) {
    const nodes = selNodes(); if (!nodes.length) return;
    const b = AI.selection.bounds(); if (!b) return;
    v = Math.max(0.1, v);
    let sx = 1, sy = 1;
    if (axis === 'w' && b.w > 1e-6) sx = v / b.w;
    if (axis === 'h' && b.h > 1e-6) sy = v / b.h;
    const scaled = Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9;
    if (scaled) { AI.model.applyMatrix(nodes, AI.geom.scaling(sx, sy, b.x, b.y)); if (live) livePending = true; }
    if (!live && (scaled || livePending)) { AI.commit('Scale'); livePending = false; }
  }
  function applyOpacity(v, live) {
    const nodes = selNodes(); if (!nodes.length) return;
    const o = AI.util.clamp(v, 0, 100) / 100;
    for (const n of nodes) {
      if (n.kind === 'group') n.opacity = o;
      else if (n.style) n.style.opacity = o;
    }
    AI.model.touch();
    if (live) livePending = true;
    else { AI.commit('Opacity'); livePending = false; }
  }

  AI.panels.register({
    id: 'properties', title: 'Properties', order: 50, open: true,
    build(body) {
      /* ---- no-selection: document info + quick actions ---- */
      abName = el('span', { class: 'misc-val misc-name' });
      abSize = el('span', { class: 'misc-val' });
      abUnits = el('span', { class: 'misc-val' });
      btnDocSetup = el('button', { class: 'ai-btn small' }, 'Document Setup…');
      btnDocSetup.addEventListener('click', () => AI.commands.run('io.docSetup'));
      btnRulers = el('button', { class: 'ai-btn small' }, 'Rulers');
      btnRulers.addEventListener('click', () => { AI.commands.run('view.toggleRulers'); AI.panels.refreshAll(); });
      btnGrid = el('button', { class: 'ai-btn small' }, 'Grid');
      btnGrid.addEventListener('click', () => { AI.commands.run('view.toggleGrid'); AI.panels.refreshAll(); });
      const lbl = (t) => el('span', { class: 'ai-label', style: { minWidth: '48px' } }, t);
      docSec = el('div', {},
        el('div', { class: 'ai-row' }, lbl('Artboard'), abName),
        el('div', { class: 'ai-row' }, lbl('Size'), abSize),
        el('div', { class: 'ai-row' }, lbl('Units'), abUnits),
        el('div', { class: 'ai-sep' }),
        el('div', { class: 'ai-label', style: { margin: '4px 0 2px' } }, 'Quick Actions'),
        el('div', { class: 'ai-row misc-wrap' }, btnDocSetup, btnRulers, btnGrid)
      );

      /* ---- selection: transform + opacity + quick actions ---- */
      selTitle = el('div', { class: 'misc-props-title' });
      inX = AI.ui.numInput({ label: 'X', width: 46, onChange: (v, o) => applyMove('x', v, o.live) });
      inY = AI.ui.numInput({ label: 'Y', width: 46, onChange: (v, o) => applyMove('y', v, o.live) });
      inW = AI.ui.numInput({ label: 'W', width: 46, min: 0.1, onChange: (v, o) => applySize('w', v, o.live) });
      inH = AI.ui.numInput({ label: 'H', width: 46, min: 0.1, onChange: (v, o) => applySize('h', v, o.live) });
      inOp = AI.ui.numInput({ label: 'Opacity', width: 42, min: 0, max: 100, unit: '%', onChange: (v, o) => applyOpacity(v, o.live) });
      const btnGroup = el('button', { class: 'ai-btn small' }, 'Group');
      btnGroup.addEventListener('click', () => AI.commands.run('object.group'));
      btnUngroup = el('button', { class: 'ai-btn small' }, 'Ungroup');
      btnUngroup.addEventListener('click', () => AI.commands.run('object.ungroup'));
      const btnFront = el('button', { class: 'ai-btn small' }, 'Front');
      btnFront.addEventListener('click', () => {
        const ns = selNodes();
        if (ns.length) { AI.model.bringToFront(ns); AI.commit('Bring to Front'); }
      });
      const btnBack = el('button', { class: 'ai-btn small' }, 'Back');
      btnBack.addEventListener('click', () => {
        const ns = selNodes();
        if (ns.length) { AI.model.sendToBack(ns); AI.commit('Send to Back'); }
      });
      btnUnite = el('button', { class: 'ai-btn small' }, 'Unite');
      btnUnite.addEventListener('click', () => {
        if (!AI.pathops) return;
        const paths = selNodes().filter(n => n.kind === 'path');
        if (paths.length < 2) return;
        const res = AI.pathops.unite(paths);
        if (res) AI.selection.set(res);
        AI.commit('Unite');
      });
      selSec = el('div', { style: { display: 'none' } },
        selTitle,
        el('div', { class: 'ai-grid', style: { gridTemplateColumns: '1fr 1fr' } }, inX, inY, inW, inH),
        el('div', { class: 'ai-row' }, inOp),
        el('div', { class: 'ai-sep' }),
        el('div', { class: 'ai-row misc-wrap' }, btnGroup, btnUngroup, btnFront, btnBack, btnUnite)
      );
      body.append(docSec, selSec);
    },
    refresh() {
      if (!docSec || !AI.doc) return;
      const sel = selNodes();
      const none = !sel.length;
      docSec.style.display = none ? '' : 'none';
      selSec.style.display = none ? 'none' : '';
      if (none) {
        const ab = AI.model.activeArtboard();
        abName.textContent = ab ? ab.name : '—';
        abSize.textContent = ab ? fmt(ab.w, 0) + ' × ' + fmt(ab.h, 0) + ' ' + AI.doc.units : '—';
        abUnits.textContent = AI.doc.units;
        btnDocSetup.style.display = AI.commands.has('io.docSetup') ? '' : 'none';
        btnRulers.textContent = (AI.state.prefs.showRulers ? 'Hide' : 'Show') + ' Rulers';
        btnGrid.textContent = (AI.state.prefs.showGrid ? 'Hide' : 'Show') + ' Grid';
      } else {
        if (sel.length > 1) selTitle.textContent = sel.length + ' Objects';
        else {
          const n = sel[0];
          const kind = KIND_LABEL[n.kind] || n.kind;
          selTitle.textContent = kind + (n.name && n.name !== '<' + kind + '>' ? ' — ' + n.name : '');
        }
        const b = AI.selection.bounds();
        if (b) { setIf(inX, b.x); setIf(inY, b.y); setIf(inW, b.w); setIf(inH, b.h); }
        const n0 = sel[0];
        const o = n0.kind === 'group'
          ? (n0.opacity === undefined ? 1 : n0.opacity)
          : (n0.style && n0.style.opacity !== undefined ? n0.style.opacity : 1);
        setIf(inOp, Math.round(o * 100));
        btnUngroup.disabled = !sel.some(n => n.kind === 'group');
        btnUnite.style.display = AI.pathops ? '' : 'none';
        btnUnite.disabled = !(AI.pathops && sel.filter(n => n.kind === 'path').length >= 2);
      }
    }
  });
})();

/* ====================================================================== */
/* 2) ARTBOARDS (order 600)                                                */
/* ====================================================================== */
(function registerArtboards() {
  let listEl = null, btnDel = null;

  function findAb(id) { return AI.doc ? AI.doc.artboards.find(a => a.id === id) : null; }

  function activate(id) {
    if (!AI.doc || AI.doc.activeArtboardId === id) { AI.canvas.fitArtboard(id); return; }
    AI.doc.activeArtboardId = id;
    AI.model.touch();
    AI.canvas.fitArtboard(id);
  }

  function startRename(span, id) {
    const ab = findAb(id); if (!ab) return;
    const input = el('input', { type: 'text', class: 'ai-input', value: ab.name, style: { width: '96px' } });
    ['pointerdown', 'click', 'dblclick'].forEach(ev => input.addEventListener(ev, e => e.stopPropagation()));
    span.textContent = '';
    span.append(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      const ab2 = findAb(id);
      const name = input.value.trim();
      if (apply && ab2 && name && name !== ab2.name) {
        ab2.name = name;
        AI.model.touch();
        AI.commit('Rename Artboard');
      } else refreshList();
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') finish(false);
    });
  }

  function abOptions(id) {
    const ab = findAb(id); if (!ab) return;
    const r2 = (v) => Math.round(v * 100) / 100;
    AI.ui.prompt('Artboard Options', [
      { key: 'name', label: 'Name', type: 'text', value: ab.name },
      { key: 'x', label: 'X', type: 'number', value: r2(ab.x), unit: 'px' },
      { key: 'y', label: 'Y', type: 'number', value: r2(ab.y), unit: 'px' },
      { key: 'w', label: 'Width', type: 'number', value: r2(ab.w), min: 1, unit: 'px' },
      { key: 'h', label: 'Height', type: 'number', value: r2(ab.h), min: 1, unit: 'px' }
    ]).then(vals => {
      if (!vals) return;
      const ab2 = findAb(id); if (!ab2) return;
      if (String(vals.name).trim()) ab2.name = String(vals.name).trim();
      ab2.x = vals.x; ab2.y = vals.y;
      ab2.w = Math.max(1, vals.w); ab2.h = Math.max(1, vals.h);
      AI.model.touch();
      AI.commit('Artboard Options');
    });
  }

  function newAb() {
    const ab = AI.model.addArtboard();
    AI.commit('New Artboard');
    AI.canvas.fitArtboard(ab.id);
  }
  function dupAb() {
    const src = AI.model.activeArtboard(); if (!src) return;
    const ab = AI.model.addArtboard({ name: src.name + ' copy', y: src.y, w: src.w, h: src.h });
    AI.commit('Duplicate Artboard');
    AI.canvas.fitArtboard(ab.id);
  }
  function delAb() {
    if (!AI.doc || AI.doc.artboards.length <= 1) return;
    AI.model.removeArtboard(AI.doc.activeArtboardId);
    AI.commit('Delete Artboard');
  }

  function refreshList() {
    if (!listEl || !AI.doc) return;
    listEl.textContent = '';
    for (const ab of AI.doc.artboards) {
      const name = el('span', { class: 'misc-name' }, ab.name);
      const dim = el('span', { class: 'misc-dim' }, fmt(ab.w, 0) + ' × ' + fmt(ab.h, 0));
      const row = el('div', { class: 'row-item' + (ab.id === AI.doc.activeArtboardId ? ' selected' : '') }, name, dim);
      row.addEventListener('click', () => activate(ab.id));
      row.addEventListener('dblclick', () => abOptions(ab.id));
      name.addEventListener('dblclick', (e) => { e.stopPropagation(); startRename(name, ab.id); });
      listEl.append(row);
    }
    if (btnDel) btnDel.disabled = AI.doc.artboards.length <= 1;
  }

  AI.panels.register({
    id: 'artboards', title: 'Artboards', order: 600,
    build(body) {
      listEl = el('div', { class: 'row-list misc-list' });
      const btnNew = iconBtn('New Artboard', IC_PLUS, newAb);
      const btnDup = iconBtn('Duplicate Artboard', IC_DUP, dupAb);
      btnDel = iconBtn('Delete Artboard', IC_TRASH, delAb);
      body.append(listEl, el('div', { class: 'ai-row', style: { justifyContent: 'flex-end', marginTop: '6px' } },
        btnNew, btnDup, btnDel));
    },
    refresh: refreshList,
    menuItems: () => [
      { label: 'New Artboard', click: newAb },
      { label: 'Duplicate Artboard', click: dupAb },
      { label: 'Delete Artboard', disabled: !AI.doc || AI.doc.artboards.length <= 1, click: delAb },
      null,
      { label: 'Artboard Options…', disabled: !AI.doc, click: () => abOptions(AI.doc.activeArtboardId) }
    ]
  });
})();

/* ====================================================================== */
/* 3) HISTORY (order 610)                                                  */
/* ====================================================================== */
(function registerHistory() {
  let listEl = null;

  function refreshList() {
    if (!listEl) return;
    listEl.textContent = '';
    const entries = AI.history.entries();
    const pos = AI.history.position();
    entries.forEach((label, i) => {
      const row = el('div', {
        class: 'row-item' + (i === pos ? ' selected' : '') + (i > pos ? ' misc-hist-redo' : ''),
        title: label
      },
        el('span', { class: 'misc-hist-idx' }, String(i + 1)),
        el('span', { class: 'misc-name' }, label));
      row.addEventListener('click', () => AI.history.jump(i));
      listEl.append(row);
    });
    const cur = listEl.children[pos];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  AI.panels.register({
    id: 'history', title: 'History', order: 610,
    build(body) {
      listEl = el('div', { class: 'row-list misc-list' });
      body.append(listEl);
    },
    refresh: refreshList,
    menuItems: () => [
      { label: 'Step Backward', disabled: !AI.history.canUndo(), click: () => AI.history.undo() },
      { label: 'Step Forward', disabled: !AI.history.canRedo(), click: () => AI.history.redo() }
    ]
  });
})();

/* ====================================================================== */
/* 4) NAVIGATOR (order 620)                                                */
/* ====================================================================== */
(function registerNavigator() {
  const W = 200, H = 130, ZMIN = 0.02, ZMAX = 8;
  let boxEl = null, imgEl = null, rectEl = null, slider = null, pctEl = null;
  let map = null;
  let dirty = false, timer = null, lastGen = 0;

  function computeMap() {
    if (!AI.doc || !AI.doc.artboards.length) return null;
    let b = null;
    for (const a of AI.doc.artboards) b = AI.geom.boundsUnion(b, { x: a.x, y: a.y, w: a.w, h: a.h });
    if (!b || b.w <= 0 || b.h <= 0) return null;
    const scale = Math.min(W / b.w, H / b.h);
    return { box: b, scale, offX: (W - b.w * scale) / 2, offY: (H - b.h * scale) / 2 };
  }

  function genPreview() {
    dirty = false;
    if (!imgEl || !AI.doc) return;
    lastGen = Date.now();
    map = computeMap();
    if (!map) return;
    imgEl.style.left = map.offX + 'px';
    imgEl.style.top = map.offY + 'px';
    imgEl.style.width = (map.box.w * map.scale) + 'px';
    imgEl.style.height = (map.box.h * map.scale) + 'px';
    try {
      imgEl.src = 'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(AI.canvas.renderToSVGString({ background: '#ffffff' }));
    } catch (err) { console.error('[misc] navigator preview failed', err); }
    updateRect();
  }

  /* throttled regeneration: at most one render per 500ms */
  function requestPreview() {
    dirty = true;
    if (timer) return;
    const wait = Math.max(0, 500 - (Date.now() - lastGen));
    timer = setTimeout(() => { timer = null; if (dirty) genPreview(); }, wait);
  }

  function updateRect() {
    if (!rectEl || !AI.doc || !AI.canvas.viewport) return;
    map = map || computeMap();
    if (!map) { rectEl.style.display = 'none'; return; }
    const r = AI.canvas.docRectOfViewport();
    rectEl.style.display = '';
    rectEl.style.left = (map.offX + (r.x - map.box.x) * map.scale) + 'px';
    rectEl.style.top = (map.offY + (r.y - map.box.y) * map.scale) + 'px';
    rectEl.style.width = Math.max(2, r.w * map.scale) + 'px';
    rectEl.style.height = Math.max(2, r.h * map.scale) + 'px';
  }

  function sliderFromZoom() {
    if (!slider) return;
    const v = Math.log(AI.util.clamp(AI.canvas.zoom, ZMIN, ZMAX) / ZMIN) / Math.log(ZMAX / ZMIN);
    slider.value = String(Math.round(v * 1000));
    if (pctEl) pctEl.textContent = Math.round(AI.canvas.zoom * 100) + '%';
  }
  function zoomFromSlider() {
    AI.canvas.setZoom(ZMIN * Math.pow(ZMAX / ZMIN, (+slider.value) / 1000));
  }

  function centerAt(ev) {
    if (!map) return;
    const r = boxEl.getBoundingClientRect();
    const docX = (ev.clientX - r.left - map.offX) / map.scale + map.box.x;
    const docY = (ev.clientY - r.top - map.offY) / map.scale + map.box.y;
    const vr = AI.canvas.viewport.getBoundingClientRect();
    AI.canvas.setPan(vr.width / 2 - docX * AI.canvas.zoom, vr.height / 2 - docY * AI.canvas.zoom);
  }

  AI.panels.register({
    id: 'navigator', title: 'Navigator', order: 620,
    build(body) {
      imgEl = el('img', { class: 'misc-nav-img', alt: '' });
      rectEl = el('div', { class: 'misc-nav-rect' });
      boxEl = el('div', { class: 'misc-nav-box' }, imgEl, rectEl);
      boxEl.addEventListener('pointerdown', (e) => {
        if (!AI.doc) return;
        map = map || computeMap();
        if (!map) return;
        e.preventDefault();
        boxEl.setPointerCapture(e.pointerId);
        centerAt(e);
        const move = (ev) => centerAt(ev);
        const up = () => {
          boxEl.removeEventListener('pointermove', move);
          boxEl.removeEventListener('pointerup', up);
          boxEl.removeEventListener('pointercancel', up);
        };
        boxEl.addEventListener('pointermove', move);
        boxEl.addEventListener('pointerup', up);
        boxEl.addEventListener('pointercancel', up);
      });
      slider = el('input', { type: 'range', min: 0, max: 1000, step: 1, style: { flex: '1', minWidth: '0' } });
      slider.addEventListener('input', zoomFromSlider);
      const minus = iconBtn('Zoom Out', IC_MINUS, () => AI.canvas.setZoom(AI.canvas.zoom / 1.5));
      const plus = iconBtn('Zoom In', IC_PLUS, () => AI.canvas.setZoom(AI.canvas.zoom * 1.5));
      pctEl = el('span', { class: 'misc-dim', style: { minWidth: '36px', textAlign: 'right' } }, '100%');
      body.append(boxEl, el('div', { class: 'ai-row' }, minus, slider, plus, pctEl));

      AI.on('view:changed', () => { updateRect(); sliderFromZoom(); });
      AI.on('app:ready', () => { genPreview(); sliderFromZoom(); });
    },
    refresh() { requestPreview(); updateRect(); }
  });
})();

/* ====================================================================== */
/* 5) INFO (order 630)                                                     */
/* ====================================================================== */
(function registerInfo() {
  let xEl, yEl, sxEl, syEl, wEl, hEl, fillEl, strokeEl;
  let lastPt = null, raf = false, attached = false;

  function schedule() {
    if (raf) return;
    raf = true;
    requestAnimationFrame(() => { raf = false; update(); });
  }
  function update() {
    if (!xEl) return;
    xEl.textContent = lastPt ? fmt(lastPt.x, 2) : '—';
    yEl.textContent = lastPt ? fmt(lastPt.y, 2) : '—';
    const b = AI.doc ? AI.selection.bounds() : null;
    sxEl.textContent = b ? fmt(b.x, 2) : '—';
    syEl.textContent = b ? fmt(b.y, 2) : '—';
    wEl.textContent = b ? fmt(b.w, 2) : '—';
    hEl.textContent = b ? fmt(b.h, 2) : '—';
    fillEl.textContent = paintLabel(AI.state.fill);
    strokeEl.textContent = paintLabel(AI.state.stroke);
  }
  function attach() {
    if (attached || !AI.canvas.viewport) return;
    attached = true;
    AI.canvas.viewport.addEventListener('pointermove', (e) => {
      lastPt = AI.canvas.eventPoint(e);
      schedule();
    });
  }
  function cell(label, v) {
    return el('div', { class: 'ai-row', style: { margin: '2px 0' } },
      el('span', { class: 'ai-label', style: { minWidth: '38px' } }, label), v);
  }

  AI.panels.register({
    id: 'info', title: 'Info', order: 630,
    build(body) {
      const val = () => el('span', { class: 'misc-val' }, '—');
      xEl = val(); yEl = val(); sxEl = val(); syEl = val();
      wEl = val(); hEl = val(); fillEl = val(); strokeEl = val();
      body.append(el('div', { class: 'ai-grid misc-info-grid' },
        cell('X', xEl), cell('Y', yEl),
        cell('Sel X', sxEl), cell('Sel Y', syEl),
        cell('W', wEl), cell('H', hEl),
        cell('Fill', fillEl), cell('Stroke', strokeEl)
      ));
      attach();
      if (!attached) AI.on('app:ready', attach);
      AI.on('color:changed', schedule);
    },
    refresh: update
  });
})();

/* ====================================================================== */
/* 6) LINKS (order 640)                                                    */
/* ====================================================================== */
(function registerLinks() {
  let listEl = null, emptyEl = null;

  function imageNodes() {
    const out = [];
    if (AI.doc) AI.model.walk(n => { if (n.kind === 'image') out.push(n); });
    return out;
  }

  function relink(id) {
    const inp = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    document.body.append(inp);
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const href = String(reader.result);
        const probe = new Image();
        probe.onload = () => {
          const node = AI.model.byId(id); /* re-fetch: async across possible commits */
          if (!node || node.kind !== 'image') return;
          node.href = href;
          node.name = file.name;
          /* keep placed w/h so layout is preserved; adopt natural size if unset */
          if (!node.w || !node.h) {
            node.w = probe.naturalWidth || 100;
            node.h = probe.naturalHeight || 100;
          }
          AI.model.touch();
          AI.commit('Relink Image');
          AI.ui.toast('Relinked ' + file.name);
        };
        probe.onerror = () => AI.ui.toast('Could not read image file');
        probe.src = href;
      };
      reader.readAsDataURL(file);
    });
    inp.click();
  }

  function goTo(id) {
    const node = AI.model.byId(id);
    if (!node) return;
    AI.selection.set(node);
    const b = AI.model.bounds(node);
    if (b) AI.canvas.fitBounds(b, 80);
  }

  function del(id) {
    const node = AI.model.byId(id);
    if (!node) return;
    AI.selection.remove(node);
    AI.model.remove(node);
    AI.commit('Delete Image');
  }

  function sizeLabel(href) {
    const kb = (String(href || '').length * 0.75) / 1024;
    return kb >= 1024 ? fmt(kb / 1024, 1) + ' MB' : fmt(kb, 1) + ' KB';
  }

  function refreshList() {
    if (!listEl) return;
    listEl.textContent = '';
    const imgs = imageNodes();
    emptyEl.style.display = imgs.length ? 'none' : '';
    for (const n of imgs) {
      const thumb = el('img', { class: 'misc-links-thumb', alt: '' });
      if (n.href) thumb.src = n.href;
      const row = el('div', { class: 'row-item' + (AI.selection.has(n.id) ? ' selected' : '') },
        thumb,
        el('span', { class: 'misc-name', title: n.name || '<Image>' }, n.name || '<Image>'),
        el('span', { class: 'misc-dim' }, sizeLabel(n.href)),
        iconBtn('Relink…', IC_RELINK, (e) => { e.stopPropagation(); relink(n.id); }),
        iconBtn('Go to Link', IC_GOTO, (e) => { e.stopPropagation(); goTo(n.id); }),
        iconBtn('Delete', IC_TRASH, (e) => { e.stopPropagation(); del(n.id); })
      );
      row.addEventListener('click', () => AI.selection.set(n.id));
      listEl.append(row);
    }
  }

  AI.panels.register({
    id: 'links', title: 'Links', order: 640,
    build(body) {
      listEl = el('div', { class: 'row-list misc-list' });
      emptyEl = el('div', { class: 'misc-dim', style: { padding: '4px 2px' } }, 'No linked images.');
      body.append(listEl, emptyEl);
    },
    refresh: refreshList
  });
})();

})();
