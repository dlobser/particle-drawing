/**
 * Feedback trails (spec "echo" > Feedback): a per-layer, image-based trail.
 *
 *   out(f) = layer(f) OVER warp(out(f - 1)) * decay
 *   warp: zoom, rotate, shift about the frame centre, plus an optional displacement sampled from the
 *         scene forces projected to the screen (coarse grid), and a small blur; tint per pass.
 *
 * Image-based, so it depends on history: interactive playback steps frame by frame; any jump or a
 * file render restarts from the range start (minus pre-roll) and steps to the frame (planFeedback).
 *
 * This file holds the pure parts (settings, warp maths, step planning, force projection) and the
 * GPU pass (FeedbackPass). The engine wires it in renderFrame (engine.ts `stepFeedbackHistory` and the
 * feedback branch of `drawLayers`); see docs/ARCHITECTURE.md "Feedback trails".
 */
import { readParam } from '../../core/properties/resolve';
import { rangeFactor, readActivity } from '../../core/effects/activity';
import type { Layer, RGBA } from '../../core/types';
import { sumForces, type PointInfo, type V3 } from '../forces/math';
import type { PreparedFrame } from '../forces/prepare';

export interface FeedbackSettings {
  enabled: boolean;
  decay: number;
  zoom: number;
  /** degrees per frame */
  rotate: number;
  /** frame fractions per frame */
  shift: [number, number];
  blur: number;
  tint: RGBA;
  /** Scale of the force-projected warp (0 = off). */
  forceWarp: number;
  /** Frames simulated before the range start for file renders. */
  preRoll: number;
}

/**
 * Feedback settings of a layer; with a time and the project length, the active range / fades
 * (core/effects/activity.ts) apply: outside = no trail (it restarts when it comes back), fading = decay scaled.
 */
export function feedbackSettings(layer: Layer, t?: number, frames?: number): FeedbackSettings | null {
  const L = layer as unknown as Record<string, unknown>;
  if (!L.feedback || typeof L.feedback !== 'object') return null;
  const r = <T>(p: string) => readParam<T>(L, 'layer', `feedback.${p}`);
  if (!r<boolean>('enabled')) return null;
  const k = t === undefined ? 1 : rangeFactor(readActivity(L, 'layer', 'feedback.'), t, frames ?? 1).factor;
  if (k <= 0) return null;
  return {
    enabled: true,
    decay: Math.min(1, Math.max(0, Number(r('decay')))) * k,
    zoom: Number(r('zoom')) || 1,
    rotate: Number(r('rotate')) || 0,
    shift: [Number(r('shiftX')) || 0, Number(r('shiftY')) || 0],
    blur: Math.max(0, Number(r('blur')) || 0),
    tint: (r<RGBA>('tint') ?? [1, 1, 1, 1]) as RGBA,
    forceWarp: Number(r('forceWarp')) || 0,
    preRoll: Math.max(0, Math.round(Number(r('preRoll')) || 0)),
  };
}

/**
 * UV transform applied when reading the previous frame: uv' = M (uv - c) + c - shift, with
 * M = rotate(-a) / zoom, so content grows with zoom > 1 and turns by +a per frame.
 * Returns [m00, m01, m10, m11, tx, ty] for uv' = [m00 m01; m10 m11] uv + t.
 */
export function warpUv(s: Pick<FeedbackSettings, 'zoom' | 'rotate' | 'shift'>, aspect = 1): [number, number, number, number, number, number] {
  const a = (-s.rotate * Math.PI) / 180;
  const c = Math.cos(a) / s.zoom, n = Math.sin(a) / s.zoom;
  // rotate in square pixel space: scale x by aspect before/after
  const m00 = c, m01 = -n / aspect, m10 = n * aspect, m11 = c;
  const tx = 0.5 - (m00 * 0.5 + m01 * 0.5) - s.shift[0];
  const ty = 0.5 - (m10 * 0.5 + m11 * 0.5) + s.shift[1];
  return [m00, m01, m10, m11, tx, ty];
}

export const applyWarpUv = (w: ReturnType<typeof warpUv>, u: number, v: number): [number, number] => [w[0] * u + w[1] * v + w[4], w[2] * u + w[3] * v + w[5]];

/**
 * Which frames to step to show `frame`: incremental when it directly follows the last stepped frame,
 * else restart at (rangeStart - preRoll). File renders pass `last = null` for their first frame.
 */
