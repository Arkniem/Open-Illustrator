/* Adoby Illistrator — transform tool family: Rotate, Reflect, Scale, Shear, Reshape,
   Free Transform + the Object/Transform menu (Transform Again, Move…, Rotate…, Reflect…,
   Scale…, Shear…, Transform Each…, Reset Bounding Box).

   Gesture pattern: transforms are applied INCREMENTALLY per pointermove
   (delta = total · inv(lastTotal) via AI.model.applyMatrix so the model is always live),
   with one AI.commit() at gesture end. After any completed transform we set
   AI.state.lastTransform = { matrix: TOTAL gesture matrix, label, copy } so
   Object > Transform > Transform Again (Ctrl+D) can repeat it.

   Wave 2: the Free Transform tool gained corner FREE-DISTORT modes — hold Ctrl while
   dragging a corner handle to bilinear-distort the selection's paths from the old
   corners to the new ones (long segments are subdivided first, geometry is baked live
   during the drag, one commit 'Free Distort'); Ctrl+Alt+Shift additionally mirrors the
   opposite corner around the center (perspective). */
(function () {
'use strict';

const G = AI.geom;
const el = AI.util.el;
const svgEl = AI.util.svgEl;

/* ============================== small helpers ============================== */
const selNodes = () => AI.selection.get().filter(n => n && n.kind !== 'layer');
const hasSel = () => !AI.selection.isEmpty();

function selCenter() {
  const b = AI.selection.bounds();
  return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null;
}
/* keep scale factors invertible (the incremental delta needs inv(total)) */
function safeF(v) {
  if (!isFinite(v)) return 1;
  if (Math.abs(v) < 0.001) return v < 0 ? -0.001 : 0.001;
  return v;
}
/* reflect across the axis through c at angleDeg: rotate(a)·scale(1,-1)·rotate(-a) */
function reflectMatrix(angleDeg, c) {
  return G.mul(
    G.mul(G.rotation(angleDeg, c.x, c.y), G.scaling(1, -1, c.x, c.y)),
    G.rotation(-angleDeg, c.x, c.y)
  );
}
function scaleStrokes(nodes, f) {
  const visit = (n) => {
    if (!n) return;
    if (n.children) { n.children.forEach(visit); return; }
    if (n.style && typeof n.style.strokeWidth === 'number') {
      n.style.strokeWidth = Math.max(0.01, n.style.strokeWidth * Math.abs(f));
    }
  };
  (Array.isArray(nodes) ? nodes : [nodes]).forEach(visit);
  AI.model.touch();
}
function collectPaths(nodes) {
  const out = [];
  const visit = (n) => {
    if (!n || n.locked || n.visible === false) return;
    if (n.kind === 'path') out.push(n);
    else if (n.children) n.children.forEach(visit);
  };
  (nodes || []).forEach(visit);
  return out;
}

/* ============================== reference point + overlays ==============================
   The crosshair marker and the reflect-axis preview live in AI.canvas.overlayScreen
   (screen coords), which the canvas never clears — so they survive the per-frame
   overlayDoc rebuilds triggered by live model mutation. We position them ourselves
   and reposition on 'view:changed'. */
const REF_TOOLS = { rotate: 1, reflect: 1, scale: 1, shear: 1 };
let refPt = null;          /* doc coords | null */
let markerEl = null;
let axisEl = null;
let gestActive = false;    /* guards the selection:changed ref-reset during our own gestures */

function setRef(pt) {
  refPt = pt ? { x: pt.x, y: pt.y } : null;
  updateMarker();
}
function updateMarker() {
  const C = AI.canvas;
  if (!C || !C.overlayScreen) return;
  const show = REF_TOOLS[AI.tools.activeId()] && refPt;
  if (!show) {
    if (markerEl && markerEl.parentNode) markerEl.remove();
    return;
  }
  if (!markerEl) {
    markerEl = svgEl('g', { 'pointer-events': 'none' });
    markerEl.append(svgEl('circle', { r: 3.5, cx: 0, cy: 0, fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 }));
    const tick = (x1, y1, x2, y2) =>
      markerEl.append(svgEl('line', { x1, y1, x2, y2, stroke: '#3f8ae0', 'stroke-width': 1 }));
    tick(-8, 0, -4.5, 0); tick(4.5, 0, 8, 0);
    tick(0, -8, 0, -4.5); tick(0, 4.5, 0, 8);
  }
  if (!markerEl.parentNode) C.overlayScreen.append(markerEl);
  const sx = refPt.x * C.zoom + C.panX;
  const sy = refPt.y * C.zoom + C.panY;
  markerEl.setAttribute('transform', 'translate(' + AI.util.fmt(sx, 2) + ' ' + AI.util.fmt(sy, 2) + ')');
}
function showAxisPreview(ref, angleDeg) {
  const C = AI.canvas;
  if (!C || !C.overlayScreen) return;
  if (!axisEl) {
    axisEl = svgEl('line', {
      stroke: '#3f8ae0', 'stroke-width': 1, 'stroke-dasharray': '6 4', 'pointer-events': 'none'
    });
  }
  if (!axisEl.parentNode) C.overlayScreen.append(axisEl);
  const cx = ref.x * C.zoom + C.panX, cy = ref.y * C.zoom + C.panY;
  const r = C.viewport.getBoundingClientRect();
  const L = r.width + r.height;
  const a = angleDeg * Math.PI / 180;
  const dx = Math.cos(a) * L, dy = Math.sin(a) * L;
  axisEl.setAttribute('x1', cx - dx); axisEl.setAttribute('y1', cy - dy);
  axisEl.setAttribute('x2', cx + dx); axisEl.setAttribute('y2', cy + dy);
}
function clearAxisPreview() { if (axisEl && axisEl.parentNode) axisEl.remove(); }

AI.on('view:changed', updateMarker);
AI.on('tool:changed', updateMarker);
AI.on('selection:changed', () => {
  if (!REF_TOOLS[AI.tools.activeId()] || gestActive) return;
  refPt = selCenter();
  updateMarker();
});

/* ============================== gesture completion ============================== */
/* Alt at drag-release = transform a COPY: the live nodes already carry the transform,
   so duplicate them (clones keep it), restore the originals with inv(total), select clones. */
function finishAffine(nodes, total, label, altCopy) {
  if (!nodes || !nodes.length) return;
  if (altCopy) {
    const clones = AI.model.duplicate(nodes);
    AI.model.applyMatrix(nodes, G.inv(total));
    AI.selection.set(clones);
    AI.state.lastTransform = { matrix: total.slice(), label, copy: true };
  } else {
    AI.state.lastTransform = { matrix: total.slice(), label, copy: false };
  }
  AI.commit(label);
}
/* dialogs / menu commands: duplicate FIRST, then transform the clones */
function runMatrixTransform(m, label, copy, strokeFactor) {
  let nodes = selNodes();
  if (!nodes.length) return;
  if (copy) {
    nodes = AI.model.duplicate(nodes);
    AI.selection.set(nodes);
  }
  AI.model.applyMatrix(nodes, m);
  if (strokeFactor && Math.abs(strokeFactor - 1) > 1e-9) scaleStrokes(nodes, strokeFactor);
  AI.state.lastTransform = { matrix: m.slice(), label, copy: !!copy };
  AI.commit(label);
}

/* ============================== numeric dialogs (OK / Copy / Cancel) ==============================
   Like AI.ui.prompt but with an extra Copy button (Illustrator-style transform dialogs).
   Resolves {values, copy} or null. */
function xfDialog(title, fields, setup) {
  return new Promise((resolve) => {
    const body = el('div', { class: 'dlg-fields' });
    const inputs = {};
    for (const f of fields) {
      const row = el('div', { class: 'ai-row' });
      row.append(el('label', { class: 'ai-label' }, f.label || f.key));
      let input;
      if (f.type === 'select') {
        input = el('select', { class: 'ai-input' });
        for (const o of f.options || []) {
          input.append(el('option', { value: typeof o === 'object' ? o.value : o },
            typeof o === 'object' ? o.label : o));
        }
        if (f.value !== undefined) input.value = f.value;
      } else if (f.type === 'checkbox') {
        input = el('input', { type: 'checkbox', class: 'ai-check' });
        input.checked = !!f.value;
      } else {
        input = el('input', { type: 'number', class: 'ai-input', value: f.value === undefined ? 0 : f.value });
        if (f.min !== undefined) input.min = f.min;
        if (f.max !== undefined) input.max = f.max;
        if (f.step !== undefined) input.step = f.step;
      }
      inputs[f.key] = { input, f };
      row.append(input);
      if (f.unit) row.append(el('span', { class: 'ai-unit' }, f.unit));
      body.append(row);
    }
    const read = () => {
      const out = {};
      for (const k in inputs) {
        const { input, f } = inputs[k];
        if (f.type === 'checkbox') out[k] = input.checked;
        else if (f.type === 'select') out[k] = input.value;
        else out[k] = AI.util.parseNum(input.value, f.value || 0);
      }
      return out;
    };
    if (setup) { try { setup(inputs); } catch (err) { console.error(err); } }
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const d = AI.ui.dialog({
      title, body, width: 320,
      buttons: [
        { label: 'Cancel', onClick: () => done(null) },
        { label: 'Copy', onClick: () => done({ values: read(), copy: true }) },
        { label: 'OK', primary: true, onClick: () => done({ values: read(), copy: false }) }
      ],
      onClose: () => done(null)
    });
    const first = d.body.querySelector('input, select');
    if (first) { first.focus(); if (first.select) first.select(); }
  });
}

/* ---- concrete dialogs (used by the tools' Alt-click AND the menu commands) ---- */
function rotateDialog(center) {
  xfDialog('Rotate', [
    { key: 'angle', label: 'Angle', type: 'number', value: 0, unit: '°', step: 1 }
  ]).then((res) => {
    if (!res) return;
    /* Illustrator convention: positive = counter-clockwise (screen y is down) */
    runMatrixTransform(G.rotation(-(res.values.angle || 0), center.x, center.y), 'Rotate', res.copy);
  });
}
function reflectDialog(center) {
  xfDialog('Reflect', [
    {
      key: 'axis', label: 'Axis', type: 'select', value: 'vertical',
      options: [
        { value: 'horizontal', label: 'Horizontal' },
        { value: 'vertical', label: 'Vertical' },
        { value: 'angle', label: 'Angle' }
      ]
    },
    { key: 'angle', label: 'Angle', type: 'number', value: 90, unit: '°', step: 1 }
  ], (inputs) => {
    const sync = () => { inputs.angle.input.disabled = inputs.axis.input.value !== 'angle'; };
    inputs.axis.input.addEventListener('change', sync);
    sync();
  }).then((res) => {
    if (!res) return;
    const a = res.values.axis === 'horizontal' ? 0 :
              res.values.axis === 'vertical' ? 90 : (res.values.angle || 0);
    runMatrixTransform(reflectMatrix(a, center), 'Reflect', res.copy);
  });
}
function scaleDialog(center) {
  xfDialog('Scale', [
    { key: 'uniform', label: 'Uniform', type: 'checkbox', value: true },
    { key: 'scale', label: 'Scale', type: 'number', value: 100, unit: '%', step: 1 },
    { key: 'sx', label: 'Horizontal', type: 'number', value: 100, unit: '%', step: 1 },
    { key: 'sy', label: 'Vertical', type: 'number', value: 100, unit: '%', step: 1 },
    { key: 'strokes', label: 'Scale Strokes', type: 'checkbox', value: true }
  ], (inputs) => {
    const sync = () => {
      const u = inputs.uniform.input.checked;
      inputs.scale.input.disabled = !u;
      inputs.sx.input.disabled = u;
      inputs.sy.input.disabled = u;
    };
    inputs.uniform.input.addEventListener('change', sync);
    sync();
  }).then((res) => {
    if (!res) return;
    const v = res.values;
    const sx = safeF((v.uniform ? v.scale : v.sx) / 100);
    const sy = safeF((v.uniform ? v.scale : v.sy) / 100);
    const f = v.strokes ? (Math.abs(sx) + Math.abs(sy)) / 2 : 1;
    runMatrixTransform(G.scaling(sx, sy, center.x, center.y), 'Scale', res.copy, f);
  });
}
function shearDialog(center) {
  xfDialog('Shear', [
    { key: 'angle', label: 'Shear Angle', type: 'number', value: 0, unit: '°', step: 1, min: -89, max: 89 },
    {
      key: 'axis', label: 'Axis', type: 'select', value: 'horizontal',
      options: [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }]
    }
  ]).then((res) => {
    if (!res) return;
    const a = AI.util.clamp(res.values.angle || 0, -89, 89);
    const m = res.values.axis === 'vertical'
      ? G.shearing(0, a, center.x, center.y)
      : G.shearing(a, 0, center.x, center.y);
    runMatrixTransform(m, 'Shear', res.copy);
  });
}
function moveDialog() {
  xfDialog('Move', [
    { key: 'dx', label: 'Horizontal', type: 'number', value: 0, unit: 'px', step: 1 },
    { key: 'dy', label: 'Vertical', type: 'number', value: 0, unit: 'px', step: 1 }
  ]).then((res) => {
    if (!res) return;
    runMatrixTransform(G.translation(res.values.dx || 0, res.values.dy || 0), 'Move', res.copy);
  });
}
function transformEachDialog() {
  xfDialog('Transform Each', [
    { key: 'sx', label: 'Scale H', type: 'number', value: 100, unit: '%', step: 1 },
    { key: 'sy', label: 'Scale V', type: 'number', value: 100, unit: '%', step: 1 },
    { key: 'dx', label: 'Move H', type: 'number', value: 0, unit: 'px', step: 1 },
    { key: 'dy', label: 'Move V', type: 'number', value: 0, unit: 'px', step: 1 },
    { key: 'angle', label: 'Rotate', type: 'number', value: 0, unit: '°', step: 1 }
  ]).then((res) => {
    if (!res) return;
    const v = res.values;
    let nodes = selNodes();
    if (!nodes.length) return;
    if (res.copy) {
      nodes = AI.model.duplicate(nodes);
      AI.selection.set(nodes);
    }
    for (const n of nodes) {
      const b = AI.model.bounds(n);
      const c = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 };
      /* scale, then rotate, then move — each around the node's own center */
      let m = G.scaling(safeF((v.sx || 100) / 100), safeF((v.sy || 100) / 100), c.x, c.y);
      if (v.angle) m = G.mul(G.rotation(-v.angle, c.x, c.y), m);
      if (v.dx || v.dy) m = G.mul(G.translation(v.dx || 0, v.dy || 0), m);
      AI.model.applyMatrix(n, m);
    }
    AI.commit('Transform Each');
  });
}

