# Forge link

Particle Drawing renders into Forge (the LiteGraph / WebGL2 node editor at `C:\_Main\ai\forge`, port 8191) as a node,
`input/particle_drawing`, with colour, depth and stroke-id outputs, exact frames for Forge's Sequence → Video, number
pins for exposed parameters, and live edits from the editor. Spec: `plan/index.html`, section `forge`.

Nothing in Forge is changed by this repo. Installing is a manual step (below).

## The files

`npm run build:forge` writes two files to `dist/forge/`:

| file | what it is |
| --- | --- |
| `particle-drawing-engine.js` | The headless engine: one self-contained ES module (~0.5 MB, no imports, no React). Source `src/forge-node/headless.ts`, entry `engine.entry.ts`, config `vite.forge.config.ts`. |
| `particle_drawing.node.js` | The Forge node, a plain ES module in Forge's own style (no build on the Forge side). Source `src/forge-node/particle_drawing.node.js`, copied as written. It loads the engine file next to it on first use, so Forge starts the same with or without WebGPU. |

Engine API (what the node uses; also usable from any page):

```js
import { createHeadlessEngine } from './particle-drawing-engine.js';
const pd = await createHeadlessEngine({ width: 16, height: 16 });   // own canvases + WebGPU device
await pd.loadProject(src);          // URL, .pdraw zip bytes (ArrayBuffer / Uint8Array / Blob), .pdraw.json text, or a document object
await pd.whenReady();               // image assets decoded
const r = pd.renderFrame(1.5, {     // seconds, or { frame: 36 }; synchronous
  passes: ['color', 'depth', 'id'], camera: 'Render Camera', size: 'project' /* or {width,height} */,
  quality: 1, accumulation: 0 /* 0 = project passes */, background: 'transparent', depthRange: [near, far],
});
// r.color / r.depth / r.id are canvases holding exactly this frame until the task ends
pd.applyChange(msg); pd.link(true, onChange);        // live link (BroadcastChannel)
pd.listExposed(); pd.setExposed('strength', 0.4);   // exposed parameter pins
pd.strokeIdForCode(code); pd.dispose();
```

## Install into Forge (by hand)

1. `npm run build:forge`
2. Copy both files from `dist/forge/` into `C:\_Main\ai\forge\web\graph\js\`.
3. In `C:\_Main\ai\forge\web\graph\js\nodes.js`, in the import block at the top (after line 15,
   `import { cloud, cloudDepth, ... } from './cloudai.js';`), add this one line:

   ```js
   import './particle_drawing.node.js';
   ```

   The node registers itself with `LiteGraph.registerNodeType('input/particle_drawing', ...)` when imported; it
   needs nothing from Forge's helpers (it draws its own thumbnail) and reads `RT` from `evaluate(RT)`.
4. Reload Forge. The node is under **input → Particle Drawing**.

To update later, rebuild and copy the two files again.

## Pins and properties

Outputs:

| pin | contents |
| --- | --- |
| `color` | IMAGE, premultiplied RGBA (uploaded with `UNPACK_PREMULTIPLY_ALPHA_WEBGL` so nothing is divided by alpha) |
| `depth` | IMAGE, linear view depth, 8-bit channels: **R** coarse (white = near, black = far; usable alone as an 8-bit depth by Forge's depth effects), **G** fine (R and G together are 16 bits), **B** = 255 where a stroke is, 0 elsewhere, **A** = 255 |
| `id` | IMAGE, stroke id: 24-bit hash in RGB, A = 255 on strokes, everything 0 elsewhere |

Depth decode (shader, from 0..1 texture values; `near`/`far` are the node's depth range):

```glsl
float q = floor(c.r * 255.0 + 0.5) * 256.0 + floor(c.g * 255.0 + 0.5);
float z = c.b > 0.5 ? far - q / 65535.0 * (far - near) : 1e30;   // view-axis distance in units
```

`depth` and `id` are only rendered while something is connected to them.

Inputs: `time` (number, seconds; only in *number pin* mode) and one number pin per exposed parameter of the loaded
project (named as in the editor; unconnected = the project's own value).

Properties: `project` (URL), *Reload from file*, *Choose file…*, `camera` (Render Camera or any camera's name),
`size` (follow project / custom + width, height), `time mode`, `time` (value when the pin is unconnected), `quality`
(dot count multiplier), `acc. passes` (0 = project), `background` (transparent / project), `depth near` / `depth far`
(0 = the camera's clip range), `live link`, `watch file`.

## Time modes

- **forge clock**: project frame = `RT.time × fps` (frames past the end hold or follow the layers' own rules).
- **own timeline**: the same, looped over the project's frame count. A Sequence node with `length: drawing clip`
  renders exactly one loop (the node reports `clipLength()` = frames / fps).
- **number pin**: time in seconds from the `time` pin (Curve, Slider, math...) for scrubbing and remapping.

Times within 1e-6 of a whole frame snap to it, so sequence frames are exact frames.

## Exact frames and the async question

Forge's `evaluate(RT)` is synchronous and `SequenceNode._render` does, per frame: set `RT.time = t0 + i / fps`,
`RT.evalOnce()` (synchronous), then `await RT.engine.captureTexture(...)` of its input. Nothing in that loop awaits a
node. So the node must have the frame in its texture when `evaluate` returns.

Chosen pattern: **synchronous render + same-task canvas copy, with an async warm-up**.
`renderFrame` encodes and submits all WebGPU work synchronously into the engine's canvases; the node then calls
`RT.engine.texFromCanvas(canvas)` in the same task. A WebGPU canvas's current texture is what `texImage2D` reads until
the task ends, and the browser waits for the GPU work before copying, so the texture holds exactly this frame. Only
loading is asynchronous (WebGPU device, fetching the project, decoding sprite / texture images); the node does that on
first use and shows its status. The harness confirms it: frames 0..12 rendered twice through a WebGL2
`texFromCanvas` copy give identical hashes per frame, and 13 different frames (a stale copy would repeat the previous
frame).

What this does not cover: a Sequence render started before the node has finished loading (it would capture empty
frames). The node exposes `isReady()` and `whenReady()`. **Suggested Forge patch** (not applied; two lines in
`SequenceNode.prototype._render` in `web/graph/js/nodes.js`, right after `RT.capturing = true;`):

```js
  // wait for nodes that load asynchronously (e.g. Particle Drawing) before the first frame
  for (const node of RT.graph._nodes || []) if (node.whenReady) await node.whenReady();
