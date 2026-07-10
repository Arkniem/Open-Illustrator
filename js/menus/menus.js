/* Adoby Illistrator — menus/menus.js
   Fills in the menu commands not owned by core or other modules:
   Edit (clipboard, duplicate, preferences), Object (arrange, lock/hide, expand,
   rasterize, clipping masks, compound paths, path operations), Type (size, case),
   Select (reselect, inverse, stacking walk, select-same), Window (reset workspace)
   and Help (about, keyboard shortcuts).
   Registers commands at load time (registries are data until boot); anything that
   needs the live document runs inside command run()/enabled() or on 'app:ready'. */
(function () {
'use strict';

if (!window.AI || !AI.commands || !AI.model || !AI.util) {
  console.error('[menus] core modules missing — menus not installed');
  return;
}

const el = (...a) => AI.util.el(...a);

/* ============================== small helpers ============================== */
const sel = () => AI.selection.get();
const selNoLayers = () => sel().filter(n => n.kind !== 'layer');
const hasSel = () => selNoLayers().length > 0;

/* selected nodes with no selected ancestor, in document order (never layers) */
function topLevelSelection() {
  const ids = AI.selection.ids();
  const out = [];
  if (!ids.size || !AI.doc) return out;
  AI.model.walk(n => {
    if (n.kind !== 'layer' && ids.has(n.id)) { out.push(n); return false; } /* skip subtree */
  });
  return out;
}

/* every node of `kind` covered by the selection (descends into selected groups), doc order */
function selectedByKindDeep(kind) {
  const ids = AI.selection.ids();
  const out = [];
  if (!ids.size || !AI.doc) return out;
  const seen = new Set();
  AI.model.walk(n => {
    if (n.kind === 'layer' || !ids.has(n.id)) return;
    AI.model.walk(m => {
      if (m.kind === kind && !seen.has(m.id)) { seen.add(m.id); out.push(m); }
    }, n);
  });
  return out;
}

/* all doc nodes matching pred, in document order */
function docOrderFilter(pred) {
  const out = [];
  if (!AI.doc) return out;
  AI.model.walk(n => { if (pred(n)) out.push(n); });
  return out;
}

function parentAndIndex(node) {
  const parent = AI.model.getParent(node);
  const list = parent ? parent.children : AI.doc.layers;
  return { parent, list, index: list.findIndex(c => c.id === node.id) };
}

function reIdDeep(node) {
  node.id = AI.model.uid();
  if (node.children) node.children.forEach(reIdDeep);
  return node;
}

const strokeVisible = (n) => !!(n && n.style && n.style.stroke && n.style.stroke.type !== 'none' && (n.style.strokeWidth || 0) > 0);
const fillVisible = (n) => !!(n && n.style && n.style.fill && n.style.fill.type !== 'none');

/* =====================================================================
   EDIT — internal clipboard, duplicate, preferences
   ===================================================================== */
AI.clipboard = { nodes: [], pasteCount: 0 };

function copySelectionToClipboard() {
  const nodes = topLevelSelection();
  if (!nodes.length) return [];
  AI.clipboard.nodes = nodes.map(n => structuredClone(n));
  AI.clipboard.pasteCount = 0;
  return nodes;
}
/* fresh deep clones with brand-new ids (recursive, children included) */
function clonesFromClipboard() {
  return AI.clipboard.nodes.map(n => reIdDeep(structuredClone(n)));
}
const clipboardFull = () => AI.clipboard.nodes.length > 0;

AI.commands.registerAll([
  {
    id: 'edit.cut', title: 'Cut', menu: 'Edit', order: 200, accel: 'Ctrl+X',
    enabled: hasSel,
    run() {
      const nodes = copySelectionToClipboard();
      if (!nodes.length) return;
      AI.model.remove(nodes);
      AI.selection.clear();
      AI.commit('Cut');
    }
  },
  {
    id: 'edit.copy', title: 'Copy', menu: 'Edit', order: 201, accel: 'Ctrl+C',
    enabled: hasSel,
    run() {
      const nodes = copySelectionToClipboard();
      if (nodes.length) AI.ui.hint('Copied ' + nodes.length + ' object' + (nodes.length === 1 ? '' : 's'));
    }
  },
  {
    id: 'edit.paste', title: 'Paste', menu: 'Edit', order: 202, accel: 'Ctrl+V',
    enabled: clipboardFull,
    run() {
      const clones = clonesFromClipboard();
      if (!clones.length) return;
      const d = 12 * (++AI.clipboard.pasteCount);
      AI.model.translate(clones, d, d);
      const layer = AI.model.activeLayer();
      for (const c of clones) AI.model.add(c, layer);
      AI.selection.set(clones);
      AI.commit('Paste');
    }
  },
  {
    id: 'edit.pasteInFront', title: 'Paste in Front', menu: 'Edit', order: 203, accel: 'Ctrl+F',
    enabled: clipboardFull,
    run() {
      const clones = clonesFromClipboard();
      if (!clones.length) return;
      const layer = AI.model.activeLayer();
      for (const c of clones) AI.model.add(c, layer); /* top of the layer */
      AI.selection.set(clones);
      AI.commit('Paste in Front');
    }
  },
  {
    id: 'edit.pasteInBack', title: 'Paste in Back', menu: 'Edit', order: 204, accel: 'Ctrl+B',
    enabled: clipboardFull,
    run() {
      const clones = clonesFromClipboard();
      if (!clones.length) return;
      const layer = AI.model.activeLayer();
      clones.forEach((c, i) => AI.model.add(c, layer, i)); /* bottom, order kept */
      AI.selection.set(clones);
      AI.commit('Paste in Back');
    }
  },
  {
    id: 'edit.pasteInPlace', title: 'Paste in Place', menu: 'Edit', order: 205, accel: 'Ctrl+Shift+V',
    enabled: clipboardFull,
    run() {
      const clones = clonesFromClipboard();
      if (!clones.length) return;
      const layer = AI.model.activeLayer();
      for (const c of clones) AI.model.add(c, layer);
      AI.selection.set(clones);
      AI.commit('Paste in Place');
    }
  },
  {
    id: 'edit.duplicate', title: 'Duplicate', menu: 'Edit', order: 206, accel: 'Ctrl+Shift+D',
    enabled: hasSel,
    run() {
      const nodes = topLevelSelection();
      if (!nodes.length) return;
      const clones = AI.model.duplicate(nodes);
      AI.selection.set(clones);
      AI.commit('Duplicate');
    }
  },
  {
    id: 'edit.preferences', title: 'Preferences…', menu: 'Edit', order: 900,
    run: openPreferences
  }
]);

/* ---- preferences dialog + persisted theme ---- */
function applyTheme(theme) {
  document.body.classList.toggle('theme-light', theme === 'light');
}
function saveTheme(theme) {
  try { localStorage.setItem('adoby.theme', theme); } catch (err) { /* storage may be unavailable */ }
}
AI.on('app:ready', () => {
  let t = null;
  try { t = localStorage.getItem('adoby.theme'); } catch (err) { /* ignore */ }
  if (t === 'light' || t === 'dark') applyTheme(t);
});

function openPreferences() {
  const p = AI.state.prefs;
  const num = (value, min, step) => el('input', {
    type: 'number', class: 'ai-input', value: String(value), min: String(min), step: String(step)
  });
  const incIn = num(p.keyboardIncrement, 0.01, 0.5);
  const unitsIn = el('select', { class: 'ai-input' },
    el('option', { value: 'px' }, 'Pixels (px)'),
    el('option', { value: 'pt', disabled: 'disabled' }, 'Points (pt)'),
    el('option', { value: 'mm', disabled: 'disabled' }, 'Millimeters (mm)'),
    el('option', { value: 'in', disabled: 'disabled' }, 'Inches (in)'));
  unitsIn.value = 'px';
  const themeIn = el('select', { class: 'ai-input' },
    el('option', { value: 'dark' }, 'Dark'),
    el('option', { value: 'light' }, 'Light'));
  themeIn.value = document.body.classList.contains('theme-light') ? 'light' : 'dark';
  const check = (value) => {
    const c = el('input', { type: 'checkbox', class: 'ai-check' });
    c.checked = !!value;
    return c;
  };
  const snapIn = check(p.snap), smartIn = check(p.smartGuides), pointIn = check(p.snapToPoint);
  const gridSizeIn = num(p.gridSize, 1, 1);
  const gridSubIn = num(p.gridSubdiv, 1, 1);

  const row = (label, ...ctrls) => el('div', { class: 'ai-row' }, el('label', { class: 'ai-label' }, label), ...ctrls);
  const checkRow = (label, input) => el('label', { class: 'ai-row' }, input, el('span', { class: 'ai-label' }, label));
  const body = el('div', { class: 'dlg-fields' },
    row('Keyboard Increment', incIn, el('span', { class: 'ai-unit' }, 'px')),
    row('Units', unitsIn),
    row('Theme', themeIn),
    checkRow('Snapping', snapIn),
    checkRow('Smart Guides', smartIn),
    checkRow('Snap to Point', pointIn),
    row('Grid Size', gridSizeIn, el('span', { class: 'ai-unit' }, 'px')),
    row('Grid Subdivisions', gridSubIn));

  AI.ui.dialog({
    title: 'Preferences', width: 340, body,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'OK', primary: true,
        onClick: () => {
          p.keyboardIncrement = Math.max(0.01, AI.util.parseNum(incIn.value, p.keyboardIncrement));
          p.units = unitsIn.value;
          p.snap = snapIn.checked;
          p.smartGuides = smartIn.checked;
          p.snapToPoint = pointIn.checked;
          p.gridSize = Math.max(1, AI.util.parseNum(gridSizeIn.value, p.gridSize));
          p.gridSubdiv = Math.max(1, Math.round(AI.util.parseNum(gridSubIn.value, p.gridSubdiv)));
          applyTheme(themeIn.value);
          saveTheme(themeIn.value);
          AI.canvas.render();
        }
      }
    ]
  });
}

