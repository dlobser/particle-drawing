import { mat4, vec3 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import type { Stroke } from '../../core/types';
import { copyCount, effectMatrices, symmetryCopies, symmetryStack, type SymmetryEffect } from './symmetry.mod';

const apply = (m: mat4, p: [number, number, number]) => Array.from(vec3.transformMat4(vec3.create(), p, m)).map((v) => Math.round(v * 1e6) / 1e6 + 0);

describe('symmetry effects', () => {
  it('mirror x / xy counts and reflections', () => {
    expect(effectMatrices({ type: 'mirror', across: 'x' })).toHaveLength(2);
    expect(apply(effectMatrices({ type: 'mirror', across: 'x' })[1], [3, 4, 0])).toEqual([-3, 4, 0]);
    expect(effectMatrices({ type: 'mirror', across: 'xy' })).toHaveLength(4);
    const p = effectMatrices({ type: 'mirror', across: 'plane', plane: { normal: [0, 1, 0] } })[1];
    expect(apply(p, [3, 4, 5])).toEqual([3, -4, 5]);
  });

  it('radial rotates about the axis; arc makes a fan; mirrorEach alternates', () => {
    const r = effectMatrices({ type: 'radial', count: 4 });
    expect(apply(r[1], [10, 0, 0])).toEqual([0, 10, 0]);
    const fan = effectMatrices({ type: 'radial', count: 3, arc: 90 });
    expect(apply(fan[2], [10, 0, 0])).toEqual([0, 10, 0]);
    const rx = effectMatrices({ type: 'radial', count: 4, axis: 'x' });
    expect(apply(rx[1], [0, 10, 0])).toEqual([0, 0, 10]);
    const me = effectMatrices({ type: 'radial', count: 4, mirrorEach: true });
    expect(mat4.determinant(me[1])).toBeCloseTo(-1, 9);
    expect(mat4.determinant(me[2])).toBeCloseTo(1, 9);
  });

  it('stacking multiplies copies: mirror xy then radial 12 = 48', () => {
    const fx: SymmetryEffect[] = [{ type: 'mirror', across: 'xy' }, { type: 'radial', count: 12 }];
    expect(copyCount(fx)).toBe(48);
    const copies = symmetryCopies(fx, mat4.create(), mat4.create(), () => undefined);
    expect(copies).toHaveLength(47);
  });

  it('frames move the centre; copies are in stroke-local space', () => {
    const frame = mat4.fromTranslation(mat4.create(), [100, 0, 0]);
    const surface = mat4.fromTranslation(mat4.create(), [0, 0, 50]);
    const [c] = symmetryCopies([{ type: 'mirror', across: 'x', frame: 'f' }], surface, surface, (id) => (id === 'f' ? frame : undefined));
    // local (90,0,0) -> world (90,0,50) -> mirrored about x=100 -> (110,0,50) -> local (110,0,0)
    expect(apply(c, [90, 0, 0])).toEqual([110, 0, 0]);
  });

  it('disabled effects and the 4096 limit', () => {
    expect(copyCount([{ type: 'radial', count: 12, enabled: false }])).toBe(1);
    const big: SymmetryEffect[] = [{ type: 'radial', count: 128 }, { type: 'radial', count: 128, axis: 'x' }];
    expect(copyCount(big)).toBe(16384);
    expect(symmetryCopies(big, mat4.create(), mat4.create(), () => undefined).length).toBeLessThanOrEqual(4095);
  });

  it('group stacks apply after the stroke stack', () => {
    const s = { id: 'k', symmetry: [{ type: 'mirror', across: 'x' }], group: 'g1' } as unknown as Stroke;
    const nodes = {
      g1: { id: 'g1', type: 'group', parent: 'g2', symmetry: [{ type: 'radial', count: 3 }] },
      g2: { id: 'g2', type: 'group', parent: null, symmetry: [{ type: 'mirror', across: 'y' }] },
    } as unknown as Record<string, never>;
    const st = symmetryStack(s, (id) => nodes[id]);
    expect(st.map((e) => e.type)).toEqual(['mirror', 'radial', 'mirror']);
    expect(copyCount(st)).toBe(12);
  });

  it('variation: per-copy seeds', () => {
    const c = symmetryCopies([{ type: 'radial', count: 3, variation: { seed: true, delay: 2 } }], mat4.create(), mat4.create(), () => undefined);
    expect(c[0].seedOffset).not.toBe(c[1].seedOffset);
    expect(c[1].delay).toBe(4);
  });
});
