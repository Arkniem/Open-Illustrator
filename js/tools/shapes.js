/* Adoby Illistrator — js/tools/shapes.js
   Shape & line tool family: Rectangle (M), Rounded Rectangle, Ellipse (L), Polygon,
   Star, Line Segment (\), Arc, Spiral.

   Behavior:
   - Drag to draw with live preview (node is created on pointerDown, mutated per move,
     committed once on pointerUp with the tool name as the history label).
   - Shift constrains (square / circle / 45deg line / upright polygon-star), Alt draws
     from center, Space (held mid-drag) moves the in-progress shape.
   - Mid-drag keys: ArrowUp/Down change corner radius (Rounded Rect), sides (Polygon),
     points (Star), segments (Spiral). Ctrl adjusts star inner radius / spiral decay
     by pointer distance. Escape cancels the gesture.
   - Click (no drag) opens an Illustrator-style numeric dialog and creates the shape
     at the click point. */
(function () {
'use strict';

const KAPPA = 0.5522847498307936;

/* session-persistent tool parameters (remembered across gestures, like Illustrator) */
const persist = {
  w: 100, h: 100,               /* rect / roundrect / ellipse / arc dialog dims */
  r: 10,                        /* roundrect corner radius */
  sides: 6, polyR: 50,          /* polygon */
  starPoints: 5, starRatio: 0.5, starR1: 50,
  lineLen: 100, lineAngle: 0,
  arcW: 100, arcH: 100,
  spiralR: 50, spiralDecay: 0.8, spiralSegs: 10
};

let drag = null;                /* single in-progress gesture state */

/* ============================== small helpers ============================== */
function fmt(n) { return AI.util.fmt(n, 1); }
function round2(n) { return Math.round((isFinite(n) ? n : 0) * 100) / 100; }
function clampInt(v, lo, hi) { return AI.util.clamp(Math.round(isFinite(v) ? v : lo), lo, hi); }
function rad(deg) { return deg * Math.PI / 180; }

function defaultHint(cfg) {
  return cfg.name + ': drag to draw (Shift constrain, Alt from center, Space move) - click for options';
}

/* normalized visual angle (counterclockwise positive, y-up convention for display) */
function visAngle(p1, p2) {
  let a = -AI.geom.angleDeg(p1, p2);
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

/* current drag rectangle honoring Shift (square) and Alt (from center) */
function dragRect(t) {
  let dx = t.cur.x - t.start.x, dy = t.cur.y - t.start.y;
  if (t.shift) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -m : m;
    dy = dy < 0 ? -m : m;
  }
  if (t.alt) {
    return { x: t.start.x - Math.abs(dx), y: t.start.y - Math.abs(dy), w: Math.abs(dx) * 2, h: Math.abs(dy) * 2 };
  }
  return {
    x: Math.min(t.start.x, t.start.x + dx),
    y: Math.min(t.start.y, t.start.y + dy),
    w: Math.abs(dx), h: Math.abs(dy)
  };
}

/* ============================== geometry builders ============================== */
function ngonSubpath(cx, cy, r, sides, angleDeg) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = rad(angleDeg + i * 360 / sides);
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return AI.geom.polylineToSubpath(pts, true);
}

function starSubpath(cx, cy, rOuter, rInner, points, angleDeg) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const r = (i % 2 === 0) ? rOuter : rInner;
    const a = rad(angleDeg + i * 180 / points);
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return AI.geom.polylineToSubpath(pts, true);
}

/* quarter ellipse: horizontal tangent at p0, vertical tangent at p1 (one cubic) */
function arcQuarterSubpath(p0, p1) {
  const vx = p1.x - p0.x, vy = p0.y - p1.y;
  const a0 = { x: p0.x, y: p0.y, inX: p0.x, inY: p0.y, outX: p0.x + KAPPA * vx, outY: p0.y };
  const a1 = { x: p1.x, y: p1.y, inX: p1.x, inY: p1.y + KAPPA * vy, outX: p1.x, outY: p1.y };
  return { closed: false, points: [a0, a1] };
}