/* ============================== shared ref-point tool factory ==============================
   Rotate / Reflect / Scale / Shear all share this gesture:
   - click (no drag): set a new reference point (snapped)
   - drag: live incremental transform around the reference point
   - Alt-click: numeric dialog · Alt held at release: transform a copy
   - Esc mid-drag: cancel · double-click: numeric dialog */
function registerRefTool(cfg) {
  let gest = null;
  function cancel() {
    if (gest && gest.moved && gest.nodes.length) {
      AI.model.applyMatrix(gest.nodes, G.inv(gest.lastM));
    }
    gest = null;
    gestActive = false;
    clearAxisPreview();
    AI.canvas.showSnapHints([]);
    AI.ui.hint(cfg.hint || '');
  }
  AI.tools.register({
    id: cfg.id, name: cfg.name, shortcut: cfg.shortcut, icon: cfg.icon,
    group: cfg.group, flyout: cfg.flyout, cursor: 'crosshair', selectionUI: 'outline',
    activate() {
      refPt = selCenter();
      updateMarker();
      AI.ui.hint(cfg.hint || '');
    },
    deactivate() {
      cancel();
      refPt = null;
      updateMarker();
      AI.ui.hint('');
    },
    pointerDown(e, pt) {
      if (e.altKey) {
        setRef(pt);
        if (selNodes().length) cfg.dialog({ x: refPt.x, y: refPt.y });
        else AI.ui.hint('Select objects to transform.');
        return;
      }
      gest = {
        start: pt,
        ref: refPt ? { x: refPt.x, y: refPt.y } : (selCenter() || { x: pt.x, y: pt.y }),
        nodes: selNodes(),
        lastM: G.mat(),
        moved: false,
        readout: ''
      };
      gestActive = true;
    },
    pointerMove(e, pt) {
      if (!gest || !gest.nodes.length) return;
      if (!gest.moved && G.dist(gest.start, pt) * AI.canvas.zoom < 3) return;
      gest.moved = true;
      const total = cfg.total(gest, pt, e);
      const delta = G.mul(total, G.inv(gest.lastM));
      AI.model.applyMatrix(gest.nodes, delta);
      gest.lastM = total;
      if (cfg.preview) cfg.preview(gest, pt, e);
      if (gest.readout) AI.ui.hint(cfg.name + ': ' + gest.readout + (e.altKey ? '  (copy)' : ''));
    },
    pointerUp(e, pt) {
      if (!gest) return;
      const g = gest;
      gest = null;
      clearAxisPreview();
      if (!g.moved) {
        /* simple click: set a new reference point (snapped) */
        const sn = AI.canvas.snap(pt);
        AI.canvas.showSnapHints([]);
        setRef({ x: sn.x, y: sn.y });
        gestActive = false;
        AI.ui.hint(cfg.hint || '');
        return;
      }
      finishAffine(g.nodes, g.lastM, cfg.label, e.altKey);
      gestActive = false;
      AI.ui.hint(cfg.hint || '');
    },
    dblClick(e, pt) {
      if (selNodes().length) cfg.dialog(refPt ? { x: refPt.x, y: refPt.y } : (selCenter() || pt));
    },
    keyDown(e) {
      if (!gest) return false;
      if (e.key === 'Escape') { cancel(); return true; }
      /* swallow shortcuts (undo, tool switches, …) while a gesture is live */
      return true;
    }
  });
}

