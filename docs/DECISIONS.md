# Decisions

Non-obvious choices, one short entry each. Append; do not rewrite.

1. **Mutable document + revision counter.** Commands mutate the plain-data document in place and the
   DocStore bumps `revision` and emits touched ids. Immutable copies would cost too much at 100k strokes.
   React re-renders by subscribing to `revision`.
2. **Time is in frames** for `renderFrame(time)` and track keys (`t: 24` = frame 24). Fractional
   frames are allowed for sub-frame sampling.
3. **Inline arrays in v1 files.** `curve.points` and `raw.data` are inline number arrays (the spec's
   "single .json" variant). The binary `buffers/` package (zip) is a later io format; the in-memory
   model will keep inline arrays and the packager converts.
4. **Drawings have ids** (spec example omits them) so commands can address them.
5. **Channel curves store final values** (width in units, opacity 0..1...). Width and opacity are
   always stored; other channels only when a dynamics cell drives them, else they read as neutral.
6. **Side vector points right of travel** (`tangent x normal`); profile x = 0 (v = -1) is the left edge.
7. **Storage buffer instead of a float texture atlas** for baked samples: 6 x vec4 per sample, linear
   interpolation done in WGSL. Simpler allocation, no row packing.
8. **Particle instance -> stroke lookup by binary search** over per-stroke `first` offsets in the
   vertex shader (no per-dot buffer at all). One instanced draw per run of same-blend strokes per layer.
9. **Dot spacing instead of N in the shader**: `s = (i + r.x) x spacing`. Finished strokes use
   `spacing = length / N`; the live stroke uses a fixed spacing from the brush base width so dots do
   not slide while drawing. A small density difference between live and committed stroke is accepted.
10. **Profile curves map x 0..1 across the width to v = 2x - 1**; empty profile reference = even.
    Built-in preset names ("centre", "edges"...) also resolve as profile ids in the LUT atlas.
11. **Grain noise is value noise** (hash lattice, smoothstep) rather than simplex: cheaper, deterministic,
    good enough for grain. `amount` multiplies scatter; with scatter 0 only boil re-roll is visible.
12. **Style draw order**: per layer, each render style draws its strokes in stroke order, styles in
    registry order (line before particles). True per-stroke interleaving of stacked styles is not done yet.
13. **Camera**: 24 mm sensor height for focal length -> vertical FOV. Default render camera distance is
    computed so 1 unit = 1 frame px at the home plane (spec example used 2000; we compute 1575 for 35 mm/1080p).
14. **No depth buffer yet.** Everything is 2D-ordered (layers, then strokes) with premultiplied blending.
15. **Brush settings are editor preferences** (localStorage), not document data, so changing them is not
    an undo step.
16. **Pen-up processing runs on the main thread** (fit + channel curves); it is a few ms for normal
    strokes. Moving it to a worker is a later optimisation.
17. **Commit trailer** follows docs/BUILD_BRIEF.md ("Claude Fable 5.2").
18. **Frames: drawing on a held frame starts a new drawing** (the hold is cut there; the new drawing
    holds to the old end), like Grease Pencil auto-key. Preference "Draw on a held frame: adds to the held
    drawing" restores TVPaint-style drawing into the hold. Drawing on a blank frame makes a drawing that
    holds until the next one (or the project end). Persistent layers always draw into their one drawing.
19. **Hold edits ripple**: longer/shorter, new/duplicate/blank on a drawing's first frame push later
    drawings on that layer. Move and paste overwrite (covered drawings are removed, partly covered trimmed).
    Cell ranges act on every drawing that shows in the range.
20. **Timeline edits are snapshot commands** (frames/timelineCommand.ts): layers, drawings and the stroke
    list are restored in place, so objects captured by other commands stay valid across undo/redo.
21. **Onion skin settings are editor preferences** (localStorage), not document data; markers, in/out
    (`settings.rangeIn/rangeOut/markers`) and audio layers (`settings.audio`, sound in `doc.assets`) are
    document data. Layer opacity/blend are stored and editable but not yet applied by the renderer.
22. **Onion ghosts re-render** when their strokes re-bake, the view/size changes, or a look/curve/node/
    asset/settings id is invalidated; persistent layers always step by frames (motion arcs).
- **(3D) Euler order "XYZ" = X applied first** (Maya), matrix Rz·Ry·Rx; local = T·P·R·S·P⁻¹ with optional
  `transform.pivot`. Scene matrices are float64 (`engine/scene/xform.ts`).
- **(3D) Constraints are one object per kind on the node** (`constraints.{parent,path,lookAt,noise}`) rather
  than a list, so every parameter has a fixed, keyable property path.
- **(3D) Work camera, bookmarks and the render-camera padlock are editor state**, not document data
  (padlock relocks on load by construction). Cut markers are document data: `settings.cameraCuts`.
- **(3D) One engine renders both panes**; the work pane renders into its own canvas context via
  `renderFrame({ target })`. The active pane renders last so engine picking matches it.
