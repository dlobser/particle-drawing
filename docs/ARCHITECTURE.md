# Architecture

The map for everyone building Particle Drawing. Read `docs/BUILD_BRIEF.md` first (rules), then this.
The spec is `plan/index.html` (grep `<section id="...">`).

## Checks

```
npm run typecheck   # tsc --noEmit, strict
npm test            # vitest run (src/**/*.test.ts, node environment, fast)
npm run build       # typecheck + vite build
npm run dev         # dev server (do not leave it running)
```

In a dev build the browser console has `window.__pd = { docStore, getEngine, useEditor, requestRender }`.
Help > Add demo strokes adds three programmatic strokes (handy for checking rendering).

## Folder layout

```
src/core/        document model (plain JSON), ids, hashing, commands + undo, property registry,
                 node type registry, brush/dynamics maths, serialisation          (no DOM, no GPU)
  types.ts         PDDocument and every object shape (matches spec "format")
  store.ts         DocStore: doc + History + change notifications
  commands/        Command interface, History (gestures), built-in commands, key commands
  properties/      registry.ts, resolve.ts, *.props.ts (auto-discovered)
  nodes/           registry.ts, *.node.ts (auto-discovered)
  brush.ts         Brush, dynamics grid cells, DynamicsEvaluator, buildChannelCurves
  channels.ts      output channel table (width, opacity, scatter, profileMix ...)
  serialize.ts     parse/serialise, migrations, normalise (keeps unknown fields)
  comps/           comps (precomps) and clips: model, views, clip time, graph, ops, commands
src/curves/      pure maths: bezier, arc length, Schneider fit, Curve1D (LUT, inverse CDF), keyframes
src/engine/      WebGPU renderer, no React
  engine.ts        createEngine, Engine API, connectEngineToStore
  evaluate.ts      stage 1: document at time t -> EvaluatedScene
  bake/            stage 2: stroke -> arc-length samples (layout.ts), cache, arena, live stroke
  modifiers/       stage 3 hook registry (*.mod.ts, auto-discovered; none yet)
  styles/          stage 4 render styles (*.style.ts, auto-discovered): particles, line
  shaders/         common WGSL (structs, bindings, hash, noise, sample lookup)
  camera.ts        camera + 2D view maths, rays, picking helpers (pure)
src/editor/      React + Zustand
  app/             App shell, keyboard, startup (autosave restore)
  shell/           MenuBar, ToolStrip, DockArea, Viewport, StatusStrip
  state/           editorStore (UI state), session (docStore, engine handle), edit helpers
  tools/           *.tool.ts (auto-discovered)
  panels/          *.panel.tsx (auto-discovered)
  actions/         *.actions.ts (auto-discovered): menus, commands, shortcuts
  widgets/         NumberField, CurveEditor, ColorField, PropertyList, CurveRefEditor ...
src/io/          *.io.ts importers/exporters (auto-discovered), autosave, .pdraw package, schema,
                 render pipeline (io/render/), project files (FS Access)
server/          local helper (npm run helper): frames, ffmpeg, project files on 127.0.0.1
tools/blender/   Grease Pencil importer for baked polylines
```

`core`, `curves`, `engine`, `io` never import from `editor`.

## Data flow

```
pointer -> tool -> Command -> DocStore.execute -> doc mutated in place
                                   |-> History (undo/redo, gestures)
                                   |-> DocChange {ids, structural, reset} to subscribers:
                                         editor store (revision++ -> React re-renders)
                                         engine.invalidate(ids) (re-bake only those strokes)
                                         autosave (debounced)
render loop (Viewport, on demand): engine.renderFrame(frame, { view })
   evaluate(doc, t) -> bake dirty strokes -> modifiers -> style items -> styles draw per layer
```

* The document is plain data and is the file. It is mutated only by commands. `DocStore.revision`
  increments on every change; React components subscribe with `useEditor((s) => s.revision)`.
* Time is in **frames** everywhere (`renderFrame(time)`, track key `t`).
* Evaluation is pure: `evaluateScene(doc, t)` copies objects that have tracks and applies the keyed
  values to the copies. The document is never changed by evaluation.
* Randomness: `pcgHash` (`core/random.ts`) mirrors WGSL `pcg` (`engine/shaders/common.wgsl.ts`).
  Dots hash (stroke seed, dot index, pass seed, frame-for-boil). Same frame = same picture.

## Document model

`src/core/types.ts`. Top level: `settings, nodes, layers, strokes, looks, curves, tracks, assets,
fields, buffers`, plus `comps, openComp, mainComp` (format 1.1). Every object has a permanent `id` (`newId(prefix)`),
unique across the whole project (all comps). The top level is always **the comp open in the editor**; the other
comps are stored in `doc.comps` (see "Comps and clips"), so code that reads `doc.layers` / `settings.frames`
works on the comp being edited.

* Units: 1 unit = 1 px of the project frame on the Home Plane. The default camera sits at
  `homePlaneDistance(focalLength, height)` on +Z looking down -Z; the Home Plane is the first
  `surface` node (plane z = 0 in its local space).
* Stroke: `curve` (Bezier, inline `points`, 9 numbers per anchor: anchor, in, out),
  `raw` (layout `x y z pressure tiltX tiltY twist t`, never modified), `channels` (Curve1D per
  output channel over normalised arc length u; stored values are final values, e.g. width in units),
  `look`, `surface`, `color`, `seed`.
* Layers hold drawings `{ id, start, length, strokes[] }`; a drawing is visible for
  `start <= frame < start + length`. A **comp layer** (`kind: 'comp'`) holds `clips` instead and always has
  `drawings: []`, so code that only knows drawings sees an empty layer (`isCompLayer`, `core/comps`).
* Look: `{ id, name, styles: [{ type, ...params }] }`. Style params are defined by the property
  registry (owner `style:<type>`), which also supplies defaults.
* Shared curves (`doc.curves`): Curve1D `{ keys: [x, y, inSlope?, outSlope?][], interp? }`. Missing
  slopes are auto (monotone, no overshoot).
* Tracks: `{ target, path, keys: [{ id?, t, v, in?, out?, inSlope?, outSlope?, weighted?, inWeight?, outWeight?,
  broken? }], pre?, post?, space?, mute?, solo?, lock? }`. Tangent modes autoClamped (default) / auto / smooth /
  flat / linear / stepped / free (+ `broken`); weighted keys make the segment a Bezier solved in time.
  `pre`/`post`: hold, loop, loopOffset, pingPong, linear. `space: 'oklab'` for colour tracks. Vector
  properties are one track per component (`transform.t.0`). Evaluate with `evaluateTrackObject(track, t)`
  (`src/curves/keyframes.ts`); muted tracks are skipped, and if any track is soloed only soloed ones apply.
  Keys are edited through `tracksEdit(label, fn)` (`src/editor/keys/ops.ts`), which snapshots tracks.
* Draw-on / dashes: `stroke.reveal` and `stroke.dash` (props in `reveal.props.ts`, `dash.props.ts`),
  evaluated per dot / fragment on the GPU via the per-stroke parameter block (see Engine details).
* Drivers: `doc.drivers: [{ id, target, path, stack: [{ id, type, enabled, amount, mode, ...settings }], members? }]` beside
  tracks (see "Audio, drivers, expressions"). Missing in older files (normalised to `[]`).
* Animate On setup records: `doc.animateOn: [{ id, strokes, settings, keys: [{ id, target, t, v }] }]`
  (`src/editor/animateon/setup.ts`). A re-run on the same strokes replaces exactly the keys a record lists.

Unknown fields anywhere are kept through load/save. To change the format: bump `FORMAT_VERSION`
and add a `Migration` to `MIGRATIONS` in `core/serialize.ts`.

## How to write a command

All changes go through commands so undo, autosave and engine caches work. Use the built-ins first:
`setProperty(target, path, value)`, `addItem(collection, obj)`, `removeItems(ids)`,
`addStroke(stroke, layerId, drawingId)`, `replaceObject(obj)`, `setKey/removeKey`, or `mutate()`:

```ts
import { mutate, newId } from '../../core';
import { docStore } from '../state/session';

const layer = docStore.doc.layers[0];
const drawing = { id: newId('d'), start: 12, length: 2, strokes: [] };
docStore.execute(
  mutate('New drawing', { ids: [layer.id], structural: false },
    () => layer.drawings.push(drawing),
    () => layer.drawings.splice(layer.drawings.indexOf(drawing), 1)),
);
```

A custom command implements `Command { label, do(doc), undo(doc), touched(): { ids, structural? },
merge?(next) }`. Set `structural: true` when objects are added/removed (rebuilds the id index).
**One drag = one undo step:** call `docStore.beginGesture(label)` on pointer down, execute commands
while dragging (consecutive `setProperty` on the same target+path merge), `endGesture()` on pointer
up, `cancelGesture()` on Escape. Widgets do this for you via `editProperty(target, path, v, phase)`
(`src/editor/state/edit.ts`).

## Extension points

Every registry is created with `createRegistry` (`src/core/registry.ts`) and filled by files that
register themselves. An `index.ts` next to the files runs `import.meta.glob('./*.x.ts', { eager: true })`.
**Add a file; do not edit a list.** Import a registry's API from its `index.ts` (that triggers
discovery); inside a registering file import from `./registry` (avoids a circular import). Items
sort by `order` (default 100), then id. Re-registering an id replaces it.

### 1. Properties (`src/core/properties/*.props.ts`)

Declares every editable property once. The inspector (`PropertyList`), track paths and defaults come
from here. Owners: `stroke`, `settings`, `layer`, `curve`, `look`, `node`, `node:<type>`, `style:<type>`.

```ts
// src/core/properties/reveal.props.ts
import { registerProperties } from './registry';

registerProperties([
  { owner: 'stroke', path: 'reveal.head', label: 'Head', type: 'number', default: 1,
    min: 0, max: 1, keyable: true, group: 'Draw-on' },
  { owner: 'stroke', path: 'reveal.mode', label: 'Mode', type: 'enum', default: 'segment',
    options: [{ value: 'segment', label: 'Segment' }], keyable: false, group: 'Draw-on' },
]);
```

**Adding a keyable property** = the entry above with `keyable: true`. The inspector then shows a key
button (◆) that calls `setKey(target, fullPath, frame, value)`. `evaluateScene` applies tracks to a
copy, so engine code reads the evaluated object (`scene.strokes[i].stroke.reveal.head`), and reads
defaults with `readParam(obj, owner, path)`. Types: number, int, boolean, color, enum, string, vec3,
curve (inline Curve1D), curveRef (id in doc.curves, edited with the shared CurveEditor), assetRef.

### 2. Node types (`src/core/nodes/*.node.ts`)

```ts
// src/core/nodes/light.node.ts
import { registerNodeType } from './registry';

registerNodeType({
  id: 'light',                 // the node's `type` in the file
  label: 'Light',
  order: 50,
  defaults: () => ({ intensity: 1, color: [1, 1, 1, 1] }),
});
// create: docStore.execute(addItem('nodes', createNode('light', { name: 'Key' })))
// editable fields: add src/core/properties/light.props.ts with owner 'node:light'
```

Built in: camera, group, surface, force (data only). World matrices are computed through `parent`.

### 3. Tools (`src/editor/tools/*.tool.ts`)

```ts
// src/editor/tools/eraser.tool.ts
import { removeItems } from '../../core';
import { registerTool } from './registry';

registerTool({
  id: 'eraser', label: 'Eraser', icon: '⌫', shortcut: 'E', cursor: 'cell', order: 30,
  onPointerDown(e, ctx) {
    const [x, y] = ctx.toCanvasPx(e);
    const id = ctx.engine?.pickStroke(x, y);
    if (id) ctx.store.execute(removeItems([id], 'Erase stroke'));
  },
});
```

`ToolContext`: `store`, `engine`, `canvas`, `toCanvasPx(e)`, `frameView()` (camera matrices, pure),
`hitSurface(px, py)` (surface-local point), `pxPerUnit()`, `requestRender()`. Optional hooks:
`onActivate/onDeactivate/onPointerMove/onPointerUp/onCancel/drawOverlay(g, ctx, pointer)`.
`workspaces: ['edit']` limits where it shows. The viewport handles navigation before tools see
events (wheel zoom, middle or Space drag pan, Shift+Space drag rotate, touch pan).

### 4. Panels (`src/editor/panels/*.panel.tsx`)

```tsx
// src/editor/panels/outliner.panel.tsx
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerPanel } from './registry';

function Outliner() {
  useEditor((s) => s.revision);               // re-render on document changes
  return <ul>{docStore.doc.nodes.map((n) => <li key={n.id}>{n.name}</li>)}</ul>;
}
registerPanel({ id: 'outliner', title: 'Outliner', area: 'right', order: 40,
  component: Outliner, workspaces: ['edit', 'animate'] });
```

Areas: `left` (beside the tool strip, only shown if a panel is there), `right` (tabbed column),
`bottom` (tabbed strip). Each area is resizable (drag the edge), collapsible (click the active tab or
double-click the edge); size/collapsed/active tab are saved per workspace in localStorage.

### 5. Actions: menus, commands, shortcuts (`src/editor/actions/*.actions.ts`)

```ts
// src/editor/actions/layer.actions.ts
import { addItem, createLayer } from '../../core';
import { registerActions } from './registry';

registerActions([
  { id: 'layer.new', label: 'New layer', menu: 'Layer', group: 'add', order: 1,
    shortcut: 'Ctrl+Shift+N', workspaces: ['draw', 'animate'],
    run: (c) => c.store.execute(addItem('layers', createLayer('Layer', c.store.doc.settings.frames))) },
]);
```

**Keymaps** (`src/editor/app/keymap.ts`): the registered `shortcut` is a default. Draw uses the painter set,
Edit/Animate/Render the Maya set; each set has a small preset table (`PRESETS`) and user overrides
(Edit > Preferences: Keymap, localStorage). Commands are `action:<id>` / `tool:<id>`. Menus, tooltips and
the keyboard read `actionShortcut(a, ws)` / `toolShortcut(t, ws)`. On a shared key an enabled action wins.

**Menus** (`actions/registry.ts`): `MENU_ORDER` is the menu bar (a menu not listed goes just before Help).
`menuOrder(menu, items)` gives a menu's items for display and keeps every `group` together, because `order`
numbers are chosen per actions file and collide between features. Groups follow the lowest `order` of their
items, except in the menus several features share (`MENU_GROUPS`: Animate, Forces), where the list says
where each group goes. `MenuBar` and the help inventory both use these, so `reference/menus.md` matches the
app. A new feature in a shared menu: give its items one `group` and add the group to `MENU_GROUPS`.

**Tooltips** (`src/editor/shell/tooltips.ts`, installed by `App`): one styled tooltip for the whole editor.
Controls still write `title="…"`; on hover the layer moves the title to `data-tip` (so the browser tooltip
never shows; `aria-description` keeps it for assistive technology) and adds the hotkey as key caps. A control
that runs a command writes `title={tip('Play / pause', 'action:view.play')}` (`shell/tip.ts`, no imports): the
key is looked up at hover time, so it follows the workspace keymap and user overrides. Never type a
command's key into a title. Keys a panel handles itself (dope sheet, curves, audio timeline) stay typed at
the end of the title, `"Split at the playhead (S)"`, and are shown as key caps too. A title that is exactly a
command label also finds its key. Pure parts are tested in `shell/tooltips.test.ts`.
The Timeline is one bottom panel (`timeline`, tabs Frames / Dope sheet / Curves / Audio, `frames/TimelinePanel.tsx`).
All tabs share one time view (`useFrames.scrollX / pxPerFrame`): change it only through `frames/timeView.ts`
(`setTimeView`, `zoomTimeAt`, `panTime`, `fitTime`, `setTimeRange`), which clamps zoom from "whole project fits"
to 80 px/frame (`frames/timeZoom.ts`, pure + tested). A tab calls `useTimeArea(ref)` on its time area (reports
width / left offset for the range bar, `frames/RangeBar.tsx`) and `useTimeWheel(ref, tab)` for the shared wheel
mapping (`timeZoom.ts wheelAction`: wheel = zoom time at cursor, Shift = pan, Ctrl/pinch = zoom time, Curves:
Ctrl = value zoom; the left column keeps its own row scrolling).

