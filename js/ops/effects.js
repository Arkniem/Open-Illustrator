/* Adoby Illistrator — ops/effects.js
   AI.effects: live raster-style effects engine (one SVG <filter> chain per node,
   interpreted by the canvas via AI.effects.apply) + destructive geometry effects
   (Round Corners, Roughen, Zig Zag, Pucker & Bloat, Twist, Transform) + the Effect menu.
   Every Effect command opens a dialog with a live Preview (default ON) that works on a
   restorable snapshot of the affected nodes; OK commits once, Cancel restores. */
(function () {
'use strict';

const FX = AI.effects = {};
const G = AI.geom;
const el = (...a) => AI.util.el(...a);
const svg = (t, a) => AI.util.svgEl(t, a);
const clone = (o) => (o === undefined ? undefined : structuredClone(o));
const clamp = AI.util.clamp;
const KAPPA = 0.5522847498307936;

/* deterministic pseudo-random in [-1, 1] (classic GLSL hash — NO Math.random) */
const prand = (i) => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

/* ============================================================================
   Raster-style (live) effect definitions — stored in style.effects, rendered
   as SVG filter primitives by FX.apply.
============================================================================ */
const RASTER = [
  {
    type: 'dropShadow', label: 'Drop Shadow',
    params: [
      { key: 'dx', label: 'X Offset', min: -500, max: 500, step: 1, def: 4, unit: 'px' },
      { key: 'dy', label: 'Y Offset', min: -500, max: 500, step: 1, def: 4, unit: 'px' },
      { key: 'blur', label: 'Blur', min: 0, max: 250, step: 0.5, def: 5, unit: 'px' },
      { key: 'color', label: 'Color', type: 'color', def: '#000000' },
      { key: 'alpha', label: 'Opacity', min: 0, max: 1, step: 0.05, def: 0.75 }
    ]
  },
  {
    type: 'feather', label: 'Feather',
    params: [
      { key: 'radius', label: 'Radius', min: 0, max: 250, step: 0.5, def: 5, unit: 'px' }
    ]
  },
  {
    type: 'innerGlow', label: 'Inner Glow',
    params: [
      { key: 'color', label: 'Color', type: 'color', def: '#ffffbe' },
      { key: 'alpha', label: 'Opacity', min: 0, max: 1, step: 0.05, def: 0.75 },
      { key: 'blur', label: 'Blur', min: 0, max: 250, step: 0.5, def: 5, unit: 'px' }
    ]
  },
  {
    type: 'outerGlow', label: 'Outer Glow',
    params: [
      { key: 'color', label: 'Color', type: 'color', def: '#ffffbe' },
      { key: 'alpha', label: 'Opacity', min: 0, max: 1, step: 0.05, def: 0.75 },
      { key: 'blur', label: 'Blur', min: 0, max: 250, step: 0.5, def: 5, unit: 'px' }
    ]
  },
  {
    type: 'gaussianBlur', label: 'Gaussian Blur',
    params: [
      { key: 'radius', label: 'Radius', min: 0, max: 250, step: 0.5, def: 10, unit: 'px' }
    ]
  }
];

FX.list = () => RASTER.map(d => ({ type: d.type, label: d.label, params: clone(d.params) }));

/* ============================================================================
   FX.apply(node, el, defs) — called by the canvas for nodes whose style.effects
   is non-empty. Builds ONE <filter> chaining a primitive graph per effect, in
   order. Unknown effect types are skipped silently.
============================================================================ */
let fxSeq = 0;
FX.apply = function (node, targetEl, defs) {
  const effects = (node.style && node.style.effects) || [];
  if (!effects.length) return;

  const id = 'fx-' + node.id + '-' + (++fxSeq);
  const f = svg('filter', { id, x: '-50%', y: '-50%', width: '200%', height: '200%' });

  let cur = 'SourceGraphic';   /* name of the current graph result */
  let applied = 0, rSeq = 0;
  const res = () => 'fxr' + (++rSeq);
  const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;

  /* alpha channel of an arbitrary intermediate result */
  const alphaOf = (input) => {
    if (input === 'SourceGraphic') return 'SourceAlpha';
    const r = res();
    f.append(svg('feColorMatrix', {
      in: input, type: 'matrix',
      values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
      result: r
    }));
    return r;
  };

  for (const e of effects) {
    if (!e || !e.type) continue;
    switch (e.type) {

      case 'dropShadow': {
        const r = res();
        f.append(svg('feDropShadow', {
          in: cur,
          dx: num(e.dx, 0), dy: num(e.dy, 0),
          stdDeviation: Math.max(0, num(e.blur, 0)) / 2,
          'flood-color': e.color || '#000000',
          'flood-opacity': e.alpha === undefined ? 1 : e.alpha,
          result: r
        }));
        cur = r; applied++;
        break;
      }

      case 'gaussianBlur': {
        const r = res();
        f.append(svg('feGaussianBlur', {
          in: cur, stdDeviation: Math.max(0, num(e.radius, 0)) / 2, result: r
        }));
        cur = r; applied++;
        break;
      }

      case 'outerGlow': {
        /* dilate alpha 1px, blur it, flood-color it, merge under the source */
        const a = alphaOf(cur);
        const dil = res();
        f.append(svg('feMorphology', { operator: 'dilate', radius: 1, in: a, result: dil }));
        const bl = res();
        f.append(svg('feGaussianBlur', { in: dil, stdDeviation: Math.max(0.01, num(e.blur, 0)) / 2, result: bl }));
        const fl = res();
        f.append(svg('feFlood', {
          'flood-color': e.color || '#ffffbe',
          'flood-opacity': e.alpha === undefined ? 0.75 : e.alpha, result: fl
        }));
        const glow = res();
        f.append(svg('feComposite', { in: fl, in2: bl, operator: 'in', result: glow }));
        const merged = res();
        const m = svg('feMerge', { result: merged });
        m.append(svg('feMergeNode', { in: glow }));
        m.append(svg('feMergeNode', { in: cur }));
        f.append(m);
        cur = merged; applied++;
        break;
      }

      case 'innerGlow': {
        /* blur of the inverted alpha, composited 'in' the shape, drawn over the source */
        const a = alphaOf(cur);
        const fl = res();
        f.append(svg('feFlood', {
          'flood-color': e.color || '#ffffbe',
          'flood-opacity': e.alpha === undefined ? 0.75 : e.alpha, result: fl
        }));
        const inv = res();
        f.append(svg('feComposite', { in: fl, in2: a, operator: 'out', result: inv }));
        const bl = res();
        f.append(svg('feGaussianBlur', { in: inv, stdDeviation: Math.max(0.01, num(e.blur, 0)) / 2, result: bl }));
        const clip = res();
        f.append(svg('feComposite', { in: bl, in2: a, operator: 'in', result: clip }));
        const merged = res();
        const m = svg('feMerge', { result: merged });
        m.append(svg('feMergeNode', { in: cur }));
        m.append(svg('feMergeNode', { in: clip }));
        f.append(m);
        cur = merged; applied++;
        break;
      }

      case 'feather': {
        /* blur the alpha channel only, then keep the source where the soft alpha lives */
        const a = alphaOf(cur);
        const bl = res();
        f.append(svg('feGaussianBlur', { in: a, stdDeviation: Math.max(0, num(e.radius, 0)) / 2, result: bl }));
        const out = res();
        f.append(svg('feComposite', { in: cur, in2: bl, operator: 'in', result: out }));
        cur = out; applied++;
        break;
      }

      default: break; /* unknown effect type: skip silently */
    }
  }

  if (!applied) return;
  defs.append(f);
  targetEl.setAttribute('filter', 'url(#' + id + ')');
};

/* ============================================================================
   Selection helpers
============================================================================ */
function collectSel(pred) {
  const out = [];
  const seen = new Set();
  const visit = (n) => {
    if (!n || seen.has(n.id)) return;
    seen.add(n.id);
    if (n.children) {
      for (const c of n.children) if (c.visible !== false && !c.locked) visit(c);
      return;
    }
    if (pred(n)) out.push(n);
  };
  for (const n of AI.selection.get()) visit(n);
  return out;
}
const selDrawables = () => collectSel(n => AI.model.isDrawable(n) && !!n.style);
const selPaths = () => collectSel(n => n.kind === 'path');
const selTopNodes = () => AI.selection.get().filter(n => n && n.kind !== 'layer');

/* ============================================================================
   Preview sessions — snapshot / restore working copies.
   Never hold node references across commits: sessions live entirely between
   dialog-open and OK/Cancel (no commit happens in between), and every access
   re-fetches via AI.model.byId anyway.
============================================================================ */

/* raster session: snapshots only style.effects of each target */
function fxSession(ids) {
  const snaps = ids.map(id => {
    const n = AI.model.byId(id);
    return (n && n.style) ? clone(n.style.effects || []) : [];
  });
  return {
    ids,
    restore() {
      ids.forEach((id, i) => {
        const n = AI.model.byId(id);
        if (n && n.style) n.style.effects = clone(snaps[i]);
      });
    },
    apply(effect) {
      this.restore();
      for (const id of ids) {
        const n = AI.model.byId(id);
        if (!n || !n.style) continue;
        if (!n.style.effects) n.style.effects = [];
        n.style.effects.push(clone(effect));
      }
      AI.model.touch();
    }
  };
}

/* geometry session: snapshots whole nodes (restored in place so parent lists
   keep the same object references); tracks nodes created during preview
   (Transform copies) so they can be removed on restore */
function geomSession(ids) {
  const snaps = ids.map(id => clone(AI.model.byId(id)));
  const created = [];
  return {
    ids, created,
    restore() {
      if (created.length) {
        const rm = created.map(cid => AI.model.byId(cid)).filter(Boolean);
        if (rm.length) AI.model.remove(rm);
        created.length = 0;
      }
      ids.forEach((id, i) => {
        const n = AI.model.byId(id);
        if (!n || !snaps[i]) return;
        const snap = clone(snaps[i]);
        for (const k of Object.keys(n)) delete n[k];
        Object.assign(n, snap);
      });
    }
  };
}

/* ============================================================================
   Effect dialog — numInputs / color / checkbox fields + live Preview (default ON).
   session.apply(values) must be idempotent (restore internally, then apply).
============================================================================ */
let lastEffect = null;    /* {label, params, run(params)->bool} for Apply Last Effect */
const lastParams = {};    /* remembered dialog values per effect/command */

function showEffectDialog(opts) {
  let done = false;
  const values = {};
  for (const f of opts.fields) {
    values[f.key] = (opts.initial && opts.initial[f.key] !== undefined) ? opts.initial[f.key] : f.def;
  }

  const body = el('div', { class: 'effects-dlg' });
  const preview = el('input', { type: 'checkbox', class: 'ai-check' });
  preview.checked = true;

  const applyNow = () => { if (preview.checked) opts.session.apply(values); };

  for (const f of opts.fields) {
    if (f.type === 'checkbox') {
      const c = el('input', { type: 'checkbox', class: 'ai-check' });
      c.checked = !!values[f.key];
      c.addEventListener('change', () => { values[f.key] = c.checked; applyNow(); });
      body.append(el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, f.label), c));
    } else if (f.type === 'color') {
      const c = el('input', { type: 'color', class: 'ai-input', value: values[f.key] || '#000000' });
      c.addEventListener('input', () => { values[f.key] = c.value; applyNow(); });
      body.append(el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, f.label), c));
    } else {
      const ni = AI.ui.numInput({
        label: f.label, value: values[f.key],
        min: f.min, max: f.max, step: f.step, unit: f.unit, width: 64,
        onChange: (v) => { values[f.key] = v; applyNow(); }
      });
      /* keep `values` in sync while typing so Enter (= OK) uses the typed value */
      ni.input.addEventListener('input', () => {
        const raw = AI.util.parseNum(ni.input.value, values[f.key]);
        values[f.key] = clamp(raw, f.min === undefined ? -Infinity : f.min, f.max === undefined ? Infinity : f.max);
        applyNow();
      });
      body.append(el('div', { class: 'ai-row' }, ni));
    }
  }

  preview.addEventListener('change', () => {
    if (preview.checked) opts.session.apply(values);
    else { opts.session.restore(); AI.model.touch(); }
  });
  body.append(
    el('div', { class: 'effects-sep' }),
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Preview'), preview)
  );

  AI.ui.dialog({
    title: opts.title, body, width: opts.width || 300,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          done = true;
          opts.session.apply(values);   /* idempotent: restores then applies final values */
          AI.commit(opts.label);
          if (opts.onOK) opts.onOK(clone(values));
        }
      }
    ],
    onClose: () => { if (!done) { opts.session.restore(); AI.model.touch(); } }
  });

  applyNow(); /* initial live preview */
}

