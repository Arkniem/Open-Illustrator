/* Adoby Illistrator — wave2/brushes.js
   Brush engine: calligraphic / scatter / art / pattern brushes.
   - Definitions live in doc.meta.brushes = [{id, name, type, params, nodes?}]
   - A stroked path opts in via node.brush = {brushId, size} (+ optional node.brushWidths
     pressure array recorded by the Paintbrush tool, one value 0..1 per anchor).
   - Rendering plugs into AI.canvas.nodeBuilders; expansion reuses the same generators.
   Public surface: AI.brushes = { active, defs(), get(id), apply(nodes, brushId), buildFor(node) }.
*/
(function () {
'use strict';

const G = () => AI.geom;
const el = (...a) => AI.util.el(...a);
const svgEl = (tag, attrs) => AI.util.svgEl(tag, attrs);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

/* deterministic jitter (API-WAVE2): never Math.random for persisted/re-rendered geometry */
function rnd(i) {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
const lerpN = (a, b, t) => a + (b - a) * t;

/* ============================== definitions ============================== */
function makeDefaults() {
  const cal = (id, name, size, angle, roundness) =>
    ({ id, name, type: 'calligraphic', params: { size, angle, roundness } });
  return [
    cal('br-cal-3', '3 pt Round', 3, 0, 1),
    cal('br-cal-6', '6 pt Round', 6, 0, 1),
    cal('br-cal-12', '12 pt Round', 12, 0, 1),
    cal('br-cal-flat5', '5 pt Flat', 5, 0, 0.12),
    cal('br-cal-ob10', '10 pt Oblique', 10, 45, 0.25),
    cal('br-cal-ob15', '15 pt Oblique', 15, 135, 0.3)
  ];
}
function defs() {
  if (!AI.doc) return [];
  if (!AI.doc.meta) AI.doc.meta = {};
  if (!AI.doc.meta.brushes) AI.doc.meta.brushes = makeDefaults();
  return AI.doc.meta.brushes;
}
function getDef(id) {
  if (!id || !AI.doc || !AI.doc.meta || !AI.doc.meta.brushes) return null;
  const list = AI.doc.meta.brushes;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/* ============================== small model helpers (no AI.model.touch) ============================== */
function reIdDeep(n) {
  n.id = AI.model.uid();
  if (n.children) n.children.forEach(reIdDeep);
  return n;
}
function stripBrushDeep(n) {
  if (n.brush) delete n.brush;
  if (n.brushWidths) delete n.brushWidths;
  if (n.children) n.children.forEach(stripBrushDeep);
  return n;
}
/* bake a matrix into a detached node tree WITHOUT emitting doc:changed */
function bakeMatrix(n, m) {
  switch (n.kind) {
    case 'path': {
      G().transformSubpaths(n.subpaths, m);
      n.shape = null;
      const d = G().decompose(m);
      const sc = (Math.abs(d.sx) + Math.abs(d.sy)) / 2;
      if (n.style && n.style.strokeWidth && sc !== 1) n.style.strokeWidth = Math.max(0.05, n.style.strokeWidth * sc);
      break;
    }
    case 'group':
    case 'layer':
      (n.children || []).forEach(c => bakeMatrix(c, m));
      break;
    default: /* text / image / instance carry a matrix */
      n.matrix = G().mul(m, n.matrix || G().mat());
  }
  return n;
}
function dedupePts(pts) {
  const out = [];
  for (const p of pts || []) {
    const l = out[out.length - 1];
    if (!l || Math.abs(l.x - p.x) > 1e-6 || Math.abs(l.y - p.y) > 1e-6) out.push(p);
  }
  return out;
}
function collectPathsDeep(nodes, out) {
  for (const n of nodes || []) {
    if (!n) continue;
    if (n.kind === 'path') out.push(n);
    else if (n.children) collectPathsDeep(n.children, out);
  }
  return out;
}
function inkPaint(st) {
  if (st.stroke && st.stroke.type !== 'none') return AI.util.clone(st.stroke);
  if (st.fill && st.fill.type !== 'none') return AI.util.clone(st.fill);
  return { type: 'color', color: '#000000', alpha: 1 };
}
function plainStyle(patch) {
  return Object.assign({
    fill: { type: 'none' }, stroke: { type: 'none' }, strokeWidth: 1,
    cap: 'butt', join: 'round', miterLimit: 10, dash: [], dashOffset: 0,
    fillRule: 'nonzero', opacity: 1, blendMode: 'normal',
    markerStart: null, markerEnd: null, effects: []
  }, patch || {});
}
/* overall brush scale on a node: stroke weight × per-node brush scale factor */
function scaleOf(node) {
  const st = node.style || {};
  const sw = st.strokeWidth === undefined ? 1 : st.strokeWidth;
  return Math.max(0.05, sw) * ((node.brush && node.brush.size) || 1);
}

/* ============================== arc-length walker over a flattened polyline ============================== */
function makeWalker(poly) {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + G().dist(poly[i - 1], poly[i]));
  const total = cum[cum.length - 1] || 1e-6;
  function at(len) {
    len = clamp(len, 0, total);
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < len) lo = mid + 1; else hi = mid; }
    const i = Math.max(1, lo);
    const l0 = cum[i - 1], l1 = cum[i];
    const t = l1 > l0 ? (len - l0) / (l1 - l0) : 0;
    const a = poly[i - 1], b = poly[i];
    const d = G().norm({ x: b.x - a.x, y: b.y - a.y });
    return {
      point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
      tangent: d,
      normal: { x: -d.y, y: d.x },
      angle: Math.atan2(d.y, d.x) * 180 / Math.PI
    };
  }
  return { total, at };
}

/* ============================== pressure (node.brushWidths) ============================== */
/* pressure 0..1 -> width factor (0.5 = mouse default = nominal width) */
const widthFactor = (p) => clamp(p * 2, 0.05, 2);

/* piecewise-linear pressure lookup over normalized arc fraction of a subpath */
function pressureTable(node, sp) {
  const arr = node.brushWidths;
  if (!arr || arr.length < 2 || !node.subpaths || node.subpaths.length !== 1) return null;
  const pts = sp.points || [];
  const table = [];
  if (arr.length === pts.length && pts.length > 1) {
    /* exact per-anchor pressures: place them at each anchor's true arc position */
    const segs = G().subpathSegments(sp);
    const lens = segs.map(s => G().segIsLine(s.a, s.b)
      ? G().dist(s.a, s.b)
      : G().cubicLength(G().segCubic(s.a, s.b), 8));
    let total = 0;
    for (const l of lens) total += l;
    if (total <= 1e-9) return null;
    let acc = 0;
    table.push({ f: 0, v: arr[0] });
    for (let i = 0; i < lens.length; i++) {
      acc += lens[i];
      table.push({ f: acc / total, v: arr[(i + 1) % pts.length] });
    }
  } else {
    /* count mismatch (path edited since capture): treat as uniform samples */
    for (let i = 0; i < arr.length; i++) table.push({ f: i / (arr.length - 1), v: arr[i] });
  }
  return (f) => {
    if (f <= table[0].f) return table[0].v;
    for (let i = 1; i < table.length; i++) {
      if (f <= table[i].f) {
        const a = table[i - 1], b = table[i];
        const t = b.f > a.f ? (f - a.f) / (b.f - a.f) : 0;
        return a.v + (b.v - a.v) * t;
      }
    }
    return table[table.length - 1].v;
  };
}

/* ============================== calligraphic outline ============================== */
/* Per-point width = strokeWidth × brush.size × defSize × pressureFactor × ellipse projection
   (ellipse: major axis = brush angle, minor = major × roundness, projected on the local normal). */
function calligraphicOutline(node, def, sps) {
  const p = def.params || {};
  const base = scaleOf(node) * Math.max(0.1, p.size || 6);
  const r = clamp(p.roundness === undefined ? 1 : p.roundness, 0.02, 1);
  const phi = ((p.angle || 0) * Math.PI) / 180;
  const out = [];
  for (let si = 0; si < sps.length; si++) {
    const sp = sps[si];
    const closed = !!sp.closed;
    let poly = dedupePts(G().flattenSubpath(sp, 0.3));
    if (closed && poly.length > 1 && G().dist(poly[0], poly[poly.length - 1]) < 1e-6) poly.pop();
    if (!poly.length) continue;
    const pressAt = si === 0 ? pressureTable(node, sp) : null;
    if (poly.length === 1) {
      /* dot: a single rotated ellipse stamp */
      const pr = pressAt ? widthFactor(pressAt(0)) : 1;
      const a = Math.max(0.05, base * pr) / 2;
      const e = G().ellipseSubpath(poly[0].x, poly[0].y, a, a * r);
      G().transformSubpaths([e], G().rotation(p.angle || 0, poly[0].x, poly[0].y));
      out.push(e);
      continue;
    }
    const n = poly.length;
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + G().dist(poly[i - 1], poly[i]));
    const total = (cum[n - 1] + (closed ? G().dist(poly[n - 1], poly[0]) : 0)) || 1;
    const dirs = [], widths = [];
    for (let i = 0; i < n; i++) {
      const a = poly[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const b = poly[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const d = G().norm({ x: b.x - a.x, y: b.y - a.y });
      dirs.push(d);
      const delta = Math.atan2(d.y, d.x) + Math.PI / 2 - phi;
      const c = Math.cos(delta), s = Math.sin(delta);
      const proj = Math.sqrt(c * c + r * r * s * s);
      const pr = pressAt ? widthFactor(pressAt(cum[i] / total)) : 1;
      widths.push(Math.max(0.04, base * proj * pr));
    }
    const left = [], right = [];
    for (let i = 0; i < n; i++) {
      const nx = -dirs[i].y, ny = dirs[i].x, w = widths[i] / 2;
      left.push({ x: poly[i].x + nx * w, y: poly[i].y + ny * w });
      right.push({ x: poly[i].x - nx * w, y: poly[i].y - ny * w });
    }
    if (closed) {
      /* annulus: outer ring + reversed inner ring, nonzero fill keeps the hole */
      right.reverse();
      out.push(G().polylineToSubpath(left, true));
      out.push(G().polylineToSubpath(right, true));
    } else {
      const capE = { x: poly[n - 1].x + dirs[n - 1].x * widths[n - 1] / 2, y: poly[n - 1].y + dirs[n - 1].y * widths[n - 1] / 2 };
      const capS = { x: poly[0].x - dirs[0].x * widths[0] / 2, y: poly[0].y - dirs[0].y * widths[0] / 2 };
      right.reverse();
      out.push(G().polylineToSubpath(left.concat([capE], right, [capS]), true));
    }
  }
  return out;
}

/* ============================== scatter / art / pattern generators ============================== */
function defBounds(def) {
  try {
    return AI.model.bounds({ kind: 'group', children: def.nodes || [], visible: true });
  } catch (err) { return null; }
}

/* bend one source node into the arc span [span0, span1] of the walker.
   Source bbox x -> arc position, y (from bbox mid-line) -> normal offset × S.
   Paths are flattened & remapped point-by-point (bendable); other node kinds are
   placed rigidly at the arc position of their center (approximation). */
function bendNode(child, bb, walker, s0, s1, S, flip) {
  if (!child || child.visible === false) return null;
  const midY = bb.y + bb.h / 2;
  if (child.kind === 'group' || child.kind === 'layer') {
    const g = AI.model.create('group', {
      name: child.name || 'Group', clip: !!child.clip,
      opacity: child.opacity === undefined ? 1 : child.opacity,
      blendMode: child.blendMode || 'normal'
    });
    g.children = [];
    for (const c of child.children || []) {
      const b = bendNode(c, bb, walker, s0, s1, S, flip);
      if (b) g.children.push(b);
    }
    return g.children.length ? g : null;
  }
  if (child.kind === 'path') {
    const mapPt = (pt) => {
      const fx = bb.w > 1e-6 ? (pt.x - bb.x) / bb.w : 0.5;
      const q = walker.at(s0 + clamp01(fx) * (s1 - s0));
      const oy = (pt.y - midY) * S * flip;
      return { x: q.point.x + q.normal.x * oy, y: q.point.y + q.normal.y * oy };
    };
    const nsps = [];
    for (const sp0 of child.subpaths || []) {
      const poly = dedupePts(G().flattenSubpath(sp0, 0.35));
      if (poly.length < 2) continue;
      nsps.push(G().polylineToSubpath(poly.map(mapPt), !!sp0.closed));
    }
    if (!nsps.length) return null;
    const st = AI.util.clone(child.style || plainStyle());
    if (st.strokeWidth) st.strokeWidth = Math.max(0.05, st.strokeWidth * S);
    return AI.model.create('path', { name: child.name || '<Path>', subpaths: nsps, style: st, shape: null });
  }
  /* rigid leaf (text / image / instance) */
  let cb = null;
  try { cb = AI.model.bounds(child); } catch (err) { cb = null; }
  if (!cb) return null;
  const cx = cb.x + cb.w / 2, cy = cb.y + cb.h / 2;
  const fx = bb.w > 1e-6 ? (cx - bb.x) / bb.w : 0.5;
  const q = walker.at(s0 + clamp01(fx) * (s1 - s0));
  const oy = (cy - midY) * S * flip;
  const pos = { x: q.point.x + q.normal.x * oy, y: q.point.y + q.normal.y * oy };
  const m = G().mul(G().translation(pos.x, pos.y),
    G().mul(G().rotation(q.angle, 0, 0),
      G().mul(G().scaling(S, S * flip, 0, 0), G().translation(-cx, -cy))));
  return bakeMatrix(reIdDeep(AI.util.clone(child)), m);
}

/* one scatter copy = the def art cloned (grouped when multi-node), matrix baked in */
function cloneCopy(src) {
  if (src.length === 1) return reIdDeep(AI.util.clone(src[0]));
  const g = AI.model.create('group', { name: 'Scatter Copy' });
  g.children = src.map(n => reIdDeep(AI.util.clone(n)));
  return g;
}

/* produce fresh, fully-transformed model nodes for scatter/art/pattern brushes */
function generateItems(node, def, sps) {
  const p = def.params || {};
  const src = def.nodes || [];
  if (!src.length) return [];
  const bb = defBounds(def);
  if (!bb || (bb.w < 1e-6 && bb.h < 1e-6)) return [];
  const S0 = scaleOf(node);
  const flip = p.flip ? -1 : 1;
  const out = [];
  let copyIdx = 0;
  for (const sp of sps || []) {
    const poly = dedupePts(G().flattenSubpath(sp, 0.3));
    if (poly.length < 2) continue;
    const walker = makeWalker(poly);
    if (def.type === 'scatter') {
      const spacing = Math.max(1, (p.spacing === undefined ? bb.w * 1.2 : p.spacing) * S0);
      const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
      for (let s = 0; s <= walker.total + 1e-6; s += spacing) {
        if (sp.closed && s >= walker.total - 1e-6) break; /* avoid doubled copy at the seam */
        const q = walker.at(Math.min(s, walker.total));
        const szMin = p.sizeMin === undefined ? 100 : p.sizeMin;
        const szMax = p.sizeMax === undefined ? 100 : p.sizeMax;
        const size = Math.max(0.01, S0 * lerpN(szMin, szMax, rnd(copyIdx * 3 + 1)) / 100);
        const rot = (p.follow === false ? 0 : q.angle) +
          lerpN(p.rotMin || 0, p.rotMax || 0, rnd(copyIdx * 3 + 2));
        const off = (p.scatter || 0) * S0 * (rnd(copyIdx * 3 + 3) * 2 - 1);
        const pos = { x: q.point.x + q.normal.x * off, y: q.point.y + q.normal.y * off };
        const m = G().mul(G().translation(pos.x, pos.y),
          G().mul(G().rotation(rot, 0, 0),
            G().mul(G().scaling(size, size, 0, 0), G().translation(-cx, -cy))));
        out.push(bakeMatrix(cloneCopy(src), m));
        copyIdx++;
        if (copyIdx > 4000) return out; /* sanity cap */
      }
    } else {
      const S = S0 * ((p.scale === undefined ? 100 : p.scale) / 100);
      let spans;
      if (def.type === 'pattern') {
        const tileW = Math.max(0.5, bb.w * S);
        const nT = Math.max(1, Math.min(2000, Math.round(walker.total / tileW) || 1));
        spans = [];
        for (let i = 0; i < nT; i++) spans.push([i * walker.total / nT, (i + 1) * walker.total / nT]);
      } else {
        spans = [[0, walker.total]]; /* art brush: stretch over the whole subpath */
      }
      for (const span of spans) {
        for (const child of src) {
          const b = bendNode(child, bb, walker, span[0], span[1], S, flip);
          if (b) out.push(b);
        }
      }
    }
  }
  return out;
}

/* ============================== shared generation entry ============================== */
/* buildFor(node) -> {mode:'outline', subpaths} | {mode:'nodes', nodes:[freshModelNodes]} | null
   Used by the render builder AND by Expand Appearance (geometry is identical). */
function buildFor(node, defOverride) {
  if (!node || node.kind !== 'path' || !node.brush) return null;
  const def = defOverride || getDef(node.brush.brushId);
  if (!def) return null;
  let sps = node.subpaths;
  try {
    if (AI.canvas && AI.canvas.renderGeometry) sps = AI.canvas.renderGeometry(node) || node.subpaths;
  } catch (err) { sps = node.subpaths; }
  if (!sps || !sps.length) return null;
  if (def.type === 'calligraphic') {
    const outline = calligraphicOutline(node, def, sps);
    return outline.length ? { mode: 'outline', subpaths: outline, sps } : null;
  }
  const nodes = generateItems(node, def, sps);
  return nodes.length ? { mode: 'nodes', nodes, sps } : null;
}

/* ============================== render builder (AI.canvas.nodeBuilders) ============================== */
let synSeq = 0;
let buildDepth = 0; /* guards brush-inside-brush recursion */

function buildSynthPath(subpaths, stylePatch, opts2) {
  const synth = {
    id: 'brsyn-' + (++synSeq), kind: 'path', visible: true,
    subpaths, shape: null, style: plainStyle(stylePatch)
  };
  return AI.canvas.buildNode(synth, opts2);
}

function buildBrushEl(node, opts, targetDefs, defOverride) {
  if (buildDepth > 3) return null;
  const gen = buildFor(node, defOverride);
  if (!gen) return null;
  buildDepth++;
  try {
    const st = node.style || {};
    const opts2 = Object.assign({}, opts, { defs: targetDefs, outline: false });
    const g = svgEl('g', {});
    /* interior fill of the original path still renders under the brush ink */
    if (st.fill && st.fill.type !== 'none') {
      const f = buildSynthPath(gen.sps, {
        fill: AI.util.clone(st.fill), fillRule: st.fillRule || 'nonzero'
      }, opts2);
      if (f) g.append(f);
    }
    if (gen.mode === 'outline') {
      const ink = buildSynthPath(gen.subpaths, { fill: inkPaint(st), fillRule: 'nonzero' }, opts2);
      if (ink) g.append(ink);
    } else {
      for (const it of gen.nodes) {
        let ce = null;
        try { ce = AI.canvas.buildNode(it, opts2); } catch (err) { console.error('[AI] brush item build failed', err); }
        if (ce) g.append(ce);
      }
    }
    if (!g.childNodes.length) return null; /* fall through to the default stroke render */
    /* inner data-ids are synthetic — strip them so hit-testing resolves to the brushed path */
    g.querySelectorAll('[data-id]').forEach(c => c.removeAttribute('data-id'));
    if (st.opacity !== undefined && st.opacity < 1) g.setAttribute('opacity', st.opacity);
    if (st.blendMode && st.blendMode !== 'normal') g.style.mixBlendMode = st.blendMode;
    return g;
  } finally {
    buildDepth--;
  }
}

AI.canvas.nodeBuilders.push({
  test(node, opts) {
    /* cheap first-line bail-outs */
    if (node.kind !== 'path' || !node.brush) return false;
    if (opts.outline && !opts.forExport) return false; /* outline view shows the spine */
    return !!getDef(node.brush.brushId);
  },
  build(node, opts, targetDefs) {
    return buildBrushEl(node, opts, targetDefs, null);
  }
});

/* ============================== public API ============================== */
const Brushes = AI.brushes = {
  active: null, /* brush id used by the Paintbrush tool (js/tools/draw.js reads this) */
  defs,
  get: getDef,
  /* tag paths with a brush (recurses into groups); ensures an ink paint exists.
     Does NOT commit — the caller owns the gesture. Returns number of paths changed. */
  apply(nodes, brushId) {
    const def = getDef(brushId);
    if (!def) return 0;
    const paths = collectPathsDeep(Array.isArray(nodes) ? nodes : [nodes], []);
    let count = 0;
    for (const n of paths) {
      n.brush = { brushId, size: (n.brush && n.brush.size) || 1 };
      if (!n.style) n.style = plainStyle();
      if (!n.style.stroke || n.style.stroke.type === 'none') {
        n.style.stroke = { type: 'color', color: '#000000', alpha: 1 };
      }
      count++;
    }
    if (count) AI.model.touch();
    return count;
  },
  buildFor: (node) => buildFor(node, null)
};

/* ============================== thumbnails ============================== */
function sampleCurve(w, h) {
  /* small S-curve used for stroke previews */
  const d = 'M 6 ' + (h * 0.72) +
    ' C ' + (w * 0.32) + ' ' + (-h * 0.15) + ' ' + (w * 0.55) + ' ' + (h * 1.2) + ' ' + (w - 6) + ' ' + (h * 0.3);
  try { return G().parsePathD(d); } catch (err) { return []; }
}
/* pick a preview stroke width so the def art fits the tiny thumb */
function thumbStrokeWidth(def, h) {
  const p = def.params || {};
  if (def.type === 'calligraphic') return clamp((h * 0.7) / Math.max(1, p.size || 6), 0.05, 1);
  const bb = defBounds(def);
  if (!bb) return 1;
  const scl = (p.scale === undefined ? 100 : p.scale) / 100;
  if (def.type === 'scatter') {
    const szMax = Math.max(p.sizeMin === undefined ? 100 : p.sizeMin, p.sizeMax === undefined ? 100 : p.sizeMax) / 100;
    return clamp((h * 0.55) / (Math.max(bb.w, bb.h, 1) * szMax), 0.01, 1);
  }
  return clamp((h * 0.6) / Math.max(1, bb.h * scl), 0.01, 1);
}
function brushThumb(def, w, h) {
  w = w || 84; h = h || 26;
  const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, class: 'br-thumb' });
  const localDefs = svgEl('defs', {});
  svg.append(localDefs);
  const sps = sampleCurve(w, h);
  if (!sps.length) return svg;
  const tnode = {
    id: 'br-thumb', kind: 'path', visible: true, subpaths: sps, shape: null,
    style: plainStyle({ stroke: { type: 'color', color: '#d9d9d9', alpha: 1 }, strokeWidth: thumbStrokeWidth(def, h) }),
    brush: { brushId: def.id, size: 1 }
  };
  let built = null;
  try { built = buildBrushEl(tnode, { forExport: true, defs: localDefs }, localDefs, def); } catch (err) { built = null; }
  if (!built) {
    built = svgEl('path', { d: G().toPathD(sps), fill: 'none', stroke: '#d9d9d9', 'stroke-width': 2, 'stroke-linecap': 'round' });
  }
  svg.append(built);
  return svg;
}
function basicThumb(w, h) {
  w = w || 84; h = h || 26;
  const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, class: 'br-thumb' });
  const sps = sampleCurve(w, h);
  svg.append(svgEl('path', {
    d: G().toPathD(sps), fill: 'none', stroke: '#9a9a9a', 'stroke-width': 1.5, 'stroke-linecap': 'round'
  }));
  return svg;
}

