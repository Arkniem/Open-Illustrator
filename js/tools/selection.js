/* Adoby Illistrator — tools/selection.js
   The selection tool family: Selection (V), Direct Selection (A), Group Selection,
   Magic Wand (Y) and Lasso (Q).
   Registered at script-load time (registries are data until boot); all live document
   access happens inside pointer/key handlers which only run after 'app:ready'. */
(function () {
'use strict';

/* ============================== icons (original glyphs) ============================== */
const ICON_SELECT =
  '<svg viewBox="0 0 16 16" width="16" height="16">' +
  '<path d="M5.2 1.6 L5.2 12.4 L7.7 10.1 L9.3 13.9 L11 13.1 L9.4 9.4 L12.8 9.1 Z" fill="currentColor" stroke="none"/>' +
  '</svg>';
const ICON_DIRECT =
  '<svg viewBox="0 0 16 16" width="16" height="16">' +
  '<path d="M5 1.6 L5 11.4 L7.2 9.4 L8.6 12.9 L10.2 12.2 L8.8 8.9 L11.9 8.6 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<rect x="10.8" y="11.2" width="3.4" height="3.4" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
  '</svg>';
const ICON_GROUPSELECT =
  '<svg viewBox="0 0 16 16" width="16" height="16">' +
  '<path d="M4.6 1.6 L4.6 10.6 L6.6 8.8 L7.9 12 L9.4 11.3 L8.1 8.3 L10.9 8.1 Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<path d="M12.2 9.6 L12.2 14 M10 11.8 L14.4 11.8" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
  '</svg>';
const ICON_MAGICWAND =
  '<svg viewBox="0 0 16 16" width="16" height="16">' +
  '<path d="M9.9 6.9 L2.6 14.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
  '<path d="M11.4 1.2 L11.4 3.5 M11.4 7.5 L11.4 9.8 M7.1 5.5 L9.4 5.5 M13.4 5.5 L15.6 5.5 M8.7 2.8 L9.9 4 M12.9 7 L14.1 8.2 M14.1 2.8 L12.9 4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
  '</svg>';
const ICON_LASSO =
  '<svg viewBox="0 0 16 16" width="16" height="16">' +
  '<ellipse cx="8.2" cy="5.9" rx="5.7" ry="3.4" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
  '<path d="M4.6 8.5 C3.4 9.6 5.2 10.4 4.2 11.8 C3.5 12.8 2.2 13 1.4 12.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
  '</svg>';

/* ============================== small helpers ============================== */
function hint(text) { if (AI.ui && AI.ui.hint) AI.ui.hint(text || ''); }
const fmt = (n, p) => AI.util.fmt(n, p === undefined ? 1 : p);

function rectFrom(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}
function rectIsClick(rect) {
  const z = AI.canvas.zoom;
  return rect.w * z < 2 && rect.h * z < 2;
}

/* Top-level objects of every visible, unlocked layer (groups as a whole). */
function topLevelObjects() {
  const out = [];
  for (const layer of (AI.doc ? AI.doc.layers : [])) {
    if (!layer.visible || layer.locked) continue;
    for (const c of layer.children || []) {
      if (!c.visible || c.locked) continue;
      out.push(c);
    }
  }
  return out;
}
function topLevelInRect(rect) {
  return topLevelObjects().filter(n => {
    const b = AI.model.bounds(n);
    return b && AI.geom.boundsIntersect(rect, b);
  });
}

/* All visible, unlocked path drawables, topmost first, selected paths prioritized
   (hitAnchor only exposes handles on selected anchors, so they must be scanned first). */
function pathNodes() {
  const list = AI.model.drawables().filter(n => n.kind === 'path');
  list.reverse(); /* top -> bottom hit priority */
  const selIds = AI.selection.ids();
  return list.filter(n => selIds.has(n.id)).concat(list.filter(n => !selIds.has(n.id)));
}

function anchorsInRect(rect) {
  const found = [];
  for (const n of AI.model.drawables()) {
    if (n.kind !== 'path') continue;
    n.subpaths.forEach((sp, si) => {
      sp.points.forEach((p, pi) => {
        if (AI.geom.pointInBounds({ x: p.x, y: p.y }, rect)) found.push({ nodeId: n.id, sp: si, pt: pi });
      });
    });
  }
  return found;
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-12) + a.x) inside = !inside;
  }
  return inside;
}

/* leaf, its group, grandparent group, ... (stops below the layer) */
function ancestorChain(leaf) {
  const chain = [leaf];
  let cur = leaf;
  while (true) {
    const p = AI.model.getParent(cur);
    if (!p || p.kind !== 'group') break;
    chain.push(p);
    cur = p;
  }
  return chain;
}

