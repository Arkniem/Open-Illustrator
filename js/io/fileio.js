/* Adoby Illistrator — file IO module: the File menu (new/open/save/place/export/doc setup),
   .aidoc JSON serialization, an SVG importer, and localStorage autosave with session recovery.
   Registers AI.io. In the Electron shell the desktop bridge re-registers file.open/save/saveAs
   at app:ready with native implementations — the ones here remain the browser fallback. */
(function () {
'use strict';

const IO = AI.io = {};
const el = (...a) => AI.util.el(...a);

/* ============================== small helpers ============================== */
function safeName(s) {
  return String(s || 'untitled').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'untitled';
}
function serializeDoc() {
  return JSON.stringify({ app: 'adoby-illistrator', version: 1, doc: AI.doc });
}
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
/* one-shot hidden file input */
function pickFile(accept, cb) {
  const input = el('input', { type: 'file', accept, style: { display: 'none' } });
  document.body.append(input);
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    input.remove();
    if (f) cb(f);
  });
  input.click();
}

/* module-scoped handle from showSaveFilePicker so file.save can silently re-save */
let fileHandle = null;
let untitledSeq = 2;

/* ============================== New Document ============================== */
const PRESETS = [
  { label: 'Custom', w: 0, h: 0 },
  { label: 'HD 1920×1080', w: 1920, h: 1080 },
  { label: '4K 3840×2160', w: 3840, h: 2160 },
  { label: 'A4 794×1123', w: 794, h: 1123 },
  { label: 'US Letter 816×1056', w: 816, h: 1056 },
  { label: 'Square 1080', w: 1080, h: 1080 },
  { label: 'Mobile 390×844', w: 390, h: 844 },
  { label: 'Web 1440×1024', w: 1440, h: 1024 }
];

function createNewDoc(title, w, h, count) {
  const cols = Math.ceil(Math.sqrt(count));
  const artboards = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    artboards.push({
      id: AI.model.uid(), name: 'Artboard ' + (i + 1),
      x: col * (w + 40), y: row * (h + 40), w, h
    });
  }
  /* preserve the CURRENT doc's swatches */
  const swatches = AI.doc && AI.doc.swatches ? AI.util.clone(AI.doc.swatches) : [];
  untitledSeq++;
  AI.selection.clear();
  AI.model.newDocument({ title, w, h, swatches, artboards });
  fileHandle = null;
  AI.history.reset('New Document');
  AI.canvas.fitArtboard();
}

IO.newDoc = function () {
  const nameIn = el('input', { type: 'text', class: 'ai-input', value: 'Untitled-' + untitledSeq });
  const presetSel = el('select', { class: 'ai-input' });
  PRESETS.forEach((p, i) => presetSel.append(el('option', { value: String(i) }, p.label)));
  presetSel.value = '1';
  const wIn = el('input', { type: 'number', class: 'ai-input num', value: '1920', min: '1', step: '1' });
  const hIn = el('input', { type: 'number', class: 'ai-input num', value: '1080', min: '1', step: '1' });
  const abIn = el('input', { type: 'number', class: 'ai-input num', value: '1', min: '1', max: '10', step: '1' });
  presetSel.addEventListener('change', () => {
    const p = PRESETS[+presetSel.value];
    if (p && p.w > 0) { wIn.value = String(p.w); hIn.value = String(p.h); }
  });
  const toCustom = () => { presetSel.value = '0'; };
  wIn.addEventListener('input', toCustom);
  hIn.addEventListener('input', toCustom);
  const row = (label, ...kids) => el('div', { class: 'ai-row' }, el('label', { class: 'ai-label' }, label), ...kids);
  const body = el('div', { class: 'dlg-fields' },
    row('Name', nameIn),
    row('Preset', presetSel),
    row('Width', wIn, el('span', { class: 'ai-unit' }, 'px')),
    row('Height', hIn, el('span', { class: 'ai-unit' }, 'px')),
    row('Artboards', abIn)
  );
  AI.ui.dialog({
    title: 'New Document', body, width: 340,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Create', primary: true,
        onClick: () => {
          const w = Math.max(1, Math.round(AI.util.parseNum(wIn.value, 1920)));
          const h = Math.max(1, Math.round(AI.util.parseNum(hIn.value, 1080)));
          const count = AI.util.clamp(Math.round(AI.util.parseNum(abIn.value, 1)), 1, 10);
          const title = String(nameIn.value || '').trim() || ('Untitled-' + untitledSeq);
          createNewDoc(title, w, h, count);
        }
      }
    ]
  });
  nameIn.focus();
  nameIn.select();
};

/* ============================== Open ============================== */
function adoptJSONDoc(text, name) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (err) { AI.ui.toast('Could not open ' + name + ': not valid JSON'); return; }
  const doc = parsed && parsed.doc ? parsed.doc : parsed;
  if (!doc || !Array.isArray(doc.layers) || !Array.isArray(doc.artboards)) {
    AI.ui.toast('Not a valid Adoby Illistrator document');
    return;
  }
  AI.doc = doc;
  AI.doc.title = String(name || AI.doc.title || 'Untitled').replace(/\.(aidoc|json)$/i, '');
  fileHandle = null;
  AI.selection.clear();
  AI.emit('doc:changed');
  AI.history.reset('Open ' + name);
  AI.canvas.fitArtboard();
  AI.ui.toast('Opened ' + name);
}

