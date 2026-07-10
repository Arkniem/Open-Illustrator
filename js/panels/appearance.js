/* Adoby Illistrator — js/panels/appearance.js
   Stroke, Transparency, Appearance and Graphic Styles panels.
   Wave 2: arrowhead markers + fill/stroke stacks render in CORE now (the old
   post-render marker hack is gone). This file provides the appearance-stack UI
   (multiple fills/strokes with visibility, reorder, duplicate, delete), Align
   Stroke + width Profile controls (via AI.strokeGeom), opacity masks (make /
   release / invert — inverted rendering lives in js/wave2/appearance2.js), and
   graphic styles that snapshot the FULL style incl. stacks/markers/align.
   Registers panels at script load; touches AI.doc only from refresh/handlers. */
(function () {
'use strict';

const el = AI.util.el;
const svgEl = AI.util.svgEl;
const clone = (o) => (o === undefined ? undefined : structuredClone(o));

/* ============================== injected css ============================== */
(function injectCSS() {
  const css = [
    '.appearance-trio { display: inline-flex; gap: 2px; }',
    '.appearance-trio .ai-icon-btn[disabled] { opacity: .35; cursor: not-allowed; pointer-events: none; }',
    '.appearance-dashgrid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 3px; margin: 2px 0 4px; }',
    '.appearance-dashgrid .ai-input { width: 100%; box-sizing: border-box; text-align: right; padding: 1px 3px; }',
    '.appearance-dashlab { font-size: 9px; color: var(--c-text-dim, #999); text-align: center; }',
    '.appearance-chip { width: 14px; height: 14px; border: 1px solid var(--c-border-lt, #555); border-radius: 2px; display: inline-block; cursor: pointer; flex: none; background: #fff; }',
    '.appearance-chip.none { background: linear-gradient(45deg, transparent 44%, #e04f4f 44%, #e04f4f 56%, transparent 56%) #fff; }',
    '.appearance-arow { display: flex; align-items: center; gap: 6px; }',
    '.appearance-grow { flex: 1; }',
    '.appearance-dim { color: var(--c-text-dim, #999); font-size: 10px; }',
    '.appearance-empty { color: var(--c-text-dim, #888); padding: 6px 2px; font-style: italic; }',
    '.appearance-gsthumb { width: 28px; height: 28px; padding: 1px; display: inline-flex; align-items: center; justify-content: center; background: var(--c-input, #3a3a3a); }',
    '.appearance-op-slider { flex: 1; min-width: 50px; }',
    '.appearance-arow .ai-icon-btn { flex: none; }',
    /* appearance stack rows */
    '.appearance-list { position: relative; }',
    '.appearance-srow { cursor: grab; }',
    '.appearance-srow .num-input .ai-input { width: 34px; }',
    '.appearance-srow .num-input { margin: 0; }',
    '.appearance-srow.appearance-dragsrc { opacity: .45; }',
    '.appearance-list.appearance-dragging { cursor: grabbing; }',
    '.appearance-dropline { position: absolute; left: 4px; right: 4px; height: 2px; background: var(--c-accent, #3f8ae0); pointer-events: none; z-index: 6; border-radius: 1px; }',
    '.appearance-rowlabel { min-width: 34px; }',
    '.appearance-sechead { font-size: 9px; text-transform: uppercase; letter-spacing: .06em; color: var(--c-text-dim, #888); padding: 3px 2px 1px; }',
    '.appearance-srow .appearance-rowdesc { max-width: 88px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }'
  ].join('\n');
  document.head.append(el('style', {}, css));
})();

/* ============================== icons (original glyphs) ============================== */
const I = {
  capButt: '<svg viewBox="0 0 16 16" width="16" height="16"><line x1="10.5" y1="2.5" x2="10.5" y2="13.5" stroke="currentColor" stroke-width="1"/><path d="M10.5 5H3v6h7.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  capRound: '<svg viewBox="0 0 16 16" width="16" height="16"><line x1="10.5" y1="2.5" x2="10.5" y2="13.5" stroke="currentColor" stroke-width="1"/><path d="M10.5 5H3v6h7.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 5a3 3 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  capSquare: '<svg viewBox="0 0 16 16" width="16" height="16"><line x1="10.5" y1="2.5" x2="10.5" y2="13.5" stroke="currentColor" stroke-width="1"/><path d="M10.5 5H3v6h7.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 5h3v6h-3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  joinMiter: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 13.5V6.5H13.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="miter"/></svg>',
  joinRound: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 13.5V6.5H13.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/></svg>',
  joinBevel: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 13.5V6.5H13.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="bevel"/></svg>',
  alignCenter: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="4.5" y="4.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="3"/></svg>',
  alignInside: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1"/><rect x="5" y="5" width="6" height="6" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
  alignOutside: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="5.5" y="5.5" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1"/><rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
  eye: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 8c2.2-3.3 4.3-4.8 6.5-4.8s4.3 1.5 6.5 4.8c-2.2 3.3-4.3 4.8-6.5 4.8S3.7 11.3 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>',
  eyeOff: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 8c2.2-3.3 4.3-4.8 6.5-4.8s4.3 1.5 6.5 4.8c-2.2 3.3-4.3 4.8-6.5 4.8S3.7 11.3 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.45"/><line x1="3" y1="13.5" x2="13" y2="2.5" stroke="currentColor" stroke-width="1.2"/></svg>',
  del: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  dup: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="5.5" y="5.5" width="7.5" height="7.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 3H3v7.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>'
};

/* ============================== small helpers ============================== */
function selStyle() { return AI.doc ? AI.model.styleOf(AI.selection.get()) : null; }

function firstStyledNode(nodes) {
  for (const n of nodes || []) {
    if (n.style && AI.model.isDrawable(n)) return n;
    if (n.children) { const r = firstStyledNode(n.children); if (r) return r; }
  }
  return null;
}

/* drawable leaves with fill/stroke slots (paths & text) inside the selection */
function paintableLeaves() {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.children) { (n.children || []).forEach(visit); return; }
    if ((n.kind === 'path' || n.kind === 'text') && n.style) out.push(n);
  };
  for (const n of AI.selection.get()) visit(n);
  return out;
}

/* apply a stroke-style patch to the whole selection and commit */
function applyStrokePatch(patch, label) {
  const sel = AI.selection.get();
  if (!sel.length) return false;
  AI.model.setStyle(sel, patch);
  AI.commit(label);
  return true;
}

