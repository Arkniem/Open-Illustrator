/* Adoby Illistrator — wave-2 typography suite.
   Character & Paragraph style libraries (doc.meta.charStyles / doc.meta.paraStyles),
   Glyphs panel (curated unicode blocks in the browser, real glyph outlines via
   AI.desktop + opentype in the desktop shell), Type on a Path options (offset/flip),
   font-size preset submenu and Resolve Missing Fonts.
   Owns: panels 'charstyles' (420), 'parastyles' (421), 'glyphs' (430);
         commands 'type.size.*', 'type.pathOptions', 'type.resolveFonts'. */
(function () {
'use strict';

const el = (...a) => AI.util.el(...a);
const svgEl = (t, a) => AI.util.svgEl(t, a);
const clone = (o) => AI.util.clone(o);
const fmt = (n, p) => AI.util.fmt(n, p);

/* ============================== css ============================== */
const styleTag = document.createElement('style');
styleTag.textContent = [
  '.ts-list { max-height: 190px; overflow-y: auto; }',
  '.ts-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  '.typog2-dim { color: var(--c-text-dim); margin-left: auto; padding-left: 6px; flex: 0 0 auto; font-size: 10px; }',
  '.typog2-note { color: var(--c-text-dim); margin-top: 6px; max-width: 300px; }',
  '.typog2-empty { color: var(--c-text-dim); padding: 4px 2px; }',
  '.glyphs-fam { color: var(--c-text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }',
  '.glyphs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(26px, 1fr)); gap: 2px; max-height: 236px; overflow-y: auto; margin: 4px 0; }',
  '.glyph-cell { display: flex; align-items: center; justify-content: center; height: 26px; border: 1px solid var(--c-border-lt); border-radius: 2px; cursor: pointer; font-size: 15px; line-height: 1; overflow: hidden; background: var(--c-input); user-select: none; }',
  '.glyph-cell:hover { background: var(--c-hover); border-color: var(--c-accent); }',
  '.glyph-cell.disabled { opacity: .35; cursor: default; }',
  '.glyph-cell.disabled:hover { background: var(--c-input); border-color: var(--c-border-lt); }',
  '.glyph-cell svg { display: block; pointer-events: none; }'
].join('\n');
document.head.appendChild(styleTag);

/* ============================== icons ============================== */
const IC = (d) =>
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' + d + '</svg>';
const ICON_PLUS = IC('<path d="M8 3.5v9"/><path d="M3.5 8h9"/>');
const ICON_TRASH = IC('<path d="M3 4.5h10"/><path d="M6.5 4.5V3h3v1.5"/><path d="M4.5 4.5l.6 8h5.8l.6-8"/>');
const ICON_REDEF = IC('<path d="M12.5 6.5A4.8 4.8 0 0 0 3.9 5.1"/><path d="M3.5 2.6v2.7h2.7"/>' +
  '<path d="M3.5 9.5a4.8 4.8 0 0 0 8.6 1.4"/><path d="M12.5 13.4v-2.7H9.8"/>');
const ICON_PREV = IC('<path d="M9.5 3.5L5 8l4.5 4.5"/>');
const ICON_NEXT = IC('<path d="M6.5 3.5L11 8l-4.5 4.5"/>');

function iconBtn(title, icon, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: icon });
  b.addEventListener('click', onClick);
  return b;
}

/* ============================== text targeting (shared) ============================== */
function editingNode() {
  return (typeof AI.typeEditing === 'function') ? AI.typeEditing() : null;
}
function deepTextNodes(nodes) {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'text') out.push(n);
    else if (n.children) n.children.forEach(visit);
  };
  (nodes || []).forEach(visit);
  return out;
}
/* editing node first (Type tool inline editor), else text nodes in the selection */
function targetText() {
  const ed = editingNode();
  if (ed) return { nodes: [ed], editing: true };
  return { nodes: deepTextNodes(AI.selection.get()), editing: false };
}
function currentTS() {
  const t = targetText();
  return t.nodes.length ? t.nodes[0].textStyle : null;
}
function hasTextTarget() { return targetText().nodes.length > 0; }