`ActionContext`: `store`, `engine`, `workspace`. Optional `enabled(ctx)`. Optional `submenu(ctx)` returns
`SubmenuItem[]` (`{ id, label, checked?, disabled?, swatch?, run() }`) shown when the menu item is hovered
(e.g. Stroke > Assign Look, `look.actions.ts`); `run` is then unused. Shortcut syntax
`Ctrl+Shift+Z` (Ctrl also matches Cmd), single keys like `[`, `Delete`. Actions win over tool
shortcuts. Shortcuts are ignored while typing in inputs. Menus are ordered File, Edit, View,
Stroke, Animate, Render, Help, then any new menu names.

### 6. Render styles (`src/engine/styles/*.style.ts`)

A style turns baked curve data + look params into draws. The engine calls `prepare(items, frame)` once per
prepared picture (items in global draw order, already filtered to this style type; `frame.vp/size` give the
camera), optional `compute(encoder, frameBindGroup)` before any render pass, then
`encodeGroup(pass, frameBindGroup, group, format)` for each of its draw groups. **Draw groups**
(`passes/drawList.ts`): per layer, strokes in order; per stroke the Look's styles in stack order (each over
all copies); consecutive items with the same layer, style type and blend share `item.group` = one draw. Use
`runsByGroup(items, counts)` to map groups to instance ranges, and `PipelineSet` (`gpu/records.ts`)
because a group may be drawn into the canvas format, the rgba16float layer / pass targets or a bake
texture. `prepare` can run several times per frame (onion ghosts, bakes, shutter passes), each followed
by its own submit.

```ts
// src/engine/styles/ribbon.style.ts  (+ src/core/properties/ribbonStyle.props.ts, owner 'style:ribbon')
import { registerRenderStyle, type GpuShared, type StyleItem, type StyleRenderer } from './registry';

class RibbonRenderer implements StyleRenderer {
  constructor(private gpu: GpuShared) { /* build pipeline: layout [gpu.frameLayout, own group 1],
     shader = gpu.commonWgsl + your code; group(1) binding(0) is your StrokeRec array */ }
  prepare(items: StyleItem[]) { /* write StrokeRec per item (gpu/records.ts), upload params */ }
  encodeGroup(pass: GPURenderPassEncoder, frame: GPUBindGroup, group: number, format: GPUTextureFormat) { /* one draw */ }
  instanceCount() { return 0; }
  destroy() {}
}
registerRenderStyle({ id: 'ribbon', label: 'Ribbon', order: 30, createRenderer: (g) => new RibbonRenderer(g) });
```

Shared GPU data (group 0, see `shaders/common.wgsl.ts`; visible to compute too): `F` frame uniform (view, proj
with the 2D view and the accumulation jitter folded in, viewport, pxScale = canvas px per unit at w = 1,
time, frame, fps, passSeed, alphaScale (every style multiplies opacity by it), dotScale and dotAlpha
(particles: accumulation dot size, level-of-detail compensation)); use `recPassSeed(rec)` (0 for records
with `StrokeRec.flags` bit 1 = outside the accumulation scope),
`samples` (all baked strokes, 6 x vec4 per sample, layout in `bake/layout.ts`), `luts` (256-entry
tables; `gpu.lutIndex(curveId)` gives the inverse-CDF table of a profile), `sprites` texture array
(`gpu.spriteLayer(ref)`). Helpers: `findRecord(instance)` (binary search over `StrokeRec.first`),
`sampleAt(rec, fractionalIndex)`, `lut()`, `rand4()`, `vnoise3()`, `quadCorner()`. Output must be
premultiplied alpha; `blendState(mode)` gives normal/add/screen/multiply/erase. `gpu.lutValueIndex(id)` gives
a plain value table of a curve (per-dot curves), `gpu.ribbonTexture(ref)` / `ribbonTextures()` the ribbon
texture array (mipmapped, linear + nearest samplers). `StyleItem` also carries `stroke` (evaluated),
`bakedData` (CPU samples), `bakeVersion` (cache key), `lodScale` (dot count multiplier) and `flags`.

Look at `line.style.ts` (small), `particles.style.ts` (full) and `ribbon.style.ts` (compute + CPU
tessellation cached per bake version; uses `StrokeRec.pad2/pad3` as station offset/count) as templates.
Ribbon `depth` > 0 draws a tube instead of the strip (`ribbonShader.ts` `tubeVertex`: 12 x sides vertices per piece,
elliptical rings across the mean tangent, flat cap fans); a draw group holding tubes is drawn twice through a
pipeline constant `TUBE_PASS` (far faces, then near faces, from the tube's own geometry) since strokes write no
depth. `PipelineSet` takes optional override `constants`. `StrokeRec.flags` bits 16-31 carry the particle tube's
reference width (half float); bits 0-15 are `REC_FLAG_*`.

### 7. Stroke modifiers / deformers (`src/engine/modifiers/*.mod.ts`)

Run in the bake stage, after a stroke is baked and before drawing. None ship yet; forces, smear, echo
and symmetry plug in here.

```ts
// src/engine/modifiers/mirror.mod.ts
import { mat4 } from 'gl-matrix';
import { registerModifier } from './registry';

registerModifier({
  id: 'mirror', label: 'Mirror X', order: 10,
  appliesTo: (stroke) => (stroke.symmetry as { mirrorX?: boolean } | undefined)?.mirrorX === true,
  copies: () => [mat4.fromScaling(mat4.create(), [-1, 1, 1]) as Float32Array],   // extra instances
  // displace(baked, stroke, ctx) { ...edit baked.data in place (CPU), keep baked.count... },
  // timeDependent: true,           // re-bake every frame while it applies (forces over time)
  // wgsl: { fn: 'wobble', code: 'fn wobble(p: vec3f, c: DotContext) -> vec3f { return p; }' },
});
```

* `displace`: CPU edit of the baked samples (positions, frames, channels; offsets in `bake/layout.ts`).
* `copies`: matrices applied after the stroke's model matrix; each copy is drawn as another instance
  of the same baked samples (echo, symmetry).
* `wgsl`: a function composed into the particle vertex stage, called per dot with the surface-local
  position and a `DotContext` (u, s, time, frame, stroke/dot index, rand, tangent, side, normal).
  Composed once at engine creation. Per-stroke parameters: `ctx.pslot` indexes `strokeParams` (below).
  It runs in the particle dot pre-pass (compute, `dotpass/dotShader.ts`), and **must return p unchanged for
  `ctx.pslot == 0`** (the defaults slot): strokes without a parameter slot use a pre-pass variant without hooks.
* `timeDependent`: otherwise a stroke is only re-baked when a command touches it.

### 8. Importers / exporters (`src/io/*.io.ts`)

```ts
// src/io/svg.io.ts
import { registerIoFormat } from './registry';

registerIoFormat({
  id: 'svg', label: 'SVG', extensions: ['.svg'], order: 20,
  async exportDocument(doc) { return new Blob([toSvg(doc)], { type: 'image/svg+xml' }); },
  fileName: () => 'drawing.svg',
  // importDocument(file, name) => Promise<PDDocument> to appear in File > Open
});
```

File > Open accepts every importer's extensions; File > Export lists every exporter automatically.

## Engine details

* **Per-stroke parameter block** (`src/engine/reveal/`): each frame the engine packs one
  `StrokeParams` (32 x vec4, 512 bytes) per evaluated stroke that has `reveal` or enabled `dash`
  (slot 0 = defaults, used by everything else and the live stroke) into a storage buffer at
  **group 0 binding 5** (`strokeParams`, vertex + fragment). `StrokeRec.pslot` (and `StyleItem.paramSlot`,
  `DotContext.pslot`) give the slot. `strokeMods(slot, u) -> DotMods { alpha, width, opacity, scatter,
  density, dotSize }` evaluates draw-on + dashes (alpha 0 = hidden). Layout in `reveal/params.ts`:
  vec4 0-1 reveal, 2-5 dash + pattern, 6 misc (stroke length, flags), 7-22 four 16-sample curve tables,
  **24-27 reserved for forces, 28-31 reserved for echo** (write them in `packStrokeParams` /
  a new packer, read with `strokeParams[slot].v[i]`). CPU mirror of the WGSL in `reveal/math.ts` (tested).
  Particles cull hidden dots (moved off-screen) and apply the multipliers; the plain line style applies
  width/opacity per vertex and visibility per fragment (exact ends).

* `createEngine(canvas)` throws `EngineUnavailableError` without WebGPU; the viewport shows the
  message and the rest of the app keeps working.
* `engine.setDocument(doc)`, `engine.invalidate(ids, structural)`; `connectEngineToStore(engine,
  store)` wires both to a DocStore.
* `engine.renderFrame(frame, { camera?, view?, target?, passSeed?, clearColor?, ghosts?, final?, accumulation?,
  lod?, useBakes? })`. `target` renders into a texture (same format as `engine.format`). `final: true` = a
  file render: full dot count x `settings.render.quality` x `densityScale` at the same ink (dot alpha / that
  factor, like the level of detail: a finer version of the same picture), the project's accumulation passes
  (`accumulation: { passes, combine, shutter, spreadShutter, ... }` overrides), no ghosts, bakes only with
  `settings.render.useBakes`. An explicit `passSeed` without `accumulation` = exactly one pass with that seed
  (callers that average passes themselves). `engine.renderToPixels(frame, w, h, opts)` renders offscreen and
  reads back tight RGBA8 (row padding handled by `gpu/readback.ts`; use it for every readback).
* **Layers** draw directly into the frame unless opacity < 1, blend != normal or they contain erase
  styles: then into an rgba16float target composited with opacity and blend (`passes/composite.ts`).
* **Accumulation** (`accumulate/settings.ts`, spec formulas): pass k uses `passSeed(k) = hash(projectSeed ^
  accSeed, k)` (boil folds floor(frame/hold) in the shader), Halton sub-pixel jitter, sub-frame time
  `t + shutter*k/N` (motion blur), alphaScale 1/N (density + compensation). Every layer accumulates on its
  own float target (RGBA32F additive with float32-blendable, else RGBA16F running average), then layers
  composite once. Scope: `look.accumulation.enabled`, `layer.accumulate`; `look.accumulation.seed` re-rolls a
  Look. Canvas renders accumulate only with `settings.accumulation.viewport` (progressive, more passes per
  idle redraw up to `viewportPasses` = min(passes, `viewportLimit`): the passes a file render uses, so the
  converged viewport IS the render; passes 1 = no progressive). Finished pictures drawn inside passes (bake
  images, image-cache images) are weighted `passImageWeight` = 1 / resolveScale so the resolve returns them
  once. Every per-dot random (position, grain, depth-of-field spread) folds the pass seed in (`recPassSeed`).
* **Fast viewport** (`fastView.ts`): while the user interacts, particles draw a fraction of their dots with
  opacity compensation; a timer redraws at full count ~220 ms after the last interaction.
  `settings.render.fastWhen` picks what counts: `moving` (the canvas camera/view changes on the same frame, or
  a non-structural edit of strokes/nodes/Looks), `interacting` (default: also any non-structural edit, live pen
  samples, and a frame change = playing/scrubbing), `always` (draft: also at rest, and the image cache renders
  its images at that detail), `off`. With `render.fastFps` > 0 the fraction is automatic (`stepDetail`):
  each canvas frame is timed start to GPU done, two samples at different details split the cost into a fixed
  and a per-dot part, and the level (half-stops, down to ~2 %) is the most detail that fits the budget; it
  stops dropping where dots no longer matter. With `fastFps` 0 the fraction is `render.lod`. While the frame
  changes, frame-dependent cache runs are not rendered (they would be new every frame): they draw live.
* **Bakes** (`bakeimage/`): records in `doc.bakes` (plain data, undoable, `editor/bake/bakeCommands.ts`);
  images are GPU-only rgba16float, keyed by a hash of covered strokes (bake versions, keyed bake inputs,
  model matrices, reveal/dash, Look epoch, accumulation settings) + camera (view bakes) + frame (only when
  something varies with time). A valid image replaces its strokes at the layer's place; stale ones draw
  live and re-render when the view is idle (`settings.render.autoBakeIdle`) or on `engine.requestBake()`.
  View bakes cover the project frame plus 12.5% margin through the render camera (pan/zoom of the 2D view
  stay valid); surface bakes are orthographic cards on the stroke's plane. `layer.autoBake`: the engine folds
  a drawing's strokes into an automatic bake after pen-up idle or when dots exceed `render.autoBakeBudget`.
  Picking always uses the strokes. `engine.bakeStatus()` lists bakes with valid/stale state.
* **Look resolution**: stroke `look`, then its group node's `look` (up the parents), then `layer.look`, then
  `settings.defaultLook`; `stroke.lookOverrides = { 'styles.0.density': 2 }` overrides single style params.
* Keyed strokes re-bake only when a keyed bake input changes (`bake/bakeKey.ts`): transform, reveal and
  dash animate through the model matrix and the parameter block.
* Bake: samples evenly spaced by arc length (about 2 units apart, 8..1024 per stroke), rotation-
  minimising frames seeded from the surface normal, every channel evaluated, colour with hue/sat/
  brightness channels applied. One shared storage buffer (`SampleArena`); only dirty ranges upload.
* Particles: dot count `N = density x length x mean width x mean density channel` (capped by
  `maxDots`), stratified `s = (i + r.x) x spacing`, cross-section `mix(invCdfA(r.y), invCdfB(r.y),
  profileMix)`, grain hold/flow/boil/loop, size/opacity/hue/value jitter, min on-screen size with
  ink-preserving fade, built-in soft/hard/square sprites or PNG assets (256 px, mipmapped; grid atlas cells
  random or flipbook), size-across-width curve, facing camera or flat on surface, rotation fixed/random/
  aligned (+offset), stretch along/across, hue/sat/brightness ranges, gradient across width, conserve ink,
  noise space line/world. Depth (`thickness`, `depthScatter`) along the surface normal: `depthShape` tube (default)
  places the cross-section on an ellipse (half width x thickness / 2, profile acting radially: side sign(v),
  radius sqrt(|v|), angle uniform on that half; scatter through square-to-disc; depth scaled by local width / the
  stroke's widest width, a half float in StrokeRec.flags bits 16-31), sheet keeps the old independent offset.
  4-vertex triangle strip per dot, one instanced draw per draw group. Sprite mips are
  box-filtered (`gpu/sprites.ts` `downsampleRGBA`), so a dot's ink does not depend on its size in pixels
  (output resolution).
* **Dot pre-pass** (`dotpass/dotShader.ts`, used by `styles/particles.style.ts`): the style's `compute()`
  runs one compute thread per dot (same maths as the old vertex stage, modifier WGSL hooks included) and
  writes an 80-byte dot (view-space centre + half axes for camera-facing dots, world centre + axes for
  surface-flat ones, premultiplied colour, atlas cell, sprite layer) into a dot buffer; the vertex stage
  only expands the quad (`F.proj * (centre + corner * axes)`, the same arithmetic as before: pixel hashes
  are unchanged). Hidden / faded / off-screen dots get colour.a < 0 and collapse; no compaction, so dot
  order and blending stay deterministic. `particlePath.mode = 'vertex'` switches back (A/B checks); the
  vertex path is also used when the dot buffer would exceed the storage binding limit. Two compute variants: 'plain'
  (no modifier hooks) for records with parameter slot 0 and 'full' for the rest, dispatched over its instance range. Every prepare that
  draws particles must call the style's `compute` after the frame uniform write (the engine's
  `encodeCompute` does, in every path).
* **Particle ends and corners** (`styles/particleEnds.ts`, maths in its header; WGSL `particlePlaceWgsl` in
  `styles/particleShader.ts`, shared by the pre-pass and the vertex path so they stay pixel-identical). Look
  params `cap` (round | flat | tapered), `join` (round | sharp), `dashCap`, packed in `PLook.ends`. Cap dots
  follow a record's body dots (`StrokeRec.pad2` = count before | after << 16) with their own random stream,
  so body dots and their arc length are unchanged; hidden dots near the visible part's ends (draw-on, dashes:
  `strokeEdges` / `nearestVisible` in `reveal/reveal.wgsl.ts`, mirrored in `reveal/math.ts`) are kept inside
  the end's half disc. Round joins: corners found on the CPU from the baked samples (`detectCorners`, cached
  per bake version in `styles/particleCorners.ts`) go to a corner buffer (particle group 1 binding 2 in the
  vertex path, 4 in the pre-pass; `StrokeRec.pad3` = first << 8 | count); dots of one piece beyond the
  corner's bisector are reflected through the corner into the outer fan. The plain line style draws two half-disc
  instances per stroke after its segments when `cap` is round.
