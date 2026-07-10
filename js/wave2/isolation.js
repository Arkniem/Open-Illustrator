/* Adoby Illistrator — wave 2: Isolation Mode (js/wave2/isolation.js)
   Installs the AI.isolation surface consulted by core:
     { active, allows(node), isContainer(node), container(), enter(node), exit() } + exitAll()
   - Double-click with the Selection tool descends into groups one level at a time.
   - Everything outside the isolated container is dimmed and unclickable.
   - Escape / double-click on empty canvas exits one level; breadcrumb bar jumps levels.
   - New artwork lands inside the container (core routes AI.model.add through container()).
   Isolation is VIEW state: it never mutates the document and never commits history. */
(function () {
'use strict';

/* stack of isolated container ids, outermost first / current target last */
let stack = [];
let allowCache = null;      /* Set<id>: target + descendants + structural ancestors */
let savedControls = null;   /* controlbar children snapshot, restored on full exit */
let savedToolId = null;     /* tool that owned those controls */
let crumbsEl = null;
let crumbSig = '';
let styleEl = null;

const BODY_CLASS = 'ai-iso-active';
const DIM_OPACITY = '0.35';

const ICON_ISO =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
  '<path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3"/>' +
  '<rect x="5.5" y="5.5" width="5" height="5" rx="0.5"/></svg>';
const ICON_EXIT =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2">' +
  '<path d="M7 3H3v10h4"/><path d="M10 5l3 3-3 3"/><path d="M13 8H6.5"/></svg>';

/* ============================== helpers ============================== */
function targetId() { return stack.length ? stack[stack.length - 1] : null; }
function targetNode() { const id = targetId(); return id ? AI.model.byId(id) : null; }

function resolveNode(x) {
  if (!x) return null;
  const id = typeof x === 'string' ? x : x.id;
  return id ? AI.model.byId(id) : null;   /* must live in the document tree */
}

/* getParent chain, nearest first */
function ancestorsOf(node) {
  const out = [];
  let p = AI.model.getParent(node);
  while (p) { out.push(p); p = AI.model.getParent(p); }
  return out;
}

/* ============================== hit gate ============================== */
function buildAllowCache() {
  const set = new Set();
  const t = targetNode();
  if (!t) return set;
  AI.model.walk(n => { set.add(n.id); }, t);        /* the target + all descendants */
  for (const a of ancestorsOf(t)) set.add(a.id);    /* ancestors: structural chain only */
  return set;
}
function allows(node) {
  if (!stack.length) return true;                   /* inactive: no gating */
  if (!node || !node.id) return false;
  if (!allowCache) allowCache = buildAllowCache();
  return allowCache.has(node.id);
}
function isContainer(node) {
  return stack.length > 0 && !!node && node.id === targetId();
}
function container() { return targetNode(); }

/* ============================== enter / exit ============================== */
function enter(x) {
  const n = resolveNode(x);
  if (!n || !n.children) return;                    /* only container nodes (group / layer) */
  if (targetId() === n.id) return;
  const i = stack.indexOf(n.id);
  if (i >= 0) {
    stack.length = i + 1;                           /* climbing back out to an entered level */
  } else {
    /* keep only stack levels that are ancestors of the new container, then descend */
    const anc = new Set(ancestorsOf(n).map(a => a.id));
    for (let k = stack.length - 1; k >= 0; k--) if (!anc.has(stack[k])) stack.splice(k, 1);
    stack.push(n.id);
  }
  applyState();
}

function exit() {
  if (!stack.length) return;
  const leftId = stack.pop();
  applyState();
  /* Illustrator-style: the container you just left becomes the selection */
  const left = AI.model.byId(leftId);
  if (left && left.kind === 'group') AI.selection.set(left.id);
  else if (!stack.length) AI.selection.clear();
}

function exitAll(opts) {
  if (!stack.length) return;
  const outerId = stack[0];
  stack.length = 0;
  applyState();
  if (opts && opts.keepSelection) return;           /* internal: doc-restore path */
  const outer = AI.model.byId(outerId);
  if (outer && outer.kind === 'group') AI.selection.set(outer.id);
  else AI.selection.clear();
}

/* one choke point after any stack change */
function applyState() {
  allowCache = null;
  crumbSig = '';
  const act = stack.length > 0;
  ensureStyle();
  if (document.body) document.body.classList.toggle(BODY_CLASS, act);
  if (act) showCrumbs();
  else restoreControls();
  if (AI.canvas && AI.canvas.render) AI.canvas.render();   /* re-runs the dim decorator */
  if (AI.ui && AI.ui.hint) {
    AI.ui.hint(act ? 'Isolation Mode: Esc or double-click empty canvas exits a level.' : '');
  }
}

/* ============================== visuals: dim everything outside ============================== */
/* Dims (and pointer-events:none) every element at the TOPMOST level at which it is neither
   the target, an ancestor of it, nor inside the target: layers that don't contain the target
   are dimmed whole; inside each ancestor, every child off the target's chain is dimmed. */
function decorate(contentG) {
  if (!stack.length) return;                        /* cheap bail when inactive */
  const tid = targetId();
  const t = targetNode();
  if (!t) return;
  if (!allowCache) allowCache = buildAllowCache();
  const walk = (parentEl) => {
    const kids = parentEl.children;
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i];
      const id = el.dataset ? el.dataset.id : null;
      if (!id) continue;                            /* structural element — leave alone */
      if (id === tid) continue;                     /* isolated subtree stays live */
      if (allowCache.has(id)) { walk(el); continue; } /* ancestor of target: descend */
      el.style.opacity = DIM_OPACITY;               /* outside the isolation context */
      el.style.pointerEvents = 'none';              /* belt + braces with the hit gate */
    }
  };
  walk(contentG);
}

