# Ripple a width along a line with an expression

You will make a stroke's width swell and thin in waves that travel along the line, using a short formula instead of keys.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. Pick the [[tool:Brush]] ([[key:B@painter]]) and draw one long stroke, a bit thicker than usual so the ripple is easy to see.
2. Pick [[tool:Select stroke]] ([[key:V@painter]]) and click the stroke.
3. In the bottom dock, click the [[panel:Line Curves]] tab (it is there in the Draw and Edit workspaces).
   *You should see:* the stroke unrolled left to right, and one lane per channel, at least Width and Opacity.
4. On the Width lane, click the `ƒ` button (the last of the small buttons under the lane name; its tooltip starts "Drive this channel along the line").
   *You should see:* the right dock switches to the [[panel:Drivers]] tab. The top line names your stroke, "Width along the line", and "curve along the line".
5. In the [[panel:Drivers]] panel, open [[panel:Drivers > Add driver…]] and choose **Expression**.
   *You should see:* a driver card with [[panel:Drivers > Amount]] 1, [[panel:Drivers > Mode]] `replace`, and a text box that says `value`.
6. Click in the text box, replace `value` with:
   ```
   value * (1 + 0.3 * sin(u * 20 - time * 6))
   ```
   and press Enter.
   *You should see:* the line now has bumps along its length. If the text turns into a red message instead, check the brackets against the line above.
7. Press [[key:Alt+P]] ([[menu:View > Play / pause]]).
   *You should see:* the bumps slide along the stroke while it plays.
8. Change the numbers and press Enter each time:
   - `0.3` is how deep the ripple is (0.3 = 30 % thicker and thinner).
   - `20` is how many waves fit on the line (20 gives about 3).
   - `6` is the speed. Make it negative (`+ time * 6`) to run the other way.
9. To remove the ripple, click the `✕` on the driver card, or [[panel:Drivers > Remove all]].

## Variations

Replace the formula in step 6 with one of these.

Taper both ends of the line, whatever width was drawn:
```
value * smoothstep(0, 0.2, u) * smoothstep(1, 0.8, u)
```

A slow, uneven wobble instead of a clean wave:
```
value * (0.7 + 0.3 * noise(u * 6 + time * 2))
```

A ripple that follows a sound (import one on the Audio tab of the [[panel:Timeline]] first; "Audio 1" is the track name shown there):
```
value * (1 + audio("Audio 1", "level") * sin(u * 30 - time * 8))
```

The same ripple is in the [[panel:Drivers > Presets…]] list as "Ripple along the line". The other lanes (Opacity, Hue, Scatter and so on, shown with [[panel:Line Curves > All lanes]]) have their own `ƒ` buttons and work the same way.

To make the whole stroke pulse (the same amount everywhere), you do not need a lane. In the [[panel:Inspector]], type `= 1 + 0.5 * sin(time * 4)` into the [[prop:Width ×]] field.

## Why it works / what to know
- `value` is the width the Width lane gives at that point of the line, so your pen pressure and lane edits are kept; the formula only multiplies them.
- `u` runs from 0 at the start of the stroke to 1 at its end. `time` is the time in seconds. `sin` makes a wave between -1 and 1. All names and functions are listed in [Expressions](../reference/expressions.md).
- The formula is worked out at 33 points along the line on every frame. Very fine ripples (large numbers in place of `20`) will look jagged.
- `u` only exists on these channel drivers. Typed into an ordinary field it gives the error `"u" has no value here`.
- The `ƒ` button drives only the first selected stroke, even though the other lane buttons edit every selected stroke. To copy the formula to other strokes, select them all and click [[panel:Drivers > Apply to selection]] on the driver card (not verified in the app).
- The ripple along the line is covered by the app's automated tests; seeing it play in the viewport is not verified in the build notes.
- [[ui:Bake to keys]] does not work for a channel along the line: it only writes single numbers, so for a lane it writes nothing and leaves the driver in place.

## If it doesn't work
> - **The `ƒ` button is missing** — the [[panel:Line Curves]] panel shows lanes only when one stroke is selected. Select a stroke with [[tool:Select stroke]].
> - **Red text "… is not a known name"** — a typo or a name the app does not know (use `time`, not `t`). Fix the spelling and press Enter.
> - **Nothing moves during playback** — the formula has no `time` in it, so it is the same on every frame. Add `- time * 6` inside the `sin( )`.
> - **Only one of several strokes ripples** — the `ƒ` button drives the first selected stroke only. Use [[panel:Drivers > Apply to selection]].
> - **The bumps are too small to see** — the line is thin. Raise `0.3` to `0.8`, or draw a thicker stroke.

## Related
- [Expressions reference](../reference/expressions.md)
- [Pressure and width](pressure-and-width.md)
- [Drive a drawing with sound](audio-driven.md)
- [Animate a line on](animate-a-line-on.md)
