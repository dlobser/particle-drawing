/** Outliner commands: visibility, lock, solo, colour tags, regroup / reparent, groups, sets, isolate. */
import {
  addItem, clone, CompositeCommand, createNode, findById, mutate, type Command, type Id, type PDDocument, type SceneNode, type Stroke,
} from '../../core';
import { setFieldOn } from '../edit/commands';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { setParent, setStrokeGroup } from '../viewport3d/sceneCommands';
import { strokesInGroup, wouldCycle } from './model';

export const TAG_COLORS = ['', '#e8473f', '#f39c32', '#f2d03b', '#5fcf3a', '#39b8d4', '#3f7ff0', '#a55ee0'];

const obj = (id: Id) => findById<Record<string, unknown>>(docStore.doc, id);

export function rename(id: Id, name: string) {
  if (!obj(id)) return;
  docStore.execute(setFieldOn([id], 'name', name || undefined, 'Rename'));
}

/** Toggle visibility; a group hides/shows its strokes too. */
export function toggleVisible(id: Id) {
  const o = obj(id);
  if (!o) return;
  const next = o.visible === false;
  const ids = [id];
  if ((o as { type?: string }).type === 'group') ids.push(...strokesInGroup(docStore.doc, id));
  docStore.execute(setFieldOn(ids, 'visible', next ? undefined : false, next ? 'Show' : 'Hide'));
  if (!next) {
    // hidden layers keep visible: false (layers use a required boolean)
  }
}

export function toggleLayerVisible(id: Id) {
  const l = docStore.doc.layers.find((x) => x.id === id);
  if (l) docStore.execute(setFieldOn([id], 'visible', !l.visible, l.visible ? 'Hide layer' : 'Show layer'));
}

export function toggleLock(id: Id) {
  const o = obj(id);
  if (!o) return;
  docStore.execute(setFieldOn([id], 'locked', o.locked ? undefined : true, o.locked ? 'Unlock' : 'Lock'));
}

export function cycleTag(id: Id) {
  const o = obj(id);
  if (!o) return;
  const i = TAG_COLORS.indexOf((o.tag as string | undefined) ?? '');
  const next = TAG_COLORS[(i + 1) % TAG_COLORS.length];
  docStore.execute(setFieldOn([id], 'tag', next || undefined, 'Colour tag'));
}

/** Solo a layer: hide the others (remembered on the doc so un-solo restores them). */
export function toggleSolo(layerId: Id) {
  const doc = docStore.doc;
  const solo = doc.solo as { layer: Id; hidden: Id[] } | undefined;
  const cmds: Command[] = [];
  if (solo) {
    cmds.push(setFieldOn(solo.hidden, 'visible', true, 'Solo'));
    cmds.push(docField('solo', undefined));
  }
  if (!solo || solo.layer !== layerId) {
    const hide = doc.layers.filter((l) => l.id !== layerId && l.visible).map((l) => l.id);
    cmds.push(setFieldOn(hide, 'visible', false, 'Solo'));
    cmds.push(docField('solo', { layer: layerId, hidden: hide }));
  }
  docStore.execute(new CompositeCommand('Solo layer', cmds));
}

/** Set a top-level document field (undoable). */
export function docField(field: string, value: unknown): Command {
  let before: unknown;
  let had = false;
  return mutate(
    `Set ${field}`,
    { ids: [] },
    (d: PDDocument) => {
      had = field in d;
      before = clone(d[field]);
      if (value === undefined) delete d[field];
      else d[field] = clone(value);
    },
    (d: PDDocument) => {
      if (had) d[field] = clone(before);
      else delete d[field];
    },
  );
}

/** Move strokes into a group (null = out of any group), keeping them where they are on screen. */
export function setGroup(strokeIds: Id[], groupId: Id | null) {
  const ids = strokeIds.filter((id) => docStore.doc.strokes.some((s) => s.id === id));
  if (ids.length) setStrokeGroup(ids, groupId, true);
}

/** Reparent a node keeping its world position (cycles refused). */
export function reparent(nodeId: Id, parent: Id | null) {
  if (wouldCycle(docStore.doc, nodeId, parent)) return;
  setParent([nodeId], parent, true);
}

