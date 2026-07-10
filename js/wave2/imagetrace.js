/* Adoby Illistrator — wave 2: Image Trace.
   Raster (image node) → vector paths. Modes: B/W luminance threshold, grayscale levels,
   median-cut color quantization. Per color class: binary mask → contour extraction
   (marching-squares style border following; holes fall out with opposite winding and
   render via fillRule 'nonzero') → RDP simplification → Schneider curve fitting.
   Registers the 'Image Trace' panel and Object/Image Trace › Make / Make and Expand /
   Release commands. Work is chunked with setTimeout(0) + AI.ui.hint progress.
   No hooks/interceptors are installed — the module costs nothing while idle. */
(function () {
'use strict';
if (!window.AI) return;

const MAX_SIDE = 1000;                 /* downscale so max(w,h) <= this before tracing */
const el = (...a) => AI.util.el(...a);
const clamp = (v, lo, hi) => AI.util.clamp(v, lo, hi);
const LUM = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/* ============================== parameters & presets ============================== */
const DEFAULTS = { mode: 'bw', colors: 6, threshold: 128, paths: 25, noise: 25, ignoreWhite: true };
const P = Object.assign({}, DEFAULTS); /* live panel params (module state, not doc state) */
const PRESETS = [
  { id: 'bwlogo',     name: 'B/W Logo',       p: { mode: 'bw', threshold: 128, paths: 25, noise: 25, ignoreWhite: true } },
  { id: 'silhouette', name: 'Silhouette',     p: { mode: 'bw', threshold: 212, paths: 40, noise: 50, ignoreWhite: true } },
  { id: 'c3',         name: '3 Colors',       p: { mode: 'color', colors: 3, paths: 25, noise: 25, ignoreWhite: true } },
  { id: 'c6',         name: '6 Colors',       p: { mode: 'color', colors: 6, paths: 25, noise: 25, ignoreWhite: true } },
  { id: 'c16',        name: '16 Colors',      p: { mode: 'color', colors: 16, paths: 18, noise: 12, ignoreWhite: true } },
  { id: 'gray',       name: 'Shades of Gray', p: { mode: 'gray', colors: 8, paths: 25, noise: 25, ignoreWhite: false } },
  { id: 'sketch',     name: 'Sketch',         p: { mode: 'bw', threshold: 118, paths: 4, noise: 2, ignoreWhite: true } },
  { id: 'hifi',       name: 'High Fidelity',  p: { mode: 'color', colors: 24, paths: 4, noise: 2, ignoreWhite: false } }
];
function applyPreset(id) {
  const pr = PRESETS.find(p => p.id === id);
  if (!pr) return;
  Object.assign(P, DEFAULTS, pr.p);
  syncPanel(id);
}

/* ============================== selection helpers ============================== */
function isTracingGroup(n) {
  return !!(n && n.kind === 'group' && n.trace && n.trace.source && n.trace.source.kind === 'image');
}
function selectedImage() {
  if (!AI.doc || AI.selection.count() !== 1) return null;
  const n = AI.selection.get()[0];
  return (n && n.kind === 'image' && n.href) ? n : null;
}
function selectedTraceGroup() {
  if (!AI.doc || AI.selection.count() !== 1) return null;
  const n = AI.selection.get()[0];
  return isTracingGroup(n) ? n : null;
}
function isNearWhite(hex) {
  const c = AI.color.parse(hex);
  return c.r >= 240 && c.g >= 240 && c.b >= 240;
}

/* ============================== engine: color classification ============================== */
/* Deterministic median-cut quantizer. samples: [[r,g,b],...] -> up to `count` [r,g,b]. */
function medianCut(samples, count) {
  let boxes = [samples.slice()];
  const rangeOf = (box) => {
    const lo = [255, 255, 255], hi = [0, 0, 0];
    for (const p of box) for (let c = 0; c < 3; c++) {
      if (p[c] < lo[c]) lo[c] = p[c];
      if (p[c] > hi[c]) hi[c] = p[c];
    }
    let ch = 0, range = -1;
    for (let c = 0; c < 3; c++) if (hi[c] - lo[c] > range) { range = hi[c] - lo[c]; ch = c; }
    return { ch, range };
  };
  while (boxes.length < count) {
    let bi = -1, best = 0, bch = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length < 2) continue;
      const r = rangeOf(boxes[i]);
      const score = r.range * Math.sqrt(boxes[i].length);
      if (score > best) { best = score; bi = i; bch = r.ch; }
    }
    if (bi < 0 || best <= 0) break;      /* every remaining box is uniform */
    const box = boxes[bi];
    box.sort((a, b) => a[bch] - b[bch]);
    const mid = box.length >> 1;
    boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.filter(b => b.length).map(box => {
    let r = 0, g = 0, b = 0;
    for (const p of box) { r += p[0]; g += p[1]; b += p[2]; }
    return [Math.round(r / box.length), Math.round(g / box.length), Math.round(b / box.length)];
  });
}
function nearestPalette(palette, r, g, b) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    const dr = p[0] - r, dg = p[1] - g, db = p[2] - b;
    const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}