* **Automatic image cache** (`tilecache/`, `engine.resolveImageCache`): canvas renders (not final, not
  `imageCache: false`) draw strokes that are not changing from cached images and only changing strokes
  live. Per stroke a dependency hash (`tilecache/deps.ts` `Hasher`): baked samples (re-hashed when the bake
  version changes), model matrices + copies, its packed parameter blocks (reveal, dash, forces, depth,
  smear; strokes with parameter extensions also hash the shared reserved slots and the time), the resolved
  Look (JSON + the curves it names), seed, layer; plus the frame when the Look / dashes / extensions vary
  with time. Global inputs (camera without the 2D view, canvas size, passes, accumulation settings, project
  seed, GPU resource epoch for loaded sprites / textures, canvas format) form the image camera key.
  *Hot* strokes (invalidated by a command, or hash changed while the frame stayed the same) draw live and
  settle 400 ms after their last change (`HotTracker`). `planRuns` splits each layer's strokes (draw order)
  into cached runs and live strokes (at most 8 runs, runs under 12k dots live, non-normal blends only at the
  bottom of an isolated layer). Each cached run is one image (`tilecache/store.ts`: canvas + 10% margin, canvas
  format, LRU 512 MB) drawn as a draw group of type `__image__` at its place in the order (`Content.imageGroups`,
  `encodeLayer`). A new image whose members extend a cached image's members is drawn incrementally (copy +
  the remaining strokes). Images are keyed by (run content, camera key, 2D view); while the 2D view moves an
  image of another view is shown transformed (`viewDelta`), then re-rendered when idle (exact whole-pixel pans
  inside the margin are kept). Camera orbit with no image falls back to live at level of detail. Animated runs
  get one image per frame (the playback frame cache, bounded by the LRU). Final renders and `target` renders
  never use it. `layer.autoBake` is ignored on the canvas (the cache supersedes it); manual bakes still
  exclude their strokes first. Stats: `engine.stats.cache` (status strip `Cache n/m`, click = debug tint:
  cached images green, live particles red via `F.debugTint`). Bench: `dotpass/bench.ts`.
* **Onion ghosts** are cached the same way: images with a margin keyed by the camera without the 2D view,
  transformed while navigating, re-rendered when idle (`onion/ghosts.ts` `GhostView`).
* **GPU timing**: with `timestamp-query`, `gpu/timer.ts` brackets each canvas frame with two timestamp
  writes (all submits of the frame); `stats.gpuMs` is its smoothed span. `engine.adapterName` names the GPU.
* Live stroke (`engine.live.begin/append/end/hold/release`, bake/live.ts): pen points are resampled
  incrementally at `LiveStrokeParams.spacing` (the brush passes about one canvas pixel) into their own arena
  range; append-only (no provisional tip, samples exactly at i x spacing, frames refine only in the last k
  samples), only the changed tail uploads. Dots use a fixed spacing while drawing so they do not shift as the
  stroke grows. Pen-up calls `hold()` (the stroke stays drawn while its fit runs, even under the next stroke)
  and `release(handle)` right after the commit. The live stroke gets a stand-in stroke for modifiers and a
  parameter slot (depth of field) and depth shading of its uploaded samples.
* View vs camera: `ViewTransform` (pan, zoom, rotation, flip) is a 2D transform folded into the
  projection after the camera. It never moves the camera. Picking/drawing use exact float64 rays
  (`canvasRay`, `intersectSurfacePlane`).
* Picking is analytic (`pick.ts`): baked samples projected to canvas px, distance to segments.

## Editor details

* `src/editor/state/session.ts`: `docStore`, `getEngine()`, `requestRender()`, `activeLook()`,
  `activeDrawing()`, `activeSurfaceId()`.
* `useEditor` (Zustand): workspace, tool, selection, view, frame, playing, brush (persisted), active
  look/layer, layout, status, `revision`.
* Widgets for reuse: `CurveEditor` (any Curve1D, presets, copy/paste, phases), `NumberField` (scrub,
  wheel, typed maths, double-click reset), `ColorField`, `PropertyList` (registry-driven rows),
  `CurveRefEditor`, `AssetRefField`.
* Save/load: see "Output: project files, renders, exports" below. Autosave stays single-file JSON.
  Autosave (OPFS, else localStorage) 2 s after changes, at most 30 s apart; restored on launch.

## Manipulator (gizmo) — `src/editor/gizmo/`

One Maya-style manipulator for everything that has a transform. It knows nothing about documents:
give it a target and callbacks.

```ts
import { Gizmo } from '../gizmo/Gizmo';

const gizmo = new Gizmo({
  // local transform + parent world matrix (+ optional surface matrix for the "surface" axis space)
  getTarget: () => ({ transform, parentWorld, surfaceWorld, allow: { rotate: false } }),   // null = hidden
  begin: (label) => docStore.beginGesture(label),                // one drag = one undo step
  update: (t, worldDelta) => docStore.execute(setProperty(id, 'transform', t)),
  end: () => docStore.endGesture(),
  cancel: () => docStore.cancelGesture(),
});
gizmo.mode = 'move';            // 'move' | 'rotate' | 'scale' | 'universal'
gizmo.space = 'object';         // 'object' | 'parent' | 'world' | 'view' | 'surface'
// in a tool: view = { vp, size } from ctx.frameView()
gizmo.draw(g, view);                                            // drawOverlay
gizmo.pointerDown(px, py, view, { shift, snap: ctrl, middle }); // true when a handle was grabbed
gizmo.pointerMove(px, py, view, mods); gizmo.pointerUp(); gizmo.cancel();
```

* `update` receives the new **local** transform and the **world delta** (`newWorld x inverse(startWorld)`),
  so multi-object or point edits can apply the same delta to anything (curve points: transform
  each world point by `worldDelta`). Rotation keeps Euler continuity and the target's rotation order.
* Handles: axis arrows, plane squares, free centre (camera-facing plane); X/Y/Z rings, view ring,
  free trackball inside; scale boxes + uniform centre. Universal mode shows all three.
* `pivotEdit` (hold D in the transform tools) moves `transform.pivot` without moving the object.
  `snap` steps (Ctrl): move 10 units, rotate 15°, scale 0.1. Shift constrains plane/free moves to the
  dominant axis. Middle-drag drags the last used axis anywhere. `sizePx` is the handle length.
* Transforms: local matrix `T * P * R * S * P^-1` (`transform.pivot`, optional). Euler degrees,
  order "XYZ" = rotate X first (Maya), quaternions internally: `src/engine/scene/xform.ts`, `euler.ts`.
* `GizmoTarget.origin` (world point) overrides where the manipulator sits and pivots; the selection gizmo
  passes the selection's bounding-box centre (`gizmo/selectionBounds.ts`) unless the object has a pivot.
  `gizmo.dragFree(px, py, view, mods, grab?)` starts a free move from any pixel (dragging a selected stroke);
  `grab` is the world point pressed on (`selectionGrabPoint`, `selectionBounds.ts` `grabPoint`): the move
  slides on the camera-facing plane through it so that point stays under the pointer at any depth.
  Every drag is computed as start transform x (pointer-down -> current pointer) in the view captured at
  pointer-down (the `view` passed to `pointerMove` is ignored), never from the live transform; axis
  handles track the pointer's foot on the projected axis (`math.ts` `axisParamScreen`). Keyed objects
  without auto key record their pending edit in the drag's undo step (`PendingEditsCommand`); Escape
  restores it. Rigid drags call `engine.holdBakes(strokeIds)` / `holdBakes(null)` so moving never re-bakes;
  `gizmo/coalesce.ts` has `coalesce()` (one update per animation frame, updates must be absolute) and
  `gizmo/directDrag.ts` the press-then-drag helpers.
* The editor's shared instance bound to the selection is `selectionGizmo`
  (`src/editor/gizmo/selectionGizmo.ts`, settings in `useGizmoSettings`). Tools: Q select only,
  W move, E rotate, R scale, Y universal (`src/editor/tools/transform.tool.ts`).

## Frames, playback, onion skin — `src/editor/frames/`, `src/engine/onion/`
* Timeline edits: pure functions in `frames/timeline.ts` (holds, new/duplicate/blank/delete drawing,
  move/copy/paste cells, ones/twos, reverse, retime, merge/duplicate/move layers), made undoable with
  `timelineCommand(label, (doc) => ..., mergeKey?)` (`frames/timelineCommand.ts`; same mergeKey inside
  a gesture = one undo step). Editor-level wrappers (current frame, active layer, cell selection) are in
  `frames/ops.ts`. New strokes: `ensureDrawingForStroke(layerId, frame)` (the brush calls it).
* Layer fields (`frames.props.ts`): `locked`, `blend`, `colorTag`, `onion` (scope "layers with onion on"),
  `persistent` (one drawing covering the project, for keyed strokes), `preBehavior` / `postBehavior`
  (none | hold | loop | pingpong: what shows before the first / after the last drawing; resolved by
  `layerSourceFrame` inside `core` `drawingAt`). Frames with no drawing show nothing (TVPaint); new editor
  projects use `createDocument({ exposure: 1 })`; `ensureDrawingAt(..., autoHold)` makes 1-frame drawings
  unless the `autoHold` preference is on. `cellState(layer, f)` = start | held | empty | pre | post. Settings: `startNumber`,
  `rangeIn`/`rangeOut` (in/out marks, optional), `markers: [{ frame, label, color?, length? }]`,
  `audio: [{ id, name, volume, muted?, solo?, clips: [...] }]` (clips and signals: see "Audio, drivers, expressions"; sound
  files stay untouched in `doc.assets` as data URLs; older files have `{ asset, offset }` and no clips).
* Current frame and play/pause stay in `useEditor` (`frame`, `playing`) for every timeline view.
  `frames/playback.ts` drives playback (sets `playbackDriver.external` so the viewport does not advance
  frames itself); options (loop/ping-pong/once, in-out range, real-time vs every frame, direction) are
  in `useFrames` (`frames/framesState.ts`). Reusable canvas ruler/playhead: `frames/ruler.ts`.
* Onion skin: `setOnionSource(fn)` (`engine/onion`) tells the engine what to ghost; `planGhosts()` is
  pure (steps, falloff, per-step override/toggle, tint, scope, step by drawings/frames). The engine
  renders each ghost into a cached texture at reduced dot count and composites it behind or in front.
  `renderFrame` never draws ghosts into a `target`; pass `ghosts: false` for any other file render.

## 3D scene — `src/engine/scene/`, `src/editor/viewport3d/`

* **Hierarchy** (`engine/scene/hierarchy.ts`, used by `evaluateScene`): `world = parent.world x local`,
  any depth, any node type as parent (strokes hang off `stroke.surface`, which may be any node).
  Constraints on `node.constraints = { parent?, path?, lookAt?, noise? }` are solved after the
  hierarchy per node (order parent, path, lookAt, noise); children inherit the constrained world.
  Fields are plain properties (`constraints.lookAt.weight` ... registered in
  `core/properties/scene3d.props.ts`, keyable). Matrices are float64 (`scene/xform.ts`).
* **Surfaces as maths** (`engine/scene/surfaces.ts`): `SurfaceShape { intersect(localRay), project(p),
  frame(p), closestToRay(localRay) }` for plane / sphere / cylinder; `intersectSurface(node, world,
  worldRay)` transforms the ray into local space (non-uniform scale is free) and falls back to the
  silhouette point. Surface node fields: `shape`, `side` (outside/inside), `extent`
  (infinite/open/capped), `halfHeight`. New shape = new class + a case in `shapeFor`.
* **Strokes on surfaces**: points are surface-local; the brush casts through `ToolContext.hitSurface`
  (-> `viewport3d/paneControl.hitActiveSurface`), stores `stroke.normals` (surface-local normal per
  anchor), and converts brush sizes with `brushScalesAt` (width mode screen/world). The
  `surfaceNormal` modifier re-derives baked normals from the shape on curved surfaces.
* **Cameras**: active render camera = last `settings.cameraCuts` entry `{ t, camera }` at or before
  the frame, else the first camera (`scene/cameras.ts`). Camera nodes may set `sensorHeight` (mm)
  and `orthoHeight`. The work camera is editor state (`useView3d().work`, an orbit rig), never saved
  in the document. The render camera padlock is session state (`renderCamUnlocked`, relocks on load).