/* ============================================================================
   Raster effect commands
============================================================================ */
function makeEffect(type, values) {
  const def = RASTER.find(d => d.type === type);
  const e = { type };
  for (const p of (def ? def.params : [])) {
    e[p.key] = (values && values[p.key] !== undefined) ? values[p.key] : p.def;
  }
  return e;
}

function pushRaster(type, values) {
  const targets = selDrawables();
  if (!targets.length) return false;
  const e = makeEffect(type, values);
  for (const n of targets) {
    if (!n.style.effects) n.style.effects = [];
    n.style.effects.push(clone(e));
  }
  AI.model.touch();
  return true;
}

function runRaster(def) {
  const targets = selDrawables();
  if (!targets.length) return;
  const session = fxSession(targets.map(n => n.id));
  showEffectDialog({
    title: def.label, label: def.label,
    fields: def.params,
    initial: lastParams[def.type],
    session: {
      apply: (values) => session.apply(makeEffect(def.type, values)),
      restore: () => session.restore()
    },
    onOK: (values) => {
      lastParams[def.type] = clone(values);
      lastEffect = {
        label: def.label, params: clone(values),
        run: (p) => pushRaster(def.type, p)
      };
    }
  });
}

/* ============================================================================
   Geometry effects (destructive — applied to path anchors, NOT style.effects)
============================================================================ */

