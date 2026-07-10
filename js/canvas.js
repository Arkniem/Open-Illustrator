/* Adoby Illistrator — canvas: SVG stage, viewport, render pipeline, hit testing,
   rulers, guides, grid, snapping, selection overlays. */
(function () {
'use strict';
const C = AI.canvas = {};
const SVGNS = 'http://www.w3.org/2000/svg';
const RULER = 20;

let vp = null;            /* viewport div */
let svg, defsEl, viewG, artboardsG, gridG, contentG, guidesG, overlayDocG, overlayScreenG;
let rulerTop, rulerLeft, rulerCorner, area;
let renderQueued = false, overlayQueued = false;
let spaceDown = false;

C.zoom = 1; C.panX = 0; C.panY = 0;

/* ============================== wave-2 extension registries ==============================
   nodeBuilders:   [{test(node,opts), build(node,opts,defs)->el|null}] — first match replaces
                   the default build for that node (used by brushes, blends, etc.)
   paintRenderers: paint.type -> fn(paint, defsEl, node) -> {color,opacity}|cssRefString
   geometryHooks:  fn(node, subpaths) -> NEW subpaths|null — render-time geometry (warp, live
                   effects). MUST NOT mutate the input subpaths.
   decorators:     fn(contentG) run after every renderNow (isolation dimming, ghost tiles...)
   interceptors:   fn(phase, e, pt) -> true consumes the event before tool routing.
                   phases: 'down','move','up','dblclick','hover'. An interceptor that consumes
                   'down' receives the rest of that drag ('move' then 'up') exclusively. */
C.nodeBuilders = [];
C.paintRenderers = {};
C.geometryHooks = [];
C.decorators = [];
C.interceptors = [];
let interceptorActive = false;
function runInterceptors(phase, e, pt) {
  for (const f of C.interceptors) {
    try { if (f(phase, e, pt)) return true; } catch (err) { console.error('[AI] interceptor failed', err); }
  }
  return false;
}
C.renderGeometry = function (node) {
  let sps = node.subpaths;
  for (const h of C.geometryHooks) {
    try { const r = h(node, sps); if (r) sps = r; } catch (err) { console.error('[AI] geometryHook failed', err); }
  }
  return sps;
};

/* ============================== init / DOM ============================== */
C.init = function (container) {
  area = AI.util.el('div', { class: 'canvas-area' });
  rulerCorner = AI.util.el('div', { class: 'ruler-corner' });
  rulerTop = AI.util.el('canvas', { class: 'ruler ruler-top' });
  rulerLeft = AI.util.el('canvas', { class: 'ruler ruler-left' });
  vp = AI.util.el('div', { class: 'canvas-viewport', tabindex: '0' });
  area.append(rulerCorner, rulerTop, rulerLeft, vp);
  container.append(area);

  svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'stage');
  defsEl = document.createElementNS(SVGNS, 'defs');
  viewG = AI.util.svgEl('g', { class: 'view' });
  artboardsG = AI.util.svgEl('g', { class: 'artboards' });
  gridG = AI.util.svgEl('g', { class: 'grid' });
  contentG = AI.util.svgEl('g', { class: 'content' });
  guidesG = AI.util.svgEl('g', { class: 'guides' });
  overlayDocG = AI.util.svgEl('g', { class: 'overlay-doc' });
  overlayScreenG = AI.util.svgEl('g', { class: 'overlay-screen' });
  viewG.append(artboardsG, gridG, contentG, guidesG, overlayDocG);
  svg.append(defsEl, viewG, overlayScreenG);
  vp.append(svg);

  C.svg = svg; C.viewport = vp; C.contentG = contentG; C.defs = defsEl;
  C.overlayDoc = overlayDocG; C.overlayScreen = overlayScreenG;

  bindPointer();
  bindWheel();
  bindRulers();
  bindKeys();

  AI.on('doc:changed', () => C.render());
  AI.on('selection:changed', () => C.refreshOverlays());
  AI.on('view:changed', () => { drawRulers(); drawGrid(); drawGuides(); C.refreshOverlays(); });
  window.addEventListener('resize', () => { sizeRulers(); AI.emit('view:changed'); });
  sizeRulers();
  applyView();
};

function sizeRulers() {
  const show = AI.state.prefs.showRulers;
  area.classList.toggle('no-rulers', !show);
  const r = vp.getBoundingClientRect();
  rulerTop.width = Math.max(1, Math.floor(r.width)); rulerTop.height = RULER;
  rulerLeft.width = RULER; rulerLeft.height = Math.max(1, Math.floor(r.height));
}

/* ============================== view transform ============================== */
function applyView() {
  viewG.setAttribute('transform', 'translate(' + C.panX + ' ' + C.panY + ') scale(' + C.zoom + ')');
  AI.emit('view:changed');
}
C.setZoom = function (z, clientPt) {
  z = AI.util.clamp(z, 0.02, 64);
  const r = vp.getBoundingClientRect();
  const fx = clientPt ? clientPt.x - r.left : r.width / 2;
  const fy = clientPt ? clientPt.y - r.top : r.height / 2;
  const dx = (fx - C.panX) / C.zoom, dy = (fy - C.panY) / C.zoom;
  C.zoom = z;
  C.panX = fx - dx * z; C.panY = fy - dy * z;
  applyView();
};
C.zoomIn = (clientPt) => C.setZoom(C.zoom * 1.5, clientPt);
C.zoomOut = (clientPt) => C.setZoom(C.zoom / 1.5, clientPt);
C.setPan = function (x, y) { C.panX = x; C.panY = y; applyView(); };
C.panBy = function (dx, dy) { C.panX += dx; C.panY += dy; applyView(); };
C.fitBounds = function (b, pad) {
  if (!b || !b.w || !b.h) return;
  pad = pad === undefined ? 40 : pad;
  const r = vp.getBoundingClientRect();
  const z = AI.util.clamp(Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h), 0.02, 16);
  C.zoom = z;
  C.panX = (r.width - b.w * z) / 2 - b.x * z;
  C.panY = (r.height - b.h * z) / 2 - b.y * z;
  applyView();
};
C.fitArtboard = function (id) {
  const ab = id ? AI.doc.artboards.find(a => a.id === id) : AI.model.activeArtboard();
  if (ab) C.fitBounds({ x: ab.x, y: ab.y, w: ab.w, h: ab.h });
};
C.fitAll = function () {
  let b = null;
  for (const a of AI.doc.artboards) b = AI.geom.boundsUnion(b, { x: a.x, y: a.y, w: a.w, h: a.h });
  b = AI.geom.boundsUnion(b, AI.model.bounds({ kind: 'group', children: AI.doc.layers, visible: true }));
  C.fitBounds(b);
};
C.actualSize = function () {
  const ab = AI.model.activeArtboard();
  const r = vp.getBoundingClientRect();
  C.zoom = 1;
  if (ab) { C.panX = r.width / 2 - (ab.x + ab.w / 2); C.panY = r.height / 2 - (ab.y + ab.h / 2); }
  applyView();
};

