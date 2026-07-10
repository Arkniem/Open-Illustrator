/* Adoby Illistrator — UI framework: menubar, toolbar (+flyouts), panel dock,
   control bar, status bar, dialogs, context menus, color picker, inputs. */
(function () {
'use strict';
const U = AI.ui = {};
const el = (...a) => AI.util.el(...a);

let root, menubarEl, controlbarEl, toolbarEl, dockEl, statusEl, hintEl, zoomSel, toolNameEl;
let inited = false;

/* registries are data until init() builds the chrome */
const panelDefs = new Map();
const panelEls = new Map();

/* ============================== init ============================== */
U.init = function (container) {
  root = container;
  menubarEl = root.querySelector('.menubar');
  controlbarEl = root.querySelector('.controlbar');
  toolbarEl = root.querySelector('.toolbar');
  dockEl = root.querySelector('.dock');
  statusEl = root.querySelector('.statusbar');
  inited = true;

  buildMenubar();
  buildToolbar();
  buildDock();
  buildStatusbar();
  buildControlbar();

  AI.on('commands:changed', AI.util.debounce(buildMenubar, 50));
  AI.on('tools:changed', AI.util.debounce(buildToolbar, 50));
  AI.on('tool:changed', () => { markActiveTool(); updateToolName(); });
  AI.on('view:changed', updateZoomSel);
  AI.on('color:changed', drawPaintProxy);
  AI.on('selection:changed', () => { drawPaintProxy(); refreshPanels(); });
  AI.on('doc:changed', refreshPanels);
  AI.on('history:changed', refreshPanels);
};

const refreshPanels = AI.util.debounce(() => {
  if (!inited) return;
  for (const [id, def] of panelDefs) {
    const p = panelEls.get(id);
    if (!p || p.wrap.classList.contains('hidden') || p.wrap.classList.contains('collapsed')) continue;
    if (def.refresh) { try { def.refresh(); } catch (err) { console.error('[AI] panel ' + id + ' refresh failed', err); } }
  }
}, 30);
U.refreshPanels = refreshPanels;

/* ============================== menubar ============================== */
const TOP_MENUS = ['File', 'Edit', 'Object', 'Type', 'Select', 'Effect', 'View', 'Window', 'Help'];
let openMenu = null;

function menuTree() {
  /* menu is a CONTAINER path: 'Object/Path' puts the command (labelled by its title)
     inside Object > Path. Every segment after the first is a submenu. */
  const tree = new Map();
  for (const name of TOP_MENUS) tree.set(name, { items: [], subs: new Map() });
  for (const c of AI.commands.all()) {
    if (!c.menu) continue;
    const parts = c.menu.split('/');
    const top = parts[0];
    if (!tree.has(top)) tree.set(top, { items: [], subs: new Map() });
    let node = tree.get(top);
    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i];
      const ord = c.order === undefined ? 500 : c.order;
      if (!node.subs.has(seg)) node.subs.set(seg, { items: [], subs: new Map(), order: ord });
      else node.subs.get(seg).order = Math.min(node.subs.get(seg).order, ord);
      node = node.subs.get(seg);
    }
    node.items.push(c);
  }
  return tree;
}

function buildMenuList(container, node) {
  const entries = [];
  for (const c of node.items) entries.push({ kind: 'cmd', order: c.order === undefined ? 500 : c.order, c });
  for (const [name, sub] of node.subs) entries.push({ kind: 'sub', order: sub.order === undefined ? 500 : sub.order, name, sub });
  entries.sort((a, b) => a.order - b.order);
  let lastBucket = null;
  for (const ent of entries) {
    const bucket = Math.floor(ent.order / 100);
    if (lastBucket !== null && bucket !== lastBucket) container.append(el('div', { class: 'menu-sep' }));
    lastBucket = bucket;
    if (ent.kind === 'cmd') {
      const c = ent.c;
      const enabled = c.enabled ? !!safeCall(c.enabled) : true;
      const checked = c.checked ? !!safeCall(c.checked) : false;
      const item = el('div', { class: 'menu-item' + (enabled ? '' : ' disabled') },
        el('span', { class: 'menu-check' }, checked ? '✓' : ''),
        el('span', { class: 'menu-label' }, typeof c.title === 'function' ? safeCall(c.title) || c.id : c.title),
        el('span', { class: 'menu-accel' }, c.accel ? (Array.isArray(c.accel) ? c.accel[0] : c.accel) : '')
      );
      if (enabled) item.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); AI.commands.run(c.id); });
      container.append(item);
    } else {
      const item = el('div', { class: 'menu-item has-sub' },
        el('span', { class: 'menu-check' }),
        el('span', { class: 'menu-label' }, ent.name),
        el('span', { class: 'menu-arrow' }, '›')
      );
      const subEl = el('div', { class: 'menu-popup submenu' });
      buildMenuList(subEl, ent.sub);
      item.append(subEl);
      container.append(item);
    }
  }
}
function safeCall(fn) { try { return fn(); } catch (e) { console.error(e); return undefined; } }

