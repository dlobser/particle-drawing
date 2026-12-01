/**
 * Undo/redo stacks with gestures. Between beginGesture() and endGesture() every executed
 * command is collected (merging where commands allow it) into one undo entry.
 */
import { CompositeCommand, type Command } from './command';

export interface HistoryEntry {
  label: string;
  command: Command;
}

export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private gesture: { label: string; commands: Command[] } | null = null;

  constructor(public limit = 500) {}

  get canUndo() {
    return this.undoStack.length > 0 && !this.gesture;
  }
  get canRedo() {
    return this.redoStack.length > 0 && !this.gesture;
  }
  get inGesture() {
    return this.gesture !== null;
  }
  /** Oldest first. */
  get entries(): readonly HistoryEntry[] {
    return this.undoStack;
  }
  get redoEntries(): readonly HistoryEntry[] {
    return this.redoStack;
  }

  /** Record a command that has already been applied. */
  record(cmd: Command): void {
    this.redoStack = [];
    if (this.gesture) {
      const g = this.gesture.commands;
      const last = g[g.length - 1];
      if (last?.merge?.(cmd)) return;
      g.push(cmd);
      return;
    }
    this.push({ label: cmd.label, command: cmd });
  }

  beginGesture(label: string): void {
    if (this.gesture) this.endGesture();
    this.gesture = { label, commands: [] };
  }

  /** Close the gesture. Returns the recorded entry, if anything happened. */
  endGesture(): HistoryEntry | undefined {
    const g = this.gesture;
    this.gesture = null;
    if (!g || g.commands.length === 0) return undefined;
    const command = g.commands.length === 1 ? g.commands[0] : new CompositeCommand(g.label, g.commands);
    const entry = { label: g.label || command.label, command };
    this.push(entry);
    return entry;
  }

  /** Abandon the open gesture; returns its commands (newest last) so the caller can revert them. */
  takeGesture(): Command[] {
    const cmds = this.gesture?.commands ?? [];
    this.gesture = null;
    return cmds;
  }

  popUndo(): HistoryEntry | undefined {
    const e = this.undoStack.pop();
    if (e) this.redoStack.push(e);
    return e;
  }

  popRedo(): HistoryEntry | undefined {
    const e = this.redoStack.pop();
    if (e) this.undoStack.push(e);
    return e;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.gesture = null;
  }

  private push(e: HistoryEntry) {
    this.undoStack.push(e);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }
}
