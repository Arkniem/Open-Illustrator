# Adoby Illistrator — Feature Matrix

Gap analysis of Adoby Illistrator (our original SVG vector editor) against the real Adobe Illustrator CC (2024–2026) feature set. Compiled from seven research inventories (Tools, File & Edit, Object, Effect, View/Window/Help, Panels, cross-cutting Behaviors) plus a synthesized Type & Select menu inventory. All descriptions are our own words.

**Legend**
- ✅ Built — shipped in wave 1
- ⚠️ Partial — built in simplified form; the note says what is missing
- 🔜 Wave 2 — not built yet, implementable in the browser
- 🖥️ Wave 3 — needs the desktop (Electron) shell: real file system, OS fonts, file watchers, printing internals
- ❌ Out of scope — cloud/AI/services/prepress/legacy; reason given per row

**Counts:** 685 feature rows (~1,100 inventoried Illustrator features covered) — ✅ Built 194 · ⚠️ Partial 45 · 🔜 Wave 2 358 · 🖥️ Wave 3 8 · ❌ Out of scope 80

Some rows bundle several closely related inventoried items (e.g. one row covers all nine graph tools); every researched feature is named in its row. Roughly 1,100 inventoried features are covered.

---

## 1. Tools

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Selection Tool (V) | Toolbar | ✅ Built | Move/scale whole objects and groups |
| Direct Selection Tool (A) | Toolbar > Direct Selection flyout | ✅ Built | Anchor/segment editing |
| Group Selection Tool | Toolbar > Direct Selection flyout | ✅ Built | Click-escalates through nested groups |
| Magic Wand Tool (Y) | Toolbar | ✅ Built | Similar-attribute selection; tolerance options panel still to add (see Panels) |
| Lasso Tool (Q) | Toolbar | ✅ Built | Freehand anchor/segment marquee |
| Pen Tool (P) | Toolbar > Pen flyout | ✅ Built | Straight + Bezier segments |
| Add Anchor Point Tool (+) | Toolbar > Pen flyout | ✅ Built | |
| Delete Anchor Point Tool (-) | Toolbar > Pen flyout | ✅ Built | |
| Anchor Point (Convert) Tool (Shift+C) | Toolbar > Pen flyout | ✅ Built | Smooth/corner conversion, handle dragging |
| Curvature Tool | Toolbar | ✅ Built | Point-drop smooth-curve drawing |
| Type Tool (T) | Toolbar > Type flyout | ✅ Built | Point + area text with inline editing |
| Area Type Tool | Toolbar > Type flyout | ✅ Built | Text inside a closed path |
| Type on a Path Tool | Toolbar > Type flyout | ✅ Built | Baseline follows a path |
| Vertical Type / Vertical Area Type / Vertical Type on a Path | Toolbar > Type flyout | 🔜 Wave 2 | Vertical writing mode: per-glyph vertical layout in our text engine |
| Touch Type Tool (Shift+T) | Toolbar > Type flyout | 🔜 Wave 2 | Per-character move/scale/rotate while text stays live; store per-glyph transforms |
| Line Segment Tool (\) | Toolbar > Line flyout | ✅ Built | |
| Arc Tool | Toolbar > Line flyout | ✅ Built | |
| Spiral Tool | Toolbar > Line flyout | ✅ Built | |
| Rectangular Grid Tool | Toolbar > Line flyout | 🔜 Wave 2 | Parametric grid of row/column dividers; simple generator |
| Polar Grid Tool | Toolbar > Line flyout | 🔜 Wave 2 | Concentric + radial dividers; simple generator |
| Rectangle Tool (M) | Toolbar > Rectangle flyout | ✅ Built | Live corner widgets are the missing piece (see Behaviors > Live shapes) |
| Rounded Rectangle Tool | Toolbar > Rectangle flyout | ✅ Built | |
| Ellipse Tool (L) | Toolbar > Rectangle flyout | ✅ Built | Live pie-angle widget not built (see Live shapes) |
| Polygon Tool | Toolbar > Rectangle flyout | ✅ Built | |
| Star Tool | Toolbar > Rectangle flyout | ✅ Built | |
| Flare Tool | Toolbar > Rectangle flyout | 🔜 Wave 2 | Procedural center/halo/rays/rings group using screen blend modes |
| Paintbrush Tool (B) | Toolbar > Paintbrush flyout | ⚠️ Partial | Freehand stroked paths work; no brush definitions (calligraphic/art/scatter/pattern/bristle) applied to strokes yet |
| Blob Brush Tool (Shift+B) | Toolbar > Paintbrush flyout | ✅ Built | Paints merged filled shapes |
| Shaper Tool (Shift+N) | Toolbar > Pencil flyout | 🔜 Wave 2 | Gesture recognition to exact shapes + scribble merge/punch (5 inventoried behaviors, see Behaviors) |
| Pencil Tool (N) | Toolbar > Pencil flyout | ✅ Built | Draw and redraw-to-reshape |
| Smooth Tool | Toolbar > Pencil flyout | ✅ Built | |
| Path Eraser Tool | Toolbar > Pencil flyout | ✅ Built | |
| Join Tool | Toolbar > Pencil flyout | 🔜 Wave 2 | Scrub gesture joins/trims crossing ends (menu Join command already exists) |
| Eraser Tool (Shift+E) | Toolbar > Eraser flyout | ✅ Built | Boolean-subtract erasing |
| Scissors Tool (C) | Toolbar > Eraser flyout | ✅ Built | Splits paths at click |
| Knife Tool | Toolbar > Eraser flyout | ✅ Built | Freehand slice into closed faces |
| Rotate Tool (R) | Toolbar > Rotate flyout | ✅ Built | Movable reference point |
| Reflect Tool (O) | Toolbar > Rotate flyout | ✅ Built | |
| Scale Tool (S) | Toolbar > Scale flyout | ✅ Built | |
| Shear Tool | Toolbar > Scale flyout | ✅ Built | |
| Reshape Tool | Toolbar > Scale flyout | ✅ Built | |
| Width Tool (Shift+W) | Toolbar > Width flyout | 🔜 Wave 2 | Variable stroke width: no native SVG support — generate outline geometry live from width points; save profiles to Stroke panel |
| Liquify: Warp Tool (Shift+R) | Toolbar > Width flyout | 🔜 Wave 2 | Brush-radius vertex displacement over densified path points |
| Liquify: Twirl Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, rotational field |
| Liquify: Pucker Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, inward pull (Pucker & Bloat effect already exists) |
| Liquify: Bloat Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, outward push |
| Liquify: Scallop Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, curved edge noise |
| Liquify: Crystallize Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, spiked edge noise |
| Liquify: Wrinkle Tool | Toolbar > Width flyout | 🔜 Wave 2 | Same engine, ridged edge noise |
| Free Transform Tool (E) | Toolbar > Free Transform flyout | ⚠️ Partial | Scale/rotate/shear widget built; free-distort and perspective-distort corner modes still to add |
| Puppet Warp Tool | Toolbar > Free Transform flyout | 🔜 Wave 2 | Triangulated mesh + pin-based deformation; heavy but browser-doable (no ML pin suggestions) |
| Shape Builder Tool (Shift+M) | Toolbar > Shape Builder flyout | ⚠️ Partial | Simplified region merge/erase built; needs full planar-map faces, cross-object style pickup, edge erasing |
| Live Paint Bucket Tool (K) | Toolbar > Shape Builder flyout | 🔜 Wave 2 | Requires Live Paint groups (planar faces + gap detection) |
| Live Paint Selection Tool (Shift+L) | Toolbar > Shape Builder flyout | 🔜 Wave 2 | Face/edge selection inside Live Paint groups |
| Perspective Grid Tool (Shift+P) | Toolbar > Perspective flyout | 🔜 Wave 2 | 1/2/3-point grid overlay with vanishing-point handles |
| Perspective Selection Tool (Shift+V) | Toolbar > Perspective flyout | 🔜 Wave 2 | Plane-projected move/scale of attached objects |
| Mesh Tool (U) | Toolbar | 🔜 Wave 2 | Gradient mesh is hard-partial in SVG: browsers never shipped SVG2 mesh gradients — nearest approximations are overlapping blurred freeform-gradient point clouds, or rasterizing the mesh via canvas/feImage |
| Gradient Tool (G) | Toolbar | ✅ Built | On-canvas annotator for linear/radial; freeform gradient type is a wave-2 gap (see Gradient panel) |
| Eyedropper Tool (I) | Toolbar > Eyedropper flyout | ✅ Built | Samples fill/stroke/appearance |
| Measure Tool | Toolbar > Eyedropper flyout | ✅ Built | Reports to Info panel |
| Dimension Tool (2025) | Toolbar > Eyedropper flyout | 🔜 Wave 2 | Live linear/angular/radial dimension callouts that re-measure on edit |
| Blend Tool (W) | Toolbar | 🔜 Wave 2 | Step interpolation of shape + color between objects; pairs with Object > Blend |
| Symbol Sprayer Tool (Shift+S) | Toolbar > Symbolism flyout | 🔜 Wave 2 | Sprays instance sets; needs symbols engine first |
| Symbolism adjusters (Shifter, Scruncher, Sizer, Spinner, Stainer, Screener, Styler) | Toolbar > Symbolism flyout | 🔜 Wave 2 | Brush-field edits over instances in a sprayed set |
| Graph tools (Column, Stacked Column, Bar, Stacked Bar, Line, Area, Scatter, Pie, Radar) | Toolbar > Graph flyout | 🔜 Wave 2 | One chart generator + data-entry sheet; regenerable graph objects (pairs with Object > Graph) |
| Artboard Tool (Shift+O) | Toolbar | ✅ Built | Create/resize/duplicate on canvas |
| Slice Tool (Shift+K) + Slice Selection Tool | Toolbar > Slice flyout | ❌ Out of scope | Legacy web-slicing workflow; superseded by artboard/asset export (planned wave 2) |
| Hand Tool (H) | Toolbar | ✅ Built | Spacebar temporary pan |
| Rotate View Tool (Shift+H) | Toolbar > Hand flyout | 🔜 Wave 2 | Non-destructive canvas rotation on the viewport transform |
| Print Tiling Tool | Toolbar > Hand flyout | ❌ Out of scope | Prepress page-grid placement; our print path is intentionally simple |
| Zoom Tool (Z) | Toolbar | ✅ Built | |
| Fill and Stroke wells | Toolbar bottom | ✅ Built | X toggles target, Shift+X swaps, D resets defaults |
| Color / Gradient / None buttons | Toolbar bottom | ⚠️ Partial | Wells + None built; one-key "apply last solid (<) / last gradient (>) / none (/)" buttons still to add |
| Drawing Mode selector (Normal / Behind / Inside) | Toolbar bottom | 🔜 Wave 2 | Behind inserts below selection; Inside auto-targets a clipping mask; Shift+D cycles |
| Change Screen Mode (F) | Toolbar bottom | 🔜 Wave 2 | Normal / full screen / presentation via Fullscreen API |
| Edit Toolbar (All Tools drawer) | Toolbar bottom | 🔜 Wave 2 | User-customizable tool strip (pairs with Window > Toolbars) |

