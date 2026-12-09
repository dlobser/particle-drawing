# Stroke sound: lines that make sound

Give a Look a **Sound** style and every line drawn with it sounds while it is on screen: small grains of a built-in synth or of a sound file of yours, shaped by the line itself. Pen pressure can play louder, drawing speed can make it denser, height can set the pitch. Echo and reverb sit on top. Stroke sound is off until you turn it on, and nothing about it shows until then.

**Workspace:** any · **Time:** ~5 min

## Steps
1. Choose [[menu:Animate > Stroke sound (lines make sound)]].
   *You should see:* a check mark next to the menu item. The same switch is [[prop:Stroke sound]] in the project settings of the [[panel:Inspector]].
2. In the [[panel:Look]] panel, open [[ui:Add style…]] and choose **Sound**.
   *You should see:* a Sound block under the Look's other styles with a [[ui:Preset…]] menu and the groups Source, Sustain, Pitch and Mapping (open), Grains and Space (closed), and a [[ui:Sound effects]] group at the end of the panel.
3. Pick a preset, for example **Reed Pluck** (plucked strings) or **Moth Flutter** (soft fluttering tones). A preset replaces the style's settings in one undo step.
4. **Source:** keep [[ui:Built-in synth]] and choose a wave, or click [[ui:My sound]] to play a sound file of yours: choose one of the project's sounds or click [[ui:Import sound…]]. Imported sounds are kept in the project but are not put on the audio timeline.
5. **Sustain:** [[prop:Attack]] fades a line in; the switch chooses [[ui:Seconds]] (the line sounds for [[prop:Sustain time]], then fades) or [[ui:Infinite ∞]] (it sounds as long as it is on screen); [[prop:Release]] is the fade out.
6. **Mapping:** each row is one part of the sound (pitch, level, pan, tone...) with the stroke data that drives it and an amount. Set **Level** to follow *Pen pressure* and **Density** to follow *Drawing speed*, for example. A negative amount inverts; rows set to "—" do nothing and are dimmed.
7. Open [[ui:Sound effects]] (or [[ui:Echo and reverb settings…]] in the Space group) to set the echo, the reverb and the master level. Each sound style sends to them with [[prop:Echo send]] and [[prop:Reverb send]].
8. Draw with the Look, then render or choose [[menu:Render > Mix audio to WAV]].
   *You should see:* the mix includes the lines' sound. (Not verified in the running app.)

## Why it works / what to know
- **It is a Look style**, so every line using the Look sounds alike, and one Look can both draw and sound. A Look with only a Sound style draws nothing.
- **Lines that draw on sound like drawing.** When a line's draw-on head is animated (keys, a driver, or a group's draw-on), the sound follows the moving tip as the pen would: it starts when the tip starts, takes its pressure, position and speed from the tip, and releases when the tip stops. Before and after, the line is silent even though it is on screen.
- **Most settings can be keyed** like any other style setting (the ◇ buttons), including the mapping amounts.
- **Turning it off is safe.** With stroke sound off nothing is generated or mixed, renders are unchanged, and sound styles stay in their Looks: the Look panel shows them as one row saying stroke sound is off, with a [[ui:Turn on]] button.
- **Presets keep your sound.** Applying a preset keeps the sound file the style had. **Tape Scrub** plays a sound file: if the style has none, it asks for one (and opens the file dialog when the project has no sounds yet).
- **Many lines, many grains:** the most grains started per frame is [[prop:Grains per frame (most)]] in [[ui:Sound effects]]; the quietest are dropped first.

## If it doesn't work
> - **There is no Sound in "Add style…"** — stroke sound is off. Turn it on with [[menu:Animate > Stroke sound (lines make sound)]].
> - **My sound is silent** — check that [[ui:My sound]] has a sound chosen, that the style's **on** box is ticked, and that the Level mapping is not near −1 with a strong input.
> - **The Look shows "Stroke sound is off"** — the file has sound styles but the feature is off in this project. Click [[ui:Turn on]].

## Related
- [Looks: how strokes are drawn](looks.md)
- [Drive a drawing with sound](audio-driven.md)
- [Pressure and width](pressure-and-width.md)
