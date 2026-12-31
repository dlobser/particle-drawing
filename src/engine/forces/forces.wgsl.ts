/**
 * WGSL particle-stage forces (target "particles" / "both"). Line-for-line mirror of math.ts and
 * noise.ts (tested there). Composed into the particle vertex stage by the modifier hook
 * (modifiers/force.mod.ts, fn `pdForces`).
 *
 * Data (all in strokeParams, group 0 binding 5):
 *   stroke slot vec4 24: [force mask bits 0-15, bits 16-31, force table base slot, 1 = has forces]
 *   stroke slot vec4 25-27: head-pass frame at 12 places along the line (age table, forces/age.ts)
 *   force table: MAX_FORCES records of 24 vec4 starting at the base slot (record.ts layout),
 *                strength already multiplied by the particle amount.
 *   vector fields: record vec4 19.z = field block slot (0 = none), block and grid layout in fieldGpu.ts
 *                  (pdFieldAt mirrors fieldBlockPoint there, which is tested against the CPU sampler).
 * Kinds that need CPU data (follow path, attract to shape) never have a mask bit.
 */
export const FORCES_WGSL = /* wgsl */ `
fn pdfv(base: u32, fi: u32, j: u32) -> vec4f {
  let g = fi * 24u + j;
  return strokeParams[base + g / 32u].v[g % 32u];
}
fn pdfF(base: u32, fi: u32, k: u32) -> f32 { return pdfv(base, fi, k / 4u)[k % 4u]; }

fn pdLatticeHash(i: i32, j: i32, k: i32, seed: u32) -> u32 {
  return pcg((bitcast<u32>(i) ^ seed) ^ pcg(bitcast<u32>(j) ^ pcg(bitcast<u32>(k))));
}
fn pdGrad(h: u32) -> vec3f {
  var g = array<vec3f, 12>(
    vec3f(1.0, 1.0, 0.0), vec3f(-1.0, 1.0, 0.0), vec3f(1.0, -1.0, 0.0), vec3f(-1.0, -1.0, 0.0),
    vec3f(1.0, 0.0, 1.0), vec3f(-1.0, 0.0, 1.0), vec3f(1.0, 0.0, -1.0), vec3f(-1.0, 0.0, -1.0),
    vec3f(0.0, 1.0, 1.0), vec3f(0.0, -1.0, 1.0), vec3f(0.0, 1.0, -1.0), vec3f(0.0, -1.0, -1.0));
  return g[h % 12u];
}
fn pdCorner(d: vec3f, c: vec3i, seed: u32) -> f32 {
  let t = 0.6 - dot(d, d);
  if (t <= 0.0) { return 0.0; }
  let t2 = t * t;
  return t2 * t2 * dot(pdGrad(pdLatticeHash(c.x, c.y, c.z, seed)), d);
}
fn pdSimplex3(p: vec3f, seed: u32) -> f32 {
  let s = (p.x + p.y + p.z) / 3.0;
  let ijk = vec3i(floor(p + vec3f(s)));
  let t = f32(ijk.x + ijk.y + ijk.z) / 6.0;
  let d0 = p - (vec3f(ijk) - vec3f(t));
  var i1: vec3i; var i2: vec3i;
  if (d0.x >= d0.y) {
    if (d0.y >= d0.z) { i1 = vec3i(1, 0, 0); i2 = vec3i(1, 1, 0); }
    else if (d0.x >= d0.z) { i1 = vec3i(1, 0, 0); i2 = vec3i(1, 0, 1); }
    else { i1 = vec3i(0, 0, 1); i2 = vec3i(1, 0, 1); }
  } else {
    if (d0.y < d0.z) { i1 = vec3i(0, 0, 1); i2 = vec3i(0, 1, 1); }
    else if (d0.x < d0.z) { i1 = vec3i(0, 1, 0); i2 = vec3i(0, 1, 1); }
    else { i1 = vec3i(0, 1, 0); i2 = vec3i(1, 1, 0); }
  }
  let G = 1.0 / 6.0;
  let d1 = d0 - vec3f(i1) + vec3f(G);
  let d2 = d0 - vec3f(i2) + vec3f(2.0 * G);
  let d3 = d0 - vec3f(1.0) + vec3f(3.0 * G);
  return 32.0 * (pdCorner(d0, ijk, seed) + pdCorner(d1, ijk + i1, seed) + pdCorner(d2, ijk + i2, seed) + pdCorner(d3, ijk + vec3i(1), seed));
}
fn pdFbm(p: vec3f, seed: u32, octaves: f32, rough: f32) -> f32 {
  var sum = 0.0; var amp = 1.0; var norm = 0.0; var f = 1.0;
  let n = u32(clamp(round(octaves), 1.0, 6.0));
  for (var o = 0u; o < n; o++) {
    sum += amp * pdSimplex3(p * f, seed + o * 1013u);
    norm += amp; amp *= rough; f *= 2.0;
  }
  return sum / max(norm, 1e-6);
}
/** Offset of noise potential k (0, 1, 2): the three potentials are one fbm read at three places. */
fn pdPotOff(k: u32) -> vec3f {
  if (k == 1u) { return vec3f(31.416, 17.123, 9.271); }
  if (k == 2u) { return vec3f(-12.734, 45.311, 23.917); }
  return vec3f(0.0);
}
/**
 * Noise vector at p: the curl of the three potentials (curl3 in noise.ts) or the potentials themselves
 * (vecNoise3). COMPILE TIME: the shader compiler pastes a function into every place that calls it, and
 * pdFbm is large, so both forms run through ONE pdFbm call in a loop (curl = 12 reads: 6 central
 * differences of potential k along an axis; simplex = 3 reads). Written as 15 separate calls this
 * function alone took most of the dot shader's ~20 s compile. Keep it to one call site.
 */
fn pdNoiseVec(p: vec3f, seed: u32, oc: f32, ro: f32, curl: bool) -> vec3f {
  let e = 0.01;
  // curl term j = d(potential K[j]) / d(axis A[j]); curl = (t0 - t1, t2 - t3, t4 - t5)
  var K = array<u32, 6>(2u, 1u, 0u, 2u, 1u, 0u);
  var A = array<vec3f, 6>(
    vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), vec3f(0.0, 0.0, 1.0),
    vec3f(1.0, 0.0, 0.0), vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0));
  var d = array<f32, 6>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  let n = select(3u, 12u, curl);
  for (var i = 0u; i < n; i++) {
    var j = i;
    var sgn = 1.0;
    var q = p + pdPotOff(min(i, 2u));
    if (curl) {
      j = i / 2u;
      sgn = select(-1.0, 1.0, (i & 1u) == 0u);
      q = p + A[j] * (e * sgn) + pdPotOff(K[j]);
    }
    d[j] += sgn * pdFbm(q, seed, oc, ro);
  }
  if (!curl) { return vec3f(d[0], d[1], d[2]); }
  let s = 2.0 * e;
  return vec3f(d[0] / s - d[1] / s, d[2] / s - d[3] / s, d[4] / s - d[5] / s);
}

fn pdSmooth01(x: f32) -> f32 { let t = clamp(x, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

fn pdFalloff(base: u32, fi: u32, p: vec3f) -> f32 {
  let inv = mat4x4f(pdfv(base, fi, 0u), pdfv(base, fi, 1u), pdfv(base, fi, 2u), pdfv(base, fi, 3u));
  let q = (inv * vec4f(p, 1.0)).xyz;
  let h0 = pdfv(base, fi, 8u);
  let h1 = pdfv(base, fi, 9u);
  let r = max(h0.z, 1e-6);
  let shape = u32(round(h1.y));
  var x = length(q) / r;
  if (shape == 1u) { x = 0.0; }
  else if (shape == 2u) { x = abs(q.z) / r; }
  else if (shape == 3u) { x = length(q.xy) / r; }
  else if (shape == 4u) { x = max(max(abs(q.x), abs(q.y)), abs(q.z)) / r; }
  if (x > 1.0) { return 0.0; }
  x = max(x, 0.0);
  let preset = u32(round(h1.x));
  if (preset == 0u) { return 1.0; }
  if (preset == 1u) { return 1.0 - x; }
  if (preset == 2u) { return 1.0 - pdSmooth01(x); }
  if (preset == 3u) { return (1.0 / (1.0 + 16.0 * x * x) - 1.0 / 17.0) / (1.0 - 1.0 / 17.0); }
  if (preset == 4u) { let s = sin(3.14159265 * x * x); return s * s; }
  let f = x * 15.0;
  let i = min(u32(floor(f)), 14u);
  return mix(pdfF(base, fi, 60u + i), pdfF(base, fi, 61u + i), f - f32(i));
}

fn pdIsFlow(kind: u32) -> bool {
  return kind == 1u || kind == 2u || kind == 3u || kind == 16u || kind == 15u || kind == 17u || kind == 6u;
}

fn pdTiming(base: u32, fi: u32, kind: u32, age: f32) -> f32 {
  let h2 = pdfv(base, fi, 10u);
  let mode = u32(round(h2.x));
  if (mode == 0u) { return 1.0; }
  let a = age - h2.y;
  if (mode == 2u && pdIsFlow(kind)) { return max(0.0, a); }
  return pdSmooth01(a / max(h2.z, 1e-3));
}

fn pdRot(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(v.x * c - v.y * s, v.x * s + v.y * c); }

fn pdFieldF(g: u32, i: u32) -> f32 { return strokeParams[g + i / 128u].v[(i % 128u) / 4u][i % 4u]; }
fn pdFieldCell(g: u32, cell: u32) -> vec3f {
  let k = cell * 3u;
  return vec3f(pdFieldF(g, k), pdFieldF(g, k + 1u), pdFieldF(g, k + 2u));
}
/** Bilinear sample of a packed grid at surface-local (x, y); outside = zero (sampleGrid in field.ts). */
fn pdFieldGrid(g: u32, dim: vec4f, l: vec2f) -> vec3f {
  if (g == 0u || dim.x < 2.0 || dim.y < 2.0) { return vec3f(0.0); }
  let pw = u32(dim.x); let ph = u32(dim.y);
  let gx = (l.x / dim.z + 0.5) * f32(pw - 1u);
  let gy = (l.y / dim.w + 0.5) * f32(ph - 1u);
  if (!(gx >= 0.0 && gy >= 0.0 && gx <= f32(pw - 1u) && gy <= f32(ph - 1u))) { return vec3f(0.0); }
  let i = min(u32(floor(gx)), pw - 2u);
  let j = min(u32(floor(gy)), ph - 2u);
  let fx = gx - f32(i); let fy = gy - f32(j);
  let a = pdFieldCell(g, j * pw + i); let b = pdFieldCell(g, j * pw + i + 1u);
  let c = pdFieldCell(g, (j + 1u) * pw + i); let d = pdFieldCell(g, (j + 1u) * pw + i + 1u);
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}
/** World vector of a field block at world p (fieldBlockPoint in fieldGpu.ts; makeFieldSampler in field.ts). */
fn pdFieldAt(fb: u32, p: vec3f, ts: f32, blend: f32, scroll: vec2f, rotDeg: f32) -> vec3f {
  let h = strokeParams[fb].v[0];
  let p4 = vec4f(p, 1.0);
  let l = vec2f(dot(strokeParams[fb].v[3], p4), dot(strokeParams[fb].v[4], p4)) - scroll * ts;
  let ang = rotDeg * ts * 0.017453292519943295;
  let c = cos(ang); let s = sin(ang);
  let r = vec2f(l.x * c + l.y * s, -l.x * s + l.y * c);
  var v = pdFieldGrid(u32(h.x), strokeParams[fb].v[1], r);
  if (h.y > 0.5 && blend > 0.0) { v = mix(v, pdFieldGrid(u32(h.y), strokeParams[fb].v[2], r), clamp(blend, 0.0, 1.0)); }
  let vr = vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
  return strokeParams[fb].v[5].xyz * vr.x + strokeParams[fb].v[6].xyz * vr.y + strokeParams[fb].v[7].xyz * v.z;
}

/** One force's displacement (world). Mirrors evalForce in math.ts. */
fn pdForceOne(base: u32, fi: u32, p: vec3f, t: f32, age: f32, tng: vec3f, nor: vec3f) -> vec3f {
  let h0 = pdfv(base, fi, 8u);
  let h1 = pdfv(base, fi, 9u);
  let ext = pdfv(base, fi, 19u);
  if (ext.y < 0.5) { return vec3f(0.0); }
  let kind = u32(round(h0.x));
  if (kind == 13u || kind == 14u || kind >= 22u) { return vec3f(0.0); }
  let w = pdFalloff(base, fi, p);
  if (w <= 0.0) { return vec3f(0.0); }
  let A = pdTiming(base, fi, kind, age);
  let S = h0.y * w * A;
  let fps = max(F.fps, 1e-6);
  let ts = t / fps;
  let travel = u32(round(pdfv(base, fi, 10u).x)) == 2u;
  let ax = pdfv(base, fi, 4u).xyz; let ay = pdfv(base, fi, 5u).xyz; let az = pdfv(base, fi, 6u).xyz;
  let c0 = pdfv(base, fi, 7u).xyz;
  let d = p - c0;
  let qr = vec3f(dot(ax, d), dot(ay, d), dot(az, d));
  let P0 = pdfv(base, fi, 11u); let P1 = pdfv(base, fi, 12u);
  var dl = vec3f(0.0);
  var world = vec3f(0.0);
  var isWorld = false;
  let DEG = 0.017453292519943295;
  let TAU = 6.283185307179586;

  if (kind == 0u) { // gravity
    let r = length(qr);
    if (r >= 1e-6) {
      var mag = S;
      if (P0.x > 0.0) { let core = max(h0.w, 1e-3); mag *= pow(core / max(core, r), P0.x); }
      if (P0.y < 0.5 && mag > r) { mag = r; }
      dl = -qr / r * mag;
    }
  } else if (kind == 1u) { // vector field: integrate along the packed field
    let fb = u32(ext.z);
    if (fb != 0u) {
      let steps = u32(clamp(round(select(P0.x, 8.0, P0.x == 0.0)), 1.0, 32.0));
      let hs = S / f32(steps);
      var x = p;
      for (var i = 0u; i < steps; i++) { x += pdFieldAt(fb, x, ts, P0.y, P0.zw, P1.x) * hs; }
      world = x - p; isWorld = true;
    }
  } else if (kind == 2u || kind == 6u) { // swirl, tornado
    var wz = 1.0;
    var along = length(qr.xy) / max(h0.z, 1e-6);
    if (kind == 6u) {
      let hh = max(P0.w, 1e-3);
      wz = select(0.0, 1.0, qr.z >= 0.0 && qr.z <= hh);
      along = qr.z / hh;
    }
    if (wz > 0.0) {
      let rxy = length(qr.xy);
      let ang = (S * (1.0 + P0.x * along) + P0.z * ts * w) * DEG * wz;
      dl = vec3f(pdRot(qr.xy, ang) - qr.xy, 0.0);
      if (P0.y != 0.0 && rxy > 1e-6) {
        let pull = min(P0.y * w * A * wz, rxy);
        dl = vec3f(dl.xy - qr.xy / rxy * pull, 0.0);
      }
    }
  } else if (kind == 3u || kind == 16u) { // noise, drift
    let isDrift = kind == 16u;
    let freq = P0.x; let speed = P0.y;
    let seed = u32(select(P1.y, P0.w, isDrift));
    let oc = select(P0.z, 1.0, isDrift);
    let ro = select(P0.w, 0.5, isDrift);
    let simplex = !isDrift && P1.x > 0.5;
    let sh = ts * speed * vec3f(0.31, 0.57, 0.83);
    var gate = 1.0;
    if (isDrift) { gate = smoothstep(P0.z, P0.z * 1.5 + 1.0, length(qr)); }
    // one pdNoiseVec call for both timings (compile time, see pdNoiseVec): "age as travel" integrates
    // "steps" times along the flow, every other timing is a single read scaled by S
    let flow = travel && !isDrift;
    let steps = select(1u, u32(clamp(round(select(8.0, P1.z, P1.z > 0.0)), 1.0, 32.0)), flow);
    let h = S / f32(steps);
    var x = qr;
    for (var i = 0u; i < steps; i++) {
      let nv = pdNoiseVec(x * freq + sh, seed, oc, ro, !simplex);
      if (flow) { x += nv * h; } else { dl = nv * S * gate; }
    }
    if (flow) { dl = x - qr; }
  } else if (kind == 4u) { // wave
    let shape = u32(round(P1.x));
    var r = length(qr);
    var radial = select(vec3f(1.0, 0.0, 0.0), qr / r, r > 1e-6);
    if (shape == 1u) { r = length(qr.yz); radial = select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, qr.yz / r), r > 1e-6); }
    else if (shape == 2u) { r = qr.x; radial = vec3f(1.0, 0.0, 0.0); }
    var amp = sin(TAU * (r / max(P0.x, 1e-3) - ts * P0.y) + P0.z * DEG);
    if (P1.y > 0.0) { amp *= cos(TAU * P1.y * ts); }
    let dir = u32(round(P0.w));
    if (dir == 1u) { world = nor * S * amp; isWorld = true; }
    else if (dir == 3u) { world = tng * S * amp; isWorld = true; }
    else if (dir == 2u) { dl = vec3f(0.0, 0.0, 1.0) * S * amp; }
    else { dl = radial * S * amp; }
  } else if (kind == 5u) { // cymatics
    let L = max(P0.z, 1e-3);
    let x = qr.x / L + 0.5; let y = qr.y / L + 0.5;
    if (x >= 0.0 && x <= 1.0 && y >= 0.0 && y <= 1.0) {
      let n = max(1.0, P0.x) * 3.14159265; let m = max(1.0, P0.y) * 3.14159265;
      let phi = sin(n * x) * sin(m * y) + sin(m * x) * sin(n * y);
      let gx = n * cos(n * x) * sin(m * y) + m * cos(m * x) * sin(n * y);
      let gy = m * sin(n * x) * cos(m * y) + n * sin(m * x) * cos(n * y);
      let g2 = gx * gx + gy * gy + 1e-4;
      let st = vec2f(-phi * gx / g2, -phi * gy / g2) * L;
      let l = length(st);
      if (l > 1e-9) { let mag = select(S, min(l, S), S >= 0.0); dl = vec3f(st / l * mag, 0.0); }
    }
  } else if (kind == 7u) { // torus
    let R = P0.x;
    let rxy = length(qr.xy);
    let c = select(vec3f(R, 0.0, 0.0), vec3f(qr.xy / rxy * R, 0.0), rxy > 1e-6);
    let dd = c - qr;
    let l = length(dd);
    if (l > 1e-6) { dl = dd / l * min(l, S); }
    dl.z += P0.y * w * sin(P0.w * atan2(qr.y, qr.x) + TAU * P0.z * ts);
  } else if (kind == 8u) { // shell
    let r = length(qr);
    if (r >= 1e-6) {
      let dir = qr / r;
      let k = clamp(P0.x - r, -abs(S), abs(S)) + P0.y * w * sin(TAU * P0.z * ts + 7.0 * (dir.x + 2.0 * dir.y + 3.0 * dir.z));
      dl = dir * k;
    }
  } else if (kind == 9u) { // line attract (segment)
    let hh = P0.x / 2.0;
    let dd = vec3f(clamp(qr.x, -hh, hh) - qr.x, -qr.y, -qr.z);
    let l = length(dd);
    if (l > 1e-6) { dl = dd / l * min(l, S); }
  } else if (kind == 10u) { // twist string
    let rr = length(qr.yz);
    if (rr >= 1e-6) {
      let ang = (P0.y * w * A + P0.z * ts * w) * DEG;
      let yz = pdRot(qr.yz, ang);
      let tgt = rr + clamp(P0.x - rr, -abs(S), abs(S));
      dl = vec3f(0.0, yz / rr * tgt - qr.yz);
    }
  } else if (kind == 11u) { // burst
    let tau = (t - P0.x) / fps;
    let r = length(qr);
    if (tau >= 0.0 && r >= 1e-6) {
      dl = qr / r * S * (1.0 - exp(-max(P0.y, 0.0) * tau)) * exp(-max(P0.z, 0.0) * tau);
    }
  } else if (kind == 12u) { // cone
    let r = length(qr);
    if (r >= 1e-6) {
      let cc = cos(clamp(P0.x, 0.1, 179.0) * DEG);
      let ca = qr.z / r;
      if (ca > cc) { dl = vec3f(0.0, 0.0, S * smoothstep(cc, cc + max(P0.y, 1e-3) * (1.0 - cc), ca)); }
    }
  } else if (kind == 15u) { // wind
    let g = 1.0 + P0.x * pdSimplex3(vec3f(ts * P0.y, p.x * 0.002, p.y * 0.002), u32(P0.z));
    dl = vec3f(S * g, 0.0, 0.0);
  } else if (kind == 19u) { // bend
    let k = S * DEG / max(h0.z, 1e-6);
    if (abs(k) >= 1e-9) {
      let R = 1.0 / k; let th = k * qr.x;
      dl = vec3f((R - qr.y) * sin(th) - qr.x, R - (R - qr.y) * cos(th) - qr.y, 0.0);
    }
  } else if (kind == 20u) { // twist
    let yz = pdRot(qr.yz, S * DEG * qr.x / max(h0.z, 1e-6));
    dl = vec3f(0.0, yz - qr.yz);
  } else if (kind == 21u) { // taper
    let s = S * qr.x / max(h0.z, 1e-6);
    dl = vec3f(0.0, qr.yz * s);
  }
  var out = select(ax * dl.x + ay * dl.y + az * dl.z, world, isWorld);
  if (ext.x > 0.5) { out -= nor * dot(out, nor); }
  if (h1.z > 0.0) { let l = length(out); if (l > h1.z) { out = out / l * h1.z; } }
  return out;
}

fn pdForceSum(base: u32, mask: u32, p: vec3f, t: f32, age: f32, tng: vec3f, nor: vec3f) -> vec3f {
  var s = vec3f(0.0);
  for (var i = 0u; i < 32u; i++) {
    if ((mask & (1u << i)) != 0u) { s += pdForceOne(base, i, p, t, age, tng, nor); }
  }
  return s;
}

fn pdInv3(m: mat3x3f) -> mat3x3f {
  let r0 = cross(m[1], m[2]); let r1 = cross(m[2], m[0]); let r2 = cross(m[0], m[1]);
  let det = dot(m[0], r0);
  return transpose(mat3x3f(r0, r1, r2)) * (1.0 / select(det, 1e-12, abs(det) < 1e-12));
}

fn pdForceAge(slot: u32, u: f32, t: f32) -> f32 {
  let f = clamp(u, 0.0, 1.0) * 11.0;
  let i = min(u32(floor(f)), 10u);
  let a = spF(slot, 100u + i); let b = spF(slot, 101u + i);
  var th = mix(a, b, f - f32(i));
  if (a >= 1e9 || b >= 1e9) { th = max(a, b); }
  return (t - th) / max(F.fps, 1e-6);
}

/** Modifier hook: surface-local p -> displaced surface-local p (sumForces in math.ts). */
fn pdForces(p: vec3f, c: DotContext) -> vec3f {
  let h = strokeParams[c.pslot].v[24];
  if (h.w < 0.5) { return p; }
  let mask = u32(h.x) | (u32(h.y) << 16u);
  if (mask == 0u) { return p; }
  let base = u32(h.z);
  let M3 = mat3x3f(c.model[0].xyz, c.model[1].xyz, c.model[2].xyz);
  let pw = (c.model * vec4f(p, 1.0)).xyz;
  let tng = normalize(M3 * c.tangent + vec3f(1e-9, 0.0, 0.0));
  let nor = normalize(M3 * c.normal + vec3f(0.0, 0.0, 1e-9));
  let t = F.time;
  let age = pdForceAge(c.pslot, c.u, t);
  // Pass 0 sums the forces at the frame time; pass k > 0 looks at force k - 1: a Freeze re-sums them at
  // its freeze frame and holds that inside its region, a Recall scales the result down. COMPILE TIME:
  // one loop round a single pdForceSum call, because the compiler pastes the whole sum (every force
  // kind, noise included) into each place that calls it; a second call doubled the compile.
  var total = vec3f(0.0);
  var recall = 0.0;
  for (var k = 0u; k <= 32u; k++) {
    var tt = t;
    var aa = age;
    var wz = 1.0;
    if (k > 0u) {
      let i = k - 1u;
      if ((mask & (1u << i)) == 0u) { continue; }
      let h0 = pdfv(base, i, 8u);
      if (pdfv(base, i, 19u).y < 0.5) { continue; }
      let kind = u32(round(h0.x));
      if (kind == 13u) { recall = max(recall, clamp(h0.y * pdFalloff(base, i, pw), 0.0, 1.0)); }
      if (kind != 14u) { continue; }
      wz = pdFalloff(base, i, pw) * clamp(h0.y, 0.0, 1.0);
      let tf = pdfv(base, i, 11u).x;
      if (!(wz > 0.0 && tf < t)) { continue; }
      tt = tf;
      aa = age - (t - tf) / max(F.fps, 1e-6);
    }
    let sum = pdForceSum(base, mask, pw, tt, aa, tng, nor);
    if (k == 0u) { total = sum; } else { total = mix(total, sum, wz); }
  }
  total *= 1.0 - recall;
  return p + pdInv3(M3) * total;
}
`;