/* thumb cache: rebuild only when the definition materially changes */
const thumbCache = new Map(); /* id -> {key, el} */
function cachedThumb(def) {
  const key = def.type + '|' + JSON.stringify(def.params || {}) + '|' + ((def.nodes && def.nodes.length) || 0);
  const hit = thumbCache.get(def.id);
  if (hit && hit.key === key) return hit.el;
  const eln = brushThumb(def, 84, 26);
  thumbCache.set(def.id, { key, el: eln });
  return eln;
}

/* ============================== brush options dialog (live preview) ============================== */
const TYPE_LABEL = { calligraphic: 'Calligraphic', scatter: 'Scatter', art: 'Art', pattern: 'Pattern' };

function optionFields(type) {
  if (type === 'calligraphic') {
    return [
      { key: 'size', label: 'Size', min: 0.2, max: 200, step: 0.5, unit: 'pt', dflt: 6 },
      { key: 'angle', label: 'Angle', min: -180, max: 180, step: 5, unit: '°', dflt: 0 },
      { key: 'roundness', label: 'Roundness', min: 1, max: 100, step: 1, unit: '%', dflt: 100, scale: 100 }
    ];
  }
  if (type === 'scatter') {
    return [
      { key: 'spacing', label: 'Spacing', min: 1, max: 1000, step: 1, unit: 'px', dflt: 20 },
      { key: 'scatter', label: 'Scatter ±', min: 0, max: 500, step: 1, unit: 'px', dflt: 0 },
      { key: 'sizeMin', label: 'Size Min', min: 5, max: 400, step: 5, unit: '%', dflt: 100 },
      { key: 'sizeMax', label: 'Size Max', min: 5, max: 400, step: 5, unit: '%', dflt: 100 },
      { key: 'rotMin', label: 'Rotation Min', min: -360, max: 360, step: 5, unit: '°', dflt: 0 },
      { key: 'rotMax', label: 'Rotation Max', min: -360, max: 360, step: 5, unit: '°', dflt: 0 },
      { key: 'follow', label: 'Rotate with path', check: true, dflt: true }
    ];
  }
  /* art & pattern */
  return [
    { key: 'scale', label: 'Scale', min: 5, max: 400, step: 5, unit: '%', dflt: 100 },
    { key: 'flip', label: 'Flip across', check: true, dflt: false }
  ];
}

