/* Adoby Illistrator — wave2/warp.js
   WARP / ENVELOPE DISTORT.
   · 15 smooth warp preset functions (AI.warp.point) — sin/parabola/arc based, deterministic.
   · LIVE Effect > Warp: {type:'warp', preset, bend, h, v, vertical} entries in style.effects,
     realised by ONE cached geometry hook (flatten tol .2 → map → refit tol 1).
   · Object > Envelope Distort: Make with Warp… (destructive bake), Make with Mesh…
     (interactive lattice session via interceptor + controlbar Done/Cancel),
     Make with Top Object (approximate vertical-profile envelope).
   The free-distort modes of the Free Transform tool live in js/tools/transform.js. */
(function () {
'use strict';
if (!window.AI) return;

const G = AI.geom;
const el = AI.util.el;
const svgEl = AI.util.svgEl;
const clamp = AI.util.clamp;
const clone = (o) => (o === undefined ? undefined : structuredClone(o));
const PI = Math.PI;

/* ============================================================================
   1) Warp presets — each maps a doc-space point inside bounds b {x,y,w,h,cx,cy}
   with bend k in [-1,1]. u,v are the point's normalized coords in b. Positive
   bend bows "up" (screen-up = -y) at the horizontal middle; vertical variants
   come from an axis-swap wrapper (opts.vertical). All formulas smooth, no RNG.
============================================================================ */
function mkB(b) { return { x: b.x, y: b.y, w: b.w, h: b.h, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }; }
function swapB(b) { return { x: b.y, y: b.x, w: b.h, h: b.w, cx: b.cy, cy: b.cx }; }
function uv(pt, b) {
  return {
    u: b.w > 1e-9 ? (pt.x - b.x) / b.w : 0.5,
    v: b.h > 1e-9 ? (pt.y - b.y) / b.h : 0.5
  };
}
const S = (t) => Math.sin(PI * t);                                  /* 0→0, .5→1, 1→0 */
const PAR = (t) => 4 * t * (1 - t);                                 /* parabola, same profile */
const SS = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }; /* smoothstep */

const PRESET_FNS = {
  /* whole box bends along a circular arc (annular sector mapping) */
  arc(pt, b, k) {
    const A = k * PI;
    if (Math.abs(A) < 1e-4) return { x: pt.x, y: pt.y };
    const c = uv(pt, b);
    const R = b.w / A;                       /* radius of the neutral (middle) line */
    const th = (c.u - 0.5) * A;
    const dist = R - (c.v - 0.5) * b.h;
    return { x: b.cx + Math.sin(th) * dist, y: (b.cy + R) - Math.cos(th) * dist };
  },
  /* only the bottom edge arcs (down for +bend); top edge pinned */
  arcLower(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y + k * (b.h / 2) * S(c.u) * c.v };
  },
  /* only the top edge arcs (up for +bend); bottom edge pinned */
  arcUpper(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y - k * (b.h / 2) * S(c.u) * (1 - c.v) };
  },
  /* whole box rides an arch, thickness preserved */
  arch(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y - k * (b.h / 2) * S(c.u) };
  },
  /* both edges bow outward (pinch inward for -bend) */
  bulge(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y + k * (b.h / 2) * S(c.u) * (2 * c.v - 1) };
  },
  /* shell: flatter, rounder bowl profile (parabola squared) on the bottom edge */
  shellLower(pt, b, k) {
    const c = uv(pt, b);
    const p = PAR(c.u);
    return { x: pt.x, y: pt.y + k * (b.h * 0.6) * p * p * c.v };
  },
  shellUpper(pt, b, k) {
    const c = uv(pt, b);
    const p = PAR(c.u);
    return { x: pt.x, y: pt.y - k * (b.h * 0.6) * p * p * (1 - c.v) };
  },
  /* full sine period, uniform over the height */
  flag(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y - k * (b.h / 2) * Math.sin(2 * PI * c.u) };
  },
  /* like flag but with pinned ends (sine enveloped by a half sine) */
  wave(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y - k * (b.h / 2) * Math.sin(2 * PI * c.u) * S(c.u) };
  },
  /* fat body, pinched crossing tail (envelope changes sign near u≈0.8) */
  fish(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y + k * (b.h / 2) * (2 * c.v - 1) * S(c.u) * (1 - 1.25 * c.u) };
  },
  /* smooth ramp: right side rises for +bend */
  rise(pt, b, k) {
    const c = uv(pt, b);
    return { x: pt.x, y: pt.y - k * b.h * 0.6 * SS(c.u) };
  },
  /* radial barrel magnification, monotonic for |k|<=1 (gain k/2), edges pinned */
  fishEye(pt, b, k) {
    if (b.w < 1e-9 || b.h < 1e-9) return { x: pt.x, y: pt.y };
    const nx = (pt.x - b.cx) / (b.w / 2), ny = (pt.y - b.cy) / (b.h / 2);
    const r2 = nx * nx + ny * ny;
    if (r2 >= 1) return { x: pt.x, y: pt.y };
    const g = 1 + (k * 0.5) * (1 - r2);
    return { x: b.cx + nx * g * (b.w / 2), y: b.cy + ny * g * (b.h / 2) };
  },
  /* barrel in both axes (sides + top/bottom bow outward) */
  inflate(pt, b, k) {
    const c = uv(pt, b);
    return {
      x: pt.x + k * 0.5 * (b.w / 2) * S(c.v) * (2 * c.u - 1),
      y: pt.y + k * 0.5 * (b.h / 2) * S(c.u) * (2 * c.v - 1)
    };
  },
  /* hourglass: sides pinch inward at mid-height, ends flare taller */
  squeeze(pt, b, k) {
    const c = uv(pt, b);
    const co = Math.cos(PI * c.u);
    return {
      x: pt.x - k * 0.5 * (b.w / 2) * S(c.v) * (2 * c.u - 1),
      y: pt.y + k * 0.3 * (b.h / 2) * co * co * (2 * c.v - 1)
    };
  },
  /* smooth swirl around the center, zero at the bounds edge */
  twistWarp(pt, b, k) {
    if (b.w < 1e-9 || b.h < 1e-9 || !k) return { x: pt.x, y: pt.y };
    const nx = (pt.x - b.cx) / (b.w / 2), ny = (pt.y - b.cy) / (b.h / 2);
    const r = Math.sqrt(nx * nx + ny * ny);
    const a = k * PI * SS(1 - r);
    const cos = Math.cos(a), sin = Math.sin(a);
    const dx = pt.x - b.cx, dy = pt.y - b.cy;
    return { x: b.cx + dx * cos - dy * sin, y: b.cy + dx * sin + dy * cos };
  }
};

