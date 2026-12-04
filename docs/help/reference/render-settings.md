# Render settings

Every setting that changes a render or an export: where it is, what it does, its default and its range. Values come from the app's code.

Two kinds of settings are involved:

- **Project settings** are saved in the project: the [[panel:Quality]] panel, the project settings in the [[panel:Inspector]], cameras, Looks and layers.
- **Render panel settings** are remembered by the browser, not saved in the project. [[panel:Render > Defaults]] resets them.

How to use them: [Render a sequence and video](../tutorials/render-sequence-and-video.md), [Accumulation passes](../tutorials/accumulation-rendering.md), [Baking and the image cache](../tutorials/baking-and-cache.md).

## Render panel

In [[ws:Render]]. The box [[panel:Render > This render uses]] at the top sums up what the next render will use: passes (from the Quality panel), depth of field (from the [[panel:Depth]] panel), [[prop:Final quality]], camera, size and an estimated time per frame.

### Output

| Setting | Default | What it does |
|---|---|---|
| [[panel:Render > Files go to]] | [[ui:Automatic]] | Where files are written. Automatic: the helper if it is running, else a folder you pick (Chrome, Edge), else a ZIP download. You can force [[ui:Helper]], [[ui:Folder]] or [[ui:Zip]]. [[panel:Render > Refresh]] looks for the helper again; [[panel:Render > Choose folder…]] picks the folder. |

### Range

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[panel:Render > Frames]] | [[ui:All]] | All, In / out marks, Custom, Current frame | Which frames to render |
| [[panel:Render > From / to]] | 0 to last frame | frame numbers | Only for Custom |
| [[panel:Render > Step]] | 1 | 1–100 | Render every Nth frame |

### Resolution

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[panel:Render > Size]] | Project | Project, Preset, Percentage, Custom | Output size. Project = [[prop:Width]] × [[prop:Height]] |
| [[panel:Render > Preset]] | HD 1920×1080 | HD 1280×720, HD 1920×1080, UHD 3840×2160, Square 1080×1080, Vertical 1080×1920, DCI 4K 4096×2160 | For Preset |
| [[panel:Render > Percent]] | 100 % | 1–800 % | Percentage of the project size |
| [[panel:Render > Width / height]] | project size | 1–65536 px | For Custom |

Sizes larger than the graphics card's limit are rendered in tiles; the panel then says "tiled (GPU limit … px)". Not verified by eye.

### Format

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[panel:Render > Image]] | [[ui:PNG 8-bit RGBA]] | PNG 8-bit RGBA, PNG 16-bit RGBA, JPG, WebP | Image file type. 16-bit PNG carries 8-bit engine precision (plus supersampling) |
| [[panel:Render > Quality]] (JPG, WebP) | 0.92 | 0.05–1 | Compression quality |
| [[panel:Render > Alpha]] | [[ui:Straight]] | Straight, Premultiplied | How transparency is stored |
| [[panel:Render > Background]] | off | on / off | On: fill with the project [[prop:Background]] colour. Off: transparent. JPG always has the background |

### Quality

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[panel:Render > Supersampling]] | 1× | 1×–4× | Renders N times larger per side and averages down (smoother edges). Costs N² |
| [[panel:Render > Dot density ×]] | 1 | 0.1–16 | Multiplies every particle Look's dot count, at the same ink: finer grain, same tone |
| [[panel:Render > Ribbon tess. ×]] | 1 | 0.25–8 | Multiplies ribbon tessellation: smoother curves on large renders |
| [[panel:Render > Motion blur]] | off | on / off | Spreads sub-frames across the shutter |
| [[panel:Render > Shutter]] | 180° | 0–360° | Shutter angle (with motion blur) |
| [[panel:Render > Sub-frames]] | 4 | 1–64 | Times sampled within the shutter. The accumulation passes are multiplied by this |

Below these the panel shows "N pass-render(s) per frame" = passes × sub-frames × supersampling².

### Passes

Tick any number. Each becomes its own image sequence.

| Pass | Default | Output |
|---|---|---|
| [[ui:Beauty]] | on | The picture |
| [[ui:Alpha matte]] | off | Coverage as a grey image |
| [[ui:Per layer]] | off | One beauty sequence per visible layer, no background |
| [[ui:Depth]] | off | Packed 16-bit depth in an 8-bit PNG (format in [File formats](file-formats.md)) |
| [[ui:Stroke id]] | off | A colour code per stroke, PNG |

