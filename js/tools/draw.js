/* Adoby Illistrator — tools/draw.js
   Freehand & cutting tools: Pencil, Smooth, Path Eraser, Paintbrush, Blob Brush,
   Eraser, Scissors, Knife. */
(function () {
'use strict';

const G = () => AI.geom;
const zoom = () => (AI.canvas && AI.canvas.zoom) || 1;

/* ============================== icons (original glyphs) ============================== */
function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
const ICONS = {
  pencil: icon('<path d="M3 13l.7-2.9L10.4 3.4a1.55 1.55 0 0 1 2.2 2.2L5.9 12.3 3 13z"/><path d="M9.5 4.3l2.2 2.2"/>'),
  smooth: icon('<path d="M2 11.5C4.5 5.5 6.8 5.6 8.5 8.5s3.6 3 5.5-2"/><rect x="7.2" y="7.4" width="2" height="2" transform="rotate(45 8.2 8.4)" fill="currentColor" stroke="none"/>'),
  patheraser: icon('<path d="M2 13.5h12" stroke-dasharray="2 1.7"/><path d="M4.5 11l.6-2.4 5.3-5.4a1.4 1.4 0 0 1 2 2L7.1 10.6 4.5 11z"/>'),
  brush: icon('<path d="M13.5 2.5C10.5 3.5 7.5 6 5.6 8.9l1.5 1.5C10 8.5 12.5 5.5 13.5 2.5z"/><path d="M5.2 9.3C3.6 9.6 2.6 11 2.5 13.5c2.5-.1 3.9-1.1 4.2-2.7"/>'),
  blob: icon('<path d="M5.5 3.2C8.5 1.6 13 3 13.2 6.4c.2 3-2.4 4-2 6 .3 1.6-2.7 1.9-4.7.9C4.2 12.1 2.6 10 3 7.6c.3-2 1-3.5 2.5-4.4z"/><circle cx="7.8" cy="7.6" r="1.6" fill="currentColor" stroke="none"/>'),
  eraser: icon('<path d="M8.9 2.9l4.2 4.2c.4.4.4 1 0 1.4L9 12.6H6.2L2.9 9.3c-.4-.4-.4-1 0-1.4l4.6-4.6c.4-.4 1-.4 1.4 0z"/><path d="M5 6.6l4.4 4.4"/><path d="M4 14h10"/>'),
  scissors: icon('<circle cx="4.3" cy="12" r="1.7"/><circle cx="11.7" cy="12" r="1.7"/><path d="M5.5 10.7L12.3 2.6M10.5 10.7L3.7 2.6"/>'),
  knife: icon('<path d="M2.5 13.5C6.5 12.8 10.8 9.6 13.2 4.9L11.1 2.8C7.4 5.1 3.9 9.6 2.5 13.5z"/><path d="M5.2 10.8l.9.9"/>')
};

/* ============================== small helpers ============================== */
function cloneAnchor(p) {
  return { x: p.x, y: p.y, inX: p.inX, inY: p.inY, outX: p.outX, outY: p.outY };
}
function polyD(pts) {
  if (!pts || !pts.length) return '';
  let d = 'M' + pts[0].x + ' ' + pts[0].y;
  for (let i = 1; i < pts.length; i++) d += 'L' + pts[i].x + ' ' + pts[i].y;
  return d;
}
function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
/* param on segment ab of the intersection with cd, or null */
function segSegParam(a, b, c, d) {
  const rX = b.x - a.x, rY = b.y - a.y, sX = d.x - c.x, sY = d.y - c.y;
  const den = rX * sY - rY * sX;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * sY - (c.y - a.y) * sX) / den;
  const u = ((c.x - a.x) * rY - (c.y - a.y) * rX) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return t;
}
function paintColor(p, fb) {
  if (!p || p.type === 'none') return fb || '#888888';
  if (p.type === 'color') return p.color;
  if (p.stops && p.stops.length) return p.stops[0].color;
  return fb || '#888888';
}
function paintsEqual(a, b) {
  a = a || { type: 'none' }; b = b || { type: 'none' };
  if (a.type !== b.type) return false;
  if (a.type === 'color') {
    const aa = a.alpha === undefined ? 1 : a.alpha, bb = b.alpha === undefined ? 1 : b.alpha;
    return String(a.color).toLowerCase() === String(b.color).toLowerCase() && aa === bb;
  }
  try { return JSON.stringify(a) === JSON.stringify(b); } catch (err) { return false; }
}
function collectPaths(nodes, out) {
  for (const n of nodes || []) {
    if (!n) continue;
    if (n.kind === 'path') out.push(n);
    else if (n.children) collectPaths(n.children, out);
  }
  return out;
}
function selectedPaths() { return collectPaths(AI.selection.get(), []); }
function allPathsBottomTop() { return AI.model.drawables().filter(n => n.kind === 'path'); }

/* trail smoothing (1-pass weighted moving average) */
function smoothTrail(pts) {
  if (!pts || pts.length < 3) return (pts || []).slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    out.push({
      x: (pts[i - 1].x + pts[i].x * 2 + pts[i + 1].x) / 4,
      y: (pts[i - 1].y + pts[i].y * 2 + pts[i + 1].y) / 4
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/* offset a polyline by width/2 on each side -> closed polygon (with end caps) */
function offsetTrail(pts, width) {
  const w = width / 2;
  const n = pts.length;
  if (n === 1) {
    const poly = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      poly.push({ x: pts[0].x + Math.cos(a) * w, y: pts[0].y + Math.sin(a) * w });
    }
    return poly;
  }
  const dirs = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    dirs.push({ x: dx / l, y: dy / l });
  }
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const nx = -dirs[i].y, ny = dirs[i].x;
    left.push({ x: pts[i].x + nx * w, y: pts[i].y + ny * w });
    right.push({ x: pts[i].x - nx * w, y: pts[i].y - ny * w });
  }
  const endCap = { x: pts[n - 1].x + dirs[n - 1].x * w, y: pts[n - 1].y + dirs[n - 1].y * w };
  const startCap = { x: pts[0].x - dirs[0].x * w, y: pts[0].y - dirs[0].y * w };
  right.reverse();
  return left.concat([endCap], right, [startCap]);
}

/* fit a raw trail into a smooth open subpath */
function fitTrail(trail) {
  const zz = zoom();
  const simplified = G().rdp(trail, 1.5 / zz);
  const sp = G().fitCurve(simplified, 6 / zz);
  if (!sp || sp.points.length < 2) return null;
  return sp;
}
/* mark a fitted subpath closed, snapping last anchor onto the first */
function closeFitted(sp, snapTol) {
  const pts = sp.points;
  if (pts.length >= 3 && G().dist(pts[0], pts[pts.length - 1]) <= snapTol) {
    pts[0].inX = pts[pts.length - 1].inX;
    pts[0].inY = pts[pts.length - 1].inY;
    pts.pop();
  }
  sp.closed = true;
}

/* ---------- boolean op wrapper (feature-detected, alias-tolerant) ---------- */
const OP_ALIASES = {
  union: ['union', 'unite', 'add'],
  difference: ['difference', 'subtract', 'minus'],
  intersect: ['intersect', 'intersection']
};
function boolSps(a, b, op) {
  if (!AI.pathops || !AI.pathops.booleanSubpaths) return null;
  for (const name of OP_ALIASES[op] || [op]) {
    try {
      const r = AI.pathops.booleanSubpaths(a, b, name);
      if (Array.isArray(r)) return r;
      if (r) return r;
    } catch (err) { /* try next alias */ }
  }
  return null;
}

/* do two subpath sets overlap? (edge crossing or containment) */
function overlapsSubpaths(a, b) {
  const ba = G().subpathsBounds(a), bb = G().subpathsBounds(b);
  if (!G().boundsIntersect(ba, bb)) return false;
  const pa = G().flattenSubpaths(a, 0.6), pb = G().flattenSubpaths(b, 0.6);
  for (const polyA of pa) {
    for (const polyB of pb) {
      for (let i = 0; i + 1 < polyA.length; i++) {
        for (let j = 0; j + 1 < polyB.length; j++) {
          if (segSegParam(polyA[i], polyA[i + 1], polyB[j], polyB[j + 1]) !== null) return true;
        }
      }
    }
  }
  for (const polyA of pa) if (polyA.length && G().pointInSubpaths(polyA[0], b, 'nonzero')) return true;
  for (const polyB of pb) if (polyB.length && G().pointInSubpaths(polyB[0], a, 'nonzero')) return true;
  return false;
}

/* intersections of a polyline trail with subpath segments -> [{sp,seg,t}] */
function collectIntersections(trail, sps) {
  const hits = [];
  if (!trail || trail.length < 2) return hits;
  const tb = G().boundsInflate(G().pointsBounds(trail), 0.5);
  sps.forEach((sp, spIdx) => {
    const sb = G().subpathBounds(sp);
    if (!G().boundsIntersect(tb, sb)) return;
    for (const s of G().subpathSegments(sp)) {
      if (G().segIsLine(s.a, s.b)) {
        const p0 = { x: s.a.x, y: s.a.y }, p1 = { x: s.b.x, y: s.b.y };
        for (let q = 0; q + 1 < trail.length; q++) {
          const t = segSegParam(p0, p1, trail[q], trail[q + 1]);
          if (t !== null) hits.push({ sp: spIdx, seg: s.i, t });
        }
      } else {
        const c = G().segCubic(s.a, s.b);
        const N = 24;
        let prev = { x: c[0].x, y: c[0].y }, tPrev = 0;
        for (let k = 1; k <= N; k++) {
          const tk = k / N, p = G().evalCubic(c, tk);
          for (let q = 0; q + 1 < trail.length; q++) {
            const u = segSegParam(prev, p, trail[q], trail[q + 1]);
            if (u !== null) hits.push({ sp: spIdx, seg: s.i, t: tPrev + (tk - tPrev) * u });
          }
          prev = p; tPrev = tk;
        }
      }
    }
  });
  return hits;
}

/* delete marked anchor indices from a subpath -> array of surviving subpaths */
function splitSurvivors(sp, deleted) {
  const n = sp.points.length;
  let survCount = 0;
  for (let i = 0; i < n; i++) if (!deleted.has(i)) survCount++;
  if (survCount === n) return [sp];
  if (survCount === 0) return [];
  const runs = [];
  let run = [];
  if (!sp.closed) {
    for (let i = 0; i < n; i++) {
      if (deleted.has(i)) { if (run.length) { runs.push(run); run = []; } }
      else run.push(i);
    }
    if (run.length) runs.push(run);
  } else {
    let start = 0;
    while (start < n && !deleted.has(start)) start++;
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (deleted.has(i)) { if (run.length) { runs.push(run); run = []; } }
      else run.push(i);
    }
    if (run.length) runs.push(run);
  }
  const out = [];
  for (const r of runs) {
    if (r.length < 2) continue;
    const pts = r.map(i => cloneAnchor(sp.points[i]));
    pts[0].inX = pts[0].x; pts[0].inY = pts[0].y;
    const lastP = pts[pts.length - 1];
    lastP.outX = lastP.x; lastP.outY = lastP.y;
    out.push({ closed: false, points: pts });
  }
  return out;
}

