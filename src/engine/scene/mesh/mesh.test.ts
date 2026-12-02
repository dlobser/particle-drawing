import { describe, expect, it } from 'vitest';
import { bindPoints, boundPoint } from './binding';
import { buildBvh, closestOnTriangle, closestPointBvh, raycastBvh, refitBvh } from './bvh';
import { applyMeshToBake } from './deformStroke';
import { ModelLoadError, parseGltf } from './gltf';
import { parseObj } from './obj';
import { clipTime, evaluatePose } from './pose';
import { MeshShape } from './shape';
import { meshEdit, meshPoseAt, putMeshRuntime, type MeshRuntime } from './store';
import { cubeGlb, skinnedStripGlb, sphereGlb, writeGlb } from './testAssets';
import { S_NORMAL, S_POS, SAMPLE_FLOATS, type BakedStroke } from '../../bake/layout';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomTriangles(n: number, seed = 1) {
  const r = rng(seed);
  const pos = new Float32Array(n * 9);
  const idx = new Uint32Array(n * 3);
  for (let t = 0; t < n; t++) {
    const cx = r() * 10 - 5, cy = r() * 10 - 5, cz = r() * 10 - 5;
    for (let k = 0; k < 3; k++) {
      pos[t * 9 + k * 3] = cx + r() - 0.5;
      pos[t * 9 + k * 3 + 1] = cy + r() - 0.5;
      pos[t * 9 + k * 3 + 2] = cz + r() - 0.5;
      idx[t * 3 + k] = t * 3 + k;
    }
  }
  return { pos, idx };
}

function bruteRay(pos: Float32Array, idx: Uint32Array, o: number[], d: number[]) {
  let best = Infinity, tri = -1;
  for (let t = 0; t < idx.length / 3; t++) {
    const one = buildBvhSingle(pos, idx, t);
    const h = raycastBvh(one.bvh, pos, one.idx, o, d);
    if (h && h.t < best) {
      best = h.t;
      tri = t;
    }
  }
  return tri < 0 ? null : { t: best, tri };
}
function buildBvhSingle(pos: Float32Array, idx: Uint32Array, t: number) {
  const one = Uint32Array.from([idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]);
  return { bvh: buildBvh(pos, one), idx: one };
}

describe('BVH', () => {
  const { pos, idx } = randomTriangles(600, 7);
  const bvh = buildBvh(pos, idx);

  it('ray hits match brute force on random triangles', () => {
    const r = rng(99);
    let hits = 0;
    for (let i = 0; i < 300; i++) {
      const o = [r() * 16 - 8, r() * 16 - 8, r() * 16 - 8];
      const target = [r() * 10 - 5, r() * 10 - 5, r() * 10 - 5];
      const d = [target[0] - o[0], target[1] - o[1], target[2] - o[2]];
      const a = raycastBvh(bvh, pos, idx, o, d);
      const b = bruteRay(pos, idx, o, d);
      expect(!!a).toBe(!!b);
      if (a && b) {
        hits++;
        expect(a.t).toBeCloseTo(b.t, 5);
      }
    }
    expect(hits).toBeGreaterThan(30);
  });

  it('closest point matches brute force', () => {
    const r = rng(5);
    const tmp = { u: 0, v: 0, x: 0, y: 0, z: 0 };
    for (let i = 0; i < 200; i++) {
      const p = [r() * 14 - 7, r() * 14 - 7, r() * 14 - 7];
      const c = closestPointBvh(bvh, pos, idx, p)!;
      let best = Infinity;
      for (let t = 0; t < idx.length / 3; t++) {
        closestOnTriangle(p[0], p[1], p[2], pos, idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3, tmp);
        best = Math.min(best, (tmp.x - p[0]) ** 2 + (tmp.y - p[1]) ** 2 + (tmp.z - p[2]) ** 2);
      }
      expect(c.dist2).toBeCloseTo(best, 6);
    }
  });

  it('refit bounds contain moved triangles (deformed pose hits)', () => {
    const moved = pos.map((v, i) => (i % 3 === 0 ? v + 3 : v));
    const b = refitBvh(bvh, moved, idx);
    const r = rng(3);
    for (let i = 0; i < 100; i++) {
      const o = [r() * 16 - 5, r() * 16 - 8, -20];
      const d = [0, 0, 1];
      const a = raycastBvh(bvh, moved, idx, o, d, Infinity, b);
      const brute = bruteRay(moved, idx, o, d);
      expect(!!a).toBe(!!brute);
      if (a && brute) expect(a.t).toBeCloseTo(brute.t, 5);
    }
  });
});

