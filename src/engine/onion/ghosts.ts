/**
 * Onion skin ghosts on the GPU. Each ghost is rendered into its own off-screen texture (transparent
 * background, reduced dot count) by the engine, cached until its content key changes, and composited
 * into the viewport pass with its tint and opacity, behind or in front of the current drawing.
 */
import type { LookStyle } from '../../core/types';
import { planDots } from '../styles/particlePlan';
import type { StyleItem } from '../styles/registry';
import type { GhostPlan, OnionStyle } from './plan';

/** Total dots shared by all ghosts (spec: "each ghost gets a smaller share of a fixed budget"). */
export const GHOST_DOT_BUDGET = 900_000;
/** Ghosts never draw more than this fraction of the real dot count. */
export const GHOST_MAX_DOT_SCALE = 0.6;
const MAX_CACHED = 26;

const LINE_STYLE: LookStyle = { type: 'line', widthScale: 0.75, opacity: 1, blend: 'normal' };

/**
 * Turn the real style items of a ghost into ghost items: plain-line mode swaps every look for one thin
 * line; as-rendered mode scales particle density so all ghosts share the budget. Pure.
 */
export function ghostItems(items: Map<string, StyleItem[]>, style: OnionStyle, ghostCount: number): Map<string, StyleItem[]> {
  if (style === 'line') {
    const seen = new Set<string>();
    const out: StyleItem[] = [];
    for (const list of items.values())
      for (const it of list) {
        const k = `${it.strokeId}|${it.sampleOffset}|${Array.from(it.model as Float32Array).join(',')}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ ...it, style: LINE_STYLE, lookId: '__onion_line__' });
      }
    return new Map([['line', out]]);
  }
  const parts = items.get('particles');
  if (!parts?.length) return items;
  let total = 0;
  for (const it of parts) total += planDots(it, it.style).count;
  const budget = GHOST_DOT_BUDGET / Math.max(1, ghostCount);
  const scale = Math.min(GHOST_MAX_DOT_SCALE, total > 0 ? budget / total : 1);
  const copies = new Map<LookStyle, LookStyle>();
  const scaled = parts.map((it) => {
    let s = copies.get(it.style);
    if (!s) {
      const d = typeof it.style.density === 'number' ? it.style.density : 0.6;
      copies.set(it.style, (s = { ...it.style, density: d * scale }));
    }
    return { ...it, style: s };
  });
  const out = new Map(items);
  out.set('particles', scaled);
  return out;
}

const COMPOSITE_WGSL = /* wgsl */ `
struct U { tint: vec4f, opacity: f32, pad0: f32, pad1: f32, pad2: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let c = textureLoad(tex, vec2i(i.pos.xy), 0);
  let rgb = mix(c.rgb, u.tint.rgb * c.a, u.tint.a);
  return vec4f(rgb, c.a) * u.opacity;
}
`;

interface Slot {
  key: string;
  contentKey: string;
  tex: GPUTexture;
  view: GPUTextureView;
  uniform: GPUBuffer;
  bind: GPUBindGroup;
  width: number;
  height: number;
  used: number;
}

export interface GhostRenderRequest {
  plan: GhostPlan;
  /** Everything that affects the picture (strokes, bake versions, view, size, epoch). */
  contentKey: string;
  /** Render the ghost into `view` (cleared to transparent). Called only when the cache misses. */
  render(view: GPUTextureView): void;
}

export class OnionGhosts {
  private pipeline: GPURenderPipeline;
  private slots = new Map<string, Slot>();
  private active: { slot: Slot; front: boolean }[] = [];
  private tick = 0;
  /** Ghosts re-rendered in the last frame (stats/debug). */
  rendered = 0;

  constructor(private device: GPUDevice, private format: GPUTextureFormat) {
    const module = device.createShaderModule({ label: 'onion composite', code: COMPOSITE_WGSL });
    this.pipeline = device.createRenderPipeline({
      label: 'onion composite',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: {
        module,
        entryPoint: 'fs',
        targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }],
      },
      primitive: { topology: 'triangle-list' },
    });
  }

  /** Make sure every requested ghost is rendered and remember which to composite this frame. */
  update(reqs: GhostRenderRequest[], width: number, height: number, front: boolean): void {
    this.tick++;
    this.rendered = 0;
    this.active = [];
    for (const r of reqs) {
      let slot = this.slots.get(r.plan.key);
      if (slot && (slot.width !== width || slot.height !== height)) {
        this.free(slot);
        slot = undefined;
      }
      if (!slot) slot = this.alloc(r.plan.key, width, height);
      if (slot.contentKey !== r.contentKey) {
        r.render(slot.view);
        slot.contentKey = r.contentKey;
        this.rendered++;
      }
      slot.used = this.tick;
      const u = new Float32Array(8);
      u.set([r.plan.tint[0], r.plan.tint[1], r.plan.tint[2], r.plan.tintAmount, r.plan.opacity], 0);
      this.device.queue.writeBuffer(slot.uniform, 0, u);
      this.active.push({ slot, front });
    }
    this.evict();
  }

  clear(): void {
    this.active = [];
  }

  /** Composite this frame's ghosts (`front` false = behind the layers). */
  encode(pass: GPURenderPassEncoder, front: boolean): void {
    for (const a of this.active) {
      if (a.front !== front) continue;
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, a.slot.bind);
      pass.draw(3);
    }
  }

  get count() {
    return this.active.length;
  }

  private alloc(key: string, width: number, height: number): Slot {
    const tex = this.device.createTexture({
      label: 'onion ghost',
      size: { width, height },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const view = tex.createView();
    const uniform = this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const bind = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: view },
      ],
    });
    const slot: Slot = { key, contentKey: '', tex, view, uniform, bind, width, height, used: this.tick };
    this.slots.set(key, slot);
    return slot;
  }

  private free(slot: Slot) {
    slot.tex.destroy();
    slot.uniform.destroy();
    this.slots.delete(slot.key);
  }

  private evict() {
    if (this.slots.size <= MAX_CACHED) return;
    const old = [...this.slots.values()].filter((s) => s.used !== this.tick).sort((a, b) => a.used - b.used);
    while (this.slots.size > MAX_CACHED && old.length) this.free(old.shift()!);
  }

  destroy(): void {
    for (const s of [...this.slots.values()]) this.free(s);
  }
}