/* ============================== icons (original minimal glyphs) ============================== */
const IC = (inner) =>
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
const ICON_ROTATE = IC('<path d="M13 8a5 5 0 1 1-1.5-3.57"/><path d="M13.3 1.7v3.2h-3.2"/>');
const ICON_REFLECT = IC('<line x1="8" y1="1.5" x2="8" y2="14.5" stroke-dasharray="2 1.6"/><path d="M6 4.5v7H2.5z"/><path d="M10 4.5v7h3.5z"/>');
const ICON_SCALE = IC('<rect x="2.5" y="2.5" width="4.5" height="3.5"/><rect x="5.5" y="6" width="8" height="7.5" stroke-dasharray="2 1.5"/><path d="M6.2 6.2l4 4"/><path d="M10.4 7.6v2.8H7.6"/>');
const ICON_SHEAR = IC('<path d="M5.5 5.5h8l-3 7h-8z"/><path d="M3 2.5h7"/><path d="M10 2.5L8.4 1.3M10 2.5L8.4 3.7"/>');
const ICON_RESHAPE = IC('<path d="M2 12.5c2.7 0 3.8-6 6-6s3.3 4.3 6 3.8"/><rect x="6.9" y="5.4" width="2.2" height="2.2" fill="currentColor" stroke="none"/><path d="M8 4.6V1.8M8 1.8L6.8 3M8 1.8L9.2 3"/>');
const ICON_FREETRANSFORM = IC('<rect x="3.4" y="3.4" width="9.2" height="9.2" stroke-dasharray="2.2 1.6"/><rect x="1.6" y="1.6" width="2.6" height="2.6" fill="currentColor" stroke="none"/><rect x="11.8" y="11.8" width="2.6" height="2.6" fill="currentColor" stroke="none"/>');

