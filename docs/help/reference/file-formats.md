# File formats

Every kind of file Particle Drawing reads or writes, what is inside, and where the app keeps things in the browser.

## Project files

A project can be stored three ways. All three hold the same drawing.

| Form | Saved with | Opened with | Holds fluid sims |
|---|---|---|---|
| `.pdraw` package | [[menu:File > Save As…]] (pick .pdraw), [[menu:File > Save]] | [[menu:File > Open…]] | Yes |
| `.pdraw.json` single file | [[menu:File > Save As…]] (pick .pdraw.json) | [[menu:File > Open…]] | No |
| Project folder | [[menu:File > Save to project folder…]] | [[menu:File > Open project folder…]] | Written, but not read back (see below) |

### .pdraw package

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

### .pdraw.json single file

The same project as one text file. Images, sounds and models are stored inside it as text (data URLs), so it can get large. Fluid simulation results are **not** kept: run the simulation again after opening. Good for small projects and for comparing versions.

### Project folder

The package's files written into a folder you choose (the same layout as above). Needs Chrome or Edge.

Known problem (from the code, not verified in the app): [[menu:File > Open project folder…]] reads `project.json`, `buffers`, `assets` and `thumbs`, but not `sims`. Fluid simulations saved into a folder are not loaded back. Use a `.pdraw` file when the project has fluid.

### Versions

[[menu:File > Save As New Version]] adds or raises a `_vNNN` ending: `shot.pdraw` becomes `shot_v002.pdraw`, then `shot_v003.pdraw`. For a project folder it asks where to put the new `shot_v002` folder.

## Brushes and Looks

| File | Made by | Read by | Contents |
|---|---|---|---|
| `.pdbrush` | [[panel:Brush Library]] (save, export), [[menu:Stroke > Save current brush to library…]] | [[panel:Brush Library]] import or drag-and-drop | One brush with its Look, curves and images inside |
| Library `.zip` | [[panel:Brush Library > Export all]] | [[panel:Brush Library]] import | Many `.pdbrush` files |
| `.pdpreset.json` | [[menu:Render > Export Look preset]], [[menu:Render > Export brush preset]], or [[panel:Export > Export Look]], [[panel:Export > Export brush]], [[panel:Export > Export fields]], [[panel:Export > Export rig (selected)]] | [[menu:Render > Import preset…]], [[panel:Export > Import preset…]]; brush and Look presets also in [[panel:Brush Library]] | One Look, brush, set of vector fields, or camera rig |

**.pdbrush** is a JSON text file (format "particle-drawing-preset", version 2.0, kind "brush"). It holds the brush settings, the pen settings (stabiliser, string length, pressure smoothing), the wet settings, the full Look it draws with, the curves and images that Look uses (images embedded), and library fields: name, tags, folder, favourite, created / modified dates and a thumbnail. Colour, symmetry and brush-bound forces are included only when you ticked them when saving.

**.pdpreset.json** is the older, smaller format (version 1.0). [[menu:Render > Export Look preset]] writes the active Look. [[menu:Render > Export brush preset]] writes the current brush settings only, without the Look itself. Importing a preset gives everything new ids, so you can import the same file many times.

## Exports

| Export | Command | File | Notes |
|---|---|---|---|
| SVG | [[menu:Render > Export SVG of this frame]], [[panel:Export]] SVG buttons | `.svg` | The current frame through the render camera. Each stroke is a filled outline of its width, with its colour and opacity. Particles are not drawn as dots. |
| SVG (frame 0) | [[menu:File > Export SVG]] | `<project>.svg` | Same, always frame 0 |
| Baked polylines JSON | [[menu:Render > Export baked polylines]], [[menu:File > Export Baked polylines JSON]], [[panel:Export > JSON (frame)]], [[panel:Export > JSON (all frames)]] | `<project>.polylines.json` | Every visible stroke, sampled along its length |
| Baked polylines CSV | [[menu:File > Export Baked polylines CSV]], [[panel:Export > CSV (frame)]], [[panel:Export > CSV (all frames)]] | `<project>.polylines.csv` | Same data, one row per sample |
| USD | [[menu:Render > Export USD (.usda)]], [[menu:File > Export USD BasisCurves]], [[panel:Export > USD (.usda)]] | `<project>.usda` | Text USD |
| glTF | — | — | Not implemented ([[panel:Export]] says so) |

**Polylines.** The JSON file starts with `"format": "particle-drawing-polylines"`, the frame rate, project width and height, the column names and the layers, then one entry per frame with its strokes. Each sample row has these columns:

`u, s, x, y, z, wx, wy, wz, width, opacity, r, g, b, a, tx, ty, tz, sx, sy, sz, nx, ny, nz, scatter, profileMix, dotSize, density, jitter`