/* delete anchors of a node within radius of a trail; returns true if changed */
function eraseAnchorsUnderTrail(node, trail, radius) {
  let any = false;
  const newSps = [];
  for (const sp of node.subpaths) {
    const del = new Set();
    sp.points.forEach((p, pi) => {
      if (trail.length === 1) {
        if (G().dist(p, trail[0]) <= radius) del.add(pi);
        return;
      }
      for (let q = 0; q + 1 < trail.length; q++) {
        if (distToSeg(p, trail[q], trail[q + 1]) <= radius) { del.add(pi); break; }
      }
    });
    if (!del.size) { newSps.push(sp); continue; }
    any = true;
    newSps.push(...splitSurvivors(sp, del));
  }
  if (!any) return false;
  if (!newSps.length) AI.model.remove(node);
  else { node.subpaths = newSps; node.shape = null; }
  return true;
}

/* cut a subpath at the given anchor indices -> array of open subpaths (or null) */
function cutSubpathAt(sp, indices) {
  const n = sp.points.length;
  let idxs = [...new Set(indices)].filter(i => i >= 0 && i < n).sort((a, b) => a - b);
  if (n < 2) return null;
  const pieces = [];
  if (sp.closed) {
    if (!idxs.length) return null;
    const base = idxs[0];
    const rel = idxs.map(i => (i - base + n) % n).sort((a, b) => a - b);
    const lin = [];
    for (let k = 0; k < n; k++) lin.push(cloneAnchor(sp.points[(base + k) % n]));
    lin.push(cloneAnchor(sp.points[base]));
    const cuts = rel.concat([n]);
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c], b = cuts[c + 1];
      if (b - a < 1) continue;
      const seg = lin.slice(a, b + 1).map(cloneAnchor);
      seg[0].inX = seg[0].x; seg[0].inY = seg[0].y;
      const lp = seg[seg.length - 1];
      lp.outX = lp.x; lp.outY = lp.y;
      pieces.push({ closed: false, points: seg });
    }
  } else {
    idxs = idxs.filter(i => i > 0 && i < n - 1);
    if (!idxs.length) return null;
    const cuts = [0].concat(idxs, [n - 1]);
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c], b = cuts[c + 1];
      if (b - a < 1) continue;
      const seg = sp.points.slice(a, b + 1).map(cloneAnchor);
      if (c > 0) { seg[0].inX = seg[0].x; seg[0].inY = seg[0].y; }
      if (c + 1 < cuts.length - 1) {
        const lp = seg[seg.length - 1];
        lp.outX = lp.x; lp.outY = lp.y;
      }
      pieces.push({ closed: false, points: seg });
    }
  }
  return pieces.length ? pieces : null;
}

