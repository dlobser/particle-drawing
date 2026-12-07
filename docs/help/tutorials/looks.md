# Looks: how strokes are drawn

You will make a new Look, build its style stack (particles, ribbon, plain line), and give it to one stroke, to many strokes, and to the strokes you draw next.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Brush or Look?

The app splits "how you draw" from "how it renders":

- The **brush** ([[panel:Brush]] panel, Draw and Edit workspaces) is what happens while the pen moves: width, opacity, how pressure and speed change them (the dynamics grid), stabiliser. Brush settings belong to the editor, not to the project.
- The **Look** ([[panel:Look]] panel, every workspace) is what the stroke is made of on screen: a stack of styles such as a particle line, a ribbon and a plain line, with all their settings. Looks are saved in the project.

Every stroke remembers which Look it uses. Many strokes can share one Look; editing that Look changes all of them at once, on every frame. A saved library brush carries both: its brush settings and a full copy of its Look (see [The brush library](brush-library.md)).

## Steps
1. Draw two or three strokes with the [[tool:Brush]] ([[key:B@painter]]).
2. Open the [[panel:Look]] tab in the right dock.
   *You should see:* a list of the project's Looks. Each row has a colour swatch, the name, the number of strokes using it, and a `⋯` button. The Look for new strokes has a "new" badge; the project's default Look has a "default" badge.
3. Make sure nothing is selected ([[key:Escape]]), then click [[panel:Look > New Look]].
   *You should see:* a new Look named "Look" (or "Look 2", "Look 3"… if that name is taken) with the "new" badge. It has one style, Particle line, with default settings. The strokes you draw from now on use it.
4. Rename it: type in the [[panel:Look > Name]] field below the buttons (or use `⋯` > [[ui:Rename]]).
5. Add a style: open [[panel:Look > Add style…]] and choose Ribbon line.
   *You should see:* a second style card under the first. Each card has its own settings and, at the top, `▲` (move up) and `✕` (remove).
6. Order matters: styles are drawn top to bottom, so the first card is underneath. Click `▲` on the Ribbon line card to put it under the particles.
7. Change a few settings and watch the viewport: on the Particle line card, [[panel:Look > Density]] (default 0.6) and [[panel:Look > Dot size]] (default 1.6); on the Ribbon line card, [[panel:Look > Width scale]] (default 1) and [[panel:Look > Opacity]].
8. Draw a new stroke.
   *You should see:* it uses your new Look. The old strokes do not change: they keep their own Look.

### Give a Look to strokes you already drew
9. Select one stroke with [[tool:Select stroke]] ([[key:V@painter]]).
   *You should see:* the panel now edits that stroke's Look, and the row above the buttons is labelled "Stroke" with a list of Looks.
10. Click your new Look in the list at the top of the panel (its tooltip says "assign … to the 1 selected stroke(s)"). One undo step.
11. For many strokes, select them (with [[tool:Select stroke]], drag a box starting on empty canvas, or Shift-click to add; [[key:Ctrl+A]] selects every stroke in the frame) and do any one of these:
    - click a Look in the panel's list (or pick it in the list labelled "N strokes");
    - [[menu:Stroke > Assign Look]] and pick the Look from the submenu (the current one has a tick);
    - [[panel:Look > Assign to selection]] or [[menu:Stroke > Apply active Look to selection]]: both give the selected strokes the Look for new strokes.
