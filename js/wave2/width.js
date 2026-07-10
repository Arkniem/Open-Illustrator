/* Adoby Illistrator — wave2/width.js
   Variable-width & aligned stroke geometry (AI.strokeGeom), the Width tool,
   width profile presets, and Object > Expand Width Stroke.

   AI.strokeGeom = {
     outlineD(node, strokeDef, subpaths) -> dString|null   // consulted by core buildNode
     profiles: { uniform:null, profile1..profile6:[{t,w}] } // normalized templates (w = multiplier 0..2)
     applyProfile(node, nameOrPoints) -> bool               // sets node.widthProfile (no commit)
   }
   node.widthProfile = { points:[{t:0..1, w:0..2}], template?:'profileN' }  (t = fraction of the
   whole-path arc length across all subpaths; w multiplies style.strokeWidth). */
(function () {
'use strict';

const G = () => AI.geom;
const FLAT_TOL = 0.25;   /* flattening tolerance for outline generation */
const RDP_EPS = 0.2;     /* post-offset simplification */
const CAP_STEPS = 12;    /* round-cap semicircle steps */
const MIN_W = 0.02;      /* smallest width multiplier the tool will set */
const SPIKE = 3;         /* clamp offset length to 3 × local width (sharp miter spikes) */

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }
function perp(v) { return { x: v.y, y: -v.x }; }
function unit(x, y) { const l = Math.hypot(x, y); return l > 1e-12 ? { x: x / l, y: y / l } : null; }

/* ============================== profile presets ============================== */
/* Classic shapes; each is a template of {t, w} knots (w = width multiplier). */
const PROFILES = {
  uniform: null,
  /* thick-middle bell */
  profile1: [{ t: 0, w: 0.03 }, { t: 0.5, w: 1 }, { t: 1, w: 0.03 }],
  /* thin middle */
  profile2: [{ t: 0, w: 1 }, { t: 0.5, w: 0.12 }, { t: 1, w: 1 }],
  /* taper out (full -> thin) */
  profile3: [{ t: 0, w: 1 }, { t: 0.7, w: 0.6 }, { t: 1, w: 0.04 }],
  /* taper in (thin -> full) */
  profile4: [{ t: 0, w: 0.04 }, { t: 0.3, w: 0.6 }, { t: 1, w: 1 }],
  /* wave / double bell */
  profile5: [{ t: 0, w: 0.08 }, { t: 0.25, w: 1 }, { t: 0.5, w: 0.15 }, { t: 0.75, w: 1 }, { t: 1, w: 0.08 }],
  /* triple wave */
  profile6: [
    { t: 0, w: 0.15 }, { t: 1 / 6, w: 1 }, { t: 1 / 3, w: 0.2 },
    { t: 0.5, w: 1 }, { t: 2 / 3, w: 0.2 }, { t: 5 / 6, w: 1 }, { t: 1, w: 0.15 }
  ]
};

function sanitizePoints(list) {
  const out = [];
  for (const p of list || []) {
    if (!p) continue;
    const t = +p.t, w = +p.w;
    if (!isFinite(t) || !isFinite(w)) continue;
    out.push({ t: clamp(t, 0, 1), w: clamp(w, 0, 2) });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}
/* strokeDef.profile may be a name, a bare array, {points:[...]} or {template:'name'} */
function resolveProfile(profile) {
  let pts = null;
  if (!profile) return null;
  if (typeof profile === 'string') pts = PROFILES[profile] ? sanitizePoints(PROFILES[profile]) : null;
  else if (Array.isArray(profile)) pts = sanitizePoints(profile);
  else if (Array.isArray(profile.points) && profile.points.length) pts = sanitizePoints(profile.points);
  else if (typeof profile.template === 'string' && PROFILES[profile.template]) pts = sanitizePoints(PROFILES[profile.template]);
  return pts && pts.length ? pts : null;
}
/* width multiplier at t — flat outside the knot range, smoothstep-eased between knots */
function widthMulAt(t, pts) {
  if (!pts || !pts.length) return 1;
  if (t <= pts[0].t) return pts[0].w;
  const last = pts[pts.length - 1];
  if (t >= last.t) return last.w;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (t <= b.t) {
      const span = b.t - a.t;
      if (span < 1e-9) return b.w;
      let u = (t - a.t) / span;
      u = u * u * (3 - 2 * u);
      return a.w + (b.w - a.w) * u;
    }
  }
  return last.w;
}

/* ============================== flattening with arc length ============================== */
/* -> {pts, cum, len, closed} | null.  cum[i] = arc length up to pts[i];
   len includes the closing edge for closed subpaths. */
function flattenArc(sp) {
  if (!sp || !sp.points || sp.points.length < 2) return null;
  const raw = G().flattenSubpath(sp, FLAT_TOL);
  const pts = [];
  for (const p of raw) if (!pts.length || dist(pts[pts.length - 1], p) > 1e-9) pts.push(p);
  const closed = !!sp.closed;
  if (closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-9) pts.pop();
  if (pts.length < (closed ? 3 : 2)) return null;
  const cum = [0];
  let len = 0;
  for (let i = 1; i < pts.length; i++) { len += dist(pts[i - 1], pts[i]); cum.push(len); }
  const total = len + (closed ? dist(pts[pts.length - 1], pts[0]) : 0);
  return total > 1e-9 ? { pts, cum, len: total, closed } : null;
}

/* averaged per-point normals with a miter factor 1/cos(θ/2) */
function normalsFor(pts, closed) {
  const n = pts.length, out = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = closed ? pts[(i - 1 + n) % n] : (i > 0 ? pts[i - 1] : null);
    const next = closed ? pts[(i + 1) % n] : (i < n - 1 ? pts[i + 1] : null);
    let da = prev ? unit(p.x - prev.x, p.y - prev.y) : null;
    let db = next ? unit(next.x - p.x, next.y - p.y) : null;
    if (!da) da = db;
    if (!db) db = da;
    if (!da) { out[i] = { x: 0, y: -1, scale: 1 }; continue; }
    const pa = perp(da), pb = perp(db);
    const mx = pa.x + pb.x, my = pa.y + pb.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) out[i] = { x: pa.x, y: pa.y, scale: 1 }; /* 180° spike */
    else out[i] = { x: mx / ml, y: my / ml, scale: 2 / ml };
  }
  return out;
}
function shoelace(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}
/* semicircle from +m through +d to -m around p (interior points only) */
function roundCap(p, m, d, r, out) {
  for (let k = 1; k < CAP_STEPS; k++) {
    const a = Math.PI * k / CAP_STEPS;
    const c = Math.cos(a), s = Math.sin(a);
    out.push({ x: p.x + (m.x * c + d.x * s) * r, y: p.y + (m.y * c + d.y * s) * r });
  }
}

