/**
 * Set `transform` on several objects in one command (one change notification). Consecutive
 * commands for the same ids merge, so a manipulator drag over many strokes is one undo step and
 * one engine invalidation per pointer update instead of one per object.
 */
import { clone, findById, type Command, type Id, type PDDocument, type Touched, type Transform } from '../../core';

export class SetTransformsCommand implements Command {
  private before = new Map<Id, Transform | undefined>();
  private captured = false;
  constructor(private items: { id: Id; t: Transform }[], readonly label = 'Transform') {}

  do(doc: PDDocument) {
    for (const { id, t } of this.items) {
      const o = findById<{ id: Id; transform?: Transform }>(doc, id);
      if (!o) continue;
      if (!this.captured) this.before.set(id, o.transform ? clone(o.transform) : undefined);
      o.transform = clone(t);
    }
    this.captured = true;
  }

  undo(doc: PDDocument) {
    for (const [id, t] of this.before) {
      const o = findById<{ id: Id; transform?: Transform }>(doc, id);
      if (!o) continue;
      if (t) o.transform = clone(t);
      else delete o.transform;
    }
  }

  touched(): Touched {
    return { ids: this.items.map((x) => x.id) };
  }

  merge(next: Command): boolean {
    if (!(next instanceof SetTransformsCommand) || next.items.length !== this.items.length) return false;
    for (let i = 0; i < this.items.length; i++) if (next.items[i].id !== this.items[i].id) return false;
    this.items = next.items;
    return true;
  }
}
