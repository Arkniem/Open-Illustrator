/* Adoby Illistrator — Character & Paragraph panels.
   Edits the textStyle of selected text nodes (or the node being edited inline by the
   Type tool), and maintains AI.typeDefaults — the textStyle used for NEW text. */
(function () {
'use strict';

const el = AI.util.el;

/* defaults for new text objects (the Type tool reads this) */
if (!window.AI.typeDefaults) window.AI.typeDefaults = AI.model.defaultTextStyle();

/* module-scoped extra styles */
const styleTag = document.createElement('style');
styleTag.textContent = [
  '.typog-disabled { opacity: .45; pointer-events: none; }',
  '.typog-family { flex: 1; min-width: 0; max-width: 100%; }',
  '.typog-toggles { display: flex; gap: 2px; }',
  '.typog-row .num-input { flex: 0 0 auto; }',
  '.typog-fam-drop { position: fixed; z-index: 240; max-height: 280px; overflow-y: auto;' +
    ' background: var(--c-panel2); border: 1px solid var(--c-border); border-radius: 3px;' +
    ' box-shadow: 0 6px 16px rgba(0,0,0,.45); padding: 2px 0; min-width: 140px; }',
  '.typog-fam-item { padding: 3px 10px; cursor: pointer; white-space: nowrap; font-size: 12px; color: var(--c-text); }',
  '.typog-fam-item.active, .typog-fam-item:hover { background: var(--c-accent-dim); color: #fff; }',
  '.typog-fam-empty { padding: 4px 10px; color: var(--c-text-dim); }'
].join('\n');
document.head.appendChild(styleTag);

/* ============================== icons ============================== */
const IC = (d) =>
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' + d + '</svg>';
const ICON_LOADFONTS = IC('<path d="M8 2.5v6.5"/><path d="M5.5 6.5L8 9l2.5-2.5"/><path d="M3 10.5v3h10v-3"/>');
const ICON_UNDERLINE = IC('<path d="M5.2 3v4.2a2.8 2.8 0 0 0 5.6 0V3"/><path d="M4 13h8"/>');
const ICON_STRIKE = IC('<path d="M10.6 4.4c-.5-.9-1.5-1.4-2.6-1.4-1.5 0-2.7.8-2.7 2 0 .5.2 1 .6 1.3"/>' +
  '<path d="M5.4 11.6c.5.9 1.5 1.4 2.6 1.4 1.5 0 2.8-.8 2.8-2.1 0-.5-.2-.9-.5-1.2"/><path d="M3 8h10"/>');
const ICON_CAPS = IC('<path d="M2.5 4h6"/><path d="M5.5 4v8"/><path d="M9 6.5h4.5"/><path d="M11.25 6.5V12"/>');
const ICON_AL_LEFT = IC('<path d="M3 3.5h10"/><path d="M3 6.5h7"/><path d="M3 9.5h10"/><path d="M3 12.5h6"/>');
const ICON_AL_CENTER = IC('<path d="M3 3.5h10"/><path d="M4.5 6.5h7"/><path d="M3 9.5h10"/><path d="M5 12.5h6"/>');
const ICON_AL_RIGHT = IC('<path d="M3 3.5h10"/><path d="M6 6.5h7"/><path d="M3 9.5h10"/><path d="M7 12.5h6"/>');

/* ============================== targets & apply ============================== */
function editingNode() {
  return (typeof AI.typeEditing === 'function') ? AI.typeEditing() : null;
}
function textNodesInSelection() {
  const out = [];
  const visit = (n) => {
    if (!n) return;
    if (n.kind === 'text') out.push(n);
    else if (n.children) n.children.forEach(visit);
  };
  AI.selection.get().forEach(visit);
  return out;
}
function targetNodes() {
  const ed = editingNode();
  if (ed) return { nodes: [ed], editing: true };
  return { nodes: textNodesInSelection(), editing: false };
}
function currentTS() {
  const t = targetNodes();
  return t.nodes.length ? t.nodes[0].textStyle : AI.typeDefaults;
}
function hasText() { return targetNodes().nodes.length > 0; }

/* Apply a textStyle patch to the target text nodes and remember it as the default
   for new text. While the Type tool's inline editor is open we mutate live without
   committing — the editor's final commit('Type') captures the change. */
function apply(patch, label, live) {
  Object.assign(AI.typeDefaults, AI.util.clone(patch));
  const t = targetNodes();
  if (t.nodes.length) {
    AI.model.setTextStyle(t.nodes, patch);
    if (!t.editing && !live) AI.commit(label || 'Character');
  }
  refreshChar();
  refreshPara();
}

/* ============================== Character panel ============================== */
let famIn = null, styleSel = null, sizeIn = null, leadAuto = null, leadIn = null, trackIn = null;
let kernChk = null, baseIn = null, hScaleIn = null, vScaleIn = null;
let btnUnder = null, btnStrike = null, btnCaps = null;

const STYLE_MAP = {
  'Regular': { fontWeight: 'normal', fontStyle: 'normal' },
  'Bold': { fontWeight: 'bold', fontStyle: 'normal' },
  'Italic': { fontWeight: 'normal', fontStyle: 'italic' },
  'Bold Italic': { fontWeight: 'bold', fontStyle: 'italic' }
};
function styleNameOf(ts) {
  const w = String(ts.fontWeight);
  const bold = w === 'bold' || w === 'bolder' || (+w >= 600);
  const it = ts.fontStyle === 'italic' || ts.fontStyle === 'oblique';
  return bold && it ? 'Bold Italic' : (bold ? 'Bold' : (it ? 'Italic' : 'Regular'));
}
function setFamilyValue(fam) {
  /* never clobber what the user is typing */
  if (!famIn || fam === undefined || fam === null) return;
  if (document.activeElement !== famIn) famIn.value = fam;
}

/* ---- searchable font-family field (input + filtered dropdown) ---- */
let famDrop = null, famItems = [], famActive = -1;

function familyMatches(filter) {
  const f = String(filter || '').trim().toLowerCase();
  const fams = AI.fonts.families;
  if (!f) return fams.slice(0, 400);
  const starts = [], contains = [];
  for (const fam of fams) {
    const l = fam.toLowerCase();
    if (l.startsWith(f)) starts.push(fam);
    else if (l.includes(f)) contains.push(fam);
  }
  return starts.concat(contains).slice(0, 400);
}
function closeFamDrop() {
  if (famDrop) { famDrop.remove(); famDrop = null; }
  famItems = [];
  famActive = -1;
}
function renderFamDrop(filter) {
  if (!famDrop) return;
  famItems = familyMatches(filter);
  if (famActive >= famItems.length) famActive = famItems.length - 1;
  famDrop.textContent = '';
  if (!famItems.length) {
    famDrop.append(el('div', { class: 'typog-fam-empty' }, 'No matching fonts'));
    return;
  }
  famItems.forEach((fam, i) => {
    const it = el('div', { class: 'typog-fam-item' + (i === famActive ? ' active' : '') }, fam);
    it.style.fontFamily = '"' + fam.replace(/"/g, '') + '"';
    /* keep focus (and any inline-editor caret) where it is */
    it.addEventListener('pointerdown', (ev) => ev.preventDefault());
    it.addEventListener('click', () => chooseFamily(fam));
    famDrop.append(it);
  });
  const act = famDrop.children[famActive];
  if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
}
function openFamDrop(filter) {
  if (!famIn) return;
  if (!famDrop) {
    famDrop = el('div', { class: 'typog-fam-drop' });
    document.body.appendChild(famDrop);
  }
  const r = famIn.getBoundingClientRect();
  famDrop.style.left = Math.round(r.left) + 'px';
  famDrop.style.top = Math.round(r.bottom + 2) + 'px';
  famDrop.style.width = Math.max(140, Math.round(r.width)) + 'px';
  const spaceBelow = window.innerHeight - r.bottom - 8;
  famDrop.style.maxHeight = Math.max(80, Math.min(280, spaceBelow)) + 'px';
  renderFamDrop(filter);
}
function chooseFamily(fam) {
  closeFamDrop();
  if (famIn) famIn.value = fam;
  if (currentTS().fontFamily === fam) return; /* no change — avoid an empty history entry */
  apply({ fontFamily: fam }, 'Set Font');
}
function commitTypedFamily() {
  if (!famIn) return;
  const typed = famIn.value.trim();
  if (!typed) { refreshChar(); return; }
  const exact = AI.fonts.families.find(f => f.toLowerCase() === typed.toLowerCase());
  if (exact) { chooseFamily(exact); return; }
  const list = familyMatches(typed);
  if (famDrop && famActive >= 0 && famItems[famActive]) chooseFamily(famItems[famActive]);
  else if (list.length) chooseFamily(list[0]);
  else chooseFamily(typed); /* not in the list — still a valid CSS family */
}
/* dropdown follows the panel — close it when anything else scrolls or resizes */
document.addEventListener('scroll', (ev) => {
  if (famDrop && ev.target !== famDrop) closeFamDrop();
}, true);
window.addEventListener('resize', () => closeFamDrop());

function buildFamilyOptions() {
  /* font list changed — refresh the dropdown if it is open */
  if (famDrop && famIn) renderFamDrop(famIn.value);
}

function toggleBtn(title, icon, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: icon });
  b.addEventListener('click', onClick);
  return b;
}

function buildCharacter(body) {
  /* searchable font family + load-system-fonts */
  famIn = el('input', {
    type: 'text', class: 'ai-input typog-family', title: 'Font family — type to search',
    placeholder: 'Font family', spellcheck: 'false'
  });
  famIn.addEventListener('focus', () => {
    try { famIn.select(); } catch (e) { /* ignore */ }
    famActive = -1;
    openFamDrop(''); /* show the full list; typing filters it */
  });
  famIn.addEventListener('input', () => {
    famActive = 0;
    if (famDrop) renderFamDrop(famIn.value);
    else openFamDrop(famIn.value);
  });
  famIn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!famDrop) { openFamDrop(famIn.value); return; }
      if (!famItems.length) return;
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      famActive = (famActive + dir + famItems.length) % famItems.length;
      renderFamDrop(famIn.value);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitTypedFamily();
      famIn.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeFamDrop();
      refreshChar(); /* restore the displayed value */
      famIn.blur();
    } else if (e.key === 'Tab') {
      closeFamDrop();
    }
  });
  famIn.addEventListener('blur', () => {
    /* item clicks keep focus (pointerdown is prevented), so a blur means "done" */
    closeFamDrop();
    refreshChar();
  });
  const loadBtn = el('button', { class: 'ai-icon-btn', title: 'Load system fonts', html: ICON_LOADFONTS });
  loadBtn.addEventListener('click', () => {
    AI.fonts.loadLocal().then((ok) => {
      if (!ok) AI.ui.toast('Local font access is not available in this browser');
    });
  });
  body.append(el('div', { class: 'ai-row typog-row' }, famIn, loadBtn));

  /* style */
  styleSel = el('select', { class: 'ai-input typog-family', title: 'Font style' });
  for (const s of ['Regular', 'Bold', 'Italic', 'Bold Italic']) styleSel.append(el('option', { value: s }, s));
  styleSel.addEventListener('change', () =>
    apply(AI.util.clone(STYLE_MAP[styleSel.value] || STYLE_MAP.Regular), 'Font Style'));
  body.append(el('div', { class: 'ai-row typog-row' }, styleSel));

  /* size */
  sizeIn = AI.ui.numInput({
    label: 'Size', value: AI.typeDefaults.fontSize, min: 1, max: 1296, step: 1, unit: 'px', width: 48,
    onChange: (v, o) => apply({ fontSize: v }, 'Font Size', o && o.live)
  });
  body.append(el('div', { class: 'ai-row typog-row' }, sizeIn));

  /* leading */
  leadIn = AI.ui.numInput({
    label: 'Leading', value: AI.model.leading(AI.typeDefaults), min: 0.1, max: 5000, step: 1, unit: 'px', width: 48,
    onChange: (v, o) => apply({ leadingAuto: false, leading: v }, 'Leading', o && o.live)
  });
  leadAuto = el('input', { type: 'checkbox', class: 'ai-check', title: 'Auto leading (120%)' });
  leadAuto.addEventListener('change', () => {
    if (leadAuto.checked) apply({ leadingAuto: true }, 'Leading');
    else {
      const ts = currentTS();
      apply({ leadingAuto: false, leading: AI.model.leading(ts) }, 'Leading');
    }
  });
  body.append(el('div', { class: 'ai-row typog-row' }, leadIn, leadAuto, el('span', { class: 'ai-unit' }, 'Auto')));

  /* tracking */
  trackIn = AI.ui.numInput({
    label: 'Tracking', value: AI.typeDefaults.tracking || 0, min: -1000, max: 1000, step: 10, unit: '‰', width: 48,
    onChange: (v, o) => apply({ tracking: v }, 'Tracking', o && o.live)
  });
  body.append(el('div', { class: 'ai-row typog-row' }, trackIn));

  /* kerning (font metrics on/off) */
  kernChk = el('input', { type: 'checkbox', class: 'ai-check', title: 'Use the font’s kerning metrics' });
  kernChk.addEventListener('change', () => apply({ kerning: kernChk.checked }, 'Kerning'));
  body.append(el('label', { class: 'ai-row typog-row', style: { cursor: 'pointer' } },
    kernChk, el('span', { class: 'ai-unit' }, 'Metrics kerning')));

  /* baseline shift */
  baseIn = AI.ui.numInput({
    label: 'Baseline', value: AI.typeDefaults.baselineShift || 0, min: -1296, max: 1296, step: 1, unit: 'px', width: 48,
    onChange: (v, o) => apply({ baselineShift: v }, 'Baseline Shift', o && o.live)
  });
  body.append(el('div', { class: 'ai-row typog-row' }, baseIn));

  /* horizontal / vertical scale */
  hScaleIn = AI.ui.numInput({
    label: 'H Scale', value: AI.typeDefaults.horizontalScale || 100, min: 10, max: 500, step: 1, unit: '%', width: 40,
    onChange: (v, o) => apply({ horizontalScale: v }, 'Horizontal Scale', o && o.live)
  });
  vScaleIn = AI.ui.numInput({
    label: 'V Scale', value: AI.typeDefaults.verticalScale || 100, min: 10, max: 500, step: 1, unit: '%', width: 40,
    onChange: (v, o) => apply({ verticalScale: v }, 'Vertical Scale', o && o.live)
  });
  body.append(el('div', { class: 'ai-row typog-row' }, hScaleIn, vScaleIn));

  /* toggles */
  btnUnder = toggleBtn('Underline', ICON_UNDERLINE, () => apply({ underline: !currentTS().underline }, 'Underline'));
  btnStrike = toggleBtn('Strikethrough', ICON_STRIKE, () => apply({ strikethrough: !currentTS().strikethrough }, 'Strikethrough'));
  btnCaps = toggleBtn('All caps', ICON_CAPS, () =>
    apply({ textTransform: currentTS().textTransform === 'uppercase' ? 'none' : 'uppercase' }, 'Change Case'));
  body.append(el('div', { class: 'ai-row typog-row typog-toggles' }, btnUnder, btnStrike, btnCaps));

  setFamilyValue(AI.typeDefaults.fontFamily);
}