/* ============================== coordinates ============================== */
C.toDoc = function (clientX, clientY) {
  const r = vp.getBoundingClientRect();
  return { x: (clientX - r.left - C.panX) / C.zoom, y: (clientY - r.top - C.panY) / C.zoom };
};
C.toClient = function (pt) {
  const r = vp.getBoundingClientRect();
  return { x: pt.x * C.zoom + C.panX + r.left, y: pt.y * C.zoom + C.panY + r.top };
};
C.eventPoint = (e) => C.toDoc(e.clientX, e.clientY);
C.docRectOfViewport = function () {
  const r = vp.getBoundingClientRect();
  const tl = C.toDoc(r.left, r.top), br = C.toDoc(r.right, r.bottom);
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
};
C.setCursor = (css) => { vp.style.cursor = css || 'default'; };

/* ============================== pointer routing ============================== */
let panning = null, dragging = false, lastDownPt = null;
function tool() { return AI.tools.active(); }
function bindPointer() {
  vp.addEventListener('pointerdown', (e) => {
    vp.focus();
    if (e.button === 1 || (spaceDown && e.button === 0)) {
      panning = { x: e.clientX, y: e.clientY };
      try { vp.setPointerCapture(e.pointerId); } catch (err) { }
      C.setCursor('grabbing');
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    const pt = C.eventPoint(e);
    lastDownPt = pt;
    if (tryGuideDrag(e, pt)) return;
    try { vp.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or stale pointer */ }
    if (runInterceptors('down', e, pt)) { interceptorActive = true; return; }
    dragging = true;
    const t = tool();
    if (t && t.pointerDown) { try { t.pointerDown(e, pt); } catch (err) { console.error(err); } }
  });
  vp.addEventListener('pointermove', (e) => {
    if (panning) {
      C.panBy(e.clientX - panning.x, e.clientY - panning.y);
      panning = { x: e.clientX, y: e.clientY };
      return;
    }
    const pt = C.eventPoint(e);
    if (interceptorActive) { runInterceptors('move', e, pt); return; }
    const t = tool();
    if (dragging) { if (t && t.pointerMove) { try { t.pointerMove(e, pt); } catch (err) { console.error(err); } } }
    else {
      if (runInterceptors('hover', e, pt)) return;
      if (t && t.hover) { try { t.hover(e, pt); } catch (err) { console.error(err); } }
    }
  });
  const up = (e) => {
    if (panning) { panning = null; C.setCursor(spaceDown ? 'grab' : (tool() && tool().cursor) || 'default'); return; }
    if (interceptorActive) { interceptorActive = false; runInterceptors('up', e, C.eventPoint(e)); return; }
    if (!dragging) return;
    dragging = false;
    const pt = C.eventPoint(e);
    const t = tool();
    if (t && t.pointerUp) { try { t.pointerUp(e, pt); } catch (err) { console.error(err); } }
  };
  vp.addEventListener('pointerup', up);
  vp.addEventListener('pointercancel', up);
  vp.addEventListener('dblclick', (e) => {
    const pt = C.eventPoint(e);
    if (runInterceptors('dblclick', e, pt)) return;
    const t = tool();
    if (t && t.dblClick) { try { t.dblClick(e, pt); } catch (err) { console.error(err); } }
  });
  vp.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const t = tool();
    let handled = false;
    if (t && t.contextMenu) { try { handled = t.contextMenu(e, C.eventPoint(e)); } catch (err) { console.error(err); } }
    if (!handled) defaultContextMenu(e);
  });
}
function defaultContextMenu(e) {
  const ids = ['edit.undo', 'edit.redo', null, 'edit.cut', 'edit.copy', 'edit.paste', null,
    'object.group', 'object.ungroup', null, 'select.all', 'select.none'];
  const items = [];
  for (const id of ids) {
    if (id === null) { if (items.length && items[items.length - 1] !== null) items.push(null); continue; }
    const c = AI.commands.get(id);
    if (!c) continue;
    items.push({
      label: AI.commands.title(id), accel: Array.isArray(c.accel) ? c.accel[0] : c.accel,
      disabled: c.enabled ? !c.enabled() : false,
      click: () => AI.commands.run(id)
    });
  }
  if (items.length) AI.ui.contextMenu(items, e.clientX, e.clientY);
}
function bindWheel() {
  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.pow(1.0015, -e.deltaY);
      C.setZoom(C.zoom * factor, { x: e.clientX, y: e.clientY });
    } else if (e.shiftKey) {
      C.panBy(-(e.deltaY + e.deltaX), 0);
    } else {
      C.panBy(-e.deltaX, -e.deltaY);
    }
  }, { passive: false });
}
function bindKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' && !AI.isEditingTarget(e.target)) {
      if (!spaceDown) { spaceDown = true; if (!panning) C.setCursor('grab'); }
      e.preventDefault();
    }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      spaceDown = false;
      if (!panning) C.setCursor((tool() && tool().cursor) || 'default');
    }
  });
}
C.isSpacePanning = () => spaceDown || !!panning;

/* ============================== paints & node building ============================== */
let gradSeq = 0;
function paintAttr(paint, targetDefs, node) {
  if (!paint || paint.type === 'none') return { color: 'none', opacity: 1 };
  if (paint.type === 'color') return { color: paint.color, opacity: paint.alpha === undefined ? 1 : paint.alpha };
  /* module-registered paint types (freeform gradients, ...) — may also override linear/radial */
  const custom = C.paintRenderers[paint.type];
  if (custom) {
    try {
      const r = custom(paint, targetDefs, node);
      if (typeof r === 'string') return { color: r, opacity: 1 };
      if (r && r.color) return r;
    } catch (err) { console.error('[AI] paintRenderer ' + paint.type + ' failed', err); }
    return { color: 'none', opacity: 1 };
  }
  if (paint.type === 'pattern') {
    /* {type:'pattern', def:{nodes:[], w, h}, scale?, rotation?} */
    const def = paint.def || {};
    if (!def.nodes || !def.nodes.length || !def.w || !def.h) return { color: 'none', opacity: 1 };
    const id = 'pat-' + (++gradSeq);
    const p = AI.util.svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: def.w, height: def.h });
    const tf = [];
    if (paint.scale && paint.scale !== 1) tf.push('scale(' + paint.scale + ')');
    if (paint.rotation) tf.push('rotate(' + paint.rotation + ')');
    if (tf.length) p.setAttribute('patternTransform', tf.join(' '));
    for (const n of def.nodes) {
      const el = C.buildNode(n, { forExport: true, defs: targetDefs });
      if (el) p.append(el);
    }
    targetDefs.append(p);
    return { color: 'url(#' + id + ')', opacity: 1 };
  }
  /* gradient */
  const id = 'grad-' + (++gradSeq);
  let g;
  if (paint.type === 'radial') {
    g = AI.util.svgEl('radialGradient', { id });
    if (paint.units === 'user' && paint.coords) {
      g.setAttribute('gradientUnits', 'userSpaceOnUse');
      g.setAttribute('cx', paint.coords.cx); g.setAttribute('cy', paint.coords.cy);
      g.setAttribute('r', paint.coords.r);
      if (paint.coords.fx !== undefined) { g.setAttribute('fx', paint.coords.fx); g.setAttribute('fy', paint.coords.fy); }
    }
  } else {
    g = AI.util.svgEl('linearGradient', { id });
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
  }
  for (const s of paint.stops || []) {
    g.append(AI.util.svgEl('stop', {
      offset: s.offset,
      'stop-color': s.color,
      'stop-opacity': s.alpha === undefined ? 1 : s.alpha
    }));
  }
  targetDefs.append(g);
  return { color: 'url(#' + id + ')', opacity: 1 };
}

