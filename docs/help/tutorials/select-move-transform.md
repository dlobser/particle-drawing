# Select, move and transform

Learn which selection and transform tool does what, which ones can drag a box, and how to work on single points with soft selection.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. Draw three or four lines with the [[tool:Brush]] ([[key:B]]).
2. Pick [[tool:Select stroke]] ([[key:V]]). Click a line to select it. Shift+click adds a line, Ctrl+click removes one.
3. Still with [[tool:Select stroke]], press on empty canvas and drag a box over two lines.
   *You should see:* a dashed blue box; every line the box touches is selected when you let go (Shift adds to the selection, Ctrl removes, and the box turns red). A click on empty canvas without dragging clears the selection.
4. Press on one of the selected lines and drag.
   *You should see:* the whole selection moves with the pen, as one undo step.
5. Pick [[tool:Move]] ([[key:W]]).
   *You should see:* the manipulator at the centre of the selection. Drag an arrow to move along one axis, or the centre square to move freely. Ctrl snaps, Shift constrains, middle-drag repeats the last axis, Escape cancels a drag.
6. Try [[tool:Rotate]] ([[key:E]]) and [[tool:Universal manipulator]] ([[key:Y]]) the same way. [[tool:Scale]] is [[key:R@maya]] in the [[ws:Edit]], [[ws:Animate]] and [[ws:Render]] workspaces; in [[ws:Draw]] the R key is [[tool:Rotate view]] ([[key:R@painter]]), so pick Scale from the toolbar there.
7. Hold D and drag the manipulator's move handles: they now move the pivot without moving the lines, and rotation and scale turn around the new pivot. [[panel:Transform > Edit pivot (D)]] in the [[panel:Transform]] panel does the same as holding D.
8. Make the manipulator easier to grab with [[menu:View > Manipulator: bigger]] ([[key:Ctrl+Shift+=]]) or [[menu:View > Manipulator: smaller]] ([[key:Ctrl+Shift+-]]). [[menu:View > Manipulator: next axis space]] ([[key:Alt+W]]) cycles the axis directions.
9. Now edit points. Pick [[tool:Edit strokes and points]] ([[key:T]]), click a line, and press [[key:F8]] ([[menu:Select > Toggle stroke / point level]]).
   *You should see:* square handles on the line's points. Selected points are yellow.
10. Drag a box (or a lasso, see below) around some points, then drag one of them: all selected points move. Double-click a line to select all of its points.
11. Press [[key:Ctrl+=]] ([[menu:Select > Grow point selection]]) and [[key:Ctrl+-]] ([[menu:Select > Shrink point selection]]) to grow or shrink the point selection along the line. [[key:Ctrl+I]] inverts it, [[key:Ctrl+Shift+A]] selects all points.
12. Turn on soft selection with [[key:Shift+B]] ([[menu:Select > Soft selection on / off]]) and drag a point again.
    *You should see:* nearby points follow with less and less strength, shown in orange. Set the reach with [[panel:Edit > Radius]] in the [[panel:Edit]] panel.
13. For exact values, use the [[panel:Transform]] panel: [[panel:Transform > Translate]], [[panel:Transform > Rotate]] and [[panel:Transform > Scale]] of the first selected object, plus [[panel:Transform > Freeze]] and [[panel:Transform > Reset]].

## Key a line's transform
1. Hold the line's drawing for 30 frames or so (in the [[panel:Timeline]]'s [[ui:Frames]] tab), select the line, go to frame 0 and click the key button (◇) beside [[panel:Transform > Translate]] in the [[panel:Transform]] panel. In [[ws:Edit]] and [[ws:Animate]], [[key:S@maya]] ([[menu:Animate > Key transform]]) keys position, rotation and scale at once.
2. Go to frame 24 and move the line with [[tool:Move]] ([[key:W]]) or type a value. Between keys (or after the last one) the move is *pending*: you see it, the key button is tinted, and changing frame throws it away. Click the key button to keep it. With [[ui:Auto key]] on, the move makes the key by itself.
3. Go to frame 12 and click the key button without changing anything: the new key holds exactly the position shown there, so the motion stays where it was (the key is smooth, so the speed around it evens out a little). Move the line and key again: it now passes through the new position.
4. On a frame that already has a key, moving the line (or typing) changes that key directly.
5. Open the [[ui:Curves]] tab of the [[panel:Timeline]]: the line's Position X / Y / Z curves show with their keys, framed to fit. Drag keys, their handles, or change their tangents there; [[key:A]] (on the curve area) frames everything again.