- **(3D) Follow View creates its page on pointer-down** as its own undo step before the stroke.
- **(3D) No depth buffer**: per-layer "sort by depth" (painter's, back to front for the viewing camera)
  with a per-stroke offset as tie-breaker; default stays stroke order.
- **(3D) Frame all is Shift+A** (plain A is the edit tool's shortcut); gizmo size is Ctrl+Shift+= / -
  (+/- zoom the view, Alt+= / Alt+- are onion skin).
- **(3D) Stroke widths are stored in surface-local units**: the brush converts its width (frame px in screen
  mode, world units in world mode) at pen-down, since the shader scales width with the model matrix.
23. **Keys (agent C)**: default tangent (missing) = `autoClamped` (the original no-overshoot auto); `auto` = Catmull-Rom
    flat at extremes but unclamped; `smooth` = plain Catmull-Rom. Weights are fractions of the segment duration.
24. **Editing an animated property does not write the document**: the value is held as a pending edit (key
    button tinted) until keyed or the frame changes; with Auto key on it keys directly. Key ids (`ky...`)
    are assigned lazily to keys created without one (inert metadata, not an undo step).
25. **Draw-on whole mode + Draw off** is written as segment mode with segLength 1 (identical while drawing on;
    head 1 -> 2 draws off). Clear Animate On deletes the stroke's `reveal` block (= fully visible).
26. **Shape curves and dash curves are sampled to 16-entry tables** per stroke in the parameter block;
    one shape curve drives all chosen `shapeTargets` (per-target curves not yet). `shapeTargets` and
    `dash.pattern` are edited as text in the inspector; readers accept arrays or strings.
27. **Dash length/gap curves and jitter change each period's on-fraction** (period fixed); a pattern list
    gives exact variable-length dashes. Dash shape uses the reveal shape targets (width if none).
28. **Mute/solo affect evaluation; lock only blocks dope sheet / curve view edits.** Dope sheet markers are
    the project markers (`settings.markers`) plus local snap markers (M).
- **(Edit, agent B) NURBS strokes keep a Bezier mirror in `curve.points`** so every Bezier-only reader keeps
  working while four agents build in parallel; `curve.nurbs` is the truth for type 'nurbs'. Closed NURBS
  are either periodic (`wrap = degree`) or clamped with last CV = first (`wrap = 1`, from Bezier).
- **(Edit) Delete point refits** the span between the remaining neighbours to the old shape (one cubic
  per span); NURBS CV deletion refits the whole curve with one CV fewer (least squares).
- **(Edit) Reverse keeps the raw recording untouched** and toggles `stroke.rawReversed`.
- **(Edit) The Edit tool bakes transforms into points** (stroke and point level); the W/E/R transform tools
  of the 3D agent edit `stroke.transform` instead. Both use the same gizmo.
- **(Edit) Re-run dynamics replaces manual channel edits** (no offset layer yet). *Superseded below.*
- **(Symmetry) Copies are matrices recomputed every frame** in `BakeCache.get` (cheap) instead of re-baking,
  so moving or keying a frame node updates copies immediately. Fractional counts are floored (no fade),
  hue shift / draw-on delay per copy are stored on the copy matrices but not rendered yet; per-copy seed is.
- **(Symmetry) Welded strokes get no effect**: the joined curve already contains its reflection.
  Make real bakes only the stroke's own stack (group stacks stay live) into a new group.
- **(Outliner) Solo and isolate are undoable document edits** that remember what they hid
  (`doc.solo`, `doc.isolation`) rather than editor-only state, so the engine needs no changes.
- **(Integration) One parent concept for strokes**: points stay surface-local; `stroke.group` carries the stroke
  as `W(group) x W(lca)^-1 x W(surface)` so a surface inside the group is not moved twice. Joining or leaving a
  group keeps world position by writing `stroke.transform`. Scene gestures nest (a gesture opened by a caller is
  joined, not split).
- **(Integration) Symmetry per-copy params without shader changes**: draw-on delay and the fractional-count
  fade use a per-copy parameter slot (engine copy loop). The fade rides the reveal shape table (opacity
  target), so a stroke with its own reveal shape does not fade its last copy. **For the rendering agent:**
  per-copy hue shift (`CopyMatrix.hueShift`, degrees, already computed) needs a per-instance hue rotation:
  add `hueShift` to `StyleItem`/`StrokeRec` (one f32) and rotate the dot/vertex colour hue (OKLab LCh) before
  premultiplying; the engine copy loop would pass `copy.hueShift`. Reflected copies should also flip the
  side vector (handedness) for one-sided profiles.
- **(Integration) Forces vs symmetry order** is per effect (`effect.forces`, default 'before'). **For the
  forces agent:** 'before' = evaluate forces in the original stroke's space (displace baked samples or use
  the stroke model, not the copy model) so copies stay symmetrical; 'after' = evaluate per instance at the
  copy's world position (the WGSL hook sees the instance model; a CPU displace would need one bake per copy).
  `forcesAfterSymmetry(stroke, nodeLookup)` in `engine/modifiers/symmetry.mod.ts` tells which.
- **(Integration) Fractional radial count**: ceil(count) copies spaced 360/count (the ring closes as the count
  grows), last copy opacity = fractional part. Radial "one wedge" is a Symmetrize option (cut before the
  effect is added), centred on the frame's +Y.
- **(Integration) Pending (changed, not keyed) edits are evaluation overrides** (`setEvaluationOverrides` in
  `engine/evaluate.ts`), applied after tracks only at the frame they were made, so the viewport shows them
  at once while files rendered at other frames never see them.
- **(Integration) Group reveal**: `group.reveal = { head, overlap, order }` (`groupReveal.props.ts`); members are
  the group's strokes (nested groups included) in drawn order; each member's own head is multiplied by its
  share, so stroke-level Animate On keys still work inside a group reveal.
- **(Integration) Per-target reveal shape curves are not done**: the parameter block has one reveal shape table
  applied to every target. **For the rendering agent:** per-target curves need up to 5 tables (16 floats each);
  vec4 23 is free plus the 64-float dash tables when dashes are off, otherwise grow the block to 48 vec4.
  `applyShapeMods` would take the table per target bit.
- **(Integration) Re-run dynamics keeps manual channel edits as an offset layer**: the first hand edit of a
  stroke's channels stores the generated curves in `stroke.dynamicsBase`; re-run adds (current - base) to the new
  curves and stores the new base. Strokes never edited by hand carry no base (no file growth).
- **(Integration) Change surface type "wrap"** also wraps the raw recording and recomputes per-anchor normals.
- **(Integration) Render camera auto relock**: after 30 s (preference, Cameras panel) without edits to the
  render camera or an open drag.
- **(Integration) Keymap conflicts resolved by set**: painter (Draw): R rotate-view tool, Shift+R reset rotation,
  H flip, A frame all, T edit tool, Up/Down previous/next drawing, hand tool unbound (Space pans). Maya
  (Edit/Animate/Render): W/E/R/Y transforms, A frame all, F frame selection, T edit tool (was A). This
  supersedes "(3D) Frame all is Shift+A" (rebind in the keymap editor if wanted).
- **(Integration) One Timeline panel**: Frames / Dope sheet / Curves are tabs of one bottom panel sharing
  `useFrames.scrollX/pxPerFrame` and the Frames ruler; key views offset half a cell so keys sit mid-cell.
  Camera cuts show as orange markers on the ruler. Dope sheet: layer rows show drawings as blocks; filters
  "Only selected" (off lists every animated object) and "Only keyed".
- **(Output) Package buffers are float32**: compact and bit-stable from the second save on; the first save
  of a freshly drawn stroke rounds doubles to float32 (~1e-4 px at 1000 px). References carry
  `componentType` so a lossless f64 writer can be added without a format change.
- **(Output) Final renders average in linear light on the CPU**: the engine target is 8-bit display-encoded
  premultiplied colour; each sample is un-premultiplied, decoded to linear, re-premultiplied and summed in
  float32; only the average is encoded to sRGB. 16-bit PNG keeps the extra precision of many samples.
- **(Output) PNGs are encoded by our own encoder** (fflate, Sub filter, in a worker) for exact straight or
  premultiplied values; JPG/WebP go through OffscreenCanvas. JPG is always composited over the background.
- **(Output) Motion blur sub-frames are centred on the frame** (`frame + shutter/360 * ((i+0.5)/N - 0.5)`);
  every sub-frame runs every accumulation seed.
- **(Output) Background off / per-layer passes temporarily override document fields** around the
  synchronous `renderFrame` call (restored before any await), because the engine has no such options.
- **(Output) Default name template ends in `.{ext}`** instead of `.png` so JPG/WebP get the right extension.
- **(Output) The Blender importer reads the baked polylines JSON** (world positions, width, colour per
  sample), not project.json, so it needs no curve or channel maths in Python.
- **(Output) The helper is plain Node (.mjs) importing `src/io/ffmpeg.ts` through Node's type stripping**,
  so the argv builder is shared; that file must stay import-free and use erasable TypeScript only.

- **(Drawing) Eraser coverage uses the engine's projected outline** of the last frame, not the curve maths, so it
  works on any surface/camera; strokes changed during a drag are skipped until the next frame re-bakes them.
- **(Drawing) Soft erase is a mask per drag** (max coverage, not accumulation) applied to the opacity at drag start,
  refitted as a linear Curve1D (RDP, 0.004 tolerance). Repeated drags compound; nothing else on the stroke changes.
- **(Drawing) Cut-erasing a closed stroke opens it at u = 0** first, so a gap across the seam leaves two pieces
  rather than one joined piece.
- **(Drawing) Eraser shortcut is K, shapes U, eyedropper I, swap X**: E/R/W are the transform tools; the keymap
  owner may map E to the eraser in the painter set. The eyedropper's stroke mode is Ctrl+click (Alt+click is
  viewport navigation).
- **(Drawing) Pen-up fitting moved to a Web Worker** (supersedes 16) for strokes of 64+ samples; results commit in
  submission order; the live stroke stays on screen until then. Inline fallback keeps tests and old browsers.
- **(Drawing) Stabiliser, pressure smoothing, calibration curve, colour B, recents, guides are editor prefs**
  (`pd.drawing.v1`); swatches and the reference are project data. There was no Preferences dialog, so the
  calibration lives in a "Pen prefs" panel (Edit > Preferences: pen and tablet opens it).
- **(Drawing) Shapes are built in surface-local x/y** (exact for planes); on curved surfaces they are not
  projected onto the surface yet. Shapes store no raw recording.
- **(Drawing) The reference is a 2D overlay over the canvas** (the WebGPU canvas is opaque), fitted inside the
  project frame; image sequences are not supported yet (single image or video).
- **(Forces) One packed record per force drives CPU and GPU** so the WGSL is a mirror of tested CPU maths. The
  force table lives in reserved slots of the existing stroke param buffer (no new binding).
- **(Forces) Force-affected strokes re-bake every frame** (cheap for typical counts) instead of tracking which
  force changed; a stroke is re-baked once more after the last force stops reaching it.
- **(Forces) Units**: strength is units (pull/push/offset), degrees (swirl, tornado, bend, twist), or 0..1
  (recall, attract to shape, taper fraction); swirl twist and taper use r / radius; delay/rise/linger are
  seconds; noise frequency is per unit. Wave has an extra `pulse` (Hz) for oscillating standing rings; with
  speed 0 and no pulse the rings are static, exactly the spec formula.
- **(Forces) Cymatics** uses Phi = sin(n pi x) sin(m pi y) + sin(m pi x) sin(n pi y) on a plate of `plateSize`
  and a Newton step toward Phi = 0, capped at strength.
- **(Forces) Follow linger**: with a keyed head, the force switches off when the head finishes (fades over
  `linger` s); carriers without a head track keep it on. Brush instances add head keys at the pen's pace.
