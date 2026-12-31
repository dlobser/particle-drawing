# Tutorials

Short recipes for common tasks. Each one has numbered steps with the exact names of the menus, panels and buttons, what you should see after the important steps, and an "If it doesn't work" box. They were written from the app's code; where a step could not be checked in the running app, it says "not verified".

If you are new, do the first three in order.

## Drawing and frame-by-frame animation
- [Animate a line on](animate-a-line-on.md): draw a line, make it draw itself; why a one-frame drawing vanishes; holds; keyed layers.
- [Frame-by-frame drawing with onion skin](frame-by-frame-onion-skin.md): drawings, holds, onion skin, flipping, playback.
- [Simple mode: just animation](simple-mode.md): one switch (Alt+M) turns off forces, effects and tweens; nothing is deleted.
- [Tweening between drawings](tweening.md): in-betweens between two drawings, per-key timing, the bouncing ball.
- [Shape keys](shape-keys.md): keyframe the points of a line (Key shape, pending edits, auto key, partial keys).
- [Pressure and width](pressure-and-width.md): dynamics, pen calibration, editing a line's width afterwards.
- [Resample and smooth a line](resample-and-smooth.md): fewer or more points, smoother, still faithful.
- [Select, move and transform](select-move-transform.md): which tool does what (V, Q, T, W, E, R, Y), points, soft selection.
- [Erasing](erasing.md): whole, cut and soft eraser.
- [Symmetry](symmetry.md): mirror, radial, stacked, making copies real.
- [Fills](fills.md): fill shapes with colour, a texture or particles; holes; fills that follow their lines.

## How lines look
- [Looks: how strokes are drawn](looks.md): make and assign Looks, per stroke and to many strokes.
- [The brush library](brush-library.md): save a brush and reuse it, the library folder.
- [Smear and the wet brush](smear-and-wet-brush.md): smudge lines, replay the smudge, wet radius.
- [Echoes and dashes](echoes-and-dashes.md): trails of copies and travelling dashes.
- [Ripple a width along a line with an expression](expression-ripple.md): the ƒ button in Line Curves, `u` and `time`.
- [Drive a drawing with sound](audio-driven.md): audio on the timeline, beats, driving a value.
- [Stroke sound: lines that make sound](stroke-sound.md): a Sound style in a Look; pressure, speed and position shape the sound; echo and reverb.

## Space, cameras and motion
- [Depth planes, fog and focus blur](depth-planes-and-blur.md): several planes, depth effects, focus distance units.
- [Cameras: look around, frame the shot, animate the camera](cameras.md): work camera, render camera, rigs.
- [Look through any camera](look-through-cameras.md): switch a view to any camera without changing the shot.
- [Make lines wander with a Noise force](forces-noise.md): Speed, Timing, reach, active range.
- [Ripples and sand patterns: Wave and Cymatics plate](wave-and-cymatics.md).
- [Fluid: push lines with a simulated flow](fluid.md): emitter, wall, Run sim.

## Comps
- [Comps and clips (precomps)](comps.md): several timelines, clips on comp layers, retiming, Time remap, in-scene or rendered clips, nesting, Precompose, rendering a chosen comp.

## Output
- [Accumulation passes and matching the viewport to the render](accumulation-rendering.md).
- [Baking and the image cache](baking-and-cache.md): what the Cache readout means.
- [Render a sequence and video](render-sequence-and-video.md): PNG with alpha, MP4, helper and ffmpeg, ProRes 4444.
