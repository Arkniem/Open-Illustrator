/* Adoby Illistrator — wave 2: planar region engine + Live Paint.

   AI.planar — a raster-assisted planar map ("the faces cut out by overlapping outlines"):
     regions(nodes)          -> [{subpaths, seedPoint, bounds, area}]   (faces; they tile)
     regionAt(regions, pt)   -> region | null                            (smallest face containing pt)
     union(regions, indices) -> subpaths | null                          (exact face union, grid-backed)

   Method: every subpath of the given path nodes is flattened (tol 0.25) and stroked onto an
   offscreen canvas at an adaptive resolution (longest side ≈ 1200 px). The empty areas between
   the drawn outlines are flood-labelled (4-connected), grown back over the thin boundary strip
   so neighbouring faces meet, then each face is vector-traced: binary marching squares →
   RDP point reduction → Schneider curve fitting (≈1.2 raster px tolerance in doc units).
   This is robust against the numeric degeneracies that break exact arrangements (tangencies,
   coincident edges, self-intersections) and is fast enough to run per gesture.

   Precision limits (by design — documented):
   - geometry is quantised to the raster: ≈ max(w,h)/1200 doc units per pixel;
   - faces thinner than ~2 raster px or smaller than 4 px² are not detected;
   - adjacent faces are curve-fitted independently, so seams may deviate by ~1 raster px
     (AI.planar.union re-traces from the raster, so merges are seam-free);
   - gap detection (bridging almost-touching outlines) is NOT implemented: outlines must
     actually intersect on the raster to close a face.

   Also in this file: Object > Live Paint > Make (Ctrl+Alt+X) / Release, and the
   Live Paint Bucket tool (K). The heavy engine only runs on explicit user actions. */