/* data: RGBA Uint8ClampedArray. Returns { classIdx:Uint8Array (255 = transparent),
   classes:[{index,color:'#hex',count}] sorted big→small (bottom of stack first) }. */
function classify(data, w, h, params) {
  const n = w * h;
  const classIdx = new Uint8Array(n);
  const classes = [];
  const mode = params.mode || 'bw';
  if (mode === 'bw') {
    const th = clamp(params.threshold === undefined ? 128 : params.threshold, 0, 255);
    classes.push({ index: 0, color: '#000000', count: 0 }, { index: 1, color: '#ffffff', count: 0 });
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (data[o + 3] < 128) { classIdx[i] = 255; continue; }
      const k = LUM(data[o], data[o + 1], data[o + 2]) < th ? 0 : 1;
      classIdx[i] = k; classes[k].count++;
    }
  } else if (mode === 'gray') {
    const levels = clamp(Math.round(params.colors || 8), 2, 32);
    for (let k = 0; k < levels; k++) {
      const v = Math.round(255 * k / (levels - 1));
      classes.push({ index: k, color: AI.color.toHex(v, v, v), count: 0 });
    }
    const q = (levels - 1) / 255;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (data[o + 3] < 128) { classIdx[i] = 255; continue; }
      const k = Math.round(LUM(data[o], data[o + 1], data[o + 2]) * q);
      classIdx[i] = k; classes[k].count++;
    }
  } else { /* 'color' — median-cut quantization */
    const want = clamp(Math.round(params.colors || 6), 2, 32);
    const stride = Math.max(1, Math.floor(n / 40000));   /* deterministic sampling */
    const samples = [];
    for (let i = 0; i < n; i += stride) {
      const o = i * 4;
      if (data[o + 3] >= 128) samples.push([data[o], data[o + 1], data[o + 2]]);
    }
    const palette = samples.length ? medianCut(samples, want) : [[0, 0, 0]];
    for (let k = 0; k < palette.length; k++) {
      classes.push({ index: k, color: AI.color.toHex(palette[k][0], palette[k][1], palette[k][2]), count: 0 });
    }
    const lut = new Int16Array(32768).fill(-1);          /* rgb555 → class cache */
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (data[o + 3] < 128) { classIdx[i] = 255; continue; }
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let k = lut[key];
      if (k < 0) { k = nearestPalette(palette, r, g, b); lut[key] = k; }
      classIdx[i] = k; classes[k].count++;
    }
  }
  classes.sort((a, b) => b.count - a.count);
  return { classIdx, classes };
}

/* ============================== engine: contour extraction ============================== */
/* Border following on the pixel-corner lattice. Directed edges keep the filled region on
   the clockwise side, so outer boundaries come out clockwise (screen coords) and holes
   counterclockwise — nonzero fill renders holes correctly inside one path node.
   Returns loops of {x,y} lattice points (no duplicate closing point). */
