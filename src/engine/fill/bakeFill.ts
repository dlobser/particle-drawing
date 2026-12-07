/**
 * Fill "bake" (pure CPU): the boundary strokes' baked samples -> fill triangles in the fill's local space,
 * packed as baked samples so they live in the shared sample buffer like any stroke (and every cache keyed
 * on bake versions / sample hashes - image cache, bake images - follows the fill for free).
 *
 * Contours are the boundaries' baked samples (so edits, shape keys, keyed transforms and modifiers that
 * displace the line, forces included, all move the fill), mapped into the fill's space with
 * inverse(fill model) x boundary model, simplified, projected onto their best-fit plane and triangulated
 * there (curves/fillTriangulate.ts).
 *
 * Sample layout of a fill (3 samples per triangle, see bake/layout.ts):
 *   pos = vertex (fill-local), tangent.xy = plane coordinates (texture space), side = plane u axis,
 *   normal = plane normal, colour = fill colour, opacity 1, arc = area up to and including the triangle.
 *   `length` = total area.
 */
import { mat4, vec3 } from 'gl-matrix';
import { planeBasis, simplifyRing, triangulateFill, type FillRule } from '../../curves/fillTriangulate';
import { type BakedStroke, SAMPLE_FLOATS, S_WIDTH, S_ARC, S_COLOR, S_DENSITY, S_DOTSIZE, S_JITTER, S_NORMAL, S_OPACITY, S_POS, S_SIDE, S_TAN } from '../bake/layout';

export interface FillBoundarySamples {
  data: Float32Array;
  count: number;
  /** Boundary model relative to the fill: inverse(fill model) x boundary model. */
  rel: mat4;
}

/** Simplification tolerance in fill units (baked samples are ~2 units apart). */
const SIMPLIFY_TOL = 0.05;

/** Rings (3D, fill-local) from boundary samples. */
export function fillRings(parts: FillBoundarySamples[]): number[][] {
  const rings: number[][] = [];
  const p = vec3.create();
  for (const b of parts) {
    if (b.count < 2) continue;
    const pts: number[] = [];
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS + S_POS;
      vec3.set(p, b.data[o], b.data[o + 1], b.data[o + 2]);
      vec3.transformMat4(p, p, b.rel);
      pts.push(p[0], p[1], p[2]);
    }
    const r = simplifyRing(pts, SIMPLIFY_TOL);
    if (r.length >= 9) rings.push(r);
  }
  return rings;
}

export function emptyFillBake(): BakedStroke {
  return { count: 0, length: 0, data: new Float32Array(0), meanWidth: 0, meanDensity: 1, copies: [] };
}

/** Triangulate rings and pack the triangles as samples. */
export function bakeFillRings(rings: number[][], rule: FillRule, color: readonly number[]): BakedStroke {
  if (!rings.length) return emptyFillBake();
  const basis = planeBasis(rings);
  const contours = rings.map((r) => {
    const n = r.length / 3;
    const xy = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = r[i * 3], y = r[i * 3 + 1], z = r[i * 3 + 2];
      xy[i * 2] = x * basis.u[0] + y * basis.u[1] + z * basis.u[2];
      xy[i * 2 + 1] = x * basis.v[0] + y * basis.v[1] + z * basis.v[2];
    }
    return { xy, xyz: r };
  });
  const mesh = triangulateFill(contours, rule);
  const triSamples = mesh.triangles * 3;
  if (!triSamples) return emptyFillBake();
  const count = triSamples + mesh.edgeCount * 2;
  const data = new Float32Array(count * SAMPLE_FLOATS);
  let cum = 0;
  for (let t = 0; t < mesh.triangles; t++) {
    const a = t * 3;
    const ux = (k: number) => mesh.uv[(a + k) * 2], uy = (k: number) => mesh.uv[(a + k) * 2 + 1];
    cum += Math.abs((ux(1) - ux(0)) * (uy(2) - uy(0)) - (ux(2) - ux(0)) * (uy(1) - uy(0))) / 2;
    for (let k = 0; k < 3; k++) {
      const o = (a + k) * SAMPLE_FLOATS;
      data[o + S_POS] = mesh.positions[(a + k) * 3];
      data[o + S_POS + 1] = mesh.positions[(a + k) * 3 + 1];
      data[o + S_POS + 2] = mesh.positions[(a + k) * 3 + 2];
      data[o + S_TAN] = ux(k);
      data[o + S_TAN + 1] = uy(k);
      data[o + S_OPACITY] = 1;
      data.set(basis.u, o + S_SIDE);
      data.set(basis.n, o + S_NORMAL);
      data[o + S_COLOR] = color[0] ?? 0;
      data[o + S_COLOR + 1] = color[1] ?? 0;
      data[o + S_COLOR + 2] = color[2] ?? 0;
      data[o + S_COLOR + 3] = color[3] ?? 1;
      data[o + S_DOTSIZE] = 1;
      data[o + S_DENSITY] = 1;
      data[o + S_JITTER] = 1;
      data[o + S_ARC] = cum;
    }
  }
  // region outline segments after the triangles (anti-aliasing fringe): side = outward direction
  for (let k = 0; k < mesh.edgeCount * 2; k++) {
    const e = k * 7;
    const o = (triSamples + k) * SAMPLE_FLOATS;
    data[o + S_POS] = mesh.edges[e];
    data[o + S_POS + 1] = mesh.edges[e + 1];
    data[o + S_POS + 2] = mesh.edges[e + 2];
    data[o + S_TAN] = mesh.edges[e + 3];
    data[o + S_TAN + 1] = mesh.edges[e + 4];
    data[o + S_TAN + 2] = 1;
    data[o + S_OPACITY] = 1;
    const nx = mesh.edges[e + 5], ny = mesh.edges[e + 6];
    data[o + S_SIDE] = basis.u[0] * nx + basis.v[0] * ny;
    data[o + S_SIDE + 1] = basis.u[1] * nx + basis.v[1] * ny;
    data[o + S_SIDE + 2] = basis.u[2] * nx + basis.v[2] * ny;
    data.set(basis.n, o + S_NORMAL);
    data[o + S_COLOR] = color[0] ?? 0;
    data[o + S_COLOR + 1] = color[1] ?? 0;
    data[o + S_COLOR + 2] = color[2] ?? 0;
    data[o + S_COLOR + 3] = color[3] ?? 1;
    data[o + S_ARC] = cum;
  }
  // every sample's width slot holds the triangle sample count (styles, picking and scatter read it)
  for (let k = 0; k < count; k++) data[k * SAMPLE_FLOATS + S_WIDTH] = triSamples;
  return { count, length: mesh.area, data, meanWidth: 0, meanDensity: 1, copies: [] };
}

/** Samples of a fill bake that are triangles (the rest are outline segments). */
export function fillTriangleSamples(data: Float32Array, count: number): number {
  if (!count) return 0;
  const n = data[S_WIDTH];
  return n > 0 && n <= count && n % 3 === 0 ? n : count - (count % 3);
}

/** A fill's bake also keeps its contour rings (fill-local xyz) for outlines (selection highlight). */
export type BakedFill = BakedStroke & { rings?: number[][] };

export function bakeFill(parts: FillBoundarySamples[], rule: FillRule, color: readonly number[]): BakedFill {
  const rings = fillRings(parts);
  const b: BakedFill = bakeFillRings(rings, rule, color);
  b.rings = rings;
  return b;
}
