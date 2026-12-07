/**
 * Fill geometry (pure maths): turn a set of closed contours into triangles with the even-odd (or
 * non-zero) rule.
 *
 * Method: slab (trapezoid) decomposition. Every contour edge is a straight segment in the fill's 2D
 * plane; the plane is cut into horizontal slabs at every vertex height and at every height where two
 * edges cross. Inside a slab no two edges cross, so sorting the edges by x and pairing them by the fill
 * rule gives trapezoids that cover exactly the filled region. That makes the rule exact for any input:
 * holes, islands inside holes, contours that cross each other and self-intersecting outlines all fill
 * the way an SVG even-odd path would, and nothing can loop or fail (degenerate edges are skipped).
 * Trapezoids that continue between slabs with the same pair of edges are merged, so a simple polygon
 * gets about one triangle per vertex.
 *
 * Every contour carries its 3D points too (fill-local space): output vertices are lifted back to 3D by
 * interpolating along their edge, so contours that are not quite planar (strokes on curved surfaces)
 * still get a surface that passes through them, triangulated in the best-fit plane.
 */

export type FillRule = 'evenodd' | 'nonzero';

export interface FillContour {
  /** 2D plane coordinates, 2 per point. */
  xy: ArrayLike<number>;
  /** 3D points (fill-local), 3 per point; same count as xy. */
  xyz: ArrayLike<number>;
}

export interface FillMesh {
  /** 3 vertices per triangle, xyz each. */
  positions: Float32Array;
  /** Plane coordinates of each vertex (xy), for texture mapping. */
  uv: Float32Array;
  triangles: number;
  /** Covered area in plane units (sum of the triangles). */
  area: number;
  /**
   * Boundary segments of the filled region (for an anti-aliasing fringe), 2 vertices each, 7 numbers per
   * vertex: x y z (3D), u v (plane), nx ny (unit outward direction in the plane).
   */
  edges: Float32Array;
  edgeCount: number;
}

interface Edge {
  x0: number; y0: number; x1: number; y1: number;
  p0: [number, number, number]; p1: [number, number, number];
  /** +1 when the contour runs upwards (y increasing) along the edge, else -1. */
  dir: number;
  id: number;
}

const xAt = (e: Edge, y: number) => (e.y1 === e.y0 ? e.x0 : e.x0 + ((e.x1 - e.x0) * (y - e.y0)) / (e.y1 - e.y0));

function liftAt(e: Edge, y: number, out: number[]) {
  const t = e.y1 === e.y0 ? 0 : Math.min(1, Math.max(0, (y - e.y0) / (e.y1 - e.y0)));
  out.push(e.p0[0] + (e.p1[0] - e.p0[0]) * t, e.p0[1] + (e.p1[1] - e.p0[1]) * t, e.p0[2] + (e.p1[2] - e.p0[2]) * t);
}

function buildEdges(contours: FillContour[]): Edge[] {
  const edges: Edge[] = [];
  for (const c of contours) {
    const n = Math.min(Math.floor(c.xy.length / 2), Math.floor(c.xyz.length / 3));
    if (n < 3) continue;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = c.xy[i * 2], ay = c.xy[i * 2 + 1], bx = c.xy[j * 2], by = c.xy[j * 2 + 1];
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) continue;
      if (ay === by) continue; // horizontal edges bound no slab
      const pa: [number, number, number] = [c.xyz[i * 3], c.xyz[i * 3 + 1], c.xyz[i * 3 + 2]];
      const pb: [number, number, number] = [c.xyz[j * 3], c.xyz[j * 3 + 1], c.xyz[j * 3 + 2]];
      if (ay < by) edges.push({ x0: ax, y0: ay, x1: bx, y1: by, p0: pa, p1: pb, dir: 1, id: edges.length });
      else edges.push({ x0: bx, y0: by, x1: ax, y1: ay, p0: pb, p1: pa, dir: -1, id: edges.length });
    }
  }
  return edges;
}

