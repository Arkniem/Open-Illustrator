/* Adoby Illistrator — geometry: matrices, beziers, subpaths, path-d parsing, curve fitting.
   Subpath: {closed:bool, points:[Anchor]}   Anchor: {x,y,inX,inY,outX,outY} (handles absolute).
   A handle equal to the anchor position means "no handle" (straight). */
(function () {
'use strict';
const G = AI.geom = {};

/* ============================== matrices [a,b,c,d,e,f] ============================== */
G.mat = (a, b, c, d, e, f) => [a === undefined ? 1 : a, b || 0, c || 0, d === undefined ? 1 : d, e || 0, f || 0];
G.mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
];
G.inv = (m) => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return G.mat();
  return [
    m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det
  ];
};
G.apply = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
G.translation = (tx, ty) => [1, 0, 0, 1, tx, ty];
G.scaling = (sx, sy, cx, cy) => {
  cx = cx || 0; cy = cy || 0;
  return [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
};
G.rotation = (deg, cx, cy) => {
  cx = cx || 0; cy = cy || 0;
  const r = deg * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
};
G.shearing = (shxDeg, shyDeg, cx, cy) => {
  cx = cx || 0; cy = cy || 0;
  const shx = Math.tan((shxDeg || 0) * Math.PI / 180), shy = Math.tan((shyDeg || 0) * Math.PI / 180);
  return [1, shy, shx, 1, -shx * cy, -shy * cx];
};
G.matToSvg = (m) => 'matrix(' + m.map(v => AI.util.fmt(v, 5)).join(' ') + ')';
G.decompose = (m) => {
  const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
  return { sx, sy, rotation: Math.atan2(m[1], m[0]) * 180 / Math.PI, tx: m[4], ty: m[5] };
};

/* ============================== scalars / points ============================== */
G.dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
G.lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
G.angleDeg = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
G.norm = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };

/* ============================== anchors & bounds ============================== */
G.anchor = (x, y) => ({ x, y, inX: x, inY: y, outX: x, outY: y });
G.hasOut = (a) => a.outX !== a.x || a.outY !== a.y;
G.hasIn = (a) => a.inX !== a.x || a.inY !== a.y;
/* cubic control points for the segment from anchor a to anchor b */
G.segCubic = (a, b) => [{ x: a.x, y: a.y }, { x: a.outX, y: a.outY }, { x: b.inX, y: b.inY }, { x: b.x, y: b.y }];
G.segIsLine = (a, b) => !G.hasOut(a) && !G.hasIn(b);