function brushOptions(defId) {
  const def0 = getDef(defId);
  if (!def0) return;
  const before = AI.util.clone(def0.params || {});
  const beforeName = def0.name;
  let done = false;

  const body = el('div', { class: 'br-opts' });
  const preview = el('div', { class: 'br-opt-preview' });
  const redraw = () => {
    preview.textContent = '';
    const d = getDef(defId);
    if (d) preview.append(brushThumb(d, 220, 46));
  };
  const nameInput = el('input', { type: 'text', class: 'ai-input', value: def0.name || '' });
  nameInput.addEventListener('change', () => {
    const d = getDef(defId);
    if (d) { d.name = nameInput.value || d.name; AI.model.touch(); }
  });
  body.append(preview,
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Name'), nameInput));

  for (const f of optionFields(def0.type)) {
    if (f.check) {
      const cb = el('input', { type: 'checkbox', class: 'ai-check' });
      cb.checked = (def0.params && def0.params[f.key] !== undefined) ? !!def0.params[f.key] : !!f.dflt;
      cb.addEventListener('change', () => {
        const d = getDef(defId);
        if (!d) return;
        d.params[f.key] = cb.checked;
        AI.model.touch();
        redraw();
      });
      body.append(el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, f.label), cb));
      continue;
    }
    const scale = f.scale || 1;
    const cur = (def0.params && def0.params[f.key] !== undefined) ? def0.params[f.key] * scale : f.dflt;
    const ni = AI.ui.numInput({
      label: f.label, value: cur, min: f.min, max: f.max, step: f.step, unit: f.unit, width: 64,
      onChange(v) {
        const d = getDef(defId);
        if (!d) return;
        d.params[f.key] = v / scale;
        AI.model.touch(); /* live preview on canvas */
        redraw();
      }
    });
    body.append(el('div', { class: 'ai-row' }, ni));
  }
  redraw();

  AI.ui.dialog({
    title: 'Brush Options (' + (TYPE_LABEL[def0.type] || def0.type) + ')',
    body, width: 300,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          done = true;
          const d = getDef(defId);
          if (d) { AI.model.touch(); AI.commit('Brush Options'); }
        }
      }
    ],
    onClose: () => {
      if (done) return;
      const d = getDef(defId);
      if (d) { d.params = before; d.name = beforeName; AI.model.touch(); }
    }
  });
}