/* group boolean-result subpaths into disjoint islands (holes stay with containers) */
function separateIslands(sps) {
  if (!sps || sps.length <= 1) return [sps || []];
  const n = sps.length;
  const first = sps.map(sp => sp.points && sp.points.length ? { x: sp.points[0].x, y: sp.points[0].y } : null);
  const depth = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!first[i]) continue;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      if (G().pointInSubpaths(first[i], [sps[j]], 'nonzero')) depth[i]++;
    }
  }
  const islands = [], rootIdx = [];
  for (let i = 0; i < n; i++) {
    if (depth[i] % 2 === 0) { rootIdx.push(i); islands.push([sps[i]]); }
  }
  for (let i = 0; i < n; i++) {
    if (depth[i] % 2 === 0) continue;
    let best = -1, bestArea = Infinity;
    for (let k = 0; k < rootIdx.length; k++) {
      const j = rootIdx[k];
      if (first[i] && G().pointInSubpaths(first[i], [sps[j]], 'nonzero')) {
        const b = G().subpathBounds(sps[j]);
        const area = b ? b.w * b.h : Infinity;
        if (area < bestArea) { bestArea = area; best = k; }
      }
    }
    if (best >= 0) islands[best].push(sps[i]);
    else islands.push([sps[i]]);
  }
  return islands.filter(isl => isl.length);
}

/* recompute an anchor's handles as catmull-rom from its neighbors */
function catmullHandles(sp, i) {
  const pts = sp.points, n = pts.length;
  const p = pts[i];
  const prev = i > 0 ? pts[i - 1] : (sp.closed ? pts[n - 1] : null);
  const next = i < n - 1 ? pts[i + 1] : (sp.closed ? pts[0] : null);
  if (prev && next) {
    const vx = (next.x - prev.x) / 6, vy = (next.y - prev.y) / 6;
    p.outX = p.x + vx; p.outY = p.y + vy;
    p.inX = p.x - vx; p.inY = p.y - vy;
  } else if (next) {
    p.outX = p.x + (next.x - p.x) / 3; p.outY = p.y + (next.y - p.y) / 3;
    p.inX = p.x; p.inY = p.y;
  } else if (prev) {
    p.inX = p.x + (prev.x - p.x) / 3; p.inY = p.y + (prev.y - p.y) / 3;
    p.outX = p.x; p.outY = p.y;
  }
}

/* insert a new path node right after `node` in its parent (style copied) */
function addSibling(node, subpaths) {
  const nn = AI.model.create('path', { subpaths, style: AI.util.clone(node.style) });
  const parent = AI.model.getParent(node) || AI.model.activeLayer();
  const list = parent.children || [];
  const idx = list.findIndex(c => c.id === node.id);
  if (idx >= 0) AI.model.add(nn, parent, idx + 1);
  else AI.model.add(nn, parent);
  return nn;
}

/* ============================== overlay preview management ============================== */
let previewEls = [];
function overlayAdd(el) {
  el.setAttribute('pointer-events', 'none');
  AI.canvas.overlayDoc.append(el);
  previewEls.push(el);
  return el;
}
function overlayEnsure(el) {
  if (el && !el.isConnected) AI.canvas.overlayDoc.append(el);
}
function overlayClear() {
  previewEls.forEach(el => el.remove());
  previewEls = [];
}

/* [ / ] brush size keys */
function sizeKeyDown(e, label) {
  if (e.key !== '[' && e.key !== ']') return false;
  let w = AI.state.strokeWidth || 3;
  const step = w <= 2 ? 0.5 : (w < 10 ? 1 : 2);
  w = e.key === '[' ? Math.max(0.5, w - step) : Math.min(500, w + step);
  AI.state.strokeWidth = Math.round(w * 10) / 10;
  AI.emit('color:changed');
  AI.ui.hint((label || 'Brush size') + ': ' + AI.state.strokeWidth + ' px');
  return true;
}

/* ============================== 1. PENCIL ============================== */
let pencilSt = null;
let contMarker = null;

