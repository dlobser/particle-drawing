/**
 * Render styles. Each src/engine/styles/*.style.ts registers one style type (the Look style's
 * `type`). A style renderer receives baked curve data + look params as StyleItems and encodes
 * draws into render passes, one draw group at a time, in the engine's global draw order.
 *
 * Draw order (passes/drawList.ts): per layer, strokes in order; per stroke, the Look's styles in
 * stack order (so a ribbon core with a particle haze interleaves correctly with the next stroke).
 * Consecutive items with the same layer, style type and blend share one draw group (`item.group`).
 */
import type { mat4 } from 'gl-matrix';
import { createRegistry } from '../../core/registry';
import type { Id, LookStyle, PDDocument, Stroke } from '../../core/types';
import type { FrameSize, ViewProjection } from '../camera';
import type { EvaluatedScene } from '../evaluate';

export interface StyleItem {
  strokeId: Id;
  seed: number;
  layerIndex: number;
  /** Sample range in the shared sample buffer. */
  sampleOffset: number;
  sampleCount: number;
  length: number;
  meanWidth: number;
  meanDensity: number;
  /** Style params with registry defaults filled in (read with readParam(style, 'style:<type>', path)). */
  style: LookStyle;
  lookId: Id;
  model: mat4 | Float32Array;
  /** strokeParams slot (per-stroke reveal/dash block; 0 = defaults). Written into StrokeRec.pslot. */
  paramSlot?: number;
  /** Set for the stroke being drawn: fixed dot spacing so dots do not shift as it grows. */
  liveDotSpacing?: number;
  /** Surface units per brush unit (stroke.unitScale, default 1): Look lengths (scatter, depth thickness) are multiplied by it. */
  unitScale?: number;
  /** Draw group (assigned by the engine, see passes/drawList.ts). */
  group?: number;
  /** StrokeRec.flags (gpu/records.ts REC_FLAG_*). */
  flags?: number;
  /** Fraction of dots to draw (interactive level of detail); 1 = all. */
  lodScale?: number;
  /** CPU copy of the baked samples (bake/layout.ts), for styles that tessellate on the CPU. */
  bakedData?: Float32Array;
  /** Bake version of the samples (cache key for derived data). */
  bakeVersion?: number;
  /** The evaluated stroke (keyed values applied). Absent for the live stroke. */
  stroke?: Stroke;
}

/** Shared GPU state handed to style renderers. */
export interface GpuShared {
  device: GPUDevice;
  /** Canvas format (styles also draw into rgba16float pass/layer/bake targets: see PipelineSet). */
  format: GPUTextureFormat;
  /** Layout of bind group 0 (frame uniform, samples, luts, sprites, sampler, stroke params). */
  frameLayout: GPUBindGroupLayout;
  /** WGSL prelude: structs, bindings for group 0 and group(1) binding(0) strokes, helpers. */
  commonWgsl: string;
  /** Modifier WGSL functions and the call chain for the particle vertex stage. */
  modifierWgsl: { code: string; apply: string };
  /** Table index of a profile curve id in the LUT buffer (inverse CDF; 0 = even). */
  lutIndex(curveId: string | undefined): number;
  /** Table index of a curve's plain values (256 samples of y over x 0..1); -1 = none. */
  lutValueIndex(curveId: string | undefined): number;
  /** Sprite array layer for 'soft' | 'hard' | 'square' | asset id. */
  spriteLayer(ref: string | undefined): number;
  /** Ribbon texture layer for an asset id (0 = plain white) and its width / height. */
  ribbonTexture(ref: string | undefined): { layer: number; aspect: number };
  /** A shader that was compiling in the background is ready: drop cached images and draw again. */
  shadersReady?(): void;
  /** Ribbon texture array view + samplers (linear with mips, nearest). */
  ribbonTextures(): { view: GPUTextureView; linear: GPUSampler; nearest: GPUSampler };
}

export interface FrameInfo {
  doc: PDDocument;
  scene: EvaluatedScene;
  time: number;
  frame: number;
  /** Camera and canvas of the frame being prepared (tessellation, fill estimates). */
  vp?: ViewProjection;
  size?: FrameSize;
  /** Final-render dot density multiplier (RenderOptions.densityScale; default 1). */
  densityScale?: number;
  /** Final-render ribbon tessellation multiplier (RenderOptions.tessellation; default 1). */
  tessellation?: number;
}

export interface StyleRenderer {
  /** Called once per prepared frame with all items for this style, in draw order. Upload here. */
  prepare(items: StyleItem[], frame: FrameInfo): void;
  /**
   * Optional GPU work before any render pass of the frame (compute), after prepare and the frame
   * uniform upload.
   */
  compute?(encoder: GPUCommandEncoder, frameBindGroup: GPUBindGroup): void;
  /** Encode the draws of one draw group into `pass` (a target of `format`). Bind group 0 is set by the style. */
  encodeGroup(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, group: number, format: GPUTextureFormat): void;
  /** Instances drawn last frame (dots, segments...). */
  instanceCount(): number;
  /** Estimated covered pixels last prepare (fill cost), when the style can tell. */
  fillEstimate?(): number;
  destroy(): void;
}

export interface RenderStyleDef {
  /** Matches LookStyle.type. */
  id: string;
  label: string;
  order?: number;
  /** 'dots' styles count towards the dot total in the status strip. */
  kind?: 'dots' | 'segments';
  createRenderer(gpu: GpuShared): StyleRenderer;
}

export const renderStyles = createRegistry<RenderStyleDef>('render style');

export function registerRenderStyle(def: RenderStyleDef): RenderStyleDef {
  return renderStyles.register(def);
}