IO.open = function () {
  pickFile('.aidoc,.json,.svg,image/svg+xml', (file) => {
    const name = file.name || 'document';
    const isSVG = /\.svg$/i.test(name) || file.type === 'image/svg+xml';
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (isSVG) IO.importSVGText(text, name);
      else adoptJSONDoc(text, name);
    };
    reader.onerror = () => AI.ui.toast('Could not read ' + name);
    reader.readAsText(file);
  });
};

/* ============================== Save / Save As ============================== */
async function saveDoc(as) {
  if (!AI.doc) return;
  const json = serializeDoc();
  if (window.showSaveFilePicker) {
    try {
      if (as || !fileHandle) {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: safeName(AI.doc.title) + '.aidoc',
          types: [{
            description: 'Adoby Illistrator document',
            accept: { 'application/json': ['.aidoc'] }
          }]
        });
        if (fileHandle && fileHandle.name) {
          AI.doc.title = fileHandle.name.replace(/\.(aidoc|json)$/i, '');
          AI.model.touch();
        }
      }
      const w = await fileHandle.createWritable();
      await w.write(json);
      await w.close();
      AI.ui.toast('Saved');
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return; /* user cancelled */
      console.error('[AI] save via file picker failed, falling back to download', err);
      fileHandle = null;
    }
  }
  download(new Blob([json], { type: 'application/json' }), safeName(AI.doc.title) + '.aidoc');
  AI.ui.toast('Saved');
}
IO.save = () => saveDoc(false);
IO.saveAs = () => saveDoc(true);

/* ============================== Place (raster image) ============================== */
IO.place = function () {
  pickFile('image/*', (file) => {
    const reader = new FileReader();
    reader.onload = () => {
      const href = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const ab = AI.model.activeArtboard();
        const w = img.naturalWidth || 100, h = img.naturalHeight || 100;
        const node = AI.model.create('image', {
          name: file.name || '<Image>', href, w, h,
          x: ab ? ab.x + (ab.w - w) / 2 : 0,
          y: ab ? ab.y + (ab.h - h) / 2 : 0
        });
        AI.model.add(node);
        AI.selection.set(node);
        AI.commit('Place');
        AI.ui.toast('Placed ' + (file.name || 'image'));
      };
      img.onerror = () => AI.ui.toast('Could not load image data');
      img.src = href;
    };
    reader.onerror = () => AI.ui.toast('Could not read file');
    reader.readAsDataURL(file);
  });
};

/* ============================== Export ============================== */
function rasterize(job, fmt, scale, quality, transparent) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.max(1, Math.round(job.w * scale));
        const h = Math.max(1, Math.round(job.h * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        if (fmt === 'jpeg' || !transparent) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        cv.toBlob((blob) => {
          if (blob) download(blob, job.name + (fmt === 'jpeg' ? '.jpg' : '.png'));
          else AI.ui.toast('Export failed for ' + job.name);
          resolve();
        }, fmt === 'jpeg' ? 'image/jpeg' : 'image/png', fmt === 'jpeg' ? AI.util.clamp(quality, 0, 100) / 100 : undefined);
      } catch (err) {
        console.error('[AI] rasterize failed', err);
        AI.ui.toast('Export failed: ' + err.message);
        resolve();
      }
    };
    img.onerror = () => { AI.ui.toast('Export failed to rasterize SVG'); resolve(); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(job.svg);
  });
}

async function doExport(fmt, scope, scale, quality, transparent) {
  const base = safeName(AI.doc.title);
  const jobs = [];
  if (scope === 'all') {
    AI.doc.artboards.forEach((ab, i) => {
      jobs.push({
        svg: AI.canvas.renderToSVGString({ artboardId: ab.id }),
        w: ab.w, h: ab.h, name: base + '-' + (i + 1)
      });
    });
  } else if (scope === 'selection') {
    const b = AI.selection.bounds({ stroke: true });
    if (!b || !b.w || !b.h) { AI.ui.toast('Nothing selected to export'); return; }
    jobs.push({ svg: AI.canvas.renderToSVGString({ bounds: b }), w: b.w, h: b.h, name: base });
  } else {
    const ab = AI.model.activeArtboard();
    if (!ab) { AI.ui.toast('No artboard to export'); return; }
    jobs.push({ svg: AI.canvas.renderToSVGString({ artboardId: ab.id }), w: ab.w, h: ab.h, name: base });
  }
  for (const job of jobs) {
    if (fmt === 'svg') download(new Blob([job.svg], { type: 'image/svg+xml' }), job.name + '.svg');
    else await rasterize(job, fmt, scale, quality, transparent);
  }
  AI.ui.toast('Exported ' + jobs.length + ' file' + (jobs.length === 1 ? '' : 's'));
}

