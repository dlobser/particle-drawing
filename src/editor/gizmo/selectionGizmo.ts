/**
 * The editor's shared manipulator bound to the selection (nodes, strokes and comp clips). The first selected
 * object drives the gizmo; every other selected object receives the same world-space delta.
 * Gizmo settings (space, size, snapping) live in `useGizmoSettings` so panels can show them.
 */
import { create } from 'zustand';
import { completeTransform, findClip, getProperty, setProperty, type Clip, type Command, type Id, type PropertyDef, type SceneNode, type Stroke, type Touched, type Transform } from '../../core';
import type { Vec3 } from '../../core/types';
import { worldToCanvas } from '../../engine/camera';
import { editKeyable } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { m4, m4inv, m4mul, composeTransform, matrixToTransform, type M4 } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine, requestRender } from '../state/session';
import { boxCentre, grabPoint, selectionBox, type BoundsItem } from './selectionBounds';
import { SetTransformsCommand } from './setTransforms';
import { currentScene } from '../viewport3d/sceneCache';
import { Gizmo, type AxisSpace, type GizmoMode, type GizmoTarget, type GizmoView } from './Gizmo';

export interface GizmoSettings {
  space: AxisSpace;
  sizePx: number;
  snapMove: number;
  snapRotate: number;
  snapScale: number;
  pivotEdit: boolean;
}

export const useGizmoSettings = create<GizmoSettings>()(() => ({
  space: 'object',
  sizePx: 110,
  snapMove: 10,
  snapRotate: 15,
  snapScale: 0.1,
  pivotEdit: false,
}));

/** A clip (core/comps) is placed by its transform: matrix = W(parent) x T x R x S x translate(-anchor), so the gizmo sits at T. */
type Transformable = { kind: 'node'; obj: SceneNode } | { kind: 'stroke'; obj: Stroke } | { kind: 'clip'; obj: Clip };

const boundsItems = (sel: Transformable[]): BoundsItem[] => sel.filter((t): t is BoundsItem => t.kind !== 'clip');

export function findTransformable(id: Id): Transformable | null {
  const d = docStore.doc;
  const n = d.nodes.find((x) => x.id === id);
  if (n) return { kind: 'node', obj: n };
  const s = d.strokes.find((x) => x.id === id);
  if (s) return { kind: 'stroke', obj: s };
  const c = findClip(d, id);
  if (c) return { kind: 'clip', obj: c.clip };
  return null;
}

/** Parent world matrix of a node or stroke in the current evaluated scene. */
export function parentWorldOf(t: Transformable): M4 {
  const scene = currentScene();
  if (t.kind === 'stroke') return scene.strokeParentWorld(t.obj) as M4;
  const pid = t.obj.parent;
  return pid ? ((scene.worldMatrices.get(pid) as M4 | undefined) ?? m4()) : m4();
}

/**
 * The transform as shown at the current frame (keys and pending edits applied). Strokes are read from
 * the evaluated stroke map (not the drawn list, which leaves out strokes of hidden drawings), so a keyed
 * stroke never falls back to its un-animated base.
 */
export function transformOf(t: Transformable): Transform {
  const scene = currentScene();
  const evaluated =
    t.kind === 'node'
      ? scene.nodes.get(t.obj.id)?.transform
      : t.kind === 'clip'
        ? scene.clips?.find((c) => c.clip.id === t.obj.id)?.clip.transform
        : (scene.strokeById?.get(t.obj.id) ?? scene.strokes.find((s) => s.stroke.id === t.obj.id)?.stroke)?.transform;
  return completeTransform(evaluated ?? t.obj.transform);
}

const animatedTransform = (id: Id) => docStore.doc.tracks.some((tr) => tr.target === id && tr.path.startsWith('transform.') && tr.keys.length > 0);

/**
 * Write manipulated transforms. Plain objects are written together in one merging command (one
 * change notification per pointer update, one undo step per drag). Keyed objects go through the
 * keying workflow (pending edit shown at once, or a key with Auto key) so the drag is not lost
 * under the animation.
 */
export function writeTransforms(list: { id: Id; t: Transform }[]) {
  const plain = list.filter((x) => !animatedTransform(x.id));
  if (plain.length === 1) docStore.execute(setProperty(plain[0].id, 'transform', plain[0].t, 'Transform'));
  else if (plain.length) docStore.execute(new SetTransformsCommand(plain, 'Transform'));
  for (const x of list) {
    if (plain.includes(x)) continue;
    // each part through the keying workflow: its key on a key frame, a key with Auto key, else pending;
    // parts that are not animated are plain edits (the whole transform when the object has none yet)
    for (const p of ['t', 'r', 's'] as const) {
      const path = `transform.${p}`;
      editKeyable(x.id, path, transformDef(x.id, path), [...x.t[p]], 'change', 'Transform');
    }
  }
}

/**
 * World point the manipulator sits on: the pivot of the first object when one is set, else the
 * bounding-box centre of the whole selection (strokes keep their points away from their origin,
 * usually at the surface origin, so the origin is not where the line is).
 */
export function selectionOrigin(sel: Transformable[], first: Transformable): Vec3 | undefined {
  const tf = first.obj.transform as (Transform & { pivot?: Vec3 }) | undefined;
  if (tf?.pivot || first.kind === 'clip') return undefined; // a clip turns around its anchor, which sits at its position
  // nodes other than groups keep their own origin when they are alone (cameras, surfaces, forces)
  if (sel.length === 1 && first.kind === 'node' && first.obj.type !== 'group') return undefined;
  const items = boundsItems(sel);
  if (!items.length) return undefined;
  const box = selectionBox(currentScene(), items, docStore.doc.strokes);
  return box ? boxCentre(box) : undefined;
}
/** Registered transform definition of a node or stroke (vec3: one track per component). */
const transformDef = (id: Id, path: string): PropertyDef =>
  getProperty(docStore.doc.nodes.some((n) => n.id === id) ? 'node' : findClip(docStore.doc, id) ? 'clip' : 'stroke', path) ?? ({ type: 'vec3', path, label: path } as unknown as PropertyDef);