function findContinueTarget(pt) {
  const tol = 8 / zoom();
  for (const n of selectedPaths()) {
    for (let si = 0; si < n.subpaths.length; si++) {
      const sp = n.subpaths[si];
      if (sp.closed || sp.points.length < 2) continue;
      const f = sp.points[0], l = sp.points[sp.points.length - 1];
      if (G().dist(pt, l) <= tol) return { id: n.id, sp: si, atStart: false, x: l.x, y: l.y };
      if (G().dist(pt, f) <= tol) return { id: n.id, sp: si, atStart: true, x: f.x, y: f.y };
    }
  }
  return null;
}
function updateContinueMarker(pos) {
  if (!pos) {
    if (contMarker) { contMarker.remove(); contMarker = null; }
    return;
  }
  const zz = zoom();
  if (!contMarker || !contMarker.isConnected) {
    contMarker = AI.util.svgEl('circle', { fill: 'none', stroke: '#3f8ae0', 'pointer-events': 'none' });
    AI.canvas.overlayDoc.append(contMarker);
  }
  contMarker.setAttribute('cx', pos.x);
  contMarker.setAttribute('cy', pos.y);
  contMarker.setAttribute('r', 5 / zz);
  contMarker.setAttribute('stroke-width', 1.2 / zz);
}

AI.tools.register({
  id: 'pencil', name: 'Pencil Tool', shortcut: 'N', icon: ICONS.pencil,
  group: 100, flyout: 0, cursor: 'crosshair', selectionUI: 'anchors',
  activate() {
    AI.ui.hint('Pencil: drag to draw a freehand path. Start on an endpoint of a selected open path to continue it.');
  },
  deactivate() {
    overlayClear();
    updateContinueMarker(null);
    pencilSt = null;
  },
  hover(e, pt) {
    updateContinueMarker(findContinueTarget(pt));
  },
  pointerDown(e, pt) {
    updateContinueMarker(null);
    const cont = findContinueTarget(pt);
    const start = cont ? { x: cont.x, y: cont.y } : { x: pt.x, y: pt.y };
    const zz = zoom();
    pencilSt = {
      trail: [start],
      cont,
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 / zz,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }))
    };
  },
  pointerMove(e, pt) {
    if (!pencilSt) return;
    const zz = zoom();
    const last = pencilSt.trail[pencilSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    pencilSt.trail.push({ x: pt.x, y: pt.y });
    overlayEnsure(pencilSt.el);
    pencilSt.el.setAttribute('d', polyD(pencilSt.trail));
    pencilSt.el.setAttribute('stroke-width', 1 / zz);
  },
  pointerUp() {
    const st = pencilSt;
    pencilSt = null;
    if (!st) return;
    overlayClear();
    if (st.trail.length < 2) return;
    const zz = zoom();
    const fitted = fitTrail(st.trail);
    if (!fitted) return;
    if (st.cont) {
      const node = AI.model.byId(st.cont.id);
      const sp = node && node.subpaths[st.cont.sp];
      if (node && sp && !sp.closed) {
        if (st.cont.atStart) G().reverseSubpath(sp);
        const pts = sp.points;
        const lastA = pts[pts.length - 1];
        const f = fitted.points;
        lastA.outX = f[0].outX; lastA.outY = f[0].outY;
        for (let i = 1; i < f.length; i++) pts.push(f[i]);
        const firstA = pts[0];
        if (pts.length > 2 && G().dist(pts[pts.length - 1], firstA) <= 8 / zz) {
          firstA.inX = pts[pts.length - 1].inX;
          firstA.inY = pts[pts.length - 1].inY;
          pts.pop();
          sp.closed = true;
        }
        node.shape = null;
        AI.selection.set(node);
        AI.model.touch();
        AI.commit('Pencil');
        return;
      }
    }
    if (G().dist(st.trail[0], st.trail[st.trail.length - 1]) <= 8 / zz && st.trail.length > 2) {
      closeFitted(fitted, 16 / zz);
    }
    const node = AI.model.create('path', { subpaths: [fitted], style: AI.model.defaultStyle() });
    AI.model.add(node);
    AI.selection.set(node);
    AI.commit('Pencil');
  }
});

/* ============================== 2. SMOOTH ============================== */
let smoothSt = null;

AI.tools.register({
  id: 'smooth', name: 'Smooth Tool', icon: ICONS.smooth,
  group: 100, flyout: 1, cursor: 'crosshair', selectionUI: 'anchors',
  activate() {
    AI.ui.hint('Smooth: drag along a selected path to smooth its anchors.');
  },
  deactivate() { overlayClear(); smoothSt = null; },
  pointerDown(e, pt) {
    const targets = selectedPaths();
    if (!targets.length) {
      AI.ui.hint('Smooth: select a path first, then drag along it.');
      smoothSt = null;
      return;
    }
    smoothSt = {
      targets, last: { x: pt.x, y: pt.y }, changed: false,
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: 'rgba(63,138,224,0.55)', 'stroke-width': 1 / zoom(),
        'stroke-linecap': 'round'
      })),
      trail: [{ x: pt.x, y: pt.y }]
    };
  },
  pointerMove(e, pt) {
    if (!smoothSt) return;
    const zz = zoom();
    if (G().dist(smoothSt.last, pt) < 2 / zz) return;
    const a = smoothSt.last, b = { x: pt.x, y: pt.y };
    const tol = 12 / zz;
    let touched = false;
    for (const node of smoothSt.targets) {
      for (const sp of node.subpaths) {
        const n = sp.points.length;
        if (n < 3) continue;
        const moved = [];
        for (let i = 0; i < n; i++) {
          const hasPrev = i > 0 || sp.closed;
          const hasNext = i < n - 1 || sp.closed;
          if (!hasPrev || !hasNext) continue;
          const p = sp.points[i];
          if (distToSeg(p, a, b) > tol) continue;
          const prev = sp.points[(i - 1 + n) % n], next = sp.points[(i + 1) % n];
          const mx = (prev.x + next.x) / 2, my = (prev.y + next.y) / 2;
          p.x += (mx - p.x) * 0.5;
          p.y += (my - p.y) * 0.5;
          moved.push(i);
        }
        if (moved.length) {
          const affected = new Set();
          for (const i of moved) {
            affected.add(i);
            if (i > 0 || sp.closed) affected.add((i - 1 + n) % n);
            if (i < n - 1 || sp.closed) affected.add((i + 1) % n);
          }
          for (const i of affected) catmullHandles(sp, i);
          node.shape = null;
          touched = true;
        }
      }
    }
    smoothSt.last = b;
    smoothSt.trail.push(b);
    overlayEnsure(smoothSt.el);
    smoothSt.el.setAttribute('d', polyD(smoothSt.trail));
    smoothSt.el.setAttribute('stroke-width', 1 / zz);
    if (touched) { smoothSt.changed = true; AI.model.touch(); }
  },
  pointerUp() {
    const st = smoothSt;
    smoothSt = null;
    overlayClear();
    if (st && st.changed) AI.commit('Smooth');
  }
});