function buildMenubar() {
  if (!inited) return;
  menubarEl.textContent = '';
  const tree = menuTree();
  for (const name of TOP_MENUS) {
    const node = tree.get(name);
    if (!node || (!node.items.length && !node.subs.size)) continue;
    const btn = el('div', { class: 'menubar-item' }, name);
    const popup = el('div', { class: 'menu-popup' });
    const wrap = el('div', { class: 'menubar-wrap' }, btn, popup);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (openMenu === wrap) { closeMenus(); return; }
      closeMenus();
      popup.textContent = '';
      buildMenuList(popup, node);
      wrap.classList.add('open');
      openMenu = wrap;
    });
    btn.addEventListener('mouseenter', () => {
      if (openMenu && openMenu !== wrap) {
        closeMenus();
        popup.textContent = '';
        buildMenuList(popup, node);
        wrap.classList.add('open');
        openMenu = wrap;
      }
    });
    menubarEl.append(wrap);
  }
  const title = el('div', { class: 'menubar-doc' }, '');
  menubarEl.append(title);
  updateDocTitle();
}
function updateDocTitle() {
  const t = menubarEl && menubarEl.querySelector('.menubar-doc');
  if (t && AI.doc) t.textContent = AI.doc.title + ' @ ' + Math.round(AI.canvas.zoom * 100) + '% (RGB/Preview)';
}
AI.on('view:changed', () => updateDocTitle());
AI.on('doc:changed', () => updateDocTitle());
function closeMenus() {
  document.querySelectorAll('.menubar-wrap.open').forEach(w => w.classList.remove('open'));
  openMenu = null;
}
document.addEventListener('click', () => closeMenus());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

/* ============================== toolbar ============================== */
const slotChoice = new Map(); /* group -> toolId last used */
function toolGroups() {
  const groups = new Map();
  for (const t of AI.tools.all()) {
    const g = t.group === undefined ? 999 : t.group;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  for (const list of groups.values()) list.sort((a, b) => (a.flyout || 0) - (b.flyout || 0));
  return [...groups.entries()].sort((a, b) => a[0] - b[0]);
}
function buildToolbar() {
  if (!inited) return;
  toolbarEl.textContent = '';
  const tools = el('div', { class: 'toolbar-tools' });
  for (const [g, list] of toolGroups()) {
    const currentId = slotChoice.get(g) || list[0].id;
    const current = list.find(t => t.id === currentId) || list[0];
    const btn = el('button', { class: 'tool-btn', 'data-group': g, 'data-tool': current.id, title: current.name + (current.shortcut ? ' (' + current.shortcut + ')' : '') });
    btn.innerHTML = current.icon || defaultIcon();
    if (list.length > 1) btn.append(el('span', { class: 'tool-flyout-mark' }));
    let pressTimer = null;
    btn.addEventListener('pointerdown', (e) => {
      if (list.length > 1) pressTimer = setTimeout(() => showFlyout(btn, g, list), 350);
    });
    btn.addEventListener('pointerup', () => { clearTimeout(pressTimer); });
    btn.addEventListener('click', () => AI.tools.activate(btn.dataset.tool));
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (list.length > 1) showFlyout(btn, g, list);
    });
    tools.append(btn);
  }
  toolbarEl.append(tools, buildPaintProxy());
  markActiveTool();
}
function defaultIcon() {
  return '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor"/></svg>';
}
function showFlyout(btn, group, list) {
  const r = btn.getBoundingClientRect();
  const items = list.map(t => ({
    label: t.name, accel: t.shortcut || '',
    checked: AI.tools.activeId() === t.id,
    click: () => {
      slotChoice.set(group, t.id);
      btn.dataset.tool = t.id;
      btn.innerHTML = t.icon || defaultIcon();
      if (list.length > 1) btn.append(el('span', { class: 'tool-flyout-mark' }));
      btn.title = t.name + (t.shortcut ? ' (' + t.shortcut + ')' : '');
      AI.tools.activate(t.id);
      markActiveTool();
    }
  }));
  U.contextMenu(items, r.right + 2, r.top);
}
function markActiveTool() {
  if (!inited) return;
  const active = AI.tools.activeId();
  toolbarEl.querySelectorAll('.tool-btn').forEach(b => {
    /* if the active tool belongs to this slot, adopt it as the slot face */
    const g = +b.dataset.group;
    const t = AI.tools.get(active);
    if (t && (t.group === undefined ? 999 : t.group) === g && b.dataset.tool !== active) {
      slotChoice.set(g, active);
      b.dataset.tool = active;
      b.innerHTML = t.icon || defaultIcon();
      const list = AI.tools.all().filter(x => (x.group === undefined ? 999 : x.group) === g);
      if (list.length > 1) b.append(el('span', { class: 'tool-flyout-mark' }));
      b.title = t.name + (t.shortcut ? ' (' + t.shortcut + ')' : '');
    }
    b.classList.toggle('active', b.dataset.tool === active);
  });
}

