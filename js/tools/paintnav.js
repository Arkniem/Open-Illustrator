/* Adoby Illistrator — paint & navigation tools:
   Eyedropper, Measure, Gradient, Shape Builder, Hand, Zoom, Artboard. */
(function () {
'use strict';

const el = (...a) => AI.util.el(...a);
const svgEl = (tag, attrs) => AI.util.svgEl(tag, attrs);
const clone = (o) => AI.util.clone(o);
const fmt = (n, p) => AI.util.fmt(n, p);
const clamp = (v, a, b) => AI.util.clamp(v, a, b);

/* ============================== module styles ============================== */
(function injectStyle() {
  const s = document.createElement('style');
  s.textContent =
    '.paintnav-readout{position:fixed;z-index:2000;pointer-events:none;background:#252526;' +
    'border:1px solid #454545;color:#e4e4e4;font:11px "Segoe UI",sans-serif;line-height:1.5;' +
    'padding:4px 8px;border-radius:3px;white-space:pre;box-shadow:0 3px 10px rgba(0,0,0,.55)}' +
    '.paintnav-cbwrap{display:flex;align-items:center;gap:6px;flex-wrap:nowrap}' +
    '.paintnav-cb-sep{width:1px;height:16px;background:rgba(255,255,255,.14);display:inline-block;margin:0 2px}';
  (document.head || document.documentElement).appendChild(s);
})();

/* ============================== shared helpers ============================== */
function overlayDoc() { return AI.canvas.overlayDoc; }
function zoom() { return AI.canvas.zoom; }
function normRect(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}
/* Double-rAF scheduler: runs AFTER the canvas has cleared/redrawn its overlays,
   so persistent tool annotations survive refreshOverlays(). */
function makeScheduler(fn) {
  let queued = false;
  return function () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      queued = false;
      try { fn(); } catch (err) { console.error('[paintnav]', err); }
    }));
  };
}
/* drawable leaves (path/text) with a full Style, recursing into groups/layers */
function styledLeaves(nodes) {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'path' || n.kind === 'text') { if (n.style) out.push(n); return; }
    if (n.children) n.children.forEach(visit);
  };
  (Array.isArray(nodes) ? nodes : [nodes]).forEach(visit);
  return out;
}

/* ====================================================================== */
/* 1. EYEDROPPER                                                           */
/* ====================================================================== */
(function eyedropperTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M10.9 2.6a1.8 1.8 0 0 1 2.5 2.5l-1.4 1.4-2.5-2.5 1.4-1.4z" fill="currentColor" stroke="none"/>' +
    '<path d="M9 4.6l2.4 2.4-5.5 5.5-2.7 1.2 1.2-2.7L9 4.6z"/>' +
    '</svg>';

  const STYLE_KEYS = ['strokeWidth', 'cap', 'join', 'miterLimit', 'dashOffset', 'fillRule', 'opacity', 'blendMode'];
  function sampleStyle(node) {
    const st = node.style || {};
    const patch = {};
    if (st.fill !== undefined) patch.fill = clone(st.fill);
    if (st.stroke !== undefined) patch.stroke = clone(st.stroke);
    if (st.dash !== undefined) patch.dash = clone(st.dash);
    for (const k of STYLE_KEYS) if (st[k] !== undefined) patch[k] = st[k];
    return patch;
  }

  AI.tools.register({
    id: 'eyedropper', name: 'Eyedropper', shortcut: 'I', group: 170, flyout: 0,
    icon: ICON, cursor: 'crosshair',
    activate() {
      AI.ui.hint('Eyedropper: click to sample a style (applies to the selection). Alt-click applies the current style to the clicked object.');
    },
    deactivate() { AI.ui.hint(''); },
    pointerDown(e, pt) {
      const hit = AI.canvas.hit(pt, { deep: true });
      if (!hit) { AI.ui.hint('Eyedropper: nothing to sample here.'); return; }
      const leaf = hit.leaf || hit.node;

      if (e.altKey) {
        /* reverse: paint the clicked object with the CURRENT style */
        AI.model.setStyle(leaf, {
          fill: clone(AI.state.fill),
          stroke: clone(AI.state.stroke),
          strokeWidth: AI.state.strokeWidth
        });
        AI.commit('Eyedropper');
        AI.emit('color:changed');
        return;
      }

      const patch = sampleStyle(leaf);
      const ts = leaf.kind === 'text' ? clone(leaf.textStyle) : null;

      const sel = AI.selection.get().filter(n => n.kind !== 'layer');
      if (sel.length) {
        /* apply per-node with a fresh clone so no arrays are shared across nodes */
        for (const n of sel) AI.model.setStyle(n, clone(patch));
        if (ts) AI.model.setTextStyle(sel, clone(ts));
        AI.commit('Eyedropper');
      }

      if (patch.fill) AI.state.fill = clone(patch.fill);
      if (patch.stroke) AI.state.stroke = clone(patch.stroke);
      if (patch.strokeWidth !== undefined) AI.state.strokeWidth = patch.strokeWidth;
      AI.emit('color:changed');
      AI.ui.hint('Eyedropper: sampled "' + (leaf.name || leaf.kind) + '"');
    }
  });
})();