/* ============================== 3. PATH ERASER ============================== */
let peSt = null;

AI.tools.register({
  id: 'patheraser', name: 'Path Eraser Tool', icon: ICONS.patheraser,
  group: 100, flyout: 2, cursor: 'crosshair', selectionUI: 'anchors',
  activate() {
    AI.ui.hint('Path Eraser: drag along a selected path to erase the anchors beneath the pointer.');
  },
  deactivate() { overlayClear(); peSt = null; },
  pointerDown(e, pt) {
    const targets = selectedPaths();
    if (!targets.length) {
      AI.ui.hint('Path Eraser: select a path first, then drag along it.');
      peSt = null;
      return;
    }
    peSt = {
      targets,
      trail: [{ x: pt.x, y: pt.y }],
      markKeys: new Set(),
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: 'rgba(240,80,80,0.7)', 'stroke-width': 1 / zoom(),
        'stroke-linecap': 'round'
      })),
      markG: overlayAdd(AI.util.svgEl('g', {}))
    };
  },
  pointerMove(e, pt) {
    if (!peSt) return;
    const zz = zoom();
    const last = peSt.trail[peSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    const b = { x: pt.x, y: pt.y };
    peSt.trail.push(b);
    overlayEnsure(peSt.el);
    overlayEnsure(peSt.markG);
    peSt.el.setAttribute('d', polyD(peSt.trail));
    peSt.el.setAttribute('stroke-width', 1 / zz);
    const tol = 8 / zz;
    for (const node of peSt.targets) {
      node.subpaths.forEach((sp, si) => {
        sp.points.forEach((p, pi) => {
          const key = node.id + ':' + si + ':' + pi;
          if (peSt.markKeys.has(key)) return;
          if (distToSeg(p, last, b) <= tol) {
            peSt.markKeys.add(key);
            const c = AI.util.svgEl('circle', {
              cx: p.x, cy: p.y, r: 3 / zz,
              fill: 'rgba(240,80,80,0.85)', stroke: 'none', 'pointer-events': 'none'
            });
            peSt.markG.append(c);
          }
        });
      });
    }
  },
  pointerUp() {
    const st = peSt;
    peSt = null;
    overlayClear();
    if (!st) return;
    const zz = zoom();
    let changed = false;
    for (const node of st.targets) {
      changed = eraseAnchorsUnderTrail(node, st.trail, 8 / zz) || changed;
    }
    if (changed) {
      AI.selection.clearAnchors();
      AI.model.touch();
      AI.commit('Path Eraser');
    }
  }
});

/* ============================== 4. PAINTBRUSH ============================== */
let brushSt = null;

function brushStrokePaint() {
  if (AI.state.stroke && AI.state.stroke.type !== 'none') return AI.util.clone(AI.state.stroke);
  if (AI.state.fill && AI.state.fill.type !== 'none') return AI.util.clone(AI.state.fill);
  return { type: 'color', color: '#000000', alpha: 1 };
}

/* PointerEvent.pressure per sample (0.5 = nominal for mice / unsupported devices) */
function pressureOf(e) {
  return (e && typeof e.pressure === 'number' && e.pressure > 0) ? Math.min(1, e.pressure) : 0.5;
}
/* Resample the recorded pressures to one value per fitted anchor (nearest trail sample).
   Returns null when pressure carried no real information (mouse, or a flat pen stroke). */
function resampleBrushPressures(st, sp) {
  if (!st.pen || !st.pressures || !sp || st.pressures.length !== st.trail.length) return null;
  let mn = Infinity, mx = -Infinity;
  for (const p of st.pressures) { if (p < mn) mn = p; if (p > mx) mx = p; }
  if (!(mx - mn > 0.03)) return null;
  return sp.points.map(a => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < st.trail.length; i++) {
      const dx = st.trail[i].x - a.x, dy = st.trail[i].y - a.y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; bi = i; }
    }
    return Math.round(st.pressures[bi] * 1000) / 1000;
  });
}
/* active brush definition from the wave-2 brush engine (feature-detected) */
function activeBrushDef() {
  if (!AI.brushes || !AI.brushes.active || !AI.brushes.get) return null;
  return AI.brushes.get(AI.brushes.active);
}

