# Fluid: push lines with a simulated flow

Draw a line that blows a stream of fluid, a line it cannot pass, and lines that get carried along, then run the simulation and play it back. Unlike other forces, fluid is simulated once and stored, so it has a Run step.

**Workspace:** [[ws:Draw]] · **Time:** ~15 min

## Steps

### Set up the strokes

1. On the Home Plane, draw one short stroke on the left: this will be the emitter. Draw one stroke a little to its right: this will be a wall. Draw a few loose strokes around them: these will be carried.
2. Select the left stroke ([[tool:Select stroke]], [[key:V]]) and choose [[menu:Forces > Mark as fluid emitter]], or open the [[panel:Fluid]] tab (in [[ws:Draw]], [[ws:Edit]] and [[ws:Animate]]) and click [[panel:Fluid > Emitter]] under [[ui:Mark selected strokes]].
3. With the emitter selected, set [[panel:Fluid > Direction]]: [[ui:Along the line]] (the default) blows in the direction you drew the stroke, [[ui:Sideways]] blows across it, [[ui:Outward]] blows away from it. [[panel:Fluid > Strength from]] takes the push from the stroke's [[ui:Width]] (default), [[ui:Pressure]] or a [[ui:Constant]]; [[prop:Emit amount]] (1) scales it.
4. Select the second stroke and choose [[menu:Forces > Mark as fluid wall]] (or [[panel:Fluid > Wall]]). The flow cannot pass through its width.
5. Leave the other strokes unmarked. [[menu:Forces > Clear fluid marking]] (or [[panel:Fluid > Carried]]) turns a marked stroke back into a carried one.

### Add the fluid

6. Choose [[menu:Forces > Add fluid to plane]] (or [[panel:Fluid > Add to plane]]). The fluid covers the project frame on the active plane. [[menu:Forces > Add fluid around selection]] ([[panel:Fluid > Add to selection]]) instead makes a box around the selected strokes, with some room around them.
   *You should see:* with [[panel:Fluid > Overlay]] ticked, a dashed outline of the fluid area, the emitter drawn in orange with small direction ticks and the wall in red. [[panel:Fluid > Status]] says [[ui:Not simulated]].
7. Read the estimate above the Run button: [[panel:Fluid > Grid]] (solver and cache cells), [[panel:Fluid > Frames]] (range and number of stored frames) and [[panel:Fluid > Cache size]]. The default [[prop:Resolution]] is 256 cells along the longer side.

### Run it

8. Click [[ui:Run sim]] in the [[panel:Fluid]] tab, or choose [[menu:Forces > Run fluid sim]].
   *You should see:* a progress bar with the frame being simulated and a [[panel:Fluid > Cancel]] button ([[menu:Forces > Cancel fluid sim]] does the same). When it ends, [[ui:Last run:]] shows the time, GPU or CPU, and the size, and the status reads [[ui:Up to date]].
9. Play ([[key:Alt+P]]) or scrub. The carried strokes drift with the flow and bend around the wall. Scrubbing backwards shows the same frames: playback reads the stored cache.
10. To see the flow itself, click [[panel:Fluid > Arrows]] or [[panel:Fluid > Streamlines]] (available after a run).

### Change and re-run

11. Move the emitter or change a setting such as [[prop:Vorticity]].
    *You should see:* the status turns orange: [[ui:Stale from frame]] N. The old cache keeps playing until you re-run, and the fluid outline turns orange.
12. Click [[ui:Re-run sim]]. [[panel:Fluid > Clear]] (or [[menu:Forces > Clear fluid sim]]) throws the cache away.

## Why it works / what to know

- **Main settings and defaults.** Effect: [[prop:Strength]] 1 (1 = ink goes exactly where the flow carries it), [[prop:Target]] [[ui:Both]], [[prop:Timing]] [[ui:After drawn (lands, then drifts)]], [[prop:Edge falloff]] [[ui:Smooth]] over [[prop:Falloff width]] 0.1 of the area, [[prop:Carry emitters/walls]] off. Solver: [[prop:Resolution]] 256, [[prop:Viscosity]] 0, [[prop:Vorticity]] 2 (curl detail), [[prop:Damping]] 0.2, [[prop:Emitter strength]] 2000, [[prop:Buoyancy]] 0, [[prop:Gravity direction]] 90° (up), [[prop:Boundary]] [[ui:Closed box]], [[prop:Sub-steps]] 2, [[prop:Speed]] 1, [[prop:Start frame]] 0, [[prop:End frame]] -1 (project end), [[prop:Pre-roll]] 0. Cache: [[prop:Cache resolution]] 0 (same as solver), [[prop:Frame step]] 1, [[prop:Dot map resolution]] 64.
- [[prop:Scene forces as input]] (0 = off) lets other forces, such as a Swirl, stir the fluid.
- [[panel:Fluid > Reach]] is [[ui:Strokes on its plane]] or [[ui:Whole scene]], like a force's reach.
- **Where the cache is saved.** Saved inside a .pdraw package (its sims folder) and, for the browser autosave, in the browser's private storage (OPFS). A single-file .pdraw.json does not carry the cache: run the sim again after opening it.
- **Size.** In a test, 61 frames at 256 x 144 took 27 MB (22 MB compressed). 240 frames at 256 x 256 is estimated at about 189 MB. Raise [[prop:Frame step]] or lower [[prop:Cache resolution]] to make it smaller.
- **Speed.** A 61-frame run at 256 x 144 took 2 to 7 s on an Intel Xe GPU. The first run in a browser session can take minutes while the GPU programs are prepared.
- [[panel:Fluid > Export sequence]] and [[ui:Export frame]] save the flow as a vector field, usable by a [[menu:Forces > Add Vector field]] force without re-simulating.
- **Known limits.** The fluid is 2D, on one plane (no 3D solver). Walls are not pushed by the flow. At the particle stage a stroke uses one fluid only, and dots use at most 16 stored flow maps per frame. Not verified in the app: [[ui:Open]] and [[ui:Wrap]] boundaries, [[ui:MacCormack]] advection, keyed settings during a run, and 1024 grids.

## If it doesn't work

> - **Nothing moves after adding the fluid** — the sim has not been run ([[ui:Not simulated]]), or there is no emitter. Mark an emitter and click [[ui:Run sim]].
> - **My change has no effect** — the cache is stale and still plays the old result. Click [[ui:Re-run sim]].
> - **The emitter or wall stroke itself does not move** — marked strokes are not carried. Tick [[prop:Carry emitters/walls]] if you want them to move too.
> - **The first run seems frozen** — the first run in a browser session can take minutes to prepare the GPU. Wait, or [[panel:Fluid > Cancel]] and lower [[prop:Resolution]].
> - **The fluid is gone after reopening a file** — it was saved as a single-file .pdraw.json, which does not store sims. Run the sim again, and save as a .pdraw package.
> - **Strokes outside the box are not affected** — the fluid only covers its area, and fades at its edges ([[prop:Falloff width]]). Use [[menu:Forces > Add fluid to plane]] for the whole frame.

## Related

- [Make lines wander with a Noise force](forces-noise.md)
- [Baking and cache](baking-and-cache.md)
- [Fluid panel](../reference/panels.md#panel-fluid)
- [Forces menu](../reference/menus.md#menu-forces)
