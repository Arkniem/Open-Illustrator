/* Adoby Illistrator — AI.pathops: the geometry engine.
   Polygon boolean operations on flattened paths (Greiner–Hormann style clipping with
   perturbation-based degeneracy handling), path offsetting, stroke outlining, path
   simplification, join/average and small path utilities.

   This is a pure library — no tools, panels, menus or commands are registered here.
   Node-level operations mutate the document but NEVER commit; callers commit.

   Boolean model:
   - every subpath is flattened (AI.geom.flattenSubpaths at 0.1) and treated as a closed ring;
   - rings of one operand are combined with EVENODD semantics (so compound paths / holes work);
   - ring orientation is normalized (nesting-depth even -> positive shoelace area, odd -> negative)
     which makes the fragment tracing below well-defined ("interior on the algebraic left");
   - degeneracies (shared vertices, vertex-exactly-on-edge, collinear overlapping edges) are
     removed up-front by jittering the offending vertices by ~1e-7 before intersecting;
   - every A-edge/B-edge crossing becomes a shared node; ring pieces between nodes ("fragments")
     are kept or discarded by point-in-polygon midpoint tests, then stitched back into rings.
   Results are polygonal rings (lightly reduced with rdp) and should be rendered with
   fillRule 'evenodd' (node-level ops set that on the result style). */
(function () {
'use strict';

if (!window.AI || !AI.geom || !AI.model || !AI.util) {
  console.error('[pathops] core modules missing — pathops not installed');
  return;
}

const G = AI.geom;
const M = AI.model;
const P = {};
const DEV = false;               /* flip to true to run the self-test at load */

/* ============================== tunables ============================== */
const EPS = 1e-9;                /* coordinates closer than this are "the same point" */
const EPS_ON = 1e-9;             /* vertex-on-edge detection distance */
const JITTER = 1e-7;             /* base perturbation magnitude (grows on retry) */
const AREA_MIN = 1e-6;           /* rings with |area| below this are dropped */
const FLAT_TOL = 0.1;            /* flattening tolerance used for booleans */
const RING_RDP = 0.15;           /* point reduction epsilon on boolean output rings */
const JOIN_FUSE = 1e-6;          /* endpoints closer than this are fused when joining */

/* ============================== small utils ============================== */
function guarded(name, fallback, fn) {
  return function () {
    try { return fn.apply(null, arguments); }
    catch (err) {
      console.error('[pathops] ' + name + ' failed:', err);
      return typeof fallback === 'function' ? fallback() : fallback;
    }
  };
}
const arr0 = () => [];

/* deterministic pseudo-random in (-0.5, 0.5) for jittering */
let jseed = 987654321;
function jrand() {
  jseed = (jseed * 48271) % 2147483647;
  return jseed / 2147483647 - 0.5;
}

function samePt(a, b) { return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS; }

/* copy a polyline dropping consecutive duplicates; optionally drop a closing duplicate */
function dedupePts(poly, dropClosing) {
  const out = [];
  for (const p of poly || []) {
    const q = { x: p.x, y: p.y };
    const last = out[out.length - 1];
    if (!last || !samePt(last, q)) out.push(q);
  }
  if (dropClosing) {
    while (out.length > 1 && samePt(out[0], out[out.length - 1])) out.pop();
  }
  return out;
}
/* a boolean-ready ring (>= 3 distinct points) or null */
function cleanRing(poly) {
  const out = dedupePts(poly, true);
  return out.length >= 3 ? out : null;
}

function signedArea(ring) {
  let s = 0;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) s += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return s / 2;
}

/* even-odd point-in-single-ring */
function pointInRingEO(pt, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[j], b = ring[i];
    if ((a.y > pt.y) !== (b.y > pt.y)) {
      const x = a.x + (pt.y - a.y) / (b.y - a.y) * (b.x - a.x);
      if (x > pt.x) inside = !inside;
    }
  }
  return inside;
}
/* even-odd point-in-many-rings (one "polygon" = all rings of one operand) */
function pointInRingsEO(pt, rings) {
  let inside = false;
  for (const r of rings) if (pointInRingEO(pt, r)) inside = !inside;
  return inside;
}

function distPointSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-24) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/* ============================== degeneracy removal ============================== */
function collectEdges(rings) {
  const edges = [];
  for (const ring of rings) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      edges.push({
        a, b, idx: i,
        minx: Math.min(a.x, b.x) - EPS_ON, maxx: Math.max(a.x, b.x) + EPS_ON,
        miny: Math.min(a.y, b.y) - EPS_ON, maxy: Math.max(a.y, b.y) + EPS_ON
      });
    }
  }
  return edges;
}
function touchesEdges(p, edges) {
  for (const e of edges) {
    if (p.x < e.minx || p.x > e.maxx || p.y < e.miny || p.y > e.maxy) continue;
    if (distPointSeg(p, e.a, e.b) <= EPS_ON) return true;
  }
  return false;
}
/* jitter every vertex of `rings` that lies exactly on (or shares a point with) `otherRings` */
function perturb(rings, otherRings) {
  const edges = collectEdges(otherRings);
  if (!edges.length) return;
  for (const ring of rings) {
    for (const p of ring) {
      let tries = 0;
      while (tries < 12 && touchesEdges(p, edges)) {
        const mag = JITTER * Math.pow(3, tries);
        p.x += mag * (jrand() * 2 || 1);
        p.y += mag * (jrand() * 2 || 1);
        tries++;
      }
    }
  }
}