[[panel:Transform > Reset]] on a keyed line resets the transform at the current frame like any keyed edit (pending, or the key on a key frame). [[panel:Transform > Freeze]] is off while the transform is keyed: remove the keys first (freezing would bake one frame's transform into every frame).

## Why it works / what to know
Which tool does what:

| Tool | Key in Draw / other workspaces | Click | Drag on empty canvas | Drag a selected line |
|---|---|---|---|---|
| [[tool:Select stroke]] | [[key:V]] / [[key:V]] | Selects a line | Box select | Moves the selection |
| [[tool:Select only]] | [[key:Q]] / [[key:Q]] | Selects a line or a scene object's locator (camera, group) | Nothing (no box) | Nothing |
| [[tool:Move]], [[tool:Rotate]], [[tool:Universal manipulator]] | [[key:W]], [[key:E]], [[key:Y]] (same in both) | Selects a line or locator | Nothing (no box) | Moves the selection; handles move, rotate or scale |
| [[tool:Scale]] | none / [[key:R@maya]] | Selects | Nothing (no box) | Moves; handles scale |
| [[tool:Edit strokes and points]] | [[key:T]] / [[key:T]] | Selects a line or a point | Box or lasso select | Moves lines or points |

- **Only two tools drag a box:** [[tool:Select stroke]] and [[tool:Edit strokes and points]]. Only the Edit tool can lasso: set [[panel:Edit > Marquee]] to [[panel:Edit > Lasso]] in the [[panel:Edit]] panel (default [[panel:Edit > Box]]). The box selects lines it touches, on the current frame only.
- **Two ways to transform.** Move, Rotate, Scale and Universal change the line's transform (the line keeps its points and gets a position, rotation and scale on top, which you can key). The Edit tool bakes the change into the points themselves. Both use the same manipulator.
- **Inside the Edit tool, W, E, R and Y switch its manipulator** (move, rotate, scale, universal) instead of switching tools; the [[panel:Edit > Manipulator]] list in the [[panel:Edit]] panel does the same. D + click sets its pivot; [[panel:Edit > Pivot]] shows [[panel:Edit > selection centre]] or [[panel:Edit > custom (D + click)]] with a [[panel:Edit > Reset]] button.
- **Point level** ([[key:F8]], or [[panel:Edit > Level]]: [[panel:Edit > Strokes]] / [[panel:Edit > Points]] in the Edit panel) works on the selected lines' points. Bezier handles show for selected points ([[panel:Edit > Handles]] > [[panel:Edit > Show]]); green diamonds beside the points set the line's width there.
- **Soft selection**: [[panel:Edit > Radius]] defaults to 60 units, measured [[panel:Edit > Along stroke]] (default) or [[panel:Edit > In space]]; a [[panel:Edit > Falloff]] curve appears while it is on.
- **Manipulator settings** live in the [[panel:Transform]] panel (all workspaces): [[panel:Transform > Axis space]] (Object by default, then Parent, World, View, Surface), [[panel:Transform > Size]], [[panel:Transform > Snap move]] (10), [[panel:Transform > Snap rotate]] (15 degrees), [[panel:Transform > Snap scale]] (0.1). Snapping is applied while you hold Ctrl.
- [[menu:Edit > Select all strokes in frame]] ([[key:Ctrl+A]]) and [[menu:Edit > Deselect]] ([[key:Escape]]) work with any tool. [[key:F]] frames the selection in the view, [[key:A]] frames everything.
- The Edit panel's button [[panel:Edit > Use the Edit tool (A)]] names the old key: A is Frame all now, and the Edit tool is [[key:T]].
- Lines are picked within about 10 pixels, so thin particle lines are easy to hit. Clicking a symmetry copy selects its original.

## If it doesn't work
> - **Dragging on empty canvas does nothing** — you are on [[tool:Select only]], [[tool:Move]], [[tool:Rotate]], [[tool:Scale]] or [[tool:Universal manipulator]]; they have no box. Use [[tool:Select stroke]] ([[key:V]]) or [[tool:Edit strokes and points]] ([[key:T]]).
> - **R rotates the canvas instead of scaling** — in [[ws:Draw]], R is [[tool:Rotate view]]. Pick [[tool:Scale]] from the toolbar or use the [[ws:Edit]] workspace. [[menu:View > Reset view rotation]] ([[key:Shift+R@painter]]) straightens the view.
> - **W does not switch to the Move tool** — the Edit tool is active and W changes its manipulator. Press [[key:V]] first, or pick the tool from the toolbar.
> - **No point handles show** — select the line first, then press [[key:F8]] with the Edit tool.
> - **A line on another frame was not selected by the box** — box and click selection only see lines shown on the current frame.
> - **The manipulator is too small to grab with the pen** — [[key:Ctrl+Shift+=]] a few times.

## Related
- [Resample and smooth a line](resample-and-smooth.md)
- [Symmetry](symmetry.md)
- [Cameras](cameras.md)
- [Tools reference](../reference/tools.md#tool-select)
- [Transform panel](../reference/panels.md#panel-transform)
- [Edit panel](../reference/panels.md#panel-edit)
