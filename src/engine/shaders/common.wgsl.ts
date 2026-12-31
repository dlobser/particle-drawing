/**
 * WGSL shared by every render style. Group 0 is the per-frame shared data, group 1 binding 0 is
 * the style's stroke records. Layouts must match bake/layout.ts and gpu/records.ts.
 */
export const COMMON_WGSL = /* wgsl */ `
struct Frame {
  view: mat4x4f,
  proj: mat4x4f,
  viewport: vec2f,
  pxScale: f32,
  time: f32,
  frame: f32,
  fps: f32,
  passSeed: u32,
  /** Opacity multiplier for every style (accumulation density mode: 1 / passes). */
  alphaScale: f32,
  /** Particle dot size multiplier (accumulation dot size scale). */
  dotScale: f32,
  /** Particle opacity multiplier (interactive level of detail compensation). */
  dotAlpha: f32,
  /** Image cache debug view: > 0.5 tints live particles red. */
  debugTint: f32,
  pad2: f32,
};

struct StrokeRec {
  model: mat4x4f,
  sampleOffset: u32,
  sampleCount: u32,
  seed: u32,
  param: u32,
  length: f32,
  spacing: f32,
  first: u32,
  count: u32,
  /** Index into strokeParams (per-stroke reveal/dash/ext block, see engine/reveal/params.ts). */
  pslot: u32,
  /** Bit 1: ignore F.passSeed (Looks or layers outside the accumulation scope). */
  flags: u32,
  pad2: u32, pad3: u32,
  /** Surface units per brush unit: Look lengths (scatter, depth thickness) are multiplied by it. */
  unit: f32, pad4: u32, pad5: u32, pad6: u32,
};

/** Mean axis scale of a model matrix: the one scale a stroke's width and scatter get from it. */
fn pdMeanScale(m: mat4x4f) -> f32 {
  return (length(m[0].xyz) + length(m[1].xyz) + length(m[2].xyz)) / 3.0;
}

/**
 * Factor for a local offset along dir so it comes out pdMeanScale(m) long whatever its direction:
 * on a surface scaled differently per axis a line keeps one width instead of widening along the
 * stretched axis. 1 for evenly scaled models.
 */
fn pdEven(m: mat4x4f, dir: vec3f) -> f32 {
  let l = length((m * vec4f(dir, 0.0)).xyz);
  let d = length(dir);
  return select(1.0, pdMeanScale(m) * d / l, l > 1e-12 && d > 1e-12);
}

/** Accumulation pass seed for a record (0 when the record is outside the accumulation scope). */
fn recPassSeed(rec: StrokeRec) -> u32 { return select(F.passSeed, 0u, (rec.flags & 1u) != 0u); }

struct Sample {
  pos: vec3f, width: f32,
  tangent: vec3f, opacity: f32,
  side: vec3f, scatter: f32,
  normal: vec3f, mix: f32,
  color: vec4f,
  dotSize: f32, density: f32, jitter: f32, arc: f32,
};

/** Passed to modifier WGSL hooks. */
struct DotContext {
  u: f32,
  s: f32,
  time: f32,
  frame: f32,
  strokeIndex: u32,
  dotIndex: u32,
  rand: vec4f,
  tangent: vec3f,
  side: vec3f,
  normal: vec3f,
  /** strokeParams slot of this stroke (per-stroke parameter block). */
  pslot: u32,
  /** Model matrix of this instance (surface-local -> world; forces work in world space). */
  model: mat4x4f,
};

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> samples: array<vec4f>;
@group(0) @binding(2) var<storage, read> luts: array<f32>;
@group(0) @binding(3) var sprites: texture_2d_array<f32>;
@group(0) @binding(4) var spriteSampler: sampler;
@group(1) @binding(0) var<storage, read> strokes: array<StrokeRec>;

// PCG hash. Mirrors pcgHash in src/core/random.ts.
fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn hash2(a: u32, b: u32) -> u32 { return pcg(a ^ pcg(b)); }
fn hash3(a: u32, b: u32, c: u32) -> u32 { return pcg(a ^ pcg(b ^ pcg(c))); }
fn toUnit(h: u32) -> f32 { return f32(h >> 8u) * (1.0 / 16777216.0); }
fn rand4(seed: u32, i: u32) -> vec4f {
  let h = hash2(seed, i);
  return vec4f(toUnit(h), toUnit(pcg(h + 1u)), toUnit(pcg(h + 2u)), toUnit(pcg(h + 3u)));
}

fn latticeValue(x: i32, y: i32, z: i32, seed: u32) -> f32 {
  return toUnit(hash3(bitcast<u32>(x) ^ seed, bitcast<u32>(y), bitcast<u32>(z)));
}
/** Smooth value noise in [0,1]. */
fn vnoise3(p: vec3f, seed: u32) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  let a = mix(latticeValue(i.x, i.y, i.z, seed), latticeValue(i.x + 1, i.y, i.z, seed), w.x);
  let b = mix(latticeValue(i.x, i.y + 1, i.z, seed), latticeValue(i.x + 1, i.y + 1, i.z, seed), w.x);
  let c = mix(latticeValue(i.x, i.y, i.z + 1, seed), latticeValue(i.x + 1, i.y, i.z + 1, seed), w.x);
  let d = mix(latticeValue(i.x, i.y + 1, i.z + 1, seed), latticeValue(i.x + 1, i.y + 1, i.z + 1, seed), w.x);
  return mix(mix(a, b, w.y), mix(c, d, w.y), w.z);
}

/** Index of the record whose [first, first+count) range contains instance ii. */
fn findRecord(ii: u32) -> u32 {
  var lo = 0u;
  var hi = arrayLength(&strokes);
  loop {
    if (hi - lo <= 1u) { break; }
    let mid = (lo + hi) / 2u;
    if (strokes[mid].first <= ii) { lo = mid; } else { hi = mid; }
  }
  return lo;
}

fn loadSample(rec: StrokeRec, i: u32) -> Sample {
  let b = (rec.sampleOffset + min(i, rec.sampleCount - 1u)) * 6u;
  let v0 = samples[b]; let v1 = samples[b + 1u]; let v2 = samples[b + 2u];
  let v3 = samples[b + 3u]; let v4 = samples[b + 4u]; let v5 = samples[b + 5u];
  return Sample(v0.xyz, v0.w, v1.xyz, v1.w, v2.xyz, v2.w, v3.xyz, v3.w, v4, v5.x, v5.y, v5.z, v5.w);
}

/** Linear interpolation between baked samples at fractional sample index f. */
fn sampleAt(rec: StrokeRec, f: f32) -> Sample {
  let i0 = u32(max(floor(f), 0.0));
  let t = clamp(f - f32(i0), 0.0, 1.0);
  let a = loadSample(rec, i0);
  let b = loadSample(rec, i0 + 1u);
  var s: Sample;
  s.pos = mix(a.pos, b.pos, t);
  s.width = mix(a.width, b.width, t);
  s.tangent = normalize(mix(a.tangent, b.tangent, t) + vec3f(1e-7, 0.0, 0.0));
  s.opacity = mix(a.opacity, b.opacity, t);
  s.side = normalize(mix(a.side, b.side, t) + vec3f(0.0, 1e-7, 0.0));
  s.scatter = mix(a.scatter, b.scatter, t);
  s.normal = normalize(mix(a.normal, b.normal, t) + vec3f(0.0, 0.0, 1e-7));
  s.mix = mix(a.mix, b.mix, t);
  s.color = mix(a.color, b.color, t);
  s.dotSize = mix(a.dotSize, b.dotSize, t);
  s.density = mix(a.density, b.density, t);
  s.jitter = mix(a.jitter, b.jitter, t);
  s.arc = mix(a.arc, b.arc, t);
  return s;
}

/** Inverse-CDF / LUT lookup: 256 entries per table. */
fn lut(table: u32, x: f32) -> f32 {
  let f = clamp(x, 0.0, 1.0) * 255.0;
  let i = u32(floor(f));
  let j = min(i + 1u, 255u);
  return mix(luts[table * 256u + i], luts[table * 256u + j], f - f32(i));
}

fn rgb2hsv(c: vec3f) -> vec3f {
  let K = vec4f(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  let p = mix(vec4f(c.bg, K.wz), vec4f(c.gb, K.xy), step(c.b, c.g));
  let q = mix(vec4f(p.xyw, c.r), vec4f(c.r, p.yzx), step(p.x, c.r));
  let d = q.x - min(q.w, q.y);
  let e = 1.0e-10;
  return vec3f(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
fn hsv2rgb(c: vec3f) -> vec3f {
  let K = vec4f(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  let p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, vec3f(0.0), vec3f(1.0)), c.y);
}

/** Quad corner for vertex 0..5 (two triangles), in -1..1. */
fn quadCorner(vi: u32) -> vec2f {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  return c[vi];
}
`;