function maskContours(mask, w, h) {
  const W1 = w + 1;
  const edges = new Map();               /* fromVertexKey -> [toVertexKey,...] */
  const addEdge = (fk, tk) => {
    const a = edges.get(fk);
    if (a) a.push(tk); else edges.set(fk, [tk]);
  };
  for (let y = 0; y < h; y++) {
    const row = y * w, vr = y * W1;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      if (y === 0 || !mask[row - w + x]) addEdge(vr + x, vr + x + 1);               /* top edge → right */
      if (y === h - 1 || !mask[row + w + x]) addEdge(vr + W1 + x + 1, vr + W1 + x); /* bottom edge → left */
      if (x === 0 || !mask[row + x - 1]) addEdge(vr + W1 + x, vr + x);              /* left edge → up */
      if (x === w - 1 || !mask[row + x + 1]) addEdge(vr + x + 1, vr + W1 + x + 1);  /* right edge → down */
    }
  }
  const loops = [];
  const MAX_PTS = 4e6;                   /* hard safety cap across the whole class */
  let total = 0;
  for (const [startKey, startArr] of edges) {
    while (startArr.length) {
      let toKey = startArr.pop();
      let fromKey = startKey;
      const pts = [{ x: startKey % W1, y: (startKey / W1) | 0 }];
      let ok = false;
      while (total++ < MAX_PTS) {
        if (toKey === startKey) { ok = true; break; }
        pts.push({ x: toKey % W1, y: (toKey / W1) | 0 });
        const cands = edges.get(toKey);
        if (!cands || !cands.length) break;              /* dead end — malformed, discard */
        let next;
        if (cands.length === 1) next = cands.pop();
        else {
          /* ambiguous saddle (diagonally touching pixels): prefer the clockwise turn so
             diagonal neighbours stay separate and every loop remains simple */
          const dx = (toKey % W1) - (fromKey % W1);
          const dy = ((toKey / W1) | 0) - ((fromKey / W1) | 0);
          let i = cands.indexOf(toKey + dx * W1 - dy);   /* right turn: (x-dy, y+dx) */
          if (i < 0) i = cands.indexOf(toKey + dy * W1 + dx); /* straight ahead */
          if (i < 0) i = 0;
          next = cands[i];
          cands.splice(i, 1);
        }
        fromKey = toKey; toKey = next;
      }
      if (ok && pts.length >= 4) loops.push(pts);
    }
  }
  return loops;
}
function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/* One color class → closed subpaths in MASK coordinates.
   scale = downscale factor (mask px = source px * scale); noise is in SOURCE px². */
function vectorizeClass(classIdx, w, h, index, params, scale) {
  const n = w * h;
  const mask = new Uint8Array(n);
  let any = false;
  for (let i = 0; i < n; i++) if (classIdx[i] === index) { mask[i] = 1; any = true; }
  if (!any) return [];
  const loops = maskContours(mask, w, h);
  const s = scale || 1;
  const minArea = Math.max(0.5, Math.max(0, params.noise || 0) * s * s);
  const detail = clamp(params.paths === undefined ? 25 : params.paths, 0, 100) / 100;
  const eps = 0.5 + 3.5 * detail;        /* RDP epsilon 0.5..4 (mask px) */
  const tol = 1 + 5 * detail;            /* curve-fit max error 1..6 (mask px) */
  const out = [];
  for (const loop of loops) {
    if (loop.length < 4) continue;
    if (Math.abs(polyArea(loop)) < minArea) continue;      /* drop specks (and their holes) */
    const ring = AI.geom.rdp(loop.concat([loop[0]]), eps); /* closed ring, first == last */
    if (ring.length < 3) continue;
    let sp = null;
    if (ring.length >= 4) {
      sp = AI.geom.fitCurve(ring, tol);
      if (sp && sp.points.length > 1) {
        const a0 = sp.points[0], an = sp.points[sp.points.length - 1];
        if (Math.abs(a0.x - an.x) < 1e-6 && Math.abs(a0.y - an.y) < 1e-6) {
          a0.inX = an.inX; a0.inY = an.inY;                /* merge the seam */
          sp.points.pop();
        }
        sp.closed = true;
        if (sp.points.length < 2) sp = null;
      } else sp = null;
    }
    if (!sp) {                                             /* tiny ring: plain polygon */
      const poly = ring.slice(0, ring.length - 1);
      if (poly.length < 3) continue;
      sp = AI.geom.polylineToSubpath(poly, true);
    }
    out.push(sp);
  }
  return out;
}

