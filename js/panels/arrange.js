/* Adoby Illistrator — arrange module: Align panel, Transform panel, Pathfinder panel + AI.align API.
   Owns panel ids 'align' (order 500), 'transform' (510), 'pathfinder' (520). */
(function () {
'use strict';

const el = AI.util.el;

/* ============================== injected styles ============================== */
(function () {
  const css =
    '.arrange-caption{color:var(--c-text-dim);font-size:10px;margin:6px 0 2px;}' +
    '.arrange-btn:disabled{opacity:.35;pointer-events:none;}' +
    '.arrange-refgrid{display:grid;grid-template-columns:repeat(3,11px);grid-template-rows:repeat(3,11px);gap:3px;margin-right:10px;flex:none;}' +
    '.arrange-ref{width:11px;height:11px;padding:0;border:1px solid var(--c-border-lt);background:var(--c-input);border-radius:2px;cursor:pointer;}' +
    '.arrange-ref:hover{border-color:var(--c-accent);}' +
    '.arrange-ref.active{background:var(--c-accent);border-color:var(--c-accent);}' +
    '.arrange-tfrow{display:flex;align-items:center;margin:4px 0;}' +
    '.arrange-glyph{display:inline-flex;align-items:center;color:var(--c-text-dim);flex:none;}';
  const s = document.createElement('style');
  s.textContent = css;
  document.head.appendChild(s);
})();

/* ============================== icons (original glyphs) ============================== */
function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" xmlns="http://www.w3.org/2000/svg" ' +
         'fill="none" stroke="currentColor" stroke-width="1.2">' + inner + '</svg>';
}
const ICONS = {
  alignLeft:    icon('<line x1="2.5" y1="1.5" x2="2.5" y2="14.5"/><rect x="4.5" y="3" width="8.5" height="3.5"/><rect x="4.5" y="9.5" width="5.5" height="3.5"/>'),
  alignHCenter: icon('<line x1="8" y1="1.5" x2="8" y2="14.5"/><rect x="3.5" y="3" width="9" height="3.5"/><rect x="5.5" y="9.5" width="5" height="3.5"/>'),
  alignRight:   icon('<line x1="13.5" y1="1.5" x2="13.5" y2="14.5"/><rect x="3" y="3" width="8.5" height="3.5"/><rect x="6" y="9.5" width="5.5" height="3.5"/>'),
  alignTop:     icon('<line x1="1.5" y1="2.5" x2="14.5" y2="2.5"/><rect x="3" y="4.5" width="3.5" height="8.5"/><rect x="9.5" y="4.5" width="3.5" height="5.5"/>'),
  alignVCenter: icon('<line x1="1.5" y1="8" x2="14.5" y2="8"/><rect x="3" y="3.5" width="3.5" height="9"/><rect x="9.5" y="5.5" width="3.5" height="5"/>'),
  alignBottom:  icon('<line x1="1.5" y1="13.5" x2="14.5" y2="13.5"/><rect x="3" y="3" width="3.5" height="8.5"/><rect x="9.5" y="6" width="3.5" height="5.5"/>'),
  distH:        icon('<line x1="2.5" y1="1.5" x2="2.5" y2="14.5"/><line x1="13.5" y1="1.5" x2="13.5" y2="14.5"/><rect x="6" y="4" width="4" height="8"/>'),
  distV:        icon('<line x1="1.5" y1="2.5" x2="14.5" y2="2.5"/><line x1="1.5" y1="13.5" x2="14.5" y2="13.5"/><rect x="4" y="6" width="8" height="4"/>'),
  chain:        icon('<rect x="6" y="2.5" width="4" height="6" rx="2"/><rect x="6" y="7.5" width="4" height="6" rx="2"/>'),
  rotate:       icon('<path d="M12.5 8 A4.5 4.5 0 1 1 8 3.5"/><polyline points="5.9,1.9 8.2,3.5 6.5,5.7"/>'),
  shear:        icon('<path d="M4.5 12.5 6.5 3.5 h5 l-2 9 z"/>'),
  unite:        icon('<path d="M2.5 2.5h7v4h4v7h-7v-4h-4z" fill="currentColor" stroke-linejoin="round"/>'),
  minusFront:   icon('<path d="M2.5 2.5h7v4h-3v3h-4z" fill="currentColor" stroke-linejoin="round"/><rect x="6.5" y="6.5" width="7" height="7"/>'),
  intersect:    icon('<rect x="2.5" y="2.5" width="7" height="7"/><rect x="6.5" y="6.5" width="7" height="7"/><rect x="6.5" y="6.5" width="3" height="3" fill="currentColor" stroke="none"/>'),
  exclude:      icon('<path d="M2.5 2.5h7v7h-7z M6.5 6.5h7v7h-7z" fill="currentColor" fill-rule="evenodd" stroke-linejoin="round"/>'),
  divide:       icon('<rect x="2.5" y="2.5" width="7" height="7"/><rect x="6.5" y="6.5" width="7" height="7"/><line x1="6.5" y1="9.5" x2="9.5" y2="6.5"/>'),
  trim:         icon('<rect x="2.5" y="2.5" width="7" height="7"/><rect x="6.5" y="6.5" width="7" height="7" fill="currentColor"/>'),
  merge:        icon('<path d="M2.5 2.5h7v4h4v7h-7v-4h-4z" stroke-linejoin="round"/><line x1="6.5" y1="6.5" x2="9.5" y2="9.5"/>'),
  crop:         icon('<rect x="2.5" y="2.5" width="7" height="7" stroke-dasharray="2 1.5"/><rect x="6.5" y="6.5" width="7" height="7"/><rect x="6.5" y="6.5" width="3" height="3" fill="currentColor" stroke="none"/>'),
  outline:      icon('<rect x="2.5" y="2.5" width="7" height="7" stroke-width="0.9"/><rect x="6.5" y="6.5" width="7" height="7" stroke-width="0.9"/><circle cx="2.5" cy="2.5" r="1" fill="currentColor" stroke="none"/><circle cx="13.5" cy="13.5" r="1" fill="currentColor" stroke="none"/>')
};

/* ============================== helpers ============================== */
/* Selected nodes with any selected ancestor filtered out (avoid double-transforming). */
function topNodes() {
  const sel = AI.selection.get();
  if (sel.length < 2) return sel;
  const ids = AI.selection.ids();
  return sel.filter(n => {
    let p = AI.model.getParent(n);
    while (p) {
      if (ids.has(p.id)) return false;
      p = AI.model.getParent(p);
    }
    return true;
  });
}

function selItems() {
  return topNodes()
    .map(n => ({ n, b: AI.model.bounds(n) }))
    .filter(it => !!it.b);
}

function artboardRect() {
  if (!AI.doc) return null;
  const ab = AI.model.activeArtboard();
  return ab ? { x: ab.x, y: ab.y, w: ab.w, h: ab.h } : null;
}

/* ============================== AI.align API ============================== */
AI.align = {
  /* mode: 'left'|'hcenter'|'right'|'top'|'vcenter'|'bottom'; scope: 'selection'(default)|'artboard' */
  align(mode, scope) {
    scope = scope || 'selection';
    const items = selItems();
    if (!items.length) return;
    let ref;
    if (scope === 'artboard') {
      ref = artboardRect();
      if (!ref) return;
    } else {
      if (items.length < 2) return;
      ref = null;
      for (const it of items) ref = ref ? AI.geom.boundsUnion(ref, it.b) : it.b;
    }
    let moved = false;
    for (const it of items) {
      const b = it.b;
      let dx = 0, dy = 0;
      switch (mode) {
        case 'left':    dx = ref.x - b.x; break;
        case 'hcenter': dx = (ref.x + ref.w / 2) - (b.x + b.w / 2); break;
        case 'right':   dx = (ref.x + ref.w) - (b.x + b.w); break;
        case 'top':     dy = ref.y - b.y; break;
        case 'vcenter': dy = (ref.y + ref.h / 2) - (b.y + b.h / 2); break;
        case 'bottom':  dy = (ref.y + ref.h) - (b.y + b.h); break;
        default: return;
      }
      if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) {
        AI.model.translate(it.n, dx, dy);
        moved = true;
      }
    }
    if (moved) AI.commit('Align');
  },

  /* mode: 'h'|'v' — equal gaps between object bounds. */
  distribute(mode, scope) {
    scope = scope || 'selection';
    if (mode !== 'h' && mode !== 'v') return;
    const horiz = mode === 'h';
    const items = selItems();
    if (items.length < (scope === 'artboard' ? 2 : 3)) return;
    items.sort((p, q) => horiz ? (p.b.x - q.b.x) : (p.b.y - q.b.y));
    let lo, hi;
    if (scope === 'artboard') {
      const ab = artboardRect();
      if (!ab) return;
      lo = horiz ? ab.x : ab.y;
      hi = horiz ? ab.x + ab.w : ab.y + ab.h;
    } else {
      lo = Infinity; hi = -Infinity;
      for (const it of items) {
        lo = Math.min(lo, horiz ? it.b.x : it.b.y);
        hi = Math.max(hi, horiz ? it.b.x + it.b.w : it.b.y + it.b.h);
      }
    }
    let total = 0;
    for (const it of items) total += horiz ? it.b.w : it.b.h;
    const gap = (hi - lo - total) / (items.length - 1);
    let cursor = lo, moved = false;
    for (const it of items) {
      const d = cursor - (horiz ? it.b.x : it.b.y);
      if (Math.abs(d) > 1e-9) {
        AI.model.translate(it.n, horiz ? d : 0, horiz ? 0 : d);
        moved = true;
      }
      cursor += (horiz ? it.b.w : it.b.h) + gap;
    }
    if (moved) AI.commit('Distribute');
  }
};

