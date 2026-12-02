# Resample and smooth a line

Change how many points a line has, or smooth it, without losing the shape your hand made. The Resample section of the Edit panel shows a live preview and tells you how far the result strays from what you drew.

**Workspace:** [[ws:Draw]] · **Time:** ~5 min

## Steps
1. Draw a line with the [[tool:Brush]] ([[key:B]]). Draw a wobbly one so you can see the effect.
2. Select it with [[tool:Select stroke]] ([[key:V]]).
3. Open the [[panel:Edit]] panel (right dock; it is in the [[ws:Draw]] and [[ws:Edit]] workspaces) and scroll to [[panel:Edit > Resample]].
4. Leave [[panel:Edit > Mode]] on [[panel:Edit > Reduce]] (the default) and click [[panel:Edit > Preview]].
   *You should see:* the line redrawn with the result, and a line of text such as "180 → 23 points · max deviation 0.41 u": the point count before and after, and the largest distance, in units, between the result and your original pen path.
5. Change [[panel:Edit > Reduce]] (0 to 1, default 0.5). 0 keeps every raw point; 1 keeps very few. Watch the max deviation: while it stays small next to the line's width, the line still looks like yours.
6. If sharp turns get rounded off, lower [[panel:Edit > Corner angle]] (default 60°). Turns sharper than this stay corners.
7. Click [[panel:Edit > Apply]] to keep the result, or [[panel:Edit > Cancel]] to go back. The whole preview is one undo step.
   *You should see:* with the [[tool:Edit strokes and points]] tool at point level ([[key:F8]]), the new, smaller set of points.
8. To smooth instead, set [[panel:Edit > Mode]] to [[panel:Edit > Smooth]], click [[panel:Edit > Preview]], and set [[panel:Edit > Strength]] (default 0.5) and [[panel:Edit > Iterations]] (default 2). Keep [[panel:Edit > Pin ends]] on so the ends stay where you put them. Then [[panel:Edit > Apply]].

## Why it works / what to know
The modes, and what each one starts from:

| Mode | What it does | Works from |
|---|---|---|
| [[panel:Edit > Reduce]] | Refits a smooth curve with as few points as the tolerance allows. Tolerance grows from 0.02 units (Reduce 0) to 8% of the line's length (Reduce 1). | The raw pen recording |
| [[panel:Edit > Smooth]] | Averages each point with its neighbours. The point count does not change. | The current line |
| [[panel:Edit > Even]] | Spreads points at equal distances. [[panel:Edit > Points]] sets the count (0 keeps the current count); [[panel:Edit > Spacing]] in units overrides the count when above 0. | The current line |
| [[panel:Edit > Adaptive]] | Same count, but more points where the line bends and fewer on straight parts. | The current line |
| [[panel:Edit > By time]] | One point per [[panel:Edit > Every]] milliseconds of your gesture (default 50 ms), so the rhythm of the hand is kept. | The raw pen recording |
| [[panel:Edit > Restore raw]] | A point at every raw sample: back to exactly what you drew. | The raw pen recording |

- **Faithful by design.** Reduce always refits from the raw recording, not from the last result, so you can reduce, apply, and reduce again to a different amount without the shape drifting. Smooth, Even and Adaptive work on the line as it is now, so repeating them does add up.
- **Max deviation** is measured against the raw recording (or against the line before the change, if it has no recording). It is the number to watch when you want the line to stay faithful.
- **Width and other channels are kept.** They are stored along the length of the line, so changing the points does not change the width curve ([[ui:Channel curves live on arc length and are kept. Restore uses the raw recording.]]).
- **At pen-up** the brush already fits the line with [[panel:Brush > Fit tolerance]] (0.5 screen pixels by default) and [[panel:Brush > Corner angle]] (60°) from the [[panel:Brush]] panel. Lower Fit tolerance keeps more points when drawing; Resample changes them afterwards.
- Lines drawn with [[panel:Brush > Keep raw]] off have no recording. Reduce then fits a dense sampling of the current line, and By time and Restore raw leave the line as it is.
- Leaving the panel while a preview is running cancels it.
- For a curve with very few, very smooth controls, the Curve type buttons above offer [[panel:Edit > Smooth NURBS]] ([[ui:Refit to a smooth NURBS with fewer controls]]).

## If it doesn't work
> - **Preview is greyed out** — no stroke is selected. Select the line with [[tool:Select stroke]] ([[key:V]]) first.
> - **Corners got rounded** — lower [[panel:Edit > Corner angle]], or use a smaller [[panel:Edit > Reduce]].
> - **Smooth shrank my curl or pulled the ends** — fewer [[panel:Edit > Iterations]], lower [[panel:Edit > Strength]], and turn on [[panel:Edit > Pin ends]]. Or use Reduce, which stays close to the pen path.
> - **By time or Restore raw changed nothing** — the line has no raw recording (see [[panel:Brush > Keep raw]]).
> - **My preview disappeared** — switching to another panel cancels a running preview. Click [[panel:Edit > Preview]] again.

## Related
- [Pressure and width](pressure-and-width.md)
- [Select, move and transform](select-move-transform.md)
- [Edit panel](../reference/panels.md#panel-edit)
- [Glossary](../reference/glossary.md)