function clearFeedback() {
  AI.canvas.drawMarquee(null);
  AI.canvas.showSnapHints([]);
  hint('');
}

/* constrain a delta to the nearest 0/45/90 direction (projection, like Illustrator) */
function constrain45(dx, dy) {
  const ang = Math.atan2(dy, dx);
  const q = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
  const ux = Math.cos(q), uy = Math.sin(q);
  const proj = dx * ux + dy * uy;
  return { dx: ux * proj, dy: uy * proj };
}

/* Snap a translation: try the dragged bounds' corners + center, keep the smallest
   per-axis correction. Returns adjusted delta + smart-guide hints. */
function snapMoveDelta(b0, dx, dy, exclude) {
  if (!AI.state.prefs.snap || !b0) return { dx, dy, hints: [] };
  const cands = [
    { x: b0.x, y: b0.y }, { x: b0.x + b0.w, y: b0.y },
    { x: b0.x, y: b0.y + b0.h }, { x: b0.x + b0.w, y: b0.y + b0.h },
    { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 }
  ];
  let bestX = null, bestY = null;
  for (const c of cands) {
    const target = { x: c.x + dx, y: c.y + dy };
    const s = AI.canvas.snap(target, { exclude });
    const ax = s.x - target.x, ay = s.y - target.y;
    if (ax !== 0 && (!bestX || Math.abs(ax) < Math.abs(bestX.a)))
      bestX = { a: ax, hints: (s.hints || []).filter(h => h.type === 'v') };
    if (ay !== 0 && (!bestY || Math.abs(ay) < Math.abs(bestY.a)))
      bestY = { a: ay, hints: (s.hints || []).filter(h => h.type === 'h') };
  }
  const hints = [];
  if (bestX) { dx += bestX.a; hints.push.apply(hints, bestX.hints); }
  if (bestY) { dy += bestY.a; hints.push.apply(hints, bestY.hints); }
  return { dx, dy, hints };
}

/* ============================== shared gestures ============================== */
const SCALE_CURSORS = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize'
};

/* ---- move ---- */
function beginMove(pt, allowDuplicate) {
  const nodes = AI.selection.get().filter(n => n.kind !== 'layer');
  if (!nodes.length) return null;
  return {
    kind: 'move', start: pt,
    ids: nodes.map(n => n.id),
    b0: AI.selection.bounds(),
    adx: 0, ady: 0,
    moved: false, duplicated: false,
    allowDuplicate: !!allowDuplicate
  };
}
function updateMove(drag, e, pt) {
  let dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) * AI.canvas.zoom < 2) return; /* click threshold */
    drag.moved = true;
    if (drag.allowDuplicate && e.altKey) {
      const orig = drag.ids.map(id => AI.model.byId(id)).filter(Boolean);
      if (orig.length) {
        const clones = AI.model.duplicate(orig);
        AI.selection.set(clones);
        drag.ids = clones.map(n => n.id);
        drag.duplicated = true;
      }
    }
  }
  if (e.shiftKey) {
    const c = constrain45(dx, dy);
    dx = c.dx; dy = c.dy;
    AI.canvas.showSnapHints([]);
  } else {
    const s = snapMoveDelta(drag.b0, dx, dy, new Set(drag.ids));
    dx = s.dx; dy = s.dy;
    AI.canvas.showSnapHints(s.hints);
  }
  const nodes = drag.ids.map(id => AI.model.byId(id)).filter(Boolean);
  if (!nodes.length) return;
  AI.model.translate(nodes, dx - drag.adx, dy - drag.ady);
  drag.adx = dx; drag.ady = dy;
  hint((drag.duplicated ? 'Duplicate' : 'Move') + '  dX: ' + fmt(dx) + '  dY: ' + fmt(dy));
}
function endMove(drag) {
  clearFeedback();
  if (!drag.moved) return;
  const label = drag.duplicated ? 'Duplicate' : 'Move';
  AI.state.lastTransform = { matrix: AI.geom.translation(drag.adx, drag.ady), label };
  AI.commit(label);
}

