# Depth planes, fog and focus blur

Make three drawing planes at different distances from the render camera, draw on each, then add fog, depth colour and particle focus (depth of field). You will also learn what the focus distance is measured in, so the blur lands where you expect.

**Workspace:** [[ws:Draw]] · **Time:** ~15 min

## Steps

### Make the planes

1. Start in [[ws:Draw]] with a new project ([[menu:File > New]]). The render camera looks at the surface named "Home Plane", about 1575 units away in a default 1920 x 1080 project. One unit is one pixel on the Home Plane.
2. Open the [[panel:Space]] tab in the right dock (it is in every workspace). Under [[panel:Space > Active surface]], [[panel:Space > Draw on]] shows the surface your pen draws on.
3. Draw a few strokes on the Home Plane with the [[tool:Brush]] ([[key:B]]). These are your near layer.
4. Choose [[menu:Scene > New plane surface]] (or the [[panel:Space > Plane]] button, shown as "+ Plane"). The new plane passes through the scene origin and faces the render camera, so at first it sits exactly on the Home Plane. It becomes the active surface at once.
   *You should see:* [[panel:Space > Draw on]] now shows the new plane, and the [[panel:Space > Depth]] row appears.
5. Check that [[panel:Space > Keep size]] is ticked (it is by default). Type 3075 in [[panel:Space > Depth]] and press Enter, or drag the slider under it.
   *You should see:* nothing seems to change in the render view. The plane moved 1500 units further away and was scaled up by the same ratio, so it still fills the frame.
6. Draw on the new plane. Your strokes look the same size on screen as the ones on the Home Plane.
7. Repeat steps 4 to 6 for a third plane with [[panel:Space > Depth]] set to 5075.
8. To check the planes are really apart, press [[key:Alt+2]] ([[menu:View > Layout: split render / work]]) and orbit the work view with Alt + left-drag. Press [[key:Alt+1]] to go back to the render view.

### Add fog and depth colour

9. Open the [[panel:Depth]] tab (in [[ws:Draw]], [[ws:Edit]], [[ws:Animate]] and [[ws:Render]]). Tick [[panel:Depth > Depth effects]] at the top, or use [[menu:Render > Depth effects on / off]]. Nothing changes yet: this is the master switch.
10. Look at [[prop:Near]] (default 1000 units) and [[prop:Far]] (default 4000 units). These set the depth ramp: at Near the effects are 0, at Far they are full. With [[prop:Measure]] on [[ui:Along view axis]], depth is measured straight ahead of the render camera.
11. Tick [[panel:Depth > Fog]]. Set [[prop:Fog colour]] to your background colour.
    *You should see:* the plane at 3075 is partly fogged, the plane at 5075 (past Far) is fully fogged, the Home Plane (1575) only a little.
12. Tick [[panel:Depth > Depth colour]] for a tint instead of (or as well as) fog. [[prop:Far tint]], [[prop:Tint amount]] and the "(far)" settings such as [[prop:Saturation (far)]] act at the far end of the ramp.

### Add particle focus (depth of field)

13. Choose [[menu:Render > Particle focus on / off]] (it also switches on Depth effects), or tick [[panel:Depth > Particle focus]].
14. Leave [[prop:Focus distance]] in the Depth panel at 0. 0 means "use the render camera's own [[panel:Cameras > Focus distance]]", which in a new project is the Home Plane distance (about 1575).
    *You should see:* the Home Plane stays sharp. The plane at 3075 is softer and the one at 5075 softer still.
15. To make the middle plane sharp, select it, read its [[panel:Space > Depth]] (3075) and type that number into the Depth panel's [[prop:Focus distance]].
    *You should see:* the middle plane is sharp, the near and far planes are soft.
16. Tune the blur: [[prop:Aperture]] (default 12) is the spread on the far side, [[prop:Aperture (near side)]] (default 12) in front of the sharp plane, [[prop:Focus range]] (default 50 units) is the band that stays fully sharp, [[prop:Falloff]] (default 800 units) is how far from the sharp plane the blur reaches its full Aperture amount, and [[prop:Max spread]] (default 200) caps it.