* **Look through** (view state, never in the document, not undoable): each pane has
  `useView3d().look[pane]` = `'shot'` (follows the cuts; render pane default) | `'work'` (orbit camera;
  work pane default) | `` `cam:${id}` `` (one render camera), picked in the pane header
  (`viewport3d/PaneHeader.tsx`) or with View > Look through next / previous / selected camera, Back to shot
  (`actions/lookThrough.actions.ts`, commands in `viewport3d/lookThrough.ts`). Saved with the view prefs
  (`pd.view3d.v1`); an id the loaded project lacks falls back to the shot. Pure rules in
  `engine/scene/cameras.ts`: `resolveLook(look, nodes, settings, frame)` -> `{ kind: 'work' } | { kind:
  'camera', id, shotId, followsShot }`, `looksAwayFromShot`, `cycleLook`, `wholeShotCuts`. Everything per
  pane goes through `paneControl.paneLook / paneScene / paneFrameView / paneRenderOptions / paneCamera`:
  `paneScene` swaps `scene.camera` (`frameCamera.sceneWithCamera`) and the engine takes
  `RenderOptions.cameraId`, re-evaluating every scene of the frame (sub-frames, ghosts, feedback history)
  with that camera, so depth effects, depth sorting, view bakes, onion ghosts and the image cache key
  follow the looked-through camera. The padlock covers whichever render camera a pane looks through
  (locked: navigation moves the pane's 2D view; the work pane has its own `workPaneView`). File renders use
  the cuts unless Render > Camera names one camera (then `cameraId` too). Overlays: gate for render-camera
  looks, frustums + names of every other camera in all panes (`overlay.drawCameraFrustums`).
* **Panes**: `ViewportLayout` hosts the render pane (`shell/Viewport.tsx`, owns the engine and the
  loop) and the work pane (`viewport3d/WorkPane.tsx`, second canvas rendered by the same engine via
  `renderFrame({ camera, view, target })`). The engine keeps picking data for its last frame, so the
  active pane renders last (`viewport3d/panes.ts`). Overlays (guides, gate, frustum, locators) are 2D
  and never reach exports.
* **Depth ordering**: no depth buffer. Each layer draws painter-style; `layer.depthSort = 'depth'`
  sorts that layer's strokes back to front for the current camera (`orderStrokesForView`), with a
  per-stroke offset (`NORMAL_OFFSET_STEP`) so strokes sharing a surface keep their draw order.
* Scene operations (one undo step each) are in `viewport3d/sceneCommands.ts`: parent/unparent keep
  world, move strokes to a surface (`p' = inverse(new.world) x old.world x p`), project onto
  surface, change surface type (keep/wrap), depth move with size compensation, freeze/reset,
  rigs, bake rig to keys, camera cuts.

## Stroke editing, NURBS, symmetry, outliner — `src/editor/edit/`, `src/editor/symmetry/`, `src/editor/outliner/`

* **Curve types.** `stroke.curve.type` is `'bezier'` or `'nurbs'`. A NURBS stroke stores
  `curve.nurbs = { degree (1|2|3|5), cvs (flat xyz), weights?, knots, closed, wrap? }` and keeps
  `curve.points` as its Bezier equivalent (exact for non-rational degree <= 3, refitted otherwise), so
  code that reads Bezier anchors keeps working. Always change curves through `withNurbs()` /
  `withBezier()` (`curves/nurbsStroke.ts`). Everything samples through one interface:
  `curveSampler(curve).sample(u) -> { position, tangent }` and `strokeArcTable(curve).resample(n)` (the bake
  uses it). Maths: `curves/nurbs.ts` (eval, knot insertion, exact Bezier<->NURBS, LSQ fit, edit points).
* **Resampling** (`curves/resample.ts`): reduce (Schneider refit to the raw recording, tolerance from a
  0..1 amount), smooth, even, adaptive, by time, restore raw; channel remapping helpers for cut/join
  (`sliceCurve1D`, `concatCurves1D`, `reverseCurve1D`). Channel curves live on normalised arc length and
  are never touched by reshaping. `stroke.rawReversed` marks a reversed stroke (raw is never modified).
* **Stroke operations** are pure functions in `editor/edit/ops.ts` (insert/delete point, cut, join,
  close/open, reverse, handle types `curve.pointTypes[]` = smooth|symmetric|corner, transforms with
  soft-selection weights, type conversion, resample). Commands: `editor/edit/commands.ts`
  (`replaceStrokes`, `insertStrokesAfter`, `setFieldOn`).
* **Edit tool** (`A`, `tools/edit.tool.ts` -> `edit/editTool.ts`): stroke/point level (F8), click/Shift/Ctrl,
  box or lasso, handles, NURBS CVs + edit-point mode, width handles at anchors, soft selection
  (`useEditState().soft`, Shift+B), and the shared gizmo bound to the selection (`edit/pointGizmo.ts`;
  W/E/R/Y switch its mode while the tool is active, D + click sets the pivot). Edit panel: resample
  preview (one gesture; Apply = one undo step, Cancel reverts), point ops, curve type.
* **Line Curves strip** (bottom panel): one CurveEditor lane per channel, freehand redraw, smooth/scale/
  offset/flip/invert, copy/paste, multi-stroke edit, re-run dynamics.
* **Groups.** Strokes join a group node through `stroke.group` (node id); groups nest by `node.parent`.
  One parent concept: a stroke's points stay in its surface's local space and the group carries it,
  `parent = W(group) x inverse(W(lca(group, surface))) x W(surface)` (`strokeParentMatrix` in
  `engine/scene/hierarchy.ts`; `EvaluatedScene.strokeParentWorld(stroke)` - use it instead of
  `worldMatrices.get(stroke.surface)`). Group transforms and keys therefore move their strokes; the gizmo
  works on groups like any node. Regroup / reparent keep world position (`setStrokeGroup`, `setParent`
  in `viewport3d/sceneCommands.ts`, used by the outliner drag and Ctrl+Shift+G).
* **Symmetry.** `stroke.symmetry` / `groupNode.symmetry` = effect stack (`engine/modifiers/symmetry.mod.ts`
  documents the shape). The modifier turns the stroke stack, then group stacks, into instance matrices
  (frame node = `symmetryFrame` node, default the stroke's surface). Copies are recomputed every frame
  by the bake cache (no re-bake when a frame moves), are picked as their source stroke, and may carry
  `seedOffset` / `hueShift` / `delay` on the matrix object (`CopyMatrix`; engine applies the seed).
  Live symmetry (`symmetry/live.ts`) gives new pen strokes the current stack inside the brush gesture, and
  draws the copies under the pen while drawing through `setLiveCopiesProvider` (`engine/engine.ts`: extra
  instance matrices for the live stroke). Fractional radial counts (`radialSteps`, keyable) make ceil(count)
  copies spaced 360/count with the last one fading (`CopyMatrix.fade`). Copies with `delay` or `fade` get
  their own parameter slot (`copyParamStroke`: reveal keys evaluated `delay` frames earlier; fade = constant
  reveal shape on opacity). Effects carry `forces: 'before' | 'after'` (`forcesAfterSymmetry(stroke, nodes)`):
  forces code reads it (see DECISIONS). Symmetrize option `wedge` keeps one radial wedge (`wedgePlanes`).
* **Outliner**: by layer / by surface tree (`outliner/model.ts`). Object fields: `name`, `tag` (colour),
  `locked`, `visible`. Document fields: `selectionSets: [{ name, ids }]`, `isolation: { hidden }`,
  `solo: { layer, hidden }` (restored by toggling off).

## Output: project files, renders, exports — `src/io/`, `src/editor/render/`, `server/`

* **Project package** (`io/package/`): `.pdraw` = stored zip with `project.json` (pretty JSON),
  `buffers/strokes-0001.bin` + `buffers/fields-0001.bin` (little-endian float32), `assets/` (original
  files), `thumbs/preview.png`. Moved to buffers: `stroke.curve.points` -> `{ buffer, offset, stride: 36,
  length, componentType: 'f32' }`, `stroke.raw` -> `{ buffer, offset, length, componentType, count, layout }`
  (no `data`), `stroke.normals`, and numeric arrays of >= 64 inside `doc.fields`. Assets lose `dataUrl` and
  get `file: 'assets/..'`. In memory everything stays inline (DECISIONS 3); `documentToPackage` /
  `packageToDocument` convert. To move another array into buffers: add it in `package/buffers.ts`
  (pack and unpack) and allow the reference form in the schema.
* **Schema**: `docs/schema/particle-drawing.schema.json` (draft 2020-12, permissive: unknown fields
  allowed everywhere). `io/schema.ts` validates project.json and .pdraw.json on open
  (`assertValidDocument`). Update the schema when you add a required field or change a shape.
* **Project files** (`io/projectFiles.ts`): Open / Save / Save As / New Version (`_v002`) / folder, with
  File System Access handles where available, downloads elsewhere. `.json` names save single-file JSON,
  anything else the package. Presets: `io/presets.ts` (`.pdpreset.json`: `{ format:
  'particle-drawing-preset', kind: brush|look|field|rig, data, curves, assets }`).
* **Exporters** (`exporters.io.ts`, `svg.ts`, `polyline.ts`, `usd.ts`): SVG (outlined variable width through
  the render camera) and SVG path import (`svgToStrokes`, used by Render > Import SVG paths), baked
  polylines JSON/CSV (`POLYLINE_COLUMNS`), USD `.usda` BasisCurves. glTF ribbons: not implemented.
* **Render pipeline** (`io/render/`): `settings.ts` (RenderSettings, frame lists, sizes, sample times,
  naming via `naming.ts` `{project}_{camera}_{pass}.{frame:05}.{ext}`; `fileRenderOptions` = the engine
  options of a file render: final, the PROJECT's accumulation passes (Quality panel; render motion blur
  multiplies them by the sub-frames), panel density / tessellation, nothing that disables depth effects,
  forces or bakes; `renderSummary` for the panel), `runner.ts` (per frame: tiles ->
  `renderFrame(time, { ...fileRenderOptions, target, view, camera })` -> readback ->
  `Accumulator` (linear float, `color.ts`) -> PNG 8/16 (worker, `png.ts`), JPG/WebP (canvas)),
  `sinks.ts` (helper / folder / zip), `webcodecs.ts` (MP4 via mp4-muxer + offline audio from
  `audio.ts`), `helperClient.ts`. Time = frame number (+ shutter offset), never the clock. Background off
  and per-layer passes override `settings.background` alpha / `layer.visible` synchronously around each
  `renderFrame` call (`withOverrides`). Extra engine options `densityScale`, `tessellation` are passed
  through (the engine keeps ink constant). A file render at the canvas size must equal the converged
  viewport through the render camera. **Viewport vs render check** (dev server, browser console; done for the
  render/viewport mismatch fix): build a scene (black background, white particle Look, planes at different
  depths, depth of field, passes 16, progressive viewport), then (1) call `engine.renderFrame(0, { view:
  identityView() })` until `stats.passes` = 16 and copy the canvas with `drawImage` in the same task,
  cropping the frame rect (`min(cw/W, ch/H) x FIT_MARGIN`); (2) `renderAccumulated(engine, doc, 0, { ...
  defaultRenderSettings(doc), resolution: 'custom', customWidth/Height: that rect, background: true },
  { background: true })` and at project size, or `runRender` with an in-memory sink `{ kind, label, write,
  finish, abort }`; (3) compare per-band mean luminance, ink area (> 0.1) and a gradient blur measure, plus
  the mean absolute difference of 96 x 54 downscales. Import app modules with the `?t=` URL the app uses (or
  restore `window.__pd` afterwards): a second copy of `editor/state/session.ts` replaces `__pd`.
* **Editor**: Render workspace panels `render` and `export` (`panels/render.panel.tsx` ->
  `editor/render/`), queue in `render/renderQueue.ts` (Zustand; pause/cancel via `JobControl`), Render menu
  in `actions/render.actions.ts`.
* **Local helper** (`server/helper.mjs`, `npm run helper -- --root <project folder> --port 7878 --ffmpeg
  <path>`): 127.0.0.1 only, loopback Host/Origin only, writes only under the root, names validated per
  segment, ffmpeg run as an argv array built by `src/io/ffmpeg.ts` (shared with the browser; Node type
  stripping). Routes: `GET /api/health`, `POST /api/frames?job&file`, `POST /api/video`,
  `GET|PUT /api/project?path`, `GET /api/projects`. The browser uses `localStorage['pd.helperUrl']`
  (default `http://127.0.0.1:7878`). **Pointing it at Forge later**: add these routes to Forge's server
  (frames -> `video.save_frame`-style writes into the project's renders folder, video -> `build_command`
  with an argv list instead of `shell=True`) and set `pd.helperUrl` to Forge's base URL.


* **Brush library** (`io/brushlib/`, `editor/brushlib/`, panel `brushLibrary.panel.tsx`, shelf at the top of the Brush
  panel, actions `brushLibrary.actions.ts`): `format.ts` (`.pdbrush` = preset v2.0: brush data, pen, wet, full Look +
  curves + embedded images, include options, tags; `buildPreset`, `presetFromAny` (also v1 files), `lookContentHash`,
  `planImport`), `library.ts` (`BrushLibrary` over a `KV` (IndexedDB `idb.ts`, `MemoryKV` in tests) + optional `Mirror`:
  `FolderMirror` over a `DirectoryLike` (`folder.ts`, `memoryDirectory()` for tests) or `HelperMirror`; `sync()` merges
  outside changes), `project.ts` (`planLook`: reuse a project Look with the same content hash, else add with fresh ids),
  `starters.ts` (built-ins, procedural dry-brush texture), `zip.ts`. Editor: `state.ts` (Zustand `useBrushLib`,
  `selectPreset`, `saveCurrent`, `importFiles`, `linkFolder`, `refresh`), `apply.ts` (capture / apply, modified check),
  `thumbs.ts` (offscreen engine thumbnails). Helper routes: `GET /api/brushes`, `GET|PUT|DELETE /api/brush?name=`.

## Forge link — `src/forge-node/`, `src/engine/passes/auxPasses.ts`, `src/core/exposed.ts`, `src/editor/forge/`

Full guide (install, pins, origins, limits): `docs/FORGE_LINK.md`.

* **GPU depth / stroke-id passes**: `engine.renderFrame(t, { aux: { depth?: GPUTextureView, id?: GPUTextureView,
  depthRange?: [near, far], onRange?(near, far) } })`. Views are **rgba8unorm**, the size of the frame's target (canvas
  or `target`); omit either one. Encoding (`passes/depthPack.ts`, tested, WGSL mirrors it): depth = linear view depth,
  `v = 1 - clamp((z - near) / (far - near))`, 16 bits as R (coarse, white = near) + G (fine), B = 255 covered / 0 empty,
  A = 255; id = 24-bit FNV-1a of the stroke id in RGB, A = 255 covered, all 0 empty (`idCode`, `strokeIdForCode`).
  Default range = the frame camera's near/far. Geometry: line-width capsules between baked samples of every pick
  candidate (bakes / image cache do not hide strokes), draw-on and dashes applied per sample on the CPU
  (`reveal/math.ts`), nearest wins via a depth24plus buffer; one extra submit. **For exports** (render/export agent):
  allocate two rgba8unorm textures with RENDER_ATTACHMENT | COPY_SRC per tile, pass their views as `aux`, read back
  with `gpu/readback.ts`, decode with `unpackDepth` (or keep the 16-bit value) instead of the CPU `depthImage` path.
