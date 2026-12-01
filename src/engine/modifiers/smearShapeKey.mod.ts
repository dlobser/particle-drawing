/**
 * Shape keys written by "Bake smear" (spec "smear", Bake): `stroke.shapeKeys = [{ id, name,
 * positions: number[] (xyz, stroke-local, evenly spaced in u), colors?: number[] (rgb), blend }]`.
 * In the bake stage each key blends the baked samples toward its shape (and colour) by `blend`
 * (keyable: `shapeKeys.<i>.blend`, keyed by the bake to follow the smear's head).
 */
import type { Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_COLOR, S_POS, type BakedStroke } from '../bake/layout';
import { rebuildFrames } from './force.mod';
import { registerModifier } from './registry';

export interface ShapeKey {
  id: string;
  name?: string;
  positions: number[];
  colors?: number[];
  blend: number;
}

const keysOf = (s: Stroke): ShapeKey[] => (Array.isArray(s.shapeKeys) ? (s.shapeKeys as ShapeKey[]) : []);

/** Blend baked samples toward shape keys (pure; exported for tests). */
export function applyShapeKeys(baked: BakedStroke, keys: ShapeKey[]): boolean {
  let moved = false;
  const d = baked.data, n = baked.count;
  for (const k of keys) {
    const b = Math.max(0, Math.min(1, Number(k.blend) || 0));
    const m = Math.floor((k.positions?.length ?? 0) / 3);
    if (b <= 0 || m < 2) continue;
    moved = true;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 0;
      const f = u * (m - 1);
      const j = Math.min(m - 2, Math.floor(f));
      const t = f - j;
      const o = i * SAMPLE_FLOATS;
      for (let c = 0; c < 3; c++) {
        const p = k.positions[j * 3 + c] + (k.positions[(j + 1) * 3 + c] - k.positions[j * 3 + c]) * t;
        d[o + S_POS + c] += (p - d[o + S_POS + c]) * b;
        if (k.colors && k.colors.length >= m * 3) {
          const q = k.colors[j * 3 + c] + (k.colors[(j + 1) * 3 + c] - k.colors[j * 3 + c]) * t;
          d[o + S_COLOR + c] += (q - d[o + S_COLOR + c]) * b;
        }
      }
    }
  }
  return moved;
}

registerModifier({
  id: 'smearShapeKey',
  label: 'Shape keys',
  order: 4,
  appliesTo: (stroke) => keysOf(stroke).some((k) => Number(k.blend) > 0),
  displace(baked, stroke) {
    if (applyShapeKeys(baked, keysOf(stroke))) rebuildFrames(baked);
  },
});