/* cubic list [c1x,c1y,c2x,c2y,x,y] (arcToCubics format) -> open subpath */
function cubicsToSubpath(x0, y0, cubics) {
  const pts = [{ x: x0, y: y0, inX: x0, inY: y0, outX: x0, outY: y0 }];
  for (const c of cubics) {
    const prev = pts[pts.length - 1];
    prev.outX = c[0]; prev.outY = c[1];
    pts.push({ x: c[4], y: c[5], inX: c[2], inY: c[3], outX: c[4], outY: c[5] });
  }
  return { closed: false, points: pts };
}

/* logarithmic spiral: quarter-turn circular-arc segments with decaying radius.
   decay = radius ratio per full turn (~0.8); outer end sits at (radius, angleDeg). */
function spiralSubpath(cx, cy, radius, angleDeg, decay, segments) {
  decay = AI.util.clamp(decay, 0.05, 0.99);
  segments = clampInt(segments, 2, 60);
  if (!(radius > 1e-6)) return { closed: false, points: [AI.geom.anchor(cx, cy)] };
  const q = Math.pow(decay, 0.25);        /* per quarter turn */
  const cubics = [];
  let r = radius, a = angleDeg;
  let px = cx + r * Math.cos(rad(a)), py = cy + r * Math.sin(rad(a));
  const x0 = px, y0 = py;
  for (let i = 0; i < segments; i++) {
    const r2 = r * q, a2 = a + 90;
    const ex = cx + r2 * Math.cos(rad(a2)), ey = cy + r2 * Math.sin(rad(a2));
    const rm = (r + r2) / 2;
    const segs = AI.geom.arcToCubics(px, py, rm, rm, 0, 0, 1, ex, ey);
    for (const s of segs) cubics.push(s);
    px = ex; py = ey; r = r2; a = a2;
  }
  return cubicsToSubpath(x0, y0, cubics);
}

/* ============================== shared shape generator ============================== */
/* Geometry ALWAYS flows through the live-shapes generator (js/wave2/liveshapes.js —
   AI.liveShapes.generate) so subpaths and shape meta can never diverge; the local
   builders above/below remain only as a degraded fallback if that module is absent. */
function shapeSubpaths(shape) {
  if (!shape) return [];
  if (AI.liveShapes && AI.liveShapes.generate) {
    const sps = AI.liveShapes.generate(shape);
    if (sps) return sps;
  }
  switch (shape.type) {
    case 'rect': return [AI.geom.rectSubpath(shape.x, shape.y, shape.w, shape.h)];
    case 'roundrect': return [AI.geom.roundedRectSubpath(shape.x, shape.y, shape.w, shape.h, shape.r || 0)];
    case 'ellipse': return [AI.geom.ellipseSubpath(shape.cx, shape.cy, shape.rx, shape.ry)];
    case 'polygon': return [ngonSubpath(shape.cx, shape.cy, shape.r, shape.sides, shape.rotation || 0)];
    case 'star': return [starSubpath(shape.cx, shape.cy, shape.r1, shape.r2, shape.points, shape.rotation || 0)];
    case 'line': return [AI.geom.polylineToSubpath([{ x: shape.x1, y: shape.y1 }, { x: shape.x2, y: shape.y2 }], false)];
    case 'arc': return [arcQuarterSubpath({ x: shape.x1, y: shape.y1 }, { x: shape.x2, y: shape.y2 })];
    case 'spiral': return [spiralSubpath(shape.cx, shape.cy, shape.r, shape.rotation || 0, shape.decay, shape.segments)];
    default: return [];
  }
}

/* ============================== per-tool live builders ============================== */
/* Each returns { shape, hint }; the subpaths are regenerated from the shape meta. */
function buildRect(t) {
  const r = dragRect(t);
  return {
    shape: { type: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, rotation: 0 },
    hint: 'Rectangle  W: ' + fmt(r.w) + '  H: ' + fmt(r.h)
  };
}

function buildRoundRect(t) {
  const rc = dragRect(t);
  const rr = AI.util.clamp(persist.r, 0, Math.min(rc.w, rc.h) / 2);
  return {
    shape: { type: 'roundrect', x: rc.x, y: rc.y, w: rc.w, h: rc.h, r: rr, rotation: 0 },
    hint: 'Rounded Rect  W: ' + fmt(rc.w) + '  H: ' + fmt(rc.h) + '  R: ' + fmt(rr) + '   (Up/Down radius)'
  };
}