/* ---------- Round Corners ---------- */
function roundCorners(node, radius) {
  if (!node.subpaths) return;
  for (const sp of node.subpaths) {
    const pts = sp.points;
    const n = pts.length;
    if (n < 3) continue;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const interior = sp.closed || (i > 0 && i < n - 1);
      if (!interior || G.hasIn(p) || G.hasOut(p)) { out.push(clone(p)); continue; }
      const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
      /* only round true corners between two straight segments */
      if (G.hasOut(prev) || G.hasIn(next)) { out.push(clone(p)); continue; }
      const dPrev = Math.hypot(p.x - prev.x, p.y - prev.y);
      const dNext = Math.hypot(p.x - next.x, p.y - next.y);
      if (dPrev < 1e-6 || dNext < 1e-6) { out.push(clone(p)); continue; }
      const r = Math.min(radius, dPrev / 2, dNext / 2);
      if (r <= 0.01) { out.push(clone(p)); continue; }
      const ta = r / dPrev, tb = r / dNext;
      const A = { x: p.x + (prev.x - p.x) * ta, y: p.y + (prev.y - p.y) * ta };
      const B = { x: p.x + (next.x - p.x) * tb, y: p.y + (next.y - p.y) * tb };
      /* two anchors with circular-arc handles toward the removed corner */
      out.push({ x: A.x, y: A.y, inX: A.x, inY: A.y, outX: A.x + (p.x - A.x) * KAPPA, outY: A.y + (p.y - A.y) * KAPPA });
      out.push({ x: B.x, y: B.y, inX: B.x + (p.x - B.x) * KAPPA, inY: B.y + (p.y - B.y) * KAPPA, outX: B.x, outY: B.y });
    }
    sp.points = out;
  }
  node.shape = null;
}

