# Expressions

An expression is a small formula that sets a number for you on every frame. Use one to wobble a value, follow a sound, ripple a width along a line, or copy another value. This page lists everything the formula language understands today.

The language is deliberately small: numbers, a fixed list of names and functions, operators, and `? :`. There are no loops, no assignments, and no way to run other code.

## Where you can type one

**In a number field.** Click a number field, type `=` and then the formula, and press Enter. Example: `= value + sin(time * 2) * 10`.

- This works in the number fields of keyable properties: the rows with a key button (◇) at the right, as in the [[panel:Inspector]], the style rows of the [[panel:Look]] panel, the [[panel:Echo]] panel and the selected-smear rows of the [[panel:Smear]] panel.
- It does not work in panel settings that have no key button (for example the smear brush settings at the top of the [[panel:Smear]] panel, the fields inside the [[panel:Drivers]] panel, or the Audio tab of the [[panel:Timeline]]).
- When a field has a formula, a small purple `=` shows in front of its value and its key button shows `ƒ`. Clicking the field to type shows `= ` and the current formula, so you can edit it.
- To remove the formula, type `=` and nothing else, or type a plain number (the number replaces the formula).

**In the Drivers panel.** Each property can carry a stack of drivers. An Expression driver has a text box for the formula. Open the panel in any of these ways:

- right-click a key button (◇) and pick **Expression** under [[ui:Add driver]];
- in the [[panel:Line Curves]] strip, click the `ƒ` button of a lane (see [Ripple a width along a line](../tutorials/expression-ripple.md));
- open the [[panel:Drivers]] tab in the right dock (Draw, Edit and Animate workspaces) and use [[panel:Drivers > Add driver…]].

In the formula box, press Enter to apply (Shift+Enter makes a new line). The box also has [[panel:Drivers > Presets…]], [[panel:Drivers > Save preset]] and [[panel:Drivers > Apply to selection]] (puts the same formula on the same property of every other selected object).

A typed `= formula` and an Expression driver are the same thing. Typing `=` in a field creates an Expression driver (or replaces the one already there). A new Expression driver starts as `value`, with [[panel:Drivers > Mode]] set to `replace` and [[panel:Drivers > Amount]] set to 1: the formula's result becomes the value.

**Not to be confused with plain arithmetic.** Without `=`, a number field still accepts a one-time calculation: `2*3`, `100/4`, `(10+5)*2`. Starting with an operator changes the current value: `+10`, `*2`, `/2`, and `- 5` (minus, then a space). These give a number once; nothing stays attached. This calculator knows only `+ - * /` and parentheses.

## Numbers and units

- Numbers: `12`, `1.5`, `.5`, `1e-3`.
- `time` is in seconds and `frame` is in frames. `fps` converts between them.
- `sin`, `cos`, `tan` and the other angle functions work in radians, even when the property itself is in degrees. Use `pi` to convert: degrees = radians × 180 / `pi`.
- The result is clamped to the property's own limits (for example, a value that cannot go below 0 stays at 0), and rounded for whole-number properties.

## Variables

| Name | What it holds |
|---|---|
| `value` | The value so far: the typed or keyed value, after any drivers above this one in the stack. |
| `base` | The typed or keyed value, before any drivers. |
| `time` | Current time in seconds. |
| `frame` | Current frame number. |
| `fps` | Frames per second of the project. |
| `duration` | Length of the project in seconds. |
| `amount` | This driver's [[panel:Drivers > Amount]]. |
| `index`, `count` | Position of this object among its siblings (strokes in the same group or drawing), counting from 0, and how many there are. On a "members" driver (a group, surface or layer driving every stroke inside), they run over those strokes. |
| `seed` | The object's own random seed (each stroke has one). |
| `u` | Position along the line, 0 at the start and 1 at the end. Only when driving a channel along the line (the `ƒ` buttons in [[panel:Line Curves]]). Anywhere else it is an error. |
| `length` | Length of the stroke in units (strokes only). |
| `age` | Seconds since the stroke's drawing started (strokes on a layer). |
| `head` | The stroke's draw-on [[prop:Head]] (1 when it is fully drawn). |
| `pi`, `e` | 3.14159… and 2.71828… |

Object names, used only inside `prop()`: `self` (this object), `parent` (the stroke's group or surface, or a node's parent), `camera` (the render camera in use at this frame).

## Operators

From lowest to highest priority:

| Operator | Meaning |
|---|---|
| `c ? a : b` | If `c` is not 0, `a`, else `b`. |
| `\|\|` | Or: 1 if either side is not 0. |
| `&&` | And: 1 if both sides are not 0. |
| `==` `!=` | Equal, not equal (gives 1 or 0). |
| `<` `<=` `>` `>=` | Comparisons (give 1 or 0). |
| `+` `-` | Add, subtract. |
| `*` `/` `%` | Multiply, divide, remainder. Dividing by 0 gives 0. `%` always gives a positive remainder for a positive divisor. |
| `-x` `+x` `!x` | Negative, positive, not (`!x` is 1 when `x` is 0). |
| `^` | Power, grouped from the right: `2^3^2` is `2^9`. It binds tighter than a minus in front: `-2^2` is -4. |

Use parentheses `( )` to group. Text goes in double or single quotes: `"drums"` or `'drums'`.

## Maths functions