/* ====================================================================== */
/* 2. MEASURE                                                              */
/* ====================================================================== */
(function measureTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<rect x="1.7" y="5.8" width="12.6" height="4.4" rx="0.8"/>' +
    '<path d="M4.5 5.8v1.9M7 5.8v2.7M9.5 5.8v1.9M12 5.8v2.7"/>' +
    '</svg>';

  let drag = null, g = null, readout = null;
  function removeVisuals() {
    if (g) { g.remove(); g = null; }
    if (readout) { readout.remove(); readout = null; }
  }

  AI.tools.register({
    id: 'measure', name: 'Measure', group: 170, flyout: 1,
    icon: ICON, cursor: 'crosshair', selectionUI: 'outline',
    activate() { AI.ui.hint('Measure: drag to measure distance and angle (Shift constrains to 45°).'); },
    deactivate() { removeVisuals(); drag = null; AI.ui.hint(''); },
    pointerDown(e, pt) { drag = { start: pt }; },
    pointerMove(e, pt) {
      if (!drag) return;
      const start = drag.start;
      let end = pt;
      if (e.shiftKey) {
        const dd = AI.geom.dist(start, pt);
        const a = Math.atan2(pt.y - start.y, pt.x - start.x);
        const sa = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
        end = { x: start.x + Math.cos(sa) * dd, y: start.y + Math.sin(sa) * dd };
      }
      const z = zoom();
      if (g) g.remove();
      g = svgEl('g', { 'pointer-events': 'none' });
      g.append(svgEl('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: 'rgba(255,255,255,0.8)', 'stroke-width': 2.4 / z }));
      g.append(svgEl('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: '#3f8ae0', 'stroke-width': 1 / z }));
      g.append(svgEl('circle', { cx: start.x, cy: start.y, r: 2.4 / z, fill: '#3f8ae0' }));
      g.append(svgEl('circle', { cx: end.x, cy: end.y, r: 2.4 / z, fill: '#3f8ae0' }));
      overlayDoc().append(g);

      const dx = end.x - start.x, dy = end.y - start.y;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(-dy, dx) * 180 / Math.PI;
      AI.ui.hint('D: ' + fmt(dist, 2) + '    dX: ' + fmt(dx, 2) + '    dY: ' + fmt(dy, 2) + '    angle: ' + fmt(ang, 2) + '°');
      if (!readout) {
        readout = el('div', { class: 'paintnav-readout' });
        document.body.append(readout);
      }
      readout.textContent =
        'D:  ' + fmt(dist, 2) + '\n' +
        'dX: ' + fmt(dx, 2) + '   dY: ' + fmt(dy, 2) + '\n' +
        '∠ ' + fmt(ang, 2) + '°';
      let lx = e.clientX + 16, ly = e.clientY + 16;
      const r = readout.getBoundingClientRect();
      if (lx + r.width > innerWidth - 6) lx = e.clientX - r.width - 12;
      if (ly + r.height > innerHeight - 6) ly = e.clientY - r.height - 12;
      readout.style.left = lx + 'px';
      readout.style.top = ly + 'px';
    },
    pointerUp() { drag = null; removeVisuals(); }
  });
})();

/* ====================================================================== */
/* 3. GRADIENT                                                             */
/* ====================================================================== */
(function gradientTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<rect x="2.2" y="3.8" width="11.6" height="8.4"/>' +
    '<path d="M2.2 3.8h3.9v8.4H2.2z" fill="currentColor" stroke="none"/>' +
    '<path d="M6.1 3.8h2.9v8.4H6.1z" fill="currentColor" opacity="0.5" stroke="none"/>' +
    '<path d="M9 3.8h2.5v8.4H9z" fill="currentColor" opacity="0.22" stroke="none"/>' +
    '</svg>';

  let ann = null;      /* {ids:[nodeId], selKey, start:{x,y}, end:{x,y}} — never holds node refs */
  let drag = null;     /* {mode:'new'|'stop', ...} */
  let annG = null;     /* overlay <g> */
  let selH = null, viewH = null, docH = null;
  const schedule = makeScheduler(drawVisuals);

  function selKey() { return [...AI.selection.ids()].sort().join('|'); }
  function annTargets() {
    if (!ann) return [];
    return ann.ids.map(id => AI.model.byId(id)).filter(n => {
      const f = n && n.style && n.style.fill;
      return f && (f.type === 'linear' || f.type === 'radial');
    });
  }
  function annPrimaryFill() {
    const t = annTargets();
    return t.length ? t[0].style.fill : null;
  }
  function annStopPos(offset) {
    return {
      x: ann.start.x + (ann.end.x - ann.start.x) * offset,
      y: ann.start.y + (ann.end.y - ann.start.y) * offset
    };
  }
  function projT(pt) {
    const dx = ann.end.x - ann.start.x, dy = ann.end.y - ann.start.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return 0;
    return clamp(((pt.x - ann.start.x) * dx + (pt.y - ann.start.y) * dy) / l2, 0, 1);
  }
  function hitStop(pt) {
    if (!ann) return -1;
    const fill = annPrimaryFill();
    if (!fill || !fill.stops) return -1;
    const tol = 7 / zoom();
    for (let i = 0; i < fill.stops.length; i++) {
      const p = annStopPos(fill.stops[i].offset);
      if (Math.hypot(pt.x - p.x, pt.y - p.y) <= tol) return i;
    }
    return -1;
  }
  function buildAnnFromSelection(key) {
    const leaves = styledLeaves(AI.selection.get()).filter(n => {
      const f = n.style.fill;
      return f && (f.type === 'linear' || f.type === 'radial');
    });
    if (!leaves.length) return null;
    const f = leaves[0].style.fill;
    let start = null, end = null;
    if (f.units === 'user' && f.coords) {
      if (f.type === 'linear') {
        start = { x: f.coords.x1, y: f.coords.y1 };
        end = { x: f.coords.x2, y: f.coords.y2 };
      } else {
        start = { x: f.coords.cx, y: f.coords.cy };
        end = { x: f.coords.cx + (f.coords.r || 0), y: f.coords.cy };
      }
    } else {
      const b = AI.model.bounds(leaves[0]);
      if (!b) return null;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (f.type === 'radial') {
        start = { x: cx, y: cy };
        end = { x: b.x + b.w, y: cy };
      } else {
        const a = ((f.angle || 0) * Math.PI) / 180;
        const r = Math.max(b.w, b.h) / 2 || 1;
        start = { x: cx - Math.cos(a) * r, y: cy - Math.sin(a) * r };
        end = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
      }
    }
    return { ids: leaves.map(n => n.id), selKey: key, start, end };
  }
  function validateAnn() {
    const key = selKey();
    if (ann && ann.selKey === key && annPrimaryFill()) return;
    ann = buildAnnFromSelection(key);
  }
  function applyDragCoords(d) {
    for (const id of d.ids) {
      const n = AI.model.byId(id);
      if (!n || !n.style || !n.style.fill) continue;
      const f = n.style.fill;
      if (f.type === 'linear') {
        f.units = 'user';
        f.coords = { x1: d.start.x, y1: d.start.y, x2: d.cur.x, y2: d.cur.y };
      } else if (f.type === 'radial') {
        f.units = 'user';
        f.coords = { cx: d.start.x, cy: d.start.y, r: Math.max(AI.geom.dist(d.start, d.cur), 0.01) };
      }
    }
    AI.model.touch();
  }
  function drawVisuals() {
    if (annG) { annG.remove(); annG = null; }
    if (AI.tools.activeId() !== 'gradient') return;
    let start = null, end = null, stops = null, radial = false;
    if (drag && drag.mode === 'new' && drag.moved) {
      start = drag.start; end = drag.cur;
    } else if (ann) {
      const fill = annPrimaryFill();
      if (!fill) { ann = null; return; }
      start = ann.start; end = ann.end;
      stops = fill.stops || [];
      radial = fill.type === 'radial';
    } else return;

    const z = zoom();
    const g = svgEl('g', { 'pointer-events': 'none' });
    g.append(svgEl('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: 'rgba(255,255,255,0.85)', 'stroke-width': 3 / z }));
    g.append(svgEl('line', { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: '#3f8ae0', 'stroke-width': 1.2 / z }));
    if (radial) {
      const r = Math.max(Math.hypot(end.x - start.x, end.y - start.y), 0.01);
      g.append(svgEl('circle', {
        cx: start.x, cy: start.y, r, fill: 'none',
        stroke: 'rgba(63,138,224,0.55)', 'stroke-width': 1 / z,
        'stroke-dasharray': (3 / z) + ' ' + (3 / z)
      }));
    }
    const sq = 7 / z;
    g.append(svgEl('rect', { x: start.x - sq / 2, y: start.y - sq / 2, width: sq, height: sq, fill: '#ffffff', stroke: '#3f8ae0', 'stroke-width': 1 / z }));
    g.append(svgEl('rect', {
      x: end.x - sq / 2, y: end.y - sq / 2, width: sq, height: sq,
      fill: '#3f8ae0', stroke: '#ffffff', 'stroke-width': 1 / z,
      transform: 'rotate(45 ' + end.x + ' ' + end.y + ')'
    }));
    if (stops) {
      for (const s of stops) {
        const p = annStopPos(s.offset);
        g.append(svgEl('circle', { cx: p.x, cy: p.y, r: 5 / z, fill: '#ffffff' }));
        g.append(svgEl('circle', {
          cx: p.x, cy: p.y, r: 4 / z, fill: s.color,
          'fill-opacity': s.alpha === undefined ? 1 : s.alpha,
          stroke: '#3f8ae0', 'stroke-width': 1 / z
        }));
      }
    }
    overlayDoc().append(g);
    annG = g;
  }

  AI.tools.register({
    id: 'gradient', name: 'Gradient', shortcut: 'G', group: 160,
    icon: ICON, cursor: 'crosshair', selectionUI: 'outline',
    activate() {
      validateAnn();
      selH = AI.on('selection:changed', () => { validateAnn(); schedule(); });
      viewH = AI.on('view:changed', schedule);
      docH = AI.on('doc:changed', schedule);
      schedule();
      AI.ui.hint('Gradient: drag across the selection to set direction; drag stops to move them; double-click a stop to edit its color.');
    },
    deactivate() {
      if (selH) { AI.off('selection:changed', selH); selH = null; }
      if (viewH) { AI.off('view:changed', viewH); viewH = null; }
      if (docH) { AI.off('doc:changed', docH); docH = null; }
      if (annG) { annG.remove(); annG = null; }
      ann = null; drag = null;
      AI.ui.hint('');
      AI.canvas.refreshOverlays();
    },
    pointerDown(e, pt) {
      validateAnn();
      const si = hitStop(pt);
      if (si >= 0) { drag = { mode: 'stop', index: si, moved: false }; return; }

      const targets = styledLeaves(AI.selection.get());
      if (!targets.length) {
        AI.ui.hint('Gradient: select one or more objects first.');
        drag = null;
        return;
      }
      /* convert non-gradient fills to a default linear white→black gradient */
      let converted = false;
      for (const n of targets) {
        const f = n.style.fill;
        if (!f || (f.type !== 'linear' && f.type !== 'radial')) {
          n.style.fill = {
            type: 'linear', angle: 0,
            stops: [{ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 }]
          };
          converted = true;
        }
      }
      if (converted) {
        AI.model.touch();
        AI.commit('Apply Gradient');
        AI.emit('color:changed');
      }
      drag = { mode: 'new', start: pt, cur: pt, ids: targets.map(n => n.id), moved: false };
    },
    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.mode === 'stop') {
        if (!ann) return;
        const t = projT(pt);
        for (const n of annTargets()) {
          const s = n.style.fill.stops && n.style.fill.stops[drag.index];
          if (s) s.offset = t;
        }
        drag.moved = true;
        AI.model.touch();
        drawVisuals();
        AI.ui.hint('Gradient stop: ' + fmt(t * 100, 1) + '%');
        return;
      }
      drag.cur = pt;
      if (!drag.moved && AI.geom.dist(drag.start, pt) * zoom() < 3) return;
      drag.moved = true;
      applyDragCoords(drag);
      drawVisuals();
    },
    pointerUp(e, pt) {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.mode === 'stop') {
        if (d.moved) {
          for (const n of annTargets()) {
            if (n.style.fill.stops) n.style.fill.stops.sort((a, b) => a.offset - b.offset);
          }
          AI.model.touch();
          AI.commit('Gradient');
          AI.emit('color:changed');
        }
        schedule();
        return;
      }
      if (d.moved) {
        d.cur = pt;
        applyDragCoords(d);
        AI.commit('Gradient');
        AI.emit('color:changed');
        ann = { ids: d.ids.slice(), selKey: selKey(), start: d.start, end: pt };
      } else {
        validateAnn();
      }
      schedule();
    },
    dblClick(e, pt) {
      validateAnn();
      const si = hitStop(pt);
      if (si < 0) return;
      const fill = annPrimaryFill();
      if (!fill || !fill.stops[si]) return;
      const stop = fill.stops[si];
      AI.ui.pickColor({
        paint: { type: 'color', color: stop.color, alpha: stop.alpha === undefined ? 1 : stop.alpha },
        onChange(p) {
          for (const n of annTargets()) {
            const s = n.style.fill.stops && n.style.fill.stops[si];
            if (s) { s.color = p.color; s.alpha = p.alpha; }
          }
          AI.model.touch();
        },
        onDone() {
          AI.commit('Gradient');
          AI.emit('color:changed');
        }
      });
    }
  });
})();

/* ====================================================================== */
/* 4. SHAPE BUILDER (region-based: planar map of the selection, AI.planar) */
/* ====================================================================== */
(function shapeBuilderTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<circle cx="6" cy="6.6" r="3.8"/>' +
    '<circle cx="9.8" cy="8.9" r="3.8"/>' +
    '<path d="M12.4 12.9h2.6M13.7 11.6v2.6" stroke-width="1.1"/>' +
    '</svg>';

  let regions = null;       /* cached AI.planar regions for the current selection */
  let srcIds = [];          /* source path ids, bottom -> top document draw order  */
  let drag = null;          /* {marked:Set<idx>, alt, last:pt} during a gesture    */
  let hoverIdx = -1;
  let hlG = null;
  let selH = null, docH = null, computeTimer = null;

  /* selected path leaves in DOCUMENT draw order (bottom -> top) */
  function selectedPaths() {
    const want = new Set();
    const visit = (n) => {
      if (!n) return;
      if (n.kind === 'path') { if (n.subpaths && n.subpaths.length) want.add(n.id); return; }
      if (n.children) n.children.forEach(visit);
    };
    AI.selection.get().forEach(visit);
    const out = [];
    if (want.size) AI.model.walk(n => { if (want.has(n.id)) out.push(n); });
    return out;
  }

  function clearHl() { if (hlG) { hlG.remove(); hlG = null; } }
  function drawHl(indices, del) {
    clearHl();
    if (!regions || !indices.length) return;
    const z = zoom();
    const grp = svgEl('g', { 'pointer-events': 'none' });
    for (const i of indices) {
      const r = regions[i];
      if (!r) continue;
      grp.append(svgEl('path', {
        d: AI.geom.toPathD(r.subpaths), 'fill-rule': 'evenodd',
        fill: del ? 'rgba(224,79,79,0.4)' : 'rgba(63,138,224,0.4)',
        stroke: del ? '#e04f4f' : '#3f8ae0', 'stroke-width': 1 / z
      }));
    }
    overlayDoc().append(grp);
    hlG = grp;
  }

  function scheduleCompute() {
    if (AI.tools.activeId() !== 'shapebuilder') return;
    clearTimeout(computeTimer);
    computeTimer = setTimeout(compute, 120);
  }
  function compute() {
    computeTimer = null;
    if (AI.tools.activeId() !== 'shapebuilder' || !AI.planar || !AI.doc) return;
    if (drag) { computeTimer = setTimeout(compute, 200); return; }   /* never mid-gesture */
    regions = null; hoverIdx = -1; clearHl();
    const paths = selectedPaths();
    srcIds = paths.map(n => n.id);
    if (paths.length < 2) {
      regions = [];
      AI.ui.hint('Shape Builder: select two or more overlapping paths.');
      return;
    }
    try { regions = AI.planar.regions(paths); }
    catch (err) { console.error('[paintnav] region computation failed', err); regions = []; }
    AI.ui.hint('Shape Builder: ' + regions.length + ' region(s). Drag across regions to merge them; Alt-click deletes a region.');
  }

  function regionIndexAt(pt) {
    if (!regions) return -1;
    let best = -1, bestArea = Infinity;
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (r.bounds && !AI.geom.pointInBounds(pt, r.bounds)) continue;
      if (AI.geom.pointInSubpaths(pt, r.subpaths, 'evenodd')) {
        const a = r.area === undefined ? 0 : r.area;
        if (a < bestArea) { bestArea = a; best = i; }
      }
    }
    return best;
  }

  /* style for a leftover region: the topmost ORIGINAL path containing its seed point */
  function styleForRegion(r, paths) {
    for (let i = paths.length - 1; i >= 0; i--) {
      const s = paths[i];
      if (AI.geom.pointInSubpaths(r.seedPoint, s.subpaths, (s.style && s.style.fillRule) || 'nonzero')) {
        const st = clone(s.style || AI.model.defaultStyle());
        st.fillRule = 'evenodd';
        return st;
      }
    }
    return null;   /* enclosed empty space — not kept as a leftover object */
  }

  function mergedSubpaths(indices) {
    /* exact grid-backed union (no seams) when the planar cache is alive */
    if (AI.planar.union) {
      const u = AI.planar.union(regions, indices);
      if (u && u.length) return u;
    }
    /* pathops fold as second choice */
    if (AI.pathops && AI.pathops.booleanSubpaths && indices.length > 1) {
      let acc = clone(regions[indices[0]].subpaths);
      for (let k = 1; k < indices.length && acc; k++) {
        const u = AI.pathops.booleanSubpaths(acc, regions[indices[k]].subpaths, 'union');
        acc = (u && u.length) ? u : null;
      }
      if (acc && acc.length) return acc;
    }
    /* regions tile the plane: concatenated subpaths + evenodd still fill correctly */
    let out = [];
    for (const i of indices) out = out.concat(clone(regions[i].subpaths));
    return out;
  }

  /* replace the source paths with (leftover regions) [+ the merged region] */
  function applyBuild(marked, mode) {
    const paths = srcIds.map(id => AI.model.byId(id)).filter(n => n && n.kind === 'path');
    if (!paths.length || !regions || !regions.length) return false;
    const top = paths[paths.length - 1];
    const parent = AI.model.getParent(top);
    const list = parent ? parent.children : AI.doc.layers;
    let idx = list.findIndex(c => c.id === top.id);
    if (idx < 0) idx = list.length;
    const made = [];
    for (let i = 0; i < regions.length; i++) {
      if (marked.has(i)) continue;
      const st = styleForRegion(regions[i], paths);
      if (!st) continue;
      const node = AI.model.create('path', { subpaths: clone(regions[i].subpaths), style: st });
      AI.model.add(node, parent || undefined, idx + made.length);
      made.push(node);
    }
    if (mode === 'merge') {
      const st = AI.model.defaultStyle();   /* current fill/stroke */
      st.fillRule = 'evenodd';
      const node = AI.model.create('path', {
        subpaths: mergedSubpaths([...marked].sort((a, b) => a - b)),
        style: st
      });
      AI.model.add(node, parent || undefined, idx + made.length);
      made.push(node);
    }
    AI.model.remove(paths);
    AI.selection.set(made);
    return true;
  }

  AI.tools.register({
    id: 'shapebuilder', name: 'Shape Builder', shortcut: 'Shift+M', group: 150,
    icon: ICON, cursor: 'crosshair', selectionUI: 'outline',
    activate() {
      if (!AI.planar) {
        AI.ui.toast('Shape Builder requires the planar region engine (live paint module).');
        setTimeout(() => {
          if (AI.tools.activeId() === 'shapebuilder' && AI.tools.get('select')) AI.tools.activate('select');
        }, 0);
        return;
      }
      selH = AI.on('selection:changed', scheduleCompute);
      docH = AI.on('doc:changed', scheduleCompute);
      AI.ui.hint('Shape Builder: computing regions…');
      scheduleCompute();
    },
    deactivate() {
      if (selH) { AI.off('selection:changed', selH); selH = null; }
      if (docH) { AI.off('doc:changed', docH); docH = null; }
      clearTimeout(computeTimer);
      computeTimer = null;
      clearHl();
      drag = null; regions = null; srcIds = []; hoverIdx = -1;
      AI.ui.hint('');
    },
    hover(e, pt) {
      if (!regions || !regions.length) return;
      const i = regionIndexAt(pt);
      if (i !== hoverIdx || (i >= 0 && (!hlG || !hlG.isConnected))) {
        hoverIdx = i;
        drawHl(i >= 0 ? [i] : [], e.altKey);
      }
    },
    pointerDown(e, pt) {
      if (!AI.planar) return;
      if (computeTimer) { clearTimeout(computeTimer); computeTimer = null; compute(); }
      if (!regions || !regions.length) {
        AI.ui.hint('Shape Builder: select two or more overlapping paths first.');
        return;
      }
      drag = { marked: new Set(), alt: !!e.altKey, last: pt };
      const i = regionIndexAt(pt);
      if (i >= 0) drag.marked.add(i);
      drawHl([...drag.marked], drag.alt);
    },
    pointerMove(e, pt) {
      if (!drag) return;
      drag.alt = !!e.altKey;
      const step = 3 / zoom();
      const n = Math.max(1, Math.ceil(AI.geom.dist(drag.last, pt) / step));
      for (let k = 1; k <= n; k++) {
        const i = regionIndexAt(AI.geom.lerp(drag.last, pt, k / n));
        if (i >= 0) drag.marked.add(i);
      }
      drag.last = pt;
      drawHl([...drag.marked], drag.alt);
      AI.ui.hint((drag.alt ? 'Delete' : 'Merge') + ': ' + drag.marked.size + ' region(s)');
    },
    pointerUp(e, pt) {
      const d = drag;
      drag = null;
      clearHl();
      if (!d || !regions) return;
      const i = regionIndexAt(pt);
      if (i >= 0) d.marked.add(i);
      if (!d.marked.size) {
        AI.ui.hint('Shape Builder: click a region or drag across regions.');
        return;
      }
      let ok = false;
      try { ok = applyBuild(d.marked, d.alt ? 'delete' : 'merge'); }
      catch (err) {
        console.error('[paintnav] shape builder failed', err);
        AI.ui.toast('Shape Builder operation failed.');
        return;
      }
      if (ok) AI.commit(d.alt ? 'Delete Region' : 'Shape Builder');
    }
  });
})();

