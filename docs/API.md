# Adoby Illistrator — Module API Contract

A browser-based, SVG-rendered vector editor. **Vanilla JS only, no dependencies, no modules/imports** —
every file is a plain script wrapped in an IIFE that registers itself on the global `AI` namespace.

Load order (see index.html): `core.js → geom.js → model.js → canvas.js → ui.js → [your modules] → app.js`.
`app.js` boots on DOMContentLoaded: it builds the chrome from the registries, creates the default document,
then emits `'app:ready'`. **Registries are data until boot** — register tools/panels/commands at script load
time; do NOT touch the DOM or `AI.doc` at load time. If you need the live document, listen for `'app:ready'`.

## Rules for module authors
1. Write ONLY your assigned files. Never edit core files, index.html, or other modules' files.
2. Wrap everything in `(function(){ 'use strict'; ... })();`
3. Never hold node references across commits — after `'doc:changed'`, re-fetch with `AI.model.byId(id)`.
4. Gesture pattern: mutate the model live during a drag (mutators emit `doc:changed` → auto re-render;
   for direct anchor mutation call `AI.model.touch()`), then call `AI.commit('Label')` ONCE at gesture end.
5. Feature-detect optional modules: `if (AI.pathops) ...`, `if (AI.effects) ...`. Degrade gracefully.
6. Icons: inline SVG string, `viewBox="0 0 16 16" width="16" height="16"`, drawn with `stroke="currentColor"
   fill="none" stroke-width="1.2"` (or small `fill="currentColor"` solids). Original, minimal, crisp glyphs.
7. Validate your file with `node --check <file>` before finishing.

## Events — `AI.on(name, fn)` / `AI.emit(name, data)`
`doc:changed` (any model mutation; canvas re-renders), `selection:changed`, `tool:changed` {id},
`view:changed` (zoom/pan), `history:changed`, `color:changed`, `commands:changed`, `tools:changed`,
`canvas:rendered`, `fonts:changed`, `app:ready`.

## Data model
```js
AI.doc = { title, units, colorMode, artboards:[{id,name,x,y,w,h}], activeArtboardId,
           layers:[LayerNode], activeLayerId, guides:[{axis:'x'|'y',pos}], swatches:[{name,paint:Paint}], meta:{} }

Node common: { id, kind, name, visible:true, locked:false }
kind 'layer':  + children:[], color:'#3f8ae0'
kind 'group':  + children:[], clip:false (if true, children[0] is the clip path), opacity:1, blendMode:'normal'
kind 'path':   + subpaths:[Subpath], style:Style, shape:{type:'rect'|'ellipse'|...,...}|null
kind 'text':   + x, y (baseline of 1st line), text:'multiline\nstring', textStyle:TextStyle, style:Style,
                 areaBox:{w,h}|null (area text wraps), pathText:{d,startOffset}|null, matrix:[6]|null
kind 'image':  + x, y, w, h, href(dataURL), matrix:[6]|null, style:{opacity,blendMode,effects}

Subpath: { closed:bool, points:[Anchor] }
Anchor:  { x,y, inX,inY, outX,outY }   // handles ABSOLUTE; handle == anchor pos means "no handle"
Style:   { fill:Paint, stroke:Paint, strokeWidth, cap:'butt'|'round'|'square', join:'miter'|'round'|'bevel',
           miterLimit, dash:[], dashOffset, fillRule:'nonzero'|'evenodd', opacity, blendMode,
           markerStart, markerEnd, effects:[Effect] }
Paint:   {type:'none'} | {type:'color', color:'#rrggbb', alpha:0..1}
       | {type:'linear', angle:deg, stops:[{offset,color,alpha}], units?:'user', coords?:{x1,y1,x2,y2}}
       | {type:'radial', stops:[...], units?:'user', coords?:{cx,cy,r,fx?,fy?}}
TextStyle: { fontFamily, fontSize, fontWeight, fontStyle, leadingAuto, leading, tracking(1/1000 em),
             align:'left'|'center'|'right', underline, strikethrough, textTransform, baselineShift }
Effect:  interpreted by AI.effects (ops/effects.js), e.g. {type:'dropShadow', dx,dy,blur,color,alpha}
```