const PRESETS = [
  { id: 'arc', label: 'Arc' },
  { id: 'arcLower', label: 'Arc Lower' },
  { id: 'arcUpper', label: 'Arc Upper' },
  { id: 'arch', label: 'Arch' },
  { id: 'bulge', label: 'Bulge' },
  { id: 'shellLower', label: 'Shell Lower' },
  { id: 'shellUpper', label: 'Shell Upper' },
  { id: 'flag', label: 'Flag' },
  { id: 'wave', label: 'Wave' },
  { id: 'fish', label: 'Fish' },
  { id: 'rise', label: 'Rise' },
  { id: 'fishEye', label: 'Fish Eye' },
  { id: 'inflate', label: 'Inflate' },
  { id: 'squeeze', label: 'Squeeze' },
  { id: 'twistWarp', label: 'Twist' }
];

/* preset + independent H/V distortion (perspective-style trapezoids) */
function warpPoint(pt, b, opts) {
  let p = { x: pt.x, y: pt.y };
  const fn = PRESET_FNS[opts.preset];
  const k = clamp((opts.bend || 0) / 100, -1, 1);
  if (fn && k) {
    if (opts.vertical) {
      const r = fn({ x: p.y, y: p.x }, swapB(b), k);
      p = { x: r.y, y: r.x };
    } else {
      p = fn(p, b, k);
    }
  }
  const hd = clamp((opts.h || 0) / 100, -1, 1);
  const vd = clamp((opts.v || 0) / 100, -1, 1);
  if (hd) {
    const u = b.w > 1e-9 ? (p.x - b.x) / b.w : 0.5;
    p.y = b.cy + (p.y - b.cy) * (1 + hd * (2 * u - 1));
  }
  if (vd) {
    const v = b.h > 1e-9 ? (p.y - b.y) / b.h : 0.5;
    p.x = b.cx + (p.x - b.cx) * (1 + vd * (2 * v - 1));
  }
  return p;
}