/* ============================== new brush / delete / duplicate ============================== */
function defaultParams(type, srcNodes) {
  if (type === 'calligraphic') return { size: 6, angle: 0, roundness: 1 };
  if (type === 'scatter') {
    let bb = null;
    try { bb = AI.model.bounds({ kind: 'group', children: srcNodes || [], visible: true }); } catch (err) { }
    return {
      spacing: Math.max(4, Math.round(bb ? bb.w * 1.2 : 20)), scatter: 0,
      sizeMin: 100, sizeMax: 100, rotMin: 0, rotMax: 0, follow: true
    };
  }
  return { scale: 100, flip: false };
}

function newBrushFlow() {
  const selNodes = AI.selection.get().filter(n => n && n.kind !== 'layer');
  const typeOpts = [{ value: 'calligraphic', label: 'Calligraphic' }];
  if (selNodes.length) {
    typeOpts.push({ value: 'scatter', label: 'Scatter (from selection)' },
      { value: 'art', label: 'Art (from selection)' },
      { value: 'pattern', label: 'Pattern (from selection)' });
  }
  AI.ui.prompt('New Brush', [
    { key: 'name', label: 'Name', type: 'text', value: 'Brush ' + (defs().length + 1) },
    { key: 'type', label: 'Type', type: 'select', value: 'calligraphic', options: typeOpts }
  ]).then((v) => {
    if (!v) return;
    const type = v.type || 'calligraphic';
    if (type !== 'calligraphic' && !selNodes.length) {
      AI.ui.toast('Select artwork to build this brush from.');
      return;
    }
    const def = {
      id: AI.model.uid(),
      name: v.name || 'Brush ' + (defs().length + 1),
      type,
      params: defaultParams(type, selNodes)
    };
    if (type !== 'calligraphic') {
      def.nodes = selNodes.map(n => reIdDeep(stripBrushDeep(AI.util.clone(n))));
    }
    defs().push(def);
    Brushes.active = def.id;
    AI.model.touch();
    AI.commit('New Brush');
    brushOptions(def.id);
  });
}

