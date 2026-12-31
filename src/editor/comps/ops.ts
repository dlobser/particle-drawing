/**
 * Editor-level comp and clip operations: they read the editor state (current frame, active layer, the
 * selection, the Comps panel's pick), run the core/comps commands and report refusals in the status strip.
 * Used by the Comps panel, the comp tabs, the Frames tab's clip lanes, the clip menu, actions and the inspector.
 *
 * Clips are selected like any object: their ids go in `useEditor.selection` (inspector, dope sheet, gizmo).
 */
import {
  addClipOp, canDeleteComp, canPlaceComp, clipEnd, clipInnerTime, compEdit, compFrames, CompOpError, compUsers, deleteClips, deleteComp, duplicateClip,
  duplicateComp, findClip, findComp, getProperty, isCompLayer, layerClips, moveClip, nearestFreeStart, newComp, newId, precompose, referencedIds,
  renameComp, setClipRemap, setClipSpeed, setMainComp, setProperty, splitClip, switchComp, trimClip, type Clip, type ClipLoop, type ClipMode, type Command,
  type CompLayer, type Id, type PDDocument, type Track,
} from '../../core';
import { isFill } from '../../core/fill';
import { useFrames } from '../frames/framesState';
import { animatedValue } from '../keys/keying';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';
import type { DropPlan } from './lanes';
import { parentFrameFor } from './lanes';
import { syncTrail, useCompsUi } from './state';

const doc = () => docStore.doc;
const frame = () => useEditor.getState().frame;
export const note = (message: string) => useEditor.setState({ message });

/** Execute a command; a refusal (CompOpError) becomes a status message. Returns false when refused. */
export function run(cmd: Command): boolean {
  try {
    docStore.execute(cmd);
    return true;
  } catch (e) {
    if (e instanceof CompOpError) {
      note(e.message);
      return false;
    }
    throw e;
  }
}

/** Several commands as one undo step. */
function batch(label: string, fn: () => void): void {
  docStore.beginGesture(label);
  try {
    fn();
  } finally {
    docStore.endGesture();
  }
}

export const compName = (id: Id | undefined, d: PDDocument = doc()) => (id ? findComp(d, id)?.name ?? '?' : '?');
export const openCompId = (): Id | undefined => doc().openComp;

// ---------------------------------------------------------------- clips in the selection

/** Clip ids of the open comp in the selection. */
export function selectedClipIds(): Id[] {
  const d = doc();
  return useEditor.getState().selection.filter((id) => !!findClip(d, id));
}

