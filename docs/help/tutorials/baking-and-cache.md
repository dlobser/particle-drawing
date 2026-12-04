# Baking and the image cache

You will bake a heavy drawing to an image so the viewport stays fast, see which strokes the automatic image cache is drawing from images, and learn what makes either one redraw.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps

1. Draw a dense drawing, or use [[menu:Help > Add demo strokes]] a few times.
2. Look at the status strip at the bottom. Find the readout that starts with [[ui:Cache]], for example "Cache 12/14".
   *You should see:* the first number is strokes drawn from cached images, the second is all strokes. Strokes you just drew count as live for a moment, then join the cache.
3. Hover the Cache readout.
   *You should see:* cached and live strokes, live dots, hits, renders, invalidations and the memory the images use.
4. Click the Cache readout.
   *You should see:* strokes drawn from cached images tinted green, live strokes tinted red, and "(tint)" in the readout. Click again to turn the tint off.
5. Now a manual bake. Use [[menu:Render > Bake drawing to image]].
   *You should see:* nothing changes in the picture. The drawing on the current frame is now drawn from one image.
6. Open the [[panel:Quality]] panel. Scroll to [[panel:Quality > Bake to image]].
   *You should see:* your bake in the list, with [[panel:Quality > More]], [[panel:Quality > Re-render]] and [[panel:Quality > Unbake]] buttons.
7. Edit one of the baked strokes (move it, or change its Look).
   *You should see:* the bake shows "(stale)" in the list. Its strokes draw live until it re-renders, which happens by itself when the view has been idle for [[prop:Auto bake after]] (default 2 s).
8. Draw a new stroke, then click [[panel:Quality > More]] on the bake to fold it in.
9. For more control, set [[panel:Quality > Scope]], [[panel:Quality > Kind]] and the resolution, tick [[panel:Quality > Frame range (in/out or whole project)]] if you want every frame baked, and click [[panel:Quality > Bake]].
10. When you are done, use [[menu:Render > Unbake all]] (or [[panel:Quality > Unbake all]]).

## Why it works / what to know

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

**Fewer dots while you work.** When a scene is too heavy to redraw in time, the viewport draws only a fraction of the dots while you interact (move the view or objects, draw, play, scrub, drag a slider) and the full count about 0.2 s after you stop. The dots that are drawn get brighter to keep the same amount of ink, so the picture looks grainier, not fainter. The settings are in the [[panel:Quality]] tab under [[ui:Viewport and output]]:

- [[prop:Draw fewer dots]]: Never, While moving the view or objects, While interacting (the default), or Always (draft). [[menu:View > Draft viewport (fewer dots)]] ([[key:Alt+Q]]) switches Always (draft) on and off.
- [[prop:Target frame rate]] (24): the dot count drops only as far as needed to hold this rate, down to about 2 %. A light scene keeps every dot. Raise it for a smoother, grainier viewport; lower it for more dots.
- [[prop:Interactive detail]] (0.3): the fraction used in Always (draft) mode, and while interacting when [[prop:Target frame rate]] is 0.
- The status strip shows "LOD" and a percentage while fewer dots are drawn.
- Fewer dots only help when the dots are what is slow. A scene with very many strokes also costs time per stroke; when that is the larger part, the count stops dropping, and baking ([[menu:Render > Bake selection to image]]) or hiding layers helps more.

**2. Manual bakes** are your choice and are saved as part of the project.

| Command | What is baked |
|---|---|
| [[menu:Render > Bake selection to image]] | The selected strokes (needs a selection) |
| [[menu:Render > Bake drawing to image]] | The drawing on the current frame |
| [[menu:Render > Bake layer to image]] | The active layer |
| [[menu:Render > Bake drawing to surface card]] | The drawing, as a flat image on its drawing surface |
| [[menu:Render > Re-render bakes]] | Renders every bake again |
| [[menu:Render > Unbake all]] | Removes every bake (the strokes stay) |

The menu commands bake the current frame at project resolution. The [[panel:Quality]] panel has the full options:

- [[panel:Quality > Scope]]: [[ui:Selection]], [[ui:Group of selection]], [[ui:Drawing (current frame)]], [[ui:Layer]], or [[ui:Everything below (and this layer)]].
- [[panel:Quality > Kind]]: [[ui:View (through the camera)]] bakes what the render camera sees, plus a 12.5% margin, so panning and zooming the view keep it valid; moving the render camera makes it stale. [[ui:Surface (card on the plane)]] bakes a flat card on the stroke's surface.
- [[panel:Quality > Resolution (x project)]] (View kind, 0.25–4) or [[panel:Quality > Texels per unit]] (Surface kind).
- [[panel:Quality > Frame range (in/out or whole project)]]: bake every frame between the in and out marks, or the whole project.

Baked strokes stay editable and can still be picked. Editing one makes its bake stale; it draws live until it re-renders when the view is idle.

**Bakes and file renders.** By default a file render ignores bakes and draws every stroke at full quality. Turn on [[prop:Final renders use bakes]] in the [[panel:Quality]] panel only if you want the baked images in the render.

**Bake images are not saved in the file.** The project keeps the list of bakes, not the pictures. After opening a project, or after a reload, the strokes draw live until the bakes render again. Use [[panel:Quality > Re-render all]] if a bake shows "(not shown)" or "(stale)".

**Layer Auto bake.** The layer setting [[prop:Auto bake]] (default off) and [[prop:Auto bake over]] (default 2,000,000 dots) came before the image cache. The viewport now ignores layer Auto bake because the image cache does that job.

## If it doesn't work

> - **The Cache readout is missing** — the graphics engine did not start, or this browser has no WebGPU. Check [[menu:Help > About Particle Drawing]].
> - **Most strokes stay red with the tint on** — they are changing every frame (animated, forces, smear) or you are editing them. That is expected; they cannot be cached.
> - **[[menu:Render > Bake selection to image]] is greyed out** — nothing is selected. Select strokes first.
> - **The picture turns grainy while I draw or play** — the scene is heavy and the viewport is drawing fewer dots to keep up. It fills in when you stop. Set [[prop:Draw fewer dots]] to Never to switch this off, or lower [[prop:Target frame rate]].
> - **A bake stays "(stale)"** — the view is not idle long enough. Stop moving, or click [[panel:Quality > Re-render]].
> - **The render does not match the baked look** — renders ignore bakes by default. Turn on [[prop:Final renders use bakes]], or unbake.
> - **Bakes disappear after reopening** — the images are not saved in the file. Click [[panel:Quality > Re-render all]].

## Related

- [Accumulation passes and matching the viewport](accumulation-rendering.md)
- [Render a sequence and video](render-sequence-and-video.md)
- [Getting started](../getting-started.md) (fast graphics card)
- [Render settings reference](../reference/render-settings.md)
