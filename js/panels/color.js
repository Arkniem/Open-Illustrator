/* Adoby Illistrator — panels/color.js
   Color, Swatches, Gradient and Color Guide panels + rich color picker override.
   Registers panels at load; touches AI.doc only inside refresh/handlers. */
(function () {
'use strict';

const el = AI.util.el;
const clamp = AI.util.clamp;
const clone = AI.util.clone;
const C = AI.color;

const CHECKER = 'repeating-conic-gradient(#8a8a8a 0% 25%, #cfcfcf 0% 50%) 0 0 / 8px 8px';

/* ============================== shared helpers ============================== */
function alphaOf(x) { return !x || x.alpha === undefined ? 1 : x.alpha; }
function isGradient(p) { return !!p && (p.type === 'linear' || p.type === 'radial'); }
function isGradientAny(p) { return isGradient(p) || (!!p && p.type === 'freeform'); }
function otherTarget() { return AI.state.paintTarget === 'fill' ? 'stroke' : 'fill'; }
function hsvHex(h, s, v) { const c = C.hsvToRgb(h, s, v); return C.toHex(c.r, c.g, c.b); }
function overChecker(css) {
  if (!css) return '';
  if (css.indexOf('gradient') === -1) css = 'linear-gradient(' + css + ',' + css + ')';
  return css + ', ' + CHECKER;
}
function sortStops(stops) { stops.sort((a, b) => a.offset - b.offset); }
function gradBarCss(stops) {
  /* honor midpoint skews when the gradients2 module is present */
  const s = (AI.gradients2 && AI.gradients2.expandStops)
    ? AI.gradients2.expandStops(stops)
    : [...stops].sort((a, b) => a.offset - b.offset);
  return 'linear-gradient(to right,' +
    s.map(x => C.css(x.color, alphaOf(x)) + ' ' + (Math.round(x.offset * 1000) / 10) + '%').join(',') + ')';
}
function interpAt(stops, off) {
  const s = [...stops].sort((a, b) => a.offset - b.offset);
  if (!s.length) return { color: '#000000', alpha: 1 };
  if (off <= s[0].offset) return { color: s[0].color, alpha: alphaOf(s[0]) };
  const last = s[s.length - 1];
  if (off >= last.offset) return { color: last.color, alpha: alphaOf(last) };
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (off >= a.offset && off <= b.offset) {
      const span = (b.offset - a.offset) || 1;
      const t = (off - a.offset) / span;
      const ca = C.parse(a.color), cb = C.parse(b.color);
      return {
        color: C.toHex(ca.r + (cb.r - ca.r) * t, ca.g + (cb.g - ca.g) * t, ca.b + (cb.b - ca.b) * t),
        alpha: alphaOf(a) + (alphaOf(b) - alphaOf(a)) * t
      };
    }
  }
  return { color: last.color, alpha: alphaOf(last) };
}
function panelVisible(id) {
  const body = AI.panels.element(id);
  if (!body || !body.isConnected) return false;
  const wrap = body.closest('.panel');
  return !!wrap && !wrap.classList.contains('hidden') && !wrap.classList.contains('collapsed');
}
function iconBtn(title, svg, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: svg });
  b.addEventListener('click', onClick);
  return b;
}

/* original minimal glyphs */
const SVGO = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">';
const ICON_NEW = SVGO + '<rect x="2.5" y="2.5" width="9" height="9"/><line x1="12.5" y1="9" x2="12.5" y2="14"/><line x1="10" y1="11.5" x2="15" y2="11.5"/></svg>';
const ICON_TRASH = SVGO + '<line x1="3" y1="4.5" x2="13" y2="4.5"/><path d="M4.5 4.5 L5.2 13.5 L10.8 13.5 L11.5 4.5"/><path d="M6.2 4.5 L6.2 3 L9.8 3 L9.8 4.5"/><line x1="8" y1="6.8" x2="8" y2="11.2"/></svg>';
const ICON_GRADSAVE = SVGO + '<rect x="2.5" y="5.5" width="11" height="6"/><line x1="5" y1="5.5" x2="5" y2="11.5" opacity="0.85"/><line x1="7.5" y1="5.5" x2="7.5" y2="11.5" opacity="0.55"/><line x1="10" y1="5.5" x2="10" y2="11.5" opacity="0.3"/></svg>';
const ICON_REV = SVGO + '<path d="M3 5.5 H11"/><path d="M9 3 L11.5 5.5 L9 8"/><path d="M13 10.5 H5"/><path d="M7 8 L4.5 10.5 L7 13"/></svg>';

