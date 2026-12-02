/**
 * Bounding volume hierarchy over triangles, flat typed arrays (transferable to / from a worker).
 *
 *   bounds  6 floats per node (min xyz, max xyz)
 *   nodes   2 uints per node: [first, count]; count = 0 -> interior, children at first and first + 1
 *           (children always have larger indices than their parent, so refit runs backwards)
 *   tris    triangle indices in leaf order
 *
 * Built top-down with binned SAH (16 bins, leaves of <= 4 triangles). Queries: nearest ray hit
 * (two-sided Moller-Trumbore) and closest point (with barycentrics). `refitBvh` recomputes the bounds
 * for deformed vertex positions with the same topology (deforming meshes).
 */

export interface Bvh {
  bounds: Float32Array;
  nodes: Uint32Array;
  tris: Uint32Array;
  nodeCount: number;
}

export interface RayHit {
  tri: number;
  t: number;
  /** Barycentric weights of the triangle's 2nd and 3rd vertex (1st = 1 - u - v). */
  u: number;
  v: number;
}

export interface ClosestHit {
  tri: number;
  u: number;
  v: number;
  dist2: number;
  point: [number, number, number];
}

const BINS = 16;
const LEAF = 4;

export function buildBvh(pos: ArrayLike<number>, idx: ArrayLike<number>): Bvh {
  const T = Math.floor(idx.length / 3);
  const cen = new Float32Array(T * 3);
  const tb = new Float32Array(T * 6);
  for (let t = 0; t < T; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    for (let k = 0; k < 3; k++) {
      const x = pos[a + k], y = pos[b + k], z = pos[c + k];
      const lo = Math.min(x, y, z), hi = Math.max(x, y, z);
      tb[t * 6 + k] = lo;
      tb[t * 6 + 3 + k] = hi;
      cen[t * 3 + k] = (lo + hi) * 0.5;
    }
  }
  const tris = new Uint32Array(T);
  for (let i = 0; i < T; i++) tris[i] = i;
  const maxNodes = Math.max(1, 2 * T - 1);
  const bounds = new Float32Array(maxNodes * 6);
  const nodes = new Uint32Array(maxNodes * 2);
  let nodeCount = 1;

  const binCount = new Uint32Array(BINS);
  const binBox = new Float32Array(BINS * 6);
  const rightArea = new Float64Array(BINS);
  const rightCount = new Uint32Array(BINS);

  const setBounds = (n: number, s: number, e: number) => {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = s; i < e; i++) {
      const o = tris[i] * 6;
      if (tb[o] < x0) x0 = tb[o];
      if (tb[o + 1] < y0) y0 = tb[o + 1];
      if (tb[o + 2] < z0) z0 = tb[o + 2];
      if (tb[o + 3] > x1) x1 = tb[o + 3];
      if (tb[o + 4] > y1) y1 = tb[o + 4];
      if (tb[o + 5] > z1) z1 = tb[o + 5];
    }
    const b = n * 6;
    bounds[b] = x0; bounds[b + 1] = y0; bounds[b + 2] = z0; bounds[b + 3] = x1; bounds[b + 4] = y1; bounds[b + 5] = z1;
  };
  const area = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    return dx < 0 ? 0 : dx * dy + dy * dz + dz * dx;
  };

  // stack of [node, start, end]
  const stack: number[] = [0, 0, T];
  while (stack.length) {
    const e = stack.pop()!, s = stack.pop()!, n = stack.pop()!;
    setBounds(n, s, e);
    const count = e - s;
    if (count <= LEAF) {
      nodes[n * 2] = s;
      nodes[n * 2 + 1] = count;
      continue;
    }
    // centroid bounds
    let c0x = Infinity, c0y = Infinity, c0z = Infinity, c1x = -Infinity, c1y = -Infinity, c1z = -Infinity;
    for (let i = s; i < e; i++) {
      const o = tris[i] * 3;
      const x = cen[o], y = cen[o + 1], z = cen[o + 2];
      if (x < c0x) c0x = x; if (x > c1x) c1x = x;
      if (y < c0y) c0y = y; if (y > c1y) c1y = y;
      if (z < c0z) c0z = z; if (z > c1z) c1z = z;
    }
    const ext = [c1x - c0x, c1y - c0y, c1z - c0z];
    const lo = [c0x, c0y, c0z];
    let bestAxis = -1, bestSplit = -1, bestCost = Infinity;
    for (let axis = 0; axis < 3; axis++) {
      if (ext[axis] <= 1e-12) continue;
      binCount.fill(0);
      for (let b = 0; b < BINS; b++) {
        binBox[b * 6] = binBox[b * 6 + 1] = binBox[b * 6 + 2] = Infinity;
        binBox[b * 6 + 3] = binBox[b * 6 + 4] = binBox[b * 6 + 5] = -Infinity;
      }
      const scale = BINS / ext[axis];
      for (let i = s; i < e; i++) {
        const t = tris[i];
        let b = Math.floor((cen[t * 3 + axis] - lo[axis]) * scale);
        if (b >= BINS) b = BINS - 1;
        binCount[b]++;
        const o = t * 6, bo = b * 6;
        for (let k = 0; k < 3; k++) {
          if (tb[o + k] < binBox[bo + k]) binBox[bo + k] = tb[o + k];
          if (tb[o + 3 + k] > binBox[bo + 3 + k]) binBox[bo + 3 + k] = tb[o + 3 + k];
        }
      }
      // sweep from the right
      let rx0 = Infinity, ry0 = Infinity, rz0 = Infinity, rx1 = -Infinity, ry1 = -Infinity, rz1 = -Infinity, rc = 0;
      for (let b = BINS - 1; b > 0; b--) {
        const bo = b * 6;
        if (binCount[b]) {
          rx0 = Math.min(rx0, binBox[bo]); ry0 = Math.min(ry0, binBox[bo + 1]); rz0 = Math.min(rz0, binBox[bo + 2]);
          rx1 = Math.max(rx1, binBox[bo + 3]); ry1 = Math.max(ry1, binBox[bo + 4]); rz1 = Math.max(rz1, binBox[bo + 5]);
        }
        rc += binCount[b];
        rightArea[b] = area(rx0, ry0, rz0, rx1, ry1, rz1);
        rightCount[b] = rc;
      }
      let lx0 = Infinity, ly0 = Infinity, lz0 = Infinity, lx1 = -Infinity, ly1 = -Infinity, lz1 = -Infinity, lc = 0;
      for (let b = 0; b < BINS - 1; b++) {
        const bo = b * 6;
        if (binCount[b]) {
          lx0 = Math.min(lx0, binBox[bo]); ly0 = Math.min(ly0, binBox[bo + 1]); lz0 = Math.min(lz0, binBox[bo + 2]);
          lx1 = Math.max(lx1, binBox[bo + 3]); ly1 = Math.max(ly1, binBox[bo + 4]); lz1 = Math.max(lz1, binBox[bo + 5]);
        }
        lc += binCount[b];
        const rcount = rightCount[b + 1];
        if (!lc || !rcount) continue;
        const cost = lc * area(lx0, ly0, lz0, lx1, ly1, lz1) + rcount * rightArea[b + 1];
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestSplit = b;
        }
      }
    }
    let mid: number;
    if (bestAxis < 0) {
      // all centroids coincide: split the range in half
      mid = s + (count >> 1);
    } else {
      const scale = BINS / ext[bestAxis];
      let i = s, j = e - 1;
      while (i <= j) {
        let b = Math.floor((cen[tris[i] * 3 + bestAxis] - lo[bestAxis]) * scale);
        if (b >= BINS) b = BINS - 1;
        if (b <= bestSplit) i++;
        else {
          const tmp = tris[i];
          tris[i] = tris[j];
          tris[j] = tmp;
          j--;
        }
      }
      mid = i;
      if (mid === s || mid === e) mid = s + (count >> 1);
    }
    const left = nodeCount;
    nodeCount += 2;
    nodes[n * 2] = left;
    nodes[n * 2 + 1] = 0;
    stack.push(left + 1, mid, e, left, s, mid);
  }
  return { bounds: bounds.slice(0, nodeCount * 6), nodes: nodes.slice(0, nodeCount * 2), tris, nodeCount };
}

