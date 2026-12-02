/// <reference lib="webworker" />
/** Worker side of the BVH build (store.ts): positions + indices in, flat BVH arrays out (transferred). */
import { buildBvh } from './bvh';

interface Job {
  id: number;
  positions: Float32Array;
  indices: Uint32Array;
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, positions, indices } = e.data;
  try {
    const t0 = performance.now();
    const bvh = buildBvh(positions, indices);
    const ms = performance.now() - t0;
    (self as unknown as Worker).postMessage({ id, bvh, ms }, [bvh.bounds.buffer, bvh.nodes.buffer, bvh.tris.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
