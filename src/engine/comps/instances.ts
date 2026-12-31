/**
 * Clip instance strokes (pure): a stroke of another comp drawn in this scene by a 'scene' clip
 * (comps/expand.ts), or a stroke of a 'render' clip's comp drawn into that clip's image.
 *
 * An instance is a shallow copy of the inner evaluated stroke with a derived id and `__clip`:
 *   scene clip  `<id>~c<clipId>`   nested: `<id>~c<inner clip>~c<outer clip>`
 *   render clip `<id>~r<key>`      (key = render clip id, then the scene clips around it)
 * so every cache keyed by stroke id (bake cache, image cache hashes, HotTracker, sample hashes) keeps one
 * entry per place a stroke is shown. `__clip.es` / `__clip.ctx` are the stroke as evaluated in its own comp
 * with that comp's view, scene and time: modifiers, Look resolution, keyed-bake fingerprints and parameter
 * packing read the source there (they look things up by stroke id in `ctx.doc`), never by the derived id.
 */
import type { Id, Stroke } from '../../core/types';
import type { EvaluatedStroke } from '../evaluate';
import { instanceScopeOf, type InstanceScope, type ModifierContext } from '../modifiers/registry';

export interface ClipSource {
  /** The stroke this instance shows, evaluated in its own comp (itself an instance when clips nest). */
  es: EvaluatedStroke;
  /** Its comp's context (view, evaluated scene, inner time): source-scope modifiers run here. */
  ctx: ModifierContext;
  /** The clip (in the comp holding the instance), its comp layer, and the comp it shows. */
  clipId: Id;
  layerId: Id;
  compId: Id;
  /**
   * Opacity of the inner levels below this instance (inner layer opacity x nested clip opacity), multiplied
   * into the baked samples' opacity: inner layers flatten into the comp layer, whose own (clip x layer)
   * opacity composites exactly.
   */
  fade: number;
  /** Render-clip wrapper: same comp as its source, only 'view' modifiers (the inner camera) run at this level. */
  sameComp?: boolean;
}

export const clipSourceOf = (s: Stroke): ClipSource | undefined => s.__clip as ClipSource | undefined;
export const isClipInstance = (s: Stroke): boolean => s.__clip !== undefined;

/** Id of a scene clip's instance of a stroke. */
export const instanceId = (strokeId: Id, clipId: Id): Id => `${strokeId}~c${clipId}`;
/** Id of a stroke drawn into a render clip's image. */
export const renderInstanceId = (strokeId: Id, key: string): Id => `${strokeId}~r${key}`;
/** The id before the first clip suffix (`<id>~c...` / `<id>~r...` -> `<id>`); other ids unchanged. */
export function instanceBaseId(id: Id): Id {
  const m = /~[cr]/.exec(id);
  return m ? id.slice(0, m.index) : id;
}

export interface InstanceLevel {
  es: EvaluatedStroke;
  ctx: ModifierContext;
  src: ClipSource;
}

export interface InstanceChain {
  /** The stroke in the innermost comp (not an instance) and its context. */
  source: EvaluatedStroke;
  ctx: ModifierContext;
  /** Instances from the one drawn (index 0, in the drawing context) inward. */
  levels: InstanceLevel[];
}

/** Walk an instance down to its source stroke. `ctx` = the context of the scene `es` is drawn in. */
export function instanceChain(es: EvaluatedStroke, ctx: ModifierContext): InstanceChain {
  const levels: InstanceLevel[] = [];
  let cur = es, curCtx = ctx;
  for (let guard = 0; guard < 64; guard++) {
    const src = clipSourceOf(cur.stroke);
    if (!src) break;
    levels.push({ es: cur, ctx: curCtx, src });
    cur = src.es;
    curCtx = src.ctx;
  }
  return { source: cur, ctx: curCtx, levels };
}

/**
 * Does a modifier / parameter extension of this scope run at chain level i (0 = the drawn instance)?
 * 'view' only at level 0 (the camera of the picture being drawn); 'both' at every level that is a real
 * comp boundary (not a render-clip wrapper, whose comp is its source's).
 */
export function runsAtLevel(scope: InstanceScope, level: InstanceLevel, i: number): boolean {
  if (scope === 'view') return i === 0;
  if (scope === 'both') return !level.src.sameComp;
  return false;
}

/**
 * Which stroke a parameter extension reads for an instance: 'source' the source stroke; 'view' the drawn
 * instance; 'both' the first of source, then the levels inward-out, that has something to pack (one block per
 * stroke: when both an inner and a parent particle-stage force reach it, the inner comp's forces are used).
 */
export function extensionSource(chain: InstanceChain) {
  return (e: { id: string; instanceScope?: InstanceScope; needsSlot(s: Stroke): boolean }): Stroke | undefined => {
    const scope = instanceScopeOf(e);
    if (scope === 'source') return chain.source.stroke;
    if (scope === 'view') return chain.levels[0]?.es.stroke ?? chain.source.stroke;
    if (e.needsSlot(chain.source.stroke)) return chain.source.stroke;
    for (let i = chain.levels.length - 1; i >= 0; i--) {
      const L = chain.levels[i];
      if (runsAtLevel('both', L, i) && e.needsSlot(L.es.stroke)) return L.es.stroke;
    }
    return undefined;
  };
}
