/**
 * Which clipboard Ctrl+C / Ctrl+X / Ctrl+V mean anywhere in the app: strokes (selected in the view),
 * cells (drawings in the timeline) or comp clips (selected in the timeline's clip lanes). Copy follows what
 * was selected last: a cell clicked in the timeline, clips, or strokes selected in the view; with nothing
 * selected it is the drawing at the playhead. Paste follows what was copied last.
 */
import { findClip } from '../../core';
import { useCompsUi } from '../comps/state';
import { selectedStrokeObjects, strokeClipboardSize } from '../edit/clipboard';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { useFrames } from './framesState';

type Kind = 'cells' | 'strokes' | 'clips';
let lastSelected: Kind = 'cells';
let lastCopied: Kind | null = null;

const selectedClipCount = () => useEditor.getState().selection.filter((id) => !!findClip(docStore.doc, id)).length;

useFrames.subscribe((s, p) => {
  if (s.selection !== p.selection && s.selection) lastSelected = 'cells';
  if (s.clip !== p.clip && s.clip) lastCopied = 'cells';
});
useEditor.subscribe((s, p) => {
  if (s.selection !== p.selection && s.selection.length) lastSelected = selectedClipCount() ? 'clips' : 'strokes';
});
useCompsUi.subscribe((s, p) => {
  if (s.clipboard !== p.clipboard && s.clipboard) lastCopied = 'clips';
});

/** Call after strokes were copied or cut. */
export const noteStrokesCopied = () => void (lastCopied = 'strokes');

/** Copy / cut act on the selected comp clips (selected last, no strokes selected with them). */
export const copyMeansClips = (): boolean => lastSelected === 'clips' && selectedClipCount() > 0 && selectedStrokeObjects().length === 0;

/** Copy / cut act on timeline cells (not on selected strokes or clips). */
export const copyMeansCells = (): boolean => !copyMeansClips() && (lastSelected === 'cells' || selectedStrokeObjects().length === 0);

/** Paste puts copied clips at the playhead. */
export const pasteMeansClips = (): boolean => lastCopied === 'clips' && !!useCompsUi.getState().clipboard?.clips.length;

/** Paste puts copied cells at the playhead (not copied strokes or clips). */
export function pasteMeansCells(): boolean {
  const cells = !!useFrames.getState().clip;
  if (!cells || pasteMeansClips()) return false;
  return lastCopied === 'cells' || strokeClipboardSize() === 0;
}