/* ============================================================================
   2) Shared geometry helpers
============================================================================ */
/* subdivide anchors while a segment CHORD is longer than maxLen (destructive bakes) */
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
/* insert intermediate samples on long straight runs of a flattened polyline */
function densifyPolyline(pts, step) {
  if (!pts || pts.length < 2) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = G.dist(a, b);
    if (d > step) {
      const n = Math.ceil(d / step);
      for (let j = 1; j < n; j++) out.push(G.lerp(a, b, j / n));
    }
    out.push({ x: b.x, y: b.y });
  }
  return out;
}
/* refit a closed flattened ring (first == last) back into a closed subpath */
function fitRing(pts, maxErr) {
  if (!pts || pts.length <= 3) return G.polylineToSubpath((pts || []).slice(0, -1), true);
  const sp = G.fitCurve(pts, maxErr);
  if (!sp || sp.points.length < 2) return G.polylineToSubpath(pts.slice(0, -1), true);
  sp.closed = true;
  const P = sp.points, first = P[0], last = P[P.length - 1];
  if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
    first.inX = last.inX; first.inY = last.inY;
    P.pop();
  }
  return sp;
}
function unionPathBounds(paths) {
  let b = null;
  for (const n of paths) b = G.boundsUnion(b, G.subpathsBounds(n.subpaths));
  return b;
}
/* subdivide (chord > bounds/8) then map every anchor + handle of the given paths */
function bakePointMap(paths, mapFn, subdivBounds) {
  const maxLen = Math.max(subdivBounds.w, subdivBounds.h) / 8;
  for (const n of paths) {
    if (!n.subpaths) continue;
    for (const sp of n.subpaths) densifyChord(sp, maxLen);
    for (const sp of n.subpaths) {
      for (const p of sp.points) {
        const a = mapFn({ x: p.x, y: p.y });
        const hi = mapFn({ x: p.inX, y: p.inY });
        const ho = mapFn({ x: p.outX, y: p.outY });
        p.x = a.x; p.y = a.y; p.inX = hi.x; p.inY = hi.y; p.outX = ho.x; p.outY = ho.y;
      }
    }
    n.shape = null;
  }
}

/* selection helpers */
function collectSelPaths() {
  const out = [];
  const seen = new Set();
  const visit = (n) => {
    if (!n || seen.has(n.id)) return;
    seen.add(n.id);
    if (n.children) {
      for (const c of n.children) if (c.visible !== false && !c.locked) visit(c);
      return;
    }
    if (n.kind === 'path' && n.subpaths) out.push(n);
  };
  for (const n of AI.selection.get()) visit(n);
  return out;
}
function selHasNonPathDrawables() {
  let found = false;
  const visit = (n) => {
    if (!n || found) return;
    if (n.children) { n.children.forEach(visit); return; }
    if (AI.model.isDrawable(n) && n.kind !== 'path') found = true;
  };
  AI.selection.get().forEach(visit);
  return found;
}

/* ============================================================================
   3) LIVE Effect > Warp — one geometry hook with a per-node cache.
   Cache key = JSON of the warp params + a cheap numeric hash of the input
   subpaths; stored in a Map by node.id, wiped whenever it exceeds 500 entries.
============================================================================ */
const warpCache = new Map();

function spsHash(sps) {
  let a = 1, b = 0;
  for (const sp of sps) {
    a = (a + (sp.closed ? 17.13 : 5.07) + sp.points.length * 0.618) % 4096;
    b = (b + a) % 4096;
    for (const p of sp.points) {
      a = (a + p.x * 0.6180339887 + p.y * 0.7548776662) % 4096;
      a = (a + p.inX * 0.2887 + p.inY * 0.4142 + p.outX * 0.3247 + p.outY * 0.5698) % 4096;
      b = (b + a) % 4096;
    }
  }
  return a.toFixed(5) + ':' + b.toFixed(5);
}

/* flatten adaptively (tol .2), sample long straight runs, map every point
   through each warp entry (bounds re-derived between entries), refit (tol 1) */
function warpSubpathsLive(sps, entries) {
  const flats = [];
  let b = null;
  for (const sp of sps || []) {
    const pts = G.flattenSubpath(sp, 0.2);
    flats.push({ closed: !!sp.closed, pts });
    b = G.boundsUnion(b, G.pointsBounds(pts));
  }
  if (!b) return null;
  const step = Math.max(Math.hypot(b.w, b.h) / 72, 0.25);
  for (const f of flats) f.pts = densifyPolyline(f.pts, step);
  for (const entry of entries) {
    const bb = mkB(b);
    for (const f of flats) {
      for (let i = 0; i < f.pts.length; i++) f.pts[i] = warpPoint(f.pts[i], bb, entry);
    }
    b = null;
    for (const f of flats) b = G.boundsUnion(b, G.pointsBounds(f.pts));
    if (!b) return null;
  }
  const out = [];
  for (const f of flats) {
    if (f.pts.length < 2) { out.push(G.polylineToSubpath(f.pts, f.closed)); continue; }
    if (f.closed) out.push(fitRing(f.pts, 1));
    else out.push(G.fitCurve(f.pts, 1) || G.polylineToSubpath(f.pts, false));
  }
  return out;
}