/* =====================================================================
   OBJECT — Arrange
   ===================================================================== */
AI.commands.registerAll([
  {
    id: 'object.arrange.front', title: 'Bring to Front', menu: 'Object/Arrange', order: 100,
    accel: ['Ctrl+Shift+]', 'Ctrl+Shift+}'], enabled: hasSel,
    run() { AI.model.bringToFront(selNoLayers()); AI.commit('Bring to Front'); }
  },
  {
    id: 'object.arrange.forward', title: 'Bring Forward', menu: 'Object/Arrange', order: 101,
    accel: 'Ctrl+]', enabled: hasSel,
    run() { AI.model.bringForward(selNoLayers()); AI.commit('Bring Forward'); }
  },
  {
    id: 'object.arrange.backward', title: 'Send Backward', menu: 'Object/Arrange', order: 102,
    accel: 'Ctrl+[', enabled: hasSel,
    run() { AI.model.sendBackward(selNoLayers()); AI.commit('Send Backward'); }
  },
  {
    id: 'object.arrange.back', title: 'Send to Back', menu: 'Object/Arrange', order: 103,
    accel: ['Ctrl+Shift+[', 'Ctrl+Shift+{'], enabled: hasSel,
    run() { AI.model.sendToBack(selNoLayers()); AI.commit('Send to Back'); }
  }
]);