/** Selected ids that can be transformed (locked nodes skipped). */
export function transformableSelection(): Transformable[] {
  return useEditor
    .getState()
    .selection.map(findTransformable)
    .filter((t): t is Transformable => !!t && !(t.kind === 'node' && t.obj.locked === true && t.obj.type !== 'camera'));
}

let others: { id: Id; start: Transform; parent: M4; startWorld: M4 }[] = [];

/**
 * Pending (not yet keyed) edits live in the key store, outside the document. A drag that changes
 * them records this command in its gesture so undo restores the pending state at pointer-down
 * (and redo the dragged one) in the same step as the rest of the drag.
 */
export class PendingEditsCommand implements Command {
  readonly label: string;
  constructor(
    private before: Map<string, unknown>,
    private after: Map<string, unknown>,
    private ids: Id[],
    private frame: number,
    label = 'Transform',
  ) {
    this.label = label;
  }
  private apply(m: Map<string, unknown>) {
    // pending edits belong to the frame they were made on (they are dropped when the frame changes)
    if (useEditor.getState().frame !== this.frame) return;
    useKeys.getState().set({ pending: m });
    requestRender();
  }
  do() {
    this.apply(this.after);
  }
  undo() {
    this.apply(this.before);
  }
  touched(): Touched {
    return { ids: this.ids };
  }
}

let pendingAtStart: Map<string, unknown> | null = null;

/**
 * World point of the selection under canvas pixel (px, py) (the point grabbed when a selected stroke
 * itself is dragged), null when nothing selected is drawn near it.
 */
export function selectionGrabPoint(px: number, py: number, view: GizmoView): Vec3 | null {
  const sel = transformableSelection().filter((t) => !isLockedCamera(t));
  if (!sel.length) return null;
  const tol = 40 * (globalThis.devicePixelRatio || 1);
  return grabPoint(currentScene(), boundsItems(sel), docStore.doc.strokes, (p) => worldToCanvas(p, view.vp, view.size), px, py, tol);
}

export const selectionGizmo = new Gizmo({
  getTarget(): GizmoTarget | null {
    const sel = transformableSelection();
    const first = sel.find((t) => !isLockedCamera(t));
    if (!first) return null;
    const parentWorld = parentWorldOf(first);
    const movable = sel.filter((t) => !isLockedCamera(t));
    return { transform: transformOf(first), parentWorld, surfaceWorld: first.kind === 'stroke' ? parentWorld : undefined, origin: selectionOrigin(movable, first) };
  },
  begin(label) {
    docStore.beginGesture(label);
    pendingAtStart = useKeys.getState().pending;
    const sel = transformableSelection().filter((t) => !isLockedCamera(t));
    others = sel.slice(1).map((t) => {
      const parent = parentWorldOf(t);
      const start = structuredClone(transformOf(t));
      return { id: t.obj.id, start, parent, startWorld: m4mul(parent, composeTransform(start)) };
    });
    // rigid drag: strokes keep their bakes, only the model matrix changes (no re-bake per move)
    getEngine()?.holdBakes?.(sel.filter((t) => t.kind === 'stroke').map((t) => t.obj.id));
  },
  update(t, delta) {
    const first = transformableSelection().find((x) => !isLockedCamera(x));
    if (!first) return;
    const list = [{ id: first.obj.id, t }];
    for (const o of others) {
      const w = m4mul(delta, o.startWorld);
      list.push({ id: o.id, t: matrixToTransform(m4mul(m4inv(o.parent), w), o.start) });
    }
    writeTransforms(list);
    requestRender();
  },
  end() {
    const before = pendingAtStart;
    const after = useKeys.getState().pending;
    if (before && after !== before) {
      const ids = transformableSelection().map((t) => t.obj.id);
      docStore.execute(new PendingEditsCommand(before, after, ids, useEditor.getState().frame));
    }
    pendingAtStart = null;
    docStore.endGesture();
    others = [];
    getEngine()?.holdBakes?.(null);
    requestRender();
  },
  cancel() {
    docStore.cancelGesture();
    // Escape: pending (not keyed) edits made by this drag go back to their pointer-down state too
    if (pendingAtStart && useKeys.getState().pending !== pendingAtStart) useKeys.getState().set({ pending: pendingAtStart });
    pendingAtStart = null;
    others = [];
    getEngine()?.holdBakes?.(null);
    requestRender();
  },
});

/** The render camera cannot be moved while its padlock is closed. */
let cameraLockCheck: (node: SceneNode) => boolean = () => false;
export function setCameraLockCheck(fn: (node: SceneNode) => boolean) {
  cameraLockCheck = fn;
}
function isLockedCamera(t: Transformable): boolean {
  return t.kind === 'node' && t.obj.type === 'camera' && cameraLockCheck(t.obj);
}

useGizmoSettings.subscribe((s) => {
  selectionGizmo.space = s.space;
  selectionGizmo.sizePx = s.sizePx;
  selectionGizmo.snap = { move: s.snapMove, rotate: s.snapRotate, scale: s.snapScale };
  selectionGizmo.pivotEdit = s.pivotEdit;
  requestRender();
});

export function setGizmoMode(mode: GizmoMode) {
  selectionGizmo.mode = mode;
  requestRender();
}