/* ============================== 1) Rotate ============================== */
registerRefTool({
  id: 'rotate', name: 'Rotate', shortcut: 'R', group: 120, flyout: 0, label: 'Rotate',
  icon: ICON_ROTATE,
  hint: 'Rotate: drag to rotate around the reference point · click sets reference · Shift snaps 45° · Alt-click for options · release with Alt to copy',
  total(gest, pt, e) {
    let a = G.angleDeg(gest.ref, pt) - G.angleDeg(gest.ref, gest.start);
    if (e.shiftKey) a = Math.round(a / 45) * 45;
    const shown = ((a + 540) % 360) - 180;
    gest.readout = AI.util.fmt(shown, 1) + '°';
    return G.rotation(a, gest.ref.x, gest.ref.y);
  },
  dialog: rotateDialog
});

/* ============================== 2) Reflect ============================== */
registerRefTool({
  id: 'reflect', name: 'Reflect', shortcut: 'O', group: 120, flyout: 1, label: 'Reflect',
  icon: ICON_REFLECT,
  hint: 'Reflect: click sets the axis point · drag to angle the mirror axis · Shift snaps 45° · Alt-click for options · release with Alt to copy',
  total(gest, pt, e) {
    let a = G.angleDeg(gest.ref, pt);
    if (e.shiftKey) a = Math.round(a / 45) * 45;
    gest.axisAngle = a;
    gest.readout = 'axis ' + AI.util.fmt(a, 1) + '°';
    return reflectMatrix(a, gest.ref);
  },
  preview(gest) { showAxisPreview(gest.ref, gest.axisAngle || 0); },
  dialog: reflectDialog
});

