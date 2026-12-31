/**
 * DocStore: owns the current document, its undo history, and change notifications.
 * The editor's Zustand store, the engine caches and autosave all subscribe here.
 * The document is mutated in place by commands; `revision` increments on every change.
 */
import { History, type HistoryEntry } from './commands/history';
import type { Command } from './commands/command';
import { markStructureChanged } from './lookup';
import type { Id, PDDocument } from './types';

export interface DocChange {
  /** Touched ids. Empty with reset=true means "everything". */
  ids: ReadonlySet<Id>;
  structural: boolean;
  /** Whole document replaced (new/open/load), or its content swapped by a command (switching the open comp). */
  reset: boolean;
  source: 'do' | 'undo' | 'redo' | 'reset' | 'cancel';
  revision: number;
  label?: string;
}

export type DocListener = (change: DocChange) => void;

export class DocStore {
  readonly history = new History();
  private listeners = new Set<DocListener>();
  private _revision = 0;

  constructor(private _doc: PDDocument) {}

  get doc(): PDDocument {
    return this._doc;
  }
  get revision(): number {
    return this._revision;
  }

  subscribe(fn: DocListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Apply a command and record it for undo. */
  execute(cmd: Command): void {
    cmd.do(this._doc);
    this.history.record(cmd);
    this.emit(cmd, 'do');
  }

  undo(): HistoryEntry | undefined {
    if (this.history.inGesture) this.endGesture();
    const e = this.history.popUndo();
    if (e) {
      e.command.undo(this._doc);
      this.emit(e.command, 'undo');
    }
    return e;
  }

  redo(): HistoryEntry | undefined {
    if (this.history.inGesture) this.endGesture();
    const e = this.history.popRedo();
    if (e) {
      e.command.do(this._doc);
      this.emit(e.command, 'redo');
    }
    return e;
  }

  /** Start collecting commands into one undo step (pointer down on a slider, manipulator...). */
  beginGesture(label: string): void {
    this.history.beginGesture(label);
  }

  /** Commit the gesture as one undo step (pointer up). */
  endGesture(): void {
    this.history.endGesture();
  }

  /** Revert everything done since beginGesture (Escape during a drag). */
  cancelGesture(): void {
    const cmds = this.history.takeGesture();
    for (let i = cmds.length - 1; i >= 0; i--) {
      cmds[i].undo(this._doc);
      this.emit(cmds[i], 'cancel');
    }
  }

  /** Replace the whole document (new / open). Clears history. */
  replaceDocument(doc: PDDocument): void {
    this._doc = doc;
    markStructureChanged(doc);
    this.history.clear();
    this._revision++;
    const change: DocChange = { ids: new Set(), structural: true, reset: true, source: 'reset', revision: this._revision };
    this.listeners.forEach((l) => l(change));
  }

  private emit(cmd: Command, source: DocChange['source']) {
    const t = cmd.touched();
    if (t.structural) markStructureChanged(this._doc);
    this._revision++;
    const change: DocChange = {
      ids: new Set(t.ids),
      structural: !!t.structural || !!t.reset,
      reset: !!t.reset,
      source,
      revision: this._revision,
      label: cmd.label,
    };
    this.listeners.forEach((l) => l(change));
  }
}
