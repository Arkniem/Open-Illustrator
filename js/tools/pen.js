/* Adoby Illistrator — tools/pen.js: the bezier pen family.
   Tools: Pen (P), Add Anchor Point (=), Delete Anchor Point (-),
   Anchor Point (Shift+C), Curvature (Shift+`).
   All tools use selectionUI 'anchors'. */
(function () {
'use strict';

/* ============================== icons (original glyphs) ============================== */
function icon(inner) {
  return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
const NIB_BIG = '<path d="M8 14.6C5.7 12.5 4.3 10 4.3 8A3.7 3.7 0 0 1 8 4.3 3.7 3.7 0 0 1 11.7 8c0 2-1.4 4.5-3.7 6.6z"/>' +
                '<circle cx="8" cy="7.7" r="1.1"/><path d="M8 8.8v3M6.2 1.6h3.6M8 1.6v2.7"/>';
const NIB_SMALL = '<path d="M6 14.6C4 12.8 2.8 10.5 2.8 8.7a3.2 3.2 0 0 1 6.4 0c0 1.8-1.2 4.1-3.2 5.9z"/>' +
                  '<circle cx="6" cy="8.4" r="0.9"/><path d="M6 9.3v2.6"/>';
const ICONS = {
  pen: icon(NIB_BIG),
  penAdd: icon(NIB_SMALL + '<path d="M12.7 1.7v4.4M10.5 3.9h4.4"/>'),
  penDelete: icon(NIB_SMALL + '<path d="M10.5 3.9h4.4"/>'),
  anchorPoint: icon('<path d="M2 12.6C4.4 7.6 6.3 5.6 8 5.6s3.6 2 6 7"/><path d="M9.1 4.6l3.3-2.3"/>' +
    '<circle cx="12.9" cy="1.9" r="1" fill="currentColor" stroke="none"/><rect x="6.9" y="4.5" width="2.2" height="2.2"/>'),
  curvature: icon('<path d="M1.6 11.6C3.6 5 6.6 3.6 8.6 6.1s3.4 5.9 5.8 3.9"/>' +
    '<circle cx="4.7" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="11" cy="8.9" r="1.2" fill="currentColor" stroke="none"/>')
};

/* ============================== cursors ============================== */
function makeCursor(badgeSvg) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22">' +
    '<path d="M5.5 1.5l4.6 4.6-1.5 4.7-2.7 1.5-4.2-4.2 1.5-2.7z" fill="#fff" stroke="#000" stroke-width="1"/>' +
    '<path d="M5.5 1.5l1.6 5.6" fill="none" stroke="#000" stroke-width="1"/>' +
    '<circle cx="7.3" cy="8" r="1" fill="none" stroke="#000" stroke-width="1"/>' +
    (badgeSvg || '') + '</svg>';
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") 5 1, crosshair';
}
function cbadge(d) {
  return '<path d="' + d + '" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>' +
         '<path d="' + d + '" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>';
}
const CUR = {
  pen: makeCursor(''),
  add: makeCursor(cbadge('M13.2 16.5h6.2M16.3 13.4v6.2')),
  del: makeCursor(cbadge('M13.2 16.5h6.2')),
  close: makeCursor(cbadge('M13.5 16.5a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0')),
  cont: makeCursor(cbadge('M13.2 19.6l6.2-6.2')),
  convert: makeCursor(cbadge('M13 19.2l3.3-4.4 3.3 4.4')),
  curv: makeCursor(cbadge('M13 18.8c1.4-3.6 4-3.8 6.2-1.8'))
};

/* ============================== shared helpers ============================== */
function selectedPaths() {
  const out = [];
  const collect = (n) => {
    if (!n || n.locked || n.visible === false) return;
    if (n.kind === 'path') out.push(n);
    else if (n.children) n.children.forEach(collect);
  };
  AI.selection.get().forEach(collect);
  return out;
}
/* selected paths first, then all visible/unlocked path drawables top-most first
   (for hitAnchor, which scans the list front to back) */
function pathNodes() {
  const seen = new Set();
  const out = [];
  for (const n of selectedPaths()) if (!seen.has(n.id)) { seen.add(n.id); out.push(n); }
  const dr = AI.model.drawables();
  for (let i = dr.length - 1; i >= 0; i--) {
    const n = dr[i];
    if (n.kind === 'path' && !seen.has(n.id)) { seen.add(n.id); out.push(n); }
  }
  return out;
}
function snapPoint(pt) {
  const r = AI.canvas.snap(pt);
  return { x: r.x, y: r.y };
}
function constrain45(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (!dx && !dy) return { x: to.x, y: to.y };
  const step = Math.PI / 4;
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  const len = dx * Math.cos(ang) + dy * Math.sin(ang);
  return { x: from.x + Math.cos(ang) * len, y: from.y + Math.sin(ang) * len };
}
function selectAnchor(node, spi, pi) {
  if (!AI.selection.has(node.id) || AI.selection.count() !== 1) AI.selection.set(node);
  AI.selection.setAnchors([{ nodeId: node.id, sp: spi, pt: pi }]);
}
/* click on the endpoint of an existing OPEN subpath -> {node, sp, end:'head'|'tail'} */
function hitOpenEndpoint(pt) {
  const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
  if (!h || h.which !== 'anchor') return null;
  const sp = h.node.subpaths[h.sp];
  if (!sp || sp.closed || !sp.points.length) return null;
  if (h.pt === sp.points.length - 1) return { node: h.node, sp: h.sp, end: 'tail' };
  if (h.pt === 0 && sp.points.length > 1) return { node: h.node, sp: h.sp, end: 'head' };
  return null;
}

/* ============================================================================
   1) PEN
   ============================================================================ */
let working = null;   /* {id, sp} — path being built; new anchors append at the tail */
let pending = null;   /* per-click gesture state */
let rubberEl = null;

function removeRubber() { if (rubberEl) { rubberEl.remove(); rubberEl = null; } }
function endWorking() { working = null; removeRubber(); }
function workingNode() {
  if (!working) return null;
  const n = AI.model.byId(working.id);
  if (!n || n.kind !== 'path') { endWorking(); return null; }
  const sp = n.subpaths[working.sp];
  if (!sp || sp.closed || !sp.points.length) { endWorking(); return null; }
  return n;
}
/* rubber band: pending segment from anchor a to target; closeTo = first anchor when closing */
function drawRubber(a, target, closeTo) {
  removeRubber();
  const z = AI.canvas.zoom;
  let d = 'M' + a.x + ' ' + a.y;
  if (AI.geom.hasOut(a)) {
    const c2x = closeTo ? closeTo.inX : target.x, c2y = closeTo ? closeTo.inY : target.y;
    d += 'C' + a.outX + ' ' + a.outY + ' ' + c2x + ' ' + c2y + ' ' + target.x + ' ' + target.y;
  } else if (closeTo && AI.geom.hasIn(closeTo)) {
    d += 'C' + a.x + ' ' + a.y + ' ' + closeTo.inX + ' ' + closeTo.inY + ' ' + target.x + ' ' + target.y;
  } else {
    d += 'L' + target.x + ' ' + target.y;
  }
  rubberEl = AI.util.svgEl('path', {
    d, fill: 'none', stroke: '#3f8ae0', 'stroke-width': 1 / z, 'pointer-events': 'none'
  });
  AI.canvas.overlayDoc.append(rubberEl);
}

AI.tools.register({
  id: 'pen', name: 'Pen', shortcut: 'P', group: 50, flyout: 0,
  icon: ICONS.pen, cursor: CUR.pen, selectionUI: 'anchors',

  activate() {
    pending = null;
    AI.ui.hint('Pen: click = corner, drag = smooth · click first point closes · Enter/Esc ends · Backspace removes last point');
  },
  deactivate() {
    endWorking();
    pending = null;
    AI.canvas.showSnapHints([]);
    AI.ui.hint('');
  },

  pointerDown(e, pt) {
    removeRubber();
    const z = AI.canvas.zoom, tol = 6 / z;
    const node = workingNode();
    const snapped = snapPoint(pt);

    if (node) {
      const sp = node.subpaths[working.sp];
      const pts = sp.points;
      const first = pts[0], last = pts[pts.length - 1];

      /* click on the FIRST anchor closes the subpath */
      if (pts.length > 1 && AI.geom.dist(pt, first) <= tol) {
        sp.closed = true;
        node.shape = null;
        pending = { kind: 'close', nodeId: node.id, spi: working.sp, anchorIndex: 0,
                    base: { x: first.x, y: first.y }, changed: true, moved: false };
        selectAnchor(node, working.sp, 0);
        AI.model.touch();
        return;
      }
      /* click on the LAST anchor: re-drag its handle, or Alt-click retracts it (corner continuation) */
      if (AI.geom.dist(pt, last) <= tol) {
        pending = { kind: 'retip', nodeId: node.id, spi: working.sp, anchorIndex: pts.length - 1,
                    base: { x: last.x, y: last.y }, alt: !!e.altKey, changed: false, moved: false };
        return;
      }
      /* place a new anchor */
      let p = { x: snapped.x, y: snapped.y };
      if (e.shiftKey) p = constrain45(last, p);
      pts.push(AI.geom.anchor(p.x, p.y));
      pending = { kind: 'add', nodeId: node.id, spi: working.sp, anchorIndex: pts.length - 1,
                  base: { x: p.x, y: p.y }, changed: true, moved: false };
      selectAnchor(node, working.sp, pts.length - 1);
      AI.model.touch();
      return;
    }

    /* --- no working path --- */

    /* continue an existing open path from one of its endpoints */
    const cont = hitOpenEndpoint(pt);
    if (cont) {
      const spp = cont.node.subpaths[cont.sp];
      let reversed = false;
      if (cont.end === 'head') { AI.geom.reverseSubpath(spp); reversed = true; }
      working = { id: cont.node.id, sp: cont.sp };
      const idx = spp.points.length - 1;
      const lastA = spp.points[idx];
      pending = { kind: 'continue', nodeId: cont.node.id, spi: cont.sp, anchorIndex: idx,
                  base: { x: lastA.x, y: lastA.y }, changed: reversed, moved: false };
      selectAnchor(cont.node, cont.sp, idx);
      if (reversed) AI.model.touch();
      return;
    }

    /* click on an anchor of a selected path: just select it (avoid coincident inserts) */
    const ah = AI.canvas.hitAnchor(pt, selectedPaths(), 6);
    if (ah && ah.which === 'anchor') { selectAnchor(ah.node, ah.sp, ah.pt); return; }

    /* click on a segment of a selected path: insert an anchor there */
    const seg = AI.canvas.hitSegment(pt, selectedPaths(), 5);
    if (seg) {
      const idx = AI.geom.insertAnchor(seg.node.subpaths[seg.sp], seg.seg, seg.t);
      seg.node.shape = null;
      selectAnchor(seg.node, seg.sp, idx);
      AI.model.touch();
      AI.commit('Add Anchor Point');
      return;
    }

    /* start a brand new path on the active layer */
    const n = AI.model.create('path', {
      subpaths: [{ closed: false, points: [AI.geom.anchor(snapped.x, snapped.y)] }]
    });
    AI.model.add(n);
    working = { id: n.id, sp: 0 };
    pending = { kind: 'add', nodeId: n.id, spi: 0, anchorIndex: 0,
                base: { x: snapped.x, y: snapped.y }, changed: true, moved: false };
    selectAnchor(n, 0, 0);
  },

  pointerMove(e, pt) {
    if (!pending) return;
    const node = AI.model.byId(pending.nodeId);
    if (!node || node.kind !== 'path') { pending = null; return; }
    const sp = node.subpaths[pending.spi];
    const a = sp && sp.points[pending.anchorIndex];
    if (!a) { pending = null; return; }
    const z = AI.canvas.zoom;
    if (!pending.moved && AI.geom.dist(pt, pending.base) < 2 / z) return;
    pending.moved = true;
    let t = { x: pt.x, y: pt.y };
    if (e.shiftKey) t = constrain45({ x: a.x, y: a.y }, t);
    switch (pending.kind) {
      case 'add':
        a.outX = t.x; a.outY = t.y;
        if (!e.altKey) { a.inX = 2 * a.x - t.x; a.inY = 2 * a.y - t.y; }  /* smooth: mirrored in-handle */
        break;
      case 'close':
        /* dragging while closing shapes the closing segment via the first anchor's in-handle */
        a.inX = 2 * a.x - t.x; a.inY = 2 * a.y - t.y;
        break;
      case 'retip':
        a.outX = t.x; a.outY = t.y;
        if (!pending.alt && !e.altKey) { a.inX = 2 * a.x - t.x; a.inY = 2 * a.y - t.y; }
        pending.changed = true;
        break;
      case 'continue':
        a.outX = t.x; a.outY = t.y;
        pending.changed = true;
        break;
    }
    AI.model.touch();
  },

  pointerUp(e) {
    const p = pending;
    pending = null;
    if (!p) return;
    const node = AI.model.byId(p.nodeId);
    if (!node) { if (p.kind === 'close') endWorking(); return; }
    /* Alt-click (no drag) on the last placed anchor: retract its out-handle -> corner continuation */
    if (p.kind === 'retip' && !p.moved) {
      if (p.alt || e.altKey) {
        const sp = node.subpaths[p.spi];
        const a = sp && sp.points[p.anchorIndex];
        if (a && AI.geom.hasOut(a)) {
          a.outX = a.x; a.outY = a.y;
          AI.model.touch();
          AI.commit('Convert Anchor Point');
        }
      }
      return;
    }
    if (p.changed || p.moved) AI.commit('Pen');
    if (p.kind === 'close') endWorking();
  },

  hover(e, pt) {
    const z = AI.canvas.zoom, tol = 6 / z;
    const res = AI.canvas.snap(pt, { tolerance: 5 });
    AI.canvas.showSnapHints(res.hints);
    let target = { x: res.x, y: res.y };
    const node = workingNode();

    if (node) {
      const sp = node.subpaths[working.sp];
      const pts = sp.points;
      const first = pts[0], last = pts[pts.length - 1];
      if (pts.length > 1 && AI.geom.dist(pt, first) <= tol) {
        AI.canvas.setCursor(CUR.close);
        drawRubber(last, { x: first.x, y: first.y }, first);
        return;
      }
      if (e.altKey && AI.geom.dist(pt, last) <= tol) AI.canvas.setCursor(CUR.convert);
      else AI.canvas.setCursor(CUR.pen);
      if (e.shiftKey) target = constrain45(last, target);
      drawRubber(last, target, null);
      return;
    }

    removeRubber();
    if (hitOpenEndpoint(pt)) { AI.canvas.setCursor(CUR.cont); return; }
    const ah = AI.canvas.hitAnchor(pt, selectedPaths(), 6);
    if (!ah || ah.which !== 'anchor') {
      const seg = AI.canvas.hitSegment(pt, selectedPaths(), 5);
      if (seg) { AI.canvas.setCursor(CUR.add); return; }
    }
    AI.canvas.setCursor(CUR.pen);
  },

  keyDown(e) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (working || pending) { endWorking(); pending = null; return true; }
      return false;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && working) {
      const node = workingNode();
      if (!node) return false;
      const sp = node.subpaths[working.sp];
      sp.points.pop();
      if (!sp.points.length) {
        node.subpaths.splice(working.sp, 1);
        if (!node.subpaths.length) {
          AI.model.remove(node);
          AI.selection.clear();
        }
        endWorking();
      } else {
        selectAnchor(node, working.sp, sp.points.length - 1);
      }
      removeRubber();
      AI.model.touch();
      AI.commit('Delete Anchor Point');
      return true;
    }
    return false;
  }
});