function iconTrio(defs, onPick) {
  const wrap = el('span', { class: 'appearance-trio' });
  const btns = [];
  for (const d of defs) {
    const b = el('button', { class: 'ai-icon-btn', title: d.title, html: d.icon });
    b.dataset.value = d.value;
    b.addEventListener('click', () => { if (!b.disabled && onPick) onPick(d.value); });
    wrap.append(b);
    btns.push(b);
  }
  wrap.setValue = (v) => btns.forEach(b => b.classList.toggle('active', b.dataset.value === v));
  wrap.setEnabled = (on, offTitle) => btns.forEach(b => {
    b.disabled = !on;
    if (!on && offTitle) b.title = offTitle;
    else b.title = defs.find(d => d.value === b.dataset.value).title;
  });
  return wrap;
}

/* Arrowheads: data format unchanged — core renders style.markerStart/markerEnd natively. */
const MARKER_OPTIONS = [
  { value: '', label: 'None' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'circle', label: 'Circle' },
  { value: 'square', label: 'Square' },
  { value: 'bar', label: 'Bar' }
];
const VALID_MARKERS = { arrow: 1, triangle: 1, circle: 1, square: 1, bar: 1 };

/* ============================================================================
   1) STROKE PANEL
============================================================================ */
const QUICK_WEIGHTS = [0.25, 0.5, 0.75, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 50, 100];
let stWeight, stQuick, stCap, stJoin, stMiter, stDashCheck, stDashInputs = [], stStart, stEnd;
let stAlign, stProfile, stProfilesLoaded = false;

function setWeight(v) {
  AI.state.strokeWidth = v;
  const sel = AI.selection.get();
  if (sel.length) {
    AI.model.setStyle(sel, { strokeWidth: v });
    AI.commitDebounced('Set Stroke Weight');
  }
}

function commitDash() {
  const arr = stDashInputs.map(inp => Math.max(0, AI.util.parseNum(inp.value, 0)));
  const dash = stDashCheck.checked ? arr.filter(x => x > 0) : [];
  applyStrokePatch({ dash }, 'Set Dashes');
}

/* normalize AI.strokeGeom.profiles (owned by the width module) into [{id,name}] */
function widthProfiles() {
  const sg = AI.strokeGeom;
  if (!sg || !sg.profiles) return null;
  let raw = sg.profiles;
  if (typeof raw === 'function') { try { raw = raw(); } catch (e) { return null; } }
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object') {
    list = Object.keys(raw).map(k => {
      const v = raw[k];
      return (v && typeof v === 'object') ? { id: String(v.id || k), name: String(v.name || k) } : { id: k, name: String(k) };
    });
  }
  const out = [];
  list.forEach((p, i) => {
    if (typeof p === 'string') out.push({ id: p, name: p });
    else if (p && typeof p === 'object') {
      out.push({
        id: String(p.id || p.name || ('profile-' + (i + 1))),
        name: String(p.name || p.id || ('Profile ' + (i + 1)))
      });
    }
  });
  return out.length ? out : null;
}

function currentProfileId(node) {
  if (!node || node.widthProfile === undefined || node.widthProfile === null) return '';
  const wp = node.widthProfile;
  if (typeof wp === 'string') return wp;
  if (typeof wp === 'object') return String(wp.id || wp.name || '');
  return '';
}

function applyProfile(id) {
  const paths = paintableLeaves().filter(n => n.kind === 'path');
  if (!paths.length) return;
  for (const n of paths) {
    if (id) n.widthProfile = id;
    else delete n.widthProfile;
  }
  AI.model.touch();
  AI.commit('Set Width Profile');
}