/* ---------- resample / jitter / refit helpers ---------- */
function resamplePolyline(poly, step, closed) {
  if (!poly || poly.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + G.dist(poly[i - 1], poly[i]));
  const L = cum[cum.length - 1];
  if (L < 1e-6) return null;
  const count = Math.max(closed ? 3 : 2, Math.round(L / step));
  const total = closed ? count : count + 1;
  const out = [];
  let seg = 1;
  for (let i = 0; i < total; i++) {
    const target = (!closed && i === total - 1) ? L : (L * i) / count;
    while (seg < cum.length - 1 && cum[seg] < target) seg++;
    const span = cum[seg] - cum[seg - 1];
    const t = span < 1e-9 ? 0 : (target - cum[seg - 1]) / span;
    out.push(G.lerp(poly[seg - 1], poly[seg], t));
  }
  return out;
}

function jitterPoints(pts, size, closed, seedBase) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    let dx, dy;
    if (!closed && i === 0) { dx = pts[1].x - pts[0].x; dy = pts[1].y - pts[0].y; }
    else if (!closed && i === n - 1) { dx = pts[n - 1].x - pts[n - 2].x; dy = pts[n - 1].y - pts[n - 2].y; }
    else {
      const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
      dx = next.x - prev.x; dy = next.y - prev.y;
    }
    const l = Math.hypot(dx, dy) || 1;
    const r = prand(seedBase + i) * size;
    out.push({ x: pts[i].x + (-dy / l) * r, y: pts[i].y + (dx / l) * r });
  }
  return out;
}

