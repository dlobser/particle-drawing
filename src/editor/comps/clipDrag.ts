/**
 * Clip drags in the Frames tab (the pointer side of lanes.ts): press on a clip bar's body to move it (all the
 * selected clips when it is one of them; onto another comp layer when only one moves), on an edge to trim
 * (the content stays put), Alt on the end edge to time-stretch (speed changes, the same part of the comp
 * plays). Snaps to frames, clip edges, drawings, markers and the playhead; never overlaps. One undo step per
 * drag (a gesture opened at the first real movement); Escape cancels it.
 */
import { clipEnd, findClip, isCompLayer, layerClips, moveClip, stretchClip, trimClip, type Clip, type Id, type Layer } from '../../core';
import type { TimeAxis } from '../frames/ruler';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { clipSnapCandidates, edgeTarget, groupMoveOffset, moveTarget, stretchLength, type ClipHit } from './lanes';
import { run, selectClips, selectedClipIds } from './ops';

export interface ClipDrag {
  pointerId: number;
  x0: number;
  mode: 'move' | 'start' | 'end' | 'stretch';
  /** The pressed clip. */
  clipId: Id;
  /** Snapshots (positions when the drag began) of the clips that move, the pressed one first. */
  orig: Clip[];
  started: boolean;
  candidates: number[];
  /** A plain click on an already-selected clip selects just it on release (unless it was dragged). */
  clickSelects: boolean;
}

const DRAG_PX = 3;
const SNAP_PX = 6;

/** Pointer down on a clip bar (after hitClip). Updates the selection like the select tool. */
export function beginClipDrag(e: { pointerId: number; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, x: number, hit: ClipHit): ClipDrag {
  const id = hit.clip.id;
  const sel = selectedClipIds();
  const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
  let clickSelects = false;
  if (toggle) selectClips([id], 'toggle');
  else if (!sel.includes(id)) selectClips([id]);
  else clickSelects = sel.length > 1;
  const mode: ClipDrag['mode'] = hit.zone === 'body' ? 'move' : hit.zone === 'end' && e.altKey ? 'stretch' : hit.zone;
  const ids = mode === 'move' ? [id, ...selectedClipIds().filter((x) => x !== id)] : [id];
  const doc = docStore.doc;
  const orig = ids.map((x) => findClip(doc, x)?.clip).filter((c): c is Clip => !!c).map((c) => ({ ...c }));
  const candidates = clipSnapCandidates(doc, new Set(ids), useEditor.getState().frame);
  return { pointerId: e.pointerId, x0: x, mode, clipId: id, orig, started: false, candidates, clickSelects };
}

/** Pointer move: apply the drag (commands inside one gesture). `rowLayer` = the layer row under the pointer. */
export function moveClipDrag(dg: ClipDrag, x: number, a: TimeAxis, rowLayer: Layer | undefined): void {
  if (!dg.started) {
    if (Math.abs(x - dg.x0) < DRAG_PX && !(dg.mode === 'move' && dg.orig.length === 1 && rowLayer && isCompLayer(rowLayer) && !layerClips(rowLayer).some((c) => c.id === dg.clipId))) return;
    if (!dg.orig.length || !findClip(docStore.doc, dg.clipId)) return;
    dg.started = true;
    docStore.beginGesture(dg.mode === 'move' ? 'Move clip' : dg.mode === 'stretch' ? 'Stretch clip' : 'Trim clip');
  }
  const df = (x - dg.x0) / a.pxPerFrame;
  const tol = SNAP_PX / a.pxPerFrame;
  const lead = dg.orig[0];
  const doc = docStore.doc;
  if (dg.mode === 'stretch') {
    const len = stretchLength(lead, df, dg.candidates, tol);
    if (len !== findClip(doc, lead.id)?.clip.length) run(stretchClip(lead.id, len));
  } else if (dg.mode === 'start' || dg.mode === 'end') {
    const f = edgeTarget(lead, dg.mode, df, dg.candidates, tol);
    const cur = findClip(doc, lead.id)?.clip;
    if (cur && f !== (dg.mode === 'start' ? cur.start : clipEnd(cur))) run(trimClip(lead.id, dg.mode, f));
  } else if (dg.orig.length === 1) {
    const cur = findClip(doc, lead.id);
    if (!cur) return;
    const target = rowLayer && isCompLayer(rowLayer) ? rowLayer : cur.layer;
    const start = moveTarget(target, lead, df, dg.candidates, tol);
    if (start === undefined || start < 0) return;
    if (start !== cur.clip.start || target.id !== cur.layer.id) run(moveClip(lead.id, start, { layerId: target.id }));
  } else {
    const dt = groupMoveOffset(doc.layers, dg.orig, df, dg.candidates, tol);
    if (dt === undefined || dg.orig.some((c) => c.start + dt < 0)) return;
    const now = findClip(doc, lead.id)?.clip.start;
    if (now === undefined || now === lead.start + dt) return;
    // move in the direction of travel first, so the moving clips never meet each other
    const step = lead.start + dt - now;
    const order = [...dg.orig].sort((p, q) => (step > 0 ? q.start - p.start : p.start - q.start));
    for (const c of order) run(moveClip(c.id, c.start + dt));
  }
}

/** Pointer up. */
export function endClipDrag(dg: ClipDrag): void {
  if (dg.started) docStore.endGesture();
  else if (dg.clickSelects) selectClips([dg.clipId]);
}

/** Escape during a drag: everything it did is undone. */
export function cancelClipDrag(dg: ClipDrag): void {
  if (dg.started) docStore.cancelGesture();
  dg.started = false;
}

/** Cursor over a clip bar. */
export function clipCursor(hit: ClipHit | null, alt: boolean): string {
  if (!hit) return 'default';
  if (hit.zone === 'body') return 'grab';
  return hit.zone === 'end' && alt ? 'col-resize' : 'ew-resize';
}