IO.exportDialog = function () {
  const fmtSel = el('select', { class: 'ai-input' },
    el('option', { value: 'svg' }, 'SVG'),
    el('option', { value: 'png' }, 'PNG'),
    el('option', { value: 'jpeg' }, 'JPEG'));
  fmtSel.value = 'png';
  const scopeSel = el('select', { class: 'ai-input' });
  scopeSel.append(el('option', { value: 'artboard' }, 'Active artboard'));
  scopeSel.append(el('option', { value: 'all' }, 'All artboards'));
  const selOpt = el('option', { value: 'selection' }, 'Selection bounds');
  if (AI.selection.isEmpty()) selOpt.disabled = true;
  scopeSel.append(selOpt);
  const scaleSel = el('select', { class: 'ai-input' },
    el('option', { value: '0.5' }, '0.5×'),
    el('option', { value: '1' }, '1×'),
    el('option', { value: '2' }, '2×'),
    el('option', { value: '3' }, '3×'));
  scaleSel.value = '1';
  const qualIn = el('input', { type: 'number', class: 'ai-input num', value: '90', min: '0', max: '100', step: '1' });
  const transpIn = el('input', { type: 'checkbox', class: 'ai-check' });
  transpIn.checked = true;
  const row = (label, ...kids) => el('div', { class: 'ai-row' }, el('label', { class: 'ai-label' }, label), ...kids);
  const scaleRow = row('Scale', scaleSel);
  const qualRow = row('Quality', qualIn);
  const transpRow = row('Transparent', transpIn);
  const body = el('div', { class: 'dlg-fields' },
    row('Format', fmtSel), row('Scope', scopeSel), scaleRow, qualRow, transpRow);
  const update = () => {
    const f = fmtSel.value;
    scaleRow.style.display = f === 'svg' ? 'none' : '';
    qualRow.style.display = f === 'jpeg' ? '' : 'none';
    transpRow.style.display = f === 'png' ? '' : 'none';
  };
  fmtSel.addEventListener('change', update);
  update();
  AI.ui.dialog({
    title: 'Export', body, width: 320,
    buttons: [
      { label: 'Cancel' },
      {
        label: 'Export', primary: true,
        onClick: () => {
          doExport(
            fmtSel.value, scopeSel.value,
            parseFloat(scaleSel.value) || 1,
            AI.util.clamp(AI.util.parseNum(qualIn.value, 90), 0, 100),
            !!transpIn.checked
          );
        }
      }
    ]
  });
};

/* ============================== Document Setup ============================== */
IO.docSetup = function () {
  const ab = AI.model.activeArtboard();
  AI.ui.prompt('Document Setup', [
    { key: 'title', label: 'Title', type: 'text', value: AI.doc.title },
    { key: 'w', label: 'Artboard W', type: 'number', value: ab ? ab.w : 1920, min: 1, unit: 'px' },
    { key: 'h', label: 'Artboard H', type: 'number', value: ab ? ab.h : 1080, min: 1, unit: 'px' }
  ], { width: 320 }).then((vals) => {
    if (!vals) return;
    const title = String(vals.title || '').trim();
    if (title) AI.doc.title = title;
    const a = AI.model.activeArtboard();
    if (a) {
      a.w = Math.max(1, Math.round(AI.util.parseNum(vals.w, a.w)));
      a.h = Math.max(1, Math.round(AI.util.parseNum(vals.h, a.h)));
    }
    AI.model.touch();
    AI.commit('Document Setup');
  });
};

/* ============================== File menu commands ============================== */
AI.commands.registerAll([
  { id: 'file.new', title: 'New…', menu: 'File', order: 100, accel: 'Ctrl+N', run: () => IO.newDoc() },
  { id: 'file.open', title: 'Open…', menu: 'File', order: 101, accel: 'Ctrl+O', run: () => IO.open() },
  { id: 'file.save', title: 'Save', menu: 'File', order: 200, accel: 'Ctrl+S', run: () => IO.save() },
  { id: 'file.saveAs', title: 'Save As…', menu: 'File', order: 201, accel: 'Ctrl+Shift+S', run: () => IO.saveAs() },
  { id: 'file.revert', title: 'Revert', menu: 'File', order: 210, enabled: () => false, run: () => {} },
  { id: 'file.place', title: 'Place…', menu: 'File', order: 300, run: () => IO.place() },
  { id: 'file.export', title: 'Export…', menu: 'File', order: 400, accel: 'Ctrl+E', run: () => IO.exportDialog() },
  { id: 'file.docSetup', title: 'Document Setup…', menu: 'File', order: 500, run: () => IO.docSetup() }
]);

