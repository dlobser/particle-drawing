/**
 * Particle-stage smear (affects "particles"): per dot, mirror of smearPoint (math.ts), in world space.
 *
 * Data (strokeParams, group 0 binding 5):
 *   stroke slot vec4 23.x = list slot (0 = no particle smears)
 *   list slot: v0.x = count (<= 8), v1..v8 .x = record base slot of each smear (draw order)
 *   record (vec4 index j, slot base + j / 32): j0 [n, length, head * length, dragLength],
 *     j1 [pinch, turbulence, falloff code, seed], then per point i (n <= 64): j = 2 + 3i
 *     [pos.xyz, s], [side.xyz, radius], [normal.xyz, strength]
 */
export const SMEAR_GPU_POINTS = 64;
export const SMEAR_RECORD_VEC4S = 2 + 3 * SMEAR_GPU_POINTS;
export const MAX_SMEARS_PER_STROKE = 8;

export const SMEAR_WGSL = /* wgsl */ `
fn pdSmV(base: u32, j: u32) -> vec4f { return strokeParams[base + j / 32u].v[j % 32u]; }

fn pdSmFalloff(x: f32, mode: u32) -> f32 {
  if (x >= 1.0) { return 0.0; }
  let t = max(0.0, 1.0 - x);
  if (mode == 1u) { return t; }
  if (mode == 2u) { return t * t * t; }
  if (mode == 3u) { return 1.0; }
  return t * t * (3.0 - 2.0 * t);
}

fn pdSmNoise(p: vec3f, seed: f32) -> f32 {
  let q = p * 0.05;
  let v = sin(q.x * 12.9898 + q.y * 78.233 + q.z * 37.719 + seed * 0.0001) * 43758.5453;
  let a = sin(q.x * 1.7 + seed * 0.37) * cos(q.y * 1.3 - q.z * 0.9);
  return clamp(a * 0.8 + (fract(v) - 0.5) * 0.4, -1.0, 1.0);
}

/** Point attributes at arc length s: k = 0 pos/s, 1 side/radius, 2 normal/strength. */
fn pdSmAt(base: u32, n: u32, s: f32, k: u32) -> vec4f {
  var lo = 0u;
  var hi = n - 1u;
  loop {
    if (hi - lo <= 1u) { break; }
    let m = (lo + hi) / 2u;
    if (pdSmV(base, 2u + 3u * m).w <= s) { lo = m; } else { hi = m; }
  }
  let a = pdSmV(base, 2u + 3u * lo);
  let b = pdSmV(base, 2u + 3u * hi);
  let f = clamp((s - a.w) / max(b.w - a.w, 1e-9), 0.0, 1.0);
  return mix(pdSmV(base, 2u + 3u * lo + k), pdSmV(base, 2u + 3u * hi + k), f);
}

fn pdSmearOne(base: u32, pw: vec3f) -> vec3f {
  let h0 = pdSmV(base, 0u);
  let h1 = pdSmV(base, 1u);
  // clamped: a bad record must never become an unbounded loop (GPU hang)
  let n = min(u32(clamp(h0.x, 0.0, ${SMEAR_GPU_POINTS}.0)), ${SMEAR_GPU_POINTS}u);
  // negated comparisons so NaN inputs fall through to "unchanged"
  if (n < 2u || !(h0.y > 1e-6)) { return pw; }
  var bestD = 1e30;
  var s0 = 0.0;
  for (var i = 0u; i + 1u < n; i++) {
    let a = pdSmV(base, 2u + 3u * i);
    let b = pdSmV(base, 2u + 3u * (i + 1u));
    let ab = b.xyz - a.xyz;
    let ll = dot(ab, ab);
    let f = select(0.0, clamp(dot(pw - a.xyz, ab) / ll, 0.0, 1.0), ll > 1e-12);
    let d = length(pw - a.xyz - ab * f);
    if (d < bestD) { bestD = d; s0 = a.w + (b.w - a.w) * f; }
  }
  let A1 = pdSmAt(base, n, s0, 1u);
  let radius = A1.w;
  if (!(radius > 1e-9) || !(bestD < radius)) { return pw; }
  let w = pdSmFalloff(bestD / radius, u32(h1.z));
  let headL = h0.z;
  if (w <= 0.0 || headL < s0) { return pw; }
  let A2 = pdSmAt(base, n, s0, 2u);
  var turb = 1.0;
  if (h1.y > 0.0) { turb = 1.0 + h1.y * pdSmNoise(pw, h1.w); }
  let carry = max(0.0, A2.w * w * h0.w * turb);
  let s1 = min(min(s0 + carry, headL), h0.y);
  let c0 = pdSmAt(base, n, s0, 0u).xyz;
  let off = pw - c0;
  let a = dot(off, A1.xyz);
  let bb = dot(off, A2.xyz);
  let c1 = pdSmAt(base, n, s1, 0u).xyz;
  let side1 = pdSmAt(base, n, s1, 1u).xyz;
  let nor1 = pdSmAt(base, n, s1, 2u).xyz;
  let k = 1.0 + (h1.x - 1.0) * w;
  let q = c1 + (side1 * a + nor1 * bb) * k;
  let r = mix(pw, q, w);
  // a non-finite result would hide the dot: keep it where it was
  if (!all(abs(r) < vec3f(1e30))) { return pw; }
  return r;
}

fn pdSmInv3(m: mat3x3f) -> mat3x3f {
  let r0 = cross(m[1], m[2]);
  let r1 = cross(m[2], m[0]);
  let r2 = cross(m[0], m[1]);
  let det = dot(m[0], r0);
  return transpose(mat3x3f(r0, r1, r2)) * (1.0 / select(det, 1e-12, abs(det) < 1e-12));
}

/** Modifier hook: surface-local p -> smeared surface-local p. */
fn pdSmear(p: vec3f, c: DotContext) -> vec3f {
  let list = u32(strokeParams[c.pslot].v[23].x);
  if (list == 0u) { return p; }
  let count = min(u32(clamp(strokeParams[list].v[0].x, 0.0, ${MAX_SMEARS_PER_STROKE}.0)), ${MAX_SMEARS_PER_STROKE}u);
  let pw0 = (c.model * vec4f(p, 1.0)).xyz;
  var pw = pw0;
  for (var i = 0u; i < count; i++) {
    pw = pdSmearOne(u32(strokeParams[list].v[1u + i].x), pw);
  }
  let M3 = mat3x3f(c.model[0].xyz, c.model[1].xyz, c.model[2].xyz);
  let d = pdSmInv3(M3) * (pw - pw0);
  if (!all(abs(d) < vec3f(1e30))) { return p; }
  return p + d;
}
`;
