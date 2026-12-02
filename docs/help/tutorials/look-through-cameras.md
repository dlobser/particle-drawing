# Look through any camera

Switch a view to any camera, or to the work camera, without keying a camera cut. Looking through a camera only changes what that view shows: it never changes the shot, the document or the render, and it is not an undo step. When you like what you see, you can make the shot use that camera.

**Workspace:** any · **Time:** ~5 min

## Steps
1. Make a second render camera: [[menu:Scene > New render camera]]. You now have the original render camera and "Camera 2" (names may differ).
2. Look at the top left of the view. The camera picker there shows what the view looks through. By default the main view shows [[ui:Shot (follows cuts)]] followed by the camera the cuts pick at this frame.
3. Open the picker and choose the new camera by name.
   *You should see:* the view jumps to that camera. The header now shows "viewing: <camera> · shot uses: <shot camera>" and a [[ui:Use for shot ▾]] button, because the render would still use the shot's camera.
4. Press [[key:Alt+.]] ([[menu:View > Look through next camera]]) a few times. It cycles through the render cameras and then the work camera. [[key:Alt+,]] ([[menu:View > Look through previous camera]]) goes the other way. Both act on the view under the pointer.
5. Select a camera in the [[panel:Outliner]] (or click its locator in a view) and press [[key:Alt+C]] ([[menu:View > Look through selected camera]]). A double-click on a camera in the [[panel:Outliner]] does the same.
6. In the [[panel:Cameras]] panel, each camera row has a [[ui:👁 Look]] button beside [[panel:Cameras > Cut here]] and Select. The row of the camera that the view under the pointer looks through is highlighted. ▶ still marks the shot's camera at this frame.
7. To move the camera you are looking through, click the padlock next to the picker to unlock it. Locked (the default): navigation moves only the 2D view. Unlocked: Alt+drag and the manipulator move the camera itself.
8. To make the render use this camera, click [[ui:Use for shot ▾]] and choose:
   - [[ui:Cut to this camera here]]: adds a camera cut at the current frame.
   - [[ui:Use this camera for the whole shot]]: replaces all cuts with one cut at frame 0.
   - [[ui:Back to shot]]: return the view to the shot without changing anything.
   The first two are normal edits you can undo. The same two are in the View menu: [[menu:View > Cut to the viewed camera here]] and [[menu:View > Use the viewed camera for the whole shot]].
9. Press [[key:Alt+Shift+C]] ([[menu:View > Back to shot (follow cuts)]]) to make the view follow the shot again.

## Why it works / what to know
- The picker also offers [[ui:Work camera]] and, under [[ui:Work camera, orthographic]], the quick views (front, back, left, right, top, bottom). Choosing [[ui:Work camera]] again puts it back in perspective.
- In the split layout ([[menu:View > Layout: split render / work]], [[key:Alt+2]]) each view has its own picker, so both views can look through any camera.
- While a view looks through a camera, drawing, Follow View pages, "screen" width, picking, the manipulator, onion skin and depth effects (fog, depth of field, vignette) all use that view's camera. The resolution gate and overscan are drawn.
- Other cameras are drawn as frustums with their names. Click a camera's apex (its locator) to select it. The camera you look through is hidden.
- File renders follow the camera cuts. [[panel:Render > Camera]] offers [[ui:Shot (follows cuts)]] (the default) or one chosen camera for the whole render; the render panel's summary names the camera it will use.
- This feature was added just before this help was written. It is described from its code and its developer's notes; it has not been checked by hand with a real pen (not verified).

## If it doesn't work
> - **My new camera is not in the render.** — Looking through it does not change the shot. Use [[ui:Use for shot ▾]] > [[ui:Cut to this camera here]], or [[panel:Cameras > Cut here]].
> - **Dragging moves the view, not the camera.** — The camera is locked. Click the padlock next to the picker.
> - **Alt+. does nothing.** — It acts on the view under the pointer; move the pointer over the view first. With only one render camera it cycles between that camera and the work camera.
> - **I can't see the camera I'm looking through in the view.** — It is hidden on purpose while you look through it. Look through another camera to see it.

## Related
- [Cameras: look around, frame the shot, animate the camera](cameras.md)
- [Render a sequence and video](render-sequence-and-video.md)
- [Cameras panel](../reference/panels.md#panel-cameras)
- [View menu](../reference/menus.md#menu-view)