AI.panels.register({
  id: 'stroke', title: 'Stroke', order: 300, open: true,
  build(body) {
    /* weight */
    stWeight = AI.ui.numInput({
      label: 'Weight', value: AI.state.strokeWidth || 1,
      min: 0.25, max: 1000, step: 0.25, unit: 'px', width: 52,
      onChange: (v) => setWeight(v)
    });
    stQuick = el('select', { class: 'ai-input', title: 'Common stroke weights', style: { width: '58px' } });
    stQuick.append(el('option', { value: '' }, '…'));
    for (const w of QUICK_WEIGHTS) stQuick.append(el('option', { value: String(w) }, w + ' px'));
    stQuick.addEventListener('change', () => {
      if (stQuick.value === '') return;
      const v = parseFloat(stQuick.value);
      stWeight.setValue(v);
      setWeight(v);
    });

    /* caps & joins */
    stCap = iconTrio([
      { value: 'butt', title: 'Butt Cap', icon: I.capButt },
      { value: 'round', title: 'Round Cap', icon: I.capRound },
      { value: 'square', title: 'Projecting Cap', icon: I.capSquare }
    ], (v) => { applyStrokePatch({ cap: v }, 'Set Stroke Cap'); stCap.setValue(v); });
    stJoin = iconTrio([
      { value: 'miter', title: 'Miter Join', icon: I.joinMiter },
      { value: 'round', title: 'Round Join', icon: I.joinRound },
      { value: 'bevel', title: 'Bevel Join', icon: I.joinBevel }
    ], (v) => { applyStrokePatch({ join: v }, 'Set Stroke Join'); stJoin.setValue(v); });
    stMiter = AI.ui.numInput({
      label: 'Limit', value: 10, min: 1, max: 500, step: 1, width: 36,
      onChange: (v) => applyStrokePatch({ miterLimit: v }, 'Set Miter Limit')
    });

    /* dashes */
    stDashCheck = el('input', { type: 'checkbox', class: 'ai-check', id: 'appearance-dashed' });
    stDashCheck.addEventListener('change', () => {
      if (stDashCheck.checked && !stDashInputs.some(inp => AI.util.parseNum(inp.value, 0) > 0)) {
        stDashInputs[0].value = '12';
        stDashInputs[1].value = '12';
      }
      commitDash();
    });
    const dashGrid = el('div', { class: 'appearance-dashgrid' });
    stDashInputs = [];
    ['dash', 'gap', 'dash', 'gap', 'dash', 'gap'].forEach((lab) => {
      const inp = el('input', { type: 'text', class: 'ai-input', title: lab });
      inp.addEventListener('change', () => { if (!stDashCheck.checked) stDashCheck.checked = true; commitDash(); });
      stDashInputs.push(inp);
      dashGrid.append(el('span', {}, inp, el('div', { class: 'appearance-dashlab' }, lab)));
    });

    /* align stroke — enabled when the width/stroke-geometry module is present */
    stAlign = iconTrio([
      { value: 'center', title: 'Align Stroke to Center', icon: I.alignCenter },
      { value: 'inside', title: 'Align Stroke to Inside', icon: I.alignInside },
      { value: 'outside', title: 'Align Stroke to Outside', icon: I.alignOutside }
    ], (v) => {
      if (!AI.strokeGeom) return;
      applyStrokePatch({ strokeAlign: v }, 'Align Stroke');
      stAlign.setValue(v);
    });
    stAlign.setValue('center');

    /* variable-width profile — options provided by AI.strokeGeom.profiles */
    stProfile = el('select', { class: 'ai-input', title: 'Width profile', style: { flex: '1' } });
    stProfile.append(el('option', { value: '' }, 'Uniform'));
    stProfile.addEventListener('change', () => applyProfile(stProfile.value));

    /* arrowheads (data format unchanged — rendered by core) */
    stStart = el('select', { class: 'ai-input', title: 'Start arrowhead', style: { flex: '1' } });
    stEnd = el('select', { class: 'ai-input', title: 'End arrowhead', style: { flex: '1' } });
    for (const o of MARKER_OPTIONS) {
      stStart.append(el('option', { value: o.value }, o.label));
      stEnd.append(el('option', { value: o.value }, o.label));
    }
    stStart.addEventListener('change', () => applyStrokePatch({ markerStart: stStart.value || null }, 'Set Arrowheads'));
    stEnd.addEventListener('change', () => applyStrokePatch({ markerEnd: stEnd.value || null }, 'Set Arrowheads'));

    body.append(
      el('div', { class: 'ai-row' }, stWeight, stQuick),
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Cap:'), stCap),
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Join:'), stJoin, stMiter),
      el('div', { class: 'ai-row' },
        el('label', { class: 'ai-label', for: 'appearance-dashed', style: { cursor: 'pointer' } }, 'Dashed Line'),
        stDashCheck),
      dashGrid,
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Align:'), stAlign),
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Profile:'), stProfile),
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Arrows:'), stStart, stEnd)
    );
  },
  refresh() {
    if (!AI.doc) return;
    const st = selStyle();
    const weight = st && st.strokeWidth !== undefined ? st.strokeWidth : (AI.state.strokeWidth || 1);
    stWeight.setValue(weight);
    stQuick.value = QUICK_WEIGHTS.indexOf(weight) >= 0 ? String(weight) : '';
    stCap.setValue(st && st.cap ? st.cap : 'butt');
    stJoin.setValue(st && st.join ? st.join : 'miter');
    stMiter.setValue(st && st.miterLimit !== undefined ? st.miterLimit : 10);
    const dash = (st && st.dash) || [];
    stDashCheck.checked = dash.length > 0;
    stDashInputs.forEach((inp, i) => {
      if (document.activeElement === inp) return; /* don't clobber while typing */
      inp.value = dash[i] !== undefined ? AI.util.fmt(dash[i]) : '';
    });

    /* align stroke: live only with the stroke-geometry module */
    const hasSG = !!AI.strokeGeom;
    stAlign.setEnabled(hasSG, 'Requires the stroke-geometry (width) module');
    stAlign.setValue((st && st.strokeAlign) || 'center');

    /* width profiles: populate once the width module exposes them */
    if (!stProfilesLoaded) {
      const profs = widthProfiles();
      if (profs) {
        for (const p of profs) stProfile.append(el('option', { value: p.id }, p.name));
        stProfilesLoaded = true;
      }
    }
    stProfile.disabled = !stProfilesLoaded;
    stProfile.title = stProfilesLoaded ? 'Width profile' : 'Width profiles require the width module';
    const ownerPath = paintableLeaves().find(n => n.kind === 'path') || null;
    const pid = currentProfileId(ownerPath);
    stProfile.value = pid && stProfile.querySelector('option[value="' + pid.replace(/"/g, '\\"') + '"]') ? pid : '';

    stStart.value = (st && st.markerStart && VALID_MARKERS[st.markerStart]) ? st.markerStart : '';
    stEnd.value = (st && st.markerEnd && VALID_MARKERS[st.markerEnd]) ? st.markerEnd : '';
  },
  menuItems() {
    return [{
      label: 'Reset Stroke to Defaults',
      disabled: AI.selection.isEmpty(),
      click: () => {
        const paths = paintableLeaves().filter(n => n.kind === 'path');
        for (const n of paths) delete n.widthProfile;
        applyStrokePatch({
          strokeWidth: 1, cap: 'butt', join: 'miter', miterLimit: 10,
          dash: [], dashOffset: 0, markerStart: null, markerEnd: null, strokeAlign: 'center'
        }, 'Reset Stroke');
      }
    }];
  }
});

/* ============================================================================
   2) TRANSPARENCY PANEL — blend/opacity + opacity masks (make/release/invert)
============================================================================ */
const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten',
  'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion',
  'hue', 'saturation', 'color', 'luminosity'];
const blendLabel = (m) => m.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

let trBlend, trRange, trNum, trMakeBtn, trReleaseBtn, trInvert;

/* groups carry blendMode/opacity on the node itself; leaves on node.style */
function applyBlendOpacity(nodes, patch) {
  for (const n of nodes) {
    if (n.kind === 'group') {
      if (patch.blendMode !== undefined) n.blendMode = patch.blendMode;
      if (patch.opacity !== undefined) n.opacity = patch.opacity;
    } else if (n.kind === 'layer') {
      applyBlendOpacity(n.children || [], patch);
    } else if (n.style) {
      if (patch.blendMode !== undefined) n.style.blendMode = patch.blendMode;
      if (patch.opacity !== undefined) n.style.opacity = patch.opacity;
    }
  }
}
function setBlendOpacity(patch, label, live) {
  const sel = AI.selection.get();
  if (!sel.length) return;
  applyBlendOpacity(sel, patch);
  AI.model.touch();
  if (!live) AI.commit(label);
}
function currentBlendOpacity() {
  if (!AI.doc) return null;
  const sel = AI.selection.get();
  for (const n of sel) {
    if (n.kind === 'group') {
      return {
        blendMode: n.blendMode || 'normal',
        opacity: n.opacity === undefined ? 1 : n.opacity
      };
    }
  }
  const st = AI.model.styleOf(sel);
  if (!st) return null;
  return {
    blendMode: st.blendMode || 'normal',
    opacity: st.opacity === undefined ? 1 : st.opacity
  };
}

function maskGroupsInSelection() {
  return AI.doc ? AI.selection.get().filter(n => n && n.kind === 'group' && n.mask) : [];
}
function canMakeMask() {
  if (!AI.doc) return false;
  return AI.selection.get().filter(n => n && n.kind !== 'layer').length >= 2;
}

/* Make Opacity Mask: group the selection; the TOPMOST object becomes the
   luminance mask source (core expects it at children[0]). */
function makeOpacityMask() {
  const sel = AI.selection.get().filter(n => n && n.kind !== 'layer');
  if (sel.length < 2) { AI.ui.toast('Select the artwork and a mask object on top'); return; }
  const g = AI.model.group(sel);
  if (!g || !g.children || g.children.length < 2) return;
  const top = g.children.pop();       /* last = topmost in draw order */
  g.children.unshift(top);            /* children[0] = mask source */
  g.mask = true;
  g.name = 'Masked Group';
  AI.selection.set(g);
  AI.model.touch();
  AI.commit('Make Opacity Mask');
}

/* Release: mask source returns to the top of the stack, then ungroup. */
function releaseOpacityMask() {
  const groups = maskGroupsInSelection();
  if (!groups.length) return;
  const released = [];
  for (const g of groups) {
    g.mask = false;
    delete g.maskInvert;
    if (g.children && g.children.length > 1) {
      const src = g.children.shift();
      g.children.push(src);           /* back on top, like before the mask */
    }
    released.push(...AI.model.ungroup(g));
  }
  AI.selection.set(released);
  AI.model.touch();
  AI.commit('Release Opacity Mask');
}

/* Invert: flag on the group; js/wave2/appearance2.js renders the inversion
   (white backdrop + luminance-inverted mask source). */
function setMaskInvert(on) {
  const groups = maskGroupsInSelection();
  if (!groups.length) return;
  for (const g of groups) {
    if (on) g.maskInvert = true;
    else delete g.maskInvert;
  }
  AI.model.touch();
  AI.commit(on ? 'Invert Mask' : 'Uninvert Mask');
}

AI.panels.register({
  id: 'transparency', title: 'Transparency', order: 310,
  build(body) {
    trBlend = el('select', { class: 'ai-input', style: { flex: '1' } });
    for (const m of BLEND_MODES) trBlend.append(el('option', { value: m }, blendLabel(m)));
    trBlend.addEventListener('change', () => setBlendOpacity({ blendMode: trBlend.value }, 'Set Blend Mode', false));

    trRange = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'appearance-op-slider', value: 100 });
    trRange.addEventListener('input', () => {
      trNum.setValue(+trRange.value);
      setBlendOpacity({ opacity: (+trRange.value) / 100 }, 'Set Opacity', true);
    });
    trRange.addEventListener('change', () => setBlendOpacity({ opacity: (+trRange.value) / 100 }, 'Set Opacity', false));
    trNum = AI.ui.numInput({
      label: '', value: 100, min: 0, max: 100, step: 1, unit: '%', width: 34,
      onChange: (v, o) => {
        trRange.value = v;
        setBlendOpacity({ opacity: v / 100 }, 'Set Opacity', !!(o && o.live));
      }
    });

    trMakeBtn = el('button', { class: 'ai-btn small', title: 'Group the selection; the topmost object becomes the luminance mask (white = opaque)' }, 'Make Mask');
    trMakeBtn.addEventListener('click', makeOpacityMask);
    trReleaseBtn = el('button', { class: 'ai-btn small', title: 'Release the opacity mask' }, 'Release');
    trReleaseBtn.addEventListener('click', releaseOpacityMask);

    trInvert = el('input', { type: 'checkbox', class: 'ai-check', id: 'appearance-invmask' });
    trInvert.addEventListener('change', () => setMaskInvert(trInvert.checked));

    body.append(
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Blend:'), trBlend),
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Opacity:'), trRange, trNum),
      el('div', { class: 'ai-row' }, trMakeBtn, trReleaseBtn,
        el('label', { class: 'ai-label', for: 'appearance-invmask', style: { cursor: 'pointer', marginLeft: '4px' } }, 'Invert Mask'),
        trInvert)
    );
  },
  refresh() {
    if (!AI.doc) return;
    const bo = currentBlendOpacity();
    const has = !!bo;
    trBlend.disabled = !has;
    trRange.disabled = !has;
    trNum.input.disabled = !has;
    if (bo) {
      trBlend.value = BLEND_MODES.indexOf(bo.blendMode) >= 0 ? bo.blendMode : 'normal';
      const pct = Math.round(bo.opacity * 100);
      trRange.value = pct;
      trNum.setValue(pct);
    } else {
      trBlend.value = 'normal';
      trRange.value = 100;
      trNum.setValue(100);
    }
    const masks = maskGroupsInSelection();
    trMakeBtn.disabled = !canMakeMask();
    trReleaseBtn.disabled = !masks.length;
    trInvert.disabled = !masks.length;
    trInvert.checked = masks.length > 0 && masks.every(g => !!g.maskInvert);
  },
  menuItems() {
    return [
      { label: 'Make Opacity Mask', disabled: !canMakeMask(), click: makeOpacityMask },
      { label: 'Release Opacity Mask', disabled: !maskGroupsInSelection().length, click: releaseOpacityMask },
      null,
      {
        label: 'Invert Mask',
        disabled: !maskGroupsInSelection().length,
        checked: maskGroupsInSelection().some(g => g.maskInvert),
        click: () => setMaskInvert(!maskGroupsInSelection().every(g => g.maskInvert))
      }
    ];
  }
});