if (AI.canvas && AI.canvas.geometryHooks) {
  AI.canvas.geometryHooks.push(function (node, sps) {
    const fx = node.style && node.style.effects;         /* cheap first-line bail */
    if (!fx || !fx.length) return null;
    let entries = null;
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      if (e && e.type === 'warp' && !e.disabled && ((e.bend || 0) || (e.h || 0) || (e.v || 0))) {
        (entries || (entries = [])).push(e);
      }
    }
    if (!entries || !sps || !sps.length) return null;
    const key = JSON.stringify(entries.map(e =>
      [e.preset, e.bend || 0, e.h || 0, e.v || 0, e.vertical ? 1 : 0])) + '|' + spsHash(sps);
    const hit = warpCache.get(node.id);
    if (hit && hit.key === key) return hit.sps;
    let out = null;
    try { out = warpSubpathsLive(sps, entries); } catch (err) { console.error('[warp] live warp failed', err); }
    if (!out) return null;
    if (warpCache.size > 500) warpCache.clear();
    warpCache.set(node.id, { key, sps: out });
    return out;
  });
}

/* ============================================================================
   4) Shared Warp dialog (Effect commands + Envelope Make with Warp)
   Preview works by push/pop through the given session (idempotent apply).
============================================================================ */
let lastWarpVals = null;   /* remembered dialog values across invocations */

function sliderRow(label, min, max, value, onChange) {
  const range = el('input', { type: 'range', class: 'warp-range', min, max, step: 1, value });
  const num = el('input', { type: 'number', class: 'ai-input num warp-num', min, max, step: 1, value });
  range.addEventListener('input', () => {
    num.value = range.value;
    onChange(AI.util.parseNum(range.value, 0));
  });
  num.addEventListener('input', () => {
    const v = clamp(AI.util.parseNum(num.value, 0), min, max);
    range.value = v;
    onChange(v);
  });
  const row = el('div', { class: 'ai-row warp-row' },
    el('span', { class: 'ai-label' }, label), range, num);
  return { row };
}

function makeWarpEntry(v) {
  const def = PRESETS.find(p => p.id === v.preset);
  return {
    type: 'warp', name: 'Warp: ' + (def ? def.label : v.preset),
    preset: v.preset, bend: v.bend || 0, h: v.h || 0, v: v.v || 0, vertical: !!v.vertical
  };
}

/* push/pop session over style.effects of the target ids */
function fxWarpSession(ids) {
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
    apply(values) {
      this.restore();
      const entry = makeWarpEntry(values);
      for (const id of ids) {
        const n = AI.model.byId(id);
        if (!n || !n.style) continue;
        if (!n.style.effects) n.style.effects = [];
        n.style.effects.push(clone(entry));
      }
      AI.model.touch();
    }
  };
}

/* geometry snapshot session (Envelope Make with Warp preview) */
function nodeGeomSession(ids) {
  const snaps = ids.map(id => {
    const n = AI.model.byId(id);
    return n ? { subpaths: clone(n.subpaths), shape: n.shape ? clone(n.shape) : null } : null;
  });
  return {
    ids,
    restore() {
      ids.forEach((id, i) => {
        const n = AI.model.byId(id), s = snaps[i];
        if (!n || !s) return;
        n.subpaths = clone(s.subpaths);
        n.shape = s.shape ? clone(s.shape) : null;
      });
    }
  };
}

function warpDialog(opts) {
  const values = Object.assign(
    { preset: 'arc', bend: 50, h: 0, v: 0, vertical: false }, opts.initial || {});
  let done = false;
  const preview = el('input', { type: 'checkbox', class: 'ai-check' });
  preview.checked = true;
  const applyNow = () => { if (preview.checked) opts.session.apply(values); };

  const presetSel = el('select', { class: 'ai-input' });
  for (const p of PRESETS) presetSel.append(el('option', { value: p.id }, p.label));
  presetSel.value = values.preset;
  presetSel.addEventListener('change', () => { values.preset = presetSel.value; applyNow(); });

  const vert = el('input', { type: 'checkbox', class: 'ai-check' });
  vert.checked = !!values.vertical;
  vert.addEventListener('change', () => { values.vertical = vert.checked; applyNow(); });

  const bendR = sliderRow('Bend', -100, 100, values.bend, v => { values.bend = v; applyNow(); });
  const hR = sliderRow('Horizontal', -100, 100, values.h, v => { values.h = v; applyNow(); });
  const vR = sliderRow('Vertical', -100, 100, values.v, v => { values.v = v; applyNow(); });

  preview.addEventListener('change', () => {
    if (preview.checked) applyNow();
    else { opts.session.restore(); AI.model.touch(); }
  });

  const body = el('div', { class: 'warp-dlg' },
    el('div', { class: 'ai-row warp-row' },
      el('span', { class: 'ai-label' }, 'Style'), presetSel,
      el('span', { class: 'ai-label warp-vlabel' }, 'Vertical'), vert),
    bendR.row, hR.row, vR.row,
    el('div', { class: 'warp-sep' }),
    el('div', { class: 'ai-row warp-row' }, el('span', { class: 'ai-label' }, 'Preview'), preview)
  );

  AI.ui.dialog({
    title: opts.title, body, width: 340,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          done = true;
          opts.session.apply(values);   /* idempotent: restores, then applies final values */
          AI.commit(opts.label);
          lastWarpVals = clone(values);
          if (opts.onOK) opts.onOK(clone(values));
        }
      }
    ],
    onClose: () => { if (!done) { opts.session.restore(); AI.model.touch(); } }
  });
  applyNow();
}

