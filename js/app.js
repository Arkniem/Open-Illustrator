/* Adoby Illistrator — boot: default document, default swatches, core commands, fallback tool. */
(function () {
'use strict';

/* ============================== default swatches ============================== */
function defaultSwatches() {
  const c = (name, color, alpha) => ({ name, paint: { type: 'color', color, alpha: alpha === undefined ? 1 : alpha } });
  const list = [
    c('White', '#ffffff'), c('Black', '#000000'),
    c('10% Gray', '#e6e6e6'), c('30% Gray', '#b3b3b3'), c('50% Gray', '#808080'),
    c('70% Gray', '#4d4d4d'), c('90% Gray', '#1a1a1a'),
    c('Red', '#ff0000'), c('Orange', '#ff7f00'), c('Yellow', '#ffff00'),
    c('Yellow Green', '#7fff00'), c('Green', '#00ff00'), c('Spring Green', '#00ff7f'),
    c('Cyan', '#00ffff'), c('Azure', '#007fff'), c('Blue', '#0000ff'),
    c('Violet', '#7f00ff'), c('Magenta', '#ff00ff'), c('Rose', '#ff007f'),
    c('Brick', '#993333'), c('Pumpkin', '#e8981c'), c('Grass', '#61a832'),
    c('Sea', '#2e8f83'), c('Sky', '#4f7fbc'), c('Plum', '#7a4b94')
  ];
  list.push({
    name: 'White, Black', paint: {
      type: 'linear', angle: 0,
      stops: [{ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#000000', alpha: 1 }]
    }
  });
  list.push({
    name: 'Radial Fade', paint: {
      type: 'radial',
      stops: [{ offset: 0, color: '#ffffff', alpha: 1 }, { offset: 1, color: '#4f7fbc', alpha: 1 }]
    }
  });
  return list;
}

/* ============================== core commands ============================== */
function registerCoreCommands() {
  const sel = () => AI.selection.get();
  AI.commands.registerAll([
    /* ---- Edit ---- */
    {
      id: 'edit.undo', menu: 'Edit', order: 100, accel: 'Ctrl+Z',
      title: () => 'Undo' + (AI.history.undoLabel() ? ' ' + AI.history.undoLabel() : ''),
      enabled: () => AI.history.canUndo(), run: () => AI.history.undo()
    },
    {
      id: 'edit.redo', menu: 'Edit', order: 101, accel: ['Ctrl+Shift+Z', 'Ctrl+Y'],
      title: () => 'Redo' + (AI.history.redoLabel() ? ' ' + AI.history.redoLabel() : ''),
      enabled: () => AI.history.canRedo(), run: () => AI.history.redo()
    },
    {
      id: 'edit.deleteSelection', title: 'Clear', menu: 'Edit', order: 210, accel: ['Delete', 'Backspace'],
      enabled: () => !AI.selection.isEmpty(),
      run: () => {
        const nodes = sel().filter(n => n.kind !== 'layer');
        if (!nodes.length) return;
        AI.model.remove(nodes);
        AI.selection.clear();
        AI.commit('Clear');
      }
    },
    /* ---- Object (core-owned basics) ---- */
    {
      id: 'object.group', title: 'Group', menu: 'Object', order: 300, accel: 'Ctrl+G',
      enabled: () => AI.selection.count() >= 1,
      run: () => {
        const g = AI.model.group(sel());
        if (g) { AI.selection.set(g); AI.commit('Group'); }
      }
    },
    {
      id: 'object.ungroup', title: 'Ungroup', menu: 'Object', order: 301, accel: 'Ctrl+Shift+G',
      enabled: () => sel().some(n => n.kind === 'group'),
      run: () => {
        const released = AI.model.ungroup(sel());
        AI.selection.set(released);
        AI.commit('Ungroup');
      }
    },
    /* ---- Select ---- */
    {
      id: 'select.all', title: 'All', menu: 'Select', order: 100, accel: 'Ctrl+A',
      run: () => {
        const tops = [];
        for (const layer of AI.doc.layers) {
          if (!layer.visible || layer.locked) continue;
          for (const c of layer.children) if (c.visible && !c.locked) tops.push(c);
        }
        AI.selection.set(tops);
      }
    },
    {
      id: 'select.none', title: 'Deselect', menu: 'Select', order: 102, accel: 'Ctrl+Shift+A',
      run: () => AI.selection.clear()
    },
    /* ---- View ---- */
    {
      id: 'view.outlineMode', menu: 'View', order: 100, accel: 'Ctrl+Y',
      title: () => AI.state.viewMode === 'outline' ? 'Preview' : 'Outline',
      run: () => {
        AI.state.viewMode = AI.state.viewMode === 'outline' ? 'preview' : 'outline';
        AI.canvas.render();
      }
    },
    { id: 'view.zoomIn', title: 'Zoom In', menu: 'View', order: 200, accel: ['Ctrl+=', 'Ctrl++'], run: () => AI.canvas.zoomIn() },
    { id: 'view.zoomOut', title: 'Zoom Out', menu: 'View', order: 201, accel: 'Ctrl+-', run: () => AI.canvas.zoomOut() },
    { id: 'view.fitArtboard', title: 'Fit Artboard in Window', menu: 'View', order: 202, accel: 'Ctrl+0', run: () => AI.canvas.fitArtboard() },
    { id: 'view.fitAll', title: 'Fit All in Window', menu: 'View', order: 203, accel: 'Ctrl+Alt+0', run: () => AI.canvas.fitAll() },
    { id: 'view.actualSize', title: 'Actual Size', menu: 'View', order: 204, accel: 'Ctrl+1', run: () => AI.canvas.actualSize() },
    {
      id: 'view.hideEdges', menu: 'View', order: 300, accel: 'Ctrl+H',
      title: () => (AI.state.prefs.hideEdges ? 'Show' : 'Hide') + ' Edges',
      run: () => { AI.state.prefs.hideEdges = !AI.state.prefs.hideEdges; AI.canvas.refreshOverlays(); }
    },
    {
      id: 'view.toggleRulers', menu: 'View', order: 400, accel: 'Ctrl+R',
      title: () => (AI.state.prefs.showRulers ? 'Hide' : 'Show') + ' Rulers',
      checked: () => AI.state.prefs.showRulers,
      run: () => {
        AI.state.prefs.showRulers = !AI.state.prefs.showRulers;
        document.querySelector('.canvas-area').classList.toggle('no-rulers', !AI.state.prefs.showRulers);
        window.dispatchEvent(new Event('resize'));
      }
    },
    {
      id: 'view.toggleGuides', menu: 'View/Guides', order: 500, accel: 'Ctrl+;',
      title: () => (AI.state.prefs.showGuides ? 'Hide' : 'Show') + ' Guides',
      run: () => { AI.state.prefs.showGuides = !AI.state.prefs.showGuides; AI.canvas.render(); }
    },
    {
      id: 'view.lockGuides', menu: 'View/Guides', order: 501, accel: 'Ctrl+Alt+;',
      title: () => (AI.state.prefs.lockGuides ? 'Unlock' : 'Lock') + ' Guides',
      checked: () => AI.state.prefs.lockGuides,
      run: () => { AI.state.prefs.lockGuides = !AI.state.prefs.lockGuides; }
    },
    {
      id: 'view.clearGuides', title: 'Clear Guides', menu: 'View/Guides', order: 502,
      enabled: () => AI.doc.guides.length > 0,
      run: () => { AI.doc.guides = []; AI.model.touch(); AI.commit('Clear Guides'); }
    },
    {
      id: 'view.smartGuides', title: 'Smart Guides', menu: 'View', order: 502, accel: 'Ctrl+U',
      checked: () => AI.state.prefs.smartGuides,
      run: () => { AI.state.prefs.smartGuides = !AI.state.prefs.smartGuides; }
    },
    {
      id: 'view.toggleGrid', menu: 'View', order: 600, accel: "Ctrl+'",
      title: () => (AI.state.prefs.showGrid ? 'Hide' : 'Show') + ' Grid',
      run: () => { AI.state.prefs.showGrid = !AI.state.prefs.showGrid; AI.canvas.render(); }
    },
    {
      id: 'view.snapGrid', title: 'Snap to Grid', menu: 'View', order: 601, accel: "Ctrl+Shift+'",
      checked: () => AI.state.prefs.snapToGrid,
      run: () => { AI.state.prefs.snapToGrid = !AI.state.prefs.snapToGrid; }
    },
    {
      id: 'view.snapPoint', title: 'Snap to Point', menu: 'View', order: 602, accel: "Ctrl+Alt+'",
      checked: () => AI.state.prefs.snapToPoint,
      run: () => { AI.state.prefs.snapToPoint = !AI.state.prefs.snapToPoint; }
    }
  ]);

  /* arrow-key nudging */
  document.addEventListener('keydown', (e) => {
    if (AI.isEditingTarget(e.target)) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    if (AI.selection.isEmpty()) return;
    const t = AI.tools.active();
    if (t && t.ownsArrowKeys) return;
    e.preventDefault();
    const inc = (AI.state.prefs.keyboardIncrement || 1) * (e.shiftKey ? 10 : 1);
    const dx = e.key === 'ArrowLeft' ? -inc : e.key === 'ArrowRight' ? inc : 0;
    const dy = e.key === 'ArrowUp' ? -inc : e.key === 'ArrowDown' ? inc : 0;
    AI.model.translate(AI.selection.get().filter(n => n.kind !== 'layer'), dx, dy);
    AI.commitDebounced('Move');
  });
}

/* ============================== fallback selection tool ============================== */
/* Registered only if the full selection module failed to load, so the app stays usable. */
function registerFallbackSelect() {
  if (AI.tools.get('select')) return;
  let drag = null;
  AI.tools.register({
    id: 'select', name: 'Selection', shortcut: 'V', group: 10, selectionUI: 'bbox',
    icon: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 1l8 7-4 .5 2.5 5-2 1L6 9.5 4 12z" fill="currentColor"/></svg>',
    pointerDown(e, pt) {
      const hit = AI.canvas.hit(pt);
      if (hit) {
        if (e.shiftKey) AI.selection.toggle(hit.node);
        else if (!AI.selection.has(hit.node)) AI.selection.set(hit.node);
        drag = { last: pt, moved: false };
      } else {
        if (!e.shiftKey) AI.selection.clear();
        drag = { marquee: pt, last: pt };
      }
    },
    pointerMove(e, pt) {
      if (!drag) return;
      if (drag.marquee) {
        AI.canvas.drawMarquee({ x: drag.marquee.x, y: drag.marquee.y, w: pt.x - drag.marquee.x, h: pt.y - drag.marquee.y });
        return;
      }
      AI.model.translate(AI.selection.get(), pt.x - drag.last.x, pt.y - drag.last.y);
      drag.last = pt; drag.moved = true;
    },
    pointerUp(e, pt) {
      if (drag && drag.marquee) {
        AI.canvas.drawMarquee(null);
        const rect = {
          x: Math.min(drag.marquee.x, pt.x), y: Math.min(drag.marquee.y, pt.y),
          w: Math.abs(pt.x - drag.marquee.x), h: Math.abs(pt.y - drag.marquee.y)
        };
        const hits = [];
        for (const layer of AI.doc.layers) {
          if (!layer.visible || layer.locked) continue;
          for (const c of layer.children) {
            const b = AI.model.bounds(c);
            if (b && AI.geom.boundsIntersect(rect, b)) hits.push(c);
          }
        }
        if (hits.length) e.shiftKey ? AI.selection.add(hits) : AI.selection.set(hits);
      } else if (drag && drag.moved) {
        AI.commit('Move');
      }
      drag = null;
    }
  });
}

/* ============================== boot ============================== */
function boot() {
  const app = document.getElementById('app');
  AI.canvas.init(app.querySelector('.center'));
  AI.ui.init(app);
  registerCoreCommands();
  registerFallbackSelect();

  AI.model.newDocument({ title: 'Untitled-1', w: 1920, h: 1080, swatches: defaultSwatches() });
  AI.history.reset('New Document');

  AI.tools.activate(AI.tools.get('select') ? 'select' : AI.tools.all()[0] && AI.tools.all()[0].id);
  AI.canvas.fitArtboard();
  AI.canvas.renderNow();
  AI.emit('app:ready');
  console.log('[Adoby Illistrator] ready — v' + AI.version + ', ' + AI.tools.all().length + ' tools, ' +
    AI.commands.all().length + ' commands');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
