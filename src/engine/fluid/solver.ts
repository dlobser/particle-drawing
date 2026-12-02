/**
 * 2D incompressible Navier-Stokes on a staggered (MAC) grid (spec "forces" > Fluid > Solver), CPU
 * reference. The WebGPU compute version (gpuSolver.ts + fluid.wgsl.ts) runs the same kernels in the same
 * order; this one is used by the unit tests and as the fallback when there is no GPU.
 *
 * Grid: w x h cells, cell (i, j) centred at (i + 0.5, j + 0.5). u lives on vertical faces (i, j + 0.5),
 * (w + 1) x h; v on horizontal faces (i + 0.5, j), w x (h + 1). Velocity in cells/s, time in seconds.
 * Per step (dt = frame time / substeps):
 *   1. body forces at the faces: emitter acceleration, scene forces input, buoyancy on the smoke
 *   2. advect u, v (semi-Lagrangian RK2 back-trace, optional MacCormack correction, clamped)
 *   3. viscosity (implicit, Jacobi), 4. vorticity confinement (curl at cells, force onto faces)
 *   5. boundary + wall faces, divergence, pressure (Jacobi, warm-started), projection, boundary
 *   6. damping, smoke advection
 *   7. maps: backward map (displacement to where the ink now at a cell centre was at the map origin,
 *      semi-Lagrangian) and forward map (per origin cell a particle traced with RK2; never enters a wall)
 * Boundaries: closed (faces on the box edge fixed at 0), open (pressure 0 outside, edge faces free),
 * wrap (periodic). Faces touching a wall cell are fixed at 0, so flow never passes through walls.
 */
import type { Boundary } from './settings';

export interface StepParams {
  dt: number;
  viscosity: number;
  vorticity: number;
  damping: number;
  buoyancy: number;
  /** unit vector of the buoyancy direction (grid space) */
  gravity: [number, number];
  pressureIters: number;
  macCormack: boolean;
  boundary: Boundary;
}

export const VISC_ITERS = 20;

export class CpuFluid {
  readonly n: number;
  /** face velocities */
  u: Float32Array; v: Float32Array;
  p: Float32Array; div: Float32Array;
  dens: Float32Array;
  /** 1 = wall */
  solid: Float32Array;
  /** per-frame inputs at cells: emitter acceleration (cells/s²), smoke emission (1/s), body force (cells/s²) */
  emitX: Float32Array; emitY: Float32Array; emitD: Float32Array;
  bodyX: Float32Array; bodyY: Float32Array;
  /** backward map displacement (cells) at cell centres */
  bdx: Float32Array; bdy: Float32Array;
  /** forward map: absolute particle position (cells) per origin cell */
  fx: Float32Array; fy: Float32Array;
  private uT: Float32Array; private vT: Float32Array; private uT2: Float32Array; private vT2: Float32Array;
  private c1: Float32Array; private c2: Float32Array; private c3: Float32Array;
  readonly uw: number; readonly vh: number;

  constructor(readonly w: number, readonly h: number) {
    const n = (this.n = w * h);
    this.uw = w + 1;
    this.vh = h + 1;
    const f = (k = n) => new Float32Array(k);
    const nu = (w + 1) * h, nv = w * (h + 1);
    this.u = f(nu); this.v = f(nv); this.uT = f(nu); this.vT = f(nv); this.uT2 = f(nu); this.vT2 = f(nv);
    this.p = f(); this.div = f(); this.dens = f(); this.solid = f();
    this.emitX = f(); this.emitY = f(); this.emitD = f(); this.bodyX = f(); this.bodyY = f();
    this.bdx = f(); this.bdy = f(); this.fx = f(); this.fy = f();
    this.c1 = f(); this.c2 = f(); this.c3 = f();
    this.resetMaps();
  }