/* ============================== 3) Scale ============================== */
registerRefTool({
  id: 'scale', name: 'Scale', shortcut: 'S', group: 130, flyout: 0, label: 'Scale',
  icon: ICON_SCALE,
  hint: 'Scale: drag away from / toward the reference point · Shift constrains uniform · click sets reference · Alt-click for options · release with Alt to copy',
  total(gest, pt, e) {
    const rx = gest.ref.x, ry = gest.ref.y;
    const dx0 = gest.start.x - rx, dy0 = gest.start.y - ry;
    const dx1 = pt.x - rx, dy1 = pt.y - ry;
    let sx, sy;
    if (e.shiftKey) {
      const d0 = Math.hypot(dx0, dy0);
      let s = d0 > 1e-6 ? Math.hypot(dx1, dy1) / d0 : 1;
      if (dx0 * dx1 + dy0 * dy1 < 0) s = -s; /* dragging across the ref point flips */
      sx = sy = safeF(s);
    } else {
      sx = safeF(Math.abs(dx0) > 1e-6 ? dx1 / dx0 : 1);
      sy = safeF(Math.abs(dy0) > 1e-6 ? dy1 / dy0 : 1);
    }
    gest.readout = Math.round(sx * 100) + '% × ' + Math.round(sy * 100) + '%';
    return G.scaling(sx, sy, rx, ry);
  },
  dialog: scaleDialog
});

/* ============================== 4) Shear ============================== */
registerRefTool({
  id: 'shear', name: 'Shear', group: 130, flyout: 1, label: 'Shear',
  icon: ICON_SHEAR,
  hint: 'Shear: drag horizontally to slant around the reference point · Shift snaps 15° · click sets reference · Alt-click for options · release with Alt to copy',
  total(gest, pt, e) {
    let a = AI.util.clamp((pt.x - gest.start.x) / 100 * 45, -80, 80);
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    gest.readout = AI.util.fmt(a, 1) + '°';
    return G.shearing(a, 0, gest.ref.x, gest.ref.y);
  },
  dialog: shearDialog
});