/* ============================== outline computation ============================== */
function computeOutlineD(strokeDef, subpaths, prof) {
  const wBase = +strokeDef.width;
  if (!isFinite(wBase) || wBase <= 0) return null;
  const align = strokeDef.align === 'inside' || strokeDef.align === 'outside' ? strokeDef.align : 'center';
  const cap = strokeDef.cap === 'round' || strokeDef.cap === 'square' ? strokeDef.cap : 'butt';

  const flats = [];
  let total = 0;
  for (const sp of subpaths || []) {
    const f = flattenArc(sp);
    flats.push(f);
    if (f) total += f.len;
  }
  if (total < 1e-9) return null;

  const rings = [];
  let arcOff = 0;
  for (const f of flats) {
    if (!f) continue;
    const pts = f.pts, n = pts.length;
    const norms = normalsFor(pts, f.closed);
    /* positive shoelace in y-down coords => (dy,-dx) normals point outward */
    const outward = f.closed && shoelace(pts) < 0 ? -1 : 1;
    const A = [], B = [];
    let firstW = wBase, lastW = wBase;
    for (let i = 0; i < n; i++) {
      const t = (arcOff + f.cum[i]) / total;
      const wTot = Math.max(wBase * widthMulAt(t, prof), 1e-4);
      if (i === 0) firstW = wTot;
      if (i === n - 1) lastW = wTot;
      let hA, hB; /* offsets along ±outward normal */
      if (f.closed && align === 'outside') { hA = wTot; hB = 0; }
      else if (f.closed && align === 'inside') { hA = 0; hB = wTot; }
      else { hA = wTot / 2; hB = wTot / 2; }
      const nm = norms[i];
      const mx = nm.x * outward, my = nm.y * outward;
      const eA = Math.min(hA * nm.scale, SPIKE * wTot);
      const eB = Math.min(hB * nm.scale, SPIKE * wTot);
      A.push({ x: pts[i].x + mx * eA, y: pts[i].y + my * eA });
      B.push({ x: pts[i].x - mx * eB, y: pts[i].y - my * eB });
    }
    if (f.closed) {
      /* two counter-wound rings -> annulus under fill-rule nonzero */
      const ra = G().rdp(A, RDP_EPS);
      const rb = G().rdp(B.slice().reverse(), RDP_EPS);
      if (ra.length >= 3) rings.push(G().polylineToSubpath(ra, true));
      if (rb.length >= 3) rings.push(G().polylineToSubpath(rb, true));
    } else {
      const d0 = unit(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || { x: 1, y: 0 };
      const dl = unit(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y) || { x: 1, y: 0 };
      const m0 = norms[0], ml = norms[n - 1];
      const rEnd = lastW / 2, rStart = firstW / 2;
      const ring = A.slice();
      if (cap === 'round') roundCap(pts[n - 1], ml, dl, rEnd, ring);
      else if (cap === 'square') {
        ring.push({ x: pts[n - 1].x + (ml.x + dl.x) * rEnd, y: pts[n - 1].y + (ml.y + dl.y) * rEnd });
        ring.push({ x: pts[n - 1].x + (dl.x - ml.x) * rEnd, y: pts[n - 1].y + (dl.y - ml.y) * rEnd });
      }
      for (let i = n - 1; i >= 0; i--) ring.push(B[i]);
      if (cap === 'round') roundCap(pts[0], { x: -m0.x, y: -m0.y }, { x: -d0.x, y: -d0.y }, rStart, ring);
      else if (cap === 'square') {
        ring.push({ x: pts[0].x - (m0.x + d0.x) * rStart, y: pts[0].y - (m0.y + d0.y) * rStart });
        ring.push({ x: pts[0].x + (m0.x - d0.x) * rStart, y: pts[0].y + (m0.y - d0.y) * rStart });
      }
      const slim = G().rdp(ring, RDP_EPS);
      if (slim.length >= 3) rings.push(G().polylineToSubpath(slim, true));
    }
    arcOff += f.len;
  }
  if (!rings.length) return null;
  return G().toPathD(rings);
}

/* ============================== outline cache (LRU, cap 300) ============================== */
const cache = new Map();
const CACHE_MAX = 300;
const r2 = (v) => Math.round(v * 100) / 100;
function outlineHash(strokeDef, subpaths, prof) {
  const parts = [r2(+strokeDef.width || 0), strokeDef.align || 'c', strokeDef.cap || 'b'];
  if (prof) for (const p of prof) parts.push(r2(p.t), r2(p.w));
  const sps = subpaths || [];
  parts.push(sps.length);
  for (const sp of sps) {
    const pts = (sp && sp.points) || [];
    parts.push(pts.length, sp && sp.closed ? 1 : 0);
    if (pts.length) {
      const a = pts[0], b = pts[pts.length - 1];
      parts.push(r2(a.x), r2(a.y), r2(b.x), r2(b.y));
      let sx = 0, sy = 0;
      for (const p of pts) { sx += p.x + p.outX + p.inX; sy += p.y + p.outY + p.inY; }
      parts.push(r2(sx), r2(sy));
    }
  }
  return parts.join(',');
}
function outlineD(node, strokeDef, subpaths) {
  try {
    if (!strokeDef || !subpaths || !subpaths.length) return null;
    if (!(+strokeDef.width > 0)) return null;
    const prof = resolveProfile(strokeDef.profile);
    const key = ((node && node.id) || '~') + '|' + outlineHash(strokeDef, subpaths, prof);
    if (cache.has(key)) {
      const hit = cache.get(key);
      cache.delete(key); cache.set(key, hit); /* LRU refresh */
      return hit;
    }
    let d = null;
    try { d = computeOutlineD(strokeDef, subpaths, prof); } catch (err) { d = null; }
    cache.set(key, d);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return d;
  } catch (err) {
    console.error('[width] outlineD failed', err);
    return null;
  }
}

/* ============================== AI.strokeGeom install ============================== */
function applyProfile(node, nameOrPoints) {
  if (!node || node.kind !== 'path') return false;
  if (nameOrPoints == null || nameOrPoints === 'uniform') {
    if (node.widthProfile !== undefined) { delete node.widthProfile; AI.model.touch(); }
    return true;
  }
  let pts = null, template = null;
  if (typeof nameOrPoints === 'string') {
    if (!PROFILES[nameOrPoints]) return false;
    pts = sanitizePoints(PROFILES[nameOrPoints]);
    template = nameOrPoints;
  } else if (Array.isArray(nameOrPoints)) {
    pts = sanitizePoints(nameOrPoints);
  } else if (Array.isArray(nameOrPoints.points)) {
    pts = sanitizePoints(nameOrPoints.points);
  }
  if (!pts || !pts.length) return false;
  node.widthProfile = template ? { points: pts, template } : { points: pts };
  AI.model.touch();
  return true;
}
AI.strokeGeom = { outlineD, profiles: PROFILES, applyProfile };

/* ====================================================================== */
/* WIDTH TOOL                                                              */
/* ====================================================================== */
const TOOL_ID = 'width';
const ACC = '#3f8ae0';
let toolActive = false;
let hoverId = null;      /* id of the path whose width UI is shown */
let hoverPt = -1;        /* hovered width-point index into widthProfile.points */
let hoverPos = null;     /* {t} ghost bar position while hovering the path */
let drag = null;         /* {id, index, orig, moved} */
let overlayG = null;
let lastHint = null;

function zoom() { return (AI.canvas && AI.canvas.zoom) || 1; }
function nodeById(id) { return id ? AI.model.byId(id) : null; }
function strokedPath(n) {
  return !!(n && n.kind === 'path' && n.visible && !n.locked && n.style &&
    n.style.stroke && n.style.stroke.type !== 'none' && (n.style.strokeWidth || 0) > 0 &&
    n.subpaths && n.subpaths.length);
}
function profilePointsOf(node) {
  const wp = node && node.widthProfile;
  return wp && Array.isArray(wp.points) ? wp.points : [];
}
/* replace widthProfile with an owned, sanitized copy before mutating (templates may be shared) */
function ensureOwnProfile(node) {
  node.widthProfile = { points: sanitizePoints(profilePointsOf(node)) };
  return node.widthProfile.points;
}
/* render-time subpaths (so warped paths preview correctly) */
function renderSps(node) {
  const C = AI.canvas;
  if (C && C.geometryHooks && C.geometryHooks.length && C.renderGeometry) {
    try { return C.renderGeometry(node) || node.subpaths; } catch (err) { return node.subpaths; }
  }
  return node.subpaths;
}

/* ---------- whole-path arc parameterization (small LRU) ---------- */
const arcCache = new Map();
function arcDataFor(node) {
  const sps = renderSps(node);
  const key = outlineHash({ width: 1 }, sps, null);
  const hit = arcCache.get(node.id);
  if (hit && hit.key === key) return hit.data;
  const flats = [];
  let total = 0;
  for (const sp of sps || []) {
    const f = flattenArc(sp);
    flats.push(f);
    if (f) total += f.len;
  }
  const data = total > 1e-9 ? { flats, total } : null;
  arcCache.set(node.id, { key, data });
  while (arcCache.size > 8) arcCache.delete(arcCache.keys().next().value);
  return data;
}
/* nearest point on the flattened whole path -> {dist, t, x, y} */
function nearestOnArc(arc, pt) {
  let best = null, off = 0;
  for (const f of arc.flats) {
    if (!f) continue;
    const pts = f.pts, n = pts.length;
    const m = f.closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      let u = l2 ? ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2 : 0;
      u = clamp(u, 0, 1);
      const qx = a.x + dx * u, qy = a.y + dy * u;
      const d = Math.hypot(pt.x - qx, pt.y - qy);
      if (!best || d < best.dist) {
        const s = off + f.cum[i] + Math.sqrt(l2) * u;
        best = { dist: d, t: clamp(s / arc.total, 0, 1), x: qx, y: qy };
      }
    }
    off += f.len;
  }
  return best;
}
/* point + tangent/normal at whole-path t -> {x,y,dx,dy,nx,ny} */
function pointAtT(arc, t) {
  let s = clamp(t, 0, 1) * arc.total;
  for (const f of arc.flats) {
    if (!f) continue;
    if (s > f.len + 1e-9) { s -= f.len; continue; }
    const pts = f.pts, n = pts.length;
    const m = f.closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const l = dist(a, b);
      const start = f.cum[i];
      if (s <= start + l + 1e-9 || i === m - 1) {
        const u = l > 1e-12 ? clamp((s - start) / l, 0, 1) : 0;
        const dx = l > 1e-12 ? (b.x - a.x) / l : 1;
        const dy = l > 1e-12 ? (b.y - a.y) / l : 0;
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, dx, dy, nx: dy, ny: -dx };
      }
    }
  }
  return null;
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let u = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  u = clamp(u, 0, 1);
  return Math.hypot(p.x - (a.x + dx * u), p.y - (a.y + dy * u));
}
/* index of the width point whose bar is under pt, or -1 */
function widthPointAt(node, arc, pt) {
  const raw = profilePointsOf(node);
  if (!raw.length) return -1;
  const sw = node.style.strokeWidth || 1;
  const tol = 6 / zoom();
  let best = -1, bestD = Infinity;
  for (let i = 0; i < raw.length; i++) {
    const pp = pointAtT(arc, clamp(+raw[i].t || 0, 0, 1));
    if (!pp) continue;
    const half = Math.max(sw * clamp(+raw[i].w || 0, 0, 2) / 2, 2 / zoom());
    const e1 = { x: pp.x + pp.nx * half, y: pp.y + pp.ny * half };
    const e2 = { x: pp.x - pp.nx * half, y: pp.y - pp.ny * half };
    const d = distToSegment(pt, e1, e2);
    if (d < tol && d < bestD) { bestD = d; best = i; }
  }
  return best;
}
function reachOf(n) {
  let maxW = 1;
  for (const p of profilePointsOf(n)) maxW = Math.max(maxW, clamp(+p.w || 0, 0, 2));
  return (n.style.strokeWidth || 1) * maxW / 2;
}
function singleSelectedStroked() {
  const sel = AI.selection.get();
  return sel.length === 1 && strokedPath(sel[0]) ? sel[0] : null;
}
/* the stroked path under/near pt -> {node, arc, near} | null */
function findTarget(pt) {
  const tol = 8 / zoom();
  const cands = [];
  const cur = nodeById(hoverId);
  if (strokedPath(cur)) cands.push(cur);
  for (const n of AI.selection.get()) {
    if (strokedPath(n) && cands.indexOf(n) < 0) cands.push(n);
  }
  for (const n of cands) {
    const arc = arcDataFor(n);
    if (!arc) continue;
    const near = nearestOnArc(arc, pt);
    if (near && near.dist <= reachOf(n) + tol) return { node: n, arc, near };
  }
  const h = AI.canvas.hit(pt, { tolerance: 6, deep: true });
  const leaf = h && (strokedPath(h.leaf) ? h.leaf : (strokedPath(h.node) ? h.node : null));
  if (leaf) {
    const arc = arcDataFor(leaf);
    if (arc) return { node: leaf, arc, near: nearestOnArc(arc, pt) };
  }
  return null;
}
function setHint(text) {
  if (text === lastHint) return;
  lastHint = text;
  if (AI.ui && AI.ui.hint) AI.ui.hint(text || '');
}