(function () {
'use strict';

if (!window.AI || !AI.geom || !AI.model || !AI.util) {
  console.error('[livepaint] core modules missing — module not installed');
  return;
}

const G = AI.geom;
const M = AI.model;
const clone = (o) => AI.util.clone(o);
const svgEl = (tag, attrs) => AI.util.svgEl(tag, attrs);

/* ====================================================================== */
/* AI.planar — raster-assisted planar region engine                        */
/* ====================================================================== */
const MAX_DIM = 1200;     /* max raster dimension in px (adaptive resolution)   */
const PAD_PX = 3;         /* raster padding so the outer face wraps everything  */
const LINE_W = 1.6;       /* boundary rasterisation width (raster px)           */
const ALPHA_T = 40;       /* alpha >= this counts as boundary                   */
const MIN_AREA_PX = 4;    /* faces below this pixel area are dropped            */
const FLAT_TOL = 0.25;    /* curve flattening tolerance (doc units)             */
const KSHIFT = 13;        /* vertex key packing: key = kx << 13 | ky            */
const KMASK = (1 << KSHIFT) - 1;

const gridCache = new WeakMap();   /* regions array -> raster grid (for union) */

/* collect flattened polylines from path nodes (recurses into containers) */
function collectPolys(nodes) {
  const polys = [];
  let bounds = null;
  const visit = (n) => {
    if (!n) return;
    if (n.children) { n.children.forEach(visit); return; }
    if (n.kind !== 'path' || !n.subpaths) return;
    for (const sp of n.subpaths) {
      if (!sp || !sp.points || sp.points.length < 2) continue;
      const pts = G.flattenSubpath(sp, FLAT_TOL);
      if (pts.length < 2) continue;
      polys.push({ pts, closed: !!sp.closed });
      bounds = G.boundsUnion(bounds, G.pointsBounds(pts));
    }
  };
  (Array.isArray(nodes) ? nodes : [nodes]).forEach(visit);
  return { polys, bounds };
}

/* rasterise the outlines and build the boundary mask */
function buildGrid(polys, bounds) {
  const maxSide = Math.max(bounds.w, bounds.h, 1e-6);
  const scale = Math.min(MAX_DIM / maxSide, 20);
  const W = Math.max(8, Math.ceil(bounds.w * scale) + PAD_PX * 2);
  const H = Math.max(8, Math.ceil(bounds.h * scale) + PAD_PX * 2);
  const ox = bounds.x - PAD_PX / scale;
  const oy = bounds.y - PAD_PX / scale;

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = LINE_W;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const poly of polys) {
    const p0 = poly.pts[0];
    ctx.moveTo((p0.x - ox) * scale, (p0.y - oy) * scale);
    for (let i = 1; i < poly.pts.length; i++) {
      ctx.lineTo((poly.pts[i].x - ox) * scale, (poly.pts[i].y - oy) * scale);
    }
    if (poly.closed) ctx.closePath();
  }
  ctx.stroke();

  const img = ctx.getImageData(0, 0, W, H).data;
  const N = W * H;
  const label = new Int32Array(N);   /* 0 = unassigned, 1 = outside, >= 2 = faces */
  const B = new Uint8Array(N);       /* boundary mask */
  const bList = [];
  for (let i = 0; i < N; i++) {
    if (img[i * 4 + 3] >= ALPHA_T) { B[i] = 1; bList.push(i); }
  }
  return { W, H, N, scale, ox, oy, label, B, bList, stack: new Int32Array(N) };
}

/* 4-connected flood fill; returns pixel count */
function flood(grid, start, lab) {
  const W = grid.W, H = grid.H, label = grid.label, B = grid.B, stack = grid.stack;
  let sp = 0, count = 0;
  label[start] = lab;
  stack[sp++] = start;
  while (sp) {
    const i = stack[--sp];
    count++;
    const x = i % W, y = (i / W) | 0;
    if (x > 0)     { const j = i - 1; if (!label[j] && !B[j]) { label[j] = lab; stack[sp++] = j; } }
    if (x < W - 1) { const j = i + 1; if (!label[j] && !B[j]) { label[j] = lab; stack[sp++] = j; } }
    if (y > 0)     { const j = i - W; if (!label[j] && !B[j]) { label[j] = lab; stack[sp++] = j; } }
    if (y < H - 1) { const j = i + W; if (!label[j] && !B[j]) { label[j] = lab; stack[sp++] = j; } }
  }
  return count;
}

/* label the outside (1) then every enclosed face (2..) */
function labelFaces(grid) {
  const W = grid.W, H = grid.H, N = grid.N, label = grid.label, B = grid.B;
  for (let x = 0; x < W; x++) {
    const t = x, b = (H - 1) * W + x;
    if (!B[t] && !label[t]) flood(grid, t, 1);
    if (!B[b] && !label[b]) flood(grid, b, 1);
  }
  for (let y = 0; y < H; y++) {
    const l = y * W, r = y * W + W - 1;
    if (!B[l] && !label[l]) flood(grid, l, 1);
    if (!B[r] && !label[r]) flood(grid, r, 1);
  }
  const areas = [0, 0];
  let next = 2;
  for (let i = 0; i < N; i++) {
    if (!B[i] && !label[i]) { areas[next] = flood(grid, i, next); next++; }
  }
  grid.labelCount = next;
  grid.areas = areas;
}

/* city-block distance to the nearest boundary; deepest pixel per face = seed */
function computeSeeds(grid) {
  const W = grid.W, H = grid.H, N = grid.N, label = grid.label, B = grid.B;
  const INF = 1 << 29;
  const dist = new Int32Array(N);
  for (let i = 0; i < N; i++) dist[i] = B[i] ? 0 : INF;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let d = dist[i];
      if (!d) continue;
      if (x > 0 && dist[i - 1] + 1 < d) d = dist[i - 1] + 1;
      if (y > 0 && dist[i - W] + 1 < d) d = dist[i - W] + 1;
      if (x === 0 || y === 0) d = Math.min(d, 1);
      dist[i] = d;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let d = dist[i];
      if (!d) continue;
      if (x < W - 1 && dist[i + 1] + 1 < d) d = dist[i + 1] + 1;
      if (y < H - 1 && dist[i + W] + 1 < d) d = dist[i + W] + 1;
      if (x === W - 1 || y === H - 1) d = Math.min(d, 1);
      dist[i] = d;
    }
  }
  const best = new Int32Array(grid.labelCount).fill(-1);
  const bestD = new Int32Array(grid.labelCount);
  for (let i = 0; i < N; i++) {
    const L = label[i];
    if (L >= 2 && dist[i] > bestD[L]) { bestD[L] = dist[i]; best[L] = i; }
  }
  grid.seedIdx = best;
}