## 2. File & Edit

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| New… (Ctrl+N) | File | ✅ Built | New-document dialog with size/artboards |
| New from Template… | File | 🔜 Wave 2 | Open a .aidoc as an untitled copy; template flag in metadata |
| Open… (Ctrl+O) | File | ✅ Built | .aidoc + SVG import |
| Open Recent Files | File | 🔜 Wave 2 | Persist recent list (localStorage web, OS recent docs on desktop) |
| Browse in Bridge… | File | ❌ Out of scope | Adobe companion app |
| Close / Close All | File | 🔜 Wave 2 | Single document today; multi-document tabs planned |
| Save (Ctrl+S) | File | ✅ Built | Silent save on desktop; download/FS-Access in browser |
| Save As… | File | ✅ Built | |
| Save a Copy… | File | 🔜 Wave 2 | Trivial: write duplicate without retargeting the working file |
| Save as Template… | File | 🔜 Wave 2 | With New from Template |
| Save Selected Slices… | File | ❌ Out of scope | Legacy slicing |
| Revert (F12) | File | 🔜 Wave 2 | Reload last-saved snapshot (autosave store already keeps one) |
| Search Adobe Stock… | File | ❌ Out of scope | Adobe marketplace service |
| Place… (Shift+Ctrl+P) | File | ⚠️ Partial | Image placing built (embedded); linked placement, replace, import options, multi-file place cursor missing — true linking needs desktop file watching (wave 3) |
| Export For Screens… / Export Selection… | File > Export | 🔜 Wave 2 | Batch per-artboard/per-asset export at multiple scales/suffixes/formats |
| Export As… | File > Export | ⚠️ Partial | SVG/PNG/JPEG built; TIFF/PSD/DWG/DXF/EMF/WMF/TGA/CSS/TXT not planned (niche interchange formats) |
| PDF save/export | File | 🖥️ Wave 3 | Via Electron printToPDF or a PDF writer in the shell |
| Save for Web (Legacy)… | File > Export | ❌ Out of scope | Deprecated optimizer; normal export covers it |
| Package… | File | 🖥️ Wave 3 | Collect document + images + fonts into a folder; needs real file system |
| Scripts (ImageTracing, SaveDocsAsPDF, SaveDocsAsSVG, Other Script…) | File > Scripts | 🔜 Wave 2 | User scripting against our documented AI.* API (docs/API.md); sandboxed JS instead of ExtendScript |
| Document Setup… (Alt+Ctrl+P) | File | ✅ Built | Units/canvas options; bleed + transparency-grid options to extend |
| Document Color Mode: RGB | File > Document Color Mode | ✅ Built | Native color space of SVG |
| Document Color Mode: CMYK | File > Document Color Mode | ❌ Out of scope | No ICC pipeline in browsers; CMYK stays an input aid in the Color panel |
| File Info… (XMP) | File | 🔜 Wave 2 | Title/author/copyright metadata stored in .aidoc and exported into SVG metadata |
| Print… (Ctrl+P) | File | ✅ Built | Desktop shell prints; browser falls back to window.print |
| Exit (Ctrl+Q) | File | ✅ Built | Desktop shell; browser tab close with unsaved-changes guard |
| Device Central | File | ❌ Out of scope | Removed from Illustrator itself |
| Undo / Redo | Edit | ✅ Built | Snapshot history, 100 steps, labeled entries |
| Cut / Copy / Paste | Edit | ✅ Built | |
| Paste in Front (Ctrl+F) | Edit | ✅ Built | |
| Paste in Back (Ctrl+B) | Edit | ✅ Built | |
| Paste in Place | Edit | ✅ Built | |
| Paste on All Artboards | Edit | ✅ Built | |
| Paste without Formatting | Edit | 🔜 Wave 2 | Strip text styling on paste |
| Clear | Edit | ✅ Built | |
| Find and Replace… / Find Next | Edit | 🔜 Wave 2 | Text search across text objects with case/whole-word options |
| Spelling (Auto Spell Check, Check Spelling…, Edit Custom Dictionary…) | Edit > Spelling | 🔜 Wave 2 | Dictionary library (e.g. WASM hunspell) + squiggle overlay + user word list |
| Recolor Artwork… | Edit > Edit Colors | 🔜 Wave 2 | Color-wheel remap of all selection colors, harmony link, reduce-to-N — major wave-2 feature (no Firefly Generative Recolor: ❌ AI service) |
| Adjust Color Balance… | Edit > Edit Colors | 🔜 Wave 2 | Channel percentage shifts |
| Blend Front to Back / Horizontally / Vertically | Edit > Edit Colors | 🔜 Wave 2 | Interpolate fill colors across selected objects |
| Convert to Grayscale / Invert Colors / Saturate… | Edit > Edit Colors | 🔜 Wave 2 | Straight RGB math on fills/strokes |
| Convert to CMYK / Convert to RGB | Edit > Edit Colors | ❌ Out of scope | Nominal without ICC profiles; document stays RGB |
| Overprint Black… | Edit > Edit Colors | ❌ Out of scope | Prepress ink behavior |
| Edit Original | Edit | 🖥️ Wave 3 | Open linked file in its source app; needs linked files + OS shell |
| Transparency Flattener Presets… | Edit | ❌ Out of scope | Prepress flattening |
| Print Presets… / Adobe PDF Presets… | Edit | ❌ Out of scope | Prepress preset management; our print/PDF paths are simple |
| SWF Presets… | Edit | ❌ Out of scope | Flash removed from Illustrator itself |
| Perspective Grid Presets… | Edit | 🔜 Wave 2 | Ships with the perspective grid feature |
| Color Settings… / Assign Profile… | Edit | ❌ Out of scope | ICC color management |
| Keyboard Shortcuts… | Edit | 🔜 Wave 2 | Editable shortcut sets over the command registry (full list already shown in Help) |
| Define Pattern (legacy) | Edit | 🔜 Wave 2 | Folded into the pattern-swatch engine (Object > Pattern > Make) |
| Tracing Presets… (legacy) | Edit | ❌ Out of scope | Superseded by Image Trace presets (planned with Image Trace) |
| Preferences: General (Ctrl+K) | Edit > Preferences | ⚠️ Partial | Preferences + theme exist; keyboard increment, corner radius default, tooltips, reset-warnings to add |
| Preferences: Selection & Anchor Display | Edit > Preferences | 🔜 Wave 2 | Tolerance, anchor/handle size, object-selection-by-path |
| Preferences: Type | Edit > Preferences | 🔜 Wave 2 | Size/leading increments, recent fonts count |
| Preferences: Units | Edit > Preferences | ⚠️ Partial | Units set per document in Document Setup; separate stroke/type units to add |
| Preferences: Guides & Grid | Edit > Preferences | 🔜 Wave 2 | Colors, styles, gridline spacing/subdivisions |
| Preferences: Smart Guides | Edit > Preferences | 🔜 Wave 2 | Tolerance, categories, construction angles |
| Preferences: Slices | Edit > Preferences | ❌ Out of scope | Slices excluded |
| Preferences: Hyphenation | Edit > Preferences | 🔜 Wave 2 | With paragraph composer work |
| Preferences: Plug-ins & Scratch Disks | Edit > Preferences | ❌ Out of scope | No scratch disks in a browser app; extensibility handled by our script API instead |
| Preferences: User Interface | Edit > Preferences | ⚠️ Partial | Light/dark theme built; UI scale and panel auto-collapse to add |
| Preferences: Performance | Edit > Preferences | ⚠️ Partial | Undo count fixed at 100 today; make configurable. GPU toggle N/A in browser |
| Preferences: File Handling | Edit > Preferences | ⚠️ Partial | Autosave + recovery built; interval/toggles to expose |
| Preferences: Clipboard Handling | Edit > Preferences | ⚠️ Partial | System SVG/PNG clipboard works on desktop; format preferences to expose |
| Preferences: Appearance of Black | Edit > Preferences | ❌ Out of scope | Print-ink display policy |
| Preferences: Devices (stylus/touch) | Edit > Preferences | 🔜 Wave 2 | PointerEvents expose pressure/tilt — feeds brush dynamics |

