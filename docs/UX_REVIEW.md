# UX review: making the app easier to read and learn

Written 2026-12-31. Based on using the running app at about 1200 x 900 px (all four workspaces, every
menu, a first stroke, Help, simple mode) and on the registries (11 menus with 285 items, 33 panels,
18 tools, about 130 hotkeys). Changed so far: the tooltips (last section) and the menus (1.1, 1.2).
Everything else is still a proposal.

## The short version

The app is not confusing because a feature is badly made. It is confusing because every feature is on
screen at once, at the same visual weight, and several of them share a name. A person opening Draw
sees 28 panel tabs in six rows, 18 glyph-only tools, 11 menus and a four-row timeline toolbar before
they have drawn a line. Most of the ideas below group, rename or hide things. None removes a feature.

If only three things get done, these give the most for the least work:

1. Fix the shuffled menus (section 1.1). Done.
2. Group the 28 panel tabs into about six categories (section 2.1).
3. Add a command search, Ctrl+K (section 4.1). With 285 menu items it is the direct answer to
   "where is that command?".

## 1. Bugs that read as confusion

Small fixes. Each one makes the app look more deliberate.

### 1.1 The big menus are shuffled (fixed 2026-12-31)

Animate, View, Stroke and Forces mix the items of different features, with a divider between almost
every pair. Animate currently opens like this:

> Stroke sound · Animate On… · Tap marker · Previous frame · Tween between drawings · Clear Animate On ·
> Split audio clips at playhead · Next frame · Tween key type · New audio track · Previous drawing · …

Forces alternates the same way (Add Gravity point, Add echo, Add fluid to plane, Add Vector field, New
vector field, Force tool, Bake echoes, …).

Cause: each `*.actions.ts` file numbers `order` from 1, and `MenuBar` sorts a menu by `order` alone, so
`frames` item 3, `tween` item 3 and `audio` item 3 land next to each other. The groups are already
named to sort well (`a-flip`, `b-play`, `c-draw`, `d-range`, `z-audio`).

Fixed: `menuOrder` in `actions/registry.ts` keeps every group together, and `MENU_GROUPS` says where
the groups go in Animate and Forces. The help reference uses the same order.

### 1.2 Help sits in the middle of the menu bar (fixed 2026-12-31)

The bar reads File, Edit, View, Stroke, Animate, Comp, Render, **Help**, Forces, Select, Scene.
`MENU_ORDER` did not list Forces, Select or Scene, so they fell after Help. The bar is now File, Edit,
Select, View, Stroke, Animate, Forces, Scene, Comp, Render, Help.

### 1.3 The Inspector repeats headings and shows a raw id

With one stroke selected the Inspector lists the groups Stroke, Dashes, Echo, Morph, Draw-on, Smear,
Transform, then **Dashes again and Echo again**. It is probably the same kind of sorting problem as the menus
(I did not trace it). The
heading reads "STROKE K5YENEP7G68" although the Outliner calls the same stroke "Stroke 0001".

### 1.4 Feedback messages are cut off

About 48 places report what just happened ("Simple mode off", "Save failed: …") through the message
slot at the far right of the status strip, after about a dozen statistics. In a 1200 px window the strip
overflows and the message is off screen. Put the message first in the strip, or show it for a few
seconds as a small toast at the bottom of the viewport.

### 1.5 The pen warning scolds mouse users

