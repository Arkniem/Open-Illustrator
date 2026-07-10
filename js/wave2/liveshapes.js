/* Adoby Illistrator — js/wave2/liveshapes.js
   LIVE SHAPES: parametric shape metadata (node.shape) survives edits.

   - AI.liveShapes = { applyMatrix(node,m)->bool, regen(node), corners(node), generate(shape), isLive(node) }
     Core (js/model.js) consults applyMatrix so translations / scales / rotations are absorbed
     into the shape parameters instead of baking the anchors; unsupported matrices return false
     and core bakes + drops the meta (correct).
   - Single source of truth for shape geometry: generate(shape) rebuilds subpaths from the meta.
     js/tools/shapes.js routes its live drags and dialogs through this generator.
   - Corner widgets: with the Selection/Direct Selection tool and exactly one live
     rect/roundrect/polygon/star selected, small circular widgets appear near each corner.
     Dragging one toward the shape center rounds the corners (Alt = just that corner on
     rects). One 'Corner Radius' commit per drag.
   - Shape Properties panel (id 'shapeprops'): numeric editing of every live parameter plus
     a 'Convert to Path' button that drops the meta.

   Shape metas understood (see docs/API.md 'shape'):
     rect/roundrect {type,x,y,w,h, r | radii:[tl,tr,br,bl], rotation}
     ellipse  {type,cx,cy,rx,ry, pieStart?,pieEnd?}     (degrees, SVG angle orientation)
     polygon  {type,cx,cy,r,sides,rotation, corner?}
     star     {type,cx,cy,r1,r2,points,rotation, corner?}
     line     {type,x1,y1,x2,y2}
     arc      {type,x1,y1,x2,y2}                        (axis-aligned quarter ellipse)
     spiral   {type,cx,cy,r,decay,segments,rotation}
   Legacy field 'angle' (old polygon/star/spiral docs) is read as 'rotation'. */
