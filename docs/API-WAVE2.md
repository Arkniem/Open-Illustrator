# Wave 2 — Core Extension Contract

Read docs/API.md FIRST (wave-1 contract, still binding). This file adds the wave-2 hooks that
already exist in core (verified working). Everything here is live in js/core.js, js/model.js,
js/canvas.js right now.

## New render hooks (js/canvas.js)
```js
AI.canvas.nodeBuilders.push({ test(node, opts)->bool, build(node, opts, defs)->el|null });
  // FIRST match replaces the default build for that node (brushes, generated containers...).
  // The returned el gets data-id + effects applied by core (finishNode). Return null to fall through.
AI.canvas.paintRenderers['myType'] = (paint, defsEl, node) => ({color:'url(#id)', opacity:1}) | 'url(#id)';
  // Custom Paint types (e.g. {type:'freeform',...}). Consulted BEFORE built-ins, so you may also
  // override 'linear'/'radial' (for midpoint diamonds / radial aspect) — keep output equivalent.
AI.canvas.geometryHooks.push((node, subpaths) => newSubpathsOrNull);
  // Render-time geometry (warp live effects...). NEVER mutate the input; return NEW subpaths or null.
  // Applies to every path node on every render — test cheaply (e.g. check node.style.effects) first.
AI.canvas.decorators.push((contentG) => { ... });
  // Runs after every renderNow (isolation dimming, ghost pattern tiles, dim-images...).
AI.canvas.interceptors.push((phase, e, pt) => boolean);
  // phase: 'down'|'move'|'up'|'dblclick'|'hover'. Return true to consume BEFORE tool routing.
  // Consuming 'down' routes that whole drag ('move' then final 'up') to interceptors only.
AI.canvas.renderGeometry(node) // subpaths after geometry hooks (for hit-testing warped paths)
```

## Built-in new render features (no module code needed)
- **Markers**: style.markerStart/markerEnd ∈ 'arrow'|'triangle'|'circle'|'square'|'bar' now render in
  CORE buildNode (and therefore export correctly). The old post-render hack in panels/appearance.js
  must be REMOVED by the appearance agent.
- **Appearance stacks**: style.extraFills = [{paint, opacity?}], style.extraStrokes =
  [{paint, width, opacity?, cap?, join?, miterLimit?, dash?, dashOffset?, align?, profile?}].
  Rendered as a <g> stack: primary fill, extraFills (array order = bottom→top), primary stroke,
  extraStrokes. data-id sits on the group.
- **Pattern paint**: {type:'pattern', def:{nodes:[Node], w, h}, scale?, rotation?} — tiles in user space.
- **Opacity masks**: group node with mask:true → children[0] is the LUMINANCE mask source
  (white=opaque, black=transparent); composes with clip:true (clip consumes children[0] first).
- **Symbols**: doc.symbols = [{id, name, nodes:[Node]}]. Node kind 'instance' {symbolId, matrix, opacity}.
  AI.model.symbols: all() get(id) create(name, nodes)->sym remove(id) instance(symbolId, matrix?)->node
  instancesOf(symbolId). Instances render/bound/hit/transform like drawables; recursion capped at 8.
- **Variable-width & aligned strokes**: core delegates to AI.strokeGeom.outlineD(node, strokeDef, renderSubpaths)
  -> dString|null whenever node.widthProfile is set OR strokeDef.align ∈ 'inside'|'outside'.
  The width module OWNS AI.strokeGeom. strokeDef = {paint, width, cap, join, dash, align, profile}.
- **Trim view**: AI.state.prefs.trimView clips content to artboards (register the View command for it).
- **Text**: textStyle gained kerning(bool), horizontalScale/verticalScale(%), indentLeft/indentRight/
  indentFirst(px), spaceBefore/spaceAfter(px), baselineShift(px, already existed — now rendered).
  AI.model.textLayout(node) -> {lines:[{text,x,y,width,para,first}]} is the layout authority
  (canvas renders from it; textLines() still returns plain strings).
- **Undo depth**: AI.state.prefs.undoDepth (Preferences should expose it).

## Isolation / live-shapes / stroke-geometry module slots (core consults these)
```js
AI.isolation = {           // isolation module MUST implement exactly this surface
  active: bool,
  allows(node) -> bool,        // hit-testing gate (core calls it)
  isContainer(node) -> bool,   // stops selection climb at the isolated container
  container() -> node|null,    // AI.model.add() targets it while active
  enter(node), exit()
};
AI.liveShapes.applyMatrix(node, m) -> bool  // true = transform absorbed into node.shape params
AI.strokeGeom.outlineD(node, strokeDef, subpaths) -> dString|null
```
Core references are feature-detected — modules install these objects; nothing else may.

## Rules (unchanged from wave 1, plus)
- Each agent writes ONLY its assigned files (new js/wave2/* file + explicitly assigned wave-1 files).
- index.html script tags for js/wave2/* are added by the coordinator, not by agents.
- Interceptors/decorators/hooks MUST be cheap when inactive (first-line bail-out checks).
- Long computations (image trace, planar maps) must chunk via setTimeout and show progress (AI.ui.hint/toast).
- New commands: namespaced ids, container-path menus, feature-detect cross-module APIs.
- Deterministic randomness only (seed from index: fract(sin(i*12.9898)*43758.5453)) — never Math.random
  for geometry that must survive re-render.
