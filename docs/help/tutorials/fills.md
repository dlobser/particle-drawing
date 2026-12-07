# Fills

Fill closed shapes with a colour, an image texture or scattered particles. A fill is drawn from the strokes around it, so it moves and changes shape when they do. Inner strokes can cut holes, and a shape inside a hole is filled again.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. In the [[ws:Draw]] workspace draw a large closed shape with the [[tool:Brush]] ([[key:B]]), then a smaller shape inside it. A line that does not close is closed with a straight line between its ends.
2. Pick the [[tool:Fill]] tool ([[key:G]]) and click between the two shapes.
   *You should see:* the big shape is filled in the current ink colour and the small one stays empty: with [[panel:Fill > Fill tool leaves enclosed strokes empty]] on (the default), strokes inside the clicked outline become holes. The status line says "Filled with 1 hole".
3. Click inside the small shape with the same tool.
   *You should see:* clicking an existing fill selects it instead of filling again. Hold Shift while clicking a fill to give it the current ink colour and the Fill Look chosen in the panel.
4. Open the [[panel:Fill]] panel (right dock). With the fill selected you see its [[prop:Draw]] and [[prop:Rule]] settings, the list of [[panel:Fill > Outlines]] (the first is the outline, the rest are holes or contours) and its Look.
5. Select the [[tool:Edit strokes and points]] tool and move a point of the big outline.
   *You should see:* the fill follows the edit at once. Keyed transforms, shape keys, tweens and forces such as Noise move the fill the same way, because it is rebuilt from the outlines every frame.
6. Now make a fill by selection instead: select one or more strokes with [[tool:Select stroke]] ([[key:V]]) and choose [[menu:Stroke > Fill selection]] ([[key:Ctrl+Shift+F]]).
   *You should see:* one fill from all the selected strokes; the inner ones become holes. The fill is drawn just below its first outline.
7. To add a hole later, select the fill (or one of its outlines) together with the new stroke and choose [[menu:Stroke > Add selection to fill as hole]] ([[key:Alt+H]]). To take a stroke out again, select it and choose [[menu:Stroke > Remove from fill]] (or click x next to it under [[panel:Fill > Outlines]]).
8. Change the look: click [[panel:Fill > New texture Look]] or [[panel:Fill > New particle Look]], then pick it in [[panel:Fill > Fill Look]] under the selected fill. Set [[prop:Fill with]] to **Solid colour**, **Image texture** or **Scattered particles**.
   *You should see:* for a texture, pick an image in [[prop:Texture]] and adjust [[prop:Tile size]], [[prop:Rotation]], [[prop:Offset X]] and [[prop:Offset Y]]. For particles, set [[prop:Density]] (dots per 10 x 10 units), [[prop:Dot size]], [[prop:Position jitter]] and [[prop:Boil]].
9. To fill every new line as you draw, tick [[panel:Fill > Fill new brush strokes as I draw]] and draw with the [[tool:Brush]].
10. To delete a fill and keep its outlines, select it and choose [[menu:Stroke > Remove fill]] (or press Delete). Undo brings it back.

## Why it works / what to know
- **A fill is a stroke without points of its own.** It names its outline strokes, lives in a drawing like any stroke (its layer and frames), appears in the outliner and can be selected, copied, deleted and undone. Copying a fill together with its outlines makes the copy use the copied outlines.
- **Holes use the even-odd rule** by default: each outline you cross switches between inside and outside, so a shape inside a hole is filled again. [[prop:Rule]] **Non-zero (by direction)** fills by the direction the lines were drawn in instead.
- **Draw order**: [[prop:Draw]] **Below its first outline** (default) or **Above its outlines**. The default for new fills is [[panel:Fill > Draw]] in the panel.
- **Fill Looks** are ordinary Looks holding fill styles (**Fill (fills only)**). Lines never draw fill styles and fills only draw fill styles, so one Look can hold both. Several fill styles stack: a texture with particles on top, for example. Editing a shared Look changes every fill that uses it; [[panel:Fill > Own Look]] gives the selected fill a new one.
- [[prop:Colour from]] **The fill (its colour)** uses the fill's own colour (the ink colour when it was made); **This style** uses the style's [[prop:Style colour]]. [[prop:Tint with colour]] multiplies a texture by that colour.
- **Particles** sit on a grid fixed to the drawing plane, so changing an outline reveals or hides dots at the edge instead of reshuffling them. [[prop:Max dots]] caps the count; above it the dots spread out.
- A fill works in renders, accumulation passes, onion skin and the image cache.
- **Known gaps:** symmetry copies of an outline are not filled; texture images are stored at 1024 x 256 per image, so large tiles look soft; a fill's own transform is ignored (move the outlines); particles ignore the Quality panel's density scale; with "Fill new brush strokes as I draw" the fill is a second undo step after the stroke. The Fill tool finds outlines in the view (flat on screen) and fills one outline per click.

## If it doesn't work
> - **The Fill tool did nothing** — the click was not inside any closed (or closable) stroke on the current frame and layer.
> - **The hole is filled** — the inner stroke is not part of the fill. Select both and use [[menu:Stroke > Add selection to fill as hole]] ([[key:Alt+H]]), or check that [[prop:Rule]] is even-odd.
> - **The fill covers its outline** — set [[prop:Draw]] to **Below its first outline**.
> - **Deleting an outline removed the fill** — a fill is deleted with its last outline; undo brings both back.
> - **The texture is blank** — no image is picked in [[prop:Texture]], or [[prop:Fill with]] is not **Image texture**.

## Related
- [Looks: how strokes are drawn](looks.md)
- [Select, move and transform](select-move-transform.md)
- [Shape keys](shape-keys.md)
- [Menus reference](../reference/menus.md#menu-stroke)
