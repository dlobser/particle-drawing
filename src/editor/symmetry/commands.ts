/** Symmetry commands on the selection: Symmetrize, Make real, Remove, New frame. */
import { mat4 } from 'gl-matrix';
import {
  addItem, clone, CompositeCommand, createNode, findById, type Command, type Id, type SceneNode, type Stroke,
} from '../../core';
import { symmetryCopies, symmetryStack, type SymmetryEffect } from '../../engine/modifiers/symmetry.mod';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore } from '../state/session';
import { insertStrokesAfter, replaceStrokes, setFieldOn } from '../edit/commands';
import { sceneNow } from '../edit/view';
import { realCopies, symmetrizeStroke, type SymmetrizeOptions } from './symOps';

const sel = () => useEditor.getState().selection;
const strokeOf = (id: Id) => findById<Stroke>(docStore.doc, id);
const nodeOf = (id: Id) => docStore.doc.nodes.find((n) => n.id === id);

function frames(s: Stroke, e: SymmetryEffect) {
  const { scene, models } = sceneNow();
  const surface = scene.strokeParentWorld(s) ?? mat4.create();
  const model = models.get(s.id) ?? surface;
  const frame = (e.frame && scene.worldMatrices.get(e.frame)) || surface;
  return { model, surface, frame };
}

export function selectedStrokeIds(): Id[] {
  return sel().filter((id) => !!strokeOf(id));
}
export function selectedGroupIds(): Id[] {
  return sel().filter((id) => nodeOf(id)?.type === 'group');
}

/** Add `effect` to the selected strokes (with optional cut + weld) and selected groups. */
export function symmetrize(effect: SymmetryEffect, o: SymmetrizeOptions) {
  const cmds: Command[] = [];
  const addTo: Id[] = [];
  const newSel: Id[] = [];
  for (const id of selectedStrokeIds()) {
    const s = strokeOf(id)!;
    if ((effect.type === 'mirror' && (o.side !== 'all' || o.weld)) || (effect.type === 'radial' && o.wedge)) {
      const { model, frame } = frames(s, effect);
      const r = symmetrizeStroke(s, effect, model, frame, o);
      if (!r.strokes.length) continue;
      const [first, ...rest] = r.strokes;
      if (first !== s) cmds.push(replaceStrokes([{ ...first, id: s.id }], 'Symmetrize'));
      if (rest.length) cmds.push(insertStrokesAfter(s.id, rest, 'Symmetrize'));
      for (const k of [{ ...first, id: s.id }, ...rest]) {
        newSel.push(k.id);
        if (!r.welded.has(k.id)) addTo.push(k.id);
      }
    } else {
      addTo.push(id);
      newSel.push(id);
    }
  }
  const groups = selectedGroupIds();
  for (const id of [...addTo, ...groups]) {
    const cur = ((strokeOf(id) ?? nodeOf(id)) as { symmetry?: SymmetryEffect[] } | undefined)?.symmetry ?? [];
    cmds.push(setFieldOn([id], 'symmetry', [...cur, clone(effect)], 'Symmetrize'));
  }
  if (!cmds.length) return;
  docStore.execute(new CompositeCommand('Symmetrize', cmds));
  useEditor.getState().setSelection([...newSel, ...groups]);
}

/** Turn the selected strokes' own copies into independent strokes in a new group. */
export function makeReal() {
  const cmds: Command[] = [];
  const created: Id[] = [];
  for (const id of selectedStrokeIds()) {
    const s = strokeOf(id)!;
    const own = (s.symmetry as SymmetryEffect[] | undefined) ?? [];
    if (!own.length) continue;
    const { scene } = sceneNow();
    const { model, surface } = frames(s, own[0]);
    const copies = symmetryCopies(own, model, surface, (f) => scene.worldMatrices.get(f));
    const seeds = own.some((e) => e.variation?.seed);
    const real = realCopies(s, copies, seeds);
    const group = createNode<SceneNode>('group', { name: 'Symmetry copies', parent: (s.group as Id | undefined) ?? null });
    cmds.push(addItem('nodes', group, undefined, 'Make real'));
    cmds.push(setFieldOn([s.id], 'symmetry', undefined, 'Make real'));
    for (const r of real) r.group = group.id;
    cmds.push(setFieldOn([s.id], 'group', group.id, 'Make real'));
    cmds.push(insertStrokesAfter(s.id, real, 'Make real'));
    created.push(...real.map((r) => r.id));
  }
  if (!cmds.length) return;
  docStore.execute(new CompositeCommand('Make symmetry real', cmds));
  useEditor.getState().setSelection([...selectedStrokeIds(), ...created]);
}

/** Remove symmetry from the selected strokes and groups (the originals stay). */
export function removeSymmetry() {
  const ids = [...selectedStrokeIds(), ...selectedGroupIds()];
  if (ids.length) docStore.execute(setFieldOn(ids, 'symmetry', undefined, 'Remove symmetry'));
}

/** Replace a whole stack on one object (panel edits). */
export function setStack(id: Id, stack: SymmetryEffect[], label = 'Edit symmetry') {
  docStore.execute(setFieldOn([id], 'symmetry', stack.length ? stack : undefined, label));
}

/** A symmetry frame node at the centre of the active surface. */
export function newFrame(): Id {
  const frame = createNode<SceneNode>('symmetryFrame', { name: 'Symmetry Frame', parent: activeSurfaceId() ?? null });
  docStore.execute(addItem('nodes', frame, undefined, 'New symmetry frame'));
  return frame.id;
}

/** Total instances (original included) for a stroke, all stack levels. */
export function totalCopies(s: Stroke): number {
  const st = symmetryStack(s, (id) => nodeOf(id));
  let n = 1;
  for (const e of st) {
    if (e.enabled === false) continue;
    n *= e.type === 'mirror' ? ((e.across ?? 'x') === 'xy' ? 4 : 2) : Math.max(1, Math.min(128, Math.floor(e.count ?? 6)));
  }
  return n;
}