/* ============================== injected styles ============================== */
document.head.append(el('style', null, [
  '.colorpnl-proxy{position:relative;width:30px;height:26px;flex:none;}',
  '.colorpnl-proxy-fill,.colorpnl-proxy-stroke{position:absolute;width:16px;height:16px;border:1px solid var(--c-border-lt);box-shadow:0 0 0 1px #111;cursor:pointer;background:#fff;}',
  '.colorpnl-proxy-fill{left:0;top:0;z-index:1;}',
  '.colorpnl-proxy-stroke{left:10px;top:8px;}',
  '.colorpnl-proxy-stroke i{position:absolute;inset:4px;background:var(--c-panel);border:1px solid var(--c-border-lt);pointer-events:none;z-index:3;}',
  '.colorpnl-proxy-fill.front,.colorpnl-proxy-stroke.front{z-index:2;outline:1px solid var(--c-accent);}',
  '.colorpnl-none::before{content:"";position:absolute;inset:0;background:linear-gradient(to top right,transparent 44%,#e04f4f 46%,#e04f4f 54%,transparent 56%);z-index:2;pointer-events:none;}',
  '.colorpnl-slider{-webkit-appearance:none;appearance:none;flex:1;min-width:0;height:11px;border:1px solid var(--c-border-lt);border-radius:2px;background:#808080;}',
  '.colorpnl-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:9px;height:17px;border-radius:2px;background:#e8e8e8;border:1px solid #1a1a1a;box-shadow:0 0 2px rgba(0,0,0,0.7);cursor:ew-resize;}',
  '.colorpnl-slider::-moz-range-thumb{width:9px;height:17px;border-radius:2px;background:#e8e8e8;border:1px solid #1a1a1a;cursor:ew-resize;}',
  '.colorpnl-num{width:38px;}',
  '.colorpnl-hex{width:64px;}',
  '.colorpnl-spectrum{display:block;width:100%;height:36px;margin-top:6px;border:1px solid var(--c-border-lt);cursor:crosshair;}',
  '.colorpnl-special{padding:4px 0;color:var(--c-text-dim);}',
  '.swpnl-none{background:#fff !important;position:relative;}',
  '.swpnl-none::before{content:"";position:absolute;inset:0;background:linear-gradient(to top right,transparent 44%,#e04f4f 46%,#e04f4f 54%,transparent 56%);pointer-events:none;}',
  '.swpnl-large .swatch{width:26px;height:26px;}',
  '.swpnl-bar{justify-content:flex-end;margin-top:6px;}',
  '.swpnl-bar .ai-icon-btn:disabled{opacity:0.4;pointer-events:none;}',
  '.gradpnl-bar{position:relative;height:18px;border:1px solid var(--c-border-lt);background:' + CHECKER + ';cursor:copy;margin-top:4px;}',
  '.gradpnl-bar-fill{position:absolute;inset:0;}',
  '.gradpnl-strip{position:relative;height:15px;margin-bottom:6px;}',
  '.gradpnl-stop{position:absolute;top:3px;width:11px;height:12px;transform:translateX(-50%);border:1px solid #111;box-shadow:0 0 0 1px #999;padding:0;cursor:pointer;border-radius:1px;}',
  '.gradpnl-stop::before{content:"";position:absolute;left:50%;top:-5px;transform:translateX(-50%);border:4px solid transparent;border-bottom:4px solid #999;border-top:none;}',
  '.gradpnl-stop.selected{outline:2px solid var(--c-accent);}',
  '.gradpnl-note{color:var(--c-text-dim);margin-bottom:4px;}',
  '.gradpnl-stopswatch{width:18px;height:18px;flex:none;}',
  '.cgp-label{color:var(--c-text-dim);margin:6px 0 2px;}',
  '.cgp-base{display:inline-block;width:22px;height:22px;flex:none;}',
  '.cpk-top{display:flex;gap:8px;}',
  '.cpk-sv{border:1px solid var(--c-border-lt);cursor:crosshair;flex:none;}',
  '.cpk-hue{border:1px solid var(--c-border-lt);cursor:ns-resize;flex:none;}',
  '.cpk-side{display:flex;flex-direction:column;gap:4px;flex:1;min-width:60px;}',
  '.cpk-prev{border:1px solid var(--c-border-lt);height:64px;display:flex;flex-direction:column;background:' + CHECKER + ';}',
  '.cpk-prevblock{flex:1;}',
  '.cpk-prevlabel{color:var(--c-text-dim);text-align:center;}',
  '.cpk-cols{display:flex;gap:16px;margin-top:8px;}',
  '.cpk-col{flex:1;}',
  '.cpk-num{width:44px;}',
  '.cpk-frow{margin:2px 0;}',
  '.cpk-cmyk{display:flex;gap:8px;flex-wrap:wrap;}',
  '.cpk-cmyk .cpk-num{width:34px;}',
  '.cpk-hexin{width:70px;}',
  '.cpk-swatches{display:flex;flex-wrap:wrap;gap:3px;margin-top:8px;max-height:60px;overflow-y:auto;}',
  '.gradpnl-mid{position:absolute;top:-2px;width:7px;height:7px;transform:translateX(-50%) rotate(45deg);background:#d8d8d8;border:1px solid #111;box-shadow:0 0 0 1px #777;padding:0;cursor:ew-resize;z-index:2;}',
  '.gradpnl-mid.active{background:var(--c-accent);}',
  '.gradpnl-target{color:var(--c-text-dim);font-size:10px;padding:0 4px;border:1px solid var(--c-border-lt);border-radius:2px;flex:none;}',
  '.ffgrad-list{display:flex;flex-direction:column;gap:2px;margin:4px 0;max-height:150px;overflow-y:auto;}',
  '.ffgrad-list .ai-row{margin:0;}'
].join('\n')));