export function selectClips(ids: Id[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
  const st = useEditor.getState();
  if (mode === 'replace') st.setSelection(ids);
  else if (mode === 'add') st.setSelection([...new Set([...st.selection, ...ids])]);
  else {
    const set = new Set(st.selection);
    for (const id of ids) {
      if (set.has(id)) set.delete(id);
      else set.add(id);
    }
    st.setSelection([...set]);
  }
}

/** A clip with its keyable time fields evaluated at parent frame t. */
export function clipAtTime(clip: Clip, t: number, d: PDDocument = doc()): Clip {
  const out: Clip = { ...clip };
  for (const p of ['freeze', 'freezeFrame', 'remapTime', 'visible'] as const) {
    const def = getProperty('clip', p);
    out[p] = animatedValue(d, clip.id, p, def, clip[p] ?? def?.default, t) as never;
  }
  return out;
}

/** Inner comp frame a clip shows at parent frame t (keys applied). */
export function innerTimeAt(clip: Clip, t: number, d: PDDocument = doc()): number {
  return clipInnerTime(clipAtTime(clip, t, d), t, compFrames(d, clip.comp));
}

// ---------------------------------------------------------------- opening comps

/** Open a comp (switch the editor to it: an undo step). `frame` = where to put the playhead there. */
export function openComp(id: Id, frameThere?: number): void {
  const d = doc();
  if (!findComp(d, id)) return;
  if (d.openComp !== id) {
    if (!run(switchComp(id))) return;
    syncTrail(id);
  }
  const n = doc().settings.frames;
  const f = frameThere ?? frame();
  useEditor.getState().setFrame(Math.max(0, Math.min(n - 1, Math.floor(f))));
  useFrames.getState().setSelection(null);
}

/** Open the comp a clip shows, at the inner frame it shows at parent frame `at` (default: the playhead). */
export function openClip(clipId: Id, at: number = frame()): void {
  const d = doc();
  const hit = findClip(d, clipId);
  if (!hit || !d.openComp) return;
  const c = hit.clip;
  const t = Math.max(c.start, Math.min(clipEnd(c) - 1, at));
  const inner = innerTimeAt(c, t, d);
  const parent = d.openComp;
  const trail = useCompsUi.getState().trail;
  // a trail that does not end here (opened from a tab) starts fresh
  const base = useCompsUi.getState().trailTip === parent ? trail : [];
  useCompsUi.setState({ trail: [...base, { compId: parent, clipId, frame: t }], trailTip: c.comp });
  openComp(c.comp, inner);
}

/** Back to the parent comp the open comp was entered from, at the frame where its clip shows the current frame. */
export function goBack(): void {
  const { trail } = useCompsUi.getState();
  const step = trail[trail.length - 1];
  if (!step) return;
  const inner = frame();
  if (!run(switchComp(step.compId))) return;
  useCompsUi.setState({ trail: trail.slice(0, -1), trailTip: step.compId });
  const hit = findClip(doc(), step.clipId);
  const f = (hit && parentFrameFor(hit.clip, inner)) ?? step.frame;
  useEditor.getState().setFrame(Math.max(0, Math.min(doc().settings.frames - 1, f)));
  if (hit) useEditor.getState().setSelection([step.clipId]);
}

/** Jump to a parent in the breadcrumb (index into the trail). */
export function goBackTo(index: number): void {
  while (useCompsUi.getState().trail.length > index) {
    const before = useCompsUi.getState().trail.length;
    goBack();
    if (useCompsUi.getState().trail.length === before) break;
  }
}

// ---------------------------------------------------------------- comps

/** A new comp (size, length, background of the open one), picked in the panel and renamed inline. */
export function newCompUi(): Id | undefined {
  const cmd = newComp({ exposure: 1 });
  if (!run(cmd) || !cmd.result) return undefined;
  useCompsUi.setState({ selectedComp: cmd.result.id, renaming: cmd.result.id });
  return cmd.result.id;
}

export function duplicateCompUi(id: Id): void {
  const cmd = duplicateComp(id);
  if (run(cmd) && cmd.result) useCompsUi.setState({ selectedComp: cmd.result.id });
}

export function renameCompUi(id: Id, name: string): void {
  const n = name.trim();
  if (n && n !== compName(id)) run(renameComp(id, n));
}

export function setMainCompUi(id: Id): void {
  if (doc().mainComp !== id) run(setMainComp(id));
}

/** Delete a comp, asking first when clips use it (they go too; undo brings everything back). */
export function deleteCompUi(id: Id): void {
  const d = doc();
  const check = canDeleteComp(d, id, true);
  if (!check.ok) return note(check.reason ?? 'This comp cannot be deleted');
  const users = compUsers(d, id);
  if (users.length) {
    const where = [...new Set(users.map((u) => compName(u.compId, d)))].join(', ');
    const ok = window.confirm(`"${compName(id, d)}" is used by ${users.length} clip${users.length === 1 ? '' : 's'} (in ${where}).\nDelete the comp and those clips? Undo brings them back.`);
    if (!ok) return;
  }
  run(deleteComp(id, { removeClips: true }));
}

/** Why a comp cannot be placed in the open comp, or null when it can. */
export function placeRefusal(compId: Id, d: PDDocument = doc()): string | null {
  const open = d.openComp;
  if (!open || canPlaceComp(d, open, compId)) return null;
  if (compId === open) return `"${compName(compId, d)}" is the comp you are in: a comp cannot hold itself`;
  return `"${compName(compId, d)}" already contains "${compName(open, d)}": placing it here would loop forever`;
}

/**
 * Put a clip of `compId` into the open comp. Without a plan: on the active layer at the playhead when it is a
 * comp layer (moved to the nearest free start), else on a new comp layer above the active layer.
 */
export function addCompToTimeline(compId: Id, plan?: DropPlan): Id | undefined {
  const d = doc();
  const why = placeRefusal(compId, d);
  if (why) {
    note(`Can't add it: ${why}`);
    return undefined;
  }
  const length = compFrames(d, compId);
  let p = plan;
  if (!p) {
    const active = d.layers.find((l) => l.id === activeLayerId());
    const f = frame();
    const free = active && isCompLayer(active) ? nearestFreeStart(active, f, length) : undefined;
    p = active && free !== undefined && free >= 0 ? { kind: 'clip', layerId: active.id, start: free } : { kind: 'newLayer', aboveLayerId: active?.id, start: f };
  }
  const plan2 = p;
  const cmd = compEdit<{ layerId: Id; clip: Clip }>('Add comp to timeline', (doc2) => {
    const layerId = plan2.kind === 'clip' ? plan2.layerId : plan2.aboveLayerId;
    const r = addClipOp(doc2, { comp: compId, start: plan2.start, length, layerId, fields: { mode: 'scene' } });
    if (plan2.kind === 'newLayer' && plan2.atBottom) {
      const i = doc2.layers.findIndex((l) => l.id === r.layerId);
      const [l] = doc2.layers.splice(i, 1);
      doc2.layers.unshift(l);
    }
    return r;
  });
  if (!run(cmd) || !cmd.result) return undefined;
  useEditor.setState({ activeLayerId: cmd.result.layerId });
  useEditor.getState().setSelection([cmd.result.clip.id]);
  note(`Added "${compName(compId)}" at frame ${cmd.result.clip.start}`);
  return cmd.result.clip.id;
}

// ---------------------------------------------------------------- clip edits

const clipsOf = (ids: Id[]) => ids.map((id) => findClip(doc(), id)?.clip).filter((c): c is Clip => !!c);

/** The clips an edit applies to: the given ids, else the selected clips, else the clip under the playhead on the active layer. */
export function targetClips(ids?: Id[]): Clip[] {
  if (ids?.length) return clipsOf(ids);
  const sel = clipsOf(selectedClipIds());
  if (sel.length) return sel;
  const l = doc().layers.find((x) => x.id === activeLayerId());
  const f = frame();
  const c = l ? layerClips(l).find((x) => f >= x.start && f < clipEnd(x)) : undefined;
  return c ? [c] : [];
}

export function splitClipsAtPlayhead(ids?: Id[]): void {
  const f = frame();
  const clips = targetClips(ids).filter((c) => f > c.start && f < clipEnd(c));
  if (!clips.length) return note('Put the playhead inside a clip to split it');
  const made: Id[] = [];
  batch('Split clip', () => {
    for (const c of clips) {
      const cmd = splitClip(c.id, f);
      if (run(cmd) && cmd.result) made.push(cmd.result.id);
    }
  });
  useEditor.getState().setSelection(made);
}

export function duplicateClips(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  const made: Id[] = [];
  batch('Duplicate clip', () => {
    for (const c of clips) {
      const cmd = duplicateClip(c.id);
      if (run(cmd) && cmd.result) made.push(cmd.result.clip.id);
    }
  });
  useEditor.getState().setSelection(made);
}

export function deleteClipsUi(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  run(deleteClips(clips.map((c) => c.id)));
  const gone = new Set(clips.map((c) => c.id));
  useEditor.getState().setSelection(useEditor.getState().selection.filter((id) => !gone.has(id)));
}

/** Set a plain clip field on several clips (one undo step). */
export function setClipField(ids: Id[], path: string, value: unknown, label: string): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  batch(label, () => {
    for (const c of clips) docStore.execute(setProperty(c.id, path, value, label));
  });
}