/* ---- Effect > Warp — 15 commands sharing the dialog ---- */
PRESETS.forEach((p, i) => {
  AI.commands.register({
    id: 'effect.warp.' + p.id,
    title: p.label + '…',
    menu: 'Effect/Warp',
    order: 400 + i,
    enabled: () => collectSelPaths().length > 0,
    run: () => {
      const paths = collectSelPaths();
      if (!paths.length) { AI.ui.hint('Select one or more paths to warp.'); return; }
      if (selHasNonPathDrawables()) {
        AI.ui.hint('Warp applies to paths only — text and images in the selection are unchanged (outline/expand them first).');
      }
      warpDialog({
        title: 'Warp Options',
        label: 'Warp: ' + p.label,
        initial: Object.assign({}, lastWarpVals || {}, { preset: p.id }),
        session: fxWarpSession(paths.map(n => n.id))
      });
    }
  });
});

/* ============================================================================
   5) Object > Envelope Distort > Make with Warp… (destructive bake + preview)
============================================================================ */
AI.commands.register({
  id: 'object.envelope.makeWarp',
  title: 'Make with Warp…',
  menu: 'Object/Envelope Distort',
  order: 340,
  accel: 'Ctrl+Alt+Shift+W',
  enabled: () => collectSelPaths().length > 0,
  run: () => {
    const paths = collectSelPaths();
    if (!paths.length) { AI.ui.toast('Select one or more paths to envelope-warp.'); return; }
    if (selHasNonPathDrawables()) {
      AI.ui.hint('Envelope Warp bakes paths only — text and images are unchanged.');
    }
    const geo = nodeGeomSession(paths.map(n => n.id));
    warpDialog({
      title: 'Envelope — Make with Warp',
      label: 'Envelope Warp',
      initial: Object.assign({ preset: 'arc' }, lastWarpVals || {}),
      session: {
        apply(values) {
          geo.restore();
          const cur = geo.ids.map(id => AI.model.byId(id)).filter(n => n && n.subpaths);
          if (!cur.length) return;
          const b = unionPathBounds(cur);
          if (!b) return;
          const bb = mkB(b);
          bakePointMap(cur, (pt) => warpPoint(pt, bb, values), b);
          AI.model.touch();
        },
        restore() { geo.restore(); }
      }
    });
  }
});

/* ============================================================================
   6) Object > Envelope Distort > Make with Mesh… — interactive lattice session.
   The lattice lives in overlayScreen (survives per-frame overlayDoc rebuilds)
   inside a group carrying the current view transform. All pointer input is
   consumed by an interceptor while the session is active.
============================================================================ */
let mesh = null;        /* {ids, snaps, src, b, rows, cols, grid, drag, gEl, moved} */
let meshBar = null;

function startMesh(rows, cols) {
  const paths = collectSelPaths();
  if (!paths.length) { AI.ui.toast('Select paths first.'); return; }
  const b = unionPathBounds(paths);
  if (!b || b.w < 1e-6 || b.h < 1e-6) { AI.ui.toast('The selection needs width and height to mesh.'); return; }
  const snaps = new Map(), src = new Map();
  const maxLen = Math.max(b.w, b.h) / 8;
  for (const n of paths) {
    snaps.set(n.id, { subpaths: clone(n.subpaths), shape: n.shape ? clone(n.shape) : null });
    for (const sp of n.subpaths) densifyChord(sp, maxLen);
    n.shape = null;
    src.set(n.id, clone(n.subpaths));
  }
  const grid = [];
  for (let r = 0; r <= rows; r++) {
    const row = [];
    for (let c = 0; c <= cols; c++) {
      row.push({ x: b.x + (b.w * c) / cols, y: b.y + (b.h * r) / rows });
    }
    grid.push(row);
  }
  mesh = { ids: paths.map(n => n.id), snaps, src, b, rows, cols, grid, drag: null, gEl: null, moved: false };
  buildMeshOverlay();
  buildMeshBar();
  AI.model.touch();
  AI.ui.hint('Envelope Mesh: drag lattice points to distort · Enter / Done commits · Esc / Cancel restores.');
}

