/** Operations on the current selection, shared by the Edit panel and the menu/shortcut actions. */
import { CompositeCommand, findById, newId, type Command, type Id, type Stroke } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { deleteStrokes, insertStrokesAfter, replaceStrokes } from './commands';
import { commitStrokeEdits, refuseIfShapeKeyed, viewStroke } from '../shapekeys/shapeKeys';
import { useEditState } from './editState';
import {
  convertStroke, cutStroke, deletePoints, insertPointAt, joinStrokes, pointArcPositions, pointCount, resampleStroke,
  reverseStroke, setClosed, setPointType, type CurveKind, type PointType, type ResampleParams,
} from './ops';

/** Strokes as shown at the current frame (shape keys evaluated); edits go through commitStrokeEdits. */
const strokeOf = (id: Id) => {
  const s = findById<Stroke>(docStore.doc, id);
  return s ? viewStroke(s) : undefined;
};
/** Selected strokes with curves to edit (fills have none: their outlines are edited instead, core/fill.ts). */
export const selectedStrokes = (): Stroke[] =>
  useEditor.getState().selection.map(strokeOf).filter((s): s is Stroke => !!s && !!s.curve && s.kind !== 'fill');

function msg(m: string) {
  useEditor.setState({ message: m });
}

export function toggleLevel() {
  const es = useEditState.getState();
  es.setLevel(es.level === 'stroke' ? 'point' : 'stroke');
  if (useEditor.getState().toolId !== 'edit') useEditor.getState().setTool('edit');
  requestRender();
}

/** Selected points per stroke; at stroke level every point of each selected stroke. */
function pointsOf(s: Stroke): number[] {
  const es = useEditState.getState();
  return es.level === 'point' ? (es.points[s.id] ?? []) : [...Array(pointCount(s)).keys()];
}

export function deleteSelectedPoints(): boolean {
  const es = useEditState.getState();
  if (es.level !== 'point') return false;
  const cmds: Command[] = [];
  const gone: Id[] = [];
  for (const s of selectedStrokes()) {
    const sel = es.points[s.id];
    if (!sel?.length) continue;
    const next = deletePoints(s, new Set(sel));
    if (next) cmds.push(commitStrokeEdits([next], 'Delete points'));
    else gone.push(s.id);
  }
  if (gone.length) cmds.push(deleteStrokes(gone, 'Delete points'));
  if (!cmds.length) return false;
  docStore.execute(new CompositeCommand('Delete points', cmds));
  es.setPoints({});
  return true;
}

/** Insert a point after each selected point (midway to the next), or at the middle of each stroke. */
export function insertPoints() {
  const next: Stroke[] = [];
  for (const s of selectedStrokes()) {
    const arcs = pointArcPositions(s);
    const sel = useEditState.getState().points[s.id] ?? [];
    const us = sel.length
      ? sel.map((i) => (arcs[i] + (arcs[i + 1] ?? (s.curve.closed ? 1 : arcs[i]))) / 2).filter((u, k) => u > arcs[sel[k]] + 1e-4)
      : [0.5];
    let cur = s;
    for (const u of us.sort((a, b) => b - a)) cur = insertPointAt(cur, u);
    if (cur !== s) next.push(cur);
  }
  if (next.length) docStore.execute(commitStrokeEdits(next, 'Insert point'));
}

export function setTypeSelected(type: PointType) {
  const next = selectedStrokes()
    .filter((s) => s.curve.type === 'bezier')
    .map((s) => setPointType(s, pointsOf(s), type));
  if (next.length) docStore.execute(commitStrokeEdits(next, type === 'corner' ? 'Break handles' : type === 'smooth' ? 'Rejoin handles' : 'Symmetric handles'));
}

/** Cut each selected stroke at its selected point(s). */
export function cutAtSelection() {
  if (refuseIfShapeKeyed(selectedStrokes().map((s) => s.id), 'Cut')) return;
  const cmds: Command[] = [];
  const newSel: Id[] = [];
  for (const s of selectedStrokes()) {
    const sel = useEditState.getState().points[s.id] ?? [];
    const arcs = pointArcPositions(s);
    const us = sel.map((i) => arcs[i]).filter((u) => u > 0.001 && u < 0.999).sort((a, b) => a - b);
    if (!us.length) continue;
    let rest = s, from = 0;
    const made: Stroke[] = [];
    for (const u of us) {
      const parts = cutStroke(rest, (u - from) / (1 - from));
      if (!parts) continue;
      if (parts.length === 1) {
        rest = parts[0];
        continue;
      }
      made.push(parts[0]);
      rest = { ...parts[1], id: newId('k') };
      from = u;
    }
    made.push(rest);
    const [first, ...others] = made;
    cmds.push(replaceStrokes([{ ...first, id: s.id }], 'Cut stroke'));
    if (others.length) cmds.push(insertStrokesAfter(s.id, others, 'Cut stroke'));
    newSel.push(s.id, ...others.map((o) => o.id));
  }
  if (!cmds.length) return msg('Select a point to cut at (point level).');
  docStore.execute(new CompositeCommand('Cut stroke', cmds));
  useEditor.getState().setSelection(newSel);
  useEditState.getState().setPoints({});
}

