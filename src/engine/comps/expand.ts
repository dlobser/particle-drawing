/**
 * Clips into an evaluated scene (pure; the engine calls it after evaluateScene, engine.ts evalScene).
 * See docs/ARCHITECTURE.md "Comps and clips".
 *
 * For each clip `scene.clips` lists (one per visible comp layer, bottom first):
 *  - the inner comp is evaluated at the clip's inner time (`evaluateScene(compView(...))`, one view per comp
 *    per call via `views`) and its own clips expanded the same way (nesting, MAX_COMP_DEPTH, cycle guard);
 *  - 'scene': every inner evaluated stroke becomes an instance stroke (comps/instances.ts) on the comp layer:
 *    id `<id>~c<clipId>`, `__clip` = the inner stroke and its comp's context, model = clip matrix x inner
 *    model, layer = the comp layer with opacity = clip x layer opacity (what compositing and caches read),
 *    layerIndex = the comp layer's. Inner layers flatten in their order (their opacity goes into the
 *    samples, ClipSource.fade; blend / isolation / feedback of inner layers are not kept). Render clips
 *    inside the inner comp come up as `clipRenders` on the comp layer, placed in the inner draw order.
 *  - 'render': a `ClipRender` (the inner scene, its view, the clip matrix): the engine renders it through the
 *    inner camera into an image drawn at the comp layer's place.
 * Echo expansion (an evaluateScene expander) has finished before this runs, so echoes inside inner comps work
 * (echo.mod.ts guards re-entry with a module flag that would otherwise skip them).
 */
import { mat4 } from 'gl-matrix';
import { compView, MAX_COMP_DEPTH, viewedCompId } from '../../core/comps';
import type { Id, Layer, PDDocument, Stroke } from '../../core/types';
import { evaluateScene, type EvaluatedScene, type EvaluatedStroke } from '../evaluate';
import type { ModifierContext } from '../modifiers/registry';
import type { FrameSize } from '../camera';
import { m4mul } from '../scene/xform';
import type { EvaluatedClip } from './clips';
import { clipSourceOf, instanceId, renderInstanceId, type ClipSource } from './instances';

/** A render clip to draw in a scene (engine: an image through the inner comp's camera). */
export interface ClipRender {
  /** The render clip itself and the comp it shows. */
  clipId: Id;
  compId: Id;
  innerTime: number;
  /** The clip a click on its image selects (the outermost clip, in the comp being drawn) and its comp layer. */
  pickClipId: Id;
  pickLayerId: Id;
  /** World of the scene it is drawn in <- the inner comp's world. */
  matrix: mat4;
  /** Opacity of the image itself (levels below the drawn comp layer; that layer composites with its own). */
  tint: number;
  /** Comp layer (draw place) in the scene it is drawn in. */
  layerIndex: number;
  /** Unique per place it is shown: the render clip id, then the scene clips around it (inner to outer). */
  key: string;
  /** Stroke id of the scene it goes before (inner draw order), or null: the end of its layer. */
  before: Id | null;
  /** The inner comp's view and evaluated scene (its clips expanded). */
  view: PDDocument;
  scene: EvaluatedScene;
}

export interface ExpandOptions {
  /** Comp views by id, reused for every evaluation that shares this map (build one per frame). */
  views?: Map<Id, PDDocument>;
  /** Nesting depth of `scene` (0 = the comp being drawn). */
  depth?: number;
  /** Comps on the way down (a cycle in a hand-edited file stops here). */
  stack?: Id[];
  /** Inner scenes by `comp|time` (two clips of a comp at one time share one evaluation). */
  memo?: Map<string, InnerScene>;
}

interface InnerScene {
  view: PDDocument;
  scene: EvaluatedScene;
  ctx: ModifierContext;
}

const clamp01 = (x: unknown) => Math.min(1, Math.max(0, Number(x ?? 1)));

/** Composite opacity of a layer of an evaluated scene: its clip's (clip x layer) for comp layers. */
export function layerOpacityOf(scene: EvaluatedScene, li: number): number {
  const c = scene.clips?.find((x) => x.layerIndex === li);
  if (c) return c.opacity;
  return clamp01(scene.layers?.[li]?.opacity);
}

/** Expand `scene.clips` into `scene.strokes` (scene clips) and `scene.clipRenders` (render clips), in place. */
export function expandClips(scene: EvaluatedScene, doc: PDDocument, opts: ExpandOptions = {}): void {
  if (scene.clipsExpanded || !scene.clips?.length) return;
  scene.clipsExpanded = true;
  const depth = opts.depth ?? 0;
  const own = viewedCompId(doc);
  const o = { views: opts.views ?? new Map<Id, PDDocument>(), memo: opts.memo ?? new Map<string, InnerScene>(), depth, stack: opts.stack ?? (own ? [own] : []) };
  const byLayer = new Map<number, EvaluatedStroke[]>();
  const renders: ClipRender[] = [];
  for (const entry of scene.clips) {
    if (!(entry.opacity > 0) || depth >= MAX_COMP_DEPTH || o.stack.includes(entry.compId)) continue;
    const inner = innerScene(doc, entry.compId, entry.innerTime, o);
    if (!inner) continue;
    if (entry.mode === 'render') {
      renders.push({
        clipId: entry.clip.id, compId: entry.compId, innerTime: entry.innerTime, pickClipId: entry.clip.id, pickLayerId: entry.layer.id,
        matrix: entry.matrix, tint: 1, layerIndex: entry.layerIndex, key: entry.clip.id, before: null, view: inner.view, scene: inner.scene,
      });
      continue;
    }
    const layer = { ...entry.layer, opacity: entry.opacity } as Layer;
    byLayer.set(entry.layerIndex, inner.scene.strokes.map((es) => sceneInstance(es, entry, layer, inner)));
    for (const r of inner.scene.clipRenders ?? []) {
      const b = r.before ?? inner.scene.strokes.find((es) => es.layerIndex > r.layerIndex)?.stroke.id ?? null;
      renders.push({
        ...r, pickClipId: entry.clip.id, pickLayerId: entry.layer.id, matrix: m4mul(entry.matrix, r.matrix),
        tint: r.tint * layerOpacityOf(inner.scene, r.layerIndex), layerIndex: entry.layerIndex, key: `${r.key}~${entry.clip.id}`,
        before: b ? instanceId(b, entry.clip.id) : null,
      });
    }
  }
  if (byLayer.size) {
    const merged = mergeByLayer(scene.strokes, byLayer);
    scene.strokes.length = 0;
    scene.strokes.push(...merged);
  }
  scene.clipRenders = renders;
}