/* fill/stroke proxy at the bottom of the toolbar */
let proxyFill, proxyStroke;
function buildPaintProxy() {
  const wrap = el('div', { class: 'paint-proxy' });
  proxyStroke = el('div', { class: 'proxy-swatch proxy-stroke', title: 'Stroke (X toggles)' });
  proxyFill = el('div', { class: 'proxy-swatch proxy-fill', title: 'Fill (X toggles)' });
  const swap = el('div', { class: 'proxy-swap', title: 'Swap Fill & Stroke (Shift+X)', html: '⇄' });
  const dflt = el('div', { class: 'proxy-default', title: 'Default Fill & Stroke (D)' });
  proxyFill.addEventListener('click', () => { AI.state.paintTarget = 'fill'; AI.emit('color:changed'); });
  proxyFill.addEventListener('dblclick', () => U.pickColor({
    paint: AI.state.fill, onChange: p => AI.setActivePaint(p, 'fill'), onDone: () => AI.commit('Fill Color')
  }));
  proxyStroke.addEventListener('click', () => { AI.state.paintTarget = 'stroke'; AI.emit('color:changed'); });
  proxyStroke.addEventListener('dblclick', () => U.pickColor({
    paint: AI.state.stroke, onChange: p => AI.setActivePaint(p, 'stroke'), onDone: () => AI.commit('Stroke Color')
  }));
  swap.addEventListener('click', () => AI.swapPaints());
  dflt.addEventListener('click', () => AI.defaultPaints());
  const mini = el('div', { class: 'proxy-mini' },
    miniBtn('Color', '<svg viewBox="0 0 16 16" width="12" height="12"><rect x="2" y="2" width="12" height="12" fill="currentColor"/></svg>', () => {
      const p = AI.getActivePaint();
      if (p.type !== 'color') AI.setActivePaint({ type: 'color', color: '#000000', alpha: 1 });
    }),
    miniBtn('Gradient', '<svg viewBox="0 0 16 16" width="12" height="12"><defs><linearGradient id="pxg"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect x="2" y="2" width="12" height="12" fill="url(#pxg)"/></svg>', () => {
      AI.setActivePaint({ type: 'linear', angle: 0, stops: [{ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 }] });
      AI.commit('Apply Gradient');
    }),
    miniBtn('None (/)', '<svg viewBox="0 0 16 16" width="12" height="12"><rect x="2" y="2" width="12" height="12" fill="none" stroke="currentColor"/><line x1="3" y1="13" x2="13" y2="3" stroke="#e04f4f" stroke-width="2"/></svg>', () => {
      AI.setActivePaint({ type: 'none' });
      AI.commit('Remove ' + (AI.state.paintTarget === 'fill' ? 'Fill' : 'Stroke'));
    })
  );
  wrap.append(proxyStroke, proxyFill, swap, dflt, mini);
  /* shortcuts */
  AI.commands.registerAll([
    { id: 'paint.toggleTarget', title: 'Toggle Fill/Stroke', menu: null, accel: 'X', run: () => { AI.state.paintTarget = AI.state.paintTarget === 'fill' ? 'stroke' : 'fill'; AI.emit('color:changed'); } },
    { id: 'paint.swap', title: 'Swap Fill & Stroke', menu: null, accel: 'Shift+X', run: () => AI.swapPaints() },
    { id: 'paint.default', title: 'Default Fill & Stroke', menu: null, accel: 'D', run: () => AI.defaultPaints() },
    { id: 'paint.none', title: 'None', menu: null, accel: '/', run: () => { AI.setActivePaint({ type: 'none' }); AI.commit('Remove Paint'); } }
  ]);
  setTimeout(drawPaintProxy, 0);
  return wrap;
}
function miniBtn(title, html, onClick) {
  const b = el('button', { class: 'proxy-mini-btn', title, html });
  b.addEventListener('click', onClick);
  return b;
}
function paintPreviewCss(paint) {
  if (!paint || paint.type === 'none') return null;
  if (paint.type === 'color') return AI.color.css(paint.color, paint.alpha);
  const stops = (paint.stops || []).map(s => AI.color.css(s.color, s.alpha) + ' ' + Math.round(s.offset * 100) + '%').join(',');
  return paint.type === 'radial' ? 'radial-gradient(circle,' + stops + ')' : 'linear-gradient(' + (90 + (paint.angle || 0)) + 'deg,' + stops + ')';
}
U.paintPreviewCss = paintPreviewCss;
function drawPaintProxy() {
  if (!proxyFill) return;
  /* reflect the selection's style when something is selected */
  const sel = AI.selection.get();
  const st = AI.model.styleOf(sel);
  if (st) {
    AI.state.fill = AI.util.clone(st.fill);
    AI.state.stroke = AI.util.clone(st.stroke);
    if (st.strokeWidth !== undefined) AI.state.strokeWidth = st.strokeWidth;
  }
  const apply = (elx, paint) => {
    const css = paintPreviewCss(paint);
    elx.classList.toggle('none', !css);
    elx.style.background = css || '#fff';
  };
  apply(proxyFill, AI.state.fill);
  apply(proxyStroke, AI.state.stroke);
  proxyFill.classList.toggle('front', AI.state.paintTarget === 'fill');
  proxyStroke.classList.toggle('front', AI.state.paintTarget === 'stroke');
}