describe('binding', () => {
  it('a bound point follows its deformed triangle (rotation + stretch)', () => {
    const rest = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: Uint32Array.from([0, 1, 2]) };
    const bvh = buildBvh(rest.positions, rest.indices);
    const pts = Float32Array.from([0.25, 0.25, 0.1, 0.5, 0.1, 0.3]);
    const bind = bindPoints(rest, bvh, pts, 2);
    expect(bind.off[1]).toBeCloseTo(0.1);
    // rotate the triangle 90 degrees about Y and move it: (x, y, z) -> (z, y, -x) + (5, 0, 0)
    const rot = (x: number, y: number, z: number) => [z + 5, y, -x];
    const def = {
      positions: Float32Array.from([...rot(0, 0, 0), ...rot(1, 0, 0), ...rot(0, 1, 0)]),
      normals: Float32Array.from([1, 0, 0, 1, 0, 0, 1, 0, 0]),
      indices: rest.indices,
    };
    const p0 = boundPoint(def, bind, 0);
    const e0 = rot(0.25, 0.25, 0.1);
    for (let k = 0; k < 3; k++) expect(p0[k]).toBeCloseTo(e0[k], 5);
    const p1 = boundPoint(def, bind, 1);
    const e1 = rot(0.5, 0.1, 0.3);
    for (let k = 0; k < 3; k++) expect(p1[k]).toBeCloseTo(e1[k], 5);
    // stretch the triangle 2x in its plane: the point keeps its barycentrics and height
    const st = { positions: Float32Array.from([0, 0, 0, 2, 0, 0, 0, 2, 0]), normals: rest.normals, indices: rest.indices };
    const p2 = boundPoint(st, bind, 0);
    expect(p2[0]).toBeCloseTo(0.5, 5);
    expect(p2[1]).toBeCloseTo(0.5, 5);
    expect(p2[2]).toBeCloseTo(0.1, 5);
  });
});

