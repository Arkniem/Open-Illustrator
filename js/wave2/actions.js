/* Adoby Illistrator — wave 2: Actions (macro recorder + player) and Scripting.
   Owns: AI.actions, the 'actions' panel (order 650), File > Scripts commands.

   Recorder design: AI.commands.run, AI.tools.activate, AI.model.setStyle,
   AI.model.setTextStyle and AI.commit are wrapped ONCE at load and never restored.
   The wrappers are permanently installed but inert — their first line is a single
   `if (!hot)` check that forwards straight to the original, so there is zero
   meaningful overhead while nothing is recording or playing.

   Steps are JSON-safe: {kind:'command',id} | {kind:'tool',id} |
   {kind:'style'|'textStyle', patch} | {kind:'commit', label} | {kind:'builtin', fn}.
   Actions persist in doc.meta.actions AND a localStorage mirror 'adoby.actions'
   (unioned on load / whenever the document object is replaced). */
(function () {
'use strict';

if (AI.actions) return; /* never install twice */

const el = AI.util.el;
const clone = AI.util.clone;
const LS_KEY = 'adoby.actions';
const MAX_STEPS = 5000;

/* ============================== module styles ============================== */
document.head.append(el('style', {},
  '.acts-toolbar { display: flex; gap: 4px; align-items: center; margin-bottom: 6px; }' +
  '.acts-toolbar .ai-icon-btn:disabled { opacity: .35; pointer-events: none; }' +
  '.acts-rec-on { color: #e04f4f !important; }' +
  '.acts-status { display: none; align-items: center; gap: 6px; margin: 0 0 6px;' +
  '  color: var(--c-text-dim); font-size: 10px; }' +
  '.acts-status.on { display: flex; }' +
  '.acts-dot { width: 8px; height: 8px; border-radius: 50%; background: #e04f4f; flex: none;' +
  '  animation: acts-blink 1s ease-in-out infinite; }' +
  '@keyframes acts-blink { 50% { opacity: .25; } }' +
  '.acts-list { max-height: 190px; overflow-y: auto; }' +
  '.acts-list .row-item { cursor: pointer; }' +
  '.acts-name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
  '.acts-steps { color: var(--c-text-dim); font-size: 10px; flex: none; }' +
  '.acts-empty { color: var(--c-text-dim); font-size: 10px; padding: 4px 2px; }' +
  '.acts-warn { border: 1px solid rgba(224,79,79,.55); background: rgba(224,79,79,.12);' +
  '  color: var(--c-text); border-radius: 3px; padding: 8px; margin-bottom: 8px;' +
  '  font-size: 11px; line-height: 1.45; }' +
  '.acts-script-meta { color: var(--c-text-dim); font-size: 10px; margin-bottom: 4px; }' +
  '.acts-script-preview { max-height: 260px; overflow: auto; white-space: pre;' +
  '  background: rgba(0,0,0,.25); border: 1px solid var(--c-border-lt); border-radius: 3px;' +
  '  padding: 8px; margin: 0; font-family: Consolas, monospace; font-size: 10px; line-height: 1.45; }'
));

/* ============================== recorder state ============================== */
/* hot bitmask: 0 = idle (wrappers pass straight through), 1 = recording, 2 = playing */
let hot = 0;
let suppress = 0;                 /* >0 while inside a recorded top-level call */
const rec = { steps: [], overflow: false };

/* ============================== permanent wrappers ============================== */
const origCmdRun = AI.commands.run;
const origToolActivate = AI.tools.activate;
const origSetStyle = AI.model.setStyle;
const origSetTextStyle = AI.model.setTextStyle;
const origCommit = AI.commit;

AI.commands.run = function (...args) {
  if (!hot) return origCmdRun.apply(this, args);
  suppress++;
  let ok = false;
  try { ok = origCmdRun.apply(this, args); } finally { suppress--; }
  /* record the top-level command only (its internal commits/styles are suppressed) */
  if (ok && (hot & 1) && !suppress) pushStep({ kind: 'command', id: args[0] });
  return ok;
};

AI.tools.activate = function (id) {
  if (!hot) return origToolActivate.call(this, id);
  suppress++;
  let ok = false;
  try { ok = origToolActivate.call(this, id); } finally { suppress--; }
  if (ok && (hot & 1) && !suppress) pushStep({ kind: 'tool', id });
  return ok;
};

AI.model.setStyle = function (nodes, patch) {
  if (!hot) return origSetStyle(nodes, patch);
  /* the original recurses through AI.model.setStyle for children — suppress those */
  if ((hot & 1) && !suppress && patch) recordPatch('style', patch);
  suppress++;
  try { return origSetStyle(nodes, patch); } finally { suppress--; }
};

AI.model.setTextStyle = function (nodes, patch) {
  if (!hot) return origSetTextStyle(nodes, patch);
  if ((hot & 1) && !suppress && patch) recordPatch('textStyle', patch);
  suppress++;
  try { return origSetTextStyle(nodes, patch); } finally { suppress--; }
};

/* recording must never break the caller — skip patches that fail to clone */
function recordPatch(kind, patch) {
  let copy = null;
  try { copy = clone(patch); } catch (err) { return; }
  pushStep({ kind, patch: copy });
}

AI.commit = function (label) {
  if (!hot) return origCommit(label);
  if (hot & 2) return undefined;  /* playback commits exactly once, at the end */
  const r = origCommit(label);
  if ((hot & 1) && !suppress) pushStep({ kind: 'commit', label: label || 'Edit' });
  return r;
};

/* ============================== step capture ============================== */
function pushStep(step) {
  const steps = rec.steps;
  if (steps.length >= MAX_STEPS) {
    if (!rec.overflow) {
      rec.overflow = true;
      AI.ui.toast('Action recording is very long — further steps are ignored', 4000);
    }
    return;
  }
  const last = steps[steps.length - 1];
  if (last && last.kind === step.kind) {
    /* coalesce bursts (live drags fire setStyle per pointermove) */
    if (step.kind === 'style' || step.kind === 'textStyle') {
      Object.assign(last.patch, step.patch);
      updateStatus();
      return;
    }
    if (step.kind === 'tool' && last.id === step.id) return;
    if (step.kind === 'commit' && last.label === step.label) return;
  }
  steps.push(step);
  updateStatus();
}

function startRecording() {
  if (hot) return false;          /* already recording or playing */
  rec.steps = [];
  rec.overflow = false;
  hot |= 1;
  AI.ui.hint('Recording action — commands, tool switches and style edits are captured. Press ■ in the Actions panel to stop.');
  renderAll();
  return true;
}

/* Stops recording; prompts for a name. Resolves the saved action (clone) or null. */
function stopRecording() {
  if (!(hot & 1)) return Promise.resolve(null);
  hot &= ~1;
  const steps = rec.steps;
  rec.steps = [];
  AI.ui.hint('');
  renderAll();
  if (!steps.length) {
    AI.ui.toast('Nothing was recorded');
    return Promise.resolve(null);
  }
  return AI.ui.prompt('Save Action', [
    { key: 'name', label: 'Name', type: 'text', value: 'Action ' + (actions.length + 1) }
  ], { okLabel: 'Save' }).then((vals) => {
    const name = vals && String(vals.name || '').trim();
    if (!name) { AI.ui.toast('Recording discarded'); return null; }
    const action = { id: AI.model.uid(), name, steps };
    actions.push(action);
    selectedId = action.id;
    persist();
    renderAll();
    AI.ui.toast('Action "' + name + '" saved (' + steps.length + ' step' + (steps.length === 1 ? '' : 's') + ')');
    return clone(action);
  });
}

/* ============================== playback ============================== */
const selNodes = () => AI.selection.get().filter(n => n && n.kind !== 'layer');

function playSteps(steps) {
  for (const step of steps || []) {
    if (!step) continue;
    switch (step.kind) {
      case 'command':
        origCmdRun.call(AI.commands, step.id);
        break;
      case 'tool':
        origToolActivate.call(AI.tools, step.id);
        break;
      case 'style': {
        const nodes = selNodes();
        if (nodes.length) origSetStyle(nodes, clone(step.patch));
        break;
      }
      case 'textStyle': {
        const nodes = selNodes();
        if (nodes.length) origSetTextStyle(nodes, clone(step.patch));
        break;
      }
      case 'builtin': {
        const b = BUILTINS[step.fn];
        if (b) b.run();
        break;
      }
      case 'commit':
        break; /* step boundary only — playback commits once at the end */
    }
  }
}

/* Play a whole action as ONE history entry ('Play Action: name'). */
function play(action) {
  if (!action || !Array.isArray(action.steps)) return false;
  if (hot & 1) { AI.ui.toast('Stop recording before playing an action'); return false; }
  if (hot & 2) return false;      /* no re-entrant playback */
  hot |= 2;
  try {
    playSteps(action.steps);
  } catch (err) {
    console.error('[actions] playback of "' + action.name + '" failed', err);
    AI.ui.toast('Action failed: ' + err.message, 4000);
  } finally {
    hot &= ~2;
    origCommit('Play Action: ' + action.name);
  }
  return true;
}

/* Batch playback: N repeats, or once per selected object (selection is set to
   each object in turn, re-fetched by id each pass). One final commit. */
function batch(action, mode, times) {
  if (!action) return;
  if (hot & 1) { AI.ui.toast('Stop recording before batch playback'); return; }
  if (hot & 2) return;
  let label = 'Batch: ' + action.name;
  hot |= 2;
  try {
    if (mode === 'each') {
      const ids = selNodes().map(n => n.id);
      if (!ids.length) {
        AI.ui.toast('Batch: select at least one object first');
      } else {
        for (const id of ids) {
          const n = AI.model.byId(id);   /* re-fetch — earlier passes may have removed it */
          if (!n) continue;
          AI.selection.set(n);
          playSteps(action.steps);
        }
        const alive = ids.filter(id => AI.model.byId(id));
        if (alive.length) AI.selection.set(alive);
        label += ' (per object)';
      }
    } else {
      const t = Math.max(1, Math.min(500, Math.round(times || 1)));
      for (let i = 0; i < t; i++) playSteps(action.steps);
      label += ' ×' + t;
    }
  } catch (err) {
    console.error('[actions] batch failed', err);
    AI.ui.toast('Batch failed: ' + err.message, 4000);
  } finally {
    hot &= ~2;
    origCommit(label);
  }
}

/* ============================== built-in scripted steps ============================== */
/* Deterministic pseudo-random per API-WAVE2 — NEVER Math.random for geometry/colors. */
const fract = (x) => x - Math.floor(x);
const seeded = (i, salt) => fract(Math.sin((i + 1) * (salt || 12.9898)) * 43758.5453);

function builtinRotateCopies() {
  const nodes = selNodes();
  if (!nodes.length) { AI.ui.hint('Rotate Copies: select one or more objects first'); return; }
  const b = AI.selection.bounds();
  if (!b) return;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const all = nodes.slice();
  /* 11 rotated duplicates + the original = 12 objects in a full circle */
  for (let i = 1; i <= 11; i++) {
    const clones = AI.model.duplicate(nodes);
    AI.model.applyMatrix(clones, AI.geom.rotation(30 * i, cx, cy));
    all.push(...clones);
  }
  AI.selection.set(all);
}

function builtinRandomFills() {
  const leaves = [];
  const collect = (n) => {
    if (!n || n.kind === 'layer') return;
    if (n.children) { n.children.forEach(collect); return; }
    if ((n.kind === 'path' || n.kind === 'text') && n.style) leaves.push(n);
  };
  selNodes().forEach(collect);
  if (!leaves.length) { AI.ui.hint('Random Fill Colors: select paths or text first'); return; }
  leaves.forEach((n, i) => {
    const h = seeded(i) * 360;
    const t = seeded(i, 78.233);
    const rgb = AI.color.hsvToRgb(h, 0.55 + 0.35 * t, 0.95 - 0.3 * t);
    origSetStyle(n, { fill: { type: 'color', color: AI.color.toHex(rgb.r, rgb.g, rgb.b), alpha: 1 } });
  });
}

function builtinStaircase() {
  const nodes = selNodes();
  if (!nodes.length) { AI.ui.hint('Staircase Duplicate: select one or more objects first'); return; }
  const b = AI.selection.bounds();
  if (!b) return;
  const dx = Math.max(12, b.w * 0.22), dy = Math.max(12, b.h * 0.22);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const all = nodes.slice();
  for (let i = 1; i <= 5; i++) {
    const clones = AI.model.duplicate(nodes);
    const s = Math.pow(0.88, i);
    const m = AI.geom.mul(AI.geom.translation(dx * i, dy * i), AI.geom.scaling(s, s, cx, cy));
    AI.model.applyMatrix(clones, m);
    all.push(...clones);
  }
  AI.selection.set(all);
}

const BUILTINS = {
  rotateCopies: { name: 'Rotate Copies ×12', run: builtinRotateCopies },
  randomFills: { name: 'Random Fill Colors', run: builtinRandomFills },
  staircase: { name: 'Staircase Duplicate', run: builtinStaircase }
};

/* ============================== persistence ============================== */
let actions = [];
let selectedId = null;
let ready = false;
let lastWritten = null;           /* the exact array we last wrote into doc.meta */
const tombstones = new Set();     /* deleted this session — never resurrect via union */

const validAction = (a) => !!a && typeof a.id === 'string' && typeof a.name === 'string' && Array.isArray(a.steps);

const seedActions = () => [
  { id: 'act.builtin.rotateCopies', name: BUILTINS.rotateCopies.name, steps: [{ kind: 'builtin', fn: 'rotateCopies' }] },
  { id: 'act.builtin.randomFills', name: BUILTINS.randomFills.name, steps: [{ kind: 'builtin', fn: 'randomFills' }] },
  { id: 'act.builtin.staircase', name: BUILTINS.staircase.name, steps: [{ kind: 'builtin', fn: 'staircase' }] }
];

function persist() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(actions)); } catch (err) { /* storage unavailable */ }
  if (AI.doc) {
    if (!AI.doc.meta) AI.doc.meta = {};
    AI.doc.meta.actions = clone(actions);
    lastWritten = AI.doc.meta.actions;
  }
}

