import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { identityTransform, type SceneNode } from '../../core';
import { curl3, CURL_EPS, simplex3 } from './noise';
import { evalForce, falloffAt, iterateForces, sumForces, timingAmount, type ForceSlot, type PointInfo, type V3 } from './math';
import { packRecord } from './prepare';
import { ageAt, headPassTime, NEVER } from './age';

const info = (over: Partial<PointInfo> = {}): PointInfo => ({ u: 0.5, age: 100, tangent: [1, 0, 0], normal: [0, 0, 1], ...over });

function force(fields: Record<string, unknown>, at: V3 = [0, 0, 0], world?: mat4): ForceSlot {
  const n = {
    id: 'f', type: 'force', name: 'F', parent: null, transform: identityTransform(),
    shape: 'infinite', falloff: 'none', timing: 'origin', ...fields,
  } as SceneNode;
  const w = world ?? mat4.fromTranslation(mat4.create(), at);
  return { rec: packRecord(n, w, 1, 1), o: 0 };
}
const ev = (f: ForceSlot, p: V3, t = 0, i = info()) => evalForce(f.rec, f.o, p, t, 24, i, f.extra);
const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

describe('falloff and timing', () => {
  it('shapes and presets', () => {
    const s = force({ kind: 'gravity', shape: 'sphere', radius: 100, falloff: 'linear' });
    expect(falloffAt(s.rec, 0, [50, 0, 0])).toBeCloseTo(0.5);
    expect(falloffAt(s.rec, 0, [150, 0, 0])).toBe(0);
    const slab = force({ kind: 'gravity', shape: 'slab', radius: 10, falloff: 'none' });
    expect(falloffAt(slab.rec, 0, [9999, 0, 5])).toBe(1);
    expect(falloffAt(slab.rec, 0, [0, 0, 11])).toBe(0);
    const cyl = force({ kind: 'gravity', shape: 'cylinder', radius: 10, falloff: 'smooth' });
    expect(falloffAt(cyl.rec, 0, [0, 0, 5000])).toBe(1);
    const box = force({ kind: 'gravity', shape: 'box', radius: 10, falloff: 'none' });
    expect(falloffAt(box.rec, 0, [9, -9, 9])).toBe(1);
    expect(falloffAt(box.rec, 0, [11, 0, 0])).toBe(0);
    // non-uniform scale -> ellipsoid
    const ell = force({ kind: 'gravity', shape: 'sphere', radius: 10, falloff: 'none' }, [0, 0, 0], mat4.fromScaling(mat4.create(), [3, 1, 1]));
    expect(falloffAt(ell.rec, 0, [25, 0, 0])).toBe(1);
    expect(falloffAt(ell.rec, 0, [0, 12, 0])).toBe(0);
    const inv = force({ kind: 'gravity', shape: 'sphere', radius: 100, falloff: 'invSquare' });
    expect(falloffAt(inv.rec, 0, [0, 0, 0])).toBeCloseTo(1);
    expect(falloffAt(inv.rec, 0, [99.99, 0, 0])).toBeCloseTo(0, 3);
  });

  it('after drawn ramp(age) with delay and rise; travel for flow forces', () => {
    const f = force({ kind: 'gravity', timing: 'afterDrawn', delay: 1, rise: 2 });
    expect(timingAmount(f.rec, 0, 0.5)).toBe(0);
    expect(timingAmount(f.rec, 0, 2)).toBeCloseTo(0.5);
    expect(timingAmount(f.rec, 0, 5)).toBe(1);
    const sw = force({ kind: 'swirl', timing: 'travel', delay: 1 });
    expect(timingAmount(sw.rec, 0, 4)).toBe(3);
    const o = force({ kind: 'gravity', timing: 'origin' });
    expect(timingAmount(o.rec, 0, -5)).toBe(1);
  });

  it('age table: head pass time from a keyed head', () => {
    const track = { keys: [{ t: 10, v: 0 }, { t: 20, v: 1 }] };
    const linear = { keys: [{ t: 10, v: 0, out: 'linear', in: 'linear' }, { t: 20, v: 1, in: 'linear', out: 'linear' }] } as never;
    expect(headPassTime(linear, 0, 0.5, 0)).toBeCloseTo(15, 1);
    expect(headPassTime(track, 0, 0, 0)).toBe(0);
    expect(headPassTime(undefined, undefined, 0.7, 4)).toBe(4); // no reveal: drawing start
    expect(headPassTime(undefined, 0.5, 0.7, 4)).toBe(NEVER);
    const table = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110];
    expect(ageAt(table, 0.5, 79, 24)).toBeCloseTo((79 - 55) / 24);
  });
});