describe('glTF', () => {
  it('parses a generated cube GLB', () => {
    const m = parseGltf(cubeGlb());
    expect(m.format).toBe('glb');
    expect(m.triangleCount).toBe(12);
    expect(m.vertexCount).toBe(24);
    expect(m.baseColor[0]).toBeCloseTo(0.8);
    expect(m.animated).toBe(false);
    const pose = evaluatePose(m, { center: [0, 0, 0], unitScale: 100, clip: -1, time: 0 });
    expect(Math.max(...pose.positions)).toBeCloseTo(50);
  });

  it('plays node animation (cube turning 90 degrees about Y)', () => {
    const m = parseGltf(cubeGlb({ animate: true }));
    expect(m.animated).toBe(true);
    expect(m.clips[0].duration).toBeCloseTo(1);
    const p1 = evaluatePose(m, { center: [0, 0, 0], unitScale: 1, clip: 0, time: 1 });
    // vertex 0 of the +X face (0.5, -0.5, -0.5) rotates to (-0.5, -0.5, -0.5)
    expect(p1.positions[0]).toBeCloseTo(-0.5, 5);
    expect(p1.positions[2]).toBeCloseTo(-0.5, 5);
    expect(p1.normals[0]).toBeCloseTo(0, 5);
    expect(p1.normals[2]).toBeCloseTo(-1, 5);
  });

  it('skins a two-bone strip: the tip bends with the bone', () => {
    const m = parseGltf(skinnedStripGlb(8));
    expect(m.skins.length).toBe(1);
    expect(m.parts[0].skin).toBe(0);
    const rest = evaluatePose(m, { center: [0, 0, 0], unitScale: 1, clip: -1, time: 0 });
    const last = (m.vertexCount - 2) * 3; // tip vertex at (2, -0.2, 0)
    expect(rest.positions[last]).toBeCloseTo(2, 5);
    expect(rest.positions[last + 1]).toBeCloseTo(-0.2, 5);
    const bent = evaluatePose(m, { center: [0, 0, 0], unitScale: 1, clip: 0, time: 1 });
    // rotated 90 degrees about Z around (1, 0, 0): (2, -0.2) -> (1.2, 1)
    expect(bent.positions[last]).toBeCloseTo(1.2, 4);
    expect(bent.positions[last + 1]).toBeCloseTo(1, 4);
    // the root half does not move
    expect(bent.positions[0]).toBeCloseTo(0, 5);
  });

  it('rejects Draco-compressed files with a clear message', () => {
    const glb = writeGlb({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'], extensionsUsed: ['KHR_draco_mesh_compression'] }, new Uint8Array(0));
    expect(() => parseGltf(glb)).toThrow(ModelLoadError);
    expect(() => parseGltf(glb)).toThrow(/not supported/);
  });

  it('clip time: offset, speed, loop / once / ping-pong', () => {
    const a = { clip: 0, offset: 10, speed: 2, loop: 'loop' as const };
    expect(clipTime(10, 24, 1, a)).toBeCloseTo(0);
    expect(clipTime(16, 24, 1, a)).toBeCloseTo(0.5);
    expect(clipTime(28, 24, 1, a)).toBeCloseTo(0.5);
    expect(clipTime(28, 24, 1, { ...a, loop: 'once' })).toBeCloseTo(1);
    expect(clipTime(28, 24, 1, { ...a, loop: 'pingpong' })).toBeCloseTo(0.5);
    expect(clipTime(31, 24, 1, { ...a, loop: 'pingpong' })).toBeCloseTo(0.25);
  });
});

describe('OBJ', () => {
  it('parses quads, negative indices and computes normals', () => {
    const m = parseObj(['v 0 0 0', 'v 1 0 0', 'v 1 1 0', 'v 0 1 0', 'vt 0 0', 'f 1/1 2/1 3/1 4/1', 'f -4 -2 -1'].join('\n'));
    expect(m.triangleCount).toBe(3);
    const pose = evaluatePose(m, { center: [0, 0, 0], unitScale: 1, clip: -1, time: 0 });
    expect(Math.abs(pose.normals[2])).toBeCloseTo(1);
  });
});

function runtimeFrom(glb: Uint8Array, unitScale = 100): MeshRuntime {
  const model = parseGltf(glb);
  const rest = evaluatePose(model, { center: [0, 0, 0], unitScale, clip: -1, time: 0 });
  const bvh = buildBvh(rest.positions, model.indices);
  return { key: `test|${Math.random()}`, assetId: 'a', model, rest, bvh, center: [0, 0, 0], unitScale, parseMs: 0, bvhMs: 0, version: 1 };
}

describe('mesh surface shape and stroke binding', () => {
  it('pen ray hits the sphere with an offset and interpolated normals', () => {
    const rt = runtimeFrom(sphereGlb(32, 48), 100);
    putMeshRuntime({ ...rt, key: 'sph|0,0,0|100' });
    const node = { id: 'n1', shape: 'mesh', mesh: { asset: 'sph', center: [0, 0, 0], unitScale: 100 }, meshOffset: 2 };
    const shape = new MeshShape(node);
    const h = shape.intersect({ origin: [10, 20, 500], dir: [0, 0, -1] })!;
    expect(h).toBeTruthy();
    const r = Math.hypot(...h.point);
    expect(r).toBeGreaterThan(100.5);
    expect(r).toBeLessThan(102.5);
    expect(h.normal[2]).toBeGreaterThan(0.9);
    // silhouette: stop -> null, continue -> last depth
    meshEdit.silhouette = 'stop';
    expect(shape.closestToRay({ origin: [500, 0, 500], dir: [0, 0, -1] })).toBeNull();
    meshEdit.silhouette = 'continue';
    const c = shape.closestToRay({ origin: [500, 0, 500], dir: [0, 0, -1] })!;
    expect(c.point[2]).toBeCloseTo(500 - h.t, 3);
    meshEdit.silhouette = 'stop';
    // project + frame
    const pr = shape.project([0, 0, 300]);
    expect(pr[2]).toBeGreaterThan(100);
    expect(shape.frame([0, 300, 0]).normal[1]).toBeGreaterThan(0.99);
  });

  it('a stroke on the skinned strip bends with the bone', () => {
    const rt = runtimeFrom(skinnedStripGlb(16), 100);
    const node = { id: 'strip', shape: 'mesh', mesh: { asset: 'x', center: [0, 0, 0], unitScale: 100 }, meshAnim: { clip: 0, offset: 0, speed: 1, loop: 'once' as const } };
    // stroke along the strip centre line, 2 units above it
    const N = 21;
    const data = new Float32Array(N * SAMPLE_FLOATS);
    for (let i = 0; i < N; i++) {
      const o = i * SAMPLE_FLOATS;
      data[o + S_POS] = (200 * i) / (N - 1);
      data[o + S_POS + 2] = 2;
      data[o + 4] = 1;
      data[o + S_NORMAL + 2] = 1;
    }
    const mk = (): BakedStroke => ({ count: N, length: 200, data: data.slice(), meanWidth: 1, meanDensity: 1, copies: [] });
    const restBake = mk();
    applyMeshToBake(restBake, 's1', undefined, rt, meshPoseAt(rt, node, 0, 24));
    expect(restBake.data[(N - 1) * SAMPLE_FLOATS]).toBeCloseTo(200, 3);
    const bent = mk();
    applyMeshToBake(bent, 's1', undefined, rt, meshPoseAt(rt, node, 24, 24));
    const tip = (N - 1) * SAMPLE_FLOATS;
    // tip (200, 0, 2) rotates about (100, 0) by 90 degrees about Z -> (100, 100, 2)
    expect(bent.data[tip]).toBeCloseTo(100, 2);
    expect(bent.data[tip + 1]).toBeCloseTo(100, 2);
    expect(bent.data[tip + 2]).toBeCloseTo(2, 3);
    // first sample stays
    expect(bent.data[0]).toBeCloseTo(0, 3);
    // same frame twice -> identical (deterministic)
    const again = mk();
    applyMeshToBake(again, 's1', undefined, rt, meshPoseAt(rt, node, 24, 24));
    expect(Array.from(again.data)).toEqual(Array.from(bent.data));
  });
});
