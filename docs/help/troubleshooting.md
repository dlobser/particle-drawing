# Troubleshooting

Symptom, cause, fix. These come from real problems met while building and using the app. Items marked **(known gap)** or **(not verified)** are limits of the app today, listed in [Known limitations](known-limitations.md).

## Pen and drawing

- **No pen pressure: every line is the same width, and the status strip shows the pen as a mouse.** — Windows is not passing pen data to the browser. In the Wacom Tablet Properties, under Mapping, turn on Use Windows Ink, then quit and reopen the browser. Draw a line and watch the [[ui:Pressure]] number in the status strip move. Then calibrate in [[menu:Edit > Preferences: pen and tablet]] ([[panel:Pen prefs]] panel). See [Getting started](getting-started.md). Real tablets have not been tested by the developers (not verified).
- **Pressure works, but the line is still the same width everywhere.** — Three common causes. (1) The brush's dynamics grid has no pressure-to-width cell, or it is off: check the grid in the [[panel:Brush]] panel ([Pressure and width](tutorials/pressure-and-width.md)). (2) The pressure calibration curve is flat: reset it in [[panel:Pen prefs]]. (3) The line is on a plane that is out of focus: particle focus spreads the dots and line or ribbon Looks only fade, so the width differences disappear. Check [[prop:Focus distance]] in the [[panel:Depth]] panel ([Depth planes and blur](tutorials/depth-planes-and-blur.md)).
- **Re-run dynamics does nothing.** — The line has no raw pen recording: [[panel:Brush > Keep raw]] was off when it was drawn. [[menu:Stroke > Re-run dynamics on selection]] skips such lines without a message. Redraw with Keep raw on.
- **I can't find Resample.** — It is a section of the [[panel:Edit]] panel (right dock, [[ws:Draw]] and [[ws:Edit]] workspaces), not a menu item. Select the line first. See [Resample and smooth](tutorials/resample-and-smooth.md).
- **The eraser does nothing.** — The line is on another layer and [[panel:Tool > Active layer only]] is on, or the line is on a different frame. Make that layer active, or turn the option off. The eraser options are in the [[panel:Tool]] panel; there is no separate Eraser panel.

## Lines that vanish

- **A line vanishes when the playhead moves.** — New drawings last one frame (the TVPaint rule), and a frame with no drawing shows nothing. Hold the drawing longer with [[menu:Animate > Hold longer]] ([[key:Alt+Shift+ArrowRight]]) or drag the cell's right edge in the [[ui:Frames]] tab, or draw on a persistent layer ([[menu:Animate > New persistent layer]]). See [Animate a line on](tutorials/animate-a-line-on.md).
- **A line draws itself on, then disappears at the end of Animate On.** — The drawing's exposure ends before the animation does. In the Animate On dialog, pick [[ui:Extend the drawing's exposure to frame]] or [[ui:Move the strokes to a persistent layer (shown on every frame)]] instead of [[ui:Leave it (the line disappears when its drawing ends)]].
- **Lines vanish after I made the project longer.** — Drawings that reached the old last frame now follow the new end automatically. A drawing that ended earlier keeps its length: hold it longer. Persistent layers always cover the whole project.
- **Everything disappears or turns to haze when depth of field is on.** — [[prop:Focus distance]] is in scene units from the render camera, the same units as a surface's [[panel:Space > Depth]] (the Home Plane is about 1575 units away with the default camera). A small number puts the sharp plane at the lens, so every particle Look spreads out and line Looks fade. Set it to 0 (use the camera's own focus) or to the Depth of the plane you want sharp. See [Depth planes and blur](tutorials/depth-planes-and-blur.md).
- **The line is selected but nothing shows.** — It may be on a layer that is hidden, or isolated away: [[menu:Select > Isolate selection / show all]] ([[key:Shift+I]]) toggles isolation.

## Moving, selecting, editing

- **I can't move strokes.** — Use [[tool:Select stroke]] ([[key:V]]) and drag a selected stroke, or [[tool:Move]] ([[key:W]]) and drag the manipulator. [[tool:Select only]] ([[key:Q]]) never moves. See [Select, move and transform](tutorials/select-move-transform.md).
- **Dragging on empty canvas selects nothing.** — Only [[tool:Select stroke]] and [[tool:Edit strokes and points]] draw a selection box. Move, Rotate and Scale do not. Press [[key:V]] or [[key:T]].
- **R rotates the canvas instead of scaling.** — In [[ws:Draw]], [[key:R@painter]] is [[tool:Rotate view]]. Pick [[tool:Scale]] in the tool strip, or work in [[ws:Edit]], where [[key:R@maya]] is Scale. While the Edit tool is active, W / E / R / Y change its manipulator instead of switching tools.
- **The Edit panel says "Use the Edit tool (A)" but A frames everything.** — The label is out of date: the Edit tool is on [[key:T]] in both keymaps; [[key:A]] is [[menu:View > Frame all]]. (App label bug.)
- **The Timeline tooltip says Alt+Left flips drawings, but it does not in Draw.** — In [[ws:Draw]] the flip is [[key:ArrowUp@painter]] / [[key:ArrowDown@painter]]; Alt+Left / Alt+Right are the Maya keys used in the other workspaces. (Tooltip bug.)
- **Clicking a Look changed my strokes.** — Strokes were selected, so the click assigned the Look to them. Press [[key:Escape]] to deselect first; then the click sets the Look for new strokes.