### Naming

| Setting | Default | What it does |
|---|---|---|
| [[panel:Render > Name]] | empty = project name | Job and output folder name |
| [[panel:Render > Template]] | `{project}_{camera}_{pass}.{frame:05}.{ext}` | File name pattern. `{frame:05}` = frame number padded to 5 digits. The panel shows an example |
| [[panel:Render > Camera]] | [[ui:Shot (follows cuts)]] | Render through the shot's cameras, following camera cuts, or through one chosen camera for the whole render (ignores cuts) |

### Video

Shown when Output is not Frames only.

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[panel:Render > Output]] | [[ui:Frames only]] | Frames only, Video only, Frames + video | What to make |
| [[panel:Render > Encoder]] | [[ui:Automatic]] | Automatic, Browser (WebCodecs MP4), ffmpeg (helper) | Automatic uses ffmpeg when files go to the helper and it found ffmpeg, else the browser |
| [[panel:Render > Codec]] | H.264 (libx264) | H.264 (libx264), H.265 10-bit (hvc1), ProRes 422 HQ, ProRes 4444 + alpha | ffmpeg only. The browser always makes H.264 (or VP9 / AV1) MP4 |
| [[panel:Render > Quality]] (video) | [[ui:High]] | Draft, Standard, High, Max | ffmpeg only: encoder effort and quality (H.264 CRF 23 / 18 / 14 / 9) |
| [[panel:Render > Audio]] | on | on / off | Mix the audio tracks into the video |

### Buttons

[[panel:Render > Render]] (shows the frame count), [[panel:Render > Current frame]], [[panel:Render > Playblast]], [[panel:Render > Defaults]]. In the queue: [[ui:Pause]] / Resume, [[ui:Cancel]], [[ui:Re-render failed]], [[ui:Clear finished]].

[[panel:Render > Playblast]] uses fixed settings, not the panel's: all project frames, 50% size, background on, browser MP4, downloaded as `<project>_playblast.mp4`.

## Quality panel (project)

In every workspace. Saved in the project.

### Accumulation passes

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[prop:Passes]] | 1 | 1–4096 | Draw every frame N times with a different seed and combine. 1 = off. File renders always use this |
| [[prop:Combine]] | [[ui:Density (sum at 1/N)]] | Density (sum at 1/N), Average | How passes are combined |
| [[prop:Opacity compensation]] | on | on / off | Keep the total ink constant as the pass count changes |
| [[prop:Dot size scale]] | 1 | 0.05–4 | Dot size while accumulating. Keyable |
| [[prop:Sub-pixel jitter]] | on | on / off | Shift each pass by less than a pixel (smoother edges) |
| [[prop:Spread across shutter]] | off | on / off | Each pass at a different sub-frame time: motion blur |
| [[prop:Shutter]] | 0.5 | 0–1 frames | Shutter length for Spread across shutter. Keyable |
| [[prop:Progressive viewport]] | off | on / off | While idle, the viewport keeps adding passes until it shows what a render gives. Needs Passes > 1 |
| [[prop:Viewport pass limit]] | 64 | 1–4096 | Most passes the progressive viewport adds |
| [[prop:Accumulation seed]] | 0 | 0 and up | Re-rolls the grain. Keyable |

The panel also shows whether accumulation uses RGBA32F or RGBA16F on this graphics card.

### Viewport and output

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[prop:Draw fewer dots]] | While interacting | Never / While moving the view or objects / While interacting / Always (draft) | When the viewport draws only a fraction of the dots to stay fast. While interacting = moving the view or objects, drawing, playing, scrubbing and dragging sliders. The full count comes back about 0.2 s after you stop. [[menu:View > Draft viewport (fewer dots)]] ([[key:Alt+Q]]) switches between Always (draft) and While interacting. File renders are never affected |
| [[prop:Target frame rate]] | 24 fps | 0–120 | While drawing fewer dots, the dot count drops only as far as needed to hold this rate (down to about 2 %), so a light scene keeps every dot. 0 = always drop to [[prop:Interactive detail]] |
| [[prop:Interactive detail]] | 0.3 | 0.02–1 | Fraction of dots drawn in Always (draft) mode, and while interacting when [[prop:Target frame rate]] is 0 (viewport only) |
| [[prop:Final quality]] | 1 | 0.1–8 | Dot density multiplier for file renders (more, fainter dots, same ink) |
| [[prop:Final renders use bakes]] | off | on / off | Use baked images in file renders. Off: every stroke is drawn at full quality |
| [[prop:Auto bake after]] | 2 s | 0.2–60 s | Idle time before stale bakes (and layer auto bakes) render again |
| [[prop:Auto bake over]] | 2,000,000 dots | 1000 and up | Layer auto bake starts above this many dots |

