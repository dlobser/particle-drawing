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

## In progress when paused
- Smear brush, depth effects (fog, depth colour, particle depth of field), eraser modes, eyedropper, stabiliser, shape tools. See the last commits touching `src/engine/smear`, `src/engine/depthfx`, `src/editor/smear`, `src/editor/drawing`.

## Not started (next wave)
1. Performance: 2M dots measured at ~90 ms/frame on an Intel Xe integrated GPU (target 16 ms). Check the browser is using the discrete GPU if there is one; build a compute pre-pass that evaluates each dot once instead of per vertex.
2. Fluid (Navier-Stokes on a plane, Run sim, cached forward/backward maps): spec `forces` > "Fluid". Uses the per-frame field provider in `src/engine/forces`.
3. Audio editing (clips, trim, split, fades) and audio signals; drivers and expressions: spec `drivers`, `frames` > "Audio on the timeline".
4. Forge node (`src/forge-node`): spec `forge`. Engine depth and stroke-id passes are needed first.
5. Imported 3D meshes as surfaces: spec `space` > "Imported 3D objects".
6. Simulated mode, lattice, collide (forces).

## Known gaps in built areas
- Feedback trails pass exists but is not wired into `renderFrame` (steps in ARCHITECTURE.md).
- Export averages accumulation passes itself; switch it to the engine's native accumulation. Density multiplier and ribbon tessellation render settings are ignored by the engine. Depth and stroke-id passes are skipped.
- Render > Render sequence throws "No output folder chosen" instead of prompting.
- Per-copy hue shift (symmetry) and per-target reveal shape curves need shader changes (requirements in DECISIONS.md).
- Forces do not yet honour the symmetry "forces before/after" switch. Per-dot forces do not reach ribbons.
- No inspector UI for per-stroke Look overrides. Bake images are not saved in the file. Onion ghosts use their own cache.
- Layer folders, cell thumbnails, inbetween helper, retime warp markers, glTF export, Display P3: not done.

## Never verified
- A real pen tablet: pressure, tilt, latency, palm rejection. All pen tests used synthetic pointer events.
- Visual look of most panels at full size (agent screenshots were small).
- Audio in video export, tiled renders, Save/Open through file pickers, sound output.
