/**
 * The shared Maya-style manipulator (src/editor/gizmo) bound to the Edit tool's selection: selected
 * points (point level, with soft selection) or whole strokes (stroke level, baked into the points).
 * The gizmo sits at the selection centre, or at the pivot placed with D + click.
 */
import { identityTransform, type Id, type Stroke, type Transform } from '../../core';
import { findById } from '../../core';
import type { Vec3 } from '../../curves/vec3';
import { Gizmo, type GizmoView } from '../gizmo/Gizmo';
import { transformPoint, type M4 } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { commitStrokeEdits, viewStroke } from '../shapekeys/shapeKeys';
import { useEditState } from './editState';
import { editPoints, softWeights, transformPoints, transformStroke } from './ops';
import { localToWorld, modelOf, sceneNow, worldToLocal } from './view';

let virtual: Transform | null = null;
let originals: Stroke[] = [];
let whole = false;

const selectedStrokes = () =>
  useEditor
    .getState()
    .selection.map((id) => findById<Stroke>(docStore.doc, id))
    .filter((s): s is Stroke => !!s && !!s.curve)
    .map((s) => viewStroke(s));

/** World-space centre of what the Edit tool would transform (null = nothing selected). */
export function selectionCentre(): Vec3 | null {
  const es = useEditState.getState();
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const s of selectedStrokes()) {
    const m = modelOf(s);
    const pts = editPoints(s);
    const idx: number[] = es.level === 'point' ? (es.points[s.id] ?? []) : pts.map((_, i) => i);
    for (const i of idx) {
      if (!pts[i]) continue;
      const w = localToWorld(m, pts[i]);
      sx += w[0];
      sy += w[1];
      sz += w[2];
      n++;
    }
  }
  return n ? [sx / n, sy / n, sz / n] : null;
}

export const pointGizmo = new Gizmo({
  getTarget() {
    if (virtual) return { transform: virtual };
    const c = selectionCentre();
    if (!c) return null;
    const t = identityTransform();
    t.t = useEditState.getState().pivot ?? c;
    const first = selectedStrokes()[0];
    const surf = first ? sceneNow().scene.strokeParentWorld(first) : undefined;
    return { transform: t, surfaceWorld: surf };
  },
  begin(label) {
    const es = useEditState.getState();
    whole = es.level === 'stroke';
    // Snapshot, not references: commands mutate document strokes in place, so live references
    // would already hold the moved points on the next update and the drag would compound.
    originals = selectedStrokes().map((s) => structuredClone(s));
    const t = identityTransform();
    t.t = es.pivot ?? selectionCentre() ?? [0, 0, 0];
    virtual = t;
    docStore.beginGesture(whole ? `${label} strokes` : `${label} points`);
  },
  update(t, delta: M4) {
    virtual = t;
    const es = useEditState.getState();
    const next: Stroke[] = [];
    for (const s of originals) {
      const m = modelOf(s);
      const fn = (p: Vec3): Vec3 => worldToLocal(m, transformPoint(delta, localToWorld(m, p)));
      if (whole) next.push(transformStroke(s, fn));
      else {
        const sel = new Set(es.points[s.id] ?? []);
        if (sel.size) next.push(transformPoints(s, softWeights(s, sel, es.soft), fn));
      }
    }
    if (next.length) docStore.execute(commitStrokeEdits(next, whole ? 'Transform strokes' : 'Transform points'));
    // a moved pivot travels with the selection
    if (es.pivot) es.patch({ pivot: transformPoint(delta, virtual ? (originalPivot ?? es.pivot) : es.pivot) as Vec3 });
    requestRender();
  },
  end() {
    docStore.endGesture();
    virtual = null;
    originals = [];
    originalPivot = null;
  },
  cancel() {
    docStore.cancelGesture();
    virtual = null;
    originals = [];
    if (originalPivot) useEditState.getState().patch({ pivot: originalPivot });
    originalPivot = null;
    requestRender();
  },
});

let originalPivot: Vec3 | null = null;
useEditState.subscribe((s, prev) => {
  if (s.transformMode !== prev.transformMode) pointGizmo.mode = s.transformMode;
});

/** Start a gizmo drag if a handle is under the pointer. */
export function gizmoDown(px: number, py: number, view: GizmoView, e: PointerEvent): boolean {
  originalPivot = useEditState.getState().pivot;
  pointGizmo.mode = useEditState.getState().transformMode;
  return pointGizmo.pointerDown(px, py, view, { shift: e.shiftKey, snap: e.ctrlKey || e.metaKey, middle: e.button === 1 });
}

export type { Id };