Drawing one stroke with a mouse shows "tablet not detected as a pen — enable Windows Ink in Wacom
settings" in amber, and it returns every session (the dismissal is kept in `sessionStorage`). Suggest:
remember the dismissal for good, and word it as help ("Drawing with a mouse: no pressure. Using a
tablet? …").

### 1.6 Two Play buttons, two frame fields

The status strip has Play and a frame field; the timeline has its own. Keep the timeline's. In the
Render workspace, which has no timeline, see 5.2.

### 1.7 Two key labels are still typed by hand

The Edit panel says "Use the Edit tool (A)" (the key is T; already in the known limitations), and
its "Soft selection (Shift+B)" heading will go stale if the key is remapped. Both are labels, not
tooltips, so today's tooltip work did not reach them. They can read the key from the keymap the same
way.

## 2. Show less at once

### 2.1 Panel tabs: 28 in Draw, 27 in Edit, 21 in Animate, 11 in Render

The right dock wraps to six rows of tabs and no row has a meaning. Group them. One possible split:

| Category | Panels |
|---|---|
| Draw | Brush, Brush Library, Colour, Symmetry, Reference, Pen prefs |
| Look | Look, Fill, Quality, Depth |
| Select | Outliner, Inspector, Edit, Transform |
| Motion | Tween, Smear, Echo, Feedback trail, Drivers |
| Forces | Forces, Effects, Fluid |
| Scene | Space, Cameras, Comps, Mesh, Forge |

Ways to show it, cheapest first:

- **Two-level tabs**: one row of six categories, then a row with that category's panels.
- **Short list plus "More"**: each workspace shows its five or six main panels; the rest sit in a
  "More ▾" menu and a panel opened from there stays as a tab until closed.
- **Panels appear when used**: Fluid, Echo, Feedback trail, Forge and Mesh show a tab only when the
  project has that thing, or when their "Add …" command is run.

### 2.2 The Tool panel is usually empty

For most tools it says "No options for this tool". Show the active tool's options at the top of the
Brush panel, or as a strip under the viewport header, and drop the tab.

### 2.3 Simple mode is the best fix already built, and it is hidden

Simple mode removes the Forces menu, nine tabs and four tools. It lives in View as "Simple mode
(animation only)" with Alt+M. Ideas: a visible switch in the top bar ("Essentials / Everything"), on
by default for a first run, and a name that says what you get instead of what is missing.

### 2.4 Tool strip: 18 glyphs in one column

- Several pairs look alike: ➤ Select stroke and ↖ Select only; ✥ Move and ✣ Universal manipulator;
  ↻ Rotate and ⟳ Rotate view.
- No grouping. Add thin dividers: draw (brush, eraser, smear, shapes, eyedropper, fill), select and
  edit, transform, forces, view.
- Pan view and Rotate view take two slots for something Space-drag already does. Move them to the
  bottom as a "view" group, or out of the strip.
- Real icons (a small SVG set) would do more for first impressions than any other single change.

### 2.5 Timeline toolbar: four rows of small unlabelled buttons

`⟨ ‹ ◀ ▶ › ⟩`, `[ ] ×`, `RT`, `−1 +1 1s 2s 3s`, and two different buttons both called "Dup" one row
apart (duplicate drawing, duplicate layer).

- Put a small caption on each group: Playback, Range, Onion, Drawing, Layer.
- Rename for meaning: "Dup" becomes "Dup drawing" / "Dup layer"; "+Keyed" becomes "+Keyed layer";
  "RT" becomes "Real time".
- Move the rare ones (on ones / twos / threes, hold ±1) into a "Drawing ▾" menu or the cell's
  right-click menu. They all have Animate menu items and keys already.

### 2.6 Status strip: mostly diagnostics

Pressure, Input, Strokes, Dots, frame ms, Fill, GPU ms, GPU name and Cache are useful to you while
building; to anyone else they are noise. Put them behind one "Stats" toggle and use the space for the
message (1.4) and a tool hint (4.3).

## 3. Names that collide

| Word | Where it appears | Suggestion |
|---|---|---|
| Render | a menu, a workspace, a panel, a viewport layout button, the "Render Camera" | Layout buttons become "Shot / Split / Free"; the workspace becomes "Output" |
| Edit | a menu, a workspace, a panel, a tool | The panel becomes "Points" or "Curve" |
| Look | the Look panel, and "Look through" a camera | "View through camera" |
| Brush, Brush Library, Look | three panels for how a line is made; Help explains the split well, the UI does not | A one-line caption at the top of each: "Brush: how the pen is captured", "Look: how the line is drawn" |
| Forces | the menu also holds echoes, fluid and vector fields | Rename the menu "Dynamics", or split out Fluid |
| Comp, Comps | menu and panel | Pick one |

Other wording:

- **Two keymaps.** `R` rotates the view in Draw and picks Scale elsewhere; `H` flips the view in Draw
  and pans elsewhere; the arrow keys change too. The only cue is the workspace tab's tooltip. Options:
  one keymap for the whole app with a preference (Painter or Maya), or at least show the active keymap
  in the status strip. The new tooltips reduce the damage, because they show the key for the workspace
  you are in.
- **File menu** items describe the implementation: "Save As… (.pdraw package or .pdraw.json)", "Save
  As New Version (_v002)". Use "Save As…" and "Save New Version" and say the rest in the tooltip.
  Exports appear in both File and Render; keep them in one.
- **Brush panel** opens with Capture settings (Sample spacing, Fit tolerance, Corner angle, Keep raw,
  Speed max) above the stabiliser. Fold Capture under "Advanced", closed by default.

## 4. Teach in place

### 4.1 Command search (Ctrl+K)

A box that searches every action, tool and panel by name and shows its hotkey. The registries already
hold labels, keys, `enabled()` and workspaces, so this is one small component. It also makes the long
menus matter less.

### 4.2 An empty project says nothing

First run is a black rectangle. Put a card over the empty canvas: "Draw with the pen or mouse. Space
plays. F1 opens Help." with two buttons that already exist as Help menu items, **Add demo strokes** and
**Bouncing ball tween**. Hide it after the first stroke.

### 4.3 A hint line for the active tool

One line in the status strip: "Brush: drag to draw · [ ] size · Space-drag pans". Tools have modifier
keys that are found only by reading Help. A `hint` field on `ToolDef` would carry it, and the tool
strip tooltip could show the same text.

### 4.4 Say why a menu item is greyed

"Animate On…", "Make key from in-between" and many Forces items are disabled with no reason. A
`disabledReason` on the action ("Select a stroke first"), shown as the item's tooltip, removes a lot of
guessing.

### 4.5 More from the tooltips

- Panel tabs: a one-line "what this panel is for" on each tab. The text exists in
  `docs/help/reference/panels.md`.
- Property rows: only 105 of the 572 registered properties have a description. Writing the missing
  ones (one line each) would give every row in the Inspector a useful tooltip.
- A shortcut sheet for the current workspace (hold `?`), generated from the keymap.

## 5. Workspaces

### 5.1 The tabs do not look like a mode switch

Draw / Edit / Animate / Render sit in the menu bar in the same type as the menus. Switching changes
the keymap, the tools and the panels without saying so. Make them a segmented control set apart from
the menus, and flash a one-line message on switch ("Edit: Maya keys, 27 panels").

### 5.2 The Render workspace cannot scrub

Its bottom dock holds only History, so there is no scrub bar: only the frame field in the status strip
and the frame keys. The tool strip still offers Brush, Smear and Force there. Add a slim transport
with a scrub bar, and hide the drawing tools. When I opened it, the workspace also started on the Cameras tab, not Render.

## 6. Suggested order

| # | Change | Size | Why first |
|---|---|---|---|
| 1 | Sort menus by group (1.1), menu bar order (1.2) | done | A bug in the four biggest menus |
| 2 | Inspector headings and name (1.3) | small | Same cause |
| 3 | Message where it can be seen (1.4), pen hint (1.5) | small | Feedback currently lost |
| 4 | Group the panel tabs (2.1), fold in the Tool panel (2.2) | medium | Largest drop in clutter |
| 5 | Command search (4.1) | medium | Answers "where is X" for everything |
| 6 | Empty-project card (4.2), tool hint line (4.3) | small | First five minutes |
| 7 | Timeline toolbar captions and renames (2.5) | small | The most-used panel |
| 8 | Tool strip groups and icons (2.4) | medium | First impression |
| 9 | Renames (3), simple mode switch (2.3) | medium | Touches Help and tutorials, so do it once |
| 10 | Workspace control and Render transport (5) | medium | |

## Done on 2026-12-31: tooltips with hotkeys

- One styled tooltip for the whole editor replaces the browser's (`src/editor/shell/tooltips.ts`). It
  appears after about half a second, then at once while you move along a row of buttons.
- The hotkey is shown as key caps, read from the keymap at that moment, so it is right for the
  workspace you are in and follows keys you remap in Preferences.
- This fixed keys that were typed into tooltips and had gone stale: Play said Alt+P (Space plays);
  Previous / Next drawing said Alt+Left / Alt+Right in Draw, where the keys are Up / Down.
- Wired to commands: the tool strip, Undo / Redo, both Play buttons, the timeline transport, in / out
  marks, onion skin, drawing and hold buttons, the view layout buttons, and buttons in the Edit, Fill,
  Tween, Colour, Outliner, Comps, Shape keys and Audio panels.
- Still typed by hand, because the panel handles the key itself and the keymap does not know it: dope
  sheet, curves and audio timeline buttons. Keys mentioned inside a sentence ("Alt+K cycles") and the
  "Soft selection (Shift+B)" heading are also still plain text.
- To give a new button its key: `title={tip('What it does', 'action:<id>')}` from `shell/tip.ts`.