/* ---- bbox scale ---- */
function beginScale(handle, pt) {
  const sh = AI.canvas.selectionHandles();
  if (!sh) return null;
  const nodes = AI.selection.get().filter(n => n.kind !== 'layer');
  if (!nodes.length) return null;
  return {
    kind: 'scale', start: pt, dir: handle.dir,
    b0: sh.bounds, h0: sh.handles[handle.dir],
    ids: nodes.map(n => n.id),
    mPrev: AI.geom.mat(), changed: false
  };
}
function updateScale(drag, e, pt) {
  if (!drag.changed && Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) * AI.canvas.zoom < 1.5) return;
  const G = AI.geom, b = drag.b0, d = drag.dir;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const hasX = d.indexOf('e') >= 0 || d.indexOf('w') >= 0;
  const hasY = d.indexOf('n') >= 0 || d.indexOf('s') >= 0;
  /* fixed point: opposite corner/edge, or the center with Alt */
  let ax, ay;
  if (e.altKey) { ax = cx; ay = cy; }
  else {
    ax = d.indexOf('w') >= 0 ? b.x + b.w : (d.indexOf('e') >= 0 ? b.x : cx);
    ay = d.indexOf('n') >= 0 ? b.y + b.h : (d.indexOf('s') >= 0 ? b.y : cy);
  }
  let p = pt;
  const s = AI.canvas.snap(pt, { exclude: new Set(drag.ids) });
  p = { x: s.x, y: s.y };
  AI.canvas.showSnapHints(s.hints);

  let sx = 1, sy = 1;
  if (hasX) { const den = drag.h0.x - ax; if (Math.abs(den) > 1e-9) sx = (p.x - ax) / den; }
  if (hasY) { const den = drag.h0.y - ay; if (Math.abs(den) > 1e-9) sy = (p.y - ay) / den; }
  if (e.shiftKey) { /* uniform */
    if (hasX && hasY) {
      const m = Math.max(Math.abs(sx), Math.abs(sy));
      sx = (sx < 0 ? -1 : 1) * m; sy = (sy < 0 ? -1 : 1) * m;
    } else if (hasX) sy = Math.abs(sx);
    else sx = Math.abs(sy);
  }
  if (Math.abs(sx) < 1e-4) sx = sx < 0 ? -1e-4 : 1e-4;
  if (Math.abs(sy) < 1e-4) sy = sy < 0 ? -1e-4 : 1e-4;

  const mTotal = G.scaling(sx, sy, ax, ay);
  const delta = G.mul(mTotal, G.inv(drag.mPrev));
  const nodes = drag.ids.map(id => AI.model.byId(id)).filter(Boolean);
  if (!nodes.length) return;
  AI.model.applyMatrix(nodes, delta);
  drag.mPrev = mTotal;
  drag.changed = true;
  hint('Scale  W: ' + Math.round(Math.abs(sx) * 100) + '%  H: ' + Math.round(Math.abs(sy) * 100) + '%');
}
function endScale(drag) {
  clearFeedback();
  if (!drag.changed) return;
  AI.state.lastTransform = { matrix: drag.mPrev, label: 'Scale' };
  AI.commit('Scale');
}

/* ---- bbox rotate ---- */
function beginRotate(pt) {
  const b = AI.selection.bounds();
  const nodes = AI.selection.get().filter(n => n.kind !== 'layer');
  if (!b || !nodes.length) return null;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return {
    kind: 'rotate', start: pt, cx, cy,
    a0: Math.atan2(pt.y - cy, pt.x - cx),
    ids: nodes.map(n => n.id),
    mPrev: AI.geom.mat(), changed: false
  };
}
function updateRotate(drag, e, pt) {
  if (!drag.changed && Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) * AI.canvas.zoom < 1.5) return;
  const G = AI.geom;
  let ang = (Math.atan2(pt.y - drag.cy, pt.x - drag.cx) - drag.a0) * 180 / Math.PI;
  if (e.shiftKey) ang = Math.round(ang / 45) * 45;
  const mTotal = G.rotation(ang, drag.cx, drag.cy);
  const delta = G.mul(mTotal, G.inv(drag.mPrev));
  const nodes = drag.ids.map(id => AI.model.byId(id)).filter(Boolean);
  if (!nodes.length) return;
  AI.model.applyMatrix(nodes, delta);
  drag.mPrev = mTotal;
  drag.changed = true;
  hint('Rotate  ' + fmt(ang) + '°');
}
function endRotate(drag) {
  clearFeedback();
  if (!drag.changed) return;
  AI.state.lastTransform = { matrix: drag.mPrev, label: 'Rotate' };
  AI.commit('Rotate');
}

/* ============================================================================
   1) SELECTION TOOL (V)
   ============================================================================ */