(function () {
'use strict';

const KAPPA = 0.5522847498307936;
const DEG = Math.PI / 180;

function G() { return AI.geom; }
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const nearVal = (a, b) => Math.abs((a || 0) - (b || 0)) < 1e-9;

/* corner-widget capable types */
const CORNER_TYPES = { rect: 1, roundrect: 1, polygon: 1, star: 1 };

/* ============================== meta helpers ============================== */
function rotationOf(s) {
  const r = s.rotation !== undefined ? s.rotation : s.angle;   /* 'angle' = legacy field */
  return isFinite(r) ? r : 0;
}
function setRotation(s, v) {
  v = normDeg(v);
  if (Math.abs(v) < 1e-9) v = 0;
  s.rotation = v;
  if (s.angle !== undefined) delete s.angle;
}
function normDeg(a) {
  a = a % 360;
  if (a > 180) a -= 360;
  else if (a <= -180) a += 360;
  return a;
}
function radiiOf(s) {  /* -> [tl, tr, br, bl], never negative */
  if (Array.isArray(s.radii) && s.radii.length === 4) {
    return s.radii.map(v => Math.max(0, isFinite(v) ? +v : 0));
  }
  const r = Math.max(0, isFinite(s.r) ? s.r : 0);
  return [r, r, r, r];
}
function scaleRadii(s, f) {
  f = Math.abs(f);
  if (Array.isArray(s.radii) && s.radii.length === 4) s.radii = s.radii.map(v => Math.max(0, (isFinite(v) ? +v : 0) * f));
  if (isFinite(s.r)) s.r = Math.max(0, s.r * f);
}
function swapRadii(s, axis) {  /* mirror the per-corner radii; uniform r needs nothing */
  if (!Array.isArray(s.radii) || s.radii.length !== 4) return;
  const rr = s.radii;
  s.radii = axis === 'h' ? [rr[1], rr[0], rr[3], rr[2]]   /* tl<->tr, br<->bl */
                         : [rr[3], rr[2], rr[1], rr[0]];  /* tl<->bl, tr<->br */
}

/* ============================== generators (single source of truth) ============================== */
/* Per-corner rounded rectangle (CSS-style overflow clamping). Matches
   AI.geom.roundedRectSubpath exactly when all four radii are equal. */
function roundRectSubpath(x, y, w, h, rr) {
  let tl = rr[0], tr = rr[1], br = rr[2], bl = rr[3];
  const f = Math.min(1,
    tl + tr > 1e-9 ? w / (tl + tr) : 1,
    bl + br > 1e-9 ? w / (bl + br) : 1,
    tl + bl > 1e-9 ? h / (tl + bl) : 1,
    tr + br > 1e-9 ? h / (tr + br) : 1);
  if (f < 1) { tl *= f; tr *= f; br *= f; bl *= f; }
  if (tl < 1e-6 && tr < 1e-6 && br < 1e-6 && bl < 1e-6) return G().rectSubpath(x, y, w, h);
  const pts = [];
  const P = (px, py) => { const a = G().anchor(px, py); pts.push(a); return a; };
  const K1 = 1 - KAPPA;
  /* clockwise, starting at the end of the top-left arc */
  if (tl > 1e-6) { const a = P(x + tl, y); a.inX = x + tl * K1; a.inY = y; }
  else P(x, y);
  if (tr > 1e-6) {
    const a = P(x + w - tr, y); a.outX = x + w - tr * K1; a.outY = y;
    const b = P(x + w, y + tr); b.inX = x + w; b.inY = y + tr * K1;
  } else P(x + w, y);
  if (br > 1e-6) {
    const a = P(x + w, y + h - br); a.outX = x + w; a.outY = y + h - br * K1;
    const b = P(x + w - br, y + h); b.inX = x + w - br * K1; b.inY = y + h;
  } else P(x + w, y + h);
  if (bl > 1e-6) {
    const a = P(x + bl, y + h); a.outX = x + bl * K1; a.outY = y + h;
    const b = P(x, y + h - bl); b.inX = x; b.inY = y + h - bl * K1;
  } else P(x, y + h);
  if (tl > 1e-6) { const a = P(x, y + tl); a.outX = x; a.outY = y + tl * K1; }
  return { closed: true, points: pts };
}

function genRect(s) {
  let x = s.x || 0, y = s.y || 0, w = s.w || 0, h = s.h || 0;
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  const rr = radiiOf(s);
  const sp = (rr[0] || rr[1] || rr[2] || rr[3]) ? roundRectSubpath(x, y, w, h, rr) : G().rectSubpath(x, y, w, h);
  const rot = rotationOf(s);
  if (rot) G().transformSubpaths([sp], G().rotation(rot, x + w / 2, y + h / 2));
  return [sp];
}

function pieAngles(s) {
  if (!isFinite(s.pieStart) || !isFinite(s.pieEnd)) return null;
  let sweep = (s.pieEnd - s.pieStart) % 360;
  if (sweep < 0) sweep += 360;
  if (sweep < 1e-9 || sweep > 360 - 1e-9) return null;   /* start == end -> full ellipse */
  return { a0: s.pieStart, sweep };
}
function genEllipse(s) {
  const cx = s.cx || 0, cy = s.cy || 0;
  const rx = Math.abs(s.rx || 0), ry = Math.abs(s.ry || 0);
  const pie = pieAngles(s);
  if (!pie) return [G().ellipseSubpath(cx, cy, rx, ry)];
  const pAt = (deg) => ({ x: cx + rx * Math.cos(deg * DEG), y: cy + ry * Math.sin(deg * DEG) });
  const p0 = pAt(pie.a0), p1 = pAt(pie.a0 + pie.sweep);
  const cubics = G().arcToCubics(p0.x, p0.y, rx, ry, 0, pie.sweep > 180 ? 1 : 0, 1, p1.x, p1.y);
  const pts = [G().anchor(cx, cy), G().anchor(p0.x, p0.y)];
  for (const c of cubics) {
    const prev = pts[pts.length - 1];
    prev.outX = c[0]; prev.outY = c[1];
    const a = G().anchor(c[4], c[5]);
    a.inX = c[2]; a.inY = c[3];
    pts.push(a);
  }
  return [{ closed: true, points: pts }];
}

function ngonVerts(cx, cy, r, sides, rotDeg) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (rotDeg + i * 360 / sides) * DEG;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}
function starVerts(cx, cy, r1, r2, points, rotDeg) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const r = (i % 2 === 0) ? r1 : r2;
    const a = (rotDeg + i * 180 / points) * DEG;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

/* Round every corner of a closed polyline with circular fillets (one cubic per corner). */
function filletPolyline(verts, radius) {
  const n = verts.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const v = verts[i], A = verts[(i + n - 1) % n], B = verts[(i + 1) % n];
    const ux = A.x - v.x, uy = A.y - v.y, wx = B.x - v.x, wy = B.y - v.y;
    const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
    if (lu < 1e-9 || lw < 1e-9) { pts.push(G().anchor(v.x, v.y)); continue; }
    const nux = ux / lu, nuy = uy / lu, nwx = wx / lw, nwy = wy / lw;
    const alpha = Math.acos(clamp(nux * nwx + nuy * nwy, -1, 1));
    if (alpha < 0.01 || alpha > Math.PI - 0.01) { pts.push(G().anchor(v.x, v.y)); continue; }
    let t = radius / Math.tan(alpha / 2);
    t = Math.min(t, lu * 0.5, lw * 0.5);           /* keep adjacent fillets from overlapping */
    if (t < 1e-6) { pts.push(G().anchor(v.x, v.y)); continue; }
    const rEff = t * Math.tan(alpha / 2);
    const beta = Math.PI - alpha;                   /* arc angle */
    const hLen = (4 / 3) * Math.tan(beta / 4) * rEff;
    const p1 = { x: v.x + nux * t, y: v.y + nuy * t };
    const p2 = { x: v.x + nwx * t, y: v.y + nwy * t };
    const a1 = G().anchor(p1.x, p1.y);
    a1.outX = p1.x - nux * hLen; a1.outY = p1.y - nuy * hLen;
    const a2 = G().anchor(p2.x, p2.y);
    a2.inX = p2.x - nwx * hLen; a2.inY = p2.y - nwy * hLen;
    pts.push(a1, a2);
  }
  return { closed: true, points: pts };
}