function unionFromDoc() {
  const docActs = AI.doc && AI.doc.meta && AI.doc.meta.actions;
  if (!Array.isArray(docActs)) return;
  for (const a of docActs) {
    if (!validAction(a) || tombstones.has(a.id)) continue;
    if (!actions.some(x => x.id === a.id)) actions.push(clone(a));
  }
}

function loadActions() {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (err) { stored = null; }
  /* built-ins are seeded only on the very first run (no mirror key yet);
     an existing (even empty) mirror is respected so deletions stick */
  actions = Array.isArray(stored) ? stored.filter(validAction) : seedActions();
  unionFromDoc();
  persist();
}

function removeAction(id) {
  const i = actions.findIndex(a => a.id === id);
  if (i < 0) return false;
  const gone = actions.splice(i, 1)[0];
  tombstones.add(id);
  if (selectedId === id) selectedId = null;
  persist();
  renderAll();
  AI.ui.toast('Deleted action "' + gone.name + '"');
  return true;
}

const findAction = (idOrName) =>
  actions.find(a => a.id === idOrName) || actions.find(a => a.name === idOrName) || null;

AI.on('app:ready', () => {
  loadActions();
  ready = true;
  renderAll();
});

/* Re-sync when the document OBJECT is replaced (open / new / undo / redo).
   Per-mutation doc:changed events bail on a single reference comparison. */
