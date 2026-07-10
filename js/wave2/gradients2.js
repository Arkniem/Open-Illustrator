/* Adoby Illistrator — wave2/gradients2.js
   Advanced gradients:
   - Freeform gradient paint {type:'freeform', points:[{x,y,color,alpha,spread}]} rendered as a
     userSpaceOnUse <pattern> containing an offscreen-composited <image> (cached per node+hash).
   - Midpoint-aware overrides of the 'linear'/'radial' paint renderers (stop.mid ∈ 0..1 skews the
     50% blend toward the next stop; expanded into 3 eased intermediate stops).
   - Radial extras: paint.aspect (ry/rx via gradientTransform) and paint.focalX/focalY (-1..1
     focal offset as a fraction of the radius).
   - Gradient-tool freeform mode: a canvas interceptor (click adds a point, drag moves it,
     Alt-click deletes, double-click recolors) plus per-point overlay circles.
   The Gradient panel UI for all of this lives in js/panels/color.js. */
(function () {
'use strict';
if (!window.AI || !AI.canvas || !AI.canvas.paintRenderers) return;

const svgEl = AI.util.svgEl;
const clamp = AI.util.clamp;
const clone = AI.util.clone;
const CC = AI.color;

let seq = 0;
const fract = (x) => x - Math.floor(x);
const alphaOf = (x) => (!x || x.alpha === undefined ? 1 : x.alpha);

/* ============================== midpoint stop expansion ============================== */
function hasMids(stops) {
  for (const s of stops || []) {
    if (s && s.mid !== undefined && Math.abs(s.mid - 0.5) > 0.001) return true;
  }
  return false;
}
/* Expand stops carrying `mid` into plain stops: insert 3 stops between each skewed pair whose
   offsets follow p = c^(ln(mid)/ln(0.5)) so the 50% blend sits exactly at the midpoint. */
function expandStops(stops) {
  const src = [...(stops || [])].sort((a, b) => a.offset - b.offset);
  if (!hasMids(src)) {
    return src.map(s => ({ offset: s.offset, color: s.color, alpha: alphaOf(s) }));
  }
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const a = src[i];
    out.push({ offset: a.offset, color: a.color, alpha: alphaOf(a) });
    const b = src[i + 1];
    if (!b) break;
    const mid = a.mid === undefined ? 0.5 : clamp(a.mid, 0.02, 0.98);
    if (Math.abs(mid - 0.5) <= 0.001) continue;
    const span = b.offset - a.offset;
    if (span <= 1e-6) continue;
    const ca = CC.parse(a.color), cb = CC.parse(b.color);
    const aa = alphaOf(a), ab = alphaOf(b);
    const pw = Math.log(mid) / Math.log(0.5);
    for (const c of [0.25, 0.5, 0.75]) {
      const p = Math.pow(c, pw);
      out.push({
        offset: a.offset + span * p,
        color: CC.toHex(ca.r + (cb.r - ca.r) * c, ca.g + (cb.g - ca.g) * c, ca.b + (cb.b - ca.b) * c),
        alpha: aa + (ab - aa) * c
      });
    }
  }
  return out;
}
function appendStops(g, stops) {
  for (const s of stops) {
    g.append(svgEl('stop', {
      offset: s.offset,
      'stop-color': s.color,
      'stop-opacity': s.alpha === undefined ? 1 : s.alpha
    }));
  }
}

/* ============================== linear / radial overrides ==============================
   Replicate the core builders exactly, plus midpoint expansion, radial aspect and focal. */
AI.canvas.paintRenderers.linear = function (paint, targetDefs) {
  const id = 'g2l-' + (++seq);
  const g = svgEl('linearGradient', { id });
  if (paint.units === 'user' && paint.coords) {
    g.setAttribute('gradientUnits', 'userSpaceOnUse');
    g.setAttribute('x1', paint.coords.x1); g.setAttribute('y1', paint.coords.y1);
    g.setAttribute('x2', paint.coords.x2); g.setAttribute('y2', paint.coords.y2);
  } else {
    const a = ((paint.angle || 0) % 360) * Math.PI / 180;
    const x = Math.cos(a) / 2, y = Math.sin(a) / 2;
    g.setAttribute('x1', 0.5 - x); g.setAttribute('y1', 0.5 - y);
    g.setAttribute('x2', 0.5 + x); g.setAttribute('y2', 0.5 + y);
  }
  appendStops(g, expandStops(paint.stops || []));
  targetDefs.append(g);
  return { color: 'url(#' + id + ')', opacity: 1 };
};

AI.canvas.paintRenderers.radial = function (paint, targetDefs) {
  const id = 'g2r-' + (++seq);
  const g = svgEl('radialGradient', { id });
  let cx = 0.5, cy = 0.5, r = 0.5;
  let bfx = null, bfy = null;
  if (paint.units === 'user' && paint.coords) {
    g.setAttribute('gradientUnits', 'userSpaceOnUse');
    cx = paint.coords.cx; cy = paint.coords.cy; r = paint.coords.r;
    g.setAttribute('cx', cx); g.setAttribute('cy', cy); g.setAttribute('r', r);
    if (paint.coords.fx !== undefined) { bfx = paint.coords.fx; bfy = paint.coords.fy; }
  }
  const fox = paint.focalX || 0, foy = paint.focalY || 0;
  if (fox || foy || bfx !== null) {
    const fx = (bfx === null ? cx : bfx) + clamp(fox, -1, 1) * r * 0.97;
    const fy = (bfy === null ? cy : bfy) + clamp(foy, -1, 1) * r * 0.97;
    g.setAttribute('fx', fx); g.setAttribute('fy', fy);
  }
  const asp = paint.aspect === undefined ? 1 : clamp(paint.aspect, 0.05, 20);
  if (Math.abs(asp - 1) > 0.001) {
    g.setAttribute('gradientTransform', 'translate(0 ' + (cy * (1 - asp)) + ') scale(1 ' + asp + ')');
  }
  appendStops(g, expandStops(paint.stops || []));
  targetDefs.append(g);
  return { color: 'url(#' + id + ')', opacity: 1 };
};

/* ============================== freeform gradient renderer ============================== */
let ffLive = false;                 /* low-res mode while a point is being dragged */
const ffCache = new Map();          /* nodeId -> {key, uri} */

function defaultSpread(b) {
  return Math.round(Math.max(20, Math.max(b ? b.w : 0, b ? b.h : 0) * 0.35));
}
function nodeBoundsFor(node) {
  try {
    if (node.kind === 'path' && node.subpaths) {
      const sps = AI.canvas.renderGeometry ? AI.canvas.renderGeometry(node) : node.subpaths;
      const b = AI.geom.subpathsBounds(sps);
      if (b) return b;
    }
    return AI.model.bounds(node);
  } catch (err) { return null; }
}

/* Composite the point field into a raster:
   1) low-res inverse-distance-weighted diffusion base (full coverage, Illustrator-ish blend),
   2) a radial color→transparent blob per point (local emphasis within `spread` px). */
function renderField(points, b) {
  const maxDim = ffLive ? 220 : 800;
  const scale = Math.min(1, maxDim / Math.max(b.w, b.h, 1));
  const w = Math.max(2, Math.min(1024, Math.round(b.w * scale)));
  const h = Math.max(2, Math.min(1024, Math.round(b.h * scale)));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');

  const pts = points.map(p => {
    const c = CC.parse(p.color || '#000000');
    return {
      fx: (p.x - b.x) / b.w, fy: (p.y - b.y) / b.h,
      r: c.r, g: c.g, b: c.b,
      a: p.alpha === undefined ? 1 : clamp(p.alpha, 0, 1),
      spread: Math.max(1, p.spread === undefined ? defaultSpread(b) : p.spread)
    };
  });

  /* diffusion base */
  const bw = Math.max(2, Math.min(56, w));
  const bh = Math.max(2, Math.min(56, h));
  const base = document.createElement('canvas');
  base.width = bw; base.height = bh;
  const bctx = base.getContext('2d');
  const img = bctx.createImageData(bw, bh);
  const d = img.data;
  const mx = Math.max(b.w, b.h);
  const ax = b.w / mx, ay = b.h / mx;
  let i = 0;
  for (let y = 0; y < bh; y++) {
    const fy = (y + 0.5) / bh;
    for (let x = 0; x < bw; x++) {
      const fx = (x + 0.5) / bw;
      let sw = 0, sr = 0, sg = 0, sb = 0, sa = 0;
      for (const p of pts) {
        const dx = (fx - p.fx) * ax, dy = (fy - p.fy) * ay;
        const wgt = 1 / (dx * dx + dy * dy + 1e-4);
        sw += wgt; sr += p.r * wgt; sg += p.g * wgt; sb += p.b * wgt; sa += p.a * wgt;
      }
      d[i] = sr / sw; d[i + 1] = sg / sw; d[i + 2] = sb / sw; d[i + 3] = 255 * (sa / sw);
      i += 4;
    }
  }
  bctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  try { ctx.imageSmoothingQuality = 'high'; } catch (err) { }
  ctx.drawImage(base, 0, 0, bw, bh, 0, 0, w, h);

  /* local emphasis blobs */
  for (const p of pts) {
    const px = p.fx * w, py = p.fy * h;
    const rad = Math.max(2, p.spread * scale);
    const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
    const rgb = Math.round(p.r) + ',' + Math.round(p.g) + ',' + Math.round(p.b);
    g.addColorStop(0, 'rgba(' + rgb + ',' + p.a + ')');
    g.addColorStop(0.72, 'rgba(' + rgb + ',' + (p.a * 0.4) + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.rect(px - rad, py - rad, rad * 2, rad * 2);
    ctx.fill();
  }
  return cv.toDataURL('image/png');
}

AI.canvas.paintRenderers.freeform = function (paint, targetDefs, node) {
  const pts = paint && paint.points;
  if (!node || !pts || !pts.length) return { color: 'none', opacity: 1 };
  const b = nodeBoundsFor(node);
  if (!b || b.w < 0.01 || b.h < 0.01) return { color: 'none', opacity: 1 };
  const key = JSON.stringify(pts) + '|' +
    (Math.round(b.x * 10) / 10) + ',' + (Math.round(b.y * 10) / 10) + ',' +
    (Math.round(b.w * 10) / 10) + ',' + (Math.round(b.h * 10) / 10) + '|' + (ffLive ? 1 : 0);
  let entry = ffCache.get(node.id);
  if (!entry || entry.key !== key) {
    entry = { key, uri: renderField(pts, b) };
    ffCache.delete(node.id);
    ffCache.set(node.id, entry);
    while (ffCache.size > 48) ffCache.delete(ffCache.keys().next().value);
  }
  const pid = 'ffg-' + (++seq);
  const pat = svgEl('pattern', { id: pid, patternUnits: 'userSpaceOnUse', x: b.x, y: b.y, width: b.w, height: b.h });
  const im = svgEl('image', { x: 0, y: 0, width: b.w, height: b.h, preserveAspectRatio: 'none' });
  im.setAttribute('href', entry.uri);
  im.setAttribute('xlink:href', entry.uri);
  pat.append(im);
  targetDefs.append(pat);
  return { color: 'url(#' + pid + ')', opacity: 1 };
};

/* ============================== paint preview CSS upgrade ============================== */
const origPreviewCss = AI.ui && AI.ui.paintPreviewCss;
if (origPreviewCss) {
  AI.ui.paintPreviewCss = function (paint) {
    if (paint && paint.type === 'freeform') {
      const pts = paint.points || [];
      if (!pts.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
      const w = Math.max(1e-6, x1 - x0), h = Math.max(1e-6, y1 - y0);
      const layers = pts.slice(0, 8).map(p => {
        const px = Math.round(((p.x - x0) / w) * 80 + 10);
        const py = Math.round(((p.y - y0) / h) * 80 + 10);
        return 'radial-gradient(circle at ' + px + '% ' + py + '%,' +
          CC.css(p.color, alphaOf(p)) + ',transparent 62%)';
      });
      let r = 0, g = 0, b = 0;
      for (const p of pts) { const c = CC.parse(p.color); r += c.r; g += c.g; b += c.b; }
      const n = pts.length;
      const avg = CC.toHex(r / n, g / n, b / n);
      layers.push('linear-gradient(' + avg + ',' + avg + ')');
      return layers.join(',');
    }
    if (paint && (paint.type === 'linear' || paint.type === 'radial') && hasMids(paint.stops)) {
      return origPreviewCss({ type: paint.type, angle: paint.angle, stops: expandStops(paint.stops) });
    }
    return origPreviewCss(paint);
  };
}

/* ============================== module API (used by panels/color.js) ============================== */
AI.gradients2 = {
  expandStops,
  hasMids,
  defaultSpread,
  setLive(v) { ffLive = !!v; },
  /* deterministic stops→points conversion across `bounds` (jitter from a seeded hash, never Math.random) */
  freeformFromStops(stops, b) {
    const s = [...(stops || [])].sort((x, y) => x.offset - y.offset).slice(0, 8);
    if (!s.length) s.push({ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 });
    const n = s.length;
    const sp = defaultSpread(b);
    return s.map((st, i) => {
      const t = n === 1 ? 0.5 : clamp(st.offset === undefined ? i / (n - 1) : st.offset, 0, 1);
      const j = fract(Math.sin((i + 1) * 12.9898) * 43758.5453) - 0.5;
      return {
        x: Math.round((b.x + b.w * (0.12 + 0.76 * t)) * 100) / 100,
        y: Math.round((b.y + b.h * (0.12 + 0.76 * t) + j * b.h * 0.25) * 100) / 100,
        color: st.color || '#000000',
        alpha: alphaOf(st),
        spread: sp
      };
    });
  },
  stopsFromFreeform(points) {
    const ps = [...(points || [])];
    if (!ps.length) {
      return [{ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 }];
    }
    ps.sort((a, b) => (a.x + a.y) - (b.x + b.y));
    if (ps.length === 1) {
      return [
        { offset: 0, color: ps[0].color, alpha: alphaOf(ps[0]) },
        { offset: 1, color: ps[0].color, alpha: alphaOf(ps[0]) }
      ];
    }
    return ps.map((p, i) => ({
      offset: Math.round((i / (ps.length - 1)) * 1000) / 1000,
      color: p.color,
      alpha: alphaOf(p)
    }));
  }
};

/* ============================== gradient tool: freeform mode ============================== */
let ffDrag = null;      /* {id, idx, moved, added} — node re-fetched by id every event */
let ffSel = 0;          /* selected point index (overlay + spread ring) */
let ffWas = false;      /* freeform mode was active on the previous event (cursor restore) */

function ffTargetNode() {
  const t = AI.state.paintTarget;
  let found = null;
  const visit = (n) => {
    if (found || !n) return;
    if (n.style && n.style[t] && n.style[t].type === 'freeform' &&
        (n.kind === 'path' || n.kind === 'text')) { found = n; return; }
    if (n.children) n.children.forEach(visit);
  };
  AI.selection.get().forEach(visit);
  return found;
}
function hitPoint(pt, paint) {
  if (!paint || !paint.points) return -1;
  const tol = 8 / (AI.canvas.zoom || 1);
  for (let i = paint.points.length - 1; i >= 0; i--) {
    const p = paint.points[i];
    if (Math.hypot(p.x - pt.x, p.y - pt.y) <= tol) return i;
  }
  return -1;
}
function syncStatePaint(paint) {
  AI.state[AI.state.paintTarget] = clone(paint);
  AI.emit('color:changed');
}

/* overlay circles per point (double-rAF so we land after refreshOverlays clears the layer) */
let ovG = null, ovQueued = false;
function scheduleOverlay() {
  if (ovQueued) return;
  ovQueued = true;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    ovQueued = false;
    try { drawOverlay(); } catch (err) { console.error('[gradients2]', err); }
  }));
}
function drawOverlay() {
  if (ovG) { ovG.remove(); ovG = null; }
  if (!AI.canvas.overlayDoc || !AI.doc) return;
  if (AI.state.tool !== 'gradient') return;
  const ap = AI.getActivePaint();
  if (!ap || ap.type !== 'freeform') return;
  const n = ffTargetNode();
  if (!n) return;
  const paint = n.style[AI.state.paintTarget];
  const pts = (paint && paint.points) || [];
  if (!pts.length) return;
  const z = AI.canvas.zoom || 1;
  const g = svgEl('g', { 'pointer-events': 'none' });
  pts.forEach((p, i) => {
    if (i === ffSel && p.spread) {
      g.append(svgEl('circle', {
        cx: p.x, cy: p.y, r: p.spread, fill: 'none',
        stroke: 'rgba(63,138,224,0.55)', 'stroke-width': 1 / z,
        'stroke-dasharray': (3 / z) + ' ' + (3 / z)
      }));
    }
    g.append(svgEl('circle', { cx: p.x, cy: p.y, r: 6.5 / z, fill: '#ffffff' }));
    g.append(svgEl('circle', {
      cx: p.x, cy: p.y, r: 4.8 / z, fill: p.color,
      'fill-opacity': p.alpha === undefined ? 1 : p.alpha,
      stroke: i === ffSel ? '#3f8ae0' : '#555555',
      'stroke-width': (i === ffSel ? 1.8 : 1) / z
    }));
  });
  AI.canvas.overlayDoc.append(g);
  ovG = g;
}
['tool:changed', 'selection:changed', 'view:changed', 'doc:changed', 'color:changed', 'app:ready']
  .forEach(ev => AI.on(ev, scheduleOverlay));