function genPolygon(s) {
  const sides = clamp(Math.round(s.sides || 3), 3, 100);
  const verts = ngonVerts(s.cx || 0, s.cy || 0, Math.abs(s.r || 0), sides, rotationOf(s));
  const corner = Math.max(0, s.corner || 0);
  return [corner > 1e-6 ? filletPolyline(verts, corner) : G().polylineToSubpath(verts, true)];
}
function genStar(s) {
  const points = clamp(Math.round(s.points || 5), 3, 100);
  const verts = starVerts(s.cx || 0, s.cy || 0, Math.abs(s.r1 || 0), Math.abs(s.r2 || 0), points, rotationOf(s));
  const corner = Math.max(0, s.corner || 0);
  return [corner > 1e-6 ? filletPolyline(verts, corner) : G().polylineToSubpath(verts, true)];
}
function genLine(s) {
  return [G().polylineToSubpath([{ x: s.x1 || 0, y: s.y1 || 0 }, { x: s.x2 || 0, y: s.y2 || 0 }], false)];
}
/* quarter ellipse: horizontal tangent at (x1,y1), vertical tangent at (x2,y2) */
function genArc(s) {
  const p0 = { x: s.x1 || 0, y: s.y1 || 0 }, p1 = { x: s.x2 || 0, y: s.y2 || 0 };
  const vx = p1.x - p0.x, vy = p0.y - p1.y;
  const a0 = { x: p0.x, y: p0.y, inX: p0.x, inY: p0.y, outX: p0.x + KAPPA * vx, outY: p0.y };
  const a1 = { x: p1.x, y: p1.y, inX: p1.x, inY: p1.y + KAPPA * vy, outX: p1.x, outY: p1.y };
  return [{ closed: false, points: [a0, a1] }];
}
/* logarithmic spiral: quarter-turn arc segments with decaying radius */
function genSpiral(s) {
  const decay = clamp(isFinite(s.decay) ? s.decay : 0.8, 0.05, 0.99);
  const segments = clamp(Math.round(s.segments || 10), 2, 60);
  const radius = Math.abs(s.r || 0);
  const cx = s.cx || 0, cy = s.cy || 0;
  const angle = rotationOf(s);
  if (!(radius > 1e-6)) return [{ closed: false, points: [G().anchor(cx, cy)] }];
  const q = Math.pow(decay, 0.25);
  const cubics = [];
  let r = radius, a = angle;
  let px = cx + r * Math.cos(a * DEG), py = cy + r * Math.sin(a * DEG);
  const x0 = px, y0 = py;
  for (let i = 0; i < segments; i++) {
    const r2 = r * q, a2 = a + 90;
    const ex = cx + r2 * Math.cos(a2 * DEG), ey = cy + r2 * Math.sin(a2 * DEG);
    const rm = (r + r2) / 2;
    const segs = G().arcToCubics(px, py, rm, rm, 0, 0, 1, ex, ey);
    for (const c of segs) cubics.push(c);
    px = ex; py = ey; r = r2; a = a2;
  }
  const pts = [G().anchor(x0, y0)];
  for (const c of cubics) {
    const prev = pts[pts.length - 1];
    prev.outX = c[0]; prev.outY = c[1];
    const na = G().anchor(c[4], c[5]);
    na.inX = c[2]; na.inY = c[3];
    pts.push(na);
  }
  return [{ closed: false, points: pts }];
}

const GENERATORS = {
  rect: genRect, roundrect: genRect, ellipse: genEllipse,
  polygon: genPolygon, star: genStar, line: genLine, arc: genArc, spiral: genSpiral
};

function generate(shape) {
  if (!shape || !GENERATORS[shape.type]) return null;
  try { return GENERATORS[shape.type](shape); }
  catch (err) { console.error('[liveshapes] generate failed', err); return null; }
}
function regen(node) {
  if (!node || node.kind !== 'path' || !node.shape) return false;
  const sps = generate(node.shape);
  if (!sps) return false;
  node.subpaths = sps;
  return true;
}
function isLive(node) {
  return !!(node && node.kind === 'path' && node.shape && GENERATORS[node.shape.type]);
}

/* ============================== matrix absorption ============================== */
function classify(m) {
  const a = m[0], b = m[1], c = m[2], d = m[3];
  const mag = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d), 1e-12);
  const eps = mag * 1e-6;
  if (Math.abs(b) <= eps && Math.abs(c) <= eps) {
    if (Math.abs(a) <= eps || Math.abs(d) <= eps) return null;      /* degenerate */
    return { kind: 'scale', sx: a, sy: d };
  }
  if (Math.abs(a - d) <= eps && Math.abs(b + c) <= eps) {           /* rotation (x uniform scale) */
    const s = Math.hypot(a, b);
    if (s <= eps) return null;
    return { kind: 'sim', s, theta: Math.atan2(b, a) / DEG };
  }
  return null;
}