/* ============================== Align panel ============================== */
(function () {
  let scopeSel = null;
  let alignScope = 'selection';
  const btns = []; /* {btn, kind:'align'|'dist'} */

  function mkBtn(title, kind, run, glyph) {
    const btn = el('button', { class: 'ai-icon-btn arrange-btn', title, html: glyph });
    btn.addEventListener('click', run);
    btns.push({ btn, kind });
    return btn;
  }

  AI.panels.register({
    id: 'align', title: 'Align', order: 500,
    build(body) {
      body.append(
        el('div', { class: 'arrange-caption' }, 'Align Objects:'),
        el('div', { class: 'ai-row' },
          mkBtn('Horizontal Align Left', 'align', () => AI.align.align('left', alignScope), ICONS.alignLeft),
          mkBtn('Horizontal Align Center', 'align', () => AI.align.align('hcenter', alignScope), ICONS.alignHCenter),
          mkBtn('Horizontal Align Right', 'align', () => AI.align.align('right', alignScope), ICONS.alignRight),
          mkBtn('Vertical Align Top', 'align', () => AI.align.align('top', alignScope), ICONS.alignTop),
          mkBtn('Vertical Align Center', 'align', () => AI.align.align('vcenter', alignScope), ICONS.alignVCenter),
          mkBtn('Vertical Align Bottom', 'align', () => AI.align.align('bottom', alignScope), ICONS.alignBottom)
        ),
        el('div', { class: 'arrange-caption' }, 'Distribute Objects:'),
        el('div', { class: 'ai-row' },
          mkBtn('Horizontal Distribute Space', 'dist', () => AI.align.distribute('h', alignScope), ICONS.distH),
          mkBtn('Vertical Distribute Space', 'dist', () => AI.align.distribute('v', alignScope), ICONS.distV)
        )
      );
      scopeSel = el('select', { class: 'ai-input', title: 'Align To' },
        el('option', { value: 'selection' }, 'Selection'),
        el('option', { value: 'artboard' }, 'Artboard'));
      scopeSel.value = alignScope;
      scopeSel.addEventListener('change', () => {
        alignScope = scopeSel.value;
        AI.panels.get('align').refresh();
      });
      body.append(el('div', { class: 'ai-row' },
        el('span', { class: 'ai-label' }, 'Align To:'), scopeSel));
      this.refresh();
    },
    refresh() {
      if (!scopeSel) return;
      const count = AI.selection.count();
      const alignOk = alignScope === 'artboard' ? count >= 1 : count >= 2;
      const distOk = count >= 3;
      for (const it of btns) it.btn.disabled = it.kind === 'align' ? !alignOk : !distOk;
    }
  });
})();

