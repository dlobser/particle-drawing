/** WGSL for the particle line style (spec section "particles", dot placement algorithm). */
export const PARTICLE_PARAMS_WGSL = /* wgsl */ `
struct PLook {
  density: f32, dotSize: f32, sizeJitter: f32, opacity: f32,
  opacityJitter: f32, hueJitter: f32, valueJitter: f32, minPixelSize: f32,
  scatter: f32, thickness: f32, depthScatter: f32, alongJitter: f32,
  grainMode: u32, grainAmount: f32, grainFreq: f32, grainSpeed: f32,
  grainHold: f32, loopFrames: f32, reroll: u32, flip: u32,
  lutA: u32, lutB: u32, sprite: u32, pad0: u32,
  sizeLut: u32, facing: u32, rotMode: u32, rotAngle: f32,
  rotRange: f32, stretchAlong: f32, stretchAcross: f32, satJitter: f32,
  conserveInk: u32, noiseWorld: u32, atlasCols: u32, atlasRows: u32,
  atlasMode: u32, atlasFps: f32, gradAmount: f32, pad1: f32,
  gradLeft: vec4f,
  gradRight: vec4f,
};
@group(1) @binding(1) var<storage, read> plooks: array<PLook>;
`;

/** Grain noise and 2D rotation, shared by the vertex path and the dot pre-pass (dotpass/). */
export const PARTICLE_HELPERS_WGSL = /* wgsl */ `
/** Grain offsets. Noise space line: along = s; world: the world position of the line point. */
fn grainNoise(P: PLook, seed: u32, i: u32, s: f32, key: f32, world: vec3f) -> vec3f {
  var q = vec3f(s * P.grainFreq + key, 0.0, 0.0);
  if (P.noiseWorld != 0u) { q = world * P.grainFreq + vec3f(key * 0.01, 0.0, 0.0); }
  if (P.grainMode == 1u) {
    // flow: smooth drift, phase = time x speed
    let t = F.time / max(F.fps, 1.0) * P.grainSpeed;
    let a = q + vec3f(0.0, t, 0.0);
    return vec3f(vnoise3(a, seed), vnoise3(a + vec3f(0.0, 0.0, 17.0), seed), vnoise3(a + vec3f(0.0, 0.0, 41.0), seed)) * 2.0 - 1.0;
  }
  if (P.grainMode == 2u) {
    // boil: re-seed every hold frames
    let ph = u32(floor(F.frame / max(P.grainHold, 1.0)));
    return rand4(hash2(seed, ph + 7u), i).xyz * 2.0 - 1.0;
  }
  if (P.grainMode == 3u) {
    // loop: phase travels a circle in noise space, repeating after loopFrames
    let a = 6.2831853 * fract(F.time / max(P.loopFrames, 1.0));
    let R = max(0.3, P.grainSpeed * P.loopFrames / max(F.fps, 1.0) / 6.2831853);
    let c = vec2f(cos(a), sin(a)) * R;
    return vec3f(vnoise3(q + vec3f(0.0, c.x, c.y), seed), vnoise3(q + vec3f(19.0, c.x, c.y), seed), vnoise3(q + vec3f(37.0, c.x, c.y), seed)) * 2.0 - 1.0;
  }
  // hold: fixed per dot
  return rand4(hash2(seed, 0x9e37u), i).xyz * 2.0 - 1.0;
}

fn rot2(v: vec2f, a: f32) -> vec2f {
  let c = cos(a); let s = sin(a);
  return vec2f(c * v.x - s * v.y, s * v.x + c * v.y);
}
`;