function refreshChar() {
  if (!famIn) return;
  const has = hasText();
  const ts = currentTS();
  setFamilyValue(ts.fontFamily);
  styleSel.value = styleNameOf(ts);
  sizeIn.setValue(ts.fontSize);
  leadAuto.checked = !!ts.leadingAuto;
  leadIn.setValue(AI.model.leading(ts));
  trackIn.setValue(ts.tracking || 0);
  kernChk.checked = ts.kerning !== false;
  baseIn.setValue(ts.baselineShift || 0);
  hScaleIn.setValue(ts.horizontalScale === undefined ? 100 : ts.horizontalScale);
  vScaleIn.setValue(ts.verticalScale === undefined ? 100 : ts.verticalScale);
  btnUnder.classList.toggle('active', !!ts.underline);
  btnStrike.classList.toggle('active', !!ts.strikethrough);
  btnCaps.classList.toggle('active', ts.textTransform === 'uppercase');

  famIn.disabled = !has;
  famIn.classList.toggle('typog-disabled', !has);
  styleSel.disabled = !has;
  leadAuto.disabled = !has;
  kernChk.disabled = !has;
  for (const w of [sizeIn, leadIn, trackIn, baseIn, hScaleIn, vScaleIn]) {
    w.classList.toggle('typog-disabled', !has);
    w.input.disabled = !has;
  }
  leadIn.input.disabled = !has || !!ts.leadingAuto;
  leadIn.classList.toggle('typog-disabled', !has || !!ts.leadingAuto);
  for (const b of [btnUnder, btnStrike, btnCaps]) {
    b.disabled = !has;
    b.classList.toggle('typog-disabled', !has);
  }
}