/* ---------- overlay (double-rAF so it lands after core clears overlays) ---------- */
let drawQueued = false;
function scheduleDraw() {
  if (drawQueued || !toolActive) return;
  drawQueued = true;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    drawQueued = false;
    try { drawOverlay(); } catch (err) { console.error('[width] overlay failed', err); }
  }));
}
function clearOverlay() {
  if (overlayG) { overlayG.remove(); overlayG = null; }
}
function drawOverlay() {
  clearOverlay();
  if (!toolActive || !AI.doc) return;
  const node = nodeById(hoverId) || singleSelectedStroked();
  if (!strokedPath(node)) return;
  const arc = arcDataFor(node);
  if (!arc) return;
  const z = zoom();
  const sw = node.style.strokeWidth || 1;
  const raw = profilePointsOf(node);
  const prof = sanitizePoints(raw);
  const sps = renderSps(node);
  const svg = AI.util.svgEl;
  overlayG = svg('g', { 'pointer-events': 'none' });

  /* variable-width outline preview */
  const d = outlineD(node, {
    width: sw, cap: node.style.cap, join: node.style.join,
    align: node.style.strokeAlign, profile: prof.length ? { points: prof } : null
  }, sps);
  if (d) overlayG.append(svg('path', {
    d, fill: 'none', stroke: ACC, 'stroke-width': 1 / z,
    'stroke-dasharray': (4 / z) + ' ' + (3 / z)
  }));
  /* centerline */
  overlayG.append(svg('path', {
    d: G().toPathD(sps), fill: 'none', stroke: ACC, 'stroke-width': 1 / z, opacity: 0.4
  }));

  /* width-point bars (perpendicular to the path at t) */
  for (let i = 0; i < raw.length; i++) {
    const pp = pointAtT(arc, clamp(+raw[i].t || 0, 0, 1));
    if (!pp) continue;
    const hot = i === hoverPt;
    const half = Math.max(sw * clamp(+raw[i].w || 0, 0, 2) / 2, 1.5 / z);
    const e1 = { x: pp.x + pp.nx * half, y: pp.y + pp.ny * half };
    const e2 = { x: pp.x - pp.nx * half, y: pp.y - pp.ny * half };
    overlayG.append(svg('line', {
      x1: e1.x, y1: e1.y, x2: e2.x, y2: e2.y,
      stroke: ACC, 'stroke-width': (hot ? 1.8 : 1) / z
    }));
    overlayG.append(svg('circle', { cx: e1.x, cy: e1.y, r: (hot ? 3.2 : 2.6) / z, fill: hot ? ACC : '#ffffff', stroke: ACC, 'stroke-width': 1 / z }));
    overlayG.append(svg('circle', { cx: e2.x, cy: e2.y, r: (hot ? 3.2 : 2.6) / z, fill: hot ? ACC : '#ffffff', stroke: ACC, 'stroke-width': 1 / z }));
    const s = 5 / z;
    overlayG.append(svg('rect', {
      x: pp.x - s / 2, y: pp.y - s / 2, width: s, height: s,
      fill: hot ? ACC : '#ffffff', stroke: ACC, 'stroke-width': 1 / z,
      transform: 'rotate(45 ' + pp.x + ' ' + pp.y + ')'
    }));
  }

  /* ghost bar at the hovered position (before a point exists there) */
  if (hoverPos && hoverPt < 0 && !drag) {
    const pp = pointAtT(arc, hoverPos.t);
    if (pp) {
      const half = Math.max(sw * widthMulAt(hoverPos.t, prof.length ? prof : null) / 2, 1.5 / z);
      overlayG.append(svg('line', {
        x1: pp.x + pp.nx * half, y1: pp.y + pp.ny * half,
        x2: pp.x - pp.nx * half, y2: pp.y - pp.ny * half,
        stroke: ACC, 'stroke-width': 1 / z, 'stroke-dasharray': (2 / z) + ' ' + (2 / z), opacity: 0.85
      }));
      overlayG.append(svg('circle', { cx: pp.x, cy: pp.y, r: 2.4 / z, fill: 'none', stroke: ACC, 'stroke-width': 1 / z }));
    }
  }
  AI.canvas.overlayDoc.append(overlayG);
}
/* keep the overlay alive across re-renders / zooms — first-line bail when inactive */
AI.on('canvas:rendered', () => { if (toolActive) scheduleDraw(); });
AI.on('view:changed', () => { if (toolActive) scheduleDraw(); });
AI.on('selection:changed', () => { if (toolActive) scheduleDraw(); });

