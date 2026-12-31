/**
 * THE place where a viewport pick selects a clip. The engine reports a picked stroke of a comp shown by a clip
 * as the outermost clip's id (docs ARCHITECTURE "Comps and clips", plan step 8), or as a derived instance id
 * `<strokeId>~c<clipId>` (nested: `~c<inner>~c<outer>`). Selection tools (select.tool.ts, transform.tool.ts
 * pickAt) pass every pick result through `selectableId`, so clicking a clip's drawing selects the clip.
 */
import { compIds, compView, findClip, type Id, type PDDocument, type Stroke } from '../../core';
import { docStore } from '../state/session';

/**
 * A pick result as a stroke of the open comp, or null (a clip id, a clip instance `<id>~c<clip>`, a render
 * clip's card). For tools that act on document strokes only (Edit, force binding, morph / blend targets).
 */
export function strokeOnly(picked: Id | null | undefined, doc: PDDocument = docStore.doc): Id | null {
  if (!picked) return null;
  return doc.strokes.some((s) => s.id === picked) ? picked : null;
}

/**
 * The stroke a pick shows: a stroke of the open comp, or for a clip instance (`<id>~c<clip>...`) the source
 * stroke in whichever comp holds it (for reading only: the eyedropper's stroke colour).
 */
export function pickedStroke(picked: Id | null | undefined, doc: PDDocument = docStore.doc): Stroke | undefined {
  if (!picked) return undefined;
  const own = doc.strokes.find((s) => s.id === picked);
  if (own) return own;
  const marker = picked.indexOf('~');
  if (marker < 0) return undefined;
  const base = picked.slice(0, marker);
  for (const id of compIds(doc)) {
    const s = compView(doc, id)?.strokes.find((x) => x.id === base);
    if (s) return s;
  }
  return undefined;
}

/** The id a click should select for a pick result (a clip id for anything drawn by a clip of the open comp). */
export function selectableId(picked: Id | null | undefined): Id | null {
  if (!picked) return null;
  const doc = docStore.doc;
  const marker = picked.lastIndexOf('~c');
  if (marker >= 0) {
    const outer = picked.slice(marker + 2);
    if (findClip(doc, outer)) return outer;
  }
  return picked;
}
