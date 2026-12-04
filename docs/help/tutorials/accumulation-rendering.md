# Accumulation passes and matching the viewport to the render

You will turn on accumulation passes so grainy particle strokes render as smooth tone, make the viewport show what the render will give, and see what each setting costs.

**Workspace:** [[ws:Render]] · **Time:** ~10 min

## Steps

1. Draw a few particle strokes in [[ws:Draw]], or use [[menu:Help > Add demo strokes]]. Then click [[ws:Render]].
2. Open the [[panel:Quality]] panel. Under [[panel:Quality > Accumulation passes]], set [[prop:Passes]] to 16. The default is 1, which means off.
   *You should see:* nothing changes in the viewport yet. The viewport draws one pass unless you ask for more (next step).
3. Turn on [[prop:Progressive viewport]].
   *You should see:* when you stop moving, the grain smooths out over a moment. The status strip shows the pass count, for example "16 passes".
4. Press [[key:Alt+1]] ([[menu:View > Layout: render camera only]]) so the viewport looks through the render camera.
5. Press [[key:Ctrl+0]] ([[menu:View > Reset view]]) to clear any zoom, pan or rotation of the view.
6. Open the [[panel:Render]] panel and read the box [[panel:Render > This render uses]] at the top.
   *You should see:* "Passes 16 (Quality panel)", whether depth of field is on, the camera, the output size, and a time per frame.
7. Click [[panel:Render > Render current frame]].
   *You should see:* a job in the queue at the bottom of the panel. When it is done, compare the image with the viewport. They should match.
8. To add motion blur, turn on [[panel:Render > Motion blur]]. Set [[panel:Render > Shutter]] (degrees, default 180) and [[panel:Render > Sub-frames]] (default 4).
   *You should see:* the summary line now reads "16 × 4 motion-blur sub-frames = 64", and the time per frame goes up about four times.
9. Read the line under the quality settings: "N pass-render(s) per frame". That number is the cost of one frame.

## Why it works / what to know

**What a pass is.** Each pass draws every particle again with a different random seed. The passes are then combined. With many passes the grain averages into smooth tone. Passes are fixed per frame number, so a frame renders the same every time.

**Where the settings are.** The number of passes is a project setting in the [[panel:Quality]] panel. The [[panel:Render]] panel does not have its own pass count. A file render always uses the project's [[prop:Passes]]. The progressive viewport adds passes up to the same number, but no more than [[prop:Viewport pass limit]] (default 64). So with Passes at 64 or less, the settled viewport is the render.

The other accumulation settings in [[panel:Quality]]:

- [[prop:Combine]]: [[ui:Density (sum at 1/N)]] (default) draws each pass at 1/N strength and adds them up. [[ui:Average]] draws each pass at full strength and averages them.
- [[prop:Opacity compensation]] (default on): keeps the total ink the same when you change the pass count (Density mode).
- [[prop:Dot size scale]] (default 1, 0.05–4): dot size while accumulating. Smaller dots with many passes read as tone.
- [[prop:Sub-pixel jitter]] (default on): moves each pass by less than a pixel. This smooths edges.
- [[prop:Spread across shutter]] (default off) and [[prop:Shutter]] (default 0.5 frames): each pass at a slightly different time, which gives motion blur from the project itself.
- [[prop:Accumulation seed]]: re-rolls the grain.
- A Look or a layer can opt out with its own [[prop:Accumulate]] switch. It is then drawn once.

**Why the viewport can differ from the render.** Check these:

| Difference | Cause | To match |
|---|---|---|
| Render is smoother | [[prop:Progressive viewport]] is off, so the viewport draws one pass | Turn it on, and stop moving for a moment |
| Render framing differs | You are looking through the work camera, or the view is zoomed or rotated | [[key:Alt+1]], then [[key:Ctrl+0]]. View zoom, pan, rotation and flip never move the camera and are not rendered |
| Render has finer grain | [[prop:Final quality]] (Quality panel, default 1) or [[panel:Render > Dot density ×]] (default 1) above 1: more, fainter dots in renders only | Set both to 1 to compare |
| Smoother ribbons in the render | [[panel:Render > Ribbon tess. ×]] above 1 | Set it to 1 |
| Render has motion blur | [[panel:Render > Motion blur]] is render-only | Turn it off to compare |
| Transparent background | [[panel:Render > Background]] is off by default | Turn it on to render the background colour |
| Viewport looks thin while you move, draw, play or scrub | [[prop:Draw fewer dots]] (default While interacting): on a heavy scene only part of the dots draw, to hold the [[prop:Target frame rate]] | Wait a moment; the full count comes back. Set [[prop:Draw fewer dots]] to Never to always see every dot |
| Bakes look different | Renders do not use bakes unless [[prop:Final renders use bakes]] is on (default off) | See [Baking and the image cache](baking-and-cache.md) |
| A different camera | [[panel:Render > Camera]] is set to one camera instead of [[ui:Shot (follows cuts)]] | Pick the camera you are looking through |

**Cost.** A frame costs about passes × motion-blur sub-frames × supersampling² renders. [[panel:Render > Supersampling]] at 2× is four times the work; at 4× it is sixteen times. Very large sizes are split into tiles, which adds more time. The Render panel's time estimate comes from the viewport until you have rendered once, then from the last render.

In the viewport, accumulation only costs time while it is settling. It pauses while you draw. On a built-in Intel graphics chip, high pass counts settle slowly; see [Getting started](../getting-started.md) for using the fast graphics card.

The [[panel:Quality]] panel shows the live numbers at the top: dots × passes, fill, CPU and GPU time per frame.

## If it doesn't work

> - **Progressive viewport does nothing** — [[prop:Passes]] is 1. Progressive viewport needs Passes above 1. Raise Passes.
> - **The Render panel says "accumulation off"** — the project's [[prop:Passes]] is 1. Raise it in the [[panel:Quality]] panel; the Render panel has no pass setting of its own.
> - **The viewport never settles** — something is animating or the view keeps moving, so it restarts. Stop playback and stop moving the view.
> - **Render is much darker or lighter than the viewport** — [[prop:Opacity compensation]] is off, or [[prop:Combine]] was changed. Turn compensation back on.
> - **Rendering is very slow** — passes × sub-frames × supersampling² is large. Lower one of them, or check that the fast graphics card is in use ([[menu:Help > About Particle Drawing]]).

## Related

- [Render a sequence and video](render-sequence-and-video.md)
- [Baking and the image cache](baking-and-cache.md)
- [Depth planes and blur](depth-planes-and-blur.md)
- [Cameras](cameras.md)
- [Render settings reference](../reference/render-settings.md)