export function planFeedback(last: number | null, frame: number, rangeStart: number, preRoll: number, maxSteps = Infinity): { reset: boolean; frames: number[] } {
  if (last !== null && frame === last) return { reset: false, frames: [] };
  if (last !== null && frame === last + 1) return { reset: false, frames: [frame] };
  const start = Math.max(Math.min(frame, rangeStart - preRoll), frame - Math.max(0, maxSteps - 1));
  const frames: number[] = [];
  for (let f = start; f <= frame; f++) frames.push(f);
  return { reset: true, frames };
}

/**
 * Force-projected warp: screen-space uv offsets on a gx x gy grid. `unproject(u, v)` gives the world
 * point of the layer plane under a frame uv, `project(p)` the frame uv of a world point.
 */
export function forceWarpGrid(frame: PreparedFrame, gx: number, gy: number, scale: number,
  unproject: (u: number, v: number) => V3 | null, project: (p: V3) => [number, number] | null): Float32Array {
  const out = new Float32Array(gx * gy * 2);
  const slots = frame.forces.map((f) => f.strokeSlot);
  const info: PointInfo = { u: 0, age: 1e6, tangent: [1, 0, 0], normal: [0, 0, 1] };
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      const u = (i + 0.5) / gx, v = (j + 0.5) / gy;
      const p = unproject(u, v);
      if (!p) continue;
      const d = sumForces(slots, p, frame.time, frame.fps, info);
      const q = project([p[0] + d[0] * scale, p[1] + d[1] * scale, p[2] + d[2] * scale]);
      if (!q) continue;
      // read from where the content came from: -offset
      out[(j * gx + i) * 2] = -(q[0] - u);
      out[(j * gx + i) * 2 + 1] = -(q[1] - v);
    }
  }
  return out;
}

const FEEDBACK_WGSL = /* wgsl */ `
struct U { m: vec4f, t: vec4f, tint: vec4f, p: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var prev: texture_2d<f32>;
@group(0) @binding(2) var cur: texture_2d<f32>;
@group(0) @binding(3) var warp: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  var uv = vec2f(u.m.x * i.uv.x + u.m.y * i.uv.y + u.t.x, u.m.z * i.uv.x + u.m.w * i.uv.y + u.t.y);
  uv += textureSampleLevel(warp, smp, i.uv, 0.0).xy * u.p.y;
  let b = u.p.x;
  var acc = textureSampleLevel(prev, smp, uv, 0.0) * 0.4;
  acc += textureSampleLevel(prev, smp, uv + vec2f(b, 0.0), 0.0) * 0.15;
  acc += textureSampleLevel(prev, smp, uv - vec2f(b, 0.0), 0.0) * 0.15;
  acc += textureSampleLevel(prev, smp, uv + vec2f(0.0, b), 0.0) * 0.15;
  acc += textureSampleLevel(prev, smp, uv - vec2f(0.0, b), 0.0) * 0.15;
  let inside = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0));
  let trail = select(vec4f(0.0), acc * u.tint * u.t.z, inside);
  let c = textureLoad(cur, vec2i(i.pos.xy), 0);
  return c + trail * (1.0 - c.a); // premultiplied OVER
}
`;

/**
 * World point under a frame uv on the plane z = 0 (world), through an inverse view-projection; and the
 * frame uv of a world point. For the force-projected warp grid.
 */
export function planeProjectors(viewProj: ArrayLike<number>, invViewProj: ArrayLike<number>) {
  const xf = (m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number, number] => [
    m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15],
  ];
  const unproject = (u: number, v: number): V3 | null => {
    const x = u * 2 - 1, y = 1 - v * 2;
    const a = xf(invViewProj, x, y, 0), b = xf(invViewProj, x, y, 1);
    if (Math.abs(a[3]) < 1e-12 || Math.abs(b[3]) < 1e-12) return null;
    const p0: V3 = [a[0] / a[3], a[1] / a[3], a[2] / a[3]], p1: V3 = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    const dz = p1[2] - p0[2];
    if (Math.abs(dz) < 1e-9) return null;
    const t = -p0[2] / dz;
    return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, 0];
  };
  const project = (p: V3): [number, number] | null => {
    const c = xf(viewProj, p[0], p[1], p[2]);
    if (c[3] <= 1e-9) return null;
    return [(c[0] / c[3]) * 0.5 + 0.5, 0.5 - (c[1] / c[3]) * 0.5];
  };
  return { unproject, project };
}