/* ============================== SVG importer ============================== */
const NAMED_COLORS = {
  /* CSS basic 16 */
  black: '#000000', silver: '#c0c0c0', gray: '#808080', white: '#ffffff',
  maroon: '#800000', red: '#ff0000', purple: '#800080', fuchsia: '#ff00ff',
  green: '#008000', lime: '#00ff00', olive: '#808000', yellow: '#ffff00',
  navy: '#000080', blue: '#0000ff', teal: '#008080', aqua: '#00ffff',
  /* common extras */
  grey: '#808080', orange: '#ffa500', pink: '#ffc0cb', brown: '#a52a2a',
  magenta: '#ff00ff', cyan: '#00ffff', gold: '#ffd700', indigo: '#4b0082',
  violet: '#ee82ee', darkgray: '#a9a9a9', darkgrey: '#a9a9a9',
  lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkred: '#8b0000',
  darkgreen: '#006400', darkblue: '#00008b', lightblue: '#add8e6'
};

/* parse a CSS color -> {color:'#rrggbb', alpha} | {none:true} | null (unrecognized) */
function parseColor(s) {
  if (s === undefined || s === null) return null;
  const v = String(s).trim().toLowerCase();
  if (!v) return null;
  if (v === 'none' || v === 'transparent') return { none: true };
  if (v === 'currentcolor') return { color: '#000000', alpha: 1 };
  if (NAMED_COLORS[v]) return { color: NAMED_COLORS[v], alpha: 1 };
  if (v[0] === '#') {
    let h = v.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return null;
    const alpha = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { color: '#' + h.slice(0, 6), alpha };
  }
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,\/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const chan = (p) => p.indexOf('%') >= 0 ? parseFloat(p) / 100 * 255 : parseFloat(p);
    const r = chan(parts[0]), g = chan(parts[1]), b = chan(parts[2]);
    if (![r, g, b].every(isFinite)) return null;
    let a = 1;
    if (parts[3] !== undefined) {
      a = parts[3].indexOf('%') >= 0 ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      if (!isFinite(a)) a = 1;
    }
    return { color: AI.color.toHex(r, g, b), alpha: AI.util.clamp(a, 0, 1) };
  }
  return null;
}

/* style="a:b; c:d" -> {a:'b', c:'d'} (keys lowercased) */
function styleMap(elx) {
  const out = {};
  const s = elx.getAttribute && elx.getAttribute('style');
  if (!s) return out;
  for (const part of String(s).split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}
/* inline style wins over the presentation attribute */
function propOf(elx, styles, name) {
  if (styles[name] !== undefined) return styles[name];
  const a = elx.getAttribute(name);
  return a === null ? undefined : a;
}

/* ---------- gradients ---------- */
function readStops(gel, gradients, depth) {
  const stops = [];
  for (const s of gel.children) {
    if (s.localName !== 'stop') continue;
    const st = styleMap(s);
    const P = (n) => propOf(s, st, n);
    const rawOff = P('offset');
    let off = parseFloat(rawOff);
    if (!isFinite(off)) off = 0;
    if (String(rawOff === undefined ? '' : rawOff).indexOf('%') >= 0) off /= 100;
    const c = parseColor(P('stop-color')) || { color: '#000000', alpha: 1 };
    let so = parseFloat(P('stop-opacity'));
    if (!isFinite(so)) so = 1;
    const baseA = c.none ? 0 : (c.alpha === undefined ? 1 : c.alpha);
    stops.push({
      offset: AI.util.clamp(off, 0, 1),
      color: c.none ? '#000000' : c.color,
      alpha: AI.util.clamp(baseA * so, 0, 1)
    });
  }
  if (!stops.length && depth < 4) {
    const ref = gel.getAttribute('href') || gel.getAttribute('xlink:href');
    if (ref && ref[0] === '#') {
      const target = gradients[ref.slice(1)];
      if (target) return readStops(target, gradients, depth + 1);
    }
  }
  return stops;
}
function gradientPaint(gel, gradients) {
  const stops = readStops(gel, gradients, 0);
  if (!stops.length) stops.push({ offset: 0, color: '#000000', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 });
  if (stops.length === 1) stops.push({ offset: 1, color: stops[0].color, alpha: stops[0].alpha });
  stops.sort((a, b) => a.offset - b.offset);
  const userUnits = gel.getAttribute('gradientUnits') === 'userSpaceOnUse';
  const num = (name, dflt) => {
    const raw = gel.getAttribute(name);
    if (raw === null || raw === '') return dflt;
    const f = parseFloat(raw);
    return isFinite(f) ? f : dflt;
  };
  /* percentage (of objectBoundingBox) -> 0..1 fraction */
  const frac = (name, dflt) => {
    const raw = gel.getAttribute(name);
    if (raw === null || raw === '') return dflt;
    let f = parseFloat(raw);
    if (!isFinite(f)) return dflt;
    if (String(raw).indexOf('%') >= 0) f /= 100;
    return f;
  };
  if (gel.localName === 'radialGradient') {
    if (userUnits) {
      const coords = { cx: num('cx', 0), cy: num('cy', 0), r: num('r', 0) };
      if (gel.getAttribute('fx') !== null || gel.getAttribute('fy') !== null) {
        coords.fx = num('fx', coords.cx);
        coords.fy = num('fy', coords.cy);
      }
      return { type: 'radial', stops, units: 'user', coords };
    }
    return { type: 'radial', stops };
  }
  if (userUnits) {
    return {
      type: 'linear', angle: 0, stops, units: 'user',
      coords: { x1: num('x1', 0), y1: num('y1', 0), x2: num('x2', 0), y2: num('y2', 0) }
    };
  }
  const x1 = frac('x1', 0), y1 = frac('y1', 0), x2 = frac('x2', 1), y2 = frac('y2', 0);
  const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  return { type: 'linear', angle, stops };
}

/* fill/stroke value -> Paint | null (null = keep inherited) */
function parsePaint(value, gradients) {
  if (value === undefined || value === null) return null;
  const v = String(value).trim();
  if (!v || v === 'inherit') return null;
  const m = v.match(/^url\(\s*["']?#([^"')\s]+)["']?\s*\)/i);
  if (m) {
    const g = gradients[m[1]];
    if (g) return gradientPaint(g, gradients);
    /* unresolvable reference: use the fallback color if present, else none */
    const rest = v.replace(/^url\([^)]*\)\s*/i, '');
    const c = parseColor(rest);
    if (c && !c.none) return { type: 'color', color: c.color, alpha: c.alpha };
    return { type: 'none' };
  }
  const c = parseColor(v);
  if (!c) return null;
  if (c.none) return { type: 'none' };
  return { type: 'color', color: c.color, alpha: c.alpha };
}