function duplicateBrush(id) {
  const def = getDef(id);
  if (!def) return;
  const copy = AI.util.clone(def);
  copy.id = AI.model.uid();
  copy.name = (def.name || 'Brush') + ' copy';
  if (copy.nodes) copy.nodes.forEach(reIdDeep);
  defs().push(copy);
  AI.model.touch();
  AI.commit('Duplicate Brush');
}

function deleteBrush(id) {
  const list = defs();
  const i = list.findIndex(d => d.id === id);
  if (i < 0) return;
  list.splice(i, 1);
  /* strokes that referenced it revert to their plain stroke appearance */
  AI.model.walk(n => {
    if (n.brush && n.brush.brushId === id) { delete n.brush; delete n.brushWidths; }
  });
  thumbCache.delete(id);
  if (Brushes.active === id) Brushes.active = null;
  AI.model.touch();
  AI.commit('Delete Brush');
}

function applyToSelection(brushId) {
  const sel = AI.selection.get();
  if (!sel.length) return false;
  const n = Brushes.apply(sel, brushId);
  if (n) AI.commit('Apply Brush');
  return n > 0;
}

function removeBrushFromSelection() {
  const paths = collectPathsDeep(AI.selection.get(), []).filter(n => n.brush);
  if (!paths.length) return false;
  for (const n of paths) { delete n.brush; delete n.brushWidths; }
  AI.model.touch();
  AI.commit('Remove Brush Stroke');
  return true;
}