/* ====================================================================== */
/* 5. HAND                                                                 */
/* ====================================================================== */
(function handTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M5.3 8.6V4.9a.95.95 0 0 1 1.9 0v3M7.2 7.4V3.9a.95.95 0 0 1 1.9 0v3.5M9.1 7.4V4.4a.95.95 0 0 1 1.9 0v4.2"/>' +
    '<path d="M11 8.6V6.4a.95.95 0 0 1 1.9 0v3.8c0 2.5-1.7 4.1-4.3 4.1-2.1 0-3.1-.9-4.2-2.7L3 9.8c-.5-.8.7-1.7 1.4-1l1 1.2"/>' +
    '</svg>';

  let drag = null;
  AI.tools.register({
    id: 'hand', name: 'Hand', shortcut: 'H', group: 190,
    icon: ICON, cursor: 'grab',
    activate() { AI.ui.hint('Hand: drag to pan. Double-click to fit the artboard.'); },
    deactivate() { drag = null; AI.ui.hint(''); },
    pointerDown(e) {
      drag = { x: e.clientX, y: e.clientY };
      AI.canvas.setCursor('grabbing');
    },
    pointerMove(e) {
      if (!drag) return;
      AI.canvas.panBy(e.clientX - drag.x, e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
    },
    pointerUp() {
      drag = null;
      AI.canvas.setCursor('grab');
    },
    dblClick() { AI.canvas.fitArtboard(); }
  });
})();