/* ---------- width point edit dialog ---------- */
function openPointDialog(nodeId, index) {
  const node = nodeById(nodeId);
  const list = node ? profilePointsOf(node) : null;
  if (!list || !list[index] || !node.style) return;
  const sw = node.style.strokeWidth || 1;
  let value = clamp(+list[index].w || 1, 0, 2) * sw;
  const body = AI.util.el('div', {});
  const row = AI.util.el('div', { class: 'ai-row' });
  row.append(AI.ui.numInput({
    label: 'Total Width', value, min: 0.01, max: sw * 2, step: 0.5, unit: 'px', width: 64,
    onChange: (v) => { value = v; }
  }));
  body.append(row);
  body.append(AI.util.el('div', {
    class: 'ai-label', style: { marginTop: '8px', opacity: '0.7' }
  }, 'Position: ' + Math.round(clamp(+list[index].t || 0, 0, 1) * 100) + '% along path · stroke weight ' + AI.util.fmt(sw) + 'px'));
  AI.ui.dialog({
    title: 'Width Point', width: 280, body,
    buttons: [
      {
        label: 'Delete',
        onClick: () => {
          const n2 = nodeById(nodeId);
          const l2 = n2 ? profilePointsOf(n2) : null;
          if (!l2 || !l2[index]) return;
          l2.splice(index, 1);
          if (!l2.length) delete n2.widthProfile;
          hoverPt = -1;
          AI.model.touch();
          AI.commit('Delete Width Point');
          scheduleDraw();
        }
      },
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          const n2 = nodeById(nodeId);
          const l2 = n2 ? profilePointsOf(n2) : null;
          if (!l2 || !l2[index]) return;
          const sw2 = (n2.style && n2.style.strokeWidth) || 1;
          l2[index].w = clamp(value / sw2, MIN_W, 2);
          AI.model.touch();
          AI.commit('Width Point');
          scheduleDraw();
        }
      }
    ]
  });
}