/** Triangulate contours with a fill rule. Empty / degenerate input gives an empty mesh. */
export function triangulateFill(contours: FillContour[], rule: FillRule = 'evenodd'): FillMesh {
  const edges = buildEdges(contours);
  const pos: number[] = [];
  const uv: number[] = [];
  const sides: number[] = [];
  let area = 0;
  if (!edges.length) return { positions: new Float32Array(0), uv: new Float32Array(0), triangles: 0, area: 0, edges: new Float32Array(0), edgeCount: 0 };
  const side = (e: Edge, ya: number, yb: number, out: number) => {
    const xa = xAt(e, ya), xb = xAt(e, yb);
    const dx = xb - xa, dy = yb - ya;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-9)) return;
    // outward = perpendicular towards -x for a left side (out = -1), +x for a right side (out = 1)
    const nx = (out * dy) / len, ny = (-out * dx) / len;
    for (const [x, y] of [[xa, ya], [xb, yb]]) {
      const p: number[] = [];
      liftAt(e, y, p);
      sides.push(p[0], p[1], p[2], x, y, nx, ny);
    }
  };

  const ys = new Float64Array(edges.length * 2);
  edges.forEach((e, i) => {
    ys[i * 2] = e.y0;
    ys[i * 2 + 1] = e.y1;
  });
  ys.sort();
  const levels: number[] = [];
  for (const y of ys) if (!levels.length || y > levels[levels.length - 1]) levels.push(y);
  const byStart = [...edges].sort((a, b) => a.y0 - b.y0);

  // open trapezoids: pair key -> start height
  let open = new Map<string, { L: Edge; R: Edge; y: number }>();
  const emit = (L: Edge, R: Edge, ya: number, yb: number) => {
    if (!(yb > ya)) return;
    const la = xAt(L, ya), ra = xAt(R, ya), lb = xAt(L, yb), rb = xAt(R, yb);
    const wa = ra - la, wb = rb - lb;
    const tri = (pts: [Edge, number][]) => {
      // pts: (edge, y) corners; 2D from the edge, 3D lifted along it
      const xy = pts.map(([e, y]) => [xAt(e, y), y]);
      const a2 = ((xy[1][0] - xy[0][0]) * (xy[2][1] - xy[0][1]) - (xy[2][0] - xy[0][0]) * (xy[1][1] - xy[0][1])) / 2;
      if (!(Math.abs(a2) > 1e-12)) return;
      area += Math.abs(a2);
      for (let k = 0; k < 3; k++) {
        liftAt(pts[k][0], pts[k][1], pos);
        uv.push(xy[k][0], xy[k][1]);
      }
    };
    if (wa > 1e-12) tri([[L, ya], [R, ya], [R, yb]]);
    if (wb > 1e-12) tri([[L, ya], [R, yb], [L, yb]]);
    if (wa > 1e-12 || wb > 1e-12) {
      side(L, ya, yb, -1);
      side(R, ya, yb, 1);
    }
  };

  let active: Edge[] = [];
  let next = 0;
  for (let li = 0; li + 1 < levels.length; li++) {
    const ya = levels[li], yb = levels[li + 1];
    active = active.filter((e) => e.y1 > ya);
    while (next < byStart.length && byStart[next].y0 <= ya) {
      if (byStart[next].y1 > ya) active.push(byStart[next]);
      next++;
    }
    if (active.length < 2) {
      for (const t of open.values()) emit(t.L, t.R, t.y, ya);
      open = new Map();
      continue;
    }
    // split the slab where edges cross
    const cuts = crossings(active, ya, yb);
    let y0 = ya;
    for (let ci = 0; ci <= cuts.length; ci++) {
      const y1 = ci < cuts.length ? cuts[ci] : yb;
      if (!(y1 > y0)) continue;
      const mid = (y0 + y1) / 2;
      const sorted = active.map((e) => ({ e, x: xAt(e, mid) })).sort((a, b) => a.x - b.x || a.e.id - b.e.id);
      const now = new Map<string, { L: Edge; R: Edge }>();
      let w = 0;
      for (let i = 0; i + 1 < sorted.length; i++) {
        w += rule === 'nonzero' ? sorted[i].e.dir : 1;
        const inside = rule === 'nonzero' ? w !== 0 : (w & 1) === 1;
        if (!inside) continue;
        const L = sorted[i].e, R = sorted[i + 1].e;
        now.set(`${L.id}|${R.id}`, { L, R });
      }
      const nextOpen = new Map<string, { L: Edge; R: Edge; y: number }>();
      for (const [k, t] of open) {
        if (now.has(k)) nextOpen.set(k, t);
        else emit(t.L, t.R, t.y, y0);
      }
      for (const [k, t] of now) if (!nextOpen.has(k)) nextOpen.set(k, { ...t, y: y0 });
      open = nextOpen;
      y0 = y1;
    }
    // edges ending at yb close their trapezoids at the next level's start (handled by the next slab)
  }
  const last = levels[levels.length - 1];
  for (const t of open.values()) emit(t.L, t.R, t.y, last);
  horizontalSides(contours, rule, sides);
  return { positions: new Float32Array(pos), uv: new Float32Array(uv), triangles: pos.length / 9, area, edges: new Float32Array(sides), edgeCount: sides.length / 14 };
}