function safeFromCodePoint(cp) {
  try { return String.fromCodePoint(cp); } catch (e) { return ''; }
}
function cssFamily(fam) { return '"' + String(fam || '').replace(/"/g, '') + '"'; }

/* =====================================================================
   1) Type > Size preset submenu (orders 110-121)
   ===================================================================== */
const SIZE_PRESETS = [6, 8, 10, 12, 14, 18, 24, 36, 48, 60, 72];
SIZE_PRESETS.forEach((s, i) => {
  AI.commands.register({
    id: 'type.size.' + s,
    title: s + ' pt',
    menu: 'Type/Size',
    order: 110 + i,
    enabled: hasTextTarget,
    checked: () => {
      const ts = currentTS();
      return !!ts && Math.abs((ts.fontSize || 0) - s) < 0.01;
    },
    run() {
      const t = targetText();
      if (!t.nodes.length) return;
      AI.model.setTextStyle(t.nodes, { fontSize: s });
      if (window.AI.typeDefaults) {
        AI.typeDefaults.fontSize = s;
        if (AI.typeDefaults.leadingAuto) AI.typeDefaults.leading = s * 1.2;
      }
      if (!t.editing) AI.commit('Font Size');
    }
  });
});

/* =====================================================================
   2) Character / Paragraph style libraries
   ===================================================================== */
const CHAR_KEYS = ['fontFamily', 'fontWeight', 'fontStyle', 'fontSize', 'leadingAuto', 'leading',
  'tracking', 'kerning', 'horizontalScale', 'verticalScale', 'baselineShift', 'underline', 'strikethrough'];
const PARA_KEYS = ['align', 'indentLeft', 'indentRight', 'indentFirst', 'spaceBefore', 'spaceAfter'];

function metaList(key) {
  if (!AI.doc) return null;
  if (!AI.doc.meta) AI.doc.meta = {};
  if (!Array.isArray(AI.doc.meta[key])) AI.doc.meta[key] = [];
  return AI.doc.meta[key];
}
function pickKeys(src, keys) {
  const out = {};
  for (const k of keys) if (src[k] !== undefined) out[k] = clone(src[k]);
  return out;
}

function charSummary(p) { return fmt(p.fontSize || 0, 1) + 'px'; }
function charTooltip(p) {
  const bits = [p.fontFamily || '?', fmt(p.fontSize || 0, 1) + 'px'];
  if (String(p.fontWeight) === 'bold' || +p.fontWeight >= 600) bits.push('bold');
  if (p.fontStyle === 'italic' || p.fontStyle === 'oblique') bits.push('italic');
  if (p.tracking) bits.push('tracking ' + p.tracking);
  if (p.baselineShift) bits.push('baseline ' + fmt(p.baselineShift, 1));
  if (p.horizontalScale !== undefined && p.horizontalScale !== 100) bits.push('H ' + fmt(p.horizontalScale, 0) + '%');
  if (p.verticalScale !== undefined && p.verticalScale !== 100) bits.push('V ' + fmt(p.verticalScale, 0) + '%');
  if (p.kerning === false) bits.push('no kerning');
  if (p.underline) bits.push('underline');
  if (p.strikethrough) bits.push('strikethrough');
  return bits.join(' · ');
}
function paraSummary(p) { return p.align || 'left'; }
function paraTooltip(p) {
  const f = (v) => fmt(v || 0, 1);
  return (p.align || 'left') + ' · indents ' + f(p.indentLeft) + ' / ' + f(p.indentFirst) + ' / ' + f(p.indentRight) +
    ' · space ' + f(p.spaceBefore) + ' / ' + f(p.spaceAfter);
}

function registerStylesPanel(cfg) {
  let listEl = null, btnNew = null, btnRedef = null, btnDel = null;
  let selId = null;

  const styles = () => metaList(cfg.metaKey);
  const byIdStyle = (id) => {
    const list = styles();
    return list ? list.find(s => s.id === id) : null;
  };

  function uniqueName(list) {
    let n = list.length + 1, name;
    do { name = cfg.noun + ' ' + n; n++; } while (list.some(s => s.name === name));
    return name;
  }

  function capturePatch() {
    const t = targetText();
    if (!t.nodes.length) return null;
    return pickKeys(t.nodes[0].textStyle, cfg.keys);
  }

  function newFromSelection() {
    const list = styles();
    if (!list) return;
    const patch = capturePatch();
    if (!patch) { AI.ui.toast('Select a text object first'); return; }
    const st = { id: AI.model.uid(), name: uniqueName(list), patch };
    list.push(st);
    selId = st.id;
    AI.model.touch();
    AI.commit('New ' + cfg.noun);
  }

  function applyStyle(id) {
    const st = byIdStyle(id);
    if (!st) return;
    selId = id;
    const t = targetText();
    if (t.nodes.length) {
      AI.model.setTextStyle(t.nodes, clone(st.patch));
      if (!t.editing) AI.commit('Apply ' + cfg.noun);
    }
    if (window.AI.typeDefaults) Object.assign(AI.typeDefaults, clone(st.patch));
    refresh();
    AI.panels.refreshAll();
  }

  function redefineStyle(id) {
    const st = byIdStyle(id);
    if (!st) return;
    const patch = capturePatch();
    if (!patch) { AI.ui.toast('Select a text object first'); return; }
    st.patch = patch;
    selId = id;
    AI.model.touch();
    AI.commit('Redefine ' + cfg.noun);
    AI.ui.toast('"' + st.name + '" redefined from selection');
  }

  function renameStyle(id) {
    const st = byIdStyle(id);
    if (!st) return;
    AI.ui.prompt('Rename ' + cfg.noun, [
      { key: 'name', label: 'Name', type: 'text', value: st.name }
    ]).then((v) => {
      if (!v || !v.name || !String(v.name).trim()) return;
      const cur = byIdStyle(id); /* re-fetch: doc may have been cloned meanwhile */
      if (!cur) return;
      cur.name = String(v.name).trim();
      AI.model.touch();
      AI.commit('Rename ' + cfg.noun);
    });
  }

  function deleteStyle(id) {
    const list = styles();
    if (!list) return;
    const i = list.findIndex(s => s.id === id);
    if (i < 0) return;
    list.splice(i, 1);
    if (selId === id) selId = null;
    AI.model.touch();
    AI.commit('Delete ' + cfg.noun);
  }

  function buildRow(st) {
    const name = el('span', { class: 'ts-name' }, st.name);
    if (cfg.metaKey === 'charStyles' && st.patch && st.patch.fontFamily) {
      name.style.fontFamily = cssFamily(st.patch.fontFamily);
    }
    const row = el('div', {
      class: 'row-item' + (st.id === selId ? ' selected' : ''),
      title: cfg.tooltip(st.patch || {})
    }, name, el('span', { class: 'typog2-dim' }, cfg.summary(st.patch || {})));
    row.addEventListener('click', () => applyStyle(st.id));
    row.addEventListener('dblclick', () => renameStyle(st.id));
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      AI.ui.contextMenu([
        { label: 'Apply ' + cfg.noun, click: () => applyStyle(st.id) },
        { label: 'Rename…', click: () => renameStyle(st.id) },
        { label: 'Redefine from Selection', disabled: !hasTextTarget(), click: () => redefineStyle(st.id) },
        null,
        { label: 'Delete', click: () => deleteStyle(st.id) }
      ], e.clientX, e.clientY);
    });
    return row;
  }

  function refresh() {
    if (!listEl) return;
    listEl.textContent = '';
    const list = styles();
    if (!list) return;
    if (!list.length) {
      listEl.append(el('div', { class: 'typog2-empty' }, 'No styles. Select text, then click +.'));
    } else {
      for (const st of list) listEl.append(buildRow(st));
    }
    const has = hasTextTarget();
    if (btnNew) btnNew.disabled = !has;
    if (btnRedef) btnRedef.disabled = !has || !selId || !byIdStyle(selId);
    if (btnDel) btnDel.disabled = !selId || !byIdStyle(selId);
  }

  AI.panels.register({
    id: cfg.id,
    title: cfg.title,
    order: cfg.order,
    build(body) {
      listEl = el('div', { class: 'row-list ts-list' });
      btnNew = iconBtn('New ' + cfg.noun + ' from selection', ICON_PLUS, newFromSelection);
      btnRedef = iconBtn('Redefine selected style from selection', ICON_REDEF, () => { if (selId) redefineStyle(selId); });
      btnDel = iconBtn('Delete selected style', ICON_TRASH, () => { if (selId) deleteStyle(selId); });
      body.append(listEl,
        el('div', { class: 'ai-row', style: { justifyContent: 'flex-end', marginTop: '6px' } }, btnNew, btnRedef, btnDel));
    },
    refresh,
    menuItems: () => [
      { label: 'New ' + cfg.noun + ' from Selection', disabled: !hasTextTarget(), click: newFromSelection },
      { label: 'Redefine from Selection', disabled: !hasTextTarget() || !selId || !byIdStyle(selId), click: () => { if (selId) redefineStyle(selId); } },
      { label: 'Rename…', disabled: !selId || !byIdStyle(selId), click: () => { if (selId) renameStyle(selId); } },
      null,
      { label: 'Delete Selected Style', disabled: !selId || !byIdStyle(selId), click: () => { if (selId) deleteStyle(selId); } }
    ]
  });
}