| Function | Result |
|---|---|
| `sin(x)` `cos(x)` `tan(x)` | Trigonometry, `x` in radians. |
| `asin(x)` `acos(x)` `atan(x)` | Inverse trigonometry (`asin`, `acos` clamp `x` to -1..1). |
| `atan2(y, x)` | Angle of the point (x, y). |
| `abs(x)` `sign(x)` | Absolute value; -1, 0 or 1. |
| `min(a, b, …)` `max(a, b, …)` | Smallest / largest of 1 to 16 values. |
| `clamp(x, lo, hi)` | `x` kept between `lo` and `hi`. |
| `lerp(a, b, t)` | `a` when `t` is 0, `b` when `t` is 1. |
| `smoothstep(a, b, x)` | 0 below `a`, 1 above `b`, a smooth S between. If `a` is larger than `b` the S runs the other way. |
| `ease(t)` | Smooth S from 0 to 1 for `t` from 0 to 1. |
| `floor(x)` `ceil(x)` `round(x)` `fract(x)` | Round down, up, to nearest; the part after the point. |
| `mod(a, b)` | Remainder (0 when `b` is 0). |
| `pow(a, b)` `sqrt(x)` `exp(x)` `log(x)` | Power, square root (0 for negative `x`), e^x, natural log (0 for `x` of 0 or less). |
| `noise(x)` `noise(x, seed)` | Smooth wandering value from -1 to 1. The same `x` always gives the same value. |
| `random(x)` `random(x, seed)` | A random value from 0 to 1 that is always the same for the same `x`. |

`noise` and `random` are repeatable: scrubbing back and forth, or rendering again, gives the same result. Use `seed` to give each stroke its own: `noise(time + seed)`.

## Functions that read the rest of the scene

| Function | Result |
|---|---|
| `valueAt(seconds)` | This property's value at another time. `valueAt(time - 0.25)` follows a quarter of a second late. |
| `prop(object, "path")` | Another property. The object is a name in quotes (as shown in the [[panel:Outliner]]), `"Project"` for project settings, or `self`, `parent`, `camera`. The path is the property's path, for example `"strength"` on a force or `"reveal.head"` on a stroke. |
| `audio("track")` `audio("track", "signal")` | A sound's signal at the current frame, from 0 to 1. The track name is the name in the Audio tab of the [[panel:Timeline]]. Signals: `"level"` (the default), `"low"`, `"mid"`, `"high"`, `"band"`, `"beat"`. |
| `marker("name")` | Time in seconds of the marker with that name. Markers dropped with [[menu:Animate > Tap marker (in time with playback)]] are all named `beat`, so `marker("beat")` finds the first of them. Name markers yourself with [[menu:Animate > Add marker…]]. |

Names inside `prop()` and `audio()` are stored as links to the object, not as text. If you rename the force or the audio track later, the formula follows and shows the new name.

## Links and loops

A formula that reads another property makes a link. You can also link without typing: drag the name (label) of a keyable number property onto another one. The property you drop onto follows the one you dragged (a Link driver). Dragging a signal name (Level, Low, Mid…) from the Audio tab's signal lanes onto a property label adds an Audio driver.

If two properties read each other, that is a loop. The app does not freeze: both properties use their own typed or keyed value, and an error such as "Loop: Swirl strength -> Swirl radius -> Swirl strength" shows under both fields. A property that reads itself shows "This value reads itself …; use valueAt() for an earlier time".

## Examples

```
= value + sin(time * 2) * 10
```
Wobbles 10 either side of the keyed value, about once every 3 seconds.

```
= frame < 48 ? 0 : (frame - 48) / 24
```
0 until frame 48, then grows by 1 every 24 frames.

```
= value * (1 + 0.3 * sin(u * 20 - time * 6))
```
On a channel along the line: a ripple that travels along the stroke.

```
= value * (1 + audio("drums", "low"))
```
Up to double the value when the bass of the track named drums is loud.

```
= lerp(2, 30, ease(index / max(1, count - 1)))
```
From 2 on the first stroke of a group to 30 on the last.

```
= value + noise(frame / 12 + seed) * amount
```
Each stroke wanders in its own way.

```
= prop("Swirl 1", "strength") * -1
```
The opposite of the strength of the force named Swirl 1.

The [[panel:Drivers > Presets…]] list holds these and a few more. Your own presets ([[panel:Drivers > Save preset]]) are kept in this browser only, for this web address.

## Errors

An error shows in plain words in red: under the number field in the [[panel:Inspector]] (followed by "(using the base value)") and under the formula in the [[panel:Drivers]] panel. While a formula is broken, the property uses its typed or keyed value, so the drawing never jumps to garbage.

Common messages:

- "… is not a known name" or "… is not a known function": a typo, or a name from another program (there is no `t`, `x` or `PI`; use `time`, `pi`).
- "sin() takes 1 value, not 2": wrong number of values inside the brackets.
- "… has no value here": for example `u` used on a property that is not a channel along the line, or `length` on something that is not a stroke.
- "A quote is not closed", "The formula ends early", "Unexpected …": a missing quote or bracket.
- "There is no object named …": the name in `prop()` does not match any object.
- "There is no marker named …".
- "The formula gives no finite number": usually an overflow such as `exp(1000)`.

One case shows no error: `audio()` with a track name or signal name that does not exist gives 0. So does a sound that is still loading. If an audio formula seems dead, check the spelling of the track name in the Audio tab.

## Known limits

- The [[panel:Drivers]] panel layout was not verified by eye (see the build status notes).
- A property driven by a formula appears in the Curves tab of the [[panel:Timeline]] only when it also has keys.
- [[ui:Bake to keys]] (in the key button menu and the [[panel:Drivers]] panel) writes one key per frame over the in/out range (or the whole project) and removes the drivers, if you want plain keys instead.

## Related

- [Ripple a width along a line](../tutorials/expression-ripple.md)
- [Drive a drawing with sound](../tutorials/audio-driven.md)
- [Glossary](glossary.md)
