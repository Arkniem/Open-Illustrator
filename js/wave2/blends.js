/* Adoby Illistrator — wave 2 · Blends
   Object > Blend (Make / Release / Blend Options… / Expand) + the W blend tool.

   A blend is an ordinary group node carrying meta ON the node itself:
     group.blend = { mode:'steps'|'smoothColor'|'distance', value, key1Id, key2Id }
   children = [key1, ...steps, key2, ...steps, key3, ...] — generated steps carry
   node.blendStep = true and locked = true, so they are excluded from hit-testing
   and selection naturally. Steps regenerate deterministically from the keys:
   the same keys + the same options always yield the same geometry (no randomness).

   Auto-update: a debounced 'doc:changed' listener re-hashes every blend group's
   keys (subpaths JSON length + bounds + style) and silently regenerates steps by
   direct mutation + touch() — never a commit — guarded by a reentrancy flag so
   the regeneration's own mutations cannot re-trigger it.                        */
(function () {
'use strict';

/* ============================== tunables ============================== */
const SMOOTH_STEPS = 32;    /* fixed step count for 'smoothColor' (cheap smooth default) */
const MAX_STEPS = 256;      /* hard cap per key pair */
const MAX_SAMPLES = 200;    /* resample cap per subpath pair */
const MIN_SAMPLES = 4;
const DEFAULT_NAMES = { path: '<Path>', text: '<Text>', image: '<Image>', instance: '<Instance>', group: 'Group' };

let lastOptions = { mode: 'steps', value: 8 };   /* remembered for the next Make */
let regenerating = false;                        /* reentrancy guard for auto-regen */
const lastHashes = new Map();                    /* blend group id -> key hash */

/* ============================== small helpers ============================== */
const lerpN = (a, b, t) => a + (b - a) * t;
const isBlendGroup = (n) => !!(n && n.kind === 'group' && n.blend);

function lerpColor(ca, cb, t) {
  const A = AI.color.parse(ca || '#000000'), B = AI.color.parse(cb || '#000000');
  return AI.color.toHex(lerpN(A.r, B.r, t), lerpN(A.g, B.g, t), lerpN(A.b, B.b, t));
}

/* Interpolate two Paints. Color↔color lerps in RGB; matching gradients with the
   same stop count lerp per-stop; anything else snaps to the nearest key at t=0.5. */
function lerpPaint(pa, pb, t) {
  pa = pa || { type: 'none' }; pb = pb || { type: 'none' };
  if (pa.type === 'color' && pb.type === 'color') {
    return {
      type: 'color',
      color: lerpColor(pa.color, pb.color, t),
      alpha: lerpN(pa.alpha === undefined ? 1 : pa.alpha, pb.alpha === undefined ? 1 : pb.alpha, t)
    };
  }
  if (pa.type === pb.type && (pa.type === 'linear' || pa.type === 'radial') &&
      Array.isArray(pa.stops) && Array.isArray(pb.stops) && pa.stops.length === pb.stops.length) {
    const out = AI.util.clone(t < 0.5 ? pa : pb);
    out.stops = pa.stops.map((sa, i) => {
      const sb = pb.stops[i];
      return {
        offset: lerpN(sa.offset || 0, sb.offset || 0, t),
        color: lerpColor(sa.color, sb.color, t),
        alpha: lerpN(sa.alpha === undefined ? 1 : sa.alpha, sb.alpha === undefined ? 1 : sb.alpha, t)
      };
    });
    if (pa.type === 'linear') out.angle = lerpN(pa.angle || 0, pb.angle || 0, t);
    /* user-space coords only survive when both keys define them */
    if (pa.units === 'user' && pb.units === 'user' && pa.coords && pb.coords) {
      const c = {};
      for (const k in pa.coords) if (pb.coords[k] !== undefined) c[k] = lerpN(pa.coords[k], pb.coords[k], t);
      out.coords = c; out.units = 'user';
    } else { delete out.coords; delete out.units; }
    return out;
  }
  return AI.util.clone(t < 0.5 ? pa : pb);
}

function lerpStyle(sa, sb, t) {
  sa = sa || AI.model.defaultStyle(); sb = sb || AI.model.defaultStyle();
  const base = AI.util.clone(t < 0.5 ? sa : sb);
  base.fill = lerpPaint(sa.fill, sb.fill, t);
  base.stroke = lerpPaint(sa.stroke, sb.stroke, t);
  base.strokeWidth = lerpN(sa.strokeWidth === undefined ? 1 : sa.strokeWidth,
                           sb.strokeWidth === undefined ? 1 : sb.strokeWidth, t);
  base.opacity = lerpN(sa.opacity === undefined ? 1 : sa.opacity,
                       sb.opacity === undefined ? 1 : sb.opacity, t);
  return base;
}

function reassignIds(node) {
  node.id = AI.model.uid();
  if (node.children) node.children.forEach(reassignIds);
  return node;
}

/* JSON of nodes with every 'id' stripped — used to detect "nothing actually changed" */
const stripIds = (nodes) => JSON.stringify(nodes, (k, v) => (k === 'id' ? undefined : v));

/* ============================== resampling ============================== */
/* Evenly sample N points along a subpath's flattened polyline (deterministic). */
function sampleSubpath(sp, N) {
  const poly = AI.geom.flattenSubpath(sp, 0.25);
  if (!poly.length) return null;
  const closed = !!sp.closed;
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + AI.geom.dist(poly[i - 1], poly[i]));
  const total = cum[cum.length - 1];
  const out = [];
  if (total < 1e-9 || poly.length < 2) {
    for (let j = 0; j < N; j++) out.push({ x: poly[0].x, y: poly[0].y });
    return out;
  }
  let seg = 0;
  for (let j = 0; j < N; j++) {
    const target = closed ? total * j / N : total * j / (N - 1);
    while (seg < poly.length - 2 && cum[seg + 1] < target) seg++;
    const span = cum[seg + 1] - cum[seg] || 1e-9;
    const tt = AI.util.clamp((target - cum[seg]) / span, 0, 1);
    out.push(AI.geom.lerp(poly[seg], poly[seg + 1], tt));
  }
  return out;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/* Align B's samples to A's so the morph does not twist: match winding direction,
   and (for closed loops) rotate B's start next to A's start. Deterministic. */
function alignSamples(A, B, closedA, closedB) {
  let b = B.slice();
  if (closedA && closedB) {
    if (signedArea(A) * signedArea(b) < 0) b.reverse();
    let bestK = 0, bestD = Infinity;
    for (let k = 0; k < b.length; k++) {
      const d = AI.geom.dist(A[0], b[k]);
      if (d < bestD) { bestD = d; bestK = k; }
    }
    if (bestK) b = b.slice(bestK).concat(b.slice(0, bestK));
  } else if (!closedA && !closedB && b.length > 1) {
    const n = b.length - 1, m = A.length - 1;
    const straight = AI.geom.dist(A[0], b[0]) + AI.geom.dist(A[m], b[n]);
    const flipped = AI.geom.dist(A[0], b[n]) + AI.geom.dist(A[m], b[0]);
    if (flipped < straight) b.reverse();
  }
  return b;
}

const subpathHasCurves = (sp) => sp.points.some(p => AI.geom.hasIn(p) || AI.geom.hasOut(p));

/* Sampled polygon -> anchors; when either source had curves, smooth the handles
   with a Catmull-Rom tangent (deterministic), otherwise keep straight corners. */
function anchorsFromSamples(pts, closed, smooth) {
  const n = pts.length;
  return pts.map((p, i) => {
    if (!smooth || n < 3) return AI.geom.anchor(p.x, p.y);
    const prev = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const next = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6;
    return { x: p.x, y: p.y, inX: p.x - tx, inY: p.y - ty, outX: p.x + tx, outY: p.y + ty };
  });
}

/* Precompute aligned sample pairs for two path nodes; returns geo(t)->subpaths.
   Subpaths pair by index; when the counts differ the last one is reused. */
function pairInterpolator(a, b) {
  const nSub = Math.max(a.subpaths.length, b.subpaths.length);
  const subs = [];
  for (let si = 0; si < nSub; si++) {
    const spA = a.subpaths[Math.min(si, a.subpaths.length - 1)];
    const spB = b.subpaths[Math.min(si, b.subpaths.length - 1)];
    if (!spA || !spB || !spA.points.length || !spB.points.length) continue;
    const N = AI.util.clamp(Math.max(spA.points.length, spB.points.length) * 2, MIN_SAMPLES, MAX_SAMPLES);
    const SA = sampleSubpath(spA, N);
    const SBraw = sampleSubpath(spB, N);
    if (!SA || !SBraw) continue;
    subs.push({
      SA, SB: alignSamples(SA, SBraw, spA.closed, spB.closed),
      closedA: !!spA.closed, closedB: !!spB.closed,
      smooth: subpathHasCurves(spA) || subpathHasCurves(spB)
    });
  }
  return (t) => subs.map(s => {
    const closed = t < 0.5 ? s.closedA : s.closedB;
    const pts = s.SA.map((p, i) => AI.geom.lerp(p, s.SB[i], t));
    return { closed, points: anchorsFromSamples(pts, closed, s.smooth) };
  });
}

/* ============================== step generation ============================== */
function boundsCenter(n) {
  const b = AI.model.bounds(n);
  return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null;
}

function stepCountFor(a, b, meta) {
  const mode = (meta && meta.mode) || 'steps';
  if (mode === 'smoothColor') return SMOOTH_STEPS;
  if (mode === 'distance') {
    const ca = boundsCenter(a), cb = boundsCenter(b);
    if (!ca || !cb) return 0;
    const d = Math.hypot(cb.x - ca.x, cb.y - ca.y);
    return AI.util.clamp(Math.ceil(d / Math.max(0.5, (meta && meta.value) || 20)), 0, MAX_STEPS);
  }
  return AI.util.clamp(Math.round((meta && meta.value) || 8), 1, MAX_STEPS);
}

/* Generate the intermediate nodes between two keys. Path↔path interpolates
   geometry + style; anything else clones the nearest key and lerps position. */
function makeSteps(a, b, meta) {
  const steps = [];
  const count = stepCountFor(a, b, meta);
  if (count <= 0) return steps;
  const bothPaths = a.kind === 'path' && b.kind === 'path';
  const geo = bothPaths ? pairInterpolator(a, b) : null;
  const ca = bothPaths ? null : boundsCenter(a);
  const cb = bothPaths ? null : boundsCenter(b);
  for (let s = 1; s <= count; s++) {
    const t = s / (count + 1);
    let node;
    if (bothPaths) {
      node = AI.model.create('path', {
        subpaths: geo(t),
        style: lerpStyle(a.style, b.style, t),
        shape: null
      });
      const srcW = (t < 0.5 ? a : b).widthProfile;
      if (srcW) node.widthProfile = AI.util.clone(srcW);
    } else {
      const src = t < 0.5 ? a : b;
      node = reassignIds(structuredClone(src));
      const cs = boundsCenter(node);
      if (ca && cb && cs) {
        const dx = lerpN(ca.x, cb.x, t) - cs.x, dy = lerpN(ca.y, cb.y, t) - cs.y;
        if (dx || dy) AI.model.applyMatrix([node], AI.geom.translation(dx, dy));
      }
    }
    node.name = '<Blend Step>';
    node.blendStep = true;
    node.locked = true;     /* naturally excluded from hit-testing & selection */
    node.visible = true;
    steps.push(node);
  }
  return steps;
}

/* ============================== hashing (change detection) ============================== */
function hashNode(n) {
  const b = AI.model.bounds(n);
  let h = n.kind + ':' + (b
    ? Math.round(b.x * 100) / 100 + ',' + Math.round(b.y * 100) / 100 + ',' +
      Math.round(b.w * 100) / 100 + ',' + Math.round(b.h * 100) / 100
    : 'nb');
  if (n.kind === 'path') {
    /* subpaths JSON length + a positional checksum + full (small) style JSON */
    let sum = 0, i = 0;
    for (const sp of n.subpaths || []) {
      for (const p of sp.points) {
        i++;
        sum += p.x * i + p.y * (i + 0.5) + (p.inX + p.outX) * 0.25 + (p.inY + p.outY) * 0.125;
      }
    }
    h += ':' + JSON.stringify(n.subpaths || []).length +
         ':' + Math.round(sum * 1000) / 1000 +
         ':' + JSON.stringify(n.style || 0);
  } else if (n.kind === 'text') {
    h += ':' + (n.text || '').length + ':' + n.x + ',' + n.y +
         ':' + JSON.stringify(n.textStyle || 0) + ':' + JSON.stringify(n.style || 0) +
         ':' + JSON.stringify(n.matrix || 0);
  } else if (n.kind === 'image') {
    h += ':' + (n.href || '').length + ':' + JSON.stringify(n.matrix || 0) +
         ':' + ((n.style && n.style.opacity) === undefined ? 1 : n.style.opacity);
  } else if (n.kind === 'instance') {
    h += ':' + n.symbolId + ':' + JSON.stringify(n.matrix || 0) +
         ':' + (n.opacity === undefined ? 1 : n.opacity);
  } else if (n.kind === 'group') {
    h += ':' + JSON.stringify(n.blend || 0);
    for (const c of n.children || []) h += '(' + hashNode(c) + ')';
  }
  return h;
}

function hashGroup(g) {
  const meta = g.blend || {};
  let h = (meta.mode || '') + '|' + (meta.value || '') + '|';
  for (const c of g.children || []) {
    if (c.blendStep) continue;
    h += c.id + ';' + hashNode(c) + '|';
  }
  return h;
}

/* ============================== regenerate ============================== */
function keysOf(g) { return (g.children || []).filter(c => !c.blendStep); }

/* Rebuild a blend group's steps from its keys. Direct mutation only, no commit,
   no touch — the CALLER calls AI.model.touch() when this returns true. */
function regenerate(g) {
  if (!isBlendGroup(g)) return false;
  const outer = regenerating;
  regenerating = true;
  try {
    const keys = keysOf(g);
    if (keys.length < 2) {
      /* degenerate (keys deleted) — drop stray steps, keep the survivors */
      lastHashes.set(g.id, hashGroup(g));
      if ((g.children || []).length !== keys.length) { g.children = keys; return true; }
      return false;
    }
    g.blend.key1Id = keys[0].id;
    g.blend.key2Id = keys[keys.length - 1].id;
    const next = [];
    for (let i = 0; i < keys.length; i++) {
      next.push(keys[i]);
      if (i + 1 < keys.length) {
        try { next.push.apply(next, makeSteps(keys[i], keys[i + 1], g.blend)); }
        catch (err) { console.error('[blends] step generation failed', err); }
      }
    }
    lastHashes.set(g.id, hashGroup(g));
    if (stripIds(g.children) === stripIds(next)) return false;  /* nothing really changed */
    g.children = next;
    return true;
  } finally {
    regenerating = outer;
  }
}

/* every live blend group (skips generated-step subtrees, e.g. cloned inner blends) */
function collectBlendGroups() {
  const out = [];
  if (!AI.doc) return out;
  AI.model.walk(n => {
    if (n.blendStep) return false;
    if (isBlendGroup(n)) out.push(n);
  });
  return out;
}

/* ============================== auto-update ============================== */
function autoRegen() {
  if (!AI.doc || regenerating) return;
  regenerating = true;
  let changed = false;
  try {
    const groups = collectBlendGroups();
    if (!groups.length && !lastHashes.size) return;
    const seen = new Set();
    for (const g of groups) {
      seen.add(g.id);
      /* steps must stay locked (Unlock All etc. cannot expose them) */
      for (const c of g.children || []) if (c.blendStep && !c.locked) c.locked = true;
      const h = hashGroup(g);
      if (lastHashes.get(g.id) !== h) {
        if (regenerate(g)) changed = true;
      }
    }
    for (const id of [...lastHashes.keys()]) if (!seen.has(id)) lastHashes.delete(id);
  } finally {
    regenerating = false;
  }
  if (changed) AI.model.touch();   /* silent update — the gesture's commit already snapshotted */
}
const scheduleRegen = AI.util.debounce(autoRegen, 150);
AI.on('doc:changed', () => { if (!regenerating && AI.doc) scheduleRegen(); });
AI.on('history:changed', () => { if (!regenerating && AI.doc) scheduleRegen(); });

/* other modules may force a rebuild: AI.emit('object.blend.update', {id}?) */
AI.on('object.blend.update', (data) => {
  if (!AI.doc || regenerating) return;
  const id = typeof data === 'string' ? data : data && (data.id || (data.node && data.node.id));
  let changed = false;
  for (const g of collectBlendGroups()) {
    if (id && g.id !== id) continue;
    if (regenerate(g)) changed = true;
  }
  if (changed) AI.model.touch();
});

/* ============================== make / extend / release / expand ============================== */
/* Group the given nodes (in the given key order) into a blend and generate steps.
   Caller sets selection + commits. Returns the blend group or null. */
function makeBlend(nodes, opts) {
  const keys = [];
  const seen = new Set();
  for (const n of nodes || []) {
    if (!n || n.kind === 'layer' || seen.has(n.id)) continue;
    seen.add(n.id);
    keys.push(n);
  }
  if (keys.length < 2) return null;
  const g = AI.model.group(keys);
  if (!g) return null;
  /* model.group() ordered children by document order — restore the requested key order */
  const byId = new Map(g.children.map(c => [c.id, c]));
  const ordered = keys.map(k => byId.get(k.id)).filter(Boolean);
  if (ordered.length === g.children.length) g.children = ordered;
  g.name = 'Blend';
  g.blend = {
    mode: (opts && opts.mode) || lastOptions.mode,
    value: opts && opts.value !== undefined ? opts.value : lastOptions.value,
    key1Id: '', key2Id: ''
  };
  regenerate(g);
  AI.model.touch();
  return g;
}

/* Append another key to an existing blend (W-tool chain extension). */
function extendBlend(g, node) {
  if (!isBlendGroup(g) || !node || node.id === g.id || node.kind === 'layer') return false;
  let bad = false;
  AI.model.walk(x => { if (x.id === g.id) { bad = true; return false; } }, node);  /* node contains g */
  if (bad) return false;
  let p = AI.model.getParent(node);
  while (p) { if (p.id === g.id) return false; p = AI.model.getParent(p); }        /* already inside g */
  AI.model.reorder(node, g, g.children.length);
  regenerate(g);
  AI.model.touch();
  return true;
}

/* selected blend groups (climbs from selected keys up to their blend container) */
function blendGroupsFromSelection() {
  const out = [], seen = new Set();
  for (const n of AI.selection.get()) {
    let cur = n;
    while (cur) {
      if (isBlendGroup(cur)) {
        if (!seen.has(cur.id)) { seen.add(cur.id); out.push(cur); }
        break;
      }
      cur = AI.model.getParent(cur);
    }
  }
  return out;
}

function releaseSelected() {
  const groups = blendGroupsFromSelection();
  if (!groups.length) return;
  const released = [];
  for (const g of groups) {
    g.children = keysOf(g);            /* drop generated steps */
    delete g.blend;
    lastHashes.delete(g.id);
    released.push.apply(released, AI.model.ungroup(g));
  }
  AI.selection.set(released);
  AI.commit('Release Blend');
}

function expandSelected() {
  const groups = blendGroupsFromSelection();
  if (!groups.length) return;
  const released = [];
  for (const g of groups) {
    for (const c of g.children || []) {
      if (!c.blendStep) continue;
      delete c.blendStep;
      c.locked = false;                /* steps become real, editable objects */
      if (c.name === '<Blend Step>') c.name = DEFAULT_NAMES[c.kind] || '';
    }
    delete g.blend;
    lastHashes.delete(g.id);
    released.push.apply(released, AI.model.ungroup(g));
  }
  AI.selection.set(released);
  AI.commit('Expand Blend');
}

/* ============================== Blend Options dialog (live preview) ============================== */
function showOptions() {
  const groups = blendGroupsFromSelection();
  if (!groups.length) return;
  const el = AI.util.el;
  const ids = groups.map(g => g.id);
  const original = groups.map(g => ({ id: g.id, meta: AI.util.clone(g.blend) }));
  const meta0 = groups[0].blend || lastOptions;
  let mode = meta0.mode || 'steps';
  const vals = {
    steps: mode === 'steps' ? AI.util.clamp(Math.round(meta0.value || 8), 1, MAX_STEPS) : 8,
    distance: mode === 'distance' ? Math.max(0.5, meta0.value || 20) : 20
  };
  const currentValue = () => (mode === 'distance' ? vals.distance : vals.steps);
  let committed = false;

  function apply() {
    let changed = false;
    for (const id of ids) {
      const g = AI.model.byId(id);           /* re-fetch — never hold refs */
      if (!isBlendGroup(g)) continue;
      g.blend.mode = mode;
      g.blend.value = currentValue();
      if (regenerate(g)) changed = true;
    }
    if (changed) AI.model.touch();
  }
  function restore() {
    let changed = false;
    for (const o of original) {
      const g = AI.model.byId(o.id);
      if (!g || !g.blend) continue;
      g.blend = AI.util.clone(o.meta);
      if (regenerate(g)) changed = true;
    }
    if (changed) AI.model.touch();
  }

  const modeSel = el('select', { class: 'ai-input', style: { flex: '1' } });
  [['steps', 'Specified Steps'], ['distance', 'Specified Distance'], ['smoothColor', 'Smooth Color']]
    .forEach(([v, l]) => modeSel.append(el('option', { value: v }, l)));
  modeSel.value = mode;
  const stepsIn = AI.ui.numInput({
    label: 'Steps', value: vals.steps, min: 1, max: MAX_STEPS, step: 1, width: 64,
    onChange: (v) => { vals.steps = AI.util.clamp(Math.round(v) || 1, 1, MAX_STEPS); apply(); }
  });
  const distIn = AI.ui.numInput({
    label: 'Spacing', value: vals.distance, min: 0.5, max: 10000, step: 1, unit: 'px', width: 64,
    onChange: (v) => { vals.distance = Math.max(0.5, v); apply(); }
  });
  const rows = {
    steps: el('div', { class: 'ai-row' }, stepsIn),
    distance: el('div', { class: 'ai-row' }, distIn)
  };
  const smoothNote = el('div', { class: 'ai-row', style: { opacity: '0.65' } },
    'Smooth Color uses ' + SMOOTH_STEPS + ' interpolated steps.');
  function sync() {
    rows.steps.style.display = mode === 'steps' ? '' : 'none';
    rows.distance.style.display = mode === 'distance' ? '' : 'none';
    smoothNote.style.display = mode === 'smoothColor' ? '' : 'none';
  }
  modeSel.addEventListener('change', () => { mode = modeSel.value; sync(); apply(); });
  sync();

  const body = el('div', { class: 'dlg-fields' },
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Spacing:'), modeSel),
    rows.steps, rows.distance, smoothNote,
    el('div', { class: 'ai-row', style: { opacity: '0.65' } },
      ids.length + ' blend' + (ids.length === 1 ? '' : 's') + ' — changes preview live.'));

  AI.ui.dialog({
    title: 'Blend Options', width: 300, body,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          committed = true;
          lastOptions = { mode, value: currentValue() };
          apply();
          AI.commit('Blend Options');
        }
      }
    ],
    onClose: () => { if (!committed) restore(); }
  });
}