/* =====================================================================
   OBJECT — lock / hide
   ===================================================================== */
AI.commands.registerAll([
  {
    id: 'object.lock', title: 'Lock Selection', menu: 'Object', order: 200, accel: 'Ctrl+2',
    enabled: hasSel,
    run() {
      const nodes = selNoLayers();
      if (!nodes.length) return;
      for (const n of nodes) n.locked = true;
      AI.model.touch();
      AI.selection.clear();
      AI.commit('Lock Selection');
    }
  },
  {
    id: 'object.unlockAll', title: 'Unlock All', menu: 'Object', order: 201, accel: 'Ctrl+Alt+2',
    enabled: () => docOrderFilter(n => n.kind !== 'layer' && n.locked).length > 0,
    run() {
      const locked = docOrderFilter(n => n.kind !== 'layer' && n.locked);
      if (!locked.length) return;
      for (const n of locked) n.locked = false;
      AI.model.touch();
      AI.commit('Unlock All');
      AI.ui.toast(locked.length + ' object' + (locked.length === 1 ? '' : 's') + ' unlocked');
    }
  },
  {
    id: 'object.hide', title: 'Hide Selection', menu: 'Object', order: 202, accel: 'Ctrl+3',
    enabled: hasSel,
    run() {
      const nodes = selNoLayers();
      if (!nodes.length) return;
      for (const n of nodes) n.visible = false;
      AI.model.touch();
      AI.selection.clear();
      AI.commit('Hide Selection');
    }
  },
  {
    id: 'object.showAll', title: 'Show All', menu: 'Object', order: 203, accel: 'Ctrl+Alt+3',
    enabled: () => docOrderFilter(n => n.kind !== 'layer' && !n.visible).length > 0,
    run() {
      const hidden = docOrderFilter(n => n.kind !== 'layer' && !n.visible);
      if (!hidden.length) return;
      for (const n of hidden) n.visible = true;
      AI.model.touch();
      AI.commit('Show All');
    }
  }
]);

/* =====================================================================
   OBJECT — Expand… / Rasterize…
   ===================================================================== */
function runExpand(pathIds, textCount, doFill, doStroke) {
  let changed = false;
  const resulting = [];
  for (const id of pathIds) {
    const node = AI.model.byId(id);
    if (!node || node.kind !== 'path') continue;
    if (doFill && node.shape) { node.shape = null; changed = true; }
    if (doStroke && AI.pathops && AI.pathops.outlineStroke && strokeVisible(node)) {
      /* keep the fill as its own object underneath the stroke outline */
      let fillCopy = null;
      if (fillVisible(node)) {
        const { parent, index } = parentAndIndex(node);
        fillCopy = reIdDeep(structuredClone(node));
        fillCopy.style.stroke = { type: 'none' };
        AI.model.add(fillCopy, parent, index);
      }
      const outline = AI.pathops.outlineStroke(node);
      if (outline) {
        changed = true;
        if (fillCopy) resulting.push(fillCopy);
        resulting.push(outline);
        continue;
      }
      if (fillCopy) AI.model.remove(fillCopy);
    }
    resulting.push(node);
  }
  if (textCount) AI.ui.toast('Text objects: use Type > Create Outlines');
  if (changed) {
    AI.selection.set(resulting);
    AI.commit('Expand');
  } else if (!textCount) {
    AI.ui.toast('Nothing to expand');
  }
}

