# Build brief (read this first)

You are one of several agents building **Particle Drawing**, a web-based 3D vector drawing and animation tool.
The owner is away. Make the best decision you can and keep moving; record non-obvious decisions in `docs/DECISIONS.md` (append, one short entry each).

## The spec
`plan/index.html` is the full specification (large, ~200 KB). Do not read it whole. Each feature is a `<section id="...">`;
grep for the section id and read that section. Section ids:
overview, tvpaint, workspace, brush, smear, curves, symmetry, looks, particles, ribbons, frames, drawon, echo, keys,
outliner, forces, space, cameras, depth, export, forge, format, arch, roadmap, extras, questions.
Where the spec gives formulas, data shapes, defaults or names, follow them. Where it is silent, choose and note it.

## Stack (decided)
- TypeScript (strict), Vite, one package at the repo root (no workspaces). Node 24, npm.
- Graphics: WebGPU, WGSL, written directly against the API with a thin in-house layer. No three.js. gl-matrix for maths.
- Interface: React + Zustand. Timeline/curve editors draw on canvas.
- Tests: Vitest for model and maths. Keep them fast.

## Folder boundaries (hard rule)
```
src/core/     document model, ids, commands (undo/redo), property registry, schema, serialisation   (no DOM, no GPU)
src/curves/   bezier, nurbs, fitting, resampling, arc-length, 1D channel curves, keyframe evaluator   (pure maths)
src/engine/   evaluate scene at time t, curve bake, forces, renderers, passes, renderFrame()          (GPU, no React)
src/editor/   React panels, tools, gizmos, timeline, input
src/io/       project file package, import/export, sequence and video writers
src/forge-node/  LiteGraph node wrapping the engine
```
`core`, `curves`, `engine` must never import from `editor`. Evaluation is a pure function of (document, time).
All document changes go through commands so undo works. All randomness is a hash of ids + frame (deterministic).

## Working with other agents in the same checkout
- Other agents may be editing other folders at the same time. Touch only the files your task names, plus files you create.
- If you must change a shared file (package.json, a registry, App layout), make the smallest additive edit, and re-read the
  file immediately before editing it.
- Extension points exist so features do not collide: look in `docs/ARCHITECTURE.md` for how to register tools, panels,
  properties, forces and render styles. Prefer adding a new file that registers itself over editing a central list.

## Commits
- Commit early and often, small steps, each one leaving `npm run typecheck` and `npm test` passing.
- Stage only your own paths: `git add <paths>` (never `git add -A` or `git add .`), then `git commit -m "<area>: <what>"`.
- If git reports an index lock, wait a few seconds and retry. Never force, never rewrite history, never push.
- End every commit message with: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`

## Definition of done for any task
1. `npm run typecheck`, `npm test` and `npm run build` pass.
2. The feature is reachable in the running app (a tool, panel or menu item), not only as library code.
3. Unit tests cover the maths/model parts.
4. `docs/ARCHITECTURE.md` updated if you added an extension point or changed a data shape.
5. Your final report says plainly what works, what is stubbed, what you could not verify (for example anything needing a
   real GPU or tablet), and lists the commits you made.

Do not start dev servers that keep running, and do not leave background processes behind.