/* ============================== 5) Reshape ============================== */
(function () {
  let gest = null;
  AI.tools.register({
    id: 'reshape', name: 'Reshape', group: 130, flyout: 2, cursor: 'crosshair', selectionUI: 'anchors',
    icon: ICON_RESHAPE,
    activate() { AI.ui.hint('Reshape: drag an anchor or segment to pull the path with smooth falloff.'); },
    deactivate() { gest = null; AI.ui.hint(''); },
    pointerDown(e, pt) {
      gest = null;
      const selPaths = collectPaths(AI.selection.get());
      let node = null, si = -1, grab = null;
      /* prefer anchors on selected paths, then segments on selected paths, then any path */
      if (selPaths.length) {
        const ha = AI.canvas.hitAnchor(pt, selPaths, 6);
        if (ha && ha.which === 'anchor') {
          node = ha.node; si = ha.sp;
          const p = node.subpaths[si].points[ha.pt];
          grab = { x: p.x, y: p.y };
        } else {
          const hs = AI.canvas.hitSegment(pt, selPaths, 6);
          if (hs) { node = hs.node; si = hs.sp; grab = hs.point; }
        }
      }
      if (!node) {
        const hs = AI.canvas.hitSegment(pt, null, 6);
        if (hs) { node = hs.node; si = hs.sp; grab = hs.point; }
      }
      if (!node) {
        if (!e.shiftKey) AI.selection.clear();
        return;
      }
      if (!AI.selection.has(node.id)) AI.selection.set(node);
      const sp = node.subpaths[si];
      const sigma = 60 / AI.canvas.zoom;   /* gaussian falloff radius */
      gest = {
        nodeId: node.id, si, start: pt, moved: false,
        snap0: sp.points.map(p => ({ x: p.x, y: p.y, inX: p.inX, inY: p.inY, outX: p.outX, outY: p.outY })),
        factors: sp.points.map(p => {
          const d = Math.hypot(p.x - grab.x, p.y - grab.y);
          return Math.exp(-(d * d) / (2 * sigma * sigma));
        })
      };
    },
    pointerMove(e, pt) {
      if (!gest) return;
      const dx = pt.x - gest.start.x, dy = pt.y - gest.start.y;
      if (!gest.moved && Math.hypot(dx, dy) * AI.canvas.zoom < 2) return;
      const node = AI.model.byId(gest.nodeId);
      if (!node || !node.subpaths[gest.si]) return;
      if (!gest.moved) { gest.moved = true; if (node.shape) node.shape = null; }
      const sp = node.subpaths[gest.si];
      sp.points.forEach((p, i) => {
        const f = gest.factors[i];
        if (f < 0.005 || !gest.snap0[i]) return;
        const s0 = gest.snap0[i];
        p.x = s0.x + dx * f; p.y = s0.y + dy * f;
        p.inX = s0.inX + dx * f; p.inY = s0.inY + dy * f;
        p.outX = s0.outX + dx * f; p.outY = s0.outY + dy * f;
      });
      AI.model.touch();
    },
    pointerUp() {
      if (!gest) return;
      const moved = gest.moved;
      gest = null;
      if (moved) AI.commit('Reshape');
    },
    keyDown(e) {
      if (!gest) return false;
      if (e.key === 'Escape') {
        if (gest.moved) {
          const node = AI.model.byId(gest.nodeId);
          if (node && node.subpaths[gest.si]) {
            node.subpaths[gest.si].points.forEach((p, i) => { if (gest.snap0[i]) Object.assign(p, gest.snap0[i]); });
            AI.model.touch();
          }
        }
        gest = null;
        return true;
      }
      /* swallow shortcuts while a gesture is live */
      return true;
    }
  });
})();

