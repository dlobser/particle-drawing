import { describe, expect, it } from 'vitest';
import { evaluateCurve1D, type Curve1D } from '../../curves/curve1d';
import { flipCurve1D, invertCurve1D, offsetCurve1D, replaceSection, scaleCurve1D, smoothCurve1D } from './lineCurves';

const c: Curve1D = { keys: [[0, 2], [0.5, 10], [1, 4]] };

describe('line curve ops', () => {
  it('scale / offset / flip / invert', () => {
    expect(evaluateCurve1D(scaleCurve1D(c, 2), 0.5)).toBeCloseTo(20, 6);
    expect(evaluateCurve1D(offsetCurve1D(c, 1), 0)).toBeCloseTo(3, 6);
    expect(evaluateCurve1D(flipCurve1D(c), 0)).toBeCloseTo(4, 6);
    expect(evaluateCurve1D(invertCurve1D(c), 0.5)).toBeCloseTo(2, 6);
  });
  it('smooth lowers the peak', () => {
    const s = smoothCurve1D({ keys: [[0, 0], [0.5, 10, 0, 0], [0.51, 0], [1, 0]], interp: 'linear' }, 1, 5);
    expect(evaluateCurve1D(s, 0.5)).toBeLessThan(10);
  });
  it('freehand replaces only the drawn section', () => {
    const r = replaceSection(c, [[0.6, 1], [0.7, 1], [0.8, 1]], 8);
    expect(evaluateCurve1D(r, 0.7)).toBeCloseTo(1, 3);
    expect(evaluateCurve1D(r, 0)).toBeCloseTo(2, 6);
    expect(evaluateCurve1D(r, 0.5)).toBeCloseTo(10, 6);
  });
});

describe('re-run dynamics offset layer', () => {
  it('keeps hand edits as an offset on the regenerated curve', async () => {
    const { rerunWithOffsets, markManualEdit } = await import('./lineCurves');
    const { evaluateCurve1D } = await import('../../curves/curve1d');
    const gen0 = { width: { keys: [[0, 10], [1, 10]] as [number, number][] } };
    const stroke = { channels: gen0 };
    const edited: { channels: Record<string, { keys: [number, number][] }>; dynamicsBase?: unknown } = markManualEdit(stroke as never, { channels: { width: { keys: [[0, 15], [1, 15]] as [number, number][] } } });
    expect(edited.dynamicsBase).toBeTruthy();
    const gen1 = { width: { keys: [[0, 20], [1, 30]] as [number, number][] } };
    const r = rerunWithOffsets(edited.channels, edited.dynamicsBase as never, gen1);
    expect(r.kept).toEqual(['width']);
    expect(evaluateCurve1D(r.channels.width, 0)).toBeCloseTo(25, 0);
    expect(evaluateCurve1D(r.channels.width, 1)).toBeCloseTo(35, 0);
    const plain = rerunWithOffsets(gen0, undefined, gen1);
    expect(plain.channels.width).toBe(gen1.width);
    expect(plain.base).toBeUndefined();
  });
});