/* orders 310/311: same separator bucket as core's Group/Ungroup (300/301) but listed after them */
AI.commands.register({
  id: 'object.expand', title: 'Expand…', menu: 'Object', order: 310,
  enabled: () => selectedByKindDeep('path').length > 0 || selectedByKindDeep('text').length > 0,
  run() {
    const paths = selectedByKindDeep('path');
    const texts = selectedByKindDeep('text');
    const canStroke = !!(AI.pathops && AI.pathops.outlineStroke) && paths.some(strokeVisible);
    const fillChk = el('input', { type: 'checkbox', class: 'ai-check' });
    fillChk.checked = true;
    const strokeChk = el('input', { type: 'checkbox', class: 'ai-check' });
    strokeChk.checked = canStroke;
    if (!canStroke) strokeChk.disabled = true;
    const checkRow = (label, input, dim) => el('label', { class: 'ai-row', style: dim ? { opacity: '0.5' } : null },
      input, el('span', { class: 'ai-label' }, label));
    const body = el('div', { class: 'dlg-fields' },
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Expand:')),
      checkRow('Fill', fillChk),
      checkRow('Stroke', strokeChk, !canStroke));
    const pathIds = paths.map(p => p.id);
    AI.ui.dialog({
      title: 'Expand', width: 280, body,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true,
          onClick: () => runExpand(pathIds, texts.length, fillChk.checked, strokeChk.checked && canStroke)
        }
      ]
    });
  }
});

/* render ONLY the current selection to an SVG string by temporarily hiding
   everything else (restored synchronously before returning) */
function svgOfSelection(bounds) {
  const keep = new Set();
  for (const n of topLevelSelection()) {
    AI.model.walk(m => { keep.add(m.id); }, n);
    let p = AI.model.getParent(n);
    while (p) { keep.add(p.id); p = AI.model.getParent(p); }
  }
  const hidden = [];
  AI.model.walk(m => { if (!keep.has(m.id) && m.visible) { hidden.push(m); m.visible = false; } });
  let svg = '';
  try { svg = AI.canvas.renderToSVGString({ bounds }); }
  finally { for (const m of hidden) m.visible = true; }
  return svg;
}

AI.commands.register({
  id: 'object.rasterize', title: 'Rasterize…', menu: 'Object', order: 311,
  enabled: hasSel,
  run() {
    const nodes = topLevelSelection();
    if (!nodes.length) return;
    const b = AI.selection.bounds({ stroke: true });
    if (!b) return;
    const bounds = { x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h) };
    const svg = svgOfSelection(bounds);
    const ids = nodes.map(n => n.id);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(4, Math.max(1, window.devicePixelRatio || 1));
        const cnv = document.createElement('canvas');
        cnv.width = Math.max(1, Math.round(bounds.w * scale));
        cnv.height = Math.max(1, Math.round(bounds.h * scale));
        cnv.getContext('2d').drawImage(img, 0, 0, cnv.width, cnv.height);
        const png = cnv.toDataURL('image/png');
        /* async gap — re-fetch nodes by id before touching the doc */
        const fresh = ids.map(id => AI.model.byId(id)).filter(Boolean);
        if (!fresh.length) { AI.ui.toast('Rasterize cancelled — objects changed'); return; }
        const top = fresh[fresh.length - 1];
        const { parent } = parentAndIndex(top);
        AI.model.remove(fresh.filter(n => n.id !== top.id));
        const pos = parent ? parent.children.findIndex(c => c.id === top.id) : -1;
        AI.model.remove(top);
        const image = AI.model.create('image', {
          name: 'Raster', x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h, href: png
        });
        AI.model.add(image, parent || AI.model.activeLayer(), pos < 0 ? undefined : pos);
        AI.selection.set(image);
        AI.commit('Rasterize');
      } catch (err) {
        console.error('[menus] rasterize failed', err);
        AI.ui.toast('Rasterize failed');
      }
    };
    img.onerror = () => AI.ui.toast('Rasterize failed');
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
});

/* =====================================================================
   OBJECT — Clipping Mask
   ===================================================================== */
AI.commands.registerAll([
  {
    id: 'object.clipMake', title: 'Make', menu: 'Object/Clipping Mask', order: 100, accel: 'Ctrl+7',
    enabled: () => selNoLayers().length >= 2,
    run() {
      const nodes = selNoLayers();
      if (nodes.length < 2) return;
      const ids = new Set(nodes.map(n => n.id));
      const ordered = docOrderFilter(n => ids.has(n.id));
      const topPath = ordered.slice().reverse().find(n => n.kind === 'path');
      if (!topPath) { AI.ui.toast('A clipping mask needs a path as the top object'); return; }
      const g = AI.model.group(nodes);
      if (!g) return;
      const i = g.children.findIndex(c => c.id === topPath.id);
      if (i > 0) {
        const cp = g.children.splice(i, 1)[0];
        g.children.unshift(cp); /* children[0] is the clip source */
      }
      g.clip = true;
      g.name = 'Clip Group';
      AI.model.touch();
      AI.selection.set(g);
      AI.commit('Make Clipping Mask');
    }
  },
  {
    id: 'object.clipRelease', title: 'Release', menu: 'Object/Clipping Mask', order: 101, accel: 'Ctrl+Alt+7',
    enabled: () => sel().some(n => n.kind === 'group' && n.clip),
    run() {
      const groups = sel().filter(n => n.kind === 'group' && n.clip);
      if (!groups.length) return;
      for (const g of groups) g.clip = false;
      const released = AI.model.ungroup(groups);
      AI.selection.set(released);
      AI.commit('Release Clipping Mask');
    }
  }
]);

/* =====================================================================
   OBJECT — Compound Path
   ===================================================================== */