/* ============================== panels ============================== */
AI.panels = {
  /* def: {id, title, order, open:bool, build(bodyEl), refresh(), menuItems():[]} */
  register(def) {
    if (!def || !def.id) return;
    panelDefs.set(def.id, def);
    if (inited) addPanelEl(def);
    AI.commands.register({
      id: 'window.panel.' + def.id,
      title: def.title,
      menu: 'Window',
      order: 500 + panelDefs.size,
      checked: () => {
        const p = panelEls.get(def.id);
        return p ? !p.wrap.classList.contains('hidden') : false;
      },
      run: () => AI.panels.toggle(def.id)
    });
  },
  get: (id) => panelDefs.get(id),
  element: (id) => { const p = panelEls.get(id); return p ? p.body : null; },
  toggle(id, show) {
    const p = panelEls.get(id);
    if (!p) return;
    const hidden = p.wrap.classList.contains('hidden');
    const want = show === undefined ? hidden : show;
    p.wrap.classList.toggle('hidden', !want);
    if (want) {
      p.wrap.classList.remove('collapsed');
      const def = panelDefs.get(id);
      if (def && def.refresh) safeCall(def.refresh);
      p.wrap.scrollIntoView({ block: 'nearest' });
    }
  },
  refreshAll: refreshPanels
};
function buildDock() {
  dockEl.textContent = '';
  panelEls.clear();
  const defs = [...panelDefs.values()].sort((a, b) => (a.order || 500) - (b.order || 500));
  for (const def of defs) addPanelEl(def);
}
function addPanelEl(def) {
  if (panelEls.has(def.id)) return;
  const body = el('div', { class: 'panel-body' });
  const menuBtn = el('button', { class: 'panel-menu-btn', title: 'Panel menu', html: '≡' });
  const head = el('div', { class: 'panel-head' },
    el('span', { class: 'panel-disclosure' }, '▾'),
    el('span', { class: 'panel-title' }, def.title),
    menuBtn
  );
  const wrap = el('div', { class: 'panel' + (def.open ? '' : ' collapsed') }, head, body);
  head.addEventListener('click', (e) => {
    if (e.target === menuBtn) return;
    wrap.classList.toggle('collapsed');
    if (!wrap.classList.contains('collapsed') && def.refresh) safeCall(def.refresh);
  });
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const items = def.menuItems ? safeCall(def.menuItems) : null;
    const list = (items || []).concat([null, { label: 'Close Panel', click: () => AI.panels.toggle(def.id, false) }]);
    const r = menuBtn.getBoundingClientRect();
    U.contextMenu(list, r.left, r.bottom + 2);
  });
  /* insert according to order */
  const order = def.order || 500;
  let before = null;
  for (const [id, p] of panelEls) {
    const d = panelDefs.get(id);
    if ((d.order || 500) > order) { before = p.wrap; break; }
  }
  dockEl.insertBefore(wrap, before);
  panelEls.set(def.id, { wrap, body });
  if (def.build) { try { def.build(body); } catch (err) { console.error('[AI] panel ' + def.id + ' build failed', err); } }
  if (!wrap.classList.contains('collapsed') && def.refresh) safeCall(def.refresh);
}