export function toggleReverse(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  const on = !(clips[0].reverse === true);
  setClipField(clips.map((c) => c.id), 'reverse', on, on ? 'Reverse clip' : 'Play clip forwards');
}

export function setLoop(ids: Id[] | undefined, loop: ClipLoop): void {
  setClipField(targetClips(ids).map((c) => c.id), 'loop', loop, 'Clip loop');
}

export function setMode(ids: Id[] | undefined, mode: ClipMode): void {
  setClipField(targetClips(ids).map((c) => c.id), 'mode', mode, mode === 'render' ? 'Render clip separately' : 'Clip in the scene');
}

/** Speed in % (100 = normal). The direction stays; a negative value flips it. Keeps the source span. */
export function setSpeedPercent(ids: Id[] | undefined, pct: number): void {
  if (!Number.isFinite(pct) || pct === 0) return note('Speed must be a number other than 0');
  const clips = targetClips(ids);
  batch('Clip speed', () => {
    for (const c of clips) run(setClipSpeed(c.id, (Math.sign(c.speed) || 1) * (pct / 100)));
  });
}

export function promptSpeed(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  const cur = Math.round(Math.abs(clips[0].speed) * 1000) / 10;
  const v = window.prompt('Clip speed in % (100 = normal, 200 = twice as fast, 50 = half; a negative value plays it the other way)', String(cur));
  if (v === null || v.trim() === '') return;
  setSpeedPercent(clips.map((c) => c.id), Number(v));
}

