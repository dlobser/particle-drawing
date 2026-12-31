# Reference notes (merged into the generated reference pages)

This file is not a page. `npm run help:build` merges each "kind:id" section below into
reference/menus.md, tools.md or panels.md. Section names: `menu:<Menu name>`, `tool:<tool id>`,
`panel:<panel id>` (ids are in reference/_inventory.json).

## menu:File
New, open and save projects, project folders, model import and file exports. Saving writes a `.pdraw` package by default; see [File formats](file-formats.md).

## menu:Edit
Undo and redo, stroke clipboard, selection, and the preferences windows (keymap, pen and tablet).

## menu:View
Zoom, rotate, flip and reset the view (the view never moves the render camera), playback, viewport layouts (render camera / split / work camera), work camera quick views and bookmarks, guides and manipulator size.

## menu:Stroke
Operations on the selected strokes and points: Looks and ink colour, point and handle operations, curve type, symmetry, smear, brush library.

## menu:Animate
Frames, drawings, holds and cells (TVPaint-style), layers, onion skin, playback range, Animate On, keys, audio.

## menu:Comp
Comps (several timelines in one project, like After Effects precomps): new and duplicate comps, the main comp, opening a clip's comp and going back, placing a comp in the open comp, Precompose, and clip edits (split, duplicate, copy, cut, paste). More clip commands are in the right-click menu of a comp layer in the Timeline's Frames tab. See [Comps and clips](../tutorials/comps.md).

## menu:Render
Render settings, sequences, stills and playblasts, exports and presets, bakes, depth effect switches, audio mixdown.

## menu:Help
This help, the one-file help export for an AI assistant, demo strokes, navigation help and the About box (shows the graphics adapter in use).

## menu:Forces
Add forces of each kind, vector fields, echoes, fluids and the fluid simulation.

## menu:Scene
New surfaces (plane, sphere, cylinder), groups and render cameras, parenting, the active surface, moving or projecting strokes onto a surface, camera rigs.

## menu:Select
Point-level selection (grow, shrink, invert, every 2nd, soft selection), grouping and isolate.

## tool:brush
Draw strokes with the pen. Pressure, tilt and speed feed the brush's dynamics (see the [[panel:Brush]] panel). At pen-up the line is fitted to an editable curve and its width and other channels are stored along it. The pen's eraser end erases while the brush is active.

## tool:eraser
Erases strokes on the current frame. Modes (in the [[panel:Tool]] panel): whole stroke, cut (removes the covered part and splits the line) or soft (lowers opacity). [[key:Shift+K]] cycles the mode.

## tool:smear
Drag across lines like a wet finger. The smear is stored as its own stroke, so it can be edited, removed or replayed. Settings in the [[panel:Smear]] panel.

## tool:shape
Line, arc, ellipse and rectangle helpers that make ordinary strokes. Drag corner to corner; Shift makes a square or circle; Ctrl draws from the centre. For an arc: drag the chord, release, move to bend, click to finish. Escape cancels.

## tool:eyedropper
Click or drag to set the ink colour from the rendered view. Ctrl+click takes the picked stroke's stored colour instead.

## tool:select
Click a stroke to select it (Shift adds, Ctrl removes). Drag on empty canvas for a box selection of the strokes it touches on the current frame. Press on a selected stroke and drag to move the selection.

## tool:pick
Select only: click to pick strokes or scene objects without moving them. No box selection.

## tool:edit
Stroke and point editing. [[key:F8]] toggles stroke / point level. Box and lasso selection, point and handle dragging, NURBS control points, width handles, soft selection. While it is active, W / E / R / Y switch its manipulator mode (move / rotate / scale / universal) instead of switching tools, and D + click sets the pivot.

## tool:move
Move the selection with the manipulator. Clicking off the handles picks a stroke or object (Shift adds, Ctrl removes). Hold D to edit the pivot, Ctrl snaps, Shift constrains, Escape cancels a drag. No box selection: use the Select stroke tool for that.

## tool:rotate
Rotate the selection with the manipulator (same clicks and modifiers as Move).

## tool:scale
Scale the selection with the manipulator (same clicks and modifiers as Move). It has no key in the Draw workspace, where R rotates the view.

## tool:universal
Move, rotate and scale handles at once.

## tool:force
Click empty space to place a force of the kind chosen in the [[panel:Forces]] panel on the active surface; click a force's centre to select it and drag to move it. Alt+drag on a force changes its radius.

## tool:fieldPaint
Paint the active vector field (comb, swirl, pinch, bulge, smooth, erase, set). Radius and strength follow pen pressure. One drag is one undo step.

## tool:hand
Pan the view by dragging. In Draw it has no key: hold Space and drag instead.

## tool:rotate-view
Rotate the view by dragging (the view only, never the camera). In Draw it is on R; Shift+R resets the rotation.

## panel:render
Render settings and the render queue for the [[ws:Render]] workspace: size, frame range, camera, passes, background, image format, video codec, output. See [Render settings](render-settings.md).

## panel:export
Exports and imports: SVG, baked polylines, USD, presets, Blender import script.

## panel:brush
The brush you draw with: ink and background colour, width, capture settings (stabiliser, Keep raw) and the dynamics grid (which pen input — pressure, speed, tilt… — drives which channel — width, opacity, scatter…), plus a shelf of library brushes.

## panel:timeline
The bottom Timeline with tabs: **Frames** (layers and drawings as cells, holds, onion skin, effect range lanes; comp layers show their clips as bars), **Dope sheet** (keys), **Curves** (key curves) and **Audio** (tracks, clips, waveforms, signals). One ruler and playhead are shared by all tabs.

