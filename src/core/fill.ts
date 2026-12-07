/**
 * Fills (pure model). A fill is a stroke with `kind: 'fill'` and a `fill` record naming its boundary
 * strokes. It stores no geometry: the engine derives its area every frame from the boundaries' baked
 * curves (engine/fill), combined with the fill rule (even-odd by default: outer contour + inner contours
 * become holes, a contour inside a hole is an island again). Open boundaries close with a straight
 * segment. Being a stroke, a fill lives in a drawing (its frame and layer), is selected, listed,
 * deleted, copied and undone like any stroke, and its appearance is a Look with `fill` styles
 * (engine/styles/fill.style.ts). See DECISIONS 2026-12-06 "Fills".
 */
import type { Id, Look, PDDocument, RGBA, Stroke } from './types';

export const FILL_KIND = 'fill';

export type FillOrder = 'below' | 'above';
export type FillRuleName = 'evenodd' | 'nonzero';

export interface FillSpec {
  /** Boundary strokes, in the order they were added (the first one anchors the draw order). */
  boundaries: Id[];
  /** 'below' (default): drawn directly beneath its first boundary; 'above': right after its last one. */
  order?: FillOrder;
  rule?: FillRuleName;
}

export type FillStroke = Stroke & { fill: FillSpec };

export function isFill(s: Stroke | undefined | null): s is FillStroke {
  return !!s && s.kind === FILL_KIND && !!s.fill && typeof s.fill === 'object' && Array.isArray((s.fill as FillSpec).boundaries);
}

export function fillSpec(s: Stroke | undefined | null): FillSpec | undefined {
  return isFill(s) ? s.fill : undefined;
}

/**
 * Computed copies (tween in-betweens `<id>~tw`, echo copies `<id>~e<n>`) carry their source's fill record:
 * a copy of a fill uses the same kind of copy of each boundary when the scene has one.
 */
export function copySuffix(id: Id): string {
  const i = id.indexOf('~');
  return i >= 0 ? id.slice(i) : '';
}

/** The id a fill's boundary has in an evaluated scene (its copy for computed fill copies). */
export function sceneBoundaryId(fillId: Id, boundary: Id, has: (id: Id) => boolean): Id {
  const suffix = copySuffix(fillId);
  return suffix && has(boundary + suffix) ? boundary + suffix : boundary;
}

/** Fills in the document that use a stroke as a boundary. */
export function fillsUsing(doc: PDDocument, strokeId: Id): FillStroke[] {
  return doc.strokes.filter((s): s is FillStroke => isFill(s) && s.fill.boundaries.includes(strokeId));
}

/** Boundary ids of a fill that still exist in the document. */
export function liveBoundaries(doc: PDDocument, fill: FillStroke): Id[] {
  const ids = new Set(doc.strokes.map((s) => s.id));
  return fill.fill.boundaries.filter((id) => ids.has(id));
}

export interface NewFill {
  id: Id;
  boundaries: Stroke[];
  look: Id;
  color: RGBA;
  seed: number;
  name?: string;
  order?: FillOrder;
  rule?: FillRuleName;
}

/** A new fill stroke over some boundaries (surface and group follow the first boundary). */
export function createFillStroke(o: NewFill): FillStroke {
  const first = o.boundaries[0];
  const s: FillStroke = {
    id: o.id,
    kind: FILL_KIND,
    name: o.name ?? 'Fill',
    surface: first?.surface ?? '',
    look: o.look,
    color: [...o.color] as RGBA,
    seed: o.seed >>> 0,
    curve: { type: 'bezier', closed: true, count: 0, points: [] },
    channels: {},
    fill: { boundaries: o.boundaries.filter((b) => !isFill(b)).map((b) => b.id), order: o.order ?? 'below', rule: o.rule ?? 'evenodd' },
  };
  if (first?.group) s.group = first.group;
  return s;
}

/**
 * Draw order with fills placed at their boundaries (pure). `items` is a draw-ordered list; a fill whose
 * boundaries are in the list (same layer) moves directly before its first boundary ('below') or directly
 * after its last one ('above'); several fills anchored at one stroke keep their relative order. Fills
 * with no boundary in the list stay where they are.
 */
export function orderFills<T>(items: T[], strokeOf: (t: T) => Stroke, layerOf: (t: T) => number): T[] {
  if (!items.some((t) => isFill(strokeOf(t)))) return items;
  const index = new Map<string, number>();
  items.forEach((t, i) => {
    const s = strokeOf(t);
    if (!isFill(s)) index.set(`${layerOf(t)}|${s.id}`, i);
  });
  const before = new Map<number, T[]>();
  const after = new Map<number, T[]>();
  const moved = new Set<T>();
  for (const t of items) {
    const s = strokeOf(t);
    if (!isFill(s)) continue;
    const key = (id: Id) => `${layerOf(t)}|${id}`;
    const pos = s.fill.boundaries
      .map((id) => index.get(key(sceneBoundaryId(s.id, id, (x) => index.has(key(x))))))
      .filter((i): i is number => i !== undefined);
    if (!pos.length) continue;
    const above = s.fill.order === 'above';
    const at = above ? Math.max(...pos) : Math.min(...pos);
    const m = above ? after : before;
    const list = m.get(at) ?? [];
    list.push(t);
    m.set(at, list);
    moved.add(t);
  }
  const out: T[] = [];
  items.forEach((t, i) => {
    if (moved.has(t)) return;
    const b = before.get(i);
    if (b) out.push(...b);
    out.push(t);
    const a = after.get(i);
    if (a) out.push(...a);
  });
  return out;
}

/** After copying strokes: point copied fills at the copies of their boundaries (ids not copied stay). */
export function remapFillBoundaries(clones: Stroke[], idMap: Map<Id, Id>): void {
  for (const c of clones) {
    if (!isFill(c)) continue;
    c.fill = { ...c.fill, boundaries: c.fill.boundaries.map((id) => idMap.get(id) ?? id) };
  }
}

/** True when a Look has at least one fill style. */
export function lookHasFillStyle(look: Look | undefined): boolean {
  return !!look?.styles.some((s) => s.type === 'fill');
}
