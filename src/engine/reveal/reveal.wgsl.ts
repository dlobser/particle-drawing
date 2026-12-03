/**
 * WGSL for the per-stroke parameter block (group 0 binding 5) and the reveal + dash evaluation.
 * Mirrors math.ts exactly (see there for the maths). Appended to the common WGSL by the engine, so
 * every style and modifier hook can call `strokeMods(slot, u)` and read `strokeParams[slot]`.
 */
export const STROKE_PARAMS_WGSL = /* wgsl */ `
struct StrokeParams { v: array<vec4f, 32> };
@group(0) @binding(5) var<storage, read> strokeParams: array<StrokeParams>;

struct DotMods { alpha: f32, width: f32, opacity: f32, scatter: f32, density: f32, dotSize: f32 };

fn spF(slot: u32, i: u32) -> f32 { return strokeParams[slot].v[i / 4u][i % 4u]; }

fn spTable(slot: u32, o: u32, x: f32) -> f32 {
  let f = clamp(x, 0.0, 1.0) * 15.0;
  let i = min(u32(floor(f)), 14u);
  let t = f - f32(i);
  return mix(spF(slot, o + i), spF(slot, o + i + 1u), t);
}

fn applyShapeMods(m: ptr<function, DotMods>, mask: u32, v: f32) {
  if ((mask & 1u) != 0u) { (*m).width *= v; }
  if ((mask & 2u) != 0u) { (*m).opacity *= v; }
  if ((mask & 4u) != 0u) { (*m).scatter *= v; }
  if ((mask & 8u) != 0u) { (*m).density *= v; }
  if ((mask & 16u) != 0u) { (*m).dotSize *= v; }
}

/** Reveal + dash visibility and shape multipliers for normalised arc length u. */
fn strokeMods(slot: u32, u: f32) -> DotMods {
  var m = DotMods(1.0, 1.0, 1.0, 1.0, 1.0, 1.0);
  let r0 = strokeParams[slot].v[0];
  let r1 = strokeParams[slot].v[1];
  let misc = strokeParams[slot].v[6];
  let mask = u32(r1.w);
  let segment = r0.x > 0.5;
  let head = r0.y;
  let dir = u32(r1.x);
  var x = u;
  if (dir == 1u) { x = 1.0 - u; }
  else if (dir >= 2u) {
    let half = max(max(r1.z, 1.0 - r1.z), 1e-6);
    x = abs(u - r1.z) / half;
    if (dir == 3u) { x = 1.0 - x; }
  }
  let vs = select(0.0, max(0.0, head - r0.z), segment);
  let ve = min(1.0, head);
  if (head <= 0.0 || x < vs || x > ve || vs >= 0.99999) { m.alpha = 0.0; return m; }
  let fade = r1.y;
  if (fade > 0.0) {
    if (ve < 1.0) { m.alpha *= clamp((ve - x) / fade, 0.0, 1.0); }
    if (vs > 0.0) { m.alpha *= clamp((x - vs) / fade, 0.0, 1.0); }
  }
  let L = select(r0.w, r0.z, segment);
  if (misc.y > 0.5 && L > 0.0) {
    let kr = (x - (head - L)) / L;
    if (segment || kr >= 0.0) { applyShapeMods(&m, mask, spTable(slot, 28u, kr)); }
  }

  let d0 = strokeParams[slot].v[2];
  if (d0.x > 0.5) {
    let d1 = strokeParams[slot].v[3];
    let len = misc.x;
    var dl = d0.y;
    var gl = d0.z;
    if (d1.x > 0.0) {
      let period = len / d1.x;
      let f = dl / (dl + gl);
      dl = period * f;
      gl = period - dl;
    }
    let s = u * len - d0.w;
    let n = u32(d1.w);
    var on = false;
    var k = 0.0;
    if (n > 0u) {
      var cycle = 0.0;
      for (var i = 0u; i < n; i++) { cycle += dl * spF(slot, 16u + i) + gl; }
      var ph = s - floor(s / cycle) * cycle;
      for (var i = 0u; i < n; i++) {
        let d = dl * spF(slot, 16u + i);
        if (ph < d) { on = true; k = ph / d; break; }
        ph -= d + gl;
        if (ph < 0.0) { break; }
      }
    } else {
      let P = dl + gl;
      let cell = floor(s / P);
      let ph = (s - cell * P) / P;
      var onF = dl / P;
      if (misc.w > 0.5) {
        let uc = clamp(((cell + 0.5) * P + d0.w) / max(len, 1e-6), 0.0, 1.0);
        let a = dl * spTable(slot, 60u, uc);
        let b = gl * spTable(slot, 76u, uc);
        onF = select(0.0, a / (a + b), a + b > 0.0);
      }
      if (d1.y > 0.0) {
        let h = hash2(u32(d1.z), bitcast<u32>(i32(cell)));
        onF = clamp(onF * (1.0 + d1.y * (toUnit(h) * 2.0 - 1.0)), 0.0, 1.0);
      }
      on = ph < onF;
      k = select(0.0, ph / onF, onF > 0.0);
    }
    if (!on) { m.alpha = 0.0; return m; }
    if (misc.z > 0.5) { applyShapeMods(&m, max(mask, 1u), spTable(slot, 44u, k)); }
  }
  return m;
}

/** Where the visible part begins or ends near u (draw-on ends; with dashes, the gap around u). Mirrors math.ts strokeEdges. */
fn strokeEdges(slot: u32, u: f32, dashes: bool) -> array<f32, 6> {
  var e = array<f32, 6>(-9.0, -9.0, -9.0, -9.0, -9.0, -9.0);
  let r0 = strokeParams[slot].v[0];
  let r1 = strokeParams[slot].v[1];
  let head = r0.y;
  if (head <= 0.0) { return e; }
  let dir = u32(r1.x);
  let c = r1.z;
  let half = max(max(c, 1.0 - c), 1e-6);
  for (var j = 0u; j < 2u; j++) {
    let xb = select(min(1.0, head), select(0.0, max(0.0, head - r0.z), r0.x > 0.5), j == 0u);
    if (dir == 0u) { e[j * 2u] = xb; }
    else if (dir == 1u) { e[j * 2u] = 1.0 - xb; }
    else {
      let d = select(1.0 - xb, xb, dir == 2u) * half;
      e[j * 2u] = c - d;
      e[j * 2u + 1u] = c + d;
    }
  }
  let d0 = strokeParams[slot].v[2];
  if (dashes && d0.x > 0.5) {
    let d1 = strokeParams[slot].v[3];
    let misc = strokeParams[slot].v[6];
    let len = misc.x;
    var dl = d0.y;
    var gl = d0.z;
    if (d1.x > 0.0) {
      let period = len / d1.x;
      let f = dl / (dl + gl);
      dl = period * f;
      gl = period - dl;
    }
    let s = u * len - d0.w;
    let n = u32(d1.w);
    var a = -1e30;
    var b = -1e30;
    if (n > 0u) {
      var cycle = 0.0;
      for (var i = 0u; i < n; i++) { cycle += dl * spF(slot, 16u + i) + gl; }
      let base = floor(s / cycle) * cycle;
      let ph = s - base;
      var pos = 0.0;
      for (var i = 0u; i < n; i++) {
        let d = dl * spF(slot, 16u + i);
        if (ph < pos + d) { break; }
        if (ph < pos + d + gl) { a = base + pos + d; b = a + gl; break; }
        pos += d + gl;
      }
    } else {
      let P = dl + gl;
      let cell = floor(s / P);
      var onF = dl / P;
      if (misc.w > 0.5) {
        let uc = clamp(((cell + 0.5) * P + d0.w) / max(len, 1e-6), 0.0, 1.0);
        let ta = dl * spTable(slot, 60u, uc);
        let tb = gl * spTable(slot, 76u, uc);
        onF = select(0.0, ta / (ta + tb), ta + tb > 0.0);
      }
      if (d1.y > 0.0) {
        let h = hash2(u32(d1.z), bitcast<u32>(i32(cell)));
        onF = clamp(onF * (1.0 + d1.y * (toUnit(h) * 2.0 - 1.0)), 0.0, 1.0);
      }
      a = (cell + onF) * P;
      b = (cell + 1.0) * P;
    }
    if (len > 0.0 && a > -1e29) { e[4] = (a + d0.w) / len; e[5] = (b + d0.w) / len; }
  }
  return e;
}

/** Nearest visible u to a hidden u within reach (units) along a line of length units, or -1. Mirrors math.ts nearestVisible. */
fn nearestVisible(slot: u32, u: f32, length: f32, reach: f32, dashes: bool) -> f32 {
  if (reach <= 0.0 || length <= 0.0) { return -1.0; }
  let eps = min(1e-4, 1e-3 / length);
  let e = strokeEdges(slot, u, dashes);
  var best = -1.0;
  var bestD = reach;
  for (var j = 0u; j < 6u; j++) {
    if (e[j] < -8.0) { continue; }
    let d = abs(e[j] - u) * length;
    if (d > bestD) { continue; }
    let t = clamp(e[j] + select(-eps, eps, e[j] >= u), 0.0, 1.0);
    if (strokeMods(slot, t).alpha > 0.0) { best = t; bestD = d; }
  }
  return best;
}
`;