  /** Map origin: backward = identity, forward particles at the cell centres. */
  resetMaps(): void {
    this.bdx.fill(0);
    this.bdy.fill(0);
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      this.fx[j * this.w + i] = i + 0.5;
      this.fy[j * this.w + i] = j + 0.5;
    }
  }

  // ---- sampling (mirrored in WGSL)
  private static wrapI(i: number, n: number) {
    return ((i % n) + n) % n;
  }

  /** Bilinear sample of an array of nx x ny values whose (0,0) sits at grid point (ox, oy). */
  private static bil(a: Float32Array, nx: number, ny: number, ox: number, oy: number, x: number, y: number, wrap: boolean, px: number, py: number): number {
    const fx = x - ox, fy = y - oy;
    let i0 = Math.floor(fx), j0 = Math.floor(fy);
    const tx = fx - i0, ty = fy - j0;
    let i1 = i0 + 1, j1 = j0 + 1;
    if (wrap) {
      i0 = CpuFluid.wrapI(i0, px); i1 = CpuFluid.wrapI(i1, px); j0 = CpuFluid.wrapI(j0, py); j1 = CpuFluid.wrapI(j1, py);
    } else {
      i0 = Math.min(nx - 1, Math.max(0, i0)); i1 = Math.min(nx - 1, Math.max(0, i1));
      j0 = Math.min(ny - 1, Math.max(0, j0)); j1 = Math.min(ny - 1, Math.max(0, j1));
    }
    return (a[j0 * nx + i0] * (1 - tx) + a[j0 * nx + i1] * tx) * (1 - ty) + (a[j1 * nx + i0] * (1 - tx) + a[j1 * nx + i1] * tx) * ty;
  }

  sampleU(a: Float32Array, x: number, y: number, wrap: boolean) {
    return CpuFluid.bil(a, this.uw, this.h, 0, 0.5, x, y, wrap, this.w, this.h);
  }
  sampleV(a: Float32Array, x: number, y: number, wrap: boolean) {
    return CpuFluid.bil(a, this.w, this.vh, 0.5, 0, x, y, wrap, this.w, this.h);
  }
  /** Cell-centred array (cell centres at i + 0.5). */
  sample(a: Float32Array, x: number, y: number, wrap: boolean) {
    return CpuFluid.bil(a, this.w, this.h, 0.5, 0.5, x, y, wrap, this.w, this.h);
  }

  private static range(a: Float32Array, nx: number, ny: number, ox: number, oy: number, x: number, y: number, wrap: boolean, px: number, py: number): [number, number] {
    let i0 = Math.floor(x - ox), j0 = Math.floor(y - oy);
    let i1 = i0 + 1, j1 = j0 + 1;
    if (wrap) {
      i0 = CpuFluid.wrapI(i0, px); i1 = CpuFluid.wrapI(i1, px); j0 = CpuFluid.wrapI(j0, py); j1 = CpuFluid.wrapI(j1, py);
    } else {
      i0 = Math.min(nx - 1, Math.max(0, i0)); i1 = Math.min(nx - 1, Math.max(0, i1));
      j0 = Math.min(ny - 1, Math.max(0, j0)); j1 = Math.min(ny - 1, Math.max(0, j1));
    }
    const q0 = a[j0 * nx + i0], q1 = a[j0 * nx + i1], q2 = a[j1 * nx + i0], q3 = a[j1 * nx + i1];
    return [Math.min(q0, q1, q2, q3), Math.max(q0, q1, q2, q3)];
  }

  /** Back-trace from (x, y) with RK2: x - dt v(x - dt/2 v(x)). Negative dt traces forward. */
  trace(x: number, y: number, dt: number, wrap: boolean, b: Boundary): [number, number] {
    const u0 = this.sampleU(this.u, x, y, wrap), v0 = this.sampleV(this.v, x, y, wrap);
    const mx = x - 0.5 * dt * u0, my = y - 0.5 * dt * v0;
    return this.clampPos(x - dt * this.sampleU(this.u, mx, my, wrap), y - dt * this.sampleV(this.v, mx, my, wrap), b);
  }

  private clampPos(x: number, y: number, b: Boundary): [number, number] {
    if (b !== 'closed') return [x, y];
    return [Math.min(this.w - 0.5, Math.max(0.5, x)), Math.min(this.h - 0.5, Math.max(0.5, y))];
  }

  private cellSolid(i: number, j: number, b: Boundary): boolean {
    if (b === 'wrap') return this.solid[CpuFluid.wrapI(j, this.h) * this.w + CpuFluid.wrapI(i, this.w)] > 0.5;
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return b === 'closed';
    return this.solid[j * this.w + i] > 0.5;
  }

  /** Face between cells (i-1, j) and (i, j) is fixed (zero velocity). */
  private uFixed(i: number, j: number, b: Boundary): boolean {
    if (b !== 'wrap' && (i === 0 || i === this.w)) return b === 'closed' || this.cellSolid(i === 0 ? 0 : this.w - 1, j, b);
    return this.cellSolid(i - 1, j, b) || this.cellSolid(i, j, b);
  }
  private vFixed(i: number, j: number, b: Boundary): boolean {
    if (b !== 'wrap' && (j === 0 || j === this.h)) return b === 'closed' || this.cellSolid(i, j === 0 ? 0 : this.h - 1, b);
    return this.cellSolid(i, j - 1, b) || this.cellSolid(i, j, b);
  }

  /** Zero fixed faces; in wrap mode the last face column/row repeats the first. */
  enforceBoundary(b: Boundary): void {
    const { w, h, uw } = this;
    for (let j = 0; j < h; j++) for (let i = 0; i <= w; i++) if (this.uFixed(i, j, b)) this.u[j * uw + i] = 0;
    for (let j = 0; j <= h; j++) for (let i = 0; i < w; i++) if (this.vFixed(i, j, b)) this.v[j * w + i] = 0;
    if (b === 'wrap') {
      for (let j = 0; j < h; j++) this.u[j * uw + w] = this.u[j * uw];
      for (let i = 0; i < w; i++) this.v[h * w + i] = this.v[i];
    }
  }

  /** Cell value at a face (average of the two neighbouring cells, clamped / wrapped). */
  private cellAt(a: Float32Array, i: number, j: number, wrap: boolean): number {
    const ii = wrap ? CpuFluid.wrapI(i, this.w) : Math.min(this.w - 1, Math.max(0, i));
    const jj = wrap ? CpuFluid.wrapI(j, this.h) : Math.min(this.h - 1, Math.max(0, j));
    return a[jj * this.w + ii];
  }

  private advectFaces(dt: number, b: Boundary, mac: boolean) {
    const { w, h, uw } = this;
    const wrap = b === 'wrap';
    const pass = (src: 'u' | 'v', dtt: number, from: Float32Array, out: Float32Array) => {
      const isU = src === 'u';
      const nx = isU ? uw : w, ny = isU ? h : this.vh;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const x = isU ? i : i + 0.5, y = isU ? j + 0.5 : j;
        const [bx, by] = this.trace(x, y, dtt, wrap, b);
        out[j * nx + i] = isU ? this.sampleU(from, bx, by, wrap) : this.sampleV(from, bx, by, wrap);
      }
    };
    pass('u', dt, this.u, this.uT);
    pass('v', dt, this.v, this.vT);
    if (mac) {
      // MacCormack: advect the result back again, correct by half the round-trip error, clamp
      pass('u', -dt, this.uT, this.uT2);
      pass('v', -dt, this.vT, this.vT2);
      for (const isU of [true, false]) {
        const nx = isU ? uw : w, ny = isU ? h : this.vh;
        const src = isU ? this.u : this.v, hat = isU ? this.uT : this.vT, back = isU ? this.uT2 : this.vT2;
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          const x = isU ? i : i + 0.5, y = isU ? j + 0.5 : j;
          const [bx, by] = this.trace(x, y, dt, wrap, b);
          const [lo, hi] = isU ? CpuFluid.range(src, uw, h, 0, 0.5, bx, by, wrap, w, h) : CpuFluid.range(src, w, this.vh, 0.5, 0, bx, by, wrap, w, h);
          back[k] = Math.min(hi, Math.max(lo, hat[k] + 0.5 * (src[k] - back[k])));
        }
      }
      this.u.set(this.uT2);
      this.v.set(this.vT2);
    } else {
      this.u.set(this.uT);
      this.v.set(this.vT);
    }
  }

  step(P: StepParams): void {
    const { w, h, n, uw } = this;
    const b = P.boundary;
    const wrap = b === 'wrap';
    const dt = P.dt;
    // 1. body forces (cell inputs averaged onto faces)
    for (let k = 0; k < n; k++) {
      const buoy = P.buoyancy * this.dens[k];
      this.c1[k] = this.emitX[k] + this.bodyX[k] + buoy * P.gravity[0];
      this.c2[k] = this.emitY[k] + this.bodyY[k] + buoy * P.gravity[1];
      this.dens[k] = Math.min(4, this.dens[k] + dt * this.emitD[k]);
    }
    for (let j = 0; j < h; j++) for (let i = 0; i <= w; i++) this.u[j * uw + i] += dt * 0.5 * (this.cellAt(this.c1, i - 1, j, wrap) + this.cellAt(this.c1, i, j, wrap));
    for (let j = 0; j <= h; j++) for (let i = 0; i < w; i++) this.v[j * w + i] += dt * 0.5 * (this.cellAt(this.c2, i, j - 1, wrap) + this.cellAt(this.c2, i, j, wrap));
    this.enforceBoundary(b);
    // 2. advect velocity
    this.advectFaces(dt, b, P.macCormack);
    this.enforceBoundary(b);
    // 3. viscosity: (1 + 4a) x - a sum(neighbours) = x0 (fixed faces stay 0)
    if (P.viscosity > 0) {
      const a = P.viscosity * dt;
      const u0 = this.u.slice(), v0 = this.v.slice();
      // wrap: both face grids repeat every w columns and h rows
      const at = (arr: Float32Array, nx: number, ny: number, i: number, j: number) => {
        if (wrap) return arr[CpuFluid.wrapI(j, h) * nx + CpuFluid.wrapI(i, w)];
        return arr[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
      };
      for (let it = 0; it < VISC_ITERS; it++) {
        for (let j = 0; j < h; j++) for (let i = 0; i <= w; i++) {
          const k = j * uw + i;
          this.uT[k] = this.uFixed(i, j, b) ? 0 : (u0[k] + a * (at(this.u, uw, h, i - 1, j) + at(this.u, uw, h, i + 1, j) + at(this.u, uw, h, i, j - 1) + at(this.u, uw, h, i, j + 1))) / (1 + 4 * a);
        }
        for (let j = 0; j <= h; j++) for (let i = 0; i < w; i++) {
          const k = j * w + i;
          this.vT[k] = this.vFixed(i, j, b) ? 0 : (v0[k] + a * (at(this.v, w, this.vh, i - 1, j) + at(this.v, w, this.vh, i + 1, j) + at(this.v, w, this.vh, i, j - 1) + at(this.v, w, this.vh, i, j + 1))) / (1 + 4 * a);
        }
        this.u.set(this.uT);
        this.v.set(this.vT);
      }
      this.enforceBoundary(b);
    }
    // 4. vorticity confinement: curl at cells from face velocities, force N x w onto faces
    if (P.vorticity > 0) {
      const cu = this.c1, cv = this.c2, curl = this.c3;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        cu[j * w + i] = 0.5 * (this.u[j * uw + i] + this.u[j * uw + i + 1]);
        cv[j * w + i] = 0.5 * (this.v[j * w + i] + this.v[(j + 1) * w + i]);
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        curl[j * w + i] = 0.5 * (this.cellAt(cv, i + 1, j, wrap) - this.cellAt(cv, i - 1, j, wrap) - this.cellAt(cu, i, j + 1, wrap) + this.cellAt(cu, i, j - 1, wrap));
      }
      const mag = (i: number, j: number) => Math.abs(this.cellAt(curl, i, j, wrap));
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        let nx = 0.5 * (mag(i + 1, j) - mag(i - 1, j)), ny = 0.5 * (mag(i, j + 1) - mag(i, j - 1));
        const l = Math.hypot(nx, ny) + 1e-5;
        nx /= l;
        ny /= l;
        const c = curl[j * w + i];
        cu[j * w + i] = P.vorticity * ny * c;
        cv[j * w + i] = -P.vorticity * nx * c;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i <= w; i++) this.u[j * uw + i] += dt * 0.5 * (this.cellAt(cu, i - 1, j, wrap) + this.cellAt(cu, i, j, wrap));
      for (let j = 0; j <= h; j++) for (let i = 0; i < w; i++) this.v[j * w + i] += dt * 0.5 * (this.cellAt(cv, i, j - 1, wrap) + this.cellAt(cv, i, j, wrap));
      this.enforceBoundary(b);
    }
    // 5. projection
    this.project(P.pressureIters, b);
    // 6. damping, smoke
    const damp = Math.exp(-P.damping * dt);
    for (let k = 0; k < this.u.length; k++) this.u[k] *= damp;
    for (let k = 0; k < this.v.length; k++) this.v[k] *= damp;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const [bx, by] = this.trace(i + 0.5, j + 0.5, dt, wrap, b);
      this.c1[k] = this.solid[k] > 0.5 ? 0 : this.sample(this.dens, bx, by, wrap) * damp;
    }
    this.dens.set(this.c1);
    // 7. maps
    this.advectMaps(dt, b);
  }

  /** Divergence per cell (net outflow through its faces). */
  divergence(b: Boundary, out = this.div): Float32Array {
    const { w, h, uw } = this;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      out[k] = this.cellSolid(i, j, b) ? 0 : this.u[j * uw + i + 1] - this.u[j * uw + i] + this.v[(j + 1) * w + i] - this.v[j * w + i];
    }
    return out;
  }

  /** Pressure contribution of the neighbour across a face: [value, counts]. Fixed faces do not count. */
  private pn(p: Float32Array, i: number, j: number, fixed: boolean, b: Boundary): [number, number] {
    if (fixed) return [0, 0];
    if (b === 'wrap') return [p[CpuFluid.wrapI(j, this.h) * this.w + CpuFluid.wrapI(i, this.w)], 1];
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return [0, 1]; // open: p = 0 outside
    return [p[j * this.w + i], 1];
  }

  project(iters: number, b: Boundary): void {
    const { w, h, uw } = this;
    this.enforceBoundary(b);
    this.divergence(b);
    let p = this.p, q = this.c1;
    for (let it = 0; it < iters; it++) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (this.solid[k] > 0.5) { q[k] = 0; continue; }
        const l = this.pn(p, i - 1, j, this.uFixed(i, j, b), b), r = this.pn(p, i + 1, j, this.uFixed(i + 1, j, b), b);
        const d = this.pn(p, i, j - 1, this.vFixed(i, j, b), b), t = this.pn(p, i, j + 1, this.vFixed(i, j + 1, b), b);
        const cnt = l[1] + r[1] + d[1] + t[1];
        q[k] = cnt > 0 ? (l[0] + r[0] + d[0] + t[0] - this.div[k]) / cnt : 0;
      }
      const s = p; p = q; q = s;
    }
    if (p !== this.p) this.p.set(p);
    const P = this.p;
    const pc = (i: number, j: number) => {
      if (b === 'wrap') return P[CpuFluid.wrapI(j, h) * w + CpuFluid.wrapI(i, w)];
      if (i < 0 || j < 0 || i >= w || j >= h) return 0;
      return P[j * w + i];
    };
    for (let j = 0; j < h; j++) for (let i = 0; i <= w; i++) if (!this.uFixed(i, j, b)) this.u[j * uw + i] -= pc(i, j) - pc(i - 1, j);
    for (let j = 0; j <= h; j++) for (let i = 0; i < w; i++) if (!this.vFixed(i, j, b)) this.v[j * w + i] -= pc(i, j) - pc(i, j - 1);
    this.enforceBoundary(b);
  }

  /** Cell-centred velocity (average of the faces). */
  cellVelocity(): [Float32Array, Float32Array] {
    const { w, h, uw } = this;
    const cu = new Float32Array(w * h), cv = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      cu[j * w + i] = 0.5 * (this.u[j * uw + i] + this.u[j * uw + i + 1]);
      cv[j * w + i] = 0.5 * (this.v[j * w + i] + this.v[(j + 1) * w + i]);
    }
    return [cu, cv];
  }

  advectMaps(dt: number, b: Boundary): void {
    const { w, h } = this;
    const wrap = b === 'wrap';
    // backward map: ink at x now came from back(x); its origin is back + bd(back)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const x = i + 0.5, y = j + 0.5;
      if (this.solid[k] > 0.5) { this.c1[k] = 0; this.c2[k] = 0; continue; }
      const [bx, by] = this.trace(x, y, dt, wrap, b);
      this.c1[k] = bx + this.sample(this.bdx, bx, by, wrap) - x;
      this.c2[k] = by + this.sample(this.bdy, bx, by, wrap) - y;
    }
    this.bdx.set(this.c1);
    this.bdy.set(this.c2);
    // forward map: particles move with the flow (RK2), never into a wall
    for (let k = 0; k < this.n; k++) {
      const x = this.fx[k], y = this.fy[k];
      let [nx, ny] = this.trace(x, y, -dt, wrap, b);
      if (wrap) {
        nx = CpuFluid.wrapF(nx, w);
        ny = CpuFluid.wrapF(ny, h);
      }
      if (this.cellSolid(Math.floor(nx), Math.floor(ny), b)) continue;
      this.fx[k] = nx;
      this.fy[k] = ny;
    }
  }

  private static wrapF(x: number, n: number) {
    return x - Math.floor(x / n) * n;
  }
}