/* ============================================================================
   3) APPEARANCE PANEL — the fill/stroke stack engine UI
   Row order (top → bottom) = [extraStrokes reversed, primary stroke,
   extraFills reversed, primary fill, effects, opacity summary].
   Internally each section is a bottom→top items array where items[0] is the
   PRIMARY slot and items[1..] mirror style.extraStrokes / style.extraFills.
============================================================================ */
let apList, apAddFill, apAddStroke, apClearBtn;
let apDrag = null;     /* {sec, item, disp, startX, startY, active, drop} */
let apDropline = null;

/* ---------- stack read/write (materialize → mutate → write back) ---------- */
function bakeOpacity(paint, op) {
  if (!paint || op === undefined || op >= 1) return paint;
  if (paint.type === 'color') {
    paint.alpha = (paint.alpha === undefined ? 1 : paint.alpha) * op;
  } else if (paint.stops) {
    for (const s of paint.stops) s.alpha = (s.alpha === undefined ? 1 : s.alpha) * op;
  }
  return paint;
}

function readStrokes(n) {
  const st = n.style;
  const items = [{
    paint: clone(st.stroke) || { type: 'none' },
    width: st.strokeWidth === undefined ? 1 : st.strokeWidth,
    opacity: 1,
    cap: st.cap, join: st.join, miterLimit: st.miterLimit,
    dash: clone(st.dash), dashOffset: st.dashOffset,
    align: st.strokeAlign || undefined,
    profile: clone(n.widthProfile),
    _stash: clone(st._strokeStash)
  }];
  for (const es of (st.extraStrokes || [])) items.push(clone(es) || {});
  return items;
}
function writeStrokes(n, items) {
  const st = n.style;
  if (!items.length) {
    items = [{ paint: { type: 'none' }, width: st.strokeWidth === undefined ? 1 : st.strokeWidth, opacity: 1 }];
  }
  const p = items[0];
  st.stroke = bakeOpacity(clone(p.paint) || { type: 'none' }, p.opacity);
  st.strokeWidth = p.width === undefined ? 1 : p.width;
  st.cap = p.cap || 'butt';
  st.join = p.join || 'miter';
  st.miterLimit = p.miterLimit === undefined ? 10 : p.miterLimit;
  st.dash = clone(p.dash) || [];
  st.dashOffset = p.dashOffset || 0;
  if (p.align && p.align !== 'center') st.strokeAlign = p.align; else delete st.strokeAlign;
  if (p.profile !== undefined && p.profile !== null) n.widthProfile = clone(p.profile);
  else delete n.widthProfile;
  if (p._stash) st._strokeStash = clone(p._stash); else delete st._strokeStash;
  const extras = items.slice(1).map(it => {
    const o = clone(it) || {};
    if (o.width === undefined) o.width = st.strokeWidth;
    return o;
  });
  if (extras.length) st.extraStrokes = extras; else delete st.extraStrokes;
}