G.pointsBounds = (pts) => {
  if (!pts || !pts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
G.boundsUnion = (a, b) => {
  if (!a) return b; if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
G.boundsInflate = (b, d) => b ? { x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d } : null;
G.boundsIntersect = (a, b) => !!a && !!b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
G.boundsContain = (a, b) => !!a && !!b && b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
G.pointInBounds = (p, b) => !!b && p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h;

/* ============================== cubic beziers (c = [p0,p1,p2,p3]) ============================== */
G.evalCubic = (c, t) => {
  const u = 1 - t;
  const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
  return {
    x: w0 * c[0].x + w1 * c[1].x + w2 * c[2].x + w3 * c[3].x,
    y: w0 * c[0].y + w1 * c[1].y + w2 * c[2].y + w3 * c[3].y
  };
};
G.cubicTangent = (c, t) => {
  const u = 1 - t;
  return {
    x: 3 * u * u * (c[1].x - c[0].x) + 6 * u * t * (c[2].x - c[1].x) + 3 * t * t * (c[3].x - c[2].x),
    y: 3 * u * u * (c[1].y - c[0].y) + 6 * u * t * (c[2].y - c[1].y) + 3 * t * t * (c[3].y - c[2].y)
  };
};
G.splitCubic = (c, t) => {
  const p01 = G.lerp(c[0], c[1], t), p12 = G.lerp(c[1], c[2], t), p23 = G.lerp(c[2], c[3], t);
  const p012 = G.lerp(p01, p12, t), p123 = G.lerp(p12, p23, t);
  const p = G.lerp(p012, p123, t);
  return [[c[0], p01, p012, p], [p, p123, p23, c[3]]];
};
G.cubicBounds = (c) => {
  const pts = [c[0], c[3]];
  for (const axis of ['x', 'y']) {
    const a = -c[0][axis] + 3 * c[1][axis] - 3 * c[2][axis] + c[3][axis];
    const b = 2 * (c[0][axis] - 2 * c[1][axis] + c[2][axis]);
    const cc = c[1][axis] - c[0][axis];
    let roots = [];
    if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) roots = [-cc / b]; }
    else {
      const disc = b * b - 4 * a * cc;
      if (disc >= 0) { const s = Math.sqrt(disc); roots = [(-b + s) / (2 * a), (-b - s) / (2 * a)]; }
    }
    for (const t of roots) if (t > 0 && t < 1) pts.push(G.evalCubic(c, t));
  }
  return G.pointsBounds(pts);
};
G.cubicLength = (c, steps) => {
  const n = steps || 16;
  let len = 0, prev = c[0];
  for (let i = 1; i <= n; i++) { const p = G.evalCubic(c, i / n); len += G.dist(prev, p); prev = p; }
  return len;
};

/* ============================== subpath ops ============================== */
G.subpathSegments = (sp) => {
  const segs = [];
  const pts = sp.points;
  for (let i = 0; i + 1 < pts.length; i++) segs.push({ i, a: pts[i], b: pts[i + 1] });
  if (sp.closed && pts.length > 1) segs.push({ i: pts.length - 1, a: pts[pts.length - 1], b: pts[0] });
  return segs;
};
G.flattenSubpath = (sp, tol) => {
  tol = tol || 0.25;
  const out = [];
  const pts = sp.points;
  if (!pts.length) return out;
  out.push({ x: pts[0].x, y: pts[0].y });
  const flat = (c, depth) => {
    /* flat enough if control points are within tol of the chord */
    const d1 = Math.abs((c[1].x - c[3].x) * (c[0].y - c[3].y) - (c[1].y - c[3].y) * (c[0].x - c[3].x));
    const d2 = Math.abs((c[2].x - c[3].x) * (c[0].y - c[3].y) - (c[2].y - c[3].y) * (c[0].x - c[3].x));
    const chord = G.dist(c[0], c[3]) || 1e-9;
    if (depth > 16 || (d1 + d2) / chord < tol) { out.push({ x: c[3].x, y: c[3].y }); return; }
    const [l, r] = G.splitCubic(c, 0.5);
    flat(l, depth + 1); flat(r, depth + 1);
  };
  for (const s of G.subpathSegments(sp)) {
    if (G.segIsLine(s.a, s.b)) out.push({ x: s.b.x, y: s.b.y });
    else flat(G.segCubic(s.a, s.b), 0);
  }
  return out;
};
G.flattenSubpaths = (sps, tol) => (sps || []).map(sp => G.flattenSubpath(sp, tol));
G.subpathBounds = (sp) => {
  let b = null;
  for (const s of G.subpathSegments(sp)) {
    const sb = G.segIsLine(s.a, s.b)
      ? G.pointsBounds([{ x: s.a.x, y: s.a.y }, { x: s.b.x, y: s.b.y }])
      : G.cubicBounds(G.segCubic(s.a, s.b));
    b = G.boundsUnion(b, sb);
  }
  if (!b && sp.points.length === 1) b = { x: sp.points[0].x, y: sp.points[0].y, w: 0, h: 0 };
  return b;
};
G.subpathsBounds = (sps) => {
  let b = null;
  for (const sp of sps || []) b = G.boundsUnion(b, G.subpathBounds(sp));
  return b;
};
G.transformSubpaths = (sps, m) => {
  for (const sp of sps || []) for (const p of sp.points) {
    const a = G.apply(m, { x: p.x, y: p.y }), i = G.apply(m, { x: p.inX, y: p.inY }), o = G.apply(m, { x: p.outX, y: p.outY });
    p.x = a.x; p.y = a.y; p.inX = i.x; p.inY = i.y; p.outX = o.x; p.outY = o.y;
  }
  return sps;
};
G.reverseSubpath = (sp) => {
  sp.points.reverse();
  for (const p of sp.points) {
    const ix = p.inX, iy = p.inY;
    p.inX = p.outX; p.inY = p.outY; p.outX = ix; p.outY = iy;
  }
  return sp;
};

/* point-in-path via flattened winding */
G.pointInSubpaths = (pt, sps, fillRule) => {
  let winding = 0, crossings = 0;
  for (const sp of sps || []) {
    const poly = G.flattenSubpath(sp, 0.5);
    if (poly.length < 2) continue;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      if ((a.y <= pt.y && b.y > pt.y) || (b.y <= pt.y && a.y > pt.y)) {
        const x = a.x + (pt.y - a.y) / (b.y - a.y) * (b.x - a.x);
        if (x > pt.x) { crossings++; winding += (b.y > a.y) ? 1 : -1; }
      }
    }
  }
  return fillRule === 'evenodd' ? (crossings % 2) === 1 : winding !== 0;
};