- **(Forces) Reach by attachment**: layers and strokes are not nodes, so `node.attach = { layer | stroke }`
  marks those; groups/surfaces use `parent`. Outliner drag-to-attach is not built (use the Reach menu).
- **(Echo) Copies are scene strokes, not instance matrices**, because each copy has its own time, forces and
  channel multipliers; matrices alone could not express that. Copies re-bake every frame.
- **(Feedback) Built as a standalone pass**, not wired: per-layer targets are not in the engine yet.
- **(Render) Draw groups replace per-style-per-layer draws**: items in global order (stroke, then Look stack,
  then copies) merge into one instanced draw while layer, style type and blend stay the same. Stacked Looks
  interleave correctly; a scene of plain strokes still costs one draw per style per layer.
- **(Render) Layers composite through a target only when needed** (opacity < 1, blend, erase styles);
  otherwise they draw straight into the frame (pass-through), which keeps the common case free.
- **(Render) Accumulation is per layer, pass-outer**: each pass renders every layer into a scratch
  rgba16float target (normal blending inside the pass) and adds it to that layer's accumulator; layers
  composite once at the end. With spread shutter each pass re-evaluates the scene at its sub-frame time.
  Canvas renders accumulate only in progressive mode; final renders (`final: true`) use the passes.
- **(Render) passSeed = 0 for a plain single pass** so turning accumulation off gives exactly the old look;
  with N > 1 every pass, including the first, uses hash(projectSeed ^ accSeed, k).
- **(Render) Ribbon V mirror = flip (V -> 1 - V)**; three-slice cap lengths are fractions of the tile length;
  head-locked puts U = 1 at the draw-on head. Ribbons read draw-on/dash per fragment and clip their stations to
  the forward/reverse reveal range so caps sit on the head; from/to-centre reveals clip per pixel only.
- **(Render) Ribbon stations are computed in a compute pass** (view space, one per station) so each of the 54
  vertices of a piece reads a few precomputed stations instead of re-sampling the curve.
- **(Render) Bake images are GPU-only** (not saved): records live in `doc.bakes`, images re-render on demand
  after load. View bakes are rendered in frame space through the render camera so 2D pan/zoom/rotate do not
  invalidate them; the frame enters the key only when the content varies with time.
- **(Render) Auto bake is engine state** (per layer + drawing, not a document record), folding strokes after
  `render.autoBakeIdle` seconds without edits, or immediately over `render.autoBakeBudget` dots.
- **(Render) Level of detail detection lives in the engine** (canvas camera change on the same frame, or
  non-structural stroke/node invalidations), so no editor code has to report "moving".
- **(Render) Onion ghosts keep their own cache** (not the bake image cache): their key already depends on
  view, epoch and bake versions; merging was not needed for correctness.
- **(Frames) Empty frames, TVPaint rules** (owner request; supersedes "a blank frame holds until the next
  drawing"). New projects start with one drawing of exposure 1 on frame 0 (`createDocument({ exposure: 1 })`
  in the editor; the library default without `exposure` still holds the whole project so old tests and
  callers keep working). A frame with no drawing shows nothing on that layer. Drawing on an empty frame
  creates a one-frame drawing there; exposure grows only by an explicit edit (drag the hold edge, +1/-1,
  ones/twos) or the "Draw on an empty frame: held to the next" preference (`autoHold`, off by default).
  Layer `preBehavior` / `postBehavior` = none (default) | hold | loop | ping-pong decide what shows before
  the first / after the last drawing (`layerSourceFrame` in `core/defaults.ts`, used by `drawingAt`);
  gaps between drawings stay empty whatever the behaviour. Persistent (keyed) layers remain an explicit
  layer type (+Keyed). Existing files are not migrated: their drawings keep their lengths.
- **(Gizmo) The manipulator sits on the selection's world bounding-box centre** (strokes sampled through
  their model matrix, groups by their strokes) unless the first object has a pivot. Rotate/scale use that
  centre; object-space scale then goes through the world delta instead of `transform.s` directly.
  Free move (centre square, or dragging a selected stroke) uses the plane parallel to the image plane.
- **(Gizmo) Rigid drags never re-bake**: the selection gizmo asks the engine to hold the dragged strokes'
  bakes (`engine.holdBakes`) and releases them on pointer up (one re-bake then, for depth effects that
  read the model matrix). Updates are one batched command per pointer update and at most one per
  animation frame (`gizmo/directDrag.ts`).
- **(Perf) Automatic image cache replaces auto bake on the canvas** (`engine/tilecache/`): instead of a per-layer
  bake the artist turns on, every canvas frame draws unchanged strokes from cached run images and only changing
  ("hot") strokes live. Granularity is runs of consecutive strokes per layer (not single strokes, not screen
  tiles): a run is one full-canvas composite, at most 8 per layer, so a mid-stack edit costs below + live +
  above. Images are canvas-space with a 10% margin (not project-frame view bakes) so strokes outside the frame
  are cached too and the composite is texel-exact; 2D view changes re-use images transformed and refine when
  idle. Images use the canvas format (8-bit, like the canvas) to halve memory; budget 512 MB LRU (no setting
  yet). Manual bakes keep their own records and images. Known difference: ~15 of 0.5M pixels differ from a live
  render (tiny dots whose edges sit exactly on pixel centres; the image projection is scaled by 1/(1+margin)).
- **(Perf) Hot = edit, not animation**: a stroke turns live when a command touches it or its dependency hash
  changes while the frame number stays the same; a hash that changes with the frame (playback) just selects
  another cached image. Hot strokes settle 400 ms after the last change.
- **(Perf) Dot pre-pass without compaction**: one compute thread per dot writes an 80-byte dot; hidden dots
  collapse in the vertex stage instead of being compacted (atomic compaction would reorder dots and change
  blending; a deterministic scan was not worth it at these counts). Camera-facing dots store view-space centre
  and axes so the vertex stage repeats the old arithmetic exactly (pixel hashes unchanged).
- **(Drivers) One step formula for every mode**: `v + amount * (combine(mode, v, s) - v)`. For `add` amount is a gain on
  the signal; for multiply/replace/min/max it blends from no effect (0) to the full combine (1). Signals: noise / wave
  -1..1 (pulse 0..1), audio 0..1 through range in / curve / range out, link = source value (remapped only when a
  range or curve is set), index = curve over index/(count-1) into `range`.
- **(Drivers) Graph built per signature, evaluated lazily with a memo per (node, time)**: Link delays, `valueAt()` and
  prop() at other times need values at other times, so a fixed per-frame topological pass was not enough. Loops are
  found statically (Tarjan) from Link sources and literal prop() references and fall back to the base value with the
  names in the error; a runtime guard catches computed references. `dependents()` gives what to recompute.
- **(Drivers) Members entries**: `members: true` on a group / surface / layer target drives the same path on each
  inheriting stroke (inherited stacks run before the stroke's own). Properties that already inherit (group transform,
  group reveal head, layer opacity) need no members entry: their driven copy reaches the strokes through evaluation.
- **(Drivers) Channel curves**: `channels.<name>` paths run the stack at 33 points along the line (with `u`) and
  replace the evaluated copy's curve. Whole-stroke `channelMul.*` / `channelOffset.hue` (keyable, drivable) scale the
  evaluated copy's channels, so the bake needed no change; driven paths join the bake fingerprint (`bakeKey.ts`).
- **(Drivers) Driven values are clamped to the property's min/max and rounded for int properties.**
- **(Expressions) Stored with `@id` object references**, shown with the quoted current name; conversion rewrites tokens
  so formatting is kept. `parent`, `camera`, `self` are object values for prop(); `time` / valueAt / marker() are in
  seconds, `frame` in frames; `noise(x)` is -1..1, `random(x)` 0..1, both fixed-seed hashes (optional 2nd arg = seed);
  `amount` is the driver's amount; division by zero gives 0. Function tables are null-prototype objects.
- **(Audio) Clips in `settings.audio[].clips`**, legacy `{ asset, offset }` tracks read as one clip (id `<track>~0`) and
  are converted on the first edit. Track volume keys live on the settings target at `audioVolume.<trackId>` (stable
  under reordering). Fades are linear. Mixdown, playback gain automation and signals share `clipEnvelope`.
- **(Audio) Decoded samples are a core registry** (`core/audio/pcm.ts`) filled by the editor (Web Audio decode) and by
  the file render (OfflineAudioContext), so signals / drivers / mixdown stay pure functions of the samples.
