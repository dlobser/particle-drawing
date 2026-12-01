/**
 * Render styles. Each src/engine/styles/*.style.ts registers one style type (the Look style's
 * `type`). A style renderer receives baked curve data + look params as StyleItems and encodes
 * draws into the frame's render pass, once per layer, in layer order.
 */
import type { mat4 } from 'gl-matrix';
import { createRegistry } from '../../core/registry';
import type { Id, LookStyle, PDDocument } from '../../core/types';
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
}

/** Shared GPU state handed to style renderers. */
export interface GpuShared {
  device: GPUDevice;
  format: GPUTextureFormat;
  /** Layout of bind group 0 (frame uniform, samples, luts, sprites, sampler). */
  frameLayout: GPUBindGroupLayout;
  /** WGSL prelude: structs, bindings for group 0 and group(1) binding(0) strokes, helpers. */
  commonWgsl: string;
  /** Modifier WGSL functions and the call chain for the particle vertex stage. */
  modifierWgsl: { code: string; apply: string };
  /** Table index of a profile curve id in the LUT buffer (0 = even). */
  lutIndex(curveId: string | undefined): number;
  /** Sprite array layer for 'soft' | 'hard' | 'square' | asset id. */
  spriteLayer(ref: string | undefined): number;
}

export interface FrameInfo {
  doc: PDDocument;
  scene: EvaluatedScene;
  time: number;
  frame: number;
}

export interface StyleRenderer {
  /** Called once per frame with all items for this style, in draw order. Upload here. */
  prepare(items: StyleItem[], frame: FrameInfo): void;
  /** Encode draws for one layer. Bind group 0 is already set. */
  encode(pass: GPURenderPassEncoder, frameBindGroup: GPUBindGroup, layerIndex: number): void;
  /** Instances drawn last frame (dots, segments...). */
  instanceCount(): number;
  destroy(): void;
}

export interface RenderStyleDef {
  /** Matches LookStyle.type. */
  id: string;
  label: string;
  order?: number;
  createRenderer(gpu: GpuShared): StyleRenderer;
}

export const renderStyles = createRegistry<RenderStyleDef>('render style');

export function registerRenderStyle(def: RenderStyleDef): RenderStyleDef {
  return renderStyles.register(def);
}