AI.tools.register({
  id: 'brush', name: 'Paintbrush Tool', shortcut: 'B', icon: ICONS.brush,
  group: 90, flyout: 0, cursor: 'crosshair', selectionUI: 'outline',
  activate() {
    const def = activeBrushDef();
    AI.ui.hint('Paintbrush: drag to paint a stroked path. [ and ] adjust brush size.' +
      (def ? ' Active brush: ' + def.name + '.' : (AI.brushes ? ' No brush active (plain stroke) — pick one in the Brushes panel.' : '')));
  },
  deactivate() { overlayClear(); brushSt = null; },
  keyDown(e) { return sizeKeyDown(e, 'Brush size'); },
  pointerDown(e, pt) {
    const w = AI.state.strokeWidth || 3;
    brushSt = {
      trail: [{ x: pt.x, y: pt.y }],
      pressures: [pressureOf(e)],
      pen: !!(e && e.pointerType === 'pen'),
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: paintColor(brushStrokePaint()), 'stroke-width': w,
        opacity: 0.85, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }))
    };
  },
  pointerMove(e, pt) {
    if (!brushSt) return;
    const zz = zoom();
    const last = brushSt.trail[brushSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    brushSt.trail.push({ x: pt.x, y: pt.y });
    brushSt.pressures.push(pressureOf(e));
    overlayEnsure(brushSt.el);
    brushSt.el.setAttribute('d', polyD(brushSt.trail));
  },
  pointerUp() {
    const st = brushSt;
    brushSt = null;
    if (!st) return;
    overlayClear();
    if (st.trail.length < 2) return;
    const zz = zoom();
    const fitted = fitTrail(st.trail);
    if (!fitted) return;
    if (G().dist(st.trail[0], st.trail[st.trail.length - 1]) <= 8 / zz && st.trail.length > 2) {
      closeFitted(fitted, 16 / zz);
    }
    const style = AI.model.defaultStyle();
    style.fill = { type: 'none' };
    style.stroke = brushStrokePaint();
    style.strokeWidth = AI.state.strokeWidth || 3;
    style.cap = 'round';
    style.join = 'round';
    const node = AI.model.create('path', { subpaths: [fitted], style });
    /* wave-2 brush engine: tag the stroke with the active brush + per-anchor pen pressure */
    const def = activeBrushDef();
    if (def) {
      node.brush = { brushId: def.id, size: 1 };
      const widths = resampleBrushPressures(st, fitted);
      if (widths) node.brushWidths = widths;
    }
    AI.model.add(node);
    AI.selection.set(node);
    AI.commit('Paintbrush');
  }
});

/* ============================== 5. BLOB BRUSH ============================== */
let blobSt = null;

function blobFillPaint() {
  if (AI.state.fill && AI.state.fill.type !== 'none') return AI.util.clone(AI.state.fill);
  if (AI.state.stroke && AI.state.stroke.type !== 'none') return AI.util.clone(AI.state.stroke);
  return { type: 'color', color: '#000000', alpha: 1 };
}

AI.tools.register({
  id: 'blob', name: 'Blob Brush Tool', shortcut: 'Shift+B', icon: ICONS.blob,
  group: 90, flyout: 1, cursor: 'crosshair', selectionUI: 'outline',
  activate() {
    AI.ui.hint('Blob Brush: drag to paint a filled shape. Overlapping strokes of the same fill merge. [ and ] adjust size.');
  },
  deactivate() { overlayClear(); blobSt = null; },
  keyDown(e) { return sizeKeyDown(e, 'Blob Brush size'); },
  pointerDown(e, pt) {
    const w = Math.max(0.5, AI.state.strokeWidth || 3);
    blobSt = {
      trail: [{ x: pt.x, y: pt.y }],
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: paintColor(blobFillPaint()), 'stroke-width': w,
        opacity: 0.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }))
    };
    blobSt.el.setAttribute('d', polyD(blobSt.trail) + 'l0.01 0');
  },
  pointerMove(e, pt) {
    if (!blobSt) return;
    const zz = zoom();
    const last = blobSt.trail[blobSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    blobSt.trail.push({ x: pt.x, y: pt.y });
    overlayEnsure(blobSt.el);
    blobSt.el.setAttribute('d', polyD(blobSt.trail));
  },
  pointerUp() {
    const st = blobSt;
    blobSt = null;
    if (!st) return;
    overlayClear();
    const zz = zoom();
    const w = Math.max(0.5, AI.state.strokeWidth || 3);
    let blobSp;
    if (st.trail.length < 2) {
      blobSp = G().ellipseSubpath(st.trail[0].x, st.trail[0].y, w / 2, w / 2);
    } else {
      const sm = smoothTrail(st.trail);
      const poly = offsetTrail(sm, w);
      const fitInput = poly.concat([{ x: poly[0].x, y: poly[0].y }]);
      const maxErr = Math.max(0.4, Math.min(w * 0.25, 6 / zz));
      const sp = G().fitCurve(fitInput, maxErr);
      if (sp && sp.points.length >= 3) {
        closeFitted(sp, w);
        blobSp = sp;
      } else {
        blobSp = G().polylineToSubpath(poly, true);
      }
    }
    const fill = blobFillPaint();
    let acc = [blobSp];
    if (AI.pathops && AI.pathops.booleanSubpaths) {
      const candidates = allPathsBottomTop().filter(n =>
        n.blobBrush && n.style && paintsEqual(n.style.fill, fill));
      const merged = [];
      for (let i = candidates.length - 1; i >= 0; i--) {
        const cand = candidates[i];
        if (!overlapsSubpaths(acc, cand.subpaths)) continue;
        const u = boolSps(cand.subpaths, acc, 'union');
        if (!u || !u.length) continue;
        acc = u;
        merged.push(cand);
      }
      if (merged.length) {
        const keep = merged[0];
        keep.subpaths = acc;
        keep.shape = null;
        for (let i = 1; i < merged.length; i++) AI.model.remove(merged[i]);
        AI.selection.set(keep);
        AI.model.touch();
        AI.commit('Blob Brush');
        return;
      }
    }
    const style = AI.model.defaultStyle();
    style.fill = AI.util.clone(fill);
    style.stroke = { type: 'none' };
    style.fillRule = 'nonzero';
    const node = AI.model.create('path', { subpaths: acc, style, blobBrush: true });
    AI.model.add(node);
    AI.selection.set(node);
    AI.commit('Blob Brush');
  }
});

/* ============================== 6. ERASER ============================== */
let eraserSt = null;
let eraserCircle = null;

function eraserWidth() {
  return Math.max((AI.state.strokeWidth || 1) * 4, 10);
}
function showEraserCircle(pt) {
  const zz = zoom();
  if (!eraserCircle || !eraserCircle.isConnected) {
    eraserCircle = AI.util.svgEl('circle', { fill: 'none', stroke: '#777777', 'pointer-events': 'none' });
    AI.canvas.overlayDoc.append(eraserCircle);
  }
  eraserCircle.setAttribute('cx', pt.x);
  eraserCircle.setAttribute('cy', pt.y);
  eraserCircle.setAttribute('r', eraserWidth() / 2);
  eraserCircle.setAttribute('stroke-width', 1 / zz);
}
function hideEraserCircle() {
  if (eraserCircle) { eraserCircle.remove(); eraserCircle = null; }
}

