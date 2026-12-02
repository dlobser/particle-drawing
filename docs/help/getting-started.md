# Getting started

This page gets a Wacom pen working in the browser, starts the app, and walks you through a first stroke, saving and the autosave. It is written for Windows.

## 1. Pen tablet setup (Windows Ink)

The browser only gets pressure and tilt when the tablet reports itself as a **pen**. A Wacom tablet without Windows Ink reports itself as a **mouse**: you can still draw, but every stroke has the same width.

1. Open **Wacom Tablet Properties** (Windows Start menu).
2. Choose your pen, then the **Mapping** tab.
3. Turn on **Use Windows Ink**.
4. Quit the browser completely and open it again.

Check it in the app. The status strip at the bottom shows the input type of the last pointer: [[ui:Input type of the last pointer (pen = tablet with pressure and tilt)]] is its tooltip. It reads "Input pen" for the tablet and "Input mouse" for a mouse. Next to it, [[ui:Pressure]] shows the last pen pressure (0.00 to 1.00).

If you draw with the [[tool:Brush]] and the browser sees a mouse, the status strip shows a warning: [[ui:tablet not detected as a pen — enable Windows Ink in Wacom settings]]. The ✕ hides it for this browser session.

### Pressure calibration

[[menu:Edit > Preferences: pen and tablet]] opens the [[panel:Pen prefs]] panel (in [[ws:Draw]] and [[ws:Edit]] only). It applies to all brushes.

- The curve under [[panel:Pen prefs > Pressure calibration (all brushes)]] maps pen pressure to brush pressure. [[panel:Pen prefs > Reset to linear]] puts it back to a straight line.
- For a guided setup press [[panel:Pen prefs > Start test]]. Draw a few light strokes in the dashed pad, press [[panel:Pen prefs > Next]], draw a few hard strokes, then press [[panel:Pen prefs > Finish]]. Light presses then give light marks and your hard press reaches full pressure. The pad only reacts to a pen.
- [[panel:Pen prefs > Palm rejection]]: ignore touch while the pen is in range and for a moment after.
- [[panel:Pen prefs > Two-finger navigation]]: two fingers pan, pinch to zoom, twist to rotate the view.

Not verified: the app has never been tested with a real tablet. Pressure, tilt, latency and palm rejection were tested with simulated pen input only. Please report anything that feels wrong.

## 2. Use the fast graphics card

Particle Drawing draws with WebGPU. On a laptop with two graphics chips, Chrome and Edge on Windows often use the slow built-in (Intel) chip. They ignore the app's request for the fast one.

To force the fast card:

1. Open Windows **Settings > System > Display > Graphics**.
2. Find your browser in the list, or use **Browse** to add `chrome.exe` or `msedge.exe`.
3. Choose **Options > High performance**, then **Save**.
4. Quit the browser completely and open it again.

Check which chip is in use:

- The status strip shows `GPU` followed by the adapter name. Hover it for the full name.
- [[menu:Help > About Particle Drawing]] shows the graphics adapter and repeats these steps.

On the Intel chip a scene with millions of dots can take 50–100 ms per frame while everything is changing; on a discrete NVIDIA card the same scene takes under 10 ms (measured numbers are in `docs/STATUS.md`).

## 3. Start the app

You need Node.js. In a terminal, in the project folder:

1. `npm install` (once).
2. `npm run dev`. The terminal prints the address to open, such as `http://localhost:5173/`. The project's own notes run it on port 5179: `npm run dev -- --port 5179 --strictPort`.
3. Open that address in Chrome or Edge.

**Use the same address every time.** The browser keeps the autosave and the brush library per address. `localhost:5179`, `127.0.0.1:5179` and `localhost:5173` are three different places, each with its own autosave and library. If your work seems to have vanished, you are probably on a different address or port.

### The helper (optional)

`npm run helper` starts a small local program on `http://127.0.0.1:7878`. The app finds it by itself. It is used for:

- writing rendered frames straight into `<folder>/renders/<name>/`, without asking for a folder each time;
- making H.264, H.265 and ProRes video with **ffmpeg** (ffmpeg must be installed and on the PATH, or start the helper with `--ffmpeg <path to ffmpeg.exe>`);
- a brush library folder at `<folder>/brushes`, with no permission prompts.

`<folder>` is the folder you start the helper in. To use another one: `npm run helper -- --root "D:\Shots\myshot"`. The helper needs Node 22.6 or newer. It only accepts connections from this computer.

Details: [Render a sequence and video](tutorials/render-sequence-and-video.md).