AI.on('doc:changed', () => {
  if (!ready || !AI.doc) return;
  const cur = AI.doc.meta && AI.doc.meta.actions;
  if (cur === lastWritten) return;
  unionFromDoc();
  persist();
});

/* ============================== panel ============================== */
let listEl = null, statusWrap = null, statusText = null;
let btnRecord = null, btnPlay = null, btnBatch = null, btnDelete = null;

function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor"' +
    ' stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
const IC_RECORD = '<circle cx="8" cy="8" r="4.2" fill="currentColor" stroke="none"/>';
const IC_STOP = '<rect x="4.6" y="4.6" width="6.8" height="6.8" fill="currentColor" stroke="none"/>';
const IC_PLAY = '<path d="M5.4 3.5l7 4.5-7 4.5z" fill="currentColor" stroke="none"/>';
const IC_BATCH = '<rect x="2.5" y="2.5" width="8" height="8"/><path d="M6 13.5h7.5V6"/>';
const IC_TRASH = '<path d="M3.2 4.8h9.6M6.6 4.8V3.2h2.8v1.6M4.8 4.8l.5 8.8h5.4l.5-8.8M6.9 7.4v3.8M9.1 7.4v3.8"/>';

function iconBtn(title, inner, onClick) {
  const b = el('button', { class: 'ai-icon-btn', title, html: icon(inner) });
  b.addEventListener('click', onClick);
  return b;
}

