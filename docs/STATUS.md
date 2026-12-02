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

## Committed but never run in the app (verify first when resuming)
- Smear brush (tool J, Smear panel, wet brush) and depth effects (fog, depth colour, width/density, vignette, focus sphere, particle depth of field, Depth panel). Unit-tested maths only. The agent's simulated pen input did not create a smear and it stopped before finding out why. "Both" mode treats particles like "stroke" mode; fog/colour are per baked sample, not per dot; no ribbon edge softening; depth of field is not applied to the live stroke or symmetry copies.
- Eraser modes, eyedropper, colour panel, shape tools, stabiliser, worker curve fit, reference layer, guides (commits 483d3d2..bdeea37).

## Seen at pause
- Console shows "getCurrentTexture ... context is not configured" from `engine.ts` renderFrame for a few frames at load or when the canvas has no size (hidden or tiny tab). Rendering recovers. Guard the render loop until the context is configured.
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

## Not started (next wave)
1. Performance: 2M dots measured at ~90 ms/frame on an Intel Xe integrated GPU (target 16 ms). Check the browser is using the discrete GPU if there is one; build a compute pre-pass that evaluates each dot once instead of per vertex.
2. Fluid (Navier-Stokes on a plane, Run sim, cached forward/backward maps): spec `forces` > "Fluid". Uses the per-frame field provider in `src/engine/forces`.
3. ~~Audio editing, audio signals, drivers and expressions~~: built (see below).
4. Forge node (`src/forge-node`): spec `forge`. Engine depth and stroke-id passes are needed first.
5. Imported 3D meshes as surfaces: spec `space` > "Imported 3D objects".
6. Simulated mode, lattice, collide (forces).

## Known gaps in built areas
- Feedback trails pass exists but is not wired into `renderFrame` (steps in ARCHITECTURE.md).
- Export averages accumulation passes itself; switch it to the engine's native accumulation. Density multiplier and ribbon tessellation render settings are ignored by the engine. Depth and stroke-id passes are skipped.
- Per-copy hue shift (symmetry) and per-target reveal shape curves need shader changes (requirements in DECISIONS.md).
- Forces do not yet honour the symmetry "forces before/after" switch. Per-dot forces do not reach ribbons.
- No inspector UI for per-stroke Look overrides. Bake images are not saved in the file. Onion ghosts use their own cache.
- Layer folders, cell thumbnails, inbetween helper, retime warp markers, glTF export, Display P3: not done.

## Never verified
- A real pen tablet: pressure, tilt, latency, palm rejection. All pen tests used synthetic pointer events.
- Visual look of most panels at full size (agent screenshots were small).
- Audio in video export, tiled renders, Save/Open through file pickers, sound output.