## AI.model
`newDocument({title,w,h,swatches})`, `create(kind, props)`, `add(node, parent?, index?)` (default active layer),
`remove(nodes)`, `duplicate(nodes)->clones`, `byId(id)`, `getParent(nodeOrId)`, `walk(fn, root?)`,
`drawables({includeHidden,includeLocked})` (leaf nodes bottom→top), `activeLayer()`, `isDrawable(n)`,
`reorder(node, newParent|null, index)`, `bringToFront/bringForward/sendBackward/sendToBack(nodes)`,
`bounds(node, {stroke:bool})`, `applyMatrix(nodes, m)` (paths baked; text/image compose matrix; groups recurse),
`translate(nodes, dx, dy)`, `setStyle(nodes, patch)` (paints cloned), `setTextStyle(nodes, patch)`,
`styleOf(nodes)->Style|null`, `pathD(node)`, `textLines(node)`, `textBounds(node)`, `measureText(str, ts)`,
`leading(ts)`, `defaultStyle()`, `defaultTextStyle()`, `touch()`, `group(nodes)->group`, `ungroup(nodes)->released`,
`activeArtboard()`, `addArtboard(props)`, `removeArtboard(id)`, `uid()`.

## AI.selection
`get()`, `ids()`, `set/add/remove/toggle(nodesOrIds)`, `clear()`, `has(id)`, `isEmpty()`, `count()`,
`bounds({stroke})`. Anchor-level (Direct Selection): `anchorList()->[{nodeId,sp,pt}]`,
`hasAnchor(nodeId,sp,pt)`, `setAnchors(list)`, `addAnchor/toggleAnchor/removeAnchor(nodeId,sp,pt)`,
`clearAnchors()`, `anchorCount()`.

## AI.history / commits
`AI.commit(label)` — snapshot AFTER mutation, once per gesture. `AI.commitDebounced(label, ms?)`.
`AI.history`: `undo() redo() canUndo() canRedo() undoLabel() redoLabel() entries() position() jump(i) reset(label)`.

## AI.geom (subset you'll need)
Matrices `[a,b,c,d,e,f]`: `mat() mul(m,n) inv(m) apply(m,pt) translation(tx,ty) scaling(sx,sy,cx,cy)
rotation(deg,cx,cy) shearing(shxDeg,shyDeg,cx,cy) matToSvg(m) decompose(m)`.
Points: `dist lerp angleDeg norm`. Anchors: `anchor(x,y) hasIn(a) hasOut(a) segCubic(a,b) segIsLine(a,b)`.
Cubics `[p0,p1,p2,p3]`: `evalCubic(c,t) cubicTangent(c,t) splitCubic(c,t) cubicBounds(c) cubicLength(c)`.
Subpaths: `subpathSegments(sp) flattenSubpath(sp,tol) flattenSubpaths(sps,tol) subpathBounds(sp)
subpathsBounds(sps) transformSubpaths(sps,m) reverseSubpath(sp) pointInSubpaths(pt,sps,fillRule)
nearestOnSubpaths(pt,sps)->{dist,sp,seg,t,point} insertAnchor(sp,segIndex,t)->newIndex`.
Shapes: `rectSubpath(x,y,w,h) roundedRectSubpath(x,y,w,h,r) ellipseSubpath(cx,cy,rx,ry)
polylineToSubpath(pts,closed)`. Fitting: `rdp(points,eps) fitCurve(points,maxError)->Subpath|null`.
Path data: `parsePathD(d)->sps toPathD(sps)->d arcToCubics(...)`.
Bounds: `pointsBounds boundsUnion boundsInflate boundsIntersect boundsContain pointInBounds`.

