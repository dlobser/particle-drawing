# Cameras: look around, frame the shot, animate the camera

Learn the two cameras: the work camera you look around with, and the render camera that makes the picture. Then add a camera, turn it with the manipulator, key it, and try the camera rigs.

**Workspace:** [[ws:Animate]] · **Time:** ~15 min

## Steps

### Look around without touching the shot

1. In any workspace, the main view shows the render camera's picture. Roll the mouse wheel to zoom at the cursor. Middle-drag, or hold Space and drag, to pan. Hold Shift and Space and drag to rotate the view like a sheet of paper.
   *You should see:* the picture moves, but the render camera does not. This is only your view of the page, like zooming in TVPaint. [[menu:View > Reset view]] ([[key:Ctrl+0]]) puts it back.
2. The same moves are in the [[menu:View > Zoom in]] / [[menu:View > Zoom out]] ([[key:=]] / [[key:-]]) and [[menu:View > Rotate view left 15°]] / [[menu:View > Rotate view right 15°]] items ([[key:Ctrl+BracketLeft]] / [[key:Ctrl+BracketRight]]; the [ and ] keys alone change the brush size). In [[ws:Draw]], [[key:R@painter]] picks the [[tool:Rotate view]] tool; in the other workspaces [[key:H@maya]] picks the [[tool:Pan view]] tool.
3. Press [[key:Alt+2]] ([[menu:View > Layout: split render / work]]). The right half is the work view: a free 3D camera that is never rendered.
4. In the work view: Alt + left-drag orbits, middle-drag (or Alt + middle-drag) pans, Alt + right-drag or the wheel moves in and out. With a pen, hold Alt and drag to orbit.
5. Try [[menu:View > Work camera: front]], [[menu:View > Work camera: top]] and the other quick views. [[menu:View > Work camera: match render camera]] puts the work camera where the render camera is.
6. Choose [[menu:View > Work camera: save bookmark]] to remember a work view. Bookmarks appear as buttons (View 1, View 2...) under [[panel:Cameras > Work camera]] in the [[panel:Cameras]] tab.
7. [[key:Alt+1]] shows only the render view, [[key:Alt+3]] only the work view. Tap Space quickly over a view to make it fill the window; tap again to go back. [[menu:View > Split: side by side / stacked]] changes the split direction.

### Add a render camera

8. Choose [[menu:Scene > New render camera]] (or the [[panel:Cameras > Camera]] button, shown as "+ Camera", in the [[panel:Cameras]] tab). The new camera is a copy of the current render camera, in the same place, with the same [[prop:Focal length]] and [[panel:Cameras > Focus distance]].
9. In [[panel:Cameras > Cameras and cuts]], click [[panel:Cameras > Cut here]] on the new camera's row. From this frame on, it is the render camera (the active one has a ▶ before its name).
   *You should see:* a line "frame N: Camera 2" appears under the list. Its ✕ removes the cut.

### Unlock and turn the camera

10. The render camera starts locked. Click the padlock at the top left of the render view, the [[panel:Cameras > Padlock]] button, or press [[key:Ctrl+Shift+L]] ([[menu:View > Lock / unlock render camera]]).
    *You should see:* the padlock shows open (🔓).
11. Click [[panel:Cameras > Select]] on the camera's row. Press [[key:E]] for the [[tool:Rotate]] tool and drag a ring of the manipulator in the work view. Press [[key:W]] for [[tool:Move]].
    *You should see:* the camera's outline turns in the work view and the render view shows the new framing.
12. While unlocked you can also move the camera from inside the render view: Alt + left-drag tumbles it around its focus distance, Alt + middle-drag tracks, Alt + right-drag or Alt + wheel dollies.
13. Lock the camera again when you are done (same button or [[key:Ctrl+Shift+L]]). By default it relocks by itself after 30 seconds without camera edits ([[panel:Cameras > Auto relock]]).

### Key the camera