/* ============================== intersection finding ============================== */
/* strict proper crossing of segments a1a2 x b1b2; endpoints excluded
   (perturbation guarantees real crossings are interior/interior) */
function segX(a1, a2, b1, b2) {
  const rx = a2.x - a1.x, ry = a2.y - a1.y;
  const sx = b2.x - b1.x, sy = b2.y - b1.y;
  const d = rx * sy - ry * sx;
  const scale = (Math.abs(rx) + Math.abs(ry)) * (Math.abs(sx) + Math.abs(sy));
  if (Math.abs(d) <= 1e-14 * (scale || 1)) return null; /* parallel-ish */
  const qx = b1.x - a1.x, qy = b1.y - a1.y;
  const t = (qx * sy - qy * sx) / d;
  const u = (qx * ry - qy * rx) / d;
  if (!(t > 0 && t < 1 && u > 0 && u < 1)) return null;
  return { t, u, x: a1.x + rx * t, y: a1.y + ry * t };
}

let xNodeSeq = 0;
function pushSplit(map, edgeIdx, t, node) {
  let list = map.get(edgeIdx);
  if (!list) { list = []; map.set(edgeIdx, list); }
  list.push({ t, node });
}
function bboxOfEdges(edges) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const e of edges) {
    if (e.minx < minx) minx = e.minx; if (e.maxx > maxx) maxx = e.maxx;
    if (e.miny < miny) miny = e.miny; if (e.maxy > maxy) maxy = e.maxy;
  }
  return { minx, miny, maxx, maxy };
}
function boxesOverlap(a, b) {
  return a.minx <= b.maxx && a.maxx >= b.minx && a.miny <= b.maxy && a.maxy >= b.miny;
}
/* returns {splitsA:[Map edgeIdx->[{t,node}]], splitsB:[Map]} */
function findIntersections(A, B) {
  const splitsA = A.map(() => new Map());
  const splitsB = B.map(() => new Map());
  const edgesB = B.map(collectEdges1);
  const bbB = edgesB.map(bboxOfEdges);
  function collectEdges1(ring) { return collectEdges([ring]); }
  for (let ai = 0; ai < A.length; ai++) {
    const edgesA = collectEdges([A[ai]]);
    const bbA = bboxOfEdges(edgesA);
    for (let bi = 0; bi < B.length; bi++) {
      if (!boxesOverlap(bbA, bbB[bi])) continue;
      for (const ea of edgesA) {
        for (const eb of edgesB[bi]) {
          if (ea.maxx < eb.minx || ea.minx > eb.maxx || ea.maxy < eb.miny || ea.miny > eb.maxy) continue;
          const hit = segX(ea.a, ea.b, eb.a, eb.b);
          if (!hit) continue;
          const node = { id: ++xNodeSeq, x: hit.x, y: hit.y };
          pushSplit(splitsA[ai], ea.idx, hit.t, node);
          pushSplit(splitsB[bi], eb.idx, hit.u, node);
        }
      }
    }
  }
  return { splitsA, splitsB };
}

/* ============================== fragments & tracing ============================== */
/* Cut a ring at its intersection nodes.
   Returns {untouched:ring|null, fragments:[{pts, start, end}]} — fragments run node->node. */
function ringFragments(ring, splits) {
  const n = ring.length;
  const ev = [];
  let hasNode = false;
  for (let i = 0; i < n; i++) {
    ev.push({ x: ring[i].x, y: ring[i].y, node: 0 });
    const list = splits && splits.get(i);
    if (list && list.length) {
      hasNode = true;
      list.sort((p, q) => p.t - q.t);
      for (const s of list) ev.push({ x: s.node.x, y: s.node.y, node: s.node.id });
    }
  }
  if (!hasNode) return { untouched: ring, fragments: [] };
  let k = 0;
  while (k < ev.length && !ev[k].node) k++;
  const rot = ev.slice(k).concat(ev.slice(0, k));
  const frags = [];
  let cur = null;
  for (const e of rot) {
    if (e.node) {
      if (cur) { cur.pts.push({ x: e.x, y: e.y }); cur.end = e.node; frags.push(cur); }
      cur = { pts: [{ x: e.x, y: e.y }], start: e.node, end: 0, used: false };
    } else if (cur) cur.pts.push({ x: e.x, y: e.y });
  }
  cur.pts.push({ x: rot[0].x, y: rot[0].y });
  cur.end = rot[0].node;
  frags.push(cur);
  return { untouched: null, fragments: frags };
}
/* representative interior point of a fragment: midpoint of its longest sub-segment */
function fragMid(f) {
  let best = null, bl = -1;
  const pts = f.pts;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const l = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
    if (l > bl) { bl = l; best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  }
  return best || pts[0];
}
function reverseFragment(f) {
  return { pts: f.pts.slice().reverse(), start: f.end, end: f.start, used: false };
}
/* chain kept fragments end-to-start into closed rings */
function stitch(frags) {
  const byStart = new Map();
  for (const f of frags) {
    let list = byStart.get(f.start);
    if (!list) { list = []; byStart.set(f.start, list); }
    list.push(f);
  }
  const rings = [];
  for (const f0 of frags) {
    if (f0.used) continue;
    const ring = [];
    let cur = f0;
    let guard = frags.length + 2;
    while (cur && !cur.used && guard-- > 0) {
      cur.used = true;
      const pts = cur.pts;
      for (let i = ring.length ? 1 : 0; i < pts.length; i++) ring.push(pts[i]);
      if (cur.end === f0.start) break;
      const cands = byStart.get(cur.end);
      cur = cands && cands.find(c => !c.used);
    }
    if (ring.length > 1 && samePt(ring[0], ring[ring.length - 1])) ring.pop();
    if (ring.length >= 3) rings.push(ring); /* dead-end chains are closed defensively */
  }
  return rings;
}