## AI.canvas
View: `zoom panX panY setZoom(z, clientPt?) zoomIn/zoomOut(clientPt?) setPan panBy fitBounds(b)
fitArtboard(id?) fitAll() actualSize()`. Coordinates: `toDoc(clientX,clientY) toClient(pt)
eventPoint(e)->docPt docRectOfViewport()`. `setCursor(css)`, `isSpacePanning()`.
Render: `render()` (rAF-debounced) `renderNow()`, `refreshOverlays()`,
`buildNode(node,{outline,forExport,defs})->el`, `renderToSVGString({artboardId,bounds,background})`.
Hits: `hit(pt,{tolerance,deep,exclude:Set})->{node,leaf}|null` (deep:true digs into groups),
`hitAnchor(pt,nodes?,tol)->{node,sp,pt,which:'anchor'|'in'|'out'}|null`,
`hitSegment(pt,nodes?,tol)->{node,sp,seg,t,point}|null`,
`hitHandle(pt)->{type:'scale'|'rotate',dir:'nw'|'n'|...}|null`, `selectionHandles()->{bounds,handles}`.
Overlays: `drawMarquee(rect|null)`, `showSnapHints(hints)`, `snap(pt,{exclude:Set,tolerance})->{x,y,hints}`.
DOM: `svg viewport contentG overlayDoc overlayScreen defs` (overlayDoc is in doc coords — divide
pixel sizes by `AI.canvas.zoom`).

## AI.tools
```js
AI.tools.register({ id, name, shortcut:'V'|'Shift+E'|'\\', icon:'<svg…>', group:SLOT, flyout:0,
  cursor:'crosshair', selectionUI:'bbox'|'anchors'|'outline'|'none',  // what core draws for selection
  ownsArrowKeys:bool,  // suppress core arrow-nudge
  activate(), deactivate(), pointerDown(e,pt), pointerMove(e,pt), pointerUp(e,pt),
  hover(e,pt), dblClick(e,pt), keyDown(e)->bool(handled), contextMenu(e,pt)->bool });
AI.tools.activate(id); AI.tools.active(); AI.tools.activeId();
```
`pt` is in DOC coordinates; `e` is the raw PointerEvent. Core handles: space-pan, Ctrl+wheel zoom,
pointer capture, tool switch shortcuts. Toolbar slot numbers (`group` / flyout members):
10 Selection[select] · 20 Direct Selection[direct, groupselect] · 30 Magic Wand[magicwand] · 40 Lasso[lasso] ·
50 Pen[pen, penAdd, penDelete, anchorPoint] · 55 Curvature[curvature] · 60 Type[type] ·
70 Line[line, arc, spiral] · 80 Shapes[rect, roundrect, ellipse, polygon, star] ·
90 Brush[brush, blob] · 100 Pencil[pencil, smooth, patheraser] · 110 Eraser[eraser, scissors, knife] ·
120 Rotate[rotate, reflect] · 130 Scale[scale, shear, reshape] · 140 Free Transform[freetransform] ·
150 Shape Builder[shapebuilder] · 160 Gradient[gradient] · 170 Eyedropper[eyedropper, measure] ·
180 Artboard[artboard] · 190 Hand[hand] · 200 Zoom[zoom]

## AI.commands (menus & shortcuts)
```js
AI.commands.register({ id:'object.path.join', title:'Join'|()=>'...', menu:'Object/Path', order:410,
  accel:'Ctrl+J'|[..], enabled():bool, checked():bool, run() });
```
Top menus: File, Edit, Object, Type, Select, Effect, View, Window, Help. Separators are automatic
between different `Math.floor(order/100)` buckets. `menu:null` = shortcut-only.
**Core already owns these ids (do NOT re-register):** edit.undo, edit.redo, edit.deleteSelection,
object.group, object.ungroup, select.all, select.none, view.outlineMode, view.zoomIn, view.zoomOut,
view.fitArtboard, view.fitAll, view.actualSize, view.hideEdges, view.toggleRulers, view.toggleGuides,
view.lockGuides, view.clearGuides, view.smartGuides, view.toggleGrid, view.snapGrid, view.snapPoint,
paint.toggleTarget, paint.swap, paint.default, paint.none, window.panel.* (auto per panel).
Core also handles arrow-key nudging (respects `tool.ownsArrowKeys`).