/* ============================================================================
   2) ADD ANCHOR POINT
   ============================================================================ */
function findSegment(pt, tol) {
  return AI.canvas.hitSegment(pt, selectedPaths(), tol) || AI.canvas.hitSegment(pt, undefined, tol);
}
AI.tools.register({
  id: 'penAdd', name: 'Add Anchor Point', shortcut: '=', group: 50, flyout: 1,
  icon: ICONS.penAdd, cursor: CUR.add, selectionUI: 'anchors',
  deactivate() { AI.ui.hint(''); },
  activate() { AI.ui.hint('Add Anchor Point: click a path segment to insert an anchor'); },
  pointerDown(e, pt) {
    const seg = findSegment(pt, 6);
    if (!seg) return;
    /* don't insert a coincident anchor on top of an existing one */
    const near = AI.canvas.hitAnchor(pt, [seg.node], 5);
    if (near && near.which === 'anchor') { selectAnchor(seg.node, near.sp, near.pt); return; }
    const idx = AI.geom.insertAnchor(seg.node.subpaths[seg.sp], seg.seg, seg.t);
    seg.node.shape = null;
    selectAnchor(seg.node, seg.sp, idx);
    AI.model.touch();
    AI.commit('Add Anchor Point');
  },
  hover(e, pt) {
    AI.canvas.setCursor(findSegment(pt, 6) ? CUR.add : CUR.pen);
  }
});
/* keyboard alias: Shift+= is "+" on most layouts */
AI.commands.register({
  id: 'tools.penAdd.activate', title: 'Add Anchor Point Tool', menu: null, accel: 'Shift+=',
  run: () => AI.tools.activate('penAdd')
});