registerStylesPanel({
  id: 'charstyles', title: 'Character Styles', order: 420,
  metaKey: 'charStyles', keys: CHAR_KEYS, noun: 'Character Style',
  summary: charSummary, tooltip: charTooltip
});
registerStylesPanel({
  id: 'parastyles', title: 'Paragraph Styles', order: 421,
  metaKey: 'paraStyles', keys: PARA_KEYS, noun: 'Paragraph Style',
  summary: paraSummary, tooltip: paraTooltip
});

/* =====================================================================
   3) Glyphs panel
   ===================================================================== */
const BLOCKS = [
  { name: 'Basic Latin', ranges: [[0x0021, 0x007E]] },
  { name: 'Latin-1 Supplement', ranges: [[0x00A1, 0x00FF]] },
  { name: 'Latin Extended-A', ranges: [[0x0100, 0x017F]] },
  { name: 'Punctuation', ranges: [[0x2010, 0x2027], [0x2030, 0x205E]] },
  { name: 'Currency', ranges: [[0x0024, 0x0024], [0x00A2, 0x00A5], [0x20A0, 0x20BF]] },
  { name: 'Arrows', ranges: [[0x2190, 0x21FF]] },
  { name: 'Math Operators', ranges: [[0x2200, 0x22FF]] },
  { name: 'Geometric Shapes', ranges: [[0x25A0, 0x25FF]] },
  { name: 'Dingbats', ranges: [[0x2700, 0x27BF]] }
];
const GLYPHS_PER_PAGE = 200;
const GLYPH_CAP = 2000;

