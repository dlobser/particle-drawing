# Make lines wander with a Noise force

Add a Noise force so your drawn lines drift and boil, control how fast and how far they move, choose which strokes it touches and when it is active, and make a noise that follows your pen.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps

### Add the force

1. Draw three or four strokes. Keep the Timeline at frame 0.
2. Choose [[menu:Forces > Add Noise]]. You can also open the [[panel:Forces]] tab (in [[ws:Draw]], [[ws:Edit]] and [[ws:Animate]]), pick [[ui:Noise]] in the type list at the top and click [[panel:Forces > Add]].
   *You should see:* "Noise" in the force list with [[ui:Global]] next to it, and the force's settings below. Nothing moves yet at frame 0 (see step 6).
3. Press [[key:Space]] to play.
   *You should see:* over the first second the lines bend away from where you drew them, then keep drifting slowly.

### Make it move the way you want

4. [[prop:Strength]] (25 for a new Noise) is how far the lines are pushed, in scene units (about pixels on the Home Plane). Try 60.
5. [[prop:Speed]] (0.3 for a new Noise) is how fast the noise pattern itself changes. 0 freezes the pattern: the lines are bent but do not move. Try 1.5 for visible boiling.
6. [[prop:Frequency]] (0.008) sets the size of the swirls: smaller numbers give larger, slower shapes. [[prop:Octaves]] (2) and [[prop:Roughness]] (0.5) add finer detail. [[prop:Noise]] switches between [[ui:Curl (smooth flow)]] and [[ui:Simplex (rough)]]. [[prop:Seed]] gives a different pattern.
7. [[prop:Timing]] decides when the push starts:
   - [[ui:After drawn]] (the default for a new force): the strength ramps from 0 to full over [[prop:Rise]] seconds (1 s), after [[prop:Delay]] seconds (0 s), counted from the moment the line appears in the timeline: its drawing's first frame, or the moment a draw-on head passes that part of the line.
   - [[ui:From origin]]: full strength from the first frame. Lines are already bent at frame 0.
   - [[ui:Age as travel]]: the line travels along the noise flow and keeps going further the longer it has existed ([[prop:Steps]] sets the accuracy).
8. [[prop:Target]] decides what moves: [[ui:Strokes (bend the line)]] moves the line itself, [[ui:Particles (move dots)]] scatters only the dots of particle Looks, [[ui:Both]] does both (the default). [[prop:Stroke amount]] and [[prop:Particle amount]] scale each part.

### Choose what it touches

9. [[panel:Forces > Reach]] sets where the force is attached: [[ui:Global (whole scene)]], a layer, a surface, a group, or one of the last strokes you selected. A local force moves with its owner. Tip: if a group or surface is selected when you add a force, it is attached to it.
10. [[prop:Affects]] narrows it further: [[ui:All in reach]], [[ui:Only listed]] or [[ui:All except listed]], with the ids typed in [[panel:Forces > Listed ids]] (stroke, group, layer or Look ids).
11. A new Noise has [[prop:Falloff shape]] [[ui:Infinite]], so it reaches everything in its reach. Set it to [[ui:Sphere]] and set [[prop:Radius]] to limit it to an area around the force.

### Choose when it is active

12. In the [[panel:Forces]] tab, under the [[ui:Active]] heading, set [[prop:From frame]] and [[prop:To frame]] (-1 = project start / end) and [[prop:Fade in]] / [[prop:Fade out]] in frames. The badge next to the heading says whether the force is on, off (and why) or fading at this frame.
13. Or do it in the Timeline: in the [[ui:Frames]] tab, open the [[ui:Effects]] row below the layers. Each force has a bar. Drag the bar to move its range, drag an end to trim it, drag the small handles at the top to set the fades. The round button at the left of the row switches the force on or off at the current frame (it sets a key if [[prop:Enabled]] is keyed).
    *You should see:* the bar's height follows the strength factor, with slopes for fades.

### Place forces by hand and ride the brush