(function () {
  let drag = null;

  AI.tools.register({
    id: 'select', name: 'Selection', shortcut: 'V', group: 10, flyout: 0,
    cursor: 'default', selectionUI: 'bbox', icon: ICON_SELECT,

    pointerDown(e, pt) {
      drag = null;
      /* handles first */
      if (!AI.selection.isEmpty()) {
        const handle = AI.canvas.hitHandle(pt);
        if (handle) {
          drag = handle.type === 'scale' ? beginScale(handle, pt) : beginRotate(pt);
          if (drag) return;
        }
      }
      const hit = AI.canvas.hit(pt);
      if (hit) {
        if (e.shiftKey) {
          AI.selection.toggle(hit.node);
          if (!AI.selection.has(hit.node)) return; /* shift-deselected: no drag */
        } else if (!AI.selection.has(hit.node)) {
          AI.selection.set(hit.node);
        }
        drag = beginMove(pt, true);
      } else {
        if (!e.shiftKey) AI.selection.clear();
        drag = { kind: 'marquee', start: pt, shift: e.shiftKey };
      }
    },

    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.kind === 'marquee') AI.canvas.drawMarquee(rectFrom(drag.start, pt));
      else if (drag.kind === 'move') updateMove(drag, e, pt);
      else if (drag.kind === 'scale') updateScale(drag, e, pt);
      else if (drag.kind === 'rotate') updateRotate(drag, e, pt);
    },

    pointerUp(e, pt) {
      const d = drag; drag = null;
      if (!d) return;
      if (d.kind === 'marquee') {
        AI.canvas.drawMarquee(null);
        const rect = rectFrom(d.start, pt);
        if (rectIsClick(rect)) return;
        const hits = topLevelInRect(rect);
        if (hits.length) d.shift ? AI.selection.add(hits) : AI.selection.set(hits);
      } else if (d.kind === 'move') endMove(d);
      else if (d.kind === 'scale') endScale(d);
      else if (d.kind === 'rotate') endRotate(d);
    },

    dblClick(e, pt) {
      const hit = AI.canvas.hit(pt, { deep: true });
      if (!hit) return;
      AI.selection.set(hit.node); /* leaf inside a group */
      if (hit.node.kind === 'text' && AI.tools.get('type')) AI.tools.activate('type');
    },

    hover(e, pt) {
      if (AI.canvas.isSpacePanning()) return;
      if (!AI.selection.isEmpty()) {
        const handle = AI.canvas.hitHandle(pt);
        if (handle) {
          AI.canvas.setCursor(handle.type === 'rotate' ? 'crosshair' : SCALE_CURSORS[handle.dir] || 'default');
          return;
        }
      }
      const hit = AI.canvas.hit(pt);
      AI.canvas.setCursor(hit && AI.selection.has(hit.node) ? 'move' : 'default');
    },

    keyDown(e) {
      if (e.key === 'Escape' && !AI.selection.isEmpty()) { AI.selection.clear(); return true; }
      return false;
    },

    deactivate() { drag = null; clearFeedback(); }
  });
})();

/* ============================================================================
   2) DIRECT SELECTION TOOL (A)
   ============================================================================ */