const blockCache = [];
function blockCodepoints(bi) {
  if (!blockCache[bi]) {
    const out = [];
    for (const r of BLOCKS[bi].ranges) for (let c = r[0]; c <= r[1]; c++) out.push(c);
    blockCache[bi] = out;
  }
  return blockCache[bi];
}

let gEls = null;
let gMode = 'blocks';      /* 'blocks' | 'font' */
let gBlock = 0, gPage = 0;
let gFont = null;          /* opentype.Font (desktop mode) */
let gGlyphs = [];          /* glyph objects for gFont */
let gFontKey = '';         /* family|bold|italic the glyph set was loaded for */
let gBuiltKey = null;      /* cheap rebuild guard */
let gLoading = false;

function targetFont() {
  const ts = currentTS() || window.AI.typeDefaults || { fontFamily: 'Arial' };
  return {
    family: ts.fontFamily || 'Arial',
    bold: String(ts.fontWeight) === 'bold' || String(ts.fontWeight) === 'bolder' || +ts.fontWeight >= 600,
    italic: ts.fontStyle === 'italic' || ts.fontStyle === 'oblique'
  };
}
function fontKeyOf(f) { return f.family + '|' + (f.bold ? 'b' : '') + (f.italic ? 'i' : ''); }

function wireGlyphCell(cell, ch) {
  /* preventDefault on pointerdown keeps focus (and the caret) in the Type tool's
     inline editor so the click can insert at the caret */
  cell.addEventListener('pointerdown', (e) => e.preventDefault());
  cell.addEventListener('click', () => insertGlyph(ch));
}

function insertGlyph(ch) {
  if (!ch) return;
  if (AI.typeTool && typeof AI.typeTool.isEditing === 'function' && AI.typeTool.isEditing()) {
    if (AI.typeTool.insertText(ch)) return;
  }
  if (!AI.doc) return;
  const ab = AI.model.activeArtboard();
  const ts = clone(window.AI.typeDefaults || AI.model.defaultTextStyle());
  if (ts.leadingAuto) ts.leading = ts.fontSize * 1.2;
  const node = AI.model.create('text', {
    x: ab ? ab.x + ab.w / 2 : 0,
    y: ab ? ab.y + ab.h / 2 : 0,
    text: ch,
    name: ch,
    textStyle: ts
  });
  AI.model.add(node);
  AI.selection.set(node);
  AI.commit('Insert Glyph');
}