/* ============================== control bar ============================== */
let controlCustom;
function buildControlbar() {
  controlbarEl.textContent = '';
  toolNameEl = el('span', { class: 'control-toolname' }, '');
  controlCustom = el('div', { class: 'control-custom' });
  controlbarEl.append(toolNameEl, controlCustom);
  updateToolName();
}
AI.controlbar = {
  get el() { return controlCustom; },
  set(nodes) {
    if (!controlCustom) return;
    controlCustom.textContent = '';
    if (!nodes) return;
    (Array.isArray(nodes) ? nodes : [nodes]).forEach(n => controlCustom.append(n));
  },
  clear() { if (controlCustom) controlCustom.textContent = ''; }
};
function updateToolName() {
  if (!toolNameEl) return;
  const t = AI.tools.active();
  toolNameEl.textContent = t ? t.name : '';
}

/* ============================== status bar ============================== */
function buildStatusbar() {
  statusEl.textContent = '';
  zoomSel = el('select', { class: 'status-zoom' });
  ['25', '50', '66.67', '100', '150', '200', '300', '400', '800', 'Fit'].forEach(v => {
    zoomSel.append(el('option', { value: v }, v === 'Fit' ? 'Fit on Screen' : v + '%'));
  });
  zoomSel.addEventListener('change', () => {
    if (zoomSel.value === 'Fit') AI.canvas.fitArtboard();
    else AI.canvas.setZoom(parseFloat(zoomSel.value) / 100);
  });
  const abSel = el('select', { class: 'status-artboard' });
  abSel.addEventListener('change', () => {
    AI.doc.activeArtboardId = abSel.value;
    AI.model.touch();
    AI.canvas.fitArtboard(abSel.value);
  });
  hintEl = el('span', { class: 'status-hint' }, '');
  statusEl.append(zoomSel, abSel, el('span', { class: 'status-sep' }), hintEl);
  const refreshAb = () => {
    abSel.textContent = '';
    if (!AI.doc) return;
    for (const ab of AI.doc.artboards) {
      const o = el('option', { value: ab.id }, ab.name);
      if (ab.id === AI.doc.activeArtboardId) o.selected = true;
      abSel.append(o);
    }
  };
  AI.on('doc:changed', AI.util.debounce(refreshAb, 100));
  refreshAb();
  updateZoomSel();
}
function updateZoomSel() {
  if (!zoomSel) return;
  const pct = Math.round(AI.canvas.zoom * 10000) / 100;
  let matched = false;
  for (const o of zoomSel.options) if (o.value === String(pct)) { zoomSel.value = o.value; matched = true; break; }
  if (!matched) {
    let custom = zoomSel.querySelector('option[data-custom]');
    if (!custom) { custom = el('option', { 'data-custom': '1' }); zoomSel.prepend(custom); }
    custom.value = String(pct);
    custom.textContent = pct + '%';
    zoomSel.value = custom.value;
  }
}
U.hint = (text) => { if (hintEl) hintEl.textContent = text || ''; };
U.toast = (msg, ms) => {
  const t = el('div', { class: 'toast' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms || 2500);
};

/* ============================== context menu ============================== */
let ctxEl = null;
U.contextMenu = function (items, x, y) {
  U.closeContextMenu();
  ctxEl = el('div', { class: 'menu-popup ctx-menu', style: { left: x + 'px', top: y + 'px' } });
  let lastSep = true;
  for (const it of items || []) {
    if (it === null) { if (!lastSep) { ctxEl.append(el('div', { class: 'menu-sep' })); lastSep = true; } continue; }
    lastSep = false;
    const item = el('div', { class: 'menu-item' + (it.disabled ? ' disabled' : '') },
      el('span', { class: 'menu-check' }, it.checked ? '✓' : ''),
      el('span', { class: 'menu-label' }, it.label),
      el('span', { class: 'menu-accel' }, it.accel || '')
    );
    if (!it.disabled && it.click) item.addEventListener('click', () => { U.closeContextMenu(); it.click(); });
    ctxEl.append(item);
  }
  document.body.append(ctxEl);
  const r = ctxEl.getBoundingClientRect();
  if (r.right > innerWidth) ctxEl.style.left = Math.max(0, innerWidth - r.width - 4) + 'px';
  if (r.bottom > innerHeight) ctxEl.style.top = Math.max(0, innerHeight - r.height - 4) + 'px';
  setTimeout(() => document.addEventListener('click', U.closeContextMenu, { once: true }), 0);
};
U.closeContextMenu = function () { if (ctxEl) { ctxEl.remove(); ctxEl = null; } };

/* ============================== dialogs ============================== */
U.dialog = function (opts) {
  opts = opts || {};
  const overlay = el('div', { class: 'dlg-overlay' });
  const dlg = el('div', { class: 'dlg', style: opts.width ? { width: opts.width + 'px' } : null });
  const head = el('div', { class: 'dlg-head' }, el('span', {}, opts.title || ''), (() => {
    const x = el('button', { class: 'dlg-close', html: '×' });
    x.addEventListener('click', close);
    return x;
  })());
  const body = el('div', { class: 'dlg-body' });
  if (typeof opts.body === 'string') body.innerHTML = opts.body;
  else if (opts.body) body.append(opts.body);
  const foot = el('div', { class: 'dlg-foot' });
  for (const b of opts.buttons || [{ label: 'OK', primary: true }]) {
    const btn = el('button', { class: 'ai-btn' + (b.primary ? ' primary' : '') }, b.label);
    btn.addEventListener('click', () => {
      let keep = false;
      if (b.onClick) keep = b.onClick() === false ? false : (b.keepOpen || false);
      if (!keep) close();
    });
    foot.append(btn);
  }
  dlg.append(head, body, foot);
  overlay.append(dlg);
  document.body.append(overlay);
  function close() {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    if (opts.onClose) opts.onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter' && !(e.target && e.target.tagName === 'TEXTAREA')) {
      const primary = foot.querySelector('.ai-btn.primary');
      if (primary) { e.preventDefault(); primary.click(); }
    }
  }
  document.addEventListener('keydown', onKey, true);
  return { el: dlg, body, close };
};

