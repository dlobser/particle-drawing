# Decisions

Non-obvious choices, one short entry each. Append; do not rewrite.

1. **Mutable document + revision counter.** Commands mutate the plain-data document in place and the
   DocStore bumps `revision` and emits touched ids. Immutable copies would cost too much at 100k strokes.
   React re-renders by subscribing to `revision`.
2. **Time is in frames** for `renderFrame(time)` and track keys (`t: 24` = frame 24). Fractional
   frames are allowed for sub-frame sampling.
3. **Inline arrays in v1 files.** `curve.points` and `raw.data` are inline number arrays (the spec's
   "single .json" variant). The binary `buffers/` package (zip) is a later io format; the in-memory
   model will keep inline arrays and the packager converts.
4. **Drawings have ids** (spec example omits them) so commands can address them.
5. **Channel curves store final values** (width in units, opacity 0..1...). Width and opacity are
   always stored; other channels only when a dynamics cell drives them, else they read as neutral.
6. **Side vector points right of travel** (`tangent x normal`); profile x = 0 (v = -1) is the left edge.
7. **Storage buffer instead of a float texture atlas** for baked samples: 6 x vec4 per sample, linear
   interpolation done in WGSL. Simpler allocation, no row packing.
8. **Particle instance -> stroke lookup by binary search** over per-stroke `first` offsets in the
   vertex shader (no per-dot buffer at all). One instanced draw per run of same-blend strokes per layer.
9. **Dot spacing instead of N in the shader**: `s = (i + r.x) x spacing`. Finished strokes use
   `spacing = length / N`; the live stroke uses a fixed spacing from the brush base width so dots do
   not slide while drawing. A small density difference between live and committed stroke is accepted.
10. **Profile curves map x 0..1 across the width to v = 2x - 1**; empty profile reference = even.
    Built-in preset names ("centre", "edges"...) also resolve as profile ids in the LUT atlas.
11. **Grain noise is value noise** (hash lattice, smoothstep) rather than simplex: cheaper, deterministic,
    good enough for grain. `amount` multiplies scatter; with scatter 0 only boil re-roll is visible.
12. **Style draw order**: per layer, each render style draws its strokes in stroke order, styles in
    registry order (line before particles). True per-stroke interleaving of stacked styles is not done yet.
13. **Camera**: 24 mm sensor height for focal length -> vertical FOV. Default render camera distance is
    computed so 1 unit = 1 frame px at the home plane (spec example used 2000; we compute 1575 for 35 mm/1080p).
14. **No depth buffer yet.** Everything is 2D-ordered (layers, then strokes) with premultiplied blending.
15. **Brush settings are editor preferences** (localStorage), not document data, so changing them is not
    an undo step.
16. **Pen-up processing runs on the main thread** (fit + channel curves); it is a few ms for normal
    strokes. Moving it to a worker is a later optimisation.
17. **Commit trailer** follows docs/BUILD_BRIEF.md ("Claude Fable 5.2").
