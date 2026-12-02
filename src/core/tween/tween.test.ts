import { describe, expect, it } from 'vitest';
import { pathFromPolyline } from '../../curves/bezier';
import { evaluateCurve1D } from '../../curves/curve1d';
import type { Vec3 } from '../../curves/vec3';
import type { Drawing, Layer, Stroke } from '../types';
import { blendTwo, shapeSamples } from './blend';
import { applyMorph, evaluateLayerTween, tweenSegmentAt, type TweenContext } from './evaluate';
import { pairByCost, pairByOrder, resolvePairs, setPair } from './pairs';
import type { TweenData } from './types';

let n = 0;
function stroke(pts: Vec3[], o: Partial<Stroke> & { closed?: boolean } = {}): Stroke {
  const p = pathFromPolyline(pts, o.closed ?? false);
  return {
    id: o.id ?? `s${++n}`, kind: 'ink', surface: 'home', look: o.look ?? 'L', color: o.color ?? [0, 0, 0, 1], seed: 1,
    curve: { type: 'bezier', closed: p.closed, count: p.points.length / 9, points: p.points },
    channels: o.channels ?? { width: { keys: [[0, 8], [1, 8]] }, opacity: { keys: [[0, 1], [1, 1]] } },
    ...(o.reveal ? { reveal: o.reveal } : {}),
  };
}
const line = (x0: number, y0: number, x1: number, y1: number, steps = 1): Vec3[] => {
  const out: Vec3[] = [];
  for (let i = 0; i <= steps; i++) out.push([x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, 0]);
  return out;
};
const circle = (cx: number, cy: number, r: number, k = 24, start = 0): Vec3[] =>
  Array.from({ length: k + 1 }, (_, i) => [cx + r * Math.cos(start + (2 * Math.PI * i) / k), cy + r * Math.sin(start + (2 * Math.PI * i) / k), 0] as Vec3);
const centroid = (pts: Vec3[]) => pts.reduce((c, p) => [c[0] + p[0] / pts.length, c[1] + p[1] / pts.length, 0] as Vec3, [0, 0, 0] as Vec3);

describe('blending two strokes', () => {
  it('different point counts: halfway is the average shape', () => {
    const a = stroke(line(0, 0, 100, 0, 1));
    const b = stroke(line(0, 100, 100, 100, 17));
    const r = blendTwo(a, b, 0.5);
    for (const p of r.points) expect(p[1]).toBeCloseTo(50, 6);
    expect(r.points[0][0]).toBeCloseTo(0, 6);
    expect(r.points[r.points.length - 1][0]).toBeCloseTo(100, 6);
  });

  it('reversed direction is detected (no crossing over)', () => {
    const a = stroke(line(0, 0, 100, 0, 4));
    const b = stroke(line(100, 50, 0, 50, 4));
    const r = blendTwo(a, b, 0.5);
    // ends stay at x = 0 and x = 100, the middle does not collapse
    expect(r.points[0][0]).toBeCloseTo(0, 4);
    expect(r.points[r.points.length - 1][0]).toBeCloseTo(100, 4);
    const forced = blendTwo(a, b, 0.5, { reverse: false });
    expect(forced.points[0][0]).toBeCloseTo(50, 4);
  });

  it('closed strokes keep their size through the blend (best start offset)', () => {
    const a = stroke(circle(0, 0, 50, 32, 0), { closed: true });
    const b = stroke(circle(200, 0, 50, 32, 2.0), { closed: true });
    const r = blendTwo(a, b, 0.5);
    expect(r.closed).toBe(true);
    for (const p of r.points) expect(Math.hypot(p[0] - 100, p[1])).toBeCloseTo(50, 0);
  });

  it('blends channels, hue on the shortest arc, colour in Oklab', () => {
    const a = stroke(line(0, 0, 100, 0), { color: [1, 0, 0, 1], channels: { width: { keys: [[0, 4], [1, 4]] }, hue: { keys: [[0, 350], [1, 350]] } } });
    const b = stroke(line(0, 50, 100, 50), { color: [0, 0, 1, 1], channels: { width: { keys: [[0, 12], [1, 12]] }, hue: { keys: [[0, 10], [1, 10]] }, scatter: { keys: [[0, 6], [1, 6]] } } });
    const r = blendTwo(a, b, 0.5);
    expect(evaluateCurve1D(r.channels.width, 0.5)).toBeCloseTo(8);
    expect(evaluateCurve1D(r.channels.hue, 0.5)).toBeCloseTo(360); // 350 -> 370 (= 10), not 180
    expect(evaluateCurve1D(r.channels.scatter, 0.5)).toBeCloseTo(3); // missing channel = neutral 0
    expect(r.color[0]).toBeGreaterThan(0.2);
    expect(r.color[2]).toBeGreaterThan(0.2);
  });
});

