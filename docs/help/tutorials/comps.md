# Comps and clips (precomps)

A project can hold several timelines, called comps. You can place one comp inside another as a clip, then move, trim, retime, transform and fade it, like a precomp in After Effects. This page walks through all of it, from a second comp to nesting, Precompose and rendering.

**Workspace:** [[ws:Animate]] · **Time:** ~20 min

## What a comp is
- **A comp** is one timeline with its own layers, drawings, strokes, cameras, forces, keys, length ([[prop:Frames]]), size ([[prop:Width]] × [[prop:Height]]) and [[prop:Background]]. Every project starts with one comp, named Main.
- **Shared by all comps:** Looks, the frame rate ([[prop:Frame rate]]), the render and accumulation settings, and the project seed. A Look edited in one comp changes in every comp.
- **A clip** is one placement of a comp inside another comp. It lives on a **comp layer**, a Timeline row marked ▣ that holds clips instead of drawings. You cannot draw on a comp layer.
- **The main comp** (★) is the one "Main comp" renders and the Forge link use. It does not have to be the comp you have open.

If you know After Effects: a comp layer is like a track that can hold several precomp layers one after another. Each clip has its own Speed, Time remap, transform and opacity.

## Steps

### Make a second comp
1. In the [[ws:Animate]] workspace, draw something short that moves: for example a ball over 24 frames (see [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)).
2. Open the [[panel:Comps]] panel (a tab in the right dock). It lists every comp with its length, seconds and size. The comp you are in is marked [[ui:open]].
3. Click [[panel:Comps > New]] (or [[menu:Comp > New comp]]). Type a name, for example Walk, and press Enter.
   *You should see:* a second row. The new comp is empty and gets the open comp's size, length and background. [[panel:Comps > Duplicate]] copies a comp with everything inside it instead. [[panel:Comps > Rename]] and [[panel:Comps > Delete]] do what they say; Delete asks first when clips use the comp, and removes those clips too (undo brings them back).

### Open comps and go back
4. Double-click the Walk row (or pick it and click [[panel:Comps > Open]]).
   *You should see:* an empty viewport and timeline. With two or more comps, the [[panel:Timeline]]'s tab row shows one tab per comp, and the status strip shows the open comp. Click a tab to open that comp.
5. Draw a few frames in Walk. Under **Open comp:** in the [[panel:Comps]] panel, set [[prop:Frames]], [[prop:Width]], [[prop:Height]] and [[prop:Background]] for this comp only. The frame rate is shared, so it is not there.
6. Click the Main tab to go back. Opening a comp is an undo step, so [[key:Ctrl+Z]] can also take you back to the comp you were in.

### Place a comp in another comp
7. In Main, drag the Walk row from the [[panel:Comps]] panel onto the [[ui:Frames]] tab of the [[panel:Timeline]]. Let go on empty space or on the top or bottom edge of a row.
   *You should see:* a preview of where it lands while you drag, then a new comp layer named after the comp, holding one clip bar with the comp's name. The clip starts where you dropped it and is as long as the comp. Its strokes show in the viewport.
   Without dragging: pick the comp in the panel and click [[panel:Comps > Add to timeline]] ([[menu:Comp > Add picked comp to timeline]]). It goes on the active layer at the playhead if that is a comp layer with room, else on a new comp layer above the active layer.
