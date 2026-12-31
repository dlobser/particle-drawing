# Particle Drawing help

Particle Drawing is a drawing and animation app that runs in a web browser. You draw with a pen tablet. Every line you draw is kept as an editable curve, and the app draws it as thousands of small dots (particles) or as a textured strip (a ribbon). You can animate drawing by drawing (like TVPaint), animate with keys (like Maya or After Effects), place drawings in 3D space, move them with forces and fluid, and render image sequences and video.

This page explains the ideas behind the app in one go. Then read [Getting started](getting-started.md) and try the [tutorials](tutorials/index.md).

## The ideas behind the app

### Strokes are curves
When you lift the pen, the app fits a smooth curve through what you drew. The curve is the **stroke**. Along the stroke, the app stores **channels**: width, opacity, scatter, hue and others, each as a small curve from the start of the line to its end. Pressure and speed from your pen fill these channels as you draw. Because nothing is pixels, you can later move points, resample the line, change its width curve in the [[panel:Line Curves]] panel, or change how it looks, without redrawing.

The app also keeps the raw pen recording on the stroke when [[panel:Brush > Keep raw]] is on, so it can re-run the dynamics later ([[menu:Stroke > Re-run dynamics on selection]]).

### Brush and Look are different things
- The **brush** is how you *capture* a line: width, the dynamics grid (which pen input drives which channel), stabiliser, ink colour. It is set in the [[panel:Brush]] panel and saved in the [[panel:Brush Library]].
- The **Look** is how a stroke is *drawn*: a stack of styles (particles, ribbon, line) with their settings. Looks live in the project and are edited in the [[panel:Look]] panel. Many strokes can share one Look; change the Look and they all change.

A brush in the library carries its Look with it, so picking a library brush also picks a Look for new strokes. See [Looks](tutorials/looks.md) and [Brush library](tutorials/brush-library.md).

### Two ways to animate
- **Drawings and holds (frame by frame).** A layer holds **drawings**. Each drawing starts on a frame and stays for a number of frames: its **exposure** or **hold**. Frames with no drawing are empty. As in TVPaint, a new drawing lasts one frame, so a line you draw disappears when you step to the next frame unless you hold it longer. See [Animate a line on](tutorials/animate-a-line-on.md) and [Frame by frame](tutorials/frame-by-frame-onion-skin.md).
- **Keys.** Almost every number can be keyed: a stroke's draw-on (reveal), colour, a force's strength, a camera's position. Keys show in the [[ui:Dope sheet]] and [[ui:Curves]] tabs of the [[panel:Timeline]]. Keyed animation is easiest on a **persistent layer**, whose one drawing covers the whole project ([[menu:Animate > New persistent layer]]).

Numbers can also be **driven**: by an expression, noise, a wave, a link to another value, or an audio track (see [Expressions](reference/expressions.md) and [Audio](tutorials/audio-driven.md)).

### Surfaces and depth
You always draw onto a **surface**. A new project has one flat surface, the Home Plane. You can add more planes, spheres and cylinders ([[menu:Scene > New plane surface]]) at different depths, and imported 3D models can be surfaces too. The surface you draw on is the **active surface** ([[panel:Space]] panel). A **page** that follows the view is also possible (Follow View in the [[panel:Space]] panel). Distances are in scene **units**; one unit is one pixel of the project frame on the Home Plane.

Depth effects (fog, depth colour, depth of field) are set for the whole project in the [[panel:Depth]] panel. The focus distance is in the same units as a surface's depth. See [Depth planes and blur](tutorials/depth-planes-and-blur.md).

### Effects and where they apply
Forces (noise, swirl, wave, wind and many more), fluid, echoes, smear, symmetry and feedback trails are **effects**. An effect reaches strokes depending on where it is attached: the whole scene (global), a layer, a surface, a group, or one stroke. Forces can move the curve (target "strokes"), the dots (target "particles") or both. The [[panel:Effects]] panel lists everything that reaches the selected stroke, in order, and lets you switch inherited effects off for that stroke. Each effect has an active range, shown as a lane under the layers in the [[ui:Frames]] tab.

