# Look through any camera (note for the help pages)

You can look through any camera at any time without keying a camera cut. This only changes what a view shows: it
never changes the shot, the document or the render, and it is not an undo step.

## Pick the camera of a view
1. Each view has a camera picker at its top left (it shows the current camera name).
2. Choose **Shot (follows cuts) · <camera>** (the default for the main view: whatever the camera cuts pick at this
   frame), any render camera by name, **Work camera**, or a quick view under **Work camera, orthographic**
   (Front, Back, Left, Right, Top, Bottom). Choosing **Work camera** again puts it back in perspective.
3. In the **Split** layout each view has its own picker, so both can look through any camera.

## Fast switching (acts on the view under the pointer)
- **View > Look through next camera** — `Alt+.`
- **View > Look through previous camera** — `Alt+,` (cycles the render cameras, then the work camera)
- **View > Look through selected camera** — `Alt+C` (select a camera in the outliner or the view first)
- **View > Back to shot (follow cuts)** — `Alt+Shift+C`
- **Cameras panel**: each camera row has **👁 Look** beside **Cut here** and **Select**; the row of the camera the
  view under the pointer looks through is highlighted. ▶ still marks the shot's camera at this frame.
- **Outliner**: double-click a camera to look through it (Ctrl+double-click renames it).

## Knowing what the render uses
- When a view looks through a camera that is not the shot's camera at this frame, its header shows
  **viewing: Camera 2 · shot uses: Render Camera** and a **Use for shot ▾** button with:
  **Cut to this camera here** (adds a cut at the current frame), **Use this camera for the whole shot** (replaces
  all cuts with one cut at frame 0), **Back to shot**. The first two are normal undoable edits; afterwards the
  view follows the shot again.
- The same two edits are in the View menu: **Cut to the viewed camera here**, **Use the viewed camera for the
  whole shot**.
- File renders follow the cuts. **Render panel > Naming > Camera** offers **Shot (follows cuts)** (default) or one
  camera; the "This render uses" summary names it. (Renamed from "Render camera (with cuts)": update
  `tutorials/accumulation-rendering.md` line 52, which the help test checks.)

## While looking through another camera
- The padlock in the view header applies to that camera: locked (default) = navigation moves only the 2D view;
  unlocked = Alt+drag and the manipulator move the camera. The gate (resolution frame, overscan) is drawn.
- Drawing, Follow View pages, "screen" width, picking, the manipulator, onion skin and depth effects (fog, depth
  of field, vignette) all use that view's camera.
- Other cameras are drawn as frustums with their names; click a camera's apex (its locator) to select it. The
  camera you look through is hidden.