function readFills(n) {
  const st = n.style;
  const items = [{
    paint: clone(st.fill) || { type: 'none' },
    opacity: 1,
    _stash: clone(st._fillStash)
  }];
  for (const ef of (st.extraFills || [])) items.push(clone(ef) || {});
  return items;
}
function writeFills(n, items) {
  const st = n.style;
  if (!items.length) items = [{ paint: { type: 'none' }, opacity: 1 }];
  const p = items[0];
  st.fill = bakeOpacity(clone(p.paint) || { type: 'none' }, p.opacity);
  if (p._stash) st._fillStash = clone(p._stash); else delete st._fillStash;
  const extras = items.slice(1).map(it => clone(it) || {});
  if (extras.length) st.extraFills = extras; else delete st.extraFills;
}

const readSec = (n, sec) => sec === 'stroke' ? readStrokes(n) : readFills(n);
const writeSec = (n, sec, items) => { if (sec === 'stroke') writeStrokes(n, items); else writeFills(n, items); };

/* run `mutate(items, node)` on every paintable leaf in the selection, commit once */
function stackOp(sec, mutate, label, live) {
  const targets = paintableLeaves();
  if (!targets.length) return false;
  for (const n of targets) {
    const items = readSec(n, sec);
    if (mutate(items, n) === false) continue;
    writeSec(n, sec, items);
  }
  AI.model.touch();
  if (live) AI.commitDebounced(label);
  else AI.commit(label);
  return true;
}

function defaultPaintFor(sec) {
  return sec === 'stroke'
    ? { type: 'color', color: '#000000', alpha: 1 }
    : { type: 'color', color: '#ffffff', alpha: 1 };
}

function addRow(sec) {
  stackOp(sec, (items, n) => {
    const st = n.style;
    if (sec === 'stroke') {
      const cur = st.stroke && st.stroke.type !== 'none' ? clone(st.stroke) : defaultPaintFor(sec);
      items.push({ paint: cur, width: st.strokeWidth === undefined ? 1 : st.strokeWidth, opacity: 1 });
    } else {
      const cur = st.fill && st.fill.type !== 'none' ? clone(st.fill) : defaultPaintFor(sec);
      items.push({ paint: cur, opacity: 1 });
    }
  }, sec === 'stroke' ? 'Add New Stroke' : 'Add New Fill');
}

function duplicateRow(sec, idx) {
  stackOp(sec, (items) => {
    if (idx >= items.length) return false;
    items.splice(idx + 1, 0, clone(items[idx]));
  }, 'Duplicate ' + (sec === 'stroke' ? 'Stroke' : 'Fill'));
}

function deleteRow(sec, idx) {
  stackOp(sec, (items) => {
    if (idx >= items.length) return false;
    items.splice(idx, 1);
  }, 'Delete ' + (sec === 'stroke' ? 'Stroke' : 'Fill'));
}

function toggleRowEye(sec, idx) {
  stackOp(sec, (items) => {
    if (idx >= items.length) return false;
    const it = items[idx];
    if (it.paint && it.paint.type !== 'none') {
      it._stash = clone(it.paint);
      it.paint = { type: 'none' };
    } else {
      it.paint = clone(it._stash) || defaultPaintFor(sec);
      delete it._stash;
    }
  }, 'Toggle ' + (sec === 'stroke' ? 'Stroke' : 'Fill') + ' Visibility');
}

function setRowPaint(sec, idx, paint, live) {
  stackOp(sec, (items) => {
    if (idx >= items.length) return false;
    items[idx].paint = clone(paint);
    delete items[idx]._stash;
  }, 'Set ' + (sec === 'stroke' ? 'Stroke' : 'Fill'), live);
}

function setRowWidth(idx, w, live) {
  stackOp('stroke', (items) => {
    if (idx >= items.length) return false;
    items[idx].width = w;
  }, 'Set Stroke Weight', live);
}

/* move within a section, expressed in DISPLAY coordinates (0 = topmost row).
   dispSrc = row being dragged, dispIns = insertion slot (0..N). */
function reorderRows(sec, dispSrc, dispIns) {
  stackOp(sec, (items) => {
    const N = items.length;
    if (N < 2) return false;
    let s = Math.min(dispSrc, N - 1);
    let d = Math.min(dispIns, N);
    const disp = items.slice().reverse();
    const moved = disp.splice(s, 1)[0];
    if (d > s) d--;
    disp.splice(d, 0, moved);
    const next = disp.reverse();
    items.length = 0;
    for (const it of next) items.push(it);
  }, 'Reorder Appearance');
}

