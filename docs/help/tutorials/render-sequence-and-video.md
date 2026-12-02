# Render a sequence and video

You will render a PNG sequence with a transparent background, make an MP4 in the browser, and, with the helper and ffmpeg, make H.264, H.265 or ProRes video. You will also add depth and stroke-id passes and sound.

**Workspace:** [[ws:Render]] · **Time:** ~15 min

## Steps

1. Click [[ws:Render]] (or use [[menu:Render > Render settings…]]). Open the [[panel:Render]] panel.
2. Check where files will go, under [[panel:Render > Files go to]]:
   - **local helper** (green): the helper is running; frames go to `<helper folder>/renders/<name>/`.
   - **folder** (blue): Chrome or Edge; you pick a folder once per session.
   - **zip download** (orange): everything downloads as one `.zip` at the end.
   The list next to it lets you force [[ui:Helper]], [[ui:Folder]] or [[ui:Zip]]. [[panel:Render > Refresh]] looks for the helper again.
3. Under Range, set [[panel:Render > Frames]]: [[ui:All]], [[ui:In / out marks]], [[ui:Custom]] or [[ui:Current frame]]. [[panel:Render > Step]] 2 renders every second frame.
   *You should see:* a line such as "240 frame(s): 0–239 at 24 fps".
4. Under Resolution, leave [[panel:Render > Size]] at Project (the project's [[prop:Width]] × [[prop:Height]], 1920×1080 by default), or pick a preset, a percentage or a custom size.
5. Under Format, set [[panel:Render > Image]] to [[ui:PNG 8-bit RGBA]]. Leave [[panel:Render > Alpha]] at [[ui:Straight]] for compositing in most programs. Leave [[panel:Render > Background]] off for a transparent background.
6. Under Passes, keep [[ui:Beauty]] ticked. Tick [[ui:Depth]] and [[ui:Stroke id]] if you need them for compositing.
7. Under Naming, check the example file name under [[panel:Render > Template]]. The default is `{project}_{camera}_{pass}.{frame:05}.{ext}`, for example `shot_Camera_beauty.00007.png`.
8. Click [[panel:Render > Render current frame]] first, as a quick check.
   *You should see:* a job in the queue at the bottom, then one file in the output place.
9. Click [[panel:Render > Render]] (the button shows the frame count, such as "Render (240)"). In folder mode, pick a folder when asked.
   *You should see:* the job's progress bar, the current frame, time per frame and time left, with [[ui:Pause]] and [[ui:Cancel]] buttons.
10. For an MP4 in the browser: set [[panel:Render > Output]] to [[ui:Video only]] or [[ui:Frames + video]], [[panel:Render > Encoder]] to [[ui:Browser (WebCodecs MP4)]], and tick [[panel:Render > Audio]] to mix in the audio tracks. Render again.
    *You should see:* an `.mp4` next to the frames (or, for video only with zip output, a direct `.mp4` download).
11. For H.264 / H.265 / ProRes: start the helper (see below), click [[panel:Render > Refresh]], set [[panel:Render > Encoder]] to [[ui:ffmpeg (helper)]], choose a [[panel:Render > Codec]] and a [[panel:Render > Quality]], and render.
    *You should see:* PNG frames, then "ffmpeg…" in the job, then the video in `<helper folder>/renders/<name>/`.

## Why it works / what to know

**Where files go.** The app picks the best place by itself: the helper if it is running, otherwise a folder (Chrome and Edge), otherwise a ZIP. [[menu:Render > Render sequence]] uses the same settings. If you do not pick a folder, or the browser refuses to show the folder dialog, the frames download as a ZIP instead and the job says [[ui:No output folder chosen: the frames download as a ZIP]]. The folder you pick is remembered until you reload the page.

**Commands.**

| Command | What it does |
|---|---|
| [[menu:Render > Render sequence]] | Adds a job with the Render panel settings and switches to [[ws:Render]] |
| [[menu:Render > Render current frame]] / [[panel:Render > Render current frame]] | The current frame only, frames only (no video) |
| [[menu:Render > Playblast]] / [[panel:Render > Playblast]] | A quick MP4, downloaded directly (see below) |
| [[menu:Render > Mix audio to WAV]] | Downloads `mix.wav` of the audio tracks between the in and out marks (or the whole project) |
| [[menu:Render > Save depth image (PNG)]] | Saves a grey depth picture of the current frame from the viewport |

**Playblast.** It renders every frame of the project (not only the in/out range) at 50% size with the background on, and downloads `<project>_playblast.mp4` through the browser encoder. It uses the same render engine as a full render, including the project's accumulation passes, so with many passes it is not much faster than a real render.

**The queue.** Jobs run one after another. A running job can be paused, resumed and cancelled. If frames fail, [[ui:Re-render failed]] renders only those frames. [[ui:Clear finished]] removes finished jobs from the list. [[panel:Render > Defaults]] resets the panel. The Render panel settings are remembered by the browser, not saved in the project.

**Alpha.** PNG and WebP keep transparency when [[panel:Render > Background]] is off. JPG always gets the background colour. [[ui:PNG 16-bit RGBA]] writes 16-bit files, but the engine's precision is 8-bit (plus supersampling). [[ui:Premultiplied]] alpha is for programs that expect it.

**Extra passes.** Each is written as its own image sequence:

- [[ui:Alpha matte]]: the coverage as a grey image.
- [[ui:Per layer]]: one beauty sequence per visible layer, each with no background.
- [[ui:Depth]]: distance from the camera, packed into an 8-bit PNG: red is the coarse value, green the fine value (16 bits together), white is near; blue marks pixels with a stroke. The job lists the near and far distances used. Always PNG.
- [[ui:Stroke id]]: each stroke gets its own colour code; empty pixels are transparent. Always PNG.

Not verified: depth and stroke-id passes, and tiled renders (very large sizes), have not been checked by eye.

**Video in the browser (WebCodecs).** Makes an MP4 with H.264, or VP9 / AV1 if the browser has no H.264 encoder. Sound is AAC (or Opus). The [[panel:Render > Codec]] and [[panel:Render > Quality]] choices do not apply to the browser encoder; they are for ffmpeg only. Odd sizes get one black pixel of padding.

**Video with the helper and ffmpeg.** You need:

1. Node 22.6 or newer, and **ffmpeg** installed and on the PATH (or pass `--ffmpeg C:\path\to\ffmpeg.exe`).
2. In a terminal, in the project folder: `npm run helper`. To write renders somewhere else: `npm run helper -- --root "D:\Shots\myshot"`. The helper listens on `http://127.0.0.1:7878` (change with `--port`).
3. The terminal says whether ffmpeg was found. The Render panel says so too, under [[panel:Render > Files go to]].

The browser sends each finished frame to the helper, which writes it to `<root>/renders/<name>/`. At the end the helper runs ffmpeg on the PNG frames (and on `audio.wav` when sound is on). Codecs:

| [[panel:Render > Codec]] | File | Notes |
|---|---|---|
| "H.264 (libx264)" | .mp4 | Plays everywhere |
| "H.265 10-bit (hvc1)" | .mp4 | Smaller files, 10-bit |
| "ProRes 422 HQ" | .mov | For editing |
| "ProRes 4444 + alpha" | .mov | Keeps transparency: turn [[panel:Render > Background]] off |

[[panel:Render > Quality]] for ffmpeg: [[ui:Draft]], [[ui:Standard]], [[ui:High]] (default) or [[ui:Max]]. Sound in MP4 is AAC 320 kbit/s; in MOV it is uncompressed PCM.

**Sound.** [[panel:Render > Audio]] (default on) mixes the project's audio tracks for the rendered frames into the video. [[menu:Render > Mix audio to WAV]] gives the same mix as a separate file. Not verified: playback of the sound in exported videos has only been checked as data, not by ear.

## If it doesn't work

> - **Frames download as a ZIP instead of going to a folder** — no folder was chosen, or the browser blocked the folder dialog. Choose [[ui:Folder]] in the list, click [[ui:Choose folder…]], then render again.
> - **"ffmpeg needs the local helper (npm run helper)"** — the encoder is set to ffmpeg but the helper is not running. Start it and click [[panel:Render > Refresh]], or choose [[ui:Browser (WebCodecs MP4)]].
> - **"ffmpeg was not found on the helper machine"** — ffmpeg is not on the PATH. Install it, or restart the helper with `--ffmpeg <path>`.
> - **Warning "ffmpeg video is made from PNG frames"** — the image format is JPG or WebP. Set [[panel:Render > Image]] to PNG.
> - **ffmpeg video is short or wrong with Step above 1** — ffmpeg reads consecutive frame numbers only. Use Step 1 for video.
> - **The PNGs have no background** — [[panel:Render > Background]] is off (the default). Turn it on.
> - **"No WebGPU engine"** — the viewport could not start WebGPU. Use a current Chrome or Edge and check [[menu:Help > About Particle Drawing]].
> - **The render looks different from the viewport** — see [Accumulation passes and matching the viewport](accumulation-rendering.md).

## Related

- [Accumulation passes and matching the viewport](accumulation-rendering.md)
- [Baking and the image cache](baking-and-cache.md)
- [Audio-driven animation](audio-driven.md)
- [Render settings reference](../reference/render-settings.md)
- [File formats](../reference/file-formats.md)