AI.canvas.interceptors.push(function (phase, e, pt) {
  if (AI.state.tool !== 'gradient') return false;              /* cheap bail-out */
  const ap = AI.getActivePaint();
  if (!ap || ap.type !== 'freeform') {
    if (ffWas) { ffWas = false; ffDrag = null; AI.canvas.setCursor('crosshair'); }
    return false;
  }
  ffWas = true;

  if (phase === 'down') {
    const n = ffTargetNode();
    if (!n) return false;
    const paint = n.style[AI.state.paintTarget];
    const idx = hitPoint(pt, paint);
    if (idx >= 0) {
      if (e.altKey) {
        if (paint.points.length <= 1) {
          AI.ui.toast('A freeform gradient needs at least one point.');
          return true;
        }
        paint.points.splice(idx, 1);
        ffSel = clamp(ffSel, 0, paint.points.length - 1);
        AI.model.touch();
        syncStatePaint(paint);
        AI.commit('Delete Gradient Point');
        scheduleOverlay();
        return true;
      }
      ffSel = idx;
      ffDrag = { id: n.id, idx, moved: false, added: false };
      ffLive = true;
      scheduleOverlay();
      return true;
    }
    /* click adds a point at the cursor with the current (last used) solid color */
    const hist = AI.paintHistory && AI.paintHistory.lastColor && AI.paintHistory.lastColor();
    const col = hist ? hist.color
      : (paint.points.length ? paint.points[paint.points.length - 1].color : '#ffffff');
    const b = nodeBoundsFor(n) || { x: pt.x, y: pt.y, w: 200, h: 200 };
    paint.points.push({
      x: Math.round(pt.x * 100) / 100,
      y: Math.round(pt.y * 100) / 100,
      color: col,
      alpha: hist && hist.alpha !== undefined ? hist.alpha : 1,
      spread: defaultSpread(b)
    });
    ffSel = paint.points.length - 1;
    ffDrag = { id: n.id, idx: ffSel, moved: false, added: true };
    ffLive = true;
    AI.model.touch();
    scheduleOverlay();
    return true;
  }

  if (phase === 'move') {
    if (!ffDrag) return false;
    const n = AI.model.byId(ffDrag.id);
    const paint = n && n.style && n.style[AI.state.paintTarget];
    if (!paint || paint.type !== 'freeform' || !paint.points[ffDrag.idx]) {
      ffDrag = null; ffLive = false;
      return true;
    }
    const p = paint.points[ffDrag.idx];
    p.x = Math.round(pt.x * 100) / 100;
    p.y = Math.round(pt.y * 100) / 100;
    ffDrag.moved = true;
    AI.model.touch();
    scheduleOverlay();
    return true;
  }

  if (phase === 'up') {
    if (!ffDrag) return false;
    const d = ffDrag;
    ffDrag = null;
    ffLive = false;
    const n = AI.model.byId(d.id);
    const paint = n && n.style && n.style[AI.state.paintTarget];
    if (paint && paint.type === 'freeform') {
      AI.model.touch();                 /* re-raster at full quality */
      syncStatePaint(paint);
      if (d.added) AI.commit('Add Gradient Point');
      else if (d.moved) AI.commit('Move Gradient Point');
    }
    scheduleOverlay();
    return true;
  }

  if (phase === 'dblclick') {
    if (e.altKey) return true;
    const n = ffTargetNode();
    if (!n) return false;
    const paint = n.style[AI.state.paintTarget];
    const idx = hitPoint(pt, paint);
    if (idx < 0) return false;
    ffSel = idx;
    scheduleOverlay();
    const id = n.id, t = AI.state.paintTarget;
    const p0 = paint.points[idx];
    AI.ui.pickColor({
      paint: { type: 'color', color: p0.color, alpha: p0.alpha === undefined ? 1 : p0.alpha },
      onChange(pc) {
        const n2 = AI.model.byId(id);
        const pa = n2 && n2.style && n2.style[t];
        const p2 = pa && pa.type === 'freeform' && pa.points[idx];
        if (!p2) return;
        p2.color = pc.color;
        p2.alpha = pc.alpha === undefined ? 1 : pc.alpha;
        AI.model.touch();
      },
      onDone() {
        const n2 = AI.model.byId(id);
        const pa = n2 && n2.style && n2.style[t];
        if (pa && pa.type === 'freeform') syncStatePaint(pa);
        AI.commit('Gradient Point Color');
        scheduleOverlay();
      }
    });
    return true;
  }

  if (phase === 'hover') {
    const n = ffTargetNode();
    if (!n) { AI.canvas.setCursor('crosshair'); return false; }
    const idx = hitPoint(pt, n.style[AI.state.paintTarget]);
    AI.canvas.setCursor(idx >= 0 ? (e.altKey ? 'not-allowed' : 'move') : 'copy');
    return false;
  }

  return false;
});

})();