/* ---------- arrowhead markers (style.markerStart / style.markerEnd) ---------- */
const MARKER_SHAPES = {
  arrow: { w: 8, h: 8, refX: 9, refY: 5, d: 'M0 0 L9 5 L0 10 L2.6 5 Z' },
  triangle: { w: 8, h: 8, refX: 9, refY: 5, d: 'M0.5 0.5 L9 5 L0.5 9.5 Z' },
  circle: { w: 7, h: 7, refX: 5, refY: 5, d: 'M9 5 A4 4 0 1 1 1 5 A4 4 0 1 1 9 5 Z' },
  square: { w: 7, h: 7, refX: 5, refY: 5, d: 'M1 1 H9 V9 H1 Z' },
  bar: { w: 7, h: 7, refX: 5, refY: 5, d: 'M4.35 0 H5.65 V10 H4.35 Z' }
};
function ensureMarker(type, strokePaint, targetDefs) {
  const def = MARKER_SHAPES[type];
  if (!def) return null;
  const color = strokePaint && strokePaint.type === 'color' ? strokePaint.color : '#000000';
  const alpha = strokePaint && strokePaint.alpha !== undefined ? strokePaint.alpha : 1;
  const id = 'mk-' + type + '-' + color.replace('#', '') + '-' + Math.round(alpha * 100);
  if (!targetDefs.querySelector('#' + id)) {
    const m = AI.util.svgEl('marker', {
      id, viewBox: '0 0 10 10', markerWidth: def.w, markerHeight: def.h,
      refX: def.refX, refY: def.refY, orient: 'auto-start-reverse', markerUnits: 'strokeWidth'
    });
    const shape = AI.util.svgEl('path', { d: def.d, fill: color });
    if (alpha < 1) shape.setAttribute('fill-opacity', alpha);
    m.append(shape);
    targetDefs.append(m);
  }
  return id;
}
function applyMarkers(el, st, targetDefs) {
  if (st.markerStart && MARKER_SHAPES[st.markerStart]) {
    const id = ensureMarker(st.markerStart, st.stroke, targetDefs);
    if (id) el.setAttribute('marker-start', 'url(#' + id + ')');
  }
  if (st.markerEnd && MARKER_SHAPES[st.markerEnd]) {
    const id = ensureMarker(st.markerEnd, st.stroke, targetDefs);
    if (id) el.setAttribute('marker-end', 'url(#' + id + ')');
  }
}

function buildTextEl(node, textDefs) {
  const ts = node.textStyle;
  const t = AI.util.svgEl('text', {
    'font-family': ts.fontFamily,
    'font-size': ts.fontSize,
    'font-weight': ts.fontWeight,
    'font-style': ts.fontStyle
  });
  if (ts.tracking) t.setAttribute('letter-spacing', (ts.tracking / 1000) * ts.fontSize + 'px');
  const deco = [];
  if (ts.underline) deco.push('underline');
  if (ts.strikethrough) deco.push('line-through');
  if (deco.length) t.setAttribute('text-decoration', deco.join(' '));
  if (ts.kerning === false) t.style.fontKerning = 'none';

  /* combined transform: optional node.matrix × horizontal/vertical scale around the anchor */
  const hs = (ts.horizontalScale || 100) / 100, vs = (ts.verticalScale || 100) / 100;
  let tm = node.matrix || null;
  if (hs !== 1 || vs !== 1) {
    const S = AI.geom.scaling(hs, vs, node.x, node.y);
    tm = tm ? AI.geom.mul(tm, S) : S;
  }
  if (tm) t.setAttribute('transform', AI.geom.matToSvg(tm));
  t.dataset.hasTransform = tm ? '1' : '';

  const txt = (s) => ts.textTransform === 'uppercase' ? s.toUpperCase() : (ts.textTransform === 'lowercase' ? s.toLowerCase() : s);

  if (node.pathText && node.pathText.d) {
    t.setAttribute('text-anchor', ts.align === 'center' ? 'middle' : (ts.align === 'right' ? 'end' : 'start'));
    const id = 'tp-' + node.id;
    const p = AI.util.svgEl('path', { id, d: node.pathText.d, fill: 'none' });
    (textDefs || defsEl).append(p);
    const tp = AI.util.svgEl('textPath', { href: '#' + id, startOffset: node.pathText.startOffset || 0 });
    tp.setAttribute('xlink:href', '#' + id);
    tp.textContent = txt(String(node.text || ''));
    t.append(tp);
    return t;
  }

  /* rich layout: per-line absolute positions (indents, alignment, para spacing, baseline shift) */
  t.setAttribute('text-anchor', 'start');
  AI.model.textLayout(node).lines.forEach((line) => {
    const span = AI.util.svgEl('tspan', { x: line.x, y: line.y });
    span.textContent = txt(line.text) || ' ';
    t.append(span);
  });
  return t;
}

