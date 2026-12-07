# Symmetry

Draw with live mirror and radial symmetry, stack effects, add symmetry to lines you already drew, and turn the copies into real lines when you want to edit them one by one.

**Workspace:** [[ws:Draw]] · **Time:** ~10 min

## Steps
1. In the [[ws:Draw]] workspace open the [[panel:Symmetry]] panel (right dock; it is also in [[ws:Edit]]).
2. Tick [[panel:Symmetry > Symmetry on for new strokes]] under [[panel:Symmetry > Live symmetry]], or press [[key:Shift+S]] ([[menu:Stroke > Live symmetry on / off]]).
   *You should see:* the live stack. By default it holds one [[panel:Symmetry > Mirror]] effect, [[panel:Symmetry > Across]] [[panel:Symmetry > X (left/right)]], and the count line reads "2 instances".
3. Draw a line with the [[tool:Brush]] ([[key:B]]) on one side.
   *You should see:* the mirrored copy appears on the other side while you draw, not just at pen-up. Drawing plus symmetry is one undo step.
4. Under the live stack, click the plus button for [[panel:Symmetry > Radial]] to add a radial effect. Set [[panel:Symmetry > Count]] to 6 (the default) and leave [[panel:Symmetry > Axis]] on [[panel:Symmetry > Z (on the page)]].
   *You should see:* the count line now reads "12 instances": stacked effects multiply (2 for the mirror x 6 for the radial).
5. Draw again. Each new line gets the whole stack. Use the arrow buttons ([[panel:Symmetry > Move up]], [[panel:Symmetry > Move down]]) to change the order, the tick box on each effect ([[panel:Symmetry > On / off]]) to switch one off, and [[panel:Symmetry > Remove effect]] to delete it.
6. Turn live symmetry off ([[key:Shift+S]]). Select one of the lines you drew with [[tool:Select stroke]] ([[key:V]]).
   *You should see:* that line's own stack under [[panel:Symmetry > Selection]]. Edit it there: changes apply to this line only.
7. Now add symmetry to a line drawn without it. Draw a half shape that ends on the mirror line (the vertical line through the surface centre), select it, and look at the [[panel:Symmetry > Symmetrize]] section: Mirror across X, [[panel:Symmetry > Source side]] [[panel:Symmetry > Keep everything]], [[panel:Symmetry > Weld at axis]] on with [[panel:Symmetry > Smooth join]], [[panel:Symmetry > Weld distance]] 6 units.
8. Click [[panel:Symmetry > Symmetrize]] (or [[menu:Stroke > Symmetrize]], which uses the same settings).
   *You should see:* a line whose end lies within the weld distance of the mirror line is joined with its reflection into one real line. A line that does not touch the axis gets a live mirror effect instead.
9. To edit copies one by one, select the line and click [[panel:Symmetry > Make real]] ([[menu:Stroke > Make symmetry real]]).
   *You should see:* the copies become separate lines in a new group named [[ui:Symmetry copies]], and the line loses its own symmetry stack.
10. To take symmetry off a line or group and keep only the original, click [[panel:Symmetry > Remove]] ([[menu:Stroke > Remove symmetry]]).

## Why it works / what to know
- **Copies are live.** A symmetry effect stores only the rule; the copies are recomputed every frame from the original. Editing, moving or animating the original updates them. Clicking a copy in the view selects its original.
- **Mirror** options for [[panel:Symmetry > Across]]: [[panel:Symmetry > X (left/right)]], [[panel:Symmetry > Y (top/bottom)]], [[panel:Symmetry > X and Y]] (4 instances), [[panel:Symmetry > Z (depth)]], or [[panel:Symmetry > Plane]] with its own [[panel:Symmetry > Normal]].
- **Radial** options: [[panel:Symmetry > Count]] (1 to 128; a fractional count fades the last copy in and can be keyed), [[panel:Symmetry > Axis]] ([[panel:Symmetry > Z (on the page)]], X, Y or [[panel:Symmetry > Custom]] with a [[panel:Symmetry > Direction]]), [[panel:Symmetry > Arc]] (360° by default) and [[panel:Symmetry > Mirror each]]. A line with its own reveal shape curve does not fade its last copy.
- **Where the centre is**: [[panel:Symmetry > Frame]] is [[panel:Symmetry > Surface centre]] by default. [[panel:Symmetry > New frame]] adds a symmetry frame at the surface centre and selects it; move or rotate it with [[tool:Move]] ([[key:W]]) or [[tool:Rotate]] ([[key:E]]) and the copies follow. A group or a surface can be the frame too.
- **Stacking**: a line's own effects apply first, then its group's. [[panel:Symmetry > Make real]] bakes only the line's own stack; group stacks stay live.
- **Limit**: more than 4,096 instances for one line shows the count in red, and the extra copies are dropped.
- **Symmetrize options**: [[panel:Symmetry > Source side]] [[panel:Symmetry > Positive side]] or [[panel:Symmetry > Negative side]] first cuts away the part of the line on the other side. For a radial effect, [[panel:Symmetry > One wedge only]] keeps only the part inside one wedge (centred on the frame's up direction) before repeating it. A welded line gets no effect, because it already contains its reflection.
- **Variation** per effect: [[panel:Symmetry > Seed]] gives each copy its own random seed. [[panel:Symmetry > Draw-on delay]] makes each copy start drawing on that many frames after the previous one; it needs draw-on keys, for example from [[menu:Animate > Animate On…]].
- **Known gaps (partial):** [[panel:Symmetry > Hue shift]] is stored but not drawn yet: every copy has the same colour. The [[panel:Symmetry > Forces]] switch ([[panel:Symmetry > Before symmetry]] / [[panel:Symmetry > After symmetry]]) is not honoured by forces yet.
- The live toggle, the live stack and the Symmetrize settings are kept in this browser. The effects on lines are saved in the file.

## If it doesn't work
> - **No copies appear while drawing** — live symmetry is off, or every effect in the live stack is switched off. Press [[key:Shift+S]] and check the tick boxes.
> - **The mirror is in the wrong place** — the effect's [[panel:Symmetry > Frame]] is the surface centre. Make a [[panel:Symmetry > New frame]] and move it with [[tool:Move]] ([[key:W]]).
> - **Symmetrize made a line with no copies** — the line ended on the axis and was welded into one real line. Turn off [[panel:Symmetry > Weld at axis]] to get a live mirror instead.
> - **Make real is greyed out** — the selected line has no symmetry of its own (its copies may come from its group).
> - **The axis lines are in the way** — [[menu:View > Show symmetry axes]] hides them; [[menu:View > Show working objects]] ([[key:Alt+G]]) hides every working object at once. The symmetry still works.
> - **Hue shift does nothing** — not drawn yet (known gap).
> - **Copies do not react to forces the way the Forces switch says** — not honoured yet (known gap).

## Related
- [Select, move and transform](select-move-transform.md)
- [Animate a line on](animate-a-line-on.md)
- [Forces and noise](forces-noise.md)
- [Symmetry panel](../reference/panels.md#panel-symmetry)
- [Menus reference](../reference/menus.md#menu-stroke)