/* ============================================================================
   3) DELETE ANCHOR POINT
   ============================================================================ */
AI.tools.register({
  id: 'penDelete', name: 'Delete Anchor Point', shortcut: '-', group: 50, flyout: 2,
  icon: ICONS.penDelete, cursor: CUR.del, selectionUI: 'anchors',
  deactivate() { AI.ui.hint(''); },
  activate() { AI.ui.hint('Delete Anchor Point: click an anchor to remove it'); },
  pointerDown(e, pt) {
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    if (!h || h.which !== 'anchor') return;
    const node = h.node;
    const sp = node.subpaths[h.sp];
    sp.points.splice(h.pt, 1);
    if (sp.points.length < 2) node.subpaths.splice(h.sp, 1);
    node.shape = null;
    AI.selection.setAnchors([]);
    if (!node.subpaths.length) {
      AI.model.remove(node);
      AI.selection.remove(node);
    } else if (!AI.selection.has(node.id)) {
      AI.selection.set(node);
    }
    AI.model.touch();
    AI.commit('Delete Anchor Point');
  },
  hover(e, pt) {
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    AI.canvas.setCursor(h && h.which === 'anchor' ? CUR.del : CUR.pen);
  }
});

/* ============================================================================
   4) ANCHOR POINT (convert)
   ============================================================================ */