function buildEllipse(t) {
  const rc = dragRect(t);
  const cx = rc.x + rc.w / 2, cy = rc.y + rc.h / 2, rx = rc.w / 2, ry = rc.h / 2;
  return {
    shape: { type: 'ellipse', cx, cy, rx, ry },
    hint: 'Ellipse  W: ' + fmt(rc.w) + '  H: ' + fmt(rc.h)
  };
}

function buildPolygon(t) {
  const c = t.start;
  const d = AI.geom.dist(c, t.cur);
  const a = (t.shift || d < 1e-6) ? -90 : AI.geom.angleDeg(c, t.cur);
  const n = persist.sides;
  return {
    shape: { type: 'polygon', cx: c.x, cy: c.y, r: d, sides: n, rotation: a },
    hint: 'Polygon  R: ' + fmt(d) + '  Sides: ' + n + '   (Up/Down sides)'
  };
}

function buildStar(t) {
  const c = t.start;
  const d = AI.geom.dist(c, t.cur);
  const a = (t.shift || d < 1e-6) ? -90 : AI.geom.angleDeg(c, t.cur);
  if (t.ctrl && t.outerR > 1e-6) {
    /* Ctrl: pointer distance drives the inner radius; outer stays frozen */
    persist.starRatio = AI.util.clamp(d / t.outerR, 0.02, 1);
  } else {
    t.outerR = d;
  }
  const r1 = t.outerR, r2 = r1 * persist.starRatio, n = persist.starPoints;
  return {
    shape: { type: 'star', cx: c.x, cy: c.y, r1, r2, points: n, rotation: a },
    hint: 'Star  R: ' + fmt(r1) + '  r: ' + fmt(r2) + '  Points: ' + n + '   (Up/Down points, Ctrl inner radius)'
  };
}

function buildLine(t) {
  let p2 = { x: t.cur.x, y: t.cur.y };
  if (t.shift) {
    const d = AI.geom.dist(t.start, p2);
    const a = rad(Math.round(AI.geom.angleDeg(t.start, p2) / 45) * 45);
    p2 = { x: t.start.x + d * Math.cos(a), y: t.start.y + d * Math.sin(a) };
  }
  let p1 = { x: t.start.x, y: t.start.y };
  if (t.alt) p1 = { x: 2 * t.start.x - p2.x, y: 2 * t.start.y - p2.y };
  return {
    shape: { type: 'line', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y },
    hint: 'Line  L: ' + fmt(AI.geom.dist(p1, p2)) + '  A: ' + fmt(visAngle(p1, p2)) + ' deg'
  };
}

function buildArc(t) {
  let dx = t.cur.x - t.start.x, dy = t.cur.y - t.start.y;
  if (t.shift) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -m : m;
    dy = dy < 0 ? -m : m;
  }
  let p0 = { x: t.start.x, y: t.start.y };
  const p1 = { x: t.start.x + dx, y: t.start.y + dy };
  if (t.alt) p0 = { x: t.start.x - dx, y: t.start.y - dy };
  return {
    shape: { type: 'arc', x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y },
    hint: 'Arc  W: ' + fmt(Math.abs(p1.x - p0.x)) + '  H: ' + fmt(Math.abs(p1.y - p0.y))
  };
}

function buildSpiral(t) {
  const c = t.start;
  const d = AI.geom.dist(c, t.cur);
  let a = (d < 1e-6) ? 0 : AI.geom.angleDeg(c, t.cur);
  if (t.shift) a = Math.round(a / 45) * 45;
  if (t.ctrl && t.outerR > 1e-6) {
    /* Ctrl: pointer distance relative to frozen radius drives the decay */
    persist.spiralDecay = AI.util.clamp(d / t.outerR, 0.05, 0.99);
  } else {
    t.outerR = d;
  }
  const R = t.outerR, decay = persist.spiralDecay, segs = persist.spiralSegs;
  return {
    shape: { type: 'spiral', cx: c.x, cy: c.y, r: R, decay, segments: segs, rotation: a },
    hint: 'Spiral  R: ' + fmt(R) + '  Decay: ' + fmt(decay * 100) + '%  Segments: ' + segs +
      '   (Up/Down segments, Ctrl decay)'
  };
}