function fitClosed(pts, maxErr) {
  if (!pts || pts.length < 3) return null;
  const ring = pts.concat([{ x: pts[0].x, y: pts[0].y }]);
  const sp = G.fitCurve(ring, maxErr);
  if (!sp || sp.points.length < 2) return null;
  sp.closed = true;
  const P = sp.points, first = P[0], last = P[P.length - 1];
  if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
    first.inX = last.inX; first.inY = last.inY;
    P.pop();
  }
  return sp;
}

/* ---------- Roughen ---------- */
function roughen(node, v) {
  if (!node.subpaths) return;
  const step = clamp(100 / Math.max(0.1, v.detail || 1), 0.5, 1000);
  const size = v.size || 0;
  let seed = 0;
  node.subpaths = node.subpaths.map(sp => {
    const poly = G.flattenSubpath(sp, 0.25);
    const rs = resamplePolyline(poly, step, sp.closed);
    if (!rs || rs.length < 2) return sp;
    const jt = jitterPoints(rs, size, sp.closed, seed);
    seed += rs.length + 17;
    const err = Math.max(0.6, Math.abs(size) * 0.1);
    const fit = sp.closed ? fitClosed(jt, err) : G.fitCurve(jt, err);
    return fit || sp;
  });
  node.shape = null;
}

/* ---------- Zig Zag ---------- */
function zigzag(node, v) {
  if (!node.subpaths) return;
  const size = v.size || 0;
  const ridges = Math.max(1, Math.round(v.ridges || 1));
  node.subpaths = node.subpaths.map(sp => {
    if (sp.points.length < 2) return sp;
    const out = [];
    let sign = 1;
    for (const s of G.subpathSegments(sp)) {
      out.push({ x: s.a.x, y: s.a.y });
      const line = G.segIsLine(s.a, s.b);
      const c = line ? null : G.segCubic(s.a, s.b);
      for (let k = 1; k <= ridges; k++) {
        const t = k / (ridges + 1);
        const p = line ? G.lerp(s.a, s.b, t) : G.evalCubic(c, t);
        const tan = line ? { x: s.b.x - s.a.x, y: s.b.y - s.a.y } : G.cubicTangent(c, t);
        const l = Math.hypot(tan.x, tan.y) || 1;
        out.push({ x: p.x - (tan.y / l) * sign * size, y: p.y + (tan.x / l) * sign * size });
        sign = -sign;
      }
    }
    if (!sp.closed) {
      const lastP = sp.points[sp.points.length - 1];
      out.push({ x: lastP.x, y: lastP.y });
    }
    if (v.smooth) {
      const fit = sp.closed ? fitClosed(out, 0.75) : G.fitCurve(out, 0.75);
      if (fit) return fit;
    }
    return G.polylineToSubpath(out, sp.closed);
  });
  node.shape = null;
}

