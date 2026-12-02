/**
 * WebGPU compute kernels of the fluid solver: a line-for-line mirror of solver.ts (CpuFluid). Every grid
 * lives in one storage buffer `B` at offsets passed in the per-dispatch uniform block (so the solver needs
 * only one storage binding). Dispatch: 8 x 8 workgroups over (w + 1) x (h + 1) threads; each kernel
 * bounds-checks its own grid. Flat kernels (copy, scale) index gid.y * (w + 1) + gid.x.
 */
export const FLUID_WGSL = /* wgsl */ `
struct Prm {
  w: u32, h: u32, bnd: u32, mode: u32,
  dt: f32, a: f32, vort: f32, damp: f32,
  buoy: f32, gx: f32, gy: f32, count: u32,
  src: u32, dst: u32, aux: u32, aux2: u32,
  oU: u32, oV: u32, oSolid: u32, oDens: u32,
  oEX: u32, oEY: u32, oED: u32, oBX: u32,
  oBY: u32, oP: u32, oDiv: u32, oC3: u32,
  pad0: u32, pad1: u32, pad2: u32, pad3: u32,
};
@group(0) @binding(0) var<uniform> R: Prm;
@group(0) @binding(1) var<storage, read_write> B: array<f32>;

fn wrapI(i: i32, n: i32) -> i32 { return ((i % n) + n) % n; }
fn isWrap() -> bool { return R.bnd == 2u; }
fn W() -> i32 { return i32(R.w); }
fn H() -> i32 { return i32(R.h); }

/** Bilinear sample of nx x ny values at offset o whose (0,0) sits at grid point (ox, oy). */
fn bil(o: u32, nx: i32, ny: i32, ox: f32, oy: f32, x: f32, y: f32) -> f32 {
  let fx = x - ox; let fy = y - oy;
  let fi = floor(fx); let fj = floor(fy);
  let tx = fx - fi; let ty = fy - fj;
  var i0 = i32(fi); var j0 = i32(fj); var i1 = i0 + 1; var j1 = j0 + 1;
  if (isWrap()) {
    i0 = wrapI(i0, W()); i1 = wrapI(i1, W()); j0 = wrapI(j0, H()); j1 = wrapI(j1, H());
  } else {
    i0 = clamp(i0, 0, nx - 1); i1 = clamp(i1, 0, nx - 1); j0 = clamp(j0, 0, ny - 1); j1 = clamp(j1, 0, ny - 1);
  }
  let a = B[o + u32(j0 * nx + i0)]; let b = B[o + u32(j0 * nx + i1)];
  let c = B[o + u32(j1 * nx + i0)]; let d = B[o + u32(j1 * nx + i1)];
  return (a * (1.0 - tx) + b * tx) * (1.0 - ty) + (c * (1.0 - tx) + d * tx) * ty;
}
fn bilRange(o: u32, nx: i32, ny: i32, ox: f32, oy: f32, x: f32, y: f32) -> vec2f {
  var i0 = i32(floor(x - ox)); var j0 = i32(floor(y - oy)); var i1 = i0 + 1; var j1 = j0 + 1;
  if (isWrap()) {
    i0 = wrapI(i0, W()); i1 = wrapI(i1, W()); j0 = wrapI(j0, H()); j1 = wrapI(j1, H());
  } else {
    i0 = clamp(i0, 0, nx - 1); i1 = clamp(i1, 0, nx - 1); j0 = clamp(j0, 0, ny - 1); j1 = clamp(j1, 0, ny - 1);
  }
  let a = B[o + u32(j0 * nx + i0)]; let b = B[o + u32(j0 * nx + i1)];
  let c = B[o + u32(j1 * nx + i0)]; let d = B[o + u32(j1 * nx + i1)];
  return vec2f(min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
fn sU(o: u32, x: f32, y: f32) -> f32 { return bil(o, W() + 1, H(), 0.0, 0.5, x, y); }
fn sV(o: u32, x: f32, y: f32) -> f32 { return bil(o, W(), H() + 1, 0.5, 0.0, x, y); }
fn sC(o: u32, x: f32, y: f32) -> f32 { return bil(o, W(), H(), 0.5, 0.5, x, y); }

fn clampPos(p: vec2f) -> vec2f {
  if (R.bnd != 0u) { return p; }
  return vec2f(clamp(p.x, 0.5, f32(R.w) - 0.5), clamp(p.y, 0.5, f32(R.h) - 0.5));
}
/** RK2 back-trace with the current velocity (negative dt traces forward). */
fn trace(x: f32, y: f32, dt: f32) -> vec2f {
  let u0 = sU(R.oU, x, y); let v0 = sV(R.oV, x, y);
  let mx = x - 0.5 * dt * u0; let my = y - 0.5 * dt * v0;
  return clampPos(vec2f(x - dt * sU(R.oU, mx, my), y - dt * sV(R.oV, mx, my)));
}

fn cellSolid(i: i32, j: i32) -> bool {
  if (isWrap()) { return B[R.oSolid + u32(wrapI(j, H()) * W() + wrapI(i, W()))] > 0.5; }
  if (i < 0 || j < 0 || i >= W() || j >= H()) { return R.bnd == 0u; }
  return B[R.oSolid + u32(j * W() + i)] > 0.5;
}
fn uFixed(i: i32, j: i32) -> bool {
  if (!isWrap() && (i == 0 || i == W())) { return R.bnd == 0u || cellSolid(select(W() - 1, 0, i == 0), j); }
  return cellSolid(i - 1, j) || cellSolid(i, j);
}
fn vFixed(i: i32, j: i32) -> bool {
  if (!isWrap() && (j == 0 || j == H())) { return R.bnd == 0u || cellSolid(i, select(H() - 1, 0, j == 0)); }
  return cellSolid(i, j - 1) || cellSolid(i, j);
}
fn cellAt(o: u32, i: i32, j: i32) -> f32 {
  var ii = clamp(i, 0, W() - 1); var jj = clamp(j, 0, H() - 1);
  if (isWrap()) { ii = wrapI(i, W()); jj = wrapI(j, H()); }
  return B[o + u32(jj * W() + ii)];
}

// 1. body forces at cells -> src (x), aux (y); smoke emission
@compute @workgroup_size(8, 8) fn cellsForce(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let k = g.y * R.w + g.x;
  let buoy = R.buoy * B[R.oDens + k];
  B[R.src + k] = B[R.oEX + k] + B[R.oBX + k] + buoy * R.gx;
  B[R.aux + k] = B[R.oEY + k] + B[R.oBY + k] + buoy * R.gy;
  B[R.oDens + k] = min(4.0, B[R.oDens + k] + R.dt * B[R.oED + k]);
}

// add cell vectors (src, aux) x dt onto the faces
@compute @workgroup_size(8, 8) fn facesAdd(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  if (j < H() && i <= W()) {
    B[R.oU + u32(j * (W() + 1) + i)] += R.dt * 0.5 * (cellAt(R.src, i - 1, j) + cellAt(R.src, i, j));
  }
  if (j <= H() && i < W()) {
    B[R.oV + u32(j * W() + i)] += R.dt * 0.5 * (cellAt(R.aux, i, j - 1) + cellAt(R.aux, i, j));
  }
}

@compute @workgroup_size(8, 8) fn boundary(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  if (j < H() && i <= W()) {
    let k = R.oU + u32(j * (W() + 1) + i);
    if (uFixed(i, j)) { B[k] = 0.0; }
    else if (isWrap() && i == W()) { B[k] = B[R.oU + u32(j * (W() + 1))]; }
  }
  if (j <= H() && i < W()) {
    let k = R.oV + u32(j * W() + i);
    if (vFixed(i, j)) { B[k] = 0.0; }
    else if (isWrap() && j == H()) { B[k] = B[R.oV + u32(i)]; }
  }
}

// advect one face grid (mode 0 = u layout, 1 = v layout) of src into dst, trace with dt (R.a)
@compute @workgroup_size(8, 8) fn advectFace(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  let isU = R.mode == 0u;
  let nx = select(W(), W() + 1, isU); let ny = select(H() + 1, H(), isU);
  if (i >= nx || j >= ny) { return; }
  let x = select(f32(i) + 0.5, f32(i), isU); let y = select(f32(j), f32(j) + 0.5, isU);
  let b = trace(x, y, R.a);
  var val: f32;
  if (isU) { val = sU(R.src, b.x, b.y); } else { val = sV(R.src, b.x, b.y); }
  B[R.dst + u32(j * nx + i)] = val;
}

// MacCormack correction: dst(back) = clamp(hat + (src - back) / 2) to the range around the back-trace
@compute @workgroup_size(8, 8) fn macCorrect(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  let isU = R.mode == 0u;
  let nx = select(W(), W() + 1, isU); let ny = select(H() + 1, H(), isU);
  if (i >= nx || j >= ny) { return; }
  let k = u32(j * nx + i);
  let x = select(f32(i) + 0.5, f32(i), isU); let y = select(f32(j), f32(j) + 0.5, isU);
  let b = trace(x, y, R.dt);
  var r: vec2f;
  if (isU) { r = bilRange(R.src, W() + 1, H(), 0.0, 0.5, b.x, b.y); } else { r = bilRange(R.src, W(), H() + 1, 0.5, 0.0, b.x, b.y); }
  let v = B[R.aux + k] + 0.5 * (B[R.src + k] - B[R.dst + k]);
  B[R.dst + k] = min(r.y, max(r.x, v));
}

@compute @workgroup_size(8, 8) fn copyArr(@builtin(global_invocation_id) g: vec3u) {
  let k = g.y * (R.w + 1u) + g.x;
  if (g.x > R.w || k >= R.count) { return; }
  B[R.dst + k] = B[R.src + k];
}
@compute @workgroup_size(8, 8) fn scaleArr(@builtin(global_invocation_id) g: vec3u) {
  let k = g.y * (R.w + 1u) + g.x;
  if (g.x > R.w || k >= R.count) { return; }
  B[R.dst + k] = B[R.dst + k] * R.damp;
}

// viscosity Jacobi: dst = fixed ? 0 : (x0 + a sum(src neighbours)) / (1 + 4a); x0 at aux
fn atF(o: u32, nx: i32, ny: i32, i: i32, j: i32) -> f32 {
  if (isWrap()) { return B[o + u32(wrapI(j, H()) * nx + wrapI(i, W()))]; }
  return B[o + u32(clamp(j, 0, ny - 1) * nx + clamp(i, 0, nx - 1))];
}
@compute @workgroup_size(8, 8) fn viscJacobi(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  let isU = R.mode == 0u;
  let nx = select(W(), W() + 1, isU); let ny = select(H() + 1, H(), isU);
  if (i >= nx || j >= ny) { return; }
  let k = u32(j * nx + i);
  var fixed: bool;
  if (isU) { fixed = uFixed(i, j); } else { fixed = vFixed(i, j); }
  if (fixed) { B[R.dst + k] = 0.0; return; }
  let s = atF(R.src, nx, ny, i - 1, j) + atF(R.src, nx, ny, i + 1, j) + atF(R.src, nx, ny, i, j - 1) + atF(R.src, nx, ny, i, j + 1);
  B[R.dst + k] = (B[R.aux + k] + R.a * s) / (1.0 + 4.0 * R.a);
}

// cell-centred velocity -> src (x), aux (y)
@compute @workgroup_size(8, 8) fn cellVel(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let i = g.x; let j = g.y; let k = j * R.w + i;
  B[R.src + k] = 0.5 * (B[R.oU + j * (R.w + 1u) + i] + B[R.oU + j * (R.w + 1u) + i + 1u]);
  B[R.aux + k] = 0.5 * (B[R.oV + j * R.w + i] + B[R.oV + (j + 1u) * R.w + i]);
}
@compute @workgroup_size(8, 8) fn curl(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let i = i32(g.x); let j = i32(g.y);
  B[R.oC3 + g.y * R.w + g.x] = 0.5 * (cellAt(R.aux, i + 1, j) - cellAt(R.aux, i - 1, j) - cellAt(R.src, i, j + 1) + cellAt(R.src, i, j - 1));
}
@compute @workgroup_size(8, 8) fn vortForce(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let i = i32(g.x); let j = i32(g.y);
  var nx = 0.5 * (abs(cellAt(R.oC3, i + 1, j)) - abs(cellAt(R.oC3, i - 1, j)));
  var ny = 0.5 * (abs(cellAt(R.oC3, i, j + 1)) - abs(cellAt(R.oC3, i, j - 1)));
  let l = sqrt(nx * nx + ny * ny) + 1e-5;
  nx = nx / l; ny = ny / l;
  let c = B[R.oC3 + g.y * R.w + g.x];
  B[R.src + g.y * R.w + g.x] = R.vort * ny * c;
  B[R.aux + g.y * R.w + g.x] = -R.vort * nx * c;
}

@compute @workgroup_size(8, 8) fn divergence(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let i = i32(g.x); let j = i32(g.y); let k = g.y * R.w + g.x;
  if (cellSolid(i, j)) { B[R.oDiv + k] = 0.0; return; }
  B[R.oDiv + k] = B[R.oU + g.y * (R.w + 1u) + g.x + 1u] - B[R.oU + g.y * (R.w + 1u) + g.x] + B[R.oV + (g.y + 1u) * R.w + g.x] - B[R.oV + g.y * R.w + g.x];
}
// pressure neighbour across a face: (value, count)
fn pn(o: u32, i: i32, j: i32, fixed: bool) -> vec2f {
  if (fixed) { return vec2f(0.0, 0.0); }
  if (isWrap()) { return vec2f(B[o + u32(wrapI(j, H()) * W() + wrapI(i, W()))], 1.0); }
  if (i < 0 || j < 0 || i >= W() || j >= H()) { return vec2f(0.0, 1.0); }
  return vec2f(B[o + u32(j * W() + i)], 1.0);
}
@compute @workgroup_size(8, 8) fn jacobi(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let i = i32(g.x); let j = i32(g.y); let k = g.y * R.w + g.x;
  if (B[R.oSolid + k] > 0.5) { B[R.dst + k] = 0.0; return; }
  let l = pn(R.src, i - 1, j, uFixed(i, j)); let r = pn(R.src, i + 1, j, uFixed(i + 1, j));
  let d = pn(R.src, i, j - 1, vFixed(i, j)); let t = pn(R.src, i, j + 1, vFixed(i, j + 1));
  let cnt = l.y + r.y + d.y + t.y;
  B[R.dst + k] = select(0.0, (l.x + r.x + d.x + t.x - B[R.oDiv + k]) / cnt, cnt > 0.0);
}
fn pc(i: i32, j: i32) -> f32 {
  if (isWrap()) { return B[R.oP + u32(wrapI(j, H()) * W() + wrapI(i, W()))]; }
  if (i < 0 || j < 0 || i >= W() || j >= H()) { return 0.0; }
  return B[R.oP + u32(j * W() + i)];
}
@compute @workgroup_size(8, 8) fn projectFaces(@builtin(global_invocation_id) g: vec3u) {
  let i = i32(g.x); let j = i32(g.y);
  if (j < H() && i <= W() && !uFixed(i, j)) {
    B[R.oU + u32(j * (W() + 1) + i)] -= pc(i, j) - pc(i - 1, j);
  }
  if (j <= H() && i < W() && !vFixed(i, j)) {
    B[R.oV + u32(j * W() + i)] -= pc(i, j) - pc(i, j - 1);
  }
}

// smoke: dst = solid ? 0 : dens(back) * damp
@compute @workgroup_size(8, 8) fn densAdvect(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let k = g.y * R.w + g.x;
  let b = trace(f32(g.x) + 0.5, f32(g.y) + 0.5, R.dt);
  B[R.dst + k] = select(sC(R.oDens, b.x, b.y) * R.damp, 0.0, B[R.oSolid + k] > 0.5);
}

// backward map: src = bdx, aux = bdy (read); dst = bdx', aux2 = bdy' (write)
@compute @workgroup_size(8, 8) fn mapBack(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let k = g.y * R.w + g.x;
  if (B[R.oSolid + k] > 0.5) { B[R.dst + k] = 0.0; B[R.aux2 + k] = 0.0; return; }
  let x = f32(g.x) + 0.5; let y = f32(g.y) + 0.5;
  let b = trace(x, y, R.dt);
  B[R.dst + k] = b.x + sC(R.src, b.x, b.y) - x;
  B[R.aux2 + k] = b.y + sC(R.aux, b.x, b.y) - y;
}
// forward map particles: src = fx, aux = fy (in place)
@compute @workgroup_size(8, 8) fn mapFwd(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.w || g.y >= R.h) { return; }
  let k = g.y * R.w + g.x;
  var n = trace(B[R.src + k], B[R.aux + k], -R.dt);
  if (isWrap()) {
    n = vec2f(n.x - floor(n.x / f32(R.w)) * f32(R.w), n.y - floor(n.y / f32(R.h)) * f32(R.h));
  }
  if (cellSolid(i32(floor(n.x)), i32(floor(n.y)))) { return; }
  B[R.src + k] = n.x;
  B[R.aux + k] = n.y;
}
`;