/* ---------- transform attribute ---------- */
function parseTransformList(str) {
  let m = AI.geom.mat();
  if (!str) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let match;
  while ((match = re.exec(str))) {
    const args = match[2].split(/[\s,]+/).filter(Boolean).map(parseFloat);
    let t = null;
    switch (match[1]) {
      case 'matrix':
        if (args.length >= 6 && args.every(isFinite)) t = [args[0], args[1], args[2], args[3], args[4], args[5]];
        break;
      case 'translate':
        t = AI.geom.translation(args[0] || 0, args[1] || 0);
        break;
      case 'scale': {
        const sx = args[0] === undefined ? 1 : args[0];
        const sy = args[1] === undefined ? sx : args[1];
        t = AI.geom.scaling(sx, sy, 0, 0);
        break;
      }
      case 'rotate':
        t = AI.geom.rotation(args[0] || 0, args[1] || 0, args[2] || 0);
        break;
      case 'skewX':
        t = AI.geom.shearing(args[0] || 0, 0, 0, 0);
        break;
      case 'skewY':
        t = AI.geom.shearing(0, args[0] || 0, 0, 0);
        break;
    }
    if (t) m = AI.geom.mul(m, t); /* left-to-right composition */
  }
  return m;
}
function isIdentity(m) {
  return m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;
}