/* nearest point on subpaths -> {dist, sp, seg, t, point} | null
   seg is the index of the starting anchor of the segment */
G.nearestOnSubpaths = (pt, sps) => {
  let best = null;
  (sps || []).forEach((sp, spi) => {
    for (const s of G.subpathSegments(sp)) {
      if (G.segIsLine(s.a, s.b)) {
        const ax = s.a.x, ay = s.a.y, bx = s.b.x, by = s.b.y;
        const dx = bx - ax, dy = by - ay;
        const l2 = dx * dx + dy * dy;
        let t = l2 ? ((pt.x - ax) * dx + (pt.y - ay) * dy) / l2 : 0;
        t = AI.util.clamp(t, 0, 1);
        const p = { x: ax + dx * t, y: ay + dy * t };
        const d = G.dist(pt, p);
        if (!best || d < best.dist) best = { dist: d, sp: spi, seg: s.i, t, point: p };
      } else {
        const c = G.segCubic(s.a, s.b);
        let bt = 0, bd = Infinity;
        for (let i = 0; i <= 24; i++) {
          const t = i / 24, d = G.dist(pt, G.evalCubic(c, t));
          if (d < bd) { bd = d; bt = t; }
        }
        let lo = Math.max(0, bt - 1 / 24), hi = Math.min(1, bt + 1 / 24);
        for (let k = 0; k < 24; k++) {
          const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
          if (G.dist(pt, G.evalCubic(c, m1)) < G.dist(pt, G.evalCubic(c, m2))) hi = m2; else lo = m1;
        }
        const t = (lo + hi) / 2, p = G.evalCubic(c, t), d = G.dist(pt, p);
        if (!best || d < best.dist) best = { dist: d, sp: spi, seg: s.i, t, point: p };
      }
    }
  });
  return best;
};

/* insert an anchor mid-segment preserving the curve shape; returns index of the new anchor */
G.insertAnchor = (sp, segIndex, t) => {
  const pts = sp.points;
  const a = pts[segIndex];
  const bIndex = (segIndex + 1) % pts.length;
  const b = pts[bIndex];
  const [l, r] = G.splitCubic(G.segCubic(a, b), t);
  const na = { x: l[3].x, y: l[3].y, inX: l[2].x, inY: l[2].y, outX: r[1].x, outY: r[1].y };
  a.outX = l[1].x; a.outY = l[1].y;
  b.inX = r[2].x; b.inY = r[2].y;
  const insertAt = segIndex + 1;
  pts.splice(insertAt, 0, na);
  return insertAt;
};

