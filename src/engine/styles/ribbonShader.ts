/**
 * WGSL for the ribbon style (spec "ribbons").
 *  1. compute `stations`: per station (stroke record, arc length s) evaluate the baked curve and the
 *     per-stroke modifiers into view space: centre, half width, plane normal, colour, opacity.
 *  2. vertex: one instance per piece (station j -> j+1), 54 vertices: the piece quad (6), the join
 *     or end cap at station j+1 (24) and the start cap for the first piece (24). Unused vertices
 *     collapse. Joins: miter (limit) / round / bevel on the outer side, the inner side is clamped so
 *     tight turns do not fold over. Caps: butt / round / square / tapered.
 *     Tube depth > 0: a tube instead (tubeVertex): an N-sided elliptical ring per station around the line
 *     (semi-axes half width across, depth x half width along the surface normal), 6N vertices of side
 *     quads, flat end / start cap fans (3N each). Drawn twice: faces turned away from the eye, then
 *     faces towards it (TUBE_PASS).
 *  3. fragment: reveal + dash visibility per pixel, texture along U (tiling modes, three-slice,
 *     flipbook, offset/scroll) and V (mirror), linear+mips or nearest.
 */
export const RIBBON_STRUCTS = /* wgsl */ `
struct RLook {
  widthScale: f32, opacity: f32, facing: u32, join: u32,
  miterLimit: f32, capStart: u32, capEnd: u32, taper: f32,
  tiling: u32, tileLen: f32, tileScale: f32, pointsPerTile: f32,
  uOffset: f32, uScroll: f32, vMirror: u32, texFilter: u32,
  sliceStart: f32, sliceEnd: f32, flipCols: u32, flipRows: u32,
  flipFps: f32, dashSoft: f32, dashRestart: u32, texLayer: u32,
  texAspect: f32, wobble: f32,
  /** Tube depth (x half width along the surface normal), 0 = flat ribbon; sides around the tube. */
  depth: f32, sides: u32,
};
/** Station input: s (arc length), texU (precomputed for width-relative / by-points), record index. */
struct StationIn { s: f32, texU: f32, rec: u32, pad: u32 };
/** Station output (view space). */
struct Station {
  pos: vec4f,     // xyz view position, w half width (view units)
  nrm: vec4f,     // xyz plane normal (view), w opacity
  color: vec4f,   // straight rgb, a = colour alpha
  misc: vec4f,    // s, texU, u, 0
};
`;

/**
 * Modifier calls for ribbon stations: every per-dot modifier (forces on "particles", smear, fluid)
 * except depth of field, whose random per-dot spread would tear a strip apart (ribbons use the Look
 * opacity approximation instead, depthfx).
 */
