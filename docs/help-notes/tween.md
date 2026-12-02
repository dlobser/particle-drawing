# Tweening: in-betweens, morphs and blends (notes for the help pages)

## Inbetween drawings (the main workflow)
1. Draw your drawing on frame 0, stroke by stroke.
2. Go to a later frame (for example 12) and draw it again **in the same order**: stroke 1 first, then stroke 2...
3. Turn the tween on: **Animate > Tween between drawings** (Alt+T), or the **⋯** button on the layer row in the Frames
   tab. To tween only part of a layer, select those cells first.
4. Step through frames 1-11: they are filled in. Stroke 1 moves to stroke 1, stroke 2 to stroke 2, and so on. A
   yellow bar with ticks joins the key cells in the Frames tab.

The key drawings stay ordinary drawings: edit them and the in-betweens follow. Drag a key cell to retime the tween.

## Key types (how motion passes through a key)
Click a key cell to get a small popover, or use the **Tween** panel (right side), or press **Alt+K** to cycle.
- **Smooth ●** (default): eases through the key, like the top of a bounce. At the first and last key it eases in / out.
- **Linear ◆**: a sharp corner at full speed, like a ball hitting the ground.
- **Flat ■**: comes to a full stop at the key.
- **Hold ▮**: keeps this pose until the next key.
- **Custom ★**: set an in speed and an out speed in the Tween panel (0 = stop, 1 = smooth, 2 = faster).
In and out sides can differ (the In / Out rows).

Try **Help > Bouncing ball tween**: three keys, ground (linear), top (smooth), ground (linear). The ball follows a real
arc with no extra keys. Change the top key to Linear to see the difference.

## Segment options (Tween panel, for the segment at the current frame)
- **Timing** curve: reshapes progress inside the segment (presets: ease in / out / in-out, overshoot, bounce, steps).
- **On / Off**: switch inbetweening off for one segment.
- **⌒ Arc…**: move along circular arcs (swings); click the pivot in the viewport.
- Layer options: **Missing partner** (fade, grow / shrink, draw on / off) for strokes with no partner,
  **Stepping** (on ones, twos, threes, fours), **Different Looks** (switch at 50% or blend), **match corners**.

## Fixing pairs
**Pairs view** (Alt+Y, or the button in the Tween panel) shows the two keys over each other, first key blue, next key
orange, with numbers. Click a stroke, then its partner in the other key. Dashed strokes and "?" have no partner.
Buttons: **By order**, **Nearest**, **Shape**; per pair **dir auto / reversed / as drawn** and **Unpair**.
Pairs are remembered by stroke, so reordering strokes later does not change them.

## Making in-betweens real
- Drawing on an in-between frame first turns that in-between into a key you can correct (preference in the Tween panel).
- **Animate > Make key from in-between** does the same without drawing.
- **Animate > Bake in-betweens to drawings** (or **on twos**): real drawings on every frame (selected cells or the whole
  layer). **Animate > Remove tween** keeps the key drawings.

## Morph one stroke into another
Select stroke A, then B (or only A, then click B): **Stroke > Morph to…** (Ctrl+Alt+M). A gets a **Morph** value
(0 = A, 1 = B) keyed from 0 to 1 over 12 frames; edit it in the Dope sheet, Curves or the Inspector (group Morph).
**Stroke > Add morph target** adds more shapes (2, 3...). B is hidden afterwards (Tween panel: hide / delete / keep).
**Stroke > Clear morph** removes the targets.

## Blend strokes (make N in-between lines)
Select two strokes, **Stroke > Blend strokes…** (Ctrl+Alt+B): count, spacing (even, ease, custom curve), blend
channels or keep A's, put the results in the same drawing or one per following frame, group them. The new strokes are
ordinary strokes without a pen recording.