## Motion and effects

- **Noise "stops" after a second.** — The force's [[prop:Timing]] is [[ui:After drawn]]: its effect ramps up after the line is drawn ([[prop:Rise]] 1 s) and then the motion is slow at the default [[prop:Speed]]. Raise [[prop:Speed]], or set [[prop:Timing]] to [[ui:From origin]]. Also check the force's active range lane in the [[ui:Frames]] tab. See [Make lines wander with Noise](tutorials/forces-noise.md).
- **A new Wave does not move.** — A new Wave starts with [[prop:Speed]] 0. Set it to about 1.
- **A force does nothing to some strokes.** — Its reach is a layer, surface, group or one stroke, or its affects list leaves them out, or the stroke switched it off. Check [[panel:Forces > Reach]] and the [[panel:Effects]] panel for that stroke.
- **Fluid changes have no effect.** — The simulation cache is stale ([[ui:Stale from frame]]). Click [[ui:Re-run sim]].
- **The fluid is gone after reopening the project.** — A single-file `.pdraw.json` does not store simulations, and [[menu:File > Open project folder…]] does not read the `sims/` folder back (known gap). Save as a `.pdraw` package, or re-run the simulation.
- **An echo shows no copies.** — The stroke does not move, so all copies sit on top of it. Animate the stroke, or set the echo's [[prop:Move]].
- **A smear drag leaves nothing.** — It touched no line its [[panel:Smear > Targets]] setting allows. Set it to all visible lines.
- **Hue shift on symmetry copies does nothing.** — It is stored but not drawn yet (known gap).
- **An audio() expression has no effect.** — A misspelled track or signal name gives 0 without an error. Copy the track name from the [[panel:Timeline]]'s [[ui:Audio]] tab. See [Expressions](reference/expressions.md).

## Cameras and the render

- **The render looks different from the viewport.** — The viewport usually draws one pass, at the view's zoom, possibly through the work camera; the render uses the render camera, the project size and all passes and sub-frames. Press [[key:Alt+1]] ([[menu:View > Layout: render camera only]]) and [[key:Ctrl+0]] ([[menu:View > Reset view]]), and turn on [[prop:Progressive viewport]] to see the passes build up. See [Accumulation rendering](tutorials/accumulation-rendering.md).
- **Zooming did not change my render.** — The wheel zooms the view only, never the camera. Move the render camera or change its [[prop:Focal length]].
- **The render camera will not move.** — It is locked (the padlock), and it locks itself again after a while idle. Unlock it with [[menu:View > Lock / unlock render camera]] ([[key:Ctrl+Shift+L]]).
- **My new camera is not used by the render.** — A new camera only becomes the shot's camera from a cut: [[panel:Cameras > Cut here]], or "Use for shot" in the view header. See [Look through any camera](tutorials/look-through-cameras.md).
- **Rendered PNGs have a transparent background.** — [[panel:Render > Background]] is off by default. Turn it on for an opaque background.
- **The playblast takes long and renders the whole project.** — [[menu:Render > Playblast (quick MP4)]] uses the full renderer, including accumulation passes, at half size, and renders every frame, not just the in/out range (its tooltip says otherwise; app bug).

## Speed

- **The viewport is slow or jerky.** — The browser is probably running on the built-in (integrated) graphics. In Windows: Settings > System > Display > Graphics, add or find your browser, Options, High performance, Save; then quit the browser completely and reopen it. Check which graphics card is used in the status strip (GPU) and in [[menu:Help > About Particle Drawing]]. See [Getting started](getting-started.md).
- **Still slow with the fast graphics card.** — Look at the [[ui:Cache]] readout in the status strip: hover it for details, click it to tint cached strokes green and live strokes red. Many live strokes means something keeps changing them (a force, noise grain, a Look being edited). Bake finished parts ([[menu:Render > Bake layer to image]]) or switch effects off while drawing. See [Baking and the cache](tutorials/baking-and-cache.md).
- **Rendering files is very slow.** — Render cost grows with passes × sub-frames × supersampling². Lower [[prop:Passes]], [[panel:Render > Sub-frames]] (shown when [[panel:Render > Motion blur]] is on) or [[panel:Render > Supersampling]] for tests.

## Files, autosave, brush library

- **My brush library (or the autosave) is empty.** — The browser keeps both per address. A different port, or 127.0.0.1 instead of localhost, is a different address with its own copy. Go back to the old address. To share a library between addresses, link the same folder with [[panel:Brush Library > Link library folder…]]. See [Brush library](tutorials/brush-library.md).
- **Number keys do not switch brushes.** — Library slots 1–9 work only in [[ws:Draw]].
- **The Save dialog did not open.** — The browser may refuse a file dialog that opens too long after the click (the app renders a preview image first). Try again; with heavy accumulation settings, lower them before saving (not verified).
- **The app opens on a different port than before.** — `npm run dev` uses Vite's default port (5173, or the next free one). The autosave and brush library belong to the address, so use the same port each time.