function absorbScale(s, sx, sy, ap) {
  const ax = Math.abs(sx), ay = Math.abs(sy);
  const uniformMag = near(ax, ay);
  switch (s.type) {
    case 'rect': case 'roundrect': {
      const rot = normDeg(rotationOf(s));
      if (Math.abs(rot) > 1e-9) {
        /* rotated footprint: only magnitude-uniform scales keep it a rotated rect */
        if (!uniformMag) return false;
        if (sx < 0 && sy < 0) setRotation(s, rot + 180);
        else if (sx < 0) { setRotation(s, -rot); swapRadii(s, 'h'); }
        else if (sy < 0) { setRotation(s, -rot); swapRadii(s, 'v'); }
        const c = ap((s.x || 0) + (s.w || 0) / 2, (s.y || 0) + (s.h || 0) / 2);
        const nw = Math.abs(s.w || 0) * ax, nh = Math.abs(s.h || 0) * ay;
        s.x = c.x - nw / 2; s.y = c.y - nh / 2; s.w = nw; s.h = nh;
        scaleRadii(s, ax);
        return true;
      }
      /* axis-aligned: any (non-degenerate) axis scale absorbs */
      const p = ap(s.x || 0, s.y || 0);
      const q = ap((s.x || 0) + (s.w || 0), (s.y || 0) + (s.h || 0));
      s.x = Math.min(p.x, q.x); s.y = Math.min(p.y, q.y);
      s.w = Math.abs(q.x - p.x); s.h = Math.abs(q.y - p.y);
      if (sx < 0 && sy < 0) { swapRadii(s, 'h'); swapRadii(s, 'v'); }
      else if (sx < 0) swapRadii(s, 'h');
      else if (sy < 0) swapRadii(s, 'v');
      scaleRadii(s, (ax + ay) / 2);
      return true;
    }
    case 'ellipse': {
      const c = ap(s.cx || 0, s.cy || 0);
      if (isFinite(s.pieStart) && isFinite(s.pieEnd) && (sx < 0 || sy < 0)) {
        const mapA = (deg) => Math.atan2((sy < 0 ? -1 : 1) * Math.sin(deg * DEG),
                                         (sx < 0 ? -1 : 1) * Math.cos(deg * DEG)) / DEG;
        const a0 = mapA(s.pieStart), a1 = mapA(s.pieEnd);
        if (sx * sy < 0) { s.pieStart = a1; s.pieEnd = a0; }  /* mirroring reverses the sweep */
        else { s.pieStart = a0; s.pieEnd = a1; }
      }
      s.cx = c.x; s.cy = c.y;
      s.rx = Math.abs(s.rx || 0) * ax;
      s.ry = Math.abs(s.ry || 0) * ay;
      return true;
    }
    case 'polygon': case 'star': case 'spiral': {
      if (!uniformMag) return false;                       /* stays regular only when uniform */
      if (s.type === 'spiral' && sx * sy < 0) return false; /* spirals are chiral */
      const c = ap(s.cx || 0, s.cy || 0);
      const rot = rotationOf(s);
      if (sx < 0 && sy < 0) setRotation(s, rot + 180);
      else if (sx < 0) setRotation(s, 180 - rot);
      else if (sy < 0) setRotation(s, -rot);
      s.cx = c.x; s.cy = c.y;
      if (s.type === 'polygon') { s.r = Math.abs(s.r || 0) * ax; if (s.corner) s.corner = Math.abs(s.corner) * ax; }
      else if (s.type === 'star') {
        s.r1 = Math.abs(s.r1 || 0) * ax; s.r2 = Math.abs(s.r2 || 0) * ax;
        if (s.corner) s.corner = Math.abs(s.corner) * ax;
      } else s.r = Math.abs(s.r || 0) * ax;
      return true;
    }
    case 'arc': {
      const p1 = ap(s.x1 || 0, s.y1 || 0), p2 = ap(s.x2 || 0, s.y2 || 0);
      s.x1 = p1.x; s.y1 = p1.y; s.x2 = p2.x; s.y2 = p2.y;
      return true;
    }
  }
  return false;
}

function absorbSimilarity(s, sc, theta, ap) {
  switch (s.type) {
    case 'rect': case 'roundrect': {
      const c = ap((s.x || 0) + (s.w || 0) / 2, (s.y || 0) + (s.h || 0) / 2);
      const nw = Math.abs(s.w || 0) * sc, nh = Math.abs(s.h || 0) * sc;
      s.x = c.x - nw / 2; s.y = c.y - nh / 2; s.w = nw; s.h = nh;
      scaleRadii(s, sc);
      setRotation(s, rotationOf(s) + theta);
      return true;
    }
    case 'ellipse': {
      /* only circles rotate parametrically; anything else bakes */
      if (!near(Math.abs(s.rx || 0), Math.abs(s.ry || 0))) return false;
      const c = ap(s.cx || 0, s.cy || 0);
      s.cx = c.x; s.cy = c.y;
      s.rx = Math.abs(s.rx || 0) * sc;
      s.ry = Math.abs(s.ry || 0) * sc;
      if (isFinite(s.pieStart)) s.pieStart = normDeg(s.pieStart + theta);
      if (isFinite(s.pieEnd)) s.pieEnd = normDeg(s.pieEnd + theta);
      return true;
    }
    case 'polygon': {
      const c = ap(s.cx || 0, s.cy || 0);
      s.cx = c.x; s.cy = c.y;
      s.r = Math.abs(s.r || 0) * sc;
      if (s.corner) s.corner = Math.abs(s.corner) * sc;
      setRotation(s, rotationOf(s) + theta);
      return true;
    }
    case 'star': {
      const c = ap(s.cx || 0, s.cy || 0);
      s.cx = c.x; s.cy = c.y;
      s.r1 = Math.abs(s.r1 || 0) * sc;
      s.r2 = Math.abs(s.r2 || 0) * sc;
      if (s.corner) s.corner = Math.abs(s.corner) * sc;
      setRotation(s, rotationOf(s) + theta);
      return true;
    }
    case 'spiral': {
      const c = ap(s.cx || 0, s.cy || 0);
      s.cx = c.x; s.cy = c.y;
      s.r = Math.abs(s.r || 0) * sc;
      setRotation(s, rotationOf(s) + theta);
      return true;
    }
  }
  return false;   /* arc: rotation breaks axis alignment -> bake */
}

function applyMatrix(node, m) {
  if (!node || !node.shape || !m) return false;
  const s = node.shape;
  if (!GENERATORS[s.type]) return false;
  const ap = (x, y) => G().apply(m, { x, y });

  /* lines survive ANY invertible affine map (incl. shear) */
  if (s.type === 'line') {
    const det = m[0] * m[3] - m[1] * m[2];
    if (!isFinite(det) || Math.abs(det) < 1e-12) return false;
    const p1 = ap(s.x1 || 0, s.y1 || 0), p2 = ap(s.x2 || 0, s.y2 || 0);
    s.x1 = p1.x; s.y1 = p1.y; s.x2 = p2.x; s.y2 = p2.y;
    regen(node);
    return true;
  }

  const k = classify(m);
  if (!k) return false;
  const ok = k.kind === 'scale' ? absorbScale(s, k.sx, k.sy, ap)
                                : absorbSimilarity(s, k.s, k.theta, ap);
  if (!ok) return false;
  regen(node);
  return true;
}