function meshMap(x, y) {
  const m = mesh, b = m.b;
  const fx = ((x - b.x) / b.w) * m.cols;
  const fy = ((y - b.y) / b.h) * m.rows;
  const ci = clamp(Math.floor(fx), 0, m.cols - 1);
  const ri = clamp(Math.floor(fy), 0, m.rows - 1);
  const fu = fx - ci, fv = fy - ri;               /* may extrapolate beyond [0,1] */
  const g = m.grid;
  const p00 = g[ri][ci], p10 = g[ri][ci + 1], p01 = g[ri + 1][ci], p11 = g[ri + 1][ci + 1];
  const ax = p00.x + (p10.x - p00.x) * fu, ay = p00.y + (p10.y - p00.y) * fu;
  const bx = p01.x + (p11.x - p01.x) * fu, by = p01.y + (p11.y - p01.y) * fu;
  return { x: ax + (bx - ax) * fv, y: ay + (by - ay) * fv };
}

function meshRemap() {
  for (const id of mesh.ids) {
    const n = AI.model.byId(id), s = mesh.src.get(id);
    if (!n || !s || !n.subpaths || n.subpaths.length !== s.length) continue;
    for (let si = 0; si < s.length; si++) {
      const sPts = s[si].points, lPts = n.subpaths[si].points;
      if (!lPts || lPts.length !== sPts.length) continue;
      for (let pi = 0; pi < sPts.length; pi++) {
        const sp = sPts[pi], lp = lPts[pi];
        const a = meshMap(sp.x, sp.y);
        const hi = meshMap(sp.inX, sp.inY);
        const ho = meshMap(sp.outX, sp.outY);
        lp.x = a.x; lp.y = a.y; lp.inX = hi.x; lp.inY = hi.y; lp.outX = ho.x; lp.outY = ho.y;
      }
    }
  }
  AI.model.touch();
}

function buildMeshOverlay() {
  const C = AI.canvas;
  if (!C || !C.overlayScreen) return;
  mesh.gEl = svgEl('g', { 'pointer-events': 'none' });
  C.overlayScreen.append(mesh.gEl);
  drawMeshOverlay();
}
function drawMeshOverlay() {
  if (!mesh || !mesh.gEl) return;
  const C = AI.canvas, z = C.zoom || 1;
  const g = mesh.gEl;
  g.setAttribute('transform', 'translate(' + C.panX + ' ' + C.panY + ') scale(' + z + ')');
  g.textContent = '';
  const stroke = '#3f8ae0';
  const dash = (4 / z) + ' ' + (3 / z);
  for (let r = 0; r <= mesh.rows; r++) {
    g.append(svgEl('polyline', {
      points: mesh.grid[r].map(p => p.x + ',' + p.y).join(' '),
      fill: 'none', stroke, 'stroke-width': 1 / z, 'stroke-dasharray': dash
    }));
  }
  for (let c = 0; c <= mesh.cols; c++) {
    g.append(svgEl('polyline', {
      points: mesh.grid.map(row => row[c].x + ',' + row[c].y).join(' '),
      fill: 'none', stroke, 'stroke-width': 1 / z, 'stroke-dasharray': dash
    }));
  }
  const s = 6 / z;
  for (let r = 0; r <= mesh.rows; r++) {
    for (let c = 0; c <= mesh.cols; c++) {
      const p = mesh.grid[r][c];
      g.append(svgEl('rect', {
        x: p.x - s / 2, y: p.y - s / 2, width: s, height: s,
        fill: '#ffffff', stroke, 'stroke-width': 1 / z
      }));
    }
  }
}

function buildMeshBar() {
  const done = el('button', { class: 'ai-btn small primary' }, 'Done');
  const cancel = el('button', { class: 'ai-btn small' }, 'Cancel');
  done.addEventListener('click', finishMesh);
  cancel.addEventListener('click', cancelMesh);
  meshBar = el('span', { class: 'warp-meshbar' },
    el('span', { class: 'warp-meshlabel' }, 'Envelope Mesh'), done, cancel);
  AI.controlbar.set([meshBar]);
}