(function () {
  let drag = null;

  /* ---- drag selected anchors ---- */
  function beginAnchorDrag(ha, pt) {
    const items = [];
    for (const a of AI.selection.anchorList()) {
      const n = AI.model.byId(a.nodeId);
      if (!n || n.kind !== 'path') continue;
      const sp = n.subpaths[a.sp];
      const p = sp && sp.points[a.pt];
      if (!p) continue;
      items.push({ nodeId: a.nodeId, sp: a.sp, pt: a.pt, x: p.x, y: p.y, inX: p.inX, inY: p.inY, outX: p.outX, outY: p.outY });
    }
    if (!items.length) return null;
    const gp = ha.node.subpaths[ha.sp].points[ha.pt];
    return {
      kind: 'anchor', start: pt, items,
      grab: { x: gp.x, y: gp.y },
      nodeIds: new Set(items.map(i => i.nodeId)),
      moved: false
    };
  }
  function updateAnchorDrag(d, e, pt) {
    let dx = pt.x - d.start.x, dy = pt.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * AI.canvas.zoom < 1.5) return;
    d.moved = true;
    if (e.shiftKey) {
      const c = constrain45(dx, dy);
      dx = c.dx; dy = c.dy;
      AI.canvas.showSnapHints([]);
    } else if (AI.state.prefs.snap) {
      const target = { x: d.grab.x + dx, y: d.grab.y + dy };
      const s = AI.canvas.snap(target, { exclude: d.nodeIds });
      dx += s.x - target.x; dy += s.y - target.y;
      AI.canvas.showSnapHints(s.hints);
    }
    for (const it of d.items) {
      const n = AI.model.byId(it.nodeId);
      if (!n || n.kind !== 'path') continue;
      const sp = n.subpaths[it.sp];
      const p = sp && sp.points[it.pt];
      if (!p) continue;
      p.x = it.x + dx; p.y = it.y + dy;
      p.inX = it.inX + dx; p.inY = it.inY + dy;
      p.outX = it.outX + dx; p.outY = it.outY + dy;
    }
    AI.model.touch();
    hint('Move Anchors  dX: ' + fmt(dx) + '  dY: ' + fmt(dy));
  }

  /* ---- drag a bezier handle ---- */
  function beginHandleDrag(ha, pt) {
    const a = ha.node.subpaths[ha.sp].points[ha.pt];
    const vInX = a.inX - a.x, vInY = a.inY - a.y;
    const vOutX = a.outX - a.x, vOutY = a.outY - a.y;
    const lIn = Math.hypot(vInX, vInY), lOut = Math.hypot(vOutX, vOutY);
    let smooth = false;
    if (lIn > 1e-6 && lOut > 1e-6) {
      smooth = (vInX * vOutX + vInY * vOutY) / (lIn * lOut) < -0.99; /* collinear, opposite */
    }
    return {
      kind: 'handle', start: pt,
      nodeId: ha.node.id, sp: ha.sp, pt: ha.pt, which: ha.which,
      mirror: smooth, oppLen: ha.which === 'in' ? lOut : lIn,
      moved: false
    };
  }
  function updateHandleDrag(d, e, pt) {
    if (e.altKey) d.mirror = false; /* Alt breaks the pair (stays broken) */
    const n = AI.model.byId(d.nodeId);
    if (!n || n.kind !== 'path') return;
    const sp = n.subpaths[d.sp];
    const a = sp && sp.points[d.pt];
    if (!a) return;
    if (!d.moved && Math.hypot(pt.x - d.start.x, pt.y - d.start.y) * AI.canvas.zoom < 1.5) return;
    let p = pt;
    if (e.shiftKey) {
      const dx = pt.x - a.x, dy = pt.y - a.y;
      const ang = Math.atan2(dy, dx);
      const q = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(dx, dy);
      p = { x: a.x + Math.cos(q) * len, y: a.y + Math.sin(q) * len };
      AI.canvas.showSnapHints([]);
    } else if (AI.state.prefs.snap) {
      const s = AI.canvas.snap(pt, { exclude: new Set([d.nodeId]) });
      p = { x: s.x, y: s.y };
      AI.canvas.showSnapHints(s.hints);
    }
    if (d.which === 'in') { a.inX = p.x; a.inY = p.y; }
    else { a.outX = p.x; a.outY = p.y; }
    if (d.mirror) {
      const dx = p.x - a.x, dy = p.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        const ux = dx / len, uy = dy / len;
        if (d.which === 'in') { a.outX = a.x - ux * d.oppLen; a.outY = a.y - uy * d.oppLen; }
        else { a.inX = a.x - ux * d.oppLen; a.inY = a.y - uy * d.oppLen; }
      }
    }
    d.moved = true;
    AI.model.touch();
  }

  /* ---- reshape a segment (drag its two facing handles) ---- */
  function beginSegmentDrag(hs, aIdx, bIdx, pt) {
    const sp = hs.node.subpaths[hs.sp];
    const a = sp.points[aIdx], b = sp.points[bIdx];
    return {
      kind: 'segment', start: pt,
      nodeId: hs.node.id, sp: hs.sp, a: aIdx, b: bIdx,
      a0: { outX: a.outX, outY: a.outY },
      b0: { inX: b.inX, inY: b.inY },
      moved: false
    };
  }
  function updateSegmentDrag(d, e, pt) {
    const n = AI.model.byId(d.nodeId);
    if (!n || n.kind !== 'path') return;
    const sp = n.subpaths[d.sp];
    if (!sp) return;
    const a = sp.points[d.a], b = sp.points[d.b];
    if (!a || !b) return;
    let dx = pt.x - d.start.x, dy = pt.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * AI.canvas.zoom < 1.5) return;
    if (e.shiftKey) { const c = constrain45(dx, dy); dx = c.dx; dy = c.dy; }
    a.outX = d.a0.outX + dx; a.outY = d.a0.outY + dy;
    b.inX = d.b0.inX + dx; b.inY = d.b0.inY + dy;
    d.moved = true;
    AI.model.touch();
  }

  /* ---- delete selected anchors ---- */
  function deleteSelectedAnchors() {
    const list = AI.selection.anchorList();
    if (!list.length) return false;
    const byNode = new Map();
    for (const a of list) {
      if (!byNode.has(a.nodeId)) byNode.set(a.nodeId, new Map());
      const m = byNode.get(a.nodeId);
      if (!m.has(a.sp)) m.set(a.sp, new Set());
      m.get(a.sp).add(a.pt);
    }
    const doomed = [];
    byNode.forEach((sps, nodeId) => {
      const n = AI.model.byId(nodeId);
      if (!n || n.kind !== 'path') return;
      sps.forEach((ptSet, si) => {
        const sp = n.subpaths[si];
        if (!sp) return;
        sp.points = sp.points.filter((p, i) => !ptSet.has(i));
      });
      n.subpaths = n.subpaths.filter(sp => sp.points.length >= 2);
      if (!n.subpaths.length) doomed.push(n);
    });
    AI.selection.clearAnchors();
    if (doomed.length) {
      AI.selection.remove(doomed);
      AI.model.remove(doomed);
    }
    AI.model.touch();
    AI.commit('Delete Anchor');
    return true;
  }

  AI.tools.register({
    id: 'direct', name: 'Direct Selection', shortcut: 'A', group: 20, flyout: 0,
    cursor: 'default', selectionUI: 'anchors', ownsArrowKeys: true, icon: ICON_DIRECT,

    pointerDown(e, pt) {
      drag = null;
      const paths = pathNodes();

      /* 1. anchors & bezier handles */
      const ha = AI.canvas.hitAnchor(pt, paths);
      if (ha && (ha.which === 'in' || ha.which === 'out')) {
        drag = beginHandleDrag(ha, pt);
        return;
      }
      if (ha) {
        const wasSelected = AI.selection.hasAnchor(ha.node.id, ha.sp, ha.pt);
        if (e.shiftKey) {
          AI.selection.add(ha.node);
          AI.selection.toggleAnchor(ha.node.id, ha.sp, ha.pt);
          if (wasSelected) return; /* toggled off: no drag */
        } else if (!wasSelected) {
          AI.selection.set(ha.node);
          AI.selection.setAnchors([{ nodeId: ha.node.id, sp: ha.sp, pt: ha.pt }]);
        } else {
          AI.selection.add(ha.node); /* keep multi-anchor selection, drag it all */
        }
        drag = beginAnchorDrag(ha, pt);
        return;
      }

      /* 2. segments */
      const hs = AI.canvas.hitSegment(pt, paths);
      if (hs) {
        const sp = hs.node.subpaths[hs.sp];
        const aIdx = hs.seg, bIdx = (hs.seg + 1) % sp.points.length;
        if (e.shiftKey) {
          AI.selection.add(hs.node);
          AI.selection.addAnchor(hs.node.id, hs.sp, aIdx);
          AI.selection.addAnchor(hs.node.id, hs.sp, bIdx);
        } else {
          AI.selection.set(hs.node);
          AI.selection.setAnchors([
            { nodeId: hs.node.id, sp: hs.sp, pt: aIdx },
            { nodeId: hs.node.id, sp: hs.sp, pt: bIdx }
          ]);
        }
        drag = beginSegmentDrag(hs, aIdx, bIdx, pt);
        return;
      }

      /* 3. whole objects (deep: leaves inside groups) */
      const hit = AI.canvas.hit(pt, { deep: true });
      if (hit) {
        if (e.shiftKey) {
          AI.selection.toggle(hit.node);
          if (!AI.selection.has(hit.node)) return;
        } else if (!AI.selection.has(hit.node)) {
          AI.selection.set(hit.node); /* clears anchors: shows plain anchors */
        } else {
          AI.selection.clearAnchors();
        }
        drag = beginMove(pt, false);
        return;
      }

      /* 4. marquee */
      if (!e.shiftKey) AI.selection.clear();
      drag = { kind: 'marquee', start: pt, shift: e.shiftKey };
    },

    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.kind === 'marquee') AI.canvas.drawMarquee(rectFrom(drag.start, pt));
      else if (drag.kind === 'move') updateMove(drag, e, pt);
      else if (drag.kind === 'anchor') updateAnchorDrag(drag, e, pt);
      else if (drag.kind === 'handle') updateHandleDrag(drag, e, pt);
      else if (drag.kind === 'segment') updateSegmentDrag(drag, e, pt);
    },

    pointerUp(e, pt) {
      const d = drag; drag = null;
      if (!d) return;
      if (d.kind === 'marquee') {
        AI.canvas.drawMarquee(null);
        const rect = rectFrom(d.start, pt);
        if (rectIsClick(rect)) return;
        const found = anchorsInRect(rect);
        if (!found.length) return;
        const nodeIds = [...new Set(found.map(f => f.nodeId))];
        if (d.shift) {
          const merged = AI.selection.anchorList().concat(found);
          AI.selection.add(nodeIds);
          AI.selection.setAnchors(merged);
        } else {
          AI.selection.set(nodeIds);
          AI.selection.setAnchors(found);
        }
      } else if (d.kind === 'move') {
        endMove(d);
      } else {
        clearFeedback();
        if (d.moved) {
          AI.commit(d.kind === 'anchor' ? 'Move Anchors' :
                    d.kind === 'handle' ? 'Move Handle' : 'Reshape Segment');
        }
      }
    },

    hover(e, pt) {
      if (AI.canvas.isSpacePanning()) return;
      const paths = pathNodes();
      if (AI.canvas.hitAnchor(pt, paths)) { AI.canvas.setCursor('move'); return; }
      if (AI.canvas.hitSegment(pt, paths)) { AI.canvas.setCursor('move'); return; }
      AI.canvas.setCursor('default');
    },

    keyDown(e) {
      if (e.key === 'Escape' && !AI.selection.isEmpty()) { AI.selection.clear(); return true; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && AI.selection.anchorCount()) {
        return deleteSelectedAnchors();
      }
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const dir = dirs[e.key];
      if (!dir) return false;
      const inc = (AI.state.prefs.keyboardIncrement || 1) * (e.shiftKey ? 10 : 1);
      const dx = dir[0] * inc, dy = dir[1] * inc;
      if (AI.selection.anchorCount()) {
        for (const a of AI.selection.anchorList()) {
          const n = AI.model.byId(a.nodeId);
          if (!n || n.kind !== 'path') continue;
          const sp = n.subpaths[a.sp];
          const p = sp && sp.points[a.pt];
          if (!p) continue;
          p.x += dx; p.y += dy;
          p.inX += dx; p.inY += dy;
          p.outX += dx; p.outY += dy;
        }
        AI.model.touch();
        AI.commitDebounced('Move Anchors');
        return true;
      }
      if (!AI.selection.isEmpty()) {
        AI.model.translate(AI.selection.get().filter(n => n.kind !== 'layer'), dx, dy);
        AI.commitDebounced('Move');
        return true;
      }
      return false;
    },

    deactivate() { drag = null; clearFeedback(); }
  });
})();