let apDrag = null;
AI.tools.register({
  id: 'anchorPoint', name: 'Anchor Point', shortcut: 'Shift+C', group: 50, flyout: 3,
  icon: ICONS.anchorPoint, cursor: CUR.convert, selectionUI: 'anchors',
  activate() {
    apDrag = null;
    AI.ui.hint('Anchor Point: click smooth anchor = corner · drag from anchor = smooth · drag a handle to break the pair');
  },
  deactivate() { apDrag = null; AI.ui.hint(''); },

  pointerDown(e, pt) {
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    if (!h) {
      /* click a path to select it so its anchors/handles become visible */
      const hit = AI.canvas.hit(pt, { deep: true });
      if (hit && hit.leaf && hit.leaf.kind === 'path') AI.selection.set(hit.leaf);
      return;
    }
    if (!AI.selection.has(h.node.id)) AI.selection.set(h.node);
    if (h.which === 'in' || h.which === 'out') {
      AI.selection.addAnchor(h.node.id, h.sp, h.pt);
      apDrag = { kind: 'handle', nodeId: h.node.id, spi: h.sp, pi: h.pt, which: h.which,
                 base: { x: pt.x, y: pt.y }, moved: false };
      return;
    }
    AI.selection.setAnchors([{ nodeId: h.node.id, sp: h.sp, pt: h.pt }]);
    apDrag = { kind: 'anchor', nodeId: h.node.id, spi: h.sp, pi: h.pt,
               base: { x: pt.x, y: pt.y }, moved: false };
  },

  pointerMove(e, pt) {
    if (!apDrag) return;
    const node = AI.model.byId(apDrag.nodeId);
    if (!node || node.kind !== 'path') { apDrag = null; return; }
    const sp = node.subpaths[apDrag.spi];
    const a = sp && sp.points[apDrag.pi];
    if (!a) { apDrag = null; return; }
    const z = AI.canvas.zoom;
    if (!apDrag.moved && AI.geom.dist(pt, apDrag.base) < 2 / z) return;
    apDrag.moved = true;
    let t = { x: pt.x, y: pt.y };
    if (e.shiftKey) t = constrain45({ x: a.x, y: a.y }, t);
    if (apDrag.kind === 'handle') {
      /* break the pair: move only the grabbed handle */
      if (apDrag.which === 'out') { a.outX = t.x; a.outY = t.y; }
      else { a.inX = t.x; a.inY = t.y; }
    } else {
      /* drag FROM an anchor pulls out symmetric smooth handles */
      a.outX = t.x; a.outY = t.y;
      a.inX = 2 * a.x - t.x; a.inY = 2 * a.y - t.y;
    }
    node.shape = null;
    AI.model.touch();
  },

  pointerUp() {
    if (!apDrag) return;
    if (apDrag.moved) { AI.commit('Convert Anchor Point'); apDrag = null; return; }
    if (apDrag.kind === 'anchor') {
      const node = AI.model.byId(apDrag.nodeId);
      const sp = node && node.kind === 'path' && node.subpaths[apDrag.spi];
      const a = sp && sp.points[apDrag.pi];
      /* click (no drag) on a smooth anchor makes it a corner */
      if (a && (AI.geom.hasIn(a) || AI.geom.hasOut(a))) {
        a.inX = a.x; a.inY = a.y; a.outX = a.x; a.outY = a.y;
        node.shape = null;
        AI.model.touch();
        AI.commit('Convert Anchor Point');
      }
    }
    apDrag = null;
  },

  hover(e, pt) {
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    AI.canvas.setCursor(h ? CUR.convert : CUR.pen);
  }
});