/* ---------- Pucker & Bloat ---------- */
function puckerBloat(node, percent) {
  if (!node.subpaths || !node.subpaths.length) return;
  const p = clamp((percent || 0) / 100, -2, 2);
  if (!p) return;
  const b = G.subpathsBounds(node.subpaths);
  if (!b) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  for (const sp of node.subpaths) {
    for (const pt of sp.points) {
      /* anchors lerp toward the center by p; handles lerp away by p */
      const ax = pt.x + (cx - pt.x) * p, ay = pt.y + (cy - pt.y) * p;
      const ix = pt.inX - (cx - pt.inX) * p, iy = pt.inY - (cy - pt.inY) * p;
      const ox = pt.outX - (cx - pt.outX) * p, oy = pt.outY - (cy - pt.outY) * p;
      pt.x = ax; pt.y = ay; pt.inX = ix; pt.inY = iy; pt.outX = ox; pt.outY = oy;
    }
  }
  node.shape = null;
}

/* ---------- Twist ---------- */
function densifySubpath(sp, maxLen) {
  let guard = 0, i = 0;
  while (guard < 2000) {
    guard++;
    const pts = sp.points;
    if (i >= pts.length || (i === pts.length - 1 && !sp.closed)) break;
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = G.segIsLine(a, b) ? G.dist(a, b) : G.cubicLength(G.segCubic(a, b), 8);
    if (len > maxLen) { G.insertAnchor(sp, i, 0.5); continue; } /* re-check same segment */
    i++;
  }
}
function twist(node, angle) {
  if (!node.subpaths || !node.subpaths.length || !angle) return;
  const b = G.subpathsBounds(node.subpaths);
  if (!b) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const maxDist = Math.hypot(b.w / 2, b.h / 2) || 1;
  /* subdivide long segments so the twirl bends them, not just the anchors */
  for (const sp of node.subpaths) densifySubpath(sp, maxDist / 6);
  const rot = (x, y) => {
    const dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    const a = angle * Math.max(0, 1 - d / maxDist) * Math.PI / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  };
  for (const sp of node.subpaths) {
    for (const pt of sp.points) {
      const a = rot(pt.x, pt.y), i = rot(pt.inX, pt.inY), o = rot(pt.outX, pt.outY);
      pt.x = a.x; pt.y = a.y; pt.inX = i.x; pt.inY = i.y; pt.outX = o.x; pt.outY = o.y;
    }
  }
  node.shape = null;
}

/* ---------- Transform (move/scale/rotate + cumulative copies) ---------- */
let pendingTransform = null;
function transformNodes(nodes, v, session) {
  let b = null;
  for (const n of nodes) b = G.boundsUnion(b, AI.model.bounds(n));
  if (!b) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let m = G.scaling(
    (v.scaleX === undefined ? 100 : v.scaleX) / 100,
    (v.scaleY === undefined ? 100 : v.scaleY) / 100, cx, cy);
  m = G.mul(G.rotation(v.angle || 0, cx, cy), m);
  m = G.mul(G.translation(v.dx || 0, v.dy || 0), m);
  pendingTransform = m.slice();
  const copies = Math.max(0, Math.round(v.copies || 0));
  if (!copies) {
    AI.model.applyMatrix(nodes, m);
  } else {
    /* n copies, each transformed cumulatively (copy k gets m^k; original untouched) */
    let prev = nodes;
    for (let k = 0; k < copies; k++) {
      const clones = AI.model.duplicate(prev);
      AI.model.applyMatrix(clones, m);
      if (session) for (const c of clones) session.created.push(c.id);
      prev = clones;
    }
  }
}