/* ============================== mid-drag key adjusters ============================== */
function radiusStep() { return Math.max(1, Math.round(2 / (AI.canvas.zoom || 1))); }

function keyRoundRect(e, t) {
  if (e.key === 'ArrowUp') { persist.r += radiusStep(); return true; }
  if (e.key === 'ArrowDown') { persist.r = Math.max(0, persist.r - radiusStep()); return true; }
  if (e.key === 'ArrowLeft') { persist.r = 0; return true; }
  if (e.key === 'ArrowRight') { const rc = dragRect(t); persist.r = Math.max(rc.w, rc.h); return true; }
  return false;
}
function keyPolygon(e) {
  if (e.key === 'ArrowUp') { persist.sides = Math.min(20, persist.sides + 1); return true; }
  if (e.key === 'ArrowDown') { persist.sides = Math.max(3, persist.sides - 1); return true; }
  return false;
}
function keyStar(e) {
  if (e.key === 'ArrowUp') { persist.starPoints = Math.min(50, persist.starPoints + 1); return true; }
  if (e.key === 'ArrowDown') { persist.starPoints = Math.max(3, persist.starPoints - 1); return true; }
  return false;
}
function keySpiral(e) {
  if (e.key === 'ArrowUp') { persist.spiralSegs = Math.min(40, persist.spiralSegs + 1); return true; }
  if (e.key === 'ArrowDown') { persist.spiralSegs = Math.max(2, persist.spiralSegs - 1); return true; }
  return false;
}

/* ============================== node creation ============================== */
function finishNode(name, subpaths, shape, label) {
  const node = AI.model.create('path', { name, subpaths, shape: shape || null });
  AI.model.add(node);
  AI.selection.set(node);
  AI.commit(label);
  return node;
}

/* ============================== click dialogs ============================== */
function fld(key, label, value, extra) {
  return Object.assign({ key, label, type: 'number', value: round2(value), unit: 'px' }, extra || {});
}

function rectDialog(pt, alt) {
  AI.ui.prompt('Rectangle', [fld('w', 'Width', persist.w), fld('h', 'Height', persist.h)]).then(v => {
    if (!v) return;
    const w = Math.abs(v.w), h = Math.abs(v.h);
    if (!(w > 0) && !(h > 0)) return;
    persist.w = w; persist.h = h;
    const x = alt ? pt.x - w / 2 : pt.x, y = alt ? pt.y - h / 2 : pt.y;
    finishNode('Rectangle', [AI.geom.rectSubpath(x, y, w, h)], { type: 'rect', x, y, w, h }, 'Rectangle');
  });
}

function roundRectDialog(pt, alt) {
  AI.ui.prompt('Rounded Rectangle', [
    fld('w', 'Width', persist.w), fld('h', 'Height', persist.h),
    fld('r', 'Corner Radius', persist.r, { min: 0 })
  ]).then(v => {
    if (!v) return;
    const w = Math.abs(v.w), h = Math.abs(v.h);
    if (!(w > 0) && !(h > 0)) return;
    persist.w = w; persist.h = h; persist.r = Math.max(0, v.r);
    const x = alt ? pt.x - w / 2 : pt.x, y = alt ? pt.y - h / 2 : pt.y;
    const rr = AI.util.clamp(persist.r, 0, Math.min(w, h) / 2);
    finishNode('Rounded Rectangle', [AI.geom.roundedRectSubpath(x, y, w, h, persist.r)],
      { type: 'roundrect', x, y, w, h, r: rr }, 'Rounded Rectangle');
  });
}

function ellipseDialog(pt, alt) {
  AI.ui.prompt('Ellipse', [fld('w', 'Width', persist.w), fld('h', 'Height', persist.h)]).then(v => {
    if (!v) return;
    const w = Math.abs(v.w), h = Math.abs(v.h);
    if (!(w > 0) && !(h > 0)) return;
    persist.w = w; persist.h = h;
    const cx = alt ? pt.x : pt.x + w / 2, cy = alt ? pt.y : pt.y + h / 2;
    finishNode('Ellipse', [AI.geom.ellipseSubpath(cx, cy, w / 2, h / 2)],
      { type: 'ellipse', cx, cy, rx: w / 2, ry: h / 2 }, 'Ellipse');
  });
}