/* ============================== ring preparation ============================== */
/* clone + clean + drop degenerate + normalize orientation by even-odd nesting depth:
   depth even -> positive shoelace area, depth odd -> negative (interior on algebraic left). */
function prepRings(rings) {
  const rs = [];
  for (const r of rings || []) {
    const c = cleanRing(r);
    if (c && Math.abs(signedArea(c)) > AREA_MIN) rs.push(c);
  }
  for (let i = 0; i < rs.length; i++) {
    let depth = 0;
    for (let j = 0; j < rs.length; j++) {
      if (i !== j && pointInRingEO(rs[i][0], rs[j])) depth++;
    }
    const wantPos = depth % 2 === 0;
    if ((signedArea(rs[i]) > 0) !== wantPos) rs[i].reverse();
  }
  return rs;
}

/* ============================== the clipper ============================== */
/* op: 'union' | 'intersection' | 'difference' (A - B). Returns rings. */
function clipRings(ringsAIn, ringsBIn, op) {
  const A = prepRings(ringsAIn);
  const B = prepRings(ringsBIn);
  if (!A.length && !B.length) return [];
  if (!A.length) return op === 'union' ? B : [];
  if (!B.length) return op === 'intersection' ? [] : A;

  perturb(A, B);
  perturb(B, A);

  const { splitsA, splitsB } = findIntersections(A, B);

  const wantAIn = op === 'intersection';
  const wantBIn = op !== 'union';
  const revB = op === 'difference';

  const outRings = [];
  const kept = [];

  for (let i = 0; i < A.length; i++) {
    const fr = ringFragments(A[i], splitsA[i]);
    if (fr.untouched) {
      if (pointInRingsEO(fr.untouched[0], B) === wantAIn) outRings.push(fr.untouched);
    } else {
      for (const f of fr.fragments) {
        if (pointInRingsEO(fragMid(f), B) === wantAIn) kept.push(f);
      }
    }
  }
  for (let i = 0; i < B.length; i++) {
    const fr = ringFragments(B[i], splitsB[i]);
    if (fr.untouched) {
      if (pointInRingsEO(fr.untouched[0], A) === wantBIn) {
        outRings.push(revB ? fr.untouched.slice().reverse() : fr.untouched);
      }
    } else {
      for (const f of fr.fragments) {
        if (pointInRingsEO(fragMid(f), A) === wantBIn) kept.push(revB ? reverseFragment(f) : f);
      }
    }
  }

  for (const r of stitch(kept)) outRings.push(r);

  const res = [];
  for (const r of outRings) {
    const c = cleanRing(r);
    if (c && Math.abs(signedArea(c)) > AREA_MIN) res.push(c);
  }
  return res;
}

/* xor = (A - B) + (B - A): disjoint regions whose boundaries share no arcs,
   rendered together with even-odd fill this is exactly the symmetric difference. */
function clipRingsOp(A, B, op) {
  if (op === 'xor') return clipRings(A, B, 'difference').concat(clipRings(B, A, 'difference'));
  return clipRings(A, B, op);
}

/* ============================== subpath <-> ring conversion ============================== */
function ringsFromSubpaths(sps) {
  const rings = [];
  for (const poly of G.flattenSubpaths(sps || [], FLAT_TOL)) {
    const r = cleanRing(poly);
    if (r) rings.push(r);
  }
  return rings;
}
function rdpClosed(ring, eps) {
  const closed = ring.concat([{ x: ring[0].x, y: ring[0].y }]);
  let r = G.rdp(closed, eps);
  if (r.length > 1 && samePt(r[0], r[r.length - 1])) r = r.slice(0, -1);
  return r;
}
function ringsToSubpaths(rings) {
  const out = [];
  for (const ring of rings || []) {
    let pts = ring;
    if (pts.length > 3) {
      const slim = rdpClosed(pts, RING_RDP);
      if (slim.length >= 3) pts = slim;
    }
    if (pts.length >= 3) out.push(G.polylineToSubpath(pts, true));
  }
  return out;
}