/* ============================================================================
   Geometry command table + runner
============================================================================ */
const GEOM = [
  {
    id: 'effect.stylize.roundCorners', menu: 'Effect/Stylize', order: 104,
    title: 'Round Corners…', label: 'Round Corners', targets: 'paths',
    fields: [{ key: 'radius', label: 'Radius', min: 0, max: 1000, step: 1, def: 10, unit: 'px' }],
    mutate: (nodes, v) => nodes.forEach(n => roundCorners(n, v.radius))
  },
  {
    id: 'effect.distort.roughen', menu: 'Effect/Distort & Transform', order: 300,
    title: 'Roughen…', label: 'Roughen', targets: 'paths',
    fields: [
      { key: 'size', label: 'Size', min: 0, max: 200, step: 0.5, def: 5, unit: 'px' },
      { key: 'detail', label: 'Detail', min: 1, max: 100, step: 1, def: 10, unit: '/100px' }
    ],
    mutate: (nodes, v) => nodes.forEach(n => roughen(n, v))
  },
  {
    id: 'effect.distort.zigzag', menu: 'Effect/Distort & Transform', order: 301,
    title: 'Zig Zag…', label: 'Zig Zag', targets: 'paths',
    fields: [
      { key: 'size', label: 'Size', min: 0, max: 500, step: 0.5, def: 10, unit: 'px' },
      { key: 'ridges', label: 'Ridges', min: 1, max: 50, step: 1, def: 4, unit: '/seg' },
      { key: 'smooth', label: 'Smooth', type: 'checkbox', def: false }
    ],
    mutate: (nodes, v) => nodes.forEach(n => zigzag(n, v))
  },
  {
    id: 'effect.distort.pucker', menu: 'Effect/Distort & Transform', order: 302,
    title: 'Pucker & Bloat…', label: 'Pucker & Bloat', targets: 'paths',
    fields: [{ key: 'percent', label: 'Percent', min: -200, max: 200, step: 1, def: 30, unit: '%' }],
    mutate: (nodes, v) => nodes.forEach(n => puckerBloat(n, v.percent))
  },
  {
    id: 'effect.distort.twist', menu: 'Effect/Distort & Transform', order: 303,
    title: 'Twist…', label: 'Twist', targets: 'paths',
    fields: [{ key: 'angle', label: 'Angle', min: -3600, max: 3600, step: 1, def: 45, unit: '°' }],
    mutate: (nodes, v) => nodes.forEach(n => twist(n, v.angle))
  },
  {
    id: 'effect.distort.transform', menu: 'Effect/Distort & Transform', order: 304,
    title: 'Transform…', label: 'Transform', targets: 'nodes', width: 320,
    fields: [
      { key: 'dx', label: 'Move X', min: -10000, max: 10000, step: 1, def: 0, unit: 'px' },
      { key: 'dy', label: 'Move Y', min: -10000, max: 10000, step: 1, def: 0, unit: 'px' },
      { key: 'scaleX', label: 'Scale X', min: -1000, max: 1000, step: 1, def: 100, unit: '%' },
      { key: 'scaleY', label: 'Scale Y', min: -1000, max: 1000, step: 1, def: 100, unit: '%' },
      { key: 'angle', label: 'Rotate', min: -3600, max: 3600, step: 1, def: 0, unit: '°' },
      { key: 'copies', label: 'Copies', min: 0, max: 100, step: 1, def: 0 }
    ],
    mutate: (nodes, v, session) => transformNodes(nodes, v, session),
    onOK: () => {
      if (pendingTransform) AI.state.lastTransform = { matrix: pendingTransform.slice(), label: 'Transform' };
    }
  }
];