## panel:brushLibrary
Saved brushes (brush settings plus their Look): grid with thumbnails, search, folders and tags, favourites, recent, drag to reorder, drop `.pdbrush` files to import, save with include options, Update / Revert for a modified brush, and linking a library folder. See [Brush library](../tutorials/brush-library.md).

## panel:colour
Ink colours A and B (swap with X), hue wheel, HSV and RGB sliders, hex entry, project swatches and recent colours.

## panel:toolOptions
Options of the drawing helpers: eraser (mode, size, active layer only), shapes and eyedropper.

## panel:look
The project's Looks as a shelf: click one to use it for new strokes, or to assign it to the selected strokes. New / Duplicate / Assign / Make unique, and the style stack editor (particles, ribbon, line styles) of the Look being edited. See [Looks](../tutorials/looks.md).

## panel:comps
Every comp of the project with its length, seconds and size; the open comp is marked open, the main comp ★ (click the star to make a comp main). Click picks a comp, double-click opens it, drag it onto the Timeline's Frames tab to place it as a clip. New / Duplicate / Rename / Delete, Open, Set as main, Add to timeline and Precompose…; below: the open comp's own length, size and background (the frame rate is shared). See [Comps and clips](../tutorials/comps.md).

## panel:outliner
Everything in the scene as a tree: layers, drawings, strokes, groups, surfaces, cameras, forces. Click to select; double-click a camera to look through it.

## panel:quality
Accumulation passes and viewport quality, the active layer's render switches, bakes with their state, and live frame statistics.

## panel:inspector
Registry-built settings of the selection (one object, or the shared settings of several). With nothing selected it shows the project settings and the camera.

## panel:lineCurves
The selected stroke unrolled left to right, one lane per channel (width, opacity, scatter, hue…). Edit a lane with the curve editor or draw a section freehand; smooth, scale, offset, flip, invert; copy and paste channels between strokes; re-run dynamics from the raw pen recording; drive a lane with an expression (the ƒ button).

## panel:edit
Selection level, manipulator mode, soft selection, curve type (Bezier / NURBS), point operations, and Resample (live preview, Apply or Cancel as one undo step).

## panel:transform
Typed move / rotate / scale / pivot values for the first selected object or stroke, freeze and reset, manipulator settings (axis space, size, snapping) and constraints of a selected object.

## panel:smear
Smear tool settings, the wet brush (wet / push on the normal brush, with its own wet radius) and the selected smear stroke's settings with Bake / Animate helpers.

## panel:space
The active drawing surface, new surfaces, Follow View / Fixed page modes, depth (slider, drag, typed, snapping) with size compensation, brush width mode, surface guides, moving strokes between surfaces and projecting them onto a surface.

## panel:cameras
Render cameras (padlock, projection, focal length, sensor, clipping), resolution gate and overscan, camera cuts, look-through buttons, the work camera's projection, quick views and bookmarks, viewport layout, rigs and rig bake.

## panel:symmetry
Live symmetry for new strokes and its stack (mirror, radial, …), the selected strokes' or groups' stacks, copy count, Symmetrize, Make real, Remove.

## panel:mesh
Imported model surfaces (glTF, GLB, OBJ): display mode, offset, silhouette, clip, speed and loop, rebind, statistics.

## panel:reference
A reference image or video behind the drawing (locked, own opacity, never rendered) and guides.

## panel:depth
Project-wide depth effects: depth ramp, fog, depth colour, width and density by depth, particle focus (depth of field), vignette and focus sphere, plus the active Look's and layer's opt-outs. See [Depth planes and blur](../tutorials/depth-planes-and-blur.md).

## panel:forces
The list of forces (enable, select, delete), add by kind, the selected force's settings (every number keyable), reach, affects, follow (bind to brush or to a line) and vector fields. See [Forces](../tutorials/forces-noise.md).

## panel:effects
Everything that reaches the selected stroke, in evaluation order, with where it comes from (scene, layer, surface, group, stroke). Inherited effects can be switched off for this stroke.

## panel:echo
Echo copies on the selected stroke, group or surface (or the active layer): count, time offset, transform per copy and more; Bake to strokes.

## panel:fluid
The selected fluid's settings, emitters and walls, Run sim with a size estimate, progress and cancel, stale indicator and Re-run, previews and vector-field export. See [Fluid](../tutorials/fluid.md).

## panel:trails
The active layer's feedback trail: each frame the previous image is warped (zoom, rotate, shift, forces), blurred, tinted and faded under the new one. Not verified by eye.

## panel:drivers
Drivers on the selected object's settings: expressions, noise, wave, random step, links and audio signals. See [Expressions](expressions.md) and [Audio](../tutorials/audio-driven.md).

## panel:forge
The live link to the Forge node and the list of parameters exposed to it (right-click a key button > Expose to Forge…). Setup in docs/FORGE_LINK.md of the repository.

## panel:history
Undo history by step name; click a step to go back to it.

## panel:penPrefs
Pen and tablet preferences: the pressure calibration curve (by hand or with a press-soft / press-hard test), palm rejection and two-finger touch navigation. Stored in this browser, not in the document.

## panel:tween
Tweening for the active layer: turn the tween on or off, the key type of the key at the playhead (smooth, linear, flat, hold, custom with in / out speeds), the segment at the playhead (on / off, timing curve, arc), pairs (Pairs view, re-pair by order / nearest / shape, direction, unpair), layer options (missing partner, stepping, different Looks, match corners), make real (make key here, bake, bake on 2s, remove), and Morph to / Blend strokes for selected strokes. See [Tweening](../tutorials/tweening.md).