/* ====================================================================== */
/* 6. ZOOM                                                                 */
/* ====================================================================== */
(function zoomTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<circle cx="6.8" cy="6.8" r="4.3"/>' +
    '<path d="M10 10l4 4"/>' +
    '<path d="M4.9 6.8h3.8M6.8 4.9v3.8"/>' +
    '</svg>';

  let drag = null, keyUpH = null;
  AI.tools.register({
    id: 'zoom', name: 'Zoom', shortcut: 'Z', group: 200,
    icon: ICON, cursor: 'zoom-in',
    activate() {
      keyUpH = (e) => {
        if (e.key === 'Alt' && AI.tools.activeId() === 'zoom') AI.canvas.setCursor('zoom-in');
      };
      document.addEventListener('keyup', keyUpH);
      AI.ui.hint('Zoom: click to zoom in, Alt-click to zoom out, drag a marquee to zoom to an area.');
    },
    deactivate() {
      if (keyUpH) { document.removeEventListener('keyup', keyUpH); keyUpH = null; }
      AI.canvas.drawMarquee(null);
      drag = null;
      AI.ui.hint('');
    },
    keyDown(e) {
      if (e.key === 'Alt') { AI.canvas.setCursor('zoom-out'); return true; }
      return false;
    },
    pointerDown(e, pt) {
      drag = { start: pt, sx: e.clientX, sy: e.clientY, moved: false, alt: e.altKey };
    },
    pointerMove(e, pt) {
      if (!drag) return;
      drag.alt = e.altKey;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      AI.canvas.drawMarquee({
        x: drag.start.x, y: drag.start.y,
        w: pt.x - drag.start.x, h: pt.y - drag.start.y
      });
    },
    pointerUp(e, pt) {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.moved) {
        AI.canvas.drawMarquee(null);
        const rect = normRect(d.start, pt);
        if (rect.w > 1e-6 && rect.h > 1e-6) AI.canvas.fitBounds(rect);
      } else {
        const cp = { x: e.clientX, y: e.clientY };
        if (e.altKey || d.alt) AI.canvas.zoomOut(cp);
        else AI.canvas.zoomIn(cp);
      }
    }
  });
})();

