/**
 * Particle-stage fluid (target "particles"): per dot, mirror of fluidPoint (apply.ts) on maps packed in
 * the parameter buffer (group 0 binding 5).
 *
 *   stroke slot vec4 31.w = per-stroke fluid slot (0 = none)
 *   per-stroke slot: v0 [block base slot, timing 0 origin | 1 after drawn, amount, falloff 0 none|1 linear|2 smooth]
 *                    v1 [falloff width, domain W, domain H, time t], v2..v4 head-pass frame table (12)
 *   block (base slot, vec4 j at base + j / 32): j0 [pw, ph, nB, sim start], j2-5 domain inverse, j6-9 domain
 *     world, j10-13 backward map frame times (nB <= 16); floats from 72: forward map at t, then nB
 *     backward maps, pw x ph x 2 each (displacement in domain units, cell centres at i + 0.5).
 */
export const FLUID_PARTICLE_WGSL = /* wgsl */ `
fn pdFlV(base: u32, j: u32) -> vec4f { return strokeParams[base + j / 32u].v[j % 32u]; }
fn pdFlF(base: u32, i: u32) -> f32 { return pdFlV(base, i / 4u)[i % 4u]; }

fn pdFlMap(base: u32, map: u32, pw: u32, ph: u32, gx: f32, gy: f32) -> vec2f {
  let off = 72u + map * pw * ph * 2u;
  let fx = clamp(gx - 0.5, 0.0, f32(pw - 1u));
  let fy = clamp(gy - 0.5, 0.0, f32(ph - 1u));
  let i0 = min(u32(floor(fx)), max(pw, 2u) - 2u);
  let j0 = min(u32(floor(fy)), max(ph, 2u) - 2u);
  let tx = fx - f32(i0); let ty = fy - f32(j0);
  let i1 = min(i0 + 1u, pw - 1u); let j1 = min(j0 + 1u, ph - 1u);
  let a = vec2f(pdFlF(base, off + (j0 * pw + i0) * 2u), pdFlF(base, off + (j0 * pw + i0) * 2u + 1u));
  let b = vec2f(pdFlF(base, off + (j0 * pw + i1) * 2u), pdFlF(base, off + (j0 * pw + i1) * 2u + 1u));
  let c = vec2f(pdFlF(base, off + (j1 * pw + i0) * 2u), pdFlF(base, off + (j1 * pw + i0) * 2u + 1u));
  let d = vec2f(pdFlF(base, off + (j1 * pw + i1) * 2u), pdFlF(base, off + (j1 * pw + i1) * 2u + 1u));
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

fn pdFlInv3(m: mat3x3f) -> mat3x3f {
  let r0 = cross(m[1], m[2]);
  let r1 = cross(m[2], m[0]);
  let r2 = cross(m[0], m[1]);
  let det = dot(m[0], r0);
  return transpose(mat3x3f(r0, r1, r2)) * (1.0 / select(det, 1e-12, abs(det) < 1e-12));
}

fn pdFluid(p: vec3f, c: DotContext) -> vec3f {
  let ps = u32(strokeParams[c.pslot].v[31].w);
  if (ps == 0u) { return p; }
  let s0 = strokeParams[ps].v[0];
  let s1 = strokeParams[ps].v[1];
  let base = u32(s0.x);
  let h0 = pdFlV(base, 0u);
  let pw = u32(h0.x); let ph = u32(h0.y); let nB = u32(h0.z); let start = h0.w;
  let t = s1.w;
  if (t <= start || pw < 2u) { return p; }
  let inv = mat4x4f(pdFlV(base, 2u), pdFlV(base, 3u), pdFlV(base, 4u), pdFlV(base, 5u));
  let wm = mat4x4f(pdFlV(base, 6u), pdFlV(base, 7u), pdFlV(base, 8u), pdFlV(base, 9u));
  let pwld = (c.model * vec4f(p, 1.0)).xyz;
  let d = (inv * vec4f(pwld, 1.0)).xy;
  let W = s1.y; let H = s1.z;
  let ux = d.x / W + 0.5; let uy = d.y / H + 0.5;
  if (ux < 0.0 || uy < 0.0 || ux > 1.0 || uy > 1.0) { return p; }
  var wgt = 1.0;
  let fm = u32(s0.w);
  if (fm != 0u && s1.x > 0.0) {
    let e = clamp(min(min(ux, uy), min(1.0 - ux, 1.0 - uy)) / s1.x, 0.0, 1.0);
    wgt = select(e * e * (3.0 - 2.0 * e), e, fm == 1u);
  }
  wgt = wgt * s0.z;
  if (wgt == 0.0) { return p; }
  var q = d;
  if (s0.y > 0.5) {
    // landed frame from the head-pass table
    let f = clamp(c.u, 0.0, 1.0) * 11.0;
    let i = min(u32(floor(f)), 10u);
    let a = strokeParams[ps].v[2u + i / 4u][i % 4u];
    let b = strokeParams[ps].v[2u + (i + 1u) / 4u][(i + 1u) % 4u];
    var th = a + (b - a) * (f - f32(i));
    if (a >= 1e9 || b >= 1e9) { th = max(a, b); }
    if (th >= 1e9 || th >= t) { return p; }
    if (th > start && nB > 0u) {
      var k = 0u;
      loop {
        if (k + 1u >= nB) { break; }
        if (pdFlF(base, 40u + k + 1u) > th) { break; }
        k = k + 1u;
      }
      let fa = pdFlF(base, 40u + k);
      let kb = min(k + 1u, nB - 1u);
      let fb = pdFlF(base, 40u + kb);
      let wb = select(clamp((th - fa) / max(fb - fa, 1e-6), 0.0, 1.0), 0.0, kb == k);
      let g = vec2f(ux * f32(pw), uy * f32(ph));
      q = q + mix(pdFlMap(base, 1u + k, pw, ph, g.x, g.y), pdFlMap(base, 1u + kb, pw, ph, g.x, g.y), wb);
    }
  }
  let g2 = vec2f((q.x / W + 0.5) * f32(pw), (q.y / H + 0.5) * f32(ph));
  q = q + pdFlMap(base, 0u, pw, ph, g2.x, g2.y);
  var delta = (q - d) * wgt;
  // Per-dot variation, so "particles" does not just look like the line bending: every dot is carried a
  // different fraction of the way, and strays sideways in proportion to how far it has been carried.
  let s5 = strokeParams[ps].v[5];
  if (s5.x > 0.0 || s5.y > 0.0) {
    let rr = rand4(hash2(strokes[c.strokeIndex].seed, 0xf1d5u), c.dotIndex);
    let carried = length(delta);
    delta = delta * (1.0 - s5.x * rr.x);
    let a = rr.y * 6.2831853;
    delta = delta + vec2f(cos(a), sin(a)) * sqrt(rr.z) * s5.y * carried;
  }
  let dw = (wm * vec4f(delta, 0.0, 0.0)).xyz;
  let m3 = mat3x3f(c.model[0].xyz, c.model[1].xyz, c.model[2].xyz);
  return p + pdFlInv3(m3) * dw;
}
`;
