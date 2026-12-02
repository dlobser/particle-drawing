# Animate a line on

Draw one line and make it draw itself over a second of animation with Animate On. You will also learn why a line you just drew disappears when you move to the next frame, and how to stop that.

**Workspace:** [[ws:Draw]] · **Time:** ~5 min

## Steps
1. Start a new project with [[menu:File > New]] ([[key:Ctrl+Alt+N]]) and switch to the [[ws:Draw]] workspace.
2. Make sure the [[panel:Timeline]] panel is open in the bottom dock and its [[ui:Frames]] tab is showing. Press [[key:Home]] to go to frame 0.
3. Pick the [[tool:Brush]] ([[key:B]]) and draw one line.
   *You should see:* on the layer row of the [[ui:Frames]] tab, a solid cell on frame 0 only. That cell is a drawing with an exposure of one frame.
4. Press [[key:ArrowRight]] to step to frame 1.
   *You should see:* the line is gone. At most a faint red-tinted ghost of it shows, which is the onion skin, not the line. This is the TVPaint rule: a new drawing lasts one frame, and a frame with no drawing shows nothing on that layer.
5. Press [[key:Home]] to go back to frame 0. Pick [[tool:Select stroke]] ([[key:V]]) and click the line to select it.
6. Choose [[menu:Animate > Animate On…]] ([[key:Ctrl+Shift+D]]). The dialog opens and the line starts looping its animation in the viewport ([[ui:Live preview]] is on).
   *You should see:* a box that starts with [[ui:The drawing is shorter than the animation.]] and a drop-down under it.
7. In [[ui:Timing]], pick [[ui:Fixed duration]] and type 24 in the frames field. (The default is Speed, 1200 units per second, so a short line finishes in a few frames.)
8. Leave the drop-down in the box on [[ui:Extend the drawing's exposure to frame]] … (it names the last frame of the animation). This is the default, and the dialog remembers your last choice.
9. Click [[ui:Apply]].
   *You should see:* the cell on frame 0 now has a lighter hold bar running to the end of the animation. Changing the exposure and writing the keys is one undo step.
10. Press [[key:Alt+P]] ([[menu:View > Play / pause]]) to play.
    *You should see:* the line draws itself from its first point to its last over 24 frames, then stays.

### Variation: put the line on a persistent layer instead
1. Undo with [[key:Ctrl+Z]], select the line again and open [[menu:Animate > Animate On…]].
2. In the drop-down, pick [[ui:Move the strokes to a persistent layer (shown on every frame)]], then [[ui:Apply]].
   *You should see:* a new layer row named after your layer with "(animated)" added, one bar over the whole project with the text [[ui:persistent (animate with keys)]]. The line is moved there. If a persistent layer already sits above your layer, the line goes into that one instead.

### Variation: make the drawing longer yourself
Before you run Animate On, lengthen the drawing's exposure: put the playhead on the drawing and use [[menu:Animate > Hold longer]] ([[key:Alt+Shift+ArrowRight]]) once per frame, or drag the right edge of the cell in the [[ui:Frames]] tab (the cursor changes to a left-right arrow on the edge). When the drawing already lasts as long as the animation, the dialog shows no exposure box.

### Variation: run it again
Open [[menu:Animate > Animate On…]] on the same line. It opens with the settings you used last time and shows [[ui:Re-run]]. [[ui:Replace]] wipes the keys the previous run made. [[ui:Add After]] keeps them and starts the new animation after the last one. If you changed or added keys by hand, the dialog lists them and lets you pick [[ui:wipe them too]] or [[ui:keep them]]. [[menu:Animate > Clear Animate On]] removes the keys and shows the line fully again.

## Why it works / what to know
- **Drawings and exposure.** A layer holds drawings. Each drawing starts on a frame and is shown for a number of frames (its exposure, or hold). Frames between drawings are empty. New projects start with one drawing of one frame on frame 0.
- **Drawing on an empty frame** makes a new one-frame drawing there. To change that, open the onion skin settings (the gear button in the [[ui:Frames]] tab, tooltip [[ui:Onion skin settings]]). Under [[ui:Draw on an empty frame]], [[ui:New drawing, 1 frame (TVPaint)]] is the default; [[ui:New drawing, held to the next]] holds the new drawing until the next drawing or the end of the project. Under [[ui:Draw on a held frame]], the default [[ui:Adds to the held drawing]] draws into the drawing that is being held; [[ui:Starts a new drawing]] cuts the hold there. These are preferences of this browser, not saved in the file.
- **What shows before the first and after the last drawing** is set per layer in the same box: [[ui:Before first drawing]] and [[ui:After last drawing]]. The default shows nothing. Gaps between drawings stay empty whatever you pick.
- **Animate On** writes keys on each selected stroke's reveal (how much of the line is shown). Defaults: Reveal [[ui:Whole line]], Timing Speed 1200 units/s, Order [[ui:One after another]], Sequence by [[ui:Order drawn]], Direction Forward, Easing [[ui:Ease in-out]], Start [[ui:At playhead]], Exit None. With Start at playhead, the animation starts where the playhead was when you opened the dialog.
- **When the drawing is shorter than the animation**, the line would vanish at the end of the drawing, part-way through its own draw-on. The dialog offers three fixes: extend the exposure (later drawings on that layer move later by the same amount, and the option says so), move the strokes to a persistent layer, or [[ui:Leave it (the line disappears when its drawing ends)]]. A drawing left empty by the move is removed.
- **Drawing layers vs persistent (keyed) layers.** A drawing layer is frame-by-frame: drawings, holds, blank frames. A persistent layer has one drawing that covers the whole project, so its strokes are always there and you animate them with keys (Animate On, transforms, effects). Its hold cannot be dragged. Make one with [[menu:Animate > New persistent layer]] or the +Keyed button in the [[ui:Frames]] tab (tooltip [[ui:New persistent layer (one drawing for the whole project, for keyed strokes)]]).
- The reveal keys show in the Timeline's [[ui:Dope sheet]] tab when the stroke is selected.
- This was checked in a built copy of the app with synthetic pen events. It has not been tried with a real pen tablet (not verified).

## If it doesn't work
> - **[[menu:Animate > Animate On…]] is greyed out** — no stroke is selected. Select the line with [[tool:Select stroke]] ([[key:V]]) first.
> - **The line vanishes as soon as the playhead leaves frame 0** — the drawing is one frame long (the TVPaint default). Run Animate On with the extend or persistent option, or use [[menu:Animate > Hold longer]].
> - **The line draws on, then disappears near the end** — the exposure fix was set to [[ui:Leave it (the line disappears when its drawing ends)]]. Undo and pick another option; the dialog remembers your choice.
> - **Drawings later on the same layer moved** — extending an exposure pushes later drawings back (ripple). Undo and use the persistent layer option instead.
> - **The animation is over in two or three frames** — Timing is Speed (1200 units/s by default). Use [[ui:Fixed duration]] or [[ui:Fit to range]].
> - **Re-running wiped keys I had adjusted** — set the hand-edited keys option to [[ui:keep them]] before [[ui:Replace]].

## Related
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)
- [Echoes and dashes](echoes-and-dashes.md)
- [Select, move and transform](select-move-transform.md)
- [Menus reference](../reference/menus.md#menu-animate)
- [Timeline panel](../reference/panels.md#panel-timeline)
- [Glossary](../reference/glossary.md)