AI.on('fonts:changed', () => { buildFamilyOptions(); refreshChar(); });

AI.panels.register({
  id: 'character',
  title: 'Character',
  order: 400,
  build: buildCharacter,
  refresh: refreshChar,
  menuItems: () => [{
    label: 'Load System Fonts…',
    click: () => AI.fonts.loadLocal().then((ok) => {
      if (!ok) AI.ui.toast('Local font access is not available in this browser');
    })
  }]
});

/* ============================== Paragraph panel ============================== */
let alignBtns = null;
let indLIn = null, indRIn = null, indFIn = null, spBefIn = null, spAftIn = null;

function buildParagraph(body) {
  const mk = (mode, icon, title) => {
    const b = el('button', { class: 'ai-icon-btn', title, html: icon });
    b.addEventListener('click', () => apply({ align: mode }, 'Alignment'));
    b.dataset.mode = mode;
    return b;
  };
  alignBtns = [
    mk('left', ICON_AL_LEFT, 'Align left'),
    mk('center', ICON_AL_CENTER, 'Align center'),
    mk('right', ICON_AL_RIGHT, 'Align right')
  ];
  const row = el('div', { class: 'ai-row typog-row typog-toggles' });
  alignBtns.forEach(b => row.append(b));
  body.append(row);

  /* indents & paragraph spacing (rendered by the core text layout) */
  const num = (label, title, key, label2) => {
    const w = AI.ui.numInput({
      label, value: 0, min: -1000, max: 1000, step: 1, unit: 'px', width: 40,
      onChange: (v, o) => { const p = {}; p[key] = v; apply(p, label2, o && o.live); }
    });
    w.title = title;
    return w;
  };
  indLIn = num('Ind L', 'Left indent', 'indentLeft', 'Left Indent');
  indRIn = num('Ind R', 'Right indent', 'indentRight', 'Right Indent');
  indFIn = num('Ind 1st', 'First-line indent', 'indentFirst', 'First-Line Indent');
  spBefIn = num('Sp Bef', 'Space before paragraph', 'spaceBefore', 'Space Before');
  spAftIn = num('Sp Aft', 'Space after paragraph', 'spaceAfter', 'Space After');
  body.append(el('div', { class: 'ai-row typog-row' }, indLIn, indRIn));
  body.append(el('div', { class: 'ai-row typog-row' }, indFIn));
  body.append(el('div', { class: 'ai-row typog-row' }, spBefIn, spAftIn));
}

function refreshPara() {
  if (!alignBtns) return;
  const has = hasText();
  const ts = currentTS();
  for (const b of alignBtns) {
    b.classList.toggle('active', (ts.align || 'left') === b.dataset.mode);
    b.disabled = !has;
    b.classList.toggle('typog-disabled', !has);
  }
  indLIn.setValue(ts.indentLeft || 0);
  indRIn.setValue(ts.indentRight || 0);
  indFIn.setValue(ts.indentFirst || 0);
  spBefIn.setValue(ts.spaceBefore || 0);
  spAftIn.setValue(ts.spaceAfter || 0);
  for (const w of [indLIn, indRIn, indFIn, spBefIn, spAftIn]) {
    w.classList.toggle('typog-disabled', !has);
    w.input.disabled = !has;
  }
}

AI.panels.register({
  id: 'paragraph',
  title: 'Paragraph',
  order: 410,
  build: buildParagraph,
  refresh: refreshPara
});

})();