```

## Live link and origins

The editor sends small change messages on `BroadcastChannel('particle-drawing')` (`src/forge-node/protocol.ts`):
a whole-document snapshot on start, after structural edits and when a node asks ('hello'); otherwise patches with
the touched objects and changed top-level fields, throttled to 60 ms (snapshots 250 ms). The node applies them to
its copy and re-renders. In the editor: **Forge panel → Send edits to Forge** (right column, all workspaces); it is
off by default and remembered. A node with *live link* on follows the most recent editor that answered it, even if
its `project` URL names another file.

A BroadcastChannel only connects pages of the same origin. Forge (`http://127.0.0.1:8191`) and this app's dev server
(`http://localhost:5179`) are different origins, so there are two supported setups. Neither changes any security
setting.

**(a) Serve the editor from Forge's origin (live link).** Forge serves `web/` at `/web/`. Build the editor with
relative paths and copy it there:

```
npx vite build --base ./ --outDir dist/app-forge
xcopy /E /I /Y dist\app-forge C:\_Main\ai\forge\web\pdraw
```

Open the editor at `http://127.0.0.1:8191/web/pdraw/index.html` and Forge at `http://127.0.0.1:8191/` in the same
browser; tick *Send edits to Forge*. (Use the same host name in both: `127.0.0.1` and `localhost` are different
origins.) Note the editor's local autosave is per origin, so it starts empty there; open your project file.

**(b) Load the saved project by URL (any setup).** Save the project (`.pdraw` or `.pdraw.json`) somewhere Forge serves,
for example `C:\_Main\ai\forge\web\pdraw\projects\shot.pdraw`, and set the node's `project` to
`/web/pdraw/projects/shot.pdraw`. Press *Reload from file* after saving, or tick *watch file*: the node polls the
URL once a second (HEAD, ETag / Last-Modified) and reloads when it changes. *Choose file…* loads a local file once
(no reload; use a URL for that).

## Exposed parameters

In the editor, right-click any key button (or Alt-click) → **Expose to Forge…**, give a pin name. Stored in the document
as `exposed: [{ name, target, path, min?, max? }]` (undoable, saved, in the schema). The Forge panel lists them (rename,
range, remove). On the node each one is a number pin; a connected value replaces that property's keys and driver stack
at evaluation time (`core/exposed.ts` `withExposedOverrides`), clamped to min/max; drivers on other properties that link
to it see the pinned value. Disconnect the pin to get the project's animation back.

## Local harness (no Forge needed)

`npm run build:forge`, then `npm run dev` and open `/forge-harness.html` (source `src/forge-node/harness/`). It fakes the
parts of Forge the node touches (LiteGraph registration and node base, `RT`, a WebGL2 `texFromCanvas` copied from Forge's
`engine.js`, a SequenceNode-style loop), loads `dist/forge/particle_drawing.node.js`, renders a demo project (6 strokes,
3 with a draw-on 0 → 1 over frames 0..12, one exposed `head 4`) and checks: identical colour / depth / id hashes per frame
across two runs, alpha and depth coverage, the exposed pin, and a live snapshot + patch. `window.__harness.run()`,
`.pin()`, `.live()` return the results for scripted checks.

## Known limits

- 8 bits per channel: `texFromCanvas` uploads RGBA8, so colour has 8-bit precision in Forge (Forge's own nodes then
  work in RGBA16F). Depth gets 16 bits by packing across R and G; a shader must decode it (above) to use the fine bits.
  A float path (pixel readback into an RGBA16F/32F texture) would need an asynchronous readback; not done.
- The default depth range is the camera's clip range (often 1..100000), so R alone is coarse; set `depth near / far`
  around the drawing for a useful 8-bit R and better 16-bit precision.
- Depth and id describe the line (line-width capsules between baked samples, draw-on and dashes applied), not each
  particle: scatter beyond the line width, sprite shapes and per-dot forces are not in them.
- Audio drivers need decoded audio, which the headless engine does not load: they evaluate as silence. Fluid caches are
  not loaded either (fluids show as unsimulated). Image assets inside the project load normally.
- One WebGPU device per node, plus one GPU→GL copy per output per rendered frame (cheap at 1080p, a sync point).
- Live link follows one editor tab; a gap in versions requests a fresh snapshot.
- Not verified inside real Forge (only in the harness, which mirrors Forge's code paths).

## Roadmap (spec)

1. **The node** (this): post effects in Forge, drawing here.
2. **A Post tab** in this tool's Render workspace that embeds a Forge graph and shows its Viewer output, so the
   artist never leaves.
3. **Forge shader nodes as per-layer effects** inside this tool, loaded from Forge's shader manifests (`.frag` + `.js`),
   since those are plain data.

Back the other way (later): Forge outputs saved into the project as sprites, ribbon textures, backgrounds or vector
fields, then a live Forge image as a source through the same canvas copy in the opposite direction.