## Why it works / what to know

- **Units.** Every distance here is in scene units, the same units as [[panel:Space > Depth]]. In a default project 1 unit = 1 pixel on the Home Plane, and the Home Plane is about 1575 units from the camera. Focus distance is not in metres, millimetres or 0 to 1.
- **Focus distance vs a surface's Depth.** The Depth panel's [[prop:Focus distance]] is the distance from the render camera to the sharp plane, measured straight along the camera's view direction. [[panel:Space > Depth]] is the distance from the camera to the surface's centre. For a plane made with [[menu:Scene > New plane surface]] in front of a camera looking at the origin, the two numbers match. If you have moved the plane sideways, or the camera is not looking at its centre, they can differ a little.
- **Which camera the Depth row measures from.** The Space panel measures from the render camera, except when the pointer was last over the work view in split or work layout: then it measures from the work camera. Focus, fog and colour always use the render camera. Hover the render view before you read a Depth value to copy into Focus distance.
- **Spread is in pixels.** Aperture moves dots by about that many pixels at full blur, the same on near and far planes (the reference is the camera's distance to the scene origin). Past Falloff the blur keeps growing until [[prop:Max spread]].
- **Why a line on a blurred plane looks the same width everywhere.** A plane that faces the camera is at one distance from the sharp plane, so every part of the line gets the same blur. Focus blur scatters dots; it does not make them bigger unless you raise [[prop:Dot size growth]] (default 0). Lines whose Look has no particle style (a line or ribbon Look) cannot scatter: out of focus they only get fainter, never wider. And with [[panel:Space > Width]] on [[ui:Screen (same look at any depth)]] (the default), the brush width you draw with is the same on screen at any depth. To see blur change along a line, tilt the plane with the [[tool:Rotate]] tool so it runs away from the camera.
- **Opt-outs.** Under the Depth panel's settings, the active Look's [[prop:Depth effects]] and [[prop:Focus multiplier]] and the active layer's [[prop:Depth effects]] let you leave some strokes untouched or blur them more or less.
- The camera's own [[panel:Cameras > Aperture]] value is not used by Particle focus. Use the Depth panel's [[prop:Aperture]].
- [[panel:Depth > Save depth image]] downloads the current frame's depth (near = white) as a PNG.
- Fog and depth colour on planes at 1575 / 3075 / 5075 and focus blur were checked in the app by pixel readback, not by eye on a real project.

## If it doesn't work

> - **Everything disappears or turns to faint haze when focus is on** — [[prop:Focus distance]] is a distance in scene units from the render camera. A small number such as 5 or 1 (thinking in metres or 0 to 1) puts the sharp plane right in front of the lens, so every surface is far out of focus: particle Looks scatter up to [[prop:Max spread]] pixels and line Looks fade almost to nothing. Set Focus distance to 0 (use the camera's) or to the [[panel:Space > Depth]] of the plane you want sharp. Lower [[prop:Aperture]] or [[prop:Max spread]] if it is still too strong.
> - **Fog or focus does nothing** — [[panel:Depth > Depth effects]] is off, or the stroke's Look or layer has [[prop:Depth effects]] unticked. Tick them.
> - **All planes look equally fogged** — they are all before [[prop:Near]] or all past [[prop:Far]]. Set Near and Far around your plane depths (for example 1500 and 5000).
> - **The new plane is not where I set it** — the Depth number was read from the work camera. Hover the render view and type the Depth again.
> - **The plane grew huge when I moved it back** — [[panel:Space > Keep size]] scales the plane with distance so it looks the same through the camera. Untick it to move without scaling.

## Related

- [Cameras](cameras.md)
- [Pressure and width](pressure-and-width.md)
- [Looks](looks.md)
- [Panels reference](../reference/panels.md#panel-depth)
- [Space panel](../reference/panels.md#panel-space)
- [Troubleshooting](../troubleshooting.md)