## 3. Object

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Transform Again (Ctrl+D) | Object > Transform | ✅ Built | |
| Move… / Rotate… / Reflect… / Scale… / Shear… dialogs | Object > Transform | ✅ Built | Numeric dialogs with Copy |
| Transform Each… | Object > Transform | ✅ Built | Random variation option to verify/extend |
| Reset Bounding Box | Object > Transform | ✅ Built | |
| Bring to Front / Bring Forward / Send Backward / Send to Back | Object > Arrange | ✅ Built | |
| Send to Current Layer | Object > Arrange | 🔜 Wave 2 | Trivial re-parent to active layer |
| Align/Distribute (lives in Align panel) | Align panel | ✅ Built | See Panels > Align |
| Group / Ungroup | Object | ✅ Built | |
| Lock > Selection (Ctrl+2) / Unlock All | Object > Lock | ✅ Built | |
| Lock > All Artwork Above / Other Layers | Object > Lock | 🔜 Wave 2 | Simple stacking/layer sweeps |
| Hide > Selection (Ctrl+3) / Show All | Object > Hide | ✅ Built | |
| Hide > All Artwork Above / Other Layers | Object > Hide | 🔜 Wave 2 | Same sweeps as Lock |
| Crop Image | Object | 🔜 Wave 2 | Destructive raster crop via canvas re-encode |
| Rasterize… | Object | ✅ Built | Vector-to-image conversion |
| Create Gradient Mesh… | Object | 🔜 Wave 2 | Approximation only (see Mesh Tool row): freeform-gradient point grid or canvas rasterization |
| Create Object Mosaic… | Object | 🔜 Wave 2 | Sample placed image into an N×M rect grid — easy win |
| Create Trim Marks | Object | 🔜 Wave 2 | Plain vector crop-mark generation around bounds |
| Flatten Transparency… | Object | ❌ Out of scope | Prepress flattening; SVG keeps live transparency |
| Make Pixel Perfect | Object | 🔜 Wave 2 | Snap geometry to the pixel grid (with Snap to Pixel) |
| Slice submenu (Make, Release, Create from Guides/Selection, Duplicate, Combine, Divide…, Delete All, Slice Options…, Clip to Artboard) | Object > Slice | ❌ Out of scope | Legacy web slicing (10 commands); asset/artboard export replaces it |
| Expand… | Object | ⚠️ Partial | Expand strokes built; expanding gradients/patterns/symbols/blends into paths still to add |
| Expand Appearance | Object | 🔜 Wave 2 | Bake live effects: geometry effects re-applied destructively; filter effects rasterized or approximated |
| Path > Join (Ctrl+J) | Object > Path | ✅ Built | |
| Path > Average… | Object > Path | ✅ Built | |
| Path > Outline Stroke | Object > Path | ✅ Built | |
| Path > Offset Path… | Object > Path | ✅ Built | |
| Path > Reverse Path Direction | Object > Path | 🔜 Wave 2 | Trivial winding flip |
| Path > Simplify… | Object > Path | ✅ Built | |
| Path > Add / Remove Anchor Points | Object > Path | ✅ Built | |
| Path > Divide Objects Below | Object > Path | ✅ Built | |
| Path > Split Into Grid… | Object > Path | 🔜 Wave 2 | Rows/columns/gutters generator |
| Path > Clean Up… | Object > Path | ✅ Built | Stray points / unpainted / empty text |
| Shape > Convert to Shape / Expand Shape | Object > Shape | 🔜 Wave 2 | Live-shape metadata layer (rect/ellipse/polygon/line) — top wave-2 gap |
| Pattern > Make / Edit Pattern / Tile Edge Color… | Object > Pattern | 🔜 Wave 2 | Pattern editing mode with live tiled preview; emits SVG <pattern> |
| Intertwine > Make / Release / Edit | Object > Intertwine | 🔜 Wave 2 | Region-scoped overlap flips via clipped duplicate slices |
| Repeat > Radial / Grid / Mirror / Release / Options… | Object > Repeat | 🔜 Wave 2 | Live repeat containers with on-canvas count/radius/spacing handles |
| Blend > Make (Alt+Ctrl+B) / Release / Blend Options… / Expand / Replace Spine / Reverse Spine / Reverse Front to Back | Object > Blend | 🔜 Wave 2 | Full blend engine: smooth-color and stepped, spine editing |
| Envelope Distort > Make with Warp… (15 presets) / Make with Mesh… / Make with Top Object / Release / Options… / Expand / Edit Contents | Object > Envelope Distort | 🔜 Wave 2 | Bezier warp engine shared with Effect > Warp; mesh + top-object envelopes |
| Perspective > Attach to / Release with Perspective, Move Plane to Match Object, Edit Text | Object > Perspective | 🔜 Wave 2 | With perspective grid |
| Live Paint > Make / Merge / Release / Gap Options… / Expand | Object > Live Paint | 🔜 Wave 2 | Planar-map faces/edges with gap tolerance |
| Image Trace > Make / Make and Expand / Release / Expand | Object > Image Trace | 🔜 Wave 2 | Raster→vector engine (color quantization + contour fitting), presets in panel |
| Text Wrap > Make / Release / Options… | Object > Text Wrap | 🔜 Wave 2 | Area-text line breaker avoids wrap-object outlines + offset |
| Mockup (Beta) > Make | Object > Mockup | ❌ Out of scope | Adobe ML surface mapping onto photos |
| Clipping Mask > Make (Ctrl+7) / Release | Object > Clipping Mask | ✅ Built | |
| Clipping Mask > Edit Mask / Edit Contents | Object > Clipping Mask | 🔜 Wave 2 | Isolation-style editing of mask path vs. contents |
| Compound Path > Make (Ctrl+8) / Release | Object > Compound Path | ✅ Built | |
| Artboards > Convert to Artboards | Object > Artboards | 🔜 Wave 2 | Selected rectangles become artboards |
| Artboards > Rearrange All Artboards | Object > Artboards | 🔜 Wave 2 | Regrid with spacing, optionally moving artwork |
| Artboards > Fit to Artwork Bounds / Fit to Selected Art | Object > Artboards | 🔜 Wave 2 | Resize active artboard to bounds |
| Graph > Type… / Data… / Design… / Column… / Marker… | Object > Graph | 🔜 Wave 2 | With the graph tools: type switching, data sheet, design artwork mapping |
| Live Trace (CS2–CS5 submenu) | Object > Live Trace | ❌ Out of scope | Legacy; replaced by Image Trace |
| Crop Area (CS3 submenu) | Object > Crop Area | ❌ Out of scope | Legacy; replaced by artboards |

## 4. Type & Select