/* ============================================================================
   3) GROUP SELECTION TOOL
   ============================================================================ */
(function () {
  let drag = null;
  let lastClick = null; /* {leafId, idx} — consecutive clicks climb the group chain */

  AI.tools.register({
    id: 'groupselect', name: 'Group Selection', group: 20, flyout: 1,
    cursor: 'default', selectionUI: 'bbox', icon: ICON_GROUPSELECT,

    pointerDown(e, pt) {
      drag = null;
      const hit = AI.canvas.hit(pt, { deep: true });
      if (!hit) {
        lastClick = null;
        if (!e.shiftKey) AI.selection.clear();
        drag = { kind: 'marquee', start: pt, shift: e.shiftKey };
        return;
      }
      const chain = ancestorChain(hit.node);
      let idx = 0;
      if (lastClick && lastClick.leafId === chain[0].id) {
        const prev = chain[Math.min(lastClick.idx, chain.length - 1)];
        if (prev && AI.selection.has(prev.id)) idx = Math.min(lastClick.idx + 1, chain.length - 1);
      }
      const target = chain[idx];
      lastClick = { leafId: chain[0].id, idx };
      if (e.shiftKey) {
        AI.selection.toggle(target);
        if (!AI.selection.has(target)) return;
      } else if (!AI.selection.has(target.id)) {
        AI.selection.set(target);
      }
      drag = beginMove(pt, true);
    },

    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.kind === 'marquee') AI.canvas.drawMarquee(rectFrom(drag.start, pt));
      else if (drag.kind === 'move') updateMove(drag, e, pt);
    },

    pointerUp(e, pt) {
      const d = drag; drag = null;
      if (!d) return;
      if (d.kind === 'marquee') {
        AI.canvas.drawMarquee(null);
        const rect = rectFrom(d.start, pt);
        if (rectIsClick(rect)) return;
        const hits = topLevelInRect(rect);
        if (hits.length) d.shift ? AI.selection.add(hits) : AI.selection.set(hits);
      } else if (d.kind === 'move') {
        endMove(d);
      }
    },

    hover(e, pt) {
      if (AI.canvas.isSpacePanning()) return;
      const hit = AI.canvas.hit(pt, { deep: true });
      AI.canvas.setCursor(hit && AI.selection.has(hit.node) ? 'move' : 'default');
    },

    keyDown(e) {
      if (e.key === 'Escape' && !AI.selection.isEmpty()) { AI.selection.clear(); return true; }
      return false;
    },

    deactivate() { drag = null; lastClick = null; clearFeedback(); }
  });
})();

