import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { createDocument, createNode, newId, type PDDocument, type Stroke } from '../../core';
import { pathFromPolyline } from '../../curves/bezier';
import { evaluateScene } from '../evaluate';
import { BakeCache } from '../bake/cache';
import { SAMPLE_FLOATS, S_OPACITY, S_POS } from '../bake/layout';
import { composeEcho, echoStepMatrix, MAX_ECHO_COPIES, type EchoLevel, type EchoSettings } from './echo.mod';
import '../modifiers';

function docWithStroke(echo?: Record<string, unknown>): { doc: PDDocument; stroke: Stroke } {
  const doc = createDocument({ frames: 100 });
  const surface = doc.nodes.find((n) => n.type === 'surface')!;
  const path = pathFromPolyline([[0, 0, 0], [100, 0, 0]]);
  const stroke: Stroke = {
    id: newId('k'), kind: 'ink', surface: surface.id, look: doc.settings.defaultLook, color: [0, 0, 0, 1], seed: 3,
    curve: { type: 'bezier', closed: false, count: 2, points: path.points }, channels: { width: { keys: [[0, 4], [1, 4]] } },
  };
  if (echo) stroke.echo = echo;
  doc.strokes.push(stroke);
  doc.layers[0].drawings[0].strokes.push(stroke.id);
  return { doc, stroke };
}

const settings = (over: Partial<EchoSettings> = {}): EchoSettings => ({
  enabled: true, count: 3, timeOffset: 0, forceSteps: 1, forces: [], move: [0, 0, 0], rotate: 0, scale: 1, pivot: [0, 0, 0],
  revealOffset: 0, order: 'behind', seedPerCopy: true, over: { opacity: undefined, width: undefined, hue: undefined, brightness: undefined, scatter: undefined, density: undefined },
  ...over,
});
const level = (s: EchoSettings): EchoLevel => ({ ownerId: 'x', ownerKind: 'stroke', settings: s });

describe('echo composition', () => {
  it('copy k: time offset, force steps and cumulative transform', () => {
    const { copies } = composeEcho([level(settings({ count: 3, timeOffset: 4, forceSteps: 2, rotate: 90, scale: 0.5 }))]);
    expect(copies.map((c) => c.dt)).toEqual([4, 8, 12]);
    expect(copies.map((c) => c.iterations[0].steps)).toEqual([2, 4, 6]);
    const p = [10, 0, 0, 1] as unknown as number[];
    const m2 = copies[1].matrix;
    const x = m2[0] * p[0] + m2[4] * p[1] + m2[12];
    const y = m2[1] * p[0] + m2[5] * p[1] + m2[13];
    expect(x).toBeCloseTo(-2.5); // rotated 180, scaled 0.25
    expect(y).toBeCloseTo(0);
    const step = echoStepMatrix(settings({ move: [5, 0, 0] }));
    expect(step[12]).toBe(5);
  });

  it('fractional count fades the last copy; over curves by copy index', () => {
    const { copies } = composeEcho([level(settings({ count: 2.25, over: { opacity: { keys: [[0, 1], [1, 0]] }, width: undefined, hue: undefined, brightness: undefined, scatter: undefined, density: undefined } }))]);
    expect(copies.length).toBe(3);
    expect(copies[0].opacity).toBeCloseTo(2 / 3);
    expect(copies[2].opacity).toBeCloseTo(0); // x = 1 -> 0
    const { copies: c2 } = composeEcho([level(settings({ count: 2.5 }))]);
    expect(c2[2].opacity).toBeCloseTo(0.5);
  });

  it('stacked echoes multiply and the 256 limit holds', () => {
    const { copies } = composeEcho([level(settings({ count: 3 })), level(settings({ count: 2, timeOffset: 10 }))]);
    expect(copies.length).toBe(4 * 3 - 1);
    expect(Math.max(...copies.map((c) => c.dt))).toBe(20);
    const big = composeEcho([level(settings({ count: 100 })), level(settings({ count: 100 }))]);
    expect(big.copies.length).toBe(MAX_ECHO_COPIES);
    expect(big.truncated).toBe(true);
  });
});

describe('echo in the scene', () => {
  it('8 copies with forceSteps 1: copy k displaced k + 1 times, stateless', () => {
    const { doc, stroke } = docWithStroke({ count: 8, timeOffset: 0, forceSteps: 1, over: { opacity: { keys: [[0, 1], [1, 1]] } } });
    doc.nodes.push(createNode('force', { kind: 'wind', strength: 10, gust: 0, timing: 'origin', shape: 'infinite', falloff: 'none', target: 'strokes' }));
    const scene = evaluateScene(doc, 12);
    const copies = scene.strokes.filter((s) => s.stroke.id.startsWith(stroke.id));
    expect(copies.length).toBe(9);
    expect(copies[copies.length - 1].stroke.id).toBe(stroke.id); // behind: original last
    const cache = new BakeCache();
    const ctx = { doc, scene, time: 12, frame: 12 };
    const x0 = (id: string) => {
      const es = scene.strokes.find((s) => s.stroke.id === id)!;
      const b = cache.get(es, ctx).baked;
      return b.data[S_POS];
    };
    expect(x0(stroke.id)).toBeCloseTo(10);
    for (let k = 1; k <= 8; k++) expect(x0(`${stroke.id}~e${k}`)).toBeCloseTo(10 * (k + 1));
    // the same frame evaluated again (out of order) gives the same copies
    const again = evaluateScene(doc, 12);
    expect(again.strokes.length).toBe(scene.strokes.length);
    expect(Array.from(again.strokes[0].model)).toEqual(Array.from(scene.strokes[0].model));
  });

  it('time offset: copies show where the line was; out-of-range copies drop', () => {
    const { doc, stroke } = docWithStroke({ count: 3, timeOffset: 5, forceSteps: 0 });
    doc.tracks.push({ id: newId('t'), target: stroke.id, path: 'transform.t.0', keys: [{ t: 0, v: 0 }, { t: 30, v: 30, in: 'linear', out: 'linear' }] } as never);
    stroke.transform = { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' };
    const scene = evaluateScene(doc, 30);
    const es = (id: string) => scene.strokes.find((s) => s.stroke.id === id)!;
    const tx = (id: string) => (es(id).model as mat4)[12];
    expect(tx(stroke.id)).toBeGreaterThan(tx(`${stroke.id}~e1`));
    expect(tx(`${stroke.id}~e1`)).toBeGreaterThan(tx(`${stroke.id}~e2`));
    // over-copies opacity (default curve falls) reaches the baked samples
    const cache = new BakeCache();
    const ctx = { doc, scene, time: 30, frame: 30 };
    const op = (id: string) => cache.get(es(id), ctx).baked.data[SAMPLE_FLOATS + S_OPACITY];
    expect(op(`${stroke.id}~e3`)).toBeLessThan(op(stroke.id));
  });
});