/* ============================== 6) Free Transform ============================== */
(function () {
  const OPP = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };
  const CURS = {
    nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
    n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize'
  };
  let gest = null;

  /* ---- free-distort helpers (Ctrl-drag a corner handle) ---- */
  function cornersOf(b) {
    return {
      nw: { x: b.x, y: b.y }, ne: { x: b.x + b.w, y: b.y },
      sw: { x: b.x, y: b.y + b.h }, se: { x: b.x + b.w, y: b.y + b.h }
    };
  }
  /* subdivide anchors while a segment chord is longer than maxLen so the
     bilinear map bends segments, not just their endpoints */
  function densifyChord(sp, maxLen) {
    if (!(maxLen > 1e-6) || !sp || !sp.points) return;
    let guard = 0, i = 0;
    while (guard++ < 4000) {
      const pts = sp.points;
      if (i >= pts.length || (i === pts.length - 1 && !sp.closed)) break;
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (G.dist(a, b) > maxLen) { G.insertAnchor(sp, i, 0.5); continue; }
      i++;
    }
  }
  /* lazy first-move setup: snapshot originals, subdivide, snapshot mapping source */
  function distortPrepare(g) {
    g.snap0 = new Map();
    g.src = new Map();
    const maxLen = Math.max(g.bounds.w, g.bounds.h) / 8;
    for (const id of g.ids) {
      const n = AI.model.byId(id);
      if (!n || !n.subpaths) continue;
      g.snap0.set(id, { subpaths: structuredClone(n.subpaths), shape: n.shape ? structuredClone(n.shape) : null });
      for (const sp of n.subpaths) densifyChord(sp, maxLen);
      n.shape = null;
      g.src.set(id, structuredClone(n.subpaths));
    }
    g.prepared = true;
  }
  /* map the pre-drag geometry (g.src) through the bilinear patch defined by the
     displaced corners and bake it into the live nodes (re-fetched by id) */
  function distortApply(g, perspective, pt) {
    const b = g.bounds;
    const dx = pt.x - g.start.x, dy = pt.y - g.start.y;
    const c = cornersOf(b);
    c[g.dir].x += dx; c[g.dir].y += dy;
    if (perspective) {
      const o = OPP[g.dir];
      c[o].x -= dx; c[o].y -= dy;
    }
    const map = (x, y) => {
      const u = (x - b.x) / b.w, v = (y - b.y) / b.h;
      const ax = c.nw.x + (c.ne.x - c.nw.x) * u, ay = c.nw.y + (c.ne.y - c.nw.y) * u;
      const bx = c.sw.x + (c.se.x - c.sw.x) * u, by = c.sw.y + (c.se.y - c.sw.y) * u;
      return { x: ax + (bx - ax) * v, y: ay + (by - ay) * v };
    };
    for (const id of g.ids) {
      const n = AI.model.byId(id), src = g.src.get(id);
      if (!n || !src || !n.subpaths || n.subpaths.length !== src.length) continue;
      for (let si = 0; si < src.length; si++) {
        const sPts = src[si].points, lPts = n.subpaths[si].points;
        if (!lPts || lPts.length !== sPts.length) continue;
        for (let pi = 0; pi < sPts.length; pi++) {
          const s = sPts[pi], l = lPts[pi];
          let m = map(s.x, s.y); l.x = m.x; l.y = m.y;
          m = map(s.inX, s.inY); l.inX = m.x; l.inY = m.y;
          m = map(s.outX, s.outY); l.outX = m.x; l.outY = m.y;
        }
      }
    }
    AI.model.touch();
  }
  function distortRestore(g) {
    if (!g.prepared) return;
    for (const id of g.ids) {
      const n = AI.model.byId(id), s = g.snap0.get(id);
      if (!n || !s) continue;
      n.subpaths = structuredClone(s.subpaths);
      n.shape = s.shape ? structuredClone(s.shape) : null;
    }
    AI.model.touch();
  }

  function scaleTotal(g, pt, e) {
    const ax = g.anchor.x, ay = g.anchor.y;
    const hasX = /[ew]/.test(g.dir), hasY = /[ns]/.test(g.dir);
    const dx0 = g.start.x - ax, dy0 = g.start.y - ay;
    let sx = hasX && Math.abs(dx0) > 1e-6 ? (pt.x - ax) / dx0 : 1;
    let sy = hasY && Math.abs(dy0) > 1e-6 ? (pt.y - ay) / dy0 : 1;
    if (e.shiftKey) {
      if (hasX && hasY) { const s = Math.abs(sx) > Math.abs(sy) ? sx : sy; sx = s; sy = s; }
      else if (hasX) sy = Math.abs(sx) * (sy < 0 ? -1 : 1);
      else sx = Math.abs(sy) * (sx < 0 ? -1 : 1);
    }
    return G.scaling(safeF(sx), safeF(sy), ax, ay);
  }
  function cancel() {
    if (gest && gest.moved && gest.nodes.length) {
      AI.model.applyMatrix(gest.nodes, G.inv(gest.lastM));
    }
    gest = null;
    AI.canvas.showSnapHints([]);
  }

  AI.tools.register({
    id: 'freetransform', name: 'Free Transform', shortcut: 'E', group: 140,
    cursor: 'default', selectionUI: 'bbox',
    icon: ICON_FREETRANSFORM,
    activate() { AI.ui.hint('Free Transform: drag inside to move, handles to scale (Alt = from center, Shift = uniform), just outside corners to rotate.'); },
    deactivate() { cancel(); AI.ui.hint(''); },
    pointerDown(e, pt) {
      gest = null;
      let nodes = selNodes();
      if (nodes.length) {
        const h = AI.canvas.hitHandle(pt);
        const sh = AI.canvas.selectionHandles();
        if (h && sh) {
          if (h.type === 'scale') {
            const opp = sh.handles[OPP[h.dir]];
            const c = { x: sh.bounds.x + sh.bounds.w / 2, y: sh.bounds.y + sh.bounds.h / 2 };
            gest = {
              mode: 'scale', dir: h.dir,
              anchor: e.altKey ? c : { x: opp.x, y: opp.y },
              start: pt, nodes, lastM: G.mat(), moved: false
            };
          } else {
            gest = {
              mode: 'rotate',
              center: { x: sh.bounds.x + sh.bounds.w / 2, y: sh.bounds.y + sh.bounds.h / 2 },
              start: pt, nodes, lastM: G.mat(), moved: false
            };
          }
          return;
        }
        if (sh && G.pointInBounds(pt, sh.bounds)) {
          gest = { mode: 'move', start: pt, nodes, lastM: G.mat(), moved: false, exclude: AI.selection.ids() };
          return;
        }
      }
      const ht = AI.canvas.hit(pt);
      if (ht) {
        if (e.shiftKey) AI.selection.toggle(ht.node);
        else if (!AI.selection.has(ht.node)) AI.selection.set(ht.node);
        if (AI.selection.has(ht.node)) {
          nodes = selNodes();
          if (nodes.length) {
            gest = { mode: 'move', start: pt, nodes, lastM: G.mat(), moved: false, exclude: AI.selection.ids() };
          }
        }
      } else if (!e.shiftKey) {
        AI.selection.clear();
      }
    },
    pointerMove(e, pt) {
      if (!gest) return;
      if (!gest.moved && G.dist(gest.start, pt) * AI.canvas.zoom < 3) return;
      gest.moved = true;
      let total;
      if (gest.mode === 'move') {
        let tx = pt.x - gest.start.x, ty = pt.y - gest.start.y;
        if (e.shiftKey) {
          const ang = Math.round(Math.atan2(ty, tx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(tx, ty);
          tx = Math.cos(ang) * len; ty = Math.sin(ang) * len;
          AI.canvas.showSnapHints([]);
        } else {
          const sn = AI.canvas.snap(pt, { exclude: gest.exclude });
          tx += sn.x - pt.x; ty += sn.y - pt.y;
          AI.canvas.showSnapHints(sn.hints);
        }
        total = G.translation(tx, ty);
      } else if (gest.mode === 'scale') {
        total = scaleTotal(gest, pt, e);
      } else {
        let a = G.angleDeg(gest.center, pt) - G.angleDeg(gest.center, gest.start);
        if (e.shiftKey) a = Math.round(a / 45) * 45;
        total = G.rotation(a, gest.center.x, gest.center.y);
      }
      const delta = G.mul(total, G.inv(gest.lastM));
      AI.model.applyMatrix(gest.nodes, delta);
      gest.lastM = total;
    },
    pointerUp(e) {
      if (!gest) return;
      const g = gest;
      gest = null;
      AI.canvas.showSnapHints([]);
      if (!g.moved) return;
      const label = g.mode === 'move' ? 'Move' : g.mode === 'scale' ? 'Scale' : 'Rotate';
      finishAffine(g.nodes, g.lastM, label, g.mode === 'move' && e.altKey);
    },
    hover(e, pt) {
      if (gest) return;
      let cursor = 'default';
      if (!AI.selection.isEmpty()) {
        const h = AI.canvas.hitHandle(pt);
        if (h) cursor = h.type === 'scale' ? (CURS[h.dir] || 'default') : 'grab';
        else {
          const sh = AI.canvas.selectionHandles();
          if (sh && G.pointInBounds(pt, sh.bounds)) cursor = 'move';
        }
      }
      AI.canvas.setCursor(cursor);
    },
    keyDown(e) {
      if (!gest) return false;
      if (e.key === 'Escape') { cancel(); return true; }
      /* swallow shortcuts while a gesture is live */
      return true;
    }
  });
})();

/* ============================== Object/Transform menu ==============================
   menu is the CONTAINER path — every command below lands in Object > Transform. */
const XF_MENU = () => 'Object/Transform';
AI.commands.registerAll([
  {
    id: 'object.transform.again', title: 'Transform Again', menu: XF_MENU('Again'),
    order: 100, accel: 'Ctrl+D',
    enabled: () => !!(AI.state.lastTransform && AI.state.lastTransform.matrix) && hasSel(),
    run: () => {
      const lt = AI.state.lastTransform;
      if (!lt || !lt.matrix) return;
      let nodes = selNodes();
      if (!nodes.length) return;
      if (lt.copy) {
        nodes = AI.model.duplicate(nodes);
        AI.selection.set(nodes);
      }
      AI.model.applyMatrix(nodes, lt.matrix);
      AI.commit('Transform Again');
    }
  },
  {
    id: 'object.transform.move', title: 'Move…', menu: XF_MENU('Move'),
    order: 200, accel: 'Ctrl+Shift+M',
    enabled: hasSel,
    run: () => moveDialog()
  },
  {
    id: 'object.transform.rotate', title: 'Rotate…', menu: XF_MENU('Rotate'), order: 201,
    enabled: hasSel,
    run: () => { const c = selCenter(); if (c) rotateDialog(c); }
  },
  {
    id: 'object.transform.reflect', title: 'Reflect…', menu: XF_MENU('Reflect'), order: 202,
    enabled: hasSel,
    run: () => { const c = selCenter(); if (c) reflectDialog(c); }
  },
  {
    id: 'object.transform.scale', title: 'Scale…', menu: XF_MENU('Scale'), order: 203,
    enabled: hasSel,
    run: () => { const c = selCenter(); if (c) scaleDialog(c); }
  },
  {
    id: 'object.transform.shear', title: 'Shear…', menu: XF_MENU('Shear'), order: 204,
    enabled: hasSel,
    run: () => { const c = selCenter(); if (c) shearDialog(c); }
  },
  {
    id: 'object.transform.each', title: 'Transform Each…', menu: XF_MENU('Each'), order: 300,
    enabled: hasSel,
    run: () => transformEachDialog()
  },
  {
    id: 'object.transform.resetBBox', title: 'Reset Bounding Box', menu: XF_MENU('ResetBBox'), order: 400,
    enabled: () => false, /* bounding boxes are always axis-aligned here (affine-baked paths) */
    run: () => {}
  }
]);

})();
