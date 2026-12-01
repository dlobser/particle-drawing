/**
 * Bake / unbake / bake more as undoable document edits (`doc.bakes`, engine/bakeimage/records.ts).
 * The engine renders the images; these only change which strokes a bake covers.
 */
import { mutate, newId, type Id, type PDDocument } from '../../core';
import { drawingAt } from '../../core/defaults';
import { bakedStrokeIds, readBakes, strokesForScope, type BakeKind, type BakeRecord, type BakeScope } from '../../engine/bakeimage/records';
import { getEngine, docStore } from '../state/session';
import { useEditor } from '../state/editorStore';

export interface BakeOptions {
  scope: BakeScope;
  kind: BakeKind;
  /** View: x project size. Surface: texels per unit. */
  resolution: number;
  /** Bake the frame range (in/out marks or the whole project) instead of the current frame. */
  range: boolean;
}

function bakeList(doc: PDDocument): BakeRecord[] {
  const d = doc as unknown as { bakes?: BakeRecord[] };
  if (!Array.isArray(d.bakes)) d.bakes = [];
  return d.bakes;
}

/** Layers a scope applies to: the active layer, or it and every layer below it. */
function scopeLayers(doc: PDDocument, scope: BakeScope, activeLayer: Id | null): PDDocument['layers'] {
  const idx = Math.max(0, doc.layers.findIndex((l) => l.id === activeLayer));
  if (scope === 'below') return doc.layers.slice(0, idx + 1);
  if (scope === 'selection') {
    const sel = new Set(useEditor.getState().selection);
    return doc.layers.filter((l) => l.drawings.some((d) => d.strokes.some((s) => sel.has(s))));
  }
  return doc.layers[idx] ? [doc.layers[idx]] : [];
}

/** Records a bake with these options would create (pure apart from reading editor state). */
export function planBakes(doc: PDDocument, o: BakeOptions): BakeRecord[] {
  const st = useEditor.getState();
  const frame = st.frame;
  const sel = st.selection;
  const first = doc.strokes.find((s) => s.id === sel[0]);
  const group = first?.group as Id | undefined;
  const already = bakedStrokeIds(readBakes(doc));
  const frames: [number, number] = o.range
    ? [Number(doc.settings.rangeIn ?? 0), Number(doc.settings.rangeOut ?? doc.settings.frames - 1)]
    : [frame, frame];
  const out: BakeRecord[] = [];
  for (const layer of scopeLayers(doc, o.scope, st.activeLayerId)) {
    const drawing = drawingAt(layer, frame);
    const allLayer = layer.drawings.flatMap((d) => d.strokes);
    const strokes = strokesForScope(o.scope, {
      selection: sel,
      layerStrokes: drawing?.strokes ?? [],
      allLayer,
      groupStrokes: group ? doc.strokes.filter((s) => s.group === group).map((s) => s.id) : [],
    }).filter((id) => !already.has(id));
    if (!strokes.length) continue;
    const surface = o.kind === 'surface' ? doc.strokes.find((s) => s.id === strokes[0])?.surface : undefined;
    out.push({
      id: newId('bk'),
      name: `${layer.name} ${o.scope}${o.range ? ' range' : ` @${frame}`}`,
      layer: layer.id,
      kind: o.kind,
      scope: o.scope,
      strokes,
      frames,
      resolution: o.resolution,
      ...(surface ? { surface } : {}),
    });
  }
  return out;
}

export function bake(o: BakeOptions): number {
  const recs = planBakes(docStore.doc, o);
  if (!recs.length) return 0;
  const list = bakeList(docStore.doc);
  docStore.execute(
    mutate('Bake', { ids: [], structural: false }, () => list.push(...recs), () => {
      for (const r of recs) list.splice(list.indexOf(r), 1);
    }),
  );
  getEngine()?.requestBake(recs.map((r) => r.id));
  return recs.length;
}

/** Remove bakes (all, or those covering the selection / on the active layer). Strokes are untouched. */
export function unbake(ids?: Id[]): number {
  const list = bakeList(docStore.doc);
  const targets = ids ? list.filter((b) => ids.includes(b.id)) : [...list];
  if (!targets.length) return 0;
  const before = [...list];
  docStore.execute(
    mutate('Unbake', { ids: [], structural: false }, () => {
      for (const t of targets) list.splice(list.indexOf(t), 1);
    }, () => {
      list.length = 0;
      list.push(...before);
    }),
  );
  return targets.length;
}

/** Fold the strokes drawn since into a bake (same layer, current drawing). */
export function bakeMore(id: Id): number {
  const doc = docStore.doc;
  const rec = bakeList(doc).find((b) => b.id === id);
  if (!rec) return 0;
  const layer = doc.layers.find((l) => l.id === rec.layer);
  if (!layer) return 0;
  const frame = useEditor.getState().frame;
  const have = new Set(rec.strokes);
  const already = bakedStrokeIds(readBakes(doc));
  const pool = rec.scope === 'layer' || rec.frames[0] !== rec.frames[1] ? layer.drawings.flatMap((d) => d.strokes) : drawingAt(layer, frame)?.strokes ?? [];
  const add = pool.filter((s) => !have.has(s) && !already.has(s));
  if (!add.length) return 0;
  docStore.execute(
    mutate('Bake more', { ids: [], structural: false }, () => rec.strokes.push(...add), () => rec.strokes.splice(rec.strokes.length - add.length, add.length)),
  );
  getEngine()?.requestBake([id]);
  return add.length;
}

/** Re-render bakes now (stale ones otherwise wait for the view to be idle). */
export function rebake(ids?: Id[]): void {
  getEngine()?.requestBake(ids);
}