/* Full synchronous pipeline over raw RGBA — also the scripting/test entry point. */
function traceBitmap(data, w, h, params, scale) {
  params = Object.assign({}, DEFAULTS, params || {});
  const { classIdx, classes } = classify(data, w, h, params);
  const items = [];
  for (const cls of classes) {
    if (!cls.count) continue;
    if (params.ignoreWhite && isNearWhite(cls.color)) continue;
    const sps = vectorizeClass(classIdx, w, h, cls.index, params, scale === undefined ? 1 : scale);
    if (sps.length) items.push({ color: cls.color, subpaths: sps });
  }
  return { sw: w, sh: h, items };
}

/* mask lattice coords → doc coords for an image node (x/y/w/h plus optional matrix) */
function maskToDoc(src, sw, sh) {
  const g = AI.geom;
  const w = src.w || sw, h = src.h || sh;
  let m = g.mul(g.translation(src.x || 0, src.y || 0), g.scaling(w / sw, h / sh));
  if (src.matrix) m = g.mul(src.matrix, m);
  return m;
}

/* ============================== async driver + cache ============================== */
let busy = false;
const cache = new Map();               /* hrefSig -> {paramsKey, result} (mask-space geometry) */
const CACHE_MAX = 6;
const hrefSig = (href) => href.length + ':' + href.slice(0, 40) + ':' + href.slice(-24);
const paramsKey = (p) => JSON.stringify([p.mode, p.colors, p.threshold, p.paths, p.noise, !!p.ignoreWhite]);

function refreshUI() { if (AI.panels && AI.panels.refreshAll) AI.panels.refreshAll(); }

/* The clone of the original image stored on a tracing group, shifted by however far the
   group has been moved since it was traced (translation-only fidelity). */
function detachedSource(group) {
  const t = group && group.trace;
  if (!t || !t.source) return null;
  const src = structuredClone(t.source);
  if (t.origin) {
    const b = AI.model.bounds(group);
    if (b) {
      const dx = b.x - t.origin.x, dy = b.y - t.origin.y;
      if (dx || dy) {
        if (src.matrix) src.matrix = AI.geom.mul(AI.geom.translation(dx, dy), src.matrix);
        else { src.x += dx; src.y += dy; }
      }
    }
  }
  return src;
}
function sourceOf(target) {
  if (!target) return null;
  if (target.kind === 'image') return target;
  if (isTracingGroup(target)) return target.trace.source;
  return null;
}

/* target = image node id OR tracing-group id (re-trace). The document is only mutated
   in applyResult, so a failed/aborted trace leaves everything untouched. */
function runTrace(targetId, params, expandAfter) {
  if (busy) { AI.ui.toast('Image Trace is already running'); return; }
  const target = AI.model.byId(targetId);
  const src = sourceOf(target);
  if (!src || !src.href) { AI.ui.toast('Image Trace: select a placed image'); return; }
  params = Object.assign({}, DEFAULTS, params || {});
  const sig = hrefSig(src.href), pkey = paramsKey(params);
  const hit = cache.get(sig);
  if (hit && hit.paramsKey === pkey) {                   /* same image + same params: no recompute */
    applyResult(targetId, hit.result, params, expandAfter);
    return;
  }
  busy = true; refreshUI();
  AI.ui.hint('Image Trace: decoding image…');
  const t0 = Date.now();

  const fail = (err) => {
    busy = false; refreshUI();
    AI.ui.hint('');
    console.error('[imagetrace]', err);
    AI.ui.toast('Image Trace failed: ' + ((err && err.message) || err));
  };
  const classifyStep = (img) => {
    const natW = img.naturalWidth || img.width || 0, natH = img.naturalHeight || img.height || 0;
    if (!natW || !natH) throw new Error('image has no pixels');
    const scale = Math.min(1, MAX_SIDE / Math.max(natW, natH));
    const sw = Math.max(1, Math.round(natW * scale)), sh = Math.max(1, Math.round(natH * scale));
    const cv = document.createElement('canvas');
    cv.width = sw; cv.height = sh;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sw, sh);
    let data;
    try { data = ctx.getImageData(0, 0, sw, sh).data; }
    catch (e) { throw new Error('image pixels are not readable (cross-origin)'); }
    AI.ui.hint('Image Trace: quantizing colors…');
    setTimeout(() => {
      try {
        const { classIdx, classes } = classify(data, sw, sh, params);
        const todo = classes.filter(c => c.count && !(params.ignoreWhite && isNearWhite(c.color)));
        const items = [];
        let k = 0;
        const step = () => {                             /* one color class per tick */
          try {
            if (k < todo.length) {
              AI.ui.hint('Image Trace: tracing color ' + (k + 1) + ' of ' + todo.length + '…');
              const cls = todo[k++];
              const sps = vectorizeClass(classIdx, sw, sh, cls.index, params, scale);
              if (sps.length) items.push({ color: cls.color, subpaths: sps });
              setTimeout(step, 0);
              return;
            }
            const result = { sw, sh, items };
            cache.delete(sig);
            cache.set(sig, { paramsKey: pkey, result });
            while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
            busy = false; refreshUI();
            AI.ui.hint('');
            applyResult(targetId, result, params, expandAfter);
            console.info('[imagetrace] traced in ' + (Date.now() - t0) + 'ms');
          } catch (err) { fail(err); }
        };
        setTimeout(step, 0);
      } catch (err) { fail(err); }
    }, 0);
  };

  const img = new Image();
  img.onload = () => setTimeout(() => {                  /* let the hint paint first */
    try { classifyStep(img); } catch (err) { fail(err); }
  }, 0);
  img.onerror = () => fail(new Error('could not decode the image'));
  img.src = src.href;
}