/* Build the SVG element for a node. opts: {outline:bool, forExport:bool, defs:Element, _symDepth} */
C.buildNode = function (node, opts) {
  opts = opts || {};
  const targetDefs = opts.defs || defsEl;
  if (!node.visible) return null;
  /* module-registered builders (brushes, generated containers, ...) take precedence */
  for (const nb of C.nodeBuilders) {
    let matched = false;
    try { matched = nb.test && nb.test(node, opts); } catch (err) { console.error(err); }
    if (matched) {
      let cel = null;
      try { cel = nb.build(node, opts, targetDefs); } catch (err) { console.error('[AI] nodeBuilder failed', err); }
      if (cel) return finishNode(node, cel, opts, targetDefs);
    }
  }
  const el = buildNodeCore(node, opts, targetDefs);
  return el ? finishNode(node, el, opts, targetDefs) : null;
};
function finishNode(node, el, opts, targetDefs) {
  el.dataset.id = node.id;
  const outline = opts.outline && !opts.forExport;
  /* live effects (drop shadow, blur, …) are interpreted by the effects module */
  if (!outline && node.style && node.style.effects && node.style.effects.length && AI.effects && AI.effects.apply) {
    try { AI.effects.apply(node, el, targetDefs); } catch (err) { console.error('[AI] effects.apply failed', err); }
  }
  return el;
}
function buildNodeCore(node, opts, targetDefs) {
  let el = null;
  const outline = opts.outline && !opts.forExport;

  if (node.kind === 'layer' || node.kind === 'group') {
    el = AI.util.svgEl('g', {});
    let children = node.children || [];
    if (node.kind === 'group' && node.clip && children.length > 1) {
      const clipSrc = children[0];
      if (clipSrc && clipSrc.kind === 'path') {
        const cp = AI.util.svgEl('clipPath', { id: 'clip-' + node.id });
        cp.append(AI.util.svgEl('path', { d: AI.model.pathD(clipSrc) }));
        targetDefs.append(cp);
        el.setAttribute('clip-path', 'url(#clip-' + node.id + ')');
        children = children.slice(1);
      }
    }
    /* opacity mask: children[0] is the luminance mask source */
    if (node.kind === 'group' && node.mask && children.length > 1) {
      const maskSrc = children[0];
      const msEl = C.buildNode(maskSrc, opts);
      if (msEl) {
        const mk = AI.util.svgEl('mask', { id: 'mask-' + node.id, maskUnits: 'userSpaceOnUse' });
        mk.append(msEl);
        targetDefs.append(mk);
        el.setAttribute('mask', 'url(#mask-' + node.id + ')');
        children = children.slice(1);
      }
    }
    for (const c of children) {
      const ce = C.buildNode(c, opts);
      if (ce) el.append(ce);
    }
    if (node.kind === 'group') {
      if (node.opacity !== undefined && node.opacity < 1) el.setAttribute('opacity', node.opacity);
      if (node.blendMode && node.blendMode !== 'normal') el.style.mixBlendMode = node.blendMode;
    }
  } else if (node.kind === 'path') {
    const st = node.style || {};
    const sps = C.geometryHooks.length ? C.renderGeometry(node) : node.subpaths;
    const d = AI.geom.toPathD(sps);
    if (outline) {
      el = AI.util.svgEl('path', { d, fill: 'none', stroke: '#8a8a8a', 'stroke-width': 1 / C.zoom });
    } else {
      const mkPath = () => AI.util.svgEl('path', { d, 'fill-rule': st.fillRule || 'nonzero' });
      const setFill = (p, paint, op) => {
        const f = paintAttr(paint, targetDefs, node);
        p.setAttribute('fill', f.color);
        const o = f.opacity * (op === undefined ? 1 : op);
        if (o < 1) p.setAttribute('fill-opacity', o);
      };
      const setStroke = (p, sd) => {
        const s = paintAttr(sd.paint, targetDefs, node);
        p.setAttribute('stroke', s.color);
        const o = s.opacity * (sd.opacity === undefined ? 1 : sd.opacity);
        if (o < 1) p.setAttribute('stroke-opacity', o);
        if (s.color !== 'none') {
          p.setAttribute('stroke-width', sd.width === undefined ? 1 : sd.width);
          p.setAttribute('stroke-linecap', sd.cap || 'butt');
          p.setAttribute('stroke-linejoin', sd.join || 'miter');
          if ((sd.join || 'miter') === 'miter') p.setAttribute('stroke-miterlimit', sd.miterLimit || 10);
          if (sd.dash && sd.dash.length) {
            p.setAttribute('stroke-dasharray', sd.dash.join(' '));
            if (sd.dashOffset) p.setAttribute('stroke-dashoffset', sd.dashOffset);
          }
        }
        return s;
      };
      const primaryStroke = {
        paint: st.stroke, width: st.strokeWidth, cap: st.cap, join: st.join, miterLimit: st.miterLimit,
        dash: st.dash, dashOffset: st.dashOffset, align: st.strokeAlign, profile: node.widthProfile
      };
      const extraF = st.extraFills || [], extraS = st.extraStrokes || [];
      const needsOutlineGeom = !!(AI.strokeGeom && AI.strokeGeom.outlineD &&
        (node.widthProfile || (st.strokeAlign && st.strokeAlign !== 'center')));
      if (!extraF.length && !extraS.length && !needsOutlineGeom) {
        /* fast path: a single element, exactly as wave 1 */
        el = mkPath();
        setFill(el, st.fill);
        const s = setStroke(el, primaryStroke);
        if (s.color !== 'none') applyMarkers(el, st, targetDefs);
      } else {
        /* appearance stack: fills bottom-up, then strokes */
        el = AI.util.svgEl('g', {});
        if (st.fill && st.fill.type !== 'none') {
          const p = mkPath(); setFill(p, st.fill); p.setAttribute('stroke', 'none'); el.append(p);
        }
        for (const ef of extraF) {
          if (!ef || !ef.paint || ef.paint.type === 'none') continue;
          const p = mkPath(); setFill(p, ef.paint, ef.opacity); p.setAttribute('stroke', 'none'); el.append(p);
        }
        const strokes = [];
        if (st.stroke && st.stroke.type !== 'none') strokes.push(primaryStroke);
        for (const es of extraS) if (es && es.paint && es.paint.type !== 'none') strokes.push(es);
        for (const sd of strokes) {
          if (AI.strokeGeom && AI.strokeGeom.outlineD && (sd.profile || (sd.align && sd.align !== 'center'))) {
            let od = null;
            try { od = AI.strokeGeom.outlineD(node, sd, sps); } catch (err) { console.error(err); }
            if (od) {
              const p = AI.util.svgEl('path', { d: od, 'fill-rule': 'nonzero', stroke: 'none' });
              setFill(p, sd.paint, sd.opacity);
              el.append(p);
              continue;
            }
          }
          const p = mkPath();
          p.setAttribute('fill', 'none');
          setStroke(p, sd);
          if (sd === primaryStroke) applyMarkers(p, st, targetDefs);
          el.append(p);
        }
      }
      if (st.opacity !== undefined && st.opacity < 1) el.setAttribute('opacity', st.opacity);
      if (st.blendMode && st.blendMode !== 'normal') el.style.mixBlendMode = st.blendMode;
    }
  } else if (node.kind === 'instance') {
    /* symbol instance: rebuild the definition's nodes under the instance transform */
    el = AI.util.svgEl('g', {});
    const sym = ((AI.doc && AI.doc.symbols) || []).find(s => s.id === node.symbolId);
    const depth = opts._symDepth || 0;
    if (sym && depth < 8) {
      const childOpts = Object.assign({}, opts, { _symDepth: depth + 1 });
      for (const c of sym.nodes || []) {
        const ce = C.buildNode(c, childOpts);
        if (ce) el.append(ce);
      }
    }
    if (node.matrix) el.setAttribute('transform', AI.geom.matToSvg(node.matrix));
    if (node.opacity !== undefined && node.opacity < 1) el.setAttribute('opacity', node.opacity);
  } else if (node.kind === 'text') {
    el = buildTextEl(node, targetDefs);
    const st = node.style || {};
    if (outline) {
      el.setAttribute('fill', '#8a8a8a');
      el.setAttribute('stroke', 'none');
    } else {
      const f = paintAttr(st.fill, targetDefs, node), s = paintAttr(st.stroke, targetDefs, node);
      el.setAttribute('fill', f.color);
      if (f.opacity < 1) el.setAttribute('fill-opacity', f.opacity);
      if (s.color !== 'none') {
        el.setAttribute('stroke', s.color);
        el.setAttribute('stroke-width', st.strokeWidth === undefined ? 1 : st.strokeWidth);
      }
      if (st.opacity !== undefined && st.opacity < 1) el.setAttribute('opacity', st.opacity);
      if (st.blendMode && st.blendMode !== 'normal') el.style.mixBlendMode = st.blendMode;
    }
  } else if (node.kind === 'image') {
    el = AI.util.svgEl('image', { x: node.x, y: node.y, width: node.w, height: node.h, preserveAspectRatio: 'none' });
    el.setAttribute('href', node.href);
    if (node.matrix) el.setAttribute('transform', AI.geom.matToSvg(node.matrix));
    const st = node.style || {};
    if (st.opacity !== undefined && st.opacity < 1) el.setAttribute('opacity', st.opacity);
    if (st.blendMode && st.blendMode !== 'normal') el.style.mixBlendMode = st.blendMode;
  }
  return el;
}

