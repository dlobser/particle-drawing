# Frame-by-frame drawing with onion skin

Draw a short frame-by-frame animation the TVPaint way: one drawing per cell, holds for timing, onion skin to see the neighbouring drawings, and flipping to check the motion.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. Start with [[menu:File > New]] and stay in the [[ws:Draw]] workspace. Open the [[panel:Timeline]] panel in the bottom dock and its [[ui:Frames]] tab. Press [[key:Home]] to go to frame 0.
2. With the [[tool:Brush]] ([[key:B]]), draw the first pose.
   *You should see:* a solid cell on frame 0 of the layer row. It is a drawing one frame long.
3. Choose [[menu:Animate > New drawing]] ([[key:Alt+N]]), or click the New button in the [[ui:Frames]] tab (tooltip [[ui:New drawing]]).
   *You should see:* the playhead jumps to frame 1 and an outlined (still empty) cell appears there. The first pose shows as a red-tinted ghost behind it: onion skin is on by default with 3 drawings back.
4. Draw the second pose over the ghost. Repeat steps 3 and 4 for a few more poses.
5. For a pose that only changes a little, use [[menu:Animate > Duplicate drawing]] ([[key:Alt+D]]) instead. It inserts a copy of the current drawing right after it, moves the playhead onto the copy, and you redraw only what moves.
6. Flip through the drawings. In [[ws:Draw]] use [[key:ArrowUp@painter]] (previous drawing) and [[key:ArrowDown@painter]] (next drawing). In the [[ws:Edit]] and [[ws:Animate]] workspaces the same commands are [[key:Alt+ArrowLeft@maya]] and [[key:Alt+ArrowRight@maya]]. [[key:ArrowLeft]] and [[key:ArrowRight]] step one frame in every workspace.
7. Give a drawing more time. Put the playhead on it and press [[key:Alt+Shift+ArrowRight]] ([[menu:Animate > Hold longer]]); [[key:Alt+Shift+ArrowLeft]] is [[menu:Animate > Hold shorter]]. You can also drag the right edge of a cell.
   *You should see:* the cell grows a lighter hold bar, and every later drawing on the layer moves along with it.
8. To time several drawings at once, drag across their cells in the layer row to select them, then choose [[menu:Animate > Set on twos]] (or [[menu:Animate > Set on ones]], [[menu:Animate > Set on threes]]).
9. To leave a gap, put the playhead on a drawing and choose [[menu:Animate > Blank frame]] ([[key:Alt+B]]). On a drawing's first frame it inserts one empty frame and pushes the rest later; inside a hold it ends the hold there and the empty part takes the rest of it.
10. Set the onion skin. [[key:O]] turns it on and off ([[menu:Animate > Toggle onion skin]]). [[key:Alt+=]] and [[key:Alt+-]] show one more or one fewer drawing back. Drawings ahead have no key: use [[menu:Animate > Onion skin: one more ahead]] or the buttons with tooltips [[ui:More ahead]] and [[ui:Fewer ahead]]. The red number in the toolbar is the count back, the green one the count ahead (up to 10 each way).
11. Mark the part you want to loop: put the playhead on the first frame and press [[key:Alt+I]] ([[menu:Animate > Set in mark]]), then on the last frame press [[key:Alt+O]] ([[menu:Animate > Set out mark]]). Turn on the [[ui:In–Out]] button (tooltip [[ui:Play only between the in and out marks]]).
12. Press [[key:Space]] to play and again to pause. [[key:Alt+Shift+P]] plays backwards.
    *You should see:* the drawings play in a loop between the marks. With [[ui:In–Out]] on, [[key:Home]] and [[key:End]] jump to the in and out marks.