## AI.panels
```js
AI.panels.register({ id:'layers', title:'Layers', order:100, open:true,
  build(bodyEl){...once...}, refresh(){...on doc/selection/history/color changes when visible...},
  menuItems():[{label,click,checked,disabled}|null] });
AI.panels.toggle(id, show?); AI.panels.element(id); AI.panels.refreshAll();
```
Recommended orders: layers 100(open), color 200(open), swatches 210(open), gradient 220, stroke 300(open),
transparency 310, appearance 320, graphicstyles 330, character 400, paragraph 410, align 500, transform 510,
pathfinder 520, artboards 600, history 610, navigator 620, info 630, links 640, properties 50.

## AI.ui
`dialog({title,body,width,buttons:[{label,primary,onClick,keepOpen}],onClose})->{el,body,close}`,
`prompt(title, fields, opts)->Promise<values|null>` — field {key,label,type:'number'|'text'|'select'|'checkbox'|'color',value,options,min,max,step,unit},
`contextMenu(items,x,y)` — item {label,accel,disabled,checked,click} | null separator,
`toast(msg,ms)`, `hint(text)` (status bar), `numInput({label,value,min,max,step,unit,width,onChange(v,{live})})->el(.setValue)`,
`pickColor({paint,onChange(paint),onDone(paint)})` (color module may override with a richer one),
`paintPreviewCss(paint)->css|null`. DOM helpers: `AI.util.el(tag,attrs,...children)`, `AI.util.svgEl(tag,attrs)`.
CSS classes available: `ai-btn (primary/small) ai-input (num) ai-check ai-row ai-label ai-unit ai-icon-btn (active)
ai-grid ai-sep swatch-grid swatch (selected) row-list row-item (selected)`.

## AI.state / prefs
`AI.state`: tool, fill/stroke (current Paints), strokeWidth, paintTarget:'fill'|'stroke',
viewMode:'preview'|'outline', lastTransform:{matrix,label}|null (set it in transform tools so
Object/Transform/Transform Again can repeat), prefs{units, keyboardIncrement, snap, snapToGrid, snapToPoint,
smartGuides, showRulers, showGrid, showGuides, lockGuides, hideEdges, gridSize, gridSubdiv}.
`AI.getActivePaint()`, `AI.setActivePaint(paint, target?)` (applies to selection, no commit),
`AI.swapPaints()`, `AI.defaultPaints()`. `AI.color`: parse toHex css rgbToHsv hsvToRgb rgbToCmyk cmykToRgb.
`AI.fonts`: `families:[...]`, `loadLocal()->Promise<bool>` (queryLocalFonts), `'fonts:changed'`.

## Extension points registered BY modules (feature-detect before use)
- `AI.pathops` (ops/pathops.js): `unite(nodes) minusFront(nodes) intersect(nodes) exclude(nodes) divide(nodes)`
  → each returns resulting path node(s) already placed in the doc (caller commits);
  `offset(subpaths, delta, join)->subpaths`, `outlineStroke(node)->pathNode`, `simplify(subpaths, tol)->subpaths`,
  `join(nodeA, nodeB?)`, `average(anchors, axis)`, `booleanSubpaths(spsA, spsB, op)->subpaths` (low-level).
- `AI.effects` (ops/effects.js): `apply(node, el, defs)` called by the canvas for `style.effects`;
  `list()` of available effects; Effect menu commands.
- `AI.io` (io/fileio.js): `newDoc() open() save() saveAs() exportDialog() place()`; File menu commands.
- `AI.align` (panels/arrange.js): `align(mode, scope)`, `distribute(mode, scope)`.
- `AI.clipboard` (menus/menus.js): internal clipboard for cut/copy/paste.

## Do NOT
- Use `Date.now()` for ids (use `AI.model.uid()`), fetch external resources, or add libraries.
- Bind global keydown for things `AI.commands.register` can do.
- Call `AI.commit` per pointermove (commit once per gesture).
- Reproduce Adobe's icon artwork; draw your own original glyphs.