AI.commands.registerAll([
  {
    id: 'object.compoundMake', title: 'Make', menu: 'Object/Compound Path', order: 100, accel: 'Ctrl+8',
    enabled: () => {
      const ids = AI.selection.ids();
      return docOrderFilter(n => n.kind === 'path' && ids.has(n.id)).length >= 2;
    },
    run() {
      const ids = AI.selection.ids();
      const paths = docOrderFilter(n => n.kind === 'path' && ids.has(n.id));
      if (paths.length < 2) return;
      const bottom = paths[0];
      for (let i = 1; i < paths.length; i++) {
        for (const sp of paths[i].subpaths) bottom.subpaths.push(sp);
      }
      bottom.style.fillRule = 'evenodd';
      AI.model.remove(paths.slice(1));
      AI.selection.set(bottom);
      AI.commit('Make Compound Path');
    }
  },
  {
    id: 'object.compoundRelease', title: 'Release', menu: 'Object/Compound Path', order: 101, accel: 'Ctrl+Alt+8',
    enabled: () => sel().some(n => n.kind === 'path' && (n.subpaths || []).length > 1),
    run() {
      const ids = AI.selection.ids();
      const targets = docOrderFilter(n => n.kind === 'path' && ids.has(n.id) && (n.subpaths || []).length > 1);
      if (!targets.length) return;
      const made = [];
      for (const t of targets) {
        const { parent, index } = parentAndIndex(t);
        t.subpaths.forEach((sp, i) => {
          const nn = AI.model.create('path', {
            name: t.name, subpaths: [structuredClone(sp)],
            style: structuredClone(t.style), visible: t.visible, locked: t.locked
          });
          AI.model.add(nn, parent, index + 1 + i);
          made.push(nn);
        });
        AI.model.remove(t);
      }
      AI.selection.set(made);
      AI.commit('Release Compound Path');
    }
  }
]);

/* =====================================================================
   OBJECT — Path submenu (feature-detects AI.pathops)
   ===================================================================== */
const hasPathops = (fn) => !!(AI.pathops && (!fn || AI.pathops[fn]));