function selectionHasBrush() {
  return collectPathsDeep(AI.selection.get(), []).some(n => n.brush);
}

/* ============================== Brushes panel ============================== */
let listEl = null, newBtn = null, removeBtn = null, cssInjected = false;

function injectCss() {
  if (cssInjected) return;
  cssInjected = true;
  document.head.append(el('style', {},
    '.br-list{max-height:280px;overflow-y:auto;overflow-x:hidden}' +
    '.br-row{display:flex;align-items:center;gap:6px;padding:2px 4px;cursor:pointer}' +
    '.br-thumb{flex:0 0 auto;background:rgba(255,255,255,0.05);border-radius:2px}' +
    '.br-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}' +
    '.br-type{font-size:9px;opacity:.55;text-transform:uppercase;letter-spacing:.4px}' +
    '.br-empty{padding:8px 4px;font-size:11px;opacity:.6;font-style:italic}' +
    '.br-opt-preview{display:flex;justify-content:center;padding:4px;margin-bottom:6px;' +
    'background:rgba(255,255,255,0.04);border-radius:3px}'
  ));
}

function rowFor(def) {
  const row = el('div', { class: 'row-item br-row' + (Brushes.active === def.id ? ' selected' : '') });
  row.append(cachedThumb(def),
    el('span', { class: 'br-name', title: def.name }, def.name || 'Brush'),
    el('span', { class: 'br-type' }, (TYPE_LABEL[def.type] || def.type).slice(0, 4)));
  row.addEventListener('click', () => {
    Brushes.active = def.id;
    applyToSelection(def.id);
    AI.panels.refreshAll();
    AI.ui.hint('Brush "' + def.name + '" active — paint with the Paintbrush (B) or select paths and click a brush.');
  });
  row.addEventListener('dblclick', () => brushOptions(def.id));
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    AI.ui.contextMenu([
      { label: 'Apply to Selection', disabled: AI.selection.isEmpty(), click: () => { Brushes.active = def.id; applyToSelection(def.id); AI.panels.refreshAll(); } },
      { label: 'Brush Options…', click: () => brushOptions(def.id) },
      null,
      { label: 'Duplicate Brush', click: () => duplicateBrush(def.id) },
      { label: 'Delete Brush', click: () => deleteBrush(def.id) }
    ], e.clientX, e.clientY);
  });
  return row;
}

