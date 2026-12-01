/**
 * "Bake echoes to strokes": the geometry of a stroke's echo copies at one time, as polylines in the
 * source stroke's surface space with per-point width / opacity, ready to become real strokes.
 */
import { mat4 } from 'gl-matrix';
import type { Id, PDDocument } from '../../core/types';
import { BakeCache } from '../bake/cache';
import { SAMPLE_FLOATS, S_OPACITY, S_POS, S_WIDTH } from '../bake/layout';
import { evaluateScene } from '../evaluate';
import '../modifiers';

export interface BakedCopy {
  index: number;
  /** xyz in the source stroke's surface-local space. */
  points: [number, number, number][];
  widths: number[];
  opacities: number[];
  seed: number;
}

export function bakeEchoCopies(doc: PDDocument, strokeId: Id, time: number): BakedCopy[] {
  const scene = evaluateScene(doc, time);
  const src = doc.strokes.find((s) => s.id === strokeId);
  if (!src) return [];
  const surfaceWorld = (scene.worldMatrices.get(src.surface) ?? mat4.create()) as mat4;
  const toSurface = mat4.invert(mat4.create(), surfaceWorld) ?? mat4.create();
  const cache = new BakeCache();
  const ctx = { doc, scene, time, frame: scene.frame };
  const out: BakedCopy[] = [];
  for (const es of scene.strokes) {
    const info = es.stroke.__echo as { source?: Id; index?: number } | undefined;
    if (info?.source !== strokeId) continue;
    const b = cache.get(es, ctx).baked;
    const M = mat4.multiply(mat4.create(), toSurface, es.model as mat4);
    const points: [number, number, number][] = [], widths: number[] = [], opacities: number[] = [];
    const step = Math.max(1, Math.floor(b.count / 256));
    for (let i = 0; i < b.count; i += step) {
      const o = i * SAMPLE_FLOATS;
      const x = b.data[o + S_POS], y = b.data[o + S_POS + 1], z = b.data[o + S_POS + 2];
      points.push([M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]]);
      widths.push(b.data[o + S_WIDTH]);
      opacities.push(b.data[o + S_OPACITY]);
    }
    out.push({ index: info.index ?? out.length + 1, points, widths, opacities, seed: es.stroke.seed });
  }
  return out;
}