describe('core catalogue', () => {
  it('gravity pulls in, never overshoots unless allowed, power and sign', () => {
    const g = force({ kind: 'gravity', strength: 50 });
    expect(ev(g, [100, 0, 0])[0]).toBeCloseTo(-50);
    expect(Math.abs(ev(g, [100, 0, 0])[1])).toBe(0);
    expect(ev(g, [10, 0, 0])[0]).toBeCloseTo(-10);
    const go = force({ kind: 'gravity', strength: 50, overshoot: true });
    expect(ev(go, [10, 0, 0])[0]).toBeCloseTo(-50);
    const gp = force({ kind: 'gravity', strength: 50, power: 2, core: 10 });
    expect(ev(gp, [100, 0, 0])[0]).toBeCloseTo(-0.5);
    const push = force({ kind: 'gravity', strength: -20 });
    expect(ev(push, [0, 100, 0])[1]).toBeCloseTo(20);
  });

  it('swirl rotates by strength degrees around the axis, inward pulls', () => {
    const s = force({ kind: 'swirl', strength: 90 });
    const p: V3 = [100, 0, 0];
    const q = add(p, ev(s, p));
    expect(q[0]).toBeCloseTo(0, 4);
    expect(q[1]).toBeCloseTo(100, 4);
    const tw = force({ kind: 'swirl', strength: 10, twist: 1, radius: 100 });
    const a1 = Math.atan2(...(add([100, 0, 0], ev(tw, [100, 0, 0])).slice(0, 2).reverse() as [number, number]));
    expect(a1).toBeCloseTo((20 * Math.PI) / 180, 4);
    const inw = force({ kind: 'swirl', strength: 0, inward: 30 });
    expect(len(add([100, 0, 0], ev(inw, [100, 0, 0])))).toBeCloseTo(70);
    const spin = force({ kind: 'swirl', strength: 0, angularSpeed: 90 });
    expect(add([100, 0, 0], ev(spin, [100, 0, 0], 24))[1]).toBeCloseTo(100, 3);
  });

  it('curl noise is divergence-free, three-potential (not planar), simplex differs', () => {
    const e = CURL_EPS; // the same central-difference stencil makes the discrete divergence vanish
    for (const p of [[0.3, 1.7, 2.2], [5.1, -3.3, 0.4], [-2, 8, 1.5]] as V3[]) {
      const c = (x: number, y: number, z: number) => curl3(x, y, z, 7, 1, 0.5);
      const div = (c(p[0] + e, p[1], p[2])[0] - c(p[0] - e, p[1], p[2])[0] + c(p[0], p[1] + e, p[2])[1] - c(p[0], p[1] - e, p[2])[1] + c(p[0], p[1], p[2] + e)[2] - c(p[0], p[1], p[2] - e)[2]) / (2 * e);
      expect(Math.abs(div)).toBeLessThan(0.05 * (len(c(p[0], p[1], p[2])) + 1));
    }
    // flow is not confined to planes: the three components vary independently
    const a = curl3(0.3, 1.7, 2.2, 7, 1, 0.5);
    expect(Math.abs(a[0] - a[1]) + Math.abs(a[1] - a[2])).toBeGreaterThan(1e-3);
    expect(Math.abs(simplex3(0.3, 0.7, 0.1, 1))).toBeLessThanOrEqual(1.1);
    expect(simplex3(0.3, 0.7, 0.1, 1)).not.toBe(simplex3(0.3, 0.7, 0.1, 2));
    const n = force({ kind: 'noise', strength: 10, frequency: 0.01, seed: 3 });
    const s = force({ kind: 'noise', strength: 10, frequency: 0.01, seed: 3, noiseType: 'simplex' });
    expect(ev(n, [30, 40, 0])).not.toEqual(ev(s, [30, 40, 0]));
    // deterministic + time dependent
    expect(ev(n, [30, 40, 0], 5)).toEqual(ev(n, [30, 40, 0], 5));
    expect(ev(n, [30, 40, 0], 5)).not.toEqual(ev(n, [30, 40, 0], 50));
  });

  it('noise travel traces the flow with fixed steps', () => {
    const n = force({ kind: 'noise', strength: 10, frequency: 0.01, timing: 'travel', steps: 8 });
    const a = ev(n, [30, 40, 0], 0, info({ age: 1 }));
    const b = ev(n, [30, 40, 0], 0, info({ age: 2 }));
    expect(len(b)).toBeGreaterThan(len(a));
  });

  it('wave rings: formula, sources interfere by adding, speed 0 standing', () => {
    const w = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 0 });
    expect(ev(w, [25, 0, 0])[0]).toBeCloseTo(10); // sin(2 pi * 0.25) radial
    expect(ev(w, [25, 0, 0], 0)).toEqual(ev(w, [25, 0, 0], 37));
    const moving = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 1 });
    expect(ev(moving, [25, 0, 0], 0)[0]).not.toBeCloseTo(ev(moving, [25, 0, 0], 6)[0]);
    const w2 = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 0.5 }, [200, 0, 0]);
    const p: V3 = [80, 30, 0];
    const both = sumForces([w, w2], p, 7, 24, info());
    const sep = add(ev(w, p, 7), ev(w2, p, 7));
    for (let k = 0; k < 3; k++) expect(both[k]).toBeCloseTo(sep[k], 9);
    const normal = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 0, waveDir: 'normal' });
    expect(ev(normal, [25, 0, 0])[2]).toBeCloseTo(10);
    const plane = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 0, waveShape: 'plane', waveDir: 'axis' });
    expect(ev(plane, [25, 999, 0])[2]).toBeCloseTo(10);
  });

  it('cymatics pushes points toward the nodal lines', () => {
    const c = force({ kind: 'cymatics', strength: 1000, modeN: 2, modeM: 3, plateSize: 1000 });
    const phi = (p: V3) => {
      const x = p[0] / 1000 + 0.5, y = p[1] / 1000 + 0.5, n = 2 * Math.PI, m = 3 * Math.PI;
      return Math.sin(n * x) * Math.sin(m * y) + Math.sin(m * x) * Math.sin(n * y);
    };
    for (const p of [[110, 70, 0], [-200, 130, 0], [300, -310, 0]] as V3[]) {
      const q = add(p, ev(c, p));
      expect(Math.abs(phi(q))).toBeLessThan(Math.abs(phi(p)));
    }
    expect(ev(c, [900, 0, 0])).toEqual([0, 0, 0]); // off the plate
  });
});