14. Go to frame 0. With the camera selected, press [[key:S@maya]] ([[menu:Animate > Key transform]]). In [[ws:Animate]] and [[ws:Edit]] this keys position, rotation and scale. [[key:Shift+W@maya]], [[key:Shift+E@maya]] and [[key:Shift+R@maya]] key only position, rotation or scale.
15. Go to frame 48, unlock, turn or move the camera, and press [[key:S@maya]] again.
    *You should see:* playing ([[key:Alt+P]]) moves the shot between the two keys.

### Use a rig

16. Choose [[menu:Scene > Rig: orbit (render camera)]] (or [[panel:Cameras > Orbit]] under [[panel:Cameras > Rigs]]). It puts the active render camera inside three groups, Orbit > Boom > Dolly, without moving it.
17. Select the Orbit group in the [[panel:Outliner]], key its rotation at frame 0 ([[key:Shift+E@maya]]), go to the last frame, rotate it around the vertical axis with the [[tool:Rotate]] tool and key it again. The camera circles the scene origin.
18. The other rigs: [[menu:Scene > Rig: crane]] (groups Crane > Arm), [[menu:Scene > Rig: dolly with look-at]] (a Dolly track group, and a Target group the camera always looks at) and [[menu:Scene > Rig: handheld noise]] (adds a noise shake to the camera, no groups).
19. When you like the move, choose [[menu:Scene > Bake rig to keys (render camera)]] (or [[panel:Cameras > Bake to keys]]).
    *You should see:* the camera gets one key per frame for the whole project, and leaves the rig: its parent and constraints are removed. Its old transform keys are replaced.

## Why it works / what to know

- **View zoom is not camera framing.** The wheel, Space-drag, [[menu:View > Frame selection]] ([[key:F]]) and [[menu:View > Frame all]] in the render view change only your view of the frame. Renders always use the render camera. To change what is in the shot, move the render camera or change its [[prop:Focal length]] in the [[panel:Cameras]] tab.
- [[panel:Cameras > Gate]] dims everything outside the frame; [[panel:Cameras > Overscan]] shows extra room around it.
- While the padlock is closed, the manipulator does not move cameras and Alt-drags in the render view move only your view.
- Rigs and [[menu:Scene > Bake rig to keys (render camera)]] act on the active render camera at the current frame.
- The work camera's [[panel:Cameras > Projection]] and [[panel:Cameras > Field of view]] are for looking only. The render camera's own settings ([[prop:Focal length]], [[panel:Cameras > Focus distance]], [[prop:Near clip]], [[prop:Far clip]]) are listed under [[panel:Cameras > Render camera]].
- Key commands work on the selection. They are bound in [[ws:Animate]] and [[ws:Edit]] only, so [[key:S@maya]] does nothing in [[ws:Draw]].
- An animated value you change but do not key shows [[ui:Changed but not keyed: click to key, or change frame to discard]] on its key button. Key it before you change frame. Whether an Alt-drag move of an animated camera behaves the same way is not verified.

## If it doesn't work

> - **The camera will not rotate or move** — the render camera is locked (it also relocks after 30 s idle). Unlock it with [[key:Ctrl+Shift+L]] and select the camera again.
> - **Zooming did not change my render** — the wheel zooms only the view. Move the camera or change [[prop:Focal length]] instead; [[key:Ctrl+0]] resets the view.
> - **My new camera is not used** — a new camera is not the render camera until you click [[panel:Cameras > Cut here]] on its row.
> - **S does nothing** — you are in [[ws:Draw]], or nothing is selected. Switch to [[ws:Animate]] and select the camera.
> - **The orbit rig spins around the wrong point** — the Orbit group sits at the scene origin. Move the Orbit group (not the camera) to the point you want to circle before keying.

## Related

- [Depth planes, fog and focus blur](depth-planes-and-blur.md)
- [Select, move and transform](select-move-transform.md)
- [Animate a line on](animate-a-line-on.md)
- [Cameras panel](../reference/panels.md#panel-cameras)
- [View menu](../reference/menus.md#menu-view)
- [Scene menu](../reference/menus.md#menu-scene)
