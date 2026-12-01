/**
 * Baking particles to an image (spec "particles" > "Baking particles to an image"): the data side.
 *
 * A bake record lives in the document (`doc.bakes`, plain data, undoable): which strokes it covers,
 * the layer it composites at, view or surface kind, frame range and resolution. The image itself is
 * GPU-only (rgba16float, premultiplied) and rebuilt on demand, so files stay small and a loaded
 * project re-bakes the first time it is shown. Covered strokes are skipped by the live renderer while
 * the image is valid; picking always uses the strokes.
 *
 * Validity: each image remembers the key it was rendered for: a hash of everything it covers (bake
 * versions, keyed bake inputs, model matrices, reveal / dash values, Look and curve changes,
 * accumulation settings), the camera (view bakes only) and the frame when the content changes over
 * time. Any difference = stale: the strokes draw live until the bake is rendered again (on demand, or
 * automatically when the view has been idle).
 */
import { readParam } from '../../core/properties/resolve';
import type { Id, Look, PDDocument, Stroke } from '../../core/types';

export type BakeKind = 'view' | 'surface';
export type BakeScope = 'selection' | 'group' | 'drawing' | 'layer' | 'below';

export interface BakeRecord {
  id: Id;
  name?: string;
  /** Layer the image composites at (its place in the stack, blend and opacity). */
  layer: Id;
  kind: BakeKind;
  scope: BakeScope;
  /** Covered stroke ids. New strokes are never added except by "Bake more". */
  strokes: Id[];
  /** Inclusive frame range; [f, f] for a single frame. */
  frames: [number, number];
  /** View bakes: multiple of the project size (1..4). Surface bakes: texels per unit. */
  resolution: number;
  /** Surface bakes: the plane node the card sits on. */
  surface?: Id;
  [extra: string]: unknown;
}

/** View bakes cover the project frame plus this margin on every side (fraction of the frame). */
export const VIEW_BAKE_MARGIN = 0.125;

export function readBakes(doc: PDDocument): BakeRecord[] {
  const b = (doc as unknown as { bakes?: unknown }).bakes;
  return Array.isArray(b) ? (b as BakeRecord[]).filter((r) => r && typeof r.id === 'string' && Array.isArray(r.strokes)) : [];
}

/** Records that show at `frame`. */
export function bakesAtFrame(bakes: BakeRecord[], frame: number): BakeRecord[] {
  return bakes.filter((b) => frame >= b.frames[0] && frame <= b.frames[1]);
}

/** Stroke ids covered by any record (marks "baked" strokes in the outliner / inspector). */
export function bakedStrokeIds(bakes: BakeRecord[]): Set<Id> {
  const s = new Set<Id>();
  for (const b of bakes) for (const id of b.strokes) s.add(id);
  return s;
}

/** True when a Look's picture changes with time on its own (grain flow/boil/loop, scrolling textures). */
export function lookIsTimeVarying(look: Look | undefined): boolean {
  if (!look) return false;
  return look.styles.some((st) => {
    if (st.type === 'particles') {
      const mode = readParam<string>(st, 'style:particles', 'grain.mode');
      const cells = Number(readParam(st, 'style:particles', 'atlas.cols')) * Number(readParam(st, 'style:particles', 'atlas.rows'));
      return mode !== 'hold' || (cells > 1 && readParam(st, 'style:particles', 'atlas.mode') === 'flipbook');
    }
    if (st.type === 'ribbon') {
      const cells = Number(readParam(st, 'style:ribbon', 'flipbook.cols')) * Number(readParam(st, 'style:ribbon', 'flipbook.rows'));
      return Number(readParam(st, 'style:ribbon', 'uScroll')) !== 0 || cells > 1;
    }
    return false;
  });
}

/** True when a stroke's dashes move by themselves. */
export function strokeIsTimeVarying(stroke: Stroke): boolean {
  const d = stroke.dash as { enabled?: boolean; speed?: number } | undefined;
  return !!d?.enabled && Number(d.speed ?? 0) !== 0;
}

/** FNV-1a over a string (content keys stay short). */
export function hashKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36) + ':' + s.length.toString(36);
}

/** Camera part of a view bake key: matrices of the bake camera (not the 2D view, not the canvas). */
export function cameraKey(view: ArrayLike<number>, proj: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < 16; i++) s += view[i].toPrecision(7) + ',';
  for (let i = 0; i < 16; i++) s += proj[i].toPrecision(7) + ',';
  return hashKey(s);
}

/**
 * Strokes a scope covers. `layerStrokes` = strokes of the layer's drawing at the frame, `allLayer` =
 * strokes in every drawing of the layer, `group` = strokes sharing the selected stroke's group.
 */
export function strokesForScope(scope: BakeScope, sel: { selection: Id[]; layerStrokes: Id[]; allLayer: Id[]; groupStrokes: Id[] }): Id[] {
  switch (scope) {
    case 'selection':
      return sel.selection.filter((id) => sel.allLayer.includes(id));
    case 'group':
      return sel.groupStrokes.filter((id) => sel.allLayer.includes(id));
    case 'drawing':
      return [...sel.layerStrokes];
    default:
      return [...sel.allLayer];
  }
}