/* ============================================================================
   4) MAGIC WAND TOOL (Y)
   ============================================================================ */
(function () {
  const TOL = 32;

  function rgbClose(c1, c2) {
    const p = AI.color.parse(c1), q = AI.color.parse(c2);
    return Math.abs(p.r - q.r) <= TOL && Math.abs(p.g - q.g) <= TOL && Math.abs(p.b - q.b) <= TOL;
  }
  function paintsSimilar(a, b) {
    const ta = a && a.type ? a.type : 'none';
    const tb = b && b.type ? b.type : 'none';
    if (ta !== tb) return false;
    if (ta === 'none') return true;
    if (ta === 'color') return rgbClose(a.color, b.color);
    /* gradients: same stop count, every stop color within tolerance */
    const sa = a.stops || [], sb = b.stops || [];
    if (sa.length !== sb.length) return false;
    for (let i = 0; i < sa.length; i++) {
      if (!rgbClose(sa[i].color, sb[i].color)) return false;
    }
    return true;
  }

  AI.tools.register({
    id: 'magicwand', name: 'Magic Wand', shortcut: 'Y', group: 30, flyout: 0,
    cursor: 'crosshair', selectionUI: 'bbox', icon: ICON_MAGICWAND,

    pointerDown(e, pt) {
      const hit = AI.canvas.hit(pt, { deep: true });
      if (!hit) {
        if (!e.shiftKey) AI.selection.clear();
        return;
      }
      const leaf = hit.leaf || hit.node;
      if (!leaf.style || !leaf.style.fill) { /* e.g. images have no fill paint */
        e.shiftKey ? AI.selection.add(leaf) : AI.selection.set(leaf);
        return;
      }
      const ref = leaf.style.fill;
      const matches = AI.model.drawables().filter(n => n.style && n.style.fill && paintsSimilar(n.style.fill, ref));
      if (!matches.length) return;
      if (e.altKey) AI.selection.remove(matches);
      else if (e.shiftKey) AI.selection.add(matches);
      else AI.selection.set(matches);
      hint(AI.selection.count() + ' object' + (AI.selection.count() === 1 ? '' : 's') + ' selected');
    },

    keyDown(e) {
      if (e.key === 'Escape' && !AI.selection.isEmpty()) { AI.selection.clear(); return true; }
      return false;
    },

    deactivate() { hint(''); }
  });
})();