/* ====================================================================== */
/* 7. ARTBOARD                                                             */
/* ====================================================================== */
(function artboardTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M4.7 1.5v13M11.3 1.5v13M1.5 4.7h13M1.5 11.3h13"/>' +
    '</svg>';
  const PLUS_SVG =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M8 3.5v9M3.5 8h9"/></svg>';
  const TRASH_SVG =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9M6.8 7v4M9.2 7v4"/></svg>';

  const PRESETS = [
    { label: '1920 × 1080', w: 1920, h: 1080 },
    { label: '1280 × 720', w: 1280, h: 720 },
    { label: 'A4 (794 × 1123)', w: 794, h: 1123 },
    { label: 'Letter (816 × 1056)', w: 816, h: 1056 },
    { label: '800 × 600', w: 800, h: 600 },
    { label: 'Square (1080 × 1080)', w: 1080, h: 1080 }
  ];
  const CURSORS = {
    n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
    ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize'
  };

  let drag = null, previewEl = null, overlayG = null, controls = null;
  let docH = null, viewH = null, selH = null;
  const schedule = makeScheduler(drawOverlay);

  function activeAb() { return AI.doc ? AI.model.activeArtboard() : null; }
  function edgeHit(pt, ab, tol) {
    const inX = pt.x >= ab.x - tol && pt.x <= ab.x + ab.w + tol;
    const inY = pt.y >= ab.y - tol && pt.y <= ab.y + ab.h + tol;
    if (!inX || !inY) return null;
    const nearL = Math.abs(pt.x - ab.x) <= tol;
    const nearR = Math.abs(pt.x - (ab.x + ab.w)) <= tol;
    const nearT = Math.abs(pt.y - ab.y) <= tol;
    const nearB = Math.abs(pt.y - (ab.y + ab.h)) <= tol;
    let dir = '';
    if (nearT) dir += 'n'; else if (nearB) dir += 's';
    if (nearL) dir += 'w'; else if (nearR) dir += 'e';
    return dir || null;
  }
  function insideAb(pt, ab) {
    return pt.x >= ab.x && pt.x <= ab.x + ab.w && pt.y >= ab.y && pt.y <= ab.y + ab.h;
  }

  function drawOverlay() {
    if (overlayG) { overlayG.remove(); overlayG = null; }
    if (AI.tools.activeId() !== 'artboard' || !AI.doc) return;
    const z = zoom();
    const g = svgEl('g', { 'pointer-events': 'none' });
    for (const ab of AI.doc.artboards) {
      const active = ab.id === AI.doc.activeArtboardId;
      const attrs = {
        x: ab.x, y: ab.y, width: ab.w, height: ab.h, fill: 'none',
        stroke: active ? '#3f8ae0' : 'rgba(63,138,224,0.4)',
        'stroke-width': (active ? 1.6 : 1) / z
      };
      if (!active) attrs['stroke-dasharray'] = (4 / z) + ' ' + (3 / z);
      g.append(svgEl('rect', attrs));
      if (active) {
        const s = 7 / z;
        const cx = ab.x + ab.w / 2, cy = ab.y + ab.h / 2;
        const handles = [
          [ab.x, ab.y], [cx, ab.y], [ab.x + ab.w, ab.y], [ab.x + ab.w, cy],
          [ab.x + ab.w, ab.y + ab.h], [cx, ab.y + ab.h], [ab.x, ab.y + ab.h], [ab.x, cy]
        ];
        for (const h of handles) {
          g.append(svgEl('rect', {
            x: h[0] - s / 2, y: h[1] - s / 2, width: s, height: s,
            fill: '#ffffff', stroke: '#3f8ae0', 'stroke-width': 1 / z
          }));
        }
      }
    }
    overlayDoc().append(g);
    overlayG = g;
  }

  function deleteActive() {
    if (!AI.doc) return;
    if (AI.doc.artboards.length <= 1) {
      AI.ui.toast('A document needs at least one artboard.');
      return;
    }
    const ab = activeAb();
    if (!ab) return;
    AI.model.removeArtboard(ab.id);
    AI.commit('Delete Artboard');
    refreshControls();
  }
  function refreshControls() {
    if (!controls) return;
    const ab = activeAb();
    if (!ab) return;
    const ae = document.activeElement;
    if (ae !== controls.name) controls.name.value = ab.name;
    if (ae !== controls.nx.input) controls.nx.setValue(ab.x);
    if (ae !== controls.ny.input) controls.ny.setValue(ab.y);
    if (ae !== controls.nw.input) controls.nw.setValue(ab.w);
    if (ae !== controls.nh.input) controls.nh.setValue(ab.h);
  }
  function buildControls() {
    const wrap = el('div', { class: 'paintnav-cbwrap' });
    const name = el('input', { class: 'ai-input', type: 'text', title: 'Artboard name', style: { width: '110px' } });
    name.addEventListener('change', () => {
      const ab = activeAb();
      if (!ab) return;
      const v = name.value.trim();
      if (v && v !== ab.name) {
        ab.name = v;
        AI.model.touch();
        AI.commit('Rename Artboard');
      } else name.value = ab.name;
    });
    const num = (label, key, min) => AI.ui.numInput({
      label, value: 0, step: 1, width: 54, min,
      onChange: (v, o) => {
        const ab = activeAb();
        if (!ab) return;
        ab[key] = (key === 'w' || key === 'h') ? Math.max(1, v) : v;
        AI.model.touch();
        if (!o.live) AI.commit('Artboard Options');
      }
    });
    const nx = num('X', 'x'), ny = num('Y', 'y'), nw = num('W', 'w', 1), nh = num('H', 'h', 1);
    const preset = el('select', { class: 'ai-input', title: 'Artboard preset' });
    preset.append(el('option', { value: '' }, 'Preset…'));
    PRESETS.forEach((p, i) => preset.append(el('option', { value: String(i) }, p.label)));
    preset.addEventListener('change', () => {
      if (preset.value === '') return;
      const p = PRESETS[+preset.value];
      const ab = activeAb();
      if (p && ab) {
        ab.w = p.w; ab.h = p.h;
        AI.model.touch();
        AI.commit('Artboard Preset');
      }
      preset.value = '';
      refreshControls();
    });
    const addBtn = el('button', { class: 'ai-icon-btn', title: 'New Artboard', html: PLUS_SVG });
    addBtn.addEventListener('click', () => {
      AI.model.addArtboard();
      AI.commit('New Artboard');
      refreshControls();
    });
    const delBtn = el('button', { class: 'ai-icon-btn', title: 'Delete Artboard', html: TRASH_SVG });
    delBtn.addEventListener('click', deleteActive);
    wrap.append(
      el('span', { class: 'ai-label' }, 'Name'), name,
      el('span', { class: 'paintnav-cb-sep' }),
      nx, ny, nw, nh,
      el('span', { class: 'paintnav-cb-sep' }),
      preset, addBtn, delBtn
    );
    controls = { wrap, name, nx, ny, nw, nh };
    return wrap;
  }

  AI.tools.register({
    id: 'artboard', name: 'Artboard', shortcut: 'Shift+O', group: 180,
    icon: ICON, cursor: 'crosshair', selectionUI: 'none', ownsArrowKeys: true,
    activate() {
      AI.controlbar.set([buildControls()]);
      refreshControls();
      docH = AI.on('doc:changed', () => { refreshControls(); schedule(); });
      viewH = AI.on('view:changed', schedule);
      selH = AI.on('selection:changed', schedule);
      schedule();
      AI.ui.hint('Artboard: drag empty pasteboard to create; drag an artboard to move it; drag its edges to resize; Delete removes it.');
    },
    deactivate() {
      AI.controlbar.clear();
      controls = null;
      if (docH) { AI.off('doc:changed', docH); docH = null; }
      if (viewH) { AI.off('view:changed', viewH); viewH = null; }
      if (selH) { AI.off('selection:changed', selH); selH = null; }
      if (overlayG) { overlayG.remove(); overlayG = null; }
      if (previewEl) { previewEl.remove(); previewEl = null; }
      drag = null;
      AI.ui.hint('');
      AI.canvas.refreshOverlays();
    },
    hover(e, pt) {
      if (!AI.doc) return;
      const tol = 8 / zoom();
      let cursor = 'crosshair';
      for (let i = AI.doc.artboards.length - 1; i >= 0; i--) {
        const ab = AI.doc.artboards[i];
        const dir = edgeHit(pt, ab, tol);
        if (dir) { cursor = CURSORS[dir]; break; }
        if (insideAb(pt, ab)) { cursor = 'move'; break; }
      }
      AI.canvas.setCursor(cursor);
    },
    pointerDown(e, pt) {
      const tol = 8 / zoom();
      const list = AI.doc.artboards;
      let hitAb = null, dir = null;
      const act = activeAb();
      if (act) {
        const d0 = edgeHit(pt, act, tol);
        if (d0) { hitAb = act; dir = d0; }
      }
      if (!hitAb) {
        for (let i = list.length - 1; i >= 0; i--) {
          const d1 = edgeHit(pt, list[i], tol);
          if (d1) { hitAb = list[i]; dir = d1; break; }
        }
      }
      if (hitAb) {
        if (AI.doc.activeArtboardId !== hitAb.id) { AI.doc.activeArtboardId = hitAb.id; AI.model.touch(); }
        drag = { mode: 'resize', id: hitAb.id, dir, x0: hitAb.x, y0: hitAb.y, w0: hitAb.w, h0: hitAb.h, start: pt, moved: false };
        refreshControls();
        return;
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const ab = list[i];
        if (insideAb(pt, ab)) {
          if (AI.doc.activeArtboardId !== ab.id) { AI.doc.activeArtboardId = ab.id; AI.model.touch(); }
          drag = { mode: 'move', id: ab.id, last: pt, moved: false };
          refreshControls();
          return;
        }
      }
      drag = { mode: 'create', start: pt, cur: pt, moved: false };
    },
    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.mode === 'create') {
        drag.cur = pt;
        drag.moved = true;
        const r = normRect(drag.start, pt);
        const z = zoom();
        if (previewEl) previewEl.remove();
        previewEl = svgEl('rect', {
          x: r.x, y: r.y, width: Math.max(r.w, 0.01), height: Math.max(r.h, 0.01),
          fill: 'rgba(63,138,224,0.06)', stroke: '#3f8ae0', 'stroke-width': 1 / z,
          'stroke-dasharray': (4 / z) + ' ' + (3 / z), 'pointer-events': 'none'
        });
        overlayDoc().append(previewEl);
        AI.ui.hint('New artboard: ' + fmt(Math.max(20, r.w), 0) + ' × ' + fmt(Math.max(20, r.h), 0));
        return;
      }
      const ab = AI.doc.artboards.find(a => a.id === drag.id);
      if (!ab) return;
      if (drag.mode === 'move') {
        ab.x += pt.x - drag.last.x;
        ab.y += pt.y - drag.last.y;
        drag.last = pt;
        drag.moved = true;
        AI.model.touch();
        refreshControls();
      } else if (drag.mode === 'resize') {
        const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        let x1 = drag.x0, y1 = drag.y0, x2 = drag.x0 + drag.w0, y2 = drag.y0 + drag.h0;
        if (drag.dir.indexOf('w') >= 0) x1 += dx;
        if (drag.dir.indexOf('e') >= 0) x2 += dx;
        if (drag.dir.indexOf('n') >= 0) y1 += dy;
        if (drag.dir.indexOf('s') >= 0) y2 += dy;
        ab.x = Math.min(x1, x2);
        ab.y = Math.min(y1, y2);
        ab.w = Math.max(1, Math.abs(x2 - x1));
        ab.h = Math.max(1, Math.abs(y2 - y1));
        drag.moved = true;
        AI.model.touch();
        refreshControls();
      }
    },
    pointerUp(e, pt) {
      const d = drag;
      drag = null;
      if (previewEl) { previewEl.remove(); previewEl = null; }
      if (!d) return;
      if (d.mode === 'create') {
        const r = normRect(d.start, pt);
        if (r.w * zoom() < 4 && r.h * zoom() < 4) { AI.ui.hint(''); return; } /* just a click */
        AI.model.addArtboard({ x: r.x, y: r.y, w: Math.max(20, r.w), h: Math.max(20, r.h) });
        AI.commit('New Artboard');
        refreshControls();
        AI.ui.hint('');
        return;
      }
      if (d.moved) AI.commit(d.mode === 'move' ? 'Move Artboard' : 'Resize Artboard');
    },
    keyDown(e) {
      if (e.key === 'Delete' || e.key === 'Backspace') { deleteActive(); return true; }
      if (e.key === 'Escape') {
        if (AI.tools.get('select')) AI.tools.activate('select');
        return true;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) >= 0) {
        const ab = activeAb();
        if (!ab) return true;
        const inc = (AI.state.prefs.keyboardIncrement || 1) * (e.shiftKey ? 10 : 1);
        if (e.key === 'ArrowLeft') ab.x -= inc;
        if (e.key === 'ArrowRight') ab.x += inc;
        if (e.key === 'ArrowUp') ab.y -= inc;
        if (e.key === 'ArrowDown') ab.y += inc;
        AI.model.touch();
        AI.commitDebounced('Move Artboard');
        refreshControls();
        return true;
      }
      return false;
    }
  });
})();

})();