export function particleShader(common: string, modifierCode: string, modifierApply: string): string {
  return /* wgsl */ `
${common}
${PARTICLE_PARAMS_WGSL}
${modifierCode}

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) layer: u32,
};

fn culled() -> VOut {
  var o: VOut;
  o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
  o.color = vec4f(0.0);
  o.uv = vec2f(0.0);
  o.layer = 0u;
  return o;
}

${PARTICLE_HELPERS_WGSL}
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let k = findRecord(ii);
  let rec = strokes[k];
  let i = ii - rec.first;
  if (i >= rec.count) { return culled(); }
  let P = plooks[rec.param];

  // accumulation: pass k adds its seed to every hash (common.wgsl recPassSeed)
  var seed = rec.seed ^ recPassSeed(rec);
  if (P.grainMode == 2u && P.reroll != 0u) {
    seed = hash2(seed, u32(floor(F.frame / max(P.grainHold, 1.0))) + 1u);
  }
  let r = rand4(seed, i);
  let r2 = rand4(seed ^ 0x5bd1e995u, i);
  let r3 = rand4(seed ^ 0x68bc21ebu, i);

  // stratified along arc length
  let s = clamp((f32(i) + r.x) * rec.spacing, 0.0, rec.length);
  let fi = select(0.0, s / rec.length * f32(rec.sampleCount - 1u), rec.length > 1e-6);
  let S = sampleAt(rec, fi);

  // draw-on + dashes (per-stroke parameter block): hidden dots are moved off-screen
  let M = strokeMods(rec.pslot, s / max(rec.length, 1e-6));
  if (M.alpha <= 0.0) { return culled(); }
  if (M.density < 1.0 && rand4(seed ^ 0x27d4eb2du, i).x >= M.density) { return culled(); }

  // cross-section from two inverse-CDF profiles blended by profileMix
  var v = mix(lut(P.lutA, r.y), lut(P.lutB, r.y), S.mix);
  if (P.flip != 0u) { v = -v; }
  let x01 = clamp(v * 0.5 + 0.5, 0.0, 1.0);
  let halfW = 0.5 * S.width * M.width;
  let worldPos = (rec.model * vec4f(S.pos, 1.0)).xyz;
  let n = grainNoise(P, seed, i, s, r.w * 61.7, worldPos);
  let spread = (S.scatter + P.scatter) * S.jitter * P.grainAmount * M.scatter;
  // Sideways scatter follows the cross-section as well, so a thin line that is mostly scatter still
  // shows the profile. With an even profile the table is linear and this equals n.x.
  let n01 = clamp(n.x * 0.5 + 0.5, 0.0, 0.9999);
  var ns = mix(lut(P.lutA, n01), lut(P.lutB, n01), S.mix);
  if (P.flip != 0u) { ns = -ns; }
  let offset = S.side * (v * halfW + ns * spread)
             + S.normal * ((r.z - 0.5) * P.thickness + n.y * spread * P.depthScatter)
             + S.tangent * (n.z * P.alongJitter * P.grainAmount * S.jitter);
  var p = S.pos + offset;

  var ctx: DotContext;
  ctx.u = s / max(rec.length, 1e-6);
  ctx.s = s;
  ctx.time = F.time;
  ctx.frame = F.frame;
  ctx.strokeIndex = k;
  ctx.dotIndex = i;
  ctx.rand = r;
  ctx.tangent = S.tangent;
  ctx.side = S.side;
  ctx.normal = S.normal;
  ctx.pslot = rec.pslot;
  ctx.model = rec.model;
  ${modifierApply}

  var viewPos = F.view * (rec.model * vec4f(p, 1.0));
  let clipC = F.proj * viewPos;
  let w = max(clipC.w, 1e-4);

  // size: base x dotSize channel x random range x curve across the width x accumulation scale
  var size = P.dotSize * S.dotSize * M.dotSize * max(0.0, 1.0 + P.sizeJitter * (r2.x * 2.0 - 1.0)) * F.dotScale;
  if (P.sizeLut != 0xffffffffu) { size *= max(0.0, lut(P.sizeLut, x01)); }
  var alpha = S.opacity * S.color.a * P.opacity * (1.0 - P.opacityJitter * r2.z) * M.alpha * M.opacity * F.alphaScale * F.dotAlpha;
  if (P.conserveInk != 0u) { alpha *= halfW / max(halfW + spread, 1e-4); }
  let sizePx = size * F.pxScale / w;
  if (sizePx < P.minPixelSize && sizePx > 0.0) {
    // keep tiny dots visible: grow to the minimum and fade to keep the same ink
    let k2 = sizePx / P.minPixelSize;
    alpha *= k2 * k2;
    size = size / k2;
  }
  if (alpha <= 0.0004 || size <= 0.0) { return culled(); }

  // rotation: fixed angle, random per dot, or aligned to the line (+ offset); stretch along / across
  var angle = P.rotAngle;
  if (P.rotMode == 1u) { angle += (r3.y - 0.5) * P.rotRange; }
  // 4-vertex triangle strip per dot (each instance restarts the strip)
  let corner = vec2f(f32(vi & 1u) * 2.0 - 1.0, f32(vi >> 1u) * 2.0 - 1.0);
  let local = corner * vec2f(P.stretchAlong, P.stretchAcross) * size * 0.5;
  if (P.facing == 1u) {
    // flat on the drawing surface: axes in the surface plane (normal = S.normal)
    var base = S.tangent;
    if (P.rotMode != 2u) {
      let ex = vec3f(1.0, 0.0, 0.0) - S.normal * S.normal.x;
      base = select(normalize(ex), S.side, dot(ex, ex) < 1e-6);
    }
    let a1 = normalize(base * cos(angle) + cross(S.normal, base) * sin(angle));
    let a2 = cross(S.normal, a1);
    viewPos = F.view * (rec.model * vec4f(p + a1 * local.x + a2 * local.y, 1.0));
  } else {
    var base = vec2f(1.0, 0.0);
    if (P.rotMode == 2u) {
      let tv = (F.view * (rec.model * vec4f(S.tangent, 0.0))).xy;
      base = select(normalize(tv), vec2f(1.0, 0.0), dot(tv, tv) < 1e-10);
    }
    let a1 = rot2(base, angle);
    let a2 = vec2f(-a1.y, a1.x);
    viewPos = vec4f(viewPos.xy + a1 * local.x + a2 * local.y, viewPos.zw);
  }

  var rgb = S.color.rgb;
  if (P.gradAmount > 0.0) {
    let g = mix(P.gradLeft, P.gradRight, x01);
    rgb = mix(rgb, g.rgb, clamp(P.gradAmount * g.a, 0.0, 1.0));
  }
  if (P.hueJitter > 0.0 || P.satJitter > 0.0) {
    var hsv = rgb2hsv(rgb);
    hsv.x = fract(hsv.x + (r2.y * 2.0 - 1.0) * P.hueJitter / 360.0);
    hsv.y = clamp(hsv.y * (1.0 + P.satJitter * (r3.z * 2.0 - 1.0)), 0.0, 1.0);
    rgb = hsv2rgb(hsv);
  }
  rgb = rgb * max(0.0, 1.0 + P.valueJitter * (r2.w * 2.0 - 1.0));
  if (F.debugTint > 0.5) { rgb = mix(rgb, vec3f(1.0, 0.12, 0.08), 0.7); }

  // sprite cell in a grid atlas: random per dot, or a flipbook with a random start per dot
  var uv = corner * 0.5 + 0.5;
  uv.y = 1.0 - uv.y;
  let cells = P.atlasCols * P.atlasRows;
  if (cells > 1u) {
    var cell = u32(r3.x * f32(cells)) % cells;
    if (P.atlasMode == 1u) { cell = (cell + u32(floor(F.time / max(F.fps, 1.0) * P.atlasFps))) % cells; }
    let col = cell % P.atlasCols;
    let row = cell / P.atlasCols;
    uv = (vec2f(f32(col), f32(row)) + uv) / vec2f(f32(P.atlasCols), f32(P.atlasRows));
  }

  var o: VOut;
  o.pos = F.proj * viewPos;
  o.color = vec4f(rgb * alpha, alpha);
  o.uv = uv;
  o.layer = P.sprite;
  return o;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let m = textureSample(sprites, spriteSampler, in.uv, in.layer);
  return vec4f(in.color.rgb * m.rgb, in.color.a) * m.a;
}
`;
}