14. Press [[key:Shift+F]] for the [[tool:Force]] tool. Click empty space on the active surface to place a force of the type picked in the [[panel:Forces]] tab. Drag a force's centre to move it. Alt + drag on a centre changes its radius. Tick [[panel:Forces > Show]] to see the force outlines.
15. With the Noise selected, click [[panel:Forces > Bind to brush]] under [[ui:Ride a line]]. Set [[prop:Falloff shape]] to [[ui:Sphere]] and [[prop:Radius]] to about 150.
16. Draw over your earlier strokes with the [[tool:Brush]].
    *You should see:* the noise follows the pen and pushes the ink under it while you draw. At pen-up the new stroke gets its own copy of the force riding its head, and a draw-on at your drawing pace, so playback repeats the gesture.
17. [[panel:Forces > Force-only brush (no ink)]] makes the brush leave no ink, a pure force gesture. [[panel:Forces > Bind To...]] then a click on a stroke with the Force tool binds a force to that stroke's draw-on head instead. [[panel:Forces > Unbind]] undoes the binding.

## Why it works / what to know

- Forces are pure functions of time: any frame can be shown directly and scrubbing backwards gives the same picture. There is no simulation to run.
- **Why noise seems to stop.** With [[ui:After drawn]], the first [[prop:Rise]] second carries the line from where you drew it to its fully pushed shape. That move is large and fast. After it, only the noise pattern's own change is left, driven by [[prop:Speed]]; at the default 0.3 with large swirls it is slow, so the line seems to stop. Raise [[prop:Speed]] or use [[ui:From origin]]. The force also stops if its active range ends ([[prop:To frame]]), if [[prop:Enabled]] is keyed off, or when the stroke's drawing ends on its layer.
- The bar at the very bottom of the Timeline tabs (with [[ui:Fit]]) is not a force range: it only zooms and scrolls the frames you see.
- At most 32 enabled forces act at once.
- **Which forces move dots.** Every force type moves dots with [[ui:Particles (move dots)]] or [[ui:Both]], a Vector field included (the dots follow the painted field while the line stays where it is). Two types only bend the line: Follow path and Attract to shape. With [[ui:Particles (move dots)]] they do nothing.
- A stroke, group, surface or layer can override what forces do to it with [[prop:Forces act on]] (in the [[panel:Inspector]] for a selected stroke, and in the [[panel:Effects]] tab).
- Every number in a force can be keyed, like any property.
- Forces were tested with synthetic pen events, not a real tablet (not verified with a pen).

## If it doesn't work

> - **Noise stops after a second** — the [[ui:After drawn]] ramp has finished and [[prop:Speed]] is low. Raise [[prop:Speed]] (1 to 2) or set [[prop:Timing]] to [[ui:From origin]].
> - **Nothing moves at all** — [[prop:Speed]] is 0, the force is disabled in the list, or the current frame is outside [[prop:From frame]] / [[prop:To frame]]. Check the badge under [[ui:Active]].
> - **A Follow path or Attract to shape force does nothing** — its [[prop:Target]] is [[ui:Particles (move dots)]]. These two types only bend the line: set [[ui:Strokes (bend the line)]] or [[ui:Both]].
> - **Only the dots move, not the line** — [[prop:Target]] is [[ui:Particles (move dots)]]. Set [[ui:Both]] or [[ui:Strokes (bend the line)]].
> - **The brush-bound force moves the whole drawing** — [[prop:Falloff shape]] is still [[ui:Infinite]]. Use [[ui:Sphere]] with a small [[prop:Radius]].
> - **The force gizmos are in the way** — [[menu:View > Show working objects]] ([[key:Alt+G]]) hides every working object at once (forces, fields, fluid, symmetry axes, surface grids, cameras, motion paths); [[menu:View > Show forces, fields and fluid]] hides only these. Nothing changes in the animation or in renders.
> - **Some strokes ignore the force** — they are outside its [[panel:Forces > Reach]] or excluded by [[prop:Affects]], or their [[prop:Forces act on]] is [[ui:No forces]].

## Related

- [Wave and cymatics](wave-and-cymatics.md)
- [Fluid](fluid.md)
- [Echoes and dashes](echoes-and-dashes.md)
- [Animate a line on](animate-a-line-on.md)
- [Forces panel](../reference/panels.md#panel-forces)
- [Force tool](../reference/tools.md#tool-force)
- [Forces menu](../reference/menus.md#menu-forces)