12. To find all strokes that share a Look, select one of them and click [[panel:Outliner > Similar:]] Look in the [[panel:Outliner]]. Each stroke row in the Outliner also shows a small swatch for its Look (hover it for the Look's name).

### Choose the Look for new strokes
13. With nothing selected, click a Look in the list. With strokes selected, click [[panel:Look > Use for new strokes]] to use the Look you are looking at.
    *You should see:* the "new" badge moves to that Look.

## Why it works / what to know
- The line under the [[panel:Look > Name]] field says how many strokes use the Look and warns "edits change all of them" when it is shared. To change only some strokes, select them and click [[panel:Look > Make unique]]: they get their own copy.
- Ends and corners of a particle line: [[prop:Ends]] is [[ui:Round]] by default, so a line ends in a half disc as wide as the band of dots (its width plus scatter) instead of a cut-off edge; [[ui:Flat (cut off)]] gives the old square ends and [[ui:Tapered point]] a point. The same shape is used for the moving end while a line draws on and, with [[prop:Dash ends]] on [[ui:Like the ends]], for dashes. [[prop:Corners]] [[ui:Round]] fills the outside of a hard corner with a fan of dots and takes out the doubled dots inside it. The [[ui:Plain line]] style has round [[prop:Ends]] too.
- Lines into depth (seen from a rotated camera): on a particle line, [[prop:Depth thickness]] (units) and [[prop:Depth scatter]] extend the dots along the surface's normal. With [[prop:Depth shape]] [[ui:Tube (round)]] (the default) the line becomes a round tube: dots fill an ellipse as wide as the line and as deep as the thickness (thickness = width gives a round tube), the cross-section profile acts around the tube (an even profile fills it, an edge-heavy one makes it hollow), the scatter cloud is round, and the tube gets thinner where pressure makes the line thinner. [[ui:Sheet (flat extrusion)]] gives the older look: a flat band pushed into depth. On a ribbon line, [[prop:Tube depth]] (0 = flat ribbon, 1 = a round tube as deep as it is wide) turns the strip into a tube with flat ends, [[prop:Tube sides]] around it; a texture runs along it and across both halves of the tube.
- [[panel:Look > Duplicate]] copies the Look you are looking at and assigns the copy to the selection (or uses it for new strokes when nothing is selected).
- `⋯` > [[ui:Delete…]] removes a Look; its strokes switch to the project default Look. The default Look, and the last remaining Look, cannot be deleted. Undo restores it.
- The panel shows "Using the project default Look." when you have not chosen a Look for new strokes. There is no control to change which Look is the project default.
- If the selected strokes use different Looks, the list shows "(mixed)" and the panel edits the first selected stroke's Look.
- The [[panel:Look]] panel also has the Look's accumulation settings ([[prop:Accumulate]], [[prop:Accumulation seed]]); see [Accumulation rendering](accumulation-rendering.md).
- Partial: a stroke can override single style settings of its Look inside the file, but there is no Inspector control for it yet. The [[panel:Inspector]]'s [[prop:Look]] row shows the Look's internal id; use the [[panel:Look]] panel instead of typing there.

### Share a Look between projects
- [[menu:Render > Export Look preset]] saves the Look for new strokes (the one with the "new" badge, not the selected stroke's) as a `.pdpreset.json` file, with the profile curves and images it uses.
- [[menu:Render > Import preset…]] reads such a file. A Look preset is added to the project as a new Look and becomes the Look for new strokes. (A brush preset file sets the brush instead.)
- The [[panel:Brush Library]] can also import an old Look `.pdpreset.json`: it becomes a library brush with your current brush settings.

## If it doesn't work
> - **Clicking a Look changed my strokes instead of the next stroke** — strokes were selected, so the click assigned it to them. Undo ([[key:Ctrl+Z]]), press [[key:Escape]], and click the Look again.
> - **Editing a Look changed strokes I did not want to change** — they share the Look. Undo, select the strokes you want to change, click [[panel:Look > Make unique]], then edit.
> - **[[panel:Look > Use for new strokes]] is greyed out** — it works only with strokes selected. With nothing selected, click the Look in the list instead.
> - **[[menu:Render > Export Look preset]] saved the wrong Look** — it saves the Look for new strokes. Click the Look you want with nothing selected, then export.
> - **[[ui:Delete…]] is greyed out** — that Look is the project default, or the only Look.

## Related
- [The brush library](brush-library.md)
- [Smear and the wet brush](smear-and-wet-brush.md)
- [Accumulation rendering](accumulation-rendering.md)
- [Select, move and transform](select-move-transform.md)
