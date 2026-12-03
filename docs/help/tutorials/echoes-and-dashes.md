# Echoes and dashes

You will give a moving stroke a trail of fading copies (an echo), turn the copies into real strokes, and break a line into travelling dashes.

**Workspace:** [[ws:Animate]] · **Time:** ~10 min

## Steps

### Echo: a trail of copies
1. Draw a stroke and give it some motion, for example two keys of [[menu:Animate > Key position]] ([[key:Shift+W]]) a few frames apart with the stroke moved in between. (A stroke that does not move still works; see step 6.)
2. Select the stroke ([[tool:Select stroke]], [[key:V@maya]]) and use [[menu:Forces > Add echo to selected strokes]].
   *You should see:* on frames where the stroke moves, fainter copies trail behind it.
3. Open the [[panel:Echo]] tab in the right dock (Draw, Edit and Animate workspaces).
   *You should see:* [[panel:Echo > Echo on]] set to "Selected stroke", the echo settings, and a line such as "8 copies on the selection".
4. The main settings, with their starting values:
   - [[prop:Copies]] 8: how many copies.
   - [[prop:Time offset]] 4 frames: copy 1 shows the stroke as it was 4 frames ago, copy 2 as it was 8 frames ago, and so on.
   - [[prop:Opacity over copies]]: a curve from the first copy (left) to the last (right); it starts at 1 and falls to 0.25.
   - [[prop:Order]]: Behind or In front of the original.
5. Play ([[key:Alt+P]]) and change [[prop:Time offset]] and [[prop:Copies]].
   *You should see:* a longer or shorter trail.
6. For a stroke that does not move, spread the copies yourself with [[prop:Move]], [[prop:Rotate]] and [[prop:Scale]]: each copy gets them once more than the copy before (copy 3 is moved three times). A [[prop:Rotate]] of 15 with a [[prop:Scale]] of 0.9 makes a spiral of shrinking copies.
7. Other settings: [[prop:Draw-on offset]] makes each copy draw on a little behind the one before; [[prop:Force steps]] applies the forces on the stroke more times to each further copy ([[prop:Forces (ids)]] empty means all forces that bend the stroke); the curves [[prop:Width over copies]], [[prop:Hue shift over copies (°)]], [[prop:Brightness over copies]], [[prop:Scatter over copies]] and [[prop:Density over copies]] change the copies from first to last.
8. Every number has a key button, including [[prop:Copies]]. A count between two whole numbers (say 4.5) fades the last copy in, so keying [[prop:Copies]] from 0 to 8 grows the trail smoothly.

### Turn copies into strokes
9. Go to the frame you want to keep and click [[panel:Echo > Bake to strokes]] (or [[menu:Forces > Bake echoes to strokes]]).
   *You should see:* the copies become ordinary strokes in the same drawing, each with its width and opacity along the line, and the echo is switched off. One undo step.
10. To remove an echo instead, click [[panel:Echo > Remove echo]].

### Echo on a group, surface or layer
11. Select a group or surface (or nothing, for the active layer) and pick it in [[panel:Echo > Echo on]], then click [[panel:Echo > Add echo]]. Every stroke inside gets the echo.

### Dashes
12. Select one stroke and open the [[panel:Inspector]].
13. In the "Dashes" group, tick [[prop:Dashes]].
    *You should see:* the line breaks into dashes, 40 units long with 20-unit gaps ([[prop:Length]] and [[prop:Gap]]).
14. To make the dashes travel along the line, set [[prop:Speed]] (units per second), or key [[prop:Offset]].
15. More control:
    - [[prop:Fit count]]: exactly this many dashes on the line (0 = use length and gap).
    - [[prop:Pattern]]: a list of length multipliers, for example `1 0.4 0.4` for long, short, short.
    - [[prop:Length along line]] and [[prop:Gap along line]]: curves that change dash and gap along the stroke.
    - [[prop:Dash shape]]: a curve for the shape of each dash.
    - [[prop:Jitter]] and [[prop:Seed]]: uneven dashes.
    With several strokes selected, the [[panel:Inspector]] shows the settings they share, so you can dash them all at once.

## Why it works / what to know
- An echo is not a set of drawn strokes: each copy is the same stroke worked out again at an earlier time, with the transform and forces applied more times. That is why changing the original changes every copy, and why copies of a still stroke sit on top of each other until you use [[prop:Move]], [[prop:Rotate]] or [[prop:Scale]].
- A stroke can have at most 256 echo copies. The [[panel:Echo]] panel turns the count red and says extra copies are dropped.
- [[prop:Forces (ids)]] is a plain text field that expects the forces' internal ids; leave it empty to use all forces on the stroke.
- [[prop:Own grain per copy]] (on by default) gives each copy its own particle grain so they do not look stamped.
- The [[panel:Effects]] panel lists the echo and the dashes among everything that acts on the selected stroke.
- Particle Looks round the ends of dashes ([[prop:Dash ends]] in the [[panel:Look]] panel). A round end reaches into the gap by half the line's width plus its scatter, so a gap narrower than the line closes up: make the gap longer, or set [[prop:Dash ends]] to [[ui:Flat]].
- Ribbon Looks have two dash settings of their own in the [[panel:Look]] panel: [[prop:Dash end softness]] and [[prop:Restart texture per dash]].
- Partial: when a fluid simulation also acts on a stroke, the echo copies' dots use the current frame's time (build notes).

## If it doesn't work
> - **I added an echo but see no copies** — the stroke does not move and [[prop:Move]], [[prop:Rotate]] and [[prop:Scale]] are at their defaults, so the copies sit exactly on the original. Animate the stroke or set [[prop:Move]].
> - **[[menu:Forces > Add echo to selected strokes]] is greyed out** — no stroke is selected. Select one with [[tool:Select stroke]].
> - **[[panel:Echo > Bake to strokes]] is greyed out** — it bakes selected strokes only, and the panel is showing a group, surface or layer echo. Select the strokes inside and use [[menu:Forces > Bake echoes to strokes]] (baking an inherited echo this way is not verified).
> - **The Dashes settings are not in the Inspector** — the Inspector shows a stroke's settings only when strokes are selected. Select the stroke.
> - **The dashes do not move** — [[prop:Speed]] is 0 and [[prop:Offset]] has no keys. Set a speed.

## Related
- [Animate a line on](animate-a-line-on.md)
- [Forces and noise](forces-noise.md)
- [Expressions reference](../reference/expressions.md)
- [Looks: how strokes are drawn](looks.md)