function basicRow() {
  const row = el('div', { class: 'row-item br-row' + (Brushes.active ? '' : ' selected') });
  row.append(basicThumb(84, 26),
    el('span', { class: 'br-name' }, 'Basic'),
    el('span', { class: 'br-type' }, '—'));
  row.title = 'No brush: plain stroke. Click to clear the active brush (and remove brushes from selected paths).';
  row.addEventListener('click', () => {
    Brushes.active = null;
    removeBrushFromSelection();
    AI.panels.refreshAll();
  });
  return row;
}

AI.panels.register({
  id: 'brushes', title: 'Brushes', order: 335,
  build(body) {
    injectCss();
    listEl = el('div', { class: 'row-list br-list' });
    newBtn = el('button', { class: 'ai-btn small', title: 'Create a brush (calligraphic, or scatter/art/pattern from the selected artwork)' }, 'New Brush…');
    newBtn.addEventListener('click', newBrushFlow);
    removeBtn = el('button', { class: 'ai-btn small', title: 'Remove the brush from selected paths (keep the plain stroke)' }, 'Remove Brush');
    removeBtn.addEventListener('click', removeBrushFromSelection);
    body.append(listEl, el('div', { class: 'ai-row' }, newBtn, removeBtn));
  },
  refresh() {
    if (!AI.doc || !listEl) return;
    const list = defs();
    listEl.textContent = '';
    listEl.append(basicRow());
    if (!list.length) {
      listEl.append(el('div', { class: 'br-empty' }, 'No brush definitions'));
    } else {
      for (const def of list) listEl.append(rowFor(def));
    }
    if (removeBtn) removeBtn.disabled = !selectionHasBrush();
  },
  menuItems() {
    const act = Brushes.active && getDef(Brushes.active);
    return [
      { label: 'New Brush…', click: newBrushFlow },
      { label: 'Brush Options…', disabled: !act, click: () => act && brushOptions(act.id) },
      { label: 'Duplicate Brush', disabled: !act, click: () => act && duplicateBrush(act.id) },
      { label: 'Delete Brush', disabled: !act, click: () => act && deleteBrush(act.id) },
      null,
      { label: 'Remove Brush Stroke', disabled: !selectionHasBrush(), click: removeBrushFromSelection },
      { label: 'Expand Appearance', disabled: !selectionHasBrush(), click: () => AI.commands.run('object.expandBrush') }
    ];
  }
});