AI.commands.registerAll([
  {
    id: 'object.path.join', title: 'Join', menu: 'Object/Path', order: 100, accel: 'Ctrl+J',
    enabled: () => {
      if (!hasPathops('join')) return false;
      const paths = selectedByKindDeep('path');
      if (!paths.length || paths.length > 2) return false;
      return paths.some(p => (p.subpaths || []).some(sp => sp && !sp.closed && sp.points && sp.points.length >= 2));
    },
    run() {
      if (!hasPathops('join')) return;
      const paths = selectedByKindDeep('path');
      if (!paths.length || paths.length > 2) return;
      const res = paths.length === 1 ? AI.pathops.join(paths[0]) : AI.pathops.join(paths[0], paths[1]);
      if (res) {
        AI.selection.set(res);
        AI.commit('Join');
      }
    }
  },
  {
    id: 'object.path.average', title: 'Average…', menu: 'Object/Path', order: 101, accel: 'Ctrl+Alt+J',
    enabled: () => hasPathops('average') && AI.selection.anchorCount() >= 2,
    run() {
      if (!hasPathops('average')) return;
      AI.ui.prompt('Average', [{
        key: 'axis', label: 'Axis', type: 'select', value: 'both',
        options: [
          { value: 'both', label: 'Both' },
          { value: 'y', label: 'Horizontal' },
          { value: 'x', label: 'Vertical' }
        ]
      }]).then(v => {
        if (!v) return;
        if (AI.pathops.average(AI.selection.anchorList(), v.axis)) AI.commit('Average');
      });
    }
  },
  {
    id: 'object.path.outlineStroke', title: 'Outline Stroke', menu: 'Object/Path', order: 200,
    enabled: () => hasPathops('outlineStroke') && selectedByKindDeep('path').some(strokeVisible),
    run() {
      if (!hasPathops('outlineStroke')) return;
      const ids = selectedByKindDeep('path').filter(strokeVisible).map(n => n.id);
      const made = [];
      for (const id of ids) {
        const node = AI.model.byId(id);
        if (!node) continue;
        const nn = AI.pathops.outlineStroke(node);
        if (nn) made.push(nn);
      }
      if (made.length) {
        AI.selection.set(made);
        AI.commit('Outline Stroke');
      }
    }
  },
  {
    id: 'object.path.offset', title: 'Offset Path…', menu: 'Object/Path', order: 201,
    enabled: () => hasPathops('offset') && selectedByKindDeep('path').length > 0,
    run() {
      if (!hasPathops('offset')) return;
      AI.ui.prompt('Offset Path', [
        { key: 'offset', label: 'Offset', type: 'number', value: 10, step: 1, unit: 'px' }
      ]).then(v => {
        if (!v) return;
        const made = [];
        for (const p of selectedByKindDeep('path')) {
          const sps = AI.pathops.offset(p.subpaths, v.offset);
          if (!sps || !sps.length) continue;
          const { parent, index } = parentAndIndex(p);
          const nn = AI.model.create('path', {
            name: p.name, subpaths: sps, style: structuredClone(p.style)
          });
          AI.model.add(nn, parent, index + 1);
          made.push(nn);
        }
        if (made.length) {
          AI.selection.set(made);
          AI.commit('Offset Path');
        } else {
          AI.ui.toast('Nothing to offset');
        }
      });
    }
  },
  {
    id: 'object.path.simplify', title: 'Simplify…', menu: 'Object/Path', order: 300,
    enabled: () => hasPathops('simplify') && selectedByKindDeep('path').length > 0,
    run() {
      if (!hasPathops('simplify')) return;
      AI.ui.prompt('Simplify', [
        { key: 'tol', label: 'Tolerance', type: 'number', value: 2, min: 0.1, step: 0.5, unit: 'px' }
      ]).then(v => {
        if (!v) return;
        const tol = Math.max(0.05, v.tol);
        let n = 0;
        for (const p of selectedByKindDeep('path')) {
          const out = AI.pathops.simplify(p.subpaths, tol);
          if (out && out.length) { p.subpaths = out; n++; }
        }
        if (n) {
          AI.model.touch();
          AI.commit('Simplify');
        }
      });
    }
  },
  {
    id: 'object.path.addAnchors', title: 'Add Anchor Points', menu: 'Object/Path', order: 301,
    enabled: () => hasPathops('addAnchorsEvenly') && selectedByKindDeep('path').length > 0,
    run() {
      if (!hasPathops('addAnchorsEvenly')) return;
      let n = 0;
      for (const p of selectedByKindDeep('path')) {
        if (AI.pathops.addAnchorsEvenly(p)) n++;
      }
      if (n) AI.commit('Add Anchor Points');
    }
  },
  {
    id: 'object.path.removeAnchors', title: 'Remove Anchor Points', menu: 'Object/Path', order: 302,
    enabled: () => AI.selection.anchorCount() > 0,
    run() {
      const byNode = {};
      for (const a of AI.selection.anchorList()) {
        (byNode[a.nodeId] = byNode[a.nodeId] || []).push(a);
      }
      let changed = false;
      for (const id in byNode) {
        const node = AI.model.byId(id);
        if (!node || node.kind !== 'path' || !node.subpaths) continue;
        const bySp = {};
        for (const a of byNode[id]) (bySp[a.sp] = bySp[a.sp] || new Set()).add(a.pt);
        for (const spIdx in bySp) {
          const sp = node.subpaths[+spIdx];
          if (!sp || !sp.points) continue;
          const idxs = [...bySp[spIdx]].sort((a, b) => b - a); /* descending */
          for (const pt of idxs) {
            if (pt >= 0 && pt < sp.points.length) { sp.points.splice(pt, 1); changed = true; }
          }
        }
        node.subpaths = node.subpaths.filter(sp => sp && sp.points && sp.points.length >= 2);
        if (!node.subpaths.length) {
          AI.selection.remove(node);
          AI.model.remove(node);
        }
      }
      AI.selection.clearAnchors();
      if (changed) {
        AI.model.touch();
        AI.commit('Remove Anchor Points');
      }
    }
  },
  {
    id: 'object.path.divideBelow', title: 'Divide Objects Below', menu: 'Object/Path', order: 400,
    enabled: () => hasPathops('booleanSubpaths') && selectedByKindDeep('path').length > 0,
    run() {
      if (!hasPathops('booleanSubpaths')) return;
      const selPaths = selectedByKindDeep('path');
      if (!selPaths.length) return;
      const knife = selPaths[selPaths.length - 1]; /* topmost selected path */
      const kb = AI.model.bounds(knife);
      if (!kb) return;
      const all = AI.model.drawables();
      const ki = all.findIndex(n => n.id === knife.id);
      const made = [];
      let cut = 0;
      for (let i = 0; i < ki; i++) {
        const t = all[i];
        if (t.kind !== 'path' || !(t.subpaths || []).length) continue;
        const tb = AI.model.bounds(t);
        if (!tb || !AI.geom.boundsIntersect(tb, kb)) continue;
        const inter = AI.pathops.booleanSubpaths(t.subpaths, knife.subpaths, 'intersection');
        if (!inter || !inter.length) continue;
        const diff = AI.pathops.booleanSubpaths(t.subpaths, knife.subpaths, 'difference');
        if (!diff || !diff.length) continue; /* fully covered — nothing to cut */
        const { parent, index } = parentAndIndex(t);
        const mk = (sps) => AI.model.create('path', {
          name: t.name, subpaths: sps,
          style: Object.assign(structuredClone(t.style), { fillRule: 'evenodd' }),
          visible: t.visible, locked: t.locked
        });
        const nDiff = mk(diff), nInter = mk(inter);
        AI.model.add(nDiff, parent, index);
        AI.model.add(nInter, parent, index + 1);
        AI.model.remove(t);
        made.push(nDiff, nInter);
        cut++;
      }
      AI.model.remove(knife); /* the knife is consumed */
      AI.selection.set(made);
      AI.commit('Divide Objects Below');
      if (!cut) AI.ui.toast('No objects below intersect the selected path');
    }
  },
  {
    id: 'object.path.cleanup', title: 'Clean Up…', menu: 'Object/Path', order: 500,
    enabled: () => hasPathops('cleanUp'),
    run() {
      if (!hasPathops('cleanUp')) return;
      const n = AI.pathops.cleanUp();
      if (n > 0) AI.commit('Clean Up');
      AI.ui.toast(n + ' object' + (n === 1 ? '' : 's') + ' removed');
    }
  }
]);