/**
 * Horizontal contour edges bound no slab, so the slab sides miss them: add the ones with the region on
 * exactly one side (tested just above and below the middle), facing away from it.
 */
function horizontalSides(contours: FillContour[], rule: FillRule, sides: number[]) {
  const rings = contours.map((c) => c.xy);
  for (const c of contours) {
    const n = Math.min(Math.floor(c.xy.length / 2), Math.floor(c.xyz.length / 3));
    if (n < 3) continue;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = c.xy[i * 2], ay = c.xy[i * 2 + 1], bx = c.xy[j * 2], by = c.xy[j * 2 + 1];
      if (ay !== by || ax === bx || !Number.isFinite(ax) || !Number.isFinite(bx) || !Number.isFinite(ay)) continue;
      const mx = (ax + bx) / 2;
      const eps = Math.max(1e-6, Math.abs(bx - ax) * 1e-6);
      const above = pointInContours(mx, ay + eps, rings, rule), below = pointInContours(mx, ay - eps, rings, rule);
      if (above === below) continue;
      const ny = above ? -1 : 1;
      sides.push(c.xyz[i * 3], c.xyz[i * 3 + 1], c.xyz[i * 3 + 2], ax, ay, 0, ny);
      sides.push(c.xyz[j * 3], c.xyz[j * 3 + 1], c.xyz[j * 3 + 2], bx, by, 0, ny);
    }
  }
}

/** Heights strictly inside (ya, yb) where two active edges cross, sorted, unique. */
function crossings(active: Edge[], ya: number, yb: number): number[] {
  const n = active.length;
  const xa = active.map((e) => xAt(e, ya));
  const xb = active.map((e) => xAt(e, yb));
  // quick test: if the order at the bottom equals the order at the top nothing crosses
  const order = [...Array(n).keys()].sort((i, j) => xa[i] - xa[j] || xb[i] - xb[j]);
  let crossed = false;
  for (let k = 1; k < n; k++) if (xb[order[k]] < xb[order[k - 1]] - 1e-12) crossed = true;
  if (!crossed) return [];
  const out: number[] = [];
  const h = yb - ya;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const da = xa[i] - xa[j], db = xb[i] - xb[j];
      if (da * db >= 0) continue; // same side at both ends
      const t = da / (da - db);
      const y = ya + t * h;
      if (y > ya && y < yb) out.push(y);
    }
  }
  out.sort((a, b) => a - b);
  const uniq: number[] = [];
  const eps = Math.max(1e-9, h * 1e-9);
  for (const y of out) if (!uniq.length || y - uniq[uniq.length - 1] > eps) uniq.push(y);
  return uniq;
}

/** Even-odd (or non-zero) point-in-contours test on 2D rings (2 numbers per point). */
export function pointInContours(x: number, y: number, rings: ArrayLike<number>[], rule: FillRule = 'evenodd'): boolean {
  let crossings = 0;
  let winding = 0;
  for (const r of rings) {
    const n = Math.floor(r.length / 2);
    if (n < 3) continue;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = r[i * 2], yi = r[i * 2 + 1], xj = r[j * 2], yj = r[j * 2 + 1];
      if (yi > y !== yj > y) {
        const xc = xj + ((y - yj) * (xi - xj)) / (yi - yj);
        if (x < xc) {
          crossings++;
          winding += yi > yj ? 1 : -1;
        }
      }
    }
  }
  return rule === 'nonzero' ? winding !== 0 : (crossings & 1) === 1;
}