function endMeshUI(m) {
  if (m && m.gEl && m.gEl.parentNode) m.gEl.remove();
  if (meshBar) { AI.controlbar.clear(); meshBar = null; }
  AI.ui.hint('');
  const t = AI.tools.active();
  if (AI.canvas && AI.canvas.setCursor) AI.canvas.setCursor((t && t.cursor) || 'default');
}
function restoreMeshGeometry(m) {
  for (const id of m.ids) {
    const n = AI.model.byId(id), s = m.snaps.get(id);
    if (!n || !s) continue;
    n.subpaths = clone(s.subpaths);
    n.shape = s.shape ? clone(s.shape) : null;
  }
}
function finishMesh() {
  if (!mesh) return;
  const m = mesh;
  mesh = null;
  if (!m.moved) {           /* nothing dragged: behave like cancel (drop the subdivision) */
    restoreMeshGeometry(m);
    endMeshUI(m);
    AI.model.touch();
    return;
  }
  endMeshUI(m);
  AI.commit('Envelope Mesh');
}
function cancelMesh() {
  if (!mesh) return;
  const m = mesh;
  mesh = null;
  restoreMeshGeometry(m);
  endMeshUI(m);
  AI.model.touch();
}

function pickMeshPoint(pt) {
  const tol = 8 / (AI.canvas.zoom || 1);
  let best = null, bd = tol;
  for (let r = 0; r <= mesh.rows; r++) {
    for (let c = 0; c <= mesh.cols; c++) {
      const p = mesh.grid[r][c];
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d <= bd) { bd = d; best = { r, c }; }
    }
  }
  return best;
}

if (AI.canvas && AI.canvas.interceptors) {
  AI.canvas.interceptors.push(function (phase, e, pt) {
    if (!mesh) return false;                       /* cheap bail when inactive */
    if (phase === 'down') { mesh.drag = pickMeshPoint(pt); return true; }
    if (phase === 'move') {
      if (mesh.drag) {
        const p = mesh.grid[mesh.drag.r][mesh.drag.c];
        p.x = pt.x; p.y = pt.y;
        mesh.moved = true;
        meshRemap();
        drawMeshOverlay();
      }
      return true;
    }
    if (phase === 'up') { mesh.drag = null; return true; }
    if (phase === 'hover') {
      AI.canvas.setCursor(pickMeshPoint(pt) ? 'move' : 'default');
      return true;
    }
    return true;                                   /* consume dblclick too */
  });
}

AI.on('view:changed', () => { if (mesh) drawMeshOverlay(); });
/* the doc jumped under the session (undo/redo/open): drop it without touching geometry */
AI.on('history:changed', () => {
  if (!mesh) return;
  const m = mesh;
  mesh = null;
  endMeshUI(m);
});
/* keep our controlbar if a tool switch rebuilds it mid-session */
AI.on('tool:changed', () => {
  if (!mesh) return;
  setTimeout(() => { if (mesh && meshBar) AI.controlbar.set([meshBar]); }, 0);
});
document.addEventListener('keydown', (e) => {
  if (!mesh) return;
  if (AI.isEditingTarget && AI.isEditingTarget(e.target)) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelMesh(); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); finishMesh(); }
}, true);

AI.commands.register({
  id: 'object.envelope.makeMesh',
  title: 'Make with Mesh…',
  menu: 'Object/Envelope Distort',
  order: 341,
  enabled: () => !mesh && collectSelPaths().length > 0,
  run: () => {
    if (mesh) return;
    if (!collectSelPaths().length) { AI.ui.toast('Select paths first.'); return; }
    AI.ui.prompt('Envelope Mesh', [
      { key: 'rows', label: 'Rows', type: 'number', value: 4, min: 1, max: 20, step: 1 },
      { key: 'cols', label: 'Columns', type: 'number', value: 4, min: 1, max: 20, step: 1 }
    ]).then(v => {
      if (!v) return;
      startMesh(Math.round(clamp(v.rows || 4, 1, 20)), Math.round(clamp(v.cols || 4, 1, 20)));
    });
  }
});

