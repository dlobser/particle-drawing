import { describe, expect, it } from 'vitest';
import '../../core/properties';
import type { Stroke } from '../../core/types';
import { strokeMods } from './math';
import { STROKE_PARAM_FLOATS, packStrokeParams, writeDefaultParams } from './params';

function stroke(extra: Record<string, unknown>): Stroke {
  return { id: 'k1', kind: 'ink', surface: '', look: '', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {}, ...extra };
}
function pack(extra: Record<string, unknown>, length = 100, seconds = 0) {
  const p = new Float32Array(2 * STROKE_PARAM_FLOATS);
  writeDefaultParams(p, 0);
  packStrokeParams(p, 1, stroke(extra), length, seconds);
  return (u: number) => strokeMods(p, 1, u);
}

describe('reveal', () => {
  it('slot 0 defaults are fully visible', () => {
    const p = new Float32Array(STROKE_PARAM_FLOATS);
    writeDefaultParams(p, 0);
    for (const u of [0, 0.3, 1]) expect(strokeMods(p, 0, u).alpha).toBe(1);
  });

  it('whole mode reveals 0..head', () => {
    const m = pack({ reveal: { mode: 'whole', head: 0.5, tailFade: 0 } });
    expect(m(0).alpha).toBe(1);
    expect(m(0.49).alpha).toBe(1);
    expect(m(0.51).alpha).toBe(0);
  });

  it('head 0 hides the line', () => {
    const m = pack({ reveal: { mode: 'whole', head: 0, tailFade: 0 } });
    expect(m(0).alpha).toBe(0);
  });

  it('segment: fully on at head = 1, leaves only as head goes to 1 + segLength', () => {
    const at = (head: number) => pack({ reveal: { mode: 'segment', head, segLength: 0.3, tailFade: 0 } });
    const h1 = at(1);
    expect(h1(0.69).alpha).toBe(0);
    expect(h1(0.71).alpha).toBe(1);
    expect(h1(1).alpha).toBe(1);
    const h12 = at(1.2);
    expect(h12(0.89).alpha).toBe(0);
    expect(h12(0.91).alpha).toBe(1);
    const gone = at(1.3);
    expect(gone(0.999).alpha).toBe(0);
    expect(gone(1).alpha).toBe(0);
    const mid = at(0.5);
    expect(mid(0.19).alpha).toBe(0);
    expect(mid(0.25).alpha).toBe(1);
    expect(mid(0.51).alpha).toBe(0);
  });

  it('reverse tests 1 - u', () => {
    const m = pack({ reveal: { mode: 'whole', head: 0.25, direction: 'reverse', tailFade: 0 } });
    expect(m(0.9).alpha).toBe(1);
    expect(m(0.5).alpha).toBe(0);
  });

  it('fromCenter grows outward from the centre, toCenter inward', () => {
    const f = pack({ reveal: { mode: 'whole', head: 0.5, direction: 'fromCenter', center: 0.5, tailFade: 0 } });
    expect(f(0.5).alpha).toBe(1);
    expect(f(0.3).alpha).toBe(1);
    expect(f(0.7).alpha).toBe(1);
    expect(f(0.1).alpha).toBe(0);
    const t = pack({ reveal: { mode: 'whole', head: 0.5, direction: 'toCenter', center: 0.5, tailFade: 0 } });
    expect(t(0.05).alpha).toBe(1);
    expect(t(0.5).alpha).toBe(0);
  });

  it('shape multiplies width from tail (0) to head (1)', () => {
    const shape = { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] };
    const m = pack({ reveal: { mode: 'segment', head: 0.8, segLength: 0.4, shape, tailFade: 0 } });
    expect(m(0.8).width).toBeCloseTo(1, 2);
    expect(m(0.6).width).toBeCloseTo(0.5, 2);
    expect(m(0.41).width).toBeLessThan(0.1);
    expect(m(0.6).opacity).toBe(1); // only width is targeted by default
  });

  it('whole mode keeps normal width further than shapeLength behind the head', () => {
    const shape = { keys: [[0, 0.2, 0, 0], [1, 2, 0, 0]] };
    const m = pack({ reveal: { mode: 'whole', head: 0.8, shapeLength: 0.2, shape, shapeTargets: 'width opacity', tailFade: 0 } });
    expect(m(0.3).width).toBe(1);
    expect(m(0.8).width).toBeCloseTo(2, 2);
    expect(m(0.8).opacity).toBeCloseTo(2, 2);
  });

  it('tail fade softens the inner ends only', () => {
    const m = pack({ reveal: { mode: 'whole', head: 0.5, tailFade: 0.1 } });
    expect(m(0.45).alpha).toBeCloseTo(0.5, 3);
    expect(m(0).alpha).toBe(1);
  });

  it('absolute lengths convert to normalised', () => {
    const m = pack({ reveal: { mode: 'segment', head: 1, segLength: 30, absolute: true, tailFade: 0 } }, 100);
    expect(m(0.69).alpha).toBe(0);
    expect(m(0.71).alpha).toBe(1);
  });
});