/** Freeze the clips on the comp frame they show at the playhead (or unfreeze frozen ones). */
export function toggleFreezeHere(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  const f = frame();
  const unfreeze = clips.every((c) => c.freeze === true);
  batch(unfreeze ? 'Unfreeze clip' : 'Freeze frame', () => {
    for (const c of clips) {
      if (unfreeze) docStore.execute(setProperty(c.id, 'freeze', false, 'Unfreeze clip'));
      else {
        const inner = Math.floor(innerTimeAt(c, Math.max(c.start, Math.min(clipEnd(c) - 1, f))));
        docStore.execute(setProperty(c.id, 'freezeFrame', inner, 'Freeze frame'));
        docStore.execute(setProperty(c.id, 'freeze', true, 'Freeze frame'));
      }
    }
  });
}

export function toggleRemap(ids?: Id[]): void {
  const clips = targetClips(ids);
  if (!clips.length) return;
  const on = !(clips[0].remap === true);
  batch(on ? 'Time remap on' : 'Time remap off', () => {
    for (const c of clips) run(setClipRemap(c.id, on));
  });
}

/** Show another comp in a clip (refused when it would loop). */
export function changeClipComp(clipId: Id, compId: Id): void {
  const why = placeRefusal(compId);
  if (why) return note(`Can't show it: ${why}`);
  run(
    compEdit('Clip comp', (d) => {
      const hit = findClip(d, clipId);
      if (!hit) throw new CompOpError('No such clip');
      hit.layer.clips[hit.index] = { ...hit.clip, comp: compId };
    }),
  );
}

/** Inspector timing fields: start (moves, never onto another clip), length (trims the end), source in (slip). */
export function setClipTiming(clipId: Id, field: 'start' | 'length' | 'srcIn', value: number): void {
  const hit = findClip(doc(), clipId);
  if (!hit || !Number.isFinite(value)) return;
  const c = hit.clip;
  if (field === 'start') {
    const s = nearestFreeStart(hit.layer, Math.round(value), c.length, c.id);
    if (s === undefined) return note('No room for the clip there');
    if (s !== c.start) run(moveClip(clipId, s));
  } else if (field === 'length') run(trimClip(clipId, 'end', c.start + Math.max(1, Math.round(value))));
  else
    run(
      compEdit('Clip source in', (d) => {
        const h = findClip(d, clipId);
        if (h) h.layer.clips[h.index] = { ...h.clip, srcIn: value };
      }, `srcIn:${clipId}`),
    );
}

// ---------------------------------------------------------------- clip clipboard

/** Copy (or cut) clips with their keys. */
export function copyClips(cut = false, ids?: Id[]): number {
  const clips = targetClips(ids).sort((a, b) => a.start - b.start);
  if (!clips.length) return 0;
  const set = new Set(clips.map((c) => c.id));
  const tracks = doc().tracks.filter((t) => set.has(t.target));
  useCompsUi.setState({ clipboard: { clips: JSON.parse(JSON.stringify(clips)) as Clip[], tracks: JSON.parse(JSON.stringify(tracks)) as Track[] } });
  if (cut) deleteClipsUi(clips.map((c) => c.id));
  note(`${cut ? 'Cut' : 'Copied'} ${clips.length} clip${clips.length === 1 ? '' : 's'}`);
  return clips.length;
}

/**
 * Paste copied clips at the playhead (the first one starts there, the rest keep their spacing): onto the
 * active layer when it is a comp layer with room, else onto new comp layers above it. Keys come along.
 */
export function pasteClips(at: number = frame(), layerId: Id | undefined = activeLayerId()): void {
  const cb = useCompsUi.getState().clipboard;
  if (!cb?.clips.length) return;
  const d = doc();
  const ok = cb.clips.filter((c) => !placeRefusal(c.comp, d));
  if (ok.length < cb.clips.length) note(`Skipped ${cb.clips.length - ok.length} clip(s) that would put a comp inside itself`);
  if (!ok.length) return;
  const dt = at - cb.clips[0].start;
  const cmd = compEdit<Id[]>('Paste clips', (doc2) => {
    const made: Id[] = [];
    let target = layerId;
    for (const src of ok) {
      const { id: _id, start, length, ...fields } = JSON.parse(JSON.stringify(src)) as Clip;
      void _id;
      const r = addClipOp(doc2, { comp: src.comp, start: Math.max(0, start + dt), length, layerId: target, fields });
      target = r.layerId; // the next clip goes on the same layer when there is room
      made.push(r.clip.id);
      for (const tr of cb.tracks.filter((t) => t.target === src.id)) {
        const c = JSON.parse(JSON.stringify(tr)) as Track;
        c.id = newId('tr');
        c.target = r.clip.id;
        for (const k of c.keys) {
          k.t += r.clip.start - start;
          if (k.id) k.id = newId('ky');
        }
        doc2.tracks.push(c);
      }
    }
    return made;
  });
  if (run(cmd) && cmd.result) useEditor.getState().setSelection(cmd.result);
}

