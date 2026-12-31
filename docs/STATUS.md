# Build status (paused 2026-12-01)

Spec: `plan/index.html`. Rules for agents: `docs/BUILD_BRIEF.md`. Code map: `docs/ARCHITECTURE.md`. Decisions: `docs/DECISIONS.md`.
Run: `npm install`, `npm run dev` (port 5179). Checks: `npm run typecheck`, `npm test`, `npm run build`. Helper for file output and ffmpeg: `npm run helper`.

## Built and committed
- Foundation: document model with undo, curves maths, WebGPU particle renderer, brush, save/load, registries.
- Frames, holds, playback, onion skin (10 each way), audio layers (import, waveform, sync).
- Curve editing: NURBS, resample/reduce, point editing, per-line channel curves, outliner, symmetry.
- Keys: dope sheet, curve view, draw-on (whole/segment), dashes, Animate On with replace-on-redo, one Timeline panel.
- 3D: gizmo, nested groups, constraints and camera rigs, locked render camera, work camera, split view, plane/sphere/cylinder surfaces, follow-view pages, depth move with compensation.
- Rendering: ribbons, particle sprites/rotation/stretch, Look stacks, layer blend, accumulation passes, baking, level of detail.
- Forces: full catalogue, strokes/particles/both, timings, global-or-local reach, bind to brush / line, vector field paint and import, echo.
- Output: PNG/JPG sequences with alpha, WebCodecs MP4, helper + ffmpeg (H.264, H.265, ProRes 422/4444), `.pdraw` package, SVG, USD, polylines, Blender import script.
- Keymaps per workspace with editor.

Bookmark: git tag `pause-2026-12-01`. At that tag typecheck, 370 tests and the build pass, and the app loads and renders demo strokes (Help > Add demo strokes) as particles.

## Owner bug round (selection, frames, layout) - resolved
- Manipulator now sits on the selection (bounding-box centre or pivot; was the surface origin). Rigid drags
  hold bakes: moving 123 strokes went from 47 ms CPU / 123 re-bakes per frame to 0.8 ms / 0. Drag a selected
  stroke directly (V, Q/W/E/R/Y). One transform command per update, at most one update per animation frame.
- TVPaint empty frames: 1-frame first drawing in new projects, drawing on an empty frame makes a 1-frame
  drawing, auto-hold preference (off), layer pre/post behaviour, Frames panel marks empty/held/start cells.
- Copy / cut / paste / duplicate strokes (Ctrl+C/X/V/D); 10 px pick tolerance; outliner follows selection.
- Render sequence asks for a folder or falls back to a ZIP. Frames toolbar no longer clipped; Draw strip 200 px.
- Not verified by eye: the pane available to agents was tiny, so layout was audited with DOM measurements
  (clipping, overflow, font sizes) at 1600x900, not screenshots. Work-pane gizmo placement checked by code
  path only. Old saved layouts (localStorage `pd.layout.v1`) keep their 130 px Draw strip.

## Owner bug round (drawing feel, ribbons, smear, depth) - resolved 2026-12-02
Checked in the app with synthetic pen events and pixel/sample readbacks (the agent pane was tiny or hidden, so no screenshots).
- Previous lines vanishing: a new pen-down dropped the previous live stroke while its pen-up fit was still in the
  worker; it reappeared when the fit committed. Pen-up now holds the live stroke (`engine.live.hold/release`) until the
  real stroke commits. Reproduced (ink of the previous line 2112 -> 1528 at the next pen-down) and fixed (stays 2061).
- Jiggle / straight line from the tip: the live stroke had a provisional tip sample at the raw pen position. Its
  variable gap broke the even sample spacing the shaders assume (s -> sample index), so every dot of the line shifted as
  the pen moved, and its tangent over a tiny gap pointed anywhere (a short straight line out of the tip). The live stroke
  is now append-only (bake/live.ts): exact spacing of about one canvas pixel, no tip, central-difference frames that only
  refine in the last few samples. Pixel test: the drawn part of a particle or textured ribbon stroke is byte-identical
  frame to frame while the pen moves on. The predicted tip is an overlay segment anchored at the stroke end, clamped
  (<= 48 px, <= 60 degrees off the travel direction, off with a stabiliser). Progressive viewport passes pause while drawing.
