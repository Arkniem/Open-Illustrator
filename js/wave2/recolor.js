/* Adoby Illistrator — wave2/recolor.js
   Edit > Edit Colors:
   - Recolor Artwork… : collects every unique solid color used by the selection (fills, strokes,
     appearance-stack extras, gradient stops, freeform points, pattern tiles), shows an
     old→new assignment list plus an HSB color wheel with one draggable marker per color
     (harmony-linked markers move together, preserving hue deltas), k-means "Reduce to N",
     and a live snapshot-restorable Preview. OK commits a single 'Recolor Artwork'.
   - Invert Colors / Convert to Grayscale / Saturate… : direct per-node style walks. */
(function () {
'use strict';
if (!window.AI || !AI.commands) return;

const el = AI.util.el;
const clamp = AI.util.clamp;
const C = AI.color;
const norm = (h) => String(h || '#000000').toLowerCase();

/* ============================== styles ============================== */
document.head.append(el('style', null, [
  '.rcw-body{display:flex;gap:14px;}',
  '.rcw-left{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;}',
  '.rcw-right{width:238px;flex:none;display:flex;flex-direction:column;gap:8px;}',
  '.rcw-list{overflow-y:auto;max-height:318px;border:1px solid var(--c-border-lt);padding:4px;display:flex;flex-direction:column;gap:2px;}',
  '.rcw-row{display:flex;align-items:center;gap:7px;padding:2px 4px;border-radius:2px;cursor:default;}',
  '.rcw-row.active{background:var(--c-hover);}',
  '.rcw-chip{width:24px;height:16px;border:1px solid var(--c-border-lt);box-shadow:0 0 0 1px #111;flex:none;padding:0;}',
  '.rcw-new{cursor:pointer;}',
  '.rcw-arrow{color:var(--c-text-dim);flex:none;}',
  '.rcw-hex{color:var(--c-text-dim);font-size:10px;width:52px;flex:none;}',
  '.rcw-count{color:var(--c-text-dim);font-size:10px;margin-left:auto;flex:none;}',
  '.rcw-row .ai-icon-btn{flex:none;}',
  '.rcw-wheel{border:1px solid var(--c-border-lt);border-radius:3px;cursor:crosshair;align-self:center;}',
  '.rcw-note{color:var(--c-text-dim);}'
].join('\n')));

/* original glyphs */
const SVGO = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">';
const ICON_LINK = SVGO + '<path d="M6.6 9.4 L9.4 6.6"/><path d="M7.6 4.8 L9.2 3.2 a2.15 2.15 0 0 1 3 3 L10.6 7.8"/><path d="M8.4 11.2 L6.8 12.8 a2.15 2.15 0 0 1 -3 -3 L5.4 8.2"/></svg>';
const ICON_UNLINK = SVGO + '<path d="M8.6 4 L9.6 3 a2.15 2.15 0 0 1 3 3 L11.6 7"/><path d="M7.4 12 L6.4 13 a2.15 2.15 0 0 1 -3 -3 L4.4 9"/><path d="M6.2 6.2 L9.8 9.8" stroke-opacity="0.5"/></svg>';

/* ============================== color walking ============================== */
/* Visit every Paint object reachable from a node (deep: children, appearance extras). */
function eachStylePaint(node, fn) {
  const visit = (n) => {
    if (!n) return;
    const st = n.style;
    if (st) {
      if (st.fill) fn(st.fill);
      if (st.stroke) fn(st.stroke);
      if (Array.isArray(st.extraFills)) for (const ef of st.extraFills) if (ef && ef.paint) fn(ef.paint);
      if (Array.isArray(st.extraStrokes)) for (const es of st.extraStrokes) if (es && es.paint) fn(es.paint);
    }
    if (n.children) n.children.forEach(visit);
  };
  visit(node);
}
/* Visit every {object, key} holding a hex color inside a Paint (solid, stops, freeform points,
   pattern tile artwork). */
function eachColorRef(paint, fn) {
  if (!paint) return;
  if (paint.type === 'color') { if (paint.color) fn(paint, 'color'); return; }
  if (paint.type === 'linear' || paint.type === 'radial') {
    for (const s of paint.stops || []) if (s && s.color) fn(s, 'color');
    return;
  }
  if (paint.type === 'freeform') {
    for (const p of paint.points || []) if (p && p.color) fn(p, 'color');
    return;
  }
  if (paint.type === 'pattern' && paint.def && Array.isArray(paint.def.nodes)) {
    for (const n of paint.def.nodes) eachStylePaint(n, p2 => eachColorRef(p2, fn));
  }
}
function selectionStyled() {
  return AI.selection.get().filter(n => n && n.kind !== 'layer');
}
function transformColors(nodes, xf) {
  for (const n of nodes) {
    eachStylePaint(n, p => eachColorRef(p, (o, k) => {
      const c = norm(o[k]);
      const nc = xf(c);
      if (nc && nc !== c) o[k] = nc;
    }));
  }
}
function runTransform(xf, label) {
  const nodes = selectionStyled();
  if (!nodes.length) return;
  transformColors(nodes, xf);
  AI.model.touch();
  AI.commit(label);
  AI.emit('color:changed');
}
const lumOf = (hex) => { const c = C.parse(hex); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; };

/* ============================== deterministic k-means (RGB) ============================== */
function kmeans(hexes, k) {
  const pts = hexes.map(h => { const c = C.parse(h); return [c.r, c.g, c.b]; });
  const lum = (p) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
  const order = pts.map((p, i) => i).sort((a, b) => (lum(pts[a]) - lum(pts[b])) || (a - b));
  k = Math.max(1, Math.min(k, pts.length));
  const cents = [];
  for (let i = 0; i < k; i++) {
    cents.push(pts[order[Math.floor((i + 0.5) * order.length / k)]].slice());
  }
  const assign = new Array(pts.length).fill(0);
  for (let it = 0; it < 30; it++) {
    let changed = false;
    for (let i = 0; i < pts.length; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const dr = pts[i][0] - cents[c][0], dg = pts[i][1] - cents[c][1], db = pts[i][2] - cents[c][2];
        const d2 = dr * dr + dg * dg + db * db;
        if (d2 < bd - 1e-9) { bd = d2; bi = c; }
      }
      if (assign[i] !== bi) { assign[i] = bi; changed = true; }
    }
    if (!changed && it > 0) break;
    const sums = cents.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      const s = sums[assign[i]];
      s[0] += pts[i][0]; s[1] += pts[i][1]; s[2] += pts[i][2]; s[3]++;
    }
    for (let c = 0; c < k; c++) {
      if (sums[c][3]) cents[c] = [sums[c][0] / sums[c][3], sums[c][1] / sums[c][3], sums[c][2] / sums[c][3]];
    }
  }
  return assign.map(ci => norm(C.toHex(cents[ci][0], cents[ci][1], cents[ci][2])));
}