/* ============================== node helpers ============================== */
function pathNodesInDrawOrder(nodes) {
  const ids = new Set();
  for (const n of Array.isArray(nodes) ? nodes : [nodes]) {
    if (n && n.kind === 'path' && n.subpaths) ids.add(n.id);
  }
  const ordered = [];
  M.walk(n => { if (ids.has(n.id)) ordered.push(n); });
  return ordered; /* bottom -> top painting order */
}
function ringsOfNode(node) { return ringsFromSubpaths(node.subpaths); }
function parentAndIndexOf(node) {
  const parent = M.getParent(node);
  const list = parent && parent.children ? parent.children : (AI.doc ? AI.doc.layers : []);
  let idx = list.findIndex(c => c.id === node.id);
  if (idx < 0) idx = list.length;
  return { parent: parent && parent.children ? parent : undefined, idx };
}

/* fold the selected path nodes with one boolean op; replaces them with a single path */
function combine(nodes, op) {
  const paths = pathNodesInDrawOrder(nodes);
  if (paths.length < 2) return [];
  let rings = ringsOfNode(paths[0]);
  for (let i = 1; i < paths.length; i++) {
    rings = clipRingsOp(rings, ringsOfNode(paths[i]), op);
    if (!rings.length && (op === 'intersection' || op === 'difference')) break;
  }
  const top = paths[paths.length - 1];
  const { parent, idx } = parentAndIndexOf(top);
  const sps = ringsToSubpaths(rings);
  if (!sps.length) { M.remove(paths); return []; }
  const style = AI.util.clone(top.style || M.defaultStyle());
  style.fillRule = 'evenodd';
  const node = M.create('path', { subpaths: sps, style });
  M.add(node, parent, idx);
  M.remove(paths);
  return [node];
}

/* insert piece nodes at the topmost source position, remove sources, group pieces */
function placePieces(pieces, paths) {
  const top = paths[paths.length - 1];
  const { parent, idx } = parentAndIndexOf(top);
  const made = [];
  for (const pc of pieces) {
    const sps = ringsToSubpaths(pc.rings);
    if (!sps.length) continue;
    const style = AI.util.clone(pc.style || M.defaultStyle());
    style.fillRule = 'evenodd';
    if (pc.dropStroke) style.stroke = { type: 'none' };
    const node = M.create('path', { subpaths: sps, style });
    M.add(node, parent, idx + made.length);
    made.push(node);
  }
  M.remove(paths);
  if (!made.length) return [];
  const g = M.group(made);
  return [g || made[0]];
}

/* ============================== offsetting ============================== */
/* Offset a flat polyline/ring. For closed rings positive delta grows the shape.
   join: 'miter' (limit 4x|delta|, falls back to bevel) | 'bevel' | 'round' (15 deg arc steps). */