/* ====================================================================== */
/* 1) COLOR PANEL                                                         */
/* ====================================================================== */
(function colorPanel() {
  let built = false;
  const cp = {};
  let model = 'RGB';
  let M = { h: 0, s: 0, v: 1 };   /* master HSV */
  let A = 1;                      /* alpha 0..1 */
  let chanRows = [];

  const MODELS = {
    RGB: {
      chans: [{ label: 'R', max: 255 }, { label: 'G', max: 255 }, { label: 'B', max: 255 }],
      get() { const c = C.hsvToRgb(M.h, M.s, M.v); return [Math.round(c.r), Math.round(c.g), Math.round(c.b)]; },
      set(vals) {
        const hsv = C.rgbToHsv(vals[0], vals[1], vals[2]);
        if (!hsv.s) hsv.h = M.h;
        if (!hsv.v) { hsv.h = M.h; hsv.s = M.s; }
        M = hsv;
      },
      track(i) {
        const v = this.get(), lo = v.slice(), hi = v.slice();
        lo[i] = 0; hi[i] = 255;
        return 'linear-gradient(to right,' + C.toHex(lo[0], lo[1], lo[2]) + ',' + C.toHex(hi[0], hi[1], hi[2]) + ')';
      }
    },
    HSB: {
      chans: [{ label: 'H', max: 360 }, { label: 'S', max: 100 }, { label: 'B', max: 100 }],
      get() { return [Math.round(M.h), Math.round(M.s * 100), Math.round(M.v * 100)]; },
      set(vals) { M = { h: clamp(vals[0], 0, 360), s: clamp(vals[1], 0, 100) / 100, v: clamp(vals[2], 0, 100) / 100 }; },
      track(i) {
        if (i === 0) {
          const cs = [];
          for (let k = 0; k <= 6; k++) cs.push(hsvHex(k * 60, 1, 1));
          return 'linear-gradient(to right,' + cs.join(',') + ')';
        }
        if (i === 1) return 'linear-gradient(to right,' + hsvHex(M.h, 0, M.v) + ',' + hsvHex(M.h, 1, M.v) + ')';
        return 'linear-gradient(to right,' + hsvHex(M.h, M.s, 0) + ',' + hsvHex(M.h, M.s, 1) + ')';
      }
    },
    CMYK: {
      chans: [{ label: 'C', max: 100 }, { label: 'M', max: 100 }, { label: 'Y', max: 100 }, { label: 'K', max: 100 }],
      get() {
        const c = C.hsvToRgb(M.h, M.s, M.v);
        const k = C.rgbToCmyk(c.r, c.g, c.b);
        return [Math.round(k.c * 100), Math.round(k.m * 100), Math.round(k.y * 100), Math.round(k.k * 100)];
      },
      set(vals) {
        const rgb = C.cmykToRgb(vals[0] / 100, vals[1] / 100, vals[2] / 100, vals[3] / 100);
        const hsv = C.rgbToHsv(rgb.r, rgb.g, rgb.b);
        if (!hsv.s) hsv.h = M.h;
        if (!hsv.v) { hsv.h = M.h; hsv.s = M.s; }
        M = hsv;
      },
      track(i) {
        const v = this.get().map(x => x / 100), lo = v.slice(), hi = v.slice();
        lo[i] = 0; hi[i] = 1;
        const a = C.cmykToRgb(lo[0], lo[1], lo[2], lo[3]);
        const b = C.cmykToRgb(hi[0], hi[1], hi[2], hi[3]);
        return 'linear-gradient(to right,' + C.toHex(a.r, a.g, a.b) + ',' + C.toHex(b.r, b.g, b.b) + ')';
      }
    },
    Grayscale: {
      /* single K (black) slider mapping to equal RGB: 0% = white, 100% = black */
      chans: [{ label: 'K', max: 100 }],
      get() {
        const c = C.hsvToRgb(M.h, M.s, M.v);
        const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
        return [Math.round(100 - (lum / 255) * 100)];
      },
      set(vals) {
        const k = clamp(vals[0], 0, 100);
        M = { h: M.h, s: 0, v: 1 - k / 100 };
      },
      track() { return 'linear-gradient(to right,#ffffff,#000000)'; }
    },
    'Web Safe RGB': {
      chans: [
        { label: 'R', max: 255, step: 51 },
        { label: 'G', max: 255, step: 51 },
        { label: 'B', max: 255, step: 51 }
      ],
      get() {
        const c = C.hsvToRgb(M.h, M.s, M.v);
        return [c.r, c.g, c.b].map(x => clamp(Math.round(x / 51) * 51, 0, 255));
      },
      set(vals) {
        const v = vals.map(x => clamp(Math.round(x / 51) * 51, 0, 255));
        const hsv = C.rgbToHsv(v[0], v[1], v[2]);
        if (!hsv.s) hsv.h = M.h;
        if (!hsv.v) { hsv.h = M.h; hsv.s = M.s; }
        M = hsv;
      },
      track(i) {
        const v = this.get(), lo = v.slice(), hi = v.slice();
        lo[i] = 0; hi[i] = 255;
        return 'linear-gradient(to right,' + C.toHex(lo[0], lo[1], lo[2]) + ',' + C.toHex(hi[0], hi[1], hi[2]) + ')';
      }
    }
  };

  function hexNow() { return hsvHex(M.h, M.s, M.v); }

  function apply() {
    const paint = { type: 'color', color: hexNow(), alpha: Math.round(A * 1000) / 1000 };
    AI.setActivePaint(paint, AI.state.paintTarget);
    AI.commitDebounced('Color');
  }

  function onChan(i, raw) {
    const md = MODELS[model];
    const vals = md.get();
    vals[i] = clamp(Math.round(raw), 0, md.chans[i].max);
    md.set(vals);
    apply();
  }

  function buildChanRows() {
    if (!cp.rows) return;
    cp.rows.textContent = '';
    chanRows = [];
    const md = MODELS[model];
    md.chans.forEach((ch, i) => {
      const range = el('input', { type: 'range', min: 0, max: ch.max, step: 1, class: 'colorpnl-slider' });
      const num = el('input', { type: 'text', class: 'ai-input num colorpnl-num' });
      range.addEventListener('input', () => onChan(i, +range.value));
      num.addEventListener('change', () => onChan(i, AI.util.parseNum(num.value, 0)));
      cp.rows.append(el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, ch.label), range, num));
      chanRows.push({ range, num });
    });
    sync();
  }

  function setProxy(elx, paint, front) {
    const css = AI.ui.paintPreviewCss(paint);
    elx.classList.toggle('colorpnl-none', !css);
    elx.style.background = css ? overChecker(css) : '#ffffff';
    elx.classList.toggle('front', front);
  }

  function sync() {
    if (!built) return;
    const target = AI.state.paintTarget;
    setProxy(cp.pFill, AI.state.fill, target === 'fill');
    setProxy(cp.pStroke, AI.state.stroke, target === 'stroke');
    const p = AI.state[target] || { type: 'none' };
    const isColor = p.type === 'color';
    cp.rows.style.display = isColor ? '' : 'none';
    cp.alphaRow.style.display = isColor ? '' : 'none';
    cp.hexRow.style.display = isColor ? '' : 'none';
    cp.special.style.display = isColor ? 'none' : '';
    if (!isColor) {
      cp.specialMsg.textContent = p.type === 'none'
        ? 'The active ' + target + ' is None.'
        : 'The active ' + target + ' is a gradient.';
      cp.editGradBtn.style.display = isGradient(p) ? '' : 'none';
      return;
    }
    /* resync master from state when it changed externally */
    if (String(p.color).toLowerCase() !== hexNow().toLowerCase() || Math.abs(alphaOf(p) - A) > 0.001) {
      const c = C.parse(p.color);
      const hsv = C.rgbToHsv(c.r, c.g, c.b);
      if (!hsv.s) hsv.h = M.h;
      if (!hsv.v) { hsv.h = M.h; hsv.s = M.s; }
      M = hsv;
      A = alphaOf(p);
    }
    const md = MODELS[model];
    const vals = md.get();
    chanRows.forEach((cr, i) => {
      cr.range.value = vals[i];
      if (document.activeElement !== cr.num) cr.num.value = vals[i];
      cr.range.style.background = md.track(i);
    });
    const hx = hexNow();
    cp.aRange.value = Math.round(A * 100);
    if (document.activeElement !== cp.aNum) cp.aNum.value = Math.round(A * 100);
    cp.aRange.style.background = 'linear-gradient(to right,' + C.css(hx, 0) + ',' + C.css(hx, 1) + '), ' + CHECKER;
    if (document.activeElement !== cp.hex) cp.hex.value = hx;
  }

  /* ---- spectrum bar ---- */
  const SPEC_W = 216, SPEC_H = 34, CELL_W = 14;
  function drawSpectrum(cv) {
    const ctx = cv.getContext('2d');
    const sw = SPEC_W - CELL_W - 2;
    for (let x = 0; x < sw; x++) {
      const hue = x / sw * 360;
      const g = ctx.createLinearGradient(0, 0, 0, SPEC_H);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, hsvHex(hue, 1, 1));
      g.addColorStop(1, '#000000');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 1, SPEC_H);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sw + 2, 0, CELL_W, SPEC_H / 2 - 1);
    ctx.fillStyle = '#000000';
    ctx.fillRect(sw + 2, SPEC_H / 2 + 1, CELL_W, SPEC_H / 2 - 1);
  }
  function pickSpectrum(ev, cv) {
    const r = cv.getBoundingClientRect();
    const x = clamp((ev.clientX - r.left) / r.width, 0, 0.9999) * SPEC_W;
    const y = clamp((ev.clientY - r.top) / r.height, 0, 0.9999) * SPEC_H;
    const sw = SPEC_W - CELL_W - 2;
    if (x > sw) {
      if (y < SPEC_H / 2) { M = { h: M.h, s: 0, v: 1 }; }
      else { M = { h: M.h, s: M.s, v: 0 }; }
    } else {
      const hue = x / sw * 360;
      if (y < SPEC_H / 2) M = { h: hue, s: y / (SPEC_H / 2), v: 1 };
      else M = { h: hue, s: 1, v: 1 - (y - SPEC_H / 2) / (SPEC_H / 2) };
    }
    apply();
  }

  function build(body) {
    /* header: fill/stroke proxy + model select */
    cp.pFill = el('div', { class: 'colorpnl-proxy-fill', title: 'Fill — click to target, double-click to pick' });
    cp.pStroke = el('div', { class: 'colorpnl-proxy-stroke', title: 'Stroke — click to target, double-click to pick' }, el('i'));
    const proxy = el('div', { class: 'colorpnl-proxy' }, cp.pStroke, cp.pFill);
    cp.pFill.addEventListener('click', () => { AI.state.paintTarget = 'fill'; AI.emit('color:changed'); });
    cp.pStroke.addEventListener('click', () => { AI.state.paintTarget = 'stroke'; AI.emit('color:changed'); });
    cp.pFill.addEventListener('dblclick', () => AI.ui.pickColor({
      paint: AI.state.fill, onChange: p => AI.setActivePaint(p, 'fill'), onDone: () => AI.commit('Fill Color')
    }));
    cp.pStroke.addEventListener('dblclick', () => AI.ui.pickColor({
      paint: AI.state.stroke, onChange: p => AI.setActivePaint(p, 'stroke'), onDone: () => AI.commit('Stroke Color')
    }));
    cp.modelSel = el('select', { class: 'ai-input' });
    ['RGB', 'HSB', 'CMYK'].forEach(mn => cp.modelSel.append(el('option', { value: mn }, mn)));
    cp.modelSel.addEventListener('change', () => { model = cp.modelSel.value; buildChanRows(); });
    body.append(el('div', { class: 'ai-row' }, proxy, el('span', { style: { flex: '1' } }), cp.modelSel));

    /* channel sliders */
    cp.rows = el('div');
    body.append(cp.rows);

    /* alpha */
    cp.aRange = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'colorpnl-slider' });
    cp.aNum = el('input', { type: 'text', class: 'ai-input num colorpnl-num' });
    cp.aRange.addEventListener('input', () => { A = clamp(+cp.aRange.value, 0, 100) / 100; apply(); });
    cp.aNum.addEventListener('change', () => { A = clamp(AI.util.parseNum(cp.aNum.value, 100), 0, 100) / 100; apply(); });
    cp.alphaRow = el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'A'), cp.aRange, cp.aNum);
    body.append(cp.alphaRow);

    /* hex */
    cp.hex = el('input', { type: 'text', class: 'ai-input colorpnl-hex' });
    cp.hex.addEventListener('change', () => {
      let s = cp.hex.value.trim();
      if (s[0] !== '#') s = '#' + s;
      const c = C.parse(s);
      const hsv = C.rgbToHsv(c.r, c.g, c.b);
      if (!hsv.s) hsv.h = M.h;
      if (!hsv.v) { hsv.h = M.h; hsv.s = M.s; }
      M = hsv;
      apply();
    });
    cp.hexRow = el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, '#'), cp.hex);
    body.append(cp.hexRow);

    /* special (gradient / none) */
    cp.specialMsg = el('div', { class: 'gradpnl-note' }, '');
    cp.editGradBtn = el('button', { class: 'ai-btn small' }, 'Edit in Gradient panel');
    cp.editGradBtn.addEventListener('click', () => AI.panels.toggle('gradient', true));
    cp.setColorBtn = el('button', { class: 'ai-btn small' }, 'Set to Color');
    cp.setColorBtn.addEventListener('click', () => {
      const t = AI.state.paintTarget;
      const p = AI.state[t];
      const c = isGradient(p) && p.stops && p.stops[0] ? p.stops[0].color : hexNow();
      AI.setActivePaint({ type: 'color', color: c, alpha: 1 }, t);
      AI.commit('Set Color');
    });
    cp.special = el('div', { class: 'colorpnl-special' },
      cp.specialMsg,
      el('div', { class: 'ai-row' }, cp.editGradBtn, cp.setColorBtn));
    body.append(cp.special);

    /* spectrum bar (always visible; clicking sets a solid color) */
    const spec = el('canvas', { width: SPEC_W, height: SPEC_H, class: 'colorpnl-spectrum', title: 'Spectrum — click or drag to pick' });
    drawSpectrum(spec);
    spec.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const move = (ev) => pickSpectrum(ev, spec);
      move(e);
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
    body.append(spec);

    built = true;
    buildChanRows();
  }

  AI.panels.register({
    id: 'color', title: 'Color', order: 200, open: true,
    build,
    refresh() { sync(); },
    menuItems() {
      return ['RGB', 'HSB', 'CMYK'].map(mn => ({
        label: mn, checked: model === mn,
        click() { model = mn; if (cp.modelSel) cp.modelSel.value = mn; buildChanRows(); }
      }));
    }
  });
  AI.on('color:changed', () => { if (panelVisible('color')) sync(); });
})();