/* ============================== corners(node) ============================== */
function corners(node) {
  if (!isLive(node) || !CORNER_TYPES[node.shape.type]) return [];
  const s = node.shape;
  const out = [];
  if (s.type === 'rect' || s.type === 'roundrect') {
    let x = s.x || 0, y = s.y || 0, w = s.w || 0, h = s.h || 0;
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    const cx = x + w / 2, cy = y + h / 2;
    const rot = rotationOf(s);
    const R = rot ? G().rotation(rot, cx, cy) : null;
    const rr = radiiOf(s);
    const base = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; /* tl,tr,br,bl */
    base.forEach((p, i) => {
      const pt = R ? G().apply(R, p) : p;
      const dx = cx - pt.x, dy = cy - pt.y;
      const L = Math.hypot(dx, dy) || 1;
      out.push({ index: i, x: pt.x, y: pt.y, dirX: dx / L, dirY: dy / L, radius: rr[i], max: Math.min(w, h) / 2, shapeType: s.type });
    });
  } else {
    const cx = s.cx || 0, cy = s.cy || 0;
    let verts, rmax;
    if (s.type === 'polygon') {
      const sides = clamp(Math.round(s.sides || 3), 3, 100);
      rmax = Math.abs(s.r || 0);
      verts = ngonVerts(cx, cy, rmax, sides, rotationOf(s));
    } else {
      const points = clamp(Math.round(s.points || 5), 3, 100);
      rmax = Math.abs(s.r1 || 0);
      verts = starVerts(cx, cy, rmax, Math.abs(s.r2 || 0), points, rotationOf(s))
        .filter((_, i) => i % 2 === 0);   /* widgets on the outer points only */
    }
    const cur = Math.max(0, s.corner || 0);
    verts.forEach((p, i) => {
      const dx = cx - p.x, dy = cy - p.y;
      const L = Math.hypot(dx, dy) || 1;
      out.push({ index: i, x: p.x, y: p.y, dirX: dx / L, dirY: dy / L, radius: cur, max: rmax, shapeType: s.type });
    });
  }
  return out;
}

/* ============================== install AI.liveShapes ============================== */
AI.liveShapes = { applyMatrix, regen, corners, generate, isLive };

/* ============================== corner widgets (overlay + interceptor) ============================== */
let widgetG = null;        /* own <g>, sibling of overlayDoc -> survives core overlay wipes */
let widgetCache = null;    /* { nodeId, widgets:[{x,y,corner}] } from the last draw */
let cornerDrag = null;

function eligibleNode() {
  const tid = AI.tools.activeId();
  if (tid !== 'select' && tid !== 'direct') return null;
  if (!AI.selection || AI.selection.count() !== 1) return null;
  const node = AI.selection.get()[0];
  if (!node || node.kind !== 'path' || !node.shape || !CORNER_TYPES[node.shape.type]) return null;
  if (!GENERATORS[node.shape.type]) return null;
  return node;
}

function ensureGroup() {
  if (widgetG && widgetG.parentNode) return widgetG;
  const host = AI.canvas && AI.canvas.overlayDoc;
  if (!host || !host.parentNode) return null;
  widgetG = AI.util.svgEl('g', { class: 'ai-corner-widgets', 'pointer-events': 'none' });
  host.parentNode.insertBefore(widgetG, host.nextSibling);
  return widgetG;
}

function widgetPos(c, z) {
  /* parked just inside the corner, sliding inward as the radius grows */
  const inset = clamp(c.radius + 12 / z, 12 / z, Math.max(12 / z, c.max * 0.95));
  return { x: c.x + c.dirX * inset, y: c.y + c.dirY * inset };
}

function drawWidgets() {
  const node = cornerDrag ? AI.model.byId(cornerDrag.nodeId) : eligibleNode();
  if (!node || (AI.state.prefs && AI.state.prefs.hideEdges)) {
    widgetCache = null;
    if (widgetG && widgetG.firstChild) widgetG.textContent = '';
    return;
  }
  const g = ensureGroup();
  if (!g) return;
  g.textContent = '';
  const z = AI.canvas.zoom || 1;
  const cache = { nodeId: node.id, widgets: [] };
  for (const c of corners(node)) {
    const p = widgetPos(c, z);
    g.append(
      AI.util.svgEl('circle', { cx: p.x, cy: p.y, r: 3.6 / z, fill: '#ffffff', stroke: '#3f8ae0', 'stroke-width': 1.1 / z }),
      AI.util.svgEl('circle', { cx: p.x, cy: p.y, r: 1.1 / z, fill: '#3f8ae0' })
    );
    cache.widgets.push({ x: p.x, y: p.y, corner: c });
  }
  widgetCache = cache;
}

AI.on('selection:changed', drawWidgets);
AI.on('view:changed', drawWidgets);
AI.on('canvas:rendered', drawWidgets);
AI.on('tool:changed', drawWidgets);

function startCornerDrag(node, wgt, e, pt) {
  const c = wgt.corner;
  const s = node.shape;
  const perCorner = !!e.altKey && (s.type === 'rect' || s.type === 'roundrect');
  const proj0 = (pt.x - c.x) * c.dirX + (pt.y - c.y) * c.dirY;
  cornerDrag = {
    nodeId: node.id,
    shapeType: s.type,
    index: c.index,
    perCorner,
    grabOff: proj0 - c.radius,
    corner: { x: c.x, y: c.y, dirX: c.dirX, dirY: c.dirY, max: c.max },
    before: {
      r: s.r,
      radii: Array.isArray(s.radii) ? s.radii.slice() : null,
      corner: s.corner
    },
    changed: false
  };
  window.addEventListener('keydown', onCornerKey, true);
  AI.ui.hint('Corner Radius: ' + AI.util.fmt(c.radius, 2) + ' px — drag toward center' +
    (perCorner ? ' (this corner only)' : ''));
}