- **(Audio) Signals**: mono mix of the track's clips (clip gain and fades, not track volume) at 16 kHz; RBJ biquads
  (low < 200 Hz, mid 200-2000, high > 2000, band = track band, default 60-150 Hz); RMS per frame normalised by the track
  maximum; beats = onset of 0.6 low + 0.4 level over a 1/3 s mean, peak-picked with a 1/8 s gap. Smoothing is one-pole
  per frame (attack / release in frames); beat default release 5 frames.
- **(Audio) The Audio tab is a fourth Timeline tab** (Frames / Dope sheet / Curves / Audio) sharing the time view; the
  Frames tab keeps a read-only clip row per track. Tap marker = Shift+M (marker label "beat").
- **(Drawing) The live stroke is append-only with no provisional tip** (bake/live.ts). A tip at the raw pen
  position broke even sample spacing (every dot shifted as the pen moved) and its tangent over a tiny gap drew a short
  line in a random direction. Spacing about one canvas pixel instead, so the stroke trails the pen by at most a pixel.
- **(Drawing) Pen-up holds the live stroke until its fit commits** (`live.hold/release`); before, the next pen-down
  dropped it and the previous line vanished until the worker fit returned.
- **(Ribbons) Ribbon stations run the per-dot modifier WGSL except depth of field** (filtered by function name,
  `ribbonModifierApply`), so particle-target forces, smear and fluid reach ribbons; displacement is per station (both
  edges share the centre's). Scatter x jitter only wobbles a ribbon when its `wobble` > 0 (default 0 keeps old looks).
- **(Smear) "Both" = bake-stage bend + per-dot pass at half strength** (`BOTH_DOT_STRENGTH`). A per-dot pass on the
  undisplaced dots is not possible after the bake moved the samples; half strength feathers without doubling the drag.
- **(Fluid) A separate `fluid` node type, not a force kind.** It reuses the force reach rules (`forceScope`, `reachOf`,
  `targetOverride`) but has its own modifier, because its displacement is a cache lookup with per-frame map data, not a
  record in the 32-force table. The domain is tied to `node.surface`; reach comes from the parent / attach as for forces.
- **(Fluid) Staggered MAC grid** instead of the collocated grid of the spec's GPU-Gems style: projection removes the
  divergence exactly when the Jacobi solve converges and walls block flow at faces. Emitter / wall / force inputs are per
  cell and averaged onto faces.
- **(Fluid) Maps store displacements in domain units** (not absolute positions), so half precision is spent on the
  motion; the forward map is a traced particle per origin cell (never steps into a wall cell), the backward map is
  advected semi-Lagrangian. Pre-roll moves velocity only; maps reset at the start frame.
- **(Fluid) Particle stage reads maps from the parameter buffer** (no new bindings): forward map at t + up to 16 backward
  maps resampled to `particleResolution` (64), chosen from the scene alone so a frame packs identically however it was
  reached. Stroke param vec4 31.w is the fluid pointer (echo's 28-31 range is otherwise unused).
- **(Fluid) Stale is derived, not stored**: the run records input signatures; the editor compares on each revision.
  Render-only settings (strength, target, falloff, timing) never make the cache stale.
- **(Fluid) Emitter strength default 2000 u/s²** (400 barely moved ink across a 1920-unit frame in 2.5 s).
- **(Forge) Synchronous render + same-task canvas copy**, not render-ahead or readback: Forge's evaluate and its
  SequenceNode loop are synchronous and await nothing from nodes, and a WebGPU canvas's current texture is what
  `texImage2D` copies within the task (the browser waits for the GPU). Only loading is async; a two-line Forge patch to
  await `node.whenReady()` before a sequence is suggested in FORGE_LINK.md, not applied (Forge is read-only to us).
- **(Forge) Depth = 16-bit linear view depth in R (coarse) + G (fine), B = coverage, white = near**: R alone works with
  Forge's existing 8-bit depth effects (white-near convention); default range = camera clip range, settable per node.
- **(Forge) Depth / id from line capsules of baked samples**, not from each particle (no per-style depth pipelines):
  one small extra pass that works for every style, with draw-on and dashes applied per sample.
- **(Forge) Exposed overrides by document derivation** (`withExposedOverrides`): a pin replaces keys and that
  property's own drivers; no new driver type (which would touch the driver UI and schema enums).
- **(Forge) Node registers itself on import** and takes `RT` from `evaluate(RT)`, so installing is one import line in
  nodes.js plus two copied files; it draws its own thumbnail instead of using Forge's helper object.
- **(Forge) Live link off by default** in the editor (Forge panel), node default background transparent.
- **(Mesh) A mesh surface is a `surface` node with `shape: 'mesh'`**, not a new node type, so outliner, active surface, reach
  and parenting code that checks `type === 'surface'` works unchanged. The file's node hierarchy is flattened into one
  mesh-local space; file animation / skins / morphs are deformation of that space.
- **(Mesh) Strokes on meshes are stored in rest pose**; baked samples are bound to their closest rest triangle and follow the
  pose (CPU, per frame). Bindings are derived (cached), not saved, so evaluation stays a pure function of (document, time).
- **(Mesh) Invisible blocker = opt-in depth buffer**: the depth-ordering mechanism stays painter's; only scenes with a blocker
  get a read-only depth attachment for stroke passes (and lose the image cache / bakes on those frames).
- **(Timeline) Range bar + wheel = zoom**: the wheel over any Timeline tab's time area zooms time at the cursor (Shift pans,
  Ctrl/pinch zooms time; in Curves Ctrl zooms values), the left column scrolls rows. Zoom limits are "whole project fits"
  to 80 px/frame; scroll is clamped to the project. The range bar sits at the bottom of the Timeline, aligned with the
  active tab's time area. Draw strip default height 200 -> 264 px (a saved 200 is migrated) so the two-row toolbar,
  ruler and range bar leave three layer rows.
- **(Looks) Assignment**: a Look shelf in the Look panel (click = assign to the selection or use for new strokes); New Look
  copies the default Look's cross-section curves into a fresh particle style; deleting a Look moves its strokes to the
  project default Look (which cannot be deleted) and clears layer / group references. There is no outliner row menu, so
  Look assignment from the outliner is not added.
- **(Select tool) Box select**: press on empty canvas and drag; hits = strokes on the current frame whose projected outline
  (vertex or segment) touches the box, updated live while dragging.
- **(Render = converged viewport)** File renders take their accumulation passes from the project (Quality panel,
  `settings.accumulation.passes`); the Render panel's own "Accumulation" field (default 1, which silently overrode the
  project) is gone, render motion blur multiplies the project passes by its sub-frames. The progressive viewport now
  converges to min(passes, viewport limit) instead of max(...), so the idle viewport and a render are the same picture;
  with Passes = 1 the progressive viewport has nothing to add. Final quality and the panel's density x add dots at the
  same ink (finer grain, same tone) instead of brightening the render. Built-in sprite mips are box-filtered so ink does
  not change with output resolution.
- **(Effects over time)** Extending the project holds each layer's last drawing that reached the old end to the new end
  and moves an out mark on the old last frame (`extendToProjectEnd`, `extendedRangeOut`); shortening changes nothing.
  Effect activity: `enabled` (keyable; boolean tracks now evaluate stepped and as booleans, they were 0/1 numbers and a
  keyed "off" never switched anything off), `activeStart` / `activeEnd` (-1 = project start / end, read live) and
  `fadeIn` / `fadeOut` (frames, linear) on forces, fluids and feedback trails, multiplied into strength (feedback: decay).
  Echo has no activity yet. "Changes with time by itself" is one function (`tilecache/timeDependence.ts`) for the image
  cache and bake image keys; parameter extensions answer through `timeDependent?(stroke)` (forces: time term or moving
  ramp; others: always). The bake cache still re-bakes every stroke a force reaches every frame (safe, not minimal).