/* =====================================================================
   TYPE — size and case
   ===================================================================== */
function bumpFontSize(delta) {
  const texts = selectedByKindDeep('text');
  if (!texts.length) return;
  for (const t of texts) {
    AI.model.setTextStyle(t, { fontSize: Math.max(1, (t.textStyle.fontSize || 12) + delta) });
  }
  AI.commit(delta > 0 ? 'Increase Size' : 'Decrease Size');
}
function changeCase(mode) {
  const texts = selectedByKindDeep('text');
  let n = 0;
  for (const t of texts) {
    const src = String(t.text || '');
    let out;
    if (mode === 'upper') out = src.toUpperCase();
    else if (mode === 'lower') out = src.toLowerCase();
    else out = src.toLowerCase().replace(/\S+/g, w => w.charAt(0).toUpperCase() + w.slice(1));
    if (out !== src) { t.text = out; n++; }
  }
  if (n) {
    AI.model.touch();
    AI.commit('Change Case');
  }
}
const hasTextSel = () => selectedByKindDeep('text').length > 0;

AI.commands.registerAll([
  {
    id: 'type.sizeUp', title: 'Increase Size', menu: 'Type', order: 100,
    accel: ['Ctrl+Shift+.', 'Ctrl+Shift+>'], enabled: hasTextSel,
    run: () => bumpFontSize(1)
  },
  {
    id: 'type.sizeDown', title: 'Decrease Size', menu: 'Type', order: 101,
    accel: ['Ctrl+Shift+,', 'Ctrl+Shift+<'], enabled: hasTextSel,
    run: () => bumpFontSize(-1)
  },
  {
    id: 'type.caseUpper', title: 'UPPERCASE', menu: 'Type/Change Case', order: 200,
    enabled: hasTextSel, run: () => changeCase('upper')
  },
  {
    id: 'type.caseLower', title: 'lowercase', menu: 'Type/Change Case', order: 201,
    enabled: hasTextSel, run: () => changeCase('lower')
  },
  {
    id: 'type.caseTitle', title: 'Title Case', menu: 'Type/Change Case', order: 202,
    enabled: hasTextSel, run: () => changeCase('title')
  }
]);

/* =====================================================================
   SELECT — reselect, inverse, stacking walk, select-same
   ===================================================================== */
/* previous non-empty selection, tracked for Reselect */
let prevSelIds = [];
let curSelIds = [];
AI.on('selection:changed', () => {
  const now = [...AI.selection.ids()];
  if (curSelIds.length) {
    const same = now.length === curSelIds.length && curSelIds.every(id => AI.selection.has(id));
    if (!same) prevSelIds = curSelIds;
  }
  curSelIds = now;
});

function paintKey(p) {
  if (!p || p.type === 'none') return 'none';
  if (p.type === 'color') {
    return 'c:' + String(p.color || '').toLowerCase() + ':' + (p.alpha === undefined ? 1 : p.alpha);
  }
  /* gradients: compare stop colors */
  const stops = (p.stops || []).map(s => [String(s.color || '').toLowerCase(), s.alpha === undefined ? 1 : s.alpha]);
  return p.type + ':' + JSON.stringify(stops);
}
function selectSame(mode) {
  const ref = AI.model.styleOf(sel());
  if (!ref) return;
  let match = null;
  if (mode === 'fill') {
    const k = paintKey(ref.fill);
    match = n => n.kind !== 'image' && n.style && paintKey(n.style.fill) === k;
  } else if (mode === 'stroke') {
    const k = paintKey(ref.stroke);
    match = n => n.kind !== 'image' && n.style && paintKey(n.style.stroke) === k;
  } else if (mode === 'weight') {
    const refNone = !ref.stroke || ref.stroke.type === 'none';
    const w = ref.strokeWidth || 0;
    match = n => {
      if (n.kind === 'image' || !n.style) return false;
      const none = !n.style.stroke || n.style.stroke.type === 'none';
      return refNone ? none : (!none && (n.style.strokeWidth || 0) === w);
    };
  } else { /* opacity */
    const o = ref.opacity === undefined ? 1 : ref.opacity;
    match = n => n.style && (n.style.opacity === undefined ? 1 : n.style.opacity) === o;
  }
  const found = AI.model.drawables().filter(match);
  if (found.length) AI.selection.set(found);
}
const hasStyledSel = () => !!AI.model.styleOf(sel());

