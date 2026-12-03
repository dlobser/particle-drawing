# Erasing

Use the Eraser in its three modes: remove whole lines, cut pieces out of lines, or fade them softly. Lines here are vector strokes, so erasing changes strokes, not pixels.

**Workspace:** [[ws:Draw]] · **Time:** ~5 min

## Steps
1. Draw a few crossing lines with the [[tool:Brush]] ([[key:B]]).
2. Pick the [[tool:Eraser]] ([[key:K]]) and open the [[panel:Tool]] panel (right dock).
   *You should see:* the eraser options: [[panel:Tool > Mode]], [[panel:Tool > Size]] and [[panel:Tool > Active layer only]]. The cursor is a circle the size of the eraser.
3. With [[panel:Tool > Mode]] on [[panel:Tool > Whole stroke]] (the default), drag across one line.
   *You should see:* every line the circle touches disappears completely.
4. Undo with [[key:Ctrl+Z]]. One drag is one undo step, however many lines it touched.
5. Set [[panel:Tool > Mode]] to [[panel:Tool > Cut]], or press [[key:Shift+K]] ([[menu:Stroke > Eraser mode: next]]) to cycle the modes. Drag across the middle of a line.
   *You should see:* only the part under the circle is removed. The line becomes two lines, and each half keeps its width and colour along its length.
6. Set [[panel:Tool > Mode]] to [[panel:Tool > Soft (opacity)]]. Two more settings appear: [[panel:Tool > Strength]] (default 0.5) and [[panel:Tool > Hardness]] (default 0.4). Brush over the end of a line.
   *You should see:* that part of the line fades instead of going away. The cursor circle is dashed in this mode.
7. Change [[panel:Tool > Size]] to make the circle bigger or smaller, or press [[key:BracketLeft]] / [[key:BracketRight]] while the eraser is active. The default is 16, in screen pixels, so the eraser feels the same at any zoom.
8. Switch back to the [[tool:Brush]] and turn your pen over. The pen's eraser end erases with the same settings while the Brush is active; the [[panel:Tool]] panel shows the eraser options while the Brush is the current tool.

## Why it works / what to know
- **What the eraser can reach:** lines shown on the current frame, on visible and unlocked layers, that are themselves visible and unlocked. With [[panel:Tool > Active layer only]] on (the default) only the active layer is touched. A drawing held over several frames is one drawing, so erasing on any of its frames changes all of them.
- **Whole stroke** removes any line whose outline the circle touches.
- **Cut** splits the line where the circle covered it and removes the covered part. If nothing is left, the line is removed. The width, opacity and other channel curves are kept on both pieces.
- **Soft (opacity)** lowers the line's opacity curve where you brush. A line with no opacity curve gets one. Strength is how much each pass takes away; Hardness is how sharp the edge of the faded area is.
- **Undo:** each drag is one undo step for all modes. A drag that touched nothing adds no step.
- The mode, size and other eraser settings are preferences of this browser, not saved in the file.
- To delete selected lines without the eraser, use [[menu:Edit > Delete selected]] ([[key:Delete]]). At point level of the [[tool:Edit strokes and points]] tool, [[key:Delete]] removes the selected points instead.
- The three modes were each checked once with synthetic pen events. The pen's eraser end has not been tested on a real tablet (not verified).

## If it doesn't work
> - **The eraser does nothing** — the line is on another layer and [[panel:Tool > Active layer only]] is on, or the layer is locked or hidden. Click the line's layer in the [[ui:Frames]] tab of the [[panel:Timeline]] to make it active, or turn the option off.
> - **The whole line vanished when I wanted to cut it** — the mode is [[panel:Tool > Whole stroke]]. Undo, then press [[key:Shift+K]] until the status shows the mode you want.
> - **I cannot find the Eraser or its options** — the Eraser tool and the [[panel:Tool]] panel are only in the [[ws:Draw]] and [[ws:Edit]] workspaces.
> - **Soft erasing has no visible effect** — raise [[panel:Tool > Strength]], or brush over the same place again.
> - **The pen's eraser end draws instead of erasing** — it only erases while the Brush is the active tool. Real tablets have not been tested (not verified); use the [[tool:Eraser]] tool ([[key:K]]) instead.

## Related
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md)
- [Select, move and transform](select-move-transform.md)
- [Tools reference](../reference/tools.md#tool-eraser)
- [Tool panel](../reference/panels.md#panel-toolOptions)