/* ---------- tool registration ---------- */
const ICON_WIDTH =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M1.5 8C4.5 4.9 11.5 4.9 14.5 8"/>' +
  '<path d="M1.5 8C4.5 11.1 11.5 11.1 14.5 8"/>' +
  '<path d="M8 5.7v4.6"/>' +
  '<circle cx="8" cy="5.7" r="1" fill="currentColor" stroke="none"/>' +
  '<circle cx="8" cy="10.3" r="1" fill="currentColor" stroke="none"/>' +
  '</svg>';

AI.tools.register({
  id: TOOL_ID, name: 'Width', shortcut: 'Shift+W', group: 140, flyout: 1,
  icon: ICON_WIDTH, cursor: 'crosshair', selectionUI: 'outline',
  activate() {
    toolActive = true;
    drag = null; hoverPt = -1; hoverPos = null;
    const n = singleSelectedStroked();
    hoverId = n ? n.id : null;
    setHint('Width tool: drag on a stroked path to add or adjust a width point');
    scheduleDraw();
  },
  deactivate() {
    toolActive = false;
    drag = null; hoverId = null; hoverPt = -1; hoverPos = null;
    clearOverlay();
    setHint('');
  },
  hover(e, pt) {
    if (AI.canvas.isSpacePanning && AI.canvas.isSpacePanning()) return;
    const hit = findTarget(pt);
    if (!hit) {
      if (hoverId !== null || hoverPt !== -1 || hoverPos) {
        hoverId = null; hoverPt = -1; hoverPos = null;
        scheduleDraw();
      }
      setHint('Width tool: hover a stroked path');
      return;
    }
    hoverId = hit.node.id;
    hoverPt = widthPointAt(hit.node, hit.arc, pt);
    hoverPos = hoverPt < 0 && hit.near ? { t: hit.near.t } : null;
    setHint(hoverPt >= 0
      ? 'Width point: drag to adjust · double-click to edit · Delete to remove'
      : 'Drag away from the path to set the width at this point');
    scheduleDraw();
  },
  pointerDown(e, pt) {
    const hit = findTarget(pt);
    if (!hit) {
      AI.selection.clear();
      hoverId = null; hoverPt = -1; hoverPos = null;
      scheduleDraw();
      return;
    }
    const node = hit.node;
    if (!AI.selection.has(node.id)) AI.selection.set(node);
    const orig = node.widthProfile ? AI.util.clone(node.widthProfile) : null;
    const live = ensureOwnProfile(node);
    let index = widthPointAt(node, hit.arc, pt);
    if (index < 0) {
      const t = hit.near ? hit.near.t : 0.5;
      const w = clamp(widthMulAt(t, live.length ? live : null), MIN_W, 2);
      live.push({ t, w });
      index = live.length - 1;
    }
    drag = { id: node.id, index, orig, moved: false };
    hoverId = node.id; hoverPt = index; hoverPos = null;
    AI.model.touch();
    scheduleDraw();
  },
  pointerMove(e, pt) {
    if (!drag) return;
    const node = nodeById(drag.id);
    if (!strokedPath(node)) { drag = null; return; }
    const arc = arcDataFor(node);
    const list = profilePointsOf(node);
    const wp = list[drag.index];
    if (!arc || !wp) { drag = null; return; }
    const near = nearestOnArc(arc, pt);
    if (!near) return;
    const sw = node.style.strokeWidth || 1;
    wp.t = near.t;                                        /* slide along the path */
    wp.w = clamp((2 * near.dist) / sw, MIN_W, 2);         /* symmetric: dist from centerline */
    drag.moved = true;
    hoverPt = drag.index;
    AI.model.touch();
    scheduleDraw();
  },
  pointerUp() {
    if (!drag) return;
    const node = nodeById(drag.id);
    drag = null;
    if (node && node.widthProfile && Array.isArray(node.widthProfile.points)) {
      const list = node.widthProfile.points;
      list.sort((a, b) => a.t - b.t);
      /* merge knots that landed on (nearly) the same t — keep the later (dragged) one */
      for (let i = list.length - 1; i > 0; i--) {
        if (Math.abs(list[i].t - list[i - 1].t) < 0.004) list.splice(i - 1, 1);
      }
      AI.model.touch();
      AI.commit('Width Point');
    }
    hoverPt = -1; hoverPos = null;
    scheduleDraw();
  },
  dblClick(e, pt) {
    const node = nodeById(hoverId);
    if (!strokedPath(node)) return;
    const arc = arcDataFor(node);
    if (!arc) return;
    const idx = widthPointAt(node, arc, pt);
    if (idx >= 0) openPointDialog(node.id, idx);
  },
  keyDown(e) {
    if (e.key === 'Escape' && drag) {
      const node = nodeById(drag.id);
      if (node) {
        if (drag.orig) node.widthProfile = drag.orig;
        else delete node.widthProfile;
        AI.model.touch();
      }
      drag = null; hoverPt = -1;
      scheduleDraw();
      return true;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !drag && hoverPt >= 0) {
      const node = nodeById(hoverId);
      const list = node ? profilePointsOf(node) : null;
      if (list && list[hoverPt]) {
        list.splice(hoverPt, 1);
        if (!list.length) delete node.widthProfile;
        hoverPt = -1;
        AI.model.touch();
        AI.commit('Delete Width Point');
        scheduleDraw();
        return true;
      }
    }
    return false;
  }
});

