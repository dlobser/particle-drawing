import { describe, expect, it } from 'vitest';
import { planeBasis, pointInContours, ringArea, simplifyRing, triangulateFill, type FillContour } from './fillTriangulate';

const ring = (pts: [number, number][], z = 0): FillContour => ({ xy: pts.flat(), xyz: pts.flatMap(([x, y]) => [x, y, z]) });
const square = (x: number, y: number, s: number, cw = false): FillContour => {
  const p: [number, number][] = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  return ring(cw ? p.reverse() : p);
};
const circle = (cx: number, cy: number, r: number, n = 64): FillContour =>
  ring([...Array(n).keys()].map((i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)] as [number, number]));

/** Even-odd coverage of a point by the mesh triangles (count of triangles containing it). */
function covered(mesh: ReturnType<typeof triangulateFill>, x0: number, y0: number): number {
  // nudge off shared triangle edges (diagonals through the test point)
  const x = x0 + 0.0123, y = y0 + 0.0071;
  let n = 0;
  for (let t = 0; t < mesh.triangles; t++) {
    const p = [0, 1, 2].map((k) => [mesh.uv[(t * 3 + k) * 2], mesh.uv[(t * 3 + k) * 2 + 1]]);
    const s = (a: number[], b: number[]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const d1 = s(p[0], p[1]), d2 = s(p[1], p[2]), d3 = s(p[2], p[0]);
    const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
    if (!(neg && pos)) n++;
  }
  return n;
}

describe('triangulateFill', () => {
  it('fills a square exactly', () => {
    const m = triangulateFill([square(0, 0, 10)]);
    expect(m.area).toBeCloseTo(100, 6);
    expect(m.triangles).toBe(2);
    expect(covered(m, 5, 5)).toBe(1);
    expect(covered(m, 15, 5)).toBe(0);
  });

  it('cuts a hole (even-odd, either orientation) and keeps an island inside it', () => {
    for (const cw of [false, true]) {
      const m = triangulateFill([square(0, 0, 30), square(10, 10, 10, cw)]);
      expect(m.area).toBeCloseTo(900 - 100, 6);
      expect(covered(m, 15, 15)).toBe(0);
      expect(covered(m, 5, 5)).toBe(1);
    }
    const island = triangulateFill([square(0, 0, 30), square(5, 5, 20), square(12, 12, 6)]);
    expect(island.area).toBeCloseTo(900 - 400 + 36, 6);
    expect(covered(island, 15, 15)).toBe(1);
    expect(covered(island, 8, 8)).toBe(0);
    expect(covered(island, 2, 2)).toBe(1);
  });

  it('non-zero rule fills a same-direction inner contour', () => {
    const m = triangulateFill([square(0, 0, 30), square(10, 10, 10)], 'nonzero');
    expect(m.area).toBeCloseTo(900, 6);
    const hole = triangulateFill([square(0, 0, 30), square(10, 10, 10, true)], 'nonzero');
    expect(hole.area).toBeCloseTo(800, 6);
  });

  it('fills a circle with its polygon area and no overlaps', () => {
    const c = circle(0, 0, 50, 128);
    const m = triangulateFill([c]);
    expect(m.area).toBeCloseTo(Math.abs(ringArea(c.xy)), 4);
    for (const [x, y] of [[0, 0], [30, 20], [-40, 0], [0, -45]]) expect(covered(m, x + 0.013, y + 0.007)).toBe(1);
  });

  it('self-intersecting outline (bow tie, star) fills even-odd without failing', () => {
    const bow = triangulateFill([ring([[0, 0], [10, 10], [10, 0], [0, 10]])]);
    expect(bow.area).toBeCloseTo(50, 6);
    expect(covered(bow, 2, 5)).toBe(1);
    expect(covered(bow, 5, 2)).toBe(0);
    // five-point star: even-odd leaves the pentagon in the middle empty
    const star = ring([0, 2, 4, 1, 3].map((k) => [Math.cos((k / 5) * Math.PI * 2 + Math.PI / 2) * 10, Math.sin((k / 5) * Math.PI * 2 + Math.PI / 2) * 10] as [number, number]));
    expect(covered(triangulateFill([star]), 0, 0.01)).toBe(0);
    expect(covered(triangulateFill([star], 'nonzero'), 0, 0.01)).toBe(1);
  });

  it('crossing contours fill their symmetric difference', () => {
    const m = triangulateFill([square(0, 0, 10), square(5, 5, 10)]);
    expect(m.area).toBeCloseTo(200 - 50, 6);
    expect(covered(m, 7, 7)).toBe(0);
  });

  it('degenerate input gives an empty mesh', () => {
    expect(triangulateFill([]).triangles).toBe(0);
    expect(triangulateFill([ring([[0, 0], [1, 1]])]).triangles).toBe(0);
    expect(triangulateFill([ring([[0, 0], [5, 5], [10, 10]])]).area).toBe(0); // collinear
    expect(triangulateFill([ring([[0, 0], [0, 0], [0, 0], [0, 0]])]).triangles).toBe(0);
    expect(triangulateFill([ring([[0, 0], [NaN, 1], [3, 3]])]).triangles).toBeGreaterThanOrEqual(0);
  });

  it('an open stroke is closed with a straight segment (contour is a ring)', () => {
    // a U shape: the closing segment runs across the top
    const m = triangulateFill([ring([[0, 10], [0, 0], [10, 0], [10, 10]])]);
    expect(m.area).toBeCloseTo(100, 6);
  });

  it('lifts vertices back to 3D along their edges', () => {
    const c: FillContour = { xy: [0, 0, 10, 0, 10, 10, 0, 10], xyz: [0, 0, 0, 10, 0, 0, 10, 10, 5, 0, 10, 5] };
    const m = triangulateFill([c]);
    for (let i = 0; i < m.triangles * 3; i++) expect(m.positions[i * 3 + 2]).toBeCloseTo(m.uv[i * 2 + 1] / 2, 6);
  });

  it('many crossing scribbles stay fast and finite', () => {
    const pts: [number, number][] = [];
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) pts.push([rnd() * 100, rnd() * 100]);
    const t0 = performance.now();
    const m = triangulateFill([ring(pts)]);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(m.positions.every(Number.isFinite)).toBe(true);
    expect(m.area).toBeGreaterThan(0);
    expect(m.area).toBeLessThanOrEqual(100 * 100 + 1e-6);
  });
});