function moveCornerDrag(pt) {
  const d = cornerDrag;
  const node = AI.model.byId(d.nodeId);
  if (!node || !node.shape || node.shape.type !== d.shapeType) { cancelCornerDrag(false); return; }
  const c = d.corner;
  const proj = (pt.x - c.x) * c.dirX + (pt.y - c.y) * c.dirY;
  const r = clamp(proj - d.grabOff, 0, c.max);
  const s = node.shape;
  if (s.type === 'rect' || s.type === 'roundrect') {
    if (d.perCorner) {
      const rr = radiiOf(s);
      if (nearVal(rr[d.index], r)) return;
      rr[d.index] = r;
      s.radii = rr;
    } else {
      const rr = radiiOf(s);
      if (nearVal(rr[0], r) && nearVal(rr[1], r) && nearVal(rr[2], r) && nearVal(rr[3], r)) return;
      s.r = r;
      if (s.radii) delete s.radii;
    }
  } else {
    if (nearVal(s.corner, r)) return;
    s.corner = r;
  }
  d.changed = true;
  regen(node);
  AI.model.touch();
  AI.ui.hint('Corner Radius: ' + AI.util.fmt(r, 2) + ' px' +
    (d.perCorner ? ' (' + ['TL', 'TR', 'BR', 'BL'][d.index] + ')' : ''));
}

function endCornerDrag() {
  const d = cornerDrag;
  cornerDrag = null;
  window.removeEventListener('keydown', onCornerKey, true);
  AI.ui.hint('');
  if (d && d.changed) AI.commit('Corner Radius');
}

function cancelCornerDrag(restore) {
  const d = cornerDrag;
  if (!d) return;
  cornerDrag = null;
  window.removeEventListener('keydown', onCornerKey, true);
  AI.ui.hint('');
  if (restore && d.changed) {
    const node = AI.model.byId(d.nodeId);
    if (node && node.shape && node.shape.type === d.shapeType) {
      const s = node.shape;
      if (d.before.radii) s.radii = d.before.radii; else delete s.radii;
      if (d.before.r !== undefined) s.r = d.before.r; else delete s.r;
      if (d.before.corner !== undefined) s.corner = d.before.corner; else delete s.corner;
      regen(node);
      AI.model.touch();
    }
  }
}

function onCornerKey(e) {
  if (e.key === 'Escape' && cornerDrag) {
    e.preventDefault();
    e.stopPropagation();
    cancelCornerDrag(true);
  }
}

AI.canvas.interceptors.push(function (phase, e, pt) {
  if (cornerDrag) {
    if (phase === 'move') { moveCornerDrag(pt); return true; }
    if (phase === 'up') { endCornerDrag(); return true; }
    return true;
  }
  if (phase !== 'down' && phase !== 'hover') return false;            /* cheap bail */
  if (!widgetCache || !widgetCache.widgets.length) return false;      /* cheap bail: nothing drawn */
  const z = AI.canvas.zoom || 1;
  const tol = 5 / z;
  let hitW = null;
  for (const w of widgetCache.widgets) {
    if (Math.hypot(pt.x - w.x, pt.y - w.y) <= tol) { hitW = w; break; }
  }
  if (phase === 'hover') {
    if (!hitW) return false;
    AI.canvas.setCursor('crosshair');
    AI.ui.hint('Drag toward the center to round corners' +
      ((hitW.corner.shapeType === 'rect' || hitW.corner.shapeType === 'roundrect') ? ' (Alt: this corner only)' : ''));
    return true;
  }
  if (!hitW) return false;
  const node = eligibleNode();                                        /* re-validate against live state */
  if (!node || node.id !== widgetCache.nodeId) return false;
  startCornerDrag(node, hitW, e, pt);
  return true;
});

