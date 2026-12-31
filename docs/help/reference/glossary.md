# Glossary

The words the app uses, and what they mean in it. The help uses them the same way.

**Accumulation** — Rendering a frame several times with different random dot positions (passes) and moments in time (sub-frames), then averaging. Makes grainy particle lines smooth and gives motion blur. See [Accumulation rendering](../tutorials/accumulation-rendering.md).

**Active surface** — The surface new strokes are drawn onto. Set in the [[panel:Space]] panel or with [[menu:Scene > Make selected surface active]].

**Animate On** — [[menu:Animate > Animate On…]]: writes keys that make selected strokes draw themselves on (their reveal).

**Bake** — Turning live work into something fixed. *Bake to image*: draw strokes once into an image that the viewport reuses ([[menu:Render > Bake drawing to image]]). *Bake to keys*: replace a rig or driver with ordinary keys. *Bake to strokes*: turn echo copies or symmetry copies into real strokes.

**Brush** — How a line is captured: width, dynamics, stabiliser, ink colour. Set in the [[panel:Brush]] panel; saved in the [[panel:Brush Library]] together with its Look.

**Cache (automatic image cache)** — The viewport draws strokes that are not changing from cached images. The [[ui:Cache]] readout in the status strip shows cached / total strokes. File renders never use it.

**Cell** — One frame of one layer in the [[ui:Frames]] tab of the Timeline.

**Channel** — A value that varies along a stroke from start to end: width, opacity, scatter, hue and others. Filled by the brush's dynamics, edited in the [[panel:Line Curves]] panel.

**Clip** — One placement of a comp inside another comp, on a comp layer. It has its own start, length, speed, time remap, transform and opacity. See [Comps and clips](../tutorials/comps.md).

**Comp** — One timeline of the project, with its own layers, strokes, cameras, length and size, like a precomp in After Effects. Listed in the [[panel:Comps]] panel. Looks and the frame rate are shared by all comps.

**Comp layer** — A Timeline row (marked ▣) that holds clips instead of drawings. Clips on one comp layer never overlap.

**Cut (camera cut)** — The frame where the shot switches to another render camera. Made with [[panel:Cameras > Cut here]].

**Draw-on / reveal** — How much of a stroke is shown, from its start to its "head". Keyed by Animate On.

**Drawing** — A set of strokes on a layer that is shown from a start frame for a number of frames (its exposure).

**Driver** — Something that sets a value instead of (or on top of) keys: an expression, noise, a wave, a random step, a link to another value, an index, or an audio signal. Managed in the [[panel:Drivers]] panel. See [Expressions](expressions.md).

**Dynamics** — The grid in the [[panel:Brush]] panel that maps pen inputs (pressure, speed, tilt…) to stroke channels (width, opacity…).

**Echo** — Copies of a stroke drawn at earlier moments, with an offset per copy. [[menu:Forces > Add echo to selected strokes]].

**Effect** — Anything that changes strokes after they are drawn: forces, fluid, echo, smear, symmetry, feedback trail. Each has a reach (where it applies) and an active range.

**Exposure / hold** — How many frames a drawing stays on screen. A new drawing has an exposure of one frame. [[menu:Animate > Hold longer]] lengthens it.

**Force** — An effect that moves strokes or their dots: noise, swirl, wave, wind, gravity and more. [[panel:Forces]] panel.

**Home Plane** — The flat surface every new project starts with, facing the render camera.

**Keys** — Values set at frames, with curves in between. Shown in the [[ui:Dope sheet]] and [[ui:Curves]] tabs of the [[panel:Timeline]].

**Layer** — A row in the Timeline holding drawings. A *persistent* (keyed) layer has one drawing covering the whole project.

**Look** — How a stroke is drawn: a stack of styles (particles, ribbon, line). Shared by strokes; edited in the [[panel:Look]] panel.

**Main comp** — The comp (★) that the Render panel's "Main comp" choice and the Forge link use. Set it in the [[panel:Comps]] panel.

**Onion skin** — Faint copies of the drawings before and after the current frame. [[menu:Animate > Toggle onion skin]] ([[key:O]]).

**Page** — A drawing surface that follows the view (Follow View mode in the [[panel:Space]] panel), like a sheet of paper in front of you.

**Pass** — One accumulation render of a frame. *Passes* also means extra output images (depth, stroke id) written with a render.

**Persistent layer** — See Layer.

**Precompose** — [[menu:Comp > Precompose selected layers…]]: move layers into a new comp and put one clip of it in their place.

**Reach** — Where an effect applies: global (the whole scene), a layer, a surface, a group or one stroke.

**Render camera** — The camera that makes the final picture. Distinct from the work camera.

**Ribbon** — A Look style that draws a stroke as a continuous strip, optionally textured.

**Stroke** — One drawn line: an editable curve plus its channels, colour, Look and surface.

**Surface** — What you draw onto: a plane, sphere, cylinder or an imported model. See Active surface.

**Units** — Scene distances. One unit is one pixel of the project frame on the Home Plane. Focus distance and surface depth are in units.

**Work camera** — The camera you look around with while working. Moving it never changes the render.

**Workspace** — [[ws:Draw]], [[ws:Edit]], [[ws:Animate]] or [[ws:Render]]: a set of panels and a keymap.
