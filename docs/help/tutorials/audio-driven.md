# Drive a drawing with sound

You will bring a sound file onto the timeline, cut and place it, mark beats by tapping, and make a stroke's width pump with the music. At the end you bake the result to ordinary keys and export the mixed sound.

**Workspace:** [[ws:Animate]] · **Time:** ~15 min

## Steps

### Bring in the sound
1. In the bottom dock, open the [[panel:Timeline]] and click its [[panel:Timeline > Audio]] tab. [[menu:Animate > Audio timeline]] does the same.
2. Use [[menu:Animate > Import audio…]], or click the `♪+` button at the left of the Audio tab, and pick a WAV, MP3 or OGG file. You can also drag sound files from your computer onto the Audio tab: onto a track to add a clip there, below the tracks for a new track.
   *You should see:* a new track named after the file, with one clip covering the whole sound. The clip starts at frame 0 (or where you dropped it).
3. The track name at the left is what formulas use, so give it a short name now: click the name and type, for example, `drums`.

### Place and cut the clip
4. Drag the middle of a clip to move it in time (or onto another track). Drag its left or right edge to trim it. Hold Alt and drag the middle to slide the sound inside the clip without moving the clip.
5. Click a clip to select it. Its settings appear in the bar above the tracks: [[ui:Gain]], [[ui:Fade in]], [[ui:Fade out]] (seconds) and [[ui:Start]] (frame). You can also drag the small yellow squares at the top corners of a selected clip to set the fades.
6. To cut a clip, put the playhead where you want the cut and click [[ui:Split]] (or [[menu:Animate > Split audio clips at playhead]]). [[ui:Dup]] copies the selected clips, [[ui:Del]] deletes them. With [[ui:Snap]] on, clip edges snap to frames, markers, other clips and the playhead.
7. Each track has [[ui:M]] (mute), [[ui:S]] (solo), a `≋` button and [[ui:Vol]] (volume, keyable with its own ◇ button).

### Mark the beats
8. Press [[key:Alt+P]] to play, and tap [[key:Shift+M]] on each beat ([[menu:Animate > Tap marker (in time with playback)]], or the [[ui:Tap ◆]] button).
   *You should see:* a marker on the time ruler at each tap. Tapped markers are all named "beat". Use [[menu:Animate > Add marker…]] for a marker with your own name.

### See what the app hears
9. Click the `≋` button on the track.
   *You should see:* six lanes under the track: Level, Low, Mid, High, Band and Beat, each a line from 0 to 1 (Beat shows bars at detected beats). The small fields on each lane are attack, release, gain and threshold (hover to see which is which); on the Band lane they set its low and high frequency in Hz.

### Make the width pump
10. Draw or select a stroke ([[tool:Select stroke]], [[key:V@maya]]). In the [[panel:Inspector]], find [[prop:Width ×]] in the "Channel multipliers" group.
11. Right-click its key button (◇) and choose [[ui:Audio]] under [[ui:Add driver]].
    *You should see:* the key button turns into `ƒ`, and the right dock shows the [[panel:Drivers]] tab with an Audio card. [[panel:Drivers > Track]] is the first audio track, [[panel:Drivers > Signal]] is Level, [[panel:Drivers > Mode]] is `add` and [[panel:Drivers > Amount]] is 1.
12. Set [[panel:Drivers > Track]] to `drums` and [[panel:Drivers > Signal]] to Low. Play.
    *You should see:* the stroke gets up to twice as wide when the bass is loud (1 + the signal, which runs from 0 to 1).
13. Adjust on the card: [[panel:Drivers > Range out]] sets the size of the effect (0 and 0.5 for a gentler pump), [[panel:Drivers > Delay]] shifts it by frames, and the [[panel:Drivers > Response]] curve reshapes it.

### Bake and export
14. When you like it, click [[panel:Drivers > Bake to keys]] (or right-click the key button and choose [[ui:Bake to keys]]).
    *You should see:* one key per frame over the in/out range (or the whole project, or the [[panel:Drivers > Frames]] you typed), and the driver is gone. The stroke no longer needs the sound. [[key:Ctrl+Z]] brings the driver back.
15. To hear the mix outside the app, use [[menu:Render > Mix audio to WAV]]. It downloads `mix.wav` of the in/out range (or the whole project), with mute and solo applied.

## Other ways to connect sound

- **Type a formula.** In any keyable number field, type `= value * (1 + audio("drums", "low"))` and press Enter. See [Expressions](../reference/expressions.md) for all signals.
- **Drag a lane.** With the lanes shown (step 9), drag a lane name such as Level from the Audio tab onto a property's name in the [[panel:Inspector]]. That adds an Audio driver for that signal.
- **Link two properties.** Drag one property's name onto another: the one you drop on follows the one you dragged (a Link driver). Its card has [[panel:Drivers > Range in]], [[panel:Drivers > Range out]], [[panel:Drivers > Delay]] and a [[panel:Drivers > Response]] curve.
- **Draw with sound.** In the [[panel:Brush]] panel's dynamics grid, the "Aud" column lays a stretch of a track along each new stroke; pick it, then click [[panel:Brush > Use this sound]].
- **Several drivers on one value.** The [[panel:Drivers]] panel lists the stack top to bottom in the order they apply. Use the arrows to reorder, the checkbox to switch one off, `✕` to remove it.

## Why it works / what to know
- The signals are worked out from the sound files themselves, not from what your speakers play, one value per frame. So the result is exact and repeats when you scrub back and forth or render, at any playback speed.
- Each signal is scaled so its loudest moment is 1. Low is below 200 Hz, Mid 200 to 2000 Hz, High above 2000 Hz; Band is your own range; Beat is 1 on detected beats.
- Clip gain and fades change the signal; track volume and mute do not.
- Renaming the track later does not break formulas: they store the track itself, not its name.
- Checked in the app (per the build notes): a WAV dropped on the Audio tab, width driven by the level, a typed `audio()` formula, a Link made by dragging labels, split at playhead, tap marker and bake to keys, with undo.
- Not verified: the look of the Audio tab (waveforms, fade handles, signal lanes), the [[panel:Drivers]] panel layout, sound while scrubbing, the [[menu:Render > Mix audio to WAV]] download, audio in an exported MP4.
- Partial: there is no spectrogram view; a driven property shows in the Curves tab only when it also has keys.

## If it doesn't work
> - **The width does not move** — the driver's [[panel:Drivers > Track]] says "(choose)", or the track is still loading. Pick the track on the card.
> - **A typed `audio()` formula stays at the plain value** — the track name in the formula does not match the Audio tab exactly (there is no error for this). Copy the name from the track header.
> - **Red "Loop: …" under two fields** — the two properties follow each other. Remove one of the drivers in the [[panel:Drivers]] panel.
> - **[[menu:Render > Mix audio to WAV]] says there is no audible audio** — every track is muted, or the sound is still decoding. Unmute a track and try again.
> - **Two quick taps leave only one marker** — markers snap to whole frames and a frame holds one marker, so a second tap on the same frame replaces the first. This is expected.

## Related
- [Expressions reference](../reference/expressions.md)
- [Ripple a width along a line](expression-ripple.md)
- [Frame by frame with onion skin](frame-by-frame-onion-skin.md)
- [Render a sequence or video](render-sequence-and-video.md)