/* ============================== render ============================== */
C.render = function () {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; C.renderNow(); });
};
C.renderNow = function () {
  if (!AI.doc) return;
  defsEl.textContent = '';
  drawArtboards();
  drawGrid();
  drawGuides();
  contentG.textContent = '';
  const outline = AI.state.viewMode === 'outline';
  for (const layer of AI.doc.layers) {
    const el = C.buildNode(layer, { outline });
    if (el) contentG.append(el);
  }
  /* trim view: clip everything to the artboards */
  if (AI.state.prefs.trimView) {
    const cp = AI.util.svgEl('clipPath', { id: 'trim-clip' });
    for (const ab of AI.doc.artboards) {
      cp.append(AI.util.svgEl('rect', { x: ab.x, y: ab.y, width: ab.w, height: ab.h }));
    }
    defsEl.append(cp);
    contentG.setAttribute('clip-path', 'url(#trim-clip)');
  } else {
    contentG.removeAttribute('clip-path');
  }
  for (const dec of C.decorators) {
    try { dec(contentG); } catch (err) { console.error('[AI] decorator failed', err); }
  }
  C.refreshOverlays();
  AI.emit('canvas:rendered');
};

function drawArtboards() {
  artboardsG.textContent = '';
  if (!AI.doc) return;
  for (const ab of AI.doc.artboards) {
    const sh = AI.util.svgEl('rect', {
      x: ab.x + 3 / C.zoom, y: ab.y + 3 / C.zoom, width: ab.w, height: ab.h,
      fill: 'rgba(0,0,0,0.35)'
    });
    const r = AI.util.svgEl('rect', {
      x: ab.x, y: ab.y, width: ab.w, height: ab.h,
      fill: '#ffffff', stroke: ab.id === AI.doc.activeArtboardId ? '#3f8ae0' : '#1a1a1a',
      'stroke-width': 1 / C.zoom
    });
    r.dataset.artboard = ab.id;
    const label = AI.util.svgEl('text', {
      x: ab.x, y: ab.y - 6 / C.zoom,
      'font-size': 11 / C.zoom, fill: '#9a9a9a', 'font-family': 'Segoe UI, sans-serif'
    });
    label.textContent = ab.name;
    label.dataset.artboardLabel = ab.id;
    artboardsG.append(sh, r, label);
  }
}

function drawGrid() {
  gridG.textContent = '';
  if (!AI.state.prefs.showGrid || !AI.doc) return;
  const r = C.docRectOfViewport();
  const step = AI.state.prefs.gridSize || 20;
  const sub = Math.max(1, AI.state.prefs.gridSubdiv || 1);
  const minor = step / sub;
  if (minor * C.zoom < 3) return;
  let dMinor = '', dMajor = '';
  const x0 = Math.floor(r.x / minor) * minor, x1 = r.x + r.w;
  const y0 = Math.floor(r.y / minor) * minor, y1 = r.y + r.h;
  for (let x = x0; x <= x1; x += minor) {
    const isMajor = Math.abs(x / step - Math.round(x / step)) < 1e-9;
    (isMajor ? (dMajor += 'M' + x + ' ' + r.y + 'V' + y1) : (dMinor += 'M' + x + ' ' + r.y + 'V' + y1));
  }
  for (let y = y0; y <= y1; y += minor) {
    const isMajor = Math.abs(y / step - Math.round(y / step)) < 1e-9;
    (isMajor ? (dMajor += 'M' + r.x + ' ' + y + 'H' + (r.x + r.w)) : (dMinor += 'M' + r.x + ' ' + y + 'H' + (r.x + r.w)));
  }
  if (dMinor) gridG.append(AI.util.svgEl('path', { d: dMinor, stroke: 'rgba(255,255,255,0.045)', 'stroke-width': 1 / C.zoom, fill: 'none' }));
  if (dMajor) gridG.append(AI.util.svgEl('path', { d: dMajor, stroke: 'rgba(255,255,255,0.09)', 'stroke-width': 1 / C.zoom, fill: 'none' }));
}

function drawGuides() {
  guidesG.textContent = '';
  if (!AI.doc || !AI.state.prefs.showGuides) return;
  const r = C.docRectOfViewport();
  AI.doc.guides.forEach((g, i) => {
    const line = g.axis === 'x'
      ? AI.util.svgEl('line', { x1: g.pos, y1: r.y, x2: g.pos, y2: r.y + r.h })
      : AI.util.svgEl('line', { x1: r.x, y1: g.pos, x2: r.x + r.w, y2: g.pos });
    line.setAttribute('stroke', '#19b7ff');
    line.setAttribute('stroke-width', 1 / C.zoom);
    line.dataset.guide = i;
    guidesG.append(line);
  });
}