## 4. The four workspaces

The buttons at the right of the menu bar switch workspace. Each has its own panel layout.

| Workspace | For | Keys |
|---|---|---|
| [[ws:Draw]] | Drawing: big canvas, [[panel:Brush]] panel, a thin [[panel:Timeline]] strip | Painter keymap (TVPaint-like) |
| [[ws:Edit]] | Selecting and changing strokes: [[panel:Outliner]], manipulators | Maya keymap |
| [[ws:Animate]] | Timing: a tall [[panel:Timeline]] with the dope sheet, [[panel:Inspector]] | Maya keymap |
| [[ws:Render]] | Output: [[panel:Cameras]], [[panel:Render]], [[panel:Export]]; no timeline | Maya keymap |

Some keys differ between the keymaps. For example [[key:R@painter]] rotates the view in [[ws:Draw]], while [[key:R@maya]] picks the [[tool:Scale]] tool in the other workspaces. [[menu:Edit > Preferences: Keymap…]] shows and changes them. [[key:Tab]] hides or shows the panels.

## 5. Your first stroke

1. Click [[ws:Draw]].
2. Press [[key:B]] for the [[tool:Brush]].
3. Draw on the canvas with the pen.
   *You should see:* a stroke made of particles. With Windows Ink on, pen pressure changes the stroke when the brush uses pressure (see [Pressure and width](tutorials/pressure-and-width.md)).
4. Undo with [[key:Ctrl+Z]], redo with [[key:Ctrl+Shift+Z]].
5. To look at a ready-made example instead, use [[menu:Help > Add demo strokes]].

[[menu:Help > Navigation help]] lists the ways to pan, zoom and rotate the view.

## 6. Save and open

| Command | Key | What it does |
|---|---|---|
| [[menu:File > Save]] | [[key:Ctrl+S]] | Writes back to the file or folder you opened or saved last. The first time, it asks for a name. |
| [[menu:File > Save As…]] | [[key:Ctrl+Shift+S]] | Asks for a name. Pick `.pdraw` (one package file) or `.pdraw.json` (one text file). |
| [[menu:File > Save As New Version]] | [[key:Ctrl+Alt+S]] | Saves a copy with the next version number: `shot` becomes `shot_v002`, `shot_v002` becomes `shot_v003`. |
| [[menu:File > Save to project folder…]] | | Writes the project as a folder of files instead of one package. |
| [[menu:File > Open…]] | [[key:Ctrl+O]] | Opens a `.pdraw` or `.pdraw.json` file. |
| [[menu:File > Open project folder…]] | | Opens a project saved as a folder. |
| [[menu:File > New]] | [[key:Ctrl+Alt+N]] | Starts an empty drawing. It replaces the autosave. |

Chrome and Edge save straight to disk. In other browsers, Save downloads the file instead, and the two folder commands are greyed out.

Use `.pdraw` for real work. It holds everything, including fluid simulations. A `.pdraw.json` file does not keep fluid simulations (run them again after opening). See [File formats](reference/file-formats.md).

The [[panel:Export]] panel in [[ws:Render]] shows where the project is saved, with the same save buttons.

## 7. Autosave and its limits

The app saves a copy of your drawing in the browser a few seconds after each change, and at least every 30 seconds while you keep working. When you open the app again, it loads that copy and the status strip says [[ui:Restored autosave]].

Know its limits:

- **One copy per browser address.** See the warning in "Start the app". Another port or another browser has a different autosave.
- **Only one drawing.** [[menu:File > New]] or opening a file replaces it.
- **It lives in the browser.** Clearing the browser's site data deletes it. It is not a backup. Save to a file.
- **What is kept:** the whole drawing as text, with images and sounds inside it. Fluid simulation results are kept separately in the same browser storage.
- **What is not kept:** baked images. They are rebuilt when needed (see [Baking and the image cache](tutorials/baking-and-cache.md)).
- If the browser storage is full, the status strip says [[ui:Autosave failed (storage full?)]].

## 8. Keep your brushes safe

Saved brushes live in the browser too, per address, until you link a folder. In [[panel:Brush Library]], click [[panel:Brush Library > Link library folder…]] and pick a folder. Each brush is then also a `.pdbrush` file there that you can back up. With the helper running, [[ui:Use local helper folder]] uses `<helper folder>/brushes` instead.

Full walkthrough: [Brush library](tutorials/brush-library.md).

## Next

- [Troubleshooting](troubleshooting.md)
- [Glossary](reference/glossary.md)
- [Render a sequence and video](tutorials/render-sequence-and-video.md)