/* ---------- row drag-to-reorder (pointer drag like the layers panel) ---------- */
function clearApDropline() {
  if (apDropline) { apDropline.remove(); apDropline = null; }
}
function apDropAt(e) {
  if (!apList || !apDrag) return null;
  const rows = [...apList.querySelectorAll('.appearance-srow[data-sec="' + apDrag.sec + '"]')];
  if (!rows.length) return null;
  const lr = apList.getBoundingClientRect();
  if (e.clientY < lr.top - 40 || e.clientY > lr.bottom + 40) return null;
  for (let d = 0; d < rows.length; d++) {
    const r = rows[d].getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) return { ins: d, row: rows[d], before: true };
  }
  return { ins: rows.length, row: rows[rows.length - 1], before: false };
}
function showApDrop(drop) {
  clearApDropline();
  if (!drop) return;
  apDropline = el('div', { class: 'appearance-dropline' });
  const y = drop.before ? drop.row.offsetTop : drop.row.offsetTop + drop.row.offsetHeight;
  apDropline.style.top = (y - 1) + 'px';
  apList.append(apDropline);
}
function startApDrag(e, sec, itemIdx, dispIdx, row) {
  if (e.button !== 0) return;
  if (e.target.closest('button, input, select, .appearance-chip, .num-input')) return;
  apDrag = { sec, item: itemIdx, disp: dispIdx, startX: e.clientX, startY: e.clientY, active: false, drop: null, row };
  const move = (ev) => {
    if (!apDrag) return;
    if (!apDrag.active) {
      if (Math.hypot(ev.clientX - apDrag.startX, ev.clientY - apDrag.startY) < 4) return;
      apDrag.active = true;
      apList.classList.add('appearance-dragging');
      apDrag.row.classList.add('appearance-dragsrc');
    }
    apDrag.drop = apDropAt(ev);
    showApDrop(apDrag.drop);
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    const d = apDrag;
    apDrag = null;
    clearApDropline();
    if (apList) apList.classList.remove('appearance-dragging');
    if (d && d.row) d.row.classList.remove('appearance-dragsrc');
    if (d && d.active && d.drop && d.drop.ins !== d.disp && d.drop.ins !== d.disp + 1) {
      reorderRows(d.sec, d.disp, d.drop.ins);
    } else if (d && d.active) {
      AI.panels.refreshAll();
    }
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}

/* ---------- rows ---------- */
function paintDesc(p) {
  if (!p || p.type === 'none') return 'None';
  if (p.type === 'color') return p.color;
  if (p.type === 'linear') return 'Linear Gradient';
  if (p.type === 'radial') return 'Radial Gradient';
  if (p.type === 'pattern') return 'Pattern';
  return String(p.type).replace(/^./, c => c.toUpperCase());
}

function paintChip(paint, onOpen) {
  const chip = el('span', { class: 'appearance-chip', title: 'Edit paint' });
  const css = AI.ui.paintPreviewCss(paint);
  if (css) chip.style.background = css; else chip.classList.add('none');
  chip.addEventListener('click', (e) => { e.stopPropagation(); onOpen(); });
  return chip;
}

function stackRow(sec, items, itemIdx, dispIdx) {
  const it = items[itemIdx];
  const paint = it.paint || { type: 'none' };
  const hidden = paint.type === 'none';
  const label = sec === 'stroke' ? 'Stroke' : 'Fill';

  const eye = el('button', {
    class: 'ai-icon-btn',
    title: hidden ? 'Show (restore paint)' : 'Hide (set paint to none)',
    html: hidden ? I.eyeOff : I.eye
  });
  eye.addEventListener('click', (e) => { e.stopPropagation(); toggleRowEye(sec, itemIdx); });

  const openPicker = () => {
    AI.ui.pickColor({
      paint: hidden ? (it._stash || defaultPaintFor(sec)) : paint,
      onChange: (p) => setRowPaint(sec, itemIdx, p, true),
      onDone: (p) => setRowPaint(sec, itemIdx, p, false)
    });
  };
  const chip = paintChip(paint, openPicker);

  const mid = [];
  if (sec === 'stroke') {
    const wIn = AI.ui.numInput({
      label: '', value: it.width === undefined ? 1 : it.width,
      min: 0, max: 1000, step: 0.25, width: 34,
      onChange: (v, o) => setRowWidth(itemIdx, v, !!(o && o.live))
    });
    mid.push(wIn, el('span', { class: 'appearance-dim' }, 'px'));
  }

  const dup = el('button', { class: 'ai-icon-btn', title: 'Duplicate row', html: I.dup });
  dup.addEventListener('click', (e) => { e.stopPropagation(); duplicateRow(sec, itemIdx); });
  const del = el('button', { class: 'ai-icon-btn', title: 'Delete row', html: I.del });
  del.addEventListener('click', (e) => { e.stopPropagation(); deleteRow(sec, itemIdx); });

  const row = el('div', {
    class: 'row-item appearance-arow appearance-srow',
    title: 'Drag to reorder within ' + label.toLowerCase() + 's'
  },
    eye, chip,
    el('span', { class: 'appearance-rowlabel' + (hidden ? ' appearance-dim' : '') }, label),
    el('span', { class: 'appearance-dim appearance-rowdesc' }, paintDesc(paint)),
    el('span', { class: 'appearance-grow' }),
    ...mid, dup, del);
  row.dataset.sec = sec;
  row.dataset.item = itemIdx;
  row.addEventListener('dblclick', openPicker);
  row.addEventListener('pointerdown', (e) => startApDrag(e, sec, itemIdx, dispIdx, row));
  return row;
}

/* ---------- effect rows (unchanged behavior) ---------- */
function prettifyType(t) {
  return String(t || 'Effect')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, c => c.toUpperCase());
}
function effectName(fx) {
  if (fx.name) return fx.name;
  if (AI.effects && AI.effects.list) {
    try {
      for (const e of AI.effects.list() || []) {
        if (e && typeof e === 'object' && (e.type === fx.type || e.id === fx.type)) {
          return e.name || e.title || e.label || prettifyType(fx.type);
        }
      }
    } catch (err) { /* effects module optional */ }
  }
  return prettifyType(fx.type);
}
function effectRow(ownerId, fx, idx) {
  const eye = el('button', {
    class: 'ai-icon-btn',
    title: fx.disabled ? 'Enable effect' : 'Disable effect',
    html: fx.disabled ? I.eyeOff : I.eye
  });
  const del = el('button', { class: 'ai-icon-btn', title: 'Delete effect', html: I.del });
  const row = el('div', { class: 'row-item appearance-arow' },
    el('span', { class: fx.disabled ? 'appearance-dim' : '' }, effectName(fx)),
    el('span', { class: 'appearance-grow' }), eye, del);
  eye.addEventListener('click', (e) => {
    e.stopPropagation();
    const n = AI.model.byId(ownerId); /* re-fetch: never hold nodes across commits */
    if (!n || !n.style || !n.style.effects || !n.style.effects[idx]) return;
    n.style.effects[idx].disabled = !n.style.effects[idx].disabled;
    AI.model.touch();
    AI.commit('Toggle Effect');
  });
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    const n = AI.model.byId(ownerId);
    if (!n || !n.style || !n.style.effects || idx >= n.style.effects.length) return;
    n.style.effects.splice(idx, 1);
    AI.model.touch();
    AI.commit('Delete Effect');
  });
  return row;
}