function describeStep(s) {
  switch (s.kind) {
    case 'command': return 'Command: ' + (AI.commands.has(s.id) ? AI.commands.title(s.id) : s.id);
    case 'tool': { const t = AI.tools.get(s.id); return 'Tool: ' + (t ? t.name : s.id); }
    case 'style': return 'Style: ' + Object.keys(s.patch || {}).join(', ');
    case 'textStyle': return 'Text style: ' + Object.keys(s.patch || {}).join(', ');
    case 'builtin': { const b = BUILTINS[s.fn]; return 'Built-in: ' + (b ? b.name : s.fn); }
    case 'commit': return '— ' + (s.label || 'Edit');
    default: return String(s.kind);
  }
}

function renderList() {
  if (!listEl) return;
  listEl.textContent = '';
  if (!actions.length) {
    listEl.append(el('div', { class: 'acts-empty' },
      'No actions yet. Press ●, edit the artwork, then ■ to save a replayable action.'));
    return;
  }
  for (const a of actions) {
    const tip = a.steps.slice(0, 14).map(describeStep).join('\n') + (a.steps.length > 14 ? '\n…' : '');
    const row = el('div', { class: 'row-item' + (a.id === selectedId ? ' selected' : ''), title: tip },
      el('span', { class: 'acts-name' }, a.name),
      el('span', { class: 'acts-steps' }, a.steps.length + ' step' + (a.steps.length === 1 ? '' : 's'))
    );
    row.addEventListener('click', () => { selectedId = a.id; renderList(); updateButtons(); });
    row.addEventListener('dblclick', () => {
      selectedId = a.id;
      const cur = findAction(a.id);
      if (cur) play(cur);
    });
    listEl.append(row);
  }
}

