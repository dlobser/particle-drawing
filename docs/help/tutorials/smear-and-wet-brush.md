# Smear and the wet brush

You will smudge finished lines with the Smear tool like a wet finger, replay the smudge as animation, and draw with a wet brush that picks up the colour of the lines it crosses.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps

### Smear existing lines
1. Draw a few strokes in different colours with the [[tool:Brush]] ([[key:B@painter]]), crossing each other.
2. Pick the [[tool:Smear]] tool ([[key:J@painter]], or [[menu:Stroke > Smear tool]]).
   *You should see:* a dashed purple circle around the cursor: the smear's reach.
3. Open the [[panel:Smear]] tab in the right dock (Draw, Edit and Animate workspaces). The top part, "Smear brush (J)", holds the tool's settings. Start with the defaults: [[panel:Smear > Strength]] 0.6, [[panel:Smear > Drag length]] 120, [[panel:Smear > Targets]] Current layer, [[panel:Smear > Affects]] Stroke and particles.
4. Drag across the lines, the way you would drag a finger through wet paint.
   *You should see:* the lines bend and their dots are carried along the drag, tinted with the colour picked up. A drag that touches no line leaves nothing (no undo step).
5. Change the reach: [[panel:Smear > Radius]] in pixels (0 = half the brush width). With the smear tool active, [[key:BracketLeft]] / [[key:BracketRight]] step the radius down / up. With [[panel:Smear > Pressure drives radius]] on, pressing harder widens it.
6. Try the other settings on a new drag:
   - [[panel:Smear > Pick-up]]: how fast the smear takes on colour. [[panel:Smear > Run out]]: how fast it runs dry.
   - [[panel:Smear > Pinch]]: below 1 gathers the carried ink toward your path, above 1 spreads it.
   - [[panel:Smear > Turbulence]]: a feathered, fluid edge.
   - [[panel:Smear > Falloff]]: Smooth, Linear, Sharp or Flat edge to the reach.
   - [[panel:Smear > Targets]]: Current layer, All visible, or Selected only (only the strokes you selected before smearing).
   - [[panel:Smear > Affects]]: Stroke shape (the line itself bends; ribbons follow), Particles only (only the dots move), or Stroke and particles (both).
   [[panel:Smear > Reset]] puts these back to the defaults.

### Edit, replay or bake a smear
7. Each drag is kept as its own "smear stroke": the lines under it are not changed, the smear only moves them on screen. Select the smear stroke in the [[panel:Outliner]] (it is the last stroke listed under its drawing).
   *You should see:* "Selected smear" in the [[panel:Smear]] panel, with [[panel:Smear > Animate head]], [[panel:Smear > Bake smear]], and the smear's own settings ([[prop:Smear on]], [[prop:Drag length]], [[prop:Strength]], [[prop:Pinch]], [[prop:Turbulence]], [[prop:Colour carry]], [[prop:Falloff]], [[prop:Affects]]) plus its draw-on settings.
8. Change [[prop:Strength]] or [[prop:Drag length]] there: the smudge updates. Untick [[prop:Smear on]] (or [[menu:Stroke > Smear on / off]]) to see the lines without it.
9. Click [[panel:Smear > Animate head]] (or [[menu:Stroke > Animate smear head (24 frames)]]) and play with [[key:Alt+P]].
   *You should see:* the smudge happen over 24 frames from the current frame, as if the finger moves through the paint. It keys the smear's draw-on [[prop:Head]] from 0 to 1; move or change those keys in the Timeline like any others.
10. [[menu:Stroke > Select smear targets]] selects the strokes the smear touched.
11. When you are happy, click [[panel:Smear > Bake smear]] (or [[menu:Stroke > Bake smear to shape keys]]).
    *You should see:* the smear stroke is gone, but the lines keep their smudged shape and colour: each touched line gets a shape key that follows the smear's head keys (or stays fully on if there were none). One undo step; undo brings the live smear back.

### Draw with a wet brush
12. In the [[panel:Smear]] panel, under "Wet brush (normal brush)", set [[panel:Smear > Wet]] to about 0.7.
13. Switch back to the [[tool:Brush]] and draw across your coloured lines.
    *You should see:* the new stroke starts with your ink colour and takes on the colour of each line it crosses, carrying it along.
14. Set [[panel:Smear > Push]] to about 0.5 and draw again.
    *You should see:* the lines you cross are also dragged a little along your new stroke. (Push adds a light smear stroke of its own, with half the [[panel:Smear > Drag length]].)
15. Set [[panel:Smear > Wet radius]] to a large number, for example 60, and draw a thin line.
    *You should see:* the thin line picks up and pushes ink in a band much wider than itself. 0 means half the brush width. With [[panel:Smear > Pressure drives radius]] on, pressure also scales the wet radius.

## Why it works / what to know
- The Smear tool and the wet brush use the same [[panel:Smear > Targets]], [[panel:Smear > Pick-up]] and [[panel:Smear > Run out]] settings.
- The smear settings are remembered by the app (not stored in the project). [[panel:Smear > Wet]], [[panel:Smear > Push]] and [[panel:Smear > Wet radius]] are saved with a library brush, so a "wet" brush stays wet (see [The brush library](brush-library.md)).
- A stroke drawn wet keeps the colour it picked up. Its [[prop:Wet]] value in the [[panel:Inspector]] sets how strongly that colour shows; you can key it.
- A Look can also make ink spread after it lands: [[prop:Bleed]] and [[prop:Bleed frames]] in the [[panel:Look]] panel.
- Checked in the app (per the build notes): smearing with J, replaying it by keying the head, and Stroke and particles differing from Stroke shape. The wet brush and Wet radius were added later and are not listed as checked by eye.
- The smear tool needs an unlocked layer with a drawing at the current frame.

## If it doesn't work
> - **The drag leaves nothing** — it touched no line that the [[panel:Smear > Targets]] setting allows (for example Current layer while the lines are on another layer). Set [[panel:Smear > Targets]] to All visible, or switch layer.
> - **The smudge is too weak** — raise [[panel:Smear > Strength]] (up to 2) and [[panel:Smear > Drag length]], or the [[panel:Smear > Radius]].
> - **The wet brush does not pick up colour** — [[panel:Smear > Wet]] is 0, or the crossed lines are outside the [[panel:Smear > Targets]] setting. Raise Wet and check Targets.
> - **I cannot find the smear's settings** — the "Selected smear" part shows only when a smear stroke is selected. Select it in the [[panel:Outliner]].
> - **[[menu:Stroke > Bake smear to shape keys]] is greyed out** — no smear stroke is selected. Select the smear itself, not the lines it moved.

## Related
- [Looks: how strokes are drawn](looks.md)
- [The brush library](brush-library.md)
- [Animate a line on](animate-a-line-on.md)
- [Forces and noise](forces-noise.md)