function doc2(keysA: Stroke[], keysB: Stroke[], tween: Partial<TweenData> = {}, frames = [0, 12], extra: Stroke[][] = []) {
  const groups = [keysA, keysB, ...extra];
  const drawings: Drawing[] = groups.map((g, i) => ({ id: `d${i}`, start: frames[i], length: 1, strokes: g.map((s) => s.id) }));
  const layer: Layer = { id: 'L1', name: 'L', visible: true, drawings, tween: { enabled: true, ...tween } };
  const all = new Map(groups.flat().map((s) => [s.id, s]));
  const ctx: TweenContext = { stroke: (id) => all.get(id), toBase: () => null };
  return { layer, ctx, all };
}

describe('layer tween (option 3)', () => {
  it("owner's workflow: three strokes, new drawing, same order: pairs by order and progresses monotonically", () => {
    const A = [stroke(line(0, 0, 100, 0, 3)), stroke(circle(0, 100, 20), { closed: true }), stroke(line(0, 200, 50, 260, 2))];
    const B = [stroke(line(300, 0, 400, 0, 5)), stroke(circle(300, 100, 30), { closed: true }), stroke(line(300, 200, 350, 260, 7))];
    const { layer, ctx } = doc2(A, B);
    expect(evaluateLayerTween(layer, 0, ctx)).toBeNull(); // on a key
    expect(evaluateLayerTween(layer, 12, ctx)).toBeNull();
    let prev = [-Infinity, -Infinity, -Infinity];
    for (let f = 1; f <= 11; f++) {
      const r = evaluateLayerTween(layer, f, ctx)!;
      expect(r.strokes).toHaveLength(3);
      r.strokes.forEach((s, i) => {
        expect(s.id).toBe(`${A[i].id}~tw`);
        const cx = centroid(shapeSamples(s.curve).samples.pts)[0];
        expect(cx).toBeGreaterThan(prev[i]);
        prev[i] = cx;
      });
    }
  });

  it('bouncing ball through three keys: parabola up, still at the top', () => {
    const ball = (y: number, x: number) => stroke(circle(x, y, 20), { closed: true, id: `b${x}` });
    const { layer, ctx } = doc2([ball(0, 0)], [ball(100, 50)], { keys: { d0: { in: 'linear', out: 'linear' }, d1: { in: 'smooth', out: 'smooth' }, d2: { in: 'linear', out: 'linear' } } }, [0, 12, 24], [[ball(0, 100)]]);
    const height = (f: number) => {
      const r = evaluateLayerTween(layer, f, ctx);
      if (!r) return f === 12 ? 100 : 0;
      return centroid(shapeSamples(r.strokes[0].curve).samples.pts)[1];
    };
    for (let f = 1; f < 12; f++) expect(height(f)).toBeCloseTo(100 * (2 * (f / 12) - (f / 12) ** 2), 0);
    expect(height(11.9) - height(11.8)).toBeLessThan(0.5);
    expect(height(0.1)).toBeGreaterThan(1.5);
    expect(height(18)).toBeCloseTo(height(6), 6);
  });

  it('missing partners fade by default, grow / reveal on request', () => {
    const A = [stroke(line(0, 0, 100, 0)), stroke(line(0, 50, 100, 50))];
    const B = [stroke(line(0, 10, 100, 10))];
    const fade = doc2(A, B);
    const r = evaluateLayerTween(fade.layer, 6, fade.ctx)!;
    expect(r.strokes).toHaveLength(2);
    expect(evaluateCurve1D(r.strokes[1].channels.opacity, 0.5)).toBeLessThan(0.9);
    const grow = doc2(A, B, { missing: 'grow' });
    const g = evaluateLayerTween(grow.layer, 9, grow.ctx)!;
    expect(evaluateCurve1D(g.strokes[1].channels.width, 0.5)).toBeLessThan(8);
    const rev = doc2(A, B, { missing: 'reveal' });
    const v = evaluateLayerTween(rev.layer, 6, rev.ctx)!;
    expect((v.strokes[1].reveal as { head: number }).head).toBeLessThan(1);
  });

  it('pairing is stored by id and survives reordering strokes', () => {
    const A = [stroke(line(0, 0, 10, 0), { id: 'a1' }), stroke(line(0, 50, 10, 50), { id: 'a2' })];
    const B = [stroke(line(0, 0, 10, 0), { id: 'b1' }), stroke(line(0, 50, 10, 50), { id: 'b2' })];
    const stored = pairByOrder(['a1', 'a2'], ['b1', 'b2']);
    expect(stored).toEqual([['a1', 'b1'], ['a2', 'b2']]);
    // reorder B: established pairs hold
    expect(resolvePairs(['a1', 'a2'], ['b2', 'b1'], stored).map((p) => [p.a, p.b])).toEqual([['a1', 'b1'], ['a2', 'b2']]);
    // without stored pairs: order
    expect(resolvePairs(['a1', 'a2'], ['b2', 'b1'], []).map((p) => [p.a, p.b])).toEqual([['a1', 'b2'], ['a2', 'b1']]);
    // a new stroke defaults to order among the free ones
    expect(resolvePairs(['a1', 'a2', 'a3'], ['b1', 'b2', 'b3'], stored).map((p) => [p.a, p.b])).toEqual([['a1', 'b1'], ['a2', 'b2'], ['a3', 'b3']]);
    // re-pair a1 with b2: b1 and a2 become unpaired explicitly
    const swapped = setPair(resolvePairs(['a1', 'a2'], ['b1', 'b2'], stored), 'a1', 'b2');
    const r = resolvePairs(['a1', 'a2'], ['b1', 'b2'], swapped).map((p) => [p.a, p.b]);
    expect(r).toContainEqual(['a1', 'b2']);
    expect(r).toContainEqual(['a2', null]);
    expect(r).toContainEqual([null, 'b1']);
    // nearest by cost
    expect(pairByCost(['a1', 'a2'], ['b1', 'b2'], (a, b) => (a.slice(1) === b.slice(1) ? 0 : 1))).toEqual([['a1', 'b1'], ['a2', 'b2']]);
  });

  it('is deterministic: frame f directly equals frame f after scrubbing', () => {
    const A = [stroke(circle(0, 0, 30, 9), { closed: true })];
    const B = [stroke(circle(80, 40, 50, 13, 1), { closed: true })];
    const { layer, ctx } = doc2(A, B, { step: 2 });
    const pose = (f: number) => JSON.stringify(evaluateLayerTween(layer, f, ctx)!.strokes.map((s) => ({ ...s, __tween: undefined })));
    const direct = pose(7);
    for (let f = 1; f < 12; f++) evaluateLayerTween(layer, f, ctx);
    expect(pose(7)).toBe(direct);
    // on twos: frame 7 shows the pose of frame 6
    expect(pose(6)).toBe(direct);
    expect(pose(5)).not.toBe(direct);
  });

  it('segment timing curve and segments off', () => {
    const A = [stroke(line(0, 0, 10, 0))];
    const B = [stroke(line(0, 100, 10, 100))];
    const { layer } = doc2(A, B, { keys: { d0: { out: 'linear' }, d1: { in: 'linear' } }, segments: { d0: { timing: { keys: [[0, 0], [1, 1]], interp: 'step' } } } });
    expect(tweenSegmentAt(layer, 6)!.s).toBe(0);
    (layer.tween as TweenData).segments = { d0: { off: true } };
    expect(tweenSegmentAt(layer, 6)).toBeNull();
  });
});

describe('morph targets (option 1)', () => {
  it('value 0 is the stroke itself, 1 the target, halfway the blend', () => {
    const a = stroke(line(0, 0, 100, 0, 2));
    const b = stroke(line(0, 80, 100, 80, 9));
    const m = { ...a, morph: { value: 0, targets: [{ curve: b.curve, channels: b.channels, color: b.color }] } } as Stroke;
    expect(applyMorph(m)).toBe(m);
    const half = applyMorph({ ...m, morph: { ...(m.morph as object), value: 0.5 } } as Stroke);
    for (const p of shapeSamples(half.curve).samples.pts) expect(p[1]).toBeCloseTo(40, 4);
    expect(half.__bakeKey).toBeTruthy();
  });
});