/* ====================================================================== */
/* 2) SWATCHES PANEL                                                      */
/* ====================================================================== */
(function swatchesPanel() {
  let grid = null, delBtn = null;
  let sel = -1;
  let large = false;

  function applySwatchPaint(paint, alt) {
    const t = alt ? otherTarget() : AI.state.paintTarget;
    AI.setActivePaint(clone(paint), t);
    AI.commit('Apply Swatch');
  }

  function render() {
    if (!AI.doc || !grid) return;
    if (sel >= AI.doc.swatches.length) sel = -1;
    grid.textContent = '';
    grid.classList.toggle('swpnl-large', large);

    /* 'none' pseudo-swatch */
    const none = el('button', { class: 'swatch swpnl-none', title: 'None' });
    none.addEventListener('click', (e) => {
      sel = -1;
      applySwatchPaint({ type: 'none' }, e.altKey);
      render();
    });
    grid.append(none);

    AI.doc.swatches.forEach((s, i) => {
      const b = el('button', { class: 'swatch' + (i === sel ? ' selected' : ''), title: s.name || '' });
      const css = AI.ui.paintPreviewCss(s.paint);
      if (css) b.style.background = overChecker(css);
      else b.classList.add('swpnl-none');
      b.addEventListener('click', (e) => {
        sel = i;
        applySwatchPaint(s.paint, e.altKey);
        render();
      });
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        AI.ui.contextMenu([
          {
            label: 'Rename Swatch…',
            click() {
              AI.ui.prompt('Swatch Options', [{ key: 'name', label: 'Name', type: 'text', value: s.name || '' }])
                .then(v => {
                  if (!v) return;
                  s.name = v.name;
                  AI.model.touch();
                  AI.commit('Rename Swatch');
                });
            }
          },
          { label: 'Apply to Fill', click() { AI.setActivePaint(clone(s.paint), 'fill'); AI.commit('Apply Swatch'); } },
          { label: 'Apply to Stroke', click() { AI.setActivePaint(clone(s.paint), 'stroke'); AI.commit('Apply Swatch'); } },
          null,
          {
            label: 'Delete Swatch',
            click() {
              const idx = AI.doc.swatches.indexOf(s);
              if (idx < 0) return;
              AI.doc.swatches.splice(idx, 1);
              if (sel === idx) sel = -1; else if (sel > idx) sel--;
              AI.model.touch();
              AI.commit('Delete Swatch');
            }
          }
        ], e.clientX, e.clientY);
      });
      grid.append(b);
    });
    if (delBtn) delBtn.disabled = sel < 0;
  }

  function onNew() {
    if (!AI.doc) return;
    const p = clone(AI.getActivePaint());
    const dflt = 'Swatch ' + (AI.doc.swatches.length + 1);
    AI.ui.prompt('New Swatch', [{ key: 'name', label: 'Name', type: 'text', value: dflt }]).then(v => {
      if (!v) return;
      AI.doc.swatches.push({ name: v.name || dflt, paint: p });
      sel = AI.doc.swatches.length - 1;
      AI.model.touch();
      AI.commit('New Swatch');
    });
  }
  function onSaveGradient() {
    if (!AI.doc) return;
    const p = AI.getActivePaint();
    if (!isGradient(p)) { AI.ui.toast('The active paint is not a gradient'); return; }
    const g = clone(p);
    const dflt = 'Gradient ' + (AI.doc.swatches.filter(s => isGradient(s.paint)).length + 1);
    AI.ui.prompt('Save Gradient', [{ key: 'name', label: 'Name', type: 'text', value: dflt }]).then(v => {
      if (!v) return;
      AI.doc.swatches.push({ name: v.name || dflt, paint: g });
      sel = AI.doc.swatches.length - 1;
      AI.model.touch();
      AI.commit('New Swatch');
    });
  }
  function onDelete() {
    if (!AI.doc || sel < 0 || sel >= AI.doc.swatches.length) return;
    AI.doc.swatches.splice(sel, 1);
    sel = -1;
    AI.model.touch();
    AI.commit('Delete Swatch');
  }

  function build(body) {
    grid = el('div', { class: 'swatch-grid' });
    body.append(grid);
    delBtn = iconBtn('Delete Selected Swatch', ICON_TRASH, onDelete);
    delBtn.disabled = true;
    body.append(el('div', { class: 'ai-row swpnl-bar' },
      iconBtn('New Swatch (saves the current paint)', ICON_NEW, onNew),
      iconBtn('Save Current Gradient as Swatch', ICON_GRADSAVE, onSaveGradient),
      delBtn));
  }

  AI.panels.register({
    id: 'swatches', title: 'Swatches', order: 210, open: true,
    build,
    refresh() { render(); },
    menuItems() {
      return [
        {
          label: 'Sort by Name',
          click() {
            if (!AI.doc) return;
            AI.doc.swatches.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
            sel = -1;
            AI.model.touch();
            AI.commit('Sort Swatches');
          }
        },
        null,
        { label: 'Small Grid View', checked: !large, click() { large = false; render(); } },
        { label: 'Large Grid View', checked: large, click() { large = true; render(); } }
      ];
    }
  });
})();