/* ============================== entry / exit interceptor ============================== */
/* dblclick with the Selection tool:
   - inside a group (below the current level)  -> isolate the outermost such group, select leaf
   - on dimmed artwork or empty canvas (active) -> exit one level
   - plain leaf dblclick                        -> fall through to the selection tool */
function intercept(phase, e, pt) {
  if (phase !== 'dblclick') return false;
  const act = stack.length > 0;
  const isSelect = AI.tools.activeId() === 'select';
  if (!act && !isSelect) return false;              /* cheap bail when feature is idle */

  const hit = AI.canvas.hit(pt, { deep: true });
  if (!hit || !hit.leaf) {
    if (act) { exit(); return true; }               /* empty canvas: out one level */
    return false;
  }
  if (!isSelect) return false;                      /* other tools keep artwork dblclicks */

  const leaf = hit.leaf;
  if (act && !allows(leaf)) { exit(); return true; } /* dblclick on dimmed artwork: step out */

  /* climb: group ancestors strictly below the current isolation container */
  const tid = targetId();
  const chain = [];
  let cur = AI.model.getParent(leaf);
  while (cur && cur.id !== tid && cur.kind === 'group') { chain.push(cur); cur = AI.model.getParent(cur); }
  if (!chain.length) return false;                  /* not in a (deeper) group — plain dblclick */

  enter(chain[chain.length - 1]);                   /* outermost group under the current level */
  AI.selection.set(leaf.id);
  return true;
}

/* ============================== breadcrumb bar ============================== */
function crumbChain() {
  const t = targetNode();
  if (!t) return [];
  const chain = ancestorsOf(t).reverse();           /* [layer, ..., parent] */
  chain.push(t);
  return chain;
}
function crumbName(n) {
  if (n.name && !/^</.test(n.name)) return n.name;
  return n.kind === 'group' ? 'Group' : (n.kind === 'layer' ? 'Layer' : (n.name || n.kind));
}
function crumbClick(id) {
  const n = AI.model.byId(id);
  if (!n || !stack.length) return;
  const i = stack.indexOf(id);
  if (i >= 0) { stack.length = i + 1; applyState(); }
  else if (n.kind === 'layer') exitAll();           /* root crumb never entered: leave isolation */
  else enter(n);                                    /* jump straight to that ancestor */
}
function buildCrumbs() {
  const el = AI.util.el;
  const wrap = el('div', { class: 'ai-iso-crumbs' });
  wrap.append(el('span', { class: 'ai-iso-ic', title: 'Isolation Mode', html: ICON_ISO }));
  const chain = crumbChain();
  chain.forEach((n, i) => {
    if (i) wrap.append(el('span', { class: 'ai-iso-sep' }, '›'));
    if (i === chain.length - 1) {
      wrap.append(el('span', { class: 'ai-iso-crumb ai-iso-current' }, crumbName(n)));
    } else {
      const id = n.id;
      const b = el('button', { class: 'ai-iso-crumb', type: 'button', title: 'Exit to ' + crumbName(n) }, crumbName(n));
      b.addEventListener('click', () => crumbClick(id));
      wrap.append(b);
    }
  });
  const xb = el('button', { class: 'ai-iso-exit', type: 'button', title: 'Exit Isolation Mode (Esc)', html: ICON_EXIT });
  xb.addEventListener('click', () => exitAll());
  wrap.append(xb);
  return wrap;
}
function showCrumbs() {
  const bar = AI.controlbar;
  if (!bar || !bar.el) return;                      /* chrome not built yet */
  const sig = crumbChain().map(n => n.id + ':' + (n.name || '')).join('|');
  if (sig === crumbSig && crumbsEl && bar.el.contains(crumbsEl)) return;
  if (savedControls === null) {                     /* snapshot once per isolation session */
    savedControls = Array.prototype.slice.call(bar.el.childNodes);
    savedToolId = AI.tools.activeId();
  }
  crumbSig = sig;
  crumbsEl = buildCrumbs();
  bar.set([crumbsEl]);
}
function restoreControls() {
  crumbsEl = null;
  crumbSig = '';
  const bar = AI.controlbar;
  if (bar && bar.el) {
    bar.clear();
    /* put the previous owner's controls back only if that tool is still active */
    if (savedControls && savedControls.length && AI.tools.activeId() === savedToolId) {
      for (const n of savedControls) bar.el.append(n);
    }
  }
  savedControls = null;
  savedToolId = null;
}

