/* Adoby Illistrator — desktop bridge: when running inside the Electron shell (window.desktop),
   upgrade the app with native file IO, real system fonts + text-to-outline conversion,
   system clipboard, and printing. Safe no-op in a plain browser. */
(function () {
'use strict';
if (!window.desktop || !window.desktop.isDesktop) return;

const D = window.desktop;
let currentPath = null;          /* absolute path of the open .aidoc */
const fontIndex = new Map();     /* familyLower -> [{file, style, weight, italic, font(parsed)|null}] */
let fontsScanned = false;

/* ---------- opentype.js loader (vendor copy created on npm install) ---------- */
function loadOpentype() {
  return new Promise((resolve) => {
    if (window.opentype) return resolve(true);
    const tryLoad = (src, next) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => next ? next() : resolve(false);
      document.head.append(s);
    };
    tryLoad('vendor/opentype.min.js', () => tryLoad('node_modules/opentype.js/dist/opentype.min.js', null));
  });
}

/* ============================== native open/save ============================== */
function serializeDoc() {
  return JSON.stringify({ app: 'adoby-illistrator', version: 1, doc: AI.doc }, null, 0);
}
function adoptLoadedDoc(json, name, filePath) {
  const parsed = JSON.parse(json);
  const doc = parsed && parsed.doc ? parsed.doc : parsed;
  if (!doc || !doc.layers || !doc.artboards) throw new Error('Not an Adoby Illistrator document');
  AI.doc = doc;
  if (name) AI.doc.title = name.replace(/\.(aidoc|json)$/i, '');
  currentPath = filePath || null;
  AI.selection.clear();
  AI.emit('doc:changed');
  AI.history.reset('Open ' + (name || 'Document'));
  AI.canvas.fitArtboard();
}
async function nativeOpenPath(p) {
  try {
    const r = await D.readFile(p, 'utf8');
    if (/\.svg$/i.test(p) && AI.io && AI.io.importSVGText) {
      AI.io.importSVGText(r.data, r.name);
      currentPath = null;
    } else {
      adoptLoadedDoc(r.data, r.name, r.path);
    }
    AI.ui.toast('Opened ' + r.name);
  } catch (err) {
    console.error(err);
    AI.ui.toast('Could not open file: ' + err.message);
  }
}
async function nativeSave(as) {
  try {
    if (!as && currentPath) {
      await D.writeFile(currentPath, serializeDoc(), 'utf8');
      AI.ui.toast('Saved');
      return;
    }
    const r = await D.saveFileAs({
      defaultPath: (AI.doc.title || 'Untitled') + '.aidoc',
      data: serializeDoc()
    });
    if (!r) return;
    currentPath = r.path;
    AI.doc.title = r.name.replace(/\.(aidoc|json)$/i, '');
    AI.model.touch();
    AI.ui.toast('Saved ' + r.name);
  } catch (err) {
    console.error(err);
    AI.ui.toast('Save failed: ' + err.message);
  }
}
function upgradeFileCommands() {
  AI.commands.registerAll([
    {
      id: 'file.open', title: 'Open…', menu: 'File', order: 101, accel: 'Ctrl+O',
      run: async () => {
        const r = await D.openFile({});
        if (!r) return;
        if (/\.svg$/i.test(r.name) && AI.io && AI.io.importSVGText) AI.io.importSVGText(r.data, r.name);
        else {
          try { adoptLoadedDoc(r.data, r.name, r.path); AI.ui.toast('Opened ' + r.name); }
          catch (err) { AI.ui.toast('Could not open: ' + err.message); }
        }
      }
    },
    { id: 'file.save', title: 'Save', menu: 'File', order: 200, accel: 'Ctrl+S', run: () => nativeSave(false) },
    { id: 'file.saveAs', title: 'Save As…', menu: 'File', order: 201, accel: 'Ctrl+Shift+S', run: () => nativeSave(true) },
    {
      id: 'file.print', title: 'Print…', menu: 'File', order: 800, accel: 'Ctrl+P',
      run: () => { D.print(); }
    },
    {
      id: 'file.showInFolder', title: 'Reveal in Explorer', menu: 'File', order: 801,
      enabled: () => !!currentPath, run: () => D.showInFolder(currentPath)
    }
  ]);
}

/* ============================== system clipboard ============================== */
function upgradeClipboardCommands() {
  AI.commands.registerAll([
    {
      id: 'edit.copySystem', title: 'Copy as SVG (System Clipboard)', menu: 'Edit', order: 250,
      accel: 'Ctrl+Alt+C',
      enabled: () => !AI.selection.isEmpty(),
      run: () => {
        const b = AI.selection.bounds({ stroke: true });
        if (!b) return;
        const svg = AI.canvas.renderToSVGString({ bounds: AI.geom.boundsInflate(b, 4) });
        D.clipboardWriteSVG(svg, null);
        AI.ui.toast('Selection copied to system clipboard as SVG');
      }
    },
    {
      id: 'edit.pasteSystem', title: 'Paste from System Clipboard', menu: 'Edit', order: 251,
      accel: 'Ctrl+Alt+V',
      run: async () => {
        const text = await D.clipboardReadText();
        if (text && /<svg[\s>]/i.test(text) && AI.io && AI.io.importSVGText) {
          AI.io.importSVGText(text, 'clipboard.svg', { intoCurrent: true });
          return;
        }
        const img = await D.clipboardReadImage();
        if (img) {
          const image = new Image();
          image.onload = () => {
            const ab = AI.model.activeArtboard();
            const node = AI.model.create('image', {
              href: img, w: image.width, h: image.height,
              x: ab.x + (ab.w - image.width) / 2, y: ab.y + (ab.h - image.height) / 2
            });
            AI.model.add(node);
            AI.selection.set(node);
            AI.commit('Paste Image');
          };
          image.src = img;
          return;
        }
        AI.ui.toast('Nothing usable on the system clipboard');
      }
    }
  ]);
}

/* ============================== real system fonts ============================== */
async function scanFonts(parseNames) {
  const files = await D.listFonts();
  if (!window.opentype) { await loadOpentype(); }
  if (!window.opentype) return false;
  const families = new Set(AI.fonts.families);
  let parsed = 0;
  for (const f of files) {
    if (/\.ttc$/i.test(f.base)) continue; /* collections unsupported by opentype.js */
    if (!parseNames) {
      /* fast path: guess family from filename */
      const fam = f.base.replace(/\.(ttf|otf)$/i, '').replace(/[-_](bold|italic|bolditalic|regular|light|medium|black|thin|semibold)$/i, '');
      registerFontFile(fam, f.file, f.base);
      families.add(fam);
      continue;
    }
    try {
      const buf = await D.readFont(f.file);
      const font = window.opentype.parse(buf);
      const fam = nameOf(font, 'fontFamily') || f.base;
      const style = (nameOf(font, 'fontSubfamily') || 'Regular');
      registerFontFile(fam, f.file, f.base, style, font);
      families.add(fam);
      parsed++;
      if (parsed % 40 === 0) await new Promise(r => setTimeout(r, 0)); /* keep UI alive */
    } catch (e) { /* unparsable font — skip */ }
  }
  AI.fonts.families = [...families].sort((a, b) => a.localeCompare(b));
  fontsScanned = true;
  AI.emit('fonts:changed');
  return true;
}
function nameOf(font, key) {
  const rec = font.names && font.names[key];
  if (!rec) return null;
  return rec.en || rec[Object.keys(rec)[0]] || null;
}
function registerFontFile(family, file, base, style, font) {
  const key = family.toLowerCase();
  if (!fontIndex.has(key)) fontIndex.set(key, []);
  const entry = { file, base, style: style || 'Regular', font: font || null };
  const list = fontIndex.get(key);
  if (!list.some(e => e.file === file)) list.push(entry);
}
async function getFont(family, bold, italic) {
  const list = fontIndex.get(String(family || '').toLowerCase());
  if (!list || !list.length) return null;
  const want = (bold ? 'bold' : '') + (italic ? 'italic' : '');
  const score = (e) => {
    const s = e.style.toLowerCase().replace(/\s/g, '');
    if (want === '' && (s === 'regular' || s === 'normal' || s === 'book')) return 3;
    if (want && s === want) return 3;
    if (want && s.includes(bold ? 'bold' : 'zz') && s.includes(italic ? 'italic' : 'zz')) return 2;
    if (want === '' && !/bold|italic|oblique|black|light|thin/.test(s)) return 1;
    return 0;
  };
  let best = list.slice().sort((a, b) => score(b) - score(a))[0];
  if (!best) best = list[0];
  if (!best.font) {
    const buf = await D.readFont(best.file);
    best.font = window.opentype.parse(buf);
  }
  return best.font;
}

/* ---------- Create Outlines (real glyph vectors) ---------- */
async function createOutlines() {
  const texts = AI.selection.get().filter(n => n.kind === 'text');
  if (!texts.length) return;
  if (!fontsScanned) {
    AI.ui.toast('Scanning system fonts…');
    await scanFonts(true);
  }
  const made = [];
  for (const node of texts) {
    const ts = node.textStyle;
    const font = await getFont(ts.fontFamily, String(ts.fontWeight) === 'bold' || +ts.fontWeight >= 600, ts.fontStyle === 'italic');
    if (!font) { AI.ui.toast('No outline data found for font "' + ts.fontFamily + '"'); continue; }
    const lines = AI.model.textLines(node);
    const lead = AI.model.leading(ts);
    const group = AI.model.create('group', { name: node.text.slice(0, 12) || 'Outlines' });
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      let x = node.x;
      const width = AI.model.measureText(line, ts);
      if (!node.areaBox) {
        if (ts.align === 'center') x -= width / 2;
        else if (ts.align === 'right') x -= width;
      } else {
        if (ts.align === 'center') x = node.x + (node.areaBox.w - width) / 2;
        else if (ts.align === 'right') x = node.x + node.areaBox.w - width;
      }
      const otPath = font.getPath(line, x, node.y + i * lead, ts.fontSize, {
        kerning: true,
        letterSpacing: (ts.tracking || 0) / 1000
      });
      const d = otPath.toPathData(3);
      if (!d) return;
      const p = AI.model.create('path', {
        name: '<Path>',
        subpaths: AI.geom.parsePathD(d),
        style: Object.assign(AI.model.defaultStyle(), {
          fill: AI.util.clone(node.style.fill),
          stroke: AI.util.clone(node.style.stroke),
          strokeWidth: node.style.strokeWidth,
          fillRule: 'nonzero'
        })
      });
      group.children.push(p);
    });
    if (node.matrix) AI.model.applyMatrix([group], node.matrix);
    const parent = AI.model.getParent(node);
    const list = parent ? parent.children : AI.doc.layers;
    const idx = list.findIndex(c => c.id === node.id);
    list.splice(idx, 1, group);
    made.push(group);
  }
  if (made.length) {
    AI.model.touch();
    AI.selection.set(made);
    AI.commit('Create Outlines');
  }
}
function upgradeTypeCommands() {
  AI.commands.register({
    id: 'type.createOutlines', title: 'Create Outlines', menu: 'Type', order: 300,
    accel: 'Ctrl+Shift+O',
    enabled: () => AI.selection.get().some(n => n.kind === 'text'),
    run: () => { createOutlines(); }
  });
}

/* ============================== wire-up ============================== */
function ready() {
  upgradeFileCommands();
  upgradeClipboardCommands();
  upgradeTypeCommands();

  /* real font list replaces the loadLocal stub */
  AI.fonts.loadLocal = () => scanFonts(true);
  scanFonts(false); /* fast filename-based pass immediately; full parse on demand */

  D.onOpenPath((p) => nativeOpenPath(p));
  AI.desktop = { getFont, currentPath: () => currentPath, scanFonts };
  console.log('[Adoby Illistrator] desktop bridge active');
}
if (window.AI && AI.on) {
  AI.on('app:ready', ready);
} else {
  document.addEventListener('DOMContentLoaded', () => { if (window.AI) AI.on('app:ready', ready); });
}

})();