/* simple field-based prompt; resolves values object or null */
U.prompt = function (title, fields, opts) {
  return new Promise((resolve) => {
    const body = el('div', { class: 'dlg-fields' });
    const inputs = {};
    for (const f of fields) {
      const row = el('div', { class: 'ai-row' });
      row.append(el('label', { class: 'ai-label' }, f.label || f.key));
      let input;
      if (f.type === 'select') {
        input = el('select', { class: 'ai-input' });
        for (const o of f.options || []) {
          const opt = el('option', { value: typeof o === 'object' ? o.value : o }, typeof o === 'object' ? o.label : o);
          input.append(opt);
        }
        if (f.value !== undefined) input.value = f.value;
      } else if (f.type === 'checkbox') {
        input = el('input', { type: 'checkbox', class: 'ai-check' });
        input.checked = !!f.value;
      } else if (f.type === 'color') {
        input = el('input', { type: 'color', class: 'ai-input', value: f.value || '#000000' });
      } else {
        input = el('input', { type: f.type === 'number' ? 'number' : 'text', class: 'ai-input', value: f.value === undefined ? '' : f.value });
        if (f.min !== undefined) input.min = f.min;
        if (f.max !== undefined) input.max = f.max;
        if (f.step !== undefined) input.step = f.step;
      }
      inputs[f.key] = { input, f };
      row.append(input);
      if (f.unit) row.append(el('span', { class: 'ai-unit' }, f.unit));
      body.append(row);
    }
    const d = U.dialog({
      title, body, width: (opts && opts.width) || 300,
      buttons: [
        { label: 'Cancel', onClick: () => { resolve(null); } },
        {
          label: (opts && opts.okLabel) || 'OK', primary: true, onClick: () => {
            const out = {};
            for (const k in inputs) {
              const { input, f } = inputs[k];
              if (f.type === 'checkbox') out[k] = input.checked;
              else if (f.type === 'number') out[k] = AI.util.parseNum(input.value, f.value);
              else out[k] = input.value;
            }
            resolve(out);
          }
        }
      ],
      onClose: () => resolve(null)
    });
    const first = d.body.querySelector('input, select');
    if (first) { first.focus(); if (first.select) first.select(); }
  });
};