AI.commands.registerAll([
  {
    id: 'select.reselect', title: 'Reselect', menu: 'Select', order: 101, accel: 'Ctrl+6',
    enabled: () => prevSelIds.length > 0,
    run() {
      const nodes = prevSelIds.map(id => AI.model.byId(id)).filter(Boolean);
      if (nodes.length) AI.selection.set(nodes);
    }
  },
  {
    id: 'select.inverse', title: 'Inverse', menu: 'Select', order: 103,
    run() {
      const cur = AI.selection.ids();
      const next = [];
      for (const layer of AI.doc.layers) {
        if (!layer.visible || layer.locked) continue;
        for (const c of layer.children) {
          if (c.visible && !c.locked && !cur.has(c.id)) next.push(c);
        }
      }
      AI.selection.set(next);
    }
  },
  {
    id: 'select.nextAbove', title: 'Next Object Above', menu: 'Select', order: 200,
    accel: ['Ctrl+Alt+]', 'Ctrl+Alt+}'], enabled: hasSel,
    run() {
      const first = selNoLayers()[0];
      if (!first) return;
      const { list, index } = parentAndIndex(first);
      if (index >= 0 && index + 1 < list.length) AI.selection.set(list[index + 1]);
    }
  },
  {
    id: 'select.nextBelow', title: 'Next Object Below', menu: 'Select', order: 201,
    accel: ['Ctrl+Alt+[', 'Ctrl+Alt+{'], enabled: hasSel,
    run() {
      const first = selNoLayers()[0];
      if (!first) return;
      const { list, index } = parentAndIndex(first);
      if (index > 0) AI.selection.set(list[index - 1]);
    }
  },
  {
    id: 'select.sameFill', title: 'Fill Color', menu: 'Select/Same', order: 300,
    enabled: hasStyledSel, run: () => selectSame('fill')
  },
  {
    id: 'select.sameStroke', title: 'Stroke Color', menu: 'Select/Same', order: 301,
    enabled: hasStyledSel, run: () => selectSame('stroke')
  },
  {
    id: 'select.sameStrokeWeight', title: 'Stroke Weight', menu: 'Select/Same', order: 302,
    enabled: hasStyledSel, run: () => selectSame('weight')
  },
  {
    id: 'select.sameOpacity', title: 'Opacity', menu: 'Select/Same', order: 303,
    enabled: hasStyledSel, run: () => selectSame('opacity')
  }
]);

/* =====================================================================
   WINDOW — reset workspace
   ===================================================================== */
AI.commands.register({
  id: 'window.resetWorkspace', title: 'Reset Workspace', menu: 'Window', order: 100,
  run() {
    const SHOW = ['properties', 'layers', 'color', 'swatches', 'stroke'];
    const prefix = 'window.panel.';
    for (const c of AI.commands.all()) {
      if (!c.id || c.id.indexOf(prefix) !== 0) continue;
      const pid = c.id.slice(prefix.length);
      AI.panels.toggle(pid, SHOW.indexOf(pid) >= 0);
    }
  }
});

/* =====================================================================
   HELP — about, keyboard shortcuts
   ===================================================================== */
AI.commands.registerAll([
  {
    id: 'help.about', title: 'About Adoby Illistrator…', menu: 'Help', order: 100,
    run() {
      const body = el('div', { style: { textAlign: 'center', padding: '14px 8px', lineHeight: '1.7' } },
        el('div', { style: { fontSize: '22px', fontWeight: 'bold', letterSpacing: '1px' } }, 'Adoby Illistrator'),
        el('div', { style: { opacity: '0.8', marginTop: '2px' } }, 'Version ' + AI.version),
        el('div', { style: { marginTop: '10px', opacity: '0.7', fontSize: '12px' } },
          'An original SVG vector editor — not affiliated with Adobe'));
      AI.ui.dialog({
        title: 'About Adoby Illistrator', width: 360, body,
        buttons: [{ label: 'OK', primary: true }]
      });
    }
  },
  {
    id: 'help.shortcuts', title: 'Keyboard Shortcuts…', menu: 'Help', order: 200,
    run() {
      const item = (name, accel) => el('div', {
        class: 'row-item',
        style: { display: 'flex', justifyContent: 'space-between', gap: '14px', padding: '2px 6px', breakInside: 'avoid' }
      }, el('span', {}, name), el('span', { style: { opacity: '0.65', whiteSpace: 'nowrap' } }, accel || ''));
      const heading = (t) => el('div', { style: { fontWeight: 'bold', margin: '8px 0 4px', breakInside: 'avoid' } }, t);

      const cols = el('div', { style: { columnCount: '2', columnGap: '18px' } });
      cols.append(heading('Tools'));
      const toolList = el('div', { class: 'row-list' });
      for (const t of AI.tools.all()) toolList.append(item(t.name || t.id, t.shortcut || ''));
      cols.append(toolList);
      cols.append(heading('Commands'));
      const cmdList = el('div', { class: 'row-list' });
      for (const c of AI.commands.all()) {
        const accel = Array.isArray(c.accel) ? c.accel[0] : c.accel;
        if (!c.menu && !accel) continue; /* skip shortcut-less internals */
        cmdList.append(item(AI.commands.title(c.id), accel || ''));
      }
      cols.append(cmdList);

      const wrap = el('div', { style: { maxHeight: '62vh', overflow: 'auto', paddingRight: '4px' } }, cols);
      AI.ui.dialog({
        title: 'Keyboard Shortcuts', width: 560, body: wrap,
        buttons: [{ label: 'Close', primary: true }]
      });
    }
  }
]);

})();