describe('extended catalogue', () => {
  it('tornado acts only inside its column', () => {
    const t = force({ kind: 'tornado', strength: 45, height: 100 });
    expect(len(ev(t, [50, 0, 50]))).toBeGreaterThan(1);
    expect(ev(t, [50, 0, 150])).toEqual([0, 0, 0]);
  });
  it('torus, shell, line attract and twist string pull onto their shapes', () => {
    const torus = force({ kind: 'torus', strength: 1000, ringRadius: 100 });
    expect(len(add([300, 0, 50], ev(torus, [300, 0, 50])).map((v, i) => v - [100, 0, 0][i]) as V3)).toBeCloseTo(0, 4);
    const shell = force({ kind: 'shell', strength: 1000, shellRadius: 100 });
    expect(len(add([0, 30, 0], ev(shell, [0, 30, 0])))).toBeCloseTo(100);
    const line = force({ kind: 'lineAttract', strength: 5, segLength: 100 });
    expect(ev(line, [0, 50, 0])[1]).toBeCloseTo(-5);
    expect(ev(line, [80, 0, 0])[0]).toBeCloseTo(-5);
    const ts = force({ kind: 'twistString', strength: 1000, ringRadius: 40, twist: 0 });
    const q = add([10, 100, 0], ev(ts, [10, 100, 0]));
    expect(Math.hypot(q[1], q[2])).toBeCloseTo(40);
    expect(q[0]).toBeCloseTo(10);
  });
  it('burst is triggered at a frame and kicks outward', () => {
    const b = force({ kind: 'burst', strength: 30, triggerFrame: 10, rate: 4 });
    expect(ev(b, [10, 0, 0], 9)).toEqual([0, 0, 0]);
    expect(ev(b, [10, 0, 0], 60)[0]).toBeCloseTo(30, 1);
  });
  it('cone pushes along +Z inside the cone only', () => {
    const c = force({ kind: 'cone', strength: 10, coneAngle: 30, softness: 0.01 });
    expect(ev(c, [0, 1, 100])[2]).toBeCloseTo(10, 1);
    expect(ev(c, [100, 0, 10])).toEqual([0, 0, 0]);
  });
  it('recall undoes other forces; freeze holds the frame', () => {
    const g = force({ kind: 'gravity', strength: 20 });
    const rec = force({ kind: 'recall', strength: 0.5 });
    expect(sumForces([g, rec], [100, 0, 0], 0, 24, info())[0]).toBeCloseTo(-10);
    const w = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 1 });
    const fz = force({ kind: 'freeze', strength: 1, freezeFrame: 12 });
    const held = sumForces([w, fz], [30, 0, 0], 50, 24, info());
    const at12 = ev(w, [30, 0, 0], 12);
    expect(held[0]).toBeCloseTo(at12[0], 6);
  });
  it('wind blows along local X with gusts; drift keeps the focus sphere sharp', () => {
    const wind = force({ kind: 'wind', strength: 10, gust: 0 });
    expect(ev(wind, [5, 5, 0])[0]).toBeCloseTo(10);
    const d = force({ kind: 'drift', strength: 10, focusRadius: 100 });
    expect(ev(d, [10, 0, 0])).toEqual([0, 0, 0]);
    expect(len(ev(d, [400, 0, 0]))).toBeGreaterThan(0);
  });
  it('bend, twist and taper deform about the X axis', () => {
    const tw = force({ kind: 'twist', strength: 90, radius: 100 });
    const q = add([100, 10, 0], ev(tw, [100, 10, 0]));
    expect(q[2]).toBeCloseTo(10);
    const ta = force({ kind: 'taper', strength: 0.5, radius: 100 });
    expect(ev(ta, [100, 10, 0])[1]).toBeCloseTo(5);
    const b = force({ kind: 'bend', strength: 90, radius: 100 });
    expect(len(ev(b, [0, 0, 0]))).toBeCloseTo(0);
    expect(len(ev(b, [100, 0, 0]))).toBeGreaterThan(1);
  });
  it('field, follow path and attract to shape use CPU extras', () => {
    const f = force({ kind: 'field', strength: 16, steps: 8 });
    f.extra = { field: () => [1, 0, 0] };
    expect(ev(f, [0, 0, 0])[0]).toBeCloseTo(16);
    const pts = new Float64Array([0, 0, 0, 100, 0, 0, 100, 100, 0]);
    const path = { pts, cum: new Float64Array([0, 100, 200]), total: 200 };
    const fp = force({ kind: 'followPath', strength: 50 });
    fp.extra = { path };
    const d = ev(fp, [80, 5, 0]);
    expect(d[0]).toBeCloseTo(20);
    expect(d[1]).toBeCloseTo(30);
    const as = force({ kind: 'attractShape', strength: 1 });
    as.extra = { path };
    expect(add([0, 0, 0], ev(as, [0, 0, 0], 0, info({ u: 1 })))).toEqual([100, 100, 0]);
  });
  it('max offset clamps and surface space keeps displacement on the surface', () => {
    const g = force({ kind: 'gravity', strength: 50, maxOffset: 5 });
    expect(len(ev(g, [100, 0, 0]))).toBeCloseTo(5);
    const w = force({ kind: 'wave', strength: 10, wavelength: 100, speed: 0, waveDir: 'normal', space: 'surface' });
    expect(len(ev(w, [25, 0, 0]))).toBeCloseTo(0);
  });
  it('echo iteration composes displacements D(D(p))', () => {
    const g = force({ kind: 'gravity', strength: 10 });
    const p2 = iterateForces([g], [100, 0, 0], 0, 24, info(), 2);
    expect(p2[0]).toBeCloseTo(80);
    expect(iterateForces([g], [100, 0, 0], 0, 24, info(), 0)).toEqual([100, 0, 0]);
  });
});