/* ============================== rulers & guide dragging ============================== */
function niceStep(minPx) {
  const raw = minPx / C.zoom;
  const steps = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
  for (const s of steps) if (s * C.zoom >= minPx) return s;
  return raw;
}
function drawRulers() {
  if (!AI.state.prefs.showRulers) return;
  const r = vp.getBoundingClientRect();
  if (rulerTop.width !== Math.floor(r.width)) sizeRulersOnly(r);
  const style = getComputedStyle(document.documentElement);
  const bg = style.getPropertyValue('--c-panel').trim() || '#333';
  const fg = style.getPropertyValue('--c-text-dim').trim() || '#999';
  const step = niceStep(60);
  const minor = step / 5;
  [['top', rulerTop], ['left', rulerLeft]].forEach(([which, cv]) => {
    const ctx = cv.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.fillStyle = fg;
    ctx.font = '9px "Segoe UI", sans-serif';
    ctx.beginPath();
    if (which === 'top') {
      const d0 = (0 - C.panX) / C.zoom, d1 = (cv.width - C.panX) / C.zoom;
      for (let v = Math.floor(d0 / minor) * minor; v <= d1; v += minor) {
        const px = Math.round(v * C.zoom + C.panX) + 0.5;
        const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-9;
        ctx.moveTo(px, isMajor ? 4 : 13);
        ctx.lineTo(px, RULER);
        if (isMajor) ctx.fillText(String(Math.round(v)), px + 2, 10);
      }
    } else {
      const d0 = (0 - C.panY) / C.zoom, d1 = (cv.height - C.panY) / C.zoom;
      for (let v = Math.floor(d0 / minor) * minor; v <= d1; v += minor) {
        const py = Math.round(v * C.zoom + C.panY) + 0.5;
        const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-9;
        ctx.moveTo(isMajor ? 4 : 13, py);
        ctx.lineTo(RULER, py);
        if (isMajor) {
          ctx.save();
          ctx.translate(9, py + 2);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText(String(Math.round(v)), -ctx.measureText(String(Math.round(v))).width, 0);
          ctx.restore();
        }
      }
    }
    ctx.stroke();
  });
}
function sizeRulersOnly(r) {
  rulerTop.width = Math.max(1, Math.floor(r.width)); rulerTop.height = RULER;
  rulerLeft.width = RULER; rulerLeft.height = Math.max(1, Math.floor(r.height));
}
function bindRulers() {
  const startGuideDrag = (axis) => (e) => {
    if (AI.state.prefs.lockGuides) return;
    e.preventDefault();
    const move = (ev) => {
      const pt = C.eventPoint(ev);
      showGuidePreview(axis, axis === 'x' ? pt.x : pt.y);
    };
    const up = (ev) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      clearGuidePreview();
      const r = vp.getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
        const pt = C.eventPoint(ev);
        AI.doc.guides.push({ axis, pos: axis === 'x' ? pt.x : pt.y });
        AI.state.prefs.showGuides = true;
        AI.model.touch();
        AI.commit('Make Guide');
      }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  rulerTop.addEventListener('pointerdown', startGuideDrag('y'));
  rulerLeft.addEventListener('pointerdown', startGuideDrag('x'));
}
let guidePreviewEl = null;
function showGuidePreview(axis, pos) {
  clearGuidePreview();
  const r = C.docRectOfViewport();
  guidePreviewEl = axis === 'x'
    ? AI.util.svgEl('line', { x1: pos, y1: r.y, x2: pos, y2: r.y + r.h })
    : AI.util.svgEl('line', { x1: r.x, y1: pos, x2: r.x + r.w, y2: pos });
  guidePreviewEl.setAttribute('stroke', '#19b7ff');
  guidePreviewEl.setAttribute('stroke-dasharray', (4 / C.zoom) + ' ' + (4 / C.zoom));
  guidePreviewEl.setAttribute('stroke-width', 1 / C.zoom);
  overlayDocG.append(guidePreviewEl);
}
function clearGuidePreview() { if (guidePreviewEl) { guidePreviewEl.remove(); guidePreviewEl = null; } }

/* drag existing guides with selection tools */
function tryGuideDrag(e, pt) {
  if (!AI.state.prefs.showGuides || AI.state.prefs.lockGuides) return false;
  const tid = AI.tools.activeId();
  if (tid !== 'select' && tid !== 'direct') return false;
  const tol = 4 / C.zoom;
  const idx = AI.doc.guides.findIndex(g => Math.abs((g.axis === 'x' ? pt.x : pt.y) - g.pos) < tol);
  if (idx < 0) return false;
  const g = AI.doc.guides[idx];
  try { vp.setPointerCapture(e.pointerId); } catch (err) { }
  const move = (ev) => {
    const p = C.eventPoint(ev);
    g.pos = g.axis === 'x' ? p.x : p.y;
    drawGuides();
  };
  const up = (ev) => {
    vp.removeEventListener('pointermove', move);
    vp.removeEventListener('pointerup', up);
    const r = vp.getBoundingClientRect();
    const outside = ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    if (outside) AI.doc.guides.splice(idx, 1);
    AI.model.touch();
    AI.commit(outside ? 'Delete Guide' : 'Move Guide');
  };
  vp.addEventListener('pointermove', move);
  vp.addEventListener('pointerup', up);
  return true;
}

/* ============================== hit testing ============================== */
C.hit = function (pt, opts) {
  opts = opts || {};
  const tol = (opts.tolerance === undefined ? 3 : opts.tolerance) / C.zoom;
  const client = C.toClient(pt);
  const els = document.elementsFromPoint(client.x, client.y);
  for (const el of els) {
    if (!contentG.contains(el)) continue;
    let cur = el;
    while (cur && cur !== contentG) {
      if (cur.dataset && cur.dataset.id) {
        const node = AI.model.byId(cur.dataset.id);
        if (node && hitAllowed(node, opts)) {
          const top = topSelectable(node, opts);
          if (top) return { node: top, leaf: node };
        }
      }
      cur = cur.parentNode;
    }
  }
  /* tolerance pass over path strokes/thin shapes */
  const drawables = AI.model.drawables({ includeLocked: false });
  for (let i = drawables.length - 1; i >= 0; i--) {
    const n = drawables[i];
    if (opts.exclude && opts.exclude.has(n.id)) continue;
    if (n.kind === 'path') {
      const near = AI.geom.nearestOnSubpaths(pt, n.subpaths);
      if (near && near.dist <= Math.max(tol, (n.style && n.style.strokeWidth || 0) / 2 + tol / 2)) {
        const top = topSelectable(n, opts);
        if (top) return { node: top, leaf: n, near };
      }
    } else {
      const b = AI.model.bounds(n);
      if (b && AI.geom.pointInBounds(pt, AI.geom.boundsInflate(b, tol))) {
        const top = topSelectable(n, opts);
        if (top) return { node: top, leaf: n };
      }
    }
  }
  return null;
};
function hitAllowed(node, opts) {
  if (opts.exclude && opts.exclude.has(node.id)) return false;
  if (AI.isolation && AI.isolation.active && AI.isolation.allows && !AI.isolation.allows(node)) return false;
  let cur = node;
  while (cur) {
    if (cur.locked || !cur.visible) return false;
    cur = AI.model.getParent(cur);
  }
  return true;
}
/* climb to the outermost group unless opts.deep (Direct Selection digs into leaves) */
function topSelectable(node, opts) {
  if (opts && opts.deep) return node;
  let cur = node, top = node;
  while (true) {
    const parent = AI.model.getParent(cur);
    if (!parent || parent.kind === 'layer') break;
    /* inside isolation, stop climbing at the isolated container so its contents are selectable */
    if (AI.isolation && AI.isolation.active && AI.isolation.isContainer && AI.isolation.isContainer(parent)) break;
    if (parent.kind === 'group') top = parent;
    cur = parent;
  }
  return top;
}

