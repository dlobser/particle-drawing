/** Helpers that turn widget edits (with phases) into commands, so a drag is one undo step. */
import { setProperty, type Id } from '../../core';
import type { EditPhase } from '../widgets/NumberField';
import { docStore } from './session';

/** Set a document property from a widget. 'start'/'end' bracket a gesture. */
export function editProperty(target: Id, path: string, value: unknown, phase: EditPhase, label?: string) {
  if (phase === 'start') {
    docStore.beginGesture(label ?? `Change ${path}`);
    docStore.execute(setProperty(target, path, value, label));
    return;
  }
  if (phase === 'end') {
    docStore.endGesture();
    return;
  }
  docStore.execute(setProperty(target, path, value, label));
}