/* ============================================================================
   5) CURVATURE
   ============================================================================ */
let cw = null;        /* {id, sp} working path */
let cwDrag = null;
let cwPreviewEl = null;

function removeCwPreview() { if (cwPreviewEl) { cwPreviewEl.remove(); cwPreviewEl = null; } }
function cwNode() {
  if (!cw) return null;
  const n = AI.model.byId(cw.id);
  if (!n || n.kind !== 'path') { cw = null; return null; }
  const sp = n.subpaths[cw.sp];
  if (!sp || sp.closed || !sp.points.length) { cw = null; return null; }
  return n;
}
/* catmull-rom style auto-smoothing: handle = (next - prev) / 6 */
function smoothAnchor(sp, i) {
  const pts = sp.points, n = pts.length;
  const p = pts[i];
  if (!p) return;
  if (p.corner || n < 2) { p.inX = p.x; p.inY = p.y; p.outX = p.x; p.outY = p.y; return; }
  const prev = i > 0 ? pts[i - 1] : (sp.closed ? pts[n - 1] : null);
  const next = i < n - 1 ? pts[i + 1] : (sp.closed ? pts[0] : null);
  let dx = 0, dy = 0;
  if (prev && next) { dx = (next.x - prev.x) / 6; dy = (next.y - prev.y) / 6; }
  else if (next) { dx = (next.x - p.x) / 6; dy = (next.y - p.y) / 6; }
  else if (prev) { dx = (p.x - prev.x) / 6; dy = (p.y - prev.y) / 6; }
  p.inX = p.x - dx; p.inY = p.y - dy;
  p.outX = p.x + dx; p.outY = p.y + dy;
  if (!sp.closed) {
    if (i === 0) { p.inX = p.x; p.inY = p.y; }
    if (i === n - 1) { p.outX = p.x; p.outY = p.y; }
  }
}
function smoothAll(sp) { for (let i = 0; i < sp.points.length; i++) smoothAnchor(sp, i); }
function smoothAround(sp, i) {
  const n = sp.points.length;
  for (const k of [i - 1, i, i + 1]) {
    let j = k;
    if (sp.closed) j = ((k % n) + n) % n;
    if (j >= 0 && j < n) smoothAnchor(sp, j);
  }
}

