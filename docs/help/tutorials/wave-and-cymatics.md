# Ripples and sand patterns: Wave and Cymatics plate

Send ripples through your lines with a Wave force, and gather particle dots into Chladni-plate patterns with a Cymatics plate. Both are forces, set in the same Forces tab as Noise.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps

### Wave

1. Draw several long strokes across the middle of the frame.
2. Choose [[menu:Forces > Add Wave]]. The force is placed at the centre of the active surface and selected. Its settings show in the [[panel:Forces]] tab (in [[ws:Draw]], [[ws:Edit]] and [[ws:Animate]]).
   *You should see:* the lines ripple in rings around the frame centre, but they do not move when you play. A new Wave has [[prop:Speed]] 0.
3. Set [[prop:Speed]] to 1 and press [[key:Alt+P]].
   *You should see:* the rings travel outward. Speed is in waves per second; a negative value makes them travel inward.
4. Adjust the shape. Starting values of a new Wave:
   - [[prop:Strength]] 12: how far the line moves at a crest, in scene units.
   - [[prop:Wavelength]] 120: distance between crests, in scene units.
   - [[prop:Radius]] 800 with [[prop:Falloff]] [[ui:Linear]]: the ripple fades to nothing 800 units from the centre.
   - [[prop:Phase]] 0°: shifts the crests.
   - [[prop:Pulse]] 0 Hz: above 0, the whole wave swells and shrinks this many times per second (a standing wave).
   - [[prop:Timing]] [[ui:From origin]]: the wave acts from the first frame.
5. [[prop:Source]] sets the wave's shape: [[ui:Point (rings)]], [[ui:Line (X axis)]] or [[ui:Plane (travels along X)]] (straight fronts moving sideways).
6. [[prop:Direction]] sets which way points are pushed: [[ui:Radial]] (toward and away from the source, the default), [[ui:Along the line]] (along each stroke, so dots slide), [[ui:Along surface normal]] or [[ui:Fixed axis (Z)]]. On a plane facing the camera the last two push toward and away from the camera, so look at them in the work view ([[key:Alt+2]]).
7. Move the wave's centre with the [[tool:Force]] tool ([[key:Shift+F]]): drag the centre. Alt + drag on the centre changes [[prop:Radius]].

### Cymatics plate

8. Draw a dense patch of strokes with a particle Look (the default Look in a new project is a particle Look). Delete or switch off the Wave (untick it in the force list).
9. Choose [[menu:Forces > Add Cymatics plate]].
   *You should see:* the dots jump onto a pattern of lines. Only the dots move: a new plate has [[prop:Target]] [[ui:Particles (move dots)]].
10. Starting values of a new Cymatics plate:
    - [[prop:n]] 3 and [[prop:m]] 5: the two mode numbers. Different pairs give different figures; equal numbers give a plain grid. Try 2 / 7, 4 / 6.
    - [[prop:Plate size]]: the width of the square plate, centred on the force. It is set to the project's larger side (1920 in a 1920 x 1080 project). Dots outside the plate do not move.
    - [[prop:Strength]] 40: the most a dot moves toward its nearest line, in scene units. Negative values push dots off the lines.
    - [[prop:Falloff shape]] [[ui:Infinite]], [[prop:Timing]] [[ui:From origin]].
11. To watch the pattern form, set [[prop:Timing]] to [[ui:After drawn]] and [[prop:Rise]] to 2: the dots slide onto the lines over two seconds after the strokes appear. Or key [[prop:Strength]] from 0 to 40 with its key button.
12. To bend the lines themselves onto the pattern, set [[prop:Target]] to [[ui:Strokes (bend the line)]] or [[ui:Both]].

## Why it works / what to know

- Both forces are pure functions of time, like every force. The Cymatics plate has no time term: it only changes when you key its settings or use a timing ramp.
- [[prop:n]], [[prop:m]], [[prop:Strength]], [[prop:Wavelength]] and the other numbers can all be keyed, so you can morph from one figure to another.
- The plate and a [[ui:Point (rings)]] wave use the force's own axes. A new force has no rotation; on a rotated surface the result is not verified.
- [[ui:Particles (move dots)]] moves only dots of particle Looks. A line or ribbon Look needs [[ui:Strokes (bend the line)]] or [[ui:Both]] to change.
- Active range, fades, [[panel:Forces > Reach]] and [[prop:Affects]] work as for any force; see [Make lines wander with a Noise force](forces-noise.md).

## If it doesn't work

> - **The wave does not move** — a new Wave has [[prop:Speed]] 0. Set it to about 1.
> - **The Cymatics plate does nothing** — the strokes have a line or ribbon Look and the plate's [[prop:Target]] is [[ui:Particles (move dots)]]. Use a particle Look or set [[prop:Target]] to [[ui:Both]]. Also check the strokes are inside [[prop:Plate size]] around the force.
> - **Only part of the drawing ripples** — the wave fades out at [[prop:Radius]] (800). Raise it, or set [[prop:Falloff]] to [[ui:None]].
> - **Normal or Z direction shows nothing in the render view** — those push toward the camera. Check in the work view, or use [[ui:Radial]].

## Related

- [Make lines wander with a Noise force](forces-noise.md)
- [Audio-driven animation](audio-driven.md)
- [Looks](looks.md)
- [Forces panel](../reference/panels.md#panel-forces)
- [Forces menu](../reference/menus.md#menu-forces)
