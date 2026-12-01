/**
 * Forces that ride the brush: while drawing, every brush-bound force (follow.stroke = "brush")
 * follows the pen live (engine/forces/follow.ts setLiveBrush), so it pushes existing ink in real
 * time; at pen-up the new stroke gets its own instance of each, bound to its draw-on head, plus a
 * draw-on at the recorded pace so playback repeats the gesture.
 */
import { mat4 } from 'gl-matrix';
import type { Id, Vec3 } from '../../core';
import { setLiveBrush } from '../../engine/forces/follow';
import { transformPoint, transformDir } from '../../engine/scene/xform';
import { registerBrushHook } from '../drawing/brushHooks';
import { currentScene } from '../viewport3d/sceneCache';
import { brushForces, instanceBrushForces } from './commands';

let surface: { id: Id; world: mat4 } | null = null;
let last: Vec3 | null = null;
let dir: Vec3 = [1, 0, 0];

registerBrushHook({
  id: 'forces.brushBind',
  begin(info) {
    last = null;
    dir = [1, 0, 0];
    setLiveBrush(null);
    surface = brushForces().length ? { id: info.surfaceId, world: (currentScene().worldMatrices.get(info.surfaceId) as mat4) ?? mat4.create() } : null;
  },
  sample(s, local) {
    if (!surface) return;
    const p = transformPoint(surface.world, local);
    if (last) {
      const d: Vec3 = [p[0] - last[0], p[1] - last[1], p[2] - last[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      if (l > 1e-3) dir = [d[0] / l, d[1] / l, d[2] / l];
    }
    last = p;
    const n = transformDir(surface.world, [0, 0, 1]);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    setLiveBrush({ pos: p, tangent: dir, normal: [n[0] / nl, n[1] / nl, n[2] / nl], pressure: s.pressure, at: performance.now() });
  },
  finish(stroke, samples) {
    setLiveBrush(null);
    if (!surface) return;
    surface = null;
    instanceBrushForces(stroke, samples);
  },
});