function updateButtons() {
  if (!btnRecord) return;
  const recording = !!(hot & 1);
  btnRecord.innerHTML = icon(recording ? IC_STOP : IC_RECORD);
  btnRecord.classList.toggle('acts-rec-on', recording);
  btnRecord.title = recording ? 'Stop recording (prompts for a name)' : 'Record a new action';
  const has = !!(selectedId && actions.some(a => a.id === selectedId));
  btnPlay.disabled = recording || !has;
  btnBatch.disabled = recording || !has;
  btnDelete.disabled = recording || !has;
}

function updateStatus() {
  if (!statusWrap) return;
  const recording = !!(hot & 1);
  statusWrap.classList.toggle('on', recording);
  if (recording) {
    statusText.textContent = 'Recording — ' + rec.steps.length + ' step' + (rec.steps.length === 1 ? '' : 's');
  }
}

function renderAll() { renderList(); updateButtons(); updateStatus(); }

function batchDialog() {
  const a = actions.find(x => x.id === selectedId);
  if (!a) { AI.ui.toast('Select an action to batch-play'); return; }
  AI.ui.prompt('Batch Play: ' + a.name, [
    {
      key: 'mode', label: 'Mode', type: 'select', value: 'times',
      options: [
        { value: 'times', label: 'Play N times' },
        { value: 'each', label: 'Once per selected object' }
      ]
    },
    { key: 'times', label: 'Times', type: 'number', value: 5, min: 1, max: 500, step: 1 }
  ], { okLabel: 'Play' }).then((vals) => {
    if (!vals) return;
    const cur = findAction(a.id);
    if (cur) batch(cur, vals.mode, vals.times);
  });
}

AI.panels.register({
  id: 'actions', title: 'Actions', order: 650, open: false,
  build(body) {
    btnRecord = iconBtn('Record a new action', IC_RECORD, () => {
      if (hot & 1) stopRecording();
      else startRecording();
    });
    btnPlay = iconBtn('Play selected action on the current selection', IC_PLAY, () => {
      const a = actions.find(x => x.id === selectedId);
      if (!a) { AI.ui.toast('Select an action to play'); return; }
      play(a);
    });
    btnBatch = iconBtn('Batch… (repeat N times or once per selected object)', IC_BATCH, batchDialog);
    btnDelete = iconBtn('Delete selected action', IC_TRASH, () => {
      const a = actions.find(x => x.id === selectedId);
      if (!a) { AI.ui.toast('Select an action to delete'); return; }
      AI.ui.dialog({
        title: 'Delete Action', width: 280,
        body: el('div', {}, 'Delete action "' + a.name + '"? This cannot be undone.'),
        buttons: [
          { label: 'Cancel' },
          { label: 'Delete', primary: true, onClick: () => { removeAction(a.id); } }
        ]
      });
    });
    const bar = el('div', { class: 'acts-toolbar' },
      btnRecord, btnPlay, btnBatch, el('span', { style: { flex: '1 1 auto' } }), btnDelete);
    statusText = el('span', {}, '');
    statusWrap = el('div', { class: 'acts-status' }, el('span', { class: 'acts-dot' }), statusText);
    listEl = el('div', { class: 'row-list acts-list' });
    body.append(bar, statusWrap, listEl);
    renderAll();
  },
  refresh() { renderAll(); },
  menuItems: () => [
    { label: 'Start Recording', disabled: !!hot, click: () => { startRecording(); } },
    { label: 'Stop Recording', disabled: !(hot & 1), click: () => { stopRecording(); } },
    null,
    {
      label: 'Restore Built-in Actions',
      click: () => {
        for (const s of seedActions()) {
          tombstones.delete(s.id);
          if (!actions.some(a => a.id === s.id)) actions.push(s);
        }
        persist();
        renderAll();
        AI.ui.toast('Built-in actions restored');
      }
    }
  ]
});