- **(Brush library)** A library preset is the existing standalone preset format (`particle-drawing-preset`, kind `brush`)
  at version 2.0, one self-contained `.pdbrush` per brush (`io/brushlib/format.ts`): `data` = Brush settings (old v1
  importers still read it), `pen` (stabiliser, string length, pressure smoothing), `wet` (wet / push), `look` = a full
  copy of the Look with its curves and images embedded as data URLs, opt-in `color` / `symmetry.stack` / `forces`
  (brush-bound force nodes), tags, folder, favourite, ISO dates, stable id, cached `thumbnail {key, dataUrl}`. Old v1
  brush presets import with no Look (the Look in use stays), v1 Look presets with the current brush. Unknown fields are
  kept. Storage is layered: IndexedDB (`particle-drawing-library`, key independent of the project) is the primary copy;
  a linked folder (File System Access, handle kept in IndexedDB, one-click re-permission) or the helper's
  `<root>/brushes` mirrors it file by file. `meta.mirrored` (id -> file as last seen) tells "deleted in the folder" from
  "not written yet"; newer `modified` wins; a copied file (same id) becomes its own brush; a legacy `.pdpreset.json`
  dropped into the folder is converted to `.pdbrush` (original removed). File names are `<name> -- <id tail>.pdbrush`
  (helper-safe characters). Using a preset copies its Look into the project matched by content hash (ids, names and
  the `libraryPreset {id, hash}` marker ignored; images by data hash), so the same brush never adds a second Look; a
  project Look from an older version of the preset leads to "Update Look in this project" (old Look takes the new
  content, keeps id and name, the fresh copy is removed: one undo step) or "Keep both". The brush settings are editor
  prefs (autosaved as before), not undo steps; library delete has its own Undo bar. Slots 1-9 = n-th brush in display
  order (favourites, library order, then built-ins), Draw workspace only; next / previous = Alt+] / Alt+[.
  Thumbnails: a second engine on its own canvas renders the S-curve test stroke (pressure ramp 0.08 -> 1) through the
  file-render path, frame size proportional to the brush width; 12 s timeout per render (a hidden page can stall GPU
  readback) with retries. `navigator.storage.persist()` is asked once, on the first save / import.
- **Look through (per-pane camera)**: view state in `pd.view3d.v1` (no project id exists, so it is stored globally with
  the other view prefs; camera ids are per project, so a missing id falls back to the shot). Picking a camera never
  edits the document. Shortcuts Alt+. / Alt+, (next / previous, cycling render cameras then the work camera), Alt+C
  (selected camera), Alt+Shift+C (back to shot). Outliner: double-click a camera looks through it; Ctrl+double-click
  renames it. "Cut to this camera here" / "Use this camera for the whole shot" (one cut at frame 0) are the only
  document edits; after either, the pane returns to following the shot. The one padlock covers every render camera.
  Quick views in the picker set the work camera to that view in orthographic; "Work camera" restores perspective.

## Tweens, morphs, blends (2026-12-02)
- One maths core for all three options: `curves/tweenTiming.ts` (per-scalar cubic Hermite in time), `curves/tweenMatch.ts`
  (arc-length correspondence maps), `core/tween` (segment blend, pairing, layer tween, morph). In-betweens are computed by a
  scene expander (`engine/tween/expand.ts`, runs before echo) as a pure function of (document, time); the document stores
  only keys, pairing overrides, key types and segment settings in `layer.tween`.
- Key types: smooth = clamped parabolic (non-uniform Catmull-Rom) tangent, 0 at a local extremum per scalar, at most 3x the
  smaller secant; missing neighbour (first / last key) = 0, so a plain two-key tween eases in and out. Linear = the
  segment on that side is a constant-acceleration arc with its fastest point at the key (m = 2 x secant - other end's
  tangent); two linear ends = straight constant speed. This makes ground (linear) - top (smooth) - ground (linear) an exact
  parabola. Hold = out side stepped, in side flat. Custom = smooth tangent x speed (in/out), not free 2D handles.
- Timing curve per segment remaps progress before the Hermite; progress outside 0..1 (overshoot presets) continues along
  the straight line between the keys. Stepping (on 2s...) snaps time from the segment start, so the key holds first.
- A tween covers the frames strictly between two key drawings' start frames; a held key is overridden there (use a hold
  key to hold). Layer pre/post behaviour maps time first (looping tweens loop). Persistent layers are not tweened.
- Pairs: stored per segment (by first key drawing id) as [aId|null, bIdl|null, reverse?]; stale entries dropped; unmentioned
  strokes pair by order among themselves. Turning the tween on writes the order pairs (so reordering later keeps them).
- Correspondence: open strokes auto-reverse by comparing centred shapes; closed strokes search 64 cyclic offsets x 2
  directions then refine; "match corners" (default on) pins corners: in order when both have the same corner count,
  otherwise nearest within 0.12 of the outline. Strokes on different surfaces blend in the first stroke's local space
  through inverse(model A) x model B (= world-space blend, re-expressed).
- Blend output: Catmull-Rom Bezier through N samples (16..256, from the longer stroke and anchor counts); channels become
  linear Curve1Ds on the output's arc length (hue shortest arc); colour in Oklab; dot width, draw-on head blend too;
  Looks switch at 50% or blend numeric params of same-type styles through `lookOverrides`. Missing partners use a virtual
  node: fade (opacity 0), grow (collapsed to centroid, width 0), reveal (draw-on head 0).
- In-betweens use ids `<base stroke>~tw` and `__bakeKey` (hash of the computed shape) which the bake cache folds into its
  fingerprint: a pose re-bakes only when it changes, per cache. The image cache hashes baked samples, so in-between frames
  are separate images without a `strokeTimeDependence` entry.
- Make key from in-between / bake copy the computed strokes exactly (no refit) so baked == live; baked drawings carry
  `tweenBaked` (not keys) and their segments are switched off; bake works on whole segments overlapping the range.
- Morph: `stroke.morph = { value, targets[] }`, targets stored in the stroke's own space at capture; value 0 = own shape,
  k = target k; ends linear, middle targets smooth. First capture keys 0 -> 1 over 12 frames. B is hidden by default.
- Shortcuts: Alt+T tween toggle, Alt+K cycle key type, Alt+Y pairs tool, Ctrl+Alt+M morph to, Ctrl+Alt+B blend strokes.

## Help docs (2026-12-02)
- User help lives in `docs/help/**` (Markdown). UI names are written as `[[menu:…]]`, `[[tool:…]]`, `[[key:…]]`,
  `[[panel:…]]` / `[[panel:Panel > Control]]`, `[[prop:…]]`, `[[ui:…]]`, `[[ws:…]]` (syntax: `src/editor/help/markup.ts`);
  `src/editor/help/helpDocs.test.ts` checks each against the live registries and editor source, and every relative link.
  Readers see plain bold text / `key`. A renamed label therefore fails `npm test` until the help is updated.
- The inventory (`npm run help:inventory`) loads the registries through Vite's SSR loader (configFile: false), so it
  is the same code the app runs; panel control labels come from scanning the panel's source and its editor imports.
- Reference pages (menus, tools, shortcuts, panels, properties) are generated by `npm run help:build` from the inventory
  plus hand notes in `docs/help/reference/_notes.md`; the built one-file export (`docs/help/dist/`) is committed.
  Stale generated pages do not fail tests (other agents add actions all the time); re-run `npm run help:build`.
- Help is a floating window mounted in its own React root (no App.tsx change), not a dock tab: the right dock is
  already crowded and docs need width. Pages load lazily from `?raw` imports (offline). F1 and `?` open it.