/* ====================================================================== */
/* 3) GRADIENT PANEL                                                      */
/* ====================================================================== */
(function gradientPanel() {
  let body = null;
  let gp = null;           /* working clone of the active gradient */
  let selIdx = 0;
  let dragging = false;
  let mode = '';
  let lastAngle = 0;
  let refs = null;

  function normalizeGrad(p) {
    const g = clone(p);
    g.stops = g.stops || [];
    g.stops.forEach(s => { if (s.alpha === undefined) s.alpha = 1; });
    sortStops(g.stops);
    return g;
  }
  function isSame(a, b) {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }
  function pushPaint(g, live, label) {
    sortStops(g.stops);
    AI.setActivePaint(clone(g), AI.state.paintTarget);
    if (live) AI.commitDebounced('Gradient');
    else AI.commit(label || 'Gradient');
  }

  function syncVisuals() {
    if (!refs || !gp) return;
    refs.fill.style.background = gradBarCss(gp.stops);
    for (const m of refs.markers) {
      m.elx.style.left = (m.st.offset * 100) + '%';
      m.elx.style.background = C.css(m.st.color, 1);
      m.elx.classList.toggle('selected', gp.stops[selIdx] === m.st);
    }
  }
  function updateEditor() {
    if (!refs || !gp) return;
    const st = gp.stops[selIdx];
    if (!st) return;
    refs.stopSwatch.style.background = overChecker(C.css(st.color, alphaOf(st)));
    refs.opIn.setValue(Math.round(alphaOf(st) * 100));
    refs.locIn.setValue(Math.round(st.offset * 100));
    refs.delStop.disabled = gp.stops.length <= 2;
  }

  function openStopPicker(st) {
    const g = gp;
    AI.ui.pickColor({
      paint: { type: 'color', color: st.color, alpha: alphaOf(st) },
      onChange(pc) {
        st.color = pc.color;
        st.alpha = alphaOf(pc);
        pushPaint(g, true);
        if (g === gp) { syncVisuals(); updateEditor(); }
      },
      onDone() {
        pushPaint(g, false, 'Gradient Stop Color');
        if (g === gp) { syncVisuals(); updateEditor(); }
      }
    });
  }

  function makeMarker(st, bar) {
    const b = el('button', { class: 'gradpnl-stop', title: 'Gradient stop — drag to move, double-click for color' });
    refs.markers.push({ st, elx: b });
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selIdx = gp.stops.indexOf(st);
      updateEditor();
      syncVisuals();
      dragging = true;
      let moved = false;
      const rect = bar.getBoundingClientRect();
      const move = (ev) => {
        moved = true;
        st.offset = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
        sortStops(gp.stops);
        selIdx = gp.stops.indexOf(st);
        pushPaint(gp, true);
        syncVisuals();
        updateEditor();
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        dragging = false;
        if (moved) render();  /* normalize DOM after the gesture */
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
    b.addEventListener('dblclick', (e) => { e.stopPropagation(); openStopPicker(st); });
    return b;
  }

  function applyDefaultGradient() {
    const cur = AI.getActivePaint();
    const isCol = cur && cur.type === 'color';
    const g = {
      type: 'linear', angle: 0,
      stops: [
        { offset: 0, color: isCol ? cur.color : '#ffffff', alpha: isCol ? alphaOf(cur) : 1 },
        { offset: 1, color: '#000000', alpha: 1 }
      ]
    };
    AI.setActivePaint(g, AI.state.paintTarget);
    AI.commit('Apply Gradient');
    render();
  }

  function render() {
    if (!body) return;
    const p = AI.getActivePaint();
    body.textContent = '';
    refs = { markers: [] };

    if (!isGradient(p)) {
      mode = 'plain';
      gp = null;
      refs.plainKey = (p ? p.type : 'none') + ':' + AI.state.paintTarget;
      const btn = el('button', { class: 'ai-btn small' }, 'Apply Gradient');
      btn.addEventListener('click', applyDefaultGradient);
      body.append(
        el('div', { class: 'gradpnl-note' }, 'The active ' + AI.state.paintTarget + ' is not a gradient.'),
        el('div', { class: 'ai-row' }, btn));
      return;
    }

    mode = 'grad';
    gp = normalizeGrad(p);
    selIdx = clamp(selIdx, 0, gp.stops.length - 1);
    if (gp.type === 'linear') lastAngle = gp.angle || 0;

    /* row: type + reverse */
    const typeSel = el('select', { class: 'ai-input' });
    [['linear', 'Linear'], ['radial', 'Radial']].forEach(o => typeSel.append(el('option', { value: o[0] }, o[1])));
    typeSel.value = gp.type;
    typeSel.addEventListener('change', () => {
      const stops = clone(gp.stops);
      gp = typeSel.value === 'radial'
        ? { type: 'radial', stops }
        : { type: 'linear', angle: lastAngle, stops };
      pushPaint(gp, false, 'Gradient Type');
      render();
    });
    const revBtn = iconBtn('Reverse Gradient', ICON_REV, () => {
      gp.stops.reverse();
      gp.stops.forEach(s => { s.offset = 1 - s.offset; });
      sortStops(gp.stops);
      selIdx = clamp(gp.stops.length - 1 - selIdx, 0, gp.stops.length - 1);
      pushPaint(gp, false, 'Reverse Gradient');
      render();
    });
    body.append(el('div', { class: 'ai-row' },
      el('span', { class: 'ai-label' }, 'Type'), typeSel, el('span', { style: { flex: '1' } }), revBtn));

    /* angle (linear only) */
    if (gp.type === 'linear') {
      const ang = AI.ui.numInput({
        label: 'Angle', value: gp.angle || 0, min: -360, max: 360, step: 1, unit: '°', width: 48,
        onChange(v, o) {
          gp.angle = v;
          lastAngle = v;
          pushPaint(gp, !!(o && o.live), 'Gradient Angle');
        }
      });
      body.append(el('div', { class: 'ai-row' }, ang));
    }

    /* gradient bar + stop strip */
    const bar = el('div', { class: 'gradpnl-bar', title: 'Click to add a stop' });
    const fill = el('div', { class: 'gradpnl-bar-fill' });
    bar.append(fill);
    refs.fill = fill;
    const strip = el('div', { class: 'gradpnl-strip' });
    const addAt = (ev, box) => {
      const r = box.getBoundingClientRect();
      const off = clamp((ev.clientX - r.left) / r.width, 0, 1);
      const c = interpAt(gp.stops, off);
      const st = { offset: off, color: c.color, alpha: c.alpha };
      gp.stops.push(st);
      sortStops(gp.stops);
      selIdx = gp.stops.indexOf(st);
      pushPaint(gp, false, 'Add Gradient Stop');
      render();
    };
    bar.addEventListener('pointerdown', (e) => { e.preventDefault(); addAt(e, bar); });
    strip.addEventListener('pointerdown', (e) => {
      if (e.target !== strip) return;
      e.preventDefault();
      addAt(e, strip);
    });
    gp.stops.forEach(st => strip.append(makeMarker(st, bar)));
    body.append(bar, strip);

    /* selected-stop editor */
    refs.stopSwatch = el('button', { class: 'swatch gradpnl-stopswatch', title: 'Stop color — click to pick' });
    refs.stopSwatch.addEventListener('click', () => {
      const st = gp.stops[selIdx];
      if (st) openStopPicker(st);
    });
    refs.opIn = AI.ui.numInput({
      label: 'Op', value: 100, min: 0, max: 100, step: 1, unit: '%', width: 36,
      onChange(v, o) {
        const st = gp.stops[selIdx];
        if (!st) return;
        st.alpha = clamp(v, 0, 100) / 100;
        pushPaint(gp, !!(o && o.live), 'Gradient Stop Opacity');
        syncVisuals();
        updateEditor();
      }
    });
    refs.locIn = AI.ui.numInput({
      label: 'Loc', value: 0, min: 0, max: 100, step: 1, unit: '%', width: 36,
      onChange(v, o) {
        const st = gp.stops[selIdx];
        if (!st) return;
        st.offset = clamp(v, 0, 100) / 100;
        sortStops(gp.stops);
        selIdx = gp.stops.indexOf(st);
        pushPaint(gp, !!(o && o.live), 'Gradient Stop Location');
        syncVisuals();
        updateEditor();
      }
    });
    refs.delStop = el('button', { class: 'ai-btn small' }, 'Delete Stop');
    refs.delStop.addEventListener('click', () => {
      if (gp.stops.length <= 2) { AI.ui.toast('A gradient needs at least 2 stops'); return; }
      gp.stops.splice(selIdx, 1);
      selIdx = clamp(selIdx, 0, gp.stops.length - 1);
      pushPaint(gp, false, 'Delete Gradient Stop');
      render();
    });
    body.append(el('div', { class: 'ai-row' }, refs.stopSwatch, refs.opIn, refs.locIn));
    body.append(el('div', { class: 'ai-row' }, el('span', { style: { flex: '1' } }), refs.delStop));

    syncVisuals();
    updateEditor();
  }

  function refresh() {
    if (!AI.doc || !body) return;
    if (dragging) return;
    const p = AI.getActivePaint();
    if (isGradient(p)) {
      if (mode === 'grad' && gp && isSame(normalizeGrad(p), gp)) return;
    } else {
      const key = (p ? p.type : 'none') + ':' + AI.state.paintTarget;
      if (mode === 'plain' && refs && refs.plainKey === key) return;
    }
    render();
  }

  AI.panels.register({
    id: 'gradient', title: 'Gradient', order: 220, open: false,
    build(b) { body = b; },
    refresh,
    menuItems() {
      const grad = isGradient(AI.getActivePaint());
      return [{
        label: 'Reverse Gradient', disabled: !grad,
        click() {
          if (!gp) return;
          gp.stops.reverse();
          gp.stops.forEach(s => { s.offset = 1 - s.offset; });
          sortStops(gp.stops);
          pushPaint(gp, false, 'Reverse Gradient');
          render();
        }
      }];
    }
  });
  AI.on('color:changed', () => { if (panelVisible('gradient')) refresh(); });
})();

/* ====================================================================== */
/* 4) COLOR GUIDE PANEL                                                   */
/* ====================================================================== */
(function colorGuidePanel() {
  let body = null;
  let lastKey = '';

  function baseHex() {
    const p = AI.getActivePaint();
    if (p && p.type === 'color') return p.color;
    if (isGradient(p) && p.stops && p.stops[0]) return p.stops[0].color;
    return '#808080';
  }

  function mkSwatch(hx, title) {
    const bt = el('button', { class: 'swatch', title: title || hx, style: { background: hx } });
    bt.addEventListener('click', () => {
      const cur = AI.getActivePaint();
      const a = cur && cur.type === 'color' ? alphaOf(cur) : 1;
      AI.setActivePaint({ type: 'color', color: hx, alpha: a }, AI.state.paintTarget);
      AI.commit('Apply Color');
    });
    return bt;
  }

  function render(hex) {
    body.textContent = '';
    const c = C.parse(hex);
    const m = C.rgbToHsv(c.r, c.g, c.b);
    const rot = (deg) => hsvHex(((m.h + deg) % 360 + 360) % 360, m.s, m.v);

    body.append(el('div', { class: 'ai-row' },
      el('span', { class: 'swatch cgp-base', style: { background: hex } }),
      el('span', { class: 'ai-label' }, 'Base ' + hex)));

    const rows = [
      ['Complementary', [0, 180]],
      ['Analogous', [-30, -15, 0, 15, 30]],
      ['Triadic', [0, 120, 240]],
      ['Split Comp.', [0, 150, 210]]
    ];
    for (const r of rows) {
      body.append(el('div', { class: 'cgp-label' }, r[0]));
      const rowEl = el('div', { class: 'swatch-grid' });
      r[1].forEach(d => rowEl.append(mkSwatch(rot(d), r[0] + ' ' + (d >= 0 ? '+' : '') + d + '°')));
      body.append(rowEl);
    }

    body.append(el('div', { class: 'cgp-label' }, 'Tints / Shades'));
    const titles = ['Tint', 'Shade', 'Muted', 'Vivid'];
    for (let rI = 0; rI < 4; rI++) {
      const rowEl = el('div', { class: 'swatch-grid' });
      for (let cI = 0; cI < 5; cI++) {
        const t = (cI + 1) / 6;
        let s = m.s, v = m.v;
        if (rI === 0) { s = m.s * (1 - t); v = m.v + (1 - m.v) * t; }
        else if (rI === 1) { v = m.v * (1 - t * 0.85); }
        else if (rI === 2) { s = m.s * (1 - t); }
        else { s = m.s + (1 - m.s) * t; v = m.v + (1 - m.v) * t * 0.6; }
        rowEl.append(mkSwatch(hsvHex(m.h, clamp(s, 0, 1), clamp(v, 0, 1)), titles[rI]));
      }
      body.append(rowEl);
    }
  }

  function refresh() {
    if (!body) return;
    const hex = baseHex();
    if (hex === lastKey && body.childNodes.length) return;
    lastKey = hex;
    render(hex);
  }

  AI.panels.register({
    id: 'colorguide', title: 'Color Guide', order: 230, open: false,
    build(b) { body = b; },
    refresh
  });
  AI.on('color:changed', () => { if (panelVisible('colorguide')) refresh(); });
})();

/* ====================================================================== */
/* 5) RICH COLOR PICKER — overrides AI.ui.pickColor (same signature)      */
/* ====================================================================== */
AI.ui.pickColor = function (opts) {
  opts = opts || {};
  const src = opts.paint;
  const startColor = src && src.type === 'color' ? src.color
    : (src && src.stops && src.stops[0] ? src.stops[0].color : '#000000');
  const startAlpha = src && src.type === 'color' ? alphaOf(src) : 1;
  const orig = { type: 'color', color: startColor, alpha: startAlpha };

  let m = (() => {
    const c = C.parse(startColor);
    const h = C.rgbToHsv(c.r, c.g, c.b);
    return { h: h.h, s: h.s, v: h.v };
  })();
  let a = startAlpha;
  let committed = false;
  const fieldSyncs = [];

  const SVW = 200, SVH = 150, HW = 18;
  const sv = el('canvas', { width: SVW, height: SVH, class: 'cpk-sv' });
  const hue = el('canvas', { width: HW, height: SVH, class: 'cpk-hue' });

  function hexCur() { return hsvHex(m.h, m.s, m.v); }
  function paintNow() { return { type: 'color', color: hexCur(), alpha: Math.round(a * 1000) / 1000 }; }
  function setRGB(r, g, b) {
    const hsv = C.rgbToHsv(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255));
    if (!hsv.s) hsv.h = m.h;
    if (!hsv.v) { hsv.h = m.h; hsv.s = m.s; }
    m = hsv;
  }
  function rgbNow() { return C.hsvToRgb(m.h, m.s, m.v); }
  function cmykNow() {
    const c = rgbNow();
    const k = C.rgbToCmyk(c.r, c.g, c.b);
    return { c: k.c * 100, m: k.m * 100, y: k.y * 100, k: k.k * 100 };
  }

  function drawSV() {
    const ctx = sv.getContext('2d');
    ctx.fillStyle = hsvHex(m.h, 1, 1);
    ctx.fillRect(0, 0, SVW, SVH);
    let g = ctx.createLinearGradient(0, 0, SVW, 0);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, SVW, SVH);
    g = ctx.createLinearGradient(0, 0, 0, SVH);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000000');
    ctx.fillStyle = g; ctx.fillRect(0, 0, SVW, SVH);
    ctx.beginPath();
    ctx.arc(m.s * SVW, (1 - m.v) * SVH, 5, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = m.v > 0.6 ? '#000000' : '#ffffff';
    ctx.stroke();
  }
  function drawHue() {
    const ctx = hue.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, SVH);
    for (let k = 0; k <= 6; k++) g.addColorStop(k / 6, hsvHex(k * 60, 1, 1));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, HW, SVH);
    const y = clamp(m.h / 360 * SVH, 2, SVH - 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(0.5, y - 1.5, HW - 1, 3);
  }

  const prevNew = el('div', { class: 'cpk-prevblock', title: 'New color' });
  const prevOld = el('div', { class: 'cpk-prevblock', title: 'Original color — click to restore' });
  prevOld.style.background = C.css(orig.color, orig.alpha);
  prevOld.style.cursor = 'pointer';
  prevOld.addEventListener('click', () => {
    const c = C.parse(orig.color);
    setRGB(c.r, c.g, c.b);
    a = alphaOf(orig);
    update();
  });

  function update(silent) {
    drawSV();
    drawHue();
    fieldSyncs.forEach(f => f());
    prevNew.style.background = C.css(hexCur(), a);
    if (!silent && opts.onChange) opts.onChange(clone(paintNow()));
  }

  function numField(label, max, getV, setV) {
    const input = el('input', { type: 'text', class: 'ai-input num cpk-num' });
    input.addEventListener('change', () => {
      const v = clamp(AI.util.parseNum(input.value, getV()), 0, max);
      setV(v);
      update();
    });
    fieldSyncs.push(() => {
      if (document.activeElement !== input) input.value = Math.round(getV());
    });
    return el('div', { class: 'ai-row cpk-frow' }, el('span', { class: 'ai-label' }, label), input);
  }

  /* HSB fields */
  const colHSB = el('div', { class: 'cpk-col' },
    numField('H', 360, () => m.h, v => { m.h = clamp(v, 0, 360) % 360; }),
    numField('S', 100, () => m.s * 100, v => { m.s = v / 100; }),
    numField('B', 100, () => m.v * 100, v => { m.v = v / 100; }));
  /* RGB fields */
  const colRGB = el('div', { class: 'cpk-col' },
    numField('R', 255, () => rgbNow().r, v => { const c = rgbNow(); setRGB(v, c.g, c.b); }),
    numField('G', 255, () => rgbNow().g, v => { const c = rgbNow(); setRGB(c.r, v, c.b); }),
    numField('B', 255, () => rgbNow().b, v => { const c = rgbNow(); setRGB(c.r, c.g, v); }));
  /* CMYK fields (display approximation via AI.color) */
  const cmykRow = el('div', { class: 'cpk-cmyk' },
    numField('C', 100, () => cmykNow().c, v => { const k = cmykNow(); const r = C.cmykToRgb(v / 100, k.m / 100, k.y / 100, k.k / 100); setRGB(r.r, r.g, r.b); }),
    numField('M', 100, () => cmykNow().m, v => { const k = cmykNow(); const r = C.cmykToRgb(k.c / 100, v / 100, k.y / 100, k.k / 100); setRGB(r.r, r.g, r.b); }),
    numField('Y', 100, () => cmykNow().y, v => { const k = cmykNow(); const r = C.cmykToRgb(k.c / 100, k.m / 100, v / 100, k.k / 100); setRGB(r.r, r.g, r.b); }),
    numField('K', 100, () => cmykNow().k, v => { const k = cmykNow(); const r = C.cmykToRgb(k.c / 100, k.m / 100, k.y / 100, v / 100); setRGB(r.r, r.g, r.b); }));

  /* hex + alpha */
  const hexIn = el('input', { type: 'text', class: 'ai-input cpk-hexin' });
  hexIn.addEventListener('change', () => {
    let s = hexIn.value.trim();
    if (s[0] !== '#') s = '#' + s;
    const c = C.parse(s);
    setRGB(c.r, c.g, c.b);
    update();
  });
  fieldSyncs.push(() => { if (document.activeElement !== hexIn) hexIn.value = hexCur(); });

  const aRange = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'colorpnl-slider' });
  aRange.addEventListener('input', () => { a = clamp(+aRange.value, 0, 100) / 100; update(); });
  fieldSyncs.push(() => {
    aRange.value = Math.round(a * 100);
    const hx = hexCur();
    aRange.style.background = 'linear-gradient(to right,' + C.css(hx, 0) + ',' + C.css(hx, 1) + '), ' + CHECKER;
  });
  const alphaField = numField('A', 100, () => a * 100, v => { a = v / 100; });

  /* SV / hue interactions */
  sv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const pick = (ev) => {
      const r = sv.getBoundingClientRect();
      m.s = clamp((ev.clientX - r.left) / r.width, 0, 1);
      m.v = clamp(1 - (ev.clientY - r.top) / r.height, 0, 1);
      update();
    };
    pick(e);
    const up = () => {
      document.removeEventListener('pointermove', pick);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', pick);
    document.addEventListener('pointerup', up);
  });
  hue.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const pick = (ev) => {
      const r = hue.getBoundingClientRect();
      m.h = clamp((ev.clientY - r.top) / r.height, 0, 0.9999) * 360;
      update();
    };
    pick(e);
    const up = () => {
      document.removeEventListener('pointermove', pick);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', pick);
    document.addEventListener('pointerup', up);
  });

  /* layout */
  const body = el('div', { class: 'cpk-body' },
    el('div', { class: 'cpk-top' },
      sv, hue,
      el('div', { class: 'cpk-side' },
        el('div', { class: 'cpk-prevlabel' }, 'new / old'),
        el('div', { class: 'cpk-prev' }, prevNew, prevOld))),
    el('div', { class: 'cpk-cols' }, colHSB, colRGB),
    cmykRow,
    el('div', { class: 'ai-row', style: { marginTop: '8px' } },
      el('span', { class: 'ai-label' }, '#'), hexIn, aRange),
    alphaField);

  /* document swatches (colors only) */
  if (AI.doc && AI.doc.swatches && AI.doc.swatches.length) {
    const sw = el('div', { class: 'cpk-swatches' });
    for (const s of AI.doc.swatches) {
      if (!s.paint || s.paint.type !== 'color') continue;
      const b = el('button', { class: 'cp-swatch', title: s.name || '', style: { background: C.css(s.paint.color, alphaOf(s.paint)) } });
      b.addEventListener('click', () => {
        const c = C.parse(s.paint.color);
        setRGB(c.r, c.g, c.b);
        a = alphaOf(s.paint);
        update();
      });
      sw.append(b);
    }
    body.append(sw);
  }

  AI.ui.dialog({
    title: 'Color Picker', body, width: 380,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick() {
          committed = true;
          const p = clone(paintNow());
          if (opts.onChange) opts.onChange(clone(p));
          if (opts.onDone) opts.onDone(p);
        }
      }
    ],
    onClose() {
      if (!committed && opts.onChange) opts.onChange(clone(orig));
    }
  });
  update(true);
};

})();