/* ============================== Transform panel ============================== */
(function () {
  const ref = { fx: 0.5, fy: 0.5 };   /* reference point as fractions of the selection bounds */
  let lockProp = false;
  let xIn = null, yIn = null, wIn = null, hIn = null, rotIn = null, shearIn = null, lockBtn = null;
  let dirty = false;                  /* mutated during a live scrub, commit pending */

  function setVal(widget, v) {
    if (widget && document.activeElement !== widget.input) widget.setValue(v);
  }

  function tfRefresh() {
    if (!xIn) return;
    const b = AI.selection.bounds();
    const has = !!b;
    [xIn, yIn, wIn, hIn, rotIn, shearIn].forEach(w => { w.input.disabled = !has; });
    if (lockBtn) lockBtn.disabled = !has;
    if (!has) {
      setVal(xIn, 0); setVal(yIn, 0); setVal(wIn, 0); setVal(hIn, 0);
      return;
    }
    setVal(xIn, b.x + ref.fx * b.w);
    setVal(yIn, b.y + ref.fy * b.h);
    setVal(wIn, b.w);
    setVal(hIn, b.h);
  }

  function finishGesture() {
    if (dirty) { AI.commit('Transform'); dirty = false; }
  }

  /* move the selection so the chosen reference point lands at v */
  function applyMove(axis, v, live) {
    const nodes = topNodes();
    const b = AI.selection.bounds();
    if (!nodes.length || !b) return;
    const cur = axis === 'x' ? b.x + ref.fx * b.w : b.y + ref.fy * b.h;
    const d = v - cur;
    if (Math.abs(d) > 1e-9) {
      AI.model.translate(nodes, axis === 'x' ? d : 0, axis === 'x' ? 0 : d);
      dirty = true;
    }
    if (!live) { finishGesture(); tfRefresh(); }
  }

  /* scale W/H around the reference point opposite the selected one */
  function applyScale(which, v, live) {
    const nodes = topNodes();
    const b = AI.selection.bounds();
    if (!nodes.length || !b) return;
    if (!(v > 0)) { if (!live) tfRefresh(); return; }
    let sx = 1, sy = 1;
    if (which === 'w') {
      if (b.w < 1e-6) { if (!live) tfRefresh(); return; }
      sx = v / b.w;
      if (lockProp) sy = sx;
    } else {
      if (b.h < 1e-6) { if (!live) tfRefresh(); return; }
      sy = v / b.h;
      if (lockProp) sx = sy;
    }
    if (Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9) {
      const ax = b.x + (1 - ref.fx) * b.w;
      const ay = b.y + (1 - ref.fy) * b.h;
      const m = AI.geom.scaling(sx, sy, ax, ay);
      AI.model.applyMatrix(nodes, m);
      AI.state.lastTransform = { matrix: m, label: 'Scale' };
      dirty = true;
    }
    if (!live) { finishGesture(); tfRefresh(); }
  }

  /* rotate/shear apply the entered angle once around the reference point, then reset to 0 */
  function applyAngle(kind, deg) {
    const widget = kind === 'rotate' ? rotIn : shearIn;
    widget.setValue(0);
    if (!deg || !isFinite(deg)) return;
    const nodes = topNodes();
    const b = AI.selection.bounds();
    if (!nodes.length || !b) return;
    const cx = b.x + ref.fx * b.w, cy = b.y + ref.fy * b.h;
    /* positive rotation = counter-clockwise (Illustrator convention; doc y-axis points down) */
    const m = kind === 'rotate' ? AI.geom.rotation(-deg, cx, cy) : AI.geom.shearing(deg, 0, cx, cy);
    AI.model.applyMatrix(nodes, m);
    AI.state.lastTransform = { matrix: m, label: kind === 'rotate' ? 'Rotate' : 'Shear' };
    AI.commit('Transform');
    tfRefresh();
  }

  AI.panels.register({
    id: 'transform', title: 'Transform', order: 510,
    build(body) {
      /* 3x3 reference point widget */
      const grid = el('div', { class: 'arrange-refgrid', title: 'Reference point' });
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const b = el('button', {
            class: 'arrange-ref' + (r === 1 && c === 1 ? ' active' : ''),
            title: 'Reference: ' + ['top', 'middle', 'bottom'][r] + ' ' + ['left', 'center', 'right'][c]
          });
          b.addEventListener('click', () => {
            ref.fx = c / 2; ref.fy = r / 2;
            grid.querySelectorAll('.arrange-ref').forEach(x => x.classList.remove('active'));
            b.classList.add('active');
            tfRefresh();
          });
          grid.append(b);
        }
      }

      xIn = AI.ui.numInput({ label: 'X', value: 0, step: 1, width: 52, onChange: (v, o) => applyMove('x', v, o.live) });
      yIn = AI.ui.numInput({ label: 'Y', value: 0, step: 1, width: 52, onChange: (v, o) => applyMove('y', v, o.live) });
      wIn = AI.ui.numInput({ label: 'W', value: 0, min: 0, step: 1, width: 52, onChange: (v, o) => applyScale('w', v, o.live) });
      hIn = AI.ui.numInput({ label: 'H', value: 0, min: 0, step: 1, width: 52, onChange: (v, o) => applyScale('h', v, o.live) });

      lockBtn = el('button', {
        class: 'ai-icon-btn arrange-btn',
        title: 'Constrain Width and Height Proportions',
        html: ICONS.chain
      });
      lockBtn.addEventListener('click', () => {
        lockProp = !lockProp;
        lockBtn.classList.toggle('active', lockProp);
      });

      const fields = el('div', {},
        el('div', { class: 'ai-row' }, xIn, yIn),
        el('div', { class: 'ai-row' }, wIn, hIn, lockBtn));
      body.append(el('div', { class: 'arrange-tfrow' }, grid, fields));

      rotIn = AI.ui.numInput({
        label: '', value: 0, step: 1, width: 52, unit: '°',
        onChange: (v, o) => { if (!o.live) applyAngle('rotate', v); }
      });
      rotIn.setAttribute('title', 'Rotate — applies on Enter, then resets to 0');
      shearIn = AI.ui.numInput({
        label: '', value: 0, step: 1, width: 52, unit: '°',
        onChange: (v, o) => { if (!o.live) applyAngle('shear', v); }
      });
      shearIn.setAttribute('title', 'Shear — applies on Enter, then resets to 0');
      body.append(el('div', { class: 'ai-row' },
        el('span', { class: 'arrange-glyph', title: 'Rotate', html: ICONS.rotate }), rotIn,
        el('span', { class: 'arrange-glyph', title: 'Shear', html: ICONS.shear }), shearIn));

      this.refresh();
    },
    refresh: tfRefresh
  });
})();

