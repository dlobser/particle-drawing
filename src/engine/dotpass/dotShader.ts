/**
 * Dot pre-pass for the particle style: a compute shader evaluates every dot once (placement, grain,
 * modifier hooks such as forces / smear / depth of field, size, colour, visibility) into a dot buffer;
 * the render pass then only expands each dot into its 4-vertex quad. Before, all of that ran in the
 * vertex stage once per vertex (4x per dot). Same maths and evaluation order as particleShader.ts.
 *
 * Dot layout (80 bytes): camera-facing dots keep the view-space centre and the two half axes in view
 * xy (the vertex stage adds the corner and multiplies by F.proj, the same arithmetic as before, so
 * pixels match); surface-flat dots keep the world centre and world half axes (b.w = 1). Then the
 * premultiplied colour, sprite atlas cell and grid, sprite layer. Hidden dots (draw-on / dashes / density, faded out, off screen)
 * get colour.a < 0 and collapse in the vertex stage. Dots keep their order (no compaction), so blending
 * is deterministic.
 */
import { PARTICLE_HELPERS_WGSL, PARTICLE_PARAMS_WGSL } from '../styles/particleShader';

export const DOT_BYTES = 80;
export const DOT_WORKGROUP = 128;

const DOT_STRUCT = /* wgsl */ `
struct Dot {
  /** Camera-facing: view-space centre. Surface: world centre (w = 1). */
  p: vec4f,
  /** Camera-facing: half axes in view xy (a.xy along, a.zw across). Surface: world half axis along. */
  a: vec4f,
  /** Surface: world half axis across, w = 1 marks a surface-flat dot. */
  b: vec4f,
  color: vec4f,
  cell: vec2f,
  /** Atlas grid cols | rows << 16 (0 = whole sprite). */
  grid: u32,
  layer: u32,
};
`;

/**
 * Two variants of the pre-pass: 'plain' has no modifier hooks and handles strokes whose parameter slot
 * is 0 (no reveal / dash / forces / smear / depth of field: every modifier hook is a no-op there), 'full'
 * composes the hooks and handles the others. The plain shader is much smaller (registers, occupancy),
 * which is most strokes. Modifier WGSL must leave p unchanged for pslot 0.
 */