* **Exposed parameters**: `doc.exposed: [{ name, target, path, min?, max? }]` (schema: `exposed`). Runtime values are
  held by the host, never stored: `withExposedOverrides(doc, { name: value })` returns the document the evaluator sees
  (that property's base set, its tracks and own driver entry removed, clamped; untouched objects shared);
  `changedIds(prev, next)` diffs by identity for `engine.invalidate`. Editor: key button menu (`drivers/DriverMenu.tsx`)
  Expose / Unexpose -> `editor/forge/exposeOps.ts` commands; Forge panel (`panels/forge.panel.tsx`) lists them.
* **Live link**: `forge-node/protocol.ts` (pure): `PatchBuilder` (editor) makes `snapshot` / `patch` messages
  (touched objects by id via `locate`, settings, top-level fields diffed by JSON), `LinkReceiver` + `applyPatch`
  (node) follow one session and version, answering gaps with `hello`. Channel `BroadcastChannel('particle-drawing')`;
  editor sender `editor/forge/liveLink.ts` (throttled 60 ms patches, 250 ms snapshots on structural/reset, off by
  default, localStorage `pd.forgeLink`).
* **Headless engine** (`forge-node/headless.ts`, bundle entry `engine.entry.ts`, `npm run build:forge` with
  `vite.forge.config.ts` -> `dist/forge/particle-drawing-engine.js`, one file; module workers are replaced by their
  same-thread fallbacks in that build): own canvases (colour = engine canvas, depth / id = rgba8unorm WebGPU contexts on
  the same device), `loadProject(url | bytes | json | object)`, `whenReady()`, synchronous `renderFrame(seconds |
  { frame }, { passes, camera, size, quality, accumulation, background, depthRange })` with `final: true`, no ghosts,
  no image cache. Render-only settings (camera by name -> a single camera cut, transparent background, quality) and
  exposed values are applied to a derived document; a stable working document object is updated in place and only
  changed ids are invalidated.
* **Forge node** `forge-node/particle_drawing.node.js` (plain JS, copied into the bundle folder): registers
  `input/particle_drawing`; see FORGE_LINK.md. Harness: `forge-node/harness/` served at `/forge-harness.html` by the
  dev-only plugin in `forge-node/harness/vitePlugin.ts`.

## Drawing tools — `src/editor/drawing/`

* **Brush hooks** (`drawing/brushHooks.ts`): features that need the pen stroke as it is drawn register
  `registerBrushHook({ id, begin?(info: { brush, surfaceId, seed }), sample?(s: PenSample, local: Vec3),
  liveColor?(): RGBA | null, finish?(stroke, samples) })` instead of editing `brush.tool.ts`. The brush calls
  `begin` at pointer-down (brush already in surface units), `sample` per accepted pen sample before
  `engine.live.append`, `liveColor` once at pointer-down (first non-null wins, colours the live stroke) and
  `finish` right before `AddStroke` inside the stroke's gesture (it may mutate the new stroke). Hook errors are
  caught and logged so a broken hook never loses a stroke.
* **Pen pipeline in the brush**: `penFilter.position()` (stabiliser off / light / heavy / pull-string) ->
  hit surface -> `penFilter.pressure()` (global calibration curve from Pen prefs, then pressure smoothing) ->
  hooks -> live stroke. Predicted tip: `predictedTip` (overlay only). Pen-up fit (Schneider + channel curves) is
  a pure job (`fitJob.ts`) run in `fit.worker.ts` through `fitClient.submitFit` (in order; inline for short
  strokes, when `Worker` is missing or the worker fails); the live stroke stays until the one undo step commits.
* **Eraser** (`K`, `tools/eraser.tool.ts` -> `drawing/eraserSession.ts`, maths in `drawing/erase.ts`): coverage
  is measured on `engine.strokeOutline(id)` (canvas px, baked samples evenly spaced so sample i is at
  u = i/(n-1)) against the swept capsule of each pointer move. Whole removes; cut uses `cutErase` (edit/ops
  `cutStroke` + `sliceCurve1D`, so channels keep their values on both pieces; the first piece keeps the id,
  closed strokes are opened at u = 0); soft keeps a per-stroke mask for the drag and writes only
  `channels.opacity` = original x (1 - strength x mask). One drag = one gesture. The pen's eraser end
  (`button 5` / `buttons & 32`) erases while the brush is active.
* **Eyedropper** (`I`): reads one texel by rendering the frame into an offscreen texture (`sampleView.ts`);
  Ctrl+click or the option takes the picked stroke's stored base colour.
* **Colour**: A = `brush.color`, B + recent colours = drawing prefs (`drawingState.ts`, localStorage),
  swatches = project data `settings.swatches: RGBA[]` (commands). Colour panel: hue wheel + triangle
  (`HueTriangle.tsx`, maths in `color.ts`), HSV/RGB/hex; `X` swaps A/B.
* **Shapes** (`U`): line / arc (drag chord, bend, click) / ellipse / rectangle as exact Bezier paths in
  surface-local space (`shapes.ts`); channels from synthetic pen samples with a pressure preset (even, taper,
  taper end, swell) through the brush dynamics. Gesture label "Draw shape" (live symmetry applies).
* **Touch** (`touchNav.ts`, called first by the Viewport): palm rejection (touch ignored for 700 ms after any pen
  event, hover included), one finger pans, two fingers pan + pinch zoom + twist rotate.
* **Reference and guides** (`reference.ts`, `overlays.ts`): `settings.reference = { asset, opacity, visible,
  offset }` with the image/video in `doc.assets`; drawn on the 2D overlay mapped onto the render gate, so it is
  never in renders or exports. Guides (grid, action/title safe, thirds) are prefs, View menu toggles.
* Panels: Colour, Tool (eraser / shape / eyedropper options), Reference, Pen prefs (calibration curve, press
  test, touch). Stabiliser and pressure smoothing rows sit in the Brush panel (`drawing/PenSettings.tsx`).

## Forces, echoes, vector fields, feedback — `src/engine/forces/`, `src/engine/feedback/`, `src/editor/forces/`

* **Forces are stateless displacements** `dp = F(p, t, params)`, summed (then Freeze holds the sum at its
  frame inside its region, Recall scales it down). Any frame evaluates directly. A force is a `force` node;
  every field is a registered property (`core/properties/force.props.ts`, owner `node:force`, numbers keyable).
* **Packed record** (`forces/record.ts`, 24 vec4 per force) drives both stages: CPU maths `forces/math.ts`
  (bake stage, unit-tested) and its line-for-line WGSL mirror `forces/forces.wgsl.ts` (particle stage). Add a
  kind = id in `FORCE_KINDS` (append only, ids are packed), params in `KIND_PARAMS`, a case in both files,
  props in `force.props.ts`, a test. Kinds needing other strokes' polylines (`followPath`, `attractShape`)
  are bake-stage only (`CPU_ONLY_KINDS`). `lattice`, `collide`, `audio` are documented no-ops.
* **Shader compile time** (`forces/forces.wgsl.ts`): the GPU compiler pastes a function into every place
  that calls it, so call sites multiply. Three rules keep the forces code at a few seconds instead of ~20 s
  on an integrated GPU: one `pdFbm` call (in the `pdNoiseVec` loop, for curl and simplex), one `pdNoiseVec`
  call (the noise branch loops once, or `steps` times for age-as-travel), one `pdForceSum` call (in the
  `pdForces` pass loop; Freeze is a later pass, not a second call). Adding a call site of any of these, or
  of a new large function, shows up directly in startup time, so time the compile after such a change
  (numbers in DECISIONS "Forces shader compile time").
* **Vector fields at the particle stage** (`forces/fieldGpu.ts`): when a `field` force reaches a stroke's
  dots, `force.mod.ts` packs its grids into the parameter buffer once per frame table (one grid block per
  field, shared by forces; grids over 128 cells a side are area-averaged down, the strokes stage keeps the
  full grid) plus a 1-slot field block (grid slots, sizes, surface matrices), and writes that block's slot
  into record float 78 of the GPU table. WGSL `pdFieldAt` mirrors `fieldBlockPoint` (tested against
  `makeFieldSampler`). The grids are shared slots, so the image cache hashes them; only scroll / rotation
  make the force time-dependent. Per-frame (provider) fields are packed at the stroke's time; a Freeze
  holding a provider field reads the current frame's grid at the dot stage.
* **Per frame** `prepareForces(doc, scene)` (memoised per scene) packs up to `MAX_FORCES` (32) enabled forces,
  resolves follow placement and CPU extras; `forcesForStroke(frame, es, nodes)` gives the strokes-stage and
  particle-stage lists for one stroke. **Reach** (spec "Global or local"): scene root = global; parented
  under a group/surface (first such ancestor) = that owner's strokes; `node.attach = { layer }` or
  `{ stroke }` = that layer / stroke (transform in the stroke's space); then `affects: { mode: all|include|
  exclude, ids }`; `effectsOff: [forceId | 'echo:<ownerId>']` on a stroke, group, surface or layer switches an
  inherited effect off; a carrier is not hit by its own following force; target override `forceTarget`
  (stroke > groups > surface > layer); bounds culling. The Effects panel lists what reaches a stroke.
* **Stages** (`modifiers/force.mod.ts`): strokes target displaces baked samples (world space through the
  model matrix, frames rebuilt); particles target runs `pdForces` per dot (`DotContext.model` was added for
  this). Stroke param block vec4 24 = [mask lo16, mask hi16, force table base slot, 1], 25-27 = age table;
  the force table is reserved in the param buffer through `registerParamExtension` (`reveal/table.ts`:
  `needsSlot`, `pack`, `table.reserve(n)`), strength pre-multiplied by the particle amount.
* **Age** (`forces/age.ts`): head-pass frame at 12 places, baked from the `reveal.head` track (no reveal =
  the drawing's start frame). Timing: origin 1, after drawn `smoothstep((age - delay) / rise)`, travel
  (flow kinds) = seconds travelled.
* **Follow** (`forces/follow.ts`): `follow = { stroke: id | 'brush', at, u, offset [t,s,n], orient, linger,
  whenHidden, strengthLink, radiusLink, includeCarrier }`; the force rides the carrier's head as a pure
  function of time. Brush forces follow `setLiveBrush()` (editor/forces/brushBind.ts, a `drawing/brushHooks`
  hook) and at pen-up the stroke gets its own instance plus head keys at the recorded pace.
* **Vector fields** (`forces/field.ts`): assets in `doc.fields` `{ kind: 'vectorField', w, h, surface, size,
  data (base64 Float32 xyz, row 0 = bottom) }`. **Per-frame fields** (fluid sim next wave):
  `registerFieldProvider({ id, frame(field, t, doc) => FieldGrid | null })` and set `field.provider = id`;
  `fieldGridAt(doc, field, t)` is what the field force samples, so a provider's grid can change every
  frame (must be a pure function of time, e.g. reading cached sim frames). Field paint tool `fieldPaint`
  (brushes in `paintField`), image import `decodeFieldImage`, comb from strokes `combFromPolylines`.
* **Echo** (`modifiers/echo.mod.ts`, props `echo.props.ts` on stroke / group / surface / layer): copies are
  appended to the evaluated scene by a **scene expander** (`sceneExpanders` in `engine/evaluate.ts`) as
  strokes `<id>~e<n>` with `__echo` (source, time, force iterations, over multipliers); copy k = stroke at
  `t - k*timeOffset`, forces iterated k*forceSteps more times (bake stage), transform^k on the model,
  head - k*revealOffset, over-curves on the baked samples. Copies pick as their source, multiply with
  symmetry and with outer echoes; 256 per stroke. Particle-stage forces are not iterated per copy, and
  copies' particle forces use the frame time. Bake to strokes: `forces/echoBake.ts`.
* **Feedback trails** (`feedback/feedback.ts`, layer props `feedback.*` in `forceFeedback.props.ts`):
  `FeedbackPass.step(encoder, layerId, frame, layerTexture, settings, warpGrid?)` computes
  `layer OVER warp(prev) * decay`; `planFeedback(last, frame, rangeStart, preRoll)` says when to restart
  (jumps, file renders); `forceWarpGrid()` projects forces to a screen offset grid (rg16float texture).
  **Not wired into renderFrame yet**: it needs the per-layer render targets (rendering wave). Wiring: after a
  layer with `feedbackSettings(layer)` renders into its target, run the planned steps and composite the
  returned texture instead of the layer texture.
* **Activity** (`core/effects/activity.ts`, props `activity.props.ts`, group "Active"): `enabled` (keyable, stepped),
  `activeStart` / `activeEnd` (inclusive frames, -1 = project start / end, follows the project length), `fadeIn` / `fadeOut`
  (frames, linear). `activityAt(readActivity(obj, owner, prefix), t, frames)` -> `{ factor, state, reason }`; applied in
  `prepareForces` (factor 0 = not prepared, else strength x factor), `sceneFluids` (fluid strength) and `feedbackSettings(layer, t,
  frames)` (decay). Editor model `editor/effects/effects.ts` (`effectEntries`, `effectStatus` with the reason, `setActivity`,
  `toggleEffectEnabled`), lanes `frames/EffectsLanes.tsx` (Frames tab, below the layers), `effects/StatusBadge.tsx`; the Dope
  sheet adds a closed "Effects reaching this stroke" row (`RowOptions.effectsFor`).
* **Time dependence for caches** (`tilecache/timeDependence.ts` `strokeTimeDependence`): the image cache run keys and bake image
  keys include the frame only when the picture changes with `F.time` by itself (Look grain / flipbooks, moving dashes, parameter
  extensions whose `timeDependent?(stroke)` says so; forces: `particleForcesTimeDependent` = a time term or a moving timing ramp).
  Everything else reaches the GPU through hashed data. A static force keeps strokes cacheable across frames.
* Editor: Forces panel (list, add by type, reach, settings, follow, fields), Effects panel, Echo panel,
  tools `force` (Shift+F: place, drag to move, Alt+drag radius, Bind To pick) and `fieldPaint` (Shift+V),
  Forces menu. Viewport guides via `paneOverlayHooks` (`viewport3d/overlay.ts`).

## Fluid — `src/engine/fluid/`, `src/engine/modifiers/fluid.mod.ts`, `src/editor/fluid/`, `src/io/sims.io.ts`

* **Node** `type: 'fluid'` (`core/nodes/fluid.node.ts`): `surface` (the plane), `center` [x, y] and `size` [W, H]
  (surface-local domain), `field` (id of its live velocity field), `sim` (cache metadata `SimMeta`, engine/fluid/cache.ts),
  settings in `core/properties/fluid.props.ts` (owner `node:fluid`; emitter strength, viscosity, vorticity, damping,
  buoyancy, force input, strength are keyable and sampled per frame during a run). Strokes are marked with
  `stroke.fluid = { role: 'emitter' | 'wall', direction: along|sideways|outward, source: width|pressure|constant, amount }`.
* **Reach** = the force rule, reusing `forceScope` / `reachOf` / `targetOverride` from `forces/prepare.ts` (`scene.ts`
  `fluidsForStroke`): parented under the plane (default) = strokes on that plane, root = global, `attach`, `affects`,
  `effectsOff`, `forceTarget`. Marked strokes are not carried unless `carryMarked`. The domain stays on `surface`
  whatever the reach.
* **Solver** (`solver.ts` CPU reference = `fluid.wgsl.ts` + `gpuSolver.ts` WebGPU, same kernels and order): staggered MAC
  grid in grid units (cells/s), per step body forces (emitter masks, scene forces sampled on a 24x24 grid when
  `forceInput` > 0, buoyancy on a smoke density) -> semi-Lagrangian RK2 advection (MacCormack option) -> implicit
  viscosity (20 Jacobi) -> vorticity confinement -> boundary/wall faces -> divergence -> Jacobi pressure (default 40,
  warm-started) -> projection -> damping -> smoke -> maps. Boundaries closed / open / wrap; wall cells fix their faces at 0.
  GPU: one storage buffer holding every grid, a 256-byte uniform block per dispatch (dynamic offset); fixed dispatch list,
  so a re-run is bit-identical on one machine (CPU too). `raster.ts` draws emitters / walls per frame from baked samples
  (width, drawn-on part only via the head-time table).
* **Cache** (`cache.ts`): per stored frame (start, start + step, ..., end) and cache cell, 6 half floats: velocity (u/s),
  forward displacement (where ink that started at the cell centre at `start` is now) and backward displacement (where
  the ink now at the cell centre was at `start`), units. `carry(sim, p, t, landed)` = `forward[t](backward[landed](p))`,
  frames interpolated. Run: `run.ts` `runSim(doc, nodeId, { gpu, onProgress, signal })` (pre-roll frames are simulated, not
  stored; maps reset at `start`); `planRun` gives grid sizes and the byte estimate. In memory: `simStore` (by `meta.id`).
* **Use** (`apply.ts`, modifier `fluid`, order 28 = after smear, before forces): strokes target displaces baked samples;
  particles target runs `pdFluid` per dot (`fluid.particle.wgsl.ts`) from the parameter buffer: stroke vec4 **31.w** =
  per-stroke slot ([block, timing, amount, falloff], [falloff width, W, H, t], head-time table), block = header (domain
  matrices, backward frame times) + forward map at t + backward maps of the stored frames the dots' landing times need
  (<= 16), resampled to `particleResolution` (64). Timing: present from the start, or after drawn (lands when the head
  passes, `forces/age.ts`). Any frame evaluates on its own (scrub, echoes, onion skin, accumulation).
* **Stale** (`stale.ts`): `meta.inputs` = signatures of solver settings (+ keys), domain, scene forces (if used) and each
  marked stroke (shape, channels, marking, reveal, keys, drawing span); `staleFrom` = start for settings/domain/forces,
  else the earliest drawing start of a changed stroke. The old cache keeps being used, flagged in panel and overlay.
* **Fields** (`provider.ts`): field provider `fluid` (a node's live velocity, `field.fluid = nodeId`; created with the node,
  used by the panel's Arrows / Streamlines preview through the forces field display) and `fluidSeq` (exported sequence:
  `frames` base64 per stored frame, `frameStart`, `frameStep`). Vectors = velocity / 100 (u/s).
* **Files** (`io/sims.io.ts`): `sims/<simId>.bin` = "PDSM", version, meta JSON, deflated u16 halfs. Package section via
  `registerPackageSection` (new, `io/package/pdraw.ts`: `write(doc, files)` / `read(files, doc)` around the package
  conversion); browser autosave keeps the bins in OPFS `sims/` and loads them on demand (`setSimLoader`). Single-file
  `.pdraw.json` saves carry the metadata only.
* **Editor**: Fluid panel (`panels/fluid.panel.tsx` -> `fluid/FluidPanel.tsx`), Forces menu > fluid actions
  (`actions/fluid.actions.ts`), overlay hook `fluid/overlay.ts` (domain, stale label, emitters orange with direction
  ticks, walls red dashed), `FluidTag` in outliner rows and the Effects list (which also lists fluids reaching a stroke).

## Audio, drivers, expressions — `src/core/audio/`, `src/core/drivers/`, `src/core/expr/`, `src/editor/audio/`, `src/editor/drivers/`

* **Audio model** (`core/audio/model.ts`): `settings.audio[]` tracks `{ id, name, volume, muted?, solo?, clips, band?, signals? }`,
  clips `{ id, asset, start (frame), in (s), length (s), gain?, fadeIn?, fadeOut? }`. Pure edits: `trimClip`, `slipClip`,
  `splitClip`, `duplicateClip`, `setFade`, `snapFrame` / `snapCandidates`; `clipsOf(track)` reads legacy single-sound tracks.
  Track volume is keyable at `settings` path `audioVolume.<trackId>` (`trackVolumeAt`).
* **Decoded samples** (`core/audio/pcm.ts`): `setDecodedAudio(assetId, { sampleRate, channels })` / `decodedAudio(id)`. The
  editor decodes every used sound on load and change (`editor/audio/setup.ts`, `frames/audio.ts decodeAsset`); file renders
  decode in `io/render/audio.ts`. Anything needing samples reads this registry (no Web Audio in core).
* **Mixdown** (`core/audio/mix.ts`): `renderAudioMix(doc, { first, last }, { sampleRate? }) -> { sampleRate, channels } | null`
  (clips, fades, gain, keyed volume, mute / solo), `encodeWav16(mix)`. The video export calls it through `renderAudio`
  (`io/render/audio.ts`); Render > Mix audio to WAV downloads it. With `settings.strokeSound` on, full mixes also
  include stroke sound (see "Stroke sound").
* **Signals** (`core/audio/signals.ts`): `signalAt(doc, trackIdOrName, 'level'|'low'|'mid'|'high'|'band'|'beat', frame)` -> 0..1,
  analysed from the samples per frame, then gain / threshold / attack / release from `track.signals[signal]`; cached per track
  and recomputed when clips, band, fps or samples change. Brush dynamics input `audio`: `brush.audio = { track, signal, from, to }`
  (seconds laid from stroke start to end, `core/audio/brushInput.ts`, document from `setAudioDocumentProvider`).
* **Drivers** (`core/drivers/`): a property's final value = base (keyed at t, else stored, else registry default) through its
  stack. Types audio / noise / wave / random / link / index / expression (`types.ts`, defaults in `createDriver`). Step:
  `v + amount * (combine(mode, v, s) - v)`. `driverGraph(doc)`: nodes `target|path` (members entries expand to each inheriting
  stroke), edges from Link sources and prop() references, `order` (sources first), `cycles` (key -> "Loop: A -> B -> A"),
  `dependents(keys)`; cached per signature. `evaluateDrivers(doc, t, { baseAt })` -> `{ values, errors }`;
  `drivenValueAt(doc, target, path, t)` -> `{ value, error }`; `isDriven`. Paths `channels.<name>` give a Curve1D sampled at 33
  points with `u`. `stroke.channelMul.*` / `channelOffset.hue` (props in `drivers.props.ts`) scale the evaluated channels.
  **Engine hook**: `evaluateScene` runs `applyDriverStacks` after tracks + pending overrides and before group reveal; driven
  stroke paths are added to the bake fingerprint (`engine/bake/bakeKey.ts`).
* **Expressions** (`core/expr/`): `parseExpression` (hand-written tokenizer + recursive descent, no eval / Function, no member
  access, depth and length limits), `evaluateExpression(src, env)`, `expressionError(src)`, `checkExpression`; names and
  functions are the spec table (`EXPR_VARIABLES`, `EXPR_FUNCTIONS`). References are stored as `@id`:
  `toStoredExpression(display, resolve)` / `toDisplayExpression(stored, nameOf)`; `expressionReferences` lists literal
  prop()/audio() references (graph edges). Add a function: an entry in `MATH` (pure) or `WORLD` + a case in `evalExpr` and a
  hook on `ExprEnv` filled in `core/drivers/evaluate.ts`.
* **Editor**: Timeline tab **Audio** (`editor/audio/AudioTimeline.tsx`; ops with undo in `editor/audio/ops.ts`, `editAudio(label,
  fn, mergeKey)` snapshots `settings.audio`). Key button (`keys/KeyButton.tsx`) shows `ƒ` when driven; right-click / Alt-click
  opens `drivers/DriverMenu.tsx`. Drivers panel (`drivers/DriversPanel.tsx`, focus in `useDriverUi`). Driver commands in
  `drivers/ops.ts` (`addDriver`, `patchDriver`, `setExpression`, `linkProperties`, `bakeToKeys`, `editDrivers(label, fn)`).
  `PropertyList` rows: `= formula` in number fields (`NumberField` props `expression` / `onExpression`), labels draggable for
  Link (`drivers/fieldSupport.tsx PropLabel`), errors under the field (`DriverRowNote`). Curves tab draws the driven result
  as a lighter curve over keyed tracks.

## Imported meshes — `src/engine/scene/mesh/`, `src/engine/meshdraw/`, `src/editor/mesh/`, `src/io/gltf.io.ts`

* **Node**: a `surface` node with `shape: 'mesh'` and `mesh = { asset, file, center, unitScale }` (`core/nodes/meshSurface.node.ts`);
  mesh-local = (file space - center) * unitScale. Fields `meshOffset`, `meshDisplay` (flat|wire|texture|hidden), `meshColor`,
  `meshBlocker`, `meshRender`, `meshAnim.{clip, offset, speed, loop}` (props owner `meshSurface`, Mesh panel). `shapeFor`
  returns `MeshShape` (`scene/mesh/shape.ts`) for 'mesh', so every surface code path works.
* **Runtime** (`scene/mesh/store.ts`): `syncMeshes(doc)` parses assets (`gltf.ts`, `obj.ts`) and builds the BVH (`bvh.ts`,
  `bvh.worker.ts`; flat arrays, binned SAH, ray / closest point / refit). `meshRuntime(node)`, `meshPoseAt(rt, node, frame,
  fps)` (CPU node animation, morphs, skinning in `pose.ts`, cached). File renders should `await syncMeshes(doc)` first.
* **Strokes** are stored in rest-pose mesh-local space. Modifier `meshBind` (order 2) binds baked samples to triangles
  (`binding.ts`, barycentrics + offset in the triangle frame, cached) and moves them with the pose; static meshes only get
  normals. The brush hook converts strokes drawn on a posed frame to rest space (`editor/mesh/rebind.ts`).
* **Display** (`meshdraw/meshDraw.ts`): engine `drawLayers` runs it after the background (own depth). **Blockers**: engine
  renders the blockers' depth per frame and attaches it read-only to stroke passes; `gpu/records.ts passDepth` makes every
  `PipelineSet` pick a depth-testing variant. Image cache and bakes are off while a blocker exists.

## Tweens, morphs, blends — `src/core/tween/`, `src/curves/tween*.ts`, `src/engine/tween/`, `src/editor/tween/`
* Data: `layer.tween = { enabled, missing?: fade|grow|reveal, step?, matchCorners?, lookMode?: switch|blend,
  keys?: { [drawingId]: { in?, out?, inSpeed?, outSpeed? } }, segments?: { [firstKeyDrawingId]: { off?, timing?: Curve1D,
  arc?: { pivot } } }, pairs?: { [firstKeyDrawingId]: [aId|null, bId|null, reverse?][] } }`; `drawing.tweenBaked` marks
  baked in-betweens (not keys). `stroke.morph = { value (keyable, morph.props.ts), targets: [{ curve, channels, color,
  dotWidth?, reverse? }] }`.
* Maths: `curves/tweenTiming.ts` (key types, `interpolateSegment`), `curves/tweenMatch.ts` (`ParamMap`, `matchShapes`),
  `core/tween/blend.ts` (`blendSegment` over a 4-node chain, `blendTwo`), `core/tween/evaluate.ts` (`tweenSegmentAt`,
  `evaluateLayerTween`, `applyMorph`), `core/tween/pairs.ts`.
* Engine: `engine/tween/expand.ts` is a scene expander (registered first via `modifiers/tween.mod.ts`): morphs replace
  their stroke's copy; on a tweened layer between keys the layer's strokes become in-betweens `<id>~tw` with
  `__tween` info and `__bakeKey`. `BakeCache` appends `stroke.__bakeKey` to the fingerprint (any computed stroke can use
  it). `EvaluatedScene` gained optional `layers`, `strokeById`, `strokeModel(stroke)`.
* Editor: pure edits `editor/tween/model.ts` (tested), undoable wrappers `editor/tween/ops.ts` (TimelineCommand),
  Frames decorations `editor/tween/framesDecor.tsx` through the new `editor/frames/extensions.ts` hooks (`rowPainters`,
  `layerHeaderExtras`, `cellDownHandlers`), `frames/ops.ts setDrawOnTweenHook` (drawing on an in-between makes a key),
  Tween panel `panels/tween.panel.tsx`, pairs tool `tools/tweenPairs.tool.ts`, morph / blend `editor/tween/strokeOps.tsx`,
  actions `actions/tween.actions.ts`.

## Shape keys — `src/core/tween/shapeKeys.ts`, `src/editor/shapekeys/`
* Data: a track `{ target: strokeId, path: 'shape', keys: ShapeKeyframe[] }`; a key is a `Keyframe` (`v` unused) with
  `shape = { curve, channels?, color?, dotWidth?, pins? }` (stroke-local) and optional `timing` (Curve1D progress remap of
  the segment it starts). Types: keyframe `in`/`out` (smooth = missing/auto/autoClamped, linear, flat, stepped = hold,
  free = custom, speed in `inSlope`/`outSlope`): `shapeKeySide`, `setShapeKeyType`. See DECISIONS 2026-12-03.
* Maths: `evaluateShapeKeys(owner, keys, time, base)` (tween timing `interpolateSegment` per number; common topology via
  `unifyBezier` / `alignAnchors`; per-point key lists for partial keys; holds outside the range; exact on whole keys),
  `applyShapeKeys(stroke, track, time, pending?)` (copy with `__bakeKey` = `shapeHash`, `__shapeRange`),
  `shapeKeysTimeDependent`, `shapeRangeActive`. Prepared topology is cached per track object + key signature.
* Engine: `applyTracks` skips `shape` tracks; `evaluateScene` runs `applyShapeTracks` after tracks + pending overrides
  (the editor's pending shape arrives as the override path `shape`) and before drivers. Bake cache: `__bakeKey`.
  `strokeTimeDependence({ ..., time })` adds the reason "shape keys" strictly inside `__shapeRange`; outside it the held
  shape keeps its bake and cached image.
* Editor: `viewStroke(s)` / `viewStrokeOf(id)` = the stroke at the current frame (pending included): the Edit tool,
  point gizmo, Edit panel point ops, resample and the Line Curves panel read through it, and write through
  `commitStrokeEdits(next, label)` (plain replace without shape keys; on a key's frame: that key; auto key: a new key;
  else `PendingShapeCommand`, pending key `${id}|shape`, dropped on frame change by `keys/keying.ts`).
  `ShapeTrackCommand(label, strokeId, fn)` edits one shape track undoably. Ops: `keyShapeSelected`, `deleteShapeKey`,
  `removeAllShapeKeys`, `updateKeyFromCurrent`, `setShapeKeyTypes`, `cycleShapeKeyTypeOp`; prefs `useShapeKeyPrefs`
  (`includeChannels`, `selectedOnly`, localStorage). UI `ShapeKeysSection` (Edit panel; compact in Tween panel), actions
  `actions/shapeKeys.actions.ts`. Dope sheet row "Shape" (`keys/model.ts describePath`); `keys/ops.ts` value tools skip it.
  Curves tab: graphed as timing by `keys/curveData.ts` (`shapeProgress` = key index over time, `shapeKeyHandleSlope`,
  `setShapeKeySlope` -> custom speed); `graphCurves` / `valueRange` also feed value tracks and the value-axis framing.

## Help — `docs/help/`, `src/editor/help/`, `scripts/help-*.mjs`
* Pages: `docs/help/**/*.md` (contents order in `src/editor/help/toc.ts`; files starting with `_` are not pages).
  Reference syntax `[[kind:…]]` (see `markup.ts`), validated by `helpDocs.test.ts` against `buildInventory()`
  (`inventory.node.ts`, Node only). When you add or rename a menu item, tool, panel control or property that the help
  names, the test tells you which page to fix; then run `npm run help:build` to refresh the generated reference
  (`referenceGen.ts`, notes in `docs/help/reference/_notes.md`) and the one-file export (`bundle.ts` -> `docs/help/dist/`).
* App: `HelpWindow.tsx` (contents, search `docs.ts`, renderer `render.ts`), `state.ts` (`openHelp(path, anchor)`,
  `openPanelHelp(panelId)` used by the `?` on dock tab rows), actions in `src/editor/actions/helpDocs.actions.ts`.

## Simple mode — `src/core/simpleMode.ts`, `src/editor/simple/`
* One document setting, `settings.simpleMode` (boolean, `settings.props.ts`, not keyable, undoable, saved with the file).
  `isSimpleMode(settings)`. While on, dynamic features are skipped; nothing in the document changes.
* Engine, cheapest correct point per feature: `evaluateScene` sets `scene.simple` and itself skips drivers
  (`applyDriverStacks`, static `channelMul` stays), group reveal, strips `reveal` from evaluated strokes (shallow copy,
  fully drawn), holds moving grain (`grain.mode` -> hold) and ribbon `uScroll`, and turns off `accumulation.passes /
  viewport / spreadShutter` and `depth.enabled` in the evaluated settings. Scene expanders check `scene.simple`
  (echo copies, tween in-betweens; morph targets stay). `StrokeModifier.dynamic` / `ParamExtension.dynamic`
  (forces, fluid, smear, bleed, depthfx, echo) are filtered by `activeModifiers(simple)` (bake cache, live stroke) and
  `activeParamExtensions(simple)` (parameter table via `StrokeParamTable.isSimple`, image-cache hashes, time dependence),
  so their cost disappears and static strokes cache. The bake fingerprint gets `|simple` (toggling re-bakes once);
  `renderFrame` forces one pass even with an explicit accumulation override; feedback trails are skipped; symmetry
  copies keep their fade but not their draw-on delay. File renders (`io/render/settings.ts fileRenderOptions`) follow it.
* Editor: `ActionDef.dynamic`, `PanelDef.dynamic`, `ToolDef.dynamic`, `PropertyDef.dynamic` (`markDynamic(feature, defs,
  only?)` in *.props.ts) name a `DynamicFeature`. The shell filters with `shownNow(item, simple)` (MenuBar, keyboard
  shortcuts, DockArea, ToolStrip, PropertyList, MultiPropertyList); unflagged registrations are always shown. The keymap
  editor, help search and the help inventory list everything. `ActionDef.checked(ctx)` draws a menu check mark.
  Switch: View > Simple mode (Alt+M, `actions/simple.actions.ts`, `toggleSimpleMode`), status-strip badge
  (`SimpleModeBadge`); a hidden active tool falls back to the brush (`docStore` subscription in `simple/simpleMode.ts`).
  **A new dynamic feature** = add `dynamic: '<feature>'` to its modifier / extension / expander check, actions, panel,
  tool and properties (extend `DynamicFeature` if needed).

## Fills — `src/core/fill.ts`, `src/curves/fillTriangulate.ts`, `src/engine/fill/`, `src/editor/fill/`
- Model: a stroke with `kind: 'fill'` and `fill: { boundaries, order, rule }` (`core/fill.ts`: `isFill`, `createFillStroke`,
  `orderFills`, `remapFillBoundaries`, `sceneBoundaryId` for computed copies). Schema: `stroke.fill` in
  `docs/schema/particle-drawing.schema.json`.
- Order: `engine/fill/order.ts` registers a scene expander (tagged `__pdFillOrder`, HMR-safe) that moves each fill next to
  its first / last boundary; imported by `engine/modifiers/fill.mod.ts` so registry discovery loads it.
- Bake: `BakeCache.get` routes fills to `getFill` (`engine/bake/cache.ts`): resolves boundary entries in the same
  scene, fingerprints them, and calls `bakeFill` (`engine/fill/bakeFill.ts`): rings from baked samples (world space of
  the fill), `triangulateFill`, then samples: 3 per triangle (pos, plane uv in S_TAN.xy, basis in S_SIDE, normal,
  colour, cumulative area in S_ARC), then 2 per outline segment (S_SIDE = outward direction) for the AA fringe.
  Every sample's S_WIDTH holds the triangle sample count (`fillTriangleSamples`); `baked.length` = area; `rings` are
  kept for picking / outline display.
- Draw: `engine/styles/fill.style.ts` (style id `fill`). Runs per draw group: `tri` (vsTri / fsTri: solid or texture via
  the ribbon texture array), `edge` (vsEdge: 1 px quads fading out), `dot` (scattered particles from
  `engine/fill/scatter.ts`, cached per stroke + params, invalidated by bake version). `engine.ts` lets fills draw only
  fill styles (`engine/fill/styles.ts`) and picks them by area (`pick.ts` `area` / `rings`).
- Editor: commands in `editor/fill/ops.ts` (fill selection, add as hole, remove from fill, remove fill, bucket fill,
  prefs `pd.fill.v1`), menu `editor/actions/fill.actions.ts` (Stroke menu), tool `editor/tools/fill.tool.ts` (G),
  panel `editor/panels/fill.panel.tsx`, brush hook `editor/fill/brushFill.ts`, screen-space containment
  `editor/fill/bucket.ts`. Delete removes fills whose outlines all go (`withOrphanedFills`); paste / duplicate remap
  boundaries; the eraser and point-edit operations skip fills.

## Stroke sound — `src/core/sound/`, `src/engine/sound/`
- Switch: `settings.strokeSound` (boolean, `settings.props.ts`, default off; `isStrokeSoundOn(settings)`). Off = nothing is
  generated or mixed; `renderAudioMix` output is byte-identical to before. Master bus `settings.soundFx = { master, maxGrains,
  echo: { time, feedback, tone, pingPong, level }, reverb: { size, damping, width, level } }` (`soundFxOf`, props owner
  `soundFx` in `strokeSound.props.ts`: paths relative to settings, own owner so the Inspector's settings list does not show
  them while the feature is off).
- Model (`core/sound/model.ts`): a Look style `{ type: 'sound', source: synth|sample, wave: sine|saw|noise|pluck, asset, level,
  note, pitchRange, quantize, attack, sustainMode: seconds|infinite, sustain, release, density, grainLength, grainShape, points,
  scanRate, scanJitter, spread, panWidth, tone, sampleStart, sampleRange, echoSend, reverbSend, map }`, `map[target] = { input,
  amount }` (`SOUND_TARGETS` x `SOUND_INPUTS`). `resolveSoundStyle` fills defaults (`DEFAULT_SOUND_STYLE`, also the registry
  defaults of owner `style:sound`, `soundStyle.props.ts`). Presets as data: `core/sound/presets.ts` (`listSoundPresets`,
  `soundStyleFromPreset(id)`). The renderer skips `sound` styles silently (`Engine.styleUsable`).
- Mapping (`core/sound/grains.ts`, shared by both generators): inputs 0..1 -> `applySoundMap` -> `makeGrainEvent`;
  `strokeEnvelope(t, appear, gone, style)`; input normalisers.
- Generator (`engine/sound/generate.ts` `StrokeSoundGenerator(doc, opts)`): evaluated strokes (`evaluateScene`, Look via
  `engine/lookResolve.ts resolveStrokeLook`, shared with the renderer), 8..32 points per stroke (`strokeSamples.ts`), grains per
  frame, release of strokes that left (found where layer drawings change), budget `maxGrains` (quietest dropped), seeded per
  stroke seed + id + frame + style index. Cached per frame for playback / scrubbing: `engine/sound/cache.ts soundEventsAt(doc,
  frame, revision)`, `soundEventsForSpan`. Live pen input: `core/sound/live.ts LiveSoundGenerator`.
- DSP (`core/sound/dsp/`, no imports outside the folder, worklet-ready): `SoundEngine` (event queue on an absolute sample clock,
  pooled `Voice`s, `process(outL, outR, n)`), sources in `voice.ts`, `Echo` / `Reverb` (Freeverb) in `effects.ts`, `SoundEvent`
  / `SoundFxParams` in `events.ts`.
- Mixdown: `engine/sound/mixdown.ts renderStrokeSound` runs generator + `SoundEngine` frame by frame (4 s pre-roll) and registers
  itself through `core/sound/mixHook.ts` (core cannot import the engine); `renderAudioMix` adds it for full mixes only
  (`MixOptions.strokeSound`, default: no `tracks` / `ignoreMute` / `ignoreVolume`), so signal analysis never hears strokes.
  `io/render/audio.ts renderAudio` imports the mixdown, decodes sound-style assets and returns audio when only strokes sound.

## Stroke sound playback — `src/editor/sound/`
- `strokeSound.worklet.ts`: an AudioWorkletProcessor (`pd-stroke-sound`) wrapping the same `SoundEngine` as the mixdown,
  loaded through Vite's `?worker&url` (bundled with its imports, dev and build). Messages (`protocol.ts`): `seek`, `events`,
  `clear`, `reset`, `fx`, `sample`, `removeSample`, `meter`; applied in order at the start of the next block. Idle (no
  voices, nothing scheduled, tails gone): silent output and the clock just moves on.
- Clock: a `seek` says "timeline second `time` is at AudioContext time `ctxTime`"; the worklet seeks to
  `time + (currentTime - ctxTime)`, so engine time = ctx time + offset (`EngineClock`), the same mapping the clips use.
- `player.ts` (main thread, the editor's AudioContext from `frames/audio.ts`): `strokeSoundPlayFrom(frame, hi, keepTails)`,
  `strokeSoundPump()` (each animation frame: `FrameScheduler` posts `soundEventsAt(doc, f, revision)` for frames up to
  0.2 s ahead of the audio clock, never past the range end), `strokeSoundStop()`, `strokeSoundScrub(frame)` (one frame's
  grains; the next scrub cuts the voices, tails ring). `frames/playback.ts` calls them next to `playAudioFrom` /
  `stopAudio`, so stroke sound is heard exactly when clips are (real time, forward); loop wraps and jumps while playing
  keep the effect tails. Document edits during playback clear and resend the frames not yet started; `settings.soundFx`
  changes post `fx`; sound-style samples (decoded by `decodeAllAudio` while the setting is on) are sent when decoded.
  Inert until needed: no worklet and no AudioContext use while the setting is off or no Look has a sound style; the
  worklet is created on the first play / scrub / pen down (user gesture paths). Debug: `setStrokeSoundMeter(true)` (or
  localStorage `pd.strokeSound.meter` = `1`), `strokeSoundStats()`, `window.pdStrokeSound` in dev.
- `drawingSound.ts`: brush pen samples (canvas px -> frame px, filtered pressure, tilt, event time) through one
  `LiveSoundGenerator` per enabled sound style of the brush's Look, timed from pen down on the engine clock + 30 ms;
  after pen up the last position keeps feeding the generators until the release is over. Preference `drawingSound`
  (drawing prefs, Brush panel "Sound while drawing", shown while stroke sound is on). The brush tool checks once at pen
  down; when nothing sounds, every pointer sample costs one boolean test.
- The image cache's Look hash (`engine.ts lookHash`) reads `lookResolve.ts lookRenderJson`, which replaces sound styles
  by a placeholder: editing a sound parameter does not re-render cached stroke images.

## Comps and clips — `src/core/comps/`, `src/engine/comps/`

A project holds several timelines ("comps", like After Effects precomps). A comp can be placed in another
comp as a **clip** on a **comp layer**. Stage 1 is the data model, the pure functions and the commands;
stage 2 (the engine, "Drawing clips" below) draws clips in both modes. The editor UI is described in "Comps editor" at the end.

### Model (`core/types.ts`, `core/comps/model.ts`)

* `doc.comps: Comp[]` lists every comp in user order; `doc.openComp` is the one open in the editor and
  `doc.mainComp` the one a "render main comp" / Forge should use (default the first). **The open comp's
  content is the document's top level** (`doc.layers`, `doc.nodes`, `doc.strokes`, `doc.settings.frames` ...),
  exactly as before comps existed; its entry in `doc.comps` holds only `id` and `name`. A closed comp's entry
  holds its content: `COMP_CONTENT_KEYS` (`nodes, layers, strokes, tracks, drivers, fields, bakes, animateOn,
  selectionSets, isolation, solo`) and `settings` with only `COMP_SETTINGS_KEYS` (`frames, width, height,
  background, startNumber, rangeIn, rangeOut, markers, audio, cameraCuts, reference`).
* **Shared by all comps**: `looks, curves, assets, buffers, exposed`, every other setting (`fps`, `seed`,
  `defaultLook`, render / accumulation / depth settings, project `name`) and unknown top-level fields.
  Tracks belong to the comp they were keyed in, also tracks on shared Looks and on `settings`.
* A comp has its own nodes, so its own render camera (first camera / `cameraCuts`) and Home Plane.
* **Comp layer** `{ kind: 'comp', clips: Clip[], drawings: [] }`. Clips on one layer are sorted by `start`
  and never overlap (like drawings), so a comp layer shows at most one clip per frame; several copies at
  the same time need several comp layers.
* **Clip** (`Clip` in `types.ts`, props `core/properties/clip.props.ts`, owner `clip`): `id, comp, start,
  length` (parent frames), `srcIn` (lowest inner frame of the source window), `speed` (negative = reversed,
  as is `reverse: true`; the two flip each other), `loop` (none | hold | loop | pingpong, over the inner
  comp's frames), `freeze` + `freezeFrame`, `remap` + `remapTime` (keyable inner time), `transform`,
  `anchor`, `opacity`, `mode` ('scene' | 'render'), `visible`, optional `parent` (a node of the parent comp).
* Clips are found by id (`core/lookup.ts` indexes comp layers' clips as `collection: 'clips'` with their
  `layer`), so `setProperty`, `setKey`, tracks, drivers, exposed pins and the inspector work on them like on
  any object. Keys on a clip are in parent frames; moving a clip moves its keys.
* **Views**: `compView(doc, id)` returns a read-only document-shaped object for any comp (its content, its
  timeline settings over the shared settings, the same shared arrays). For the open comp it is `doc` itself.
  `rootDocument(view)` gives the project back, `viewedCompId(view)` the comp; graph functions accept views.
  A view is a new object per call (lookup indexes are per object: build one view per evaluation, not per call).
  Never mutate a view; commands run on the project document.
* **Switching** the open comp: `openCompIn(doc, id)` moves references (no copies) between the top level and
  the entries, `doc.settings` stays the same object. The `switchComp(id)` command wraps it, is a normal undo
  step and reports `reset` (`Touched.reset` -> `DocChange.reset`): the engine reloads (`setDocument`), the
  selection and active layer clear, as for a new document. History stays linear: an edit made in comp B is
  undone only after the switch away from B was undone, so every command meets the comp it was made in.
* Format 1.1 (`core/serialize.ts`): a 1.0 file loads as one comp named Main, open and main; `normalizeDocument`
  repairs the header (`openComp` / `mainComp` valid) and fills closed comps' arrays and timeline settings.
  `createDocument()` makes the header. Schema: `comps`, `openComp`, `mainComp`, `$defs/comp`, `$defs/clip`.
  The `.pdraw` package moves only the open comp's stroke arrays to buffers; closed comps stay inline.

### Pure functions (tested: `core/comps/comps.test.ts`, `engine/comps/clips.test.ts`)

* Time (`core/comps/time.ts`): `clipInnerTime(evaluatedClip, t, innerFrames)` = freeze -> `freezeFrame`, remap
  -> `remapTime`, else forward `srcIn + (t - start) * |speed|` / reversed `srcIn + (length - 1 - (t - start)) *
  |speed|` (the mirror on whole frames), then `wrapInnerTime` by the loop mode. `clipActiveAt`, `clipAt(layer, t)`,
  `clipLinearTime`, `clipReversed`, `clipSourceSpan`.
* Graph (`core/comps/graph.ts`): `listComps`, `compClips`, `compUses`, `compUsesDeep`, `canPlaceComp(doc, parent,
  child)` (no self, no cycle), `compUsers`, `canDeleteComp`, `compsInDependencyOrder` (inner comps first),
  `MAX_COMP_DEPTH`. Model helpers: `findComp`, `compSettings`, `compFrames`, `compLayers`, `isCompLayer`,
  `layerClips`, `createClip`, `createCompLayer`, `clipRangeFree`, `ensureComps`.
* Ids (`core/comps/refs.ts`): `collectIds`, `referencedIds`, `remapIds`, `freshIdMap`: ids are
  `<prefix><10 base36>`, so any string equal to an id is a reference to it, also in fields this build does not know.
* Evaluation: `evaluateScene` fills `scene.clips: EvaluatedClip[]` (`engine/comps/clips.ts evaluateClips`): per
  visible comp layer, bottom first, the active clip with its keyed values (`clip`), `layerIndex`, `compId`,
  `innerTime`, `matrix` (parent world <- inner world = W(parent) x T x R x S x translate(-anchor), float64),
  `opacity` (clip x comp layer) and `mode`. `evaluateComp(doc, compId, t)` = `evaluateScene(compView(doc, compId), t)`.

### Commands (`core/comps/commands.ts`, ops in `core/comps/ops.ts`)

`newComp(opts)`, `duplicateComp(id, name?)` (every id inside is new, references follow), `renameComp`,
`deleteComp(id, { removeClips })` (not the open or last comp; a used comp only with `removeClips`, which
deletes its clips and their keys everywhere), `switchComp(id)`, `setMainComp(id)`; on the open comp:
`addClip({ comp, start, length?, layerId?, fields? })` (new comp layer when `layerId` is not a comp layer or the
range is taken; refuses cycles), `moveClip(id, start, { layerId? })` (keys follow; refuses overlaps, use
`nearestFreeStart` while dragging; same clip = merged inside a gesture), `trimClip(id, 'start' | 'end', frame)`
(content stays put; clamped), `stretchClip(id, length)`, `setClipSpeed(id, speed)` (both keep the source span),
`splitClip(id, frame)`, `duplicateClip(id, start?)`, `deleteClips(ids)`, `setClipRemap(id, on)` (on makes two
linear keys reproducing the current timing), `precompose(layerIds, { name?, mode? })`. Each returns a command
whose `result` holds what was made after `docStore.execute(cmd)`. Invalid input throws `CompOpError` before
anything changes. `compEdit(label, edit, mergeKey?)` makes a new one: it snapshots array membership (comp
content arrays, `doc.comps`, entries' arrays, comp layers' `clips`), so edits must be **copy-on-write for
objects** (replace a clip / track / comp entry, never change its fields).

**Precompose** moves the layers (and their drawings / clips), their strokes (copied when a staying layer
lists them too), the nodes only they refer to (followed through node references; nodes something staying
refers to are copied with new ids, e.g. the Home Plane) and the tracks / driver entries / bake records of
what moved (copied for copied nodes). Render cameras are copied, so the new comp shoots the same shot. The
comp layer takes the lowest moved layer's place and holds one clip: start 0, the parent's length, speed 1,
identity placement. The picture is the same in 'scene' mode if the moved layers were adjacent (tested:
clip matrix x inner model = old model). Not carried over: forces attached to a moved layer or stroke by id
(they stay in the parent, pointing at ids that left), fills whose boundaries stay behind, `animateOn`
records, selection sets, audio and markers.

### Drawing clips (engine, stage 2) — `engine/comps/expand.ts`, `instances.ts`, `engine.ts`

**Expansion.** `engine.ts evalScene` runs `expandClips(scene, doc, { views })` after `evaluateScene` (not
inside it: echo's re-entry guard and echo's `sceneAt` stay untouched; echo has finished expanding when clips
expand, so echoes inside inner comps work). Projects without comp layers skip it (`scene.clips` is `[]`).
For each `scene.clips` entry (opacity > 0, depth < `MAX_COMP_DEPTH`, comp not already on the path = cycle
guard) the inner comp is evaluated at `innerTime` with one `compView` per comp (the engine keeps the views
until `contentEpoch` changes: `viewsFor`), and its own clips expand recursively. Two clips of one comp at one
inner time share the evaluation (memo `comp|time`). Onion ghosts evaluate without expansion.

**'scene' clips → instance strokes** (`comps/instances.ts`). Each inner evaluated stroke becomes a shallow copy
with id `<id>~c<clipId>` (nested `<id>~c<inner>~c<outer>`; `__echo` dropped) and `__clip: ClipSource` = the
inner evaluated stroke + its comp's context `{ doc: view, scene, time: innerTime, frame }` + clip / comp layer /
comp ids + `fade`. Model = clip matrix x inner model; `layer` = a copy of the comp layer with opacity = clip x
layer opacity; `layerIndex` = the comp layer's; instances are merged at the comp layer's place in the stroke
order. Inner layers flatten: their opacity (and a nested clip's) multiplies the samples' opacity (`fade`,
overlaps inside one layer show through), their blend modes / isolation / feedback trails are not kept (use
'render'). Inner cameras are ignored. Inner meshes are not drawn in 'scene' mode.

**Who reads what for an instance** (`instanceChain(es, ctx)` walks `__clip` to the source stroke):
* `BakeCache.get` → `getInstance`: cached under the derived id; the source bakes with its comp's context:
  modifiers of scope 'source' / 'both' (`modifiers/registry.ts instanceScopeOf`), the keyed-bake fingerprint
  (`bakeAffectingTrackPaths(innerView, innerScene)` by the source id), `__bakeKey`, simple mode; then `fade`;
  then, per enclosing level from inner to outer, the 'both' modifiers with that level's instance and context
  (**parent forces act on clip strokes**: global forces and forces attached to / including the comp layer; the
  instance's model takes the samples to the parent's world); last the 'view' modifiers at the drawn level
  (**depth effects with the parent's camera**). Scopes: depthfx 'view', forces 'both', everything else
  'source' (inner smear, fluid, echo, symmetry, mesh bind, surface normals run in the inner comp only).
  `invalidate(sourceId)` marks its instance entries; structural `retain` keeps instance entries used in the
  last two frames. A fill instance bakes its boundaries in the inner comp under `<id><suffix>~fill`.
* Look: `resolveLook` resolves the source in its own comp (`resolveStrokeLook(innerView, innerScene, source)`:
  stroke, inner groups, inner layer, default; per-stroke `lookOverrides`; inner keyed Looks).
* Parameter block (`instanceParams`): draw-on / dashes of the source at the inner time (dash scroll uses inner
  seconds); extensions per scope (`extensionSource`: depthfx from the drawn instance, forces from the source or
  else the first enclosing level that has particle-stage forces — one force block per stroke, the inner comp
  wins when both reach it; fluid / smear from the source). `StrokeParamTable.add` takes a per-extension source.
* Image cache: hashes use the instance id and the source's Look / params; `HotTracker.retain` keeps instance ids;
  time dependence reads the source (`timeDependence(es, look, time, ctx)`).
* Picking: an instance picks as its clip: `pickStroke` returns the clip id (found by `core/lookup` as collection
  'clips'), `pickAt(px, py)` returns `{ kind: 'clip', id, clipId, layerId, compId, strokeId }` or
  `{ kind: 'stroke', id }`; `PickCandidate.clip` carries it. `strokeOutline(clipId)` is null; `clipOutlines(id)`
  gives every outline of a clip (a render clip: its card).
* `layerInfo`: a comp layer composites with its clip's opacity (clip x layer), also when it has no strokes.

**Time.** Inner values (keys, drivers, draw-on, drawings held frame by frame, strokes-stage forces, fluid caches,
echo times) follow the inner time, fractional included. Shaders read one frame uniform (`F.time`): in 'scene'
mode particle grain flow / boil / loop, flipbooks, scrolling ribbon textures, particle-stage force ramps
(age from `F.time` vs the head-time table) and depth-of-field grain follow the **parent** time (a frozen clip
still boils; a half-speed clip boils at full speed). In 'render' mode the inner render writes the inner time
into the frame uniform, so all of them follow the clip.

**'render' clips** (`ClipRender` in `scene.clipRenders`, also those inside 'scene' clips, moved up with the
composed matrix, `tint` = opacity of the levels below, key `<render clip>~<scene clip>...`, `before` = the
instance stroke they precede). `renderFrame` calls `resolveClipImages` after bakes and before the image cache
and `buildContent` (and in motion-blur / progressive rebuilds and feedback history, before their content):
per render clip `renderClipScene(r)` wraps the inner strokes as same-comp instances `<id>~r<key>` (own cache
entries per place; 'view' modifiers = depth effects with the inner camera; 'both' does not run again),
`frameView(innerScene, w, h)` (zoom `1 / FIT_MARGIN`, so the image is exactly the inner frame and the card,
W x H units, shows the same placement as a 'scene' clip) uses the inner comp's render camera and size x a resolution factor
(`clipResolution`: projected card px per inner px, power of two, 1/4..2, final 1/4..4), nested render clips are
resolved first, then the image is found in `clipImages` (BakeImages LRU, 512 MB, apart from bake images) by
`clipImageKey` — content hashes of the baked samples, Looks, models, copies, parameter blocks, inner layer
opacity / blend / visibility, camera, size, quality, accumulation, lod, nested images, and the inner time only
when something reads the time by itself — or rendered: `buildContent` + `drawLayers` into an rgba16float image
(transparent; inner layers composite with their opacity / blend; inner meshes drawn; no feedback trails, no
mesh blockers), final renders with the project's accumulation passes (one pass inside motion-blur sub-frames).
The inner render saves / restores `fb`, `blockDepth` and `passImageWeight`. The image is drawn by
`imageMarker` with `m = viewProj x clip matrix x scale(W/2, H/2, 1)` at its comp layer's place (or before its
`before` stroke), tint = `tint` (premultiplied), weighted by `passImageWeight` inside accumulation passes; the
comp layer's opacity composites like any layer. Its card picks (area) as the outermost clip, but only where no stroke or fill is under the pointer
(`pickCandidateAt` keeps a card hit as a last resort, so strokes under or over a mostly transparent card stay
pickable). Layers holding a
render image draw their strokes live (not from the image cache). Depth of field / depth sort see a flat card.

**History-dependent effects.** Everything that is evaluated statelessly (forces, fluid caches, echo, draw-on)
is correct at any inner time, retimed or not. Feedback trails: a comp layer's own feedback works (history
frames re-evaluate the parent, clips included); feedback on layers inside a clip is not drawn (scene: layers
flatten; render: inner renders have no trail state). Nothing in the engine steps state frame to frame for a
clip, so retiming cannot desynchronise anything.

**Other paths.** File renders of another comp: `RenderOptions.document` (a comp view) draws that document
(`frameDoc`); `io/render` `RenderSettings.comp` (unset = open comp) makes `runRender` work on
`compView(doc, comp)` and pass it through `fileRenderOptions` callers (`renderAccumulated`). The caller picks
the frames of that comp. Bakes and auto bakes cover document strokes only (comp layers have no drawings);
onion ghosts show no clips; strokes of clips are not heard (stroke sound reads the open comp); echoes /
symmetry set on the comp layer do not apply to clip strokes (they expand before clips do).

**Verified**: pure parts by `engine/comps/expand.test.ts` (ids, expansion, layer order, fractional retime,
two clips with their own bakes, frame-by-frame drawings, nesting + fade, cycle guard, render clips and their
propagation / keys, render scene wrapping, resolution factor, per-extension parameter sources). There is no
headless GPU test path; the pictures were checked in the running app (2026-12-11, docs/STATUS.md) by
`renderToPixels` readbacks: scene clips byte-identical to the same strokes drawn directly, retimes equal to the
inner comp rendered at the mapped time, projects without clips byte-identical to the pre-comps engine.

### Hand-off traps

* Many readers use `doc.layers` / `doc.settings.frames` directly: they always mean the open comp. Code that
  must see another comp takes a view (`compView`), never the project document with a comp id beside it.
* Drawing tools: the brush (`ensureDrawingForStroke`) would add drawings to a comp layer; block drawing
  tools on comp layers (`isCompLayer`). `TimelineCommand` snapshots layers as JSON, so after it runs a comp
  layer's `clips` is a new array of new objects (`compEdit` restores by setting the property, so both coexist).
* Forge (`forge-node/protocol.ts`) diffs every non-collection top-level key as JSON on every patch, `comps`
  included: large closed comps cost a stringify per edit. A clip patch is sent as its whole comp layer.
* fps is shared: clip time maps frames to frames.

## Comps editor — `src/editor/comps/`

The editor side of comps and clips (the data model and commands are "Comps and clips" above). Every edit goes
through the `core/comps` commands (`compEdit`, `addClip`, `moveClip`, ...), which throw `CompOpError` before
changing anything; `comps/ops.ts run()` turns that into a status-strip message.

* **State** (`comps/state.ts`, Zustand `useCompsUi`): the comp picked in the Comps panel, the breadcrumb trail
  (`{compId, clipId, frame}` per step, pushed by `openClip`, cut back by `syncTrail` when a `switchComp` reset
  lands somewhere else, e.g. undo), the clip clipboard (clips + their tracks), the clip menu, which comp is
  being renamed. Clip **selection is `useEditor.selection`** (clip ids), so the Inspector, dope sheet, Curves
  tab and gizmo treat clips like any other object (`core/lookup` finds them as collection `clips`).
* **Comps panel** (`panels/comps.panel.tsx` → `comps/CompsList.tsx`): list (name, frames, seconds, size,
  open badge, ★ main), New / Duplicate / Rename / Delete (asks, naming the comps whose clips use it) / Open /
  Set as main / Add to timeline / Precompose; rows drag with dataTransfer type `text/x-pd-comp`. Below: the
  open comp's own settings (Frames through `frames/ops.setProjectFrames`; the `Project` group rows that are
  `COMP_SETTINGS_KEYS`), fps noted as shared.
* **Comp tabs and breadcrumb** (`comps/CompBar.tsx`) sit on the Timeline's tab row (hidden with one comp and no
  trail). Back / a crumb → `goBack` / `goBackTo`: `switchComp` to the parent, frame = `parentFrameFor(clip,
  innerFrame)` (lanes.ts; the stored frame when the inner frame is outside the clip), the clip selected.
  `comps/CompBadge.tsx` shows the open comp in the status strip.
* **Clip lanes** in the Frames tab: `frames/FramesPanel.tsx` paints comp layer rows with
  `comps/clipLanes.ts paintClipRow` (bars, name + `clipMarks`, hatching past the comp's end with loop none,
  lap ticks, edge handles, selection outline) and routes pointer events on comp rows to `comps/clipDrag.ts`
  (move / trim / Alt+end stretch, one gesture per drag, Escape → `cancelGesture`). Pure geometry, snapping
  and drop planning are `comps/lanes.ts` (tested): `hitClip`, `clipSnapCandidates` (0, end, playhead, markers,
  clip edges, drawing starts/ends), `moveTarget` (snap start else end, then `nearestFreeStart`),
  `groupMoveOffset` (several clips by one offset, never onto non-moving clips), `edgeTarget`,
  `stretchLength`, `dropPlan` (comp row middle → clip at the nearest free start; row top/bottom edge or empty
  space → new comp layer at that boundary). A click on a comp row makes the timeline's keys (Delete,
  Ctrl+C/X/V, Ctrl+D, S, Escape) act on clips (`lastHitRef`); the right-click menu is `comps/ClipMenu.tsx`.
* **Clipboard routing**: `frames/clipContext.ts` has a third kind, `clips` (`copyMeansClips` /
  `pasteMeansClips`); `actions/comps.actions.ts` registers Ctrl+C/X/V for clips, enabled only then.
* **Inspector**: `comps/ClipInspector.tsx` (single clip; timing through the commands, Speed %, comp select with
  cycle check, PropertyList for the Clip / Transform / Time groups with key buttons). `multiGroups` groups
  several clips under owner `clip`.
* **Viewport**: `gizmo/selectionGizmo.ts` has a `clip` Transformable (transform from `currentScene().clips`,
  parent world from `clip.parent`, no pivot: the anchor sits at T; clips are left out of selection boxes and
  grab points). `comps/pick.ts selectableId` is the one place a pick result becomes a clip selection (a clip id,
  or `<stroke>~c<clip>` → the clip); `select.tool.ts` (click and marquee, marquee also via
  `engine.clipOutlines`) and `transform.tool.ts pickAt` call it. Tools that want a stroke of the open comp
  (force bind, tween / morph pick, edit tool) filter picks with `strokeOnly` (a clip id is not a stroke); the
  eyedropper reads an instance's source stroke with `pickedStroke` (`<id>~...` → the stroke in its own comp).
  `widgets/PropertyList findObject` falls back to `findClip`, so the Inspector's property rows and key buttons
  work for clips.
* **Guards**: `frames/ops.ts drawable()` refuses drawings on comp layers with a status message
  (`refuseDrawingHere()` for brush / shape pointer-down); cell paste, cell moves and merge skip / refuse comp
  layers; `timeline.duplicateLayer` gives clips new ids and copies their tracks, `deleteLayer` drops clip tracks.
  Outliner lists clips under comp layers (double-click opens the comp).
* **Precompose** (`comps/PrecomposeDialog.tsx`, Comp menu / Ctrl+Shift+C): name, scene / rendered, and the
  stage-1 limits that apply to these layers (`precomposeNotes`).
* **Render**: `render/renderQueue.ts useRenderComp` (open / main / a comp id, session only) →
  `RenderSettings.comp` of the job (the runner renders `compView(doc, comp)`); frames, size and the summary in
  the Render panel come from that comp's view.
