/**
 * TimelineCommand: an undoable wrapper around timeline edits (timeline.ts). It snapshots the layer
 * list, every layer's fields and drawings, the stroke list and the track list before and after the edit, and restores
 * them IN PLACE (same layer / drawing / stroke objects), so other commands that captured those objects
 * keep working across undo/redo. Consecutive commands with the same mergeKey inside a gesture merge
 * (a hold-edge drag is one undo step).
 */
import { markStructureChanged, type Command, type Drawing, type Id, type Layer, type PDDocument, type Stroke, type Touched, type Track } from '../../core';

interface DrawingSnap {
  ref: Drawing;
  data: Record<string, unknown>;
}
interface LayerSnap {
  ref: Layer;
  data: Record<string, unknown>;
  drawings: DrawingSnap[];
}
interface Snapshot {
  layers: LayerSnap[];
  strokes: Stroke[];
  /** Track list (membership only: copies of drawings bring their strokes' keys along). */
  tracks: Track[];
}

function snap(doc: PDDocument): Snapshot {
  return {
    layers: doc.layers.map((l) => {
      const { drawings, ...rest } = l;
      return {
        ref: l,
        data: JSON.parse(JSON.stringify(rest)) as Record<string, unknown>,
        drawings: drawings.map((d) => ({ ref: d, data: JSON.parse(JSON.stringify(d)) as Record<string, unknown> })),
      };
    }),
    strokes: [...doc.strokes],
    tracks: [...doc.tracks],
  };
}

function assignInPlace(target: Record<string, unknown>, data: Record<string, unknown>) {
  for (const k of Object.keys(target)) if (!(k in data)) delete target[k];
  Object.assign(target, JSON.parse(JSON.stringify(data)));
}

function restore(doc: PDDocument, s: Snapshot) {
  doc.layers.splice(0, doc.layers.length, ...s.layers.map((l) => l.ref));
  for (const l of s.layers) {
    assignInPlace(l.ref as unknown as Record<string, unknown>, l.data);
    for (const d of l.drawings) assignInPlace(d.ref as unknown as Record<string, unknown>, d.data);
    l.ref.drawings = l.drawings.map((d) => d.ref);
  }
  doc.strokes.splice(0, doc.strokes.length, ...s.strokes);
  doc.tracks.splice(0, doc.tracks.length, ...s.tracks);
  markStructureChanged(doc);
}

export class TimelineCommand implements Command {
  private before: Snapshot | null = null;
  private after: Snapshot | null = null;
  constructor(
    readonly label: string,
    private readonly edit: (doc: PDDocument) => void,
    readonly mergeKey?: string,
  ) {}

  do(doc: PDDocument) {
    if (!this.before) {
      this.before = snap(doc);
      this.edit(doc);
      markStructureChanged(doc);
      this.after = snap(doc);
    } else restore(doc, this.after!);
  }

  undo(doc: PDDocument) {
    if (this.before) restore(doc, this.before);
  }

  touched(): Touched {
    const ids = new Set<Id>();
    const b = this.before, a = this.after;
    for (const s of [b, a]) s?.layers.forEach((l) => ids.add(l.ref.id));
    if (b && a) {
      const bs = new Set(b.strokes.map((s) => s.id));
      const as = new Set(a.strokes.map((s) => s.id));
      for (const id of bs) if (!as.has(id)) ids.add(id);
      for (const id of as) if (!bs.has(id)) ids.add(id);
    }
    return { ids: [...ids], structural: true };
  }

  merge(next: Command): boolean {
    if (!(next instanceof TimelineCommand) || !this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = next.after;
    return true;
  }
}

export function timelineCommand(label: string, edit: (doc: PDDocument) => void, mergeKey?: string): TimelineCommand {
  return new TimelineCommand(label, edit, mergeKey);
}