/* ============================== Recolor Artwork dialog ============================== */
const MAXROWS = 48;

function openRecolor() {
  const selIds = [...AI.selection.ids()];
  const nodes = selectionStyled();
  const counts = new Map();
  for (const n of nodes) {
    eachStylePaint(n, p => eachColorRef(p, (o, k) => {
      const c = norm(o[k]);
      counts.set(c, (counts.get(c) || 0) + 1);
    }));
  }
  if (!counts.size) { AI.ui.toast('The selection has no editable colors.'); return; }

  const olds = [...counts.keys()].sort((a, b) => (lumOf(a) - lumOf(b)) || (a < b ? -1 : 1)).slice(0, MAXROWS);
  const rows = olds.map(cn => {
    const c = C.parse(cn);
    const h = C.rgbToHsv(c.r, c.g, c.b);
    return { old: cn, nu: cn, linked: true, h: h.h, s: h.s, v: h.v, count: counts.get(cn) };
  });
  const rowByOld = new Map(rows.map(r => [r.old, r]));

  const snapshot = structuredClone(AI.doc);
  let committed = false;
  let previewOn = true;
  let activeIdx = 0;
  let pvTimer = null;

  function setRowColor(r, hex) {
    r.nu = norm(hex);
    const c = C.parse(r.nu);
    const h = C.rgbToHsv(c.r, c.g, c.b);
    r.h = h.h; r.s = h.s; r.v = h.v;
  }
  function mappingApply() {
    for (const id of selIds) {
      const n = AI.model.byId(id);
      if (!n || n.kind === 'layer') continue;
      eachStylePaint(n, p => eachColorRef(p, (o, k) => {
        const r = rowByOld.get(norm(o[k]));
        if (r && r.nu !== r.old) o[k] = r.nu;
      }));
    }
  }
  function restore() {
    AI.doc = structuredClone(snapshot);
    AI.emit('doc:changed');
  }
  function schedulePreview() {
    if (!previewOn) return;
    clearTimeout(pvTimer);
    pvTimer = setTimeout(() => {
      restore();
      mappingApply();
      AI.model.touch();
    }, 60);
  }

  /* ---------- left: assignment list ---------- */
  const listEl = el('div', { class: 'rcw-list' });
  const rowEls = rows.map((r, i) => {
    const oldChip = el('span', { class: 'rcw-chip', style: { background: r.old }, title: r.old });
    const newChip = el('button', { class: 'rcw-chip rcw-new', title: 'New color — click to pick' });
    const hexLbl = el('span', { class: 'rcw-hex' }, r.nu);
    const linkBtn = el('button', { class: 'ai-icon-btn', title: 'Linked: moves with harmony / reduce. Click to lock this row.', html: ICON_LINK });
    const rowEl = el('div', { class: 'rcw-row' },
      oldChip, el('span', { class: 'rcw-arrow' }, '→'), newChip, hexLbl, linkBtn,
      el('span', { class: 'rcw-count' }, '×' + r.count));
    rowEl.addEventListener('click', () => { activeIdx = i; syncRows(); drawWheel(); });
    newChip.addEventListener('click', (e) => {
      e.stopPropagation();
      activeIdx = i;
      syncRows(); drawWheel();
      AI.ui.pickColor({
        paint: { type: 'color', color: r.nu, alpha: 1 },
        onChange(p) { setRowColor(r, p.color); syncRows(); drawWheel(); schedulePreview(); },
        onDone() { }
      });
    });
    linkBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      r.linked = !r.linked;
      syncRows(); drawWheel();
    });
    return { rowEl, newChip, hexLbl, linkBtn };
  });
  rowEls.forEach(re => listEl.append(re.rowEl));
  function syncRows() {
    rows.forEach((r, i) => {
      const re = rowEls[i];
      re.newChip.style.background = r.nu;
      re.hexLbl.textContent = r.nu;
      re.linkBtn.innerHTML = r.linked ? ICON_LINK : ICON_UNLINK;
      re.linkBtn.classList.toggle('active', r.linked);
      re.rowEl.classList.toggle('active', i === activeIdx);
    });
  }

  /* ---------- right: HSB wheel ---------- */
  const WSZ = 216, WR = 100;
  const wheel = el('canvas', { width: WSZ, height: WSZ, class: 'rcw-wheel', title: 'Drag a marker to shift its hue/saturation' });
  let wheelBase = null;
  function buildWheelBase() {
    const ctx = wheel.getContext('2d');
    const img = ctx.createImageData(WSZ, WSZ);
    const d = img.data;
    let i = 0;
    for (let y = 0; y < WSZ; y++) {
      for (let x = 0; x < WSZ; x++) {
        const dx = x - WSZ / 2, dy = y - WSZ / 2;
        const rr = Math.sqrt(dx * dx + dy * dy);
        if (rr <= WR + 1) {
          const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
          const s = Math.min(1, rr / WR);
          const c = C.hsvToRgb(h, s, 1);
          d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b;
          d[i + 3] = rr > WR ? Math.max(0, Math.round(255 * (WR + 1 - rr))) : 255;
        }
        i += 4;
      }
    }
    wheelBase = img;
  }
  function markerPos(r) {
    const a = r.h * Math.PI / 180;
    return { x: WSZ / 2 + Math.cos(a) * r.s * WR, y: WSZ / 2 + Math.sin(a) * r.s * WR };
  }
  function drawWheel() {
    if (!wheelBase) buildWheelBase();
    const ctx = wheel.getContext('2d');
    ctx.clearRect(0, 0, WSZ, WSZ);
    ctx.putImageData(wheelBase, 0, 0);
    rows.forEach((r, i) => {
      const p = markerPos(r);
      const rad = i === activeIdx ? 8 : 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad + 1.5, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = r.nu;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = r.linked ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.stroke();
    });
  }
  wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const rct = wheel.getBoundingClientRect();
    const px = (e.clientX - rct.left) * (WSZ / rct.width);
    const py = (e.clientY - rct.top) * (WSZ / rct.height);
    let best = -1, bd = 14;
    rows.forEach((r, i) => {
      const p = markerPos(r);
      const dd = Math.hypot(px - p.x, py - p.y);
      if (dd < bd) { bd = dd; best = i; }
    });
    if (best < 0) return;
    activeIdx = best;
    const start = rows.map(r => ({ h: r.h, s: r.s }));
    syncRows(); drawWheel();
    const move = (ev) => {
      const x = (ev.clientX - rct.left) * (WSZ / rct.width) - WSZ / 2;
      const y = (ev.clientY - rct.top) * (WSZ / rct.height) - WSZ / 2;
      const h = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
      const s = clamp(Math.hypot(x, y) / WR, 0, 1);
      const st0 = start[best];
      const dh = h - st0.h, ds = s - st0.s;
      rows.forEach((r, i) => {
        if (i === best) { r.h = h; r.s = s; }
        else if (harmonyCb.checked && r.linked && rows[best].linked) {
          r.h = ((start[i].h + dh) % 360 + 360) % 360;
          r.s = clamp(start[i].s + ds, 0, 1);
        } else return;
        const rgb = C.hsvToRgb(r.h, r.s, r.v);
        r.nu = norm(C.toHex(rgb.r, rgb.g, rgb.b));
      });
      syncRows(); drawWheel(); schedulePreview();
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });

  /* ---------- reduce / options ---------- */
  const reduceSel = el('select', { class: 'ai-input', title: 'Reduce the palette with k-means clustering' });
  reduceSel.append(el('option', { value: '' }, 'Reduce to…'));
  [1, 2, 3, 4, 5, 6, 8, 12, 16].filter(k => k < rows.length)
    .forEach(k => reduceSel.append(el('option', { value: String(k) }, k + ' color' + (k > 1 ? 's' : ''))));
  reduceSel.append(el('option', { value: 'reset' }, 'Reset to original'));
  reduceSel.addEventListener('change', () => {
    const v = reduceSel.value;
    reduceSel.value = '';
    if (!v) return;
    if (v === 'reset') {
      rows.forEach(r => { if (r.linked) setRowColor(r, r.old); });
    } else {
      const li = rows.map((r, i) => i).filter(i => rows[i].linked);
      if (li.length) {
        const res = kmeans(li.map(i => rows[i].old), Math.min(+v, li.length));
        li.forEach((ri, j) => setRowColor(rows[ri], res[j]));
      }
    }
    syncRows(); drawWheel(); schedulePreview();
  });

  const harmonyCb = el('input', { type: 'checkbox', class: 'ai-check' });
  harmonyCb.checked = true;
  const previewCb = el('input', { type: 'checkbox', class: 'ai-check' });
  previewCb.checked = true;
  previewCb.addEventListener('change', () => {
    previewOn = previewCb.checked;
    clearTimeout(pvTimer);
    if (previewOn) {
      restore();
      mappingApply();
      AI.model.touch();
    } else {
      restore();
    }
  });

  const body = el('div', { class: 'rcw-body' },
    el('div', { class: 'rcw-left' },
      el('div', { class: 'rcw-note' },
        counts.size + ' color' + (counts.size > 1 ? 's' : '') + ' in the selection' +
        (counts.size > rows.length ? ' — showing the first ' + rows.length : '')),
      listEl,
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Reduce'), reduceSel)),
    el('div', { class: 'rcw-right' },
      wheel,
      el('div', { class: 'ai-row' }, harmonyCb, el('span', null, 'Link harmony (move markers together)')),
      el('div', { class: 'ai-row' }, previewCb, el('span', null, 'Preview')),
      el('div', { class: 'rcw-note' },
        'Drag a wheel marker to rotate/shift every linked color while preserving hue deltas. Click a row’s new chip to pick an exact color; the chain icon locks a row.')));

  buildWheelBase();
  syncRows();
  drawWheel();

  AI.ui.dialog({
    title: 'Recolor Artwork',
    body,
    width: 560,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick() {
          committed = true;
          clearTimeout(pvTimer);
          restore();
          mappingApply();
          AI.model.touch();
          AI.commit('Recolor Artwork');
          AI.emit('color:changed');
        }
      }
    ],
    onClose() {
      clearTimeout(pvTimer);
      if (!committed) restore();
    }
  });
}

