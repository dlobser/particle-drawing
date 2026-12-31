/**
 * Stroke modifiers / deformers that run in the bake stage (forces, smear, echo, symmetry...).
 * Each src/engine/modifiers/*.mod.ts registers one. Three hooks, all optional:
 *  - displace: CPU edit of the baked samples in place (positions, frames, channels). v1 path.
 *  - copies:   extra instance matrices for this stroke (echo copies, symmetry mirrors).
 *  - wgsl:     a WGSL function composed into the particle vertex stage, called per dot.
 */
import { createRegistry } from '../../core/registry';
import type { DynamicFeature } from '../../core/simpleMode';
import type { PDDocument, Stroke } from '../../core/types';
import type { BakedStroke } from '../bake/layout';
import type { EvaluatedScene } from '../evaluate';

export interface ModifierContext {
  doc: PDDocument;
  scene: EvaluatedScene;
  /** Time in frames. */
  time: number;
  frame: number;
}

export interface StrokeModifier {
  id: string;
  label: string;
  /** Run order; lower first. */
  order?: number;
  /** Belongs to a dynamic feature: skipped entirely in simple mode (core/simpleMode.ts; bake/cache.ts). */
  dynamic?: DynamicFeature;
  /** Should this modifier touch this stroke at all? Called per stroke per bake. */
  appliesTo(stroke: Stroke, ctx: ModifierContext): boolean;
  /** If true (or returns true) the stroke is re-baked every frame while this modifier applies. */
  timeDependent?: boolean | ((stroke: Stroke, ctx: ModifierContext) => boolean);
  /** Edit baked samples in place. Must not change baked.count. */
  displace?(baked: BakedStroke, stroke: Stroke, ctx: ModifierContext): void;
  /** Extra copies: each matrix (column-major 4x4) is applied after the stroke's model matrix. */
  copies?(stroke: Stroke, ctx: ModifierContext): Float32Array[];
  /**
   * WGSL particle hook. `code` must define `fn <fn>(p: vec3f, c: DotContext) -> vec3f` returning
   * the displaced surface-local position. DotContext is declared in shaders/common.wgsl.ts.
   */
  wgsl?: { code: string; fn: string };
  /**
   * Where the modifier runs for a clip instance stroke (engine/comps: a stroke of another comp shown by a
   * 'scene' clip). 'source' (default): on the inner stroke in its own comp (its view, scene and time).
   * 'view': only in the scene being drawn (camera-dependent: depth effects), not in the inner comp.
   * 'both': in the inner comp and again in every comp around it (forces: the inner comp's forces, then the
   * parent's). Unset for depthfx / forces: see INSTANCE_SCOPES.
   */
  instanceScope?: InstanceScope;
}

export type InstanceScope = 'source' | 'view' | 'both';

/** Scopes of built-in modifiers and parameter extensions that do not declare one (by id). */
const INSTANCE_SCOPES: Record<string, InstanceScope> = { depthfx: 'view', forces: 'both' };

/** Instance scope of a modifier or parameter extension (see StrokeModifier.instanceScope). */
export function instanceScopeOf(m: { id: string; instanceScope?: InstanceScope }): InstanceScope {
  return m.instanceScope ?? INSTANCE_SCOPES[m.id] ?? 'source';
}

export const modifiers = createRegistry<StrokeModifier>('stroke modifier');

export function registerModifier(m: StrokeModifier): StrokeModifier {
  return modifiers.register(m);
}

/** Modifiers that run in this evaluation: all, or only the non-dynamic ones in simple mode. */
export function activeModifiers(simple: boolean | undefined): StrokeModifier[] {
  const all = modifiers.all();
  return simple ? all.filter((m) => !m.dynamic) : all;
}