describe('dashes', () => {
  it('follows the spec formula', () => {
    const m = pack({ dash: { enabled: true, length: 40, gap: 20, offset: 0 } }, 600);
    // u * 600 = s; period 60, on for phase < 2/3
    expect(m(10 / 600).alpha).toBe(1);
    expect(m(39 / 600).alpha).toBe(1);
    expect(m(41 / 600).alpha).toBe(0);
    expect(m(61 / 600).alpha).toBe(1);
  });
  it('offset (and speed x time) moves the dashes', () => {
    const m = pack({ dash: { enabled: true, length: 40, gap: 20, offset: 10 } }, 600);
    expect(m(45 / 600).alpha).toBe(1); // s = 35
    expect(m(55 / 600).alpha).toBe(0); // s = 45
    const sp = pack({ dash: { enabled: true, length: 40, gap: 20, speed: 10 } }, 600, 1);
    expect(sp(45 / 600).alpha).toBe(1);
  });
  it('count fits N dashes', () => {
    const m = pack({ dash: { enabled: true, length: 1, gap: 1, count: 4 } }, 400);
    // period 100, on for first half
    expect(m(0.1).alpha).toBe(1);
    expect(m(0.3).alpha).toBe(1);
    expect(m(0.4).alpha).toBe(0);
  });
  it('pattern cycles dash-length multipliers', () => {
    const m = pack({ dash: { enabled: true, length: 20, gap: 10, pattern: '2 1' } }, 1000);
    // cycle: 40 on, 10 off, 20 on, 10 off = 80
    expect(m(35 / 1000).alpha).toBe(1);
    expect(m(45 / 1000).alpha).toBe(0);
    expect(m(55 / 1000).alpha).toBe(1);
    expect(m(75 / 1000).alpha).toBe(0);
    expect(m(85 / 1000).alpha).toBe(1);
  });
  it('dash shape uses k inside each dash', () => {
    const shape = { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] };
    const m = pack({ dash: { enabled: true, length: 40, gap: 20, shape } }, 600);
    expect(m(20 / 600).width).toBeCloseTo(0.5, 1);
  });
  it('combines with reveal', () => {
    const m = pack({ reveal: { mode: 'whole', head: 0.5, tailFade: 0 }, dash: { enabled: true, length: 40, gap: 20 } }, 600);
    expect(m(10 / 600).alpha).toBe(1);
    expect(m(50 / 600).alpha).toBe(0);
    expect(m(370 / 600).alpha).toBe(0); // dash on, but not revealed
  });
  it('jitter is deterministic', () => {
    const a = pack({ dash: { enabled: true, length: 40, gap: 20, jitter: 0.8, seed: 3 } }, 600);
    const b = pack({ dash: { enabled: true, length: 40, gap: 20, jitter: 0.8, seed: 3 } }, 600);
    for (let u = 0; u < 1; u += 0.01) expect(a(u).alpha).toBe(b(u).alpha);
  });
});