export function dotComputeShader(common: string, modifierCode: string, modifierApply: string, variant: 'plain' | 'full' = 'full'): string {
  const plain = variant === 'plain';
  return /* wgsl */ `
${common}
${PARTICLE_PARAMS_WGSL}
${DOT_STRUCT}
struct DotRange { base: u32, end: u32, pad0: u32, pad1: u32 };
@group(1) @binding(2) var<storage, read_write> dots: array<Dot>;
@group(1) @binding(3) var<uniform> range: DotRange;

${plain ? '' : modifierCode}
${PARTICLE_HELPERS_WGSL}

fn worldOf(m: mat4x4f, p: vec3f) -> vec3f { return (m * vec4f(p, 1.0)).xyz; }

fn hide(ii: u32) {
  var d: Dot;
  d.color = vec4f(0.0, 0.0, 0.0, -1.0);
  dots[ii] = d;
}

@compute @workgroup_size(${DOT_WORKGROUP})
fn cs(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let ii = range.base + gid.x + gid.y * nwg.x * ${DOT_WORKGROUP}u;
  if (ii >= range.end || ii >= arrayLength(&dots)) { return; }
  let k = findRecord(ii);
  let rec = strokes[k];
  if (ii < rec.first) { return; }
  if (${plain ? 'rec.pslot != 0u' : 'rec.pslot == 0u'}) { return; }
  let i = ii - rec.first;
  if (i >= rec.count) { return; }
  let P = plooks[rec.param];

  var seed = rec.seed ^ recPassSeed(rec);
  if (P.grainMode == 2u && P.reroll != 0u) {
    seed = hash2(seed, u32(floor(F.frame / max(P.grainHold, 1.0))) + 1u);
  }
  let r = rand4(seed, i);
  let r2 = rand4(seed ^ 0x5bd1e995u, i);
  let r3 = rand4(seed ^ 0x68bc21ebu, i);

  let s = clamp((f32(i) + r.x) * rec.spacing, 0.0, rec.length);
  let fi = select(0.0, s / rec.length * f32(rec.sampleCount - 1u), rec.length > 1e-6);
  let S = sampleAt(rec, fi);

  let M = strokeMods(rec.pslot, s / max(rec.length, 1e-6));
  if (M.alpha <= 0.0) { hide(ii); return; }
  if (M.density < 1.0 && rand4(seed ^ 0x27d4eb2du, i).x >= M.density) { hide(ii); return; }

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
  ${plain ? '' : modifierApply}

  let viewPos = F.view * (rec.model * vec4f(p, 1.0));
  let clipC = F.proj * viewPos;
  let w = max(clipC.w, 1e-4);

  var size = P.dotSize * S.dotSize * M.dotSize * max(0.0, 1.0 + P.sizeJitter * (r2.x * 2.0 - 1.0)) * F.dotScale;
  if (P.sizeLut != 0xffffffffu) { size *= max(0.0, lut(P.sizeLut, x01)); }
  var alpha = S.opacity * S.color.a * P.opacity * (1.0 - P.opacityJitter * r2.z) * M.alpha * M.opacity * F.alphaScale * F.dotAlpha;
  if (P.conserveInk != 0u) { alpha *= halfW / max(halfW + spread, 1e-4); }
  let sizePx = size * F.pxScale / w;
  if (sizePx < P.minPixelSize && sizePx > 0.0) {
    let k2 = sizePx / P.minPixelSize;
    alpha *= k2 * k2;
    size = size / k2;
  }
  if (alpha <= 0.0004 || size <= 0.0) { hide(ii); return; }

  var angle = P.rotAngle;
  if (P.rotMode == 1u) { angle += (r3.y - 0.5) * P.rotRange; }
  let ha = P.stretchAlong * size * 0.5;
  let hb = P.stretchAcross * size * 0.5;
  var d: Dot;
  // clip-space centre and axes, only for the off-screen test
  var cc = clipC;
  var ca = vec4f(0.0);
  var cb = vec4f(0.0);
  if (P.facing == 1u) {
    var base = S.tangent;
    if (P.rotMode != 2u) {
      let ex = vec3f(1.0, 0.0, 0.0) - S.normal * S.normal.x;
      base = select(normalize(ex), S.side, dot(ex, ex) < 1e-6);
    }
    let a1 = normalize(base * cos(angle) + cross(S.normal, base) * sin(angle));
    let a2 = cross(S.normal, a1);
    let wa = (rec.model * vec4f(a1 * ha, 0.0)).xyz;
    let wb = (rec.model * vec4f(a2 * hb, 0.0)).xyz;
    d.p = vec4f(worldOf(rec.model, p), 1.0);
    d.a = vec4f(wa, 0.0);
    d.b = vec4f(wb, 1.0);
    let pv = F.proj * F.view;
    ca = pv * vec4f(wa, 0.0);
    cb = pv * vec4f(wb, 0.0);
  } else {
    var base = vec2f(1.0, 0.0);
    if (P.rotMode == 2u) {
      let tv = (F.view * (rec.model * vec4f(S.tangent, 0.0))).xy;
      base = select(normalize(tv), vec2f(1.0, 0.0), dot(tv, tv) < 1e-10);
    }
    let a1 = rot2(base, angle);
    let a2 = vec2f(-a1.y, a1.x);
    d.p = viewPos;
    d.a = vec4f(a1 * ha, a2 * hb);
    d.b = vec4f(0.0);
    ca = F.proj * vec4f(a1 * ha, 0.0, 0.0);
    cb = F.proj * vec4f(a2 * hb, 0.0, 0.0);
  }
  // off screen (all four corners beyond one side of the clip volume): skip
  let ext = abs(ca.xy) + abs(cb.xy);
  let ew = abs(ca.w) + abs(cb.w);
  if (cc.w - ew > 0.0 && (abs(cc.x) - ext.x > cc.w + ew || abs(cc.y) - ext.y > cc.w + ew)) { hide(ii); return; }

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

  let cells = P.atlasCols * P.atlasRows;
  d.cell = vec2f(0.0);
  d.grid = 0u;
  if (cells > 1u) {
    var cell = u32(r3.x * f32(cells)) % cells;
    if (P.atlasMode == 1u) { cell = (cell + u32(floor(F.time / max(F.fps, 1.0) * P.atlasFps))) % cells; }
    d.cell = vec2f(f32(cell % P.atlasCols), f32(cell / P.atlasCols));
    d.grid = (P.atlasCols & 0xffffu) | (P.atlasRows << 16u);
  }
  d.color = vec4f(rgb * alpha, alpha);
  d.layer = P.sprite;
  dots[ii] = d;
}
`;
}

export function dotRenderShader(common: string): string {
  return /* wgsl */ `
${common}
${DOT_STRUCT}
@group(1) @binding(2) var<storage, read> dots: array<Dot>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) layer: u32,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let d = dots[ii];
  var o: VOut;
  if (d.color.a < 0.0) {
    o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
    o.color = vec4f(0.0);
    o.uv = vec2f(0.0);
    o.layer = 0u;
    return o;
  }
  let corner = vec2f(f32(vi & 1u) * 2.0 - 1.0, f32(vi >> 1u) * 2.0 - 1.0);
  var uv = corner * 0.5 + 0.5;
  uv.y = 1.0 - uv.y;
  if (d.grid != 0u) {
    let grid = vec2f(f32(d.grid & 0xffffu), f32(d.grid >> 16u));
    uv = (d.cell + uv) / grid;
  }
  if (d.b.w > 0.5) {
    o.pos = F.proj * (F.view * vec4f(d.p.xyz + d.a.xyz * corner.x + d.b.xyz * corner.y, 1.0));
  } else {
    o.pos = F.proj * vec4f(d.p.xy + d.a.xy * corner.x + d.a.zw * corner.y, d.p.zw);
  }
  o.color = d.color;
  o.uv = uv;
  o.layer = d.layer;
  return o;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let m = textureSample(sprites, spriteSampler, in.uv, in.layer);
  return vec4f(in.color.rgb * m.rgb, in.color.a) * m.a;
}
`;
}