// ---------------------------------------------------------------- precompose

/** Layers a precompose would move: layers selected (outliner) / in the timeline's cell selection, else the active layer. */
export function layersToPrecompose(): Id[] {
  const d = doc();
  const ids = new Set(d.layers.map((l) => l.id));
  const fromSel = useEditor.getState().selection.filter((id) => ids.has(id));
  if (fromSel.length) return fromSel;
  const cells = useFrames.getState().selection?.layerIds.filter((id) => ids.has(id)) ?? [];
  if (cells.length) return cells;
  const a = activeLayerId();
  return a ? [a] : [];
}

/**
 * Short notes on what a precompose of these layers would not carry over (docs ARCHITECTURE "Comps and clips",
 * Precompose): only the ones that apply.
 */
export function precomposeNotes(d: PDDocument, layerIds: Id[]): string[] {
  const pick = new Set(layerIds);
  const moved = d.layers.filter((l) => pick.has(l.id));
  const out: string[] = [];
  const idx = d.layers.map((l, i) => (pick.has(l.id) ? i : -1)).filter((i) => i >= 0);
  if (idx.length > 1 && idx[idx.length - 1] - idx[0] + 1 !== idx.length) out.push('The layers are not next to each other: the layers between them will end up above or below the new comp.');
  const strokeIds = new Set(moved.flatMap((l) => l.drawings.flatMap((dr) => dr.strokes)));
  const movedIds = new Set<Id>([...strokeIds, ...layerIds]);
  const forces = d.nodes.filter((n) => n.type === 'force');
  if (forces.some((n) => referencedIds(n, movedIds).size)) out.push('Forces attached to these layers or their strokes stay here.');
  const fills = d.strokes.filter(isFill);
  const split = (f: (typeof fills)[number]) => (strokeIds.has(f.id) ? f.fill.boundaries.some((b) => !strokeIds.has(b)) : f.fill.boundaries.some((b) => strokeIds.has(b)));
  if (fills.some(split)) out.push('Some fills and their outlines end up in different comps.');
  const ao = Array.isArray(d.animateOn) ? d.animateOn : [];
  if (ao.some((r) => referencedIds(r, strokeIds).size)) out.push('Animate On setups stay here (re-run Animate On inside the comp).');
  const sets = Array.isArray(d.selectionSets) ? d.selectionSets : [];
  if (sets.some((s) => referencedIds(s, movedIds).size)) out.push('Selection sets are not carried over.');
  const audio = Array.isArray(d.settings.audio) && (d.settings.audio as unknown[]).length > 0;
  const markers = Array.isArray(d.settings.markers) && (d.settings.markers as unknown[]).length > 0;
  if (audio || markers) out.push(`${audio && markers ? 'Audio and markers stay' : audio ? 'Audio stays' : 'Markers stay'} in this comp.`);
  return out;
}

export function precomposeLayers(layerIds: Id[], name: string, mode: ClipMode): void {
  const cmd = precompose(layerIds, { name: name.trim() || undefined, mode });
  if (!run(cmd) || !cmd.result) return;
  useEditor.setState({ activeLayerId: cmd.result.layerId });
  useEditor.getState().setSelection([cmd.result.clip.id]);
  useFrames.getState().setSelection(null);
  useCompsUi.setState({ selectedComp: cmd.result.comp.id });
  note(`Precomposed into "${cmd.result.comp.name}" (double-click the clip to open it)`);
}

// ---------------------------------------------------------------- misc queries

/** Is the active layer a comp layer (no drawing there)? */
export function activeIsCompLayer(): CompLayer | undefined {
  const l = doc().layers.find((x) => x.id === activeLayerId());
  return isCompLayer(l) ? l : undefined;
}