/* ============================================================================
   5) LASSO TOOL (Q)
   ============================================================================ */
(function () {
  let lasso = null; /* {pts:[], el, shift} */

  function drawLasso() {
    if (!lasso) return;
    const z = AI.canvas.zoom;
    if (lasso.el && lasso.el.parentNode) lasso.el.remove();
    lasso.el = AI.util.svgEl('polygon', {
      points: lasso.pts.map(p => p.x + ',' + p.y).join(' '),
      fill: 'rgba(63,138,224,0.06)', stroke: '#3f8ae0',
      'stroke-width': 1 / z, 'stroke-dasharray': (3 / z) + ' ' + (3 / z),
      'pointer-events': 'none'
    });
    AI.canvas.overlayDoc.append(lasso.el);
  }
  function removeLassoEl() {
    if (lasso && lasso.el && lasso.el.parentNode) lasso.el.remove();
  }

  AI.tools.register({
    id: 'lasso', name: 'Lasso', shortcut: 'Q', group: 40, flyout: 0,
    cursor: 'crosshair', selectionUI: 'anchors', icon: ICON_LASSO,

    pointerDown(e, pt) {
      lasso = { pts: [pt], el: null, shift: e.shiftKey };
    },

    pointerMove(e, pt) {
      if (!lasso) return;
      const last = lasso.pts[lasso.pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) * AI.canvas.zoom < 2) return;
      lasso.pts.push(pt);
      drawLasso();
    },

    pointerUp(e, pt) {
      if (!lasso) return;
      removeLassoEl();
      const poly = lasso.pts;
      const shift = lasso.shift;
      lasso = null;
      if (poly.length < 3) { /* just a click */
        if (!shift) AI.selection.clear();
        return;
      }
      /* anchors inside the polygon, like a direct-selection marquee */
      const found = [];
      for (const n of AI.model.drawables()) {
        if (n.kind !== 'path') continue;
        n.subpaths.forEach((sp, si) => {
          sp.points.forEach((p, pi) => {
            if (pointInPoly({ x: p.x, y: p.y }, poly)) found.push({ nodeId: n.id, sp: si, pt: pi });
          });
        });
      }
      if (found.length) {
        const nodeIds = [...new Set(found.map(f => f.nodeId))];
        if (shift) {
          const merged = AI.selection.anchorList().concat(found);
          AI.selection.add(nodeIds);
          AI.selection.setAnchors(merged);
        } else {
          AI.selection.set(nodeIds);
          AI.selection.setAnchors(found);
        }
        return;
      }
      /* no path anchors inside: fall back to whole objects (bounds center inside) */
      const objs = topLevelObjects().filter(n => {
        const b = AI.model.bounds(n);
        return b && pointInPoly({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, poly);
      });
      if (objs.length) shift ? AI.selection.add(objs) : AI.selection.set(objs);
      else if (!shift) AI.selection.clear();
    },

    keyDown(e) {
      if (e.key === 'Escape') {
        if (lasso) { removeLassoEl(); lasso = null; return true; }
        if (!AI.selection.isEmpty()) { AI.selection.clear(); return true; }
      }
      return false;
    },

    deactivate() { removeLassoEl(); lasso = null; clearFeedback(); }
  });
})();

})();