/** Move a stroke to another drawing (end of its list). */
export function moveToDrawing(strokeId: Id, layerId: Id, drawingId: Id) {
  const doc = docStore.doc;
  let from: { d: { strokes: Id[] }; i: number } | null = null;
  for (const l of doc.layers) for (const d of l.drawings) {
    const i = d.strokes.indexOf(strokeId);
    if (i >= 0) from = { d, i };
  }
  const to = doc.layers.find((l) => l.id === layerId)?.drawings.find((d) => d.id === drawingId);
  if (!to || !from || from.d === to) return;
  const f = from;
  docStore.execute(
    mutate('Move to drawing', { ids: [strokeId, layerId] }, () => {
      f.d.strokes.splice(f.i, 1);
      to.strokes.push(strokeId);
    }, () => {
      to.strokes.splice(to.strokes.lastIndexOf(strokeId), 1);
      f.d.strokes.splice(f.i, 0, strokeId);
    }),
  );
}

/** New group from the selected strokes (and groups, which are reparented under it). */
export function groupSelection(name = 'Group') {
  const sel = useEditor.getState().selection;
  const strokes = sel.filter((id) => docStore.doc.strokes.some((s) => s.id === id));
  const groups = sel.filter((id) => docStore.doc.nodes.some((n) => n.id === id && n.type === 'group'));
  const firstStroke = strokes.length ? findById<Stroke>(docStore.doc, strokes[0]) : undefined;
  const parent = (firstStroke?.group as Id | undefined) ?? null;
  const g = createNode<SceneNode>('group', { name, parent });
  docStore.beginGesture('Group');
  docStore.execute(addItem('nodes', g, undefined, 'Group'));
  // keep world: strokes coming from other groups (or none) do not move when they join
  if (strokes.length) setStrokeGroup(strokes, g.id, true, true);
  const nodes = groups.filter((id) => !wouldCycle(docStore.doc, id, g.id));
  if (nodes.length) setParent(nodes, g.id, true);
  docStore.endGesture();
  useEditor.getState().setSelection([g.id]);
  return g.id;
}

// ---------------------------------------------------------------------------- selection sets

export interface SelectionSet {
  name: string;
  ids: Id[];
}

export const selectionSets = (): SelectionSet[] => (docStore.doc.selectionSets as SelectionSet[] | undefined) ?? [];

export function saveSelectionSet(name: string) {
  const ids = useEditor.getState().selection;
  if (!ids.length) return;
  const sets = selectionSets().filter((s) => s.name !== name);
  docStore.execute(docField('selectionSets', [...sets, { name, ids: [...ids] }]));
}

export function recallSelectionSet(name: string) {
  const s = selectionSets().find((x) => x.name === name);
  if (s) useEditor.getState().setSelection(s.ids.filter((id) => !!findById(docStore.doc, id)));
}

export function deleteSelectionSet(name: string) {
  const sets = selectionSets().filter((s) => s.name !== name);
  docStore.execute(docField('selectionSets', sets.length ? sets : undefined));
}

// ---------------------------------------------------------------------------- isolate

export const isolated = () => !!docStore.doc.isolation;

/** Hide every stroke not selected (temporarily); run again to restore. */
export function toggleIsolate() {
  const doc = docStore.doc;
  const iso = doc.isolation as { hidden: Id[] } | undefined;
  if (iso) {
    docStore.execute(new CompositeCommand('Show all (end isolate)', [setFieldOn(iso.hidden, 'visible', undefined, 'Isolate'), docField('isolation', undefined)]));
    return;
  }
  const sel = new Set(useEditor.getState().selection);
  for (const id of [...sel]) if (doc.nodes.some((n) => n.id === id && n.type === 'group')) strokesInGroup(doc, id).forEach((s) => sel.add(s));
  if (!sel.size) return;
  const hide = doc.strokes.filter((s) => !sel.has(s.id) && s.visible !== false).map((s) => s.id);
  docStore.execute(new CompositeCommand('Isolate selection', [setFieldOn(hide, 'visible', false, 'Isolate'), docField('isolation', { hidden: hide })]));
}