C.hitAnchor = function (pt, nodes, tol) {
  tol = (tol === undefined ? 5 : tol) / C.zoom;
  const list = nodes || AI.selection.get();
  for (const n of list) {
    if (n.kind !== 'path') continue;
    for (let si = 0; si < n.subpaths.length; si++) {
      const sp = n.subpaths[si];
      for (let pi = 0; pi < sp.points.length; pi++) {
        const p = sp.points[pi];
        if (AI.selection.hasAnchor(n.id, si, pi)) {
          if (Math.hypot(p.outX - pt.x, p.outY - pt.y) < tol && AI.geom.hasOut(p))
            return { node: n, sp: si, pt: pi, which: 'out' };
          if (Math.hypot(p.inX - pt.x, p.inY - pt.y) < tol && AI.geom.hasIn(p))
            return { node: n, sp: si, pt: pi, which: 'in' };
        }
        if (Math.hypot(p.x - pt.x, p.y - pt.y) < tol) return { node: n, sp: si, pt: pi, which: 'anchor' };
      }
    }
  }
  return null;
};
C.hitSegment = function (pt, nodes, tol) {
  tol = (tol === undefined ? 4 : tol) / C.zoom;
  const list = nodes || AI.model.drawables();
  for (let i = list.length - 1; i >= 0; i--) {
    const n = list[i];
    if (n.kind !== 'path') continue;
    const near = AI.geom.nearestOnSubpaths(pt, n.subpaths);
    if (near && near.dist <= tol) return { node: n, sp: near.sp, seg: near.seg, t: near.t, point: near.point };
  }
  return null;
};

/* ============================== selection overlay ============================== */
const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
C.selectionHandles = function () {
  const b = AI.selection.bounds();
  if (!b) return null;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return {
    bounds: b,
    handles: {
      nw: { x: b.x, y: b.y }, n: { x: cx, y: b.y }, ne: { x: b.x + b.w, y: b.y },
      e: { x: b.x + b.w, y: cy }, se: { x: b.x + b.w, y: b.y + b.h }, s: { x: cx, y: b.y + b.h },
      sw: { x: b.x, y: b.y + b.h }, w: { x: b.x, y: cy }
    }
  };
};
C.hitHandle = function (pt) {
  const sh = C.selectionHandles();
  if (!sh) return null;
  const tol = 6 / C.zoom;
  for (const dir of HANDLE_DIRS) {
    const h = sh.handles[dir];
    if (Math.abs(pt.x - h.x) <= tol && Math.abs(pt.y - h.y) <= tol) return { type: 'scale', dir };
  }
  /* rotate zones just outside the corners */
  const rTol = 14 / C.zoom;
  for (const dir of ['nw', 'ne', 'se', 'sw']) {
    const h = sh.handles[dir];
    const d = Math.hypot(pt.x - h.x, pt.y - h.y);
    if (d > tol && d <= rTol && !AI.geom.pointInBounds(pt, sh.bounds)) return { type: 'rotate', dir };
  }
  return null;
};

let marqueeEl = null, snapHintEls = [];
C.drawMarquee = function (rect) {
  if (marqueeEl) { marqueeEl.remove(); marqueeEl = null; }
  if (!rect) return;
  marqueeEl = AI.util.svgEl('rect', {
    x: Math.min(rect.x, rect.x + rect.w), y: Math.min(rect.y, rect.y + rect.h),
    width: Math.abs(rect.w), height: Math.abs(rect.h),
    fill: 'rgba(63,138,224,0.08)', stroke: '#3f8ae0',
    'stroke-width': 1 / C.zoom, 'stroke-dasharray': (3 / C.zoom) + ' ' + (3 / C.zoom)
  });
  overlayDocG.append(marqueeEl);
};
C.showSnapHints = function (hints) {
  snapHintEls.forEach(el => el.remove());
  snapHintEls = [];
  for (const h of hints || []) {
    let el;
    if (h.type === 'v') el = AI.util.svgEl('line', { x1: h.x, y1: h.y1, x2: h.x, y2: h.y2 });
    else if (h.type === 'h') el = AI.util.svgEl('line', { x1: h.x1, y1: h.y, x2: h.x2, y2: h.y });
    else el = AI.util.svgEl('circle', { cx: h.x, cy: h.y, r: 3 / C.zoom, fill: 'none' });
    el.setAttribute('stroke', '#ff4fd8');
    el.setAttribute('stroke-width', 1 / C.zoom);
    overlayDocG.append(el);
    snapHintEls.push(el);
  }
};