function clearAppearance(nodes) {
  for (const n of nodes) {
    if (n.children) { clearAppearance(n.children); continue; }
    if (!n.style) continue;
    if (n.kind === 'image') { n.style.effects = []; continue; }
    n.style.fill = { type: 'none' };
    n.style.stroke = { type: 'none' };
    n.style.effects = [];
    n.style.markerStart = null;
    n.style.markerEnd = null;
    delete n.style.extraFills;
    delete n.style.extraStrokes;
    delete n.style.strokeAlign;
    delete n.style._fillStash;
    delete n.style._strokeStash;
    delete n.widthProfile;
  }
}
function runClearAppearance() {
  const sel = AI.selection.get();
  if (!sel.length) return;
  clearAppearance(sel);
  AI.model.touch();
  AI.commit('Clear Appearance');
}

AI.panels.register({
  id: 'appearance', title: 'Appearance', order: 320,
  build(body) {
    apList = el('div', { class: 'row-list appearance-list' });
    apAddFill = el('button', { class: 'ai-btn small', title: 'Add New Fill (on top of existing fills)' }, 'Add Fill');
    apAddFill.addEventListener('click', () => addRow('fill'));
    apAddStroke = el('button', { class: 'ai-btn small', title: 'Add New Stroke (on top of existing strokes)' }, 'Add Stroke');
    apAddStroke.addEventListener('click', () => addRow('stroke'));
    apClearBtn = el('button', { class: 'ai-btn small', title: 'Remove fills, strokes and effects' }, 'Clear');
    apClearBtn.addEventListener('click', runClearAppearance);
    body.append(apList, el('div', { class: 'ai-row' }, apAddFill, apAddStroke, apClearBtn));
  },
  refresh() {
    if (!AI.doc) return;
    if (apDrag && apDrag.active) return;   /* don't rebuild rows mid-drag */
    apList.textContent = '';
    const sel = AI.selection.get();
    const paintables = paintableLeaves();
    const owner = paintables[0] || firstStyledNode(sel);
    const canPaint = paintables.length > 0;
    apAddFill.disabled = !canPaint;
    apAddStroke.disabled = !canPaint;
    apClearBtn.disabled = !owner;
    if (!owner) {
      apList.append(el('div', { class: 'appearance-empty' }, 'No selection'));
      return;
    }

    if (canPaint && paintables.includes(owner)) {
      /* strokes: topmost (= last extraStroke) first, primary last */
      const sItems = readStrokes(owner);
      apList.append(el('div', { class: 'appearance-sechead' }, 'Strokes'));
      for (let i = sItems.length - 1; i >= 0; i--) {
        apList.append(stackRow('stroke', sItems, i, sItems.length - 1 - i));
      }
      /* fills */
      const fItems = readFills(owner);
      apList.append(el('div', { class: 'appearance-sechead' }, 'Fills'));
      for (let i = fItems.length - 1; i >= 0; i--) {
        apList.append(stackRow('fill', fItems, i, fItems.length - 1 - i));
      }
    }

    const st = owner.style;
    const fx = st.effects || [];
    if (fx.length) apList.append(el('div', { class: 'appearance-sechead' }, 'Effects'));
    fx.forEach((f, i) => apList.append(effectRow(owner.id, f, i)));

    const pct = Math.round((st.opacity === undefined ? 1 : st.opacity) * 100);
    const orow = el('div', { class: 'row-item appearance-arow', title: 'Open Transparency panel' },
      el('span', {}, 'Opacity: ' + pct + '%'));
    orow.addEventListener('click', () => AI.panels.toggle('transparency', true));
    apList.append(orow);
    if (sel.length > 1) {
      apList.append(el('div', { class: 'appearance-empty' }, sel.length + ' objects (edits apply to all)'));
    }
  },
  menuItems() {
    const canPaint = paintableLeaves().length > 0;
    return [
      { label: 'Add New Fill', disabled: !canPaint, click: () => addRow('fill') },
      { label: 'Add New Stroke', disabled: !canPaint, click: () => addRow('stroke') },
      null,
      { label: 'Clear Appearance', disabled: AI.selection.isEmpty(), click: runClearAppearance }
    ];
  }
});

/* ============================================================================
   4) GRAPHIC STYLES PANEL — persisted in AI.doc.meta.graphicStyles
   Snapshots the COMPLETE style (extraFills/extraStrokes/markers/strokeAlign/
   effects) plus node.widthProfile; apply REPLACES the target style wholesale.
============================================================================ */
let gsGrid, gsNewBtn, gsHint, gsThumbSeq = 0;

function gsList() {
  if (!AI.doc) return [];
  if (!AI.doc.meta) AI.doc.meta = {};
  if (!AI.doc.meta.graphicStyles) AI.doc.meta.graphicStyles = [];
  return AI.doc.meta.graphicStyles;
}

/* svg paint reference for the thumbnail (real gradients in a local defs) */
function thumbPaintRef(p, defs) {
  if (!p || p.type === 'none') return { ref: 'none', opacity: 1 };
  if (p.type === 'color') return { ref: p.color, opacity: p.alpha === undefined ? 1 : p.alpha };
  if (p.type === 'pattern') return { ref: '#9a9a9a', opacity: 1 };
  const id = 'apgs-' + (++gsThumbSeq);
  let g;
  if (p.type === 'radial') {
    g = svgEl('radialGradient', { id });
  } else {
    g = svgEl('linearGradient', { id });
    const a = ((p.angle || 0) % 360) * Math.PI / 180;
    const x = Math.cos(a) / 2, y = Math.sin(a) / 2;
    g.setAttribute('x1', 0.5 - x); g.setAttribute('y1', 0.5 - y);
    g.setAttribute('x2', 0.5 + x); g.setAttribute('y2', 0.5 + y);
  }
  for (const s of p.stops || []) {
    g.append(svgEl('stop', {
      offset: s.offset, 'stop-color': s.color,
      'stop-opacity': s.alpha === undefined ? 1 : s.alpha
    }));
  }
  defs.append(g);
  return { ref: 'url(#' + id + ')', opacity: 1 };
}