8. Double-click the clip bar (or right-click it and choose [[ui:Open comp]], or [[menu:Comp > Open selected clip's comp]]).
   *You should see:* Walk opens at the frame the clip shows at the playhead. The tab row now starts with [[ui:‹ Back]] and a trail such as Main › **Walk**. Click [[ui:‹ Back]] or a name in the trail (or [[menu:Comp > Back to parent comp]]) to return to Main at the frame where the clip shows what you were looking at, with the clip selected.

### Several clips on one comp layer
9. Drag Walk from the panel again, this time onto the middle of the comp layer's row.
   *You should see:* a second clip on the same row, at the nearest place where it fits. Clips on one comp layer never overlap: a comp layer shows at most one clip at a time. To show two copies at once, drop the second one on a row edge to get a second comp layer.

### Move, trim, split and duplicate
10. Drag a clip's body to move it. It snaps to frames, the playhead, markers, the ends of other clips and drawings, and it never lands on another clip. Drag it up or down onto another comp layer to move it there. Escape during a drag cancels it.
11. Drag the left or right edge of a clip to trim it. The content stays where it is in time: trimming the start hides the first frames, it does not slide the animation.
12. Click a clip, put the playhead inside it and press S, or right-click and choose [[ui:Split at playhead]] ([[menu:Comp > Split clips at playhead]]). The clip becomes two clips that play on as before.
13. Ctrl+D, or [[ui:Duplicate]] in the right-click menu ([[menu:Comp > Duplicate clips]]), puts a copy straight after the clip (on a new comp layer if there is no room). [[key:Ctrl+C]], [[key:Ctrl+X]] and [[key:Ctrl+V]] copy, cut and paste clips with their keys after you have clicked a comp layer; paste puts the first clip at the playhead. Delete removes the selected clips.
    Shift+click or Ctrl+click adds and removes clips from the selection, and dragging on an empty part of a comp layer selects the clips the box touches. Moving one of several selected clips moves them all.

### Retime a clip
14. Select a clip. The [[panel:Inspector]] shows it: **Clip of** and the comp's name, the [[ui:Comp]] it shows, [[prop:Mode]], [[prop:Visible]], [[prop:Opacity]], the transform, and the Time group.
15. Set [[prop:Speed]] to 50 (%). The clip gets twice as long and plays the same part of the comp at half speed. 200 plays it twice as fast in half the length. In the timeline, Alt+drag the clip's right edge to do the same by hand (stretch). [[ui:Speed…]] in the right-click menu asks for a percentage; a negative value plays it backwards.
16. Tick [[prop:Reverse]] (or [[ui:Reverse]] in the right-click menu) to play the clip backwards over the same frames.
17. [[prop:Source in]] is the first comp frame the clip plays. Change it to slip the animation inside the clip without moving the clip.
18. Drag the clip's right edge past the end of the comp. Then choose what plays there in the right-click menu under [[ui:Past the end of the comp]]: [[ui:Nothing]], [[ui:Hold the last frame]], [[ui:Loop]] or [[ui:Ping-pong]]. The same setting is [[prop:Past the end of the comp]] in the [[panel:Inspector]].
    *You should see:* with [[ui:Nothing]], the part past the end is hatched and shows nothing. With Loop or Ping-pong, small ticks mark each lap. The bar shows short marks for the clip's timing: the speed when not 100%, rev, loop, ping-pong, hold, freeze, remap, rendered, hidden.
19. Put the playhead on a pose you like and choose [[ui:Freeze frame here]]. The clip holds that comp frame for its whole length. [[prop:Freeze]] and [[prop:Freeze frame]] are in the Time group and can be keyed. [[ui:Unfreeze]] in the same menu turns it off.
20. For full control, choose [[ui:Time remap]] in the right-click menu (or tick [[ui:key the comp frame]] next to [[prop:Time remap]] in the [[panel:Inspector]]).
    *You should see:* a [[prop:Comp time]] row with two keys that keep the current timing to start with. [[prop:Comp time]] is the comp frame shown at each frame here. Go to a frame, type a value and click its key button (◇) to add a key: hold a pose, run backwards, speed up. Edit the curve in the [[ui:Curves]] tab of the [[panel:Timeline]]. Turning Time remap off goes back to Speed.

### Transform and fade a clip, with keys
21. With the clip selected, use [[tool:Move]], [[tool:Rotate]] or [[tool:Scale]] in the viewport, or type values in the [[panel:Inspector]]: [[prop:Position]], [[prop:Rotation]], [[prop:Scale]] and [[prop:Anchor]]. The anchor is the point of the comp (0 = the centre of its frame) placed at Position; rotation and scale turn around it.
22. Click a stroke of the clip in the viewport with [[tool:Select stroke]]: it selects the whole clip, not the stroke. To edit the strokes, open the comp.
23. Key a fade: go to the clip's first frame, set [[prop:Opacity]] to 0 and click its key button. Go 12 frames later, set it to 1 and key it again. Position, Rotation, Scale, Anchor, Opacity, Visible, Freeze, Freeze frame and Comp time can all be keyed. Keys are on this comp's frames, and they move with the clip when you move it.

### In this scene or rendered separately
24. Right-click the clip and look under [[ui:Draw it]]: [[ui:In this scene]] (the default) or [[ui:Rendered separately]]. The same choice is [[prop:Mode]] in the [[panel:Inspector]].
    - **In this scene**: the comp's strokes join this comp's 3D scene and are drawn through this comp's camera. They are sharp at any zoom, sit in depth with your other strokes, get this comp's depth effects (fog, focus blur), and forces in this comp that reach the comp layer push them. The inner comp's own camera is not used, and its layers are flattened: their opacity is kept, but blend modes, isolation, feedback trails and imported meshes are not. Grain boil and similar shader motion follow this comp's clock, not the clip's.
    - **Rendered separately**: the comp is rendered through its own camera at its own size, with its own layer blend modes and meshes, and placed here as a flat picture you can move, turn and scale. Everything in it follows the clip's time, so a frozen clip stops boiling. Being a flat picture, it is one card for depth of field and depth sorting, and this comp's forces do not move its strokes. Its sharpness follows how large it is on screen.
    Pick **In this scene** for characters and props that should live in your scene's space and camera. Pick **Rendered separately** when the comp must look exactly as it does on its own (blend modes, its own framing), when it uses imported meshes, or when it should freeze or retime completely.

### Nesting
25. Open Walk and place a third comp in it, then go back to Main. Main now shows Walk, which shows the third comp. Each level keeps its own timing and transform. Double-click through the levels; the trail shows the way back.
26. A comp cannot hold itself or a comp that already holds it. Such comps are greyed out in the [[ui:Comp]] list of the [[panel:Inspector]], and [[panel:Comps > Add to timeline]] explains why. Nesting stops after 16 levels.

### Precompose selected layers
27. In Main, select two or more drawing layers next to each other (select their cells in the [[ui:Frames]] tab, or the layers in the [[panel:Outliner]]). With nothing selected, the active layer is used.
28. Choose [[menu:Comp > Precompose selected layers…]] ([[key:Ctrl+Shift+C]]), or [[panel:Comps > Precompose…]].
    *You should see:* a dialog with [[ui:Name]], [[ui:Draw it]] ([[ui:In this scene]] or [[ui:Rendered separately]]) and a short list of what will not come along, if anything applies to these layers. Click [[ui:Precompose]].
29. The layers move into a new comp with their strokes, keys, drivers and the nodes only they use; render cameras are copied, so the new comp shoots the same shot. A comp layer takes their place with one clip from frame 0 for the whole length, at normal speed and with no transform. The picture stays the same when the layers were next to each other in the stack. Double-click the clip to open the new comp. It is one undo step.
    Precompose does not carry: forces attached to the moved layers or strokes (they stay in this comp), fills whose outline strokes stay behind, Animate On setups (run [[menu:Animate > Animate On…]] again inside the comp), selection sets, audio and markers.

### Render a chosen comp, or the main comp
30. Make the comp you deliver the main comp: click the ☆ in front of its name in the [[panel:Comps]] panel, click [[panel:Comps > Set as main]], or open it and choose [[menu:Comp > Set open comp as main]]. The ★ moves to it.
31. In the [[panel:Render]] panel, with two or more comps, a [[panel:Render > Comp]] row appears: [[ui:Open comp]] (what the viewport shows), Main comp, or any comp by name.
    *You should see:* when it is not the open comp, a note that it renders that comp with its own size, frames and camera. Frame range and size come from that comp. The choice lasts for this session; it is not saved in the project.

## Why it works / what to know
- **The open comp is the document.** Tools, panels and the timeline always work on the comp that is open. To edit what is inside a clip, open its comp.
- **Time maps frames to frames.** Clip timing is in this comp's frames; the frame rate is shared by every comp.
- **Keys inside a comp follow the clip's time**, fractions included: a clip at 50% plays keys, tweens, draw-on, forces and fluid caches in slow motion.
- **Undo** follows you: an edit made in another comp is undone after the step that opened that comp is undone.
- The limits of clips are listed in [Known limitations](../known-limitations.md#comps-and-clips).

## If it doesn't work
> - **"... is a comp layer: draw on a drawing layer"** — the active layer is a comp layer. Click a drawing layer, or double-click a clip to open its comp and draw there.
> - **The comp will not go into the timeline** — it already contains the comp you are in (it would loop), or it is the comp you are in. The [[panel:Comps]] panel says which.
> - **A dropped clip landed on a new row** — there was no room on that comp layer, or you let go on a row edge. Clips on one comp layer cannot overlap.
> - **The clip shows nothing for a while** — the clip runs past the end of its comp with [[ui:Nothing]] (hatched). Pick [[ui:Hold the last frame]], [[ui:Loop]] or [[ui:Ping-pong]], or trim it.
> - **A frozen clip still shimmers** — in [[ui:In this scene]] mode, grain boil follows this comp's clock. Use [[ui:Rendered separately]].
> - **The clip looks different from its comp** — in [[ui:In this scene]] mode it uses this comp's camera and drops inner blend modes and meshes. Use [[ui:Rendered separately]].
> - **S, Delete or Ctrl+C act on strokes or cells, not clips** — click the comp layer in the timeline first; the keys follow the last thing clicked there.

## Related
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)
- [Select, move and transform](select-move-transform.md)
- [Render a sequence and video](render-sequence-and-video.md)
- [Known limitations](../known-limitations.md#comps-and-clips)
- [Menus reference](../reference/menus.md#menu-comp)