/** Signed area of a 2D ring (positive = counter-clockwise). */
export function ringArea(r: ArrayLike<number>): number {
  const n = Math.floor(r.length / 2);
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return a / 2;
}

/**
 * Best-fit plane basis of 3D points (Newell normal over the rings). Contours in a z = 0 plane (strokes
 * on plane surfaces) get exactly u = x, v = y, so plane coordinates are surface coordinates.
 */
export function planeBasis(rings: ArrayLike<number>[]): { u: [number, number, number]; v: [number, number, number]; n: [number, number, number] } {
  let nx = 0, ny = 0, nz = 0;
  for (const r of rings) {
    const n = Math.floor(r.length / 3);
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = r[j * 3], ay = r[j * 3 + 1], az = r[j * 3 + 2], bx = r[i * 3], by = r[i * 3 + 1], bz = r[i * 3 + 2];
      nx += (ay - by) * (az + bz);
      ny += (az - bz) * (ax + bx);
      nz += (ax - bx) * (ay + by);
    }
  }
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-12)) return { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
  nx /= len; ny /= len; nz /= len;
  if (nz < 0 || (nz === 0 && (ny < 0 || (ny === 0 && nx < 0)))) { nx = -nx; ny = -ny; nz = -nz; }
  if (nz > 0.9999) return { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
  // u: the x axis projected into the plane (y axis when the plane faces x)
  let ux = 1 - nx * nx, uy = -nx * ny, uz = -nx * nz;
  let ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-3) {
    ux = -ny * nx; uy = 1 - ny * ny; uz = -ny * nz;
    ul = Math.hypot(ux, uy, uz);
  }
  ux /= ul; uy /= ul; uz /= ul;
  const v: [number, number, number] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
  return { u: [ux, uy, uz], v, n: [nx, ny, nz] };
}

/**
 * Simplify a closed ring of 3D points (3 numbers per point): drops duplicates and points closer than
 * `tol` to the line through their neighbours' simplified chain (Douglas-Peucker on each half).
 */
export function simplifyRing(pts: ArrayLike<number>, tol: number): number[] {
  const n = Math.floor(pts.length / 3);
  const P: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p: [number, number, number] = [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
    if (!p.every(Number.isFinite)) continue;
    const q = P[P.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-9) continue;
    P.push(p);
  }
  while (P.length > 1) {
    const a = P[0], b = P[P.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-9) P.pop();
    else break;
  }
  if (P.length <= 4 || !(tol > 0)) return P.flat();
  // split at the point farthest from P[0], simplify both chains
  let far = 0, best = -1;
  for (let i = 1; i < P.length; i++) {
    const d = Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1], P[i][2] - P[0][2]);
    if (d > best) { best = d; far = i; }
  }
  const keep = new Uint8Array(P.length);
  keep[0] = keep[far] = 1;
  dp(P, 0, far, tol, keep);
  dp([...P, P[0]], far, P.length, tol, keep);
  const out: number[] = [];
  P.forEach((p, i) => { if (keep[i]) out.push(p[0], p[1], p[2]); });
  return out;
}

function dp(P: [number, number, number][], a: number, b: number, tol: number, keep: Uint8Array) {
  const stack: [number, number][] = [[a, b]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    if (j - i < 2) continue;
    const A = P[i], B = P[j];
    const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2];
    const l2 = dx * dx + dy * dy + dz * dz;
    let worst = -1, wd = 0;
    for (let k = i + 1; k < j; k++) {
      const Q = P[k];
      let t = l2 > 0 ? ((Q[0] - A[0]) * dx + (Q[1] - A[1]) * dy + (Q[2] - A[2]) * dz) / l2 : 0;
      t = Math.min(1, Math.max(0, t));
      const d = Math.hypot(Q[0] - A[0] - dx * t, Q[1] - A[1] - dy * t, Q[2] - A[2] - dz * t);
      if (d > wd) { wd = d; worst = k; }
    }
    if (worst >= 0 && wd > tol) {
      keep[worst % keep.length] = 1;
      stack.push([i, worst], [worst, j]);
    }
  }
}
