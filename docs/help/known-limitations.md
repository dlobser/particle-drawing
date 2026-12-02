# Known limitations

What is not built, only partly built, or never checked. Taken from the developers' status notes (docs/STATUS.md in the repository) and from what the help writers found in the code. If a tutorial step involves something on this list, expect it might not work as described.

## Never verified
- **A real pen tablet.** Pressure, tilt, latency and palm rejection were only tested with synthetic pen events, never with a Wacom pen in hand.
- **The look of most panels at full size.** The developers' screenshots were small; layouts were checked by measurements.
- **By eye:** tiled renders, Save / Open through the file dialogs, sound output while scrubbing, feedback trails, and depth / stroke-id passes.
- **Audio:** the Audio tab drawing (waveforms, fade handles, signal lanes), the Drivers panel layout, the driven curve in the Curves tab, Mix audio to WAV download, audio in an exported MP4.
- **Fluid:** open / wrap boundaries and the MacCormack option in the app (tested in code only), keyed settings during a run, large (1024) grids.
- **Imported meshes:** the texture display mode, morph targets, "Show in file renders", rebinding after moving strokes onto a posed mesh, a real 1-million-triangle file in the browser.
- **Look through any camera** and **tweening** were added at the time this help was written and are documented from their code and notes.

## Not built yet
- Symmetry: per-copy hue / brightness shift (stored, not drawn), per-target reveal shape curves, and forces honouring the symmetry "forces before / after" switch.
- No Inspector controls for per-stroke Look overrides. There is no control to change the project's default Look.
- Driven values that have no keys do not appear in the Curves tab.
- Bake images are not saved in the project file (they are re-made). Onion skin ghosts use their own cache.
- Layer folders, cell thumbnails, retime warp markers, glTF ribbon export, Display P3 colour.
- Help > Quick start / a first-run tour.
- Forge node: planned, not started beyond the live link panel.
- Forces: simulated mode, lattice, collide (these force kinds do nothing).
- Fluid: only one fluid per stroke at the particle stage (the strokes stage applies all); at most 16 backward maps per frame at the particle stage; walls are not pushed by the flow; no 3D solver.
- Audio: no spectrogram view.
- Line interpolation wanted by the owner: morph between two strokes, generate in-between lines, inbetween two drawings. Parts of this are being built as tweening; see [Tweening between drawings](tutorials/tweening.md).
- Live drawing of millions of changing dots on an integrated graphics card is still slow.

## Partial or surprising behaviour
- At pen-up the particles of a line are laid out again; on long spirals the difference from the live line can be visible (about 2/255).
- 16-bit PNG output carries 8-bit precision from the engine (plus supersampling).
- Motion blur with an explicit (non-active) camera does not blur the camera's motion.
- The live brush Audio input shows the value at the pen while drawing and is exact only at pen-up.
- An Index driver on a single target counts its group / drawing siblings. A Link with a delay inside a loop is still reported as a loop.
- Bake to keys on a Line Curves lane driver writes nothing, although the button is shown.
- The ƒ button on a Line Curves lane drives only the first selected stroke; other lane buttons edit every selected stroke.
- [[menu:Render > Export Look preset]] exports the Look for new strokes, not the selected stroke's Look.
- Bake smear always bakes as stroke and particles, whatever the smear's target says.
- Every tapped audio marker is named "beat".
- Deleting a `.pdbrush` file from a linked library folder deletes that brush from the library at the next refresh.
- [[menu:File > Open project folder…]] does not read fluid simulations (`sims/`) back, although saving to a folder writes them.
- [[menu:Render > Playblast (quick MP4)]] renders every frame with the full renderer at half size, not "viewport quality of the range" as its tooltip says.
- The video Quality setting has no effect on the in-browser (WebCodecs) MP4 encoder.
- The layer "Auto bake" switch is still shown, but the viewport now uses the automatic image cache instead.
- The camera's Aperture setting is not used.
- [[menu:Scene > Bake rig to keys (render camera)]] bakes every frame of the project and replaces existing transform keys.
- The Space panel measures Depth from the work camera when the pointer was last over the work view; focus always uses the render camera, so the numbers can disagree.
- Mesh surfaces: the glTF node hierarchy is flattened into one mesh; deformation is computed on the CPU per frame; GPU memory for a deleted model is freed only on reload; one texture per model. While an invisible "blocker" mesh exists, the image cache and bakes are off.
- Label and tooltip slips: the Edit panel says "Use the Edit tool (A)" (the key is T); the Timeline's flip tooltips give the Maya keys (Alt+Left / Alt+Right) also in Draw, where the keys are ArrowUp / ArrowDown; the eraser's "Size" is a radius in pixels; the status strip always says "Surface Home Plane", whatever the active surface is.
- The right dock in Draw shows many panel tabs; a first-run layout pass is still owed.