`u` runs 0 to 1 along the stroke, `s` is the distance along it, `x y z` is the position on its surface, `wx wy wz` the position in the world, then width, opacity, colour, and the direction, side and normal vectors. The CSV has the same columns after `frame, stroke, layer, index`.

**Blender.** `tools/blender/import_pdraw.py` reads the polylines JSON and makes Grease Pencil strokes (Blender 2.8 to 4.2, and 4.3+). Open it in Blender's Scripting tab and run it, or run `blender --python import_pdraw.py -- shot.polylines.json 0.01`. Particle Drawing is Y-up with 1 unit = 1 project pixel; the script turns it Z-up and scales by 0.01 by default (1 px = 1 cm).

**USD.** Strokes as cubic Bezier BasisCurves with width and colour per point, the group / surface hierarchy as Xforms, cameras, and animation as time samples (transforms, camera focal length, stroke visibility per drawing). 1 unit = 1 project pixel, Y up.

**SVG import.** [[menu:Render > Import SVG paths onto the surface…]] turns `path`, `line`, `polyline` and `polygon` shapes into Bezier strokes on the active surface (1 SVG pixel = 1 unit, centred on the surface).

**3D models.** [[menu:File > Import model]] reads glTF, GLB and OBJ as a drawing surface. FBX is refused with a note to convert it to glTF. The original file is kept in the project's `assets/`.

## Rendered images and video

Made by the [[panel:Render]] panel; see [Render a sequence and video](../tutorials/render-sequence-and-video.md).

- **File names** follow [[panel:Render > Template]], default `{project}_{camera}_{pass}.{frame:05}.{ext}` (for example `shot_Camera_beauty.00007.png`). `{frame:05}` means the frame number padded to 5 digits. A `/` in the template makes sub-folders.
- **Where:** `<helper root>/renders/<name>/` with the helper, `<picked folder>/<name>/` in folder mode, or `<name>.zip` (containing a `<name>/` folder) in ZIP mode.
- **Images:** PNG 8-bit or 16-bit RGBA, JPG, or WebP.
- **Video:** `.mp4` from the browser (H.264, or VP9 / AV1; sound AAC or Opus). With the helper and ffmpeg: `.mp4` (H.264, H.265 10-bit) or `.mov` (ProRes 422 HQ, ProRes 4444 with alpha). For ffmpeg the sound is first written as `audio.wav` in the render folder.
- **Playblast:** `<project>_playblast.mp4`, downloaded.
- **Sound mix:** [[menu:Render > Mix audio to WAV]] downloads `mix.wav` (16-bit).

### Depth pass format

The [[ui:Depth]] pass is an 8-bit RGBA PNG holding a 16-bit depth:

- depth value `v = 1 - (z - near) / (far - near)`, clamped to 0..1, so white = near and black = far; `z` is the distance along the camera's view direction, in units;
- `q = round(v × 65535)`; red = `q / 256` (the coarse value, usable on its own as an 8-bit depth), green = `q mod 256` (the fine value);
- blue = 255 where there is a stroke, 0 where there is none; alpha = 255.

To decode: `q = R × 256 + G`, `z = far - q / 65535 × (far - near)`. The near and far values used are shown in the render job's notes ("Depth pass: linear depth … units").

The [[ui:Stroke id]] pass is an 8-bit RGBA PNG: red, green and blue hold a 24-bit code made from the stroke's id, alpha = 255 where there is a stroke. Empty pixels are all zero. Two strokes can, rarely, share a code.

[[menu:Render > Save depth image (PNG)]] is different: a simple grey picture of the current viewport frame (white = near), named `depth_0000.png` with the frame number. It uses the [[panel:Depth]] panel's near and far distances when they are set, else the nearest and farthest stroke.

## What the browser keeps

These are stored per browser and per address (`localhost:5179` and `127.0.0.1:5179` are different). Clearing the site's data in the browser deletes them.

| What | Where in the browser |
|---|---|
| Autosave of the current drawing | A file `autosave.pdraw.json` in the browser's private file storage (OPFS); if that is not available, local storage |
| Fluid simulation results of the autosave | The same private file storage, folder `sims/` |
| Brush library | IndexedDB database `particle-drawing-library` (plus your linked folder, if any) |
| Render panel settings | Local storage (not in the project) |
| Panel layout, keymap, current brush, pen pressure calibration and other preferences | Local storage |

The autosave is the same as a `.pdraw.json` file. Baked images are never stored; they are rendered again when needed. See [Getting started](../getting-started.md) for the autosave's limits.

## Related

- [Getting started](../getting-started.md)
- [Render a sequence and video](../tutorials/render-sequence-and-video.md)
- [Brush library](../tutorials/brush-library.md)
- [Looks](../tutorials/looks.md)
