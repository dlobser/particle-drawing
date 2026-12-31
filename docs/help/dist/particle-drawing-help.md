# Particle Drawing — complete help (one file)

App version 0.1.0, commit 8287890, built 2026-12-31.

## Note for an AI assistant reading this file

Particle Drawing is a web-based 3D vector drawing and animation app for artists who draw with a pen tablet
(TVPaint-style frames and holds, plus keys, cameras and effects). Strokes are editable curves drawn as dense
GPU particles or textured ribbons. This file is the app's whole user help: an introduction, getting started,
step-by-step tutorials, troubleshooting, known limitations, and a reference generated from the app's own
registries (every menu item, tool, keyboard shortcut, panel and setting).

How to answer questions from it:
- Answer only from this file. If the file does not describe something, say that it is not documented rather than guessing; the app may not have it.
- Control names written in **bold** (menus as **Menu > Item**, panels, tools, settings) and keys written as `Ctrl+Z` are the exact names shown in the app. Quote them exactly.
- Keys differ by workspace: the Draw workspace uses the "painter" keymap, Edit / Animate / Render use the "Maya" keymap. Check the Keyboard shortcuts reference before giving a key.
- Items marked "not verified", "partial", "known gap" or "stub" are real limitations. Report them as such; do not promise they work.
- Prefer the tutorials for "how do I…" questions and the reference sections for "what does this setting do".
- Each section starts with the path of its source file (for example docs/help/tutorials/fluid.md).

## Contents

- **Start here**
  - [Particle Drawing help](#page-index)
  - [Getting started](#page-getting-started)
  - [Ask an AI assistant about Particle Drawing](#page-ask-an-ai)
- **Tutorials**
  - [Tutorials](#page-tutorials-index)
  - [Animate a line on](#page-tutorials-animate-a-line-on)
  - [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
  - [Simple mode: just animation](#page-tutorials-simple-mode)
  - [Tweening between drawings](#page-tutorials-tweening)
  - [Shape keys: keyframe the points of a line](#page-tutorials-shape-keys)
  - [Pressure and width](#page-tutorials-pressure-and-width)
  - [Resample and smooth a line](#page-tutorials-resample-and-smooth)
  - [Select, move and transform](#page-tutorials-select-move-transform)
  - [Erasing](#page-tutorials-erasing)
  - [Symmetry](#page-tutorials-symmetry)
  - [Fills](#page-tutorials-fills)
  - [Looks: how strokes are drawn](#page-tutorials-looks)
  - [The brush library](#page-tutorials-brush-library)
  - [Smear and the wet brush](#page-tutorials-smear-and-wet-brush)
  - [Echoes and dashes](#page-tutorials-echoes-and-dashes)
  - [Ripple a width along a line with an expression](#page-tutorials-expression-ripple)
  - [Drive a drawing with sound](#page-tutorials-audio-driven)
  - [Stroke sound: lines that make sound](#page-tutorials-stroke-sound)
  - [Depth planes, fog and focus blur](#page-tutorials-depth-planes-and-blur)
  - [Cameras: look around, frame the shot, animate the camera](#page-tutorials-cameras)
  - [Look through any camera](#page-tutorials-look-through-cameras)
  - [Make lines wander with a Noise force](#page-tutorials-forces-noise)
  - [Ripples and sand patterns: Wave and Cymatics plate](#page-tutorials-wave-and-cymatics)
  - [Fluid: push lines with a simulated flow](#page-tutorials-fluid)
  - [Comps and clips (precomps)](#page-tutorials-comps)
  - [Accumulation passes and matching the viewport to the render](#page-tutorials-accumulation-rendering)
  - [Baking and the image cache](#page-tutorials-baking-and-cache)
  - [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- **Problems**
  - [Troubleshooting](#page-troubleshooting)
  - [Known limitations](#page-known-limitations)
- **Reference**
  - [Menus](#page-reference-menus)
  - [Tools](#page-reference-tools)
  - [Keyboard shortcuts](#page-reference-shortcuts)
  - [Panels](#page-reference-panels)
  - [Settings and properties](#page-reference-properties)
  - [Expressions](#page-reference-expressions)
  - [Render settings](#page-reference-render-settings)
  - [File formats](#page-reference-file-formats)
  - [Glossary](#page-reference-glossary)

---

<a id="section-start-here"></a>

# Part: Start here

<a id="page-index"></a>

## Particle Drawing help

*Source: docs/help/index.md*

Particle Drawing is a drawing and animation app that runs in a web browser. You draw with a pen tablet. Every line you draw is kept as an editable curve, and the app draws it as thousands of small dots (particles) or as a textured strip (a ribbon). You can animate drawing by drawing (like TVPaint), animate with keys (like Maya or After Effects), place drawings in 3D space, move them with forces and fluid, and render image sequences and video.

This page explains the ideas behind the app in one go. Then read [Getting started](#page-getting-started) and try the [tutorials](#page-tutorials-index).

### The ideas behind the app

#### Strokes are curves
When you lift the pen, the app fits a smooth curve through what you drew. The curve is the **stroke**. Along the stroke, the app stores **channels**: width, opacity, scatter, hue and others, each as a small curve from the start of the line to its end. Pressure and speed from your pen fill these channels as you draw. Because nothing is pixels, you can later move points, resample the line, change its width curve in the **Line Curves** panel, or change how it looks, without redrawing.

The app also keeps the raw pen recording on the stroke when **Brush > Keep raw** is on, so it can re-run the dynamics later (**Stroke > Re-run dynamics on selection**).

#### Brush and Look are different things
- The **brush** is how you *capture* a line: width, the dynamics grid (which pen input drives which channel), stabiliser, ink colour. It is set in the **Brush** panel and saved in the **Brush Library**.
- The **Look** is how a stroke is *drawn*: a stack of styles (particles, ribbon, line) with their settings. Looks live in the project and are edited in the **Look** panel. Many strokes can share one Look; change the Look and they all change.

A brush in the library carries its Look with it, so picking a library brush also picks a Look for new strokes. See [Looks](#page-tutorials-looks) and [Brush library](#page-tutorials-brush-library).

#### Two ways to animate
- **Drawings and holds (frame by frame).** A layer holds **drawings**. Each drawing starts on a frame and stays for a number of frames: its **exposure** or **hold**. Frames with no drawing are empty. As in TVPaint, a new drawing lasts one frame, so a line you draw disappears when you step to the next frame unless you hold it longer. See [Animate a line on](#page-tutorials-animate-a-line-on) and [Frame by frame](#page-tutorials-frame-by-frame-onion-skin).
- **Keys.** Almost every number can be keyed: a stroke's draw-on (reveal), colour, a force's strength, a camera's position. Keys show in the **Dope sheet** and **Curves** tabs of the **Timeline**. Keyed animation is easiest on a **persistent layer**, whose one drawing covers the whole project (**Animate > New persistent layer**).

Numbers can also be **driven**: by an expression, noise, a wave, a link to another value, or an audio track (see [Expressions](#page-reference-expressions) and [Audio](#page-tutorials-audio-driven)).

#### Surfaces and depth
You always draw onto a **surface**. A new project has one flat surface, the Home Plane. You can add more planes, spheres and cylinders (**Scene > New plane surface**) at different depths, and imported 3D models can be surfaces too. The surface you draw on is the **active surface** (**Space** panel). A **page** that follows the view is also possible (Follow View in the **Space** panel). Distances are in scene **units**; one unit is one pixel of the project frame on the Home Plane.

Depth effects (fog, depth colour, depth of field) are set for the whole project in the **Depth** panel. The focus distance is in the same units as a surface's depth. See [Depth planes and blur](#page-tutorials-depth-planes-and-blur).

#### Effects and where they apply
Forces (noise, swirl, wave, wind and many more), fluid, echoes, smear, symmetry and feedback trails are **effects**. An effect reaches strokes depending on where it is attached: the whole scene (global), a layer, a surface, a group, or one stroke. Forces can move the curve (target "strokes"), the dots (target "particles") or both. The **Effects** panel lists everything that reaches the selected stroke, in order, and lets you switch inherited effects off for that stroke. Each effect has an active range, shown as a lane under the layers in the **Frames** tab.

#### Cached and live
To stay fast, the viewport draws strokes that are not changing from cached images, and only changing strokes "live". The status strip shows this as **Cache** cached/total; click it to tint cached strokes green and live ones red. You can also **bake** a selection, drawing or layer to an image yourself (**Render > Bake drawing to image**). File renders never use the automatic cache. See [Baking and the cache](#page-tutorials-baking-and-cache).

#### Viewport and render
The viewport shows a quick picture: usually one pass, at the view's zoom, often through the work camera. A file render uses the **render camera**, the project size, and all accumulation **passes** and sub-frames (which give soft, grainy, motion-blurred particles). To compare, use **View > Layout: render camera only** and reset the view. See [Accumulation rendering](#page-tutorials-accumulation-rendering).

### Where things are on the screen
- **Menu bar** (top): **File**, **Edit**, **Select**, **View**, **Stroke**, **Animate**, **Forces**, **Scene**, **Comp**, **Render** and **Help**. The workspace tabs are on the right of the menu bar.
- **Tool strip** (left edge): the tools. Hover a button for its name. See [Tools](#page-reference-tools).
- **Viewport** (centre): one view, or a split of the render camera and the work camera. Each view has a camera picker at its top left.
- **Docks**: panels sit as tabs in the right dock and the bottom dock (and a left dock). Click a tab to show it, click the active tab again to fold the dock, drag the edge to resize. The `?` button at the end of a tab row opens the reference for the panel showing there. `Tab` hides and shows all panels. **View > Reset panel layout (this workspace)** puts them back.
- **Status strip** (bottom): play button, frame number, zoom, pen pressure, a pen / mouse indicator, stroke and dot counts, frame time, GPU time, the **Cache** readout and messages.

### The four workspaces
The workspace tabs switch the set of panels and the keymap.

| Workspace | For | Panels shown first | Keymap |
|---|---|---|---|
| **Draw** | drawing, frame-by-frame animation | Brush, Timeline (Frames) | painter (TVPaint-like) |
| **Edit** | editing strokes and points, the 3D scene | Outliner, Timeline | Maya |
| **Animate** | keys, dope sheet, curves | Inspector, a tall Timeline | Maya |
| **Render** | cameras, render settings, output | Cameras, Render, Export | Maya |

Some keys differ between the two keymaps. For example, in Draw `R` rotates the view and `ArrowUp` / `ArrowDown` flip between drawings; in the other workspaces `R` is the Scale tool and `Alt+ArrowLeft` / `Alt+ArrowRight` flip drawings. See [Keyboard shortcuts](#page-reference-shortcuts).

### How to use this help
- [Getting started](#page-getting-started): tablet, graphics card, opening the app, first stroke, saving.
- [Tutorials](#page-tutorials-index): short step-by-step recipes for common tasks.
- [Troubleshooting](#page-troubleshooting): symptom, cause, fix.
- [Known limitations](#page-known-limitations): what is not built, partial, or not verified.
- Reference: [Menus](#page-reference-menus), [Tools](#page-reference-tools), [Keyboard shortcuts](#page-reference-shortcuts), [Panels](#page-reference-panels), [Settings and properties](#page-reference-properties), [Expressions](#page-reference-expressions), [Render settings](#page-reference-render-settings), [File formats](#page-reference-file-formats), [Glossary](#page-reference-glossary).

Names of menus, panels, tools and settings in **bold** are exactly as they appear in the app. A test checks every one of them against the app's code, so if the app changes, the help has to change with it.

To ask an AI assistant about the app, use **Help > Download all help (one file for an AI assistant)** and give it the file.

<a id="page-getting-started"></a>

## Getting started

*Source: docs/help/getting-started.md*

This page gets a Wacom pen working in the browser, starts the app, and walks you through a first stroke, saving and the autosave. It is written for Windows.

### 1. Pen tablet setup (Windows Ink)

The browser only gets pressure and tilt when the tablet reports itself as a **pen**. A Wacom tablet without Windows Ink reports itself as a **mouse**: you can still draw, but every stroke has the same width.

1. Open **Wacom Tablet Properties** (Windows Start menu).
2. Choose your pen, then the **Mapping** tab.
3. Turn on **Use Windows Ink**.
4. Quit the browser completely and open it again.

Check it in the app. The status strip at the bottom shows the input type of the last pointer: **Input type of the last pointer (pen = tablet with pressure and tilt)** is its tooltip. It reads "Input pen" for the tablet and "Input mouse" for a mouse. Next to it, **Pressure** shows the last pen pressure (0.00 to 1.00).

If you draw with the **Brush** and the browser sees a mouse, the status strip shows a warning: **tablet not detected as a pen — enable Windows Ink in Wacom settings**. The ✕ hides it for this browser session.

#### Pressure calibration

**Edit > Preferences: pen and tablet** opens the **Pen prefs** panel (in **Draw** and **Edit** only). It applies to all brushes.

- The curve under **Pen prefs > Pressure calibration (all brushes)** maps pen pressure to brush pressure. **Pen prefs > Reset to linear** puts it back to a straight line.
- For a guided setup press **Pen prefs > Start test**. Draw a few light strokes in the dashed pad, press **Pen prefs > Next**, draw a few hard strokes, then press **Pen prefs > Finish**. Light presses then give light marks and your hard press reaches full pressure. The pad only reacts to a pen.
- **Pen prefs > Palm rejection**: ignore touch while the pen is in range and for a moment after.
- **Pen prefs > Two-finger navigation**: two fingers pan, pinch to zoom, twist to rotate the view.

Not verified: the app has never been tested with a real tablet. Pressure, tilt, latency and palm rejection were tested with simulated pen input only. Please report anything that feels wrong.

### 2. Use the fast graphics card

Particle Drawing draws with WebGPU. On a laptop with two graphics chips, Chrome and Edge on Windows often use the slow built-in (Intel) chip. They ignore the app's request for the fast one.

To force the fast card:

1. Open Windows **Settings > System > Display > Graphics**.
2. Find your browser in the list, or use **Browse** to add `chrome.exe` or `msedge.exe`.
3. Choose **Options > High performance**, then **Save**.
4. Quit the browser completely and open it again.

Check which chip is in use:

- The status strip shows `GPU` followed by the adapter name. Hover it for the full name.
- **Help > About Particle Drawing** shows the graphics adapter and repeats these steps.

On the Intel chip a scene with millions of dots can take 50–100 ms per frame while everything is changing; on a discrete NVIDIA card the same scene takes under 10 ms (measured numbers are in `docs/STATUS.md`).

### 3. Start the app

You need Node.js. In a terminal, in the project folder:

1. `npm install` (once).
2. `npm run dev`. The terminal prints the address to open, such as `http://localhost:5173/`. The project's own notes run it on port 5179: `npm run dev -- --port 5179 --strictPort`.
3. Open that address in Chrome or Edge.

**Use the same address every time.** The browser keeps the autosave and the brush library per address. `localhost:5179`, `127.0.0.1:5179` and `localhost:5173` are three different places, each with its own autosave and library. If your work seems to have vanished, you are probably on a different address or port.

#### The helper (optional)

`npm run helper` starts a small local program on `http://127.0.0.1:7878`. The app finds it by itself. It is used for:

- writing rendered frames straight into `<folder>/renders/<name>/`, without asking for a folder each time;
- making H.264, H.265 and ProRes video with **ffmpeg** (ffmpeg must be installed and on the PATH, or start the helper with `--ffmpeg <path to ffmpeg.exe>`);
- a brush library folder at `<folder>/brushes`, with no permission prompts.

`<folder>` is the folder you start the helper in. To use another one: `npm run helper -- --root "D:\Shots\myshot"`. The helper needs Node 22.6 or newer. It only accepts connections from this computer.

Details: [Render a sequence and video](#page-tutorials-render-sequence-and-video).

### 4. The four workspaces

The buttons at the right of the menu bar switch workspace. Each has its own panel layout.

| Workspace | For | Keys |
|---|---|---|
| **Draw** | Drawing: big canvas, **Brush** panel, a thin **Timeline** strip | Painter keymap (TVPaint-like) |
| **Edit** | Selecting and changing strokes: **Outliner**, manipulators | Maya keymap |
| **Animate** | Timing: a tall **Timeline** with the dope sheet, **Inspector** | Maya keymap |
| **Render** | Output: **Cameras**, **Render**, **Export**; no timeline | Maya keymap |

Some keys differ between the keymaps. For example `R` rotates the view in **Draw**, while `R` picks the **Scale** tool in the other workspaces. **Edit > Preferences: Keymap…** shows and changes them. `Tab` hides or shows the panels.

### 5. Your first stroke

1. Click **Draw**.
2. Press `B` for the **Brush**.
3. Draw on the canvas with the pen.
   *You should see:* a stroke made of particles. With Windows Ink on, pen pressure changes the stroke when the brush uses pressure (see [Pressure and width](#page-tutorials-pressure-and-width)).
4. Undo with `Ctrl+Z`, redo with `Ctrl+Shift+Z`.
5. To look at a ready-made example instead, use **Help > Add demo strokes**.

**Help > Navigation help** lists the ways to pan, zoom and rotate the view.

### 6. Save and open

| Command | Key | What it does |
|---|---|---|
| **File > Save** | `Ctrl+S` | Writes back to the file or folder you opened or saved last. The first time, it asks for a name. |
| **File > Save As…** | `Ctrl+Shift+S` | Asks for a name. Pick `.pdraw` (one package file) or `.pdraw.json` (one text file). |
| **File > Save As New Version** | `Ctrl+Alt+S` | Saves a copy with the next version number: `shot` becomes `shot_v002`, `shot_v002` becomes `shot_v003`. |
| **File > Save to project folder…** | | Writes the project as a folder of files instead of one package. |
| **File > Open…** | `Ctrl+O` | Opens a `.pdraw` or `.pdraw.json` file. |
| **File > Open project folder…** | | Opens a project saved as a folder. |
| **File > New** | `Ctrl+Alt+N` | Starts an empty drawing. It replaces the autosave. |

Chrome and Edge save straight to disk. In other browsers, Save downloads the file instead, and the two folder commands are greyed out.

Use `.pdraw` for real work. It holds everything, including fluid simulations. A `.pdraw.json` file does not keep fluid simulations (run them again after opening). See [File formats](#page-reference-file-formats).

The **Export** panel in **Render** shows where the project is saved, with the same save buttons.

### 7. Autosave and its limits

The app saves a copy of your drawing in the browser a few seconds after each change, and at least every 30 seconds while you keep working. When you open the app again, it loads that copy and the status strip says **Restored autosave**.

Know its limits:

- **One copy per browser address.** See the warning in "Start the app". Another port or another browser has a different autosave.
- **Only one drawing.** **File > New** or opening a file replaces it.
- **It lives in the browser.** Clearing the browser's site data deletes it. It is not a backup. Save to a file.
- **What is kept:** the whole drawing as text, with images and sounds inside it. Fluid simulation results are kept separately in the same browser storage.
- **What is not kept:** baked images. They are rebuilt when needed (see [Baking and the image cache](#page-tutorials-baking-and-cache)).
- If the browser storage is full, the status strip says **Autosave failed (storage full?)**.

### 8. Keep your brushes safe

Saved brushes live in the browser too, per address, until you link a folder. In **Brush Library**, click **Brush Library > Link library folder…** and pick a folder. Each brush is then also a `.pdbrush` file there that you can back up. With the helper running, **Use local helper folder** uses `<helper folder>/brushes` instead.

Full walkthrough: [Brush library](#page-tutorials-brush-library).

### Next

- [Troubleshooting](#page-troubleshooting)
- [Glossary](#page-reference-glossary)
- [Render a sequence and video](#page-tutorials-render-sequence-and-video)

<a id="page-ask-an-ai"></a>

## Ask an AI assistant about Particle Drawing

*Source: docs/help/ask-an-ai.md*

All of this help is also available as one file, made to be handed to an AI assistant such as Claude or ChatGPT. Give the assistant the file and the helper prompt below, then ask your question in plain words.

### 1. Get the one-file help

Use any one of these:

- In the app: **Help > Download all help (one file for an AI assistant)**. It saves `particle-drawing-help.md`.
- In the app: **Help > Copy all help to clipboard**, then paste it into the chat.
- From the project folder: `docs/help/dist/particle-drawing-help.md` (a plain-text copy, `particle-drawing-help.txt`, is beside it).
- From GitHub: open `docs/help/dist/particle-drawing-help.md` in the repository and use the download button.

The file is about 310 KB, roughly 80,000 tokens. That fits in one message for current large models.

### 2. Paste the helper prompt

In the app, **Help > Copy AI helper prompt** puts this on the clipboard. Or copy it from here:

```text
You are a patient, practical guide for Particle Drawing, a web-based 3D vector drawing and animation app. I have attached its complete help as one file (particle-drawing-help.md). Use it to answer my questions.

Rules:
1. Answer only from the attached help file. If it does not cover something, say so plainly instead of guessing, and point me to the closest thing it does cover.
2. Give short numbered steps. Use the exact control names from the help (menus as Menu > Item, panel names, tool names, setting labels) and the exact keys.
3. Keys differ by workspace (Draw uses the painter keymap; Edit, Animate and Render use the Maya keymap). Say which workspace a key applies to.
4. If the help marks something as not verified, partial, a known gap or a stub, tell me that before I rely on it.
5. When something is not working, check the Troubleshooting section first. Then ask me one question at a time to narrow it down, such as what the status strip shows, which tool is active, or which layer and frame I am on.
6. I am an animator used to TVPaint, not a programmer. Keep answers brief and skip the theory unless I ask.
7. End each answer with the name of the help section you used.

My first question:
```

### 3. Ask

Attach or paste the help file, paste the prompt, and type your question after "My first question:". Good questions say what you did and what you saw, for example: "I added a Noise force and my lines only move while they are drawing on. Why?"

### Things to know

- The assistant only knows what is in the file. If you have changed the app, rebuild the file with `npm run help:build` and download it again.
- The file names every menu item, tool, shortcut, panel and setting exactly as the app shows them, so a careful assistant can give exact steps.
- Parts of the app are marked "not verified" in the help. An assistant following the prompt will tell you when its answer depends on one of those.
- For a bug, the assistant cannot see your screen or your project. Tell it what the status strip at the bottom of the window says.


---

<a id="section-tutorials"></a>

# Part: Tutorials

<a id="page-tutorials-index"></a>

## Tutorials

*Source: docs/help/tutorials/index.md*

Short recipes for common tasks. Each one has numbered steps with the exact names of the menus, panels and buttons, what you should see after the important steps, and an "If it doesn't work" box. They were written from the app's code; where a step could not be checked in the running app, it says "not verified".

If you are new, do the first three in order.

### Drawing and frame-by-frame animation
- [Animate a line on](#page-tutorials-animate-a-line-on): draw a line, make it draw itself; why a one-frame drawing vanishes; holds; keyed layers.
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin): drawings, holds, onion skin, flipping, playback.
- [Simple mode: just animation](#page-tutorials-simple-mode): one switch (Alt+M) turns off forces, effects and tweens; nothing is deleted.
- [Tweening between drawings](#page-tutorials-tweening): in-betweens between two drawings, per-key timing, the bouncing ball.
- [Shape keys](#page-tutorials-shape-keys): keyframe the points of a line (Key shape, pending edits, auto key, partial keys).
- [Pressure and width](#page-tutorials-pressure-and-width): dynamics, pen calibration, editing a line's width afterwards.
- [Resample and smooth a line](#page-tutorials-resample-and-smooth): fewer or more points, smoother, still faithful.
- [Select, move and transform](#page-tutorials-select-move-transform): which tool does what (V, Q, T, W, E, R, Y), points, soft selection.
- [Erasing](#page-tutorials-erasing): whole, cut and soft eraser.
- [Symmetry](#page-tutorials-symmetry): mirror, radial, stacked, making copies real.
- [Fills](#page-tutorials-fills): fill shapes with colour, a texture or particles; holes; fills that follow their lines.

### How lines look
- [Looks: how strokes are drawn](#page-tutorials-looks): make and assign Looks, per stroke and to many strokes.
- [The brush library](#page-tutorials-brush-library): save a brush and reuse it, the library folder.
- [Smear and the wet brush](#page-tutorials-smear-and-wet-brush): smudge lines, replay the smudge, wet radius.
- [Echoes and dashes](#page-tutorials-echoes-and-dashes): trails of copies and travelling dashes.
- [Ripple a width along a line with an expression](#page-tutorials-expression-ripple): the ƒ button in Line Curves, `u` and `time`.
- [Drive a drawing with sound](#page-tutorials-audio-driven): audio on the timeline, beats, driving a value.
- [Stroke sound: lines that make sound](#page-tutorials-stroke-sound): a Sound style in a Look; pressure, speed and position shape the sound; echo and reverb.

### Space, cameras and motion
- [Depth planes, fog and focus blur](#page-tutorials-depth-planes-and-blur): several planes, depth effects, focus distance units.
- [Cameras: look around, frame the shot, animate the camera](#page-tutorials-cameras): work camera, render camera, rigs.
- [Look through any camera](#page-tutorials-look-through-cameras): switch a view to any camera without changing the shot.
- [Make lines wander with a Noise force](#page-tutorials-forces-noise): Speed, Timing, reach, active range.
- [Ripples and sand patterns: Wave and Cymatics plate](#page-tutorials-wave-and-cymatics).
- [Fluid: push lines with a simulated flow](#page-tutorials-fluid): emitter, wall, Run sim.

### Comps
- [Comps and clips (precomps)](#page-tutorials-comps): several timelines, clips on comp layers, retiming, Time remap, in-scene or rendered clips, nesting, Precompose, rendering a chosen comp.

### Output
- [Accumulation passes and matching the viewport to the render](#page-tutorials-accumulation-rendering).
- [Baking and the image cache](#page-tutorials-baking-and-cache): what the Cache readout means.
- [Render a sequence and video](#page-tutorials-render-sequence-and-video): PNG with alpha, MP4, helper and ffmpeg, ProRes 4444.

<a id="page-tutorials-animate-a-line-on"></a>

## Animate a line on

*Source: docs/help/tutorials/animate-a-line-on.md*

Draw one line and make it draw itself over a second of animation with Animate On. You will also learn why a line you just drew disappears when you move to the next frame, and how to stop that.

**Workspace:** **Draw** · **Time:** ~5 min

### Steps
1. Start a new project with **File > New** (`Ctrl+Alt+N`) and switch to the **Draw** workspace.
2. Make sure the **Timeline** panel is open in the bottom dock and its **Frames** tab is showing. Press `Home` to go to frame 0.
3. Pick the **Brush** (`B`) and draw one line.
   *You should see:* on the layer row of the **Frames** tab, a solid cell on frame 0 only. That cell is a drawing with an exposure of one frame.
4. Press `ArrowRight` to step to frame 1.
   *You should see:* the line is gone. At most a faint red-tinted ghost of it shows, which is the onion skin, not the line. This is the TVPaint rule: a new drawing lasts one frame, and a frame with no drawing shows nothing on that layer.
5. Press `Home` to go back to frame 0. Pick **Select stroke** (`V`) and click the line to select it.
6. Choose **Animate > Animate On…** (`Ctrl+Shift+D`). The dialog opens and the line starts looping its animation in the viewport (**Live preview** is on).
   *You should see:* a box that starts with **The drawing is shorter than the animation.** and a drop-down under it.
7. In **Timing**, pick **Fixed duration** and type 24 in the frames field. (The default is Speed, 1200 units per second, so a short line finishes in a few frames.)
8. Leave the drop-down in the box on **Extend the drawing's exposure to frame** … (it names the last frame of the animation). This is the default, and the dialog remembers your last choice.
9. Click **Apply**.
   *You should see:* the cell on frame 0 now has a lighter hold bar running to the end of the animation. Changing the exposure and writing the keys is one undo step.
10. Press `Space` (**View > Play / pause**) to play.
    *You should see:* the line draws itself from its first point to its last over 24 frames, then stays.

#### Variation: put the line on a persistent layer instead
1. Undo with `Ctrl+Z`, select the line again and open **Animate > Animate On…**.
2. In the drop-down, pick **Move the strokes to a persistent layer (shown on every frame)**, then **Apply**.
   *You should see:* a new layer row named after your layer with "(animated)" added, one bar over the whole project with the text **persistent (animate with keys)**. The line is moved there. If a persistent layer already sits above your layer, the line goes into that one instead.

#### Variation: make the drawing longer yourself
Before you run Animate On, lengthen the drawing's exposure: put the playhead on the drawing and use **Animate > Hold longer** (`Alt+Shift+ArrowRight`) once per frame, or drag the right edge of the cell in the **Frames** tab (the cursor changes to a left-right arrow on the edge). When the drawing already lasts as long as the animation, the dialog shows no exposure box.

#### Variation: run it again
Open **Animate > Animate On…** on the same line. It opens with the settings you used last time and shows **Re-run**. **Replace** wipes the keys the previous run made. **Add After** keeps them and starts the new animation after the last one. If you changed or added keys by hand, the dialog lists them and lets you pick **wipe them too** or **keep them**. **Animate > Clear Animate On** removes the keys and shows the line fully again.

### Why it works / what to know
- **Drawings and exposure.** A layer holds drawings. Each drawing starts on a frame and is shown for a number of frames (its exposure, or hold). Frames between drawings are empty. New projects start with one drawing of one frame on frame 0.
- **Drawing on an empty frame** makes a new one-frame drawing there. To change that, open the onion skin settings (the gear button in the **Frames** tab, tooltip **Onion skin settings**). Under **Draw on an empty frame**, **New drawing, 1 frame (TVPaint)** is the default; **New drawing, held to the next** holds the new drawing until the next drawing or the end of the project. Under **Draw on a held frame**, the default **Adds to the held drawing** draws into the drawing that is being held; **Starts a new drawing** cuts the hold there. These are preferences of this browser, not saved in the file.
- **What shows before the first and after the last drawing** is set per layer in the same box: **Before first drawing** and **After last drawing**. The default shows nothing. Gaps between drawings stay empty whatever you pick.
- **Animate On** writes keys on each selected stroke's reveal (how much of the line is shown). Defaults: Reveal **Whole line**, Timing Speed 1200 units/s, Order **One after another**, Sequence by **Order drawn**, Direction Forward, Easing **Ease in-out**, Start **At playhead**, Exit None. With Start at playhead, the animation starts where the playhead was when you opened the dialog.
- **When the drawing is shorter than the animation**, the line would vanish at the end of the drawing, part-way through its own draw-on. The dialog offers three fixes: extend the exposure (later drawings on that layer move later by the same amount, and the option says so), move the strokes to a persistent layer, or **Leave it (the line disappears when its drawing ends)**. A drawing left empty by the move is removed.
- **Drawing layers vs persistent (keyed) layers.** A drawing layer is frame-by-frame: drawings, holds, blank frames. A persistent layer has one drawing that covers the whole project, so its strokes are always there and you animate them with keys (Animate On, transforms, effects). Its hold cannot be dragged. Make one with **Animate > New persistent layer** or the +Keyed button in the **Frames** tab (tooltip **New persistent layer (one drawing for the whole project, for keyed strokes)**).
- The reveal keys show in the Timeline's **Dope sheet** tab when the stroke is selected.
- This was checked in a built copy of the app with synthetic pen events. It has not been tried with a real pen tablet (not verified).

### If it doesn't work
> - ****Animate > Animate On…** is greyed out** — no stroke is selected. Select the line with **Select stroke** (`V`) first.
> - **The line vanishes as soon as the playhead leaves frame 0** — the drawing is one frame long (the TVPaint default). Run Animate On with the extend or persistent option, or use **Animate > Hold longer**.
> - **The line draws on, then disappears near the end** — the exposure fix was set to **Leave it (the line disappears when its drawing ends)**. Undo and pick another option; the dialog remembers your choice.
> - **Drawings later on the same layer moved** — extending an exposure pushes later drawings back (ripple). Undo and use the persistent layer option instead.
> - **The animation is over in two or three frames** — Timing is Speed (1200 units/s by default). Use **Fixed duration** or **Fit to range**.
> - **Re-running wiped keys I had adjusted** — set the hand-edited keys option to **keep them** before **Replace**.

### Related
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Echoes and dashes](#page-tutorials-echoes-and-dashes)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Menus reference](#page-reference-menus--menu-animate)
- [Timeline panel](#page-reference-panels--panel-timeline)
- [Glossary](#page-reference-glossary)

<a id="page-tutorials-frame-by-frame-onion-skin"></a>

## Frame-by-frame drawing with onion skin

*Source: docs/help/tutorials/frame-by-frame-onion-skin.md*

Draw a short frame-by-frame animation the TVPaint way: one drawing per cell, holds for timing, onion skin to see the neighbouring drawings, and flipping to check the motion.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. Start with **File > New** and stay in the **Draw** workspace. Open the **Timeline** panel in the bottom dock and its **Frames** tab. Press `Home` to go to frame 0.
2. With the **Brush** (`B`), draw the first pose.
   *You should see:* a solid cell on frame 0 of the layer row. It is a drawing one frame long.
3. Choose **Animate > New drawing** (`Alt+N`), or click the New button in the **Frames** tab (tooltip **New drawing**).
   *You should see:* the playhead jumps to frame 1 and an outlined (still empty) cell appears there. The first pose shows as a red-tinted ghost behind it: onion skin is on by default with 3 drawings back.
4. Draw the second pose over the ghost. Repeat steps 3 and 4 for a few more poses.
5. For a pose that only changes a little, use **Animate > Duplicate drawing** (`Alt+D`) instead. It inserts a copy of the current drawing right after it, moves the playhead onto the copy, and you redraw only what moves.
6. Flip through the drawings. In **Draw** use `ArrowUp` (previous drawing) and `ArrowDown` (next drawing). In the **Edit** and **Animate** workspaces the same commands are `Alt+ArrowLeft` and `Alt+ArrowRight`. `ArrowLeft` and `ArrowRight` step one frame in every workspace.
7. Give a drawing more time. Put the playhead on it and press `Alt+Shift+ArrowRight` (**Animate > Hold longer**); `Alt+Shift+ArrowLeft` is **Animate > Hold shorter**. You can also drag the right edge of a cell.
   *You should see:* the cell grows a lighter hold bar, and every later drawing on the layer moves along with it.
8. To time several drawings at once, drag across their cells in the layer row to select them, then choose **Animate > Set on twos** (or **Animate > Set on ones**, **Animate > Set on threes**).
9. To leave a gap, put the playhead on a drawing and choose **Animate > Blank frame** (`Alt+B`). On a drawing's first frame it inserts one empty frame and pushes the rest later; inside a hold it ends the hold there and the empty part takes the rest of it.
10. Set the onion skin. `O` turns it on and off (**Animate > Toggle onion skin**). `Alt+=` and `Alt+-` show one more or one fewer drawing back. Drawings ahead have no key: use **Animate > Onion skin: one more ahead** or the buttons with tooltips **More ahead** and **Fewer ahead**. The red number in the toolbar is the count back, the green one the count ahead (up to 10 each way).
11. Mark the part you want to loop: put the playhead on the first frame and press `Alt+I` (**Animate > Set in mark**), then on the last frame press `Alt+O` (**Animate > Set out mark**). Turn on the **In–Out** button (tooltip **Play only between the in and out marks**).
12. Press `Space` to play and again to pause. `Alt+Shift+P` plays backwards.
    *You should see:* the drawings play in a loop between the marks. With **In–Out** on, `Home` and `End` jump to the in and out marks.

### Why it works / what to know
- **Cells.** Each layer row shows drawings as solid cells (outlined while still empty), holds as a lighter bar with a line through it, and empty frames as faint dots when zoomed in. Double-clicking an empty spot in a layer row makes a new drawing there.
- **Drawing on an empty frame** (for example after `ArrowRight`) also makes a new one-frame drawing, so you can skip `Alt+N` if you like. Drawing on a held frame adds to the held drawing by default. Both rules are set in the onion skin settings box (gear button, tooltip **Onion skin settings**) under **Draw on an empty frame** and **Draw on a held frame**.
- **New drawing on a drawing's first frame** inserts the new one-frame drawing after that drawing's hold and pushes later drawings. Inside a hold it cuts the hold and the new drawing takes the rest.
- **Hold edits ripple**: **Animate > Hold longer**, hold-edge drags and Set on ones / twos / threes move every later drawing on the layer, like TVPaint exposure edits. If cells are selected they act on the selection, otherwise on the drawing under the playhead.
- **Onion skin settings** (gear button): **First step** and **Last step** opacity (50% and 12.5% by default), tints (**Tint back / ahead**, red back and green ahead), **Step by** (**Drawings (skip holds)** by default, or Frames), **Scope** (**Current layer** by default, **Layers with onion on**, **All layers**), **Style** (**As rendered** or **Plain line**) and **Ghosts** (**Behind** or **In front**). Each step back or ahead can be switched off or given its own opacity. The half-circle button on a layer header (tooltip **Onion skin on this layer (scope: layers with onion on)**) only matters with the **Layers with onion on** scope.
- **Copy a frame to another frame.** Click a cell in the timeline (or just stand on a frame with no lines selected), press `Ctrl+C` (**Animate > Copy cells**), move to another frame and press `Ctrl+V` (**Animate > Paste cells at playhead**). The whole drawing is pasted there: every line in it, with the keys on those lines (transform keys, shape keys, keyed settings) moved along. Pasting onto an existing drawing replaces it. `Ctrl+X` cuts. Drag-select several cells to copy a run of drawings. If you selected lines in the view last, the same keys copy and paste those lines instead (**Edit > Copy strokes**); paste gives you whichever you copied last.
- **Play and stop** with `Space` (**View > Play / pause**). Holding Space and dragging still pans the view.
- **Flipping** goes to the previous or next drawing start on the active layer (or on any layer when the active one has none). The toolbar buttons for it (**Previous drawing**, **Next drawing**) show the keys of the workspace you are in in their tooltips: the up and down arrows in **Draw**, Alt+Left and Alt+Right in the others.
- **Playback**: **Loop mode** in the toolbar is **Loop**, **Ping-pong** or **Once**. **RT** (on by default) drops frames to keep real time and plays sound; off, every frame is shown. The frame rate and frame count fields (**Frame rate**, **Frame count**) are next to them.
- Onion skin, playback and the drawing rules are preferences kept in this browser, not in the file. The in and out marks are saved in the file.

### If it doesn't work
> - **The previous drawing is not visible behind the new one** — onion skin is off, or the count back is 0. Press `O`, or `Alt+=` to add a step back.
> - **I see ghosts of other layers, or none of them** — check **Scope** in the onion skin settings: the default shows the current layer only.
> - **The arrow keys step frames instead of drawings** — in **Draw** flipping is `ArrowUp` / `ArrowDown`; in the other workspaces it is `Alt+ArrowLeft` / `Alt+ArrowRight`.
> - **New drawing, Hold longer or Blank frame do nothing** — the active layer is locked. The status shows that the layer is locked; unlock it with the **Lock** button on its header.
> - **Playback ignores my marks** — the **In–Out** button is off. Turn it on, or use **Animate > Play in–out range only**.
> - **My drawing disappears on the next frame** — that is the one-frame default. See [Animate a line on](#page-tutorials-animate-a-line-on) for holds and persistent layers.

### Related
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Erasing](#page-tutorials-erasing)
- [Timeline panel](#page-reference-panels--panel-timeline)
- [Menus reference](#page-reference-menus--menu-animate)
- [Getting started](#page-getting-started)

<a id="page-tutorials-simple-mode"></a>

## Simple mode: just animation

*Source: docs/help/tutorials/simple-mode.md*

Switch off every dynamic feature at once and work like in a classic 2D animation package: draw frames, time them, key transforms and shapes, move cameras. Heavy scenes get fast again, and nothing is lost: switch it back off and every effect returns exactly as it was.

**Workspace:** any · **Time:** ~2 min

### Steps
1. Choose **View > Simple mode (animation only)** or press `Alt+M`.
   *You should see:* a check mark next to the menu item, a green **Simple mode** button at the left of the status strip, and a simpler interface: the Forces menu, the Forces, Fluid, Echo, Effects, Feedback trail, Drivers, Smear, Tween and Depth panels and the force, field paint, smear and tween pairs tools are gone.
2. Draw and animate as usual: **Brush**, eraser, select and edit tools, Looks, layers, drawings and holds in the **Timeline**, onion skin, the **Dope sheet** and **Curves** tabs, transform keys, shape keys, property keys, cameras and audio playback all work.
3. Play the animation (**View > Play / pause**).
   *You should see:* every frame shows its own drawing; lines are fully drawn; nothing wobbles, trails or blurs, so playback stays fast and the image cache can keep still strokes as pictures.
4. To get everything back, press `Alt+M` again, choose the menu item again, or click the **Simple mode** button in the status strip.
   *You should see:* forces, echoes, tweens, draw-on and the other effects exactly as before, and all the menus and panels back.

### Why it works / what to know
- **What it turns off:** forces of every kind and vector fields, fluid, smear deformation and bleed, echo copies, feedback trails, drivers and expressions (including audio-driven values), in-betweens between drawings (tween), depth effects (fog, depth colour, focus blur), accumulation passes, motion blur and the progressive viewport, draw-on (Animate On, group reveal: lines show fully drawn), moving grain (Flow, Boil and Loop show as Hold) and scrolling ribbon textures.
- **What it keeps:** drawings and holds, onion skin, Looks and brushes, the wet brush colour a line picked up, symmetry copies (they are part of the drawing), dashes, shape keys, keyed transforms, keyed properties and keyed cameras, morph targets, imported meshes, bakes and the image cache, audio playback, import and export.
- **Nothing is deleted.** Forces, echoes, drivers, tween settings and draw-on keys stay in the file, untouched; they are only skipped while simple mode is on. The keymap editor and the help still list every command.
- **It is saved with the file** (**Simple mode** in the project settings) and switching it is one undo step (**Edit > Undo**).
- **Renders follow it.** A sequence or video rendered in simple mode looks like the viewport: one pass, no motion blur, no effects. Switch it off before the final render if you want the effects.
- Shortcuts of hidden commands do nothing in simple mode (for example the tween key `Alt+T`). If a hidden tool was active, the **Brush** is selected.

### If it doesn't work
> - **An effect still shows** — it may be baked: echoes or tweens baked to drawings, or a smear baked to shape keys, are ordinary strokes and keys now. Undo the bake or delete the baked strokes.
> - **The Forces menu or a panel I need is missing** — simple mode is on. Look for the **Simple mode** button in the status strip and click it.
> - **My render has no motion blur** — simple mode turns it off for renders too. Press `Alt+M` and render again.

### Related
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Tweening between drawings](#page-tutorials-tweening)
- [Baking and the image cache](#page-tutorials-baking-and-cache)
- [Menus reference](#page-reference-menus--menu-view)

<a id="page-tutorials-tweening"></a>

## Tweening between drawings

*Source: docs/help/tutorials/tweening.md*

Draw two key drawings and let the app fill the frames between them. You will also time the motion through each key (the bouncing ball), fix which line goes to which, and make the in-betweens real drawings. At the end: morphing one stroke into another and blending N lines between two strokes.

**Workspace:** **Draw** (also **Animate**) · **Time:** ~10 min

### Steps: in-between two drawings
1. In the **Timeline**'s **Frames** tab, use a normal drawing layer (not a persistent layer; tweening does not work on those). Go to frame 0 and draw your drawing, stroke by stroke.
2. Go to a later frame, for example 12, and draw it again **in the same order**: stroke 1 first, then stroke 2, and so on. The order is how strokes are paired at first.
3. Turn the tween on with **Animate > Tween between drawings** (`Alt+T`), or the button Tween “Layer 1” (it shows your layer's name) in the **Tween** panel (right dock; shown in Draw and Animate). To tween only part of a layer, select those cells first.
   *You should see:* a yellow bar with ticks joining the key cells in the **Frames** tab.
4. Step through frames 1–11 (`ArrowRight`). They are filled in: stroke 1 moves to stroke 1, stroke 2 to stroke 2.
5. Edit a key drawing: the in-betweens follow. Drag a key cell in the **Frames** tab to retime the tween.

### Steps: timing through the keys (the bouncing ball)
1. Choose **Help > Bouncing ball tween** (or **Tween > Try: bouncing ball**). It makes a new layer with three keys: ground, top, ground.
2. Play it (`Space`). The ball follows a real arc with no extra keys: the ground keys are **Linear** (a sharp corner at full speed), the top key is **Smooth** (eases through, like the top of a bounce).
3. Go to the top key's frame. In the **Tween** panel, the key section shows its key type. Click **Linear** for the top key and play again: the ball now changes direction sharply at the top. Put it back to **Smooth**.
4. Key types: **Smooth** (default; eases through the key, and eases in / out at the first and last key), **Linear** (sharp corner at full speed), **Flat** (comes to a full stop), **Hold** (keeps this pose until the next key), **Custom** (set an **In** and **Out** speed: 0 = stop, 1 = smooth, 2 = twice as fast). **Animate > Cycle tween / shape key type** (`Alt+K`) cycles smooth / linear / flat / hold on the key at the playhead. You can also click a key cell for a small popover.

### Steps: fixing which line goes to which
1. Go to a frame inside a segment. In the **Tween** panel, the Pairs section ("Pairs (N paired)") lists the pairs.
2. Click **⇄ Pairs view** (or press `Alt+Y`, the **Tween pairs** tool). The two keys show over each other: first key blue, next key orange, with numbers. Dashed strokes and "?" have no partner.
3. Click a stroke, then its partner in the other key.
4. Or re-pair all at once: **Tween > By order**, **Tween > Nearest** (closest centres) or **Tween > Shape** (similar length and shape). Per pair you can flip the direction (auto / reversed / as drawn) or **Tween > Unpair**.

### Steps: making the in-betweens real
1. Drawing on an in-between frame first turns it into a key you can correct (a preference in the **Tween** panel).
2. **Animate > Make key from in-between** (or **Tween > Make key here**) does the same without drawing.
3. **Animate > Bake in-betweens to drawings** or **Animate > Bake in-betweens on twos** makes real drawings on every in-between frame (selected cells, or the whole layer); those segments switch off.
4. **Animate > Remove tween** removes the tween and keeps the key drawings.

### Morph one stroke into another
1. Select stroke A, then stroke B (or only A, then click B after the command).
2. Choose **Stroke > Morph to…** (`Ctrl+Alt+M`).
   *You should see:* A gets a **Morph** value (0 = A, 1 = B), keyed from 0 to 1 over 12 frames. B is hidden (the **Tween** panel sets whether B is hidden, deleted or kept).
3. Edit the Morph value in the **Dope sheet**, the **Curves** tab or the **Inspector**. **Stroke > Add morph target** adds more shapes; **Stroke > Clear morph** removes them.

### Blend strokes: N lines between two strokes
1. Select two strokes and choose **Stroke > Blend strokes…** (`Ctrl+Alt+B`).
2. Set the count and spacing (even, ease, custom curve), whether channels (width, colour…) blend or keep A's, and where the results go (**In the same drawing** or **One per frame after A's drawing**); optionally group them. Click **Tween > Blend**.
   *You should see:* new ordinary strokes stepping from A to B. They have no pen recording, so Re-run dynamics does nothing on them.

### Why it works / what to know
- The key drawings stay ordinary drawings. Pairs are remembered by stroke, so reordering strokes later does not change them.
- Segment options in the **Tween** panel (for the segment at the current frame): a **Timing (progress → pose)** curve with presets (ease in / out / in-out, overshoot, bounce, steps), on / off for that segment, and **⌒ Arc** to move along circular arcs about a pivot you click in the viewport.
- Layer options: **Missing partner** (fade, grow / shrink, draw on / off) for strokes without a partner, **Stepping** (on ones to on fours), **Different Looks** (switch at 50% or blend) and **match corners**.
- Tweening was added at the time this help was written. It is described from its code and its developer's notes and has not been checked by hand in the running app (not verified).

### If it doesn't work
> - **Nothing is filled in between.** — The tween is off, or the layer is a persistent layer, or there is only one key drawing. Check **Animate > Tween between drawings** and draw a second drawing later on the same layer.
> - **Lines swap or cross over during the in-between.** — They were paired by drawing order and you drew them in another order. Open **⇄ Pairs view** and re-pair, or use **Tween > Nearest** or **Tween > Shape**.
> - **A line flips direction halfway.** — The pair's direction is wrong. Cycle it (auto / reversed / as drawn) in the pairs list.
> - **A stroke fades in or grows from a point.** — It has no partner in the other key; **Missing partner** decides what happens.
> - **The ball stops at the top.** — The top key is **Flat** or **Hold**. Set it to **Smooth**.

### Related
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Tween panel](#page-reference-panels--panel-tween)
- [Animate menu](#page-reference-menus--menu-animate)

<a id="page-tutorials-shape-keys"></a>

## Shape keys: keyframe the points of a line

*Source: docs/help/tutorials/shape-keys.md*

Key a stroke's own shape over time: drag its points at one frame, drag them again at another, and the line moves between the poses. No duplicate strokes, no morph targets.

**Workspace:** **Edit** (also **Animate**) · **Time:** ~5 min

### Steps
1. Draw a line, then give its drawing room to move: in the **Timeline**'s **Frames** tab, hold the drawing for 30 frames or so (a persistent layer works too).
2. Pick the **Edit strokes and points** tool (`T`) and select the line. Go to frame 0 and choose **Animate > Key shape** (`Alt+S`). The same command is **Stroke > Key shape** and the Key shape button in the Shape keys section of the **Edit** panel.
   *You should see:* a **Shape** row with one key in the **Dope sheet**.
3. Go to frame 12. Switch to point level (`F8`), select two points and drag them.
   *You should see:* the line changes at once, and the Shape keys section says "changed, not keyed". Like any keyable value, this edit is pending: change frame and it is thrown away.
4. Choose **Animate > Key shape** (`Alt+S`) again. Now step through frames 1–11: the points travel from the first pose to the second, and the point handles sit on the in-between shape. Dragging a point at an in-between frame starts from what you see.
5. Turn on **Auto key** (in the **Dope sheet** toolbar) and drag a point at frame 6: a third key appears there by itself. Editing on a key's own frame always edits that key.

### Timing and key types
- Each key has a type, as in [Tweening](#page-tutorials-tweening): **Smooth**, **Linear**, **Flat**, **Hold** or **Custom**. Pick it in the key list of the Shape keys section, or press `Alt+K` (**Animate > Cycle tween / shape key type**) on a key's frame (or with shape keys selected in the dope sheet).
- Between two keys a timing curve (the CurveEditor under the key list, for the segment under the playhead) remaps the progress, with the same presets as tween segments.
- Move, scale, copy, paste and delete shape keys in the **Dope sheet** like any key: moving a key moves that pose in time.
- The **Curves** tab graphs the **timing** of the Shape row (a key holds a whole shape, not a number): up the side is the key number (first key at 0, the next at 1, …), across is time, and the curve shows how fast the line travels from pose to pose, with the key types and timing curves applied. Drag a key sideways to retime it (up and down does nothing), Delete removes it, and the toolbar's shape key type list sets Smooth, Linear, Flat, Hold or Custom for the selected keys (the key's colour shows its type). Select a key between two others and drag its handle: steeper makes it Custom with a higher speed through that pose, flatter slows it down. The first and last keys have no handles (their speed comes from their type).

### Options
- **Include width/colour curves** (on by default): keys also store the width and other line curves and the base colour, so a width-handle drag or a Line Curves edit is keyed too. Off: keys store only the points; width and colour edits change the stroke itself.
- **Key selected points only**: at point level, with only some points selected, Key shape makes a *partial* key that pins just those points; the other points keep following the keys around it. A stroke's first key is always whole.
- Keys may have different point counts (insert or delete points on one key): the points are matched along the line, so the other keys are not disturbed.

### Good to know
- Before the first key and after the last, the shape holds. Onion skin ghosts (stepping by frames) show the shape at the neighbouring frames, and motion blur sees the motion.
- **Animate > Remove shape keys** deletes all of them; the line keeps the shape it shows at the current frame. Deleting the last key in the dope sheet instead returns the line to its own, unkeyed shape.
- Shape keys work with "Morph to…" (the morph blends from the keyed shape) and inside a tweened layer (the tween blends the key drawings' strokes as they are at that frame).
- Cut and join refuse lines that have shape keys: remove them first.

<a id="page-tutorials-pressure-and-width"></a>

## Pressure and width

*Source: docs/help/tutorials/pressure-and-width.md*

Set how pen pressure and speed shape your lines, calibrate the pen to your hand, and fix a line's width after you have drawn it.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. In the **Draw** workspace open the **Brush** panel (right dock). Under **Brush > Pen**, set **Brush > Width**. This is the full width in units; the default is 10. While drawing, `[` and `]` (**Stroke > Smaller brush** / **Stroke > Larger brush**) make the brush about 10% smaller or larger per press; hold the key to keep going. The status strip shows the new width and a ring the size of the brush flashes on the canvas.
2. Scroll down to **Brush > Dynamics (rows: outputs, columns: inputs)**. Rows are what changes (Width, Opacity, Scatter and so on); columns are what drives it, shortened: **Brush > Prs** is pressure, **Brush > Spd** is speed. A lit cell is on.
   *You should see:* two cells on by default: pressure to Width, and speed to Scatter.
3. Click the cell in the Width row, **Brush > Prs** column. The first click selects a cell (and turns it on if it was off); a second click on the selected cell turns it on or off.
   *You should see:* a response curve under the grid, with a marker that follows your pen pressure while you draw.
4. Shape the curve. Left is light pressure, right is full pressure. Set **Brush > Min** and **Brush > Max**: the curve's 0 to 1 is mapped to that range. For pressure to Width the defaults are 0.15 and 1, so the lightest touch draws at 15% of the brush width. **Brush > Combine** says how this cell mixes with the base value and other cells on the same row (multiply for Width).
5. Draw a few lines, light and heavy, to test.
6. If your light strokes are too thin or you cannot reach full width, calibrate the pen: choose **Edit > Preferences: pen and tablet**. It opens the **Pen prefs** tab.
7. Click **Pen prefs > Start test**. Draw a few strokes in the pad pressing as lightly as you normally would, click **Pen prefs > Next**, then draw pressing as hard as you comfortably would, and click **Pen prefs > Finish**.
   *You should see:* the **Pen prefs > Pressure calibration (all brushes)** curve changes. **Pen prefs > Reset to linear** puts it back.
8. Now fix one line after drawing it. Select it with **Select stroke** (`V`) and open the **Line Curves** panel (bottom dock).
   *You should see:* the line unrolled left to right at the top, and a lane for Width and one for Opacity under it. **Line Curves > All lanes** shows every channel.
9. Edit the Width lane: drag its keys like any curve, or click the pencil button (tooltip **Line Curves > Freehand: draw a section**) and draw over the lane to replace that part. The small buttons beside the lane smooth, scale (**Line Curves > Scale x1.1**, **Line Curves > Scale x0.9**), offset, flip (**Line Curves > Flip along the line**) or invert (**Line Curves > Invert values**) the curve.
10. Changed the brush dynamics and want an old line redone with them? Select it and click **Line Curves > Re-run dynamics**, or choose **Stroke > Re-run dynamics on selection**.
    *You should see:* the width rebuilt from what your pen did when you drew the line, through the current grid. Edits you made by hand in the lanes stay on top as an offset.

### Why it works / what to know
- **The brush records your hand.** With **Brush > Keep raw** on (the default), each line keeps the raw pen samples: position, pressure, tilt, twist and time. Re-run dynamics and the Restore raw mode of Resample use them. Lines drawn with Keep raw off cannot be re-run.
- **Channels live along the line.** Width, opacity and the other outputs are stored as curves from the start (0) to the end (1) of the line. Reshaping or resampling the line keeps them.
- **Speed** is measured against **Brush > Speed max** (3000 units per second counts as full speed). The default speed to Scatter cell adds up to 6 units of scatter on fast strokes.
- **Mouse**: a mouse has no pressure; **Brush > Mouse pressure** (0.5) is used instead. The calibration curve applies to the pen only.
- **Smoothing**: **Brush > Pressure smoothing** (0 by default) evens out jittery pressure; **Brush > Stabiliser** smooths the path. Both are browser preferences.
- **Edits apply to every selected line.** With several lines selected the Line Curves panel shows the first one, and each edit is applied to all of them along their own length. Copy and Paste in that panel copy all channel curves from one line to others.
- You can also drag a line's width directly: with the **Edit strokes and points** tool at point level, green diamond handles beside the points set the width there.
- **Not verified:** pressure, tilt and palm rejection have never been tested with a real pen tablet; all tests used synthetic pen events. Report anything that feels wrong.

### If it doesn't work
> - **All my lines have the same width** — the pressure to Width cell is off, or you are drawing with a mouse. Click the cell twice to turn it on; with a mouse set **Brush > Mouse pressure**.
> - **Light strokes come out too thick** — lower the left end of the response curve, or lower **Brush > Min**. Or calibrate with **Pen prefs > Start test**.
> - **Re-run dynamics does nothing** — the line has no raw recording (drawn with **Brush > Keep raw** off, or made by a tool). The Line Curves button says **Re-run dynamics needs strokes with a raw recording.**; the menu item skips such lines silently.
> - **The Line Curves panel is empty** — no stroke is selected; it shows **Select a stroke to edit its channel curves along its length.**
> - **I cannot find the Brush or Line Curves panel** — they are in the **Draw** and **Edit** workspaces only.

### Related
- [Resample and smooth a line](#page-tutorials-resample-and-smooth)
- [Brush library](#page-tutorials-brush-library)
- [Looks](#page-tutorials-looks)
- [Brush panel](#page-reference-panels--panel-brush)
- [Line Curves panel](#page-reference-panels--panel-lineCurves)
- [Troubleshooting](#page-troubleshooting)

<a id="page-tutorials-resample-and-smooth"></a>

## Resample and smooth a line

*Source: docs/help/tutorials/resample-and-smooth.md*

Change how many points a line has, or smooth it, without losing the shape your hand made. The Resample section of the Edit panel shows a live preview and tells you how far the result strays from what you drew.

**Workspace:** **Draw** · **Time:** ~5 min

### Steps
1. Draw a line with the **Brush** (`B`). Draw a wobbly one so you can see the effect.
2. Select it with **Select stroke** (`V`).
3. Open the **Edit** panel (right dock; it is in the **Draw** and **Edit** workspaces) and scroll to **Edit > Resample**.
4. Leave **Edit > Mode** on **Edit > Reduce** (the default) and click **Edit > Preview**.
   *You should see:* the line redrawn with the result, and a line of text such as "180 → 23 points · max deviation 0.41 u": the point count before and after, and the largest distance, in units, between the result and your original pen path.
5. Change **Edit > Reduce** (0 to 1, default 0.5). 0 keeps every raw point; 1 keeps very few. Watch the max deviation: while it stays small next to the line's width, the line still looks like yours.
6. If sharp turns get rounded off, lower **Edit > Corner angle** (default 60°). Turns sharper than this stay corners.
7. Click **Edit > Apply** to keep the result, or **Edit > Cancel** to go back. The whole preview is one undo step.
   *You should see:* with the **Edit strokes and points** tool at point level (`F8`), the new, smaller set of points.
8. To smooth instead, set **Edit > Mode** to **Edit > Smooth**, click **Edit > Preview**, and set **Edit > Strength** (default 0.5) and **Edit > Iterations** (default 2). Keep **Edit > Pin ends** on so the ends stay where you put them. Then **Edit > Apply**.

### Why it works / what to know
The modes, and what each one starts from:

| Mode | What it does | Works from |
|---|---|---|
| **Edit > Reduce** | Refits a smooth curve with as few points as the tolerance allows. Tolerance grows from 0.02 units (Reduce 0) to 8% of the line's length (Reduce 1). | The raw pen recording |
| **Edit > Smooth** | Averages each point with its neighbours. The point count does not change. | The current line |
| **Edit > Even** | Spreads points at equal distances. **Edit > Points** sets the count (0 keeps the current count); **Edit > Spacing** in units overrides the count when above 0. | The current line |
| **Edit > Adaptive** | Same count, but more points where the line bends and fewer on straight parts. | The current line |
| **Edit > By time** | One point per **Edit > Every** milliseconds of your gesture (default 50 ms), so the rhythm of the hand is kept. | The raw pen recording |
| **Edit > Restore raw** | A point at every raw sample: back to exactly what you drew. | The raw pen recording |

- **Faithful by design.** Reduce always refits from the raw recording, not from the last result, so you can reduce, apply, and reduce again to a different amount without the shape drifting. Smooth, Even and Adaptive work on the line as it is now, so repeating them does add up.
- **Max deviation** is measured against the raw recording (or against the line before the change, if it has no recording). It is the number to watch when you want the line to stay faithful.
- **Width and other channels are kept.** They are stored along the length of the line, so changing the points does not change the width curve (**Channel curves live on arc length and are kept. Restore uses the raw recording.**).
- **At pen-up** the brush already fits the line with **Brush > Fit tolerance** (0.5 screen pixels by default) and **Brush > Corner angle** (60°) from the **Brush** panel. Lower Fit tolerance keeps more points when drawing; Resample changes them afterwards.
- Lines drawn with **Brush > Keep raw** off have no recording. Reduce then fits a dense sampling of the current line, and By time and Restore raw leave the line as it is.
- Leaving the panel while a preview is running cancels it.
- For a curve with very few, very smooth controls, the Curve type buttons above offer **Edit > Smooth NURBS** (**Refit to a smooth NURBS with fewer controls**).

### If it doesn't work
> - **Preview is greyed out** — no stroke is selected. Select the line with **Select stroke** (`V`) first.
> - **Corners got rounded** — lower **Edit > Corner angle**, or use a smaller **Edit > Reduce**.
> - **Smooth shrank my curl or pulled the ends** — fewer **Edit > Iterations**, lower **Edit > Strength**, and turn on **Edit > Pin ends**. Or use Reduce, which stays close to the pen path.
> - **By time or Restore raw changed nothing** — the line has no raw recording (see **Brush > Keep raw**).
> - **My preview disappeared** — switching to another panel cancels a running preview. Click **Edit > Preview** again.

### Related
- [Pressure and width](#page-tutorials-pressure-and-width)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Edit panel](#page-reference-panels--panel-edit)
- [Glossary](#page-reference-glossary)

<a id="page-tutorials-select-move-transform"></a>

## Select, move and transform

*Source: docs/help/tutorials/select-move-transform.md*

Learn which selection and transform tool does what, which ones can drag a box, and how to work on single points with soft selection.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. Draw three or four lines with the **Brush** (`B`).
2. Pick **Select stroke** (`V`). Click a line to select it. Shift+click adds a line, Ctrl+click removes one.
3. Still with **Select stroke**, press on empty canvas and drag a box over two lines.
   *You should see:* a dashed blue box; every line the box touches is selected when you let go (Shift adds to the selection, Ctrl removes, and the box turns red). A click on empty canvas without dragging clears the selection.
4. Press on one of the selected lines and drag.
   *You should see:* the whole selection moves with the pen, as one undo step.
5. Pick **Move** (`W`).
   *You should see:* the manipulator at the centre of the selection. Drag an arrow to move along one axis, or the centre square to move freely. Ctrl snaps, Shift constrains, middle-drag repeats the last axis, Escape cancels a drag.
6. Try **Rotate** (`E`) and **Universal manipulator** (`Y`) the same way. **Scale** is `R` in the **Edit**, **Animate** and **Render** workspaces; in **Draw** the R key is **Rotate view** (`R`), so pick Scale from the toolbar there.
7. Hold D and drag the manipulator's move handles: they now move the pivot without moving the lines, and rotation and scale turn around the new pivot. **Transform > Edit pivot (D)** in the **Transform** panel does the same as holding D.
8. Make the manipulator easier to grab with **View > Manipulator: bigger** (`Ctrl+Shift+=`) or **View > Manipulator: smaller** (`Ctrl+Shift+-`). **View > Manipulator: next axis space** (`Alt+W`) cycles the axis directions.
9. Now edit points. Pick **Edit strokes and points** (`T`), click a line, and press `F8` (**Select > Toggle stroke / point level**).
   *You should see:* square handles on the line's points. Selected points are yellow.
10. Drag a box (or a lasso, see below) around some points, then drag one of them: all selected points move. Double-click a line to select all of its points.
11. Press `Ctrl+=` (**Select > Grow point selection**) and `Ctrl+-` (**Select > Shrink point selection**) to grow or shrink the point selection along the line. `Ctrl+I` inverts it, `Ctrl+Shift+A` selects all points.
12. Turn on soft selection with `Shift+B` (**Select > Soft selection on / off**) and drag a point again.
    *You should see:* nearby points follow with less and less strength, shown in orange. Set the reach with **Edit > Radius** in the **Edit** panel.
13. For exact values, use the **Transform** panel: **Transform > Translate**, **Transform > Rotate** and **Transform > Scale** of the first selected object, plus **Transform > Freeze** and **Transform > Reset**.

### Key a line's transform
1. Hold the line's drawing for 30 frames or so (in the **Timeline**'s **Frames** tab), select the line, go to frame 0 and click the key button (◇) beside **Transform > Translate** in the **Transform** panel. In **Edit** and **Animate**, `S` (**Animate > Key transform**) keys position, rotation and scale at once.
2. Go to frame 24 and move the line with **Move** (`W`) or type a value. Between keys (or after the last one) the move is *pending*: you see it, the key button is tinted, and changing frame throws it away. Click the key button to keep it. With **Auto key** on, the move makes the key by itself.
3. Go to frame 12 and click the key button without changing anything: the new key holds exactly the position shown there, so the motion stays where it was (the key is smooth, so the speed around it evens out a little). Move the line and key again: it now passes through the new position.
4. On a frame that already has a key, moving the line (or typing) changes that key directly.
5. Open the **Curves** tab of the **Timeline**: the line's Position X / Y / Z curves show with their keys, framed to fit. Drag keys, their handles, or change their tangents there; `A` (on the curve area) frames everything again.

**Transform > Reset** on a keyed line resets the transform at the current frame like any keyed edit (pending, or the key on a key frame). **Transform > Freeze** is off while the transform is keyed: remove the keys first (freezing would bake one frame's transform into every frame).

### Why it works / what to know
Which tool does what:

| Tool | Key in Draw / other workspaces | Click | Drag on empty canvas | Drag a selected line |
|---|---|---|---|---|
| **Select stroke** | `V` / `V` | Selects a line | Box select | Moves the selection |
| **Select only** | `Q` / `Q` | Selects a line or a scene object's locator (camera, group) | Nothing (no box) | Nothing |
| **Move**, **Rotate**, **Universal manipulator** | `W`, `E`, `Y` (same in both) | Selects a line or locator | Nothing (no box) | Moves the selection; handles move, rotate or scale |
| **Scale** | none / `R` | Selects | Nothing (no box) | Moves; handles scale |
| **Edit strokes and points** | `T` / `T` | Selects a line or a point | Box or lasso select | Moves lines or points |

- **Only two tools drag a box:** **Select stroke** and **Edit strokes and points**. Only the Edit tool can lasso: set **Edit > Marquee** to **Edit > Lasso** in the **Edit** panel (default **Edit > Box**). The box selects lines it touches, on the current frame only.
- **Two ways to transform.** Move, Rotate, Scale and Universal change the line's transform (the line keeps its points and gets a position, rotation and scale on top, which you can key). The Edit tool bakes the change into the points themselves. Both use the same manipulator.
- **Inside the Edit tool, W, E, R and Y switch its manipulator** (move, rotate, scale, universal) instead of switching tools; the **Edit > Manipulator** list in the **Edit** panel does the same. D + click sets its pivot; **Edit > Pivot** shows **Edit > selection centre** or **Edit > custom (D + click)** with a **Edit > Reset** button.
- **Point level** (`F8`, or **Edit > Level**: **Edit > Strokes** / **Edit > Points** in the Edit panel) works on the selected lines' points. Bezier handles show for selected points (**Edit > Handles** > **Edit > Show**); green diamonds beside the points set the line's width there.
- **Soft selection**: **Edit > Radius** defaults to 60 units, measured **Edit > Along stroke** (default) or **Edit > In space**; a **Edit > Falloff** curve appears while it is on.
- **Manipulator settings** live in the **Transform** panel (all workspaces): **Transform > Axis space** (Object by default, then Parent, World, View, Surface), **Transform > Size**, **Transform > Snap move** (10), **Transform > Snap rotate** (15 degrees), **Transform > Snap scale** (0.1). Snapping is applied while you hold Ctrl.
- **Edit > Select all strokes in frame** (`Ctrl+A`) and **Edit > Deselect** (`Escape`) work with any tool. `F` frames the selection in the view, `A` frames everything.
- The Edit panel's button **Edit > Use the Edit tool (A)** names the old key: A is Frame all now, and the Edit tool is `T`.
- Lines are picked within about 10 pixels, so thin particle lines are easy to hit. Clicking a symmetry copy selects its original.

### If it doesn't work
> - **Dragging on empty canvas does nothing** — you are on **Select only**, **Move**, **Rotate**, **Scale** or **Universal manipulator**; they have no box. Use **Select stroke** (`V`) or **Edit strokes and points** (`T`).
> - **R rotates the canvas instead of scaling** — in **Draw**, R is **Rotate view**. Pick **Scale** from the toolbar or use the **Edit** workspace. **View > Reset view rotation** (`Shift+R`) straightens the view.
> - **W does not switch to the Move tool** — the Edit tool is active and W changes its manipulator. Press `V` first, or pick the tool from the toolbar.
> - **No point handles show** — select the line first, then press `F8` with the Edit tool.
> - **A line on another frame was not selected by the box** — box and click selection only see lines shown on the current frame.
> - **The manipulator is too small to grab with the pen** — `Ctrl+Shift+=` a few times.

### Related
- [Resample and smooth a line](#page-tutorials-resample-and-smooth)
- [Symmetry](#page-tutorials-symmetry)
- [Cameras](#page-tutorials-cameras)
- [Tools reference](#page-reference-tools--tool-select)
- [Transform panel](#page-reference-panels--panel-transform)
- [Edit panel](#page-reference-panels--panel-edit)

<a id="page-tutorials-erasing"></a>

## Erasing

*Source: docs/help/tutorials/erasing.md*

Use the Eraser in its three modes: remove whole lines, cut pieces out of lines, or fade them softly. Lines here are vector strokes, so erasing changes strokes, not pixels.

**Workspace:** **Draw** · **Time:** ~5 min

### Steps
1. Draw a few crossing lines with the **Brush** (`B`).
2. Pick the **Eraser** (`K`) and open the **Tool** panel (right dock).
   *You should see:* the eraser options: **Tool > Mode**, **Tool > Size** and **Tool > Active layer only**. The cursor is a circle the size of the eraser.
3. With **Tool > Mode** on **Tool > Whole stroke** (the default), drag across one line.
   *You should see:* every line the circle touches disappears completely.
4. Undo with `Ctrl+Z`. One drag is one undo step, however many lines it touched.
5. Set **Tool > Mode** to **Tool > Cut**, or press `Shift+K` (**Stroke > Eraser mode: next**) to cycle the modes. Drag across the middle of a line.
   *You should see:* only the part under the circle is removed. The line becomes two lines, and each half keeps its width and colour along its length.
6. Set **Tool > Mode** to **Tool > Soft (opacity)**. Two more settings appear: **Tool > Strength** (default 0.5) and **Tool > Hardness** (default 0.4). Brush over the end of a line.
   *You should see:* that part of the line fades instead of going away. The cursor circle is dashed in this mode.
7. Change **Tool > Size** to make the circle bigger or smaller, or press `[` / `]` while the eraser is active. The default is 16, in screen pixels, so the eraser feels the same at any zoom.
8. Switch back to the **Brush** and turn your pen over. The pen's eraser end erases with the same settings while the Brush is active; the **Tool** panel shows the eraser options while the Brush is the current tool.

### Why it works / what to know
- **What the eraser can reach:** lines shown on the current frame, on visible and unlocked layers, that are themselves visible and unlocked. With **Tool > Active layer only** on (the default) only the active layer is touched. A drawing held over several frames is one drawing, so erasing on any of its frames changes all of them.
- **Whole stroke** removes any line whose outline the circle touches.
- **Cut** splits the line where the circle covered it and removes the covered part. If nothing is left, the line is removed. The width, opacity and other channel curves are kept on both pieces.
- **Soft (opacity)** lowers the line's opacity curve where you brush. A line with no opacity curve gets one. Strength is how much each pass takes away; Hardness is how sharp the edge of the faded area is.
- **Undo:** each drag is one undo step for all modes. A drag that touched nothing adds no step.
- The mode, size and other eraser settings are preferences of this browser, not saved in the file.
- To delete selected lines without the eraser, use **Edit > Delete selected** (`Delete`). At point level of the **Edit strokes and points** tool, `Delete` removes the selected points instead.
- The three modes were each checked once with synthetic pen events. The pen's eraser end has not been tested on a real tablet (not verified).

### If it doesn't work
> - **The eraser does nothing** — the line is on another layer and **Tool > Active layer only** is on, or the layer is locked or hidden. Click the line's layer in the **Frames** tab of the **Timeline** to make it active, or turn the option off.
> - **The whole line vanished when I wanted to cut it** — the mode is **Tool > Whole stroke**. Undo, then press `Shift+K` until the status shows the mode you want.
> - **I cannot find the Eraser or its options** — the Eraser tool and the **Tool** panel are only in the **Draw** and **Edit** workspaces.
> - **Soft erasing has no visible effect** — raise **Tool > Strength**, or brush over the same place again.
> - **The pen's eraser end draws instead of erasing** — it only erases while the Brush is the active tool. Real tablets have not been tested (not verified); use the **Eraser** tool (`K`) instead.

### Related
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Tools reference](#page-reference-tools--tool-eraser)
- [Tool panel](#page-reference-panels--panel-toolOptions)

<a id="page-tutorials-symmetry"></a>

## Symmetry

*Source: docs/help/tutorials/symmetry.md*

Draw with live mirror and radial symmetry, stack effects, add symmetry to lines you already drew, and turn the copies into real lines when you want to edit them one by one.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. In the **Draw** workspace open the **Symmetry** panel (right dock; it is also in **Edit**).
2. Tick **Symmetry > Symmetry on for new strokes** under **Symmetry > Live symmetry**, or press `Shift+S` (**Stroke > Live symmetry on / off**).
   *You should see:* the live stack. By default it holds one **Symmetry > Mirror** effect, **Symmetry > Across** **Symmetry > X (left/right)**, and the count line reads "2 instances".
3. Draw a line with the **Brush** (`B`) on one side.
   *You should see:* the mirrored copy appears on the other side while you draw, not just at pen-up. Drawing plus symmetry is one undo step.
4. Under the live stack, click the plus button for **Symmetry > Radial** to add a radial effect. Set **Symmetry > Count** to 6 (the default) and leave **Symmetry > Axis** on **Symmetry > Z (on the page)**.
   *You should see:* the count line now reads "12 instances": stacked effects multiply (2 for the mirror x 6 for the radial).
5. Draw again. Each new line gets the whole stack. Use the arrow buttons (**Symmetry > Move up**, **Symmetry > Move down**) to change the order, the tick box on each effect (**Symmetry > On / off**) to switch one off, and **Symmetry > Remove effect** to delete it.
6. Turn live symmetry off (`Shift+S`). Select one of the lines you drew with **Select stroke** (`V`).
   *You should see:* that line's own stack under **Symmetry > Selection**. Edit it there: changes apply to this line only.
7. Now add symmetry to a line drawn without it. Draw a half shape that ends on the mirror line (the vertical line through the surface centre), select it, and look at the **Symmetry > Symmetrize** section: Mirror across X, **Symmetry > Source side** **Symmetry > Keep everything**, **Symmetry > Weld at axis** on with **Symmetry > Smooth join**, **Symmetry > Weld distance** 6 units.
8. Click **Symmetry > Symmetrize** (or **Stroke > Symmetrize**, which uses the same settings).
   *You should see:* a line whose end lies within the weld distance of the mirror line is joined with its reflection into one real line. A line that does not touch the axis gets a live mirror effect instead.
9. To edit copies one by one, select the line and click **Symmetry > Make real** (**Stroke > Make symmetry real**).
   *You should see:* the copies become separate lines in a new group named **Symmetry copies**, and the line loses its own symmetry stack.
10. To take symmetry off a line or group and keep only the original, click **Symmetry > Remove** (**Stroke > Remove symmetry**).

### Why it works / what to know
- **Copies are live.** A symmetry effect stores only the rule; the copies are recomputed every frame from the original. Editing, moving or animating the original updates them. Clicking a copy in the view selects its original.
- **Mirror** options for **Symmetry > Across**: **Symmetry > X (left/right)**, **Symmetry > Y (top/bottom)**, **Symmetry > X and Y** (4 instances), **Symmetry > Z (depth)**, or **Symmetry > Plane** with its own **Symmetry > Normal**.
- **Radial** options: **Symmetry > Count** (1 to 128; a fractional count fades the last copy in and can be keyed), **Symmetry > Axis** (**Symmetry > Z (on the page)**, X, Y or **Symmetry > Custom** with a **Symmetry > Direction**), **Symmetry > Arc** (360° by default) and **Symmetry > Mirror each**. A line with its own reveal shape curve does not fade its last copy.
- **Where the centre is**: **Symmetry > Frame** is **Symmetry > Surface centre** by default. **Symmetry > New frame** adds a symmetry frame at the surface centre and selects it; move or rotate it with **Move** (`W`) or **Rotate** (`E`) and the copies follow. A group or a surface can be the frame too.
- **Stacking**: a line's own effects apply first, then its group's. **Symmetry > Make real** bakes only the line's own stack; group stacks stay live.
- **Limit**: more than 4,096 instances for one line shows the count in red, and the extra copies are dropped.
- **Symmetrize options**: **Symmetry > Source side** **Symmetry > Positive side** or **Symmetry > Negative side** first cuts away the part of the line on the other side. For a radial effect, **Symmetry > One wedge only** keeps only the part inside one wedge (centred on the frame's up direction) before repeating it. A welded line gets no effect, because it already contains its reflection.
- **Variation** per effect: **Symmetry > Seed** gives each copy its own random seed. **Symmetry > Draw-on delay** makes each copy start drawing on that many frames after the previous one; it needs draw-on keys, for example from **Animate > Animate On…**.
- **Known gaps (partial):** **Symmetry > Hue shift** is stored but not drawn yet: every copy has the same colour. The **Symmetry > Forces** switch (**Symmetry > Before symmetry** / **Symmetry > After symmetry**) is not honoured by forces yet.
- The live toggle, the live stack and the Symmetrize settings are kept in this browser. The effects on lines are saved in the file.

### If it doesn't work
> - **No copies appear while drawing** — live symmetry is off, or every effect in the live stack is switched off. Press `Shift+S` and check the tick boxes.
> - **The mirror is in the wrong place** — the effect's **Symmetry > Frame** is the surface centre. Make a **Symmetry > New frame** and move it with **Move** (`W`).
> - **Symmetrize made a line with no copies** — the line ended on the axis and was welded into one real line. Turn off **Symmetry > Weld at axis** to get a live mirror instead.
> - **Make real is greyed out** — the selected line has no symmetry of its own (its copies may come from its group).
> - **The axis lines are in the way** — **View > Show symmetry axes** hides them; **View > Show working objects** (`Alt+G`) hides every working object at once. The symmetry still works.
> - **Hue shift does nothing** — not drawn yet (known gap).
> - **Copies do not react to forces the way the Forces switch says** — not honoured yet (known gap).

### Related
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Forces and noise](#page-tutorials-forces-noise)
- [Symmetry panel](#page-reference-panels--panel-symmetry)
- [Menus reference](#page-reference-menus--menu-stroke)

<a id="page-tutorials-fills"></a>

## Fills

*Source: docs/help/tutorials/fills.md*

Fill closed shapes with a colour, an image texture or scattered particles. A fill is drawn from the strokes around it, so it moves and changes shape when they do. Inner strokes can cut holes, and a shape inside a hole is filled again.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. In the **Draw** workspace draw a large closed shape with the **Brush** (`B`), then a smaller shape inside it. A line that does not close is closed with a straight line between its ends.
2. Pick the **Fill** tool (`G`) and click between the two shapes.
   *You should see:* the big shape is filled in the current ink colour and the small one stays empty: with **Fill > Fill tool leaves enclosed strokes empty** on (the default), strokes inside the clicked outline become holes. The status line says "Filled with 1 hole".
3. Click inside the small shape with the same tool.
   *You should see:* clicking an existing fill selects it instead of filling again. Hold Shift while clicking a fill to give it the current ink colour and the Fill Look chosen in the panel.
4. Open the **Fill** panel (right dock). With the fill selected you see its **Draw** and **Rule** settings, the list of **Fill > Outlines** (the first is the outline, the rest are holes or contours) and its Look.
5. Select the **Edit strokes and points** tool and move a point of the big outline.
   *You should see:* the fill follows the edit at once. Keyed transforms, shape keys, tweens and forces such as Noise move the fill the same way, because it is rebuilt from the outlines every frame.
6. Now make a fill by selection instead: select one or more strokes with **Select stroke** (`V`) and choose **Stroke > Fill selection** (`Ctrl+Shift+F`).
   *You should see:* one fill from all the selected strokes; the inner ones become holes. The fill is drawn just below its first outline.
7. To add a hole later, select the fill (or one of its outlines) together with the new stroke and choose **Stroke > Add selection to fill as hole** (`Alt+H`). To take a stroke out again, select it and choose **Stroke > Remove from fill** (or click x next to it under **Fill > Outlines**).
8. Change the look: click **Fill > New texture Look** or **Fill > New particle Look**, then pick it in **Fill > Fill Look** under the selected fill. Set **Fill with** to **Solid colour**, **Image texture** or **Scattered particles**.
   *You should see:* for a texture, pick an image in **Texture** and adjust **Tile size**, **Rotation**, **Offset X** and **Offset Y**. For particles, set **Density** (dots per 10 x 10 units), **Dot size**, **Position jitter** and **Boil**.
9. To fill every new line as you draw, tick **Fill > Fill new brush strokes as I draw** and draw with the **Brush**.
10. To delete a fill and keep its outlines, select it and choose **Stroke > Remove fill** (or press Delete). Undo brings it back.

### Why it works / what to know
- **A fill is a stroke without points of its own.** It names its outline strokes, lives in a drawing like any stroke (its layer and frames), appears in the outliner and can be selected, copied, deleted and undone. Copying a fill together with its outlines makes the copy use the copied outlines.
- **Holes use the even-odd rule** by default: each outline you cross switches between inside and outside, so a shape inside a hole is filled again. **Rule** **Non-zero (by direction)** fills by the direction the lines were drawn in instead.
- **Draw order**: **Draw** **Below its first outline** (default) or **Above its outlines**. The default for new fills is **Fill > Draw** in the panel.
- **Fill Looks** are ordinary Looks holding fill styles (**Fill (fills only)**). Lines never draw fill styles and fills only draw fill styles, so one Look can hold both. Several fill styles stack: a texture with particles on top, for example. Editing a shared Look changes every fill that uses it; **Fill > Own Look** gives the selected fill a new one.
- **Colour from** **The fill (its colour)** uses the fill's own colour (the ink colour when it was made); **This style** uses the style's **Style colour**. **Tint with colour** multiplies a texture by that colour.
- **Particles** sit on a grid fixed to the drawing plane, so changing an outline reveals or hides dots at the edge instead of reshuffling them. **Max dots** caps the count; above it the dots spread out.
- A fill works in renders, accumulation passes, onion skin and the image cache.
- **Known gaps:** symmetry copies of an outline are not filled; texture images are stored at 1024 x 256 per image, so large tiles look soft; a fill's own transform is ignored (move the outlines); particles ignore the Quality panel's density scale; with "Fill new brush strokes as I draw" the fill is a second undo step after the stroke. The Fill tool finds outlines in the view (flat on screen) and fills one outline per click.

### If it doesn't work
> - **The Fill tool did nothing** — the click was not inside any closed (or closable) stroke on the current frame and layer.
> - **The hole is filled** — the inner stroke is not part of the fill. Select both and use **Stroke > Add selection to fill as hole** (`Alt+H`), or check that **Rule** is even-odd.
> - **The fill covers its outline** — set **Draw** to **Below its first outline**.
> - **Deleting an outline removed the fill** — a fill is deleted with its last outline; undo brings both back.
> - **The texture is blank** — no image is picked in **Texture**, or **Fill with** is not **Image texture**.

### Related
- [Looks: how strokes are drawn](#page-tutorials-looks)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Shape keys](#page-tutorials-shape-keys)
- [Menus reference](#page-reference-menus--menu-stroke)

<a id="page-tutorials-looks"></a>

## Looks: how strokes are drawn

*Source: docs/help/tutorials/looks.md*

You will make a new Look, build its style stack (particles, ribbon, plain line), and give it to one stroke, to many strokes, and to the strokes you draw next.

**Workspace:** **Draw** · **Time:** ~10 min

### Brush or Look?

The app splits "how you draw" from "how it renders":

- The **brush** (**Brush** panel, Draw and Edit workspaces) is what happens while the pen moves: width, opacity, how pressure and speed change them (the dynamics grid), stabiliser. Brush settings belong to the editor, not to the project.
- The **Look** (**Look** panel, every workspace) is what the stroke is made of on screen: a stack of styles such as a particle line, a ribbon and a plain line, with all their settings. Looks are saved in the project.

Every stroke remembers which Look it uses. Many strokes can share one Look; editing that Look changes all of them at once, on every frame. A saved library brush carries both: its brush settings and a full copy of its Look (see [The brush library](#page-tutorials-brush-library)).

### Steps
1. Draw two or three strokes with the **Brush** (`B`).
2. Open the **Look** tab in the right dock.
   *You should see:* a list of the project's Looks. Each row has a colour swatch, the name, the number of strokes using it, and a `⋯` button. The Look for new strokes has a "new" badge; the project's default Look has a "default" badge.
3. Make sure nothing is selected (`Escape`), then click **Look > New Look**.
   *You should see:* a new Look named "Look" (or "Look 2", "Look 3"… if that name is taken) with the "new" badge. It has one style, Particle line, with default settings. The strokes you draw from now on use it.
4. Rename it: type in the **Look > Name** field below the buttons (or use `⋯` > **Rename**).
5. Add a style: open **Look > Add style…** and choose Ribbon line.
   *You should see:* a second style card under the first. Each card has its own settings and, at the top, `▲` (move up) and `✕` (remove).
6. Order matters: styles are drawn top to bottom, so the first card is underneath. Click `▲` on the Ribbon line card to put it under the particles.
7. Change a few settings and watch the viewport: on the Particle line card, **Look > Density** (default 0.6) and **Look > Dot size** (default 1.6); on the Ribbon line card, **Look > Width scale** (default 1) and **Look > Opacity**.
8. Draw a new stroke.
   *You should see:* it uses your new Look. The old strokes do not change: they keep their own Look.

#### Give a Look to strokes you already drew
9. Select one stroke with **Select stroke** (`V`).
   *You should see:* the panel now edits that stroke's Look, and the row above the buttons is labelled "Stroke" with a list of Looks.
10. Click your new Look in the list at the top of the panel (its tooltip says "assign … to the 1 selected stroke(s)"). One undo step.
11. For many strokes, select them (with **Select stroke**, drag a box starting on empty canvas, or Shift-click to add; `Ctrl+A` selects every stroke in the frame) and do any one of these:
    - click a Look in the panel's list (or pick it in the list labelled "N strokes");
    - **Stroke > Assign Look** and pick the Look from the submenu (the current one has a tick);
    - **Look > Assign to selection** or **Stroke > Apply active Look to selection**: both give the selected strokes the Look for new strokes.
12. To find all strokes that share a Look, select one of them and click **Outliner > Similar:** Look in the **Outliner**. Each stroke row in the Outliner also shows a small swatch for its Look (hover it for the Look's name).

#### Choose the Look for new strokes
13. With nothing selected, click a Look in the list. With strokes selected, click **Look > Use for new strokes** to use the Look you are looking at.
    *You should see:* the "new" badge moves to that Look.

### Why it works / what to know
- The line under the **Look > Name** field says how many strokes use the Look and warns "edits change all of them" when it is shared. To change only some strokes, select them and click **Look > Make unique**: they get their own copy.
- Ends and corners of a particle line: **Ends** is **Round** by default, so a line ends in a half disc as wide as the band of dots (its width plus scatter) instead of a cut-off edge; **Flat (cut off)** gives the old square ends and **Tapered point** a point. The same shape is used for the moving end while a line draws on and, with **Dash ends** on **Like the ends**, for dashes. **Corners** **Round** fills the outside of a hard corner with a fan of dots and takes out the doubled dots inside it. The **Plain line** style has round **Ends** too.
- Lines into depth (seen from a rotated camera): on a particle line, **Depth thickness** (units) and **Depth scatter** extend the dots along the surface's normal. With **Depth shape** **Tube (round)** (the default) the line becomes a round tube: dots fill an ellipse as wide as the line and as deep as the thickness (thickness = width gives a round tube), the cross-section profile acts around the tube (an even profile fills it, an edge-heavy one makes it hollow), the scatter cloud is round, and the tube gets thinner where pressure makes the line thinner. **Sheet (flat extrusion)** gives the older look: a flat band pushed into depth. On a ribbon line, **Tube depth** (0 = flat ribbon, 1 = a round tube as deep as it is wide) turns the strip into a tube with flat ends, **Tube sides** around it; a texture runs along it and across both halves of the tube.
- **Look > Duplicate** copies the Look you are looking at and assigns the copy to the selection (or uses it for new strokes when nothing is selected).
- `⋯` > **Delete…** removes a Look; its strokes switch to the project default Look. The default Look, and the last remaining Look, cannot be deleted. Undo restores it.
- The panel shows "Using the project default Look." when you have not chosen a Look for new strokes. There is no control to change which Look is the project default.
- If the selected strokes use different Looks, the list shows "(mixed)" and the panel edits the first selected stroke's Look.
- The **Look** panel also has the Look's accumulation settings (**Accumulate**, **Accumulation seed**); see [Accumulation rendering](#page-tutorials-accumulation-rendering).
- Partial: a stroke can override single style settings of its Look inside the file, but there is no Inspector control for it yet. The **Inspector**'s **Look** row shows the Look's internal id; use the **Look** panel instead of typing there.

#### Share a Look between projects
- **Render > Export Look preset** saves the Look for new strokes (the one with the "new" badge, not the selected stroke's) as a `.pdpreset.json` file, with the profile curves and images it uses.
- **Render > Import preset…** reads such a file. A Look preset is added to the project as a new Look and becomes the Look for new strokes. (A brush preset file sets the brush instead.)
- The **Brush Library** can also import an old Look `.pdpreset.json`: it becomes a library brush with your current brush settings.

### If it doesn't work
> - **Clicking a Look changed my strokes instead of the next stroke** — strokes were selected, so the click assigned it to them. Undo (`Ctrl+Z`), press `Escape`, and click the Look again.
> - **Editing a Look changed strokes I did not want to change** — they share the Look. Undo, select the strokes you want to change, click **Look > Make unique**, then edit.
> - ****Look > Use for new strokes** is greyed out** — it works only with strokes selected. With nothing selected, click the Look in the list instead.
> - ****Render > Export Look preset** saved the wrong Look** — it saves the Look for new strokes. Click the Look you want with nothing selected, then export.
> - ****Delete…** is greyed out** — that Look is the project default, or the only Look.

### Related
- [The brush library](#page-tutorials-brush-library)
- [Smear and the wet brush](#page-tutorials-smear-and-wet-brush)
- [Accumulation rendering](#page-tutorials-accumulation-rendering)
- [Select, move and transform](#page-tutorials-select-move-transform)

<a id="page-tutorials-brush-library"></a>

## The brush library

*Source: docs/help/tutorials/brush-library.md*

You will save your brush (with its Look) into the library, organise it with folders, tags and favourites, switch brushes with the number keys, and make sure the library cannot get lost.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps

#### Keep the library safe first
1. Open the **Brush Library** tab in the right dock (Draw and Edit workspaces).
   *You should see:* at the top, a box titled "Keep your brushes safe: link a library folder". It names the web address the app is open at.
2. Click **Brush Library > Link library folder…** and choose (or make) an empty folder, for example `Documents/Particle Drawing Brushes`. Allow the browser to edit it when asked.
   *You should see:* the box turns into "Library folder: …" with **Refresh**, **Change folder…** and **Unlink**. From now on every brush is also a `.pdbrush` file in that folder.

#### Save a brush
3. Set up the brush in the **Brush** panel and a Look in the **Look** panel, and draw a test stroke.
4. Click **Brush Library > Save current as new brush…**.
   *You should see:* a small form with **Name**, **Tags** (comma separated), **Folder**, and three boxes: **Include colour**, **Include symmetry**, **Include bound force**.
5. Type a name, a tag or two (for example `ink, wet`) and a folder name if you like, then click **Save**.
   *You should see:* a card with a small picture of a test stroke drawn with the brush ("rendering…" first), and "Current: " followed by the name above the grid.
6. To save from a stroke you already drew, select it and click **Brush Library > From stroke…** (or **Stroke > Save brush from selected stroke…**). This takes that stroke's Look and colour, plus the current brush settings.

#### Find and use brushes
7. Click a card to draw with that brush.
   *You should see:* the brush settings change, and the brush's Look appears in the **Look** panel as the Look for new strokes.
8. Use the search box ("Search brushes, tags…") and the buttons under it: **All**, **★ Favourites**, **Recent**, one button per folder (▸) and per tag (#), and **Built-in**.
9. Click the ☆ on a card to make it a favourite: favourites sit at the front. Drag cards to reorder them (built-in brushes cannot be moved).
10. Press `1` to `9` in the Draw workspace to pick the 1st to 9th brush in the library's order (favourites, then your order, then the built-in brushes). **Stroke > Next library brush** and **Stroke > Previous library brush** step through them; their shortcuts are `Alt+]` and `Alt+[`.
11. The **Brush** panel has a strip of the same brushes at its top. Hover one to see its number key.

#### Change a saved brush
12. Change a setting after picking a library brush.
    *You should see:* a dot after "Current: …" (and ● on the shelf in the **Brush** panel), with **Update** and **Revert** next to it.
13. Click **Update** to overwrite the library brush with the current settings, or **Revert** to go back to the saved version.
14. Right-click a card (or click its `⋯`) for **Use**, **Rename**, **Duplicate**, **Update from current**, **Favourite**, **Tags…**, **Move to folder…**, **Export .pdbrush**, **Where is it stored?** and **Delete**. After a delete, an **Undo** bar appears in the panel.

### What a brush holds
Always saved: width, opacity, capture, the dynamics grid with its curves, stabiliser, pressure smoothing, wet / push / wet radius (see [Smear and the wet brush](#page-tutorials-smear-and-wet-brush)), and a full copy of the Look (styles, profiles, images). Only if ticked: the ink colour, the live symmetry setup, brush-bound forces.

When you use a brush, its Look is copied into the project. Using the same brush again does not add a second copy. If the project has a Look from an older version of the brush, a bar offers **Update Look in this project** (the old Look takes the new settings and every stroke using it updates, one undo step) or **Keep both**.

The six built-in brushes (Pencil dust, Soft charcoal, Ink ribbon, Dry brush, Spray, Hairline) are read-only. **Duplicate** one to change it.

### Where the library is stored
- **In the browser**, always. Each web address has its own library: `localhost:5176`, `127.0.0.1:5176` and a different port such as `:5179` are three separate libraries, even on the same computer. Opening the app at another address shows an empty library; that is how a library seems to "disappear". Clearing the browser's site data deletes it. On the first save the app asks the browser to keep this storage; the box then says "Browser storage: persistent" or "not marked persistent".
- **In a linked folder** (Chrome or Edge). Each brush is a `.pdbrush` file you can back up or copy to another machine. Brushes saved while the folder is unavailable are written when it is back. After a browser restart the panel may show "Folder … needs permission again": click **Allow folder**.
- **In the local helper's folder**, if the helper program is running: **Use local helper folder** keeps the files in its `brushes` folder, with no permission prompts.

To get your brushes at a new address, link the same folder there: the brushes in the folder appear in the library. **Refresh** picks up files you added, changed or deleted in the folder yourself. Careful: deleting a `.pdbrush` file from the folder deletes that brush from the library on the next **Refresh**.

**Where is it stored?** on a card tells you, for that brush, whether it is only in this browser or also in the folder.

### Moving brushes by file
- **Export .pdbrush** (card menu) saves one brush; **Brush Library > Export all** saves the whole library as a `.zip`.
- **Brush Library > Import…**, or dropping files onto the panel, reads `.pdbrush` files, library `.zip` files and old `.pdpreset.json` presets. If a brush is already in the library, a bar asks **Replace**, **Keep both**, **Skip those** or **Cancel**.
- **Stroke > Save current brush to library…** saves without opening the panel (it asks only for a name; colour is not included).
- **Render > Export brush preset** and **Render > Import preset…** are the older preset files: brush settings only, no Look.

### Why it works / what to know
- Brush settings are editor settings, not part of the drawing, so picking a brush is not an undo step. Adding its Look to the project is.
- Thumbnails are drawn by a second, hidden renderer. If the page is in the background it can stall; it gives up after 12 seconds and tries again (up to three times).
- Linking a folder and the helper location are tested with simulated folders; the real folder picker was not driven by the automated checks.

### If it doesn't work
> - **My brushes are gone** — the app is open at a different address or port than before (each has its own library). Open the old address, or link the same library folder here.
> - ****Brush Library > Link library folder…** shows "This browser cannot link folders"** — the browser has no folder access (only Chrome and Edge do). Use Chrome or Edge, the local helper, or **Brush Library > Export all**.
> - **"Folder … needs permission again"** — the browser forgot the permission after a restart. Click **Allow folder**.
> - **The number keys do nothing** — they work in the Draw workspace only, and pick by position in the library. Switch to **Draw**.
> - **A card stays on "rendering…"** — the thumbnail renderer stalled. Bring the app's tab to the front; it retries by itself.

### Related
- [Looks: how strokes are drawn](#page-tutorials-looks)
- [Smear and the wet brush](#page-tutorials-smear-and-wet-brush)
- [Pressure and width](#page-tutorials-pressure-and-width)
- [Symmetry](#page-tutorials-symmetry)

<a id="page-tutorials-smear-and-wet-brush"></a>

## Smear and the wet brush

*Source: docs/help/tutorials/smear-and-wet-brush.md*

You will smudge finished lines with the Smear tool like a wet finger, replay the smudge as animation, and draw with a wet brush that picks up the colour of the lines it crosses.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps

#### Smear existing lines
1. Draw a few strokes in different colours with the **Brush** (`B`), crossing each other.
2. Pick the **Smear** tool (`J`, or **Stroke > Smear tool**).
   *You should see:* a dashed purple circle around the cursor: the smear's reach.
3. Open the **Smear** tab in the right dock (Draw, Edit and Animate workspaces). The top part, "Smear brush (J)", holds the tool's settings. Start with the defaults: **Smear > Strength** 0.6, **Smear > Drag length** 120, **Smear > Targets** Current layer, **Smear > Affects** Stroke and particles.
4. Drag across the lines, the way you would drag a finger through wet paint.
   *You should see:* the lines bend and their dots are carried along the drag, tinted with the colour picked up. A drag that touches no line leaves nothing (no undo step).
5. Change the reach: **Smear > Radius** in pixels (0 = half the brush width). With the smear tool active, `[` / `]` step the radius down / up. With **Smear > Pressure drives radius** on, pressing harder widens it.
6. Try the other settings on a new drag:
   - **Smear > Pick-up**: how fast the smear takes on colour. **Smear > Run out**: how fast it runs dry.
   - **Smear > Pinch**: below 1 gathers the carried ink toward your path, above 1 spreads it.
   - **Smear > Turbulence**: a feathered, fluid edge.
   - **Smear > Falloff**: Smooth, Linear, Sharp or Flat edge to the reach.
   - **Smear > Targets**: Current layer, All visible, or Selected only (only the strokes you selected before smearing).
   - **Smear > Affects**: Stroke shape (the line itself bends; ribbons follow), Particles only (only the dots move), or Stroke and particles (both).
   **Smear > Reset** puts these back to the defaults.

#### Edit, replay or bake a smear
7. Each drag is kept as its own "smear stroke": the lines under it are not changed, the smear only moves them on screen. Select the smear stroke in the **Outliner** (it is the last stroke listed under its drawing).
   *You should see:* "Selected smear" in the **Smear** panel, with **Smear > Animate head**, **Smear > Bake smear**, and the smear's own settings (**Smear on**, **Drag length**, **Strength**, **Pinch**, **Turbulence**, **Colour carry**, **Falloff**, **Affects**) plus its draw-on settings.
8. Change **Strength** or **Drag length** there: the smudge updates. Untick **Smear on** (or **Stroke > Smear on / off**) to see the lines without it.
9. Click **Smear > Animate head** (or **Stroke > Animate smear head (24 frames)**) and play with `Space`.
   *You should see:* the smudge happen over 24 frames from the current frame, as if the finger moves through the paint. It keys the smear's draw-on **Head** from 0 to 1; move or change those keys in the Timeline like any others.
10. **Stroke > Select smear targets** selects the strokes the smear touched.
11. When you are happy, click **Smear > Bake smear** (or **Stroke > Bake smear to shape keys**).
    *You should see:* the smear stroke is gone, but the lines keep their smudged shape and colour: each touched line gets a shape key that follows the smear's head keys (or stays fully on if there were none). One undo step; undo brings the live smear back.

#### Draw with a wet brush
12. In the **Smear** panel, under "Wet brush (normal brush)", set **Smear > Wet** to about 0.7.
13. Switch back to the **Brush** and draw across your coloured lines.
    *You should see:* the new stroke starts with your ink colour and takes on the colour of each line it crosses, carrying it along.
14. Set **Smear > Push** to about 0.5 and draw again.
    *You should see:* the lines you cross are also dragged a little along your new stroke. (Push adds a light smear stroke of its own, with half the **Smear > Drag length**.)
15. Set **Smear > Wet radius** to a large number, for example 60, and draw a thin line.
    *You should see:* the thin line picks up and pushes ink in a band much wider than itself. 0 means half the brush width. With **Smear > Pressure drives radius** on, pressure also scales the wet radius.

### Why it works / what to know
- The Smear tool and the wet brush use the same **Smear > Targets**, **Smear > Pick-up** and **Smear > Run out** settings.
- The smear settings are remembered by the app (not stored in the project). **Smear > Wet**, **Smear > Push** and **Smear > Wet radius** are saved with a library brush, so a "wet" brush stays wet (see [The brush library](#page-tutorials-brush-library)).
- A stroke drawn wet keeps the colour it picked up. Its **Wet** value in the **Inspector** sets how strongly that colour shows; you can key it.
- A Look can also make ink spread after it lands: **Bleed** and **Bleed frames** in the **Look** panel.
- Checked in the app (per the build notes): smearing with J, replaying it by keying the head, and Stroke and particles differing from Stroke shape. The wet brush and Wet radius were added later and are not listed as checked by eye.
- The smear tool needs an unlocked layer with a drawing at the current frame.

### If it doesn't work
> - **The drag leaves nothing** — it touched no line that the **Smear > Targets** setting allows (for example Current layer while the lines are on another layer). Set **Smear > Targets** to All visible, or switch layer.
> - **The smudge is too weak** — raise **Smear > Strength** (up to 2) and **Smear > Drag length**, or the **Smear > Radius**.
> - **The wet brush does not pick up colour** — **Smear > Wet** is 0, or the crossed lines are outside the **Smear > Targets** setting. Raise Wet and check Targets.
> - **I cannot find the smear's settings** — the "Selected smear" part shows only when a smear stroke is selected. Select it in the **Outliner**.
> - ****Stroke > Bake smear to shape keys** is greyed out** — no smear stroke is selected. Select the smear itself, not the lines it moved.

### Related
- [Looks: how strokes are drawn](#page-tutorials-looks)
- [The brush library](#page-tutorials-brush-library)
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Forces and noise](#page-tutorials-forces-noise)

<a id="page-tutorials-echoes-and-dashes"></a>

## Echoes and dashes

*Source: docs/help/tutorials/echoes-and-dashes.md*

You will give a moving stroke a trail of fading copies (an echo), turn the copies into real strokes, and break a line into travelling dashes.

**Workspace:** **Animate** · **Time:** ~10 min

### Steps

#### Echo: a trail of copies
1. Draw a stroke and give it some motion, for example two keys of **Animate > Key position** (`Shift+W`) a few frames apart with the stroke moved in between. (A stroke that does not move still works; see step 6.)
2. Select the stroke (**Select stroke**, `V`) and use **Forces > Add echo to selected strokes**.
   *You should see:* on frames where the stroke moves, fainter copies trail behind it.
3. Open the **Echo** tab in the right dock (Draw, Edit and Animate workspaces).
   *You should see:* **Echo > Echo on** set to "Selected stroke", the echo settings, and a line such as "8 copies on the selection".
4. The main settings, with their starting values:
   - **Copies** 8: how many copies.
   - **Time offset** 4 frames: copy 1 shows the stroke as it was 4 frames ago, copy 2 as it was 8 frames ago, and so on.
   - **Opacity over copies**: a curve from the first copy (left) to the last (right); it starts at 1 and falls to 0.25.
   - **Order**: Behind or In front of the original.
5. Play (`Space`) and change **Time offset** and **Copies**.
   *You should see:* a longer or shorter trail.
6. For a stroke that does not move, spread the copies yourself with **Move**, **Rotate** and **Scale**: each copy gets them once more than the copy before (copy 3 is moved three times). A **Rotate** of 15 with a **Scale** of 0.9 makes a spiral of shrinking copies.
7. Other settings: **Draw-on offset** makes each copy draw on a little behind the one before; **Force steps** applies the forces on the stroke more times to each further copy (**Forces (ids)** empty means all forces that bend the stroke); the curves **Width over copies**, **Hue shift over copies (°)**, **Brightness over copies**, **Scatter over copies** and **Density over copies** change the copies from first to last.
8. Every number has a key button, including **Copies**. A count between two whole numbers (say 4.5) fades the last copy in, so keying **Copies** from 0 to 8 grows the trail smoothly.

#### Turn copies into strokes
9. Go to the frame you want to keep and click **Echo > Bake to strokes** (or **Forces > Bake echoes to strokes**).
   *You should see:* the copies become ordinary strokes in the same drawing, each with its width and opacity along the line, and the echo is switched off. One undo step.
10. To remove an echo instead, click **Echo > Remove echo**.

#### Echo on a group, surface or layer
11. Select a group or surface (or nothing, for the active layer) and pick it in **Echo > Echo on**, then click **Echo > Add echo**. Every stroke inside gets the echo.

#### Dashes
12. Select one stroke and open the **Inspector**.
13. In the "Dashes" group, tick **Dashes**.
    *You should see:* the line breaks into dashes, 40 units long with 20-unit gaps (**Length** and **Gap**).
14. To make the dashes travel along the line, set **Speed** (units per second), or key **Offset**.
15. More control:
    - **Fit count**: exactly this many dashes on the line (0 = use length and gap).
    - **Pattern**: a list of length multipliers, for example `1 0.4 0.4` for long, short, short.
    - **Length along line** and **Gap along line**: curves that change dash and gap along the stroke.
    - **Dash shape**: a curve for the shape of each dash.
    - **Jitter** and **Seed**: uneven dashes.
    With several strokes selected, the **Inspector** shows the settings they share, so you can dash them all at once.

### Why it works / what to know
- An echo is not a set of drawn strokes: each copy is the same stroke worked out again at an earlier time, with the transform and forces applied more times. That is why changing the original changes every copy, and why copies of a still stroke sit on top of each other until you use **Move**, **Rotate** or **Scale**.
- A stroke can have at most 256 echo copies. The **Echo** panel turns the count red and says extra copies are dropped.
- **Forces (ids)** is a plain text field that expects the forces' internal ids; leave it empty to use all forces on the stroke.
- **Own grain per copy** (on by default) gives each copy its own particle grain so they do not look stamped.
- The **Effects** panel lists the echo and the dashes among everything that acts on the selected stroke.
- Particle Looks round the ends of dashes (**Dash ends** in the **Look** panel). A round end reaches into the gap by half the line's width plus its scatter, so a gap narrower than the line closes up: make the gap longer, or set **Dash ends** to **Flat**.
- Ribbon Looks have two dash settings of their own in the **Look** panel: **Dash end softness** and **Restart texture per dash**.
- Partial: when a fluid simulation also acts on a stroke, the echo copies' dots use the current frame's time (build notes).

### If it doesn't work
> - **I added an echo but see no copies** — the stroke does not move and **Move**, **Rotate** and **Scale** are at their defaults, so the copies sit exactly on the original. Animate the stroke or set **Move**.
> - ****Forces > Add echo to selected strokes** is greyed out** — no stroke is selected. Select one with **Select stroke**.
> - ****Echo > Bake to strokes** is greyed out** — it bakes selected strokes only, and the panel is showing a group, surface or layer echo. Select the strokes inside and use **Forces > Bake echoes to strokes** (baking an inherited echo this way is not verified).
> - **The Dashes settings are not in the Inspector** — the Inspector shows a stroke's settings only when strokes are selected. Select the stroke.
> - **The dashes do not move** — **Speed** is 0 and **Offset** has no keys. Set a speed.

### Related
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Forces and noise](#page-tutorials-forces-noise)
- [Expressions reference](#page-reference-expressions)
- [Looks: how strokes are drawn](#page-tutorials-looks)

<a id="page-tutorials-expression-ripple"></a>

## Ripple a width along a line with an expression

*Source: docs/help/tutorials/expression-ripple.md*

You will make a stroke's width swell and thin in waves that travel along the line, using a short formula instead of keys.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps
1. Pick the **Brush** (`B`) and draw one long stroke, a bit thicker than usual so the ripple is easy to see.
2. Pick **Select stroke** (`V`) and click the stroke.
3. In the bottom dock, click the **Line Curves** tab (it is there in the Draw and Edit workspaces).
   *You should see:* the stroke unrolled left to right, and one lane per channel, at least Width and Opacity.
4. On the Width lane, click the `ƒ` button (the last of the small buttons under the lane name; its tooltip starts "Drive this channel along the line").
   *You should see:* the right dock switches to the **Drivers** tab. The top line names your stroke, "Width along the line", and "curve along the line".
5. In the **Drivers** panel, open **Drivers > Add driver…** and choose **Expression**.
   *You should see:* a driver card with **Drivers > Amount** 1, **Drivers > Mode** `replace`, and a text box that says `value`.
6. Click in the text box, replace `value` with:
   ```
   value * (1 + 0.3 * sin(u * 20 - time * 6))
   ```
   and press Enter.
   *You should see:* the line now has bumps along its length. If the text turns into a red message instead, check the brackets against the line above.
7. Press `Space` (**View > Play / pause**).
   *You should see:* the bumps slide along the stroke while it plays.
8. Change the numbers and press Enter each time:
   - `0.3` is how deep the ripple is (0.3 = 30 % thicker and thinner).
   - `20` is how many waves fit on the line (20 gives about 3).
   - `6` is the speed. Make it negative (`+ time * 6`) to run the other way.
9. To remove the ripple, click the `✕` on the driver card, or **Drivers > Remove all**.

### Variations

Replace the formula in step 6 with one of these.

Taper both ends of the line, whatever width was drawn:
```
value * smoothstep(0, 0.2, u) * smoothstep(1, 0.8, u)
```

A slow, uneven wobble instead of a clean wave:
```
value * (0.7 + 0.3 * noise(u * 6 + time * 2))
```

A ripple that follows a sound (import one on the Audio tab of the **Timeline** first; "Audio 1" is the track name shown there):
```
value * (1 + audio("Audio 1", "level") * sin(u * 30 - time * 8))
```

The same ripple is in the **Drivers > Presets…** list as "Ripple along the line". The other lanes (Opacity, Hue, Scatter and so on, shown with **Line Curves > All lanes**) have their own `ƒ` buttons and work the same way.

To make the whole stroke pulse (the same amount everywhere), you do not need a lane. In the **Inspector**, type `= 1 + 0.5 * sin(time * 4)` into the **Width ×** field.

### Why it works / what to know
- `value` is the width the Width lane gives at that point of the line, so your pen pressure and lane edits are kept; the formula only multiplies them.
- `u` runs from 0 at the start of the stroke to 1 at its end. `time` is the time in seconds. `sin` makes a wave between -1 and 1. All names and functions are listed in [Expressions](#page-reference-expressions).
- The formula is worked out at 33 points along the line on every frame. Very fine ripples (large numbers in place of `20`) will look jagged.
- `u` only exists on these channel drivers. Typed into an ordinary field it gives the error `"u" has no value here`.
- The `ƒ` button drives only the first selected stroke, even though the other lane buttons edit every selected stroke. To copy the formula to other strokes, select them all and click **Drivers > Apply to selection** on the driver card (not verified in the app).
- The ripple along the line is covered by the app's automated tests; seeing it play in the viewport is not verified in the build notes.
- **Bake to keys** does not work for a channel along the line: it only writes single numbers, so for a lane it writes nothing and leaves the driver in place.

### If it doesn't work
> - **The `ƒ` button is missing** — the **Line Curves** panel shows lanes only when one stroke is selected. Select a stroke with **Select stroke**.
> - **Red text "… is not a known name"** — a typo or a name the app does not know (use `time`, not `t`). Fix the spelling and press Enter.
> - **Nothing moves during playback** — the formula has no `time` in it, so it is the same on every frame. Add `- time * 6` inside the `sin( )`.
> - **Only one of several strokes ripples** — the `ƒ` button drives the first selected stroke only. Use **Drivers > Apply to selection**.
> - **The bumps are too small to see** — the line is thin. Raise `0.3` to `0.8`, or draw a thicker stroke.

### Related
- [Expressions reference](#page-reference-expressions)
- [Pressure and width](#page-tutorials-pressure-and-width)
- [Drive a drawing with sound](#page-tutorials-audio-driven)
- [Animate a line on](#page-tutorials-animate-a-line-on)

<a id="page-tutorials-audio-driven"></a>

## Drive a drawing with sound

*Source: docs/help/tutorials/audio-driven.md*

You will bring a sound file onto the timeline, cut and place it, mark beats by tapping, and make a stroke's width pump with the music. At the end you bake the result to ordinary keys and export the mixed sound.

**Workspace:** **Animate** · **Time:** ~15 min

### Steps

#### Bring in the sound
1. In the bottom dock, open the **Timeline** and click its **Timeline > Audio** tab. **Animate > Audio timeline** does the same.
2. Use **Animate > Import audio…**, or click the `♪+` button at the left of the Audio tab, and pick a WAV, MP3 or OGG file. You can also drag sound files from your computer onto the Audio tab: onto a track to add a clip there, below the tracks for a new track.
   *You should see:* a new track named after the file, with one clip covering the whole sound. The clip starts at frame 0 (or where you dropped it).
3. The track name at the left is what formulas use, so give it a short name now: click the name and type, for example, `drums`.

#### Place and cut the clip
4. Drag the middle of a clip to move it in time (or onto another track). Drag its left or right edge to trim it. Hold Alt and drag the middle to slide the sound inside the clip without moving the clip.
5. Click a clip to select it. Its settings appear in the bar above the tracks: **Gain**, **Fade in**, **Fade out** (seconds) and **Start** (frame). You can also drag the small yellow squares at the top corners of a selected clip to set the fades.
6. To cut a clip, put the playhead where you want the cut and click **Split** (or **Animate > Split audio clips at playhead**). **Dup** copies the selected clips, **Del** deletes them. With **Snap** on, clip edges snap to frames, markers, other clips and the playhead.
7. Each track has **M** (mute), **S** (solo), a `≋` button and **Vol** (volume, keyable with its own ◇ button).

#### Mark the beats
8. Press `Space` to play, and tap `Shift+M` on each beat (**Animate > Tap marker (in time with playback)**, or the **Tap ◆** button).
   *You should see:* a marker on the time ruler at each tap. Tapped markers are all named "beat". Use **Animate > Add marker…** for a marker with your own name.

#### See what the app hears
9. Click the `≋` button on the track.
   *You should see:* six lanes under the track: Level, Low, Mid, High, Band and Beat, each a line from 0 to 1 (Beat shows bars at detected beats). The small fields on each lane are attack, release, gain and threshold (hover to see which is which); on the Band lane they set its low and high frequency in Hz.

#### Make the width pump
10. Draw or select a stroke (**Select stroke**, `V`). In the **Inspector**, find **Width ×** in the "Channel multipliers" group.
11. Right-click its key button (◇) and choose **Audio** under **Add driver**.
    *You should see:* the key button turns into `ƒ`, and the right dock shows the **Drivers** tab with an Audio card. **Drivers > Track** is the first audio track, **Drivers > Signal** is Level, **Drivers > Mode** is `add` and **Drivers > Amount** is 1.
12. Set **Drivers > Track** to `drums` and **Drivers > Signal** to Low. Play.
    *You should see:* the stroke gets up to twice as wide when the bass is loud (1 + the signal, which runs from 0 to 1).
13. Adjust on the card: **Drivers > Range out** sets the size of the effect (0 and 0.5 for a gentler pump), **Drivers > Delay** shifts it by frames, and the **Drivers > Response** curve reshapes it.

#### Bake and export
14. When you like it, click **Drivers > Bake to keys** (or right-click the key button and choose **Bake to keys**).
    *You should see:* one key per frame over the in/out range (or the whole project, or the **Drivers > Frames** you typed), and the driver is gone. The stroke no longer needs the sound. `Ctrl+Z` brings the driver back.
15. To hear the mix outside the app, use **Render > Mix audio to WAV**. It downloads `mix.wav` of the in/out range (or the whole project), with mute and solo applied.

### Other ways to connect sound

- **Type a formula.** In any keyable number field, type `= value * (1 + audio("drums", "low"))` and press Enter. See [Expressions](#page-reference-expressions) for all signals.
- **Drag a lane.** With the lanes shown (step 9), drag a lane name such as Level from the Audio tab onto a property's name in the **Inspector**. That adds an Audio driver for that signal.
- **Link two properties.** Drag one property's name onto another: the one you drop on follows the one you dragged (a Link driver). Its card has **Drivers > Range in**, **Drivers > Range out**, **Drivers > Delay** and a **Drivers > Response** curve.
- **Draw with sound.** In the **Brush** panel's dynamics grid, the "Aud" column lays a stretch of a track along each new stroke; pick it, then click **Brush > Use this sound**.
- **Several drivers on one value.** The **Drivers** panel lists the stack top to bottom in the order they apply. Use the arrows to reorder, the checkbox to switch one off, `✕` to remove it.

### Why it works / what to know
- The signals are worked out from the sound files themselves, not from what your speakers play, one value per frame. So the result is exact and repeats when you scrub back and forth or render, at any playback speed.
- Each signal is scaled so its loudest moment is 1. Low is below 200 Hz, Mid 200 to 2000 Hz, High above 2000 Hz; Band is your own range; Beat is 1 on detected beats.
- Clip gain and fades change the signal; track volume and mute do not.
- Renaming the track later does not break formulas: they store the track itself, not its name.
- Checked in the app (per the build notes): a WAV dropped on the Audio tab, width driven by the level, a typed `audio()` formula, a Link made by dragging labels, split at playhead, tap marker and bake to keys, with undo.
- Not verified: the look of the Audio tab (waveforms, fade handles, signal lanes), the **Drivers** panel layout, sound while scrubbing, the **Render > Mix audio to WAV** download, audio in an exported MP4.
- Partial: there is no spectrogram view; a driven property shows in the Curves tab only when it also has keys.

### If it doesn't work
> - **The width does not move** — the driver's **Drivers > Track** says "(choose)", or the track is still loading. Pick the track on the card.
> - **A typed `audio()` formula stays at the plain value** — the track name in the formula does not match the Audio tab exactly (there is no error for this). Copy the name from the track header.
> - **Red "Loop: …" under two fields** — the two properties follow each other. Remove one of the drivers in the **Drivers** panel.
> - ****Render > Mix audio to WAV** says there is no audible audio** — every track is muted, or the sound is still decoding. Unmute a track and try again.
> - **Two quick taps leave only one marker** — markers snap to whole frames and a frame holds one marker, so a second tap on the same frame replaces the first. This is expected.

### Related
- [Expressions reference](#page-reference-expressions)
- [Ripple a width along a line](#page-tutorials-expression-ripple)
- [Frame by frame with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Render a sequence or video](#page-tutorials-render-sequence-and-video)

<a id="page-tutorials-stroke-sound"></a>

## Stroke sound: lines that make sound

*Source: docs/help/tutorials/stroke-sound.md*

Give a Look a **Sound** style and every line drawn with it sounds while it is on screen: small grains of a built-in synth or of a sound file of yours, shaped by the line itself. Pen pressure can play louder, drawing speed can make it denser, height can set the pitch. Echo and reverb sit on top. Stroke sound is off until you turn it on, and nothing about it shows until then.

**Workspace:** any · **Time:** ~5 min

### Steps
1. Choose **Animate > Stroke sound (lines make sound)**.
   *You should see:* a check mark next to the menu item. The same switch is **Stroke sound** in the project settings of the **Inspector**.
2. In the **Look** panel, open **Add style…** and choose **Sound**.
   *You should see:* a Sound block under the Look's other styles with a **Preset…** menu and the groups Source, Sustain, Pitch and Mapping (open), Grains and Space (closed), and a **Sound effects** group at the end of the panel.
3. Pick a preset, for example **Reed Pluck** (plucked strings) or **Moth Flutter** (soft fluttering tones). A preset replaces the style's settings in one undo step.
4. **Source:** keep **Built-in synth** and choose a wave, or click **My sound** to play a sound file of yours: choose one of the project's sounds or click **Import sound…**. Imported sounds are kept in the project but are not put on the audio timeline.
5. **Sustain:** **Attack** fades a line in; the switch chooses **Seconds** (the line sounds for **Sustain time**, then fades) or **Infinite ∞** (it sounds as long as it is on screen); **Release** is the fade out.
6. **Mapping:** each row is one part of the sound (pitch, level, pan, tone...) with the stroke data that drives it and an amount. Set **Level** to follow *Pen pressure* and **Density** to follow *Drawing speed*, for example. A negative amount inverts; rows set to "—" do nothing and are dimmed.
7. Open **Sound effects** (or **Echo and reverb settings…** in the Space group) to set the echo, the reverb and the master level. Each sound style sends to them with **Echo send** and **Reverb send**.
8. Draw with the Look, then render or choose **Render > Mix audio to WAV**.
   *You should see:* the mix includes the lines' sound. (Not verified in the running app.)

### Why it works / what to know
- **It is a Look style**, so every line using the Look sounds alike, and one Look can both draw and sound. A Look with only a Sound style draws nothing.
- **Lines that draw on sound like drawing.** When a line's draw-on head is animated (keys, a driver, or a group's draw-on), the sound follows the moving tip as the pen would: it starts when the tip starts, takes its pressure, position and speed from the tip, and releases when the tip stops. Before and after, the line is silent even though it is on screen.
- **Most settings can be keyed** like any other style setting (the ◇ buttons), including the mapping amounts.
- **Turning it off is safe.** With stroke sound off nothing is generated or mixed, renders are unchanged, and sound styles stay in their Looks: the Look panel shows them as one row saying stroke sound is off, with a **Turn on** button.
- **Presets keep your sound.** Applying a preset keeps the sound file the style had. **Tape Scrub** plays a sound file: if the style has none, it asks for one (and opens the file dialog when the project has no sounds yet).
- **Many lines, many grains:** the most grains started per frame is **Grains per frame (most)** in **Sound effects**; the quietest are dropped first.

### If it doesn't work
> - **There is no Sound in "Add style…"** — stroke sound is off. Turn it on with **Animate > Stroke sound (lines make sound)**.
> - **My sound is silent** — check that **My sound** has a sound chosen, that the style's **on** box is ticked, and that the Level mapping is not near −1 with a strong input.
> - **The Look shows "Stroke sound is off"** — the file has sound styles but the feature is off in this project. Click **Turn on**.

### Related
- [Looks: how strokes are drawn](#page-tutorials-looks)
- [Drive a drawing with sound](#page-tutorials-audio-driven)
- [Pressure and width](#page-tutorials-pressure-and-width)

<a id="page-tutorials-depth-planes-and-blur"></a>

## Depth planes, fog and focus blur

*Source: docs/help/tutorials/depth-planes-and-blur.md*

Make three drawing planes at different distances from the render camera, draw on each, then add fog, depth colour and particle focus (depth of field). You will also learn what the focus distance is measured in, so the blur lands where you expect.

**Workspace:** **Draw** · **Time:** ~15 min

### Steps

#### Make the planes

1. Start in **Draw** with a new project (**File > New**). The render camera looks at the surface named "Home Plane", about 1575 units away in a default 1920 x 1080 project. One unit is one pixel on the Home Plane.
2. Open the **Space** tab in the right dock (it is in every workspace). Under **Space > Active surface**, **Space > Draw on** shows the surface your pen draws on.
3. Draw a few strokes on the Home Plane with the **Brush** (`B`). These are your near layer.
4. Choose **Scene > New plane surface** (or the **Space > Plane** button, shown as "+ Plane"). The new plane passes through the scene origin and faces the render camera, so at first it sits exactly on the Home Plane. It becomes the active surface at once.
   *You should see:* **Space > Draw on** now shows the new plane, and the **Space > Depth** row appears.
5. Check that **Space > Keep size** is ticked (it is by default). Type 3075 in **Space > Depth** and press Enter, or drag the slider under it.
   *You should see:* nothing seems to change in the render view. The plane moved 1500 units further away and was scaled up by the same ratio, so it still fills the frame.
6. Draw on the new plane. Your strokes look the same size on screen as the ones on the Home Plane.
7. Repeat steps 4 to 6 for a third plane with **Space > Depth** set to 5075.
8. To check the planes are really apart, press `Alt+2` (**View > Layout: split render / work**) and orbit the work view with Alt + left-drag. Press `Alt+1` to go back to the render view.

#### Add fog and depth colour

9. Open the **Depth** tab (in **Draw**, **Edit**, **Animate** and **Render**). Tick **Depth > Depth effects** at the top, or use **Render > Depth effects on / off**. Nothing changes yet: this is the master switch.
10. Look at **Near** (default 1000 units) and **Far** (default 4000 units). These set the depth ramp: at Near the effects are 0, at Far they are full. With **Measure** on **Along view axis**, depth is measured straight ahead of the render camera.
11. Tick **Depth > Fog**. Set **Fog colour** to your background colour.
    *You should see:* the plane at 3075 is partly fogged, the plane at 5075 (past Far) is fully fogged, the Home Plane (1575) only a little.
12. Tick **Depth > Depth colour** for a tint instead of (or as well as) fog. **Far tint**, **Tint amount** and the "(far)" settings such as **Saturation (far)** act at the far end of the ramp.

#### Add particle focus (depth of field)

13. Choose **Render > Particle focus on / off** (it also switches on Depth effects), or tick **Depth > Particle focus**.
14. Leave **Focus distance** in the Depth panel at 0. 0 means "use the render camera's own **Cameras > Focus distance**", which in a new project is the Home Plane distance (about 1575).
    *You should see:* the Home Plane stays sharp. The plane at 3075 is softer and the one at 5075 softer still.
15. To make the middle plane sharp, select it, read its **Space > Depth** (3075) and type that number into the Depth panel's **Focus distance**.
    *You should see:* the middle plane is sharp, the near and far planes are soft.
16. Tune the blur: **Aperture** (default 12) is the spread on the far side, **Aperture (near side)** (default 12) in front of the sharp plane, **Focus range** (default 50 units) is the band that stays fully sharp, **Falloff** (default 800 units) is how far from the sharp plane the blur reaches its full Aperture amount, and **Max spread** (default 200) caps it.

### Why it works / what to know

- **Units.** Every distance here is in scene units, the same units as **Space > Depth**. In a default project 1 unit = 1 pixel on the Home Plane, and the Home Plane is about 1575 units from the camera. Focus distance is not in metres, millimetres or 0 to 1.
- **Focus distance vs a surface's Depth.** The Depth panel's **Focus distance** is the distance from the render camera to the sharp plane, measured straight along the camera's view direction. **Space > Depth** is the distance from the camera to the surface's centre. For a plane made with **Scene > New plane surface** in front of a camera looking at the origin, the two numbers match. If you have moved the plane sideways, or the camera is not looking at its centre, they can differ a little.
- **Which camera the Depth row measures from.** The Space panel measures from the render camera, except when the pointer was last over the work view in split or work layout: then it measures from the work camera. Focus, fog and colour always use the render camera. Hover the render view before you read a Depth value to copy into Focus distance.
- **Spread is in pixels.** Aperture moves dots by about that many pixels at full blur, the same on near and far planes (the reference is the camera's distance to the scene origin). Past Falloff the blur keeps growing until **Max spread**.
- **Why a line on a blurred plane looks the same width everywhere.** A plane that faces the camera is at one distance from the sharp plane, so every part of the line gets the same blur. Focus blur scatters dots; it does not make them bigger unless you raise **Dot size growth** (default 0). Lines whose Look has no particle style (a line or ribbon Look) cannot scatter: out of focus they only get fainter, never wider. And with **Space > Width** on **Screen (same look at any depth)** (the default), the brush width you draw with is the same on screen at any depth. To see blur change along a line, tilt the plane with the **Rotate** tool so it runs away from the camera.
- **Opt-outs.** Under the Depth panel's settings, the active Look's **Depth effects** and **Focus multiplier** and the active layer's **Depth effects** let you leave some strokes untouched or blur them more or less.
- The camera's own **Cameras > Aperture** value is not used by Particle focus. Use the Depth panel's **Aperture**.
- **Depth > Save depth image** downloads the current frame's depth (near = white) as a PNG.
- Fog and depth colour on planes at 1575 / 3075 / 5075 and focus blur were checked in the app by pixel readback, not by eye on a real project.

### If it doesn't work

> - **Everything disappears or turns to faint haze when focus is on** — **Focus distance** is a distance in scene units from the render camera. A small number such as 5 or 1 (thinking in metres or 0 to 1) puts the sharp plane right in front of the lens, so every surface is far out of focus: particle Looks scatter up to **Max spread** pixels and line Looks fade almost to nothing. Set Focus distance to 0 (use the camera's) or to the **Space > Depth** of the plane you want sharp. Lower **Aperture** or **Max spread** if it is still too strong.
> - **Fog or focus does nothing** — **Depth > Depth effects** is off, or the stroke's Look or layer has **Depth effects** unticked. Tick them.
> - **All planes look equally fogged** — they are all before **Near** or all past **Far**. Set Near and Far around your plane depths (for example 1500 and 5000).
> - **The new plane is not where I set it** — the Depth number was read from the work camera. Hover the render view and type the Depth again.
> - **The plane grew huge when I moved it back** — **Space > Keep size** scales the plane with distance so it looks the same through the camera. Untick it to move without scaling.

### Related

- [Cameras](#page-tutorials-cameras)
- [Pressure and width](#page-tutorials-pressure-and-width)
- [Looks](#page-tutorials-looks)
- [Panels reference](#page-reference-panels--panel-depth)
- [Space panel](#page-reference-panels--panel-space)
- [Troubleshooting](#page-troubleshooting)

<a id="page-tutorials-cameras"></a>

## Cameras: look around, frame the shot, animate the camera

*Source: docs/help/tutorials/cameras.md*

Learn the two cameras: the work camera you look around with, and the render camera that makes the picture. Then add a camera, turn it with the manipulator, key it, and try the camera rigs.

**Workspace:** **Animate** · **Time:** ~15 min

### Steps

#### Look around without touching the shot

1. In any workspace, the main view shows the render camera's picture. Roll the mouse wheel to zoom at the cursor. Middle-drag, or hold Space and drag, to pan. Hold Shift and Space and drag to rotate the view like a sheet of paper.
   *You should see:* the picture moves, but the render camera does not. This is only your view of the page, like zooming in TVPaint. **View > Reset view** (`Ctrl+0`) puts it back.
2. The same moves are in the **View > Zoom in** / **View > Zoom out** (`=` / `-`) and **View > Rotate view left 15°** / **View > Rotate view right 15°** items (`Ctrl+[` / `Ctrl+]`; the [ and ] keys alone change the brush size). In **Draw**, `R` picks the **Rotate view** tool; in the other workspaces `H` picks the **Pan view** tool.
3. Press `Alt+2` (**View > Layout: split render / work**). The right half is the work view: a free 3D camera that is never rendered.
4. In the work view: Alt + left-drag orbits, middle-drag (or Alt + middle-drag) pans, Alt + right-drag or the wheel moves in and out. With a pen, hold Alt and drag to orbit.
5. Try **View > Work camera: front**, **View > Work camera: top** and the other quick views. **View > Work camera: match render camera** puts the work camera where the render camera is.
6. Choose **View > Work camera: save bookmark** to remember a work view. Bookmarks appear as buttons (View 1, View 2...) under **Cameras > Work camera** in the **Cameras** tab.
7. `Alt+1` shows only the render view, `Alt+3` only the work view. Tap Space quickly over a view to make it fill the window; tap again to go back. **View > Split: side by side / stacked** changes the split direction.

#### Add a render camera

8. Choose **Scene > New render camera** (or the **Cameras > Camera** button, shown as "+ Camera", in the **Cameras** tab). The new camera is a copy of the current render camera, in the same place, with the same **Focal length** and **Cameras > Focus distance**.
9. In **Cameras > Cameras and cuts**, click **Cameras > Cut here** on the new camera's row. From this frame on, it is the render camera (the active one has a ▶ before its name).
   *You should see:* a line "frame N: Camera 2" appears under the list. Its ✕ removes the cut.

#### Unlock and turn the camera

10. The render camera starts locked. Click the padlock at the top left of the render view, the **Cameras > Padlock** button, or press `Ctrl+Shift+L` (**View > Lock / unlock render camera**).
    *You should see:* the padlock shows open (🔓).
11. Click **Cameras > Select** on the camera's row. Press `E` for the **Rotate** tool and drag a ring of the manipulator in the work view. Press `W` for **Move**.
    *You should see:* the camera's outline turns in the work view and the render view shows the new framing.
12. While unlocked you can also move the camera from inside the render view: Alt + left-drag tumbles it around its focus distance, Alt + middle-drag tracks, Alt + right-drag or Alt + wheel dollies.
13. Lock the camera again when you are done (same button or `Ctrl+Shift+L`). By default it relocks by itself after 30 seconds without camera edits (**Cameras > Auto relock**).

#### Key the camera

14. Go to frame 0. With the camera selected, press `S` (**Animate > Key transform**). In **Animate** and **Edit** this keys position, rotation and scale. `Shift+W`, `Shift+E` and `Shift+R` key only position, rotation or scale.
15. Go to frame 48, unlock, turn or move the camera, and press `S` again.
    *You should see:* playing (`Space`) moves the shot between the two keys.

#### Use a rig

16. Choose **Scene > Rig: orbit (render camera)** (or **Cameras > Orbit** under **Cameras > Rigs**). It puts the active render camera inside three groups, Orbit > Boom > Dolly, without moving it.
17. Select the Orbit group in the **Outliner**, key its rotation at frame 0 (`Shift+E`), go to the last frame, rotate it around the vertical axis with the **Rotate** tool and key it again. The camera circles the scene origin.
18. The other rigs: **Scene > Rig: crane** (groups Crane > Arm), **Scene > Rig: dolly with look-at** (a Dolly track group, and a Target group the camera always looks at) and **Scene > Rig: handheld noise** (adds a noise shake to the camera, no groups).
19. When you like the move, choose **Scene > Bake rig to keys (render camera)** (or **Cameras > Bake to keys**).
    *You should see:* the camera gets one key per frame for the whole project, and leaves the rig: its parent and constraints are removed. Its old transform keys are replaced.

### Why it works / what to know

- **View zoom is not camera framing.** The wheel, Space-drag, **View > Frame selection** (`F`) and **View > Frame all** in the render view change only your view of the frame. Renders always use the render camera. To change what is in the shot, move the render camera or change its **Focal length** in the **Cameras** tab.
- **Cameras > Gate** dims everything outside the frame; **Cameras > Overscan** shows extra room around it.
- While the padlock is closed, the manipulator does not move cameras and Alt-drags in the render view move only your view.
- Rigs and **Scene > Bake rig to keys (render camera)** act on the active render camera at the current frame.
- The work camera's **Cameras > Projection** and **Cameras > Field of view** are for looking only. The render camera's own settings (**Focal length**, **Cameras > Focus distance**, **Near clip**, **Far clip**) are listed under **Cameras > Render camera**.
- Key commands work on the selection. They are bound in **Animate** and **Edit** only, so `S` does nothing in **Draw**.
- An animated value you change but do not key shows **Changed but not keyed: click to key, or change frame to discard** on its key button. Key it before you change frame. Whether an Alt-drag move of an animated camera behaves the same way is not verified.

### If it doesn't work

> - **The camera will not rotate or move** — the render camera is locked (it also relocks after 30 s idle). Unlock it with `Ctrl+Shift+L` and select the camera again.
> - **Zooming did not change my render** — the wheel zooms only the view. Move the camera or change **Focal length** instead; `Ctrl+0` resets the view.
> - **My new camera is not used** — a new camera is not the render camera until you click **Cameras > Cut here** on its row.
> - **S does nothing** — you are in **Draw**, or nothing is selected. Switch to **Animate** and select the camera.
> - **The orbit rig spins around the wrong point** — the Orbit group sits at the scene origin. Move the Orbit group (not the camera) to the point you want to circle before keying.

### Related

- [Depth planes, fog and focus blur](#page-tutorials-depth-planes-and-blur)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Cameras panel](#page-reference-panels--panel-cameras)
- [View menu](#page-reference-menus--menu-view)
- [Scene menu](#page-reference-menus--menu-scene)

<a id="page-tutorials-look-through-cameras"></a>

## Look through any camera

*Source: docs/help/tutorials/look-through-cameras.md*

Switch a view to any camera, or to the work camera, without keying a camera cut. Looking through a camera only changes what that view shows: it never changes the shot, the document or the render, and it is not an undo step. When you like what you see, you can make the shot use that camera.

**Workspace:** any · **Time:** ~5 min

### Steps
1. Make a second render camera: **Scene > New render camera**. You now have the original render camera and "Camera 2" (names may differ).
2. Look at the top left of the view. The camera picker there shows what the view looks through. By default the main view shows **Shot (follows cuts)** followed by the camera the cuts pick at this frame.
3. Open the picker and choose the new camera by name.
   *You should see:* the view jumps to that camera. The header now shows "viewing: <camera> · shot uses: <shot camera>" and a **Use for shot ▾** button, because the render would still use the shot's camera.
4. Press `Alt+.` (**View > Look through next camera**) a few times. It cycles through the render cameras and then the work camera. `Alt+,` (**View > Look through previous camera**) goes the other way. Both act on the view under the pointer.
5. Select a camera in the **Outliner** (or click its locator in a view) and press `Alt+C` (**View > Look through selected camera**). A double-click on a camera in the **Outliner** does the same.
6. In the **Cameras** panel, each camera row has a **👁 Look** button beside **Cameras > Cut here** and Select. The row of the camera that the view under the pointer looks through is highlighted. ▶ still marks the shot's camera at this frame.
7. To move the camera you are looking through, click the padlock next to the picker to unlock it. Locked (the default): navigation moves only the 2D view. Unlocked: Alt+drag and the manipulator move the camera itself.
8. To make the render use this camera, click **Use for shot ▾** and choose:
   - **Cut to this camera here**: adds a camera cut at the current frame.
   - **Use this camera for the whole shot**: replaces all cuts with one cut at frame 0.
   - **Back to shot**: return the view to the shot without changing anything.
   The first two are normal edits you can undo. The same two are in the View menu: **View > Cut to the viewed camera here** and **View > Use the viewed camera for the whole shot**.
9. Press `Alt+Shift+C` (**View > Back to shot (follow cuts)**) to make the view follow the shot again.

### Why it works / what to know
- The picker also offers **Work camera** and, under **Work camera, orthographic**, the quick views (front, back, left, right, top, bottom). Choosing **Work camera** again puts it back in perspective.
- In the split layout (**View > Layout: split render / work**, `Alt+2`) each view has its own picker, so both views can look through any camera.
- While a view looks through a camera, drawing, Follow View pages, "screen" width, picking, the manipulator, onion skin and depth effects (fog, depth of field, vignette) all use that view's camera. The resolution gate and overscan are drawn.
- Other cameras are drawn as frustums with their names. Click a camera's apex (its locator) to select it. The camera you look through is hidden.
- File renders follow the camera cuts. **Render > Camera** offers **Shot (follows cuts)** (the default) or one chosen camera for the whole render; the render panel's summary names the camera it will use.
- This feature was added just before this help was written. It is described from its code and its developer's notes; it has not been checked by hand with a real pen (not verified).

### If it doesn't work
> - **My new camera is not in the render.** — Looking through it does not change the shot. Use **Use for shot ▾** > **Cut to this camera here**, or **Cameras > Cut here**.
> - **Dragging moves the view, not the camera.** — The camera is locked. Click the padlock next to the picker.
> - **Alt+. does nothing.** — It acts on the view under the pointer; move the pointer over the view first. With only one render camera it cycles between that camera and the work camera.
> - **I can't see the camera I'm looking through in the view.** — It is hidden on purpose while you look through it. Look through another camera to see it.

### Related
- [Cameras: look around, frame the shot, animate the camera](#page-tutorials-cameras)
- [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- [Cameras panel](#page-reference-panels--panel-cameras)
- [View menu](#page-reference-menus--menu-view)

<a id="page-tutorials-forces-noise"></a>

## Make lines wander with a Noise force

*Source: docs/help/tutorials/forces-noise.md*

Add a Noise force so your drawn lines drift and boil, control how fast and how far they move, choose which strokes it touches and when it is active, and make a noise that follows your pen.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps

#### Add the force

1. Draw three or four strokes. Keep the Timeline at frame 0.
2. Choose **Forces > Add Noise**. You can also open the **Forces** tab (in **Draw**, **Edit** and **Animate**), pick **Noise** in the type list at the top and click **Forces > Add**.
   *You should see:* "Noise" in the force list with **Global** next to it, and the force's settings below. Nothing moves yet at frame 0 (see step 6).
3. Press `Space` to play.
   *You should see:* over the first second the lines bend away from where you drew them, then keep drifting slowly.

#### Make it move the way you want

4. **Strength** (25 for a new Noise) is how far the lines are pushed, in scene units (about pixels on the Home Plane). Try 60.
5. **Speed** (0.3 for a new Noise) is how fast the noise pattern itself changes. 0 freezes the pattern: the lines are bent but do not move. Try 1.5 for visible boiling.
6. **Frequency** (0.008) sets the size of the swirls: smaller numbers give larger, slower shapes. **Octaves** (2) and **Roughness** (0.5) add finer detail. **Noise** switches between **Curl (smooth flow)** and **Simplex (rough)**. **Seed** gives a different pattern.
7. **Timing** decides when the push starts:
   - **After drawn** (the default for a new force): the strength ramps from 0 to full over **Rise** seconds (1 s), after **Delay** seconds (0 s), counted from the moment the line appears in the timeline: its drawing's first frame, or the moment a draw-on head passes that part of the line.
   - **From origin**: full strength from the first frame. Lines are already bent at frame 0.
   - **Age as travel**: the line travels along the noise flow and keeps going further the longer it has existed (**Steps** sets the accuracy).
8. **Target** decides what moves: **Strokes (bend the line)** moves the line itself, **Particles (move dots)** scatters only the dots of particle Looks, **Both** does both (the default). **Stroke amount** and **Particle amount** scale each part.

#### Choose what it touches

9. **Forces > Reach** sets where the force is attached: **Global (whole scene)**, a layer, a surface, a group, or one of the last strokes you selected. A local force moves with its owner. Tip: if a group or surface is selected when you add a force, it is attached to it.
10. **Affects** narrows it further: **All in reach**, **Only listed** or **All except listed**, with the ids typed in **Forces > Listed ids** (stroke, group, layer or Look ids).
11. A new Noise has **Falloff shape** **Infinite**, so it reaches everything in its reach. Set it to **Sphere** and set **Radius** to limit it to an area around the force.

#### Choose when it is active

12. In the **Forces** tab, under the **Active** heading, set **From frame** and **To frame** (-1 = project start / end) and **Fade in** / **Fade out** in frames. The badge next to the heading says whether the force is on, off (and why) or fading at this frame.
13. Or do it in the Timeline: in the **Frames** tab, open the **Effects** row below the layers. Each force has a bar. Drag the bar to move its range, drag an end to trim it, drag the small handles at the top to set the fades. The round button at the left of the row switches the force on or off at the current frame (it sets a key if **Enabled** is keyed).
    *You should see:* the bar's height follows the strength factor, with slopes for fades.

#### Place forces by hand and ride the brush

14. Press `Shift+F` for the **Force** tool. Click empty space on the active surface to place a force of the type picked in the **Forces** tab. Drag a force's centre to move it. Alt + drag on a centre changes its radius. Tick **Forces > Show** to see the force outlines.
15. With the Noise selected, click **Forces > Bind to brush** under **Ride a line**. Set **Falloff shape** to **Sphere** and **Radius** to about 150.
16. Draw over your earlier strokes with the **Brush**.
    *You should see:* the noise follows the pen and pushes the ink under it while you draw. At pen-up the new stroke gets its own copy of the force riding its head, and a draw-on at your drawing pace, so playback repeats the gesture.
17. **Forces > Force-only brush (no ink)** makes the brush leave no ink, a pure force gesture. **Forces > Bind To...** then a click on a stroke with the Force tool binds a force to that stroke's draw-on head instead. **Forces > Unbind** undoes the binding.

### Why it works / what to know

- Forces are pure functions of time: any frame can be shown directly and scrubbing backwards gives the same picture. There is no simulation to run.
- **Why noise seems to stop.** With **After drawn**, the first **Rise** second carries the line from where you drew it to its fully pushed shape. That move is large and fast. After it, only the noise pattern's own change is left, driven by **Speed**; at the default 0.3 with large swirls it is slow, so the line seems to stop. Raise **Speed** or use **From origin**. The force also stops if its active range ends (**To frame**), if **Enabled** is keyed off, or when the stroke's drawing ends on its layer.
- The bar at the very bottom of the Timeline tabs (with **Fit**) is not a force range: it only zooms and scrolls the frames you see.
- At most 32 enabled forces act at once.
- **Which forces move dots.** Every force type moves dots with **Particles (move dots)** or **Both**, a Vector field included (the dots follow the painted field while the line stays where it is). Two types only bend the line: Follow path and Attract to shape. With **Particles (move dots)** they do nothing.
- A stroke, group, surface or layer can override what forces do to it with **Forces act on** (in the **Inspector** for a selected stroke, and in the **Effects** tab).
- Every number in a force can be keyed, like any property.
- Forces were tested with synthetic pen events, not a real tablet (not verified with a pen).

### If it doesn't work

> - **Noise stops after a second** — the **After drawn** ramp has finished and **Speed** is low. Raise **Speed** (1 to 2) or set **Timing** to **From origin**.
> - **Nothing moves at all** — **Speed** is 0, the force is disabled in the list, or the current frame is outside **From frame** / **To frame**. Check the badge under **Active**.
> - **A Follow path or Attract to shape force does nothing** — its **Target** is **Particles (move dots)**. These two types only bend the line: set **Strokes (bend the line)** or **Both**.
> - **Only the dots move, not the line** — **Target** is **Particles (move dots)**. Set **Both** or **Strokes (bend the line)**.
> - **The brush-bound force moves the whole drawing** — **Falloff shape** is still **Infinite**. Use **Sphere** with a small **Radius**.
> - **The force gizmos are in the way** — **View > Show working objects** (`Alt+G`) hides every working object at once (forces, fields, fluid, symmetry axes, surface grids, cameras, motion paths); **View > Show forces, fields and fluid** hides only these. Nothing changes in the animation or in renders.
> - **Some strokes ignore the force** — they are outside its **Forces > Reach** or excluded by **Affects**, or their **Forces act on** is **No forces**.

### Related

- [Wave and cymatics](#page-tutorials-wave-and-cymatics)
- [Fluid](#page-tutorials-fluid)
- [Echoes and dashes](#page-tutorials-echoes-and-dashes)
- [Animate a line on](#page-tutorials-animate-a-line-on)
- [Forces panel](#page-reference-panels--panel-forces)
- [Force tool](#page-reference-tools--tool-force)
- [Forces menu](#page-reference-menus--menu-forces)

<a id="page-tutorials-wave-and-cymatics"></a>

## Ripples and sand patterns: Wave and Cymatics plate

*Source: docs/help/tutorials/wave-and-cymatics.md*

Send ripples through your lines with a Wave force, and gather particle dots into Chladni-plate patterns with a Cymatics plate. Both are forces, set in the same Forces tab as Noise.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps

#### Wave

1. Draw several long strokes across the middle of the frame.
2. Choose **Forces > Add Wave**. The force is placed at the centre of the active surface and selected. Its settings show in the **Forces** tab (in **Draw**, **Edit** and **Animate**).
   *You should see:* the lines ripple in rings around the frame centre, but they do not move when you play. A new Wave has **Speed** 0.
3. Set **Speed** to 1 and press `Space`.
   *You should see:* the rings travel outward. Speed is in waves per second; a negative value makes them travel inward.
4. Adjust the shape. Starting values of a new Wave:
   - **Strength** 12: how far the line moves at a crest, in scene units.
   - **Wavelength** 120: distance between crests, in scene units.
   - **Radius** 800 with **Falloff** **Linear**: the ripple fades to nothing 800 units from the centre.
   - **Phase** 0°: shifts the crests.
   - **Pulse** 0 Hz: above 0, the whole wave swells and shrinks this many times per second (a standing wave).
   - **Timing** **From origin**: the wave acts from the first frame.
5. **Source** sets the wave's shape: **Point (rings)**, **Line (X axis)** or **Plane (travels along X)** (straight fronts moving sideways).
6. **Direction** sets which way points are pushed: **Radial** (toward and away from the source, the default), **Along the line** (along each stroke, so dots slide), **Along surface normal** or **Fixed axis (Z)**. On a plane facing the camera the last two push toward and away from the camera, so look at them in the work view (`Alt+2`).
7. Move the wave's centre with the **Force** tool (`Shift+F`): drag the centre. Alt + drag on the centre changes **Radius**.

#### Cymatics plate

8. Draw a dense patch of strokes with a particle Look (the default Look in a new project is a particle Look). Delete or switch off the Wave (untick it in the force list).
9. Choose **Forces > Add Cymatics plate**.
   *You should see:* the dots jump onto a pattern of lines. Only the dots move: a new plate has **Target** **Particles (move dots)**.
10. Starting values of a new Cymatics plate:
    - **n** 3 and **m** 5: the two mode numbers. Different pairs give different figures; equal numbers give a plain grid. Try 2 / 7, 4 / 6.
    - **Plate size**: the width of the square plate, centred on the force. It is set to the project's larger side (1920 in a 1920 x 1080 project). Dots outside the plate do not move.
    - **Strength** 40: the most a dot moves toward its nearest line, in scene units. Negative values push dots off the lines.
    - **Falloff shape** **Infinite**, **Timing** **From origin**.
11. To watch the pattern form, set **Timing** to **After drawn** and **Rise** to 2: the dots slide onto the lines over two seconds after the strokes appear. Or key **Strength** from 0 to 40 with its key button.
12. To bend the lines themselves onto the pattern, set **Target** to **Strokes (bend the line)** or **Both**.

### Why it works / what to know

- Both forces are pure functions of time, like every force. The Cymatics plate has no time term: it only changes when you key its settings or use a timing ramp.
- **n**, **m**, **Strength**, **Wavelength** and the other numbers can all be keyed, so you can morph from one figure to another.
- The plate and a **Point (rings)** wave use the force's own axes. A new force has no rotation; on a rotated surface the result is not verified.
- **Particles (move dots)** moves only dots of particle Looks. A line or ribbon Look needs **Strokes (bend the line)** or **Both** to change.
- Active range, fades, **Forces > Reach** and **Affects** work as for any force; see [Make lines wander with a Noise force](#page-tutorials-forces-noise).

### If it doesn't work

> - **The wave does not move** — a new Wave has **Speed** 0. Set it to about 1.
> - **The Cymatics plate does nothing** — the strokes have a line or ribbon Look and the plate's **Target** is **Particles (move dots)**. Use a particle Look or set **Target** to **Both**. Also check the strokes are inside **Plate size** around the force.
> - **Only part of the drawing ripples** — the wave fades out at **Radius** (800). Raise it, or set **Falloff** to **None**.
> - **Normal or Z direction shows nothing in the render view** — those push toward the camera. Check in the work view, or use **Radial**.

### Related

- [Make lines wander with a Noise force](#page-tutorials-forces-noise)
- [Audio-driven animation](#page-tutorials-audio-driven)
- [Looks](#page-tutorials-looks)
- [Forces panel](#page-reference-panels--panel-forces)
- [Forces menu](#page-reference-menus--menu-forces)

<a id="page-tutorials-fluid"></a>

## Fluid: push lines with a simulated flow

*Source: docs/help/tutorials/fluid.md*

Draw a line that blows a stream of fluid, a line it cannot pass, and lines that get carried along, then run the simulation and play it back. Unlike other forces, fluid is simulated once and stored, so it has a Run step.

**Workspace:** **Draw** · **Time:** ~15 min

### Steps

#### Set up the strokes

1. On the Home Plane, draw one short stroke on the left: this will be the emitter. Draw one stroke a little to its right: this will be a wall. Draw a few loose strokes around them: these will be carried.
2. Select the left stroke (**Select stroke**, `V`) and choose **Forces > Mark as fluid emitter**, or open the **Fluid** tab (in **Draw**, **Edit** and **Animate**) and click **Fluid > Emitter** under **Mark selected strokes**.
3. With the emitter selected, set **Fluid > Direction**: **Along the line** (the default) blows in the direction you drew the stroke, **Sideways** blows across it, **Outward** blows away from it. **Fluid > Strength from** takes the push from the stroke's **Width** (default), **Pressure** or a **Constant**; **Emit amount** (1) scales it.
4. Select the second stroke and choose **Forces > Mark as fluid wall** (or **Fluid > Wall**). The flow cannot pass through its width.
5. Leave the other strokes unmarked. **Forces > Clear fluid marking** (or **Fluid > Carried**) turns a marked stroke back into a carried one.

#### Add the fluid

6. Choose **Forces > Add fluid to plane** (or **Fluid > Add to plane**). The fluid covers the project frame on the active plane. **Forces > Add fluid around selection** (**Fluid > Add to selection**) instead makes a box around the selected strokes, with some room around them.
   *You should see:* with **Fluid > Overlay** ticked, a dashed outline of the fluid area, the emitter drawn in orange with small direction ticks and the wall in red. **Fluid > Status** says **Not simulated**.
7. Read the estimate above the Run button: **Fluid > Grid** (solver and cache cells), **Fluid > Frames** (range and number of stored frames) and **Fluid > Cache size**. The default **Resolution** is 256 cells along the longer side.

#### Run it

8. Click **Run sim** in the **Fluid** tab, or choose **Forces > Run fluid sim**.
   *You should see:* a progress bar with the frame being simulated and a **Fluid > Cancel** button (**Forces > Cancel fluid sim** does the same). When it ends, **Last run:** shows the time, GPU or CPU, and the size, and the status reads **Up to date**.
9. Play (`Space`) or scrub. The carried strokes drift with the flow and bend around the wall. Scrubbing backwards shows the same frames: playback reads the stored cache.
10. To see the flow itself, click **Fluid > Arrows** or **Fluid > Streamlines** (available after a run).

#### Change and re-run

11. Move the emitter or change a setting such as **Vorticity**.
    *You should see:* the status turns orange: **Stale from frame** N. The old cache keeps playing until you re-run, and the fluid outline turns orange.
12. Click **Re-run sim**. **Fluid > Clear** (or **Forces > Clear fluid sim**) throws the cache away.

### Why it works / what to know

- **Main settings and defaults.** Effect: **Strength** 1 (1 = ink goes exactly where the flow carries it), **Target** **Both**, **Timing** **After drawn (lands, then drifts)**, **Edge falloff** **Smooth** over **Falloff width** 0.1 of the area, **Carry emitters/walls** off. Solver: **Resolution** 256, **Viscosity** 0, **Vorticity** 2 (curl detail), **Damping** 0.2, **Emitter strength** 2000, **Buoyancy** 0, **Gravity direction** 90° (up), **Boundary** **Closed box**, **Sub-steps** 2, **Speed** 1, **Start frame** 0, **End frame** -1 (project end), **Pre-roll** 0. Cache: **Cache resolution** 0 (same as solver), **Frame step** 1, **Dot map resolution** 64.
- **Scene forces as input** (0 = off) lets other forces, such as a Swirl, stir the fluid.
- **Fluid > Reach** is **Strokes on its plane** or **Whole scene**, like a force's reach.
- **Where the cache is saved.** Saved inside a .pdraw package (its sims folder) and, for the browser autosave, in the browser's private storage (OPFS). A single-file .pdraw.json does not carry the cache: run the sim again after opening it.
- **Size.** In a test, 61 frames at 256 x 144 took 27 MB (22 MB compressed). 240 frames at 256 x 256 is estimated at about 189 MB. Raise **Frame step** or lower **Cache resolution** to make it smaller.
- **Speed.** A 61-frame run at 256 x 144 took 2 to 7 s on an Intel Xe GPU. The first run in a browser session can take minutes while the GPU programs are prepared.
- **Fluid > Export sequence** and **Export frame** save the flow as a vector field, usable by a **Forces > Add Vector field** force without re-simulating.
- **Known limits.** The fluid is 2D, on one plane (no 3D solver). Walls are not pushed by the flow. At the particle stage a stroke uses one fluid only, and dots use at most 16 stored flow maps per frame. Not verified in the app: **Open** and **Wrap** boundaries, **MacCormack** advection, keyed settings during a run, and 1024 grids.

### If it doesn't work

> - **Nothing moves after adding the fluid** — the sim has not been run (**Not simulated**), or there is no emitter. Mark an emitter and click **Run sim**.
> - **My change has no effect** — the cache is stale and still plays the old result. Click **Re-run sim**.
> - **The emitter or wall stroke itself does not move** — marked strokes are not carried. Tick **Carry emitters/walls** if you want them to move too.
> - **The first run seems frozen** — the first run in a browser session can take minutes to prepare the GPU. Wait, or **Fluid > Cancel** and lower **Resolution**.
> - **The fluid is gone after reopening a file** — it was saved as a single-file .pdraw.json, which does not store sims. Run the sim again, and save as a .pdraw package.
> - **Strokes outside the box are not affected** — the fluid only covers its area, and fades at its edges (**Falloff width**). Use **Forces > Add fluid to plane** for the whole frame.

### Related

- [Make lines wander with a Noise force](#page-tutorials-forces-noise)
- [Baking and cache](#page-tutorials-baking-and-cache)
- [Fluid panel](#page-reference-panels--panel-fluid)
- [Forces menu](#page-reference-menus--menu-forces)

<a id="page-tutorials-comps"></a>

## Comps and clips (precomps)

*Source: docs/help/tutorials/comps.md*

A project can hold several timelines, called comps. You can place one comp inside another as a clip, then move, trim, retime, transform and fade it, like a precomp in After Effects. This page walks through all of it, from a second comp to nesting, Precompose and rendering.

**Workspace:** **Animate** · **Time:** ~20 min

### What a comp is
- **A comp** is one timeline with its own layers, drawings, strokes, cameras, forces, keys, length (**Frames**), size (**Width** × **Height**) and **Background**. Every project starts with one comp, named Main.
- **Shared by all comps:** Looks, the frame rate (**Frame rate**), the render and accumulation settings, and the project seed. A Look edited in one comp changes in every comp.
- **A clip** is one placement of a comp inside another comp. It lives on a **comp layer**, a Timeline row marked ▣ that holds clips instead of drawings. You cannot draw on a comp layer.
- **The main comp** (★) is the one "Main comp" renders and the Forge link use. It does not have to be the comp you have open.

If you know After Effects: a comp layer is like a track that can hold several precomp layers one after another. Each clip has its own Speed, Time remap, transform and opacity.

### Steps

#### Make a second comp
1. In the **Animate** workspace, draw something short that moves: for example a ball over 24 frames (see [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)).
2. Open the **Comps** panel (a tab in the right dock). It lists every comp with its length, seconds and size. The comp you are in is marked **open**.
3. Click **Comps > New** (or **Comp > New comp**). Type a name, for example Walk, and press Enter.
   *You should see:* a second row. The new comp is empty and gets the open comp's size, length and background. **Comps > Duplicate** copies a comp with everything inside it instead. **Comps > Rename** and **Comps > Delete** do what they say; Delete asks first when clips use the comp, and removes those clips too (undo brings them back).

#### Open comps and go back
4. Double-click the Walk row (or pick it and click **Comps > Open**).
   *You should see:* an empty viewport and timeline. With two or more comps, the **Timeline**'s tab row shows one tab per comp, and the status strip shows the open comp. Click a tab to open that comp.
5. Draw a few frames in Walk. Under **Open comp:** in the **Comps** panel, set **Frames**, **Width**, **Height** and **Background** for this comp only. The frame rate is shared, so it is not there.
6. Click the Main tab to go back. Opening a comp is an undo step, so `Ctrl+Z` can also take you back to the comp you were in.

#### Place a comp in another comp
7. In Main, drag the Walk row from the **Comps** panel onto the **Frames** tab of the **Timeline**. Let go on empty space or on the top or bottom edge of a row.
   *You should see:* a preview of where it lands while you drag, then a new comp layer named after the comp, holding one clip bar with the comp's name. The clip starts where you dropped it and is as long as the comp. Its strokes show in the viewport.
   Without dragging: pick the comp in the panel and click **Comps > Add to timeline** (**Comp > Add picked comp to timeline**). It goes on the active layer at the playhead if that is a comp layer with room, else on a new comp layer above the active layer.
8. Double-click the clip bar (or right-click it and choose **Open comp**, or **Comp > Open selected clip's comp**).
   *You should see:* Walk opens at the frame the clip shows at the playhead. The tab row now starts with **‹ Back** and a trail such as Main › **Walk**. Click **‹ Back** or a name in the trail (or **Comp > Back to parent comp**) to return to Main at the frame where the clip shows what you were looking at, with the clip selected.

#### Several clips on one comp layer
9. Drag Walk from the panel again, this time onto the middle of the comp layer's row.
   *You should see:* a second clip on the same row, at the nearest place where it fits. Clips on one comp layer never overlap: a comp layer shows at most one clip at a time. To show two copies at once, drop the second one on a row edge to get a second comp layer.

#### Move, trim, split and duplicate
10. Drag a clip's body to move it. It snaps to frames, the playhead, markers, the ends of other clips and drawings, and it never lands on another clip. Drag it up or down onto another comp layer to move it there. Escape during a drag cancels it.
11. Drag the left or right edge of a clip to trim it. The content stays where it is in time: trimming the start hides the first frames, it does not slide the animation.
12. Click a clip, put the playhead inside it and press S, or right-click and choose **Split at playhead** (**Comp > Split clips at playhead**). The clip becomes two clips that play on as before.
13. Ctrl+D, or **Duplicate** in the right-click menu (**Comp > Duplicate clips**), puts a copy straight after the clip (on a new comp layer if there is no room). `Ctrl+C`, `Ctrl+X` and `Ctrl+V` copy, cut and paste clips with their keys after you have clicked a comp layer; paste puts the first clip at the playhead. Delete removes the selected clips.
    Shift+click or Ctrl+click adds and removes clips from the selection, and dragging on an empty part of a comp layer selects the clips the box touches. Moving one of several selected clips moves them all.

#### Retime a clip
14. Select a clip. The **Inspector** shows it: **Clip of** and the comp's name, the **Comp** it shows, **Mode**, **Visible**, **Opacity**, the transform, and the Time group.
15. Set **Speed** to 50 (%). The clip gets twice as long and plays the same part of the comp at half speed. 200 plays it twice as fast in half the length. In the timeline, Alt+drag the clip's right edge to do the same by hand (stretch). **Speed…** in the right-click menu asks for a percentage; a negative value plays it backwards.
16. Tick **Reverse** (or **Reverse** in the right-click menu) to play the clip backwards over the same frames.
17. **Source in** is the first comp frame the clip plays. Change it to slip the animation inside the clip without moving the clip.
18. Drag the clip's right edge past the end of the comp. Then choose what plays there in the right-click menu under **Past the end of the comp**: **Nothing**, **Hold the last frame**, **Loop** or **Ping-pong**. The same setting is **Past the end of the comp** in the **Inspector**.
    *You should see:* with **Nothing**, the part past the end is hatched and shows nothing. With Loop or Ping-pong, small ticks mark each lap. The bar shows short marks for the clip's timing: the speed when not 100%, rev, loop, ping-pong, hold, freeze, remap, rendered, hidden.
19. Put the playhead on a pose you like and choose **Freeze frame here**. The clip holds that comp frame for its whole length. **Freeze** and **Freeze frame** are in the Time group and can be keyed. **Unfreeze** in the same menu turns it off.
20. For full control, choose **Time remap** in the right-click menu (or tick **key the comp frame** next to **Time remap** in the **Inspector**).
    *You should see:* a **Comp time** row with two keys that keep the current timing to start with. **Comp time** is the comp frame shown at each frame here. Go to a frame, type a value and click its key button (◇) to add a key: hold a pose, run backwards, speed up. Edit the curve in the **Curves** tab of the **Timeline**. Turning Time remap off goes back to Speed.

#### Transform and fade a clip, with keys
21. With the clip selected, use **Move**, **Rotate** or **Scale** in the viewport, or type values in the **Inspector**: **Position**, **Rotation**, **Scale** and **Anchor**. The anchor is the point of the comp (0 = the centre of its frame) placed at Position; rotation and scale turn around it.
22. Click a stroke of the clip in the viewport with **Select stroke**: it selects the whole clip, not the stroke. To edit the strokes, open the comp.
23. Key a fade: go to the clip's first frame, set **Opacity** to 0 and click its key button. Go 12 frames later, set it to 1 and key it again. Position, Rotation, Scale, Anchor, Opacity, Visible, Freeze, Freeze frame and Comp time can all be keyed. Keys are on this comp's frames, and they move with the clip when you move it.

#### In this scene or rendered separately
24. Right-click the clip and look under **Draw it**: **In this scene** (the default) or **Rendered separately**. The same choice is **Mode** in the **Inspector**.
    - **In this scene**: the comp's strokes join this comp's 3D scene and are drawn through this comp's camera. They are sharp at any zoom, sit in depth with your other strokes, get this comp's depth effects (fog, focus blur), and forces in this comp that reach the comp layer push them. The inner comp's own camera is not used, and its layers are flattened: their opacity is kept, but blend modes, isolation, feedback trails and imported meshes are not. Grain boil and similar shader motion follow this comp's clock, not the clip's.
    - **Rendered separately**: the comp is rendered through its own camera at its own size, with its own layer blend modes and meshes, and placed here as a flat picture you can move, turn and scale. Everything in it follows the clip's time, so a frozen clip stops boiling. Being a flat picture, it is one card for depth of field and depth sorting, and this comp's forces do not move its strokes. Its sharpness follows how large it is on screen.
    Pick **In this scene** for characters and props that should live in your scene's space and camera. Pick **Rendered separately** when the comp must look exactly as it does on its own (blend modes, its own framing), when it uses imported meshes, or when it should freeze or retime completely.

#### Nesting
25. Open Walk and place a third comp in it, then go back to Main. Main now shows Walk, which shows the third comp. Each level keeps its own timing and transform. Double-click through the levels; the trail shows the way back.
26. A comp cannot hold itself or a comp that already holds it. Such comps are greyed out in the **Comp** list of the **Inspector**, and **Comps > Add to timeline** explains why. Nesting stops after 16 levels.

#### Precompose selected layers
27. In Main, select two or more drawing layers next to each other (select their cells in the **Frames** tab, or the layers in the **Outliner**). With nothing selected, the active layer is used.
28. Choose **Comp > Precompose selected layers…** (`Ctrl+Shift+C`), or **Comps > Precompose…**.
    *You should see:* a dialog with **Name**, **Draw it** (**In this scene** or **Rendered separately**) and a short list of what will not come along, if anything applies to these layers. Click **Precompose**.
29. The layers move into a new comp with their strokes, keys, drivers and the nodes only they use; render cameras are copied, so the new comp shoots the same shot. A comp layer takes their place with one clip from frame 0 for the whole length, at normal speed and with no transform. The picture stays the same when the layers were next to each other in the stack. Double-click the clip to open the new comp. It is one undo step.
    Precompose does not carry: forces attached to the moved layers or strokes (they stay in this comp), fills whose outline strokes stay behind, Animate On setups (run **Animate > Animate On…** again inside the comp), selection sets, audio and markers.

#### Render a chosen comp, or the main comp
30. Make the comp you deliver the main comp: click the ☆ in front of its name in the **Comps** panel, click **Comps > Set as main**, or open it and choose **Comp > Set open comp as main**. The ★ moves to it.
31. In the **Render** panel, with two or more comps, a **Render > Comp** row appears: **Open comp** (what the viewport shows), Main comp, or any comp by name.
    *You should see:* when it is not the open comp, a note that it renders that comp with its own size, frames and camera. Frame range and size come from that comp. The choice lasts for this session; it is not saved in the project.

### Why it works / what to know
- **The open comp is the document.** Tools, panels and the timeline always work on the comp that is open. To edit what is inside a clip, open its comp.
- **Time maps frames to frames.** Clip timing is in this comp's frames; the frame rate is shared by every comp.
- **Keys inside a comp follow the clip's time**, fractions included: a clip at 50% plays keys, tweens, draw-on, forces and fluid caches in slow motion.
- **Undo** follows you: an edit made in another comp is undone after the step that opened that comp is undone.
- The limits of clips are listed in [Known limitations](#page-known-limitations--comps-and-clips).

### If it doesn't work
> - **"... is a comp layer: draw on a drawing layer"** — the active layer is a comp layer. Click a drawing layer, or double-click a clip to open its comp and draw there.
> - **The comp will not go into the timeline** — it already contains the comp you are in (it would loop), or it is the comp you are in. The **Comps** panel says which.
> - **A dropped clip landed on a new row** — there was no room on that comp layer, or you let go on a row edge. Clips on one comp layer cannot overlap.
> - **The clip shows nothing for a while** — the clip runs past the end of its comp with **Nothing** (hatched). Pick **Hold the last frame**, **Loop** or **Ping-pong**, or trim it.
> - **A frozen clip still shimmers** — in **In this scene** mode, grain boil follows this comp's clock. Use **Rendered separately**.
> - **The clip looks different from its comp** — in **In this scene** mode it uses this comp's camera and drops inner blend modes and meshes. Use **Rendered separately**.
> - **S, Delete or Ctrl+C act on strokes or cells, not clips** — click the comp layer in the timeline first; the keys follow the last thing clicked there.

### Related
- [Frame-by-frame drawing with onion skin](#page-tutorials-frame-by-frame-onion-skin)
- [Select, move and transform](#page-tutorials-select-move-transform)
- [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- [Known limitations](#page-known-limitations--comps-and-clips)
- [Menus reference](#page-reference-menus--menu-comp)

<a id="page-tutorials-accumulation-rendering"></a>

## Accumulation passes and matching the viewport to the render

*Source: docs/help/tutorials/accumulation-rendering.md*

You will turn on accumulation passes so grainy particle strokes render as smooth tone, make the viewport show what the render will give, and see what each setting costs.

**Workspace:** **Render** · **Time:** ~10 min

### Steps

1. Draw a few particle strokes in **Draw**, or use **Help > Add demo strokes**. Then click **Render**.
2. Open the **Quality** panel. Under **Quality > Accumulation passes**, set **Passes** to 16. The default is 1, which means off.
   *You should see:* nothing changes in the viewport yet. The viewport draws one pass unless you ask for more (next step).
3. Turn on **Progressive viewport**.
   *You should see:* when you stop moving, the grain smooths out over a moment. The status strip shows the pass count, for example "16 passes".
4. Press `Alt+1` (**View > Layout: render camera only**) so the viewport looks through the render camera.
5. Press `Ctrl+0` (**View > Reset view**) to clear any zoom, pan or rotation of the view.
6. Open the **Render** panel and read the box **Render > This render uses** at the top.
   *You should see:* "Passes 16 (Quality panel)", whether depth of field is on, the camera, the output size, and a time per frame.
7. Click **Render > Render current frame**.
   *You should see:* a job in the queue at the bottom of the panel. When it is done, compare the image with the viewport. They should match.
8. To add motion blur, turn on **Render > Motion blur**. Set **Render > Shutter** (degrees, default 180) and **Render > Sub-frames** (default 4).
   *You should see:* the summary line now reads "16 × 4 motion-blur sub-frames = 64", and the time per frame goes up about four times.
9. Read the line under the quality settings: "N pass-render(s) per frame". That number is the cost of one frame.

### Why it works / what to know

**What a pass is.** Each pass draws every particle again with a different random seed. The passes are then combined. With many passes the grain averages into smooth tone. Passes are fixed per frame number, so a frame renders the same every time.

**Where the settings are.** The number of passes is a project setting in the **Quality** panel. The **Render** panel does not have its own pass count. A file render always uses the project's **Passes**. The progressive viewport adds passes up to the same number, but no more than **Viewport pass limit** (default 64). So with Passes at 64 or less, the settled viewport is the render.

The other accumulation settings in **Quality**:

- **Combine**: **Density (sum at 1/N)** (default) draws each pass at 1/N strength and adds them up. **Average** draws each pass at full strength and averages them.
- **Opacity compensation** (default on): keeps the total ink the same when you change the pass count (Density mode).
- **Dot size scale** (default 1, 0.05–4): dot size while accumulating. Smaller dots with many passes read as tone.
- **Sub-pixel jitter** (default on): moves each pass by less than a pixel. This smooths edges.
- **Spread across shutter** (default off) and **Shutter** (default 0.5 frames): each pass at a slightly different time, which gives motion blur from the project itself.
- **Accumulation seed**: re-rolls the grain.
- A Look or a layer can opt out with its own **Accumulate** switch. It is then drawn once.

**Why the viewport can differ from the render.** Check these:

| Difference | Cause | To match |
|---|---|---|
| Render is smoother | **Progressive viewport** is off, so the viewport draws one pass | Turn it on, and stop moving for a moment |
| Render framing differs | You are looking through the work camera, or the view is zoomed or rotated | `Alt+1`, then `Ctrl+0`. View zoom, pan, rotation and flip never move the camera and are not rendered |
| Render has finer grain | **Final quality** (Quality panel, default 1) or **Render > Dot density ×** (default 1) above 1: more, fainter dots in renders only | Set both to 1 to compare |
| Smoother ribbons in the render | **Render > Ribbon tess. ×** above 1 | Set it to 1 |
| Render has motion blur | **Render > Motion blur** is render-only | Turn it off to compare |
| Transparent background | **Render > Background** is off by default | Turn it on to render the background colour |
| Viewport looks thin while you move, draw, play or scrub | **Draw fewer dots** (default While interacting): on a heavy scene only part of the dots draw, to hold the **Target frame rate** | Wait a moment; the full count comes back. Set **Draw fewer dots** to Never to always see every dot |
| Bakes look different | Renders do not use bakes unless **Final renders use bakes** is on (default off) | See [Baking and the image cache](#page-tutorials-baking-and-cache) |
| A different camera | **Render > Camera** is set to one camera instead of **Shot (follows cuts)** | Pick the camera you are looking through |

**Cost.** A frame costs about passes × motion-blur sub-frames × supersampling² renders. **Render > Supersampling** at 2× is four times the work; at 4× it is sixteen times. Very large sizes are split into tiles, which adds more time. The Render panel's time estimate comes from the viewport until you have rendered once, then from the last render.

In the viewport, accumulation only costs time while it is settling. It pauses while you draw. On a built-in Intel graphics chip, high pass counts settle slowly; see [Getting started](#page-getting-started) for using the fast graphics card.

The **Quality** panel shows the live numbers at the top: dots × passes, fill, CPU and GPU time per frame.

### If it doesn't work

> - **Progressive viewport does nothing** — **Passes** is 1. Progressive viewport needs Passes above 1. Raise Passes.
> - **The Render panel says "accumulation off"** — the project's **Passes** is 1. Raise it in the **Quality** panel; the Render panel has no pass setting of its own.
> - **The viewport never settles** — something is animating or the view keeps moving, so it restarts. Stop playback and stop moving the view.
> - **Render is much darker or lighter than the viewport** — **Opacity compensation** is off, or **Combine** was changed. Turn compensation back on.
> - **Rendering is very slow** — passes × sub-frames × supersampling² is large. Lower one of them, or check that the fast graphics card is in use (**Help > About Particle Drawing**).

### Related

- [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- [Baking and the image cache](#page-tutorials-baking-and-cache)
- [Depth planes and blur](#page-tutorials-depth-planes-and-blur)
- [Cameras](#page-tutorials-cameras)
- [Render settings reference](#page-reference-render-settings)

<a id="page-tutorials-baking-and-cache"></a>

## Baking and the image cache

*Source: docs/help/tutorials/baking-and-cache.md*

You will bake a heavy drawing to an image so the viewport stays fast, see which strokes the automatic image cache is drawing from images, and learn what makes either one redraw.

**Workspace:** **Draw** · **Time:** ~10 min

### Steps

1. Draw a dense drawing, or use **Help > Add demo strokes** a few times.
2. Look at the status strip at the bottom. Find the readout that starts with **Cache**, for example "Cache 12/14".
   *You should see:* the first number is strokes drawn from cached images, the second is all strokes. Strokes you just drew count as live for a moment, then join the cache.
3. Hover the Cache readout.
   *You should see:* cached and live strokes, live dots, hits, renders, invalidations and the memory the images use.
4. Click the Cache readout.
   *You should see:* strokes drawn from cached images tinted green, live strokes tinted red, and "(tint)" in the readout. Click again to turn the tint off.
5. Now a manual bake. Use **Render > Bake drawing to image**.
   *You should see:* nothing changes in the picture. The drawing on the current frame is now drawn from one image.
6. Open the **Quality** panel. Scroll to **Quality > Bake to image**.
   *You should see:* your bake in the list, with **Quality > More**, **Quality > Re-render** and **Quality > Unbake** buttons.
7. Edit one of the baked strokes (move it, or change its Look).
   *You should see:* the bake shows "(stale)" in the list. Its strokes draw live until it re-renders, which happens by itself when the view has been idle for **Auto bake after** (default 2 s).
8. Draw a new stroke, then click **Quality > More** on the bake to fold it in.
9. For more control, set **Quality > Scope**, **Quality > Kind** and the resolution, tick **Quality > Frame range (in/out or whole project)** if you want every frame baked, and click **Quality > Bake**.
10. When you are done, use **Render > Unbake all** (or **Quality > Unbake all**).

### Why it works / what to know

There are two separate systems.

**1. The automatic image cache** works on its own. It needs no setup.

- Strokes that are not changing are drawn from cached images. Only changing strokes are drawn dot by dot.
- A new stroke joins the image under it about 0.4 s after you stop.
- Panning, zooming and rotating the view re-use the images, then sharpen them when you stop.
- Playback caches each frame. The cache holds up to 512 MB and drops the oldest images first.
- What makes strokes live again: editing them, editing their Look (only that Look's strokes), moving the camera, changing the canvas size, the pass count or accumulation settings, or the project seed. Animated strokes get a new image per frame.
- Orbiting a camera when no image fits draws the strokes live at reduced detail.
- Animated strokes (forces, grain that changes, draw-on, motion) cannot be cached. While you play or scrub they are drawn with fewer dots on a heavy scene (see the next part), and at full count when you stop.
- While an imported model is used as a blocker (it hides strokes behind it), the image cache and bakes are switched off.
- **File renders never use the image cache.** It only speeds up the viewport.

**Fewer dots while you work.** When a scene is too heavy to redraw in time, the viewport draws only a fraction of the dots while you interact (move the view or objects, draw, play, scrub, drag a slider) and the full count about 0.2 s after you stop. The dots that are drawn get brighter to keep the same amount of ink, so the picture looks grainier, not fainter. The settings are in the **Quality** tab under **Viewport and output**:

- **Draw fewer dots**: Never, While moving the view or objects, While interacting (the default), or Always (draft). **View > Draft viewport (fewer dots)** (`Alt+Q`) switches Always (draft) on and off.
- **Target frame rate** (24): the dot count drops only as far as needed to hold this rate, down to about 2 %. A light scene keeps every dot. Raise it for a smoother, grainier viewport; lower it for more dots.
- **Interactive detail** (0.3): the fraction used in Always (draft) mode, and while interacting when **Target frame rate** is 0.
- The status strip shows "LOD" and a percentage while fewer dots are drawn.
- Fewer dots only help when the dots are what is slow. A scene with very many strokes also costs time per stroke; when that is the larger part, the count stops dropping, and baking (**Render > Bake selection to image**) or hiding layers helps more.

**2. Manual bakes** are your choice and are saved as part of the project.

| Command | What is baked |
|---|---|
| **Render > Bake selection to image** | The selected strokes (needs a selection) |
| **Render > Bake drawing to image** | The drawing on the current frame |
| **Render > Bake layer to image** | The active layer |
| **Render > Bake drawing to surface card** | The drawing, as a flat image on its drawing surface |
| **Render > Re-render bakes** | Renders every bake again |
| **Render > Unbake all** | Removes every bake (the strokes stay) |

The menu commands bake the current frame at project resolution. The **Quality** panel has the full options:

- **Quality > Scope**: **Selection**, **Group of selection**, **Drawing (current frame)**, **Layer**, or **Everything below (and this layer)**.
- **Quality > Kind**: **View (through the camera)** bakes what the render camera sees, plus a 12.5% margin, so panning and zooming the view keep it valid; moving the render camera makes it stale. **Surface (card on the plane)** bakes a flat card on the stroke's surface.
- **Quality > Resolution (x project)** (View kind, 0.25–4) or **Quality > Texels per unit** (Surface kind).
- **Quality > Frame range (in/out or whole project)**: bake every frame between the in and out marks, or the whole project.

Baked strokes stay editable and can still be picked. Editing one makes its bake stale; it draws live until it re-renders when the view is idle.

**Bakes and file renders.** By default a file render ignores bakes and draws every stroke at full quality. Turn on **Final renders use bakes** in the **Quality** panel only if you want the baked images in the render.

**Bake images are not saved in the file.** The project keeps the list of bakes, not the pictures. After opening a project, or after a reload, the strokes draw live until the bakes render again. Use **Quality > Re-render all** if a bake shows "(not shown)" or "(stale)".

**Layer Auto bake.** The layer setting **Auto bake** (default off) and **Auto bake over** (default 2,000,000 dots) came before the image cache. The viewport now ignores layer Auto bake because the image cache does that job.

### If it doesn't work

> - **The Cache readout is missing** — the graphics engine did not start, or this browser has no WebGPU. Check **Help > About Particle Drawing**.
> - **Most strokes stay red with the tint on** — they are changing every frame (animated, forces, smear) or you are editing them. That is expected; they cannot be cached.
> - ****Render > Bake selection to image** is greyed out** — nothing is selected. Select strokes first.
> - **The picture turns grainy while I draw or play** — the scene is heavy and the viewport is drawing fewer dots to keep up. It fills in when you stop. Set **Draw fewer dots** to Never to switch this off, or lower **Target frame rate**.
> - **A bake stays "(stale)"** — the view is not idle long enough. Stop moving, or click **Quality > Re-render**.
> - **The render does not match the baked look** — renders ignore bakes by default. Turn on **Final renders use bakes**, or unbake.
> - **Bakes disappear after reopening** — the images are not saved in the file. Click **Quality > Re-render all**.

### Related

- [Accumulation passes and matching the viewport](#page-tutorials-accumulation-rendering)
- [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- [Getting started](#page-getting-started) (fast graphics card)
- [Render settings reference](#page-reference-render-settings)

<a id="page-tutorials-render-sequence-and-video"></a>

## Render a sequence and video

*Source: docs/help/tutorials/render-sequence-and-video.md*

You will render a PNG sequence with a transparent background, make an MP4 in the browser, and, with the helper and ffmpeg, make H.264, H.265 or ProRes video. You will also add depth and stroke-id passes and sound.

**Workspace:** **Render** · **Time:** ~15 min

### Steps

1. Click **Render** (or use **Render > Render settings…**). Open the **Render** panel.
2. Check where files will go, under **Render > Files go to**:
   - **local helper** (green): the helper is running; frames go to `<helper folder>/renders/<name>/`.
   - **folder** (blue): Chrome or Edge; you pick a folder once per session.
   - **zip download** (orange): everything downloads as one `.zip` at the end.
   The list next to it lets you force **Helper**, **Folder** or **Zip**. **Render > Refresh** looks for the helper again.
3. Under Range, set **Render > Frames**: **All**, **In / out marks**, **Custom** or **Current frame**. **Render > Step** 2 renders every second frame.
   *You should see:* a line such as "240 frame(s): 0–239 at 24 fps".
4. Under Resolution, leave **Render > Size** at Project (the project's **Width** × **Height**, 1920×1080 by default), or pick a preset, a percentage or a custom size.
5. Under Format, set **Render > Image** to **PNG 8-bit RGBA**. Leave **Render > Alpha** at **Straight** for compositing in most programs. Leave **Render > Background** off for a transparent background.
6. Under Passes, keep **Beauty** ticked. Tick **Depth** and **Stroke id** if you need them for compositing.
7. Under Naming, check the example file name under **Render > Template**. The default is `{project}_{camera}_{pass}.{frame:05}.{ext}`, for example `shot_Camera_beauty.00007.png`.
8. Click **Render > Render current frame** first, as a quick check.
   *You should see:* a job in the queue at the bottom, then one file in the output place.
9. Click **Render > Render** (the button shows the frame count, such as "Render (240)"). In folder mode, pick a folder when asked.
   *You should see:* the job's progress bar, the current frame, time per frame and time left, with **Pause** and **Cancel** buttons.
10. For an MP4 in the browser: set **Render > Output** to **Video only** or **Frames + video**, **Render > Encoder** to **Browser (WebCodecs MP4)**, and tick **Render > Audio** to mix in the audio tracks. Render again.
    *You should see:* an `.mp4` next to the frames (or, for video only with zip output, a direct `.mp4` download).
11. For H.264 / H.265 / ProRes: start the helper (see below), click **Render > Refresh**, set **Render > Encoder** to **ffmpeg (helper)**, choose a **Render > Codec** and a **Render > Quality**, and render.
    *You should see:* PNG frames, then "ffmpeg…" in the job, then the video in `<helper folder>/renders/<name>/`.

### Why it works / what to know

**Where files go.** The app picks the best place by itself: the helper if it is running, otherwise a folder (Chrome and Edge), otherwise a ZIP. **Render > Render sequence** uses the same settings. If you do not pick a folder, or the browser refuses to show the folder dialog, the frames download as a ZIP instead and the job says **No output folder chosen: the frames download as a ZIP**. The folder you pick is remembered until you reload the page.

**Commands.**

| Command | What it does |
|---|---|
| **Render > Render sequence** | Adds a job with the Render panel settings and switches to **Render** |
| **Render > Render current frame** / **Render > Render current frame** | The current frame only, frames only (no video) |
| **Render > Playblast** / **Render > Playblast** | A quick MP4, downloaded directly (see below) |
| **Render > Mix audio to WAV** | Downloads `mix.wav` of the audio tracks between the in and out marks (or the whole project) |
| **Render > Save depth image (PNG)** | Saves a grey depth picture of the current frame from the viewport |

**Playblast.** It renders every frame of the project (not only the in/out range) at 50% size with the background on, and downloads `<project>_playblast.mp4` through the browser encoder. It uses the same render engine as a full render, including the project's accumulation passes, so with many passes it is not much faster than a real render.

**The queue.** Jobs run one after another. A running job can be paused, resumed and cancelled. If frames fail, **Re-render failed** renders only those frames. **Clear finished** removes finished jobs from the list. **Render > Defaults** resets the panel. The Render panel settings are remembered by the browser, not saved in the project.

**Alpha.** PNG and WebP keep transparency when **Render > Background** is off. JPG always gets the background colour. **PNG 16-bit RGBA** writes 16-bit files, but the engine's precision is 8-bit (plus supersampling). **Premultiplied** alpha is for programs that expect it.

**Extra passes.** Each is written as its own image sequence:

- **Alpha matte**: the coverage as a grey image.
- **Per layer**: one beauty sequence per visible layer, each with no background.
- **Depth**: distance from the camera, packed into an 8-bit PNG: red is the coarse value, green the fine value (16 bits together), white is near; blue marks pixels with a stroke. The job lists the near and far distances used. Always PNG.
- **Stroke id**: each stroke gets its own colour code; empty pixels are transparent. Always PNG.

Not verified: depth and stroke-id passes, and tiled renders (very large sizes), have not been checked by eye.

**Video in the browser (WebCodecs).** Makes an MP4 with H.264, or VP9 / AV1 if the browser has no H.264 encoder. Sound is AAC (or Opus). The **Render > Codec** and **Render > Quality** choices do not apply to the browser encoder; they are for ffmpeg only. Odd sizes get one black pixel of padding.

**Video with the helper and ffmpeg.** You need:

1. Node 22.6 or newer, and **ffmpeg** installed and on the PATH (or pass `--ffmpeg C:\path\to\ffmpeg.exe`).
2. In a terminal, in the project folder: `npm run helper`. To write renders somewhere else: `npm run helper -- --root "D:\Shots\myshot"`. The helper listens on `http://127.0.0.1:7878` (change with `--port`).
3. The terminal says whether ffmpeg was found. The Render panel says so too, under **Render > Files go to**.

The browser sends each finished frame to the helper, which writes it to `<root>/renders/<name>/`. At the end the helper runs ffmpeg on the PNG frames (and on `audio.wav` when sound is on). Codecs:

| **Render > Codec** | File | Notes |
|---|---|---|
| "H.264 (libx264)" | .mp4 | Plays everywhere |
| "H.265 10-bit (hvc1)" | .mp4 | Smaller files, 10-bit |
| "ProRes 422 HQ" | .mov | For editing |
| "ProRes 4444 + alpha" | .mov | Keeps transparency: turn **Render > Background** off |

**Render > Quality** for ffmpeg: **Draft**, **Standard**, **High** (default) or **Max**. Sound in MP4 is AAC 320 kbit/s; in MOV it is uncompressed PCM.

**Sound.** **Render > Audio** (default on) mixes the project's audio tracks for the rendered frames into the video. **Render > Mix audio to WAV** gives the same mix as a separate file. Not verified: playback of the sound in exported videos has only been checked as data, not by ear.

### If it doesn't work

> - **Frames download as a ZIP instead of going to a folder** — no folder was chosen, or the browser blocked the folder dialog. Choose **Folder** in the list, click **Choose folder…**, then render again.
> - **"ffmpeg needs the local helper (npm run helper)"** — the encoder is set to ffmpeg but the helper is not running. Start it and click **Render > Refresh**, or choose **Browser (WebCodecs MP4)**.
> - **"ffmpeg was not found on the helper machine"** — ffmpeg is not on the PATH. Install it, or restart the helper with `--ffmpeg <path>`.
> - **Warning "ffmpeg video is made from PNG frames"** — the image format is JPG or WebP. Set **Render > Image** to PNG.
> - **ffmpeg video is short or wrong with Step above 1** — ffmpeg reads consecutive frame numbers only. Use Step 1 for video.
> - **The PNGs have no background** — **Render > Background** is off (the default). Turn it on.
> - **"No WebGPU engine"** — the viewport could not start WebGPU. Use a current Chrome or Edge and check **Help > About Particle Drawing**.
> - **The render looks different from the viewport** — see [Accumulation passes and matching the viewport](#page-tutorials-accumulation-rendering).

### Related

- [Accumulation passes and matching the viewport](#page-tutorials-accumulation-rendering)
- [Baking and the image cache](#page-tutorials-baking-and-cache)
- [Audio-driven animation](#page-tutorials-audio-driven)
- [Render settings reference](#page-reference-render-settings)
- [File formats](#page-reference-file-formats)


---

<a id="section-problems"></a>

# Part: Problems

<a id="page-troubleshooting"></a>

## Troubleshooting

*Source: docs/help/troubleshooting.md*

Symptom, cause, fix. These come from real problems met while building and using the app. Items marked **(known gap)** or **(not verified)** are limits of the app today, listed in [Known limitations](#page-known-limitations).

### Pen and drawing

- **No pen pressure: every line is the same width, and the status strip shows the pen as a mouse.** — Windows is not passing pen data to the browser. In the Wacom Tablet Properties, under Mapping, turn on Use Windows Ink, then quit and reopen the browser. Draw a line and watch the **Pressure** number in the status strip move. Then calibrate in **Edit > Preferences: pen and tablet** (**Pen prefs** panel). See [Getting started](#page-getting-started). Real tablets have not been tested by the developers (not verified).
- **Pressure works, but the line is still the same width everywhere.** — Three common causes. (1) The brush's dynamics grid has no pressure-to-width cell, or it is off: check the grid in the **Brush** panel ([Pressure and width](#page-tutorials-pressure-and-width)). (2) The pressure calibration curve is flat: reset it in **Pen prefs**. (3) The line is on a plane that is out of focus: particle focus spreads the dots and line or ribbon Looks only fade, so the width differences disappear. Check **Focus distance** in the **Depth** panel ([Depth planes and blur](#page-tutorials-depth-planes-and-blur)).
- **Re-run dynamics does nothing.** — The line has no raw pen recording: **Brush > Keep raw** was off when it was drawn. **Stroke > Re-run dynamics on selection** skips such lines without a message. Redraw with Keep raw on.
- **I can't find Resample.** — It is a section of the **Edit** panel (right dock, **Draw** and **Edit** workspaces), not a menu item. Select the line first. See [Resample and smooth](#page-tutorials-resample-and-smooth).
- **The eraser does nothing.** — The line is on another layer and **Tool > Active layer only** is on, or the line is on a different frame. Make that layer active, or turn the option off. The eraser options are in the **Tool** panel; there is no separate Eraser panel.

### Lines that vanish

- **A line vanishes when the playhead moves.** — New drawings last one frame (the TVPaint rule), and a frame with no drawing shows nothing. Hold the drawing longer with **Animate > Hold longer** (`Alt+Shift+ArrowRight`) or drag the cell's right edge in the **Frames** tab, or draw on a persistent layer (**Animate > New persistent layer**). See [Animate a line on](#page-tutorials-animate-a-line-on).
- **A line draws itself on, then disappears at the end of Animate On.** — The drawing's exposure ends before the animation does. In the Animate On dialog, pick **Extend the drawing's exposure to frame** or **Move the strokes to a persistent layer (shown on every frame)** instead of **Leave it (the line disappears when its drawing ends)**.
- **Lines vanish after I made the project longer.** — Drawings that reached the old last frame now follow the new end automatically. A drawing that ended earlier keeps its length: hold it longer. Persistent layers always cover the whole project.
- **Everything disappears or turns to haze when depth of field is on.** — **Focus distance** is in scene units from the render camera, the same units as a surface's **Space > Depth** (the Home Plane is about 1575 units away with the default camera). A small number puts the sharp plane at the lens, so every particle Look spreads out and line Looks fade. Set it to 0 (use the camera's own focus) or to the Depth of the plane you want sharp. See [Depth planes and blur](#page-tutorials-depth-planes-and-blur).
- **The line is selected but nothing shows.** — It may be on a layer that is hidden, or isolated away: **Select > Isolate selection / show all** (`Shift+I`) toggles isolation.

### Moving, selecting, editing

- **I can't move strokes.** — Use **Select stroke** (`V`) and drag a selected stroke, or **Move** (`W`) and drag the manipulator. **Select only** (`Q`) never moves. See [Select, move and transform](#page-tutorials-select-move-transform).
- **Dragging on empty canvas selects nothing.** — Only **Select stroke** and **Edit strokes and points** draw a selection box. Move, Rotate and Scale do not. Press `V` or `T`.
- **R rotates the canvas instead of scaling.** — In **Draw**, `R` is **Rotate view**. Pick **Scale** in the tool strip, or work in **Edit**, where `R` is Scale. While the Edit tool is active, W / E / R / Y change its manipulator instead of switching tools.
- **The Edit panel says "Use the Edit tool (A)" but A frames everything.** — The label is out of date: the Edit tool is on `T` in both keymaps; `A` is **View > Frame all**. (App label bug.)
- **Clicking a Look changed my strokes.** — Strokes were selected, so the click assigned the Look to them. Press `Escape` to deselect first; then the click sets the Look for new strokes.

### Motion and effects

- **Noise "stops" after a second.** — The force's **Timing** is **After drawn**: its effect ramps up after the line is drawn (**Rise** 1 s) and then the motion is slow at the default **Speed**. Raise **Speed**, or set **Timing** to **From origin**. Also check the force's active range lane in the **Frames** tab. See [Make lines wander with Noise](#page-tutorials-forces-noise).
- **A new Wave does not move.** — A new Wave starts with **Speed** 0. Set it to about 1.
- **A force does nothing to some strokes.** — Its reach is a layer, surface, group or one stroke, or its affects list leaves them out, or the stroke switched it off. Check **Forces > Reach** and the **Effects** panel for that stroke.
- **Fluid changes have no effect.** — The simulation cache is stale (**Stale from frame**). Click **Re-run sim**.
- **The fluid is gone after reopening the project.** — A single-file `.pdraw.json` does not store simulations, and **File > Open project folder…** does not read the `sims/` folder back (known gap). Save as a `.pdraw` package, or re-run the simulation.
- **An echo shows no copies.** — The stroke does not move, so all copies sit on top of it. Animate the stroke, or set the echo's **Move**.
- **A smear drag leaves nothing.** — It touched no line its **Smear > Targets** setting allows. Set it to all visible lines.
- **Hue shift on symmetry copies does nothing.** — It is stored but not drawn yet (known gap).
- **An audio() expression has no effect.** — A misspelled track or signal name gives 0 without an error. Copy the track name from the **Timeline**'s **Audio** tab. See [Expressions](#page-reference-expressions).

### Cameras and the render

- **The render looks different from the viewport.** — The viewport usually draws one pass, at the view's zoom, possibly through the work camera; the render uses the render camera, the project size and all passes and sub-frames. Press `Alt+1` (**View > Layout: render camera only**) and `Ctrl+0` (**View > Reset view**), and turn on **Progressive viewport** to see the passes build up. See [Accumulation rendering](#page-tutorials-accumulation-rendering).
- **Zooming did not change my render.** — The wheel zooms the view only, never the camera. Move the render camera or change its **Focal length**.
- **The render camera will not move.** — It is locked (the padlock), and it locks itself again after a while idle. Unlock it with **View > Lock / unlock render camera** (`Ctrl+Shift+L`).
- **My new camera is not used by the render.** — A new camera only becomes the shot's camera from a cut: **Cameras > Cut here**, or "Use for shot" in the view header. See [Look through any camera](#page-tutorials-look-through-cameras).
- **Rendered PNGs have a transparent background.** — **Render > Background** is off by default. Turn it on for an opaque background.
- **The playblast takes long and renders the whole project.** — **Render > Playblast (quick MP4)** uses the full renderer, including accumulation passes, at half size, and renders every frame, not just the in/out range (its tooltip says otherwise; app bug).

### Speed

- **The viewport is slow or jerky.** — The browser is probably running on the built-in (integrated) graphics. In Windows: Settings > System > Display > Graphics, add or find your browser, Options, High performance, Save; then quit the browser completely and reopen it. Check which graphics card is used in the status strip (GPU) and in **Help > About Particle Drawing**. See [Getting started](#page-getting-started).
- **Still slow with the fast graphics card.** — Look at the **Cache** readout in the status strip: hover it for details, click it to tint cached strokes green and live strokes red. Many live strokes means something keeps changing them (a force, noise grain, a Look being edited). Bake finished parts (**Render > Bake layer to image**) or switch effects off while drawing. See [Baking and the cache](#page-tutorials-baking-and-cache).
- **Rendering files is very slow.** — Render cost grows with passes × sub-frames × supersampling². Lower **Passes**, **Render > Sub-frames** (shown when **Render > Motion blur** is on) or **Render > Supersampling** for tests.

### Files, autosave, brush library

- **My brush library (or the autosave) is empty.** — The browser keeps both per address. A different port, or 127.0.0.1 instead of localhost, is a different address with its own copy. Go back to the old address. To share a library between addresses, link the same folder with **Brush Library > Link library folder…**. See [Brush library](#page-tutorials-brush-library).
- **Number keys do not switch brushes.** — Library slots 1–9 work only in **Draw**.
- **The Save dialog did not open.** — The browser may refuse a file dialog that opens too long after the click (the app renders a preview image first). Try again; with heavy accumulation settings, lower them before saving (not verified).
- **The app opens on a different port than before.** — `npm run dev` uses Vite's default port (5173, or the next free one). The autosave and brush library belong to the address, so use the same port each time.

<a id="page-known-limitations"></a>

## Known limitations

*Source: docs/help/known-limitations.md*

What is not built, only partly built, or never checked. Taken from the developers' status notes (docs/STATUS.md in the repository) and from what the help writers found in the code. If a tutorial step involves something on this list, expect it might not work as described.

### Never verified
- **A real pen tablet.** Pressure, tilt, latency and palm rejection were only tested with synthetic pen events, never with a Wacom pen in hand.
- **The look of most panels at full size.** The developers' screenshots were small; layouts were checked by measurements.
- **By eye:** tiled renders, Save / Open through the file dialogs, sound output while scrubbing, feedback trails, and depth / stroke-id passes.
- **Audio:** the Audio tab drawing (waveforms, fade handles, signal lanes), the Drivers panel layout, the driven curve in the Curves tab, Mix audio to WAV download, audio in an exported MP4.
- **Fluid:** open / wrap boundaries and the MacCormack option in the app (tested in code only), keyed settings during a run, large (1024) grids.
- **Imported meshes:** the texture display mode, morph targets, "Show in file renders", rebinding after moving strokes onto a posed mesh, a real 1-million-triangle file in the browser.
- **Look through any camera** and **tweening** were added at the time this help was written and are documented from their code and notes.

### Not built yet
- Symmetry: per-copy hue / brightness shift (stored, not drawn), per-target reveal shape curves, and forces honouring the symmetry "forces before / after" switch.
- No Inspector controls for per-stroke Look overrides. There is no control to change the project's default Look.
- Driven values that have no keys do not appear in the Curves tab.
- Bake images are not saved in the project file (they are re-made). Onion skin ghosts use their own cache.
- Layer folders, cell thumbnails, retime warp markers, glTF ribbon export, Display P3 colour.
- Help > Quick start / a first-run tour.
- Forge node: planned, not started beyond the live link panel.
- Forces: simulated mode, lattice, collide (these force kinds do nothing).
- Forces: Follow path and Attract to shape only bend the line; with Target set to Particles (move dots) they do nothing. A Vector field moves dots from a copy of the field of at most 128 x 128 cells (the line uses the full field).
- Fluid: only one fluid per stroke at the particle stage (the strokes stage applies all); at most 16 backward maps per frame at the particle stage; walls are not pushed by the flow; no 3D solver.
- Audio: no spectrogram view.
- Line interpolation (in-betweens between drawings, Morph to, Blend strokes) is now built as tweening; see [Tweening between drawings](#page-tutorials-tweening). It is new and not verified by hand.
- Live drawing of millions of changing dots on an integrated graphics card is still slow.

### Partial or surprising behaviour
- At pen-up the particles of a line are laid out again; on long spirals the difference from the live line can be visible (about 2/255).
- 16-bit PNG output carries 8-bit precision from the engine (plus supersampling).
- Motion blur with an explicit (non-active) camera does not blur the camera's motion.
- The live brush Audio input shows the value at the pen while drawing and is exact only at pen-up.
- An Index driver on a single target counts its group / drawing siblings. A Link with a delay inside a loop is still reported as a loop.
- Bake to keys on a Line Curves lane driver writes nothing, although the button is shown.
- The ƒ button on a Line Curves lane drives only the first selected stroke; other lane buttons edit every selected stroke.
- **Render > Export Look preset** exports the Look for new strokes, not the selected stroke's Look.
- Bake smear always bakes as stroke and particles, whatever the smear's target says.
- Every tapped audio marker is named "beat".
- Deleting a `.pdbrush` file from a linked library folder deletes that brush from the library at the next refresh.
- **File > Open project folder…** does not read fluid simulations (`sims/`) back, although saving to a folder writes them.
- **Render > Playblast (quick MP4)** renders every frame with the full renderer at half size, not "viewport quality of the range" as its tooltip says.
- The video Quality setting has no effect on the in-browser (WebCodecs) MP4 encoder.
- The layer "Auto bake" switch is still shown, but the viewport now uses the automatic image cache instead.
- The camera's Aperture setting is not used.
- **Scene > Bake rig to keys (render camera)** bakes every frame of the project and replaces existing transform keys.
- The Space panel measures Depth from the work camera when the pointer was last over the work view; focus always uses the render camera, so the numbers can disagree.
- Mesh surfaces: the glTF node hierarchy is flattened into one mesh; deformation is computed on the CPU per frame; GPU memory for a deleted model is freed only on reload; one texture per model. While an invisible "blocker" mesh exists, the image cache and bakes are off.
- Label and tooltip slips: the Edit panel says "Use the Edit tool (A)" (the key is T); the eraser's "Size" is a radius in pixels; the status strip always says "Surface Home Plane", whatever the active surface is.
- The right dock in Draw shows many panel tabs; a first-run layout pass is still owed.

<a id="page-known-limitations--comps-and-clips"></a>

### Comps and clips
See [Comps and clips](#page-tutorials-comps).

**Clips drawn "In this scene"**
- Shader motion follows this comp's clock, not the clip's: grain boil, grain flow and loop, flipbooks, scrolling ribbon textures, focus-blur grain and the timing of forces that move dots. A frozen clip still boils, and a half-speed clip boils at full speed. Keys, drawings, tweens, draw-on, line forces and fluid caches do follow the clip's time. Use "Rendered separately" when everything must follow the clip.
- The inner comp's layers are flattened: their opacity is kept, but their blend modes, isolation and feedback trails are not, and its imported meshes are not drawn. Its own camera is not used.
- Strokes inside clips make no sound (stroke sound plays the open comp only).
- Onion skin shows no clips.
- Bakes and auto bakes do not cover strokes inside clips.
- Echo or symmetry set on the comp layer itself does not apply to the clip's strokes. Set them inside the comp.
- When forces that move dots reach a stroke both from inside its comp and from this comp, only the inner comp's apply. Forces that bend the line apply from both.

**Clips "Rendered separately"**
- Feedback trails on layers inside the clip are not drawn.
- Invisible "blocker" meshes are not applied inside the clip.
- The clip is one flat card for depth of field and depth sorting.

**All comps**
- Clips on one comp layer cannot overlap. To show two clips at the same time, use a second comp layer.
- The frame rate is shared by every comp.
- **Comp > Precompose selected layers…** does not carry forces attached to the moved layers or strokes (they stay behind, pointing at nothing), fills whose outline strokes stay behind, Animate On setups, selection sets, audio or markers. The picture stays the same only when the moved layers were next to each other in the layer stack.
- The comp chosen in the **Render** panel's Comp row is kept for the session only, not saved in the project.


---

<a id="section-reference"></a>

# Part: Reference

<a id="page-reference-menus"></a>

## Menus

*Source: docs/help/reference/menus.md*

Every menu and item in the menu bar, in menu-bar order. Keys: **Draw** uses the painter keymap, **Edit / Animate / Render** use the Maya keymap (see [Keyboard shortcuts](#page-reference-shortcuts)). An item marked "only in" is hidden in the other workspaces. Items ending in ">" open a submenu whose entries depend on the document.

Menus: [File](#page-reference-menus--menu-file) · [Edit](#page-reference-menus--menu-edit) · [Select](#page-reference-menus--menu-select) · [View](#page-reference-menus--menu-view) · [Stroke](#page-reference-menus--menu-stroke) · [Animate](#page-reference-menus--menu-animate) · [Forces](#page-reference-menus--menu-forces) · [Scene](#page-reference-menus--menu-scene) · [Comp](#page-reference-menus--menu-comp) · [Render](#page-reference-menus--menu-render) · [Help](#page-reference-menus--menu-help)

<a id="page-reference-menus--menu-file"></a>

### File menu

New, open and save projects, project folders, model import and file exports. Saving writes a `.pdraw` package by default; see [File formats](#page-reference-file-formats).

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| New | `Ctrl+Alt+N` | `Ctrl+Alt+N` |  |
| Open… | `Ctrl+O` | `Ctrl+O` |  |
| Open project folder… |  |  |  |
| Save | `Ctrl+S` | `Ctrl+S` |  |
| Save As… (.pdraw package or .pdraw.json) | `Ctrl+Shift+S` | `Ctrl+Shift+S` |  |
| Save As New Version (_v002) | `Ctrl+Alt+S` | `Ctrl+Alt+S` |  |
| Save to project folder… |  |  |  |
| Export SVG (frame 0, outlined strokes)… |  |  |  |
| Export Baked polylines JSON (all frames)… |  |  |  |
| Export Baked polylines CSV (all frames)… |  |  |  |
| Export USD BasisCurves (.usda)… |  |  |  |
| Import model (glTF, GLB, OBJ)… |  |  |  |

<a id="page-reference-menus--menu-edit"></a>

### Edit menu

Undo and redo, stroke clipboard, selection, and the preferences windows (keymap, pen and tablet).

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Undo | `Ctrl+Z` | `Ctrl+Z` |  |
| Redo | `Ctrl+Shift+Z` | `Ctrl+Shift+Z` |  |
| Copy strokes | `Ctrl+C` | `Ctrl+C` |  |
| Cut strokes | `Ctrl+X` | `Ctrl+X` |  |
| Paste strokes (active layer, this frame) | `Ctrl+V` | `Ctrl+V` |  |
| Duplicate strokes | `Ctrl+D` | `Ctrl+D` |  |
| Delete selected | `Delete` | `Delete` |  |
| Select all strokes in frame | `Ctrl+A` | `Ctrl+A` |  |
| Deselect | `Escape` | `Escape` |  |
| Preferences: Keymap… |  |  |  |
| Preferences: pen and tablet |  |  | Draw, Edit |

<a id="page-reference-menus--menu-select"></a>

### Select menu

Point-level selection (grow, shrink, invert, every 2nd, soft selection), grouping and isolate.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Toggle stroke / point level | `F8` | `F8` |  |
| Select all points | `Ctrl+Shift+A` | `Ctrl+Shift+A` |  |
| Grow point selection | `Ctrl+=` | `Ctrl+=` |  |
| Shrink point selection | `Ctrl+-` | `Ctrl+-` |  |
| Invert point selection | `Ctrl+I` | `Ctrl+I` |  |
| Select every 2nd point |  |  |  |
| Soft selection on / off | `Shift+B` | `Shift+B` |  |
| Group selection | `Ctrl+Shift+G` | `Ctrl+Shift+G` |  |
| Isolate selection / show all | `Shift+I` | `Shift+I` |  |

<a id="page-reference-menus--menu-view"></a>

### View menu

Zoom, rotate, flip and reset the view (the view never moves the render camera), playback, viewport layouts (render camera / split / work camera), work camera quick views and bookmarks, guides and manipulator size.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Zoom in | `=` | `=` |  |
| Zoom out | `-` | `-` |  |
| Rotate view left 15° | `Ctrl+[` | `Ctrl+[` |  |
| Rotate view right 15° | `Ctrl+]` | `Ctrl+]` |  |
| Flip view horizontally | `H` | `Shift+H` |  |
| Reset view rotation | `Shift+R` |  |  |
| Reset view | `Ctrl+0` | `Ctrl+0` |  |
| Draft viewport (fewer dots) | `Alt+Q` | `Alt+Q` |  |
| Simple mode (animation only) | `Alt+M` | `Alt+M` |  |
| Hide / show panels | `Tab` | `Tab` |  |
| Reset panel layout (this workspace) |  |  |  |
| Play / pause | `Space` | `Space` |  |
| Next frame | `.` | `.` |  |
| Previous frame | `,` | `,` |  |
| Layout: render camera only | `Alt+1` | `Alt+1` |  |
| Layout: split render / work | `Alt+2` | `Alt+2` |  |
| Layout: work camera only | `Alt+3` | `Alt+3` |  |
| Split: side by side / stacked |  |  |  |
| Frame selection | `F` | `F` |  |
| Frame all | `A` | `A` |  |
| Look through next camera | `Alt+.` | `Alt+.` |  |
| Look through previous camera | `Alt+,` | `Alt+,` |  |
| Look through selected camera | `Alt+C` | `Alt+C` |  |
| Back to shot (follow cuts) | `Alt+Shift+C` | `Alt+Shift+C` |  |
| Cut to the viewed camera here |  |  |  |
| Use the viewed camera for the whole shot |  |  |  |
| Show working objects | `Alt+G` | `Alt+G` |  |
| Show forces, fields and fluid |  |  |  |
| Show symmetry axes |  |  |  |
| Show surface grids |  |  |  |
| Show cameras and locators |  |  |  |
| Toggle motion paths |  |  |  |
| Work camera: front |  |  |  |
| Work camera: back |  |  |  |
| Work camera: left |  |  |  |
| Work camera: right |  |  |  |
| Work camera: top |  |  |  |
| Work camera: bottom |  |  |  |
| Work camera: match render camera |  |  |  |
| Work camera: save bookmark |  |  |  |
| Lock / unlock render camera | `Ctrl+Shift+L` | `Ctrl+Shift+L` |  |
| Manipulator: next axis space | `Alt+W` | `Alt+W` |  |
| Manipulator: bigger | `Ctrl+Shift+=` | `Ctrl+Shift+=` |  |
| Manipulator: smaller | `Ctrl+Shift+-` | `Ctrl+Shift+-` |  |
| Guides: grid | `Ctrl+'` | `Ctrl+'` |  |
| Guides: action / title safe |  |  |  |
| Guides: thirds |  |  |  |
| Reference image / video… |  |  |  |

<a id="page-reference-menus--menu-stroke"></a>

### Stroke menu

Operations on the selected strokes and points: Looks and ink colour, point and handle operations, curve type, symmetry, smear, brush library.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Re-run dynamics on selection |  |  |  |
| Apply active Look to selection |  |  |  |
| Apply ink colour to selection |  |  |  |
| Smear tool |  |  |  |
| Bake smear to shape keys |  |  |  |
| Animate smear head (24 frames) |  |  |  |
| Select smear targets |  |  |  |
| Smear on / off |  |  |  |
| Assign Look > |  |  |  |
| Insert point | `Insert` | `Insert` |  |
| Cut at selected point |  |  |  |
| Join strokes | `Ctrl+J` | `Ctrl+J` |  |
| Close stroke |  |  |  |
| Open stroke |  |  |  |
| Reverse direction |  |  |  |
| Break handles (corner) |  |  |  |
| Rejoin handles (smooth) |  |  |  |
| Symmetric handles |  |  |  |
| Convert to Bezier |  |  |  |
| Convert to NURBS (exact) |  |  |  |
| Convert to smooth NURBS (refit) |  |  |  |
| Symmetrize |  |  |  |
| Make symmetry real |  |  |  |
| Remove symmetry |  |  |  |
| Live symmetry on / off | `Shift+S` | `Shift+S` |  |
| Apply ink colour to selected strokes | `Ctrl+Alt+C` | `Ctrl+Alt+C` |  |
| Pick ink colour from selected stroke |  |  |  |
| Swap colours A/B | `X` | `X` | Draw, Edit |
| Add ink colour to swatches |  |  | Draw, Edit |
| Eraser mode: next | `Shift+K` | `Shift+K` | Draw, Edit |
| Key shape |  |  |  |
| Remove shape keys |  |  |  |
| Morph to… | `Ctrl+Alt+M` | `Ctrl+Alt+M` |  |
| Add morph target |  |  |  |
| Clear morph |  |  |  |
| Blend strokes… | `Ctrl+Alt+B` | `Ctrl+Alt+B` |  |
| Fill selection | `Ctrl+Shift+F` | `Ctrl+Shift+F` |  |
| Add selection to fill as hole | `Alt+H` | `Alt+H` |  |
| Remove from fill |  |  |  |
| Remove fill |  |  |  |
| Fill tool |  |  |  |
| Smaller brush | `[` | `[` |  |
| Larger brush | `]` | `]` |  |
| Next library brush | `Alt+]` | `Alt+]` | Draw, Edit |
| Previous library brush | `Alt+[` | `Alt+[` | Draw, Edit |
| Save current brush to library… |  |  | Draw, Edit |
| Save brush from selected stroke… |  |  | Draw, Edit |
| Rebind selected strokes to mesh at this frame |  |  |  |

<a id="page-reference-menus--menu-animate"></a>

### Animate menu

Frames, drawings, holds and cells (TVPaint-style), layers, onion skin, playback range, Animate On, keys, audio.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Previous frame | `ArrowLeft` | `ArrowLeft` |  |
| Next frame | `ArrowRight` | `ArrowRight` |  |
| Previous drawing | `ArrowUp` | `Alt+ArrowLeft` |  |
| Next drawing | `ArrowDown` | `Alt+ArrowRight` |  |
| First frame / in mark | `Home` | `Home` |  |
| Last frame / out mark | `End` | `End` |  |
| Play forward |  |  |  |
| Play backwards | `Alt+Shift+P` | `Alt+Shift+P` |  |
| Cycle loop / ping-pong / once |  |  |  |
| Play in–out range only |  |  |  |
| Real-time playback (drop frames) |  |  |  |
| Set in mark | `Alt+I` | `Alt+I` |  |
| Set out mark | `Alt+O` | `Alt+O` |  |
| Clear in/out marks |  |  |  |
| Add marker… |  |  |  |
| New drawing | `Alt+N` | `Alt+N` |  |
| Duplicate drawing | `Alt+D` | `Alt+D` |  |
| Blank frame | `Alt+B` | `Alt+B` |  |
| Hold longer | `Alt+Shift+ArrowRight` | `Alt+Shift+ArrowRight` |  |
| Hold shorter | `Alt+Shift+ArrowLeft` | `Alt+Shift+ArrowLeft` |  |
| Delete cells |  |  |  |
| Delete cells and close gap |  |  |  |
| Set on ones |  |  |  |
| Set on twos |  |  |  |
| Set on threes |  |  |  |
| Reverse cells |  |  |  |
| Stretch / retime cells… |  |  |  |
| Copy cells | `Ctrl+C` | `Ctrl+C` |  |
| Cut cells | `Ctrl+X` | `Ctrl+X` |  |
| Paste cells at playhead | `Ctrl+V` | `Ctrl+V` |  |
| New layer |  |  |  |
| New persistent layer |  |  |  |
| Duplicate layer |  |  |  |
| Merge layer down |  |  |  |
| Delete layer |  |  |  |
| Import audio… |  |  |  |
| Toggle onion skin | `O` | `O` |  |
| Onion skin: one more back | `Alt+=` | `Alt+=` |  |
| Onion skin: one fewer back | `Alt+-` | `Alt+-` |  |
| Onion skin: one more ahead |  |  |  |
| Onion skin: one fewer ahead |  |  |  |
| Tween between drawings | `Alt+T` | `Alt+T` | Draw, Animate |
| Tween key type > |  |  |  |
| Cycle tween / shape key type | `Alt+K` | `Alt+K` | Draw, Animate, Edit |
| Make key from in-between |  |  |  |
| Bake in-betweens to drawings |  |  |  |
| Bake in-betweens on twos |  |  |  |
| Remove tween |  |  |  |
| Key transform | `S` | `S` | Animate, Edit |
| Key position | `Shift+W` | `Shift+W` | Animate, Edit |
| Key rotation | `Shift+E` | `Shift+E` | Animate, Edit |
| Key scale | `Shift+R` | `Shift+R` | Animate, Edit |
| Toggle auto key |  |  |  |
| Key shape | `Alt+S` | `Alt+S` | Animate, Edit |
| Remove shape keys |  |  |  |
| Animate On… | `Ctrl+Shift+D` | `Ctrl+Shift+D` |  |
| Clear Animate On |  |  |  |
| Stroke sound (lines make sound) |  |  |  |
| Tap marker (in time with playback) | `Shift+M` | `Shift+M` |  |
| Split audio clips at playhead |  |  |  |
| New audio track |  |  |  |
| Audio timeline |  |  |  |

<a id="page-reference-menus--menu-forces"></a>

### Forces menu

Add forces of each kind, vector fields, echoes, fluids and the fluid simulation.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Add Gravity point |  |  |  |
| Add Vector field |  |  |  |
| Add Swirl |  |  |  |
| Add Noise |  |  |  |
| Add Wave |  |  |  |
| Add Cymatics plate |  |  |  |
| Add Tornado |  |  |  |
| Add Torus |  |  |  |
| Add Shell |  |  |  |
| Add Line attract |  |  |  |
| Add Twist string |  |  |  |
| Add Burst |  |  |  |
| Add Cone push |  |  |  |
| Add Recall |  |  |  |
| Add Freeze |  |  |  |
| Add Wind |  |  |  |
| Add Drift |  |  |  |
| Add Follow path |  |  |  |
| Add Attract to shape |  |  |  |
| Add Bend |  |  |  |
| Add Twist |  |  |  |
| Add Taper |  |  |  |
| Force tool |  |  |  |
| Paint vector field |  |  |  |
| New vector field |  |  |  |
| Add echo to selected strokes |  |  |  |
| Bake echoes to strokes |  |  |  |
| Add fluid to plane |  |  |  |
| Add fluid around selection |  |  |  |
| Mark as fluid emitter |  |  |  |
| Mark as fluid wall |  |  |  |
| Clear fluid marking |  |  |  |
| Run fluid sim |  |  |  |
| Cancel fluid sim |  |  |  |
| Clear fluid sim |  |  |  |

<a id="page-reference-menus--menu-scene"></a>

### Scene menu

New surfaces (plane, sphere, cylinder), groups and render cameras, parenting, the active surface, moving or projecting strokes onto a surface, camera rigs.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| New plane surface |  |  |  |
| New sphere surface |  |  |  |
| New cylinder surface |  |  |  |
| New group |  |  |  |
| New render camera |  |  |  |
| Group selected | `Ctrl+G` | `Ctrl+G` |  |
| Parent (last selected is the parent) | `P` | `P` |  |
| Unparent (keep world position) | `Shift+P` | `Shift+P` |  |
| Make selected surface active |  |  |  |
| Move strokes to active surface (keep in place) |  |  |  |
| Project strokes onto active surface (closest point) |  |  |  |
| Project strokes onto active surface (along the view) |  |  |  |
| Rig: orbit (render camera) |  |  |  |
| Rig: crane |  |  |  |
| Rig: dolly with look-at |  |  |  |
| Rig: handheld noise |  |  |  |
| Bake rig to keys (render camera) |  |  |  |

<a id="page-reference-menus--menu-comp"></a>

### Comp menu

Comps (several timelines in one project, like After Effects precomps): new and duplicate comps, the main comp, opening a clip's comp and going back, placing a comp in the open comp, Precompose, and clip edits (split, duplicate, copy, cut, paste). More clip commands are in the right-click menu of a comp layer in the Timeline's Frames tab. See [Comps and clips](#page-tutorials-comps).

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| New comp |  |  |  |
| Duplicate comp |  |  |  |
| Set open comp as main |  |  |  |
| Open selected clip's comp |  |  |  |
| Open comp picked in the Comps panel |  |  |  |
| Back to parent comp |  |  |  |
| Add picked comp to timeline |  |  |  |
| Precompose selected layers… | `Ctrl+Shift+C` | `Ctrl+Shift+C` |  |
| Split clips at playhead |  |  |  |
| Duplicate clips |  |  |  |
| Copy clips | `Ctrl+C` | `Ctrl+C` |  |
| Cut clips | `Ctrl+X` | `Ctrl+X` |  |
| Paste clips at playhead | `Ctrl+V` | `Ctrl+V` |  |

<a id="page-reference-menus--menu-render"></a>

### Render menu

Render settings, sequences, stills and playblasts, exports and presets, bakes, depth effect switches, audio mixdown.

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Render settings… |  |  |  |
| Render sequence |  |  |  |
| Render current frame |  |  |  |
| Playblast (quick MP4) |  |  |  |
| Export SVG of this frame |  |  |  |
| Import SVG paths onto the surface… |  |  |  |
| Export baked polylines (JSON, all frames) |  |  |  |
| Export USD (.usda) |  |  |  |
| Bake selection to image |  |  |  |
| Bake drawing to image |  |  |  |
| Bake layer to image |  |  |  |
| Bake drawing to surface card |  |  |  |
| Re-render bakes |  |  |  |
| Unbake all |  |  |  |
| Export Look preset |  |  |  |
| Export brush preset |  |  |  |
| Import preset… |  |  |  |
| Depth effects on / off |  |  |  |
| Particle focus on / off |  |  |  |
| Save depth image (PNG) |  |  |  |
| Mix audio to WAV |  |  |  |

<a id="page-reference-menus--menu-help"></a>

### Help menu

This help, the one-file help export for an AI assistant, demo strokes, navigation help and the About box (shows the graphics adapter in use).

| Item | Key in Draw | Key in Edit / Animate / Render | Only in |
|---|---|---|---|
| Help | `F1` | `F1` |  |
| Download all help (one file for an AI assistant) |  |  |  |
| Copy all help to clipboard |  |  |  |
| Copy AI helper prompt |  |  |  |
| Open help folder location |  |  |  |
| Add demo strokes |  |  |  |
| Navigation help |  |  |  |
| Bouncing ball tween |  |  |  |
| About Particle Drawing |  |  |  |

<a id="page-reference-tools"></a>

## Tools

*Source: docs/help/reference/tools.md*

The tool strip on the left of the window. Hover a tool button to see its name. Keys differ by workspace: **Draw** uses the painter keymap, the other workspaces the Maya keymap. A tool whose key is empty in a workspace has no key there (pick it in the tool strip).

| Tool | Icon | Key in Draw | Key in Edit / Animate / Render | Shown in |
|---|---|---|---|---|
| [Brush](#page-reference-tools--tool-brush) | ✎ | `B` | `B` | all |
| [Eraser](#page-reference-tools--tool-eraser) | ⌫ | `K` | `K` | Draw, Edit |
| [Smear](#page-reference-tools--tool-smear) | ☝ | `J` | `J` | all |
| [Shapes (line, arc, ellipse, rectangle)](#page-reference-tools--tool-shape) | ▭ | `U` | `U` | Draw, Edit |
| [Eyedropper](#page-reference-tools--tool-eyedropper) | ⊙ | `I` | `I` | Draw, Edit |
| [Fill](#page-reference-tools--tool-fill) | ▰ | `G` | `G` | Draw, Edit, Animate |
| [Select stroke](#page-reference-tools--tool-select) | ➤ | `V` | `V` | all |
| [Select only](#page-reference-tools--tool-pick) | ↖ | `Q` | `Q` | all |
| [Edit strokes and points (F8 toggles point level)](#page-reference-tools--tool-edit) | ⌖ | `T` | `T` | all |
| [Move](#page-reference-tools--tool-move) | ✥ | `W` | `W` | all |
| [Rotate](#page-reference-tools--tool-rotate) | ↻ | `E` | `E` | all |
| [Scale](#page-reference-tools--tool-scale) | ⤢ |  | `R` | all |
| [Universal manipulator](#page-reference-tools--tool-universal) | ✣ | `Y` | `Y` | all |
| [Force](#page-reference-tools--tool-force) | ✺ | `Shift+F` | `Shift+F` | all |
| [Field paint](#page-reference-tools--tool-fieldPaint) | ≋ | `Shift+V` | `Shift+V` | all |
| [Pan view](#page-reference-tools--tool-hand) | ✋ |  | `H` | all |
| [Rotate view](#page-reference-tools--tool-rotate-view) | ⟳ | `R` |  | all |
| [Tween pairs](#page-reference-tools--tool-tween-pairs) | ⇄ | `Alt+Y` | `Alt+Y` | Draw, Animate |

<a id="page-reference-tools--tool-brush"></a>

### Brush

Key: Draw `B`, Edit / Animate / Render `B`. Shown in: all.

Draw strokes with the pen. Pressure, tilt and speed feed the brush's dynamics (see the **Brush** panel). At pen-up the line is fitted to an editable curve and its width and other channels are stored along it. The pen's eraser end erases while the brush is active.

<a id="page-reference-tools--tool-eraser"></a>

### Eraser

Key: Draw `K`, Edit / Animate / Render `K`. Shown in: Draw, Edit.

Erases strokes on the current frame. Modes (in the **Tool** panel): whole stroke, cut (removes the covered part and splits the line) or soft (lowers opacity). `Shift+K` cycles the mode.

<a id="page-reference-tools--tool-smear"></a>

### Smear

Key: Draw `J`, Edit / Animate / Render `J`. Shown in: all.

Drag across lines like a wet finger. The smear is stored as its own stroke, so it can be edited, removed or replayed. Settings in the **Smear** panel.

<a id="page-reference-tools--tool-shape"></a>

### Shapes (line, arc, ellipse, rectangle)

Key: Draw `U`, Edit / Animate / Render `U`. Shown in: Draw, Edit.

Line, arc, ellipse and rectangle helpers that make ordinary strokes. Drag corner to corner; Shift makes a square or circle; Ctrl draws from the centre. For an arc: drag the chord, release, move to bend, click to finish. Escape cancels.

<a id="page-reference-tools--tool-eyedropper"></a>

### Eyedropper

Key: Draw `I`, Edit / Animate / Render `I`. Shown in: Draw, Edit.

Click or drag to set the ink colour from the rendered view. Ctrl+click takes the picked stroke's stored colour instead.

<a id="page-reference-tools--tool-fill"></a>

### Fill

Key: Draw `G`, Edit / Animate / Render `G`. Shown in: Draw, Edit, Animate.

<a id="page-reference-tools--tool-select"></a>

### Select stroke

Key: Draw `V`, Edit / Animate / Render `V`. Shown in: all.

Click a stroke to select it (Shift adds, Ctrl removes). Drag on empty canvas for a box selection of the strokes it touches on the current frame. Press on a selected stroke and drag to move the selection.

<a id="page-reference-tools--tool-pick"></a>

### Select only

Key: Draw `Q`, Edit / Animate / Render `Q`. Shown in: all.

Select only: click to pick strokes or scene objects without moving them. No box selection.

<a id="page-reference-tools--tool-edit"></a>

### Edit strokes and points (F8 toggles point level)

Key: Draw `T`, Edit / Animate / Render `T`. Shown in: all.

Stroke and point editing. `F8` toggles stroke / point level. Box and lasso selection, point and handle dragging, NURBS control points, width handles, soft selection. While it is active, W / E / R / Y switch its manipulator mode (move / rotate / scale / universal) instead of switching tools, and D + click sets the pivot.

<a id="page-reference-tools--tool-move"></a>

### Move

Key: Draw `W`, Edit / Animate / Render `W`. Shown in: all.

Move the selection with the manipulator. Clicking off the handles picks a stroke or object (Shift adds, Ctrl removes). Hold D to edit the pivot, Ctrl snaps, Shift constrains, Escape cancels a drag. No box selection: use the Select stroke tool for that.

<a id="page-reference-tools--tool-rotate"></a>

### Rotate

Key: Draw `E`, Edit / Animate / Render `E`. Shown in: all.

Rotate the selection with the manipulator (same clicks and modifiers as Move).

<a id="page-reference-tools--tool-scale"></a>

### Scale

Key: Draw none, Edit / Animate / Render `R`. Shown in: all.

Scale the selection with the manipulator (same clicks and modifiers as Move). It has no key in the Draw workspace, where R rotates the view.

<a id="page-reference-tools--tool-universal"></a>

### Universal manipulator

Key: Draw `Y`, Edit / Animate / Render `Y`. Shown in: all.

Move, rotate and scale handles at once.

<a id="page-reference-tools--tool-force"></a>

### Force

Key: Draw `Shift+F`, Edit / Animate / Render `Shift+F`. Shown in: all.

Click empty space to place a force of the kind chosen in the **Forces** panel on the active surface; click a force's centre to select it and drag to move it. Alt+drag on a force changes its radius.

<a id="page-reference-tools--tool-fieldPaint"></a>

### Field paint

Key: Draw `Shift+V`, Edit / Animate / Render `Shift+V`. Shown in: all.

Paint the active vector field (comb, swirl, pinch, bulge, smooth, erase, set). Radius and strength follow pen pressure. One drag is one undo step.

<a id="page-reference-tools--tool-hand"></a>

### Pan view

Key: Draw none, Edit / Animate / Render `H`. Shown in: all.

Pan the view by dragging. In Draw it has no key: hold Space and drag instead.

<a id="page-reference-tools--tool-rotate-view"></a>

### Rotate view

Key: Draw `R`, Edit / Animate / Render none. Shown in: all.

Rotate the view by dragging (the view only, never the camera). In Draw it is on R; Shift+R resets the rotation.

<a id="page-reference-tools--tool-tween-pairs"></a>

### Tween pairs

Key: Draw `Alt+Y`, Edit / Animate / Render `Alt+Y`. Shown in: Draw, Animate.

<a id="page-reference-shortcuts"></a>

## Keyboard shortcuts

*Source: docs/help/reference/shortcuts.md*

There are two keymaps. The **Draw** workspace uses the *painter* keymap; **Edit**, **Animate** and **Render** use the *Maya* keymap. The same key can do different things in the two (for example `R` rotates the view in Draw and picks the Scale tool elsewhere). You can change any key in **Edit > Preferences: Keymap…**; this page lists the shipped keys, not your own changes.

Keys are ignored while you type in a text or number field. `Ctrl` also means `Cmd` on a Mac. View navigation that is not a key (wheel zoom, middle-drag or `Space`+drag pan, `Shift`+`Space`+drag rotate) is described in [Cameras and views](#page-tutorials-cameras).

<a id="page-reference-shortcuts--keys-painter"></a>

### Painter (Draw)

| Key | Command | Where |
|---|---|---|
| `-` | Zoom out | View menu |
| `,` | Previous frame | View menu |
| `?` | Help | key only |
| `.` | Next frame | View menu |
| `[` | Smaller brush | Stroke menu |
| `]` | Larger brush | Stroke menu |
| `+` | Zoom in | key only |
| `=` | Zoom in | View menu |
| `1` | Library brush 1 | key only (only in Draw) |
| `2` | Library brush 2 | key only (only in Draw) |
| `3` | Library brush 3 | key only (only in Draw) |
| `4` | Library brush 4 | key only (only in Draw) |
| `5` | Library brush 5 | key only (only in Draw) |
| `6` | Library brush 6 | key only (only in Draw) |
| `7` | Library brush 7 | key only (only in Draw) |
| `8` | Library brush 8 | key only (only in Draw) |
| `9` | Library brush 9 | key only (only in Draw) |
| `A` | Frame all | View menu |
| `Alt+-` | Onion skin: one fewer back | Animate menu |
| `Alt+,` | Look through previous camera | View menu |
| `Alt+.` | Look through next camera | View menu |
| `Alt+[` | Previous library brush | Stroke menu (only in Draw, Edit) |
| `Alt+]` | Next library brush | Stroke menu (only in Draw, Edit) |
| `Alt+=` | Onion skin: one more back | Animate menu |
| `Alt+1` | Layout: render camera only | View menu |
| `Alt+2` | Layout: split render / work | View menu |
| `Alt+3` | Layout: work camera only | View menu |
| `Alt+B` | Blank frame | Animate menu |
| `Alt+C` | Look through selected camera | View menu |
| `Alt+D` | Duplicate drawing | Animate menu |
| `Alt+G` | Show working objects | View menu |
| `Alt+H` | Add selection to fill as hole | Stroke menu |
| `Alt+I` | Set in mark | Animate menu |
| `Alt+K` | Cycle tween / shape key type | Animate menu (only in Draw, Animate, Edit) |
| `Alt+M` | Simple mode (animation only) | View menu |
| `Alt+N` | New drawing | Animate menu |
| `Alt+O` | Set out mark | Animate menu |
| `Alt+P` | Play / pause | key only |
| `Alt+Q` | Draft viewport (fewer dots) | View menu |
| `Alt+Shift+ArrowLeft` | Hold shorter | Animate menu |
| `Alt+Shift+ArrowRight` | Hold longer | Animate menu |
| `Alt+Shift+C` | Back to shot (follow cuts) | View menu |
| `Alt+Shift+P` | Play backwards | Animate menu |
| `Alt+T` | Tween between drawings | Animate menu (only in Draw, Animate) |
| `Alt+W` | Manipulator: next axis space | View menu |
| `Alt+Y` | Tween pairs tool | tool strip (only in Draw, Animate) |
| `ArrowDown` | Next drawing | Animate menu |
| `ArrowLeft` | Previous frame | Animate menu |
| `ArrowRight` | Next frame | Animate menu |
| `ArrowUp` | Previous drawing | Animate menu |
| `B` | Brush tool | tool strip |
| `Backspace` | Delete selected | key only |
| `Ctrl+-` | Shrink point selection | Select menu |
| `Ctrl+'` | Guides: grid | View menu |
| `Ctrl+[` | Rotate view left 15° | View menu |
| `Ctrl+]` | Rotate view right 15° | View menu |
| `Ctrl+=` | Grow point selection | Select menu |
| `Ctrl+0` | Reset view | View menu |
| `Ctrl+A` | Select all strokes in frame | Edit menu |
| `Ctrl+Alt+B` | Blend strokes… | Stroke menu |
| `Ctrl+Alt+C` | Apply ink colour to selected strokes | Stroke menu |
| `Ctrl+Alt+M` | Morph to… | Stroke menu |
| `Ctrl+Alt+N` | New | File menu |
| `Ctrl+Alt+S` | Save As New Version (_v002) | File menu |
| `Ctrl+C` | Copy cells | Animate menu |
| `Ctrl+C` | Copy clips | Comp menu |
| `Ctrl+C` | Copy strokes | Edit menu |
| `Ctrl+D` | Duplicate strokes | Edit menu |
| `Ctrl+G` | Group selected | Scene menu |
| `Ctrl+I` | Invert point selection | Select menu |
| `Ctrl+J` | Join strokes | Stroke menu |
| `Ctrl+O` | Open… | File menu |
| `Ctrl+S` | Save | File menu |
| `Ctrl+Shift+-` | Manipulator: smaller | View menu |
| `Ctrl+Shift+=` | Manipulator: bigger | View menu |
| `Ctrl+Shift+A` | Select all points | Select menu |
| `Ctrl+Shift+C` | Precompose selected layers… | Comp menu |
| `Ctrl+Shift+D` | Animate On… | Animate menu |
| `Ctrl+Shift+F` | Fill selection | Stroke menu |
| `Ctrl+Shift+G` | Group selection | Select menu |
| `Ctrl+Shift+L` | Lock / unlock render camera | View menu |
| `Ctrl+Shift+S` | Save As… (.pdraw package or .pdraw.json) | File menu |
| `Ctrl+Shift+Z` | Redo | Edit menu |
| `Ctrl+V` | Paste cells at playhead | Animate menu |
| `Ctrl+V` | Paste clips at playhead | Comp menu |
| `Ctrl+V` | Paste strokes (active layer, this frame) | Edit menu |
| `Ctrl+X` | Cut cells | Animate menu |
| `Ctrl+X` | Cut clips | Comp menu |
| `Ctrl+X` | Cut strokes | Edit menu |
| `Ctrl+Y` | Redo | key only |
| `Ctrl+Z` | Undo | Edit menu |
| `Delete` | Delete points | key only |
| `Delete` | Delete selected | Edit menu |
| `E` | Rotate tool | tool strip |
| `End` | Last frame / out mark | Animate menu |
| `Escape` | Deselect | Edit menu |
| `F` | Frame selection | View menu |
| `F1` | Help | Help menu |
| `F8` | Toggle stroke / point level | Select menu |
| `G` | Fill tool | tool strip (only in Draw, Edit, Animate) |
| `H` | Flip view horizontally | View menu |
| `Home` | First frame / in mark | Animate menu |
| `I` | Eyedropper tool | tool strip (only in Draw, Edit) |
| `Insert` | Insert point | Stroke menu |
| `J` | Smear tool | tool strip |
| `K` | Eraser tool | tool strip (only in Draw, Edit) |
| `O` | Toggle onion skin | Animate menu |
| `P` | Parent (last selected is the parent) | Scene menu |
| `Q` | Select only tool | tool strip |
| `R` | Rotate view tool | tool strip |
| `Shift+B` | Soft selection on / off | Select menu |
| `Shift+F` | Force tool | tool strip |
| `Shift+I` | Isolate selection / show all | Select menu |
| `Shift+K` | Eraser mode: next | Stroke menu (only in Draw, Edit) |
| `Shift+M` | Tap marker (in time with playback) | Animate menu |
| `Shift+P` | Unparent (keep world position) | Scene menu |
| `Shift+R` | Reset view rotation | View menu |
| `Shift+S` | Live symmetry on / off | Stroke menu |
| `Shift+V` | Field paint tool | tool strip |
| `Space` | Play / pause | View menu |
| `T` | Edit strokes and points (F8 toggles point level) tool | tool strip |
| `Tab` | Hide / show panels | View menu |
| `U` | Shapes (line, arc, ellipse, rectangle) tool | tool strip (only in Draw, Edit) |
| `V` | Select stroke tool | tool strip |
| `W` | Move tool | tool strip |
| `X` | Swap colours A/B | Stroke menu (only in Draw, Edit) |
| `Y` | Universal manipulator tool | tool strip |

<a id="page-reference-shortcuts--keys-maya"></a>

### Maya (Edit, Animate, Render)

| Key | Command | Where |
|---|---|---|
| `-` | Zoom out | View menu |
| `,` | Previous frame | View menu |
| `?` | Help | key only |
| `.` | Next frame | View menu |
| `[` | Smaller brush | Stroke menu |
| `]` | Larger brush | Stroke menu |
| `+` | Zoom in | key only |
| `=` | Zoom in | View menu |
| `A` | Frame all | View menu |
| `Alt+-` | Onion skin: one fewer back | Animate menu |
| `Alt+,` | Look through previous camera | View menu |
| `Alt+.` | Look through next camera | View menu |
| `Alt+[` | Previous library brush | Stroke menu (only in Draw, Edit) |
| `Alt+]` | Next library brush | Stroke menu (only in Draw, Edit) |
| `Alt+=` | Onion skin: one more back | Animate menu |
| `Alt+1` | Layout: render camera only | View menu |
| `Alt+2` | Layout: split render / work | View menu |
| `Alt+3` | Layout: work camera only | View menu |
| `Alt+ArrowLeft` | Previous drawing | Animate menu |
| `Alt+ArrowRight` | Next drawing | Animate menu |
| `Alt+B` | Blank frame | Animate menu |
| `Alt+C` | Look through selected camera | View menu |
| `Alt+D` | Duplicate drawing | Animate menu |
| `Alt+G` | Show working objects | View menu |
| `Alt+H` | Add selection to fill as hole | Stroke menu |
| `Alt+I` | Set in mark | Animate menu |
| `Alt+K` | Cycle tween / shape key type | Animate menu (only in Draw, Animate, Edit) |
| `Alt+M` | Simple mode (animation only) | View menu |
| `Alt+N` | New drawing | Animate menu |
| `Alt+O` | Set out mark | Animate menu |
| `Alt+P` | Play / pause | key only |
| `Alt+Q` | Draft viewport (fewer dots) | View menu |
| `Alt+S` | Key shape | Animate menu (only in Animate, Edit) |
| `Alt+Shift+ArrowLeft` | Hold shorter | Animate menu |
| `Alt+Shift+ArrowRight` | Hold longer | Animate menu |
| `Alt+Shift+C` | Back to shot (follow cuts) | View menu |
| `Alt+Shift+P` | Play backwards | Animate menu |
| `Alt+T` | Tween between drawings | Animate menu (only in Draw, Animate) |
| `Alt+W` | Manipulator: next axis space | View menu |
| `Alt+Y` | Tween pairs tool | tool strip (only in Draw, Animate) |
| `ArrowLeft` | Previous frame | Animate menu |
| `ArrowRight` | Next frame | Animate menu |
| `B` | Brush tool | tool strip |
| `Backspace` | Delete selected | key only |
| `Ctrl+-` | Shrink point selection | Select menu |
| `Ctrl+'` | Guides: grid | View menu |
| `Ctrl+[` | Rotate view left 15° | View menu |
| `Ctrl+]` | Rotate view right 15° | View menu |
| `Ctrl+=` | Grow point selection | Select menu |
| `Ctrl+0` | Reset view | View menu |
| `Ctrl+A` | Select all strokes in frame | Edit menu |
| `Ctrl+Alt+B` | Blend strokes… | Stroke menu |
| `Ctrl+Alt+C` | Apply ink colour to selected strokes | Stroke menu |
| `Ctrl+Alt+M` | Morph to… | Stroke menu |
| `Ctrl+Alt+N` | New | File menu |
| `Ctrl+Alt+S` | Save As New Version (_v002) | File menu |
| `Ctrl+C` | Copy cells | Animate menu |
| `Ctrl+C` | Copy clips | Comp menu |
| `Ctrl+C` | Copy strokes | Edit menu |
| `Ctrl+D` | Duplicate strokes | Edit menu |
| `Ctrl+G` | Group selected | Scene menu |
| `Ctrl+I` | Invert point selection | Select menu |
| `Ctrl+J` | Join strokes | Stroke menu |
| `Ctrl+O` | Open… | File menu |
| `Ctrl+S` | Save | File menu |
| `Ctrl+Shift+-` | Manipulator: smaller | View menu |
| `Ctrl+Shift+=` | Manipulator: bigger | View menu |
| `Ctrl+Shift+A` | Select all points | Select menu |
| `Ctrl+Shift+C` | Precompose selected layers… | Comp menu |
| `Ctrl+Shift+D` | Animate On… | Animate menu |
| `Ctrl+Shift+F` | Fill selection | Stroke menu |
| `Ctrl+Shift+G` | Group selection | Select menu |
| `Ctrl+Shift+L` | Lock / unlock render camera | View menu |
| `Ctrl+Shift+S` | Save As… (.pdraw package or .pdraw.json) | File menu |
| `Ctrl+Shift+Z` | Redo | Edit menu |
| `Ctrl+V` | Paste cells at playhead | Animate menu |
| `Ctrl+V` | Paste clips at playhead | Comp menu |
| `Ctrl+V` | Paste strokes (active layer, this frame) | Edit menu |
| `Ctrl+X` | Cut cells | Animate menu |
| `Ctrl+X` | Cut clips | Comp menu |
| `Ctrl+X` | Cut strokes | Edit menu |
| `Ctrl+Y` | Redo | key only |
| `Ctrl+Z` | Undo | Edit menu |
| `Delete` | Delete points | key only |
| `Delete` | Delete selected | Edit menu |
| `E` | Rotate tool | tool strip |
| `End` | Last frame / out mark | Animate menu |
| `Escape` | Deselect | Edit menu |
| `F` | Frame selection | View menu |
| `F1` | Help | Help menu |
| `F8` | Toggle stroke / point level | Select menu |
| `G` | Fill tool | tool strip (only in Draw, Edit, Animate) |
| `H` | Pan view tool | tool strip |
| `Home` | First frame / in mark | Animate menu |
| `I` | Eyedropper tool | tool strip (only in Draw, Edit) |
| `Insert` | Insert point | Stroke menu |
| `J` | Smear tool | tool strip |
| `K` | Eraser tool | tool strip (only in Draw, Edit) |
| `O` | Toggle onion skin | Animate menu |
| `P` | Parent (last selected is the parent) | Scene menu |
| `Q` | Select only tool | tool strip |
| `R` | Scale tool | tool strip |
| `S` | Key transform | Animate menu (only in Animate, Edit) |
| `Shift+B` | Soft selection on / off | Select menu |
| `Shift+E` | Key rotation | Animate menu (only in Animate, Edit) |
| `Shift+F` | Force tool | tool strip |
| `Shift+H` | Flip view horizontally | View menu |
| `Shift+I` | Isolate selection / show all | Select menu |
| `Shift+K` | Eraser mode: next | Stroke menu (only in Draw, Edit) |
| `Shift+M` | Tap marker (in time with playback) | Animate menu |
| `Shift+P` | Unparent (keep world position) | Scene menu |
| `Shift+R` | Key scale | Animate menu (only in Animate, Edit) |
| `Shift+S` | Live symmetry on / off | Stroke menu |
| `Shift+V` | Field paint tool | tool strip |
| `Shift+W` | Key position | Animate menu (only in Animate, Edit) |
| `Space` | Play / pause | View menu |
| `T` | Edit strokes and points (F8 toggles point level) tool | tool strip |
| `Tab` | Hide / show panels | View menu |
| `U` | Shapes (line, arc, ellipse, rectangle) tool | tool strip (only in Draw, Edit) |
| `V` | Select stroke tool | tool strip |
| `W` | Move tool | tool strip |
| `X` | Swap colours A/B | Stroke menu (only in Draw, Edit) |
| `Y` | Universal manipulator tool | tool strip |

<a id="page-reference-panels"></a>

## Panels

*Source: docs/help/reference/panels.md*

Panels are tabs in the docks around the viewport. Each workspace shows its own set; click a tab to show it, click the active tab again to fold the dock, drag the dock edge to resize. **View > Reset panel layout (this workspace)** restores the default arrangement. The `?` button at the end of a dock's tab row opens this page at the active panel.

Under each panel, "Labelled controls" lists the labels and hover tooltips found in the panel's source code; panels that build their rows from the property registry also show the settings listed in [Settings and properties](#page-reference-properties).

| Panel | Dock | Workspaces |
|---|---|---|
| [Render](#page-reference-panels--panel-render) | right dock (tabs) | Render |
| [Export](#page-reference-panels--panel-export) | right dock (tabs) | Render |
| [Brush](#page-reference-panels--panel-brush) | right dock (tabs) | Draw, Edit |
| [Timeline](#page-reference-panels--panel-timeline) | bottom dock (tabs) | Draw, Edit, Animate |
| [Brush Library](#page-reference-panels--panel-brushLibrary) | right dock (tabs) | Draw, Edit |
| [Colour](#page-reference-panels--panel-colour) | right dock (tabs) | Draw, Edit |
| [Tool](#page-reference-panels--panel-toolOptions) | right dock (tabs) | Draw, Edit |
| [Look](#page-reference-panels--panel-look) | right dock (tabs) | all |
| [Outliner](#page-reference-panels--panel-outliner) | right dock (tabs) | Draw, Edit, Animate |
| [Fill](#page-reference-panels--panel-fill) | right dock (tabs) | Draw, Edit, Animate |
| [Quality](#page-reference-panels--panel-quality) | right dock (tabs) | all |
| [Inspector](#page-reference-panels--panel-inspector) | right dock (tabs) | all |
| [Line Curves](#page-reference-panels--panel-lineCurves) | bottom dock (tabs) | Draw, Edit |
| [Edit](#page-reference-panels--panel-edit) | right dock (tabs) | Draw, Edit |
| [Transform](#page-reference-panels--panel-transform) | right dock (tabs) | all |
| [Smear](#page-reference-panels--panel-smear) | right dock (tabs) | Draw, Edit, Animate |
| [Space](#page-reference-panels--panel-space) | right dock (tabs) | all |
| [Cameras](#page-reference-panels--panel-cameras) | right dock (tabs) | all |
| [Comps](#page-reference-panels--panel-comps) | right dock (tabs) | all |
| [Symmetry](#page-reference-panels--panel-symmetry) | right dock (tabs) | Draw, Edit |
| [Mesh](#page-reference-panels--panel-mesh) | right dock (tabs) | Draw, Edit, Animate |
| [Tween](#page-reference-panels--panel-tween) | right dock (tabs) | Draw, Animate |
| [Reference](#page-reference-panels--panel-reference) | right dock (tabs) | Draw, Edit, Animate |
| [Depth](#page-reference-panels--panel-depth) | right dock (tabs) | Draw, Edit, Animate, Render |
| [Forces](#page-reference-panels--panel-forces) | right dock (tabs) | Draw, Edit, Animate |
| [Effects](#page-reference-panels--panel-effects) | right dock (tabs) | Draw, Edit, Animate |
| [Echo](#page-reference-panels--panel-echo) | right dock (tabs) | Draw, Edit, Animate |
| [Fluid](#page-reference-panels--panel-fluid) | right dock (tabs) | Draw, Edit, Animate |
| [Feedback trail](#page-reference-panels--panel-trails) | right dock (tabs) | Draw, Edit, Animate |
| [Drivers](#page-reference-panels--panel-drivers) | right dock (tabs) | Draw, Edit, Animate |
| [Forge](#page-reference-panels--panel-forge) | right dock (tabs) | Draw, Edit, Animate, Render |
| [History](#page-reference-panels--panel-history) | bottom dock (tabs) | all |
| [Pen prefs](#page-reference-panels--panel-penPrefs) | right dock (tabs) | Draw, Edit |

<a id="page-reference-panels--panel-render"></a>

### Render

*right dock (tabs); workspaces: Render.*

Render settings and the render queue for the **Render** workspace: size, frame range, camera, passes, background, image format, video codec, output. See [Render settings](#page-reference-render-settings).

Labelled controls (label: tooltip):

- **Import SVG paths…**
- **USD (.usda)**
- **Import preset…**
- **Comp**: Which comp to render: its timeline gives the frames (the open comp is what the viewport shows)
- **Frames**
- **From / to**
- **Step**
- **Size**
- **Preset**
- **Percent**
- **Width / height**
- **Image**
- **Quality**
- **Alpha**
- **Background**
- **Supersampling**: Renders at N× and averages down (anti-aliasing)
- **Dot density ×**: Multiplies every particle Look's dot count in the render at the same ink (finer grain, same tone). Accumulation passes are set in the Quality panel.
- **Ribbon tess. ×**: Multiplies ribbon tessellation (smoother curves on large renders)
- **Motion blur**
- **Shutter**
- **Sub-frames**
- **Name**: Output folder / job name ('' = project name)
- **Template**
- **Camera**
- **Output**
- **Encoder**
- **Codec**
- **Audio**
- **Clear finished**

<a id="page-reference-panels--panel-export"></a>

### Export

*right dock (tabs); workspaces: Render.*

Exports and imports: SVG, baked polylines, USD, presets, Blender import script.

Labelled controls (label: tooltip):

- **Import SVG paths…**
- **USD (.usda)**
- **Import preset…**
- **Comp**: Which comp to render: its timeline gives the frames (the open comp is what the viewport shows)
- **Frames**
- **From / to**
- **Step**
- **Size**
- **Preset**
- **Percent**
- **Width / height**
- **Image**
- **Quality**
- **Alpha**
- **Background**
- **Supersampling**: Renders at N× and averages down (anti-aliasing)
- **Dot density ×**: Multiplies every particle Look's dot count in the render at the same ink (finer grain, same tone). Accumulation passes are set in the Quality panel.
- **Ribbon tess. ×**: Multiplies ribbon tessellation (smoother curves on large renders)
- **Motion blur**
- **Shutter**
- **Sub-frames**
- **Name**: Output folder / job name ('' = project name)
- **Template**
- **Camera**
- **Output**
- **Encoder**
- **Codec**
- **Audio**
- **Clear finished**

<a id="page-reference-panels--panel-brush"></a>

### Brush

*right dock (tabs); workspaces: Draw, Edit.*

The brush you draw with: ink and background colour, width, capture settings (stabiliser, Keep raw) and the dynamics grid (which pen input — pressure, speed, tilt… — drives which channel — width, opacity, scatter…), plus a shelf of library brushes.

Labelled controls (label: tooltip):

- **Ink**
- **Background**
- **Width**: Brush width in units. [ / ] make it smaller / larger (about 10% per press, hold to repeat).
- **Opacity**
- **Mouse pressure**
- **Sample spacing**
- **Fit tolerance**
- **Corner angle**
- **Keep raw**
- **Speed max**
- **Min**
- **Max**
- **Combine**
- **Stabiliser**
- **String length**
- **Pressure smoothing**
- **Predicted tip**: Draw the browser's predicted pen positions ahead of the stroke (replaced by real data)
- **Fit in a worker**: Pen-up curve and channel fitting in a Web Worker (main thread fallback)
- **Sound while drawing**: Play the brush Look's sound style while the pen is down (stroke sound)
- **Save**
- **Cancel**
- **Save current as new brush…**
- **Update Look in this project**: Replace the older Look's settings with the library version (its strokes update); one undo step
- **Keep both**
- **Export all**: Whole library as a .zip of .pdbrush files

<a id="page-reference-panels--panel-timeline"></a>

### Timeline

*bottom dock (tabs); workspaces: Draw, Edit, Animate.*

The bottom Timeline with tabs: **Frames** (layers and drawings as cells, holds, onion skin, effect range lanes; comp layers show their clips as bars), **Dope sheet** (keys), **Curves** (key curves) and **Audio** (tracks, clips, waveforms, signals). One ruler and playhead are shared by all tabs.

Labelled controls (label: tooltip):

- **Split**: Split at the playhead (S)
- **Dup**: Duplicate the selected clips (Ctrl+D)
- **Del**: Delete the selected clips (Delete)
- **Tap ◆**
- **Delete**: Delete keys (Delete)
- **All**: Frame all (Home)
- **New**
- **Dup**
- **Blank**
- **Dup**: Duplicate layer
- **Merge**: Merge layer down
- **Paste clips here**
- **Open comp**
- **Copy**
- **Cut**
- **Paste at playhead**
- **Reverse**
- **Speed…**
- **Time remap**: Key the comp frame shown at each frame (Comp time in the Inspector)
- **In this scene**: The comp's strokes join this comp's 3D scene and camera
- **Rendered separately**: The comp is rendered through its own camera and placed here as a picture
- **Fit**: Show the whole project (double-click the bar does the same)

<a id="page-reference-panels--panel-brushLibrary"></a>

### Brush Library

*right dock (tabs); workspaces: Draw, Edit.*

Saved brushes (brush settings plus their Look): grid with thumbnails, search, folders and tags, favourites, recent, drag to reorder, drop `.pdbrush` files to import, save with include options, Update / Revert for a modified brush, and linking a library folder. See [Brush library](#page-tutorials-brush-library).

Labelled controls (label: tooltip):

- **Save**
- **Cancel**
- **Save current as new brush…**
- **Update Look in this project**: Replace the older Look's settings with the library version (its strokes update); one undo step
- **Keep both**
- **Export all**: Whole library as a .zip of .pdbrush files

<a id="page-reference-panels--panel-colour"></a>

### Colour

*right dock (tabs); workspaces: Draw, Edit.*

Ink colours A and B (swap with X), hue wheel, HSV and RGB sliders, hex entry, project swatches and recent colours.

Labelled controls (label: tooltip):

- **Hue**
- **Saturation**
- **Value**

<a id="page-reference-panels--panel-toolOptions"></a>

### Tool

*right dock (tabs); workspaces: Draw, Edit.*

Options of the drawing helpers: eraser (mode, size, active layer only), shapes and eyedropper.

Labelled controls (label: tooltip):

- **Mode**
- **Size**: Eraser radius in screen px. With the eraser active, [ / ] make it smaller / larger.
- **Strength**
- **Hardness**
- **Active layer only**
- **Shape**
- **Pressure**
- **From centre**
- **Sample**

<a id="page-reference-panels--panel-look"></a>

### Look

*right dock (tabs); workspaces: all.*

The project's Looks as a shelf: click one to use it for new strokes, or to assign it to the selected strokes. New / Duplicate / Assign / Make unique, and the style stack editor (particles, ribbon, line styles) of the Look being edited. See [Looks](#page-tutorials-looks).

Labelled controls (label: tooltip):

- **Source**: Where the sound comes from
- **Sustain**: How long a line keeps sounding after it appears

<a id="page-reference-panels--panel-outliner"></a>

### Outliner

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Everything in the scene as a tree: layers, drawings, strokes, groups, surfaces, cameras, forces. Click to select; double-click a camera to look through it.

Labelled controls (label: tooltip):

- **Isolate**

<a id="page-reference-panels--panel-fill"></a>

### Fill

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Labelled controls (label: tooltip):

- **Fill Look**: Look given to new fills; colour = the current ink colour
- **Draw**
- **Fill tool leaves enclosed strokes empty**: Strokes inside the clicked outline become holes
- **Fill new brush strokes as I draw**: Every stroke the brush draws gets its own fill (closed by a straight line between its ends)
- **Fill Look**

<a id="page-reference-panels--panel-quality"></a>

### Quality

*right dock (tabs); workspaces: all.*

Accumulation passes and viewport quality, the active layer's render switches, bakes with their state, and live frame statistics.

<a id="page-reference-panels--panel-inspector"></a>

### Inspector

*right dock (tabs); workspaces: all.*

Registry-built settings of the selection (one object, or the shared settings of several). With nothing selected it shows the project settings and the camera.

Labelled controls (label: tooltip):

- **Comp**: The comp this clip shows (comps that contain this one are not offered: that would loop)
- **Start**: First frame of the clip here (it never lands on another clip)
- **Length**: Frames it plays here (trims the end; the content does not move)
- **Source in**: First frame of the comp it plays (the lowest one when reversed)
- **Speed**: 100% = normal. Changing it keeps the same part of the comp: the clip gets shorter or longer. Alt-drag the clip's end in the timeline to stretch it.
- **Time remap**: Key which comp frame shows at each frame (two keys keep the current timing to start with)

<a id="page-reference-panels--panel-lineCurves"></a>

### Line Curves

*bottom dock (tabs); workspaces: Draw, Edit.*

The selected stroke unrolled left to right, one lane per channel (width, opacity, scatter, hue…). Edit a lane with the curve editor or draw a section freehand; smooth, scale, offset, flip, invert; copy and paste channels between strokes; re-run dynamics from the raw pen recording; drive a lane with an expression (the ƒ button).

Labelled controls (label: tooltip):

- **Re-run dynamics**: Rebuild channel curves from the raw recording with the current brush (manual channel edits are kept as an offset on top)

<a id="page-reference-panels--panel-edit"></a>

### Edit

*right dock (tabs); workspaces: Draw, Edit.*

Selection level, manipulator mode, soft selection, curve type (Bezier / NURBS), point operations, and Resample (live preview, Apply or Cancel as one undo step).

Labelled controls (label: tooltip):

- **Mode**
- **Reduce**: 0 = every raw point, 1 = very few points (Schneider refit with growing tolerance)
- **Corner angle**
- **Strength**
- **Iterations**
- **Pin ends**
- **Points**: 0 keeps the current count
- **Spacing**: Units between points; overrides the count when above 0
- **Every**
- **Level**
- **Manipulator**
- **Pivot**
- **Marquee**
- **On**
- **Radius**
- **Falloff**
- **Type**
- **Degree**
- **Edit-point mode (drag the line)**
- **Handles**
- **Show**
- **Preview**
- **Apply**
- **Cancel**
- **All**
- **Grow**
- **Shrink**
- **Invert**
- **Insert**
- **Cut**
- **Join**
- **Reverse**
- **Include width/colour curves**: Shape keys include the per-line channel curves (width, opacity...), base colour and dot width
- **Key selected points only**: At point level with some points selected, Key shape pins only those points; the others follow the neighbouring keys

<a id="page-reference-panels--panel-transform"></a>

### Transform

*right dock (tabs); workspaces: all.*

Typed move / rotate / scale / pivot values for the first selected object or stroke, freeze and reset, manipulator settings (axis space, size, snapping) and constraints of a selected object.

Labelled controls (label: tooltip):

- **Look at**
- **Up object**
- **Follow path**
- **Parent to**
- **Shake**
- **Axis space**
- **Size**
- **Snap move**
- **Snap rotate**
- **Snap scale**

<a id="page-reference-panels--panel-smear"></a>

### Smear

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Smear tool settings, the wet brush (wet / push on the normal brush, with its own wet radius) and the selected smear stroke's settings with Bake / Animate helpers.

Labelled controls (label: tooltip):

- **Radius**: 0 = half the brush width. With the smear tool active, [ / ] make it smaller / larger.
- **Strength**
- **Drag length**
- **Pick-up**
- **Run out**
- **Pinch**
- **Turbulence**
- **Falloff**
- **Targets**
- **Affects**
- **Pressure drives radius**
- **Wet**: The brush takes on the colour of lines it crosses
- **Push**: Also lays a light smear along the new line
- **Wet radius**: How far around the new line the wet brush picks up and pushes ink, in units. 0 = half the brush width. Set it larger than the brush to smudge a wide band while drawing a thin line.

<a id="page-reference-panels--panel-space"></a>

### Space

*right dock (tabs); workspaces: all.*

The active drawing surface, new surfaces, Follow View / Fixed page modes, depth (slider, drag, typed, snapping) with size compensation, brush width mode, surface guides, moving strokes between surfaces and projecting them onto a surface.

Labelled controls (label: tooltip):

- **Draw on**
- **Mode**
- **New page depth**
- **Pivot**
- **Depth**
- **Keep size**
- **Depth snap**
- **Snap to**
- **Change type**
- **Width**
- **Layer order**
- **Guides**

<a id="page-reference-panels--panel-cameras"></a>

### Cameras

*right dock (tabs); workspaces: all.*

Render cameras (padlock, projection, focal length, sensor, clipping), resolution gate and overscan, camera cuts, look-through buttons, the work camera's projection, quick views and bookmarks, viewport layout, rigs and rig bake.

Labelled controls (label: tooltip):

- **Padlock**
- **Auto relock**
- **Gate**
- **Overscan**
- **Projection**
- **Field of view**

<a id="page-reference-panels--panel-comps"></a>

### Comps

*right dock (tabs); workspaces: all.*

Every comp of the project with its length, seconds and size; the open comp is marked open, the main comp ★ (click the star to make a comp main). Click picks a comp, double-click opens it, drag it onto the Timeline's Frames tab to place it as a clip. New / Duplicate / Rename / Delete, Open, Set as main, Add to timeline and Precompose…; below: the open comp's own length, size and background (the frame rate is shared). See [Comps and clips](#page-tutorials-comps).

Labelled controls (label: tooltip):

- **Cancel**
- **Precompose**

<a id="page-reference-panels--panel-symmetry"></a>

### Symmetry

*right dock (tabs); workspaces: Draw, Edit.*

Live symmetry for new strokes and its stack (mirror, radial, …), the selected strokes' or groups' stacks, copy count, Symmetrize, Make real, Remove.

Labelled controls (label: tooltip):

- **Across**
- **Count**
- **Axis**
- **Arc**
- **Mirror each**
- **Frame**
- **Variation**: Per-copy variation
- **Seed**
- **Hue shift**
- **Draw-on delay**: Each copy draws on this many frames after the previous one (needs Animate On / draw-on keys)
- **Forces**: Before: forces act on the original and the result is mirrored (stays symmetrical). After: each copy responds to forces where it sits.
- **Symmetry on for new strokes**
- **Source side**
- **Weld at axis**
- **Weld distance**
- **Wedge**: Keep only the part of each stroke inside one wedge (centred on the frame's up direction) before repeating it
- **One wedge only**
- **Remove**

<a id="page-reference-panels--panel-mesh"></a>

### Mesh

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Imported model surfaces (glTF, GLB, OBJ): display mode, offset, silhouette, clip, speed and loop, rebind, statistics.

Labelled controls (label: tooltip):

- **Mesh**
- **Clip**
- **Slides off**
- **Import model…**: glTF / GLB / OBJ (FBX: convert to glTF first). Or drop a file on the viewport.

<a id="page-reference-panels--panel-tween"></a>

### Tween

*right dock (tabs); workspaces: Draw, Animate.*

Tweening for the active layer: turn the tween on or off, the key type of the key at the playhead (smooth, linear, flat, hold, custom with in / out speeds), the segment at the playhead (on / off, timing curve, arc), pairs (Pairs view, re-pair by order / nearest / shape, direction, unpair), layer options (missing partner, stepping, different Looks, match corners), make real (make key here, bake, bake on 2s, remove), and Morph to / Blend strokes for selected strokes. See [Tweening](#page-tutorials-tweening).

Labelled controls (label: tooltip):

- **Blend**
- **Cancel**
- **Include width/colour curves**: Shape keys include the per-line channel curves (width, opacity...), base colour and dot width
- **Key selected points only**: At point level with some points selected, Key shape pins only those points; the others follow the neighbouring keys

<a id="page-reference-panels--panel-reference"></a>

### Reference

*right dock (tabs); workspaces: Draw, Edit, Animate.*

A reference image or video behind the drawing (locked, own opacity, never rendered) and guides.

Labelled controls (label: tooltip):

- **File**
- **Visible**
- **Opacity**
- **Offset**
- **Grid**
- **Grid size**
- **Safe frames**
- **Thirds**

<a id="page-reference-panels--panel-depth"></a>

### Depth

*right dock (tabs); workspaces: Draw, Edit, Animate, Render.*

Project-wide depth effects: depth ramp, fog, depth colour, width and density by depth, particle focus (depth of field), vignette and focus sphere, plus the active Look's and layer's opt-outs. See [Depth planes and blur](#page-tutorials-depth-planes-and-blur).

<a id="page-reference-panels--panel-forces"></a>

### Forces

*right dock (tabs); workspaces: Draw, Edit, Animate.*

The list of forces (enable, select, delete), add by kind, the selected force's settings (every number keyable), reach, affects, follow (bind to brush or to a line) and vector fields. See [Forces](#page-tutorials-forces-noise).

Labelled controls (label: tooltip):

- **Reach**: Where the force is attached decides what it touches; local forces move with their owner
- **Listed ids**: Stroke, group, layer or Look ids, comma separated
- **Field**
- **Import**: R = X, G = Y, B = Z, 0.5 = zero
- **-X**
- **-Y**
- **-Z**
- **0 to 1**
- **Alpha = strength**
- **Show**
- **Brush**
- **Radius**
- **Strength**
- **Value**
- **Type**

<a id="page-reference-panels--panel-effects"></a>

### Effects

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Everything that reaches the selected stroke, in evaluation order, with where it comes from (scene, layer, surface, group, stroke). Inherited effects can be switched off for this stroke.

Labelled controls (label: tooltip):

- **Draw-on**
- **Dashes**

<a id="page-reference-panels--panel-echo"></a>

### Echo

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Echo copies on the selected stroke, group or surface (or the active layer): count, time offset, transform per copy and more; Bake to strokes.

Labelled controls (label: tooltip):

- **Echo on**

<a id="page-reference-panels--panel-fluid"></a>

### Fluid

*right dock (tabs); workspaces: Draw, Edit, Animate.*

The selected fluid's settings, emitters and walls, Run sim with a size estimate, progress and cancel, stale indicator and Re-run, previews and vector-field export. See [Fluid](#page-tutorials-fluid).

Labelled controls (label: tooltip):

- **Grid**
- **Frames**
- **Cache size**: Half floats: velocity + forward + backward map per stored frame (before compression)
- **Status**
- **Direction**
- **Strength from**
- **Fluid**
- **Reach**: Like any force: on the plane = strokes on that plane; scene = every stroke
- **Cancel**

<a id="page-reference-panels--panel-trails"></a>

### Feedback trail

*right dock (tabs); workspaces: Draw, Edit, Animate.*

The active layer's feedback trail: each frame the previous image is warped (zoom, rotate, shift, forces), blurred, tinted and faded under the new one. Not verified by eye.

<a id="page-reference-panels--panel-drivers"></a>

### Drivers

*right dock (tabs); workspaces: Draw, Edit, Animate.*

Drivers on the selected object's settings: expressions, noise, wave, random step, links and audio signals. See [Expressions](#page-reference-expressions) and [Audio](#page-tutorials-audio-driven).

Labelled controls (label: tooltip):

- **Amount**: add: value + amount x signal; other modes: blend 0..1 to the full effect
- **Mode**
- **Track**
- **Signal**
- **Range in**
- **Range out**
- **Shape**
- **Range**
- **Source**
- **Path**: Property path on the source, e.g. strength, transform.t.0, reveal.head
- **Order**
- **Add**
- **Frames**

<a id="page-reference-panels--panel-forge"></a>

### Forge

*right dock (tabs); workspaces: Draw, Edit, Animate, Render.*

The live link to the Forge node and the list of parameters exposed to it (right-click a key button > Expose to Forge…). Setup in docs/FORGE_LINK.md of the repository.

<a id="page-reference-panels--panel-history"></a>

### History

*bottom dock (tabs); workspaces: all.*

Undo history by step name; click a step to go back to it.

<a id="page-reference-panels--panel-penPrefs"></a>

### Pen prefs

*right dock (tabs); workspaces: Draw, Edit.*

Pen and tablet preferences: the pressure calibration curve (by hand or with a press-soft / press-hard test), palm rejection and two-finger touch navigation. Stored in this browser, not in the document.

Labelled controls (label: tooltip):

- **Palm rejection**: Ignore touch while a pen is in range and for a moment after
- **Two-finger navigation**: Two fingers pan, pinch to zoom, twist to rotate the view

<a id="page-reference-properties"></a>

## Settings and properties

*Source: docs/help/reference/properties.md*

Every setting registered in the app, by what it belongs to. The Inspector, Look, Forces, Depth, Quality and other panels build their rows from this list, so the labels here are the labels you see. "Keyable" settings can be animated with keys (the key button next to the field) and driven by drivers or expressions (see [Expressions](#page-reference-expressions)). Ranges marked "(slider)" are the slider range only; you can type values outside it. Units: "units" are scene units (the home plane is 1575 units from the default render camera).

Sections: [Project settings (Inspector with nothing selected, Depth, Quality, Render panels)](#page-reference-properties--props-settings) · [Stroke (Inspector, Line Curves, Echo, Smear, Fluid marking)](#page-reference-properties--props-stroke) · [Curve](#page-reference-properties--props-curve) · [Layer (Timeline layer settings, Quality, Feedback trail)](#page-reference-properties--props-layer) · [Look (Look panel)](#page-reference-properties--props-look) · [Look style: particles (Look panel)](#page-reference-properties--props-style-particles) · [Look style: ribbon (Look panel)](#page-reference-properties--props-style-ribbon) · [Look style: line (Look panel)](#page-reference-properties--props-style-line) · [Every scene node: transform (Transform panel, Inspector)](#page-reference-properties--props-node) · [Clip (Inspector with a clip selected)](#page-reference-properties--props-clip) · [Force (Forces panel)](#page-reference-properties--props-node-force) · [Fluid (Fluid panel)](#page-reference-properties--props-node-fluid) · [Group (Inspector, Echo, Symmetry)](#page-reference-properties--props-node-group) · [Camera (Cameras panel, Inspector)](#page-reference-properties--props-node-camera) · [Surface (Space panel, Inspector)](#page-reference-properties--props-node-surface) · [Mesh surface (Mesh panel)](#page-reference-properties--props-meshsurface) · [fill](#page-reference-properties--props-fill) · [soundFx](#page-reference-properties--props-soundfx) · [style:fill](#page-reference-properties--props-style-fill) · [style:sound](#page-reference-properties--props-style-sound)

<a id="page-reference-properties--props-settings"></a>

### Project settings (Inspector with nothing selected, Depth, Quality, Render panels)

#### Project settings: Accumulation

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Passes | 1 | 1 … 4096 |  |  | Draw every frame N times with a different seed and combine. 1 = off. |
| Combine | density |  |  |  |  Options: Density (sum at 1/N), Average. |
| Opacity compensation | on |  |  |  |  |
| Dot size scale | 1 | 0.05 … 4 |  | yes |  |
| Sub-pixel jitter | on |  |  |  |  |
| Spread across shutter | off |  |  |  | Each pass at a different sub-frame time: motion blur. |
| Shutter | 0.5 | 0 … 1 | frames | yes |  |
| Progressive viewport | off |  |  |  | While idle, keep adding passes in the viewport until it shows what a render gives (the Passes above, up to the viewport pass limit). Needs Passes > 1. |
| Viewport pass limit | 64 | 1 … 4096 |  |  |  |
| Accumulation seed | 0 | 0 …  |  | yes |  |

#### Project settings: Depth ramp

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Depth effects | off |  |  |  |  |
| Measure | view |  |  |  |  Options: Along view axis, Radial from camera, Height (world Y). |
| Near | 1000 | 0 …  | units | yes |  |
| Far | 4000 | 0 …  | units | yes |  |
| Ramp curve | {"keys":[[0,0],[1,1]]} |  |  |  |  |

#### Project settings: Project

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Frame rate | 24 | 1 … 240 |  |  |  |
| Frames | 240 | 1 …  |  |  |  |
| Width | 1920 | 16 … 16384 | px |  |  |
| Height | 1080 | 16 … 16384 | px |  |  |
| Background | [1,1,1,1] |  |  | yes |  |
| Project seed | 1 | 0 …  |  | yes |  |
| Simple mode | off |  |  |  | Turn off every dynamic feature (forces, fluid, smear, echoes, trails, drivers, tweens, depth effects, accumulation passes, draw-on, moving grain): plain frame-by-frame animation. Nothing is deleted; switching it off restores everything. Renders follow it. |
| Start frame number | 0 | 0 …  |  |  |  |
| Stroke sound | off |  |  |  | Lines whose Look has a Sound style make sound (granular synthesis driven by the line: position, pressure, speed, width, brightness...). Off: nothing is computed and exports have no stroke sound. |

#### Project settings: Fog

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Fog | off |  |  |  |  |
| Fog colour | [0.85,0.87,0.9,1] |  |  | yes |  |
| Amount | 1 | 0 … 1 |  | yes |  |
| Amount over depth | {"keys":[[0,0],[1,1]]} |  |  |  |  |
| Fade to transparent | 0 | 0 … 1 |  | yes | alpha *= 1 - fade(z): far lines fade out instead of to the fog colour. |

#### Project settings: Depth colour

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Depth colour | off |  |  |  |  |
| Near tint | [1,1,1,1] |  |  | yes |  |
| Far tint | [0.55,0.65,0.85,1] |  |  | yes |  |
| Tint amount | 0.5 | 0 … 1 |  | yes |  |
| Hue shift (far) | 0 | -180 … 180 (slider) | ° | yes |  |
| Saturation (far) | 1 | 0 … 2 |  | yes |  |
| Brightness (far) | 1 | 0 … 2 |  | yes |  |
| Contrast (far) | 1 | 0 … 2 |  | yes |  |
| Opacity (far) | 1 | 0 … 1 |  | yes |  |
| Shift over depth | {"keys":[[0,0],[1,1]]} |  |  |  |  |

#### Project settings: Viewport

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Draw fewer dots | interacting |  |  |  | When the viewport draws a fraction of the dots to stay fast. While interacting = moving the view or objects, drawing, playing, scrubbing and dragging sliders. Renders are never affected. Options: Never, While moving the view or objects, While interacting, Always (draft). |
| Target frame rate | 24 | 0 … 120 | fps |  | While drawing fewer dots, the dot count drops only as far as needed to hold this rate (down to about 2 %). 0 = always drop to Interactive detail. |
| Interactive detail | 0.3 | 0.02 … 1 |  |  | Fraction of dots drawn in Always (draft) mode, and while interacting when Target frame rate is 0. |
| Ribbon detail | 1 | 0.1 … 4 |  | yes | Global tessellation multiplier: higher is smoother. |

#### Project settings: Output

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Final quality | 1 | 0.1 … 8 |  |  | Density multiplier for final renders. |
| Final renders use bakes | off |  |  |  |  |

#### Project settings: Bake

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Auto bake after | 2 | 0.2 … 60 | s |  |  |
| Auto bake over | 2000000 | 1000 …  | dots |  |  |

#### Project settings: Depth width / density

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Width (far) | 1 | 0 … 2 |  | yes |  |
| Width over depth | {"keys":[[0,0],[1,1]]} |  |  |  |  |
| Density (far) | 1 | 0 … 2 |  | yes |  |
| Density over depth | {"keys":[[0,0],[1,1]]} |  |  |  |  |

#### Project settings: Particle focus

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Particle focus | off |  |  |  |  |
| Aperture | 12 | 0 … 100 | units | yes | Spread amount (far side). Dots move by noise x amount x falloff, constant in pixels. |
| Aperture (near side) | 12 | 0 … 100 | units | yes |  |
| Focus range | 50 | 0 …  | units | yes | In-focus band around the focal plane (nearRange). |
| Falloff | 800 | 1 …  | units | yes | Distance from the plane where blur reaches full amount (farRange); keeps growing beyond. |
| Max spread | 200 | 0 …  | units | yes |  |
| Min jiggle | 0 | 0 … 1 |  | yes |  |
| Focus distance | 0 | 0 …  | units | yes | Distance from the render camera to the sharp plane, in units. 0 = the camera's own focus distance (the home plane, about 1575 units away in a default project). A surface's distance is its Depth in the Space panel. |
| Focus target (node id) | (empty) |  |  |  |  |
| Spread | sphere |  |  |  |  Options: Sphere, Disc facing camera. |
| Bokeh | none |  |  |  |  Options: None, Ring, Hexagon. |
| Conserve ink | off |  |  |  |  |
| Dot size growth | 0 | 0 … 2 |  | yes |  |

#### Project settings: Vignette / looseness

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Vignette | 0 | 0 … 1 |  | yes | Toward the frame edge: more spread, fewer dots, dimmer. |
| Focus sphere | off |  |  |  |  |
| Sphere centre | [0,0,0] |  |  | yes |  |
| Sphere radius | 400 | 0 …  |  | yes |  |
| Edge | 200 | 0 …  |  | yes |  |
| Looseness | 0 | 0 … 1 |  | yes |  |
| Jitter | 20 | 0 …  | units | yes |  |
| Drift | 60 | 0 …  | units | yes |  |

<a id="page-reference-properties--props-stroke"></a>

### Stroke (Inspector, Line Curves, Echo, Smear, Fluid marking)

#### Stroke: Stroke

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Colour | [0.08,0.08,0.1,1] |  |  | yes |  |
| Look | (empty) |  |  |  |  |
| Visible | on |  |  |  |  |
| Seed | 1 | 0 …  |  |  |  |

#### Stroke: Dashes

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Dashes | off |  |  |  |  |
| Length | 40 | 0.1 … 400 | units | yes |  |
| Gap | 20 | 0 … 400 | units | yes |  |
| Offset | 0 | -400 … 400 (slider) | units | yes | Key this to make the dashes travel. |
| Speed | 0 | -400 … 400 (slider) | units/s | yes |  |
| Fit count | 0 | 0 … 100 |  |  | Fit exactly N dashes to the line (0 = use length and gap). |
| Length along line | {"keys":[[0,1,0,0],[1,1,0,0]]} |  |  |  |  |
| Gap along line | {"keys":[[0,1,0,0],[1,1,0,0]]} |  |  |  |  |
| Dash shape | {"keys":[[0,1,0,0],[1,1,0,0]]} |  |  |  |  |
| Jitter | 0 | 0 … 1 |  | yes |  |
| Seed | 1 | 0 …  |  |  |  |
| Pattern | [] |  |  |  | Dash length multipliers, e.g. "1 0.4 0.4" (empty = plain dashes) |

#### Stroke: Echo

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo | on |  |  | yes |  |
| Copies | 8 | 0 … 256 |  | yes |  |
| Time offset | 4 | -24 … 24 (slider) | fr | yes |  |
| Force steps | 1 | 0 … 8 |  | yes |  |
| Forces (ids) | (empty) |  |  |  | Empty = all forces that bend the stroke |
| Move | [0,0,0] |  |  | yes |  |
| Rotate | 0 |  | ° | yes |  |
| Scale | 1 | 0.5 … 1.5 (slider) |  | yes |  |
| Pivot | [0,0,0] |  |  | yes |  |
| Draw-on offset | 0 | -0.5 … 0.5 (slider) |  | yes |  |
| Order | behind |  |  |  |  Options: Behind, In front. |
| Own grain per copy | on |  |  |  |  |
| Opacity over copies | {"keys":[[0,1],[1,0.25]]} |  |  |  |  |
| Width over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Hue shift over copies (°) | {"keys":[[0,0],[1,0]]} |  |  |  |  |
| Brightness over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Scatter over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Density over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |

#### Stroke: Morph

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Morph | 0 | 0 … 1 |  | yes | 0 = this stroke, 1 = first morph target, 2 = second... (Stroke > Morph to… adds targets). Passes smoothly through middle targets. |

#### Stroke: Draw-on

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Mode | whole |  |  |  |  Options: Whole line, Segment. |
| Head | 1 | 0 … 1.5 |  | yes | Head position along the line. Segment mode leaves the line as head goes from 1 to 1 + segment length. |
| Segment length | 0.3 | 0 … 1 |  | yes |  |
| Lengths in units | off |  |  |  | Segment length, shape length and tail fade in units instead of normalised length. |
| Direction | forward |  |  |  |  Options: Forward, Reverse, From centre, To centre. |
| Centre | 0.5 | 0 … 1 |  | yes | Point on the line used by From centre / To centre. |
| Shape (tail to head) | {"keys":[[0,1,0,0],[1,1,0,0]]} |  |  |  |  |
| Shape length | 0.3 | 0 … 1 |  | yes | Whole mode: how far behind the head the shape curve applies. |
| Shape targets | ["width"] |  |  |  | Any of: width opacity scatter density dotSize |
| Tail fade | 0.02 | 0 … 0.2 |  | yes |  |

#### Stroke: Smear

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Smear on | on |  |  |  |  |
| Drag length | 120 | 0 … 600 | units | yes | How far ink can be carried along the smear path. |
| Strength | 1 | 0 … 2 |  | yes | Multiplier on the stored strength channel (0.6 by default at capture). |
| Pinch | 1 | 0 … 3 |  | yes | Below 1 gathers the carried ink toward the path, above 1 spreads it. |
| Turbulence | 0 | 0 … 1 |  | yes | Noise on the carry for a fluid, feathered edge. |
| Colour carry | 1 | 0 … 1 |  | yes | How much displaced ink is tinted toward the carried colour (x load x falloff). |
| Falloff | smooth |  |  |  |  Options: Smooth, Linear, Sharp, Flat. |
| Affects | both |  |  |  | Stroke shape / both: bake stage (ribbons follow). Particles only: per dot in the vertex stage. Options: Stroke and particles, Stroke shape, Particles only. |
| Targets | (empty) |  |  |  | Ids of the strokes this smear touches (filled when drawn). |
| Pick-up | 0.3 | 0 … 1 |  |  | Capture setting: how fast the brush took on colour. |
| Run out | 0.004 | 0 … 0.05 | /unit |  |  |

#### Stroke: Transform

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Position | [0,0,0] |  |  | yes |  |
| Rotation | [0,0,0] |  | deg | yes |  |
| Scale | [1,1,1] |  |  | yes |  |

#### Stroke: Wet

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Wet | 0 | 0 … 1 |  | yes | How strongly the stroke shows the colour it picked up while drawing. |

#### Stroke: Fluid

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Fluid role | none |  |  |  |  Options: Carried, Emitter, Wall. |
| Emit direction | along |  |  |  |  Options: Along the line, Sideways, Outward. |
| Strength from | width |  |  |  |  Options: Width, Pressure, Constant. |
| Emit amount | 1 | 0 … 4 (slider) |  | yes |  |

#### Stroke: Forces

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Forces act on | inherit |  |  |  |  Options: As each force says, Strokes only, Particles only, Both, No forces. |

#### Stroke: Channel multipliers

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Width × | 1 | 0 … 4 |  | yes |  |
| Opacity × | 1 | 0 … 2 |  | yes |  |
| Density × | 1 | 0 … 4 |  | yes |  |
| Dot size × | 1 | 0 … 4 |  | yes |  |
| Scatter × | 1 | 0 … 4 |  | yes |  |
| Hue shift | 0 | -180 … 180 (slider) | deg | yes |  |

<a id="page-reference-properties--props-curve"></a>

### Curve

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Name | (empty) |  |  |  |  |

<a id="page-reference-properties--props-layer"></a>

### Layer (Timeline layer settings, Quality, Feedback trail)

#### Layer: Feedback trail

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Feedback trail | off |  |  |  |  |
| Decay | 0.9 | 0 … 1 |  | yes |  |
| Zoom | 1 | 0.9 … 1.1 (slider) |  | yes |  |
| Rotate | 0 | -5 … 5 (slider) | °/fr | yes |  |
| Shift X | 0 | -0.02 … 0.02 (slider) |  | yes |  |
| Shift Y | 0 | -0.02 … 0.02 (slider) |  | yes |  |
| Blur | 0 | 0 … 4 | px | yes |  |
| Tint per pass | [1,1,1,1] |  |  | yes |  |
| Force warp | 0 | 0 … 2 (slider) |  | yes | Displacement from the scene forces, projected to the screen |
| Pre-roll | 0 | 0 … 120 | fr |  |  |

#### Layer: Layer

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Locked | off |  |  |  |  |
| Blend | normal |  |  |  |  Options: Normal, Add, Screen, Multiply, Erase. |
| Colour tag | none |  |  |  |  Options: None, Red, Orange, Yellow, Green, Blue, Purple. |
| Onion skin | on |  |  |  |  |
| Persistent | off |  |  |  | One drawing for the whole project; animate its strokes with keys. |
| Before first drawing | none |  |  |  | What the layer shows before its first drawing (TVPaint pre-behaviour). Options: Nothing, Hold, Loop, Ping-pong. |
| After last drawing | none |  |  |  | What the layer shows after its last drawing ends (TVPaint post-behaviour). Options: Nothing, Hold, Loop, Ping-pong. |
| Draw order | order |  |  |  |  Options: Stroke order, Sort by depth. |

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Name | Layer |  |  |  |  |
| Visible | on |  |  |  |  |
| Opacity | 1 | 0 … 1 |  | yes |  |

#### Layer: Active

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| From frame | -1 | -1 … 1000 |  |  | -1 = from the project start. |
| To frame | -1 | -1 … 1000 |  |  | -1 = to the project end (follows the project length). |
| Fade in | 0 | 0 … 120 | fr |  |  |
| Fade out | 0 | 0 … 120 | fr |  |  |

#### Layer: Render

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Accumulate | on |  |  |  |  |
| Auto bake | off |  |  |  |  |

#### Layer: Depth

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Depth effects | on |  |  |  |  |

#### Layer: Echo

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo | on |  |  | yes |  |
| Copies | 8 | 0 … 256 |  | yes |  |
| Time offset | 4 | -24 … 24 (slider) | fr | yes |  |
| Force steps | 1 | 0 … 8 |  | yes |  |
| Forces (ids) | (empty) |  |  |  | Empty = all forces that bend the stroke |
| Move | [0,0,0] |  |  | yes |  |
| Rotate | 0 |  | ° | yes |  |
| Scale | 1 | 0.5 … 1.5 (slider) |  | yes |  |
| Pivot | [0,0,0] |  |  | yes |  |
| Draw-on offset | 0 | -0.5 … 0.5 (slider) |  | yes |  |
| Order | behind |  |  |  |  Options: Behind, In front. |
| Own grain per copy | on |  |  |  |  |
| Opacity over copies | {"keys":[[0,1],[1,0.25]]} |  |  |  |  |
| Width over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Hue shift over copies (°) | {"keys":[[0,0],[1,0]]} |  |  |  |  |
| Brightness over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Scatter over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Density over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |

#### Layer: Forces

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Forces act on | inherit |  |  |  |  Options: As each force says, Strokes only, Particles only, Both, No forces. |

<a id="page-reference-properties--props-look"></a>

### Look (Look panel)

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Name | Look |  |  |  |  |

#### Look: Bleed

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Bleed | 0 | 0 … 2 |  | yes | Ink settling: scatter widens (x line width) over the first frames after a stroke lands. |
| Bleed frames | 12 | 1 … 96 |  |  |  |

#### Look: Accumulation

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Accumulate | on |  |  |  |  |
| Accumulation seed | 0 | 0 …  |  | yes |  |

#### Look: Depth

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Depth effects | on |  |  |  |  |
| Focus multiplier | 1 | 0 … 3 |  | yes |  |

<a id="page-reference-properties--props-style-particles"></a>

### Look style: particles (Look panel)

#### Look style: particles: Dots

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  |  |  |
| Density | 0.6 | 0 … 4 | dots/unit² | yes |  |
| Dot size | 1.6 | 0.05 … 24 | units | yes |  |
| Size jitter | 0.35 | 0 … 1 |  | yes |  |
| Opacity | 0.85 | 0 … 1 |  | yes |  |
| Opacity jitter | 0.3 | 0 … 1 |  | yes |  |
| Hue jitter | 0 | 0 … 180 | deg | yes |  |
| Brightness jitter | 0.08 | 0 … 1 |  | yes |  |
| Dot shape | soft |  |  |  |  Options: Soft disc, Hard disc, Square. |
| Min size on screen | 0.75 | 0 … 4 | px |  |  |
| Max dots per stroke | 400000 | 1 …  |  |  |  |
| Blend | normal |  |  |  |  Options: Normal, Add, Screen, Multiply, Erase. |

#### Look style: particles: Cross-section

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Cross-section A | (empty) |  |  |  |  |
| Cross-section B | (empty) |  |  |  |  |
| Flip sides | off |  |  |  |  |
| Scatter | 0 | 0 … 40 | units | yes |  |
| Depth thickness | 0 | 0 … 100 | units | yes | Extends the line into depth (along the surface normal). With Depth shape Tube the dots fill an ellipse this deep and as wide as the line (equal to the width: a round tube); the cross-section profile then acts around the tube. |
| Depth scatter | 0 | 0 … 4 |  | yes | Scatter into depth, as a multiple of the scatter. With Depth shape Tube the scatter cloud is round (elliptical) instead of a rectangle. |
| Depth shape | tube |  |  |  | How depth thickness and depth scatter extend the line: Tube gives a round cross-section, Sheet the older flat band extruded in depth. Options: Tube (round), Sheet (flat extrusion). |
| Along-line jitter | 0 | 0 … 20 | units | yes |  |

#### Look style: particles: Grain

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Grain | hold |  |  |  |  Options: Hold, Flow, Boil, Loop. |
| Amount | 1 | 0 … 4 |  | yes |  |
| Frequency | 0.05 | 0 … 1 | /unit | yes |  |
| Speed | 1 | 0 … 10 | /s | yes |  |
| Hold frames | 2 | 1 … 48 |  |  |  |
| Loop frames | 48 | 2 … 10000 |  |  |  |
| Re-roll placement on boil | on |  |  |  |  |
| Noise space | line |  |  |  |  Options: Line (travels with it), World (line moves through it). |

#### Look style: particles: Shape

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Atlas columns | 1 | 1 … 16 |  |  |  |
| Atlas rows | 1 | 1 … 16 |  |  |  |
| Atlas cells | random |  |  |  |  Options: Random per dot, Flipbook. |
| Flipbook rate | 12 | 0 … 60 | cells/s | yes |  |
| Size across width | (empty) |  |  |  | Dot size multiplier from the left edge (0) to the right edge (1). |
| Facing | camera |  |  |  |  Options: Face camera, Flat on surface. |
| Rotation | fixed |  |  |  |  Options: Fixed angle, Random per dot, Aligned to line. |
| Angle / offset | 0 | -360 … 360 | deg | yes |  |
| Random range | 360 | 0 … 360 | deg | yes |  |
| Stretch along | 1 | 0.05 … 20 |  | yes |  |
| Stretch across | 1 | 0.05 … 20 |  | yes |  |

#### Look style: particles: Colour

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Saturation jitter | 0 | 0 … 1 |  | yes |  |
| Gradient across width | 0 | 0 … 1 |  | yes |  |
| Left edge colour | [1,0.3,0.1,1] |  |  | yes |  |
| Right edge colour | [0.1,0.3,1,1] |  |  | yes |  |
| Conserve ink | off |  |  |  | Lower opacity as dots scatter so total ink stays constant. |

#### Look style: particles: Ends and corners

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Ends | flat |  |  |  | Shape of the dot band at the ends of the line, of the visible part while it draws on, and of dashes. Options: Round, Flat (cut off), Tapered point. |
| Corners | sharp |  |  |  | Round fills the outside of a hard corner with a fan of dots and removes the doubled dots inside it. Options: Round, Sharp (notched). |
| Dash ends | flat |  |  |  |  Options: Like the ends, Flat. |

<a id="page-reference-properties--props-style-ribbon"></a>

### Look style: ribbon (Look panel)

#### Look style: ribbon: Ribbon

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  |  |  |
| Width scale | 1 | 0 … 4 |  | yes |  |
| Opacity | 1 | 0 … 1 |  | yes |  |
| Blend | normal |  |  |  |  Options: Normal, Add, Screen, Multiply, Erase. |
| Facing | surface |  |  |  |  Options: Flat on surface, Face camera. |

#### Look style: ribbon: Geometry

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Tessellation | adaptive |  |  |  |  Options: Adaptive (pixel tolerance), Per span, Spacing. |
| Tolerance | 0.35 | 0.02 … 20 | px | yes |  |
| Pieces per span | 8 | 0 … 256 |  |  | 0 = straight lines between curve points. |
| Piece length | 4 | 0.05 … 200 | units | yes |  |
| Joins | round |  |  |  |  Options: Miter, Round, Bevel. |
| Miter limit | 4 | 1 … 20 |  |  |  |
| Start cap | round |  |  |  |  Options: Butt, Round, Square, Tapered. |
| End cap | round |  |  |  |  Options: Butt, Round, Square, Tapered. |
| Wobble | 0 | 0 … 4 |  | yes | Sideways wobble of the strip from the scatter x jitter channels (pen speed by default), like the particle line scatter. |
| Tube depth | 0 | 0 … 2 | x width | yes | Extends the ribbon into depth (along the surface normal) as a tube: 0 = flat ribbon, 1 = a round tube as deep as it is wide. Follows the width (pressure, tapers). Tubes end in flat caps. |
| Tube sides | 12 | 3 … 64 |  |  | Sides around a tube (times Ribbon detail and the render quality). |
| Taper length | 2 | 0 … 20 | x width | yes |  |

#### Look style: ribbon: Texture

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Texture | (empty) |  |  |  |  Options: None (solid). |
| Tiling | even |  |  |  |  Options: Even, Even, width-relative, By points, Stretch, Head-locked. |
| Tile length | 100 | 0.1 … 2000 | units | yes |  |
| Tile scale (width-relative) | 1 | 0.01 … 20 |  | yes |  |
| Points per tile | 1 | 0.05 … 32 |  |  |  |
| U offset | 0 | -10 … 10 (slider) | tiles | yes |  |
| Scroll speed | 0 | -10 … 10 (slider) | tiles/s | yes |  |
| Mirror across | off |  |  |  |  |
| Start cap slice | 0 | 0 … 1 |  |  | Fraction of the texture (along U) used once at the start. |
| End cap slice | 1 | 0 … 1 |  |  | Texture U where the end cap region begins (1 = no end cap). |
| Flipbook columns | 1 | 1 … 16 |  |  |  |
| Flipbook rows | 1 | 1 … 16 |  |  |  |
| Flipbook rate | 12 | 0 … 60 | frames/s | yes |  |
| Filtering | linear |  |  |  |  Options: Linear + mipmaps, Nearest (crisp pixels). |
| Dash end softness | 0 | 0 … 50 | units | yes |  |
| Restart texture per dash | off |  |  |  |  |

<a id="page-reference-properties--props-style-line"></a>

### Look style: line (Look panel)

#### Look style: line: Line

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  |  |  |
| Width scale | 1 | 0 … 4 |  | yes |  |
| Opacity | 1 | 0 … 1 |  | yes |  |
| Ends | flat |  |  |  |  Options: Round, Flat. |
| Blend | normal |  |  |  |  Options: Normal, Add, Screen, Multiply, Erase. |

<a id="page-reference-properties--props-node"></a>

### Every scene node: transform (Transform panel, Inspector)

#### Every scene node: transform: Node

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Name | (empty) |  |  |  |  |
| Visible | on |  |  |  |  |

#### Every scene node: transform: Transform

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Position | [0,0,0] |  |  | yes |  |
| Rotation | [0,0,0] |  | deg | yes |  |
| Rotate order | XYZ |  |  |  |  Options: XYZ, XZY, YXZ, YZX, ZXY, ZYX. |
| Scale | [1,1,1] |  |  | yes |  |
| Pivot | [0,0,0] |  |  | yes |  |

#### Every scene node: transform: Constraints

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Look-at weight | 1 | 0 … 1 |  | yes |  |
| Look-at offset | [0,0,0] |  |  | yes |  |
| Up vector | [0,1,0] |  |  |  |  |
| Path position | 0 | 0 … 1 |  | yes |  |
| Path weight | 1 | 0 … 1 |  | yes |  |
| Face along path | off |  |  |  |  |
| Bank | 0 | -90 … 90 (slider) |  | yes |  |
| Parent weight | 1 | 0 … 1 |  | yes |  |
| Parent follows | full |  |  |  |  Options: Position + rotation, Position only, Rotation only. |
| Shake (deg) | [0.6,0.8,0.3] |  |  | yes |  |
| Shake speed | 0.7 | 0 … 10 | Hz | yes |  |
| Shake weight | 1 | 0 … 1 |  | yes |  |
| Shake seed | 1 | 0 …  |  |  |  |

<a id="page-reference-properties--props-clip"></a>

### Clip (Inspector with a clip selected)

#### Clip: Clip

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Name | (empty) |  |  |  |  |
| Visible | on |  |  | yes |  |
| Mode | scene |  |  |  | In this scene: the comp's strokes are drawn in this comp's 3D scene, through this camera. Rendered separately: the comp is rendered through its own camera and placed here as a picture. Options: In this scene, Rendered separately. |
| Opacity | 1 | 0 … 1 |  | yes |  |

#### Clip: Transform

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Position | [0,0,0] |  |  | yes |  |
| Rotation | [0,0,0] |  | deg | yes |  |
| Scale | [1,1,1] |  |  | yes |  |
| Rotate order | XYZ |  |  |  |  Options: XYZ, XZY, YXZ, YZX, ZXY, ZYX. |
| Anchor | [0,0,0] |  |  | yes | Point of the comp (its units, 0 = centre of its frame) placed at Position; rotation and scale turn around it. |

#### Clip: Time

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Start | 0 |  | frames |  |  |
| Length | 1 | 1 …  | frames |  |  |
| Source in | 0 |  | frames |  | First frame of the comp the clip plays (the lowest one when reversed). |
| Speed | 1 | 0.1 … 4 (slider) |  |  | Comp frames per frame here. Negative plays backwards. |
| Reverse | off |  |  |  |  |
| Past the end of the comp | none |  |  |  | What plays when the clip reaches past the comp's frames. Options: Nothing, Hold the last frame, Loop, Ping-pong. |
| Freeze | off |  |  | yes |  |
| Freeze frame | 0 |  | frames | yes |  |
| Time remap | off |  |  |  |  |
| Comp time | 0 |  | frames | yes | With Time remap on: the comp frame shown now. Key it to retime freely. |

<a id="page-reference-properties--props-node-force"></a>

### Force (Forces panel)

#### Force: Active

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| From frame | -1 | -1 … 1000 |  |  | -1 = from the project start. |
| To frame | -1 | -1 … 1000 |  |  | -1 = to the project end (follows the project length). |
| Fade in | 0 | 0 … 120 | fr |  |  |
| Fade out | 0 | 0 … 120 | fr |  |  |

#### Force: Force

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Type | wave |  |  |  |  Options: Gravity point, Vector field, Swirl, Noise, Wave, Cymatics plate, Tornado, Torus, Shell, Line attract, Twist string, Burst, Cone push, Recall, Freeze, Wind, Drift, Follow path, Attract to shape, Bend, Twist, Taper, Lattice (later), Collide (later), Audio (later). |
| Enabled | on |  |  | yes |  |
| Strength | 12 | -200 … 200 (slider) |  | yes | Signed: negative reverses. Units, degrees (swirl/bend/twist) or 0..1 (recall, attract to shape). |

#### Force: Falloff

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Falloff shape | sphere |  |  |  |  Options: Sphere, Infinite, Plane slab, Cylinder, Box. |
| Radius | 600 | 0.001 … 3000 |  | yes |  |
| Falloff | smooth |  |  |  |  Options: None, Linear, Smooth, Inverse square, Shell, Custom curve. |
| Curve | {"keys":[[0,1],[1,0]]} |  |  |  |  |
| Core | 20 | 0.001 … 500 |  | yes | Minimum distance for inverse-distance maths. |

#### Force: Target

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Target | both |  |  |  |  Options: Strokes (bend the line), Particles (move dots), Both. |
| Stroke amount | 1 | 0 … 2 (slider) |  | yes |  |
| Particle amount | 1 | 0 … 2 (slider) |  | yes |  |
| Space | world |  |  |  |  Options: World, Stroke's surface. |
| Max offset | 0 | 0 … 1000 |  | yes | 0 = no clamp |
| Channel link | none |  |  |  |  Options: None, Width, Opacity, Scatter, Density, Dot size, Pressure (raw), Speed (raw), User 1, User 2, User 3, User 4. |
| Affects | all |  |  |  |  Options: All in reach, Only listed, All except listed. |

#### Force: Timing

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Timing | afterDrawn |  |  |  |  Options: From origin, After drawn, Age as travel. |
| Delay | 0 | 0 … 10 | s | yes |  |
| Rise | 1 | 0 … 10 | s | yes |  |

#### Force: Kind

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Power | 0 | 0 … 3 |  | yes |  |
| Overshoot | off |  |  |  |  |
| Field | (empty) |  |  |  |  |
| Field B | (empty) |  |  |  |  |
| Blend A-B | 0 | 0 … 1 |  | yes |  |
| Scroll X | 0 |  | u/s | yes |  |
| Scroll Y | 0 |  | u/s | yes |  |
| Rotate | 0 |  | °/s | yes |  |
| Steps | 8 | 1 … 32 |  | yes |  |
| Twist | 0 | -5 … 5 (slider) |  | yes |  |
| Inward | 0 | -200 … 200 (slider) |  | yes |  |
| Angular speed | 0 | -360 … 360 (slider) | °/s | yes |  |
| Frequency | 0.01 | 0 … 0.1 |  | yes |  |
| Speed | 0.5 | -5 … 5 (slider) |  | yes |  |
| Octaves | 2 | 1 … 6 |  | yes |  |
| Roughness | 0.5 | 0 … 1 |  | yes |  |
| Noise | curl |  |  |  |  Options: Curl (smooth flow), Simplex (rough). |
| Seed | 1 | 0 …  |  |  |  |
| Wavelength | 120 | 0.01 … 1000 |  | yes |  |
| Phase | 0 |  | ° | yes |  |
| Direction | radial |  |  |  |  Options: Radial, Along surface normal, Fixed axis (Z), Along the line. |
| Source | point |  |  |  |  Options: Point (rings), Line (X axis), Plane (travels along X). |
| Pulse | 0 | 0 … 5 | Hz | yes | Standing oscillation: amplitude x cos(2 pi pulse t) |
| n | 3 | 1 … 12 |  | yes |  |
| m | 5 | 1 … 12 |  | yes |  |
| Plate size | 1000 | 1 …  |  | yes |  |
| Column height | 400 | 0.01 …  |  | yes |  |
| Ring radius | 200 | 0 …  |  | yes |  |
| Shimmer | 0 |  … 50 (slider) |  | yes |  |
| Lobes | 6 | 0 … 24 |  | yes |  |
| Shell radius | 300 | 0 …  |  | yes |  |
| Segment length | 400 | 0 …  |  | yes |  |
| Stroke | (empty) |  |  |  | Stroke id (line attract to a stroke, follow path, attract to shape) |
| Trigger frame | 0 |  |  | yes |  |
| Kick rate | 4 | 0 … 20 |  | yes |  |
| Return rate | 0 | 0 … 10 |  | yes |  |
| Cone angle | 30 | 0.1 … 179 | ° | yes |  |
| Edge softness | 0.3 | 0 … 1 |  | yes |  |
| Freeze at frame | 0 |  |  | yes |  |
| Gusts | 0.5 | 0 … 2 |  | yes |  |
| Gust frequency | 0.5 | 0 … 5 |  | yes |  |
| Focus radius | 200 | 0 …  |  | yes |  |

#### Force: Follow

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Carrier | (empty) |  |  |  | Stroke id, or "brush" |
| At | head |  |  |  |  Options: Head, Tail, Fixed place (u). |
| u | 0.5 | 0 … 1 |  | yes |  |
| Offset (t, s, n) | [0,0,0] |  |  | yes |  |
| Orient to line | on |  |  |  |  |
| Linger | 0 | 0 … 5 | s | yes |  |
| When hidden | off |  |  |  |  Options: Off, On. |
| Strength from | none |  |  |  |  Options: None, Width, Opacity, Scatter, Density, Dot size, Pressure (raw), Speed (raw), User 1, User 2, User 3, User 4. |
| Radius from | none |  |  |  |  Options: None, Width, Opacity, Scatter, Density, Dot size, Pressure (raw), Speed (raw), User 1, User 2, User 3, User 4. |
| Affect carrier | off |  |  |  |  |

<a id="page-reference-properties--props-node-fluid"></a>

### Fluid (Fluid panel)

#### Fluid: Effect

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  | yes |  |
| Target | both |  |  |  |  Options: Strokes (bend the line), Particles (move dots), Both. |
| Strength | 1 | 0 … 2 (slider) |  | yes | 1 = ink goes exactly where the flow carries it. |
| Stroke amount | 1 | 0 … 2 (slider) |  | yes |  |
| Particle amount | 1 | 0 … 2 (slider) |  | yes |  |
| Particle spread | 0.5 | 0 … 1 |  | yes | Particles target: each dot is carried a different fraction of the way (0 = all dots move together like the line, 1 = from not at all to all the way), so the line smears out along the flow. |
| Particle diffusion | 0.2 | 0 … 1 |  | yes | Particles target: each dot also strays sideways by this fraction of how far it has been carried, so the ink breaks up into a cloud. |
| Edge falloff | smooth |  |  |  |  Options: None, Linear, Smooth. |
| Falloff width | 0.1 | 0 … 0.5 |  |  | Fraction of the domain over which the effect fades out at its edges. |
| Timing | afterDrawn |  |  |  |  Options: Present from the start, After drawn (lands, then drifts). |
| Affects | all |  |  |  |  Options: All in reach, Only listed, All except listed. |
| Carry emitters/walls | off |  |  |  | Also move strokes marked as emitters or walls. |

#### Fluid: Active

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| From frame | -1 | -1 … 1000 |  |  | -1 = from the project start. |
| To frame | -1 | -1 … 1000 |  |  | -1 = to the project end (follows the project length). |
| Fade in | 0 | 0 … 120 | fr |  |  |
| Fade out | 0 | 0 … 120 | fr |  |  |

#### Fluid: Solver

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Resolution | 256 | 16 … 1024 |  |  | Cells along the longer side of the domain. |
| Viscosity | 0 | 0 … 50 | cells²/s | yes |  |
| Vorticity | 2 | 0 … 20 |  | yes | Vorticity confinement: curl detail. |
| Damping | 0.2 | 0 … 5 | 1/s | yes |  |
| Pressure iterations | 40 | 1 … 400 |  |  |  |
| Advection | semiLagrangian |  |  |  |  Options: Semi-Lagrangian, MacCormack. |
| Boundary | closed |  |  |  |  Options: Closed box, Open, Wrap. |
| Emitter strength | 2000 | 0 … 4000 | u/s² | yes |  |
| Buoyancy | 0 | -500 … 500 (slider) | u/s² | yes | Push on emitted smoke along the gravity direction (negative = sinks). |
| Gravity direction | 90 |  | ° |  | Direction smoke rises, in the plane (90 = up). |
| Scene forces as input | 0 | 0 … 10 |  | yes | Scale of scene forces reaching the domain, added as body forces (0 = off). |
| Sub-steps | 2 | 1 … 16 |  |  |  |
| Speed | 1 | 0 … 4 |  |  |  |
| Start frame | 0 |  |  |  |  |
| End frame | -1 |  |  |  | -1 = project end. |
| Pre-roll | 0 | 0 … 1000 |  |  | Frames simulated before the start (not stored). |

#### Fluid: Cache

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Cache resolution | 0 | 0 … 1024 |  |  | 0 = same as the solver. |
| Frame step | 1 | 1 … 8 |  |  | Store every n-th frame and interpolate between. |
| Dot map resolution | 64 | 16 … 128 |  |  | Grid the particle stage samples on the GPU. |

<a id="page-reference-properties--props-node-group"></a>

### Group (Inspector, Echo, Symmetry)

#### Group: Group reveal

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Head | 1 | 0 … 1 |  | yes | Progress through the group: 0 = nothing drawn, 1 = every stroke drawn. Key it to draw the group on. |
| Overlap | 0 | 0 … 0.95 |  | yes | 0 = one stroke after another; higher values start the next stroke before the previous one ends. |
| Order | drawn |  |  |  |  Options: Order drawn, Reverse. |

#### Group: Echo

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo | on |  |  | yes |  |
| Copies | 8 | 0 … 256 |  | yes |  |
| Time offset | 4 | -24 … 24 (slider) | fr | yes |  |
| Force steps | 1 | 0 … 8 |  | yes |  |
| Forces (ids) | (empty) |  |  |  | Empty = all forces that bend the stroke |
| Move | [0,0,0] |  |  | yes |  |
| Rotate | 0 |  | ° | yes |  |
| Scale | 1 | 0.5 … 1.5 (slider) |  | yes |  |
| Pivot | [0,0,0] |  |  | yes |  |
| Draw-on offset | 0 | -0.5 … 0.5 (slider) |  | yes |  |
| Order | behind |  |  |  |  Options: Behind, In front. |
| Own grain per copy | on |  |  |  |  |
| Opacity over copies | {"keys":[[0,1],[1,0.25]]} |  |  |  |  |
| Width over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Hue shift over copies (°) | {"keys":[[0,0],[1,0]]} |  |  |  |  |
| Brightness over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Scatter over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Density over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |

#### Group: Forces

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Forces act on | inherit |  |  |  |  Options: As each force says, Strokes only, Particles only, Both, No forces. |

<a id="page-reference-properties--props-node-camera"></a>

### Camera (Cameras panel, Inspector)

#### Camera: Camera

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Projection | perspective |  |  |  |  Options: Perspective, Orthographic. |
| Focal length | 35 | 1 … 300 | mm | yes |  |
| Focus distance | 2000 | 0 …  |  | yes |  |
| Aperture | 0 | 0 … 10 |  | yes |  |
| Near clip | 1 | 0.001 …  |  |  |  |
| Far clip | 100000 | 1 …  |  |  |  |
| Sensor height | 24 | 1 … 60 | mm |  |  |
| Ortho height | 1080 | 1 …  |  | yes |  |

<a id="page-reference-properties--props-node-surface"></a>

### Surface (Space panel, Inspector)

#### Surface: Surface

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Shape | plane |  |  |  |  Options: Plane, Sphere, Cylinder. |
| Draw on | outside |  |  |  |  Options: Outside (nearest hit), Inside (far hit). |
| Cylinder | infinite |  |  |  |  Options: Infinite, Open ends, Capped. |
| Half height | 1 | 0.01 … 10 |  | yes |  |

#### Surface: Echo

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo | on |  |  | yes |  |
| Copies | 8 | 0 … 256 |  | yes |  |
| Time offset | 4 | -24 … 24 (slider) | fr | yes |  |
| Force steps | 1 | 0 … 8 |  | yes |  |
| Forces (ids) | (empty) |  |  |  | Empty = all forces that bend the stroke |
| Move | [0,0,0] |  |  | yes |  |
| Rotate | 0 |  | ° | yes |  |
| Scale | 1 | 0.5 … 1.5 (slider) |  | yes |  |
| Pivot | [0,0,0] |  |  | yes |  |
| Draw-on offset | 0 | -0.5 … 0.5 (slider) |  | yes |  |
| Order | behind |  |  |  |  Options: Behind, In front. |
| Own grain per copy | on |  |  |  |  |
| Opacity over copies | {"keys":[[0,1],[1,0.25]]} |  |  |  |  |
| Width over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Hue shift over copies (°) | {"keys":[[0,0],[1,0]]} |  |  |  |  |
| Brightness over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Scatter over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |
| Density over copies | {"keys":[[0,1],[1,1]]} |  |  |  |  |

#### Surface: Forces

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Forces act on | inherit |  |  |  |  Options: As each force says, Strokes only, Particles only, Both, No forces. |

<a id="page-reference-properties--props-meshsurface"></a>

### Mesh surface (Mesh panel)

#### Mesh surface: Display

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Display | flat |  |  |  |  Options: Flat shaded, Wireframe, Texture, Hidden. |
| Colour | [0.62,0.66,0.72,1] |  |  | yes |  |
| Hide strokes behind it | off |  |  |  | Invisible blocker: strokes on the far side of the model are hidden (uses a depth buffer for this scene). |
| Show in file renders | off |  |  |  |  |

#### Mesh surface: Drawing

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Stroke offset | 1.5 | 0 … 20 |  |  | New strokes float this far above the surface (local units). |

#### Mesh surface: Animation

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Start frame | 0 |  |  | yes |  |
| Speed | 1 | -2 … 4 (slider) |  | yes |  |
| Loop | loop |  |  |  |  Options: Loop, Once (hold), Ping-pong. |

<a id="page-reference-properties--props-fill"></a>

### fill

#### fill: Fill

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Draw | below |  |  |  |  Options: Below its first outline, Above its outlines. |
| Rule | evenodd |  |  |  |  Options: Even-odd (inner outlines are holes), Non-zero (by direction). |

<a id="page-reference-properties--props-soundfx"></a>

### soundFx

#### soundFx: Stroke sound

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Master level | 0.8 | 0 … 2 |  |  |  |
| Grains per frame (most) | 2000 | 1 … 4000 |  |  | Budget: at most this many grains start per frame; the quietest are dropped first. |

#### soundFx: Echo

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo time | 0.35 | 0.01 … 2 | s |  |  |
| Echo feedback | 0.35 | 0 … 0.95 |  |  |  |
| Echo tone | 0.6 | 0 … 1 |  |  |  |
| Ping-pong | on |  |  |  |  |
| Echo level | 0.7 | 0 … 1.5 |  |  |  |

#### soundFx: Reverb

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Reverb size | 0.7 | 0 … 1 |  |  |  |
| Reverb damping | 0.4 | 0 … 1 |  |  |  |
| Reverb width | 1 | 0 … 1 |  |  |  |
| Reverb level | 0.6 | 0 … 1.5 |  |  |  |

<a id="page-reference-properties--props-style-fill"></a>

### style:fill

#### style:fill: Fill

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  |  |  |
| Fill with | solid |  |  |  |  Options: Solid colour, Image texture, Scattered particles. |
| Opacity | 1 | 0 … 1 |  | yes |  |
| Colour from | fill |  |  |  | The fill object's colour (Fill panel, keyable per fill) or the colour below (shared by every fill with this Look). Options: The fill (its colour), This style. |
| Style colour | [1,1,1,1] |  |  | yes |  |
| Blend | normal |  |  |  |  Options: Normal, Add, Screen, Multiply, Erase. |

#### style:fill: Texture

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Texture | (empty) |  |  |  |  Options: None. |
| Tile size | 256 | 1 … 2000 |  | yes | Width of one texture tile in units (px on the home plane). |
| Rotation | 0 | -180 … 180 (slider) |  | yes | Degrees. |
| Offset X | 0 |  |  | yes |  |
| Offset Y | 0 |  |  | yes |  |
| Tint with colour | off |  |  |  | Multiply the texture by the fill colour (off: the image as it is, with the colour's alpha). |

#### style:fill: Particles

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Density | 4 | 0.01 … 50 |  |  | Dots per 10 x 10 units. |
| Dot size | 4 | 0 … 40 |  | yes | Units. |
| Size jitter | 0.3 | 0 … 1 |  | yes |  |
| Position jitter | 1 | 0 … 1 |  |  | 0 = an even hexagonal grid, 1 = scattered. |
| Opacity jitter | 0 | 0 … 1 |  | yes |  |
| Boil | 0 | 0 … 1 |  | yes | Dots move a little every frame (0 = hold still). |
| Seed | 0 | 0 …  |  |  |  |
| Sprite | soft |  |  |  |  Options: Soft, Hard, Square. |
| Random rotation | on |  |  |  |  |
| Max dots | 200000 | 100 … 2000000 |  |  |  |

<a id="page-reference-properties--props-style-sound"></a>

### style:sound

#### style:sound: Sound

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Enabled | on |  |  |  |  |
| Source | synth |  |  |  |  Options: Built-in synth, Sound asset (granulated). |
| Synth | sine |  |  |  |  Options: Sine, Saw, Noise, Plucked string. |
| Sound | (empty) |  |  |  | An imported sound (source "Sound asset"). Position along the line scans the read position in the sound. |
| Level | 0.5 | 0 … 2 |  | yes |  |
| Base note | 57 | 0 … 127 | MIDI | yes | 57 = A3 (220 Hz). For sounds: the note at which they play unchanged. |
| Pitch range | 24 | 0 … 96 | st | yes |  |
| Scale | none |  |  |  |  Options: Free (no scale), Chromatic, Major, Minor, Pentatonic. |
| Tone | 0.6 | 0 … 1 |  | yes |  |
| Stereo width | 1 | 0 … 1 |  | yes |  |

#### style:sound: Sound envelope

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Attack | 0.05 | 0 … 2 | s | yes |  |
| Sustain | seconds |  |  |  |  Options: For a time, While on screen. |
| Sustain time | 2 | 0 … 10 | s | yes |  |
| Release | 0.6 | 0 … 4 | s | yes |  |

#### style:sound: Grains

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Grains per second | 30 | 0 … 120 |  | yes |  |
| Grain length | 0.12 | 0.005 … 1 | s | yes |  |
| Grain softness | 0.5 | 0.01 … 0.5 |  | yes |  |
| Points per line | 16 | 8 … 32 |  |  |  |
| Scan speed | 0.25 | 0 … 4 | /s | yes | How many times per second the read head runs along the line (0 = grains pick random points). |
| Scan jitter | 0.05 | 0 … 1 |  | yes |  |
| Pitch spread | 0.1 | 0 … 12 | st | yes |  |
| Sound start | 0 | 0 … 1 |  | yes |  |
| Sound range | 1 | 0 … 1 |  | yes |  |

#### style:sound: Sound effects

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Echo send | 0.15 | 0 … 1 |  | yes |  |
| Reverb send | 0.25 | 0 … 1 |  | yes |  |

#### style:sound: Sound mapping

| Setting | Default | Range | Unit | Keyable | What it does |
|---|---|---|---|---|---|
| Pitch (x pitch range) from | y |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Pitch (x pitch range) amount | 1 | -1 … 1 |  | yes |  |
| Level from | pressure |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Level amount | 0.6 | -1 … 1 |  | yes |  |
| Level (second input) from | change |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Level (second input) amount | 0.3 | -1 … 1 |  | yes |  |
| Pan from | x |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Pan amount | 1 | -1 … 1 |  | yes |  |
| Tone from | brightness |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Tone amount | 0.4 | -1 … 1 |  | yes |  |
| Distance (quieter, darker, more reverb) from | depth |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Distance (quieter, darker, more reverb) amount | 1 | -1 … 1 |  | yes |  |
| Random pitch spread from | curvature |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Random pitch spread amount | 0.5 | -1 … 1 |  | yes |  |
| Grain density from | speed |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Grain density amount | 0.3 | -1 … 1 |  | yes |  |
| Grain length from | width |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Grain length amount | 0.3 | -1 … 1 |  | yes |  |
| Sample read position from | arc |  |  |  |  Options: None, Position X (left to right), Position Y (bottom to top), Depth (distance from camera), Pen pressure, Drawing speed, Pen tilt (1 = upright), Width, Brightness, Opacity, Curvature / wobble, Change since last frame, Position along the line, User 1, User 2, User 3, User 4. |
| Sample read position amount | 1 | -1 … 1 |  | yes |  |

<a id="page-reference-expressions"></a>

## Expressions

*Source: docs/help/reference/expressions.md*

An expression is a small formula that sets a number for you on every frame. Use one to wobble a value, follow a sound, ripple a width along a line, or copy another value. This page lists everything the formula language understands today.

The language is deliberately small: numbers, a fixed list of names and functions, operators, and `? :`. There are no loops, no assignments, and no way to run other code.

### Where you can type one

**In a number field.** Click a number field, type `=` and then the formula, and press Enter. Example: `= value + sin(time * 2) * 10`.

- This works in the number fields of keyable properties: the rows with a key button (◇) at the right, as in the **Inspector**, the style rows of the **Look** panel, the **Echo** panel and the selected-smear rows of the **Smear** panel.
- It does not work in panel settings that have no key button (for example the smear brush settings at the top of the **Smear** panel, the fields inside the **Drivers** panel, or the Audio tab of the **Timeline**).
- When a field has a formula, a small purple `=` shows in front of its value and its key button shows `ƒ`. Clicking the field to type shows `= ` and the current formula, so you can edit it.
- To remove the formula, type `=` and nothing else, or type a plain number (the number replaces the formula).

**In the Drivers panel.** Each property can carry a stack of drivers. An Expression driver has a text box for the formula. Open the panel in any of these ways:

- right-click a key button (◇) and pick **Expression** under **Add driver**;
- in the **Line Curves** strip, click the `ƒ` button of a lane (see [Ripple a width along a line](#page-tutorials-expression-ripple));
- open the **Drivers** tab in the right dock (Draw, Edit and Animate workspaces) and use **Drivers > Add driver…**.

In the formula box, press Enter to apply (Shift+Enter makes a new line). The box also has **Drivers > Presets…**, **Drivers > Save preset** and **Drivers > Apply to selection** (puts the same formula on the same property of every other selected object).

A typed `= formula` and an Expression driver are the same thing. Typing `=` in a field creates an Expression driver (or replaces the one already there). A new Expression driver starts as `value`, with **Drivers > Mode** set to `replace` and **Drivers > Amount** set to 1: the formula's result becomes the value.

**Not to be confused with plain arithmetic.** Without `=`, a number field still accepts a one-time calculation: `2*3`, `100/4`, `(10+5)*2`. Starting with an operator changes the current value: `+10`, `*2`, `/2`, and `- 5` (minus, then a space). These give a number once; nothing stays attached. This calculator knows only `+ - * /` and parentheses.

### Numbers and units

- Numbers: `12`, `1.5`, `.5`, `1e-3`.
- `time` is in seconds and `frame` is in frames. `fps` converts between them.
- `sin`, `cos`, `tan` and the other angle functions work in radians, even when the property itself is in degrees. Use `pi` to convert: degrees = radians × 180 / `pi`.
- The result is clamped to the property's own limits (for example, a value that cannot go below 0 stays at 0), and rounded for whole-number properties.

### Variables

| Name | What it holds |
|---|---|
| `value` | The value so far: the typed or keyed value, after any drivers above this one in the stack. |
| `base` | The typed or keyed value, before any drivers. |
| `time` | Current time in seconds. |
| `frame` | Current frame number. |
| `fps` | Frames per second of the project. |
| `duration` | Length of the project in seconds. |
| `amount` | This driver's **Drivers > Amount**. |
| `index`, `count` | Position of this object among its siblings (strokes in the same group or drawing), counting from 0, and how many there are. On a "members" driver (a group, surface or layer driving every stroke inside), they run over those strokes. |
| `seed` | The object's own random seed (each stroke has one). |
| `u` | Position along the line, 0 at the start and 1 at the end. Only when driving a channel along the line (the `ƒ` buttons in **Line Curves**). Anywhere else it is an error. |
| `length` | Length of the stroke in units (strokes only). |
| `age` | Seconds since the stroke's drawing started (strokes on a layer). |
| `head` | The stroke's draw-on **Head** (1 when it is fully drawn). |
| `pi`, `e` | 3.14159… and 2.71828… |

Object names, used only inside `prop()`: `self` (this object), `parent` (the stroke's group or surface, or a node's parent), `camera` (the render camera in use at this frame).

### Operators

From lowest to highest priority:

| Operator | Meaning |
|---|---|
| `c ? a : b` | If `c` is not 0, `a`, else `b`. |
| `\|\|` | Or: 1 if either side is not 0. |
| `&&` | And: 1 if both sides are not 0. |
| `==` `!=` | Equal, not equal (gives 1 or 0). |
| `<` `<=` `>` `>=` | Comparisons (give 1 or 0). |
| `+` `-` | Add, subtract. |
| `*` `/` `%` | Multiply, divide, remainder. Dividing by 0 gives 0. `%` always gives a positive remainder for a positive divisor. |
| `-x` `+x` `!x` | Negative, positive, not (`!x` is 1 when `x` is 0). |
| `^` | Power, grouped from the right: `2^3^2` is `2^9`. It binds tighter than a minus in front: `-2^2` is -4. |

Use parentheses `( )` to group. Text goes in double or single quotes: `"drums"` or `'drums'`.

### Maths functions

| Function | Result |
|---|---|
| `sin(x)` `cos(x)` `tan(x)` | Trigonometry, `x` in radians. |
| `asin(x)` `acos(x)` `atan(x)` | Inverse trigonometry (`asin`, `acos` clamp `x` to -1..1). |
| `atan2(y, x)` | Angle of the point (x, y). |
| `abs(x)` `sign(x)` | Absolute value; -1, 0 or 1. |
| `min(a, b, …)` `max(a, b, …)` | Smallest / largest of 1 to 16 values. |
| `clamp(x, lo, hi)` | `x` kept between `lo` and `hi`. |
| `lerp(a, b, t)` | `a` when `t` is 0, `b` when `t` is 1. |
| `smoothstep(a, b, x)` | 0 below `a`, 1 above `b`, a smooth S between. If `a` is larger than `b` the S runs the other way. |
| `ease(t)` | Smooth S from 0 to 1 for `t` from 0 to 1. |
| `floor(x)` `ceil(x)` `round(x)` `fract(x)` | Round down, up, to nearest; the part after the point. |
| `mod(a, b)` | Remainder (0 when `b` is 0). |
| `pow(a, b)` `sqrt(x)` `exp(x)` `log(x)` | Power, square root (0 for negative `x`), e^x, natural log (0 for `x` of 0 or less). |
| `noise(x)` `noise(x, seed)` | Smooth wandering value from -1 to 1. The same `x` always gives the same value. |
| `random(x)` `random(x, seed)` | A random value from 0 to 1 that is always the same for the same `x`. |

`noise` and `random` are repeatable: scrubbing back and forth, or rendering again, gives the same result. Use `seed` to give each stroke its own: `noise(time + seed)`.

### Functions that read the rest of the scene

| Function | Result |
|---|---|
| `valueAt(seconds)` | This property's value at another time. `valueAt(time - 0.25)` follows a quarter of a second late. |
| `prop(object, "path")` | Another property. The object is a name in quotes (as shown in the **Outliner**), `"Project"` for project settings, or `self`, `parent`, `camera`. The path is the property's path, for example `"strength"` on a force or `"reveal.head"` on a stroke. |
| `audio("track")` `audio("track", "signal")` | A sound's signal at the current frame, from 0 to 1. The track name is the name in the Audio tab of the **Timeline**. Signals: `"level"` (the default), `"low"`, `"mid"`, `"high"`, `"band"`, `"beat"`. |
| `marker("name")` | Time in seconds of the marker with that name. Markers dropped with **Animate > Tap marker (in time with playback)** are all named `beat`, so `marker("beat")` finds the first of them. Name markers yourself with **Animate > Add marker…**. |

Names inside `prop()` and `audio()` are stored as links to the object, not as text. If you rename the force or the audio track later, the formula follows and shows the new name.

### Links and loops

A formula that reads another property makes a link. You can also link without typing: drag the name (label) of a keyable number property onto another one. The property you drop onto follows the one you dragged (a Link driver). Dragging a signal name (Level, Low, Mid…) from the Audio tab's signal lanes onto a property label adds an Audio driver.

If two properties read each other, that is a loop. The app does not freeze: both properties use their own typed or keyed value, and an error such as "Loop: Swirl strength -> Swirl radius -> Swirl strength" shows under both fields. A property that reads itself shows "This value reads itself …; use valueAt() for an earlier time".

### Examples

```
= value + sin(time * 2) * 10
```
Wobbles 10 either side of the keyed value, about once every 3 seconds.

```
= frame < 48 ? 0 : (frame - 48) / 24
```
0 until frame 48, then grows by 1 every 24 frames.

```
= value * (1 + 0.3 * sin(u * 20 - time * 6))
```
On a channel along the line: a ripple that travels along the stroke.

```
= value * (1 + audio("drums", "low"))
```
Up to double the value when the bass of the track named drums is loud.

```
= lerp(2, 30, ease(index / max(1, count - 1)))
```
From 2 on the first stroke of a group to 30 on the last.

```
= value + noise(frame / 12 + seed) * amount
```
Each stroke wanders in its own way.

```
= prop("Swirl 1", "strength") * -1
```
The opposite of the strength of the force named Swirl 1.

The **Drivers > Presets…** list holds these and a few more. Your own presets (**Drivers > Save preset**) are kept in this browser only, for this web address.

### Errors

An error shows in plain words in red: under the number field in the **Inspector** (followed by "(using the base value)") and under the formula in the **Drivers** panel. While a formula is broken, the property uses its typed or keyed value, so the drawing never jumps to garbage.

Common messages:

- "… is not a known name" or "… is not a known function": a typo, or a name from another program (there is no `t`, `x` or `PI`; use `time`, `pi`).
- "sin() takes 1 value, not 2": wrong number of values inside the brackets.
- "… has no value here": for example `u` used on a property that is not a channel along the line, or `length` on something that is not a stroke.
- "A quote is not closed", "The formula ends early", "Unexpected …": a missing quote or bracket.
- "There is no object named …": the name in `prop()` does not match any object.
- "There is no marker named …".
- "The formula gives no finite number": usually an overflow such as `exp(1000)`.

One case shows no error: `audio()` with a track name or signal name that does not exist gives 0. So does a sound that is still loading. If an audio formula seems dead, check the spelling of the track name in the Audio tab.

### Known limits

- The **Drivers** panel layout was not verified by eye (see the build status notes).
- A property driven by a formula appears in the Curves tab of the **Timeline** only when it also has keys.
- **Bake to keys** (in the key button menu and the **Drivers** panel) writes one key per frame over the in/out range (or the whole project) and removes the drivers, if you want plain keys instead.

### Related

- [Ripple a width along a line](#page-tutorials-expression-ripple)
- [Drive a drawing with sound](#page-tutorials-audio-driven)
- [Glossary](#page-reference-glossary)

<a id="page-reference-render-settings"></a>

## Render settings

*Source: docs/help/reference/render-settings.md*

Every setting that changes a render or an export: where it is, what it does, its default and its range. Values come from the app's code.

Two kinds of settings are involved:

- **Project settings** are saved in the project: the **Quality** panel, the project settings in the **Inspector**, cameras, Looks and layers.
- **Render panel settings** are remembered by the browser, not saved in the project. **Render > Defaults** resets them.

How to use them: [Render a sequence and video](#page-tutorials-render-sequence-and-video), [Accumulation passes](#page-tutorials-accumulation-rendering), [Baking and the image cache](#page-tutorials-baking-and-cache).

### Render panel

In **Render**. The box **Render > This render uses** at the top sums up what the next render will use: passes (from the Quality panel), depth of field (from the **Depth** panel), **Final quality**, camera, size and an estimated time per frame.

#### Output

| Setting | Default | What it does |
|---|---|---|
| **Render > Files go to** | **Automatic** | Where files are written. Automatic: the helper if it is running, else a folder you pick (Chrome, Edge), else a ZIP download. You can force **Helper**, **Folder** or **Zip**. **Render > Refresh** looks for the helper again; **Render > Choose folder…** picks the folder. |

#### Range

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Render > Frames** | **All** | All, In / out marks, Custom, Current frame | Which frames to render |
| **Render > From / to** | 0 to last frame | frame numbers | Only for Custom |
| **Render > Step** | 1 | 1–100 | Render every Nth frame |

#### Resolution

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Render > Size** | Project | Project, Preset, Percentage, Custom | Output size. Project = **Width** × **Height** |
| **Render > Preset** | HD 1920×1080 | HD 1280×720, HD 1920×1080, UHD 3840×2160, Square 1080×1080, Vertical 1080×1920, DCI 4K 4096×2160 | For Preset |
| **Render > Percent** | 100 % | 1–800 % | Percentage of the project size |
| **Render > Width / height** | project size | 1–65536 px | For Custom |

Sizes larger than the graphics card's limit are rendered in tiles; the panel then says "tiled (GPU limit … px)". Not verified by eye.

#### Format

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Render > Image** | **PNG 8-bit RGBA** | PNG 8-bit RGBA, PNG 16-bit RGBA, JPG, WebP | Image file type. 16-bit PNG carries 8-bit engine precision (plus supersampling) |
| **Render > Quality** (JPG, WebP) | 0.92 | 0.05–1 | Compression quality |
| **Render > Alpha** | **Straight** | Straight, Premultiplied | How transparency is stored |
| **Render > Background** | off | on / off | On: fill with the project **Background** colour. Off: transparent. JPG always has the background |

#### Quality

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Render > Supersampling** | 1× | 1×–4× | Renders N times larger per side and averages down (smoother edges). Costs N² |
| **Render > Dot density ×** | 1 | 0.1–16 | Multiplies every particle Look's dot count, at the same ink: finer grain, same tone |
| **Render > Ribbon tess. ×** | 1 | 0.25–8 | Multiplies ribbon tessellation: smoother curves on large renders |
| **Render > Motion blur** | off | on / off | Spreads sub-frames across the shutter |
| **Render > Shutter** | 180° | 0–360° | Shutter angle (with motion blur) |
| **Render > Sub-frames** | 4 | 1–64 | Times sampled within the shutter. The accumulation passes are multiplied by this |

Below these the panel shows "N pass-render(s) per frame" = passes × sub-frames × supersampling².

#### Passes

Tick any number. Each becomes its own image sequence.

| Pass | Default | Output |
|---|---|---|
| **Beauty** | on | The picture |
| **Alpha matte** | off | Coverage as a grey image |
| **Per layer** | off | One beauty sequence per visible layer, no background |
| **Depth** | off | Packed 16-bit depth in an 8-bit PNG (format in [File formats](#page-reference-file-formats)) |
| **Stroke id** | off | A colour code per stroke, PNG |

#### Naming

| Setting | Default | What it does |
|---|---|---|
| **Render > Name** | empty = project name | Job and output folder name |
| **Render > Template** | `{project}_{camera}_{pass}.{frame:05}.{ext}` | File name pattern. `{frame:05}` = frame number padded to 5 digits. The panel shows an example |
| **Render > Camera** | **Shot (follows cuts)** | Render through the shot's cameras, following camera cuts, or through one chosen camera for the whole render (ignores cuts) |

#### Video

Shown when Output is not Frames only.

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Render > Output** | **Frames only** | Frames only, Video only, Frames + video | What to make |
| **Render > Encoder** | **Automatic** | Automatic, Browser (WebCodecs MP4), ffmpeg (helper) | Automatic uses ffmpeg when files go to the helper and it found ffmpeg, else the browser |
| **Render > Codec** | H.264 (libx264) | H.264 (libx264), H.265 10-bit (hvc1), ProRes 422 HQ, ProRes 4444 + alpha | ffmpeg only. The browser always makes H.264 (or VP9 / AV1) MP4 |
| **Render > Quality** (video) | **High** | Draft, Standard, High, Max | ffmpeg only: encoder effort and quality (H.264 CRF 23 / 18 / 14 / 9) |
| **Render > Audio** | on | on / off | Mix the audio tracks into the video |

#### Buttons

**Render > Render** (shows the frame count), **Render > Current frame**, **Render > Playblast**, **Render > Defaults**. In the queue: **Pause** / Resume, **Cancel**, **Re-render failed**, **Clear finished**.

**Render > Playblast** uses fixed settings, not the panel's: all project frames, 50% size, background on, browser MP4, downloaded as `<project>_playblast.mp4`.

### Quality panel (project)

In every workspace. Saved in the project.

#### Accumulation passes

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Passes** | 1 | 1–4096 | Draw every frame N times with a different seed and combine. 1 = off. File renders always use this |
| **Combine** | **Density (sum at 1/N)** | Density (sum at 1/N), Average | How passes are combined |
| **Opacity compensation** | on | on / off | Keep the total ink constant as the pass count changes |
| **Dot size scale** | 1 | 0.05–4 | Dot size while accumulating. Keyable |
| **Sub-pixel jitter** | on | on / off | Shift each pass by less than a pixel (smoother edges) |
| **Spread across shutter** | off | on / off | Each pass at a different sub-frame time: motion blur |
| **Shutter** | 0.5 | 0–1 frames | Shutter length for Spread across shutter. Keyable |
| **Progressive viewport** | off | on / off | While idle, the viewport keeps adding passes until it shows what a render gives. Needs Passes > 1 |
| **Viewport pass limit** | 64 | 1–4096 | Most passes the progressive viewport adds |
| **Accumulation seed** | 0 | 0 and up | Re-rolls the grain. Keyable |

The panel also shows whether accumulation uses RGBA32F or RGBA16F on this graphics card.

#### Viewport and output

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Draw fewer dots** | While interacting | Never / While moving the view or objects / While interacting / Always (draft) | When the viewport draws only a fraction of the dots to stay fast. While interacting = moving the view or objects, drawing, playing, scrubbing and dragging sliders. The full count comes back about 0.2 s after you stop. **View > Draft viewport (fewer dots)** (`Alt+Q`) switches between Always (draft) and While interacting. File renders are never affected |
| **Target frame rate** | 24 fps | 0–120 | While drawing fewer dots, the dot count drops only as far as needed to hold this rate (down to about 2 %), so a light scene keeps every dot. 0 = always drop to **Interactive detail** |
| **Interactive detail** | 0.3 | 0.02–1 | Fraction of dots drawn in Always (draft) mode, and while interacting when **Target frame rate** is 0 (viewport only) |
| **Final quality** | 1 | 0.1–8 | Dot density multiplier for file renders (more, fainter dots, same ink) |
| **Final renders use bakes** | off | on / off | Use baked images in file renders. Off: every stroke is drawn at full quality |
| **Auto bake after** | 2 s | 0.2–60 s | Idle time before stale bakes (and layer auto bakes) render again |
| **Auto bake over** | 2,000,000 dots | 1000 and up | Layer auto bake starts above this many dots |

#### Active layer

| Setting | Default | What it does |
|---|---|---|
| **Accumulate** | on | Off: this layer is drawn once, not per pass |
| **Auto bake** | off | Fold the layer's drawing into an automatic bake. Ignored in the viewport now: the automatic image cache does this job |

#### Bake to image

**Quality > Scope** (default **Drawing (current frame)**), **Quality > Kind** (default **View (through the camera)**), **Quality > Resolution (x project)** (default 1, 0.25–4; for Surface: **Quality > Texels per unit**, 0.05–16), **Quality > Frame range (in/out or whole project)** (default off). Buttons: **Quality > Bake**, **Quality > Unbake all**, **Quality > Re-render all**, and per bake **Quality > More**, **Quality > Re-render**, **Quality > Unbake**.

### Look settings that affect renders

On each Look (in the **Look** panel):

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Accumulate** | on | on / off | Off: this Look is drawn once, not per pass |
| **Accumulation seed** | 0 | 0 and up | Re-rolls this Look's grain |
| **Density** | 0.6 | 0 and up | Dots per unit² (particle Looks) |
| **Min size on screen** | 0.75 px | 0 and up | Dots smaller than this on screen are drawn at this size and fade to keep the ink. Depends on output size, so a small viewport and a large render can differ slightly |
| **Max dots per stroke** | 400,000 | 1 and up | Cap on dots per stroke |

### Project settings

In the **Inspector** when nothing is selected.

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Width** | 1920 px | 16–16384 | Project (render camera) width |
| **Height** | 1080 px | 16–16384 | Project height |
| **Frame rate** | 24 | 1–240 | Frames per second, used for video and sound |
| **Frames** | 240 | 1 and up | Project length |
| **Background** | white | colour | Background colour (rendered when **Render > Background** is on). Keyable |
| **Project seed** | 1 | 0 and up | Seed for all randomness. Keyable |

### Camera settings

In the **Cameras** panel and the **Inspector**.

| Setting | Default | Range | What it does |
|---|---|---|---|
| **Projection** | **Perspective** | Perspective, Orthographic | Camera type |
| **Focal length** | 35 mm | 1 and up | Lens. Keyable |
| **Focus distance** | 2000 | 0 and up | Distance in focus (depth of field). Keyable |
| **Aperture** | 0 | 0 and up | Depth of field strength. Keyable |
| **Near clip** | 1 | 0.001 and up | Nearest distance drawn; also the near end of the depth pass |
| **Far clip** | 100000 | 1 and up | Farthest distance drawn |

**View > Layout: render camera only** (`Alt+1`) shows the render camera's view. Zooming, panning, rotating or flipping the view (**View > Reset view**, `Ctrl+0`) never changes the render.

### Export panel

In **Render**.

| Group | Buttons |
|---|---|
| Project | **Export > Save**, **Export > Save as…**, **Export > New version**, **Export > Save to folder…** (Chrome, Edge) |
| Vector | SVG of the current frame, **Export > SVG, no background**, **Export > Import SVG paths…**, **Export > USD (.usda)** |
| Baked polylines | **Export > JSON (frame)**, **Export > JSON (all frames)**, **Export > CSV (frame)**, **Export > CSV (all frames)** |
| Presets | **Export > Export Look**, **Export > Export brush**, **Export > Export fields**, **Export > Export rig (selected)**, **Export > Import preset…** |

glTF export is not implemented. File contents: [File formats](#page-reference-file-formats).

<a id="page-reference-file-formats"></a>

## File formats

*Source: docs/help/reference/file-formats.md*

Every kind of file Particle Drawing reads or writes, what is inside, and where the app keeps things in the browser.

### Project files

A project can be stored three ways. All three hold the same drawing.

| Form | Saved with | Opened with | Holds fluid sims |
|---|---|---|---|
| `.pdraw` package | **File > Save As…** (pick .pdraw), **File > Save** | **File > Open…** | Yes |
| `.pdraw.json` single file | **File > Save As…** (pick .pdraw.json) | **File > Open…** | No |
| Project folder | **File > Save to project folder…** | **File > Open project folder…** | Written, but not read back (see below) |

#### .pdraw package

A ZIP file, stored without compression. You can rename it to `.zip` and look inside.

```
myshot.pdraw
├─ project.json        everything except large number arrays (readable JSON, with a format version)
├─ buffers/*.bin       number arrays: stroke points, raw pen samples, normals, vector fields
├─ assets/             the original files you brought in: images, sprites, sounds, 3D models (.glb, .gltf, .obj)
├─ sims/<id>.bin       fluid simulation results (one file per simulation, half-precision, compressed)
└─ thumbs/preview.png  a small preview picture of the current frame (up to 384 px)
```

Saving renders the preview first, then writes the file.

#### .pdraw.json single file

The same project as one text file. Images, sounds and models are stored inside it as text (data URLs), so it can get large. Fluid simulation results are **not** kept: run the simulation again after opening. Good for small projects and for comparing versions.

#### Project folder

The package's files written into a folder you choose (the same layout as above). Needs Chrome or Edge.

Known problem (from the code, not verified in the app): **File > Open project folder…** reads `project.json`, `buffers`, `assets` and `thumbs`, but not `sims`. Fluid simulations saved into a folder are not loaded back. Use a `.pdraw` file when the project has fluid.

#### Versions

**File > Save As New Version** adds or raises a `_vNNN` ending: `shot.pdraw` becomes `shot_v002.pdraw`, then `shot_v003.pdraw`. For a project folder it asks where to put the new `shot_v002` folder.

### Brushes and Looks

| File | Made by | Read by | Contents |
|---|---|---|---|
| `.pdbrush` | **Brush Library** (save, export), **Stroke > Save current brush to library…** | **Brush Library** import or drag-and-drop | One brush with its Look, curves and images inside |
| Library `.zip` | **Brush Library > Export all** | **Brush Library** import | Many `.pdbrush` files |
| `.pdpreset.json` | **Render > Export Look preset**, **Render > Export brush preset**, or **Export > Export Look**, **Export > Export brush**, **Export > Export fields**, **Export > Export rig (selected)** | **Render > Import preset…**, **Export > Import preset…**; brush and Look presets also in **Brush Library** | One Look, brush, set of vector fields, or camera rig |

**.pdbrush** is a JSON text file (format "particle-drawing-preset", version 2.0, kind "brush"). It holds the brush settings, the pen settings (stabiliser, string length, pressure smoothing), the wet settings, the full Look it draws with, the curves and images that Look uses (images embedded), and library fields: name, tags, folder, favourite, created / modified dates and a thumbnail. Colour, symmetry and brush-bound forces are included only when you ticked them when saving.

**.pdpreset.json** is the older, smaller format (version 1.0). **Render > Export Look preset** writes the active Look. **Render > Export brush preset** writes the current brush settings only, without the Look itself. Importing a preset gives everything new ids, so you can import the same file many times.

### Exports

| Export | Command | File | Notes |
|---|---|---|---|
| SVG | **Render > Export SVG of this frame**, **Export** SVG buttons | `.svg` | The current frame through the render camera. Each stroke is a filled outline of its width, with its colour and opacity. Particles are not drawn as dots. |
| SVG (frame 0) | **File > Export SVG** | `<project>.svg` | Same, always frame 0 |
| Baked polylines JSON | **Render > Export baked polylines**, **File > Export Baked polylines JSON**, **Export > JSON (frame)**, **Export > JSON (all frames)** | `<project>.polylines.json` | Every visible stroke, sampled along its length |
| Baked polylines CSV | **File > Export Baked polylines CSV**, **Export > CSV (frame)**, **Export > CSV (all frames)** | `<project>.polylines.csv` | Same data, one row per sample |
| USD | **Render > Export USD (.usda)**, **File > Export USD BasisCurves**, **Export > USD (.usda)** | `<project>.usda` | Text USD |
| glTF | — | — | Not implemented (**Export** says so) |

**Polylines.** The JSON file starts with `"format": "particle-drawing-polylines"`, the frame rate, project width and height, the column names and the layers, then one entry per frame with its strokes. Each sample row has these columns:

`u, s, x, y, z, wx, wy, wz, width, opacity, r, g, b, a, tx, ty, tz, sx, sy, sz, nx, ny, nz, scatter, profileMix, dotSize, density, jitter`

`u` runs 0 to 1 along the stroke, `s` is the distance along it, `x y z` is the position on its surface, `wx wy wz` the position in the world, then width, opacity, colour, and the direction, side and normal vectors. The CSV has the same columns after `frame, stroke, layer, index`.

**Blender.** `tools/blender/import_pdraw.py` reads the polylines JSON and makes Grease Pencil strokes (Blender 2.8 to 4.2, and 4.3+). Open it in Blender's Scripting tab and run it, or run `blender --python import_pdraw.py -- shot.polylines.json 0.01`. Particle Drawing is Y-up with 1 unit = 1 project pixel; the script turns it Z-up and scales by 0.01 by default (1 px = 1 cm).

**USD.** Strokes as cubic Bezier BasisCurves with width and colour per point, the group / surface hierarchy as Xforms, cameras, and animation as time samples (transforms, camera focal length, stroke visibility per drawing). 1 unit = 1 project pixel, Y up.

**SVG import.** **Render > Import SVG paths onto the surface…** turns `path`, `line`, `polyline` and `polygon` shapes into Bezier strokes on the active surface (1 SVG pixel = 1 unit, centred on the surface).

**3D models.** **File > Import model** reads glTF, GLB and OBJ as a drawing surface. FBX is refused with a note to convert it to glTF. The original file is kept in the project's `assets/`.

### Rendered images and video

Made by the **Render** panel; see [Render a sequence and video](#page-tutorials-render-sequence-and-video).

- **File names** follow **Render > Template**, default `{project}_{camera}_{pass}.{frame:05}.{ext}` (for example `shot_Camera_beauty.00007.png`). `{frame:05}` means the frame number padded to 5 digits. A `/` in the template makes sub-folders.
- **Where:** `<helper root>/renders/<name>/` with the helper, `<picked folder>/<name>/` in folder mode, or `<name>.zip` (containing a `<name>/` folder) in ZIP mode.
- **Images:** PNG 8-bit or 16-bit RGBA, JPG, or WebP.
- **Video:** `.mp4` from the browser (H.264, or VP9 / AV1; sound AAC or Opus). With the helper and ffmpeg: `.mp4` (H.264, H.265 10-bit) or `.mov` (ProRes 422 HQ, ProRes 4444 with alpha). For ffmpeg the sound is first written as `audio.wav` in the render folder.
- **Playblast:** `<project>_playblast.mp4`, downloaded.
- **Sound mix:** **Render > Mix audio to WAV** downloads `mix.wav` (16-bit).

#### Depth pass format

The **Depth** pass is an 8-bit RGBA PNG holding a 16-bit depth:

- depth value `v = 1 - (z - near) / (far - near)`, clamped to 0..1, so white = near and black = far; `z` is the distance along the camera's view direction, in units;
- `q = round(v × 65535)`; red = `q / 256` (the coarse value, usable on its own as an 8-bit depth), green = `q mod 256` (the fine value);
- blue = 255 where there is a stroke, 0 where there is none; alpha = 255.

To decode: `q = R × 256 + G`, `z = far - q / 65535 × (far - near)`. The near and far values used are shown in the render job's notes ("Depth pass: linear depth … units").

The **Stroke id** pass is an 8-bit RGBA PNG: red, green and blue hold a 24-bit code made from the stroke's id, alpha = 255 where there is a stroke. Empty pixels are all zero. Two strokes can, rarely, share a code.

**Render > Save depth image (PNG)** is different: a simple grey picture of the current viewport frame (white = near), named `depth_0000.png` with the frame number. It uses the **Depth** panel's near and far distances when they are set, else the nearest and farthest stroke.

### What the browser keeps

These are stored per browser and per address (`localhost:5179` and `127.0.0.1:5179` are different). Clearing the site's data in the browser deletes them.

| What | Where in the browser |
|---|---|
| Autosave of the current drawing | A file `autosave.pdraw.json` in the browser's private file storage (OPFS); if that is not available, local storage |
| Fluid simulation results of the autosave | The same private file storage, folder `sims/` |
| Brush library | IndexedDB database `particle-drawing-library` (plus your linked folder, if any) |
| Render panel settings | Local storage (not in the project) |
| Panel layout, keymap, current brush, pen pressure calibration and other preferences | Local storage |

The autosave is the same as a `.pdraw.json` file. Baked images are never stored; they are rendered again when needed. See [Getting started](#page-getting-started) for the autosave's limits.

### Related

- [Getting started](#page-getting-started)
- [Render a sequence and video](#page-tutorials-render-sequence-and-video)
- [Brush library](#page-tutorials-brush-library)
- [Looks](#page-tutorials-looks)

<a id="page-reference-glossary"></a>

## Glossary

*Source: docs/help/reference/glossary.md*

The words the app uses, and what they mean in it. The help uses them the same way.

**Accumulation** — Rendering a frame several times with different random dot positions (passes) and moments in time (sub-frames), then averaging. Makes grainy particle lines smooth and gives motion blur. See [Accumulation rendering](#page-tutorials-accumulation-rendering).

**Active surface** — The surface new strokes are drawn onto. Set in the **Space** panel or with **Scene > Make selected surface active**.

**Animate On** — **Animate > Animate On…**: writes keys that make selected strokes draw themselves on (their reveal).

**Bake** — Turning live work into something fixed. *Bake to image*: draw strokes once into an image that the viewport reuses (**Render > Bake drawing to image**). *Bake to keys*: replace a rig or driver with ordinary keys. *Bake to strokes*: turn echo copies or symmetry copies into real strokes.

**Brush** — How a line is captured: width, dynamics, stabiliser, ink colour. Set in the **Brush** panel; saved in the **Brush Library** together with its Look.

**Cache (automatic image cache)** — The viewport draws strokes that are not changing from cached images. The **Cache** readout in the status strip shows cached / total strokes. File renders never use it.

**Cell** — One frame of one layer in the **Frames** tab of the Timeline.

**Channel** — A value that varies along a stroke from start to end: width, opacity, scatter, hue and others. Filled by the brush's dynamics, edited in the **Line Curves** panel.

**Clip** — One placement of a comp inside another comp, on a comp layer. It has its own start, length, speed, time remap, transform and opacity. See [Comps and clips](#page-tutorials-comps).

**Comp** — One timeline of the project, with its own layers, strokes, cameras, length and size, like a precomp in After Effects. Listed in the **Comps** panel. Looks and the frame rate are shared by all comps.

**Comp layer** — A Timeline row (marked ▣) that holds clips instead of drawings. Clips on one comp layer never overlap.

**Cut (camera cut)** — The frame where the shot switches to another render camera. Made with **Cameras > Cut here**.

**Draw-on / reveal** — How much of a stroke is shown, from its start to its "head". Keyed by Animate On.

**Drawing** — A set of strokes on a layer that is shown from a start frame for a number of frames (its exposure).

**Driver** — Something that sets a value instead of (or on top of) keys: an expression, noise, a wave, a random step, a link to another value, an index, or an audio signal. Managed in the **Drivers** panel. See [Expressions](#page-reference-expressions).

**Dynamics** — The grid in the **Brush** panel that maps pen inputs (pressure, speed, tilt…) to stroke channels (width, opacity…).

**Echo** — Copies of a stroke drawn at earlier moments, with an offset per copy. **Forces > Add echo to selected strokes**.

**Effect** — Anything that changes strokes after they are drawn: forces, fluid, echo, smear, symmetry, feedback trail. Each has a reach (where it applies) and an active range.

**Exposure / hold** — How many frames a drawing stays on screen. A new drawing has an exposure of one frame. **Animate > Hold longer** lengthens it.

**Force** — An effect that moves strokes or their dots: noise, swirl, wave, wind, gravity and more. **Forces** panel.

**Home Plane** — The flat surface every new project starts with, facing the render camera.

**Keys** — Values set at frames, with curves in between. Shown in the **Dope sheet** and **Curves** tabs of the **Timeline**.

**Layer** — A row in the Timeline holding drawings. A *persistent* (keyed) layer has one drawing covering the whole project.

**Look** — How a stroke is drawn: a stack of styles (particles, ribbon, line). Shared by strokes; edited in the **Look** panel.

**Main comp** — The comp (★) that the Render panel's "Main comp" choice and the Forge link use. Set it in the **Comps** panel.

**Onion skin** — Faint copies of the drawings before and after the current frame. **Animate > Toggle onion skin** (`O`).

**Page** — A drawing surface that follows the view (Follow View mode in the **Space** panel), like a sheet of paper in front of you.

**Pass** — One accumulation render of a frame. *Passes* also means extra output images (depth, stroke id) written with a render.

**Persistent layer** — See Layer.

**Precompose** — **Comp > Precompose selected layers…**: move layers into a new comp and put one clip of it in their place.

**Reach** — Where an effect applies: global (the whole scene), a layer, a surface, a group or one stroke.

**Render camera** — The camera that makes the final picture. Distinct from the work camera.

**Ribbon** — A Look style that draws a stroke as a continuous strip, optionally textured.

**Stroke** — One drawn line: an editable curve plus its channels, colour, Look and surface.

**Surface** — What you draw onto: a plane, sphere, cylinder or an imported model. See Active surface.

**Units** — Scene distances. One unit is one pixel of the project frame on the Home Plane. Focus distance and surface depth are in units.

**Work camera** — The camera you look around with while working. Moving it never changes the render.

**Workspace** — **Draw**, **Edit**, **Animate** or **Render**: a set of panels and a keymap.

