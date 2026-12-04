# Tweening between drawings

Draw two key drawings and let the app fill the frames between them. You will also time the motion through each key (the bouncing ball), fix which line goes to which, and make the in-betweens real drawings. At the end: morphing one stroke into another and blending N lines between two strokes.

**Workspace:** [[ws:Draw]] (also [[ws:Animate]]) · **Time:** ~10 min

## Steps: in-between two drawings
1. In the [[panel:Timeline]]'s [[ui:Frames]] tab, use a normal drawing layer (not a persistent layer; tweening does not work on those). Go to frame 0 and draw your drawing, stroke by stroke.
2. Go to a later frame, for example 12, and draw it again **in the same order**: stroke 1 first, then stroke 2, and so on. The order is how strokes are paired at first.
3. Turn the tween on with [[menu:Animate > Tween between drawings]] ([[key:Alt+T]]), or the button Tween “Layer 1” (it shows your layer's name) in the [[panel:Tween]] panel (right dock; shown in Draw and Animate). To tween only part of a layer, select those cells first.
   *You should see:* a yellow bar with ticks joining the key cells in the [[ui:Frames]] tab.
4. Step through frames 1–11 ([[key:ArrowRight]]). They are filled in: stroke 1 moves to stroke 1, stroke 2 to stroke 2.
5. Edit a key drawing: the in-betweens follow. Drag a key cell in the [[ui:Frames]] tab to retime the tween.

## Steps: timing through the keys (the bouncing ball)
1. Choose [[menu:Help > Bouncing ball tween]] (or [[panel:Tween > Try: bouncing ball]]). It makes a new layer with three keys: ground, top, ground.
2. Play it ([[key:Alt+P]]). The ball follows a real arc with no extra keys: the ground keys are **Linear** (a sharp corner at full speed), the top key is **Smooth** (eases through, like the top of a bounce).
3. Go to the top key's frame. In the [[panel:Tween]] panel, the key section shows its key type. Click **Linear** for the top key and play again: the ball now changes direction sharply at the top. Put it back to **Smooth**.
4. Key types: **Smooth** (default; eases through the key, and eases in / out at the first and last key), **Linear** (sharp corner at full speed), **Flat** (comes to a full stop), **Hold** (keeps this pose until the next key), **Custom** (set an [[ui:In]] and [[ui:Out]] speed: 0 = stop, 1 = smooth, 2 = twice as fast). [[menu:Animate > Cycle tween / shape key type]] ([[key:Alt+K]]) cycles smooth / linear / flat / hold on the key at the playhead. You can also click a key cell for a small popover.

## Steps: fixing which line goes to which
1. Go to a frame inside a segment. In the [[panel:Tween]] panel, the Pairs section ("Pairs (N paired)") lists the pairs.
2. Click [[ui:⇄ Pairs view]] (or press [[key:Alt+Y]], the [[tool:Tween pairs]] tool). The two keys show over each other: first key blue, next key orange, with numbers. Dashed strokes and "?" have no partner.
3. Click a stroke, then its partner in the other key.
4. Or re-pair all at once: [[panel:Tween > By order]], [[panel:Tween > Nearest]] (closest centres) or [[panel:Tween > Shape]] (similar length and shape). Per pair you can flip the direction (auto / reversed / as drawn) or [[panel:Tween > Unpair]].

## Steps: making the in-betweens real
1. Drawing on an in-between frame first turns it into a key you can correct (a preference in the [[panel:Tween]] panel).
2. [[menu:Animate > Make key from in-between]] (or [[panel:Tween > Make key here]]) does the same without drawing.
3. [[menu:Animate > Bake in-betweens to drawings]] or [[menu:Animate > Bake in-betweens on twos]] makes real drawings on every in-between frame (selected cells, or the whole layer); those segments switch off.
4. [[menu:Animate > Remove tween]] removes the tween and keeps the key drawings.

## Morph one stroke into another
1. Select stroke A, then stroke B (or only A, then click B after the command).
2. Choose [[menu:Stroke > Morph to…]] ([[key:Ctrl+Alt+M]]).
   *You should see:* A gets a **Morph** value (0 = A, 1 = B), keyed from 0 to 1 over 12 frames. B is hidden (the [[panel:Tween]] panel sets whether B is hidden, deleted or kept).
3. Edit the Morph value in the [[ui:Dope sheet]], the [[ui:Curves]] tab or the [[panel:Inspector]]. [[menu:Stroke > Add morph target]] adds more shapes; [[menu:Stroke > Clear morph]] removes them.

## Blend strokes: N lines between two strokes
1. Select two strokes and choose [[menu:Stroke > Blend strokes…]] ([[key:Ctrl+Alt+B]]).
2. Set the count and spacing (even, ease, custom curve), whether channels (width, colour…) blend or keep A's, and where the results go ([[ui:In the same drawing]] or [[ui:One per frame after A's drawing]]); optionally group them. Click [[panel:Tween > Blend]].
   *You should see:* new ordinary strokes stepping from A to B. They have no pen recording, so Re-run dynamics does nothing on them.

## Why it works / what to know
- The key drawings stay ordinary drawings. Pairs are remembered by stroke, so reordering strokes later does not change them.
- Segment options in the [[panel:Tween]] panel (for the segment at the current frame): a [[ui:Timing (progress → pose)]] curve with presets (ease in / out / in-out, overshoot, bounce, steps), on / off for that segment, and [[ui:⌒ Arc]] to move along circular arcs about a pivot you click in the viewport.
- Layer options: [[ui:Missing partner]] (fade, grow / shrink, draw on / off) for strokes without a partner, [[ui:Stepping]] (on ones to on fours), [[ui:Different Looks]] (switch at 50% or blend) and [[ui:match corners]].
- Tweening was added at the time this help was written. It is described from its code and its developer's notes and has not been checked by hand in the running app (not verified).

## If it doesn't work
> - **Nothing is filled in between.** — The tween is off, or the layer is a persistent layer, or there is only one key drawing. Check [[menu:Animate > Tween between drawings]] and draw a second drawing later on the same layer.
> - **Lines swap or cross over during the in-between.** — They were paired by drawing order and you drew them in another order. Open [[ui:⇄ Pairs view]] and re-pair, or use [[panel:Tween > Nearest]] or [[panel:Tween > Shape]].
> - **A line flips direction halfway.** — The pair's direction is wrong. Cycle it (auto / reversed / as drawn) in the pairs list.
> - **A stroke fades in or grows from a point.** — It has no partner in the other key; [[ui:Missing partner]] decides what happens.
> - **The ball stops at the top.** — The top key is **Flat** or **Hold**. Set it to **Smooth**.

## Related
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)
- [Animate a line on](animate-a-line-on.md)
- [Tween panel](../reference/panels.md#panel-tween)
- [Animate menu](../reference/menus.md#menu-animate)
