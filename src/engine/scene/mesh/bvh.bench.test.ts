/**
 * BVH timing on a ~1M-triangle sphere (rays from a camera, closest points). Skipped unless
 * MESH_BENCH=1:  MESH_BENCH=1 npx vitest run src/engine/scene/mesh/bvh.bench.test.ts
 */
import { describe, expect, it } from 'vitest';
import { buildBvh, closestPointBvh, raycastBvh } from './bvh';

function sphere(rings: number, segs: number) {
  const pos: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const th = (r / rings) * Math.PI;
    for (let s = 0; s <= segs; s++) {
      const ph = (s / segs) * Math.PI * 2;
      // a bumpy sphere so triangles are not all alike
      const k = 100 * (1 + 0.05 * Math.sin(7 * th) * Math.cos(5 * ph));
      pos.push(k * Math.sin(th) * Math.sin(ph), k * Math.cos(th), k * Math.sin(th) * Math.cos(ph));
    }
  }
  const W = segs + 1;
  const idx: number[] = [];
  for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) {
    const a = r * W + s, b = a + W;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}

describe.skipIf(!process.env.MESH_BENCH)('BVH bench', () => {
  it('1M triangles: build, rays, closest points', () => {
    const { pos, idx } = sphere(500, 1000);
    const tris = idx.length / 3;
    let t0 = performance.now();
    const bvh = buildBvh(pos, idx);
    const build = performance.now() - t0;
    const rays = 20000;
    let hits = 0;
    t0 = performance.now();
    for (let i = 0; i < rays; i++) {
      const x = ((i * 37) % 200) - 100, y = ((i * 91) % 200) - 100;
      const o = [0, 0, 1000];
      const d = [x / 1000, y / 1000, -1];
      if (raycastBvh(bvh, pos, idx, o, d)) hits++;
    }
    const rayUs = ((performance.now() - t0) / rays) * 1000;
    t0 = performance.now();
    for (let i = 0; i < 5000; i++) closestPointBvh(bvh, pos, idx, [((i * 13) % 300) - 150, ((i * 29) % 300) - 150, ((i * 7) % 300) - 150]);
    const cpUs = ((performance.now() - t0) / 5000) * 1000;
    console.log(`BVH bench: ${tris} triangles, ${bvh.nodeCount} nodes, build ${build.toFixed(0)} ms, ray ${rayUs.toFixed(1)} us (${hits}/${rays} hit), closest point ${cpUs.toFixed(1)} us`);
    expect(rayUs).toBeLessThan(1000);
  }, 120000);
});