function polygonDialog(pt) {
  AI.ui.prompt('Polygon', [
    fld('r', 'Radius', persist.polyR, { min: 0 }),
    { key: 'sides', label: 'Sides', type: 'number', value: persist.sides, min: 3, max: 100, step: 1 }
  ]).then(v => {
    if (!v) return;
    const r = Math.abs(v.r), sides = clampInt(v.sides, 3, 100);
    if (!(r > 0)) return;
    persist.polyR = r; persist.sides = sides;
    finishNode('Polygon', [ngonSubpath(pt.x, pt.y, r, sides, -90)],
      { type: 'polygon', cx: pt.x, cy: pt.y, r, sides, angle: -90 }, 'Polygon');
  });
}

function starDialog(pt) {
  AI.ui.prompt('Star', [
    fld('r1', 'Radius 1', persist.starR1, { min: 0 }),
    fld('r2', 'Radius 2', persist.starR1 * persist.starRatio, { min: 0 }),
    { key: 'n', label: 'Points', type: 'number', value: persist.starPoints, min: 3, max: 100, step: 1 }
  ]).then(v => {
    if (!v) return;
    const r1 = Math.abs(v.r1), r2 = Math.abs(v.r2), n = clampInt(v.n, 3, 100);
    if (!(r1 > 0) && !(r2 > 0)) return;
    persist.starR1 = r1;
    persist.starRatio = r1 > 1e-6 ? AI.util.clamp(r2 / r1, 0.02, 1) : persist.starRatio;
    persist.starPoints = Math.min(n, 50);
    finishNode('Star', [starSubpath(pt.x, pt.y, r1, r2, n, -90)],
      { type: 'star', cx: pt.x, cy: pt.y, r1, r2, points: n, angle: -90 }, 'Star');
  });
}

function lineDialog(pt) {
  AI.ui.prompt('Line Segment', [
    fld('len', 'Length', persist.lineLen, { min: 0 }),
    { key: 'ang', label: 'Angle', type: 'number', value: round2(persist.lineAngle), unit: 'deg' }
  ]).then(v => {
    if (!v) return;
    const len = Math.abs(v.len), ang = isFinite(v.ang) ? v.ang : 0;
    if (!(len > 0)) return;
    persist.lineLen = len; persist.lineAngle = ang;
    const p2 = { x: pt.x + len * Math.cos(rad(ang)), y: pt.y - len * Math.sin(rad(ang)) };
    finishNode('Line', [AI.geom.polylineToSubpath([{ x: pt.x, y: pt.y }, p2], false)],
      { type: 'line', x1: pt.x, y1: pt.y, x2: p2.x, y2: p2.y }, 'Line Segment');
  });
}

function arcDialog(pt) {
  AI.ui.prompt('Arc', [fld('w', 'Width', persist.arcW), fld('h', 'Height', persist.arcH)]).then(v => {
    if (!v) return;
    const w = Math.abs(v.w), h = Math.abs(v.h);
    if (!(w > 0) && !(h > 0)) return;
    persist.arcW = w; persist.arcH = h;
    const p0 = { x: pt.x, y: pt.y }, p1 = { x: pt.x + w, y: pt.y - h };
    finishNode('Arc', [arcQuarterSubpath(p0, p1)],
      { type: 'arc', x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y }, 'Arc');
  });
}

function spiralDialog(pt) {
  AI.ui.prompt('Spiral', [
    fld('r', 'Radius', persist.spiralR, { min: 0 }),
    { key: 'decay', label: 'Decay', type: 'number', value: round2(persist.spiralDecay * 100), min: 5, max: 99, unit: '%' },
    { key: 'segs', label: 'Segments', type: 'number', value: persist.spiralSegs, min: 2, max: 60, step: 1 }
  ]).then(v => {
    if (!v) return;
    const r = Math.abs(v.r);
    if (!(r > 0)) return;
    const decay = AI.util.clamp((isFinite(v.decay) ? v.decay : 80) / 100, 0.05, 0.99);
    const segs = clampInt(v.segs, 2, 60);
    persist.spiralR = r; persist.spiralDecay = decay; persist.spiralSegs = segs;
    finishNode('Spiral', [spiralSubpath(pt.x, pt.y, r, 0, decay, segs)],
      { type: 'spiral', cx: pt.x, cy: pt.y, r, decay, segments: segs, angle: 0 }, 'Spiral');
  });
}