function charCell(cp, f) {
  const ch = safeFromCodePoint(cp);
  const cell = el('div', {
    class: 'glyph-cell',
    title: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0')
  }, ch);
  cell.style.fontFamily = cssFamily(f.family);
  if (f.bold) cell.style.fontWeight = 'bold';
  if (f.italic) cell.style.fontStyle = 'italic';
  wireGlyphCell(cell, ch);
  return cell;
}

function glyphCell(g, font) {
  const box = 26, size = 18;
  const upem = font.unitsPerEm || 1000;
  const adv = (g.advanceWidth !== undefined ? g.advanceWidth : upem * 0.5) * (size / upem);
  let d = '';
  try { d = g.getPath((box - adv) / 2, box * 0.78, size).toPathData(2); } catch (e) { d = ''; }
  const svg = svgEl('svg', { viewBox: '0 0 26 26', width: 22, height: 22 });
  if (d) svg.append(svgEl('path', { d, fill: 'currentColor' }));
  let uni = (g.unicodes && g.unicodes.length) ? g.unicodes[0] : g.unicode;
  if (typeof uni !== 'number' || !isFinite(uni)) uni = null;
  const ch = uni === null ? '' : safeFromCodePoint(uni);
  const cell = el('div', {
    class: 'glyph-cell' + (ch ? '' : ' disabled'),
    title: (g.name || 'glyph') +
      (uni !== null ? '  U+' + uni.toString(16).toUpperCase().padStart(4, '0') : '  (unmapped)')
  }, svg);
  if (ch) wireGlyphCell(cell, ch);
  return cell;
}

function glyphsRefresh() {
  if (!gEls || !AI.doc) return;
  const f = targetFont();
  const fk = fontKeyOf(f);
  /* a loaded glyph set only matches the font it was read from */
  if (gMode === 'font' && fk !== gFontKey) { gMode = 'blocks'; gPage = 0; }

  const count = gMode === 'font' ? gGlyphs.length : blockCodepoints(gBlock).length;
  const pages = Math.max(1, Math.ceil(count / GLYPHS_PER_PAGE));
  gPage = Math.min(Math.max(0, gPage), pages - 1);

  gEls.famLab.textContent = f.family + (f.bold ? ' Bold' : '') + (f.italic ? ' Italic' : '') +
    (gMode === 'font' ? ' — full glyph set' : '');
  gEls.famLab.title = gEls.famLab.textContent;
  gEls.blockSel.style.display = gMode === 'blocks' ? '' : 'none';
  gEls.loadBtn.style.display = (AI.desktop && gMode === 'blocks') ? '' : 'none';
  gEls.loadBtn.disabled = gLoading;
  gEls.blocksBtn.style.display = gMode === 'font' ? '' : 'none';
  gEls.pageLab.textContent = (gPage + 1) + '/' + pages;
  gEls.prevBtn.disabled = gPage <= 0;
  gEls.nextBtn.disabled = gPage >= pages - 1;

  const key = [gMode, gBlock, gPage, fk, AI.fonts.families.length].join('§');
  if (key === gBuiltKey) return; /* cheap when nothing relevant changed */
  gBuiltKey = key;

  const grid = gEls.grid;
  grid.textContent = '';
  const frag = document.createDocumentFragment();
  if (gMode === 'font' && gFont) {
    const slice = gGlyphs.slice(gPage * GLYPHS_PER_PAGE, (gPage + 1) * GLYPHS_PER_PAGE);
    for (const g of slice) frag.append(glyphCell(g, gFont));
  } else {
    const cps = blockCodepoints(gBlock);
    const slice = cps.slice(gPage * GLYPHS_PER_PAGE, (gPage + 1) * GLYPHS_PER_PAGE);
    for (const cp of slice) frag.append(charCell(cp, f));
  }
  grid.append(frag);
}