/** Bounds for new vertex positions (same triangles): a new bounds array. */
export function refitBvh(bvh: Bvh, pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const b = new Float32Array(bvh.nodeCount * 6);
  for (let n = bvh.nodeCount - 1; n >= 0; n--) {
    const first = bvh.nodes[n * 2], count = bvh.nodes[n * 2 + 1];
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    if (count > 0) {
      for (let i = first; i < first + count; i++) {
        const t = bvh.tris[i];
        for (let k = 0; k < 3; k++) {
          const v = idx[t * 3 + k] * 3;
          const x = pos[v], y = pos[v + 1], z = pos[v + 2];
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
      }
    } else {
      for (const c of [first, first + 1]) {
        const o = c * 6;
        x0 = Math.min(x0, b[o]); y0 = Math.min(y0, b[o + 1]); z0 = Math.min(z0, b[o + 2]);
        x1 = Math.max(x1, b[o + 3]); y1 = Math.max(y1, b[o + 4]); z1 = Math.max(z1, b[o + 5]);
      }
    }
    const o = n * 6;
    b[o] = x0; b[o + 1] = y0; b[o + 2] = z0; b[o + 3] = x1; b[o + 4] = y1; b[o + 5] = z1;
  }
  return b;
}

const stackBuf = new Uint32Array(256);

/** Slab test: entry distance or Infinity. */
function boxEntry(b: Float32Array, o: number, ox: number, oy: number, oz: number, ix: number, iy: number, iz: number, tmax: number): number {
  let t0 = (b[o] - ox) * ix, t1 = (b[o + 3] - ox) * ix;
  let tmin = Math.min(t0, t1), tmx = Math.max(t0, t1);
  t0 = (b[o + 1] - oy) * iy; t1 = (b[o + 4] - oy) * iy;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmx = Math.min(tmx, Math.max(t0, t1));
  t0 = (b[o + 2] - oz) * iz; t1 = (b[o + 5] - oz) * iz;
  tmin = Math.max(tmin, Math.min(t0, t1)); tmx = Math.min(tmx, Math.max(t0, t1));
  if (tmx < Math.max(tmin, 0) || tmin > tmax || tmx !== tmx) return Infinity;
  return Math.max(tmin, 0);
}

/**
 * Nearest triangle hit along origin + t * dir, t in (tMin, tMax). Two-sided. `bounds` overrides the
 * BVH's own bounds (a refit for a deformed pose; then pass the deformed positions too).
 */
export function raycastBvh(
  bvh: Bvh, pos: ArrayLike<number>, idx: ArrayLike<number>, origin: ArrayLike<number>, dir: ArrayLike<number>,
  tMax = Infinity, bounds: Float32Array = bvh.bounds, tMin = 0,
): RayHit | null {
  const ox = origin[0], oy = origin[1], oz = origin[2], dx = dir[0], dy = dir[1], dz = dir[2];
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let best: RayHit | null = null;
  let bestT = tMax;
  if (!bvh.nodeCount || boxEntry(bounds, 0, ox, oy, oz, ix, iy, iz, bestT) === Infinity) return null;
  const stack = stackBuf;
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp];
    const first = bvh.nodes[n * 2], count = bvh.nodes[n * 2 + 1];
    if (count > 0) {
      for (let i = first; i < first + count; i++) {
        const t = bvh.tris[i];
        const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
        const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-20) continue;
        const inv = 1 / det;
        const tx = ox - pos[a], ty = oy - pos[a + 1], tz = oz - pos[a + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (tt > tMin && tt < bestT) {
          bestT = tt;
          best = { tri: t, t: tt, u, v };
        }
      }
      continue;
    }
    const l = first, r = first + 1;
    const dl = boxEntry(bounds, l * 6, ox, oy, oz, ix, iy, iz, bestT);
    const dr = boxEntry(bounds, r * 6, ox, oy, oz, ix, iy, iz, bestT);
    if (sp + 2 > stack.length) break;
    // push the farther child first so the nearer one is popped first
    if (dl <= dr) {
      if (dr !== Infinity) stack[sp++] = r;
      if (dl !== Infinity) stack[sp++] = l;
    } else {
      if (dl !== Infinity) stack[sp++] = l;
      if (dr !== Infinity) stack[sp++] = r;
    }
  }
  return best;
}