/* ============================== drag engine ============================== */
function onWinKeyUp(e) {
  if (drag && (e.key === ' ' || e.key === 'Spacebar')) drag.space = false;
}

function cleanup(t) {
  t.def.ownsArrowKeys = false;
  window.removeEventListener('keyup', onWinKeyUp, true);
  AI.canvas.showSnapHints([]);
  AI.ui.hint(defaultHint(t.cfg));
}

function cancelDrag() {
  if (!drag) return;
  const t = drag; drag = null;
  cleanup(t);
  const node = AI.model.byId(t.nodeId);
  if (node) AI.model.remove(node);   /* no commit: gesture abandoned */
}

function rebuild() {
  if (!drag) return;
  const node = AI.model.byId(drag.nodeId);
  if (!node) { const t = drag; drag = null; cleanup(t); return; }   /* e.g. undo mid-drag */
  const d = drag.cfg.build(drag);
  node.subpaths = d.subpaths;
  node.shape = d.shape || null;
  AI.model.touch();
  if (d.hint) AI.ui.hint(d.hint);
}

function startDrag(def, cfg, e, pt) {
  if (drag) cancelDrag();            /* stale state from a lost pointerup */
  const s = AI.canvas.snap(pt, { tolerance: 5 });
  AI.canvas.showSnapHints(s.hints);
  const node = AI.model.create('path', { name: cfg.nodeName, subpaths: [], shape: null });
  AI.model.add(node);
  drag = {
    cfg, def, nodeId: node.id, exclude: new Set([node.id]),
    start: { x: s.x, y: s.y }, cur: { x: s.x, y: s.y },
    downClient: { x: e.clientX, y: e.clientY },
    dragged: false, space: false,
    shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey,
    outerR: 0
  };
  def.ownsArrowKeys = true;          /* suppress core arrow-nudge only mid-drag */
  window.addEventListener('keyup', onWinKeyUp, true);
  rebuild();
}

function moveDrag(cfg, e, pt) {
  if (!drag || drag.cfg !== cfg) return;
  if (!AI.model.byId(drag.nodeId)) { const t = drag; drag = null; cleanup(t); return; }
  const s = AI.canvas.snap(pt, { exclude: drag.exclude, tolerance: 5 });
  AI.canvas.showSnapHints(s.hints);
  drag.shift = e.shiftKey; drag.alt = e.altKey; drag.ctrl = e.ctrlKey;
  if (!drag.dragged &&
      Math.hypot(e.clientX - drag.downClient.x, e.clientY - drag.downClient.y) >= 3) drag.dragged = true;
  if (drag.space) {                  /* Space: move the in-progress shape */
    drag.start.x += s.x - drag.cur.x;
    drag.start.y += s.y - drag.cur.y;
  }
  drag.cur = { x: s.x, y: s.y };
  rebuild();
}

function endDrag(cfg, e) {
  if (!drag || drag.cfg !== cfg) return;
  const t = drag; drag = null;
  cleanup(t);
  const node = AI.model.byId(t.nodeId);
  if (!t.dragged) {                  /* click: remove live node, show numeric dialog */
    if (node) AI.model.remove(node);
    t.cfg.dialog(t.start, !!(t.alt || (e && e.altKey)));
    return;
  }
  if (!node) return;
  AI.selection.set(node);
  AI.commit(t.cfg.label);
}

function handleDragKey(cfg, e) {
  if (!drag || drag.cfg !== cfg) return false;
  if (e.key === 'Escape') { cancelDrag(); return true; }
  if (e.key === ' ' || e.key === 'Spacebar') { drag.space = true; return true; }
  if (cfg.key && cfg.key(e, drag)) { rebuild(); return true; }
  if (!e.ctrlKey && !e.metaKey) return true;   /* swallow tool-switch keys mid-drag */
  return false;
}

/* ============================== icons (original minimal glyphs) ============================== */
function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor"' +
    ' stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