function offsetPolyline(pts, closed, delta, join) {
  if (!pts || pts.length < 2 || !isFinite(delta)) return null;
  if (delta === 0) return pts.map(p => ({ x: p.x, y: p.y }));
  const n = pts.length;
  const s = closed ? (signedArea(pts) >= 0 ? 1 : -1) : 1;
  const edges = [];
  const eCount = closed ? n : n - 1;
  for (let i = 0; i < eCount; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-12) continue;
    const ux = dx / len, uy = dy / len;
    edges.push({ a, b, dx: ux, dy: uy, nx: s * uy, ny: -s * ux });
  }
  if (!edges.length || (closed && edges.length < 3)) return null;

  const out = [];
  const pushPt = (x, y) => {
    const l = out[out.length - 1];
    if (!l || Math.abs(l.x - x) > EPS || Math.abs(l.y - y) > EPS) out.push({ x, y });
  };
  const joinAt = (e1, e2, v) => {
    const u1x = e1.nx * delta, u1y = e1.ny * delta;
    const u2x = e2.nx * delta, u2y = e2.ny * delta;
    const p1x = v.x + u1x, p1y = v.y + u1y;
    const p2x = v.x + u2x, p2y = v.y + u2y;
    if (Math.hypot(p2x - p1x, p2y - p1y) < EPS) { pushPt(p1x, p1y); return; }
    const turn = e1.dx * e2.dy - e1.dy * e2.dx;
    const outer = turn * s * delta > 0;
    if (join === 'round' && outer) {
      pushPt(p1x, p1y);
      const a1 = Math.atan2(u1y, u1x), a2 = Math.atan2(u2y, u2x);
      const dir = (u1x * u2y - u1y * u2x) >= 0 ? 1 : -1;
      let sweep = (a2 - a1) * dir;
      sweep = ((sweep % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const steps = Math.max(1, Math.ceil(sweep / (Math.PI / 12)));
      const r = Math.hypot(u1x, u1y);
      for (let k = 1; k < steps; k++) {
        const ang = a1 + dir * sweep * k / steps;
        pushPt(v.x + r * Math.cos(ang), v.y + r * Math.sin(ang));
      }
      pushPt(p2x, p2y);
      return;
    }
    const dn = e1.dx * e2.dy - e1.dy * e2.dx;
    if (Math.abs(dn) < 1e-9) { pushPt(p1x, p1y); pushPt(p2x, p2y); return; }
    const t = ((p2x - p1x) * e2.dy - (p2y - p1y) * e2.dx) / dn;
    const Xx = p1x + e1.dx * t, Xy = p1y + e1.dy * t;
    const mlen = Math.hypot(Xx - v.x, Xy - v.y);
    if (outer && (join === 'bevel' || mlen > Math.abs(delta) * 4)) {
      pushPt(p1x, p1y); pushPt(p2x, p2y);
      return;
    }
    if (mlen > Math.abs(delta) * 12) { pushPt(p1x, p1y); pushPt(p2x, p2y); return; } /* runaway inner spike */
    pushPt(Xx, Xy);
  };

  if (closed) {
    for (let i = 0; i < edges.length; i++) {
      joinAt(edges[(i - 1 + edges.length) % edges.length], edges[i], edges[i].a);
    }
  } else {
    const e0 = edges[0], el = edges[edges.length - 1];
    pushPt(e0.a.x + e0.nx * delta, e0.a.y + e0.ny * delta);
    for (let i = 1; i < edges.length; i++) joinAt(edges[i - 1], edges[i], edges[i].a);
    pushPt(el.b.x + el.nx * delta, el.b.y + el.ny * delta);
  }
  return out.length >= 2 ? out : null;
}

function rdpKeepClosed(pts, closed, eps) {
  if (!pts || pts.length < 3) return pts;
  return closed ? rdpClosed(pts, eps) : G.rdp(pts, eps);
}

/* ============================== stroke outline helpers ============================== */
function rotVec(x, y, ang) {
  const c = Math.cos(ang), sn = Math.sin(ang);
  return { x: x * c - y * sn, y: x * sn + y * c };
}
/* cap points from side point (v + u) around vertex v to (v - u); 'dir' is the outward tangent */
function capPoints(v, ux, uy, dxx, dyy, half, cap) {
  const pts = [];
  if (cap === 'round') {
    for (let k = 1; k < 12; k++) {
      const r = rotVec(ux, uy, Math.PI * k / 12);
      pts.push({ x: v.x + r.x, y: v.y + r.y });
    }
  } else if (cap === 'square') {
    pts.push({ x: v.x + ux + dxx * half, y: v.y + uy + dyy * half });
    pts.push({ x: v.x - ux + dxx * half, y: v.y - uy + dyy * half });
  }
  /* butt: nothing — sides connect directly */
  return pts;
}

/* ============================== public API ============================== */

/* Low-level boolean of two subpath lists. op: 'union'|'intersection'|'difference'|'xor'. */
P.booleanSubpaths = guarded('booleanSubpaths', arr0, function (spsA, spsB, op) {
  const o = normalizeOp(op);
  return ringsToSubpaths(clipRingsOp(ringsFromSubpaths(spsA), ringsFromSubpaths(spsB), o));
});
function normalizeOp(op) {
  switch (String(op || '').toLowerCase()) {
    case 'intersection': case 'intersect': return 'intersection';
    case 'difference': case 'minusfront': case 'subtract': return 'difference';
    case 'xor': case 'exclude': return 'xor';
    default: return 'union';
  }
}

/* --- shape modes (operate on selected path nodes, replace them, no commit) --- */
P.unite = guarded('unite', arr0, (nodes) => combine(nodes, 'union'));
P.minusFront = guarded('minusFront', arr0, (nodes) => combine(nodes, 'difference'));
P.intersect = guarded('intersect', arr0, (nodes) => combine(nodes, 'intersection'));
P.exclude = guarded('exclude', arr0, (nodes) => combine(nodes, 'xor'));

/* Divide: planar partition — every overlap region becomes its own path.
   Pieces keep the style of the path they came from (overlaps take the upper path's style). */
P.divide = guarded('divide', arr0, function (nodes) {
  const paths = pathNodesInDrawOrder(nodes);
  if (paths.length < 2) return [];
  let pieces = [{ rings: ringsOfNode(paths[0]), style: paths[0].style }];
  for (let i = 1; i < paths.length; i++) {
    const cur = ringsOfNode(paths[i]);
    const next = [];
    let rem = cur;
    for (const pc of pieces) {
      const diff = clipRingsOp(pc.rings, cur, 'difference');
      const inter = clipRingsOp(pc.rings, cur, 'intersection');
      if (diff.length) next.push({ rings: diff, style: pc.style });
      if (inter.length) next.push({ rings: inter, style: paths[i].style });
      if (rem.length) rem = clipRingsOp(rem, pc.rings, 'difference');
    }
    if (rem.length) next.push({ rings: rem, style: paths[i].style });
    pieces = next;
  }
  return placePieces(pieces, paths);
});

/* Trim: removes the parts of every path hidden by paths above it; strokes dropped. */
P.trim = guarded('trim', arr0, function (nodes) {
  const paths = pathNodesInDrawOrder(nodes);
  if (paths.length < 2) return [];
  const pieces = [];
  let cover = [];
  for (let i = paths.length - 1; i >= 0; i--) {
    const rings = ringsOfNode(paths[i]);
    const visible = cover.length ? clipRingsOp(rings, cover, 'difference') : rings;
    if (visible.length) pieces.unshift({ rings: visible, style: paths[i].style, dropStroke: true });
    cover = cover.length ? clipRingsOp(cover, rings, 'union') : rings;
  }
  return placePieces(pieces, paths);
});

/* Merge: trim, then unite resulting pieces that share the same fill. */
P.merge = guarded('merge', arr0, function (nodes) {
  const paths = pathNodesInDrawOrder(nodes);
  if (paths.length < 2) return [];
  const raw = [];
  let cover = [];
  for (let i = paths.length - 1; i >= 0; i--) {
    const rings = ringsOfNode(paths[i]);
    const visible = cover.length ? clipRingsOp(rings, cover, 'difference') : rings;
    if (visible.length) raw.unshift({ rings: visible, style: paths[i].style });
    cover = cover.length ? clipRingsOp(cover, rings, 'union') : rings;
  }
  const buckets = [];
  const keyOf = (st) => JSON.stringify(st && st.fill ? st.fill : null);
  for (const pc of raw) {
    const key = keyOf(pc.style);
    const b = buckets.find(x => x.key === key);
    if (b) b.rings = clipRingsOp(b.rings, pc.rings, 'union');
    else buckets.push({ key, rings: pc.rings, style: pc.style });
  }
  const pieces = buckets.map(b => ({ rings: b.rings, style: b.style, dropStroke: true }));
  return placePieces(pieces, paths);
});

/* Crop: keeps only what lies inside the topmost path; the top path is consumed. */
P.crop = guarded('crop', arr0, function (nodes) {
  const paths = pathNodesInDrawOrder(nodes);
  if (paths.length < 2) return [];
  const top = paths[paths.length - 1];
  const cropRings = ringsOfNode(top);
  const pieces = [];
  for (let i = 0; i < paths.length - 1; i++) {
    const inter = clipRingsOp(ringsOfNode(paths[i]), cropRings, 'intersection');
    if (inter.length) pieces.push({ rings: inter, style: paths[i].style, dropStroke: true });
  }
  return placePieces(pieces, paths);
});

/* --- Offset Path: subpaths -> offset subpaths (does not touch the document) --- */
P.offset = guarded('offset', arr0, function (subpaths, delta, join) {
  const j = join === 'round' || join === 'bevel' ? join : 'miter';
  const out = [];
  if (!isFinite(delta)) return out;
  for (const sp of subpaths || []) {
    if (!sp || !sp.points || sp.points.length < 2) continue;
    const closed = !!sp.closed;
    const pts = dedupePts(G.flattenSubpath(sp, FLAT_TOL), closed);
    if (pts.length < (closed ? 3 : 2)) continue;
    const res = offsetPolyline(pts, closed, delta, j);
    if (!res || res.length < 2) continue;
    const slim = rdpKeepClosed(res, closed, 0.05);
    if (slim && slim.length >= (closed ? 3 : 2)) out.push(G.polylineToSubpath(slim, closed));
  }
  return out;
});

/* --- Outline Stroke: replace a path node with the closed outline of its stroke --- */
P.outlineStroke = guarded('outlineStroke', null, function (node) {
  if (!node || node.kind !== 'path' || !node.subpaths) return null;
  const st = node.style || {};
  const w = st.strokeWidth || 0;
  if (!st.stroke || st.stroke.type === 'none' || w <= 0) return null;
  const half = w / 2;
  const join = st.join === 'round' || st.join === 'bevel' ? st.join : 'miter';
  const cap = st.cap === 'round' || st.cap === 'square' ? st.cap : 'butt';
  const outSps = [];

  for (const sp of node.subpaths) {
    if (!sp || !sp.points || sp.points.length < 2) continue;
    const closed = !!sp.closed;
    const pts = dedupePts(G.flattenSubpath(sp, FLAT_TOL), closed);
    if (closed && pts.length >= 3) {
      const outer = offsetPolyline(pts, true, half, join);
      const inner = offsetPolyline(pts, true, -half, join);
      if (outer && outer.length >= 3) outSps.push(G.polylineToSubpath(rdpKeepClosed(outer, true, 0.05), true));
      if (inner && inner.length >= 3) outSps.push(G.polylineToSubpath(rdpKeepClosed(inner, true, 0.05), true));
    } else if (!closed && pts.length >= 2) {
      const left = offsetPolyline(pts, false, half, join);
      const right = offsetPolyline(pts, false, -half, join);
      if (!left || !right) continue;
      /* first/last edge directions for caps */
      let i0 = 1;
      while (i0 < pts.length && G.dist(pts[0], pts[i0]) < 1e-12) i0++;
      let iL = pts.length - 2;
      while (iL >= 0 && G.dist(pts[pts.length - 1], pts[iL]) < 1e-12) iL--;
      if (i0 >= pts.length || iL < 0) continue;
      const d0 = G.norm({ x: pts[i0].x - pts[0].x, y: pts[i0].y - pts[0].y });
      const dl = G.norm({ x: pts[pts.length - 1].x - pts[iL].x, y: pts[pts.length - 1].y - pts[iL].y });
      const n0 = { x: d0.y, y: -d0.x }, nl = { x: dl.y, y: -dl.x };
      const vEnd = pts[pts.length - 1], vStart = pts[0];
      const ring = left
        .concat(capPoints(vEnd, nl.x * half, nl.y * half, dl.x, dl.y, half, cap))
        .concat(right.slice().reverse())
        .concat(capPoints(vStart, -n0.x * half, -n0.y * half, -d0.x, -d0.y, half, cap));
      const clean = cleanRing(ring);
      if (clean) outSps.push(G.polylineToSubpath(rdpKeepClosed(clean, true, 0.05), true));
    }
  }
  if (!outSps.length) return null;

  const style = AI.util.clone(st);
  style.fill = AI.util.clone(st.stroke);
  style.stroke = { type: 'none' };
  style.fillRule = 'evenodd';
  style.dash = [];
  style.dashOffset = 0;
  style.markerStart = null;
  style.markerEnd = null;
  const { parent, idx } = parentAndIndexOf(node);
  const nn = M.create('path', { name: node.name, subpaths: outSps, style, visible: node.visible, locked: node.locked });
  M.add(nn, parent, idx);
  M.remove(node);
  return nn;
});

/* --- Simplify: flatten -> rdp -> refit smooth cubics (pure; returns new subpaths) --- */
P.simplify = guarded('simplify', arr0, function (subpaths, tolerance) {
  const tol = tolerance > 0 ? tolerance : 1;
  const out = [];
  for (const sp of subpaths || []) {
    if (!sp || !sp.points) continue;
    if (sp.points.length < 2) { out.push(AI.util.clone(sp)); continue; }
    const closed = !!sp.closed;
    let pts = dedupePts(G.flattenSubpath(sp, Math.min(FLAT_TOL, tol)), false);
    if (closed && pts.length > 1 && !samePt(pts[0], pts[pts.length - 1])) {
      pts.push({ x: pts[0].x, y: pts[0].y }); /* close the ring before fitting */
    }
    const slim = pts.length >= 3 ? G.rdp(pts, tol) : pts;
    const fit = slim.length >= 2 ? G.fitCurve(slim, tol) : null;
    if (!fit || !fit.points || fit.points.length < 2) {
      const fallback = dedupePts(slim, closed);
      if (fallback.length >= 2) out.push(G.polylineToSubpath(fallback, closed));
      continue;
    }
    if (closed) {
      fit.closed = true;
      const first = fit.points[0], last = fit.points[fit.points.length - 1];
      if (fit.points.length > 2 && G.dist(first, last) < JOIN_FUSE) {
        first.inX = last.inX; first.inY = last.inY;
        fit.points.pop();
      }
    }
    out.push(fit);
  }
  return out;
});

/* --- Join --- */
function openSubpathIndices(node) {
  const out = [];
  (node.subpaths || []).forEach((sp, i) => {
    if (sp && !sp.closed && sp.points && sp.points.length >= 2) out.push(i);
  });
  return out;
}
/* best way to attach spB after spA: try all 4 endpoint pairings */
function bestPairing(spA, spB) {
  const a0 = spA.points[0], a1 = spA.points[spA.points.length - 1];
  const b0 = spB.points[0], b1 = spB.points[spB.points.length - 1];
  const combos = [
    { d: G.dist(a1, b0), revA: false, revB: false },
    { d: G.dist(a1, b1), revA: false, revB: true },
    { d: G.dist(a0, b0), revA: true, revB: false },
    { d: G.dist(a0, b1), revA: true, revB: true }
  ];
  let best = combos[0];
  for (const c of combos) if (c.d < best.d) best = c;
  return best;
}
function mergeOpen(spA, spB, pairing) {
  const a = pairing.revA ? G.reverseSubpath(spA) : spA;
  const b = pairing.revB ? G.reverseSubpath(spB) : spB;
  const ptsA = a.points, ptsB = b.points;
  const tail = ptsA[ptsA.length - 1], head = ptsB[0];
  if (G.dist(tail, head) < JOIN_FUSE) {
    tail.outX = head.outX; tail.outY = head.outY;
    ptsB.shift();
  }
  return { closed: false, points: ptsA.concat(ptsB) };
}
/* join(node) closes/merges within one path; join(nodeA, nodeB) merges B into A and removes B. */
P.join = guarded('join', null, function (nodeA, nodeB) {
  if (!nodeA || nodeA.kind !== 'path') return null;
  if (nodeB && nodeB.id === nodeA.id) nodeB = null;

  if (!nodeB) {
    const open = openSubpathIndices(nodeA);
    if (!open.length) return nodeA;
    if (open.length === 1) {
      const sp = nodeA.subpaths[open[0]];
      sp.closed = true;
      const first = sp.points[0], last = sp.points[sp.points.length - 1];
      if (sp.points.length > 2 && G.dist(first, last) < JOIN_FUSE) {
        first.inX = last.inX; first.inY = last.inY;
        sp.points.pop();
      }
      M.touch();
      return nodeA;
    }
    /* merge the closest pair of open subpaths into one open subpath */
    let best = null;
    for (let x = 0; x < open.length; x++) {
      for (let y = x + 1; y < open.length; y++) {
        const c = bestPairing(nodeA.subpaths[open[x]], nodeA.subpaths[open[y]]);
        if (!best || c.d < best.d) { best = c; best.i = open[x]; best.j = open[y]; }
      }
    }
    nodeA.subpaths[best.i] = mergeOpen(nodeA.subpaths[best.i], nodeA.subpaths[best.j], best);
    nodeA.subpaths.splice(best.j, 1);
    M.touch();
    return nodeA;
  }

  if (nodeB.kind !== 'path') return null;
  const opA = openSubpathIndices(nodeA), opB = openSubpathIndices(nodeB);
  if (opA.length && opB.length) {
    let best = null;
    for (const ia of opA) {
      for (const ib of opB) {
        const c = bestPairing(nodeA.subpaths[ia], nodeB.subpaths[ib]);
        if (!best || c.d < best.d) { best = c; best.i = ia; best.j = ib; }
      }
    }
    const spB = nodeB.subpaths[best.j];
    nodeA.subpaths[best.i] = mergeOpen(nodeA.subpaths[best.i], spB, best);
    nodeB.subpaths.splice(best.j, 1);
  }
  for (const sp of nodeB.subpaths) nodeA.subpaths.push(sp);
  M.remove(nodeB);
  M.touch();
  return nodeA;
});

/* --- Average: move anchors (and their handles) to their common mean --- */
P.average = guarded('average', false, function (anchorRefs, axis) {
  const pts = [];
  for (const r of anchorRefs || []) {
    if (!r) continue;
    const node = M.byId(r.nodeId);
    if (!node || node.kind !== 'path' || !node.subpaths) continue;
    const sp = node.subpaths[r.sp];
    const p = sp && sp.points ? sp.points[r.pt] : null;
    if (p) pts.push(p);
  }
  if (pts.length < 2) return false;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= pts.length; my /= pts.length;
  for (const p of pts) {
    const dx = axis === 'y' ? 0 : mx - p.x;
    const dy = axis === 'x' ? 0 : my - p.y;
    p.x += dx; p.y += dy;
    p.inX += dx; p.inY += dy;
    p.outX += dx; p.outY += dy;
  }
  M.touch();
  return true;
});

/* --- Reverse Path Direction --- */
P.reversePath = guarded('reversePath', null, function (node) {
  if (!node || node.kind !== 'path' || !node.subpaths) return null;
  for (const sp of node.subpaths) G.reverseSubpath(sp);
  M.touch();
  return node;
});

/* --- Add Anchor Points: insert a midpoint anchor into every original segment --- */
P.addAnchorsEvenly = guarded('addAnchorsEvenly', null, function (node) {
  if (!node || node.kind !== 'path' || !node.subpaths) return null;
  for (const sp of node.subpaths) {
    const len = sp.points.length;
    if (len < 2) continue;
    /* descending order so earlier segment indices stay valid */
    if (sp.closed) G.insertAnchor(sp, len - 1, 0.5); /* closing segment first */
    for (let i = len - 2; i >= 0; i--) G.insertAnchor(sp, i, 0.5);
  }
  M.touch();
  return node;
});

/* --- Clean Up: delete empty/degenerate path nodes document-wide; returns count --- */
P.cleanUp = guarded('cleanUp', 0, function () {
  if (!AI.doc) return 0;
  const doomed = [];
  M.walk(n => {
    if (n.kind !== 'path') return;
    const sps = n.subpaths || [];
    const degenerate = !sps.length || sps.every(sp => !sp || !sp.points || sp.points.length <= 1);
    if (degenerate) doomed.push(n);
  });
  if (doomed.length) {
    AI.selection.remove(doomed);
    M.remove(doomed);
  }
  return doomed.length;
});

AI.pathops = P;

/* ============================== self-test (DEV only) ============================== */
function selfTest() {
  const sq = (x, y, w, h) => [G.rectSubpath(x, y, w, h)];
  const areaOf = (sps) => {
    let s = 0;
    for (const ring of ringsFromSubpaths(sps)) s += signedArea(ring);
    return Math.abs(s);
  };
  const check = (name, got, want, tol) => {
    const ok = Math.abs(got - want) <= (tol === undefined ? 0.05 : tol);
    console[ok ? 'log' : 'error']('[pathops:test] ' + name + ': got ' + got.toFixed(3) + ', want ' + want + (ok ? ' — ok' : ' — FAIL'));
  };
  const A = sq(0, 0, 2, 2), B = sq(1, 1, 2, 2);
  check('union', areaOf(P.booleanSubpaths(A, B, 'union')), 7);
  check('intersection', areaOf(P.booleanSubpaths(A, B, 'intersection')), 1);
  check('difference', areaOf(P.booleanSubpaths(A, B, 'difference')), 3);
  check('xor', areaOf(P.booleanSubpaths(A, B, 'xor')), 6);
  const big = sq(0, 0, 4, 4), small = sq(1, 1, 1, 1);
  check('difference w/ hole', areaOf(P.booleanSubpaths(big, small, 'difference')), 15);
  check('contained intersection', areaOf(P.booleanSubpaths(big, small, 'intersection')), 1);
  check('disjoint union', areaOf(P.booleanSubpaths(sq(0, 0, 1, 1), sq(5, 5, 1, 1), 'union')), 2);
  check('shared-edge union', areaOf(P.booleanSubpaths(sq(0, 0, 2, 2), sq(2, 0, 2, 2), 'union')), 8, 0.2);
  check('offset grow', areaOf(P.offset(sq(0, 0, 2, 2), 1, 'miter')), 16, 0.2);
  const simp = P.simplify([G.ellipseSubpath(0, 0, 10, 10)], 0.5);
  check('simplify keeps ring', simp.length && simp[0].closed ? 1 : 0, 1, 0);
}
if (DEV) { try { selfTest(); } catch (err) { console.error('[pathops:test] crashed', err); } }

})();