/* grow the labels back over the boundary strip so neighbouring faces meet
   (synchronous rounds — both sides advance equally, meeting mid-stroke) */
function dilate(grid) {
  const W = grid.W, H = grid.H, label = grid.label, B = grid.B;
  let list = grid.bList;
  for (let round = 0; round < 12 && list.length; round++) {
    const aIdx = [], aLab = [], rest = [];
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const x = i % W, y = (i / W) | 0;
      let L = 0;
      if (x > 0 && label[i - 1]) L = label[i - 1];
      else if (x < W - 1 && label[i + 1]) L = label[i + 1];
      else if (y > 0 && label[i - W]) L = label[i - W];
      else if (y < H - 1 && label[i + W]) L = label[i + W];
      if (L) { aIdx.push(i); aLab.push(L); } else rest.push(i);
    }
    if (!aIdx.length) break;
    for (let k = 0; k < aIdx.length; k++) { label[aIdx[k]] = aLab[k]; B[aIdx[k]] = 0; }
    list = rest;
  }
}

/* ---------- binary marching squares ----------
   Corner bits: TL=1 TR=2 BR=4 BL=8. Edges: 0=T 1=R 2=B 3=L.
   Directed segments [from,to,...] with the face on the LEFT of travel;
   saddles (5,10) use the "corners disconnected" pairing. */
const MS_SEGS = [
  null,
  [3, 0],         /* 1  TL       */
  [0, 1],         /* 2  TR       */
  [3, 1],         /* 3  top row  */
  [1, 2],         /* 4  BR       */
  [3, 0, 1, 2],   /* 5  saddle   */
  [0, 2],         /* 6  right    */
  [3, 2],         /* 7  !BL      */
  [2, 3],         /* 8  BL       */
  [2, 0],         /* 9  left     */
  [0, 1, 2, 3],   /* 10 saddle   */
  [2, 1],         /* 11 !TR      */
  [1, 3],         /* 12 bottom   */
  [1, 0],         /* 13 !TR? !.. */
  [0, 3],         /* 14 !TL      */
  null
];
function edgeKey(edge, x, y) {
  switch (edge) {
    case 0: return ((2 * x + 1) << KSHIFT) | (2 * y);
    case 1: return ((2 * x + 2) << KSHIFT) | (2 * y + 1);
    case 2: return ((2 * x + 1) << KSHIFT) | (2 * y + 2);
    default: return ((2 * x) << KSHIFT) | (2 * y + 1);
  }
}