function loadFullGlyphs() {
  if (gLoading) return;
  if (!AI.desktop || typeof AI.desktop.getFont !== 'function') {
    AI.ui.toast('Full glyph sets need the desktop app');
    return;
  }
  const f = targetFont();
  gLoading = true;
  if (gEls) gEls.loadBtn.disabled = true;
  AI.ui.hint('Loading font "' + f.family + '"…');
  const ensureOT = (!window.opentype && typeof AI.desktop.scanFonts === 'function')
    ? AI.desktop.scanFonts(false)
    : Promise.resolve(true);
  Promise.resolve(ensureOT)
    .then(() => {
      if (!window.opentype) throw new Error('opentype.js unavailable');
      return AI.desktop.getFont(f.family, f.bold, f.italic);
    })
    .then((font) => {
      if (!font || !font.glyphs || !font.glyphs.length) {
        gLoading = false;
        AI.ui.hint('');
        AI.ui.toast('No glyph outlines found for "' + f.family + '"');
        glyphsRefresh();
        return;
      }
      const total = Math.min(font.glyphs.length, GLYPH_CAP);
      const metas = [];
      let i = 0;
      const step = () => {
        const end = Math.min(i + 250, total);
        for (; i < end; i++) {
          try { metas.push(font.glyphs.get(i)); } catch (e) { /* skip unparsable glyph */ }
        }
        if (i < total) {
          AI.ui.hint('Loading glyphs… ' + i + '/' + total);
          setTimeout(step, 0);
          return;
        }
        gLoading = false;
        AI.ui.hint('');
        gFont = font;
        gGlyphs = metas;
        gFontKey = fontKeyOf(f);
        gMode = 'font';
        gPage = 0;
        gBuiltKey = null;
        glyphsRefresh();
        if (font.glyphs.length > GLYPH_CAP) {
          AI.ui.toast('Showing the first ' + GLYPH_CAP + ' of ' + font.glyphs.length + ' glyphs');
        }
      };
      step();
    })
    .catch((err) => {
      console.error('[typog2] glyph set load failed', err);
      gLoading = false;
      AI.ui.hint('');
      AI.ui.toast('Failed to load the glyph set');
      glyphsRefresh();
    });
}

AI.panels.register({
  id: 'glyphs',
  title: 'Glyphs',
  order: 430,
  build(body) {
    const blockSel = el('select', { class: 'ai-input', title: 'Unicode block', style: { flex: '1', minWidth: '0' } });
    BLOCKS.forEach((b, i) => blockSel.append(el('option', { value: String(i) }, b.name)));
    blockSel.addEventListener('change', () => { gBlock = +blockSel.value || 0; gPage = 0; glyphsRefresh(); });
    const prevBtn = iconBtn('Previous page', ICON_PREV, () => { gPage--; glyphsRefresh(); });
    const nextBtn = iconBtn('Next page', ICON_NEXT, () => { gPage++; glyphsRefresh(); });
    const pageLab = el('span', { class: 'typog2-dim' }, '1/1');
    const famLab = el('span', { class: 'glyphs-fam' }, '');
    const grid = el('div', { class: 'glyphs-grid', title: 'Click a glyph to insert it' });
    const loadBtn = el('button', {
      class: 'ai-btn small',
      title: 'Read every glyph outline from the font file (desktop only)',
      style: { display: 'none' }
    }, 'Load full glyph set');
    loadBtn.addEventListener('click', loadFullGlyphs);
    const blocksBtn = el('button', { class: 'ai-btn small', style: { display: 'none' } }, 'Unicode blocks');
    blocksBtn.addEventListener('click', () => { gMode = 'blocks'; gPage = 0; glyphsRefresh(); });

    body.append(
      el('div', { class: 'ai-row', style: { marginTop: '0' } }, famLab),
      el('div', { class: 'ai-row' }, blockSel, prevBtn, nextBtn, pageLab),
      grid,
      el('div', { class: 'ai-row', style: { justifyContent: 'flex-end' } }, blocksBtn, loadBtn)
    );
    gEls = { blockSel, grid, pageLab, prevBtn, nextBtn, famLab, loadBtn, blocksBtn };
  },
  refresh: glyphsRefresh,
  menuItems: () => [
    { label: 'Load Full Glyph Set (Desktop)', disabled: !AI.desktop || gLoading, click: loadFullGlyphs },
    { label: 'Show Unicode Blocks', disabled: gMode !== 'font', click: () => { gMode = 'blocks'; gPage = 0; glyphsRefresh(); } }
  ]
});

AI.on('fonts:changed', () => { if (gEls) glyphsRefresh(); });