function buildThumb(style) {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: 24, height: 24 });
  const defs = svgEl('defs', {});
  svg.append(defs);
  const fill = thumbPaintRef(style.fill, defs);
  const stroke = thumbPaintRef(style.stroke, defs);
  const circ = svgEl('circle', { cx: 12, cy: 12, r: 8, fill: fill.ref });
  if (fill.opacity < 1) circ.setAttribute('fill-opacity', fill.opacity);
  if (stroke.ref !== 'none') {
    circ.setAttribute('stroke', stroke.ref);
    if (stroke.opacity < 1) circ.setAttribute('stroke-opacity', stroke.opacity);
    circ.setAttribute('stroke-width', AI.util.clamp(style.strokeWidth === undefined ? 1 : style.strokeWidth, 0.75, 4));
    if (style.dash && style.dash.length) circ.setAttribute('stroke-dasharray', '3 2');
  }
  svg.append(circ);
  /* hint ring when the style carries extra fills/strokes */
  if ((style.extraFills && style.extraFills.length) || (style.extraStrokes && style.extraStrokes.length)) {
    const top = (style.extraStrokes && style.extraStrokes.length)
      ? style.extraStrokes[style.extraStrokes.length - 1].paint
      : style.extraFills[style.extraFills.length - 1].paint;
    const ref = thumbPaintRef(top, defs);
    if (ref.ref !== 'none') {
      svg.append(svgEl('circle', { cx: 12, cy: 12, r: 4.5, fill: 'none', stroke: ref.ref, 'stroke-width': 1.6 }));
    }
  }
  return svg;
}

/* Replace the appearance of a node tree with the snapshot (full replacement so
   stale extras/markers never linger). */
function applyFullStyle(node, gs) {
  if (node.children) { (node.children || []).forEach(c => applyFullStyle(c, gs)); return; }
  if (!node.style) return;
  const s = clone(gs.style);
  if (node.kind === 'image') {
    if (s.opacity !== undefined) node.style.opacity = s.opacity;
    if (s.blendMode !== undefined) node.style.blendMode = s.blendMode;
    node.style.effects = s.effects || [];
    return;
  }
  node.style = s;
  if (node.kind === 'path') {
    if (gs.widthProfile !== undefined && gs.widthProfile !== null) node.widthProfile = clone(gs.widthProfile);
    else delete node.widthProfile;
  }
}

function gsNewFromSelection() {
  const sel = AI.selection.get();
  const owner = paintableLeaves()[0] || firstStyledNode(sel);
  if (!owner || !owner.style || owner.kind === 'image') {
    AI.ui.toast('Select an object to capture its style');
    return;
  }
  const style = structuredClone(owner.style);
  delete style._fillStash;
  delete style._strokeStash;
  (style.extraFills || []).forEach(x => delete x._stash);
  (style.extraStrokes || []).forEach(x => delete x._stash);
  const list = gsList();
  list.push({
    name: 'Style ' + (list.length + 1),
    style,
    widthProfile: owner.widthProfile === undefined ? null : clone(owner.widthProfile)
  });
  AI.model.touch();
  AI.commit('New Graphic Style');
}
function gsApply(i) {
  const gs = gsList()[i];
  if (!gs) return;
  const sel = AI.selection.get();
  if (!sel.length) { AI.ui.toast('Nothing selected'); return; }
  sel.forEach(n => applyFullStyle(n, gs));
  AI.model.touch();
  AI.commit('Apply Graphic Style');
}
function gsRename(i) {
  const gs = gsList()[i];
  if (!gs) return;
  AI.ui.prompt('Rename Graphic Style', [{ key: 'name', label: 'Name', type: 'text', value: gs.name }])
    .then((v) => {
      if (!v || !v.name) return;
      const cur = gsList()[i]; /* re-fetch — doc may have changed */
      if (!cur) return;
      cur.name = v.name;
      AI.model.touch();
      AI.commit('Rename Graphic Style');
    });
}
function gsDelete(i) {
  const list = gsList();
  if (i < 0 || i >= list.length) return;
  list.splice(i, 1);
  AI.model.touch();
  AI.commit('Delete Graphic Style');
}

AI.panels.register({
  id: 'graphicstyles', title: 'Graphic Styles', order: 330,
  build(body) {
    gsNewBtn = el('button', { class: 'ai-btn small', title: 'New Graphic Style from current selection' }, 'New from Selection');
    gsNewBtn.addEventListener('click', gsNewFromSelection);
    gsGrid = el('div', { class: 'swatch-grid' });
    gsHint = el('div', { class: 'appearance-empty' }, 'No styles yet');
    body.append(el('div', { class: 'ai-row' }, gsNewBtn), gsGrid, gsHint);
  },
  refresh() {
    if (!AI.doc) return;
    const list = gsList();
    gsGrid.textContent = '';
    gsHint.style.display = list.length ? 'none' : '';
    gsNewBtn.disabled = !selStyle();
    list.forEach((gs, i) => {
      const b = el('button', { class: 'swatch appearance-gsthumb', title: gs.name + ' — click to apply, right-click for options' });
      b.append(buildThumb(gs.style));
      b.addEventListener('click', () => gsApply(i));
      b.addEventListener('dblclick', () => gsRename(i));
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        AI.ui.contextMenu([
          { label: 'Apply to Selection', disabled: AI.selection.isEmpty(), click: () => gsApply(i) },
          null,
          { label: 'Rename…', click: () => gsRename(i) },
          { label: 'Delete', click: () => gsDelete(i) }
        ], e.clientX, e.clientY);
      });
      gsGrid.append(b);
    });
  },
  menuItems() {
    return [
      { label: 'New Graphic Style', disabled: !selStyle(), click: gsNewFromSelection },
      { label: 'Delete All Styles', disabled: gsList().length === 0, click: () => {
        const list = gsList();
        if (!list.length) return;
        list.length = 0;
        AI.model.touch();
        AI.commit('Delete Graphic Styles');
      } }
    ];
  }
});

})();