/* chain directed segments into closed loops (Hierholzer-style: in==out per vertex) */
function chainLoops(store) {
  const from = store.from, to = store.to, n = from.length;
  const byStart = new Map();
  for (let i = 0; i < n; i++) {
    let a = byStart.get(from[i]);
    if (!a) { a = []; byStart.set(from[i], a); }
    a.push(i);
  }
  const used = new Uint8Array(n);
  const loops = [];
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    const loop = [];
    let cur = s;
    while (cur !== -1 && !used[cur]) {
      used[cur] = 1;
      loop.push(from[cur]);
      const cands = byStart.get(to[cur]);
      cur = -1;
      if (cands) {
        while (cands.length) {
          const c = cands.pop();
          if (!used[c]) { cur = c; break; }
        }
      }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/* one pass over the grid emitting per-face segments (only for wanted labels) */
function traceAll(grid, wanted) {
  const W = grid.W, H = grid.H, label = grid.label;
  const stores = new Map();
  for (let y = 0; y < H - 1; y++) {
    const r0 = y * W, r1 = r0 + W;
    for (let x = 0; x < W - 1; x++) {
      const a = label[r0 + x], b = label[r0 + x + 1], c = label[r1 + x + 1], d = label[r1 + x];
      if (a === b && a === c && a === d) continue;
      for (let pass = 0; pass < 4; pass++) {
        let L;
        if (pass === 0) L = a;
        else if (pass === 1) { L = b; if (L === a) continue; }
        else if (pass === 2) { L = c; if (L === a || L === b) continue; }
        else { L = d; if (L === a || L === b || L === c) continue; }
        if (L < 2 || !wanted[L]) continue;
        const cfg = (a === L ? 1 : 0) | (b === L ? 2 : 0) | (c === L ? 4 : 0) | (d === L ? 8 : 0);
        const segs = MS_SEGS[cfg];
        if (!segs) continue;
        let st = stores.get(L);
        if (!st) { st = { from: [], to: [] }; stores.set(L, st); }
        for (let k = 0; k < segs.length; k += 2) {
          st.from.push(edgeKey(segs[k], x, y));
          st.to.push(edgeKey(segs[k + 1], x, y));
        }
      }
    }
  }
  const out = new Map();
  for (const e of stores) out.set(e[0], chainLoops(e[1]));
  return out;
}

/* one pass tracing the union of a SET of labels (flags: Uint8Array by label) */
function traceSet(grid, flags) {
  const W = grid.W, H = grid.H, label = grid.label;
  const from = [], to = [];
  for (let y = 0; y < H - 1; y++) {
    const r0 = y * W, r1 = r0 + W;
    for (let x = 0; x < W - 1; x++) {
      const cfg = (flags[label[r0 + x]] ? 1 : 0) | (flags[label[r0 + x + 1]] ? 2 : 0) |
                  (flags[label[r1 + x + 1]] ? 4 : 0) | (flags[label[r1 + x]] ? 8 : 0);
      if (cfg === 0 || cfg === 15) continue;
      const segs = MS_SEGS[cfg];
      for (let k = 0; k < segs.length; k += 2) {
        from.push(edgeKey(segs[k], x, y));
        to.push(edgeKey(segs[k + 1], x, y));
      }
    }
  }
  return chainLoops({ from, to });
}

/* loop of packed vertex keys -> doc-space points */
function loopToDocPts(loop, g) {
  const pts = new Array(loop.length);
  for (let i = 0; i < loop.length; i++) {
    const k = loop[i];
    pts[i] = {
      x: g.ox + ((k >> KSHIFT) / 2 + 0.5) / g.scale,
      y: g.oy + ((k & KMASK) / 2 + 0.5) / g.scale
    };
  }
  return pts;
}

/* closed-polygon RDP: rotate so a stable extreme point is the (kept) endpoint */
function simplifyClosed(pts, eps) {
  const n = pts.length;
  if (n <= 4) return pts;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += pts[i].x; cy += pts[i].y; }
  cx /= n; cy /= n;
  let idx = 0, bd = -1;
  for (let i = 0; i < n; i++) {
    const dx = pts[i].x - cx, dy = pts[i].y - cy;
    const d = dx * dx + dy * dy;
    if (d > bd) { bd = d; idx = i; }
  }
  const rot = pts.slice(idx).concat(pts.slice(0, idx));
  rot.push(rot[0]);
  const r = G.rdp(rot, eps);
  if (r.length > 1) r.pop();
  return r;
}

/* fit a closed ring of points into a closed subpath with curves */
function fitClosed(pts, tol) {
  const ring = pts.concat([{ x: pts[0].x, y: pts[0].y }]);
  let sp = null;
  try { sp = G.fitCurve(ring, tol); } catch (err) { sp = null; }
  if (!sp || !sp.points || sp.points.length < 2) return G.polylineToSubpath(pts, true);
  sp.closed = true;
  const P = sp.points;
  const f = P[0], l = P[P.length - 1];
  if (P.length > 2 && Math.abs(f.x - l.x) < 1e-6 && Math.abs(f.y - l.y) < 1e-6) {
    f.inX = l.inX; f.inY = l.inY;
    P.pop();
  }
  return sp;
}

function loopToSubpath(loop, g) {
  let pts = loopToDocPts(loop, g);
  pts = simplifyClosed(pts, 0.6 / g.scale);
  if (pts.length < 3) return null;
  return fitClosed(pts, 1.2 / g.scale);   /* "fitCurve tol 1.2" in raster px */
}

function regionsOf(nodes) {
  const out = [];
  const collected = collectPolys(nodes);
  if (!collected.polys.length || !collected.bounds) return out;
  const grid = buildGrid(collected.polys, collected.bounds);
  labelFaces(grid);
  computeSeeds(grid);
  dilate(grid);
  const wanted = new Uint8Array(grid.labelCount);
  for (let L = 2; L < grid.labelCount; L++) {
    if (grid.areas[L] >= MIN_AREA_PX && grid.seedIdx[L] >= 0) wanted[L] = 1;
  }
  const loopsByLabel = traceAll(grid, wanted);
  const regionLabels = [];
  for (let L = 2; L < grid.labelCount; L++) {
    if (!wanted[L]) continue;
    const loops = loopsByLabel.get(L);
    if (!loops || !loops.length) continue;
    const sps = [];
    for (const loop of loops) {
      const sp = loopToSubpath(loop, grid);
      if (sp && sp.points.length >= 2) sps.push(sp);
    }
    if (!sps.length) continue;
    const si = grid.seedIdx[L];
    out.push({
      subpaths: sps,
      seedPoint: {
        x: grid.ox + ((si % grid.W) + 0.5) / grid.scale,
        y: grid.oy + (((si / grid.W) | 0) + 0.5) / grid.scale
      },
      bounds: G.subpathsBounds(sps),
      area: grid.areas[L] / (grid.scale * grid.scale)
    });
    regionLabels.push(L);
  }
  gridCache.set(out, {
    W: grid.W, H: grid.H, scale: grid.scale, ox: grid.ox, oy: grid.oy,
    label: grid.label, labelCount: grid.labelCount, regionLabels
  });
  return out;
}

AI.planar = {
  /* path nodes -> faces of the planar map (excluding the unbounded outer face) */
  regions(nodes) {
    try { return regionsOf(nodes); }
    catch (err) { console.error('[livepaint] planar.regions failed', err); return []; }
  },
  /* smallest region containing pt (regions tile, so usually 0 or 1 match) */
  regionAt(regions, pt) {
    if (!regions || !pt) return null;
    let best = null, bestArea = Infinity;
    for (const r of regions) {
      if (!r || !r.subpaths) continue;
      if (r.bounds && !G.pointInBounds(pt, r.bounds)) continue;
      if (G.pointInSubpaths(pt, r.subpaths, 'evenodd')) {
        const a = r.area === undefined ? 0 : r.area;
        if (a < bestArea) { bestArea = a; best = r; }
      }
    }
    return best;
  },
  /* exact union of regions[i] for i in indices — re-traced from the cached raster,
     so shared seams vanish. Returns null if the grid is gone (caller falls back). */
  union(regions, indices) {
    try {
      const cache = gridCache.get(regions);
      if (!cache || !indices || !indices.length) return null;
      const flags = new Uint8Array(cache.labelCount);
      let any = false;
      for (const i of indices) {
        const L = cache.regionLabels[i];
        if (L >= 2) { flags[L] = 1; any = true; }
      }
      if (!any) return null;
      const loops = traceSet(cache, flags);
      const sps = [];
      for (const loop of loops) {
        const sp = loopToSubpath(loop, cache);
        if (sp && sp.points.length >= 2) sps.push(sp);
      }
      return sps.length ? sps : null;
    } catch (err) {
      console.error('[livepaint] planar.union failed', err);
      return null;
    }
  },
  limits: { maxDim: MAX_DIM, minRegionPx: MIN_AREA_PX, boundaryPx: LINE_W }
};

/* ====================================================================== */
/* Live Paint — Object > Live Paint > Make / Release                       */
/* ====================================================================== */
function pathLeaves(nodes) {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'path') { if (n.subpaths && n.subpaths.length) out.push(n); return; }
    if (n.children) n.children.forEach(visit);
  };
  (Array.isArray(nodes) ? nodes : [nodes]).forEach(visit);
  return out;
}
function inDrawOrder(paths) {
  const want = new Set(paths.map(p => p.id));
  const out = [];
  M.walk(n => { if (want.has(n.id)) out.push(n); });
  return out;
}
const isLivePaintGroup = (n) => !!n && n.kind === 'group' && !!n.livePaint;

