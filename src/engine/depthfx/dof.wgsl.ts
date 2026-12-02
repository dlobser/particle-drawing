/**
 * Particle depth of field per dot (mirror of dofAmplitude in math.ts), composed into the particle
 * vertex stage through the modifier hook (modifiers/depthfx.mod.ts, fn `pdDof`).
 *
 * Data (strokeParams):
 *   stroke slot vec4 23: .y = focus multiplier (Look x layer on; 0 = offs), .z = grain mode + 10 x hold
 *     frames (0 hold, 1 flow, 2 boil, 3 loop), .w = global record slot  (.x belongs to the smear)
 *   global record (one slot): v0 [focusPoint, 1], v1 [focusNormal, nearRange], v2 [farRange, amountFar,
 *     amountNear, maxSpread], v3 [minJiggle, refDistance, spread 0 sphere | 1 disc, bokeh 0 | 1 ring | 2 hex],
 *     v4 [camRight, -], v5 [camUp, -], v6 [camPos, -], v7 [camFwd, -]
 */
export const DOF_WGSL = /* wgsl */ `
fn pdDofNoise(seed: u32, i: u32, grain: f32) -> vec3f {
  let mode = u32(grain) % 10u;
  let hold = max(1.0, floor(grain / 10.0));
  if (mode == 2u) {
    let ph = u32(floor(F.frame / hold));
    return rand4(hash2(seed, ph + 0xd0fu), i).xyz * 2.0 - 1.0;
  }
  if (mode == 1u || mode == 3u) {
    let t = F.time / max(F.fps, 1.0) * 1.5;
    let q = f32(i % 4096u) * 1.37;
    return vec3f(vnoise3(vec3f(q, t, 3.0), seed), vnoise3(vec3f(q, t, 29.0), seed), vnoise3(vec3f(q, t, 57.0), seed)) * 2.0 - 1.0;
  }
  return rand4(hash2(seed, 0xd0fu), i).xyz * 2.0 - 1.0;
}

fn pdDofInv3(m: mat3x3f) -> mat3x3f {
  let r0 = cross(m[1], m[2]);
  let r1 = cross(m[2], m[0]);
  let r2 = cross(m[0], m[1]);
  let det = dot(m[0], r0);
  return transpose(mat3x3f(r0, r1, r2)) * (1.0 / select(det, 1e-12, abs(det) < 1e-12));
}

fn pdDof(p: vec3f, c: DotContext) -> vec3f {
  let h = strokeParams[c.pslot].v[23];
  if (h.y <= 0.0 || h.w < 0.5) { return p; }
  let g = u32(h.w);
  let G0 = strokeParams[g].v[0]; let G1 = strokeParams[g].v[1]; let G2 = strokeParams[g].v[2]; let G3 = strokeParams[g].v[3];
  let pw = (c.model * vec4f(p, 1.0)).xyz;
  let sdist = dot(pw - G0.xyz, G1.xyz);
  let dofT = max(0.0, (abs(sdist) - G1.w) / max(G2.x - G1.w, 1e-6));
  let s = clamp(dofT, 0.0, 1.0);
  let falloff = mix(G3.x, 1.0, s * s) + max(0.0, dofT - 1.0);
  let amount = select(G2.y, G2.z, sdist < 0.0) * h.y;
  let viewDepth = max(0.0, dot(pw - strokeParams[g].v[6].xyz, strokeParams[g].v[7].xyz));
  let amp = min(amount * falloff, G2.w) * viewDepth / max(G3.y, 1e-6);
  if (amp <= 0.0) { return p; }
  // the accumulation pass seed re-rolls the spread every pass (spec): with the stroke seed alone every
  // dot kept its offset while its position along the line moved, so passes drew streaks along the line
  let rec = strokes[c.strokeIndex];
  var n = pdDofNoise(rec.seed ^ recPassSeed(rec), c.dotIndex, h.z);
  var offs: vec3f;
  if (G3.z > 0.5) {
    var d = n.xy;
    if (G3.w > 0.5) {
      let len0 = length(d) + 1e-6;
      let a = atan2(d.y, d.x);
      if (G3.w < 1.5) {
        d = d / len0 * (0.82 + 0.18 * len0);
      } else {
        let seg = 1.0471976;
        let k = a - seg * floor(a / seg) - seg * 0.5;
        d = vec2f(cos(a), sin(a)) * (0.866025 / cos(k)) * (0.82 + 0.18 * min(len0, 1.0));
      }
    }
    offs = strokeParams[g].v[4].xyz * d.x + strokeParams[g].v[5].xyz * d.y;
  } else {
    offs = n;
  }
  let M3 = mat3x3f(c.model[0].xyz, c.model[1].xyz, c.model[2].xyz);
  return p + pdDofInv3(M3) * (offs * amp);
}
`;