- Still visible at pen-up: particles are re-laid out (the committed stroke counts dots by its mean width, the live one by
  the brush width), about 5% ink difference on a pressure stroke; shape and colour match.
- getCurrentTexture guard: canvas frames skip (and reconfigure once) when the context has no texture; only the engine
  that owns a canvas unconfigures it on destroy (React Strict Mode creates two engines on one canvas).
- Ribbons: width from pressure, hue/saturation/brightness/opacity channels and per-line channel curve edits vary along the
  strip; image texture with alpha tiles in Even, Even width-relative, By points, Stretch and Head-locked, with offset and
  scroll; tessellation (6 pieces per span 0 .. 54 per span 8); face camera, flipbook and nearest filtering render. New:
  particle-target forces, smear and fluid displace ribbon stations (per station along the strip, both edges share the
  centre's displacement; depth of field is excluded); `wobble` (default 0) turns the scatter x jitter channels into a
  sideways wobble; live ribbons use a fixed station grid.
- Smear works end to end (J, drag across strokes: targets recorded, pixels move); keying the smear's reveal.head
  replays it (0 / 0.3 / 0.6 / 1 -> 0 / 45 / 215 / 399 changed pixels). "Both" bends the line (bake stage) and feathers
  the dots (per-dot pass at half strength); differs from "stroke" now.
- Depth: fog and depth colour on strokes on planes at 1575 / 3075 / 5075 units shade near / middle / far as expected;
  particle depth of field spreads out-of-focus strokes; the live stroke now gets depth shading and depth of field;
  symmetry copies with their own draw-on/fade keep the source's forces and depth of field.
- Eraser whole / cut / soft, eyedropper (view and stroke), shapes (line / arc / ellipse / rectangle) and the four
  stabiliser modes each worked once. Not checked: colour panel, reference layer, guides.

## Seen at pause
- Agents' test data had piled up in the browser autosave (560 strokes, over 32 forces). It was cleared at pause; the app now starts with an empty document.

## Audio editing, audio signals, drivers, expressions (built 2026-12-02)
- Verified in the app (dev server, synthetic pointer/drag events, pane hidden so no screenshots): a generated 120 BPM WAV dropped on the
  Timeline's Audio tab becomes a track + clip; a stroke's `Width x` driven by the track level (key button menu > Audio) doubles at
  beats and repeats exactly when scrubbing back and forth; a Swirl force's Strength typed as `= value * audio("beats", "level")`
  (stored as `@id`) follows the level per frame in the engine scene; dragging Strength's label onto Radius made a Link; the reverse
  drag made a loop shown under both fields ("Loop: Swirl strength -> Swirl radius -> Swirl strength", base values used); split at
  playhead, tap marker, bake to keys (240 keys, drivers removed) and their undo work. Autosave left as an empty document.
- Not verified visually: the Audio tab canvas (waveforms, fade handles, signal lanes), the Drivers panel layout, the driven curve
  in the Curves tab, sound output while scrubbing, Mix audio to WAV download, audio in an exported MP4 (now uses the core mixdown).
- Stubbed / limits: no spectrogram view; driven properties appear in the Curves tab only when they also have keys; Index on a single
  (non-members) target counts its group / drawing siblings; the brush Audio input during live drawing shows the value at the pen
  (fraction = 1) and is exact at pen-up (`buildChannelCurves` has totals); a Link with a delay inside a loop is still reported as a loop.

## Fluid (built 2026-12-02)
- Fluid effect on a plane or around selected strokes; emitters / walls marked from the Fluid panel or Forces menu;
  GPU compute solver (CPU reference / fallback), Run sim with size estimate, progress, cancel; forward / backward maps at
  half precision; strokes, particles and both targets; stale-from-frame indicator and Re-run; arrows / streamlines preview;
  export a frame or the sequence as a vector field; caches in `.pdraw` `sims/` and in OPFS for the autosave.
- Checked in the app (Intel Xe, GPU path): emitter + wall + carried stroke, 61 frames at 256 x 144 in 1.7-6.9 s
  (first run per browser session can take minutes while the 17 compute pipelines compile when other tabs keep the GPU
  process busy). The carried line moves up to ~170 units; of 4488 sampled points none crossed the wall (two went around
  its end). Frame 40 renders the same pixel hash directly and after scrubbing forward and backward, for strokes,
  particles and both, and with echoes; frame 0 matches the undisturbed render; the cache reloads from OPFS after a reload.
- Cache sizes: 61 frames at 256 x 144 = 27.0 MB raw, 22.1 MB deflated (halfs compress poorly); estimate for 240 frames
  at 256 x 256 = 189 MB, as in the spec.
- Not done / limits: one fluid per stroke at the particle stage (strokes stage applies all); particle stage uses at most
  16 backward maps per frame (thinned beyond); echo copies' particle stage uses the frame time; collocated cache
  interpolation between stored frames when frame step > 1; walls are not pushed by the flow; 3D solver not started.
  Not verified: open / wrap boundaries and MacCormack in the app (unit-tested on CPU only), keyed settings during a run
  in the app (path shared with evaluateScene), large (1024) grids.

## Performance (2026-12-02)
**This machine has an NVIDIA RTX 40-series (Lovelace) GPU, but the Claude browser pane runs WebGPU on the Intel
Xe (gen-12lp).** Chrome logs: "The powerPreference option is currently ignored when calling requestAdapter() on
Windows" (crbug.com/369219127), so the engine's `powerPreference: 'high-performance'` request does not help there.
**Force the discrete GPU:** Windows Settings > System > Display > Graphics > find (or Browse to) chrome.exe / msedge.exe
> Options > High performance > Save, then quit the browser completely and reopen it. Check the status strip (`GPU ...`)
or Help > About Particle Drawing for the adapter in use (also logged as `[engine] WebGPU adapter: ...`). Headless
Chrome on this machine picks the NVIDIA GPU by itself.

What changed (details in ARCHITECTURE.md "Dot pre-pass", "Automatic image cache"):
- **Automatic image cache** (`engine/tilecache/`): unchanged strokes draw from cached per-layer run images, only
  changing strokes live; a new stroke is folded into the image under it incrementally after 400 ms; Look edits
  un-bake only that Look's strokes; pan/zoom/rotate re-use images and refine when idle; playback caches each frame
  (512 MB LRU). Status strip: `Cache cached/total`, hover for hits/renders/memory, click to tint cached (green) vs
  live (red) strokes. Replaces layer Auto bake on the canvas; manual bakes unchanged; file renders never use it.
- **Dot pre-pass** (`engine/dotpass/`): a compute shader evaluates each dot once; pixel hashes unchanged.
- **Onion ghosts** re-use their images while the view moves.
- Adapter request, adapter name in the status strip and Help > About, GPU timestamp frame timer (`GPU x ms`).

Measured with `src/engine/dotpass/bench.ts` (1920x1080, synthetic wave strokes, separate engine; ms per frame =
render + wait for the GPU, frames one at a time; "live" = every dot every frame, no caches; "before" = layer Auto
bake off, its default). Intel numbers vary ~15% between runs (other processes share the GPU):

| Scene (1920x1080) | Intel Xe before | Intel Xe after | RTX 40 before | RTX 40 after |
|---|---|---|---|---|
| 1M dots, all live | 54-70 ms | 33 ms | 6.7 ms | 4.7 ms |
| 2M dots, all live | 104-122 ms | 57-70 ms | 8.7 ms (2.2 queued) | 4.8 ms (1.9 queued) |
| 2M dots, still frame | 104 ms | 4.2 ms | 8.7 ms | 2.0 ms |
| 2M dots, pan or zoom every frame | 33 ms (30% LOD) | 3.9 ms | - | 2.4-3.6 ms |
| 2M dots + pen stroke being drawn | ~104 ms | 4.1 ms | - | 4.7 ms |
| 2M dots, one stroke edited every frame | ~35 ms (every dot at 30% LOD) | 4.3 ms | - | 6.0 ms |
| 2M dots, playback (held drawing) | 104 ms | 3.8-4.0 ms | - | 3.5 ms |
| 2M dots, playback, boil grain: loop 1 / loop 2 | 104 ms | 72 / 3.9 ms | - | 5.7 / 3.7 ms |
| First frame (CPU curve bake of 100 strokes + one image) | - | 57 ms | - | 98 ms |

Remaining bottleneck, Intel Xe, everything live (2M dots): the per-dot pre-pass (~40 ms, ALU/latency in the dot
evaluation: noise, sample interpolation, profile tables) then ~12 ms of quad drawing; not fill (the same scene at
320x180 costs the same). CPU per frame is ~0.7 ms (1-2 ms while a stroke is edited). Cached frames are a few
full-canvas composites (~1-3 ms GPU). Not done: half-resolution / point paths for sub-1.5 px dots and overdraw caps
(measured not fill-bound, so no gain expected here), f16 dot storage, overlap-aware run splitting (a Look used by
every other stroke leaves most strokes live while it is edited, at 30% level of detail).

Bench from the dev server console: `const b = await import('/src/engine/dotpass/bench.ts'); b.formatBench(await
b.benchInPage(b.createDocument(), { strokes: 100 }))` (100 strokes = 2M dots; `b.particlePath.mode = 'vertex'` for
the old path; `scenarios: ['live','still','pan','zoom','drawing','edit','play','cold']`, `boil: true`).

## Not started (next wave)
1. Performance: done 2026-12-02, see "Performance" above. Left: live drawing of millions of changing dots on an integrated GPU (orbiting, a Look used by everything being edited).
2. (Fluid: built 2026-12-02, see below.)
3. ~~Audio editing, audio signals, drivers and expressions~~: built (see below).
4. Forge node (`src/forge-node`): spec `forge`. Engine depth and stroke-id passes are needed first.
5. Imported 3D meshes as surfaces: built 2026-12-02 (paused, low priority), see "Imported meshes" below.
6. Simulated mode, lattice, collide (forces).

## Gap-closing round (2026-12-02)
Checked in a built copy of the app (synthetic pen events, pixel readbacks; the agent pane could not take screenshots).
- Done: pen-up pop. Brush strokes store `dotWidth`; live and committed strokes use the same dot spacing rule
  (1 / (density x brush width)) and placement. Mean pixel difference live vs committed over the stroke bounds:
  particles 0.5-0.98/255 on waves and arcs up to ~2800 units, ribbons 0.22-0.40/255 (was 3.4/255 for particles);
  very long spirals (~6000 units) still reach ~2/255 (the fit's arc-length distribution drifts a little).
- Done: Animate On offers to extend the drawing's exposure (default, remembered) or move the strokes to a
  persistent layer when the drawing is shorter than the animation; one undo step; the frames render the draw-on.
- Done: exports use the engine's native accumulation (sub-frames x passes), density and ribbon tessellation
  multipliers are honoured, depth and stroke-id passes are written (packed PNG, see engine/passes/depthPack.ts).
  MP4 export carried an AAC audio track; Mix audio to WAV produced a 48 kHz stereo file. 16-bit PNG output now
  carries 8-bit engine precision (plus supersampling). Motion blur with an explicit (non-active) camera does not
  blur camera motion. glTF ribbon export still a stub.
- Done: feedback trails wired (per-layer Feedback trail panel; deterministic for file renders). Not verified by eye.
- Not done: symmetry per-copy hue/brightness, per-target reveal shape curves, forces honouring the symmetry
  "forces before/after" switch (requirements in DECISIONS.md), Inspector UI for per-stroke Look overrides,
  first-run experience / Help > Quick start, console-error sweep, plan/index.html frames wording.

## Known gaps in built areas
- Symmetry per-copy hue shift and per-target reveal shape curves need shader changes (requirements in DECISIONS.md;
  free slot: stroke param block vec4 23).
- Forces do not yet honour the symmetry "forces before/after" switch.
- No inspector UI for per-stroke Look overrides; driven-but-not-keyed properties are not in the Curves tab.
- Bake images are not saved in the file. Onion ghosts use their own cache.
- Layer folders, cell thumbnails, inbetween helper, retime warp markers, glTF export, Display P3: not done.
- The right dock in Draw shows ~24 panel tabs; a first-run layout pass is still owed.

## Never verified
- A real pen tablet: pressure, tilt, latency, palm rejection. All pen tests used synthetic pointer events.
- Visual look of most panels at full size (agent screenshots were small).
- Tiled renders, Save/Open through file pickers, sound output, feedback trails and depth/id passes by eye.

## Imported meshes as drawing surfaces (built 2026-12-02, paused)
- Works (unit-tested + checked in the app with synthetic pen events): File > Import model / drop on the viewport
  (glTF, GLB, OBJ; FBX refused with a convert-to-glTF notice; Draco/meshopt refused clearly); original file stored as an
  asset (package `assets/*.glb`), reloads from autosave; mesh surface = `surface` node with `shape: 'mesh'` (outliner,
  gizmo, keys, parenting, active surface, Move To / Project Onto Surface unchanged); BVH built in a worker; pen hits with
  offset and interpolated normals, drawn from two camera angles; keyed mesh rotation carries strokes; skinned strip:
  a stroke bends with the bone and returns exactly at frame 0; display flat / wire / hidden; invisible blocker hides
  strokes behind (depth buffer opt-in per scene); Mesh panel (display, offset, silhouette, clip/offset/speed/loop, rebind,
  stats). Silhouette modes stop / continue / behind (behind: code path only, check was cut short).
- Measured: 1M-triangle bumpy sphere, BVH build 1.26 s (Node, single thread), ray 1.2 us, closest point 39 us
  (`MESH_BENCH=1 npx vitest run src/engine/scene/mesh/bvh.bench.test.ts`). Blocker on a 12k-triangle model: 1080p file
  render 12.3 vs 12.4 ms (no measurable cost); its real cost is that the canvas image cache and bakes are off while a
  blocker exists.
- Half-done / not verified: texture display mode (code path, never seen), morph targets (parser + CPU blend, no asset
  tested), "Show in file renders" not checked in a file render, rebind after Move To Surface on a posed mesh not
  exercised in the app, glTF node hierarchy is flattened into one mesh-local space (no outliner nodes per file node),
  deformation is CPU per frame (fine for small rigs, slow for big skinned meshes), GPU meshes are not freed when a model
  is deleted until the engine is destroyed, one texture per model. Not verified on a real 1M-triangle file in the browser.

## Tweening (line interpolation) - built 2026-12-02 (was the owner's bookmark)
All three options, sharing one blend / timing core (`core/tween`, `curves/tweenTiming.ts`, `curves/tweenMatch.ts`):
- Inbetween drawings: Animate > Tween between drawings (Alt+T, or the ⋯ button on the layer row). Strokes pair by
  drawing order, stored by id once established; Pairs view tool (Alt+Y) to re-pair by clicking, re-pair by order /
  nearest / shape, per-pair direction and unpair. Per-key types smooth / linear / flat / hold / custom (in and out
  sides separately; Alt+K cycles; popover on key cells; Tween panel), per-segment timing curve, on 2s/3s/4s, arc
  about a pivot, missing partners fade / grow / draw-on, Looks switch or blend. Drawing on an in-between makes a key
  from it first (preference). Make key here, Bake (ones / twos), Remove. Help > Bouncing ball tween.
- Morph: Stroke > Morph to… (Ctrl+Alt+M), Add morph target, Clear morph; keyable `morph.value` (Dope sheet, Curves,
  drivers work); smooth through middle targets.
- Generate: Stroke > Blend strokes… (Ctrl+Alt+B): count, spacing even / ease / curve, channels, same drawing or one
  per following frame, group.
- Verified in the app ([::1]:5179): the owner's 3+3 stroke workflow (monotonic in-betweens), bouncing ball height
  table (exact parabola with a smooth top, constant 40 units/frame with a linear top), make-key-on-draw (one undo
  step with the stroke), pairs view click pairing, morph and blend with one-step undo, final render pixels identical
  on repeat. Unit tests: timing (ball, C1, no overshoot), correspondence, blending, pairing, bake == live, determinism.
- Not done / limits: in-betweens pick as `<id>~tw` (not editable; make a key first); "custom" keys are speed
  multipliers, not free 2D handles; the Inspector does not show key types (Tween panel + popover do); persistent
  ("Keyed") layers are not tweened; bake works on whole segments; no synthesised raw recording (Restore raw is
  unavailable on generated strokes). Not verified: image-cache reuse of in-between images (test scenes stayed under
  the 12k-dot run threshold, so everything drew live anyway), forces / smear / echo / symmetry on in-betweens by eye,
  a real tablet.

## Shape keys (keyframe the points of a line) - built 2026-12-03
- Animate / Stroke > Key shape (Alt+S in Edit and Animate), Edit panel "Shape keys" section (Key shape, options, key
  list with frame / type / jump / update from current / delete, segment timing curve, Remove all), Key shape in the
  Tween panel. Stored as a `shape` track per stroke (Dope sheet row "Shape": select, move, scale, copy/paste, delete,
  summary). Edit tool edits at the current frame: on a key = that key, auto key = new key, else pending (shown, discarded
  on frame change, keyed by Key shape). Point counts may differ between keys (arc-length alignment + exact splits).
  Types smooth / linear / flat / hold / custom (Alt+K cycles), per-segment timing curve. Partial keys ("Key selected
  points only"). Options: include width/colour curves (default on).
- Verified in the app ([::1]:5176): Key shape at 0, two points dragged at 12 (pending), Key shape, frame 6 renders and
  shows handles halfway (numeric), pending at 6 discarded on frame change, auto key added a key at 6, moving the frame-12
  key to 20 retimed the render, every step undone. Unit tests: evaluation, key types, timing, retiming, different counts,
  closed curves, partial keys, time dependence, scene evaluation + pending override + mute + morph, editor pending /
  auto key / Escape / retime / remove all, package round trip + schema.
- Not done / limits: track pre/post (loop, ping-pong) is ignored for shape tracks (they hold); Cut / Join refuse
  shape-keyed strokes; copying a stroke does not copy its shape keys (as with other keys). Not verified: tweened layers containing shape-keyed strokes by eye, NURBS shape keys in the app, motion blur
  and onion ghosts by eye (they follow from evaluation; covered only by sub-frame unit tests).

## Simple mode (animation only) - built 2026-12-06
- View > Simple mode (animation only), Alt+M, check mark; green "Simple mode" badge in the status strip (click = off);
  `settings.simpleMode` (also in the Inspector's Project settings). Help: tutorials/simple-mode.md. What it turns off /
  keeps: DECISIONS 2026-12-06; how: ARCHITECTURE "Simple mode".
- Verified in the app ([::1]:5179): stroke + Noise force + echo: final renders differ per frame and from the plain stroke
  with it off, equal the plain stroke (frames 0 / 5 / 10, pixel hash) with it on, equal the dynamic renders again after
  undo; a keyed stroke transform animates with it on; Forces menu, nine panels, four tools, the Animate On / tween items
  and the Echo / Draw-on / Smear / Fluid / Forces Inspector groups disappear with it on and come back; Alt+M toggles;
  Alt+T (tween) does not fire with it on; the setting survives a reload (autosave). Unit tests: engine evaluation
  (force, echo, driver, tween, draw-on, keyed transform, settings, grain, modifier flags, file render options),
  editor registries, the switch (undo, hidden tool -> brush), file round trip.
- Limits: a Look override on a single stroke (`lookOverrides` grain mode) is not held; viewport gizmos of force nodes (not checked) may still
  draw, and force nodes stay in the Outliner; fluid sims can still be run from the Fluid UI only when
  simple mode is off (the panel is hidden); not verified by eye: depth effects, trails, grain hold, motion blur in a
  real file render (covered by evaluation / options tests).

## Keyed stroke transforms and shape keys in the Curves tab - fixed 2026-12-06
- Owner report: stroke transform keys in the dope sheet but not editable in Curves; in-between key "not interpolating";
  shape keys not graphed. Causes: the Curves value axis never framed the shown curves (stroke positions are hundreds of
  units, the default view shows about -0.6..1.2, so keys were off screen); stroke transform properties were ad hoc defs
  in the Transform panel (not registered); a partly keyed transform (Key position on a stroke without a transform, or a
  single component track) evaluated with missing rotation / scale (NaN / crash); an edit on a key frame (auto key off)
  only went pending, so a manipulator drag on a key frame was lost on frame change; shape tracks were listed, not graphed.
- Fixed: `strokeTransform.props.ts` (stroke transform.t/r/s registered, Transform panel and manipulator use them);
  `completeTransform` in evaluation and `strokeModel`; `editKeyable` changes the key on a key frame (all keyables, like
  shape keys) and writes a whole transform when a stroke has none; manipulator reads the evaluated stroke (`strokeById`);
  Transform panel Reset keyed-aware, Freeze disabled while keyed. Curves tab (`keys/curveData.ts`): value axis frames the
  shown curves when the set changes; Shape row graphed as timing (key index over time, tween timing maths + segment
  timing curve), keys move in time only, delete, type colours + "Shape key: ..." type list, inner-key handles set a
  custom speed.
- Verified in the app ([::1]:5179): X/Y/Z curves and keys on screen, dragging the frame-12 key changed the value
  (50 -> 65) and undo restored it; key button at frame 12 between keys 0 and 24 kept the render at 12 identical and moved
  frames 6 / 18 by under 2 px (the new smooth tangent); Shape row: three keys drawn, frame-24 key dragged to 20 (vertical
  part ignored), type set to Hold, inner-key handle made it Custom (speed 2.66), Delete removed a key, each undone.
  Manipulator on a keyed stroke: unit tests only (synthetic pointer drags in the hidden pane do not reach it).
- Limits: shape-key handles only on inner keys (end keys' speed comes from their type); a segment timing curve is
  shown in the graph but edited only in the Edit panel's Shape keys section; with partial shape keys the graph shows the
  whole-key timing.

## Fills - built 2026-12-06
- Fill closed (or auto-closed) strokes with a solid colour, an image texture or scattered particles (fill styles in
  Looks); holes and islands by even-odd; fills follow edits, transforms, shape keys, tweens and forces live.
- Stroke menu: Fill selection (Ctrl+Shift+F), Add selection to fill as hole (Alt+H), Remove from fill, Remove fill.
  Fill tool (G), Fill panel, brush option "Fill new brush strokes as I draw". Tutorial `docs/help/tutorials/fills.md`.
- Verified in the app: create / hole / undo / redo / delete, fill tool with automatic hole, follows a point edit and a
  Noise force, image cache invalidation, texture tiles, particles (none in the hole, boil), accumulation (8 passes),
  AA fringe. Unit tests: triangulation, containment, order, schema and file round trip, commands with undo.
- Known gaps: symmetry copies of an outline are not filled; fill textures use the 1024 x 256 ribbon texture layers;
  fill particles ignore the Quality density scale; the fill's own transform is ignored; "fill new strokes" is a second
  undo step; Fill tool containment is screen-space, one outline per click; the AA fringe can show a faint seam where
  two fills share an edge. Reference pages (menus / shortcuts / properties) need `npm run help:build`.

## Stroke sound (sound styles) - foundation built 2026-12-08
- Data model, property definitions, presets (Reed Pluck, Moth Flutter, Dust, Tape Scrub), event generator, live pen
  generator, worklet-ready DSP (synth sine / saw / noise / plucked string, granulated sound assets, echo, reverb) and the
  offline mixdown: WAV export and MP4 audio include stroke sound when `settings.strokeSound` is on, also with no audio clips.
  How: ARCHITECTURE "Stroke sound"; why: DECISIONS 2026-12-08.
- Unit tests: DSP (all sources finite and bounded, silence after tails, echo timing, block-size independence, late events,
  voice cap), generator (off, determinism, sustain seconds / infinite + release, budget, mapping, samples), presets, live
  input, file round trip + schema, mixdown (off = identical, on = sound without clips, signal analysis unchanged).
- Not built yet: editor UI (no way to add a sound style or switch the setting except the Inspector's "Stroke sound" checkbox),
  live playback (AudioWorklet), sound while drawing, decoding sound-style assets in the editor (file renders decode them).
  Not verified by ear in the app. Limits: forces / mesh-bound motion do not move the sound; keyed visibility cuts without a
  release; echo time changes are not smoothed; help pages and reference not written.

## Stroke sound playback (AudioWorklet), scrubbing, sound while drawing - built 2026-12-08
- Playback through an AudioWorklet running the same DSP engine as export, in sync with the clips (same start, loop /
  ping-pong / in-out range / once; heard when clips are: real time, forward), effect tails kept over loop wraps; master
  effects and document edits follow during playback; sound-style samples decoded in the editor. Scrubbing plays the
  frame's grains. Sound while drawing with the brush (preference "Sound while drawing" in the Brush panel's pen rows).
  Look hash for cached images ignores sound styles. How: ARCHITECTURE "Stroke sound playback".
- Verified in the app (dev server, instrumented, not by ear): worklet loads with no console errors; nothing is created
  while the setting is off or the drawing preference is off; events posted during playback and scrubbing; worklet peak
  meter non-zero during playback, scrubbing and drawing; loop wrap re-seeks the engine clock; stop silences. `npm run
  build` emits the worklet as one self-contained file. Unit tests: scheduler lookahead / range end / resend, clocks,
  canvas -> frame px, Look hash.
- Limits: background tabs throttle the animation frame that feeds the lookahead (gaps); the first play / stroke after
  load may miss its first ~0.1 s while the worklet module loads; drawing sound in a pane looking through another camera
  maps x / y by the 2D view only; a loop wrap cuts sounding grains (tails ring).

## Comps and clips: checked in the app - 2026-12-11
- How: dev server in the Browser pane (WebGPU, Intel Gen12) at 1440x900, real and synthetic pointer events on the
  timeline and viewport, `engine.renderToPixels` readbacks compared pixel by pixel, the pre-comps engine
  (`git archive HEAD src`) loaded beside the current one for byte comparisons.
- Pictures: a 'scene' clip draws byte-identical to the same strokes drawn directly; speed 0.5 / 2, reverse, loop,
  ping-pong, hold, freeze, keyed remap and fractional times equal the inner comp rendered at the mapped time;
  transform / anchor / opacity, layer order, two clips of one comp, nesting two deep, cycle refusal, inner
  draw-on / dashes / group keys / symmetry / echo / forces, parent wind and depth of field all as expected.
  Projects without clips render byte-identical to the pre-comps engine. 'render' clips: transparent, same
  placement as 'scene', sharp when zoomed, static comps rendered once, retimes follow; inner blend kept ('scene'
  clips drop it, as documented). File render of a closed comp and of the open comp with clips, `.pdraw` / JSON
  round trip and autosave restore give the same frames.
- UI: Comps panel (new, duplicate, rename, delete with used-by question, set main, open), tabs, Back, drag a comp
  onto a row / an edge, clip move / trim / Alt-stretch / snapping / box select / group move with one undo step,
  Escape, S / Delete / Ctrl+D / Ctrl+C / X / V, double-click into a comp at the matching frame, context menu,
  Inspector with key buttons, dope sheet keys, gizmo move / rotate, viewport click and marquee, brush / shape
  refused on comp layers, Precompose (scene: same picture), Render panel comp choice.
- Fixed: 'render' clip images were 8% small (they kept the editor's fit margin); a render clip's card hid the
  strokes under it from picking; the eyedropper threw on a clip (now samples the source stroke); clip ids reached
  force bind, tween pick and the edit tool; the Inspector showed no property rows for a clip (and, once it did, the "Time" heading twice); the clip menu ran off
  the bottom of the window; double-clicking the rename box opened the comp.
- Open: exporters (SVG, polylines, USD), Select all and framing read `evaluateScene`, which has no clips, so clip
  content is left out; a clip dropped on a busy row jumps to the nearest free start, which can be far away; undoing
  Back clears the breadcrumb; at 1440x900 the default timeline shows about two layer rows; precompose in 'render'
  mode changes the picture slightly (image composite, soft edges).