/* ============================== commands ============================== */
const hasSel = () => !AI.selection.isEmpty();

AI.commands.registerAll([
  {
    id: 'edit.recolor', title: 'Recolor Artwork…', menu: 'Edit/Edit Colors', order: 100,
    enabled: hasSel,
    run: openRecolor
  },
  {
    id: 'edit.invertColors', title: 'Invert Colors', menu: 'Edit/Edit Colors', order: 101,
    enabled: hasSel,
    run() {
      runTransform(hex => {
        const c = C.parse(hex);
        return norm(C.toHex(255 - c.r, 255 - c.g, 255 - c.b));
      }, 'Invert Colors');
    }
  },
  {
    id: 'edit.convertGrayscale', title: 'Convert to Grayscale', menu: 'Edit/Edit Colors', order: 102,
    enabled: hasSel,
    run() {
      runTransform(hex => {
        const g = lumOf(hex);
        return norm(C.toHex(g, g, g));
      }, 'Convert to Grayscale');
    }
  },
  {
    id: 'edit.saturate', title: 'Saturate…', menu: 'Edit/Edit Colors', order: 103,
    enabled: hasSel,
    run() {
      AI.ui.prompt('Saturate', [
        { key: 'amount', label: 'Intensity', type: 'number', value: 20, min: -100, max: 100, unit: '%' }
      ]).then(v => {
        if (!v) return;
        const amt = clamp(v.amount, -100, 100) / 100;
        if (!amt) return;
        runTransform(hex => {
          const c = C.parse(hex);
          const h = C.rgbToHsv(c.r, c.g, c.b);
          const s = amt >= 0 ? h.s + (1 - h.s) * amt : h.s * (1 + amt);
          const rgb = C.hsvToRgb(h.h, clamp(s, 0, 1), h.v);
          return norm(C.toHex(rgb.r, rgb.g, rgb.b));
        }, 'Saturate');
      });
    }
  }
]);

})();
