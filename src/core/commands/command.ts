/**
 * Commands: every document change is a Command with do/undo. A command reports the ids it
 * touched; that list drives undo, autosave, engine cache invalidation and change notifications.
 */
import type { Id, PDDocument } from '../types';

export interface Touched {
  /** Ids of objects whose content changed (SETTINGS_ID for project settings). */
  ids: Id[];
  /** True when objects were added or removed (id lookup must be rebuilt). */
  structural?: boolean;
  /** True when the whole content was swapped (switching the open comp): listeners treat it like a new document. */
  reset?: boolean;
}

export interface Command {
  /** Human-readable name for the undo history panel. */
  readonly label: string;
  do(doc: PDDocument): void;
  undo(doc: PDDocument): void;
  touched(): Touched;
  /**
   * Optionally absorb `next` (executed right after this one inside the same gesture) into this
   * command. Return true if merged: `next` has already been applied to the document by then and
   * this command's undo must now also undo it. Used so a slider drag is one undo step.
   */
  merge?(next: Command): boolean;
}

/** Several commands as one undo step. */
export class CompositeCommand implements Command {
  constructor(public readonly label: string, public readonly children: Command[] = []) {}
  do(doc: PDDocument) {
    for (const c of this.children) c.do(doc);
  }
  undo(doc: PDDocument) {
    for (let i = this.children.length - 1; i >= 0; i--) this.children[i].undo(doc);
  }
  touched(): Touched {
    const ids = new Set<Id>();
    let structural = false;
    let reset = false;
    for (const c of this.children) {
      const t = c.touched();
      t.ids.forEach((id) => ids.add(id));
      structural ||= !!t.structural;
      reset ||= !!t.reset;
    }
    return reset ? { ids: [...ids], structural, reset } : { ids: [...ids], structural };
  }
}