/* ============================== shape helpers ============================== */
const K = 0.5522847498307936;
G.rectSubpath = (x, y, w, h) => ({
  closed: true,
  points: [G.anchor(x, y), G.anchor(x + w, y), G.anchor(x + w, y + h), G.anchor(x, y + h)]
});
G.ellipseSubpath = (cx, cy, rx, ry) => {
  const kx = rx * K, ky = ry * K;
  const p = (x, y, inX, inY, outX, outY) => ({ x, y, inX, inY, outX, outY });
  return {
    closed: true,
    points: [
      p(cx + rx, cy, cx + rx, cy - ky, cx + rx, cy + ky),
      p(cx, cy + ry, cx + kx, cy + ry, cx - kx, cy + ry),
      p(cx - rx, cy, cx - rx, cy + ky, cx - rx, cy - ky),
      p(cx, cy - ry, cx - kx, cy - ry, cx + kx, cy - ry)
    ]
  };
};
G.roundedRectSubpath = (x, y, w, h, r) => {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  if (r <= 0) return G.rectSubpath(x, y, w, h);
  const k = r * (1 - K);
  const p = (px, py, inX, inY, outX, outY) => ({ x: px, y: py, inX, inY, outX, outY });
  return {
    closed: true,
    points: [
      p(x + r, y, x + k, y, x + r, y),
      p(x + w - r, y, x + w - r, y, x + w - k, y),
      p(x + w, y + r, x + w, y + k, x + w, y + r),
      p(x + w, y + h - r, x + w, y + h - r, x + w, y + h - k),
      p(x + w - r, y + h, x + w - k, y + h, x + w - r, y + h),
      p(x + r, y + h, x + r, y + h, x + k, y + h),
      p(x, y + h - r, x, y + h - k, x, y + h - r),
      p(x, y + r, x, y + r, x, y + k)
    ]
  };
};
G.polylineToSubpath = (points, closed) => ({
  closed: !!closed,
  points: (points || []).map(p => G.anchor(p.x, p.y))
});

/* Ramer–Douglas–Peucker */
G.rdp = (points, epsilon) => {
  if (!points || points.length < 3) return (points || []).slice();
  const dPerp = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (!l) return G.dist(p, a);
    return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / l;
  };
  const rec = (pts) => {
    if (pts.length < 3) return pts;
    let maxD = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = dPerp(pts[i], pts[0], pts[pts.length - 1]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD <= epsilon) return [pts[0], pts[pts.length - 1]];
    const left = rec(pts.slice(0, idx + 1)), right = rec(pts.slice(idx));
    return left.slice(0, -1).concat(right);
  };
  return rec(points);
};

/* ============================== curve fitting (Schneider) ==============================
   fitCurve(points, maxError) -> open Subpath approximating the polyline */
