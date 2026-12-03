# Pressure and width

Set how pen pressure and speed shape your lines, calibrate the pen to your hand, and fix a line's width after you have drawn it.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. In the [[ws:Draw]] workspace open the [[panel:Brush]] panel (right dock). Under [[panel:Brush > Pen]], set [[panel:Brush > Width]]. This is the full width in units; the default is 10. While drawing, [[key:BracketLeft]] and [[key:BracketRight]] ([[menu:Stroke > Smaller brush]] / [[menu:Stroke > Larger brush]]) make the brush about 10% smaller or larger per press; hold the key to keep going. The status strip shows the new width and a ring the size of the brush flashes on the canvas.
2. Scroll down to [[panel:Brush > Dynamics (rows: outputs, columns: inputs)]]. Rows are what changes (Width, Opacity, Scatter and so on); columns are what drives it, shortened: [[panel:Brush > Prs]] is pressure, [[panel:Brush > Spd]] is speed. A lit cell is on.
   *You should see:* two cells on by default: pressure to Width, and speed to Scatter.
3. Click the cell in the Width row, [[panel:Brush > Prs]] column. The first click selects a cell (and turns it on if it was off); a second click on the selected cell turns it on or off.
   *You should see:* a response curve under the grid, with a marker that follows your pen pressure while you draw.
4. Shape the curve. Left is light pressure, right is full pressure. Set [[panel:Brush > Min]] and [[panel:Brush > Max]]: the curve's 0 to 1 is mapped to that range. For pressure to Width the defaults are 0.15 and 1, so the lightest touch draws at 15% of the brush width. [[panel:Brush > Combine]] says how this cell mixes with the base value and other cells on the same row (multiply for Width).
5. Draw a few lines, light and heavy, to test.
6. If your light strokes are too thin or you cannot reach full width, calibrate the pen: choose [[menu:Edit > Preferences: pen and tablet]]. It opens the [[panel:Pen prefs]] tab.
7. Click [[panel:Pen prefs > Start test]]. Draw a few strokes in the pad pressing as lightly as you normally would, click [[panel:Pen prefs > Next]], then draw pressing as hard as you comfortably would, and click [[panel:Pen prefs > Finish]].
   *You should see:* the [[panel:Pen prefs > Pressure calibration (all brushes)]] curve changes. [[panel:Pen prefs > Reset to linear]] puts it back.
8. Now fix one line after drawing it. Select it with [[tool:Select stroke]] ([[key:V]]) and open the [[panel:Line Curves]] panel (bottom dock).
   *You should see:* the line unrolled left to right at the top, and a lane for Width and one for Opacity under it. [[panel:Line Curves > All lanes]] shows every channel.
9. Edit the Width lane: drag its keys like any curve, or click the pencil button (tooltip [[panel:Line Curves > Freehand: draw a section]]) and draw over the lane to replace that part. The small buttons beside the lane smooth, scale ([[panel:Line Curves > Scale x1.1]], [[panel:Line Curves > Scale x0.9]]), offset, flip ([[panel:Line Curves > Flip along the line]]) or invert ([[panel:Line Curves > Invert values]]) the curve.
10. Changed the brush dynamics and want an old line redone with them? Select it and click [[panel:Line Curves > Re-run dynamics]], or choose [[menu:Stroke > Re-run dynamics on selection]].
    *You should see:* the width rebuilt from what your pen did when you drew the line, through the current grid. Edits you made by hand in the lanes stay on top as an offset.

## Why it works / what to know
- **The brush records your hand.** With [[panel:Brush > Keep raw]] on (the default), each line keeps the raw pen samples: position, pressure, tilt, twist and time. Re-run dynamics and the Restore raw mode of Resample use them. Lines drawn with Keep raw off cannot be re-run.
- **Channels live along the line.** Width, opacity and the other outputs are stored as curves from the start (0) to the end (1) of the line. Reshaping or resampling the line keeps them.
- **Speed** is measured against [[panel:Brush > Speed max]] (3000 units per second counts as full speed). The default speed to Scatter cell adds up to 6 units of scatter on fast strokes.
- **Mouse**: a mouse has no pressure; [[panel:Brush > Mouse pressure]] (0.5) is used instead. The calibration curve applies to the pen only.
- **Smoothing**: [[panel:Brush > Pressure smoothing]] (0 by default) evens out jittery pressure; [[panel:Brush > Stabiliser]] smooths the path. Both are browser preferences.
- **Edits apply to every selected line.** With several lines selected the Line Curves panel shows the first one, and each edit is applied to all of them along their own length. Copy and Paste in that panel copy all channel curves from one line to others.
- You can also drag a line's width directly: with the [[tool:Edit strokes and points]] tool at point level, green diamond handles beside the points set the width there.
- **Not verified:** pressure, tilt and palm rejection have never been tested with a real pen tablet; all tests used synthetic pen events. Report anything that feels wrong.

## If it doesn't work
> - **All my lines have the same width** — the pressure to Width cell is off, or you are drawing with a mouse. Click the cell twice to turn it on; with a mouse set [[panel:Brush > Mouse pressure]].
> - **Light strokes come out too thick** — lower the left end of the response curve, or lower [[panel:Brush > Min]]. Or calibrate with [[panel:Pen prefs > Start test]].
> - **Re-run dynamics does nothing** — the line has no raw recording (drawn with [[panel:Brush > Keep raw]] off, or made by a tool). The Line Curves button says [[ui:Re-run dynamics needs strokes with a raw recording.]]; the menu item skips such lines silently.
> - **The Line Curves panel is empty** — no stroke is selected; it shows [[ui:Select a stroke to edit its channel curves along its length.]]
> - **I cannot find the Brush or Line Curves panel** — they are in the [[ws:Draw]] and [[ws:Edit]] workspaces only.

## Related
- [Resample and smooth a line](resample-and-smooth.md)
- [Brush library](brush-library.md)
- [Looks](looks.md)
- [Brush panel](../reference/panels.md#panel-brush)
- [Line Curves panel](../reference/panels.md#panel-lineCurves)
- [Troubleshooting](../troubleshooting.md)