/* ============================== scripting ============================== */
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

function runScriptFlow() {
  pickFile('.js,text/javascript,application/javascript', (file) => {
    file.text()
      .then(code => showScriptPreview(file.name, String(code)))
      .catch(err => AI.ui.toast('Could not read file: ' + err.message, 4000));
  });
}

function showScriptPreview(name, code) {
  const lines = code.split('\n');
  const shown = lines.slice(0, 60).join('\n');
  const more = lines.length - 60;
  const body = el('div', {},
    el('div', { class: 'acts-warn' },
      'Warning: this script gets FULL access to the document and the whole editor. It runs as ' +
      'new Function("AI", code) with window.AI and can modify or delete artwork, saved actions ' +
      'and local storage. Only run scripts you trust.'),
    el('div', { class: 'acts-script-meta' }, name + ' — ' + lines.length + ' line' + (lines.length === 1 ? '' : 's')),
    el('pre', { class: 'acts-script-preview' },
      shown + (more > 0 ? '\n\n… ' + more + ' more line' + (more === 1 ? '' : 's') + ' not shown' : ''))
  );
  AI.ui.dialog({
    title: 'Run Script', width: 560, body,
    buttons: [
      { label: 'Cancel' },
      { label: 'Run Script', primary: true, onClick: () => { execScript(code, name); } }
    ]
  });
}

function execScript(code, name) {
  let err = null;
  try {
    (new Function('AI', code))(window.AI);
  } catch (e) {
    err = e;
    console.error('[actions] script "' + name + '" failed', e);
  }
  /* commit either way — a partially-run script must still be undoable in one step */
  AI.commit('Script');
  if (err) AI.ui.toast('Script error: ' + err.message, 5000);
  else AI.ui.toast('Script "' + name + '" finished');
}

/* sample scripts — same code the built-in actions use, executed directly */
function runSample(key) {
  const b = BUILTINS[key];
  if (!b) return;
  try {
    b.run();
  } catch (err) {
    console.error('[actions] sample script failed', err);
    AI.ui.toast('Script error: ' + err.message, 4000);
    AI.commit('Script: ' + b.name);
    return;
  }
  AI.commit('Script: ' + b.name);
}

const hasSel = () => !AI.selection.isEmpty();
AI.commands.registerAll([
  { id: 'file.scripts.run', title: 'Run Script…', menu: 'File/Scripts', order: 700, run: runScriptFlow },
  {
    id: 'file.scripts.samples.rotateCopies', title: BUILTINS.rotateCopies.name,
    menu: 'File/Scripts/Samples', order: 710, enabled: hasSel, run: () => runSample('rotateCopies')
  },
  {
    id: 'file.scripts.samples.randomFills', title: BUILTINS.randomFills.name,
    menu: 'File/Scripts/Samples', order: 711, enabled: hasSel, run: () => runSample('randomFills')
  },
  {
    id: 'file.scripts.samples.staircase', title: BUILTINS.staircase.name,
    menu: 'File/Scripts/Samples', order: 712, enabled: hasSel, run: () => runSample('staircase')
  }
]);

/* ============================== public API ============================== */
AI.actions = {
  /* list() -> cloned [{id,name,steps}] */
  list: () => actions.map(a => clone(a)),
  get: (idOrName) => { const a = findAction(idOrName); return a ? clone(a) : null; },
  /* run(idOrName) -> bool; plays on the current selection, one commit */
  run(idOrName) {
    const a = findAction(idOrName);
    return a ? play(a) : false;
  },
  record: startRecording,           /* -> bool */
  stop: stopRecording,              /* -> Promise<action|null> (prompts for name) */
  remove: removeAction,             /* -> bool */
  isRecording: () => !!(hot & 1),
  isPlaying: () => !!(hot & 2),
  builtins: () => Object.keys(BUILTINS)
};

})();