/* ============================== Expand Appearance ============================== */
function collectBrushed(nodes, out) {
  for (const n of nodes || []) {
    if (!n) continue;
    if (n.kind === 'path' && n.brush && getDef(n.brush.brushId)) out.push(n);
    else if (n.children) collectBrushed(n.children, out);
  }
  return out;
}

AI.commands.register({
  id: 'object.expandBrush', title: 'Expand Appearance', menu: 'Object', order: 302,
  enabled: () => collectBrushed(AI.selection.get(), []).length > 0,
  run() {
    const targets = collectBrushed(AI.selection.get(), []);
    if (!targets.length) return;
    const resultIds = [];
    for (const node of targets) {
      const gen = buildFor(node, null);
      if (!gen) continue;
      const st = node.style || {};
      const pieces = [];
      if (st.fill && st.fill.type !== 'none') {
        pieces.push(AI.model.create('path', {
          name: 'Fill',
          subpaths: AI.util.clone(node.subpaths),
          style: plainStyle({
            fill: AI.util.clone(st.fill), fillRule: st.fillRule || 'nonzero',
            effects: AI.util.clone(st.effects || [])
          })
        }));
      }
      if (gen.mode === 'outline') {
        let sps = gen.subpaths;
        /* thin the dense polygon a little when pathops offers simplify */
        if (AI.pathops && AI.pathops.simplify) {
          try {
            const s = AI.pathops.simplify(sps, 0.3);
            if (s && s.length) sps = s;
          } catch (err) { /* keep the raw polygon */ }
        }
        pieces.push(AI.model.create('path', {
          name: node.name && !node.name.startsWith('<') ? node.name : '<Path>',
          subpaths: sps,
          style: plainStyle({ fill: inkPaint(st), effects: AI.util.clone(st.effects || []) })
        }));
      } else {
        const g = AI.model.create('group', { name: 'Brush Group' });
        g.children = gen.nodes;
        pieces.push(g);
      }
      let replacement;
      if (pieces.length === 1) {
        replacement = pieces[0];
      } else {
        replacement = AI.model.create('group', { name: 'Expanded Brush' });
        replacement.children = pieces;
      }
      if (replacement.kind === 'group') {
        replacement.opacity = st.opacity === undefined ? 1 : st.opacity;
        replacement.blendMode = st.blendMode || 'normal';
      } else {
        replacement.style.opacity = st.opacity === undefined ? 1 : st.opacity;
        replacement.style.blendMode = st.blendMode || 'normal';
      }
      const parent = AI.model.getParent(node) || AI.model.activeLayer();
      const list = parent.children || [];
      const idx = list.findIndex(c => c.id === node.id);
      AI.model.add(replacement, parent, idx >= 0 ? idx : undefined);
      AI.model.remove(node);
      resultIds.push(replacement.id);
    }
    if (!resultIds.length) return;
    AI.selection.set(resultIds);
    AI.commit('Expand Appearance');
  }
});

/* ============================== boot ============================== */
AI.on('app:ready', () => {
  defs(); /* seed the 6 calligraphic defaults on the live document if absent */
});

})();