function boxDist2(b: Float32Array, o: number, x: number, y: number, z: number): number {
  const dx = Math.max(b[o] - x, 0, x - b[o + 3]);
  const dy = Math.max(b[o + 1] - y, 0, y - b[o + 4]);
  const dz = Math.max(b[o + 2] - z, 0, z - b[o + 5]);
  return dx * dx + dy * dy + dz * dz;
}

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(
  px: number, py: number, pz: number, pos: ArrayLike<number>, a: number, b: number, c: number, out: { u: number; v: number; x: number; y: number; z: number },
): void {
  const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
  const abx = pos[b] - ax, aby = pos[b + 1] - ay, abz = pos[b + 2] - az;
  const acx = pos[c] - ax, acy = pos[c + 1] - ay, acz = pos[c + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u: number, v: number;
  if (d1 <= 0 && d2 <= 0) { u = 0; v = 0; }
  else {
    const bpx = px - pos[b], bpy = py - pos[b + 1], bpz = pz - pos[b + 2];
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { u = 1; v = 0; }
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { u = d1 / (d1 - d3); v = 0; }
      else {
        const cpx = px - pos[c], cpy = py - pos[c + 1], cpz = pz - pos[c + 2];
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { u = 0; v = 1; }
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { u = 0; v = d2 / (d2 - d6); }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); u = 1 - w; v = w; }
            else {
              const denom = 1 / (va + vb + vc);
              u = vb * denom;
              v = vc * denom;
            }
          }
        }
      }
    }
  }
  out.u = u;
  out.v = v;
  out.x = ax + abx * u + acx * v;
  out.y = ay + aby * u + acy * v;
  out.z = az + abz * u + acz * v;
}

