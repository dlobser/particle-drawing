/**
 * The editor's shared manipulator bound to the selection (nodes and strokes). The first selected
 * object drives the gizmo; every other selected object receives the same world-space delta.
 * Gizmo settings (space, size, snapping) live in `useGizmoSettings` so panels can show them.
 */
import { create } from 'zustand';
import { identityTransform, setProperty, type Id, type PropertyDef, type SceneNode, type Stroke, type Transform } from '../../core';
import { editKeyable } from '../keys/keying';
import { m4, m4inv, m4mul, composeTransform, matrixToTransform, type M4 } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { Gizmo, type AxisSpace, type GizmoMode, type GizmoTarget } from './Gizmo';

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

type Transformable = { kind: 'node'; obj: SceneNode } | { kind: 'stroke'; obj: Stroke };

export function findTransformable(id: Id): Transformable | null {
  const d = docStore.doc;
  const n = d.nodes.find((x) => x.id === id);
  if (n) return { kind: 'node', obj: n };
  const s = d.strokes.find((x) => x.id === id);
  if (s) return { kind: 'stroke', obj: s };
  return null;
}

/** Parent world matrix of a node or stroke in the current evaluated scene. */
export function parentWorldOf(t: Transformable): M4 {
  const scene = currentScene();
  if (t.kind === 'stroke') return scene.strokeParentWorld(t.obj) as M4;
  const pid = t.obj.parent;
  return pid ? ((scene.worldMatrices.get(pid) as M4 | undefined) ?? m4()) : m4();
}

/** The transform as shown at the current frame (keys and pending edits applied). */
function transformOf(t: Transformable): Transform {
  const scene = currentScene();
  const evaluated = t.kind === 'node' ? scene.nodes.get(t.obj.id)?.transform : scene.strokes.find((s) => s.stroke.id === t.obj.id)?.stroke.transform;
  return ((evaluated ?? t.obj.transform) as Transform | undefined) ?? identityTransform();
}

const animatedTransform = (id: Id) => docStore.doc.tracks.some((tr) => tr.target === id && tr.path.startsWith('transform.') && tr.keys.length > 0);

/**
 * Write a manipulated transform. Keyed objects go through the keying workflow (pending edit shown
 * at once, or a key with Auto key) so the drag is not lost under the animation.
 */
function writeTransform(id: Id, t: Transform) {
  if (!animatedTransform(id)) {
    docStore.execute(setProperty(id, 'transform', t, 'Transform'));
    return;
  }
  for (const p of ['t', 'r', 's'] as const) editKeyable(id, `transform.${p}`, VEC3, [...t[p]], 'change', 'Transform');
}
const VEC3 = { type: 'vec3' } as unknown as PropertyDef;

/** Selected ids that can be transformed (locked nodes skipped). */
export function transformableSelection(): Transformable[] {
  return useEditor
    .getState()
    .selection.map(findTransformable)
    .filter((t): t is Transformable => !!t && !(t.kind === 'node' && t.obj.locked === true && t.obj.type !== 'camera'));
}

let others: { id: Id; start: Transform; parent: M4; startWorld: M4 }[] = [];

export const selectionGizmo = new Gizmo({
  getTarget(): GizmoTarget | null {
    const sel = transformableSelection();
    const first = sel.find((t) => !isLockedCamera(t));
    if (!first) return null;
    const parentWorld = parentWorldOf(first);
    return { transform: transformOf(first), parentWorld, surfaceWorld: first.kind === 'stroke' ? parentWorld : undefined };
  },
  begin(label) {
    docStore.beginGesture(label);
    const sel = transformableSelection().filter((t) => !isLockedCamera(t));
    others = sel.slice(1).map((t) => {
      const parent = parentWorldOf(t);
      const start = structuredClone(transformOf(t));
      return { id: t.obj.id, start, parent, startWorld: m4mul(parent, composeTransform(start)) };
    });
  },
  update(t, delta) {
    const first = transformableSelection().find((x) => !isLockedCamera(x));
    if (!first) return;
    writeTransform(first.obj.id, t);
    for (const o of others) {
      const w = m4mul(delta, o.startWorld);
      writeTransform(o.id, matrixToTransform(m4mul(m4inv(o.parent), w), o.start));
    }
    requestRender();
  },
  end() {
    docStore.endGesture();
    others = [];
  },
  cancel() {
    docStore.cancelGesture();
    others = [];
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