G.fitCurve = (points, maxError) => {
  /* dedupe */
  const pts = [];
  for (const p of points || []) {
    if (!pts.length || G.dist(pts[pts.length - 1], p) > 1e-6) pts.push({ x: p.x, y: p.y });
  }
  if (pts.length < 2) return null;
  if (pts.length === 2) return G.polylineToSubpath(pts, false);
  maxError = maxError || 4;

  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const mulS = (a, s) => ({ x: a.x * s, y: a.y * s });
  const dot = (a, b) => a.x * b.x + a.y * b.y;

  const chordLengthParam = (d) => {
    const u = [0];
    for (let i = 1; i < d.length; i++) u.push(u[i - 1] + G.dist(d[i], d[i - 1]));
    const total = u[u.length - 1] || 1;
    return u.map(v => v / total);
  };

  const generateBezier = (d, u, tHat1, tHat2) => {
    const n = d.length;
    const A = [];
    for (let i = 0; i < n; i++) {
      const t = u[i], b1 = 3 * t * (1 - t) * (1 - t), b2 = 3 * t * t * (1 - t);
      A.push([mulS(tHat1, b1), mulS(tHat2, b2)]);
    }
    let C00 = 0, C01 = 0, C11 = 0, X0 = 0, X1 = 0;
    for (let i = 0; i < n; i++) {
      const t = u[i], u1 = 1 - t;
      const b0 = u1 * u1 * u1, b1 = 3 * t * u1 * u1, b2 = 3 * t * t * u1, b3 = t * t * t;
      C00 += dot(A[i][0], A[i][0]); C01 += dot(A[i][0], A[i][1]); C11 += dot(A[i][1], A[i][1]);
      const tmp = sub(d[i], add(mulS(d[0], b0 + b1), mulS(d[n - 1], b2 + b3)));
      X0 += dot(A[i][0], tmp); X1 += dot(A[i][1], tmp);
    }
    const detC = C00 * C11 - C01 * C01;
    let a1 = 0, a2 = 0;
    if (Math.abs(detC) > 1e-12) { a1 = (X0 * C11 - X1 * C01) / detC; a2 = (C00 * X1 - C01 * X0) / detC; }
    const segLen = G.dist(d[0], d[n - 1]);
    const eps = 1e-6 * segLen;
    if (a1 < eps || a2 < eps) a1 = a2 = segLen / 3;
    return [d[0], add(d[0], mulS(tHat1, a1)), add(d[n - 1], mulS(tHat2, a2)), d[n - 1]];
  };

  const maxErrorOf = (d, bez, u) => {
    let maxD = 0, split = Math.floor(d.length / 2);
    for (let i = 1; i < d.length - 1; i++) {
      const dd = G.dist(G.evalCubic(bez, u[i]), d[i]);
      if (dd > maxD) { maxD = dd; split = i; }
    }
    return { maxD, split };
  };

  const reparameterize = (d, u, bez) => u.map((t, i) => {
    /* one Newton-Raphson step */
    const p = G.evalCubic(bez, t), dp = sub(p, d[i]);
    const d1 = G.cubicTangent(bez, t);
    const u1 = 1 - t;
    const d2 = {
      x: 6 * u1 * (bez[2].x - 2 * bez[1].x + bez[0].x) + 6 * t * (bez[3].x - 2 * bez[2].x + bez[1].x),
      y: 6 * u1 * (bez[2].y - 2 * bez[1].y + bez[0].y) + 6 * t * (bez[3].y - 2 * bez[2].y + bez[1].y)
    };
    const num = dot(dp, d1), den = dot(d1, d1) + dot(dp, d2);
    if (Math.abs(den) < 1e-12) return t;
    return AI.util.clamp(t - num / den, 0, 1);
  });

  const cubics = [];
  const fitCubic = (d, tHat1, tHat2, depth) => {
    if (d.length === 2 || depth > 24) {
      const dist = G.dist(d[0], d[d.length - 1]) / 3;
      cubics.push([d[0], add(d[0], mulS(tHat1, dist)), add(d[d.length - 1], mulS(tHat2, dist)), d[d.length - 1]]);
      return;
    }
    let u = chordLengthParam(d);
    let bez = generateBezier(d, u, tHat1, tHat2);
    let { maxD, split } = maxErrorOf(d, bez, u);
    if (maxD < maxError) { cubics.push(bez); return; }
    if (maxD < maxError * maxError) {
      for (let i = 0; i < 4; i++) {
        u = reparameterize(d, u, bez);
        bez = generateBezier(d, u, tHat1, tHat2);
        const r = maxErrorOf(d, bez, u);
        maxD = r.maxD; split = r.split;
        if (maxD < maxError) { cubics.push(bez); return; }
      }
    }
    split = AI.util.clamp(split, 1, d.length - 2);
    const centerTangent = G.norm(sub(d[split - 1], d[split + 1]));
    fitCubic(d.slice(0, split + 1), tHat1, centerTangent, depth + 1);
    fitCubic(d.slice(split), mulS(centerTangent, -1), tHat2, depth + 1);
  };

  fitCubic(pts, G.norm(sub(pts[1], pts[0])), G.norm(sub(pts[pts.length - 2], pts[pts.length - 1])), 0);

  /* cubics -> anchors */
  const anchors = [];
  for (let i = 0; i < cubics.length; i++) {
    const c = cubics[i];
    if (i === 0) anchors.push({ x: c[0].x, y: c[0].y, inX: c[0].x, inY: c[0].y, outX: c[1].x, outY: c[1].y });
    else {
      const prev = anchors[anchors.length - 1];
      prev.outX = c[1].x; prev.outY = c[1].y;
    }
    anchors.push({ x: c[3].x, y: c[3].y, inX: c[2].x, inY: c[2].y, outX: c[3].x, outY: c[3].y });
    if (i + 1 < cubics.length) { /* next iteration sets .out of this anchor */ }
  }
  /* fix: intermediate anchors need out handles of the NEXT cubic's c1 */
  let ai = 0;
  for (let i = 0; i < cubics.length; i++) {
    const c = cubics[i];
    anchors[ai].outX = c[1].x; anchors[ai].outY = c[1].y;
    anchors[ai + 1].inX = c[2].x; anchors[ai + 1].inY = c[2].y;
    ai++;
  }
  return { closed: false, points: anchors };
};