- `[` / `]` step the brush size (owner request), in every workspace: brush width (0.1..500 units), the eraser
  radius while the eraser is active, the smear radius while the smear tool is (0 = "half the brush width" steps
  from that value). About 10% per press, rounded to 0.1 below 10 and to 1 above; key repeat keeps stepping. The
  view rotation they used to do moved to `Ctrl+[` / `Ctrl+]` (Krita's keys; still in the View menu). Only the
  registered defaults changed: saved keymap overrides (`pd.keymap.v1`) are untouched.
- Particle Looks get `cap` (round / flat / tapered), `join` (round / sharp) and `dashCap` (round / flat), round by
  default, and old documents become round too (the owner asked for round ends; Look params are filled from the
  registry defaults on load, so no migration). Caps extend the dot domain past each end by the band's half
  extent (half width + scatter) and keep dots inside the half disc, so cap density equals the body's and body
  dots never move. Joins are solved in the particle shader, not the bake: a corner fan needs the Look's scatter
  (not known to the bake) and inserting zero-length samples would break the even arc-length sampling every
  style, reveal and channel relies on. Corners are detected on the CPU from the baked samples (a turn of at
  least 35 degrees within a window of max(2.5 sample spacings, half the band extent), which does not grow when the
  window doubles), so the live stroke and the committed curve find the same corners. Hairpins over 165 degrees
  stay sharp. Round dash ends reach into the gap (SVG round-cap semantics): gaps narrower than the line close up;
  `dashCap: flat` keeps the old dashes. Ribbons keep their own caps/joins; the plain line got round caps.

- 2026-12-02: Particle "Ends and corners" (Ends, Corners, Dash ends) and the plain line's Ends now default to off (Flat / Sharp / Flat). The owner found the round versions not convincing yet; the settings stay so they can be switched on per Look. Old files without these settings therefore keep flat ends.

- 2026-12-03: **Shape keys live in a track** (`doc.tracks` entry `{ target: strokeId, path: 'shape', keys }`, each key a
  `Keyframe` with `v: 0`, `shape: { curve, channels?, color?, dotWidth?, pins? }` and optional `timing`), not in morph
  targets + a `morph` track and not in a new `stroke.shapeKeys` array. Morph targets would tie a pose to its index (moving
  or deleting one key reorders the others and the `morph` value has to be rewritten); a stroke field would need every
  dope-sheet operation re-implemented. As a track, each key keeps its own shape whatever the order, and selection, move,
  scale, ripple, stagger, copy/paste, delete, mute/solo/lock, the summary row and undo (`tracksEdit`) work unchanged.
  Key types reuse the keyframe tangent fields (smooth = auto/autoClamped/missing, linear, flat, hold = stepped, custom =
  free with the speed in inSlope/outSlope), so the dope sheet's stepped bar and key colours mean the same thing; the
  interpolation itself is the tween timing (`interpolateSegment`), not the track evaluator. Value tools (ease presets,
  bake, simplify, smooth, noise, value scale/offset, insert key) skip shape tracks; the Curves tab lists the Shape row but
  does not graph it (a key holds a shape, not a number). `applyTracks` skips the path; `evaluateScene` applies shape
  tracks right after tracks and pending overrides (before drivers, so channel multipliers apply to keyed channels). The
  stroke's own `curve` is the unkeyed base (like a property's base value under keys): removing every key in the dope
  sheet returns to it; Remove shape keys / deleting the last key in the Edit panel writes the shown shape into it.
- 2026-12-03: Shape-key correspondence: equal point counts match point for point (handles included: the usual case, so
  an in-between keeps the keys' anchors and the Edit tool's handles stay meaningful). Different counts: anchors are aligned
  by normalised arc length (edit-distance alignment, gap cost half a mean spacing) and missing anchors are inserted into
  the other keys by exact de Casteljau splits at the same fraction of the matched span, giving one common topology (no
  resampling, so on a key the shape is exact). Keys with the same NURBS structure interpolate CVs + weights. The tween's
  dense `matchShapes` blend was not reused for points because its output (a dense Catmull-Rom path) would make the
  Edit tool show hundreds of handles between keys.
- 2026-12-03: Shape keys and tweens: no special rule. The tween blends the key drawings' strokes as evaluated at that
  frame (shape keys applied, like keyed transforms), so a shape-keyed stroke in a key drawing simply changes the pose the
  tween starts from. Morph targets blend from the keyed shape (target 0). Cut / join refuse shape-keyed strokes.
- 2026-12-03: Partial shape keys (`shape.pins`): each point has its own key list (whole keys + partial keys pinning it);
  channels/colour follow whole keys only; if no key is whole, partial keys count as whole. Key shape makes a partial key
  only with "Key selected points only" on, at point level, with a proper subset selected and another key present.
- 2026-12-03: Key shape shortcut Alt+S (Edit and Animate workspaces; Shift+S is Live symmetry). Alt+K ("Cycle tween /
  shape key type", now also in Edit) cycles shape keys first (the selection's key on this frame or dope-sheet-selected
  shape keys), else the tween key.
- 2026-12-06: **Simple mode is a document setting** (`settings.simpleMode`), not an editor preference: the engine reads
  it in one place per stage, a file render always matches the viewport, it is one undo step and travels with the file
  (a heavy scene opens light). It is non-destructive (evaluation skips features; no data is changed). Renders follow it
  (one pass, no motion blur, no effects); switch it off for the final render with effects.
- 2026-12-06: Simple mode turns off: forces of every kind and vector fields, fluid, smear deformation and Bleed, echo
  copies, feedback trails, drivers / expressions / audio-driven values, tween in-betweens (frames show their own drawing,
  held as usual), depth effects, accumulation passes / motion blur / progressive viewport, draw-on (stroke reveal, group
  reveal, symmetry per-copy draw-on delay: lines are fully drawn, as the owner leaned), moving grain (Flow / Boil / Loop
  draw as Hold) and ribbon texture scroll. It keeps: symmetry copies (they are part of the drawing, and the Symmetry panel stays:
  it is a drawing aid), wet-brush tint (a static colour the line picked up), dashes (a line
  style; moving dashes still move), particle / ribbon flipbooks (an explicit animated texture), shape keys, keyed
  transforms / properties / cameras, morph targets (a keyed blend, like shape keys), static `channelMul` multipliers
  (keyable values, not drivers), baked smear shape keys and other bakes (they are data now), imported-mesh deformation,
  bakes and the image cache (performance). Hidden UI: Forces menu, Forces / Fluid / Echo / Effects / Feedback trail /
  Drivers / Smear / Tween / Depth panels, force / field paint / smear / tween pairs tools, Animate On and tween commands
  (not morph or shape-key commands), depth and accumulation property groups (Quality and Look panels), draw-on, echo,
  force, fluid, smear and bleed Inspector groups. Shortcut Alt+M (free; "mode").
- 2026-12-06: **An edit on a frame where the property has a key changes that key** (all keyables through `editKeyable`,
  the manipulator included), as shape keys already did; between keys the edit stays pending (item 24) unless Auto key
  is on. A move on a key frame was otherwise lost on the next frame change. Stroke transforms are registered properties
  (`strokeTransform.props.ts`); a partial transform evaluates with identity for the missing parts (`completeTransform`).
  Freeze is refused while a transform is keyed (it would bake one frame into every frame); Reset of a keyed transform is
  a keyed edit at the current frame.
- 2026-12-06: **The Curves tab graphs shape keys as timing**: value = key index (key i at i), curve = progress through the
  keys with the shape evaluation's own maths (`interpolateSegment` on the indices, after the segment `timing` remap), so
  the graph is exactly where a value moving evenly from pose to pose would be. Keys move in time only (their value is
  their order); handles exist on inner keys only and set `custom` speed = slope / smooth slope (end keys have a zero
  smooth tangent, so speed cannot change them). Rejected: a 0..1 ramp per segment (hides the ease across keys and the
  type of the far key) and graphing point coordinates (one curve per number of the shape).
- 2026-12-06: **Depth makes tubes, not sheets** (owner: "extending into Z should lead to tubes"). Particle line: the
  existing "Depth thickness" (`thickness`, units) and "Depth scatter" (`depthScatter`) keep their names and now give a
  round cross-section; a new enum `depthShape` ("Depth shape": `tube` default | `sheet`) brings back the old flat
  extrusion. Old documents have no `depthShape`, so they read the default and their depth becomes round (that is the
  owner's request; Sheet restores the old pixels exactly: same maths). Depth 0 (both controls 0) runs the old code
  path in either mode, so flat lines are pixel-identical. Tube maths (`placeDot`, shared by the vertex path and the dot
  pre-pass): ellipse semi-axes = half width across x thickness / 2 along the normal; the profile acts radially:
  side = sign(v), radius = sqrt(|v|), angle uniform over that half disc (v = the profile's inverse-CDF draw), so the
  profile read at x = r^2 is the dot density per unit area (flat = evenly filled disc, edge-heavy = hollow tube,
  centre-heavy = dense core, one-sided / flipped profiles keep their side). Rejected: angle uniform over the whole disc
  with radius |v| (a flat profile piles dots in the centre, and one-sided profiles lose their side). Scatter in tube
  mode: the (across, depth) noise pair goes through a continuous square-to-disc map (round cloud; flow / loop grain stay
  smooth). Depth follows width: semi-axis = thickness / 2 x local width / the stroke's widest baked width (half float in
  StrokeRec.flags bits 16-31), so pressure and tapers shrink the tube in depth too; a constant-width line keeps exactly
  thickness / 2. Round ends become half ellipsoids, tapered ends cones. "Size across width" and "Gradient across width"
  read the dot's real across position in the tube.
- 2026-12-06: **Ribbon tubes**: ribbon `depth` ("Tube depth", x half width, default 0 = flat ribbon, so nothing changes)
  and `sides` ("Tube sides", 12, x ribbon detail x render tessellation, 3..64). A ratio of the width rather than units,
  so the tube follows width, pressure and Width scale with no reference width, and 1 is round. Mesh: an N-sided
  elliptical ring per station across the mean tangent (miter-widened at bends), flat cap fans, V = 0.5 + 0.5 cos(angle)
  (right 1, over / under 0.5, left 0: a ribbon texture runs across both the near and the far half), U unchanged. Strokes
  do not write depth, so a group holding tubes is drawn twice with a pipeline constant (`TUBE_PASS`): faces turned away
  from the eye, then faces towards it, decided from the tube's own geometry (holds under view flips; every triangle is
  drawn once). The ribbon has no cross-section curve, so nothing shapes the ring; caps / joins settings do not apply to
  tubes. The plain Line style has no depth notion and stays flat.