/* ============================== commands ============================== */
/* top-level selected candidates (no layers, nothing already living inside a blend) */
function makeEligible() {
  const all = AI.selection.get().filter(n => n && n.kind !== 'layer');
  const ids = new Set(all.map(n => n.id));
  return all.filter(n => {
    let p = AI.model.getParent(n);
    while (p) {
      if (ids.has(p.id) || p.blend) return false;
      p = AI.model.getParent(p);
    }
    return true;
  });
}

AI.commands.registerAll([
  {
    id: 'object.blend.make', title: 'Make', menu: 'Object/Blend', order: 100, accel: 'Ctrl+Alt+B',
    enabled: () => makeEligible().length >= 2,
    run() {
      const nodes = makeEligible();
      if (nodes.length < 2) return;
      const g = makeBlend(nodes);
      if (!g) return;
      AI.selection.set(g);
      AI.commit('Make Blend');
    }
  },
  {
    id: 'object.blend.release', title: 'Release', menu: 'Object/Blend', order: 101, accel: 'Ctrl+Alt+Shift+B',
    enabled: () => blendGroupsFromSelection().length > 0,
    run: releaseSelected
  },
  {
    id: 'object.blend.options', title: 'Blend Options…', menu: 'Object/Blend', order: 102,
    enabled: () => blendGroupsFromSelection().length > 0,
    run: showOptions
  },
  {
    id: 'object.blend.expand', title: 'Expand', menu: 'Object/Blend', order: 103,
    enabled: () => blendGroupsFromSelection().length > 0,
    run: expandSelected
  }
]);