export function joinSelected() {
  const ss = selectedStrokes();
  if (ss.length < 2) return msg('Select two or more strokes to join.');
  if (refuseIfShapeKeyed(ss.map((s) => s.id), 'Join')) return;
  let joined = ss[0];
  for (const s of ss.slice(1)) joined = joinStrokes(joined, s);
  docStore.execute(new CompositeCommand('Join strokes', [replaceStrokes([joined], 'Join strokes'), deleteStrokes(ss.slice(1).map((s) => s.id), 'Join strokes')]));
  useEditor.getState().setSelection([joined.id]);
  useEditState.getState().setPoints({});
}

export function setClosedSelected(closed: boolean) {
  const next = selectedStrokes().map((s) => setClosed(s, closed)).filter((s, i) => s !== selectedStrokes()[i]);
  if (next.length) docStore.execute(commitStrokeEdits(next, closed ? 'Close stroke' : 'Open stroke'));
  useEditState.getState().setPoints({});
}

export function reverseSelected() {
  const next = selectedStrokes().map(reverseStroke);
  if (next.length) docStore.execute(commitStrokeEdits(next, 'Reverse direction'));
  useEditState.getState().setPoints({});
}

export function convertSelected(kind: CurveKind, degree?: number) {
  const next = selectedStrokes().map((s) => convertStroke(s, kind, { degree }));
  if (next.length) docStore.execute(commitStrokeEdits(next, kind === 'bezier' ? 'Convert to Bezier' : 'Convert to NURBS'));
  useEditState.getState().setPoints({});
}

// ---------------------------------------------------------------------------- point selection

function mapPoints(fn: (s: Stroke, sel: Set<number>, n: number) => Set<number>) {
  const es = useEditState.getState();
  const next: Record<Id, number[]> = {};
  for (const s of selectedStrokes()) {
    const n = pointCount(s);
    next[s.id] = [...fn(s, new Set(es.points[s.id] ?? []), n)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
  }
  es.setPoints(next);
  if (es.level !== 'point') es.setLevel('point');
  requestRender();
}

export const selectAllPoints = () => mapPoints((_s, _sel, n) => new Set([...Array(n).keys()]));
export const invertPoints = () => mapPoints((_s, sel, n) => new Set([...Array(n).keys()].filter((i) => !sel.has(i))));
export const growPoints = () =>
  mapPoints((s, sel, n) => {
    const out = new Set(sel);
    for (const i of sel) {
      out.add(s.curve.closed ? (i + 1) % n : i + 1);
      out.add(s.curve.closed ? (i - 1 + n) % n : i - 1);
    }
    return out;
  });
export const shrinkPoints = () =>
  mapPoints((s, sel, n) => {
    const out = new Set<number>();
    for (const i of sel) {
      const a = s.curve.closed ? (i + 1) % n : i + 1, b = s.curve.closed ? (i - 1 + n) % n : i - 1;
      if ((sel.has(a) || a >= n) && (sel.has(b) || b < 0)) out.add(i);
    }
    return out;
  });
export const everyNth = (nth: number) => mapPoints((_s, _sel, n) => new Set([...Array(n).keys()].filter((i) => i % Math.max(1, nth) === 0)));

// ---------------------------------------------------------------------------- resample session

/** Start a live preview on the selected strokes (one gesture until Apply / Cancel). */
export function resampleBegin() {
  const ss = selectedStrokes();
  if (!ss.length) return msg('Select strokes to resample.');
  const es = useEditState.getState();
  if (es.resample.active) resampleCancel();
  const originals = Object.fromEntries(ss.map((s) => [s.id, s]));
  es.patch({ resample: { ...es.resample, active: true, originals, results: {} } });
  docStore.beginGesture('Resample');
  resampleUpdate(es.resample.params);
}

export function resampleUpdate(params: ResampleParams) {
  const es = useEditState.getState();
  const r = es.resample;
  if (!r.active) {
    es.patch({ resample: { ...r, params } });
    return;
  }
  // undo the previous preview, then apply the new one, inside the same gesture
  docStore.cancelGesture();
  docStore.beginGesture('Resample');
  const results: typeof r.results = {};
  const next: Stroke[] = [];
  for (const s of Object.values(r.originals)) {
    const o = resampleStroke(s, params);
    results[s.id] = o;
    next.push(o.stroke);
  }
  if (next.length) docStore.execute(commitStrokeEdits(next, 'Resample'));
  es.patch({ resample: { ...r, params, results } });
}

export function resampleApply() {
  const es = useEditState.getState();
  if (!es.resample.active) return;
  docStore.endGesture();
  es.patch({ resample: { ...es.resample, active: false, results: {}, originals: {} } });
  es.setPoints({});
}

export function resampleCancel() {
  const es = useEditState.getState();
  if (!es.resample.active) return;
  docStore.cancelGesture();
  es.patch({ resample: { ...es.resample, active: false, results: {}, originals: {} } });
}