## Fills (2026-12-06)
- **A fill is a stroke** (`kind: 'fill'`, `stroke.fill = { boundaries, order?, rule? }`, `core/fill.ts`) with an empty
  curve, not a new object type or a node. Being a stroke it already has a drawing (frames, holds, layer), selection,
  the outliner, delete, copy/paste, undo, Looks, colour, seed and file persistence; only its geometry is special. Rejected:
  a separate `doc.fills` list (every one of those features would need a second code path) and storing a triangulated
  mesh (it would go stale the moment an outline moves).
- **Live geometry from baked boundaries**: the bake cache builds a fill from its boundaries' *baked* samples (after
  shape keys, keyed transforms, tweens, forces and other modifiers) each time one of them re-bakes (fingerprint =
  boundary bake versions + world matrices + rule + colour). So everything that moves a line moves its fill, with no
  per-feature code. Computed copies (`<id>~tw`, `<id>~e<n>`) use the matching copies of the boundaries. A deleted
  boundary is skipped; a fill loses its last outline only by being deleted with it (`withOrphanedFills`). A hidden
  boundary still shapes the fill. Open boundaries close with a straight segment.
- **Holes = even-odd** across all boundaries (default), so "add as hole" is just another boundary and islands inside
  holes come free; `rule: 'nonzero'` is offered for direction-based filling. No per-boundary hole flag: it would be
  redundant with the rule and wrong after a boundary is moved outside the outer one.
- **Triangulation**: own slab (trapezoid) decomposition in the fill's best-fit plane (`curves/fillTriangulate.ts`),
  not earcut: it is exact for even-odd / non-zero with any number of rings, handles self-intersections and touching
  rings without special cases (crossings split slabs), never fails, and is deterministic. Boundaries are flattened
  adaptively from the bake (Douglas-Peucker to 0.05 units) before triangulating. Non-planar boundaries are triangulated
  in the Newell plane and lifted back to 3D along their edges. A 1 px anti-aliasing fringe is drawn from the outline
  segments baked after the triangles.
- **Looks, not separate fill looks**: a fill's appearance is an ordinary Look with `fill` styles (solid / image texture /
  scattered particles; several stack). Lines skip fill styles and fills draw only fill styles (a Look without one draws a
  plain solid fill), so one Look can serve both and every Look tool (library, copy, keyed params) works. The Fill panel
  offers "Fill" Looks and creates one on demand.
- **Draw order**: fills are placed at evaluation (scene expander `engine/fill/order.ts`) directly below their first
  boundary (default) or above their last one, in the same layer; the stored drawing order is only a fallback.
- **Particles** are scattered on a hex lattice anchored to the plane coordinates with a per-cell hash (seeded), so
  editing an outline reveals / hides dots at the edge instead of reshuffling; a `maxDots` cap widens the spacing.
- Fill tool (G) containment is computed in screen space on the outlines' projected samples (innermost outline around
  the click; enclosed outlines become holes); clicking a fill selects it. "Fill new brush strokes" is a brush hook that
  adds the fill as its own undo step (the brush commit is not extended).

## Stroke sound (2026-12-08)
- **A Look style, not a stroke property**: sound is a `sound` entry in a Look's style stack, so strokes get it the way they
  get appearance (Look resolution, overrides, Look library, keyed style params `styles.<i>.level`) and one Look can both draw
  and sound. The renderer has no `sound` style and skips it silently; lines whose Look only sounds draw nothing.
- **Hidden and inert unless `settings.strokeSound`** (default off, like `simpleMode`): no generation, no mixing, export bytes
  unchanged. The master effects are registered under their own owner `soundFx` (paths relative to settings) so the Inspector's
  project settings do not list them while the feature is off.
- **Granular events, then one DSP engine**: a pure generator turns evaluated strokes into grain events (time, length, source,
  pitch, gain, pan, tone, sends, seed); a block-based `SoundEngine` renders them. The offline mixdown and the future
  AudioWorklet run the same engine on the same events, so export = playback. The DSP folder imports nothing outside itself
  (bundleable into a worklet); events are plain objects (postMessage-ready).
- **Generator in the engine, mixdown through a hook**: grains need evaluated strokes (tracks, shape keys, drivers, tweens), and
  `evaluateScene` lives in the engine; core's `renderAudioMix` cannot import the engine, so `engine/sound/mixdown.ts` registers
  itself with `core/sound/mixHook.ts` on import (engine index, `io/render/audio.ts`). Only full mixes include strokes; per-track
  analysis (`signals.ts`) never does, so a stroke driven by an audio signal cannot hear itself (no evaluation loop).
- **Strokes, not bakes**: 8..32 points per stroke from the evaluated curve and channels (plus the raw recording for pressure,
  tilt and speed by arc length), not the 1024-sample GPU bake; forces / mesh binding (bake-stage modifiers) do not move the
  sound. Echo copies (`~e<n>`) are silent (sound has its own echo); tween in-betweens sound.
- **Appear / release**: a stroke "appears" at the first frame of its current run of drawings on its layer; sustain counts from
  there (`seconds`, or `infinite` = while on screen). Releases of strokes that left are found where layer drawings change, so a
  stroke hidden by keyed visibility stops without a release. Deterministic: seeds hash stroke seed, id, frame and style index;
  sine / saw phase follows the absolute sample clock, so overlapping grains of one pitch add up to a steady tone.
- **Budget**: grains per frame capped by `soundFx.maxGrains` (2000), quietest dropped first; voices capped in the engine
  (1024, quietest replaced). Effects: ping-pong echo with a darkening feedback filter and Freeverb, master soft clip (never
  above 1) on the stroke bus only (clips are mixed unchanged).

## Vector fields move dots (2026-12-10)

- **Field grids go to the dot shader through the parameter buffer** (`forces/fieldGpu.ts`), the way fluid maps do: no new
  bindings, and the image cache already hashes shared parameter slots, so painting a field invalidates cached images
  with no extra key. Before this a Vector field with Target "Particles (move dots)" did nothing (owner hit this).
- **At most 128 cells a side for the dots** (area-averaged from the stored grid; the strokes stage keeps the full
  grid). A 256 x 256 field would be about 790 kB uploaded and hashed per frame per field; 128 is about 200 kB. So with
  Target "Both" the dots read a slightly smoother field than the line.
- **Behaviour change**: a Vector field with Target "Both" (the default) now also displaces the dots on top of the bent
  line, like every other force type. Earlier files with such a force look different; set Target to "Strokes" or
  Particle amount to 0 for the old picture.