/* ============================== numeric input with label scrubbing ============================== */
U.numInput = function (opts) {
  opts = opts || {};
  const wrap = el('span', { class: 'num-input' });
  const label = el('span', { class: 'num-label' }, opts.label || '');
  const input = el('input', { type: 'text', class: 'ai-input num', value: AI.util.fmt(opts.value || 0) });
  if (opts.width) input.style.width = opts.width + 'px';
  wrap.append(label, input);
  if (opts.unit) wrap.append(el('span', { class: 'ai-unit' }, opts.unit));
  const clampV = (v) => AI.util.clamp(v, opts.min === undefined ? -Infinity : opts.min, opts.max === undefined ? Infinity : opts.max);
  const fire = (v, live) => { if (opts.onChange) opts.onChange(v, { live: !!live }); };
  input.addEventListener('change', () => {
    const v = clampV(AI.util.parseNum(input.value, opts.value || 0));
    input.value = AI.util.fmt(v);
    fire(v, false);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = (opts.step || 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
      const v = clampV(AI.util.parseNum(input.value, 0) + step);
      input.value = AI.util.fmt(v);
      fire(v, false);
    }
  });
  /* drag the label to scrub */
  label.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startX = e.clientX, startV = AI.util.parseNum(input.value, 0);
    const move = (ev) => {
      const v = clampV(startV + Math.round((ev.clientX - startX) / 2) * (opts.step || 1));
      input.value = AI.util.fmt(v);
      fire(v, true);
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      fire(AI.util.parseNum(input.value, 0), false);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
  wrap.setValue = (v) => { input.value = AI.util.fmt(v); };
  wrap.input = input;
  return wrap;
};

/* ============================== basic color picker (color panel module may override) ============================== */
U.pickColor = function (opts) {
  opts = opts || {};
  let paint = AI.util.clone(opts.paint && opts.paint.type === 'color' ? opts.paint : { type: 'color', color: '#000000', alpha: 1 });
  const body = el('div', { class: 'colorpicker' });
  const svCanvas = el('canvas', { width: 240, height: 160, class: 'cp-sv' });
  const hue = el('input', { type: 'range', min: 0, max: 360, step: 1, class: 'cp-hue' });
  const alpha = el('input', { type: 'range', min: 0, max: 100, step: 1, class: 'cp-alpha' });
  const hex = el('input', { type: 'text', class: 'ai-input cp-hex', value: paint.color });
  const preview = el('span', { class: 'cp-preview' });
  let hsv = (() => { const { r, g, b } = AI.color.parse(paint.color); return AI.color.rgbToHsv(r, g, b); })();
  hue.value = Math.round(hsv.h);
  alpha.value = Math.round((paint.alpha === undefined ? 1 : paint.alpha) * 100);

  function drawSV() {
    const ctx = svCanvas.getContext('2d');
    const { r, g, b } = AI.color.hsvToRgb(+hue.value, 1, 1);
    ctx.fillStyle = AI.color.toHex(r, g, b);
    ctx.fillRect(0, 0, 240, 160);
    let grad = ctx.createLinearGradient(0, 0, 240, 0);
    grad.addColorStop(0, '#fff'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 240, 160);
    grad = ctx.createLinearGradient(0, 0, 0, 160);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, '#000');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 240, 160);
    /* marker */
    ctx.beginPath();
    ctx.arc(hsv.s * 240, (1 - hsv.v) * 160, 5, 0, Math.PI * 2);
    ctx.strokeStyle = hsv.v > 0.5 ? '#000' : '#fff';
    ctx.stroke();
  }
  function sync(fromHex) {
    if (fromHex) {
      const { r, g, b } = AI.color.parse(hex.value);
      hsv = AI.color.rgbToHsv(r, g, b);
      hue.value = Math.round(hsv.h);
    } else {
      const { r, g, b } = AI.color.hsvToRgb(+hue.value, hsv.s, hsv.v);
      hex.value = AI.color.toHex(r, g, b);
    }
    paint.color = hex.value.startsWith('#') ? hex.value : '#' + hex.value;
    paint.alpha = (+alpha.value) / 100;
    preview.style.background = AI.color.css(paint.color, paint.alpha);
    drawSV();
    if (opts.onChange) opts.onChange(AI.util.clone(paint));
  }
  svCanvas.addEventListener('pointerdown', (e) => {
    const pick = (ev) => {
      const r = svCanvas.getBoundingClientRect();
      hsv.s = AI.util.clamp((ev.clientX - r.left) / r.width, 0, 1);
      hsv.v = AI.util.clamp(1 - (ev.clientY - r.top) / r.height, 0, 1);
      sync(false);
    };
    pick(e);
    const up = () => { document.removeEventListener('pointermove', pick); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', pick);
    document.addEventListener('pointerup', up);
  });
  hue.addEventListener('input', () => sync(false));
  alpha.addEventListener('input', () => sync(false));
  hex.addEventListener('change', () => sync(true));

  const rows = el('div', { class: 'cp-rows' },
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'H'), hue),
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, 'A'), alpha),
    el('div', { class: 'ai-row' }, el('span', { class: 'ai-label' }, '#'), hex, preview)
  );
  body.append(svCanvas, rows);
  /* swatches */
  if (AI.doc && AI.doc.swatches && AI.doc.swatches.length) {
    const sw = el('div', { class: 'cp-swatches' });
    for (const s of AI.doc.swatches) {
      if (!s.paint || s.paint.type !== 'color') continue;
      const b = el('button', { class: 'cp-swatch', title: s.name || '', style: { background: AI.color.css(s.paint.color, s.paint.alpha) } });
      b.addEventListener('click', () => {
        hex.value = s.paint.color;
        alpha.value = Math.round((s.paint.alpha === undefined ? 1 : s.paint.alpha) * 100);
        sync(true);
      });
      sw.append(b);
    }
    body.append(sw);
  }
  drawSV();
  preview.style.background = AI.color.css(paint.color, paint.alpha);
  U.dialog({
    title: 'Color Picker', body, width: 290,
    buttons: [
      { label: 'Cancel' },
      { label: 'OK', primary: true, onClick: () => { if (opts.onChange) opts.onChange(AI.util.clone(paint)); if (opts.onDone) opts.onDone(AI.util.clone(paint)); } }
    ]
  });
};

/* ============================== fonts ============================== */
AI.fonts = {
  families: ['Arial', 'Arial Black', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New',
    'Georgia', 'Impact', 'Lucida Console', 'Palatino Linotype', 'Segoe UI', 'Tahoma',
    'Times New Roman', 'Trebuchet MS', 'Verdana'],
  async loadLocal() {
    if (!window.queryLocalFonts) return false;
    try {
      const fonts = await window.queryLocalFonts();
      const fams = new Set(AI.fonts.families);
      for (const f of fonts) fams.add(f.family);
      AI.fonts.families = [...fams].sort();
      AI.emit('fonts:changed');
      return true;
    } catch (e) { return false; }
  }
};

})();