/* ---------- inherited presentation context ---------- */
function baseContext() {
  return {
    fill: { type: 'color', color: '#000000', alpha: 1 }, /* SVG default fill is black */
    stroke: { type: 'none' },
    strokeWidth: 1, fillOpacity: 1, strokeOpacity: 1,
    fillRule: 'nonzero', cap: 'butt', join: 'miter', dash: [],
    fontFamily: 'Arial', fontSize: 16, fontWeight: 'normal', fontStyle: 'normal', anchor: 'start'
  };
}
function computeCtx(elx, parent, gradients) {
  const st = styleMap(elx);
  const P = (n) => propOf(elx, st, n);
  const ctx = Object.assign({}, parent);
  const f = parsePaint(P('fill'), gradients); if (f) ctx.fill = f;
  const s = parsePaint(P('stroke'), gradients); if (s) ctx.stroke = s;
  const sw = parseFloat(P('stroke-width')); if (isFinite(sw) && sw >= 0) ctx.strokeWidth = sw;
  const fo = parseFloat(P('fill-opacity')); if (isFinite(fo)) ctx.fillOpacity = AI.util.clamp(fo, 0, 1);
  const so = parseFloat(P('stroke-opacity')); if (isFinite(so)) ctx.strokeOpacity = AI.util.clamp(so, 0, 1);
  const fr = P('fill-rule'); if (fr === 'evenodd' || fr === 'nonzero') ctx.fillRule = fr;
  const cap = P('stroke-linecap'); if (cap === 'butt' || cap === 'round' || cap === 'square') ctx.cap = cap;
  const join = P('stroke-linejoin'); if (join === 'miter' || join === 'round' || join === 'bevel') ctx.join = join;
  const da = P('stroke-dasharray');
  if (da !== undefined) {
    if (String(da).trim() === 'none') ctx.dash = [];
    else {
      const nums = String(da).split(/[\s,]+/).map(parseFloat).filter(n => isFinite(n) && n >= 0);
      if (nums.length) ctx.dash = nums;
    }
  }
  const ff = P('font-family');
  if (ff) {
    const fam = String(ff).split(',')[0].trim().replace(/^["']|["']$/g, '');
    if (fam) ctx.fontFamily = fam;
  }
  const fs = parseFloat(P('font-size')); if (isFinite(fs) && fs > 0) ctx.fontSize = fs;
  const fw = P('font-weight'); if (fw) ctx.fontWeight = String(fw);
  const fst = P('font-style'); if (fst) ctx.fontStyle = String(fst);
  const ta = P('text-anchor'); if (ta === 'start' || ta === 'middle' || ta === 'end') ctx.anchor = ta;
  return ctx;
}
function buildStyle(ctx, elOpacity, forceNoFill) {
  const fill = AI.util.clone(forceNoFill ? { type: 'none' } : ctx.fill);
  const stroke = AI.util.clone(ctx.stroke);
  if (fill.type === 'color') fill.alpha = AI.util.clamp((fill.alpha === undefined ? 1 : fill.alpha) * ctx.fillOpacity, 0, 1);
  if (stroke.type === 'color') stroke.alpha = AI.util.clamp((stroke.alpha === undefined ? 1 : stroke.alpha) * ctx.strokeOpacity, 0, 1);
  return Object.assign(AI.model.defaultStyle(), {
    fill, stroke,
    strokeWidth: ctx.strokeWidth,
    cap: ctx.cap, join: ctx.join, miterLimit: 10,
    dash: (ctx.dash || []).slice(), dashOffset: 0,
    fillRule: ctx.fillRule,
    opacity: elOpacity, blendMode: 'normal',
    markerStart: null, markerEnd: null, effects: []
  });
}

/* transform user-space gradient coords along with baked geometry */
function transformUserPaints(style, m, k) {
  for (const key of ['fill', 'stroke']) {
    const p = style[key];
    if (!p || p.units !== 'user' || !p.coords) continue;
    if (p.type === 'linear') {
      const a = AI.geom.apply(m, { x: p.coords.x1, y: p.coords.y1 });
      const b = AI.geom.apply(m, { x: p.coords.x2, y: p.coords.y2 });
      p.coords = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    } else if (p.type === 'radial') {
      const c = AI.geom.apply(m, { x: p.coords.cx, y: p.coords.cy });
      const nc = { cx: c.x, cy: c.y, r: p.coords.r * (k || 1) };
      if (p.coords.fx !== undefined) {
        const fp = AI.geom.apply(m, { x: p.coords.fx, y: p.coords.fy });
        nc.fx = fp.x; nc.fy = fp.y;
      }
      p.coords = nc;
    }
  }
}

function makePathNode(sps, ctx, matrix, opacity, elx, forceNoFill) {
  sps = (sps || []).filter(sp => sp && sp.points && sp.points.length);
  if (!sps.length) return null;
  const style = buildStyle(ctx, opacity, forceNoFill);
  if (!isIdentity(matrix)) {
    AI.geom.transformSubpaths(sps, matrix); /* BAKE the transform into anchors */
    const k = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
    if (isFinite(k) && k > 0 && k !== 1) style.strokeWidth = style.strokeWidth * k;
    transformUserPaints(style, matrix, k);
  }
  const node = AI.model.create('path', { subpaths: sps, style, shape: null });
  const id = elx.getAttribute('id');
  if (id) node.name = id;
  return node;
}

function parsePoints(str) {
  const nums = String(str || '').split(/[\s,]+/).filter(Boolean).map(parseFloat);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    if (isFinite(nums[i]) && isFinite(nums[i + 1])) pts.push({ x: nums[i], y: nums[i + 1] });
  }
  return pts;
}
function firstNum(v, dflt) {
  const f = parseFloat(String(v === undefined || v === null ? '' : v).trim().split(/[\s,]+/)[0]);
  return isFinite(f) ? f : (dflt || 0);
}
function normWeight(w) {
  const s = String(w === undefined ? 'normal' : w).toLowerCase();
  if (s === 'bold' || s === 'bolder') return 'bold';
  const n = parseFloat(s);
  if (isFinite(n)) return n >= 600 ? 'bold' : 'normal';
  return 'normal';
}
/* <text> content; sibling tspans with own positions become lines */
function textContentOf(elx) {
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const spans = [];
  for (const c of elx.children) if (c.localName === 'tspan') spans.push(c);
  if (spans.length > 1 && spans.every(s =>
    s.getAttribute('x') !== null || s.getAttribute('y') !== null || s.getAttribute('dy') !== null)) {
    return spans.map(s => clean(s.textContent)).join('\n');
  }
  return clean(elx.textContent);
}

function makeTextNode(elx, ctx, matrix, opacity) {
  const st = styleMap(elx);
  const P = (n) => propOf(elx, st, n);
  const text = textContentOf(elx);
  if (!text) return null;
  const node = AI.model.create('text', {
    x: firstNum(P('x'), 0), y: firstNum(P('y'), 0), text,
    name: text.split('\n')[0].slice(0, 24) || '<Text>',
    style: buildStyle(ctx, opacity, false),
    textStyle: Object.assign(AI.model.defaultTextStyle(), {
      fontFamily: ctx.fontFamily,
      fontSize: ctx.fontSize,
      fontWeight: normWeight(ctx.fontWeight),
      fontStyle: /italic|oblique/i.test(ctx.fontStyle) ? 'italic' : 'normal',
      leadingAuto: true, leading: ctx.fontSize * 1.2,
      align: ctx.anchor === 'middle' ? 'center' : (ctx.anchor === 'end' ? 'right' : 'left')
    })
  });
  if (!isIdentity(matrix)) node.matrix = matrix.slice();
  return node;
}

function makeImageNode(elx, matrix, opacity) {
  const st = styleMap(elx);
  const P = (n) => propOf(elx, st, n);
  const href = elx.getAttribute('href') || elx.getAttribute('xlink:href') || '';
  if (!href) return null;
  const w = firstNum(P('width'), 0), h = firstNum(P('height'), 0);
  if (!(w > 0) || !(h > 0)) return null;
  const node = AI.model.create('image', { x: firstNum(P('x'), 0), y: firstNum(P('y'), 0), w, h, href });
  node.style.opacity = opacity;
  if (!isIdentity(matrix)) node.matrix = matrix.slice();
  return node;
}

/* recursively convert an SVG element to a document node (or null to skip) */
function convertEl(elx, parentCtx, parentMatrix, gradients) {
  const tag = elx.localName;
  const st = styleMap(elx);
  const P = (n) => propOf(elx, st, n);
  if (P('display') === 'none' || P('visibility') === 'hidden') return null;
  if (tag === 'defs' || tag === 'title' || tag === 'desc' || tag === 'metadata' ||
      tag === 'style' || tag === 'script' || tag === 'symbol' || tag === 'clipPath' ||
      tag === 'mask' || tag === 'pattern' || tag === 'marker' ||
      tag === 'linearGradient' || tag === 'radialGradient' || tag === 'filter') return null;

  const ctx = computeCtx(elx, parentCtx, gradients);
  const matrix = AI.geom.mul(parentMatrix, parseTransformList(elx.getAttribute('transform')));
  const oRaw = parseFloat(P('opacity'));
  const opacity = isFinite(oRaw) ? AI.util.clamp(oRaw, 0, 1) : 1;
  const num = (n, d) => { const v = parseFloat(P(n)); return isFinite(v) ? v : (d || 0); };

  switch (tag) {
    case 'g': case 'svg': case 'a': case 'switch': {
      const g = AI.model.create('group', { opacity });
      const id = elx.getAttribute('id');
      if (id) g.name = id;
      for (const child of elx.children) {
        const n = convertEl(child, ctx, matrix, gradients); /* parent matrix multiplied down */
        if (n) g.children.push(n);
      }
      if (!g.children.length) return null;
      if (g.children.length === 1 && g.opacity === 1 && tag !== 'g') return g.children[0];
      return g;
    }
    case 'path':
      return makePathNode(AI.geom.parsePathD(elx.getAttribute('d') || ''), ctx, matrix, opacity, elx, false);
    case 'rect': {
      const x = num('x'), y = num('y'), w = num('width'), h = num('height');
      if (!(w > 0) || !(h > 0)) return null;
      let rx = parseFloat(P('rx')), ry = parseFloat(P('ry'));
      if (!isFinite(rx)) rx = isFinite(ry) ? ry : 0;
      const r = Math.max(0, Math.min(rx, w / 2, h / 2));
      const sp = r > 0 ? AI.geom.roundedRectSubpath(x, y, w, h, r) : AI.geom.rectSubpath(x, y, w, h);
      return makePathNode([sp], ctx, matrix, opacity, elx, false);
    }
    case 'circle': {
      const r = num('r');
      if (!(r > 0)) return null;
      return makePathNode([AI.geom.ellipseSubpath(num('cx'), num('cy'), r, r)], ctx, matrix, opacity, elx, false);
    }
    case 'ellipse': {
      const rx = num('rx'), ry = num('ry');
      if (!(rx > 0) || !(ry > 0)) return null;
      return makePathNode([AI.geom.ellipseSubpath(num('cx'), num('cy'), rx, ry)], ctx, matrix, opacity, elx, false);
    }
    case 'line': {
      const sp = AI.geom.polylineToSubpath(
        [{ x: num('x1'), y: num('y1') }, { x: num('x2'), y: num('y2') }], false);
      return makePathNode([sp], ctx, matrix, opacity, elx, true); /* lines have no fill */
    }
    case 'polyline': case 'polygon': {
      const pts = parsePoints(P('points'));
      if (pts.length < 2) return null;
      return makePathNode([AI.geom.polylineToSubpath(pts, tag === 'polygon')], ctx, matrix, opacity, elx, false);
    }
    case 'text':
      return makeTextNode(elx, ctx, matrix, opacity);
    case 'image':
      return makeImageNode(elx, matrix, opacity);
    default:
      return null; /* unknown elements skipped */
  }
}

/* Import SVG markup. opts.intoCurrent: add as a group to the active layer of the
   current document; otherwise replace with a fresh document sized from the SVG. */
IO.importSVGText = function (svgText, fileName, opts) {
  opts = opts || {};
  try {
    const xml = new DOMParser().parseFromString(String(svgText || ''), 'image/svg+xml');
    if (xml.getElementsByTagName('parsererror').length || xml.querySelector('parsererror')) {
      throw new Error('the file is not valid SVG markup');
    }
    const root = xml.documentElement;
    if (!root || root.localName !== 'svg') throw new Error('no <svg> root element found');

    /* collect gradient defs by id (namespace-agnostic walk) */
    const gradients = {};
    for (const g of xml.getElementsByTagName('*')) {
      if (g.localName === 'linearGradient' || g.localName === 'radialGradient') {
        const id = g.getAttribute('id');
        if (id) gradients[id] = g;
      }
    }

    /* document size from viewBox, else width/height attributes */
    let vb = String(root.getAttribute('viewBox') || '').split(/[\s,]+/).filter(Boolean).map(parseFloat);
    if (vb.length !== 4 || vb.some(v => !isFinite(v)) || vb[2] <= 0 || vb[3] <= 0) vb = null;
    const lenAttr = (n) => { const v = parseFloat(root.getAttribute(n)); return isFinite(v) && v > 0 ? v : 0; };
    const docW = Math.round((vb && vb[2]) || lenAttr('width') || 1920);
    const docH = Math.round((vb && vb[3]) || lenAttr('height') || 1080);
    /* align viewBox min to the artboard origin */
    const rootMatrix = vb && (vb[0] || vb[1]) ? AI.geom.translation(-vb[0], -vb[1]) : AI.geom.mat();

    const rootCtx = computeCtx(root, baseContext(), gradients);
    const nodes = [];
    for (const child of root.children) {
      const n = convertEl(child, rootCtx, rootMatrix, gradients);
      if (n) nodes.push(n);
    }
    const title = String(fileName || 'Imported SVG').replace(/\.svg$/i, '');

    if (opts.intoCurrent) {
      if (!nodes.length) {
        AI.ui.toast('No importable artwork found in ' + (fileName || 'SVG'));
        return null;
      }
      let added;
      if (nodes.length === 1) added = nodes[0];
      else {
        added = AI.model.create('group', { name: title });
        added.children = nodes;
      }
      /* center on the active artboard so it lands in view */
      const ab = AI.model.activeArtboard();
      const b = AI.model.bounds(added);
      if (ab && b) {
        const dx = ab.x + (ab.w - b.w) / 2 - b.x;
        const dy = ab.y + (ab.h - b.h) / 2 - b.y;
        if (dx || dy) AI.model.applyMatrix([added], AI.geom.translation(dx, dy));
      }
      AI.model.add(added);
      AI.selection.set(added);
      AI.commit('Import SVG');
      AI.ui.toast('Imported ' + (fileName || 'SVG'));
      return added;
    }

    /* fresh document sized from the SVG; keep the current swatches */
    const swatches = AI.doc && AI.doc.swatches ? AI.util.clone(AI.doc.swatches) : [];
    AI.selection.clear();
    AI.model.newDocument({ title, w: docW, h: docH, swatches });
    fileHandle = null;
    const layer = AI.model.activeLayer();
    for (const n of nodes) layer.children.push(n);
    AI.model.touch();
    AI.history.reset('Import SVG');
    AI.canvas.fitArtboard();
    AI.ui.toast('Imported ' + (fileName || 'SVG'));
    return nodes;
  } catch (err) {
    console.error('[AI] SVG import failed', err);
    AI.ui.toast('SVG import failed: ' + (err && err.message ? err.message : 'unknown error'));
    return null;
  }
};

/* ============================== Autosave & recovery ============================== */
const AUTOSAVE_KEY = 'adoby.autosave';
let autosaveDirty = false;

AI.on('history:changed', () => { autosaveDirty = true; });

function autosaveTick() {
  if (!autosaveDirty || !AI.doc) return;
  autosaveDirty = false;
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ts: Date.now(), title: AI.doc.title, doc: AI.doc }));
  } catch (err) {
    /* storage quota exceeded or unavailable — skip silently */
  }
}
function clearAutosave() {
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch (err) { /* ignore */ }
}
function recoverAutosave(saved) {
  AI.doc = saved.doc;
  fileHandle = null;
  AI.selection.clear();
  AI.emit('doc:changed');
  AI.history.reset('Recovered');
  AI.canvas.fitArtboard();
  clearAutosave();
  AI.ui.toast('Session recovered');
}

AI.on('app:ready', () => {
  let saved = null;
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch (err) { saved = null; }
  if (saved && saved.doc && Array.isArray(saved.doc.layers) && Array.isArray(saved.doc.artboards)) {
    const when = saved.ts ? new Date(saved.ts).toLocaleString() : '';
    AI.ui.dialog({
      title: 'Recover last session?',
      width: 360,
      body: el('div', {},
        'An autosaved copy of "' + (saved.title || 'Untitled') + '"' +
        (when ? ' from ' + when : '') + ' was found. Recover it?'),
      buttons: [
        { label: 'Discard', onClick: () => { clearAutosave(); } },
        { label: 'Recover', primary: true, onClick: () => { recoverAutosave(saved); } }
      ]
    });
  } else if (saved) {
    clearAutosave(); /* malformed leftover */
  }
  autosaveDirty = false; /* ignore the boot-time history reset */
  setInterval(autosaveTick, 30000);
});

})();