### Active layer

| Setting | Default | What it does |
|---|---|---|
| [[prop:Accumulate]] | on | Off: this layer is drawn once, not per pass |
| [[prop:Auto bake]] | off | Fold the layer's drawing into an automatic bake. Ignored in the viewport now: the automatic image cache does this job |

### Bake to image

[[panel:Quality > Scope]] (default [[ui:Drawing (current frame)]]), [[panel:Quality > Kind]] (default [[ui:View (through the camera)]]), [[panel:Quality > Resolution (x project)]] (default 1, 0.25–4; for Surface: [[panel:Quality > Texels per unit]], 0.05–16), [[panel:Quality > Frame range (in/out or whole project)]] (default off). Buttons: [[panel:Quality > Bake]], [[panel:Quality > Unbake all]], [[panel:Quality > Re-render all]], and per bake [[panel:Quality > More]], [[panel:Quality > Re-render]], [[panel:Quality > Unbake]].

## Look settings that affect renders

On each Look (in the [[panel:Look]] panel):

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[prop:Accumulate]] | on | on / off | Off: this Look is drawn once, not per pass |
| [[prop:Accumulation seed]] | 0 | 0 and up | Re-rolls this Look's grain |
| [[prop:Density]] | 0.6 | 0 and up | Dots per unit² (particle Looks) |
| [[prop:Min size on screen]] | 0.75 px | 0 and up | Dots smaller than this on screen are drawn at this size and fade to keep the ink. Depends on output size, so a small viewport and a large render can differ slightly |
| [[prop:Max dots per stroke]] | 400,000 | 1 and up | Cap on dots per stroke |

## Project settings

In the [[panel:Inspector]] when nothing is selected.

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[prop:Width]] | 1920 px | 16–16384 | Project (render camera) width |
| [[prop:Height]] | 1080 px | 16–16384 | Project height |
| [[prop:Frame rate]] | 24 | 1–240 | Frames per second, used for video and sound |
| [[prop:Frames]] | 240 | 1 and up | Project length |
| [[prop:Background]] | white | colour | Background colour (rendered when [[panel:Render > Background]] is on). Keyable |
| [[prop:Project seed]] | 1 | 0 and up | Seed for all randomness. Keyable |

## Camera settings

In the [[panel:Cameras]] panel and the [[panel:Inspector]].

| Setting | Default | Range | What it does |
|---|---|---|---|
| [[prop:Projection]] | [[ui:Perspective]] | Perspective, Orthographic | Camera type |
| [[prop:Focal length]] | 35 mm | 1 and up | Lens. Keyable |
| [[prop:Focus distance]] | 2000 | 0 and up | Distance in focus (depth of field). Keyable |
| [[prop:Aperture]] | 0 | 0 and up | Depth of field strength. Keyable |
| [[prop:Near clip]] | 1 | 0.001 and up | Nearest distance drawn; also the near end of the depth pass |
| [[prop:Far clip]] | 100000 | 1 and up | Farthest distance drawn |

[[menu:View > Layout: render camera only]] ([[key:Alt+1]]) shows the render camera's view. Zooming, panning, rotating or flipping the view ([[menu:View > Reset view]], [[key:Ctrl+0]]) never changes the render.

## Export panel

In [[ws:Render]].

| Group | Buttons |
|---|---|
| Project | [[panel:Export > Save]], [[panel:Export > Save as…]], [[panel:Export > New version]], [[panel:Export > Save to folder…]] (Chrome, Edge) |
| Vector | SVG of the current frame, [[panel:Export > SVG, no background]], [[panel:Export > Import SVG paths…]], [[panel:Export > USD (.usda)]] |
| Baked polylines | [[panel:Export > JSON (frame)]], [[panel:Export > JSON (all frames)]], [[panel:Export > CSV (frame)]], [[panel:Export > CSV (all frames)]] |
| Presets | [[panel:Export > Export Look]], [[panel:Export > Export brush]], [[panel:Export > Export fields]], [[panel:Export > Export rig (selected)]], [[panel:Export > Import preset…]] |

glTF export is not implemented. File contents: [File formats](file-formats.md).