/* ============================== Pathfinder panel ============================== */
(function () {
  let built = false;
  const btns = []; /* {btn, name, op:string|null(local), min} */

  function runPathOp(opName, label, minSel) {
    const ops = AI.pathops;
    if (!ops || typeof ops[opName] !== 'function') return;
    const nodes = AI.selection.get();
    if (nodes.length < minSel) return;
    let res = null;
    try {
      res = ops[opName](nodes);
    } catch (err) {
      console.error('[arrange] pathfinder ' + opName + ' failed', err);
      if (AI.ui && AI.ui.toast) AI.ui.toast('Pathfinder ' + label + ' failed');
      return;
    }
    const arr = res == null ? [] : (Array.isArray(res) ? res : [res]);
    if (arr.length) AI.selection.set(arr);
    AI.commit(label);
  }

  /* Outline: convert every selected path to fill:none / hairline black stroke (local implementation). */
  function runOutline() {
    const paths = [];
    const collect = (n) => {
      if (!n) return;
      if (n.kind === 'path') paths.push(n);
      else if (n.children) n.children.forEach(collect);
    };
    AI.selection.get().forEach(collect);
    if (!paths.length) return;
    AI.model.setStyle(paths, {
      fill: { type: 'none' },
      stroke: { type: 'color', color: '#000000', alpha: 1 },
      strokeWidth: 0.5
    });
    AI.commit('Outline');
  }

  function mkBtn(name, glyph, op, min, run) {
    const btn = el('button', { class: 'ai-icon-btn arrange-btn', title: name, html: glyph });
    btn.addEventListener('click', run);
    btns.push({ btn, name, op, min });
    return btn;
  }

  AI.panels.register({
    id: 'pathfinder', title: 'Pathfinder', order: 520,
    build(body) {
      body.append(
        el('div', { class: 'arrange-caption' }, 'Shape Modes:'),
        el('div', { class: 'ai-row' },
          mkBtn('Unite', ICONS.unite, 'unite', 2, () => runPathOp('unite', 'Unite', 2)),
          mkBtn('Minus Front', ICONS.minusFront, 'minusFront', 2, () => runPathOp('minusFront', 'Minus Front', 2)),
          mkBtn('Intersect', ICONS.intersect, 'intersect', 2, () => runPathOp('intersect', 'Intersect', 2)),
          mkBtn('Exclude', ICONS.exclude, 'exclude', 2, () => runPathOp('exclude', 'Exclude', 2))
        ),
        el('div', { class: 'arrange-caption' }, 'Pathfinders:'),
        el('div', { class: 'ai-row' },
          mkBtn('Divide', ICONS.divide, 'divide', 1, () => runPathOp('divide', 'Divide', 1)),
          mkBtn('Trim', ICONS.trim, 'trim', 2, () => runPathOp('trim', 'Trim', 2)),
          mkBtn('Merge', ICONS.merge, 'merge', 2, () => runPathOp('merge', 'Merge', 2)),
          mkBtn('Crop', ICONS.crop, 'crop', 2, () => runPathOp('crop', 'Crop', 2)),
          mkBtn('Outline', ICONS.outline, null, 1, runOutline)
        )
      );
      built = true;
      this.refresh();
    },
    refresh() {
      if (!built) return;
      const ops = AI.pathops;
      const count = AI.selection.count();
      for (const it of btns) {
        const fnOk = it.op === null || (!!ops && typeof ops[it.op] === 'function');
        it.btn.disabled = !ops || !fnOk || count < it.min;
        it.btn.title = (!ops || !fnOk) ? it.name + ' (unavailable)' : it.name;
      }
    }
  });
})();

})();