/* Replace the target node with a 'Tracing' group built from a (mask-space) result. */
function applyResult(targetId, result, params, expandAfter) {
  const target = AI.model.byId(targetId);                /* re-fetch: doc may have changed */
  if (!target || (target.kind !== 'image' && !isTracingGroup(target))) {
    AI.ui.toast('Image Trace: the source is no longer in the document');
    return;
  }
  if (!result.items.length) { AI.ui.toast('Image Trace found no shapes — adjust the settings'); return; }
  const src = target.kind === 'image' ? structuredClone(target) : detachedSource(target);
  if (!src) { AI.ui.toast('Image Trace: the source is no longer in the document'); return; }
  const m = maskToDoc(src, result.sw, result.sh);
  const group = AI.model.create('group', { name: 'Tracing' });
  for (const it of result.items) {
    const sps = AI.geom.transformSubpaths(structuredClone(it.subpaths), m);
    const style = Object.assign(AI.model.defaultStyle(), {
      fill: { type: 'color', color: it.color, alpha: 1 },
      stroke: { type: 'none' }, strokeWidth: 1, dash: [],
      fillRule: 'nonzero', opacity: 1, blendMode: 'normal',
      markerStart: null, markerEnd: null, effects: []
    });
    group.children.push(AI.model.create('path', { name: it.color, subpaths: sps, style }));
  }
  const parent = AI.model.getParent(target);
  const list = parent ? parent.children : AI.doc.layers;
  const idx = list.findIndex(c => c.id === target.id);
  AI.model.remove(target);
  if (AI.model.byId(src.id)) src.id = AI.model.uid();    /* avoid id collisions (duplicated groups) */
  group.trace = { source: src, params: Object.assign({}, params), origin: null };
  const b = AI.model.bounds(group);
  if (b) group.trace.origin = { x: b.x, y: b.y };
  AI.model.add(group, parent || undefined, idx < 0 ? undefined : idx);
  const nColors = group.children.length;
  let selectTargets = [group], label = 'Image Trace';
  if (expandAfter) {
    delete group.trace;
    selectTargets = AI.model.ungroup(group);
    label = 'Image Trace and Expand';
  }
  AI.selection.set(selectTargets);
  AI.commit(label);
  AI.ui.toast('Traced ' + nColors + (nColors === 1 ? ' color' : ' colors'));
}