/* ============================== Shape Properties panel ============================== */
(function () {
  const el = (t, a, ...ch) => AI.util.el(t, a, ...ch);
  let bodyEl = null, fieldsWrap = null, emptyMsg = null, convertBtn = null, typeLabel = null;
  let fields = [];      /* {widget, get} */
  let curKey = null;
  let liveDirty = false;

  function selInfo() {
    if (!AI.doc || AI.selection.count() !== 1) return null;
    const node = AI.selection.get()[0];
    return isLive(node) ? node : null;
  }

  function applyEdit(nodeId, type, label, live, fn) {
    const node = AI.model.byId(nodeId);
    if (!node || node.kind !== 'path' || !node.shape || node.shape.type !== type) return;
    const changed = fn(node.shape) !== false;
    if (changed) {
      regen(node);
      AI.model.touch();
      if (live) liveDirty = true;
    }
    if (!live && (changed || liveDirty)) {
      AI.commit(label);
      liveDirty = false;
    }
  }

  function setSize(s, key, v) {
    v = Math.max(0, isFinite(v) ? v : 0);
    if (nearVal(Math.abs(s[key] || 0), v)) return false;
    if (key === 'w') { const cx = (s.x || 0) + (s.w || 0) / 2; s.x = cx - v / 2; s.w = v; }
    else { const cy = (s.y || 0) + (s.h || 0) / 2; s.y = cy - v / 2; s.h = v; }
  }
  function setDiameter(s, key, v) {
    v = Math.max(0, isFinite(v) ? v : 0) / 2;
    if (nearVal(Math.abs(s[key] || 0), v)) return false;
    s[key] = v;
  }
  function setCornerRadius(s, i, v) {
    v = Math.max(0, v);
    const rr = radiiOf(s);
    if (nearVal(rr[i], v)) return false;
    rr[i] = v;
    s.radii = rr;
  }
  function setRot(s, v) {
    if (nearVal(rotationOf(s), v)) return false;
    setRotation(s, v);
  }
  function setNum(s, key, v, lo, hi, round) {
    v = clamp(isFinite(v) ? v : (lo || 0), lo === undefined ? -Infinity : lo, hi === undefined ? Infinity : hi);
    if (round) v = Math.round(v);
    if (nearVal(s[key], v)) return false;
    s[key] = v;
  }

  function defsFor(s) {
    const t = s.type;
    if (t === 'rect' || t === 'roundrect') {
      return [
        { label: 'W', unit: 'px', min: 0, get: sh => Math.abs(sh.w || 0), set: (sh, v) => setSize(sh, 'w', v), commit: 'Shape Size' },
        { label: 'H', unit: 'px', min: 0, get: sh => Math.abs(sh.h || 0), set: (sh, v) => setSize(sh, 'h', v), commit: 'Shape Size' },
        { label: '∠', unit: '°', get: sh => rotationOf(sh), set: setRot, commit: 'Rotate Shape' },
        {
          label: 'R', unit: 'px', min: 0,
          get: sh => Math.max.apply(null, radiiOf(sh)),
          set: (sh, v) => {
            v = Math.max(0, v);
            const rr = radiiOf(sh);
            if (rr.every(r => nearVal(r, v))) return false;
            sh.r = v;
            if (sh.radii) delete sh.radii;
          },
          commit: 'Corner Radius'
        },
        { label: 'TL', unit: 'px', min: 0, get: sh => radiiOf(sh)[0], set: (sh, v) => setCornerRadius(sh, 0, v), commit: 'Corner Radius' },
        { label: 'TR', unit: 'px', min: 0, get: sh => radiiOf(sh)[1], set: (sh, v) => setCornerRadius(sh, 1, v), commit: 'Corner Radius' },
        { label: 'BL', unit: 'px', min: 0, get: sh => radiiOf(sh)[3], set: (sh, v) => setCornerRadius(sh, 3, v), commit: 'Corner Radius' },
        { label: 'BR', unit: 'px', min: 0, get: sh => radiiOf(sh)[2], set: (sh, v) => setCornerRadius(sh, 2, v), commit: 'Corner Radius' }
      ];
    }
    if (t === 'ellipse') {
      return [
        { label: 'W', unit: 'px', min: 0, get: sh => Math.abs(sh.rx || 0) * 2, set: (sh, v) => setDiameter(sh, 'rx', v), commit: 'Shape Size' },
        { label: 'H', unit: 'px', min: 0, get: sh => Math.abs(sh.ry || 0) * 2, set: (sh, v) => setDiameter(sh, 'ry', v), commit: 'Shape Size' },
        {
          label: 'Pie', unit: '°', get: sh => isFinite(sh.pieStart) ? sh.pieStart : 0,
          set: (sh, v) => {
            if (isFinite(sh.pieStart) && nearVal(sh.pieStart, v)) return false;
            sh.pieStart = v;
            if (!isFinite(sh.pieEnd)) sh.pieEnd = 0;
          },
          commit: 'Pie Angles'
        },
        {
          label: 'End', unit: '°', get: sh => isFinite(sh.pieEnd) ? sh.pieEnd : 0,
          set: (sh, v) => {
            if (isFinite(sh.pieEnd) && nearVal(sh.pieEnd, v)) return false;
            sh.pieEnd = v;
            if (!isFinite(sh.pieStart)) sh.pieStart = 0;
          },
          commit: 'Pie Angles'
        }
      ];
    }
    if (t === 'polygon') {
      return [
        { label: 'R', unit: 'px', min: 0, get: sh => Math.abs(sh.r || 0), set: (sh, v) => setNum(sh, 'r', Math.max(0, v)), commit: 'Shape Size' },
        { label: 'Sides', min: 3, max: 100, step: 1, get: sh => clamp(Math.round(sh.sides || 3), 3, 100), set: (sh, v) => setNum(sh, 'sides', v, 3, 100, true), commit: 'Polygon Sides' },
        { label: 'Rc', unit: 'px', min: 0, get: sh => Math.max(0, sh.corner || 0), set: (sh, v) => setNum(sh, 'corner', Math.max(0, v)), commit: 'Corner Radius' },
        { label: '∠', unit: '°', get: sh => rotationOf(sh), set: setRot, commit: 'Rotate Shape' }
      ];
    }
    if (t === 'star') {
      return [
        { label: 'R', unit: 'px', min: 0, get: sh => Math.abs(sh.r1 || 0),
          set: (sh, v) => {
            v = Math.max(0, v);
            if (nearVal(Math.abs(sh.r1 || 0), v)) return false;
            const ratio = Math.abs(sh.r1 || 0) > 1e-9 ? Math.abs(sh.r2 || 0) / Math.abs(sh.r1) : 0.5;
            sh.r1 = v; sh.r2 = v * ratio;
          }, commit: 'Shape Size' },
        { label: 'Ratio', unit: '%', min: 1, max: 100,
          get: sh => Math.abs(sh.r1 || 0) > 1e-9 ? Math.round(Math.abs(sh.r2 || 0) / Math.abs(sh.r1) * 10000) / 100 : 50,
          set: (sh, v) => {
            const r2 = Math.abs(sh.r1 || 0) * clamp(v, 1, 100) / 100;
            if (nearVal(Math.abs(sh.r2 || 0), r2)) return false;
            sh.r2 = r2;
          }, commit: 'Star Ratio' },
        { label: 'Pts', min: 3, max: 100, step: 1, get: sh => clamp(Math.round(sh.points || 5), 3, 100), set: (sh, v) => setNum(sh, 'points', v, 3, 100, true), commit: 'Star Points' },
        { label: 'Rc', unit: 'px', min: 0, get: sh => Math.max(0, sh.corner || 0), set: (sh, v) => setNum(sh, 'corner', Math.max(0, v)), commit: 'Corner Radius' },
        { label: '∠', unit: '°', get: sh => rotationOf(sh), set: setRot, commit: 'Rotate Shape' }
      ];
    }
    if (t === 'line' || t === 'arc') {
      return [
        { label: 'X1', unit: 'px', get: sh => sh.x1 || 0, set: (sh, v) => setNum(sh, 'x1', v), commit: 'Edit Shape' },
        { label: 'Y1', unit: 'px', get: sh => sh.y1 || 0, set: (sh, v) => setNum(sh, 'y1', v), commit: 'Edit Shape' },
        { label: 'X2', unit: 'px', get: sh => sh.x2 || 0, set: (sh, v) => setNum(sh, 'x2', v), commit: 'Edit Shape' },
        { label: 'Y2', unit: 'px', get: sh => sh.y2 || 0, set: (sh, v) => setNum(sh, 'y2', v), commit: 'Edit Shape' }
      ];
    }
    if (t === 'spiral') {
      return [
        { label: 'R', unit: 'px', min: 0, get: sh => Math.abs(sh.r || 0), set: (sh, v) => setNum(sh, 'r', Math.max(0, v)), commit: 'Shape Size' },
        { label: 'Decay', unit: '%', min: 5, max: 99,
          get: sh => Math.round(clamp(isFinite(sh.decay) ? sh.decay : 0.8, 0.05, 0.99) * 100),
          set: (sh, v) => {
            const d = clamp(v, 5, 99) / 100;
            if (nearVal(sh.decay, d)) return false;
            sh.decay = d;
          }, commit: 'Spiral Decay' },
        { label: 'Segs', min: 2, max: 60, step: 1, get: sh => clamp(Math.round(sh.segments || 10), 2, 60), set: (sh, v) => setNum(sh, 'segments', v, 2, 60, true), commit: 'Spiral Segments' },
        { label: '∠', unit: '°', get: sh => rotationOf(sh), set: setRot, commit: 'Rotate Shape' }
      ];
    }
    return [];
  }

  const TYPE_NAMES = {
    rect: 'Rectangle', roundrect: 'Rounded Rectangle', ellipse: 'Ellipse', polygon: 'Polygon',
    star: 'Star', line: 'Line', arc: 'Arc', spiral: 'Spiral'
  };

  function buildFields(node) {
    fieldsWrap.textContent = '';
    fields = [];
    const s = node.shape;
    const type = s.type;
    typeLabel.textContent = TYPE_NAMES[type] || type;
    let row = null;
    for (const def of defsFor(s)) {
      if (!row || row.childElementCount >= 2) {
        row = el('div', { class: 'ai-row' });
        fieldsWrap.append(row);
      }
      const widget = AI.ui.numInput({
        label: def.label, value: def.get(s),
        min: def.min, max: def.max, step: def.step || 1,
        unit: def.unit, width: 52,
        onChange: (v, o) => applyEdit(node.id, type, def.commit || 'Shape Properties', !!(o && o.live), sh => def.set(sh, v))
      });
      fields.push({ widget, get: def.get });
      row.append(widget);
    }
  }

  function refresh() {
    if (!bodyEl) return;
    const node = selInfo();
    if (!node) {
      curKey = null;
      fields = [];
      fieldsWrap.textContent = '';
      typeLabel.textContent = '';
      emptyMsg.style.display = '';
      convertBtn.disabled = true;
      return;
    }
    emptyMsg.style.display = 'none';
    convertBtn.disabled = false;
    const key = node.id + '|' + node.shape.type;
    if (key !== curKey) {
      curKey = key;
      buildFields(node);
      return;
    }
    for (const f of fields) {
      if (document.activeElement === f.widget.input) continue;   /* don't clobber typing */
      f.widget.setValue(f.get(node.shape));
    }
  }

  AI.panels.register({
    id: 'shapeprops', title: 'Shape Properties', order: 515, open: false,
    build(body) {
      bodyEl = body;
      typeLabel = el('div', { class: 'ai-label', style: { marginBottom: '4px' } }, '');
      emptyMsg = el('div', { class: 'ai-label', style: { padding: '2px 0' } }, 'Select one live shape to edit its parameters.');
      fieldsWrap = el('div', {});
      convertBtn = el('button', { class: 'ai-btn small', disabled: 'disabled' }, 'Convert to Path');
      convertBtn.addEventListener('click', () => {
        const node = selInfo();
        if (!node) return;
        node.shape = null;
        AI.model.touch();
        AI.commit('Convert to Path');
      });
      body.append(typeLabel, emptyMsg, fieldsWrap, el('div', { class: 'ai-row', style: { marginTop: '6px' } }, convertBtn));
      refresh();
    },
    refresh
  });

  /* Object > Shape > Convert to Path (drops the live-shape meta on the whole selection) */
  AI.commands.register({
    id: 'shape.convertToPath',
    title: 'Convert to Path',
    menu: 'Object/Shape',
    order: 100,
    enabled: () => {
      let found = false;
      for (const n of AI.selection.get()) {
        if (isLive(n)) { found = true; break; }
        if (n.children) {
          AI.model.walk(c => { if (isLive(c)) { found = true; return false; } }, n);
          if (found) break;
        }
      }
      return found;
    },
    run() {
      let count = 0;
      for (const n of AI.selection.get()) {
        if (n.kind === 'path' && n.shape) { n.shape = null; count++; }
        else if (n.children) {
          AI.model.walk(c => { if (c.kind === 'path' && c.shape) { c.shape = null; count++; } }, n);
        }
      }
      if (count) {
        AI.model.touch();
        AI.commit('Convert to Path');
      }
    }
  });
})();

})();