/* =====================================================================
   4) Type on a Path Options (offset / flip)
   ===================================================================== */
function pathTextNodesInSelection() {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'text' && n.pathText && n.pathText.d) out.push(n);
    else if (n.children) n.children.forEach(visit);
  };
  AI.selection.get().forEach(visit);
  return out;
}
function pathLen(d) {
  let L = 0;
  try {
    const polys = AI.geom.flattenSubpaths(AI.geom.parsePathD(d), 0.2);
    for (const poly of polys) {
      for (let i = 0; i + 1 < poly.length; i++) L += AI.geom.dist(poly[i], poly[i + 1]);
    }
  } catch (e) { /* unparsable d */ }
  return L;
}

AI.commands.register({
  id: 'type.pathOptions',
  title: 'Type on a Path Options…',
  menu: 'Type',
  order: 311,
  enabled: () => pathTextNodesInSelection().length > 0,
  run() {
    const nodes = pathTextNodesInSelection();
    if (!nodes.length) return;
    const ids = nodes.map(n => n.id);
    const orig = nodes.map(n => ({ id: n.id, d: n.pathText.d, offset: n.pathText.startOffset || 0 }));
    const L0 = Math.max(1, Math.round(pathLen(nodes[0].pathText.d)));
    let committed = false;

    function setOffset(v) {
      for (const id of ids) {
        const n = AI.model.byId(id);
        if (n && n.pathText) n.pathText.startOffset = Math.max(0, v);
      }
      AI.model.touch();
    }

    const slider = el('input', {
      type: 'range', min: '0', max: String(L0), step: '1',
      value: String(Math.round(AI.util.clamp(orig[0].offset, 0, L0))),
      style: { flex: '1', minWidth: '110px' }
    });
    const offIn = AI.ui.numInput({
      label: '', value: orig[0].offset, min: 0, max: 100000, step: 1, unit: 'px', width: 46,
      onChange: (v) => {
        slider.value = String(Math.round(AI.util.clamp(v, 0, L0)));
        setOffset(v);
      }
    });
    slider.addEventListener('input', () => {
      const v = +slider.value || 0;
      offIn.setValue(v);
      setOffset(v);
    });

    const flipChk = el('input', { type: 'checkbox', class: 'ai-check' });
    flipChk.addEventListener('change', () => {
      for (const id of ids) {
        const n = AI.model.byId(id);
        if (!n || !n.pathText) continue;
        try {
          const L = pathLen(n.pathText.d);
          const sps = AI.geom.parsePathD(n.pathText.d);
          sps.reverse();
          for (const sp of sps) AI.geom.reverseSubpath(sp);
          n.pathText.d = AI.geom.toPathD(sps);
          n.pathText.startOffset = AI.util.clamp(L - (n.pathText.startOffset || 0), 0, L);
        } catch (e) { console.error('[typog2] flip failed for node', id, e); }
      }
      const first = AI.model.byId(ids[0]);
      if (first && first.pathText) {
        const v = first.pathText.startOffset || 0;
        slider.value = String(Math.round(AI.util.clamp(v, 0, L0)));
        offIn.setValue(v);
      }
      AI.model.touch();
    });

    function changed() {
      return orig.some(rec => {
        const n = AI.model.byId(rec.id);
        return n && n.pathText &&
          (n.pathText.d !== rec.d || (n.pathText.startOffset || 0) !== rec.offset);
      });
    }

    const body = el('div', {},
      el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'Start offset')),
      el('div', { class: 'ai-row' }, slider, offIn),
      el('label', { class: 'ai-row', style: { cursor: 'pointer' } }, flipChk, el('span', {}, 'Flip direction')),
      el('div', { class: 'typog2-note' },
        'Offset runs 0–' + L0 + 'px along the path.' +
        (nodes.length > 1 ? ' Applies to ' + nodes.length + ' type-on-path objects.' : '')),
      el('div', { class: 'typog2-note' }, 'Note: baseline shift is not rendered for type on a path.')
    );

    AI.ui.dialog({
      title: 'Type on a Path Options',
      body,
      width: 340,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'OK', primary: true, onClick: () => {
            committed = true;
            if (changed()) AI.commit('Type on a Path Options');
          }
        }
      ],
      onClose: () => {
        if (committed) return;
        let dirty = false;
        for (const rec of orig) {
          const n = AI.model.byId(rec.id);
          if (n && n.pathText) {
            n.pathText.d = rec.d;
            n.pathText.startOffset = rec.offset;
            dirty = true;
          }
        }
        if (dirty) AI.model.touch();
      }
    });
  }
});

