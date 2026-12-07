/**
 * Which clipboard Ctrl+C / Ctrl+X / Ctrl+V mean anywhere in the app: strokes (selected in the view)
 * or cells (drawings in the timeline). Copy follows what was selected last: a cell clicked in the
 * timeline, or strokes selected in the view; with no strokes selected it is the drawing at the
 * playhead. Paste follows what was copied last.
 */
import { selectedStrokeObjects, strokeClipboardSize } from '../edit/clipboard';
import { useEditor } from '../state/editorStore';
import { useFrames } from './framesState';

type Kind = 'cells' | 'strokes';
let lastSelected: Kind = 'cells';
let lastCopied: Kind | null = null;

useFrames.subscribe((s, p) => {
  if (s.selection !== p.selection && s.selection) lastSelected = 'cells';
  if (s.clip !== p.clip && s.clip) lastCopied = 'cells';
});
useEditor.subscribe((s, p) => {
  if (s.selection !== p.selection && s.selection.length) lastSelected = 'strokes';
});

/** Call after strokes were copied or cut. */
export const noteStrokesCopied = () => void (lastCopied = 'strokes');

/** Copy / cut act on timeline cells (not on selected strokes). */
export const copyMeansCells = (): boolean => lastSelected === 'cells' || selectedStrokeObjects().length === 0;

/** Paste puts copied cells at the playhead (not copied strokes). */
export function pasteMeansCells(): boolean {
  const cells = !!useFrames.getState().clip;
  if (!cells) return false;
  return lastCopied === 'cells' || strokeClipboardSize() === 0;
}