const tmpCP = { u: 0, v: 0, x: 0, y: 0, z: 0 };

/** Closest point on the mesh to p (within sqrt(maxDist2)). */
export function closestPointBvh(
  bvh: Bvh, pos: ArrayLike<number>, idx: ArrayLike<number>, p: ArrayLike<number>, maxDist2 = Infinity, bounds: Float32Array = bvh.bounds,
): ClosestHit | null {
  const x = p[0], y = p[1], z = p[2];
  let best: ClosestHit | null = null;
  let bestD = maxDist2;
  if (!bvh.nodeCount) return null;
  const stack = stackBuf;
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp];
    if (boxDist2(bounds, n * 6, x, y, z) >= bestD) continue;
    const first = bvh.nodes[n * 2], count = bvh.nodes[n * 2 + 1];
    if (count > 0) {
      for (let i = first; i < first + count; i++) {
        const t = bvh.tris[i];
        closestOnTriangle(x, y, z, pos, idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3, tmpCP);
        const dx = tmpCP.x - x, dy = tmpCP.y - y, dz = tmpCP.z - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = { tri: t, u: tmpCP.u, v: tmpCP.v, dist2: d, point: [tmpCP.x, tmpCP.y, tmpCP.z] };
        }
      }
      continue;
    }
    const l = first, r = first + 1;
    const dl = boxDist2(bounds, l * 6, x, y, z), dr = boxDist2(bounds, r * 6, x, y, z);
    if (sp + 2 > stack.length) break;
    if (dl <= dr) {
      if (dr < bestD) stack[sp++] = r;
      if (dl < bestD) stack[sp++] = l;
    } else {
      if (dl < bestD) stack[sp++] = l;
      if (dr < bestD) stack[sp++] = r;
    }
  }
  return best;
}

/** Interpolated, normalised vertex normal at barycentric (u, v) of a triangle. */
export function interpNormal(nrm: ArrayLike<number>, idx: ArrayLike<number>, tri: number, u: number, v: number): [number, number, number] {
  const a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3, c = idx[tri * 3 + 2] * 3;
  const w = 1 - u - v;
  const x = nrm[a] * w + nrm[b] * u + nrm[c] * v;
  const y = nrm[a + 1] * w + nrm[b + 1] * u + nrm[c + 1] * v;
  const z = nrm[a + 2] * w + nrm[b + 2] * u + nrm[c + 2] * v;
  const l = Math.hypot(x, y, z);
  if (l < 1e-12) return [0, 0, 1];
  return [x / l, y / l, z / l];
}

/** Geometric normal of a triangle (pos given). */
export function faceNormal(pos: ArrayLike<number>, idx: ArrayLike<number>, tri: number): [number, number, number] {
  const a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3, c = idx[tri * 3 + 2] * 3;
  const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
  const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Point at barycentric (u, v) of a triangle. */
export function baryPoint(pos: ArrayLike<number>, idx: ArrayLike<number>, tri: number, u: number, v: number): [number, number, number] {
  const a = idx[tri * 3] * 3, b = idx[tri * 3 + 1] * 3, c = idx[tri * 3 + 2] * 3;
  const w = 1 - u - v;
  return [pos[a] * w + pos[b] * u + pos[c] * v, pos[a + 1] * w + pos[b + 1] * u + pos[c + 1] * v, pos[a + 2] * w + pos[b + 2] * u + pos[c + 2] * v];
}