/* ====================================================================== */
/* OBJECT > EXPAND WIDTH STROKE                                            */
/* ====================================================================== */
function expandTargets() {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'path') {
      if (strokedForExpand(n)) out.push(n);
      return;
    }
    if (n.children) n.children.forEach(visit);
  };
  AI.selection.get().forEach(visit);
  return out;
}
function strokedForExpand(n) {
  if (!n || n.kind !== 'path' || !n.style) return false;
  const st = n.style;
  if (!st.stroke || st.stroke.type === 'none' || !((st.strokeWidth || 0) > 0)) return false;
  return !!(n.widthProfile || (st.strokeAlign && st.strokeAlign !== 'center'));
}
AI.commands.register({
  id: 'object.expandWidth',
  title: 'Expand Width Stroke',
  menu: 'Object', order: 303,
  enabled: () => expandTargets().length > 0,
  run() {
    const targets = expandTargets();
    if (!targets.length) return;
    const newIds = [];
    for (const node of targets) {
      const st = node.style;
      const d = outlineD(node, {
        paint: st.stroke, width: st.strokeWidth || 1, cap: st.cap, join: st.join,
        align: st.strokeAlign, profile: node.widthProfile
      }, node.subpaths);
      if (!d) continue;
      const outSps = G().parsePathD(d);
      if (!outSps.length) continue;
      const parent = AI.model.getParent(node);
      if (!parent) continue;
      const idx = parent.children.findIndex(c => c.id === node.id);
      const style = AI.util.clone(st);
      style.fill = AI.util.clone(st.stroke);         /* outline is filled with the stroke paint */
      style.stroke = { type: 'none' };
      style.fillRule = 'nonzero';
      style.dash = []; style.dashOffset = 0;
      style.markerStart = null; style.markerEnd = null;
      delete style.strokeAlign;
      delete style.extraFills;
      delete style.extraStrokes;
      const nn = AI.model.create('path', {
        name: node.name, subpaths: outSps, style,
        visible: node.visible, locked: node.locked
      });
      const keepFill = st.fill && st.fill.type !== 'none';
      if (keepFill) {
        /* original stays as the fill shape; the expanded stroke sits directly above it */
        AI.model.add(nn, parent, idx + 1);
        node.style.stroke = { type: 'none' };
        delete node.style.strokeAlign;
        delete node.widthProfile;
        newIds.push(node.id, nn.id);
      } else {
        AI.model.add(nn, parent, idx);
        AI.model.remove(node);
        newIds.push(nn.id);
      }
    }
    if (!newIds.length) {
      if (AI.ui && AI.ui.toast) AI.ui.toast('Nothing to expand');
      return;
    }
    AI.selection.set(newIds);
    AI.commit('Expand Width Stroke');
  }
});

})();