- Follow path and Attract to shape stay line-only (they need another stroke's polyline per dot).

## Forces shader compile time (2026-12-10)

- **Measured** (Intel gen-12 integrated, `createComputePipelineAsync` on the dot pre-pass): no modifiers 0.6 s, smear 1.0 s,
  fluid 0.8 s, depth of field 1.3 s, forces 19-24 s. Inside forces: curl noise was 12 separate `pdFbm` calls plus 3 for
  simplex, the noise branch held two copies (plain and age-as-travel), and `pdForces` called the whole force sum twice
  (frame time and Freeze). The compiler inlines every call, so these multiplied.
- **Restructured to one call site each** (`pdNoiseVec` loop, one noise read per step, `pdForces` pass loop). Same
  arithmetic in the same order: renders of curl, simplex, travel, drift, noise + Freeze, field and field + Freeze were
  pixel-identical before and after (320 x 180 `renderToPixels`). The dot shader is ready about 5.5 s after page load
  instead of about 33 s on that GPU.
- Not done: the vector field branch still has two `pdFieldGrid` call sites (field A and B), about 1 s.

## Comps (precomps), stage 1 (2026-12-11)

- **The open comp is the document's top level; the other comps are stored in `doc.comps`.** 57 non-test files
  read `doc.layers` / `settings.frames` directly. Keeping them meaning "the comp being edited" leaves all of that
  code, the engine, autosave and old files untouched. Alternatives were all comps in `doc.comps` with an
  accessor (139 call sites to change) or a document per comp (shared Looks / curves / assets would need syncing).
  Cost: switching comps is a swap of references (`openCompIn`), and any code that wants another comp must go
  through `compView`, a read-only document-shaped object.
- **Switching comps is an undo step that reports `reset`.** Clearing history on a switch would lose undo;
  keeping per-comp histories needs commands that know their comp. A linear history with the switch in it
  guarantees every command is undone in the comp it was made in. Undo can therefore switch comps for you.
- **What a comp owns**: nodes (its camera, Home Plane, forces), layers, strokes, tracks, drivers, fields, bake
  records, Animate On records, selection sets, isolation / solo, and the timeline settings frames, size,
  background, start number, in / out marks, markers, audio, camera cuts, reference image. Shared: Looks, curves,
  assets, exposed pins and all other settings, **fps included** (clip time maps frames to frames; a per-comp
  fps can be added later by adding `fps` to `COMP_SETTINGS_KEYS` and a rate factor in `clipInnerTime`). Tracks
  stay with the comp they were keyed in, also tracks on a shared Look: a Look animated in one comp is not
  animated in another.
- **Clips on a comp layer never overlap**, like drawings. So a comp layer shows one clip per frame, a clip's
  opacity is exactly the layer's opacity at that frame, and the timeline row stays readable. Two copies at the
  same time = two comp layers (adding a clip where the range is taken makes the new layer automatically).
- **Reverse is mirror-on-whole-frames**: a reversed clip of length L shows srcIn + (L-1) ... srcIn. `speed < 0`
  and `reverse: true` both mean reversed and cancel each other, so a negative speed typed in a field works.
  Changing speed keeps the source span (the clip gets longer or shorter), like After Effects time stretch.
- **Loop modes wrap over the inner comp's frames** [0, frames), not over the clip's source window: looping a
  10-frame comp in a 100-frame clip repeats the whole comp. Ping-pong is a triangle wave over 0 .. frames-1.
- **Clip keys are in parent frames** (tracks evaluate in the comp that holds them); moving a clip moves its
  keys, trimming does not (the content stays where it is).
- **Comp commands snapshot array membership, not objects** (`compEdit`), so ops are copy-on-write for
  objects. A precompose touches hundreds of objects; deep snapshots (as `TimelineCommand` does for layers) would
  cost more and replace objects other commands hold.
- **Main comp** (`doc.mainComp`): what a "render main comp" or Forge should use. File renders still render the
  open comp in stage 1 (no behaviour change); the editor stage decides the Render panel default.
- **Precompose copies render cameras and shared nodes** (with new ids) and moves only what nothing staying
  refers to, so neither comp loses a node it needs and the inner comp shoots the same shot. Forces stay in the
  parent: in 'scene' mode they are meant to keep acting on the clip's strokes (engine stage).

## Comps (precomps), stage 2: drawing clips (2026-12-11)

- **Clips expand after evaluation, in the engine** (`evalScene` -> `comps/expand.ts expandClips`), not as a
  scene expander inside `evaluateScene`. Echo's `sceneAt` re-evaluates the parent and guards re-entry with a
  module flag; expanding clips in there would evaluate inner comps for every echo time and skip their echoes.
  Cost: code calling `evaluateScene` directly (editor, sound, exporters) does not see clip strokes; the engine's
  `lastFrame.scene` does.
- **Instance strokes, not a second renderer.** A 'scene' clip's strokes are shallow copies with a derived id
  (`<id>~c<clip>`, nested in-to-out) carrying the inner stroke and its comp context. Every stroke cache keyed
  by id then just works, and everything else (depth sort, image cache, accumulation, layer compositing, aux
  passes) sees ordinary strokes. The bake, Look, keyed fingerprint and parameter block always read the
  **source** in its own comp, so lookups by stroke id in `ctx.doc` keep finding the stroke.
- **Modifier scopes** (`instanceScope`): depth effects run only in the drawing context (the parent's camera;
  inner cameras are ignored in 'scene' mode); forces run in the inner comp and again in every comp around it
  (parent forces reach clip strokes: the user asked for live strokes in the scene); every other modifier runs
  in the inner comp only. Particle-stage forces have one block per stroke: when both reach, the inner comp's
  are used.
- **Inner layers flatten into the comp layer.** The comp layer composites exactly with clip x layer opacity
  (one clip per comp layer per frame); inner layer opacity and a nested clip's opacity multiply the samples
  (overlaps within a layer show through); inner blend modes, isolation and feedback are lost in 'scene' mode.
  'render' mode keeps them.
- **One frame time in shaders.** Grain boil / flow, flipbooks, texture scroll and particle-stage force ramps of
  'scene' clip strokes follow the parent's time (frozen clips still boil). Passing a time per record would touch
  every style shader; not worth it for v1. 'render' clips write the inner time into the frame uniform.
- **Render clip images are content-keyed**, by the same inputs the image cache hashes (sample content hashes,
  not bake versions), so a static comp renders once and scrubbing a retimed one back finds earlier images in
  the LRU. Resolution follows the card's projected size in power-of-two steps (zooming re-renders at steps),
  transparent background (the inner comp's background colour is not drawn), the project's accumulation for final
  renders but one pass inside motion-blur sub-frames (the parent's passes average those).
- **Picking answers with the clip id** (`pickStroke`), never an inner stroke id; `pickAt` tells clips from
  strokes. A render clip's card picks by area (also where the image is transparent).
- **Rendering another comp** is `RenderOptions.document` (a comp view) rather than switching the open comp, so a
  render job never touches the editor state; `RenderSettings.comp` passes it through the runner.

## Comps editor (stage 2, editor UI) (2026-12-11)

- **Clip selection is the normal selection** (`useEditor.selection` holds clip ids), not a timeline-only
  selection: Inspector, dope sheet / Curves keys, the gizmo and Delete work on clips with no second model.
  Timeline cell selection and clip selection are exclusive (a click on a comp row clears the cell selection).
- **Comps stay visible in Simple mode.** Simple mode hides dynamic features (core/simpleMode.ts); comps are
  structure, not dynamics, and hiding them would leave existing clips uneditable.
- **New "Comp" menu** (between Animate and Render); Precompose is **Ctrl+Shift+C** (was free in both keymaps).
  Ctrl+D / S on clips are handled only by the Frames tab after a click on a comp row (a global Ctrl+D would
  collide with Duplicate strokes); Ctrl+C/X/V are shared with strokes and cells through clipContext.
- **Paste where there is no room goes to a new comp layer** (core `addClipOp`), it does not slide the clip to the
  next free frame: paste means "at the playhead". Drops from the Comps panel do slide (`nearestFreeStart`),
  because the pointer position is approximate.
- **A group move of clips is all-or-nothing**: one offset for all, refused (the clips stay) when any would land
  on a clip that does not move. Single-clip moves can change comp layer by dragging vertically.
- **Back returns to where the clip shows the frame you are on** (`parentFrameFor`), falling back to the frame
  you left when that inner frame is outside the clip (or the clip is frozen / remapped). A comp opened from a
  tab starts a fresh trail.
- **Timing fields of a clip are not PropertyList rows**: start / length / source in / speed go through the
  clip commands (neighbours, keys shift, the sign of speed keeps direction); the rest of the Time group
  (reverse, loop, freeze, remap time) are standard keyable rows.
- **Render comp choice is per session** (not in the saved render settings: comp ids belong to one project).
  A re-render of failed frames keeps its job's comp.
- **(Menus, 2026-12-31) A menu group is one block; the bar ends with Help.** Menus were sorted by `order`
  alone, and each actions file numbers from 1, so Animate, View, Stroke and Forces showed the items of
  different features shuffled into each other. `menuOrder` keeps groups together; `MENU_GROUPS` places the
  groups of Animate (frames groups, then tween, keys, draw-on, audio) and Forces (add, more, tools, fields,
  echo, fluid). Menu bar: File, Edit, Select, View, Stroke, Animate, Forces, Scene, Comp, Render, Help
  (supersedes "Comp between Animate and Render": Forces and Scene now sit before it). No `order` number
  in any actions file was changed.