function innerScene(doc: PDDocument, compId: Id, time: number, o: Required<ExpandOptions>): InnerScene | undefined {
  const key = `${compId}|${time}`;
  const hit = o.memo.get(key);
  if (hit) return hit;
  let view = o.views.get(compId);
  if (!view) {
    view = compView(doc, compId);
    if (!view) return undefined;
    o.views.set(compId, view);
  }
  const scene = evaluateScene(view, time);
  expandClips(scene, view, { views: o.views, memo: o.memo, depth: o.depth + 1, stack: [...o.stack, compId] });
  const out: InnerScene = { view, scene, ctx: { doc: view, scene, time: scene.time, frame: scene.frame } };
  o.memo.set(key, out);
  return out;
}

function sceneInstance(es: EvaluatedStroke, entry: EvaluatedClip, layer: Layer, inner: InnerScene): EvaluatedStroke {
  const src = es.stroke;
  const fade = clamp01(es.layer.opacity) * (clipSourceOf(src)?.fade ?? 1);
  const info: ClipSource = { es, ctx: inner.ctx, clipId: entry.clip.id, layerId: entry.layer.id, compId: entry.compId, fade };
  const stroke: Stroke = { ...src, id: instanceId(src.id, entry.clip.id), __clip: info };
  delete stroke.__echo; // an echo copy's instance is not an echo copy of this scene
  return { stroke, layer, layerIndex: entry.layerIndex, model: m4mul(entry.matrix, es.model), animated: es.animated };
}

/** Insert each comp layer's instances at its place in the layer order (strokes are bottom layer first). */
export function mergeByLayer(strokes: EvaluatedStroke[], byLayer: Map<number, EvaluatedStroke[]>): EvaluatedStroke[] {
  const keys = [...byLayer.keys()].sort((a, b) => a - b);
  const out: EvaluatedStroke[] = [];
  let k = 0;
  for (const es of strokes) {
    while (k < keys.length && keys[k] < es.layerIndex) out.push(...byLayer.get(keys[k++])!);
    out.push(es);
  }
  while (k < keys.length) out.push(...byLayer.get(keys[k++])!);
  return out;
}

/**
 * The scene a render clip's image draws: the inner scene (its camera, layers, clips) with every stroke as a
 * same-comp instance `<id>~r<key>` (its own cache entries per place the comp is rendered; the inner camera's
 * depth effects run on it). Nested render clips get their keys extended.
 */
export function renderClipScene(r: ClipRender): EvaluatedScene {
  const inner = r.scene;
  const ctx: ModifierContext = { doc: r.view, scene: inner, time: inner.time, frame: inner.frame };
  const out: EvaluatedScene = { ...inner, strokes: [] };
  for (const es of inner.strokes) {
    const info: ClipSource = { es, ctx, clipId: r.clipId, layerId: '', compId: r.compId, fade: clipSourceOf(es.stroke)?.fade ?? 1, sameComp: true };
    const stroke: Stroke = { ...es.stroke, id: renderInstanceId(es.stroke.id, r.key), __clip: info };
    delete stroke.__echo;
    out.strokes.push({ ...es, stroke });
  }
  out.clipRenders = (inner.clipRenders ?? []).map((n) => ({ ...n, key: `${n.key}~${r.key}`, before: n.before ? renderInstanceId(n.before, r.key) : null }));
  return out;
}

/**
 * Resolution factor of a render clip's image: canvas px per inner frame px of its card (projected corners),
 * rounded up to a power of two so zooming re-renders only at steps; 1/4..2 (final renders up to 4).
 */
export function clipResolution(m: ArrayLike<number>, size: FrameSize, W: number, H: number, final: boolean): number {
  const corner = (x: number, y: number): [number, number] | null => {
    const cx = m[0] * x + m[4] * y + m[12], cy = m[1] * x + m[5] * y + m[13], cw = m[3] * x + m[7] * y + m[15];
    if (!(cw > 1e-6)) return null;
    return [((cx / cw + 1) / 2) * size.canvasW, ((1 - cy / cw) / 2) * size.canvasH];
  };
  const a = corner(-1, 1), b = corner(1, 1), c = corner(-1, -1);
  let r = 1;
  if (a && b && c) r = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]) / W, Math.hypot(c[0] - a[0], c[1] - a[1]) / H);
  if (!Number.isFinite(r) || r <= 0) r = 1;
  const step = 2 ** Math.ceil(Math.log2(r) - 0.05);
  return Math.min(final ? 4 : 2, Math.max(0.25, step));
}