const ICONS = {
  rect: icon('<rect x="2.5" y="3.5" width="11" height="9"/>'),
  roundrect: icon('<rect x="2.5" y="3.5" width="11" height="9" rx="2.8"/>'),
  ellipse: icon('<circle cx="8" cy="8" r="5.5"/>'),
  polygon: icon('<path d="M8 2 13.2 5 13.2 11 8 14 2.8 11 2.8 5Z"/>'),
  star: icon('<path d="M8 2.8 9.4 6.7 13.5 6.8 10.2 9.3 11.4 13.3 8 10.9 4.6 13.3 5.8 9.3 2.5 6.8 6.6 6.7Z"/>'),
  line: icon('<path d="M3 13 13 3"/>'),
  arc: icon('<path d="M3 13 A10 10 0 0 1 13 3"/>'),
  spiral: icon('<path d="M14 8 A6 6 0 0 0 2 8 A4.5 4.5 0 0 0 11 8 A3 3 0 0 0 5 8 A1.5 1.5 0 0 0 8 8"/>')
};

/* ============================== tool registration ============================== */
function registerShapeTool(cfg) {
  const def = {
    id: cfg.id, name: cfg.name, shortcut: cfg.shortcut || null, icon: cfg.icon,
    group: cfg.group, flyout: cfg.flyout,
    cursor: 'crosshair', selectionUI: 'bbox', ownsArrowKeys: false,
    activate() { AI.ui.hint(defaultHint(cfg)); },
    deactivate() {
      cancelDrag();
      AI.canvas.showSnapHints([]);
      AI.ui.hint('');
    },
    pointerDown(e, pt) { startDrag(def, cfg, e, pt); },
    pointerMove(e, pt) { moveDrag(cfg, e, pt); },
    pointerUp(e, pt) { endDrag(cfg, e); },
    hover(e, pt) {
      if (AI.canvas.isSpacePanning && AI.canvas.isSpacePanning()) return;
      const s = AI.canvas.snap(pt, { tolerance: 5 });
      AI.canvas.showSnapHints(s.hints);
    },
    keyDown(e) { return handleDragKey(cfg, e); }
  };
  AI.tools.register(def);
}

const TOOL_CONFIGS = [
  { id: 'rect', name: 'Rectangle', label: 'Rectangle', nodeName: 'Rectangle', shortcut: 'M',
    group: 80, flyout: 0, icon: ICONS.rect, build: buildRect, key: null, dialog: rectDialog },
  { id: 'roundrect', name: 'Rounded Rectangle', label: 'Rounded Rectangle', nodeName: 'Rounded Rectangle',
    group: 80, flyout: 1, icon: ICONS.roundrect, build: buildRoundRect, key: keyRoundRect, dialog: roundRectDialog },
  { id: 'ellipse', name: 'Ellipse', label: 'Ellipse', nodeName: 'Ellipse', shortcut: 'L',
    group: 80, flyout: 2, icon: ICONS.ellipse, build: buildEllipse, key: null, dialog: ellipseDialog },
  { id: 'polygon', name: 'Polygon', label: 'Polygon', nodeName: 'Polygon',
    group: 80, flyout: 3, icon: ICONS.polygon, build: buildPolygon, key: keyPolygon, dialog: polygonDialog },
  { id: 'star', name: 'Star', label: 'Star', nodeName: 'Star',
    group: 80, flyout: 4, icon: ICONS.star, build: buildStar, key: keyStar, dialog: starDialog },
  { id: 'line', name: 'Line Segment', label: 'Line Segment', nodeName: 'Line', shortcut: '\\',
    group: 70, flyout: 0, icon: ICONS.line, build: buildLine, key: null, dialog: lineDialog },
  { id: 'arc', name: 'Arc', label: 'Arc', nodeName: 'Arc',
    group: 70, flyout: 1, icon: ICONS.arc, build: buildArc, key: null, dialog: arcDialog },
  { id: 'spiral', name: 'Spiral', label: 'Spiral', nodeName: 'Spiral',
    group: 70, flyout: 2, icon: ICONS.spiral, build: buildSpiral, key: keySpiral, dialog: spiralDialog }
];

TOOL_CONFIGS.forEach(registerShapeTool);

})();