AI.tools.register({
  id: 'eraser', name: 'Eraser Tool', shortcut: 'Shift+E', icon: ICONS.eraser,
  group: 110, flyout: 0, cursor: 'crosshair', selectionUI: 'outline',
  activate() {
    AI.ui.hint('Eraser: drag over artwork to erase. Works on the selection, or everything when nothing is selected. [ and ] adjust size.');
  },
  deactivate() { overlayClear(); hideEraserCircle(); eraserSt = null; },
  keyDown(e) { return sizeKeyDown(e, 'Eraser size (stroke width x4)'); },
  hover(e, pt) { showEraserCircle(pt); },
  pointerDown(e, pt) {
    showEraserCircle(pt);
    eraserSt = {
      trail: [{ x: pt.x, y: pt.y }],
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: 'rgba(160,160,160,0.4)', 'stroke-width': eraserWidth(),
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }))
    };
  },
  pointerMove(e, pt) {
    if (!eraserSt) return;
    showEraserCircle(pt);
    const zz = zoom();
    const last = eraserSt.trail[eraserSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    eraserSt.trail.push({ x: pt.x, y: pt.y });
    overlayEnsure(eraserSt.el);
    eraserSt.el.setAttribute('d', polyD(eraserSt.trail));
  },
  pointerUp() {
    const st = eraserSt;
    eraserSt = null;
    if (!st) return;
    overlayClear();
    const w = eraserWidth();
    let eraserSps;
    if (st.trail.length < 2) {
      eraserSps = [G().ellipseSubpath(st.trail[0].x, st.trail[0].y, w / 2, w / 2)];
    } else {
      const trail = G().rdp(smoothTrail(st.trail), 0.8 / zoom());
      eraserSps = [G().polylineToSubpath(offsetTrail(trail, w), true)];
    }
    const selP = selectedPaths();
    const targets = (selP.length ? selP : allPathsBottomTop()).slice();
    const eb = G().subpathsBounds(eraserSps);
    let changed = false;
    const havePathops = !!(AI.pathops && AI.pathops.booleanSubpaths);
    for (const node of targets) {
      const nb = G().subpathsBounds(node.subpaths);
      if (!G().boundsIntersect(nb, G().boundsInflate(eb, 0.5))) continue;
      const filled = node.style && node.style.fill && node.style.fill.type !== 'none';
      if (havePathops && filled) {
        if (!overlapsSubpaths(node.subpaths, eraserSps)) continue;
        const res = boolSps(node.subpaths, eraserSps, 'difference');
        if (!res) continue;
        if (!res.length) AI.model.remove(node);
        else { node.subpaths = res; node.shape = null; }
        changed = true;
      } else {
        changed = eraseAnchorsUnderTrail(node, st.trail, w / 2) || changed;
      }
    }
    if (changed) {
      AI.selection.clearAnchors();
      AI.model.touch();
      AI.commit('Eraser');
    }
  }
});

/* ============================== 7. SCISSORS ============================== */
let scissorsMarker = null;

function pathsForCutHit() {
  const sel = new Set(selectedPaths().map(n => n.id));
  const all = allPathsBottomTop();
  /* hitSegment scans from the END of the list -> put selected paths last (highest priority) */
  return all.filter(n => !sel.has(n.id)).concat(all.filter(n => sel.has(n.id)));
}
function updateScissorsMarker(pos) {
  if (!pos) {
    if (scissorsMarker) { scissorsMarker.remove(); scissorsMarker = null; }
    return;
  }
  const zz = zoom();
  if (!scissorsMarker || !scissorsMarker.isConnected) {
    scissorsMarker = AI.util.svgEl('circle', { fill: 'none', stroke: '#e05555', 'pointer-events': 'none' });
    AI.canvas.overlayDoc.append(scissorsMarker);
  }
  scissorsMarker.setAttribute('cx', pos.x);
  scissorsMarker.setAttribute('cy', pos.y);
  scissorsMarker.setAttribute('r', 4 / zz);
  scissorsMarker.setAttribute('stroke-width', 1.2 / zz);
}

/* split node's subpath at anchor index; returns {created:[...]} or false */
function scissorCut(node, spIdx, ptIdx) {
  const sp = node.subpaths[spIdx];
  if (!sp || sp.points.length < 2) return false;
  if (!sp.closed && (ptIdx <= 0 || ptIdx >= sp.points.length - 1)) return false;
  const pieces = cutSubpathAt(sp, [ptIdx]);
  if (!pieces) return false;
  node.shape = null;
  node.subpaths.splice(spIdx, 1, pieces[0]);
  const created = [];
  for (let k = 1; k < pieces.length; k++) created.push(addSibling(node, [pieces[k]]));
  return { created };
}

AI.tools.register({
  id: 'scissors', name: 'Scissors Tool', shortcut: 'C', icon: ICONS.scissors,
  group: 110, flyout: 1, cursor: 'crosshair', selectionUI: 'anchors',
  activate() {
    AI.ui.hint('Scissors: click on a path segment or anchor point to cut the path there.');
  },
  deactivate() { updateScissorsMarker(null); },
  hover(e, pt) {
    const list = pathsForCutHit();
    const hit = AI.canvas.hitSegment(pt, list, 5);
    updateScissorsMarker(hit ? hit.point : null);
  },
  pointerDown(e, pt) {
    updateScissorsMarker(null);
    const listSeg = pathsForCutHit();
    const listAnchor = listSeg.slice().reverse(); /* hitAnchor scans forward */
    let node = null, spIdx = -1, ptIdx = -1;
    const aHit = AI.canvas.hitAnchor(pt, listAnchor, 6);
    if (aHit && aHit.which === 'anchor') {
      node = aHit.node; spIdx = aHit.sp; ptIdx = aHit.pt;
    } else {
      const sHit = AI.canvas.hitSegment(pt, listSeg, 5);
      if (!sHit) { AI.ui.hint('Scissors: click directly on a path to cut it.'); return; }
      node = sHit.node; spIdx = sHit.sp;
      ptIdx = G().insertAnchor(node.subpaths[spIdx], sHit.seg, sHit.t);
      node.shape = null;
    }
    const sp = node.subpaths[spIdx];
    if (!sp.closed && (ptIdx === 0 || ptIdx === sp.points.length - 1)) {
      AI.ui.toast('Cannot cut an open path at its endpoint.');
      AI.model.touch();
      return;
    }
    const result = scissorCut(node, spIdx, ptIdx);
    if (!result) { AI.model.touch(); return; }
    AI.selection.clearAnchors();
    AI.selection.set([node].concat(result.created));
    AI.model.touch();
    AI.commit('Scissors');
  }
});