## Why it works / what to know
- **Cells.** Each layer row shows drawings as solid cells (outlined while still empty), holds as a lighter bar with a line through it, and empty frames as faint dots when zoomed in. Double-clicking an empty spot in a layer row makes a new drawing there.
- **Drawing on an empty frame** (for example after [[key:ArrowRight]]) also makes a new one-frame drawing, so you can skip [[key:Alt+N]] if you like. Drawing on a held frame adds to the held drawing by default. Both rules are set in the onion skin settings box (gear button, tooltip [[ui:Onion skin settings]]) under [[ui:Draw on an empty frame]] and [[ui:Draw on a held frame]].
- **New drawing on a drawing's first frame** inserts the new one-frame drawing after that drawing's hold and pushes later drawings. Inside a hold it cuts the hold and the new drawing takes the rest.
- **Hold edits ripple**: [[menu:Animate > Hold longer]], hold-edge drags and Set on ones / twos / threes move every later drawing on the layer, like TVPaint exposure edits. If cells are selected they act on the selection, otherwise on the drawing under the playhead.
- **Onion skin settings** (gear button): [[ui:First step]] and [[ui:Last step]] opacity (50% and 12.5% by default), tints ([[ui:Tint back / ahead]], red back and green ahead), [[ui:Step by]] ([[ui:Drawings (skip holds)]] by default, or Frames), [[ui:Scope]] ([[ui:Current layer]] by default, [[ui:Layers with onion on]], [[ui:All layers]]), [[ui:Style]] ([[ui:As rendered]] or [[ui:Plain line]]) and [[ui:Ghosts]] ([[ui:Behind]] or [[ui:In front]]). Each step back or ahead can be switched off or given its own opacity. The half-circle button on a layer header (tooltip [[ui:Onion skin on this layer (scope: layers with onion on)]]) only matters with the [[ui:Layers with onion on]] scope.
- **Copy a frame to another frame.** Click a cell in the timeline (or just stand on a frame with no lines selected), press [[key:Ctrl+C]] ([[menu:Animate > Copy cells]]), move to another frame and press [[key:Ctrl+V]] ([[menu:Animate > Paste cells at playhead]]). The whole drawing is pasted there: every line in it, with the keys on those lines (transform keys, shape keys, keyed settings) moved along. Pasting onto an existing drawing replaces it. [[key:Ctrl+X]] cuts. Drag-select several cells to copy a run of drawings. If you selected lines in the view last, the same keys copy and paste those lines instead ([[menu:Edit > Copy strokes]]); paste gives you whichever you copied last.
- **Play and stop** with [[key:Space]] ([[menu:View > Play / pause]]). Holding Space and dragging still pans the view.
- **Flipping** goes to the previous or next drawing start on the active layer (or on any layer when the active one has none). The toolbar buttons for it ([[ui:Previous drawing]], [[ui:Next drawing]]) show the keys of the workspace you are in in their tooltips: the up and down arrows in [[ws:Draw]], Alt+Left and Alt+Right in the others.
- **Playback**: [[ui:Loop mode]] in the toolbar is [[ui:Loop]], [[ui:Ping-pong]] or [[ui:Once]]. [[ui:RT]] (on by default) drops frames to keep real time and plays sound; off, every frame is shown. The frame rate and frame count fields ([[ui:Frame rate]], [[ui:Frame count]]) are next to them.
- Onion skin, playback and the drawing rules are preferences kept in this browser, not in the file. The in and out marks are saved in the file.

## If it doesn't work
> - **The previous drawing is not visible behind the new one** — onion skin is off, or the count back is 0. Press [[key:O]], or [[key:Alt+=]] to add a step back.
> - **I see ghosts of other layers, or none of them** — check [[ui:Scope]] in the onion skin settings: the default shows the current layer only.
> - **The arrow keys step frames instead of drawings** — in [[ws:Draw]] flipping is [[key:ArrowUp@painter]] / [[key:ArrowDown@painter]]; in the other workspaces it is [[key:Alt+ArrowLeft@maya]] / [[key:Alt+ArrowRight@maya]].
> - **New drawing, Hold longer or Blank frame do nothing** — the active layer is locked. The status shows that the layer is locked; unlock it with the [[ui:Lock]] button on its header.
> - **Playback ignores my marks** — the [[ui:In–Out]] button is off. Turn it on, or use [[menu:Animate > Play in–out range only]].
> - **My drawing disappears on the next frame** — that is the one-frame default. See [Animate a line on](animate-a-line-on.md) for holds and persistent layers.

## Related
- [Animate a line on](animate-a-line-on.md)
- [Erasing](erasing.md)
- [Timeline panel](../reference/panels.md#panel-timeline)
- [Menus reference](../reference/menus.md#menu-animate)
- [Getting started](../getting-started.md)