/* ============================== W tool ============================== */
const TOOL_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
  '<circle cx="4.1" cy="11.9" r="2.4"/>' +
  '<circle cx="11.9" cy="4.1" r="2.4"/>' +
  '<circle cx="7.1" cy="8.9" r="0.7" fill="currentColor" stroke="none"/>' +
  '<circle cx="8.9" cy="7.1" r="0.7" fill="currentColor" stroke="none"/>' +
  '</svg>';

let pending = null;     /* id of the first clicked object */
let lastBlend = null;   /* id of the blend group being chained */

AI.tools.register({
  id: 'blend', name: 'Blend', shortcut: 'W', group: 150, flyout: 1,
  icon: TOOL_ICON, cursor: 'crosshair', selectionUI: 'bbox',
  activate() {
    pending = null; lastBlend = null;
    AI.ui.hint('Blend: click two objects to blend them; keep clicking to extend the chain. Enter: options · Esc: reset.');
  },
  deactivate() { pending = null; lastBlend = null; AI.ui.hint(''); },
  pointerDown(e, pt) {
    const hit = AI.canvas.hit(pt, { tolerance: 4 });
    if (!hit || !hit.node) {
      pending = null; lastBlend = null;
      AI.ui.hint('Blend: click an object to start a blend.');
      return;
    }
    const node = hit.node;
    if (isBlendGroup(node)) {          /* pick up an existing blend to extend it */
      lastBlend = node.id; pending = null;
      AI.selection.set(node);
      AI.ui.hint('Blend: click another object to extend this blend.');
      return;
    }
    if (lastBlend) {
      const g = AI.model.byId(lastBlend);
      if (isBlendGroup(g) && extendBlend(g, node)) {
        AI.selection.set(g);
        AI.commit('Extend Blend');
        AI.ui.hint('Blend extended — keep clicking to add more, Esc to finish.');
        return;
      }
      lastBlend = null;
    }
    if (!pending) {
      pending = node.id;
      AI.selection.set(node);
      AI.ui.hint('Blend: now click the object to blend with.');
      return;
    }
    if (pending === node.id) return;
    const a = AI.model.byId(pending);
    pending = null;
    if (!a) {
      pending = node.id;
      AI.selection.set(node);
      return;
    }
    const g = makeBlend([a, node]);    /* key order = click order */
    if (g) {
      AI.selection.set(g);
      AI.commit('Make Blend');
      lastBlend = g.id;
      AI.ui.hint('Blend created — click more objects to extend the chain, Esc to finish.');
    }
  },
  dblClick(e, pt) {
    const hit = AI.canvas.hit(pt);
    if (hit && isBlendGroup(hit.node)) {
      AI.selection.set(hit.node);
      showOptions();
    }
  },
  keyDown(e) {
    if (document.querySelector('.dlg-overlay')) return false;  /* a dialog owns the keyboard */
    if (e.key === 'Escape') {
      pending = null; lastBlend = null;
      AI.ui.hint('Blend: chain reset — click two objects to blend.');
      return true;
    }
    if (e.key === 'Enter' && blendGroupsFromSelection().length) {
      showOptions();
      return true;
    }
    return false;
  }
});

/* ============================== public surface ============================== */
AI.blends = {
  isBlendGroup,
  make: makeBlend,            /* (nodes, {mode,value}?) -> group|null (caller commits) */
  extend: extendBlend,        /* (group, node) -> bool (caller commits) */
  release: releaseSelected,   /* acts on selection, commits */
  expand: expandSelected,     /* acts on selection, commits */
  options: showOptions,
  regenerate,                 /* (group) -> bool changed (caller touches/commits) */
  groups: collectBlendGroups,
  update(id) { AI.emit('object.blend.update', id ? { id } : undefined); }
};

})();