/* ============================== release / expand ============================== */
function releaseGroup(group) {
  const src = detachedSource(group);
  if (!src) return null;
  const parent = AI.model.getParent(group);
  const list = parent ? parent.children : AI.doc.layers;
  const idx = list.findIndex(c => c.id === group.id);
  AI.model.remove(group);
  if (AI.model.byId(src.id)) src.id = AI.model.uid();
  AI.model.add(src, parent || undefined, idx < 0 ? undefined : idx);
  AI.selection.set(src);
  AI.commit('Release Image Trace');
  return src;
}
function expandGroup(group) {
  delete group.trace;
  const released = AI.model.ungroup(group);
  AI.selection.set(released);
  AI.commit('Expand Image Trace');
  return released;
}

/* ============================== commands ============================== */
AI.commands.registerAll([
  {
    id: 'object.imagetrace.make', title: 'Make', menu: 'Object/Image Trace', order: 100,
    enabled: () => !busy && !!selectedImage(),
    run: () => { const n = selectedImage(); if (n) runTrace(n.id, Object.assign({}, P), false); }
  },
  {
    id: 'object.imagetrace.makeExpand', title: 'Make and Expand', menu: 'Object/Image Trace', order: 101,
    enabled: () => !busy && !!selectedImage(),
    run: () => { const n = selectedImage(); if (n) runTrace(n.id, Object.assign({}, P), true); }
  },
  {
    id: 'object.imagetrace.release', title: 'Release', menu: 'Object/Image Trace', order: 102,
    enabled: () => !busy && !!selectedTraceGroup(),
    run: () => { const g = selectedTraceGroup(); if (g) releaseGroup(g); }
  }
]);

/* ============================== panel ============================== */
let ui = null;
function sliderRow(label, min, max, key, fmt) {
  const lab = el('span', { class: 'ai-label', style: { minWidth: '62px' } }, label);
  const val = el('span', { class: 'ai-unit', style: { minWidth: '34px', textAlign: 'right' } }, fmt(P[key]));
  const range = el('input', { type: 'range', min, max, step: 1, value: P[key], style: { flex: '1', minWidth: '50px' } });
  range.addEventListener('input', () => {
    P[key] = +range.value;
    val.textContent = fmt(P[key]);
    markCustom();
  });
  const row = el('div', { class: 'ai-row' }, lab, range, val);
  row._label = lab;
  row._sync = () => { range.value = P[key]; val.textContent = fmt(P[key]); };
  return row;
}
function markCustom() { if (ui) ui.preset.value = 'custom'; }
function syncPanel(presetId) {
  if (!ui) return;
  ui.preset.value = presetId || 'custom';
  ui.mode.value = P.mode;
  ui.ignoreWhite.checked = !!P.ignoreWhite;
  [ui.colorsRow, ui.thresholdRow, ui.pathsRow, ui.noiseRow].forEach(r => r._sync());
  syncVisibility();
}
function syncVisibility() {
  if (!ui) return;
  ui.thresholdRow.style.display = P.mode === 'bw' ? '' : 'none';
  ui.colorsRow.style.display = P.mode === 'bw' ? 'none' : '';
  ui.colorsRow._label.textContent = P.mode === 'gray' ? 'Grays' : 'Colors';
}

