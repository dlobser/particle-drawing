# The brush library

You will save your brush (with its Look) into the library, organise it with folders, tags and favourites, switch brushes with the number keys, and make sure the library cannot get lost.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps

### Keep the library safe first
1. Open the [[panel:Brush Library]] tab in the right dock (Draw and Edit workspaces).
   *You should see:* at the top, a box titled "Keep your brushes safe: link a library folder". It names the web address the app is open at.
2. Click [[panel:Brush Library > Link library folder…]] and choose (or make) an empty folder, for example `Documents/Particle Drawing Brushes`. Allow the browser to edit it when asked.
   *You should see:* the box turns into "Library folder: …" with [[ui:Refresh]], [[ui:Change folder…]] and [[ui:Unlink]]. From now on every brush is also a `.pdbrush` file in that folder.

### Save a brush
3. Set up the brush in the [[panel:Brush]] panel and a Look in the [[panel:Look]] panel, and draw a test stroke.
4. Click [[panel:Brush Library > Save current as new brush…]].
   *You should see:* a small form with [[ui:Name]], [[ui:Tags]] (comma separated), [[ui:Folder]], and three boxes: [[ui:Include colour]], [[ui:Include symmetry]], [[ui:Include bound force]].
5. Type a name, a tag or two (for example `ink, wet`) and a folder name if you like, then click [[ui:Save]].
   *You should see:* a card with a small picture of a test stroke drawn with the brush ("rendering…" first), and "Current: " followed by the name above the grid.
6. To save from a stroke you already drew, select it and click [[panel:Brush Library > From stroke…]] (or [[menu:Stroke > Save brush from selected stroke…]]). This takes that stroke's Look and colour, plus the current brush settings.

### Find and use brushes
7. Click a card to draw with that brush.
   *You should see:* the brush settings change, and the brush's Look appears in the [[panel:Look]] panel as the Look for new strokes.
8. Use the search box ("Search brushes, tags…") and the buttons under it: [[ui:All]], [[ui:★ Favourites]], [[ui:Recent]], one button per folder (▸) and per tag (#), and [[ui:Built-in]].
9. Click the ☆ on a card to make it a favourite: favourites sit at the front. Drag cards to reorder them (built-in brushes cannot be moved).
10. Press [[key:1@painter]] to [[key:9@painter]] in the Draw workspace to pick the 1st to 9th brush in the library's order (favourites, then your order, then the built-in brushes). [[menu:Stroke > Next library brush]] and [[menu:Stroke > Previous library brush]] step through them; their shortcuts are `Alt+]` and `Alt+[`.
11. The [[panel:Brush]] panel has a strip of the same brushes at its top. Hover one to see its number key.

### Change a saved brush
12. Change a setting after picking a library brush.
    *You should see:* a dot after "Current: …" (and ● on the shelf in the [[panel:Brush]] panel), with [[ui:Update]] and [[ui:Revert]] next to it.
13. Click [[ui:Update]] to overwrite the library brush with the current settings, or [[ui:Revert]] to go back to the saved version.
14. Right-click a card (or click its `⋯`) for [[ui:Use]], [[ui:Rename]], [[ui:Duplicate]], [[ui:Update from current]], [[ui:Favourite]], [[ui:Tags…]], [[ui:Move to folder…]], [[ui:Export .pdbrush]], [[ui:Where is it stored?]] and [[ui:Delete]]. After a delete, an [[ui:Undo]] bar appears in the panel.

## What a brush holds
Always saved: width, opacity, capture, the dynamics grid with its curves, stabiliser, pressure smoothing, wet / push / wet radius (see [Smear and the wet brush](smear-and-wet-brush.md)), and a full copy of the Look (styles, profiles, images). Only if ticked: the ink colour, the live symmetry setup, brush-bound forces.

When you use a brush, its Look is copied into the project. Using the same brush again does not add a second copy. If the project has a Look from an older version of the brush, a bar offers [[ui:Update Look in this project]] (the old Look takes the new settings and every stroke using it updates, one undo step) or [[ui:Keep both]].

The six built-in brushes (Pencil dust, Soft charcoal, Ink ribbon, Dry brush, Spray, Hairline) are read-only. [[ui:Duplicate]] one to change it.

## Where the library is stored
- **In the browser**, always. Each web address has its own library: `localhost:5176`, `127.0.0.1:5176` and a different port such as `:5179` are three separate libraries, even on the same computer. Opening the app at another address shows an empty library; that is how a library seems to "disappear". Clearing the browser's site data deletes it. On the first save the app asks the browser to keep this storage; the box then says "Browser storage: persistent" or "not marked persistent".
- **In a linked folder** (Chrome or Edge). Each brush is a `.pdbrush` file you can back up or copy to another machine. Brushes saved while the folder is unavailable are written when it is back. After a browser restart the panel may show "Folder … needs permission again": click [[ui:Allow folder]].
- **In the local helper's folder**, if the helper program is running: [[ui:Use local helper folder]] keeps the files in its `brushes` folder, with no permission prompts.

To get your brushes at a new address, link the same folder there: the brushes in the folder appear in the library. [[ui:Refresh]] picks up files you added, changed or deleted in the folder yourself. Careful: deleting a `.pdbrush` file from the folder deletes that brush from the library on the next [[ui:Refresh]].

[[ui:Where is it stored?]] on a card tells you, for that brush, whether it is only in this browser or also in the folder.

## Moving brushes by file
- [[ui:Export .pdbrush]] (card menu) saves one brush; [[panel:Brush Library > Export all]] saves the whole library as a `.zip`.
- [[panel:Brush Library > Import…]], or dropping files onto the panel, reads `.pdbrush` files, library `.zip` files and old `.pdpreset.json` presets. If a brush is already in the library, a bar asks [[ui:Replace]], [[ui:Keep both]], [[ui:Skip those]] or [[ui:Cancel]].
- [[menu:Stroke > Save current brush to library…]] saves without opening the panel (it asks only for a name; colour is not included).
- [[menu:Render > Export brush preset]] and [[menu:Render > Import preset…]] are the older preset files: brush settings only, no Look.

## Why it works / what to know
- Brush settings are editor settings, not part of the drawing, so picking a brush is not an undo step. Adding its Look to the project is.
- Thumbnails are drawn by a second, hidden renderer. If the page is in the background it can stall; it gives up after 12 seconds and tries again (up to three times).
- Linking a folder and the helper location are tested with simulated folders; the real folder picker was not driven by the automated checks.

## If it doesn't work
> - **My brushes are gone** — the app is open at a different address or port than before (each has its own library). Open the old address, or link the same library folder here.
> - **[[panel:Brush Library > Link library folder…]] shows "This browser cannot link folders"** — the browser has no folder access (only Chrome and Edge do). Use Chrome or Edge, the local helper, or [[panel:Brush Library > Export all]].
> - **"Folder … needs permission again"** — the browser forgot the permission after a restart. Click [[ui:Allow folder]].
> - **The number keys do nothing** — they work in the Draw workspace only, and pick by position in the library. Switch to [[ws:Draw]].
> - **A card stays on "rendering…"** — the thumbnail renderer stalled. Bring the app's tab to the front; it retries by itself.

## Related
- [Looks: how strokes are drawn](looks.md)
- [Smear and the wet brush](smear-and-wet-brush.md)
- [Pressure and width](pressure-and-width.md)
- [Symmetry](symmetry.md)