/* face style: fill inherited from the source path that contains the seed, no stroke */
function faceStyle(src) {
  return {
    fill: src && src.style && src.style.fill ? clone(src.style.fill) : { type: 'none' },
    stroke: { type: 'none' },
    strokeWidth: 1,
    cap: 'butt', join: 'miter', miterLimit: 10,
    dash: [], dashOffset: 0,
    fillRule: 'evenodd',
    opacity: 1, blendMode: 'normal',
    markerStart: null, markerEnd: null,
    effects: []
  };
}
function topSourceAt(pt, ordered) {
  for (let i = ordered.length - 1; i >= 0; i--) {
    const s = ordered[i];
    if (G.pointInSubpaths(pt, s.subpaths, (s.style && s.style.fillRule) || 'nonzero')) return s;
  }
  return null;
}

function makeLivePaint() {
  const src = inDrawOrder(pathLeaves(AI.selection.get()));
  if (!src.length) { AI.ui.toast('Live Paint: select one or more paths first.'); return; }
  AI.ui.hint('Live Paint: computing regions…');
  let regions = [];
  try { regions = AI.planar.regions(src); }
  catch (err) { console.error('[livepaint] make failed', err); }
  if (!regions.length) {
    AI.ui.hint('');
    AI.ui.toast('Live Paint: no fillable regions found (outlines must enclose an area).');
    return;
  }

  const top = src[src.length - 1];
  const parent = M.getParent(top);
  const list = parent ? parent.children : AI.doc.layers;
  let idx = list.findIndex(c => c.id === top.id);
  if (idx < 0) idx = list.length;

  const g = M.create('group', { name: 'Live Paint', livePaint: true });
  for (const r of regions) {
    g.children.push(M.create('path', {
      name: '<Face>', livePaintRegion: true,
      subpaths: r.subpaths,
      style: faceStyle(topSourceAt(r.seedPoint, src))
    }));
  }
  /* original strokes stay visible as stroke-only edge paths on top of the faces */
  for (const s of src) {
    const st = s.style || {};
    const stroked = st.stroke && st.stroke.type !== 'none' &&
                    (st.strokeWidth === undefined || st.strokeWidth > 0);
    if (!stroked) continue;
    const e = structuredClone(s);
    e.id = M.uid();
    e.name = '<Edge>';
    e.livePaintEdge = true;
    delete e.livePaintRegion;
    e.style.fill = { type: 'none' };
    g.children.push(e);
  }
  list.splice(idx, 0, g);
  M.remove(src);
  AI.selection.set(g);
  AI.commit('Make Live Paint');
  AI.ui.hint('Live Paint group created — paint its regions with the Live Paint Bucket (K).');
}