C.refreshOverlays = function () {
  if (overlayQueued) return;
  overlayQueued = true;
  requestAnimationFrame(() => { overlayQueued = false; refreshOverlaysNow(); });
};
function refreshOverlaysNow() {
  overlayDocG.textContent = '';
  marqueeEl = null; snapHintEls = []; guidePreviewEl = null;
  if (!AI.doc || AI.state.prefs.hideEdges) return;
  const t = tool();
  const mode = (t && t.selectionUI) || 'bbox';
  if (mode === 'none') return;
  const sel = AI.selection.get();
  if (!sel.length) return;
  const z = C.zoom;

  /* path outlines */
  for (const n of sel) {
    drawNodeOutline(n, z);
  }

  if (mode === 'bbox') {
    const sh = C.selectionHandles();
    if (!sh) return;
    const b = sh.bounds;
    overlayDocG.append(AI.util.svgEl('rect', {
      x: b.x, y: b.y, width: Math.max(b.w, 0.001), height: Math.max(b.h, 0.001),
      fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 / z
    }));
    const s = 7 / z;
    for (const dir of HANDLE_DIRS) {
      const h = sh.handles[dir];
      overlayDocG.append(AI.util.svgEl('rect', {
        x: h.x - s / 2, y: h.y - s / 2, width: s, height: s,
        fill: '#ffffff', stroke: '#3f8ae0', 'stroke-width': 1 / z
      }));
    }
  } else if (mode === 'anchors') {
    for (const n of sel) drawAnchors(n, z);
  }
}
function drawNodeOutline(n, z) {
  if (n.kind === 'path') {
    overlayDocG.append(AI.util.svgEl('path', {
      d: AI.model.pathD(n), fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 / z, 'pointer-events': 'none'
    }));
  } else if (n.kind === 'group' || n.kind === 'layer') {
    for (const c of n.children || []) drawNodeOutline(c, z);
  } else {
    const b = AI.model.bounds(n);
    if (b) overlayDocG.append(AI.util.svgEl('rect', {
      x: b.x, y: b.y, width: b.w, height: b.h, fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 / z
    }));
  }
}
function drawAnchors(n, z) {
  if (n.kind === 'group' || n.kind === 'layer') { (n.children || []).forEach(c => drawAnchors(c, z)); return; }
  if (n.kind !== 'path') return;
  const s = 6 / z;
  n.subpaths.forEach((sp, si) => {
    sp.points.forEach((p, pi) => {
      const selected = AI.selection.hasAnchor(n.id, si, pi);
      /* draw handles for selected anchors and their neighbors */
      let showHandles = selected;
      if (!showHandles) {
        const prev = pi > 0 ? pi - 1 : (sp.closed ? sp.points.length - 1 : -1);
        const next = pi < sp.points.length - 1 ? pi + 1 : (sp.closed ? 0 : -1);
        showHandles = (prev >= 0 && AI.selection.hasAnchor(n.id, si, prev)) ||
                      (next >= 0 && AI.selection.hasAnchor(n.id, si, next));
      }
      if (showHandles) {
        const drawHandle = (hx, hy) => {
          if (hx === p.x && hy === p.y) return;
          overlayDocG.append(AI.util.svgEl('line', {
            x1: p.x, y1: p.y, x2: hx, y2: hy, stroke: '#3f8ae0', 'stroke-width': 1 / z
          }));
          overlayDocG.append(AI.util.svgEl('circle', {
            cx: hx, cy: hy, r: 2.6 / z, fill: '#3f8ae0'
          }));
        };
        if (selected || true) { drawHandle(p.inX, p.inY); drawHandle(p.outX, p.outY); }
      }
      overlayDocG.append(AI.util.svgEl('rect', {
        x: p.x - s / 2, y: p.y - s / 2, width: s, height: s,
        fill: selected ? '#3f8ae0' : '#ffffff', stroke: '#3f8ae0', 'stroke-width': 1 / z,
        transform: 'rotate(45 ' + p.x + ' ' + p.y + ')'
      }));
    });
  });
}

/* ============================== snapping ============================== */
C.snap = function (pt, opts) {
  opts = opts || {};
  const prefs = AI.state.prefs;
  const result = { x: pt.x, y: pt.y, hints: [] };
  if (!prefs.snap) return result;
  const tol = (opts.tolerance || 4) / C.zoom;
  let bestX = null, bestY = null;

  const tryX = (v, hint) => {
    const d = Math.abs(pt.x - v);
    if (d < tol && (!bestX || d < bestX.d)) bestX = { v, d, hint };
  };
  const tryY = (v, hint) => {
    const d = Math.abs(pt.y - v);
    if (d < tol && (!bestY || d < bestY.d)) bestY = { v, d, hint };
  };

  if (prefs.snapToGrid && prefs.showGrid) {
    const g = prefs.gridSize / Math.max(1, prefs.gridSubdiv);
    tryX(Math.round(pt.x / g) * g);
    tryY(Math.round(pt.y / g) * g);
  }
  if (prefs.showGuides) {
    for (const g of AI.doc.guides) {
      if (g.axis === 'x') tryX(g.pos, 'guide'); else tryY(g.pos, 'guide');
    }
  }
  for (const ab of AI.doc.artboards) {
    tryX(ab.x); tryX(ab.x + ab.w); tryX(ab.x + ab.w / 2);
    tryY(ab.y); tryY(ab.y + ab.h); tryY(ab.y + ab.h / 2);
  }
  if (prefs.snapToPoint || prefs.smartGuides) {
    for (const n of AI.model.drawables()) {
      if (opts.exclude && opts.exclude.has(n.id)) continue;
      let skip = false;
      let parent = AI.model.getParent(n);
      while (parent) { if (opts.exclude && opts.exclude.has(parent.id)) { skip = true; break; } parent = AI.model.getParent(parent); }
      if (skip) continue;
      const b = AI.model.bounds(n);
      if (!b) continue;
      /* only consider nearby objects */
      if (Math.abs(b.x + b.w / 2 - pt.x) > 2000 && Math.abs(b.y + b.h / 2 - pt.y) > 2000) continue;
      tryX(b.x); tryX(b.x + b.w); tryX(b.x + b.w / 2);
      tryY(b.y); tryY(b.y + b.h); tryY(b.y + b.h / 2);
      if (n.kind === 'path' && prefs.snapToPoint) {
        for (const sp of n.subpaths) for (const p of sp.points) {
          if (Math.hypot(p.x - pt.x, p.y - pt.y) < tol * 1.5) { tryX(p.x); tryY(p.y); }
        }
      }
    }
  }
  const r = C.docRectOfViewport();
  if (bestX) {
    result.x = bestX.v;
    if (prefs.smartGuides) result.hints.push({ type: 'v', x: bestX.v, y1: r.y, y2: r.y + r.h });
  }
  if (bestY) {
    result.y = bestY.v;
    if (prefs.smartGuides) result.hints.push({ type: 'h', y: bestY.v, x1: r.x, x2: r.x + r.w });
  }
  return result;
};

/* ============================== export rendering ============================== */
/* Standalone SVG string. opts: {artboardId:'id'|null(all), bounds:{x,y,w,h}|null, background:'#fff'|null} */
C.renderToSVGString = function (opts) {
  opts = opts || {};
  let box = opts.bounds;
  if (!box) {
    if (opts.artboardId) {
      const ab = AI.doc.artboards.find(a => a.id === opts.artboardId) || AI.model.activeArtboard();
      box = { x: ab.x, y: ab.y, w: ab.w, h: ab.h };
    } else {
      box = null;
      for (const a of AI.doc.artboards) box = AI.geom.boundsUnion(box, { x: a.x, y: a.y, w: a.w, h: a.h });
    }
  }
  const out = document.createElementNS(SVGNS, 'svg');
  out.setAttribute('xmlns', SVGNS);
  out.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  out.setAttribute('viewBox', box.x + ' ' + box.y + ' ' + box.w + ' ' + box.h);
  out.setAttribute('width', box.w);
  out.setAttribute('height', box.h);
  const d = document.createElementNS(SVGNS, 'defs');
  out.append(d);
  if (opts.background) {
    out.append(AI.util.svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h, fill: opts.background }));
  }
  for (const layer of AI.doc.layers) {
    const el = C.buildNode(layer, { forExport: true, defs: d });
    if (el) out.append(el);
  }
  return new XMLSerializer().serializeToString(out);
};

})();