### Cached and live
To stay fast, the viewport draws strokes that are not changing from cached images, and only changing strokes "live". The status strip shows this as [[ui:Cache]] cached/total; click it to tint cached strokes green and live ones red. You can also **bake** a selection, drawing or layer to an image yourself ([[menu:Render > Bake drawing to image]]). File renders never use the automatic cache. See [Baking and the cache](tutorials/baking-and-cache.md).

### Viewport and render
The viewport shows a quick picture: usually one pass, at the view's zoom, often through the work camera. A file render uses the **render camera**, the project size, and all accumulation **passes** and sub-frames (which give soft, grainy, motion-blurred particles). To compare, use [[menu:View > Layout: render camera only]] and reset the view. See [Accumulation rendering](tutorials/accumulation-rendering.md).

## Where things are on the screen
- **Menu bar** (top): [[menu:File]], [[menu:Edit]], [[menu:Select]], [[menu:View]], [[menu:Stroke]], [[menu:Animate]], [[menu:Forces]], [[menu:Scene]], [[menu:Comp]], [[menu:Render]] and [[menu:Help]]. The workspace tabs are on the right of the menu bar.
- **Tool strip** (left edge): the tools. Hover a button for its name. See [Tools](reference/tools.md).
- **Viewport** (centre): one view, or a split of the render camera and the work camera. Each view has a camera picker at its top left.
- **Docks**: panels sit as tabs in the right dock and the bottom dock (and a left dock). Click a tab to show it, click the active tab again to fold the dock, drag the edge to resize. The `?` button at the end of a tab row opens the reference for the panel showing there. [[key:Tab]] hides and shows all panels. [[menu:View > Reset panel layout (this workspace)]] puts them back.
- **Status strip** (bottom): play button, frame number, zoom, pen pressure, a pen / mouse indicator, stroke and dot counts, frame time, GPU time, the [[ui:Cache]] readout and messages.

## The four workspaces
The workspace tabs switch the set of panels and the keymap.

| Workspace | For | Panels shown first | Keymap |
|---|---|---|---|
| [[ws:Draw]] | drawing, frame-by-frame animation | Brush, Timeline (Frames) | painter (TVPaint-like) |
| [[ws:Edit]] | editing strokes and points, the 3D scene | Outliner, Timeline | Maya |
| [[ws:Animate]] | keys, dope sheet, curves | Inspector, a tall Timeline | Maya |
| [[ws:Render]] | cameras, render settings, output | Cameras, Render, Export | Maya |

Some keys differ between the two keymaps. For example, in Draw [[key:R@painter]] rotates the view and [[key:ArrowUp@painter]] / [[key:ArrowDown@painter]] flip between drawings; in the other workspaces [[key:R@maya]] is the Scale tool and [[key:Alt+ArrowLeft@maya]] / [[key:Alt+ArrowRight@maya]] flip drawings. See [Keyboard shortcuts](reference/shortcuts.md).

## How to use this help
- [Getting started](getting-started.md): tablet, graphics card, opening the app, first stroke, saving.
- [Tutorials](tutorials/index.md): short step-by-step recipes for common tasks.
- [Troubleshooting](troubleshooting.md): symptom, cause, fix.
- [Known limitations](known-limitations.md): what is not built, partial, or not verified.
- Reference: [Menus](reference/menus.md), [Tools](reference/tools.md), [Keyboard shortcuts](reference/shortcuts.md), [Panels](reference/panels.md), [Settings and properties](reference/properties.md), [Expressions](reference/expressions.md), [Render settings](reference/render-settings.md), [File formats](reference/file-formats.md), [Glossary](reference/glossary.md).

Names of menus, panels, tools and settings in **bold** are exactly as they appear in the app. A test checks every one of them against the app's code, so if the app changes, the help has to change with it.

To ask an AI assistant about the app, use [[menu:Help > Download all help (one file for an AI assistant)]] and give it the file.