AI.panels.register({
  id: 'imagetrace', title: 'Image Trace', order: 645,
  build(body) {
    ui = {};
    ui.preset = el('select', { class: 'ai-input', style: { flex: '1' } });
    for (const pr of PRESETS) ui.preset.append(el('option', { value: pr.id }, pr.name));
    ui.preset.append(el('option', { value: 'custom' }, 'Custom'));
    ui.preset.value = 'bwlogo';
    ui.preset.addEventListener('change', () => { if (ui.preset.value !== 'custom') applyPreset(ui.preset.value); });

    ui.mode = el('select', { class: 'ai-input', style: { flex: '1' } });
    [['bw', 'Black and White'], ['gray', 'Grayscale'], ['color', 'Color']]
      .forEach(([v, l]) => ui.mode.append(el('option', { value: v }, l)));
    ui.mode.value = P.mode;
    ui.mode.addEventListener('change', () => { P.mode = ui.mode.value; markCustom(); syncVisibility(); });

    ui.colorsRow = sliderRow('Colors', 2, 32, 'colors', v => String(v));
    ui.thresholdRow = sliderRow('Threshold', 0, 255, 'threshold', v => String(v));
    ui.pathsRow = sliderRow('Simplify', 0, 100, 'paths', v => v + '%');
    ui.noiseRow = sliderRow('Noise', 0, 100, 'noise', v => v + 'px');

    ui.ignoreWhite = el('input', { type: 'checkbox', class: 'ai-check' });
    ui.ignoreWhite.checked = !!P.ignoreWhite;
    ui.ignoreWhite.addEventListener('change', () => { P.ignoreWhite = ui.ignoreWhite.checked; markCustom(); });

    ui.btnTrace = el('button', { class: 'ai-btn primary small', title: 'Trace the selected image (re-traces a selected tracing group)' }, 'Trace');
    ui.btnTrace.addEventListener('click', () => {
      const t = selectedImage() || selectedTraceGroup();
      if (t) runTrace(t.id, Object.assign({}, P), false);
    });
    ui.btnExpand = el('button', { class: 'ai-btn small', title: 'Ungroup the tracing into editable paths' }, 'Expand');
    ui.btnExpand.addEventListener('click', () => { const g = selectedTraceGroup(); if (g) expandGroup(g); });
    ui.btnRelease = el('button', { class: 'ai-btn small', title: 'Restore the original image' }, 'Release');
    ui.btnRelease.addEventListener('click', () => { const g = selectedTraceGroup(); if (g) releaseGroup(g); });
    ui.status = el('div', { class: 'ai-label', style: { marginTop: '4px', whiteSpace: 'normal' } }, '');

    const lbl = (t) => el('span', { class: 'ai-label', style: { minWidth: '62px' } }, t);
    const iwLabel = el('label', { class: 'ai-label', style: { display: 'flex', alignItems: 'center', gap: '6px' } },
      ui.ignoreWhite, 'Ignore White');
    body.append(
      el('div', { class: 'ai-row' }, lbl('Preset'), ui.preset),
      el('div', { class: 'ai-row' }, lbl('Mode'), ui.mode),
      ui.colorsRow, ui.thresholdRow, ui.pathsRow, ui.noiseRow,
      el('div', { class: 'ai-row' }, iwLabel),
      el('div', { class: 'ai-sep' }),
      el('div', { class: 'ai-row' }, ui.btnTrace, ui.btnExpand, ui.btnRelease),
      ui.status
    );
    syncVisibility();
  },
  refresh() {
    if (!ui) return;
    const img = selectedImage(), grp = selectedTraceGroup();
    ui.btnTrace.disabled = busy || (!img && !grp);
    ui.btnExpand.disabled = busy || !grp;
    ui.btnRelease.disabled = busy || !grp;
    ui.status.textContent = busy ? 'Tracing…'
      : img ? 'Image: ' + Math.round(img.w) + ' × ' + Math.round(img.h) + ' px'
      : grp ? 'Tracing: ' + grp.children.length + (grp.children.length === 1 ? ' color' : ' colors')
      : 'Select a placed image, then Trace.';
  },
  menuItems() {
    return PRESETS.map(pr => ({ label: pr.name, click: () => applyPreset(pr.id) }));
  }
});

/* ============================== public API ============================== */
AI.imagetrace = {
  get busy() { return busy; },
  params: P,
  presets: PRESETS.map(pr => ({ id: pr.id, name: pr.name })),
  applyPreset,
  isTracingGroup,
  /* start an async trace of an image node (or re-trace a tracing group) */
  trace(nodeOrId, opts) {
    const id = typeof nodeOrId === 'string' ? nodeOrId : (nodeOrId && nodeOrId.id);
    if (!id) return false;
    runTrace(id, Object.assign({}, P, opts && opts.params), !!(opts && opts.expand));
    return true;
  },
  release(nodeOrId) {
    const n = typeof nodeOrId === 'string' ? AI.model.byId(nodeOrId) : nodeOrId;
    return isTracingGroup(n) ? releaseGroup(n) : null;
  },
  expand(nodeOrId) {
    const n = typeof nodeOrId === 'string' ? AI.model.byId(nodeOrId) : nodeOrId;
    return isTracingGroup(n) ? expandGroup(n) : null;
  },
  clearCache() { cache.clear(); },
  _engine: { classify, medianCut, nearestPalette, maskContours, polyArea, vectorizeClass, traceBitmap, maskToDoc }
};

})();
