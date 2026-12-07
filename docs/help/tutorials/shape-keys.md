# Shape keys: keyframe the points of a line

Key a stroke's own shape over time: drag its points at one frame, drag them again at another, and the line moves between the poses. No duplicate strokes, no morph targets.

**Workspace:** [[ws:Edit]] (also [[ws:Animate]]) · **Time:** ~5 min

## Steps
1. Draw a line, then give its drawing room to move: in the [[panel:Timeline]]'s [[ui:Frames]] tab, hold the drawing for 30 frames or so (a persistent layer works too).
2. Pick the [[tool:Edit strokes and points]] tool ([[key:T]]) and select the line. Go to frame 0 and choose [[menu:Animate > Key shape]] ([[key:Alt+S]]). The same command is [[menu:Stroke > Key shape]] and the Key shape button in the Shape keys section of the [[panel:Edit]] panel.
   *You should see:* a **Shape** row with one key in the [[ui:Dope sheet]].
3. Go to frame 12. Switch to point level ([[key:F8]]), select two points and drag them.
   *You should see:* the line changes at once, and the Shape keys section says "changed, not keyed". Like any keyable value, this edit is pending: change frame and it is thrown away.
4. Choose [[menu:Animate > Key shape]] ([[key:Alt+S]]) again. Now step through frames 1–11: the points travel from the first pose to the second, and the point handles sit on the in-between shape. Dragging a point at an in-between frame starts from what you see.
5. Turn on [[ui:Auto key]] (in the [[ui:Dope sheet]] toolbar) and drag a point at frame 6: a third key appears there by itself. Editing on a key's own frame always edits that key.

## Timing and key types
- Each key has a type, as in [Tweening](tweening.md): **Smooth**, **Linear**, **Flat**, **Hold** or **Custom**. Pick it in the key list of the Shape keys section, or press [[key:Alt+K]] ([[menu:Animate > Cycle tween / shape key type]]) on a key's frame (or with shape keys selected in the dope sheet).
- Between two keys a timing curve (the CurveEditor under the key list, for the segment under the playhead) remaps the progress, with the same presets as tween segments.
- Move, scale, copy, paste and delete shape keys in the [[ui:Dope sheet]] like any key: moving a key moves that pose in time.
- The [[ui:Curves]] tab graphs the **timing** of the Shape row (a key holds a whole shape, not a number): up the side is the key number (first key at 0, the next at 1, …), across is time, and the curve shows how fast the line travels from pose to pose, with the key types and timing curves applied. Drag a key sideways to retime it (up and down does nothing), Delete removes it, and the toolbar's shape key type list sets Smooth, Linear, Flat, Hold or Custom for the selected keys (the key's colour shows its type). Select a key between two others and drag its handle: steeper makes it Custom with a higher speed through that pose, flatter slows it down. The first and last keys have no handles (their speed comes from their type).

## Options
- **Include width/colour curves** (on by default): keys also store the width and other line curves and the base colour, so a width-handle drag or a Line Curves edit is keyed too. Off: keys store only the points; width and colour edits change the stroke itself.
- **Key selected points only**: at point level, with only some points selected, Key shape makes a *partial* key that pins just those points; the other points keep following the keys around it. A stroke's first key is always whole.
- Keys may have different point counts (insert or delete points on one key): the points are matched along the line, so the other keys are not disturbed.

## Good to know
- Before the first key and after the last, the shape holds. Onion skin ghosts (stepping by frames) show the shape at the neighbouring frames, and motion blur sees the motion.
- [[menu:Animate > Remove shape keys]] deletes all of them; the line keeps the shape it shows at the current frame. Deleting the last key in the dope sheet instead returns the line to its own, unkeyed shape.
- Shape keys work with "Morph to…" (the morph blends from the keyed shape) and inside a tweened layer (the tween blends the key drawings' strokes as they are at that frame).
- Cut and join refuse lines that have shape keys: remove them first.