AI.tools.register({
  id: 'curvature', name: 'Curvature', shortcut: 'Shift+`', group: 55,
  icon: ICONS.curvature, cursor: CUR.curv, selectionUI: 'anchors',

  activate() {
    cwDrag = null;
    AI.ui.hint('Curvature: click to add smooth points · double-click a point toggles corner · drag a point to move it · Esc ends');
  },
  deactivate() {
    cw = null;
    cwDrag = null;
    removeCwPreview();
    AI.canvas.showSnapHints([]);
    AI.ui.hint('');
  },

  pointerDown(e, pt) {
    removeCwPreview();
    const z = AI.canvas.zoom, tol = 6 / z;
    const node = cwNode();

    /* clicking the working path's first anchor closes it */
    if (node) {
      const sp = node.subpaths[cw.sp];
      if (sp.points.length > 1 && AI.geom.dist(pt, sp.points[0]) <= tol) {
        sp.closed = true;
        node.shape = null;
        smoothAll(sp);
        AI.model.touch();
        AI.commit('Curvature');
        cw = null;
        return;
      }
    }

    /* clicking any existing anchor drags it (with live re-smoothing) */
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    if (h && h.which === 'anchor') {
      if (!AI.selection.has(h.node.id)) AI.selection.set(h.node);
      AI.selection.setAnchors([{ nodeId: h.node.id, sp: h.sp, pt: h.pt }]);
      cwDrag = { nodeId: h.node.id, spi: h.sp, pi: h.pt, base: { x: pt.x, y: pt.y }, moved: false, added: false };
      return;
    }

    const snapped = snapPoint(pt);
    if (node) {
      /* append a point and re-smooth the whole subpath */
      const sp = node.subpaths[cw.sp];
      sp.points.push(AI.geom.anchor(snapped.x, snapped.y));
      smoothAll(sp);
      node.shape = null;
      selectAnchor(node, cw.sp, sp.points.length - 1);
      AI.model.touch();
      cwDrag = { nodeId: node.id, spi: cw.sp, pi: sp.points.length - 1,
                 base: { x: snapped.x, y: snapped.y }, moved: false, added: true };
      return;
    }

    /* start a new path */
    const n = AI.model.create('path', {
      subpaths: [{ closed: false, points: [AI.geom.anchor(snapped.x, snapped.y)] }]
    });
    AI.model.add(n);
    cw = { id: n.id, sp: 0 };
    selectAnchor(n, 0, 0);
    cwDrag = { nodeId: n.id, spi: 0, pi: 0, base: { x: snapped.x, y: snapped.y }, moved: false, added: true };
  },

  pointerMove(e, pt) {
    if (!cwDrag) return;
    const node = AI.model.byId(cwDrag.nodeId);
    if (!node || node.kind !== 'path') { cwDrag = null; return; }
    const sp = node.subpaths[cwDrag.spi];
    const p = sp && sp.points[cwDrag.pi];
    if (!p) { cwDrag = null; return; }
    const z = AI.canvas.zoom;
    if (!cwDrag.moved && AI.geom.dist(pt, cwDrag.base) < 2 / z) return;
    cwDrag.moved = true;
    const snapped = snapPoint(pt);
    const dx = snapped.x - p.x, dy = snapped.y - p.y;
    p.x = snapped.x; p.y = snapped.y;
    p.inX += dx; p.inY += dy; p.outX += dx; p.outY += dy;
    smoothAround(sp, cwDrag.pi);
    node.shape = null;
    AI.model.touch();
  },

  pointerUp() {
    if (cwDrag && (cwDrag.moved || cwDrag.added)) AI.commit('Curvature');
    cwDrag = null;
  },

  dblClick(e, pt) {
    /* toggle corner/smooth on the clicked point */
    const h = AI.canvas.hitAnchor(pt, pathNodes(), 6);
    if (!h || h.which !== 'anchor') return;
    const sp = h.node.subpaths[h.sp];
    const p = sp.points[h.pt];
    p.corner = !p.corner;
    if (p.corner) { p.inX = p.x; p.inY = p.y; p.outX = p.x; p.outY = p.y; }
    else smoothAnchor(sp, h.pt);
    h.node.shape = null;
    AI.model.touch();
    AI.commit('Convert Anchor Point');
  },

  hover(e, pt) {
    removeCwPreview();
    const z = AI.canvas.zoom, tol = 6 / z;
    const res = AI.canvas.snap(pt, { tolerance: 5 });
    AI.canvas.showSnapHints(res.hints);
    const node = cwNode();
    if (!node) { AI.canvas.setCursor(CUR.curv); return; }
    const sp = node.subpaths[cw.sp];
    const closing = sp.points.length > 1 && AI.geom.dist(pt, sp.points[0]) <= tol;
    AI.canvas.setCursor(closing ? CUR.close : CUR.curv);
    /* preview: the path as it would look with the hovered point appended (or closed) */
    const temp = AI.util.clone(sp);
    if (closing) temp.closed = true;
    else temp.points.push(AI.geom.anchor(res.x, res.y));
    smoothAll(temp);
    cwPreviewEl = AI.util.svgEl('path', {
      d: AI.geom.toPathD([temp]), fill: 'none', stroke: '#3f8ae0',
      'stroke-width': 1 / z, 'stroke-dasharray': (4 / z) + ' ' + (3 / z), 'pointer-events': 'none'
    });
    AI.canvas.overlayDoc.append(cwPreviewEl);
  },

  keyDown(e) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (cw || cwDrag) { cw = null; cwDrag = null; removeCwPreview(); return true; }
      return false;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && cw) {
      const node = cwNode();
      if (!node) return false;
      const sp = node.subpaths[cw.sp];
      sp.points.pop();
      if (!sp.points.length) {
        node.subpaths.splice(cw.sp, 1);
        if (!node.subpaths.length) {
          AI.model.remove(node);
          AI.selection.clear();
        }
        cw = null;
      } else {
        smoothAll(sp);
        AI.selection.setAnchors([{ nodeId: node.id, sp: cw.sp, pt: sp.points.length - 1 }]);
      }
      removeCwPreview();
      AI.model.touch();
      AI.commit('Delete Anchor Point');
      return true;
    }
    return false;
  }
});

})();