The research pass for these two menus did not complete; this section is reconstructed from general knowledge of Illustrator's Type and Select menus (2024–2026 era).

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| More from Adobe Fonts… | Type | ❌ Out of scope | Adobe Fonts cloud service; desktop shell already scans real system fonts instead |
| Font submenu + Recent Fonts | Type | 🔜 Wave 2 | Menu-level font list with previews + recent-fonts memory (Character panel picker exists) |
| Size submenu (presets, Other…) | Type | ⚠️ Partial | Keyboard size step up/down built; preset size submenu trivial to add |
| Glyphs (opens panel) | Type | 🔜 Wave 2 | See Glyphs panel |
| Convert To Point Type / Area Type | Type | 🔜 Wave 2 | Both object kinds exist; add the converter command |
| Area Type Options… (columns, rows, inset, first baseline, auto-size) | Type | 🔜 Wave 2 | Extends the area-text layout engine |
| Type on a Path > effects (Rainbow, Skew, 3D Ribbon, Stair Step, Gravity) + Options (align, spacing, flip) | Type > Type on a Path | ⚠️ Partial | Basic on-path text built (rainbow-style); glyph-orientation effects, flip side and align-to options missing |
| Threaded Text > Create / Release Selection / Remove Threading | Type > Threaded Text | 🔜 Wave 2 | Overflow flows between linked frames; port markers on frames |
| Fit Headline | Type | 🔜 Wave 2 | Auto-tracking to fill area-text width |
| Resolve Missing Fonts… | Type | ⚠️ Partial | Documents opening with unknown fonts fall back silently; add a local replace-fonts dialog (no cloud font sync — that part ❌) |
| Find/Replace Font… | Type | 🔜 Wave 2 | List fonts used in document, swap per font |
| Change Case (UPPERCASE, lowercase, Title Case, Sentence case) | Type > Change Case | ✅ Built | |
| Smart Punctuation… | Type | 🔜 Wave 2 | Curly quotes, em/en dashes, ellipses, ligature substitution over text runs |
| Create Outlines (Shift+Ctrl+O) | Type | ✅ Built | True glyph outlines via opentype.js in the desktop shell (needs font binaries); browser-only build keeps text live |
| Optical Margin Alignment | Type | 🔜 Wave 2 | Hang punctuation outside frame edge |
| Insert Special Character (symbols, hyphens/dashes, quotation marks) | Type > Insert Special Character | 🔜 Wave 2 | Simple character insertion menus |
| Insert WhiteSpace Character (em/en/hair/thin space) | Type > Insert WhiteSpace | 🔜 Wave 2 | |
| Insert Break Character (forced line break) | Type > Insert Break | 🔜 Wave 2 | |
| Fill With PlaceHolder Text | Type | 🔜 Wave 2 | Easy: lorem ipsum into new/selected frames |
| Show Hidden Characters (Alt+Ctrl+I) | Type | 🔜 Wave 2 | Render spaces/breaks/tabs as glyph overlays |
| Type Orientation (Horizontal / Vertical) | Type | 🔜 Wave 2 | With vertical type engine |
| Legacy Text > Update | Type | ❌ Out of scope | Pre-CS Illustrator text-engine migration; no analog in our format |
| Select All (Ctrl+A) | Select | ✅ Built | |
| All on Active Artboard (Alt+Ctrl+A) | Select | 🔜 Wave 2 | Geometric filter by active artboard bounds |
| Deselect (Shift+Ctrl+A) | Select | ✅ Built | |
| Reselect (Ctrl+6) | Select | ✅ Built | Re-runs last Same/Object query |
| Inverse | Select | ✅ Built | |
| Next Object Above (Alt+Ctrl+]) / Below (Alt+Ctrl+[) | Select | ✅ Built | |
| Same > Fill Color | Select > Same | ✅ Built | |
| Same > Stroke Color | Select > Same | ✅ Built | |
| Same > Stroke Weight | Select > Same | ✅ Built | |
| Same > Opacity | Select > Same | ✅ Built | |
| Same > Blending Mode / Fill & Stroke / Appearance / Appearance Attribute | Select > Same | 🔜 Wave 2 | Cheap predicates over existing attributes (appearance ones need the appearance engine) |
| Same > Graphic Style | Select > Same | 🔜 Wave 2 | Style links exist once Graphic Styles track usage |
| Same > Shape / Symbol Instance / Link Block Series | Select > Same | 🔜 Wave 2 | Depend on live shapes, symbols, threaded text respectively |
| Same > Text (Font Family; Family & Style; Family, Style & Size; Font Size; Text Fill Color) | Select > Same | 🔜 Wave 2 | Predicates over text style runs |
| Object > All on Same Layers | Select > Object | 🔜 Wave 2 | |
| Object > Direction Handles | Select > Object | 🔜 Wave 2 | Select handles of selected anchors |
| Object > Brush Strokes / Bristle Brush Strokes | Select > Object | 🔜 Wave 2 | After brush engine lands |
| Object > Clipping Masks | Select > Object | 🔜 Wave 2 | Trivial: masks already exist |
| Object > Stray Points | Select > Object | 🔜 Wave 2 | Clean Up already detects them; add select-only |
| Object > All Text Objects / Point Type / Area Type | Select > Object | 🔜 Wave 2 | Kind filters |
| Start/Stop Global Edit | Select | 🔜 Wave 2 | Edit-all-similar-objects mode (see Behaviors) |
| Save Selection… / Edit Selection… | Select | 🔜 Wave 2 | Named selection sets appended to the menu |

## 5. Effect

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Apply Last Effect (Shift+Ctrl+E) | Effect | ✅ Built | |
| Last Effect (reopen dialog) | Effect | 🔜 Wave 2 | Reopen previous effect dialog with stored values |
| Document Raster Effects Settings… | Effect | ✅ Built | Resolution/background settings for rasterized effects |
| 3D and Materials: Plane / Extrude & Bevel / Revolve / Inflate / Rotate / Lighting | Effect > 3D and Materials | 🔜 Wave 2 | Ambitious: basic WebGL extrude/lathe/inflate preview rasterized into the doc; flat/Lambert shading only |
| 3D Materials (Adobe Substance) | Effect > 3D and Materials | ❌ Out of scope | Substance material library is an Adobe asset service |
| 3D Render with Ray Tracing | Effect > 3D and Materials | ❌ Out of scope | Photoreal GPU ray tracer; far beyond a web editor |
| 3D (Classic): Extrude & Bevel / Revolve / Rotate | Effect > 3D (Classic) | 🔜 Wave 2 | The vector-output variant (shaded blend steps + Map Art) is the SVG-friendly 3D to build first |
| Convert to Shape (Rectangle / Rounded Rectangle / Ellipse) | Effect > Convert to Shape | 🔜 Wave 2 | Needs the live-effect (appearance) pipeline; destructive version is easy |
| Crop Marks (effect) | Effect | 🔜 Wave 2 | Same generator as Object > Create Trim Marks |
| Distort & Transform > Free Distort | Effect > Distort & Transform | 🔜 Wave 2 | Four-corner projective distort dialog |
| Distort & Transform > Pucker & Bloat | Effect > Distort & Transform | ✅ Built | |
| Distort & Transform > Roughen | Effect > Distort & Transform | ✅ Built | |
| Distort & Transform > Transform (with copies) | Effect > Distort & Transform | ✅ Built | Move/scale/rotate + copy count |
| Distort & Transform > Tweak | Effect > Distort & Transform | 🔜 Wave 2 | Random anchor/handle jitter |
| Distort & Transform > Twist | Effect > Distort & Transform | ✅ Built | |
| Distort & Transform > Zig Zag | Effect > Distort & Transform | ✅ Built | |
| Path > Offset Path (live) | Effect > Path | ⚠️ Partial | Destructive Offset Path exists; live-effect version needs appearance engine |
| Path > Outline Object / Outline Stroke (live) | Effect > Path | ⚠️ Partial | Destructive outline-stroke exists; live variants with appearance engine |
| Pathfinder effects (Add, Intersect, Exclude, Subtract, Minus Back, Divide, Trim, Merge, Crop, Outline) | Effect > Pathfinder | ⚠️ Partial | All ten exist as destructive panel ops; live group-level effect versions need appearance engine |
| Pathfinder > Hard Mix / Soft Mix | Effect > Pathfinder | 🔜 Wave 2 | Color mixing of overlaps (flatten + blend math) |
| Pathfinder > Trap | Effect > Pathfinder | ❌ Out of scope | Prepress trapping |
| Rasterize (live effect) | Effect | ⚠️ Partial | Destructive rasterize built; live per-object raster effect needs appearance engine |
| Stylize > Drop Shadow | Effect > Stylize | ✅ Built | Live SVG filter |
| Stylize > Feather | Effect > Stylize | ✅ Built | Live SVG filter |
| Stylize > Inner Glow / Outer Glow | Effect > Stylize | ✅ Built | Live SVG filters |
| Stylize > Round Corners | Effect > Stylize | ✅ Built | Geometry effect |
| Stylize > Scribble | Effect > Stylize | 🔜 Wave 2 | Hatching-path generator with angle/overlap/curviness — fun, very SVG-native |
| SVG Filters > Apply SVG Filter / Import SVG Filter | Effect > SVG Filters | 🔜 Wave 2 | Natural fit: raw filter XML editor + document filter library (our effects are already SVG filters) |
| SVG filter presets (AI_Alpha_1/4, AI_BevelShadow_1, AI_CoolBreeze, AI_Dilate_3/6, AI_Erode_3/6, AI_GaussianBlur_4/7, AI_PixelPlay_1/2, AI_Shadow_1/2, AI_Static, AI_Turbulence_3/5, AI_Woodgrain) | Effect > SVG Filters | 🔜 Wave 2 | Ship an equivalent preset library (18 inventoried presets) written from scratch |
| Warp presets (Arc, Arc Lower, Arc Upper, Arch, Bulge, Shell Lower, Shell Upper, Flag, Wave, Fish, Rise, Fisheye, Inflate, Squeeze, Twist) | Effect > Warp | 🔜 Wave 2 | One bend/distort warp engine, 15 preset formulas; shared with Envelope Distort |
| Photoshop Effects > Effect Gallery | Photoshop Effects | 🔜 Wave 2 | Raster pipeline: rasterize object to canvas, run pixel filter, embed result; gallery browser for stacking |
| Artistic family (Colored Pencil, Cutout, Dry Brush, Film Grain, Fresco, Neon Glow, Paint Daubs, Palette Knife, Plastic Wrap, Poster Edges, Rough Pastels, Smudge Stick, Sponge, Underpainting, Watercolor) | Photoshop Effects > Artistic | 🔜 Wave 2 | Subset via canvas pixel pipelines; faithful clones not promised — 15 inventoried looks |
| Blur > Gaussian Blur | Photoshop Effects > Blur | ✅ Built | Already live as an SVG filter |
| Blur > Radial Blur / Smart Blur | Photoshop Effects > Blur | 🔜 Wave 2 | Canvas spin/zoom blur; edge-preserving blur |
| Brush Strokes family (Accented Edges, Angled Strokes, Crosshatch, Dark Strokes, Ink Outlines, Spatter, Sprayed Strokes, Sumi-e) | Photoshop Effects > Brush Strokes | 🔜 Wave 2 | Same raster pipeline — 8 inventoried looks |
| Distort family (Diffuse Glow, Glass, Ocean Ripple) | Photoshop Effects > Distort | 🔜 Wave 2 | feTurbulence + feDisplacementMap get close natively in SVG |
| Pixelate family (Color Halftone, Crystallize, Mezzotint, Pointillize) | Photoshop Effects > Pixelate | 🔜 Wave 2 | Halftone/cell effects are classic canvas/SVG-filter recipes |
| Sketch family (Bas Relief, Chalk & Charcoal, Charcoal, Chrome, Conté Crayon, Graphic Pen, Halftone Pattern, Note Paper, Photocopy, Plaster, Reticulation, Stamp, Torn Edges, Water Paper) | Photoshop Effects > Sketch | 🔜 Wave 2 | Subset via threshold/emboss/grain pipelines — 14 inventoried looks |
| Stylize > Glowing Edges | Photoshop Effects > Stylize | 🔜 Wave 2 | Edge-detect + colorize |
| Texture family (Craquelure, Grain, Mosaic Tiles, Patchwork, Stained Glass, Texturizer) | Photoshop Effects > Texture | 🔜 Wave 2 | Cell noise + relief lighting pipelines — 6 inventoried looks |
| Video family (De-Interlace, NTSC Colors) | Photoshop Effects > Video | ❌ Out of scope | Broadcast-video legacy filters |

## 6. View & Window (incl. Help)

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Outline / Preview toggle (Ctrl+Y) | View | ✅ Built | Wireframe mode |
| GPU Preview / Preview on CPU (Ctrl+E) | View | ❌ Out of scope | Browser compositing decides this; no user toggle needed |
| Overprint Preview | View | ❌ Out of scope | Ink simulation is prepress |
| Pixel Preview | View | 🔜 Wave 2 | Rasterized preview + pixel grid at high zoom |
| Trim View | View | 🔜 Wave 2 | Clip display to artboards, hide guides/pasteboard |
| Presentation Mode | View | 🔜 Wave 2 | Full-screen artboard slideshow |
| Screen Mode (Normal / Full Screen with Menu / Full Screen) | View > Screen Mode | 🔜 Wave 2 | Fullscreen API + chrome-hiding |
| Proof Setup (Working CMYK, Legacy Mac RGB, sRGB, Monitor RGB, Customize…) + Proof Colors | View > Proof Setup | ❌ Out of scope | ICC soft-proofing |
| Proof Setup: color-blindness (Protanopia / Deuteranopia) | View > Proof Setup | 🔜 Wave 2 | feColorMatrix simulation over the canvas — cheap and worthwhile |
| Zoom In / Zoom Out | View | ✅ Built | |
| Fit Artboard in Window (Ctrl+0) / Fit All in Window | View | ✅ Built | |
| Actual Size (Ctrl+1) | View | ✅ Built | |
| Rotate View (angle presets) / Rotate View to Selection / Reset Rotate View | View | 🔜 Wave 2 | With the Rotate View tool |
| Hide/Show Edges (Ctrl+H) | View | ✅ Built | |
| Hide/Show Artboards | View | 🔜 Wave 2 | Toggle boundary display |
| Hide/Show Print Tiling | View | ❌ Out of scope | Prepress page tiles |
| Show/Hide Slices + Lock Slices | View | ❌ Out of scope | Slices excluded |
| Show/Hide Template | View | 🔜 Wave 2 | With template layers (Layers panel) |
| Show/Hide Rulers (Ctrl+R) | View > Rulers | ✅ Built | |
| Global vs Artboard Rulers | View > Rulers | 🔜 Wave 2 | Per-artboard origin option |
| Show/Hide Video Rulers | View > Rulers | ❌ Out of scope | Video-production niche |
| Hide/Show Bounding Box (Shift+Ctrl+B) | View | 🔜 Wave 2 | Toggle transform handles |
| Show/Hide Transparency Grid | View | 🔜 Wave 2 | Checkerboard backdrop toggle |
| Show/Hide Text Threads | View | 🔜 Wave 2 | With threaded text |
| Hide/Show Gradient Annotator | View | ✅ Built | Annotator built; hide toggle is trivial |
| Show/Hide Corner Widget | View | 🔜 Wave 2 | With live corners |
| Show/Hide Live Paint Gaps | View | 🔜 Wave 2 | With Live Paint |
| Guides: Hide/Show (Ctrl+;) / Lock / Clear | View > Guides | ✅ Built | |
| Guides: Make Guides / Release Guides | View > Guides | 🔜 Wave 2 | Convert any path to a guide and back |
| Smart Guides (Ctrl+U) | View | ✅ Built | Alignment + snap hints |
| Perspective Grid (Show/Hide, Rulers, Snap, Lock Grid, Lock Station Point, Define Grid…, 1P/2P/3P presets, Save Preset…) | View > Perspective Grid | 🔜 Wave 2 | Ships with perspective grid feature (8 inventoried commands) |
| Show/Hide Grid (Ctrl+') | View | ✅ Built | |
| Snap to Grid / Snap to Point | View | ✅ Built | |
| Snap to Pixel | View | 🔜 Wave 2 | Whole-pixel drawing/moving |
| Snap to Glyph | View | 🔜 Wave 2 | Baseline/x-height/bounds guides from text |
| New View… / Edit Views… | View | 🔜 Wave 2 | Named saved zoom+position states |
| New Window | Window | 🔜 Wave 2 | As a split-pane second view of the same document |
| Arrange (Cascade, Tile, Float in Window, Float All, Consolidate) | Window > Arrange | ❌ Out of scope | OS multi-window management; browser app is single-window |
| Application Frame | Window | ❌ Out of scope | macOS-specific chrome |
| Find Extensions on Exchange… | Window | ❌ Out of scope | Adobe marketplace |
| Workspace presets (Essentials, Essentials Classic, Automation, Layout, Painting, Printing and Proofing, Tracing, Typography, Web) | Window > Workspace | 🔜 Wave 2 | Panel-layout presets |
| Reset Workspace | Window > Workspace | ✅ Built | |
| New Workspace… / Manage Workspaces… | Window > Workspace | 🔜 Wave 2 | Save/rename/delete custom layouts |
| Extensions (CEP/UXP panels) | Window | ❌ Out of scope | Adobe plugin ecosystems; our extensibility is the JS scripting API |
| Contextual Task Bar | Window | 🔜 Wave 2 | Floating next-action bar under selection |
| Control bar | Window | ⚠️ Partial | Our Properties panel plays this role; a docked horizontal control strip variant could be added |
| Help Bar | Window | ❌ Out of scope | Adobe in-app help service |
| Show Generative Menu | Window | ❌ Out of scope | Generative AI entry points |
| Toolbars (Basic / Advanced / Getting Started / New Toolbar… / Manage Toolbars…) | Window > Toolbars | 🔜 Wave 2 | With Edit Toolbar drawer |
| Panel toggle: Layers, Color, Color Guide, Swatches, Gradient, Stroke, Transparency, Appearance, Graphic Styles, Character, Paragraph, Align, Transform, Pathfinder, Artboards, History, Navigator, Info, Links, Properties | Window | ✅ Built | All twenty panels exist with menu toggles |
| Panel toggle: 3D and Materials | Window | 🔜 Wave 2 | Arrives with the 3D effect work |
| Panel toggle: Actions | Window | 🔜 Wave 2 | Recorder over our command registry (very feasible) |
| Panel toggle: Asset Export | Window | 🔜 Wave 2 | Multi-scale batch export |
| Panel toggle: Attributes | Window | 🔜 Wave 2 | Notes + fill-rule per object (overprint flags ❌ prepress) |
| Panel toggle: Brushes | Window | 🔜 Wave 2 | Brush engine — top gap |
| Panel toggle: Document Info | Window | 🔜 Wave 2 | Object/font/image statistics report |
| Panel toggle: Glyphs, OpenType, Tabs, Character Styles, Paragraph Styles | Window > Type | 🔜 Wave 2 | Typography suite (see Panels) |
| Panel toggle: Image Trace | Window | 🔜 Wave 2 | With trace engine |
| Panel toggle: Magic Wand | Window | 🔜 Wave 2 | Tolerance/criteria options |
| Panel toggle: Pattern Options | Window | 🔜 Wave 2 | With pattern mode |
| Panel toggle: Separations Preview / Flattener Preview | Window | ❌ Out of scope | Prepress plates/flattening |
| Panel toggle: SVG Interactivity | Window | 🔜 Wave 2 | Attach JS events to exported SVG — on-brand for us |
| Panel toggle: Symbols | Window | 🔜 Wave 2 | Symbols engine — top gap |
| Panel toggle: Variables | Window | 🔜 Wave 2 | Data-driven graphics from JSON/CSV datasets |
| Panel toggle: Version History / Comments / Libraries | Window | ❌ Out of scope | Adobe cloud-document services |
| Panel toggle: Mockup / Retype / Concept to Vector / Generated Variations / Generation History | Window | ❌ Out of scope | Firefly/Sensei AI features |
| Panel toggle: Color Themes / Learn / Flash Text / CSS Properties | Window | ❌ Out of scope | Removed/deprecated in Illustrator itself |
| Panel toggle: Reflow Viewer | Window > Type | 🔜 Wave 2 | Responsive text preview; low priority |
| Brush / Graphic Style / Swatch / Symbol Libraries submenus | Window | 🔜 Wave 2 | Bundled starter libraries in our own formats (Pantone-style licensed color books ❌) |
| Open documents list | Window | 🔜 Wave 2 | With multi-document tabs |
| Illustrator Help… (F1) | Help | 🔜 Wave 2 | In-app documentation page for our feature set |
| Tutorials… / Support Community / Submit Bug | Help | ❌ Out of scope | Adobe services; we link to our own repo/docs instead |
| What's New… | Help | 🔜 Wave 2 | Changelog dialog |
| System Info… | Help | 🔜 Wave 2 | Environment/diagnostics dump |
| Generative AI guidelines / credits | Help | ❌ Out of scope | Adobe AI program |
| Manage My Account / Sign In / Sign Out | Help | ❌ Out of scope | Adobe ID |
| Updates… | Help | 🖥️ Wave 3 | Electron auto-updater |
| About Illustrator… | Help | ✅ Built | About dialog + full shortcut list |

## 7. Panels

Row-level inventory of panel internals. Where a whole cluster shares one status it is bundled into a single row with every inventoried control named.

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Visibility (eye) toggle | Layers row | ✅ Built | Ctrl-click per-layer outline mode not built |
| Lock toggle | Layers row | ✅ Built | |
| Disclosure triangle (nested tree) | Layers row | ✅ Built | Full tree with drag-and-drop |
| Row thumbnails | Layers row | 🔜 Wave 2 | Mini previews per row, size option |
| Target circle (appearance targeting) | Layers row | 🔜 Wave 2 | Needs appearance engine; ring shading shows fx presence |
| Selection color indicator / layer color | Layers row | ✅ Built | Layer color editable; selected-art chip per row to add |
| Template layer state | Layers row | 🔜 Wave 2 | Dimmed, locked, non-printing tracing layers |
| Locate Object button | Layers bottom bar | 🔜 Wave 2 | Scroll tree to selection |
| Make/Release Clipping Mask button | Layers bottom bar | 🔜 Wave 2 | Command exists in Object menu; add the button |
| Create New Sublayer button | Layers bottom bar | 🔜 Wave 2 | Child layers inside layers |
| Create New Layer / Delete buttons | Layers bottom bar | ✅ Built | |
| Layer Options dialog (name, color, template, show, preview, lock, print, dim images) | Layers | ⚠️ Partial | Name + color built; template/dim-images/print flags to add |
| Duplicate Layer / Merge Selected / Flatten Artwork | Layers panel menu | 🔜 Wave 2 | Tree surgery commands |
| Collect in New Layer / Release to Layers (Sequence, Build) / Reverse Order | Layers panel menu | 🔜 Wave 2 | Release-to-layers helps animation export |
| Paste Remembers Layers | Layers panel menu | 🔜 Wave 2 | Paste back to source layer |
| Panel Options (row size, layers-only, thumbnail types) | Layers panel menu | 🔜 Wave 2 | |
| Fill/Stroke proxy selector | Color | ✅ Built | Swap + default controls included |
| Color model switching (Grayscale, RGB, HSB, CMYK, Web-safe) | Color panel menu | ⚠️ Partial | RGB/HSB/CMYK built; grayscale + web-safe slider sets to add |
| Channel sliders + numeric fields | Color | ✅ Built | |
| Spectrum ramp bar | Color | ✅ Built | |
| None / White / Black wells | Color | ✅ Built | |
| Hexadecimal field | Color | ✅ Built | |
| Out-of-gamut / out-of-web warnings | Color | ❌ Out of scope | Gamut warnings need ICC; web-safe era is over |
| Invert / Complement commands | Color panel menu | 🔜 Wave 2 | One-line color math |
| Create New Swatch from mix | Color panel menu | ✅ Built | |
| Base color well | Color Guide | ✅ Built | Seeds harmonies from current color |
| Harmony Rules dropdown (~23 rules) | Color Guide | ✅ Built | Core rules built; verify count parity |
| Color variations grid | Color Guide | ✅ Built | |
| Variation modes (Tints/Shades, Warm/Cool, Vivid/Muted) | Color Guide panel menu | 🔜 Wave 2 | |
| Limit to swatch library button | Color Guide | 🔜 Wave 2 | Constrain suggestions to a library |
| Edit Colors button (opens Recolor dialog) | Color Guide | 🔜 Wave 2 | With Recolor Artwork |
| Save color group to Swatches | Color Guide | 🔜 Wave 2 | With swatch color groups |
| Color Guide Options (steps, intensity) | Color Guide panel menu | 🔜 Wave 2 | |
| Process color swatches | Swatches | ✅ Built | Named solid swatches |
| Global process swatches (edit updates artwork) | Swatches | 🔜 Wave 2 | Live swatch references instead of baked values — high-value gap |
| Spot color swatches + tints | Swatches | ❌ Out of scope | Spot inks/separations are prepress |
| Gradient swatches | Swatches | ✅ Built | |
| Pattern swatches | Swatches | 🔜 Wave 2 | With pattern engine; double-click enters edit mode |
| Color group folders | Swatches | 🔜 Wave 2 | |
| None + Registration swatches | Swatches | ⚠️ Partial | None built; Registration ❌ (prints on all plates — prepress) |
| New Swatch dialog (name, type, global flag, mode) | Swatches | ⚠️ Partial | New-swatch built; global flag + type options pending |
| New Color Group button | Swatches | 🔜 Wave 2 | |
| Delete / Swatch Options buttons | Swatches | ✅ Built | Options = rename/edit paint |
| Swatch Libraries menu | Swatches | 🔜 Wave 2 | Bundled libraries + ASE import/export; licensed color books ❌ |
| Show Swatch Kinds filter | Swatches | 🔜 Wave 2 | Filter by color/gradient/pattern/group |
| Add Used/Selected Colors | Swatches panel menu | 🔜 Wave 2 | Harvest document colors |
| View modes + Sort (name/kind) | Swatches panel menu | 🔜 Wave 2 | Thumbnail/list sizes |
| Select All Unused / Merge Swatches / Ungroup Color Group | Swatches panel menu | 🔜 Wave 2 | Library hygiene commands |
| Spot Colors option (Lab/CMYK display) | Swatches panel menu | ❌ Out of scope | Spot color infrastructure |
| Save Swatch Library (ASE/AI) | Swatches panel menu | 🔜 Wave 2 | ASE read/write is a small binary codec |
| Gradient preview + saved-gradient dropdown | Gradient | ⚠️ Partial | Preview built; dropdown of document gradient swatches to add |
| Fill/Stroke target toggle | Gradient | ✅ Built | |
| Linear / Radial type buttons | Gradient | ✅ Built | Plus bbox vs user-space placement |
| Freeform type button (Points / Lines modes, Spread) | Gradient | 🔜 Wave 2 | Approximate with stacked blurred radial stops or canvas raster; browsers lack native freeform gradients |
| Reverse Gradient button | Gradient | 🔜 Wave 2 | Trivial stop flip |
| Edit Gradient (on-canvas annotator) | Gradient | ✅ Built | |
| Angle field | Gradient | ✅ Built | |
| Aspect Ratio (elliptical radial) | Gradient | 🔜 Wave 2 | Radial scale transform |
| Stops: add/drag/delete, color picker | Gradient | ✅ Built | |
| Per-stop opacity | Gradient | ✅ Built | |
| Location fields + midpoint diamonds | Gradient | ⚠️ Partial | Stop positions built; midpoint interpolation handles to add |
| Apply gradient within/along/across stroke | Gradient | 🔜 Wave 2 | Along/across need stroke-outline conversion under the hood (SVG limitation) |
| Weight field | Stroke | ✅ Built | |
| Cap buttons (butt/round/projecting) | Stroke | ✅ Built | |
| Join buttons (miter/round/bevel) + miter limit | Stroke | ✅ Built | |
| Align Stroke (center/inside/outside) | Stroke | ⚠️ Partial | SVG strokes are center-only (UI says so); inside/outside via generated offset geometry planned |
| Dashed line (3 dash/gap pairs) | Stroke | ✅ Built | |
| Dash alignment (preserve vs align to corners) | Stroke | 🔜 Wave 2 | Per-segment dash re-phasing |
| Arrowheads (start/end dropdowns) | Stroke | ✅ Built | |
| Swap arrowheads / per-end Scale / tip Align options | Stroke | 🔜 Wave 2 | Extend the marker system |
| Width Profile dropdown + Flip Along/Across | Stroke | 🔜 Wave 2 | With Width tool profiles |
| Blending mode dropdown (16 modes) | Transparency | ✅ Built | |
| Opacity field | Transparency | ✅ Built | |
| Opacity masks (thumbnails, Make/Release, Clip, Invert, Link) | Transparency | 🔜 Wave 2 | Explicitly unsupported today; SVG <mask> with luminance is a native fit — high-value gap |
| Isolate Blending | Transparency | 🔜 Wave 2 | CSS/SVG isolation:isolate maps well |
| Knockout Group + Opacity & Mask Define Knockout | Transparency | 🔜 Wave 2 | No native SVG knockout — approximate via mask composition |
| New-mask default toggles | Transparency panel menu | 🔜 Wave 2 | With masks |
| Multiple fill rows | Appearance | 🔜 Wave 2 | Appearance engine: stacked fills per object — top gap |
| Multiple stroke rows | Appearance | 🔜 Wave 2 | Stacked strokes per object |
| Per-attribute opacity/blend rows | Appearance | 🔜 Wave 2 | |
| Effect (fx) rows, click to re-edit | Appearance | ✅ Built | Live effects listed with delete; re-open dialog works |
| Characters/Contents sub-rows | Appearance | 🔜 Wave 2 | Type-level appearance drill-down |
| Row visibility eye + drag reorder | Appearance | 🔜 Wave 2 | Attribute toggling and z-reorder |
| Add New Stroke / Add New Fill buttons | Appearance | 🔜 Wave 2 | With multi-attribute engine |
| Add New Effect (fx menu) | Appearance | ✅ Built | Mirrors Effect menu |
| Clear Appearance / Delete row | Appearance | ✅ Built | Strip fill/stroke/effects |
| Duplicate attribute row | Appearance | 🔜 Wave 2 | |
| New Art Has Basic Appearance / Reduce to Basic Appearance | Appearance panel menu | 🔜 Wave 2 | |
| Style thumbnails (click applies, Alt-click merges) | Graphic Styles | ✅ Built | Apply built; additive merge to add |
| New Graphic Style from selection | Graphic Styles | ✅ Built | |
| Break Link to Graphic Style | Graphic Styles | 🔜 Wave 2 | Requires tracked style links |
| Delete Graphic Style | Graphic Styles | ✅ Built | |
| Graphic Styles Libraries | Graphic Styles | 🔜 Wave 2 | Bundled starter styles |
| Merge Graphic Styles / preview shape (square/text) / Override Character Color / sort+view options | Graphic Styles panel menu | 🔜 Wave 2 | Panel-menu extras |
| Font Family field (search, filters, favorites) | Character | ⚠️ Partial | Picker built (real system fonts on desktop); classification filters/favorites/similarity to add |
| Font Style dropdown | Character | ✅ Built | |
| Font Size field | Character | ✅ Built | |
| Leading field (auto %, fixed) | Character | ✅ Built | Auto-leading checkbox included |
| Kerning field (Auto/Optical/manual) | Character | 🔜 Wave 2 | Per-pair adjustment; metrics kerning comes free from the browser, manual override needs per-glyph spans |
| Tracking field | Character | ✅ Built | |
| Vertical / Horizontal Scale fields | Character | 🔜 Wave 2 | Per-run glyph distortion via transforms |
| Baseline Shift field | Character | 🔜 Wave 2 | Per-run dy offsets |
| Character Rotation field | Character | 🔜 Wave 2 | Per-glyph rotate |
| All Caps button | Character | ✅ Built | |
| Small Caps / Superscript / Subscript buttons | Character | 🔜 Wave 2 | font-feature-settings / synthesized fallbacks |
| Underline / Strikethrough buttons | Character | ✅ Built | |
| Language dropdown (spell/hyphenation dictionary) | Character | 🔜 Wave 2 | With spell check |
| Anti-aliasing method dropdown | Character | ❌ Out of scope | Browser controls text rasterization |
| Snap-to-glyph controls | Character | 🔜 Wave 2 | With glyph snapping |
| Font height reference (Em/Cap/x/ICF) | Character panel menu | 🔜 Wave 2 | Font-metrics option |
| East Asian composition (Tsume, Aki, Tate-chu-yoko, Warichu) + Standard Vertical Roman | Character panel menu | ❌ Out of scope | Specialized CJK composition engine beyond our text layout |
| Fractional Widths / System Layout / No Break | Character panel menu | 🔜 Wave 2 | No Break useful; width modes mostly N/A in browser text |
| OpenType: figure style, position, ligatures, contextual/discretionary alternates, swash, stylistic alternates, titling, ordinals, fractions, stylistic sets ss01–ss20 | OpenType panel | 🔜 Wave 2 | Browsers expose all of this via font-feature-settings — a thin UI away |
| Align Left / Center / Right | Paragraph | ✅ Built | |
| Justify variants (last-line left/center/right, Justify All) | Paragraph | 🔜 Wave 2 | Needs our own line composer with word-spacing distribution |
| Left / Right / First-line indents | Paragraph | 🔜 Wave 2 | Stubbed in UI today; model fields + layout support |
| Space Before / After Paragraph | Paragraph | 🔜 Wave 2 | Same model work |
| Hyphenate checkbox + Hyphenation dialog | Paragraph | 🔜 Wave 2 | Dictionary hyphenation in the composer |
| Adobe Every-line / Single-line Composer | Paragraph panel menu | 🔜 Wave 2 | Single-line first; paragraph-optimizing composer is a stretch goal |
| Justification dialog (word/letter spacing, glyph scaling) | Paragraph panel menu | 🔜 Wave 2 | Composer parameters |
| Roman Hanging Punctuation | Paragraph panel menu | 🔜 Wave 2 | With optical margin work |
| Kinsoku / Mojikumi / Burasagari / Kurikaeshi Moji Shori | Paragraph panel menu | ❌ Out of scope | Japanese composition rule sets |
| Glyphs panel (filter dropdown, glyph grid, alternates flyout, font selectors, zoom) | Glyphs | 🔜 Wave 2 | Render glyph grid from parsed font (opentype.js already in the desktop shell); insert at caret |
| Tabs panel (L/C/R/decimal stops, X position, leader, ruler, snap-above-frame, clear/repeat) | Tabs | 🔜 Wave 2 | Tab stops in the area-text composer |
| Character Styles panel (list, new/duplicate/delete, overrides +, clear overrides, redefine, options dialog) | Character Styles | 🔜 Wave 2 | Named style sheets over text runs |
| Paragraph Styles panel (Normal default, list + buttons, options dialog) | Paragraph Styles | 🔜 Wave 2 | Same system, paragraph scope |
| Align Objects (6 buttons) | Align | ✅ Built | |
| Distribute Objects (6 buttons) | Align | ✅ Built | |
| Distribute Spacing (+ exact value) | Align | ✅ Built | Exact-gap value with key object to verify |
| Align To (Selection / Key Object / Artboard) | Align | ⚠️ Partial | Selection + artboard built; key-object mode to add |
| Use Preview Bounds | Align panel menu | 🔜 Wave 2 | Include stroke/effect extents |
| Reference point proxy (9-point) | Transform | ✅ Built | |
| X / Y fields (expressions) | Transform | ✅ Built | Math-expression parsing to verify |
| W / H fields + constrain link | Transform | ✅ Built | |
| Rotate / Shear angle fields | Transform | ✅ Built | |
| Live shape properties (rect corners per-corner + types, ellipse pie angles, polygon sides, line length/angle) | Transform | 🔜 Wave 2 | Ships with live shapes |
| Scale Strokes & Effects checkbox | Transform | 🔜 Wave 2 | Toggle for scaling behavior |
| Align to Pixel Grid checkbox | Transform | 🔜 Wave 2 | With pixel snapping |
| Flip horizontal/vertical + transform pattern options | Transform panel menu | 🔜 Wave 2 | Pattern-tile transforms come with patterns |
| Shape Modes: Unite / Minus Front / Intersect / Exclude | Pathfinder | ✅ Built | Destructive ops |
| Compound shape (Alt-click) + Expand button | Pathfinder | 🔜 Wave 2 | Non-destructive shape modes need appearance/live layer |
| Pathfinders: Divide / Trim / Merge / Crop / Outline / Minus Back | Pathfinder | ✅ Built | |
| Pathfinder Options (precision, remove redundant points) | Pathfinder panel menu | 🔜 Wave 2 | |
| Trap | Pathfinder panel menu | ❌ Out of scope | Prepress |
| Repeat Pathfinder / Make + Release Compound Shape | Pathfinder panel menu | 🔜 Wave 2 | |
| Calligraphic brush type + options (angle, roundness, size; fixed/random/pressure) | Brushes | 🔜 Wave 2 | Brush engine phase 1; pressure via PointerEvents |
| Scatter brush type + options (size/spacing/scatter/rotation) | Brushes | 🔜 Wave 2 | Instance-along-path scattering |
| Art brush type + options (stretch modes, guides, flip, overlap) | Brushes | 🔜 Wave 2 | Artwork warped along path skeleton |
| Bristle brush type + options (10 shapes, length, density, stiffness, opacity) | Brushes | 🔜 Wave 2 | Honest limit: flat multi-ribbon approximation; true bristle paint realism is limited in SVG |
| Pattern brush type + options (5 tiles, auto-corners, fit modes) | Brushes | 🔜 Wave 2 | Tile repetition with corner solving — hardest brush type |
| Colorization (None, Tints, Tints and Shades, Hue Shift) | Brushes | 🔜 Wave 2 | Color remap at stamp time |
| Brush Libraries menu | Brushes | 🔜 Wave 2 | Bundled starter brushes |
| Remove Brush Stroke / Options of Selected Object / New / Delete buttons | Brushes | 🔜 Wave 2 | Instance-level overrides included |
| View/filter panel options (list vs thumbnail, per-type show, select unused, duplicate) | Brushes panel menu | 🔜 Wave 2 | |
| Symbol thumbnails (drag to place instance) | Symbols | 🔜 Wave 2 | Symbols engine: defs + <use>-style instancing — top gap |
| Place Instance / Break Link / Symbol Options / New / Delete buttons | Symbols | 🔜 Wave 2 | Options: name, registration point, static/dynamic |
| Static vs Dynamic symbols + per-instance overrides | Symbols | 🔜 Wave 2 | Dynamic overrides = per-instance style patches |
| 9-slice scaling guides | Symbols | 🔜 Wave 2 | Corner-preserving instance scaling |
| Symbol edit mode (double-click) / Redefine / Replace / Select All Instances | Symbols | 🔜 Wave 2 | Isolation editing of the master |
| Symbol Libraries menu | Symbols | 🔜 Wave 2 | |
| Artboard list rows (number, rename, options icon) | Artboards | ✅ Built | |
| Move Up / Move Down reorder | Artboards | ✅ Built | Reorder affects export sequence |
| New / Delete Artboard buttons | Artboards | ✅ Built | |
| Artboard Options dialog (presets, W/H/X/Y, orientation, center mark, cross hairs, video-safe, fade) | Artboards | ⚠️ Partial | Name + preset sizes built; center-mark/cross-hair/video-safe overlays to add |
| Rearrange All / Duplicate Artboards | Artboards panel menu | 🔜 Wave 2 | |
| Asset Export panel (asset thumbnails, single/multiple assets, scale rows, suffixes, formats incl. WebP, iOS/Android presets, subfolders, launch Export for Screens) | Asset Export | 🔜 Wave 2 | One batch-export engine shared with Export for Screens (9 inventoried controls) |
| Image Trace panel (presets, quick buttons, view/compare, mode, palette, colors/grays/threshold sliders, paths/corners/noise, abutting vs overlapping, fills/strokes, snap-to-lines, ignore white, preview + counts) | Image Trace | 🔜 Wave 2 | Full tracing engine — top gap (16 inventoried controls) |
| Pattern Options panel (name, tile type grid/brick/hex, brick offset, W/H, size-to-art, move-with-art, H/V spacing, overlap order, copies preview, dim copies, tile edge/swatch bounds, Pattern Tile Tool, Done/Cancel/Save-a-Copy bar) | Pattern Options | 🔜 Wave 2 | Pattern edit mode — top gap (13 inventoried controls) |
| Actions panel (sets/steps tree, toggle item, toggle dialog, record/play/stop, new set/action/delete, Insert Menu Item, Insert Stop, Insert Select Path, Batch, Button Mode, save/load .aia) | Actions | 🔜 Wave 2 | Command registry already exists — record command invocations + parameters, replay + batch (11 inventoried controls) |
| Info: X/Y + W/H readouts | Info | ✅ Built | |
| Info: fill/stroke color values | Info | ✅ Built | |
| Info: distance/angle during operations | Info | ⚠️ Partial | Measure tool reports; live per-drag readouts to extend |
| Info: type info readout / Show Options | Info | 🔜 Wave 2 | Font/size context display |
| Navigator: proxy preview + view box drag | Navigator | ✅ Built | |
| Navigator: zoom in/out buttons | Navigator | ✅ Built | |
| Navigator: zoom slider + percentage field + panel options (greeking, view-box color) | Navigator | 🔜 Wave 2 | Polish items |
| Links: rows with thumbnail/name/status | Links | ✅ Built | Embedded images listed |
| Links: status icons (embedded/missing/modified/library) | Links | ⚠️ Partial | Embedded-only today; missing/modified states need linked files (wave 3) |
| Links: Relink / Update Link buttons | Links | 🖥️ Wave 3 | Real linking + file watching in the shell |
| Links: Relink from CC Libraries | Links | ❌ Out of scope | Adobe cloud |
| Links: Go To Link | Links | ✅ Built | Select + center on canvas |
| Links: Edit Original | Links | 🖥️ Wave 3 | Open in source app |
| Links: Link Information section | Links | ⚠️ Partial | Basic dimensions shown; PPI/scale/dates to add |
| Links: Embed / Unembed | Links | ⚠️ Partial | Embed inherent; Unembed (extract to file) 🖥️ desktop |
| Links: Placement Options / sort + filter | Links panel menu | 🔜 Wave 2 | |
| Links: Reveal in Explorer/Finder | Links panel menu | ✅ Built | Desktop shell command |

## 8. Behaviors (cross-cutting canvas & workflow)

| Feature | Where in Illustrator | Status | Notes / Plan |
|---|---|---|---|
| Isolation Mode (double-click to enter) | Canvas | 🔜 Wave 2 | Dim + lock everything outside the edited group — top wave-2 gap |
| Isolation breadcrumb bar | Canvas | 🔜 Wave 2 | Nesting path with click-to-step-out |
| Isolate Selected Object command / layer isolation / Exit (Esc, empty double-click) / Double-Click-to-Isolate preference | Canvas | 🔜 Wave 2 | Full entry/exit surface for the same mode |
| Live Rectangle / Rounded Rectangle (editable size, rotation, per-corner radii) | Live shapes | 🔜 Wave 2 | Shape metadata retained after transforms — top wave-2 gap |
| Live Ellipse (pie start/end, invert) | Live shapes | 🔜 Wave 2 | |
| Live Polygon (side-count widget, radius, rounding) + Live Line | Live shapes | 🔜 Wave 2 | |
| Shape properties in Transform panel | Live shapes | 🔜 Wave 2 | Numeric editing of live parameters |
| Corner widgets (Live Corners) + per-corner styles (Round, Inverted Round, Chamfer) + Corners dialog | Live shapes | 🔜 Wave 2 | Drag-to-round on any path corner via Direct Selection |
| Corner radius clamping / hide-widget-above-angle preference / Hide Corner Widget toggle / Scale Corners option | Live shapes | 🔜 Wave 2 | Widget ergonomics |
| Expand Shape (live → plain path) | Live shapes | 🔜 Wave 2 | |
| Shaper gesture recognition / scribble punch / scribble merge / Shaper Group / face-edge selection | Shaper tool | 🔜 Wave 2 | $1-recognizer-style gesture classification + boolean ops |
| Smart Guides toggle (Ctrl+U) | Smart Guides | ✅ Built | |
| Alignment guides (edges/centers) | Smart Guides | ✅ Built | |
| Measurement labels (dX/dY, W/H while dragging) | Smart Guides | ⚠️ Partial | Basic snap hints built; live numeric labels to extend |
| Anchor/path hover labels + object highlighting | Smart Guides | 🔜 Wave 2 | Cursor hints naming anchors/paths/centers |
| Construction guides (preset angles from anchors) | Smart Guides | 🔜 Wave 2 | |
| Transform tool feedback (angle hints while rotating/scaling) | Smart Guides | ⚠️ Partial | Snapping applies; angle readouts to add |
| Equal spacing + equal dimension hints | Smart Guides | 🔜 Wave 2 | Gap-matching guides |
| Smart Guides preferences (color, tolerance, categories) | Smart Guides | 🔜 Wave 2 | |
| Smart Guides exclusivity (off during grid-snap/pixel-preview) | Smart Guides | 🔜 Wave 2 | Mode arbitration detail |
| Snap to Point | Snapping | ✅ Built | |
| Snap to Grid | Snapping | ✅ Built | |
| Snap to Pixel + Pixel Preview + Make Pixel Perfect + pixel snapping options widget | Snapping | 🔜 Wave 2 | Whole-pixel authoring set |
| Snap to Glyph (baseline/x-height/cap/bounds/angles) + glyph guide options + per-glyph right-click + Japanese embox + configurable snap settings (2025) | Snapping | 🔜 Wave 2 | Text-derived guides; CJK embox variant only if CJK work happens |
| Bounding box show/hide (Shift+Ctrl+B) | Transforms | 🔜 Wave 2 | Toggle |
| Bounding box scale/rotate handles | Transforms | ✅ Built | |
| Reset Bounding Box | Transforms | ✅ Built | |
| Reference point proxy for numeric transforms | Transforms | ✅ Built | |
| Scale Strokes & Effects option | Transforms | 🔜 Wave 2 | |
| Transform pattern tiles (with object or alone) | Transforms | 🔜 Wave 2 | With patterns |
| Constrain Angle preference (rotated coordinate system) | Transforms | 🔜 Wave 2 | Global angle offset for drawing/transforms |
| Real-Time Drawing and Editing | Transforms | ✅ Built | Live full-fidelity drag previews |
| Transform Again (Ctrl+D) / Transform Each | Transforms | ✅ Built | |
| Free Transform widget (perspective + free distort modes) | Transforms | ⚠️ Partial | See Free Transform tool row |
| Group isolation editing (double-click descent) | Group editing | 🔜 Wave 2 | With isolation mode |
| Group Selection tool | Group editing | ✅ Built | |
| Edit Clipping Path / Edit Contents toggle | Group editing | 🔜 Wave 2 | With Clipping Mask > Edit Mask |
| Global Editing (edit all similar objects at once) | Group editing | 🔜 Wave 2 | Similarity search + mirrored edits |
| Multiple artboards (up to ~1000, mixed sizes) | Artboards | ✅ Built | |
| Artboard tool on-canvas create/move/resize/duplicate | Artboards | ✅ Built | |
| Artboards panel (list/reorder/rename/duplicate/delete) | Artboards | ✅ Built | |
| Artboard Options dialog (presets, orientation, marks, video safe areas) | Artboards | ⚠️ Partial | Presets built; overlay marks to add |
| Rearrange All Artboards | Artboards | 🔜 Wave 2 | |
| Active artboard targeting (paste, export) | Artboards | ✅ Built | |
| Artboard vs global rulers | Artboards | 🔜 Wave 2 | |
| Editable on-canvas artboard labels (2025) / canvas-edge add-artboard buttons (2025) / lock artboards (2025) | Artboards | 🔜 Wave 2 | Modern artboard ergonomics |
| Fit Artboard to Art / move art with artboard | Artboards | 🔜 Wave 2 | |
| Paste on All Artboards | Artboards | ✅ Built | |
| Per-artboard print/export ranges | Artboards | ⚠️ Partial | Export per artboard exists; ranges + whole-canvas option to add |
| Video rulers | Artboards | ❌ Out of scope | Video production niche |
| Symbols panel + linked instances | Symbols | 🔜 Wave 2 | SVG defs/use instancing — top wave-2 gap |
| Static vs dynamic symbols + dynamic overrides | Symbols | 🔜 Wave 2 | Per-instance appearance patches |
| Registration point / 9-slice scaling guides / symbol edit mode / Redefine / Break Link / Replace instance / Reset Transformation | Symbols | 🔜 Wave 2 | Instance lifecycle management |
| Symbol libraries / symbolism tools / symbol sets | Symbols | 🔜 Wave 2 | Sprayed sets edited as one entity |
| Flash export symbol options | Symbols | ❌ Out of scope | Flash legacy |
| Global process colors (edit swatch updates artwork) | Color | 🔜 Wave 2 | Swatch references — pairs with Swatches panel row |
| Tints of global swatches | Color | 🔜 Wave 2 | Percentage screens |
| Spot colors | Color | ❌ Out of scope | Separations/prepress |
| Color book libraries (Pantone etc.) | Color | ❌ Out of scope | Licensed color systems |
| Color groups | Color | 🔜 Wave 2 | |
| Recolor Artwork dialog (Edit wheel + Assign mapping) | Recolor | 🔜 Wave 2 | Big, high-leverage feature |
| Color reduction (limit to N or library) | Recolor | 🔜 Wave 2 | |
| Harmony rules in recolor | Recolor | ⚠️ Partial | Harmonies exist in Color Guide; recolor integration pending |
| Simplified on-canvas Recolor widget + Color Theme Picker + randomize controls | Recolor | 🔜 Wave 2 | |
| Generative Recolor (Firefly) | Recolor | ❌ Out of scope | Adobe AI service |
| Pattern Edit Mode (live tiled preview) | Patterns | 🔜 Wave 2 | Top wave-2 gap |
| Tile types (Grid, Brick by Row/Column, Hex by Column/Row) + brick offset | Patterns | 🔜 Wave 2 | |
| Tile spacing/overlap + overlap order + Pattern Tile Tool + copies preview + save bar | Patterns | 🔜 Wave 2 | |
| Legacy drag-to-Swatches pattern definition | Patterns | 🔜 Wave 2 | Simple path into the same engine |
| Five brush engines (Calligraphic, Scatter, Art, Pattern, Bristle) | Brushes | 🔜 Wave 2 | Top wave-2 gap; see Brushes panel rows |
| Calligraphic dynamics (pressure/tilt/rotation/random) | Brushes | 🔜 Wave 2 | PointerEvents pressure |
| Scatter options / art stretch options / pattern tiles + auto-corners / colorization | Brushes | 🔜 Wave 2 | |
| Bristle brushes | Brushes | 🔜 Wave 2 | Approximation only; realism limited without raster paint |
| Image brushes | Brushes | 🔜 Wave 2 | Raster stamps inside brush defs |
| Options of Selected Object (per-path brush overrides) / Expand brush strokes | Brushes | 🔜 Wave 2 | |
| Blend make + tool / spacing options (smooth, steps, distance) / orientation | Blends | 🔜 Wave 2 | Top wave-2 gap |
| Editable blend spine / Replace Spine / Reverse Spine / Front-to-Back / Expand + Release | Blends | 🔜 Wave 2 | |
| Envelope: Make with Warp (15 presets) / Mesh / Top Object | Envelopes | 🔜 Wave 2 | Warp engine — top wave-2 gap |
| Envelope: edit toggle, options (fidelity, distort appearance/gradients/patterns), reset, expand/release | Envelopes | 🔜 Wave 2 | |
| Live Paint groups / Bucket / Selection tool / Gap Options / Merge-Release-Expand | Live Paint | 🔜 Wave 2 | Planar map + gap closing |
| Image Trace panel + presets (High/Low Fidelity Photo, 3/6/16 Colors, Grays, Logo, Sketched Art, Silhouettes, Line Art, Technical Drawing) | Image Trace | 🔜 Wave 2 | Top wave-2 gap |
| Trace modes/palettes, tuning sliders, abutting vs overlapping, fills/strokes, view modes, ignore white / snap curves, expand | Image Trace | 🔜 Wave 2 | Full option surface of the engine |
| Perspective Grid tool + Selection tool + plane widget (keys 1–4) | Perspective | 🔜 Wave 2 | |
| Draw-in-perspective / Attach to Active Plane / Automatic Plane Positioning / Release with Perspective | Perspective | 🔜 Wave 2 | Projective mapping of new/existing art |
| Grid customization + presets + Lock Grid / Lock Station Point | Perspective | 🔜 Wave 2 | |
| Puppet Warp tool (pins, rotate dial, mesh show/expand, multi-pin) | Puppet Warp | 🔜 Wave 2 | Delaunay mesh + ARAP solver |
| Content-aware pin placement | Puppet Warp | ❌ Out of scope | Sensei ML suggestion |
| Width tool + width points (symmetric/independent, discontinuous) | Width | 🔜 Wave 2 | See Width Tool row |
| Width profiles (save/apply/flip in Stroke panel) + pressure-driven width | Width | 🔜 Wave 2 | |
| Variable font axis sliders (weight/width/slant/optical) + named instances | Fonts | 🔜 Wave 2 | font-variation-settings — cheap win |
| OpenType SVG / color / emoji fonts | Fonts | ⚠️ Partial | Render if the browser supports the format; no special handling or fallback |
| Multitouch canvas gestures (pinch zoom, two-finger pan) | Touch | 🔜 Wave 2 | Pointer/touch event handling |
| Rotate View tool / Touch Type tool | Touch | 🔜 Wave 2 | Listed in Tools |
| Touch workspace (legacy) | Touch | ❌ Out of scope | Discontinued in Illustrator itself |
| Multiple undo (configurable depth) | History | ✅ Built | 100 snapshots; depth setting to expose |
| History panel (jump to states) | History | ✅ Built | |
| Version History (cloud, 30-day) | History | ❌ Out of scope | Cloud documents |
| Revert to saved | History | 🔜 Wave 2 | |
| Autosave snapshots (interval) | Recovery | ✅ Built | |
| Crash recovery + auto-backup of unsaved files | Recovery | ✅ Built | Restores after abnormal exit |
| Turn off autosave for complex documents / interval config | Recovery | 🔜 Wave 2 | Preference surface |
| Save in Background / incremental quick save (2025) | Recovery | 🔜 Wave 2 | Worker-thread serialization if documents get heavy |
| Place linked or embedded | Linked files | ⚠️ Partial | Embed built; linked mode 🖥️ wave 3 |
| Multi-file place cursor (queued thumbnails) | Linked files | 🔜 Wave 2 | Multi-select place with cycling cursor |
| Links panel | Linked files | ✅ Built | See Panels for per-control status |
| Missing-link resolution dialog / Edit Original round-trip / update-modified-links preference / Unembed / Package | Linked files | 🖥️ Wave 3 | All need real file system + watchers |
| CC Libraries linked graphics | Linked files | ❌ Out of scope | Adobe cloud |
| Save as Template (.ait analog) / New from Template | Templates | 🔜 Wave 2 | Template flag on .aidoc |
| New Document presets (print/web/mobile/film) | Templates | ⚠️ Partial | Preset sizes exist; categorized preset sheet to add |
| Startup profiles (legacy) | Templates | ❌ Out of scope | Legacy mechanism |
| Color Settings / assign-convert profile / proof colors | Color management | ❌ Out of scope | ICC management (color-blindness proofs are the exception — wave 2, see View) |
| Document color mode (RGB / CMYK) | Color management | ⚠️ Partial | RGB native; CMYK ❌ (no ICC) |
| Document bleed settings | Print | ❌ Out of scope | Prepress |
| Printer's marks (trim/registration/color bars/page info) | Print | ❌ Out of scope | Prepress |
| Separations Preview / host + in-RIP separations / Overprint Preview | Print | ❌ Out of scope | Plate workflows |
| Print tiling / Flattener Preview + presets | Print | ❌ Out of scope | Prepress |
| Create Trim Marks | Print | 🔜 Wave 2 | Plain vector marks (also listed under Object) |
| Slice tools / object slices / slice options | Web legacy | ❌ Out of scope | Legacy slicing |
| Save for Web (Legacy) | Web legacy | ❌ Out of scope | Deprecated |
| Export for Screens / Asset Export panel / background export | Web export | 🔜 Wave 2 | Batch export engine (workers for background) |
| CSS Properties panel | Web export | ❌ Out of scope | Deprecated in Illustrator |
| SVG Interactivity panel | Web export | 🔜 Wave 2 | JS event hooks in exported SVG |
| Image maps (Attributes URL per object) | Web legacy | ❌ Out of scope | Obsolete web mechanism |
| Actions panel (record/replay sets) | Automation | 🔜 Wave 2 | Over the command registry |
| Batch command (action over folder) | Automation | 🔜 Wave 2 | Browser: over multiple opened files; folders 🖥️ |
| Modal controls + stops / Insert Menu Item / Select Path | Automation | 🔜 Wave 2 | Recorder affordances |
| JavaScript document API (ExtendScript analog) | Scripting | 🔜 Wave 2 | Sandboxed user scripts against the documented AI.* namespace (docs/API.md already public) |
| AppleScript / VBScript bindings | Scripting | ❌ Out of scope | OS automation buses |
| Scripts folder auto-menu | Scripting | 🖥️ Wave 3 | Folder scan in the shell; browser uses import dialog |
| Variables panel (data-driven graphics, datasets) | Scripting | 🔜 Wave 2 | Bind text/visibility/images to JSON/CSV rows |
| C++ plug-in SDK (.aip) | Extensibility | ❌ Out of scope | Native plugin ABI |
| CEP extensions / marketplace plugins | Extensibility | ❌ Out of scope | Adobe ecosystems; script API is our extension point |
| Draw Normal / Behind / Inside modes | Canvas workflow | 🔜 Wave 2 | Listed in Tools (bottom controls) |
| Repeat objects (Radial / Grid / Mirror, live handles) | Canvas workflow | 🔜 Wave 2 | Top wave-2 gap (see Object > Repeat) |
| Intertwine | Canvas workflow | 🔜 Wave 2 | See Object > Intertwine |
| Crop Image on canvas | Canvas workflow | 🔜 Wave 2 | |
| Contextual Task Bar | Canvas workflow | 🔜 Wave 2 | |
| Dimension tool / Objects on Path | Canvas workflow | 🔜 Wave 2 | Objects-on-path: attach + slide + distribute objects along a spine |
| Mockup / Text to Vector Graphic / Generative Expand | Canvas workflow | ❌ Out of scope | Firefly AI features |
| GPU Performance (GPU preview, animated zoom) | Canvas workflow | ❌ Out of scope | Browser handles compositing |
| Trim View / Presentation Mode | Canvas workflow | 🔜 Wave 2 | Listed under View |