describe('fill helpers', () => {
  it('pointInContours: even-odd with a hole', () => {
    const rings = [square(0, 0, 30).xy, square(10, 10, 10).xy];
    expect(pointInContours(5, 5, rings)).toBe(true);
    expect(pointInContours(15, 15, rings)).toBe(false);
    expect(pointInContours(35, 15, rings)).toBe(false);
  });

  it('planeBasis: z = 0 contours keep surface coordinates; tilted planes get an orthonormal basis', () => {
    const b = planeBasis([square(0, 0, 10, true).xyz]);
    expect(b.u).toEqual([1, 0, 0]);
    expect(b.v).toEqual([0, 1, 0]);
    const tilted = planeBasis([[0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10]]); // the xz plane
    expect(Math.abs(tilted.n[1])).toBeCloseTo(1, 6);
    const dot = tilted.u[0] * tilted.v[0] + tilted.u[1] * tilted.v[1] + tilted.u[2] * tilted.v[2];
    expect(dot).toBeCloseTo(0, 9);
  });

  it('simplifyRing removes collinear points and duplicates, keeps corners', () => {
    const pts: number[] = [];
    for (let i = 0; i <= 10; i++) pts.push(i, 0, 0);
    for (let i = 1; i <= 10; i++) pts.push(10, i, 0);
    pts.push(10, 10, 0, 0, 10, 0, 0, 0, 0);
    const out = simplifyRing(pts, 0.01);
    expect(out.length / 3).toBe(4);
  });
});

describe('fill outline edges (anti-aliasing fringe)', () => {
  it('trace the region boundary with outward normals', () => {
    const m = triangulateFill([square(0, 0, 30), square(10, 10, 10)]);
    let len = 0;
    for (let i = 0; i < m.edgeCount; i++) {
      const o = i * 14;
      const [x0, y0, x1, y1, nx, ny] = [m.edges[o + 3], m.edges[o + 4], m.edges[o + 10], m.edges[o + 11], m.edges[o + 5], m.edges[o + 6]];
      len += Math.hypot(x1 - x0, y1 - y0);
      // a point just outside the segment is not covered, just inside is
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      expect(covered(m, mx + nx * 0.5 - 0.0123, my + ny * 0.5 - 0.0071)).toBe(0);
      expect(covered(m, mx - nx * 0.5 - 0.0123, my - ny * 0.5 - 0.0071)).toBe(1);
    }
    // the whole outline: 4 x 30 + 4 x 10 (horizontal edges included)
    expect(len).toBeCloseTo(160, 6);
  });
});