/* ============================== SVG arc -> cubics ============================== */
function arcToCubics(x1, y1, rx, ry, phiDeg, largeArc, sweep, x2, y2) {
  /* returns array of [c1x,c1y,c2x,c2y,x,y] */
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = phiDeg * Math.PI / 180, cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cosP * dx + sinP * dy, y1p = -sinP * dx + cosP * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const sign = largeArc === sweep ? -1 : 1;
  let sq = (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p) / (rx * rx * y1p * y1p + ry * ry * x1p * x1p);
  sq = Math.max(0, sq);
  const coef = sign * Math.sqrt(sq);
  const cxp = coef * (rx * y1p) / ry, cyp = -coef * (ry * x1p) / rx;
  const cx = cosP * cxp - sinP * cyp + (x1 + x2) / 2;
  const cy = sinP * cxp + cosP * cyp + (y1 + y2) / 2;
  const angle = (ux, uy, vx, vy) => {
    const d = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (!d) return 0;
    let a = Math.acos(AI.util.clamp((ux * vx + uy * vy) / d, -1, 1));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const th1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  if (sweep && dth < 0) dth += 2 * Math.PI;
  const nSegs = Math.ceil(Math.abs(dth / (Math.PI / 2)));
  const out = [];
  const delta = dth / nSegs;
  const k = 4 / 3 * Math.tan(delta / 4);
  let th = th1;
  let px = x1, py = y1;
  for (let i = 0; i < nSegs; i++) {
    const thNext = th + delta;
    const cosT = Math.cos(th), sinT = Math.sin(th);
    const cosN = Math.cos(thNext), sinN = Math.sin(thNext);
    const ex = cx + rx * cosN * cosP - ry * sinN * sinP;
    const ey = cy + rx * cosN * sinP + ry * sinN * cosP;
    const dx1 = -rx * sinT * cosP - ry * cosT * sinP;
    const dy1 = -rx * sinT * sinP + ry * cosT * cosP;
    const dx2 = -rx * sinN * cosP - ry * cosN * sinP;
    const dy2 = -rx * sinN * sinP + ry * cosN * cosP;
    out.push([px + k * dx1, py + k * dy1, ex - k * dx2, ey - k * dy2, ex, ey]);
    px = ex; py = ey; th = thNext;
  }
  return out;
}
G.arcToCubics = arcToCubics;

/* ============================== path data ============================== */
G.parsePathD = (d) => {
  const sps = [];
  if (!d) return sps;
  const tokens = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/g) || [];
  let i = 0, cmd = null;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let prevC2 = null, prevQ = null;
  let sp = null;
  const num = () => parseFloat(tokens[i++]);
  const ensure = () => { if (!sp) { sp = { closed: false, points: [G.anchor(cx, cy)] }; sps.push(sp); } };
  const last = () => sp.points[sp.points.length - 1];
  const lineTo = (x, y) => { ensure(); sp.points.push(G.anchor(x, y)); cx = x; cy = y; prevC2 = prevQ = null; };
  const curveTo = (x1, y1, x2, y2, x, y) => {
    ensure();
    const p = last(); p.outX = x1; p.outY = y1;
    const na = G.anchor(x, y); na.inX = x2; na.inY = y2;
    sp.points.push(na);
    cx = x; cy = y; prevC2 = { x: x2, y: y2 }; prevQ = null;
  };
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) { cmd = t; i++; }
    if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    switch (C) {
      case 'M': {
        let x = num(), y = num();
        if (rel) { x += cx; y += cy; }
        cx = x; cy = y; sx = x; sy = y;
        sp = { closed: false, points: [G.anchor(x, y)] };
        sps.push(sp);
        prevC2 = prevQ = null;
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': { let x = num(), y = num(); if (rel) { x += cx; y += cy; } lineTo(x, y); break; }
      case 'H': { let x = num(); if (rel) x += cx; lineTo(x, cy); break; }
      case 'V': { let y = num(); if (rel) y += cy; lineTo(cx, y); break; }
      case 'C': {
        let x1 = num(), y1 = num(), x2 = num(), y2 = num(), x = num(), y = num();
        if (rel) { x1 += cx; y1 += cy; x2 += cx; y2 += cy; x += cx; y += cy; }
        curveTo(x1, y1, x2, y2, x, y);
        break;
      }
      case 'S': {
        let x2 = num(), y2 = num(), x = num(), y = num();
        if (rel) { x2 += cx; y2 += cy; x += cx; y += cy; }
        const x1 = prevC2 ? 2 * cx - prevC2.x : cx;
        const y1 = prevC2 ? 2 * cy - prevC2.y : cy;
        curveTo(x1, y1, x2, y2, x, y);
        break;
      }
      case 'Q': {
        let qx = num(), qy = num(), x = num(), y = num();
        if (rel) { qx += cx; qy += cy; x += cx; y += cy; }
        const x1 = cx + 2 / 3 * (qx - cx), y1 = cy + 2 / 3 * (qy - cy);
        const x2 = x + 2 / 3 * (qx - x), y2 = y + 2 / 3 * (qy - y);
        curveTo(x1, y1, x2, y2, x, y);
        prevQ = { x: qx, y: qy };
        break;
      }
      case 'T': {
        let x = num(), y = num();
        if (rel) { x += cx; y += cy; }
        const qx = prevQ ? 2 * cx - prevQ.x : cx, qy = prevQ ? 2 * cy - prevQ.y : cy;
        const x1 = cx + 2 / 3 * (qx - cx), y1 = cy + 2 / 3 * (qy - cy);
        const x2 = x + 2 / 3 * (qx - x), y2 = y + 2 / 3 * (qy - y);
        curveTo(x1, y1, x2, y2, x, y);
        prevQ = { x: qx, y: qy };
        break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), laf = num(), swf = num();
        let x = num(), y = num();
        if (rel) { x += cx; y += cy; }
        for (const c of arcToCubics(cx, cy, rx, ry, rot, !!laf, !!swf, x, y)) {
          curveTo(c[0], c[1], c[2], c[3], c[4], c[5]);
        }
        break;
      }
      case 'Z': {
        if (sp) {
          sp.closed = true;
          /* if the path returned to the start point with an explicit segment, merge it */
          const pts = sp.points;
          if (pts.length > 1) {
            const first = pts[0], lastP = pts[pts.length - 1];
            if (Math.abs(first.x - lastP.x) < 1e-6 && Math.abs(first.y - lastP.y) < 1e-6) {
              first.inX = lastP.inX; first.inY = lastP.inY;
              pts.pop();
            }
          }
        }
        cx = sx; cy = sy;
        sp = null; prevC2 = prevQ = null;
        break;
      }
      default: i++; break;
    }
  }
  return sps;
};

G.toPathD = (sps, prec) => {
  const p = prec === undefined ? 3 : prec;
  const f = (n) => AI.util.fmt(n, p);
  let d = '';
  for (const sp of sps || []) {
    const pts = sp.points;
    if (!pts.length) continue;
    d += 'M' + f(pts[0].x) + ' ' + f(pts[0].y);
    const seg = (a, b) => {
      if (G.segIsLine(a, b)) d += 'L' + f(b.x) + ' ' + f(b.y);
      else d += 'C' + f(a.outX) + ' ' + f(a.outY) + ' ' + f(b.inX) + ' ' + f(b.inY) + ' ' + f(b.x) + ' ' + f(b.y);
    };
    for (let i = 0; i + 1 < pts.length; i++) seg(pts[i], pts[i + 1]);
    if (sp.closed && pts.length > 1) { seg(pts[pts.length - 1], pts[0]); d += 'Z'; }
  }
  return d;
};

})();