/* ============================================================================
   7) Object > Envelope Distort > Make with Top Object (approximation)
   The top path's outline is sampled column-by-column (top & bottom y at each u
   by intersecting verticals with the flattened outline); the selection bounds
   space is v-lerped between those profiles. Baked; the top path is removed.
============================================================================ */
function makeWithTop() {
  const selIds = AI.selection.ids();
  const ordered = [];
  AI.model.walk(n => { if (selIds.has(n.id) && n.kind !== 'layer') ordered.push(n); });
  if (ordered.length < 2) { AI.ui.toast('Select the envelope shape on top of the artwork (2+ objects).'); return; }
  const top = ordered[ordered.length - 1];
  if (top.kind !== 'path' || !top.subpaths || !top.subpaths.length) {
    AI.ui.toast('The top object must be a path to act as the envelope.');
    return;
  }
  const rest = ordered.slice(0, -1);
  const targets = [];
  const visit = (n) => {
    if (!n) return;
    if (n.children) { n.children.forEach(visit); return; }
    if (n.kind === 'path' && n.subpaths) targets.push(n);
  };
  rest.forEach(visit);
  if (!targets.length) { AI.ui.toast('Nothing under the top object can be enveloped (paths only).'); return; }

  const T = G.subpathsBounds(top.subpaths);
  const Sb = unionPathBounds(targets);
  if (!T || !Sb || T.w < 1e-6 || T.h < 1e-6 || Sb.w < 1e-6 || Sb.h < 1e-6) {
    AI.ui.toast('Envelope needs shapes with width and height.');
    return;
  }

  /* vertical profile of the top path */
  const N = 64;
  const polys = top.subpaths.map(sp => G.flattenSubpath(sp, 0.25));
  const topY = new Array(N).fill(null), botY = new Array(N).fill(null);
  for (let i = 0; i < N; i++) {
    const X = T.x + (T.w * i) / (N - 1);
    for (const pts of polys) {
      for (let j = 0; j + 1 < pts.length; j++) {
        const a = pts[j], b = pts[j + 1];
        if ((a.x <= X && b.x > X) || (b.x <= X && a.x > X)) {
          const y = a.y + ((X - a.x) / (b.x - a.x)) * (b.y - a.y);
          if (topY[i] === null || y < topY[i]) topY[i] = y;
          if (botY[i] === null || y > botY[i]) botY[i] = y;
        }
      }
    }
  }
  let firstValid = -1;
  for (let i = 0; i < N; i++) if (topY[i] !== null) { firstValid = i; break; }
  if (firstValid < 0) { AI.ui.toast('Could not sample the top object outline.'); return; }
  let lastT = topY[firstValid], lastB = botY[firstValid];
  for (let i = 0; i < N; i++) {
    if (topY[i] === null) { topY[i] = lastT; botY[i] = lastB; }
    else { lastT = topY[i]; lastB = botY[i]; }
  }

  const mapFn = (pt) => {
    const u = (pt.x - Sb.x) / Sb.w;
    const v = (pt.y - Sb.y) / Sb.h;
    const f = clamp(u, 0, 1) * (N - 1);
    const i0 = clamp(Math.floor(f), 0, N - 2);
    const ft = f - i0;
    const ty = topY[i0] + (topY[i0 + 1] - topY[i0]) * ft;
    const by = botY[i0] + (botY[i0 + 1] - botY[i0]) * ft;
    return { x: T.x + u * T.w, y: ty + (by - ty) * v };
  };
  bakePointMap(targets, mapFn, Sb);
  const keepSel = rest.map(n => n.id);
  AI.model.remove(top);
  AI.selection.set(keepSel);
  AI.model.touch();
  AI.commit('Envelope Distort');
  AI.ui.toast('Envelope applied from the top object (approximated by its vertical outline profile).', 3500);
}

AI.commands.register({
  id: 'object.envelope.makeTop',
  title: 'Make with Top Object',
  menu: 'Object/Envelope Distort',
  order: 342,
  enabled: () => AI.selection.count() >= 2,
  run: makeWithTop
});

/* ============================================================================
   8) Public surface + module styles
============================================================================ */
AI.warp = {
  presets: () => PRESETS.map(p => ({ id: p.id, label: p.label })),
  /* map one doc-space point: bounds plain {x,y,w,h}; opts {preset,bend,h,v,vertical} */
  point: (pt, bounds, opts) => warpPoint(pt, mkB(bounds), opts || {}),
  /* live-quality warp of subpaths (returns NEW subpaths, input untouched) */
  warpSubpaths: (sps, entries) => warpSubpathsLive(sps, Array.isArray(entries) ? entries : [entries]),
  meshActive: () => !!mesh
};

AI.on('app:ready', () => {
  const css =
    '.warp-dlg .warp-row{display:flex;align-items:center;gap:6px;margin:6px 0;}' +
    '.warp-dlg .ai-label{min-width:72px;}' +
    '.warp-dlg .warp-vlabel{min-width:0;margin-left:8px;}' +
    '.warp-dlg input[type=range].warp-range{flex:1 1 auto;min-width:110px;}' +
    '.warp-dlg .warp-num{width:56px;}' +
    '.warp-dlg .warp-sep{border-top:1px solid rgba(128,128,128,.25);margin:8px 0 4px;}' +
    '.warp-meshbar{display:inline-flex;align-items:center;gap:8px;}' +
    '.warp-meshlabel{opacity:.8;}';
  document.head.append(el('style', {}, css));
});

})();
