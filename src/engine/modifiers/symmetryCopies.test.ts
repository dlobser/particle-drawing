import { mat4 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import type { PDDocument, Stroke } from '../../core/types';
import { copyCount, copyNeedsParams, copyParamStroke, effectFades, forcesAfterSymmetry, radialSteps, symmetryCopies } from './symmetry.mod';

const stroke = (extra: Record<string, unknown> = {}): Stroke => ({
  id: 's', kind: 'ink', surface: 'surf', look: '', color: [0, 0, 0, 1], seed: 1, channels: {},
  curve: { type: 'bezier', closed: false, count: 0, points: [] }, ...extra,
});

describe('symmetry: fractional counts, per-copy params, forces order', () => {
  it('a fractional radial count adds a fading last copy and closes continuously', () => {
    const r = radialSteps({ type: 'radial', count: 6.25 });
    expect(r.n).toBe(7);
    expect(r.frac).toBeCloseTo(0.25);
    expect(r.step).toBeCloseTo((Math.PI * 2) / 6.25);
    expect(copyCount([{ type: 'radial', count: 6.25 }])).toBe(7);
    expect(effectFades({ type: 'radial', count: 6.25 })).toEqual([1, 1, 1, 1, 1, 1, 0.25]);
    expect(effectFades({ type: 'radial', count: 6 }).every((f) => f === 1)).toBe(true);
    const I = mat4.create();
    const copies = symmetryCopies([{ type: 'radial', count: 3.5 }, { type: 'mirror', across: 'x' }], I, I, () => undefined);
    // 4 radial x 2 mirror = 8 instances, 7 copies; the two from the last radial copy fade
    expect(copies.length).toBe(7);
    expect(copies.filter((c) => c.fade !== undefined).map((c) => c.fade)).toEqual([0.5, 0.5]);
  });

  it('copies with a delay evaluate draw-on keys earlier; fades go through the reveal shape', () => {
    const s = stroke({ reveal: { mode: 'whole', head: 0 } });
    const doc = { tracks: [{ target: 's', path: 'reveal.head', keys: [{ t: 0, v: 0 }, { t: 10, v: 1 }] }] } as unknown as PDDocument;
    const c = Object.assign(new Float32Array(16), { delay: 5 });
    expect(copyNeedsParams(c)).toBe(true);
    const at10 = copyParamStroke(s, c, doc, 10);
    expect((at10.reveal as { head: number }).head).toBeCloseTo(0.5, 1);
    const f = copyParamStroke(stroke(), Object.assign(new Float32Array(16), { fade: 0.3 }), { tracks: [] } as unknown as PDDocument, 0);
    const rv = f.reveal as { mode: string; head: number; shape: { keys: number[][] }; shapeTargets: string[] };
    expect(rv.mode).toBe('whole');
    expect(rv.head).toBe(1);
    expect(rv.shape.keys[0][1]).toBeCloseTo(0.3);
    expect(rv.shapeTargets).toEqual(['opacity']);
    expect(copyNeedsParams(Object.assign(new Float32Array(16), {}))).toBe(false);
  });

  it('forces order flag is read from the whole stack', () => {
    const nodes = (id: string) => (id === 'g' ? ({ id: 'g', type: 'group', name: 'g', parent: null, transform: { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' }, symmetry: [{ type: 'mirror', forces: 'after' }] } as never) : undefined);
    expect(forcesAfterSymmetry(stroke({ symmetry: [{ type: 'mirror' }] }), nodes)).toBe(false);
    expect(forcesAfterSymmetry(stroke({ symmetry: [{ type: 'mirror' }], group: 'g' }), nodes)).toBe(true);
  });
});