/* ============================== injected style (viewport accent border) ============================== */
function ensureStyle() {
  if (styleEl || !document.head) return;
  styleEl = document.createElement('style');
  styleEl.id = 'ai-iso-style';
  styleEl.textContent =
    'body.' + BODY_CLASS + ' .canvas-viewport{box-shadow:inset 0 0 0 1px var(--c-text-dim,#9a9a9a);}' +
    '.ai-iso-crumbs{display:flex;align-items:center;gap:1px;min-width:0;overflow:hidden;white-space:nowrap;}' +
    '.ai-iso-ic{display:inline-flex;align-items:center;color:var(--c-text-dim,#9a9a9a);margin-right:5px;flex:none;}' +
    '.ai-iso-ic svg,.ai-iso-exit svg{display:block;}' +
    '.ai-iso-crumb{background:none;border:none;padding:2px 5px;border-radius:3px;font:inherit;font-size:12px;' +
      'color:var(--c-text-dim,#9a9a9a);max-width:160px;overflow:hidden;text-overflow:ellipsis;}' +
    'button.ai-iso-crumb{cursor:pointer;}' +
    'button.ai-iso-crumb:hover{background:var(--c-hover,rgba(127,127,127,0.25));color:var(--c-text,#d6d6d6);}' +
    '.ai-iso-crumb.ai-iso-current{color:var(--c-text,#d6d6d6);font-weight:600;}' +
    '.ai-iso-sep{color:var(--c-text-dim,#9a9a9a);flex:none;}' +
    '.ai-iso-exit{background:none;border:none;cursor:pointer;display:inline-flex;align-items:center;' +
      'padding:2px 4px;border-radius:3px;margin-left:6px;color:var(--c-text-dim,#9a9a9a);flex:none;}' +
    '.ai-iso-exit:hover{background:var(--c-hover,rgba(127,127,127,0.25));color:var(--c-text,#d6d6d6);}';
  document.head.append(styleEl);
}

/* ============================== wiring ============================== */
/* Escape exits one level — capture phase so it wins over tool/menu handling while active. */
document.addEventListener('keydown', (e) => {
  if (!stack.length || e.key !== 'Escape') return;                       /* cheap bail */
  if (AI.isEditingTarget && AI.isEditingTarget(e.target)) return;        /* typing text */
  if (document.querySelector('.dlg-overlay, .menu-popup, .menubar-wrap.open')) return; /* dialogs/menus own Esc */
  e.preventDefault();
  e.stopPropagation();
  exit();
}, true);

/* doc restore/undo can delete isolated containers — prune vanished levels, exit if gone */
AI.on('doc:changed', () => {
  if (!stack.length) return;                        /* cheap when idle */
  allowCache = null;
  let changed = false;
  for (let i = stack.length - 1; i >= 0; i--) {
    if (!AI.model.byId(stack[i])) { stack.splice(i, 1); changed = true; }
  }
  if (changed) applyState();                        /* handles full auto-exit too */
  else showCrumbs();                                /* keep names/ancestry fresh (no-op if same) */
});

/* tools that repopulate the control bar must not hide the breadcrumbs while isolated */
AI.on('tool:changed', () => { if (stack.length) { crumbSig = ''; showCrumbs(); } });

if (AI.canvas && AI.canvas.interceptors) AI.canvas.interceptors.push(intercept);
if (AI.canvas && AI.canvas.decorators) AI.canvas.decorators.push(decorate);

AI.commands.register({
  id: 'select.exitIsolation',
  title: 'Exit Isolation Mode',
  menu: 'Select', order: 400,
  enabled: () => stack.length > 0,
  run: () => exitAll()
});

/* ============================== public surface (consumed by core + other modules) ============================== */
AI.isolation = {
  get active() { return stack.length > 0; },
  allows,
  isContainer,
  container,
  enter,        /* generic: any group/layer node — symbols/patterns editors call this too */
  exit,
  exitAll
};

})();