/* ============================== 8. KNIFE ============================== */
let knifeSt = null;

/* fallback (no pathops): insert anchors at trail intersections and split there.
   Returns null if no cut happened, else an array of extra piece subpaths (may be empty). */
function knifeFallbackCut(node, trail) {
  const hits = collectIntersections(trail, node.subpaths);
  if (!hits.length) return null;
  const bySp = new Map();
  for (const h of hits) {
    if (!bySp.has(h.sp)) bySp.set(h.sp, []);
    bySp.get(h.sp).push(h);
  }
  const newSubpaths = [];
  const extras = [];
  let anyCut = false;
  node.subpaths.forEach((sp, si) => {
    const hs = bySp.get(si);
    if (!hs || sp.points.length < 2) { newSubpaths.push(sp); return; }
    const bySeg = new Map();
    for (const h of hs) {
      if (!bySeg.has(h.seg)) bySeg.set(h.seg, []);
      bySeg.get(h.seg).push(h.t);
    }
    const segs = [...bySeg.keys()].sort((a, b) => b - a);
    const cutIdxs = [];
    for (const seg of segs) {
      const ts = bySeg.get(seg).sort((a, b) => b - a)
        .filter((t, i, arr) => i === 0 || Math.abs(arr[i - 1] - t) > 0.01);
      let div = 1;
      for (const t of ts) {
        const tt = t / div;
        /* skip cuts landing on (or too близко to) an existing anchor; div unchanged (no split happened) */
        if (!(tt > 0.02 && tt < 0.98)) continue;
        const newIdx = G().insertAnchor(sp, seg, tt);
        for (let q = 0; q < cutIdxs.length; q++) if (cutIdxs[q] >= newIdx) cutIdxs[q]++;
        cutIdxs.push(newIdx);
        div = t;
      }
    }
    if (!cutIdxs.length) { newSubpaths.push(sp); return; }
    const pieces = cutSubpathAt(sp, cutIdxs);
    if (!pieces) { newSubpaths.push(sp); return; }
    anyCut = true;
    newSubpaths.push(pieces[0]);
    for (let k = 1; k < pieces.length; k++) extras.push(pieces[k]);
  });
  if (!anyCut) return null;
  node.subpaths = newSubpaths;
  node.shape = null;
  return extras;
}

AI.tools.register({
  id: 'knife', name: 'Knife Tool', icon: ICONS.knife,
  group: 110, flyout: 2, cursor: 'crosshair', selectionUI: 'outline',
  activate() {
    AI.ui.hint('Knife: drag across closed filled paths to slice them into pieces.');
  },
  deactivate() { overlayClear(); knifeSt = null; },
  pointerDown(e, pt) {
    const zz = zoom();
    knifeSt = {
      trail: [{ x: pt.x, y: pt.y }],
      el: overlayAdd(AI.util.svgEl('path', {
        fill: 'none', stroke: '#e05555', 'stroke-width': 1 / zz,
        'stroke-dasharray': (4 / zz) + ' ' + (3 / zz), 'stroke-linecap': 'round'
      }))
    };
  },
  pointerMove(e, pt) {
    if (!knifeSt) return;
    const zz = zoom();
    const last = knifeSt.trail[knifeSt.trail.length - 1];
    if (G().dist(last, pt) < 2 / zz) return;
    knifeSt.trail.push({ x: pt.x, y: pt.y });
    overlayEnsure(knifeSt.el);
    knifeSt.el.setAttribute('d', polyD(knifeSt.trail));
    knifeSt.el.setAttribute('stroke-width', 1 / zz);
  },
  pointerUp() {
    const st = knifeSt;
    knifeSt = null;
    if (!st) return;
    overlayClear();
    if (st.trail.length < 2) return;
    const zz = zoom();
    const trail = G().rdp(st.trail, 1 / zz);
    const selP = selectedPaths();
    const candidates = (selP.length ? selP : allPathsBottomTop()).slice();
    const newSelection = [];
    let changed = false;
    if (AI.pathops && AI.pathops.booleanSubpaths) {
      const cutSps = [G().polylineToSubpath(offsetTrail(trail, 0.1), true)];
      for (const node of candidates) {
        if (!node.style || !node.style.fill || node.style.fill.type === 'none') continue;
        if (!node.subpaths.some(sp => sp.closed)) continue;
        if (!collectIntersections(trail, node.subpaths).length) continue;
        const res = boolSps(node.subpaths, cutSps, 'difference');
        if (!res || !res.length) continue;
        const islands = separateIslands(res);
        node.shape = null;
        node.subpaths = islands[0];
        newSelection.push(node);
        for (let k = 1; k < islands.length; k++) newSelection.push(addSibling(node, islands[k]));
        changed = true;
      }
    } else {
      for (const node of candidates) {
        const extras = knifeFallbackCut(node, trail);
        if (extras === null) continue;
        newSelection.push(node);
        for (const psp of extras) newSelection.push(addSibling(node, [psp]));
        changed = true;
      }
    }
    if (changed) {
      AI.selection.clearAnchors();
      AI.selection.set(newSelection);
      AI.model.touch();
      AI.commit('Knife');
    }
  }
});

})();