/** GPU pass: ping-pong per layer state key. `step()` writes out(f) and returns its texture. */
export class FeedbackPass {
  private pipeline: GPURenderPipeline;
  private sampler: GPUSampler;
  /** One small uniform buffer per step inside a submit (writeBuffer lands before the submit). */
  private uniforms: GPUBuffer[] = [];
  private used = 0;
  private zeroWarp: GPUTexture;
  private layers = new Map<string, { a: GPUTexture; b: GPUTexture; flip: boolean; last: number | null; prevValid: boolean; w: number; h: number; sig: string }>();

  constructor(private device: GPUDevice, private format: GPUTextureFormat) {
    const module = device.createShaderModule({ label: 'feedback', code: FEEDBACK_WGSL });
    this.pipeline = device.createRenderPipeline({
      label: 'feedback', layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.zeroWarp = device.createTexture({ size: [1, 1], format: 'rg16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  }

  private state(key: string, w: number, h: number) {
    let s = this.layers.get(key);
    if (!s || s.w !== w || s.h !== h) {
      s?.a.destroy();
      s?.b.destroy();
      const mk = () => this.device.createTexture({ size: [w, h], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      s = { a: mk(), b: mk(), flip: false, last: null, prevValid: false, w, h, sig: '' };
      this.layers.set(key, s);
    }
    return s;
  }

  /**
   * Last frame stepped for a state key (null = nothing yet), for planFeedback. A different `sig` (camera,
   * document revision for file renders) or size invalidates the history.
   */
  lastFrame(key: string, sig = '', w?: number, h?: number): number | null {
    const s = this.layers.get(key);
    if (!s || s.sig !== sig || (w !== undefined && (s.w !== w || s.h !== h))) return null;
    return s.last;
  }

  /** Mark the history signature after a restart. */
  setSignature(key: string, sig: string) {
    const s = this.layers.get(key);
    if (s) s.sig = sig;
  }

  reset(key: string) {
    const s = this.layers.get(key);
    if (s) s.last = null;
  }

  /** Drop every state whose key starts with `prefix` (layers removed, engine resized...). */
  dropUnused(keep: Set<string>) {
    for (const [k, s] of this.layers) {
      if (keep.has(k)) continue;
      s.a.destroy();
      s.b.destroy();
      this.layers.delete(k);
    }
  }

  /** Call when a new command submission starts (uniform buffers can be reused). */
  beginSubmit() {
    this.used = 0;
  }

  private uniformBuffer(): GPUBuffer {
    let b = this.uniforms[this.used];
    if (!b) this.uniforms.push((b = this.device.createBuffer({ label: 'feedback uniform', size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })));
    this.used++;
    return b;
  }

  /**
   * out(f) = cur OVER warp(prev) * decay. `warpGrid` = optional rg16float texture of uv offsets (filterable).
   * Stepping the frame stepped last again (a re-render of the same frame) recomputes out(f) from out(f - 1).
   */
  step(encoder: GPUCommandEncoder, key: string, frame: number, cur: GPUTexture, s: FeedbackSettings, warpGrid?: GPUTexture, reset = false): GPUTexture {
    const st = this.state(key, cur.width, cur.height);
    const again = !reset && st.last === frame;
    // after a step out(last) sits in (flip ? b : a) and out(last - 1) in the other texture
    const prev = again ? (st.flip ? st.a : st.b) : (st.flip ? st.b : st.a);
    const next = again ? (st.flip ? st.b : st.a) : (st.flip ? st.a : st.b);
    const prevOk = again ? st.prevValid : !reset && st.last !== null;
    const w = warpUv(s, cur.width / cur.height);
    const decay = prevOk ? s.decay : 0;
    const uniform = this.uniformBuffer();
    this.device.queue.writeBuffer(uniform, 0, new Float32Array([w[0], w[1], w[2], w[3], w[4], w[5], decay, 0, ...s.tint, s.blur / Math.max(cur.width, 1), warpGrid && s.forceWarp ? 1 : 0, 0, 0]));
    const bind = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: prev.createView() },
        { binding: 2, resource: cur.createView() },
        { binding: 3, resource: (warpGrid ?? this.zeroWarp).createView() },
        { binding: 4, resource: this.sampler },
      ],
    });
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: next.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bind);
    pass.draw(3);
    pass.end();
    if (!again) {
      st.flip = !st.flip;
      st.prevValid = prevOk;
    }
    st.last = frame;
    return next;
  }

  destroy() {
    for (const s of this.layers.values()) {
      s.a.destroy();
      s.b.destroy();
    }
    this.layers.clear();
    for (const b of this.uniforms) b.destroy();
    this.uniforms = [];
    this.zeroWarp.destroy();
  }
}