function releaseLivePaint() {
  const groups = AI.selection.get().filter(isLivePaintGroup);
  if (!groups.length) return;
  const released = [];
  for (const g of groups) {
    for (const c of g.children || []) { delete c.livePaintRegion; delete c.livePaintEdge; }
    delete g.livePaint;
    released.push(...M.ungroup(g));
  }
  AI.selection.set(released);
  AI.commit('Release Live Paint');
}

AI.commands.register({
  id: 'object.livepaint.make', title: 'Make', menu: 'Object/Live Paint', order: 100,
  accel: 'Ctrl+Alt+X',
  enabled: () => pathLeaves(AI.selection.get()).length >= 1,
  run: makeLivePaint
});
AI.commands.register({
  id: 'object.livepaint.release', title: 'Release', menu: 'Object/Live Paint', order: 101,
  enabled: () => AI.selection.get().some(isLivePaintGroup),
  run: releaseLivePaint
});

/* ====================================================================== */
/* Live Paint Bucket tool (K)                                              */
/* ====================================================================== */
(function bucketTool() {
  const ICON =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<path d="M8.8 1.9 14.1 7.2 8.6 12.7 3.3 7.4 Z"/>' +
    '<path d="M5.9 4.9a2.9 2.9 0 0 1 5.3.4"/>' +
    '<path d="M2.5 9.3C2.5 9.3 1.1 11.1 1.1 12.1A1.4 1.4 0 0 0 3.9 12.1C3.9 11.1 2.5 9.3 2.5 9.3Z" fill="currentColor" stroke="none"/>' +
    '</svg>';

  let lp = null;                /* [{group, faces:[{node,bounds}]}] topmost group first */
  let hlEl = null, hlKey = '';
  let docH = null, viewH = null;

  function invalidate() { lp = null; }
  function lpCache() {
    if (lp) return lp;
    const groups = [];
    M.walk(n => {
      if (n.visible === false || n.locked) return false;   /* prune hidden/locked trees */
      if (isLivePaintGroup(n)) groups.push(n);
    });
    groups.reverse();
    lp = groups.map(g => ({
      group: g,
      faces: (g.children || [])
        .filter(c => c && c.kind === 'path' && !c.livePaintEdge && c.visible !== false &&
                     !c.locked && c.subpaths && c.subpaths.length)
        .map(c => ({ node: c, bounds: G.subpathsBounds(c.subpaths) }))
        .reverse()
    }));
    return lp;
  }
  function regionUnder(pt) {
    for (const e of lpCache()) {
      for (const f of e.faces) {
        if (f.bounds && !G.pointInBounds(pt, f.bounds)) continue;
        if (G.pointInSubpaths(pt, f.node.subpaths, 'evenodd')) return f.node;
      }
    }
    return null;
  }
  function clearHl() {
    if (hlEl) { hlEl.remove(); hlEl = null; }
    hlKey = '';
  }
  function drawHl(face, stroking) {
    const key = face ? face.id + (stroking ? ':s' : ':f') : '';
    if (key === hlKey && hlEl && hlEl.isConnected) return;
    clearHl();
    hlKey = key;
    if (!face) return;
    const z = AI.canvas.zoom;
    hlEl = svgEl('path', {
      d: G.toPathD(face.subpaths), 'fill-rule': 'evenodd',
      fill: stroking ? 'none' : 'rgba(63,138,224,0.4)',
      stroke: '#3f8ae0', 'stroke-width': (stroking ? 2.5 : 1) / z,
      'pointer-events': 'none'
    });
    AI.canvas.overlayDoc.append(hlEl);
  }

  AI.tools.register({
    id: 'livepaintbucket', name: 'Live Paint Bucket', shortcut: 'K', group: 150, flyout: 2,
    icon: ICON, cursor: 'crosshair', selectionUI: 'outline',
    activate() {
      lp = null;
      docH = AI.on('doc:changed', invalidate);
      viewH = AI.on('view:changed', clearHl);
      AI.ui.hint('Live Paint Bucket: click a region of a Live Paint group to fill it; ' +
        'Shift-click applies the current stroke. Object > Live Paint > Make (Ctrl+Alt+X) creates a group.');
    },
    deactivate() {
      if (docH) { AI.off('doc:changed', docH); docH = null; }
      if (viewH) { AI.off('view:changed', viewH); viewH = null; }
      clearHl();
      lp = null;
      AI.ui.hint('');
    },
    hover(e, pt) { drawHl(regionUnder(pt), e.shiftKey); },
    pointerDown(e, pt) {
      const face = regionUnder(pt);
      if (!face) {
        AI.ui.hint('Live Paint Bucket: no Live Paint region here — select paths and run ' +
          'Object > Live Paint > Make (Ctrl+Alt+X).');
        return;
      }
      if (e.shiftKey) {
        face.style.stroke = clone(AI.state.stroke);
        face.style.strokeWidth = AI.state.strokeWidth;
      } else {
        face.style.fill = clone(AI.state.fill);
      }
      M.touch();
      AI.commit('Live Paint');
      drawHl(face, e.shiftKey);
    }
  });
})();

})();