export function ribbonModifierApply(apply: string): string {
  return apply
    .split('\n')
    .filter((l) => !/\bpdDof\s*\(/.test(l))
    .join('\n');
}

export function ribbonComputeShader(common: string, modifierCode = '', modifierApply = ''): string {
  return /* wgsl */ `
${common}
${RIBBON_STRUCTS}
${modifierCode}
@group(1) @binding(1) var<storage, read> rlooks: array<RLook>;
@group(1) @binding(2) var<storage, read> stationsIn: array<StationIn>;
@group(1) @binding(3) var<storage, read_write> stationsOut: array<Station>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&stationsIn)) { return; }
  let st = stationsIn[i];
  if (st.rec == 0xffffffffu) { return; }
  let rec = strokes[st.rec];
  let P = rlooks[rec.param];
  let L = max(rec.length, 1e-6);
  let fi = select(0.0, st.s / L * f32(rec.sampleCount - 1u), rec.length > 1e-6);
  let S = sampleAt(rec, fi);
  let u = clamp(st.s / L, 0.0, 1.0);
  let M = strokeMods(rec.pslot, u);
  let mv = F.view * rec.model;
  // wobble x scatter x jitter channels: a smooth sideways wobble of the strip (the particle line spreads dots)
  var p = S.pos;
  let wob = P.wobble * S.scatter * S.jitter * M.scatter;
  if (wob > 0.0) { p += S.side * wob * (vnoise3(vec3f(st.s * 0.15, 0.5, 0.5), rec.seed) * 2.0 - 1.0); }
  // per-dot modifiers (forces targeting particles, smear, fluid) displace every station of the strip
  var ctx: DotContext;
  ctx.u = u;
  ctx.s = st.s;
  ctx.time = F.time;
  ctx.frame = F.frame;
  ctx.strokeIndex = st.rec;
  ctx.dotIndex = i;
  ctx.rand = rand4(rec.seed, u32(max(st.s, 0.0) * 8.0));
  ctx.tangent = S.tangent;
  ctx.side = S.side;
  ctx.normal = S.normal;
  ctx.pslot = rec.pslot;
  ctx.model = rec.model;
  ${modifierApply}
  let pv = mv * vec4f(p, 1.0);
  let sideV = (mv * vec4f(S.side, 0.0)).xyz;
  // one width whatever the strip's direction on an unevenly scaled surface (the view is rigid)
  let scale = pdMeanScale(mv);
  var n = normalize((mv * vec4f(S.normal, 0.0)).xyz + vec3f(0.0, 0.0, 1e-9));
  if (P.facing == 1u) {
    // face camera: the strip's plane faces the eye (orthographic: the view axis)
    let persp = abs(F.proj[2][3]) > 0.5;
    n = select(vec3f(0.0, 0.0, 1.0), normalize(-pv.xyz), persp);
  }
  var o: Station;
  o.pos = vec4f(pv.xyz, 0.5 * S.width * M.width * P.widthScale * scale);
  o.nrm = vec4f(n, S.opacity * P.opacity * select(1.0, M.opacity, M.alpha > 0.0) * F.alphaScale);
  o.color = S.color;
  o.misc = vec4f(st.s, st.texU, u, 0.0);
  stationsOut[i] = o;
}
`;
}

export function ribbonRenderShader(common: string): string {
  return /* wgsl */ `
${common}
${RIBBON_STRUCTS}
@group(1) @binding(1) var<storage, read> rlooks: array<RLook>;
@group(1) @binding(2) var<storage, read> stations: array<Station>;
/** Per record: visible arc range [s0, s1]. */
@group(1) @binding(3) var<storage, read> rx: array<vec4f>;
@group(2) @binding(0) var ribbonTex: texture_2d_array<f32>;
@group(2) @binding(1) var linearSmp: sampler;
@group(2) @binding(2) var nearestSmp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) sv: vec2f,          // s (arc length), v (0 left .. 1 right)
  @location(2) tu: vec2f,          // texU, u
  @location(3) @interpolate(flat) rk: u32,
};

fn collapsed() -> VOut {
  var o: VOut;
  o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
  o.color = vec4f(0.0);
  o.sv = vec2f(0.0);
  o.tu = vec2f(0.0);
  o.rk = 0u;
  return o;
}

fn segDir(a: Station, b: Station) -> vec3f {
  let d = b.pos.xyz - a.pos.xyz;
  let l = length(d);
  return select(vec3f(1.0, 0.0, 0.0), d / l, l > 1e-9);
}
fn sideOf(d: vec3f, n: vec3f) -> vec3f {
  let c = cross(d, n);
  let l = length(c);
  return select(vec3f(0.0, 1.0, 0.0), c / l, l > 1e-9);
}

struct Corner { p: vec3f, v: f32 };

/**
 * Corner of the strip at station index j (local 0..cnt-1) for piece seg on side sg (+1 right, -1 left).
 */
fn corner(base: u32, cnt: u32, j: u32, seg: u32, sg: f32, P: RLook) -> vec3f {
  let A = stations[base + j];
  let d = segDir(stations[base + seg], stations[base + seg + 1u]);
  let sd = sideOf(d, A.nrm.xyz);
  let h = A.pos.w;
  if (j == 0u || j + 1u >= cnt) { return A.pos.xyz + sg * sd * h; }
  let Pp = stations[base + j - 1u];
  let Pn = stations[base + j + 1u];
  let dP = segDir(Pp, A);
  let dN = segDir(A, Pn);
  let sP = sideOf(dP, A.nrm.xyz);
  let sN = sideOf(dN, A.nrm.xyz);
  let turn = dot(dN, sP);
  if (abs(turn) < 1e-4) { return A.pos.xyz + sg * sd * h; }
  let inner = sign(turn);
  let mdir = normalize(sP + sN + vec3f(1e-9, 0.0, 0.0));
  let cosH = max(dot(mdir, sN), 0.02);
  let mlen = h / cosH;
  if (sg == inner) {
    // inner side: clamp so tight turns do not fold over the neighbouring pieces
    let lp = length(A.pos.xyz - Pp.pos.xyz);
    let ln = length(Pn.pos.xyz - A.pos.xyz);
    let lim = sqrt(h * h + min(lp, ln) * min(lp, ln));
    return A.pos.xyz + sg * mdir * min(mlen, lim);
  }
  if (P.join == 0u && mlen <= P.miterLimit * h) { return A.pos.xyz + sg * mdir * mlen; }
  return A.pos.xyz + sg * sd * h;
}

/** Rotate unit vector a (in the plane with normal n) by t of the angle from a to b. */
fn arcDir(a: vec3f, b: vec3f, n: vec3f, t: f32) -> vec3f {
  let ang = acos(clamp(dot(a, b), -1.0, 1.0));
  let perp = cross(n, a);
  let sgn = select(-1.0, 1.0, dot(perp, b) >= 0.0);
  return a * cos(ang * t) + perp * sin(ang * t) * sgn;
}

fn emit(p: vec3f, st: Station, v: f32, k: u32) -> VOut {
  var o: VOut;
  o.pos = F.proj * vec4f(p, 1.0);
  o.color = vec4f(st.color.rgb, st.color.a * st.nrm.w);
  o.sv = vec2f(st.misc.x, v);
  o.tu = st.misc.yz;
  o.rk = k;
  return o;
}

/** 8-triangle fan (24 vertices): triangle t = (centre, arc(t/8), arc((t+1)/8)). */
fn fanVertex(vi: u32) -> vec2f {
  let t = vi / 3u;
  let c = vi % 3u;
  if (c == 0u) { return vec2f(-1.0, 0.0); }
  return vec2f(f32(t + c - 1u) / 8.0, 1.0);
}

/**
 * Draw pass of a tube (pipeline constant): 0 = everything, 1 = only the faces turned away from the eye,
 * 2 = only the faces towards it. Tubes are drawn 1 then 2 so the near side covers the far side without
 * depth writes; facing is computed from the tube's own geometry, so it holds under any view flip.
 */
override TUBE_PASS: u32 = 0u;

struct TubeFrame { t: vec3f, side: vec3f, up: vec3f, turn: vec3f, kmit: f32 };

/**
 * Frame of the tube ring at station jj: across the line's mean tangent there (the bisector at a bend, widened
 * along the bend like a miter so the tube keeps its thickness), side = right of travel, up = along the surface
 * normal.
 */
fn tubeFrame(base: u32, cnt: u32, jj: u32) -> TubeFrame {
  let X = stations[base + jj];
  var f: TubeFrame;
  f.turn = vec3f(0.0);
  f.kmit = 1.0;
  if (jj == 0u) { f.t = segDir(X, stations[base + 1u]); }
  else if (jj + 1u >= cnt) { f.t = segDir(stations[base + jj - 1u], X); }
  else {
    let a = segDir(stations[base + jj - 1u], X);
    let b = segDir(X, stations[base + jj + 1u]);
    let m = a + b;
    f.t = select(b, normalize(m), dot(m, m) > 1e-8);
    let dd = b - a;
    if (dot(dd, dd) > 1e-10) {
      f.turn = normalize(dd);
      f.kmit = min(1.0 / max(dot(f.t, b), 1e-3), 4.0);
    }
  }
  f.side = sideOf(f.t, X.nrm.xyz);
  f.up = cross(f.side, f.t);
  return f;
}

/**
 * Point kk (0..N, N wraps to 0) of the tube ring at station jj, and its texture V: angle 0 = right side (V 1),
 * pi/2 = over the surface (V 0.5), pi = left side (V 0), so the texture runs across both the near and the far
 * half of the tube the way it runs across a flat ribbon (ribbonPlan.ts tubeRing is the CPU mirror).
 */
fn tubePoint(base: u32, cnt: u32, jj: u32, kk: u32, P: RLook) -> vec4f {
  let X = stations[base + jj];
  let f = tubeFrame(base, cnt, jj);
  let N = max(P.sides, 3u);
  let phi = 6.2831853 * f32(kk % N) / f32(N);
  let h = X.pos.w;
  var o = f.side * (cos(phi) * h) + f.up * (sin(phi) * h * P.depth);
  o += f.turn * (dot(o, f.turn) * (f.kmit - 1.0));
  return vec4f(X.pos.xyz + o, 0.5 + 0.5 * cos(phi));
}

/** True when a surface at p (view space) with outward normal n faces the eye. */
fn facesEye(p: vec3f, n: vec3f) -> bool {
  let persp = abs(F.proj[2][3]) > 0.5;
  return dot(n, select(vec3f(0.0, 0.0, 1.0), -p, persp)) > 0.0;
}

/** Whether this tube pass skips a face (all vertices of a triangle agree, so each triangle is drawn once). */
fn tubeSkip(p: vec3f, n: vec3f) -> bool {
  if (TUBE_PASS == 0u) { return false; }
  return facesEye(p, n) != (TUBE_PASS == 2u);
}

/** Tube piece j: side quads (A_k, B_k, A_k+1), (A_k+1, B_k, B_k+1), wound outward; flat caps at the ends. */
fn tubeVertex(vi: u32, k: u32, j: u32, base: u32, cnt: u32, P: RLook) -> VOut {
  let N = max(P.sides, 3u);
  if (vi < 6u * N) {
    let q = vi / 6u;
    let c = vi % 6u;
    // facing of quad q: the ellipse normal at its middle angle, at the middle of the piece
    let A = stations[base + j];
    let B = stations[base + j + 1u];
    let f = tubeFrame(base, cnt, j);
    let pm = 6.2831853 * (f32(q) + 0.5) / f32(N);
    let pc = 0.5 * (A.pos.xyz + B.pos.xyz) + f.side * (cos(pm) * A.pos.w) + f.up * (sin(pm) * A.pos.w * P.depth);
    if (tubeSkip(pc, f.side * (cos(pm) * P.depth) + f.up * sin(pm))) { return collapsed(); }
    var along = array<u32, 6>(0u, 1u, 0u, 0u, 1u, 1u);
    var around = array<u32, 6>(0u, 0u, 1u, 1u, 0u, 1u);
    let jj = j + along[c];
    let tp = tubePoint(base, cnt, jj, q + around[c], P);
    return emit(tp.xyz, stations[base + jj], tp.w, k);
  }
  var w = vi - 6u * N;
  var jj = j + 1u;
  var endCap = true;
  if (w >= 3u * N) {
    w -= 3u * N;
    jj = j;
    endCap = false;
    if (j != 0u) { return collapsed(); }
  } else if (j + 2u != cnt) { return collapsed(); }
  if (w >= 3u * N) { return collapsed(); }
  let X = stations[base + jj];
  let ft = tubeFrame(base, cnt, jj).t;
  if (tubeSkip(X.pos.xyz, select(-ft, ft, endCap))) { return collapsed(); }
  let q = w / 3u;
  let c = w % 3u;
  if (c == 0u) { return emit(X.pos.xyz, X, 0.5, k); }
  // start cap (C, R_q, R_q+1) faces back along the line, end cap (C, R_q+1, R_q) forward
  var kk = q + c - 1u;
  if (endCap) { kk = q + 2u - c; }
  let tp = tubePoint(base, cnt, jj, kk, P);
  return emit(tp.xyz, X, tp.w, k);
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let j = ii - rec.first;
  if (j >= rec.count) { return collapsed(); }
  let P = rlooks[rec.param];
  let base = rec.pad2;
  let cnt = rec.pad3;
  if (P.depth > 0.0) { return tubeVertex(vi, k, j, base, cnt, P); }
  // a draw group with tubes draws more vertices per piece than a flat ribbon uses (RIBBON_VERTS)
  if (vi >= 54u) { return collapsed(); }
  let A = stations[base + j];
  let B = stations[base + j + 1u];

  if (vi < 6u) {
    // the piece quad
    var q = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
    let c = q[vi];
    let jj = j + u32(c.x);
    let p = corner(base, cnt, jj, j, c.y, P);
    var X = A;
    if (c.x > 0.5) { X = B; }
    return emit(p, X, c.y * 0.5 + 0.5, k);
  }

  var slot = 0u;
  var w = vi - 6u;
  if (w >= 24u) { slot = 1u; w = w - 24u; }
  let f = fanVertex(w);
  let d = segDir(A, B);

  if (slot == 0u) {
    if (j + 2u < cnt) {
      // join at station j+1 on the outer side (fan from the inner corner)
      let C = stations[base + j + 2u];
      let n = B.nrm.xyz;
      let sP = sideOf(d, n);
      let sN = sideOf(segDir(B, C), n);
      let turn = dot(segDir(B, C), sP);
      if (abs(turn) < 1e-4) { return collapsed(); }
      let inner = sign(turn);
      let outer = -inner;
      let h = B.pos.w;
      let mdir = normalize(sP + sN + vec3f(1e-9, 0.0, 0.0));
      let mlen = h / max(dot(mdir, sN), 0.02);
      if (P.join == 0u && mlen <= P.miterLimit * h) { return collapsed(); }
      let centre = corner(base, cnt, j + 1u, j, inner, P);
      let vSide = outer * 0.5 + 0.5;
      if (f.x < 0.0) { return emit(centre, B, 1.0 - vSide, k); }
      var dir: vec3f;
      if (P.join == 1u) { dir = arcDir(sP, sN, n, f.x); }
      else { dir = select(sP, sN, f.x > 0.0); if (w >= 3u) { return collapsed(); } }
      return emit(B.pos.xyz + outer * dir * h, B, vSide, k);
    }
    // end cap at the last station
    return capVertex(B, d, sideOf(d, B.nrm.xyz), P.capEnd, P, f, w, k);
  }
  if (j != 0u) { return collapsed(); }
  return capVertex(A, -d, sideOf(d, A.nrm.xyz), P.capStart, P, f, w, k);
}

/** Cap at station X facing direction out (away from the line); side = right of travel. */
fn capVertex(X: Station, out: vec3f, side: vec3f, kind: u32, P: RLook, f: vec2f, w: u32, k: u32) -> VOut {
  let h = X.pos.w;
  if (kind == 0u) { return collapsed(); }
  if (kind == 1u) {
    // round: half disc from +side through out to -side
    if (f.x < 0.0) { return emit(X.pos.xyz, X, 0.5, k); }
    let a = f.x * 3.14159265;
    let dir = side * cos(a) + out * sin(a);
    return emit(X.pos.xyz + dir * h, X, 0.5 + 0.5 * cos(a), k);
  }
  if (w >= 6u) { return collapsed(); }
  if (kind == 2u) {
    // square: rectangle extending half a width
    var q = array<vec2f, 6>(vec2f(0.0, 1.0), vec2f(1.0, 1.0), vec2f(0.0, -1.0), vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(1.0, -1.0));
    let c = q[w];
    return emit(X.pos.xyz + side * c.y * h + out * c.x * h, X, c.y * 0.5 + 0.5, k);
  }
  // tapered: a point taper x width beyond the end
  if (w >= 3u) { return collapsed(); }
  var t = array<vec3f, 3>(vec3f(1.0, 0.0, 0.0), vec3f(-1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0));
  let c = t[w];
  return emit(X.pos.xyz + side * c.x * h + out * c.y * h * 2.0 * P.taper, X, c.x * 0.5 + 0.5, k);
}

/** Phase inside the current dash (units) and its length, for soft ends / texture restart. */
fn dashPhase(slot: u32, u: f32) -> vec2f {
  let d0 = strokeParams[slot].v[2];
  if (d0.x < 0.5) { return vec2f(-1.0, 0.0); }
  let d1 = strokeParams[slot].v[3];
  let len = strokeParams[slot].v[6].x;
  var dl = d0.y;
  var gl = d0.z;
  if (d1.x > 0.0) {
    let period = len / d1.x;
    let fr = dl / (dl + gl);
    dl = period * fr;
    gl = period - dl;
  }
  let s = u * len - d0.w;
  let Pd = max(dl + gl, 1e-6);
  let ph = s - floor(s / Pd) * Pd;
  return vec2f(ph, dl);
}

fn sampleTex(P: RLook, uv: vec2f, g: vec2f, gy: vec2f) -> vec4f {
  let a = textureSampleGrad(ribbonTex, linearSmp, uv, P.texLayer, g, gy);
  let b = textureSampleGrad(ribbonTex, nearestSmp, uv, P.texLayer, g, gy);
  return select(a, b, P.texFilter == 1u);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let rec = strokes[in.rk];
  let P = rlooks[rec.param];
  let s = in.sv.x;
  let L = max(rec.length, 1e-6);
  let u = clamp(in.tu.y, 0.0, 1.0);
  var alpha = in.color.a;
  // reveal + dashes: exact visibility per pixel
  var U = s / max(P.tileLen, 1e-6);
  if (rec.pslot != 0u) {
    let M = strokeMods(rec.pslot, u);
    if (M.alpha <= 0.0) { discard; }
    alpha *= M.alpha;
    let dp = dashPhase(rec.pslot, u);
    if (dp.x >= 0.0) {
      if (P.dashSoft > 0.0) { alpha *= smoothstep(0.0, P.dashSoft, min(dp.x, dp.y - dp.x)); }
      if (P.dashRestart != 0u) { U = dp.x / max(P.tileLen, 1e-6); }
    }
  }
  if (alpha <= 0.0) { discard; }

  let range = rx[in.rk];
  if (P.tiling == 1u) { U = in.tu.x / max(P.texAspect * P.tileScale, 1e-6); }
  else if (P.tiling == 2u) { U = in.tu.x / max(P.pointsPerTile, 1e-6); }
  else if (P.tiling == 3u) { U = (s - range.x) / max(range.y - range.x, 1e-6); }
  else if (P.tiling == 4u) {
    // head-locked: U = 1 at the draw-on head, counting back
    U = 1.0 - (range.y - s) / max(P.tileLen, 1e-6);
  }
  U += P.uOffset + P.uScroll * F.time / max(F.fps, 1.0);
  var V = in.sv.y;
  if (P.vMirror != 0u) { V = 1.0 - V; }

  // three-slice: start cap / repeating body / end cap regions of the texture along U
  var Ut = U;
  if (P.sliceStart > 0.0 || P.sliceEnd < 1.0) {
    let capS = P.sliceStart * P.tileLen;
    let capE = (1.0 - P.sliceEnd) * P.tileLen;
    let bodyT = max((P.sliceEnd - P.sliceStart) * P.tileLen, 1e-4);
    let a = s - range.x;
    let b = range.y - s;
    if (a < capS) { Ut = a / max(capS, 1e-6) * P.sliceStart; }
    else if (b < capE) { Ut = P.sliceEnd + (1.0 - b / max(capE, 1e-6)) * (1.0 - P.sliceEnd); }
    else { Ut = P.sliceStart + fract((a - capS) / bodyT + P.uOffset) * (P.sliceEnd - P.sliceStart); }
  }
  var uv = vec2f(Ut, V);
  let gx = dpdx(vec2f(U, V));
  let gy = dpdy(vec2f(U, V));
  let cells = P.flipCols * P.flipRows;
  var gs = vec2f(1.0);
  if (cells > 1u) {
    let cell = u32(floor(F.time / max(F.fps, 1.0) * P.flipFps)) % cells;
    let grid = vec2f(f32(P.flipCols), f32(P.flipRows));
    uv = (vec2f(f32(cell % P.flipCols), f32(cell / P.flipCols)) + vec2f(fract(uv.x), clamp(uv.y, 0.0, 1.0))) / grid;
    gs = 1.0 / grid;
  }
  let t = sampleTex(P, uv, gx * gs, gy * gs);
  let a = alpha * t.a;
  return vec4f(in.color.rgb * t.rgb * a, a);
}
`;
}