function runGeom(cfg) {
  const nodes = cfg.targets === 'nodes' ? selTopNodes() : selPaths();
  if (!nodes.length) return;
  const s = geomSession(nodes.map(n => n.id));
  showEffectDialog({
    title: cfg.label, label: cfg.label, width: cfg.width,
    fields: cfg.fields,
    initial: lastParams[cfg.id],
    session: {
      apply: (values) => {
        s.restore();
        const cur = s.ids.map(id => AI.model.byId(id)).filter(Boolean);
        cfg.mutate(cur, values, s);
        AI.model.touch();
      },
      restore: () => s.restore()
    },
    onOK: (values) => {
      lastParams[cfg.id] = clone(values);
      if (cfg.onOK) cfg.onOK(values);
      lastEffect = {
        label: cfg.label, params: clone(values),
        run: (p) => {
          const cur = cfg.targets === 'nodes' ? selTopNodes() : selPaths();
          if (!cur.length) return false;
          cfg.mutate(cur, p, null);
          AI.model.touch();
          return true;
        }
      };
    }
  });
}

/* ============================================================================
   Effect menu registration (registries are data until boot — safe at load)
============================================================================ */
AI.commands.register({
  id: 'effect.applyLast',
  title: () => lastEffect ? 'Apply ' + lastEffect.label : 'Apply Last Effect',
  menu: 'Effect', order: 50, accel: 'Ctrl+Shift+E',
  enabled: () => !!lastEffect && !AI.selection.isEmpty(),
  run: () => {
    if (!lastEffect) return;
    const ok = lastEffect.run(lastEffect.params);
    if (ok !== false) AI.commit(lastEffect.label);
  }
});
AI.commands.register({
  id: 'effect.docRasterSettings',
  title: 'Document Raster Effects Settings…',
  menu: 'Effect', order: 60,
  enabled: () => false,
  run: () => {}
});

/* raster-style effects: Stylize + Blur submenus */
const RASTER_MENU = {
  dropShadow:   { id: 'effect.stylize.dropShadow', menu: 'Effect/Stylize', order: 100 },
  feather:      { id: 'effect.stylize.feather', menu: 'Effect/Stylize', order: 101 },
  innerGlow:    { id: 'effect.stylize.innerGlow', menu: 'Effect/Stylize', order: 102 },
  outerGlow:    { id: 'effect.stylize.outerGlow', menu: 'Effect/Stylize', order: 103 },
  gaussianBlur: { id: 'effect.blur.gaussianBlur', menu: 'Effect/Blur', order: 200 }
};
for (const def of RASTER) {
  const m = RASTER_MENU[def.type];
  if (!m) continue;
  AI.commands.register({
    id: m.id, title: def.label + '…', menu: m.menu, order: m.order,
    enabled: () => selDrawables().length > 0,
    run: () => runRaster(def)
  });
}

/* geometry effects: Stylize (Round Corners) + Distort & Transform submenus */
for (const cfg of GEOM) {
  AI.commands.register({
    id: cfg.id, title: cfg.title, menu: cfg.menu, order: cfg.order,
    enabled: () => (cfg.targets === 'nodes' ? selTopNodes() : selPaths()).length > 0,
    run: () => runGeom(cfg)
  });
}

/* ============================================================================
   Module styles (injected at app:ready; class names prefixed 'effects-')
============================================================================ */
AI.on('app:ready', () => {
  const css =
    '.effects-dlg .ai-row{display:flex;align-items:center;gap:6px;margin:5px 0;}' +
    '.effects-dlg .ai-label{min-width:86px;}' +
    '.effects-dlg .num-label{min-width:86px;display:inline-block;cursor:ew-resize;user-select:none;}' +
    '.effects-dlg input[type=color].ai-input{width:46px;height:22px;padding:1px;}' +
    '.effects-sep{border-top:1px solid rgba(128,128,128,0.25);margin:8px 0 4px;}';
  document.head.append(el('style', {}, css));
});

})();