/* =====================================================================
   5) Resolve Missing Fonts
   ===================================================================== */
function missingFamilies() {
  if (!AI.doc) return [];
  const known = new Set(AI.fonts.families.map(f => String(f).toLowerCase()));
  const out = new Map();
  AI.model.walk((n) => {
    if (n.kind === 'text' && n.textStyle && n.textStyle.fontFamily) {
      const fam = String(n.textStyle.fontFamily);
      const key = fam.toLowerCase();
      if (!known.has(key) && !out.has(key)) out.set(key, fam);
    }
  });
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}
function textNodesUsing(fam) {
  const key = String(fam).toLowerCase();
  const out = [];
  AI.model.walk((n) => {
    if (n.kind === 'text' && n.textStyle &&
        String(n.textStyle.fontFamily || '').toLowerCase() === key) out.push(n);
  });
  return out;
}
function guessReplacement(fam) {
  const fams = AI.fonts.families;
  const first = String(fam).toLowerCase().split(/[\s_-]+/)[0];
  let hit = null;
  if (first) hit = fams.find(f => f.toLowerCase().startsWith(first));
  if (!hit) hit = fams.find(f => f === 'Arial');
  return hit || fams[0] || '';
}

AI.commands.register({
  id: 'type.resolveFonts',
  title: 'Resolve Missing Fonts…',
  menu: 'Type',
  order: 320,
  enabled: () => !!AI.doc,
  run() {
    const missing = missingFamilies();
    if (!missing.length) {
      AI.ui.toast('No missing fonts — every family used is available');
      return;
    }
    const selects = new Map();
    const fillOptions = (sel, want) => {
      sel.textContent = '';
      sel.append(el('option', { value: '' }, '— keep as is —'));
      for (const f of AI.fonts.families) sel.append(el('option', { value: f }, f));
      sel.value = want !== undefined ? want : '';
      if (sel.value !== (want === undefined ? '' : want)) sel.value = ''; /* option vanished */
    };
    const body = el('div', { class: 'dlg-fields' });
    body.append(el('div', { class: 'typog2-note', style: { marginTop: '0', marginBottom: '6px' } },
      missing.length + ' font famil' + (missing.length === 1 ? 'y is' : 'ies are') +
      ' used in the document but not available. Pick replacements:'));
    for (const fam of missing) {
      const sel = el('select', { class: 'ai-input', style: { flex: '1', minWidth: '0' } });
      fillOptions(sel, guessReplacement(fam));
      selects.set(fam, sel);
      body.append(el('div', { class: 'ai-row' },
        el('label', { class: 'ai-label', title: fam, style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, fam),
        sel));
    }
    const loadBtn = el('button', { class: 'ai-btn small' }, 'Load System Fonts…');
    loadBtn.addEventListener('click', () => {
      loadBtn.disabled = true;
      AI.fonts.loadLocal().then((ok) => {
        loadBtn.disabled = false;
        if (!ok) { AI.ui.toast('Local font access is not available in this browser'); return; }
        for (const [, sel] of selects) fillOptions(sel, sel.value);
      });
    });
    body.append(el('div', { class: 'ai-row', style: { justifyContent: 'flex-end' } }, loadBtn));

    AI.ui.dialog({
      title: 'Resolve Missing Fonts',
      body,
      width: 380,
      buttons: [
        { label: 'Cancel' },
        {
          label: 'Replace', primary: true, onClick: () => {
            let count = 0;
            for (const [fam, sel] of selects) {
              const repl = sel.value;
              if (!repl || repl.toLowerCase() === String(fam).toLowerCase()) continue;
              const nodes = textNodesUsing(fam);
              if (nodes.length) {
                AI.model.setTextStyle(nodes, { fontFamily: repl });
                count += nodes.length;
              }
            }
            if (count) {
              AI.commit('Resolve Missing Fonts');
              AI.ui.toast('Replaced fonts on ' + count + ' text object' + (count === 1 ? '' : 's'));
            } else {
              AI.ui.toast('Nothing replaced');
            }
          }
        }
      ]
    });
  }
});

})();
