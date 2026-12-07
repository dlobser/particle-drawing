# Simple mode: just animation

Switch off every dynamic feature at once and work like in a classic 2D animation package: draw frames, time them, key transforms and shapes, move cameras. Heavy scenes get fast again, and nothing is lost: switch it back off and every effect returns exactly as it was.

**Workspace:** any · **Time:** ~2 min

## Steps
1. Choose [[menu:View > Simple mode (animation only)]] or press [[key:Alt+M]].
   *You should see:* a check mark next to the menu item, a green [[ui:Simple mode]] button at the left of the status strip, and a simpler interface: the Forces menu, the Forces, Fluid, Echo, Effects, Feedback trail, Drivers, Smear, Tween and Depth panels and the force, field paint, smear and tween pairs tools are gone.
2. Draw and animate as usual: [[tool:Brush]], eraser, select and edit tools, Looks, layers, drawings and holds in the [[panel:Timeline]], onion skin, the [[ui:Dope sheet]] and [[ui:Curves]] tabs, transform keys, shape keys, property keys, cameras and audio playback all work.
3. Play the animation ([[menu:View > Play / pause]]).
   *You should see:* every frame shows its own drawing; lines are fully drawn; nothing wobbles, trails or blurs, so playback stays fast and the image cache can keep still strokes as pictures.
4. To get everything back, press [[key:Alt+M]] again, choose the menu item again, or click the [[ui:Simple mode]] button in the status strip.
   *You should see:* forces, echoes, tweens, draw-on and the other effects exactly as before, and all the menus and panels back.

## Why it works / what to know
- **What it turns off:** forces of every kind and vector fields, fluid, smear deformation and bleed, echo copies, feedback trails, drivers and expressions (including audio-driven values), in-betweens between drawings (tween), depth effects (fog, depth colour, focus blur), accumulation passes, motion blur and the progressive viewport, draw-on (Animate On, group reveal: lines show fully drawn), moving grain (Flow, Boil and Loop show as Hold) and scrolling ribbon textures.
- **What it keeps:** drawings and holds, onion skin, Looks and brushes, the wet brush colour a line picked up, symmetry copies (they are part of the drawing), dashes, shape keys, keyed transforms, keyed properties and keyed cameras, morph targets, imported meshes, bakes and the image cache, audio playback, import and export.
- **Nothing is deleted.** Forces, echoes, drivers, tween settings and draw-on keys stay in the file, untouched; they are only skipped while simple mode is on. The keymap editor and the help still list every command.
- **It is saved with the file** ([[prop:Simple mode]] in the project settings) and switching it is one undo step ([[menu:Edit > Undo]]).
- **Renders follow it.** A sequence or video rendered in simple mode looks like the viewport: one pass, no motion blur, no effects. Switch it off before the final render if you want the effects.
- Shortcuts of hidden commands do nothing in simple mode (for example the tween key [[key:Alt+T]]). If a hidden tool was active, the [[tool:Brush]] is selected.

## If it doesn't work
> - **An effect still shows** — it may be baked: echoes or tweens baked to drawings, or a smear baked to shape keys, are ordinary strokes and keys now. Undo the bake or delete the baked strokes.
> - **The Forces menu or a panel I need is missing** — simple mode is on. Look for the [[ui:Simple mode]] button in the status strip and click it.
> - **My render has no motion blur** — simple mode turns it off for renders too. Press [[key:Alt+M]] and render again.

## Related
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)
- [Tweening between drawings](tweening.md)
- [Baking and the image cache](baking-and-cache.md)
- [Menus reference](../reference/menus.md#menu-view)
