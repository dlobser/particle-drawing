/**
 * Editor-level timeline operations: read the current frame, active layer and cell selection, run
 * the pure timeline edits through undoable TimelineCommands. Used by the Frames panel and actions.
 */
import { isCompLayer, mutate, newId, setProperty, SETTINGS_ID, type Drawing, type Id, type Layer, type PDDocument } from '../../core';
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';
import { useFrames, type CellSelection } from './framesState';
import * as T from './timeline';
import { timelineCommand } from './timelineCommand';

const doc = () => docStore.doc;
const frame = () => useEditor.getState().frame;
const setFrame = (f: number) => useEditor.getState().setFrame(Math.max(0, Math.min(doc().settings.frames - 1, f)));

export function exec(label: string, edit: (d: PDDocument) => void, mergeKey?: string) {
  docStore.execute(timelineCommand(label, edit, mergeKey));
}

const layerIn = (d: PDDocument, id: Id | undefined) => d.layers.find((l) => l.id === id);

export function activeLayer(): Layer | undefined {
  return layerIn(doc(), activeLayerId());
}

function note(message: string) {
  useEditor.setState({ message });
}

function editable(l: Layer | undefined): l is Layer {
  if (!l) return false;
  if (l.locked) {
    note(`Layer "${l.name}" is locked`);
    return false;
  }
  return true;
}

/**
 * Can drawings be made on this layer? Not when locked, not on a comp layer (it holds clips: core/comps). The
 * refusal is the status-strip message, as for a locked layer.
 */
function drawable(l: Layer | undefined): l is Layer {
  if (!editable(l)) return false;
  if (isCompLayer(l)) {
    note(`"${l.name}" is a comp layer: draw on a drawing layer, or double-click a clip to open its comp and draw there`);
    return false;
  }
  return true;
}

/** Drawing tools call this on pointer down: true (and the message) when the active layer cannot take strokes. */
export function refuseDrawingHere(): boolean {
  const l = activeLayer();
  return !!l && isCompLayer(l) && !drawable(l);
}

/** Selection, or the drawing at the playhead on the active layer. Layer ids, bottom-to-top. */
function targets(): CellSelection | null {
  const sel = useFrames.getState().selection;
  if (sel && sel.layerIds.length) return sel;
  const l = activeLayer();
  if (!l) return null;
  const d = T.drawingAtFrame(l, frame());
  return { layerIds: [l.id], from: d ? d.start : frame(), to: d ? d.start : frame() };
}

function forTargetLayers(label: string, fn: (d: PDDocument, l: Layer, from: number, to: number) => void) {
  const t = targets();
  if (!t) return;
  exec(label, (d) => {
    for (const id of t.layerIds) {
      const l = layerIn(d, id);
      if (l && !l.locked && !isCompLayer(l)) fn(d, l, t.from, t.to);
    }
  });
}

// ---------------------------------------------------------------- strokes go where?

/**
 * Called by the brush (inside its stroke gesture): the drawing a new stroke at `f` on `layerId` goes
 * into, creating or splitting one per the "draw on held" preference. Null if the layer is locked.
 */
/** Called before a new stroke gets its drawing (editor/tween: drawing on an in-between makes a key first). */
let drawOnTweenHook: ((layerId: Id, f: number) => Drawing | null) | null = null;
export function setDrawOnTweenHook(fn: typeof drawOnTweenHook) {
  drawOnTweenHook = fn;
}

export function ensureDrawingForStroke(layerId: Id, f: number): Drawing | null {
  const l = layerIn(doc(), layerId);
  if (!drawable(l)) return null;
  const hooked = drawOnTweenHook?.(layerId, f);
  if (hooked) return hooked;
  const cur = T.drawingAtFrame(l, f);
  const mode = useFrames.getState().drawOnHeld;
  if (cur && (cur.start === f || mode === 'add' || T.isPersistent(l))) return cur;
  let made: Id | null = null;
  const autoHold = useFrames.getState().autoHold;
  exec('New drawing', (d) => {
    made = T.ensureDrawingAt(layerIn(d, layerId)!, f, d.settings.frames, mode, autoHold).id;
  });
  return l.drawings.find((x) => x.id === made) ?? null;
}

// ---------------------------------------------------------------- drawings

export function newDrawingOp() {
  const l = activeLayer();
  if (!drawable(l)) return;
  let start = frame();
  const autoHold = useFrames.getState().autoHold;
  exec('New drawing', (d) => (start = T.newDrawing(layerIn(d, l.id)!, frame(), d.settings.frames, autoHold).start));
  setFrame(start);
}

export function duplicateDrawingOp() {
  const l = activeLayer();
  if (!drawable(l)) return;
  const cur = T.drawingAtFrame(l, frame());
  if (!cur) return;
  let start = frame();
  exec('Duplicate drawing', (d) => (start = T.duplicateDrawing(d, layerIn(d, l.id)!, cur).start));
  setFrame(start);
}

export function blankFrameOp() {
  const l = activeLayer();
  if (!drawable(l)) return;
  exec('Blank frame', (d) => T.blankFrame(layerIn(d, l.id)!, frame()));
}

export function deleteCellsOp(ripple: boolean) {
  forTargetLayers(ripple ? 'Delete cells (ripple)' : 'Delete cells', (d, l, from, to) => {
    T.deleteDrawings(d, l, new Set(T.drawingsInRange(l, from, to).map((x) => x.id)), ripple);
  });
  useFrames.getState().setSelection(null);
}

export function holdOp(delta: number) {
  forTargetLayers(delta > 0 ? 'Hold longer' : 'Hold shorter', (_d, l, from, to) => {
    for (const dr of T.drawingsInRange(l, from, to).reverse()) T.setHold(l, dr, dr.length + delta);
  });
}

export function setHoldDrag(layerId: Id, drawingId: Id, length: number) {
  exec('Change hold', (d) => {
    const l = layerIn(d, layerId);
    const dr = l?.drawings.find((x) => x.id === drawingId);
    if (l && dr) T.setHold(l, dr, length);
  }, `hold:${drawingId}`);
}

export function onNOp(n: number) {
  forTargetLayers(`On ${['', 'ones', 'twos', 'threes', 'fours'][n] ?? n}`, (_d, l, from, to) => T.setOnN(l, from, to, n));
}

export function reverseOp() {
  forTargetLayers('Reverse cells', (_d, l, from, to) => T.reverseRange(l, from, to));
}

export function retimeOp(factor: number) {
  if (!(factor > 0)) return;
  forTargetLayers(`Retime x${factor}`, (_d, l, from, to) => T.retimeRange(l, from, to, factor));
}

export function moveCellsOp(sel: CellSelection, dt: number) {
  if (!dt) return;
  exec('Move cells', (d) => {
    for (const id of sel.layerIds) {
      const l = layerIn(d, id);
      if (!l || l.locked || isCompLayer(l)) continue;
      T.moveDrawings(d, l, new Set(T.drawingsInRange(l, sel.from, sel.to).map((x) => x.id)), dt);
    }
  });
  useFrames.getState().setSelection({ ...sel, from: Math.max(0, sel.from + dt), to: Math.max(0, sel.to + dt) });
}

/** Layer ids in display order (top first). */
export function displayLayers(d: PDDocument = doc()): Layer[] {
  return [...d.layers].reverse();
}

function orderedTargetLayers(sel: CellSelection): Layer[] {
  return displayLayers().filter((l) => sel.layerIds.includes(l.id));
}

export function copyCellsOp(cut = false) {
  const t = targets();
  if (!t) return;
  const clip = T.copyCells(doc(), orderedTargetLayers(t), t.from, t.to);
  useFrames.setState({ clip });
  if (cut) deleteCellsOp(false);
  note(`${cut ? 'Cut' : 'Copied'} ${clip.layers.reduce((n, l) => n + l.drawings.length, 0)} drawing(s)`);
}

export function pasteCellsOp() {
  const clip = useFrames.getState().clip;
  const l = activeLayer();
  if (!clip || !l) return;
  const rows = displayLayers();
  const startRow = rows.indexOf(l);
  // cells never go onto comp layers (they hold clips)
  const targetsL = rows.slice(startRow).filter((x) => !isCompLayer(x)).slice(0, clip.layers.length).filter((x) => !x.locked);
  if (!targetsL.length) return note('Paste cells onto a drawing layer');
  const at = frame();
  exec('Paste cells', (d) => T.pasteCells(d, targetsL.map((x) => layerIn(d, x.id)!), at, clip));
  useFrames.getState().setSelection({ layerIds: targetsL.map((x) => x.id), from: at, to: at + clip.span - 1 });
}

// ---------------------------------------------------------------- navigation

export function stepFrameOp(delta: number) {
  setFrame(frame() + delta);
}

/** Previous/next drawing on the active layer (all layers when it has none in that direction). */
export function stepDrawingOp(dir: -1 | 1) {
  const l = activeLayer();
  const f = frame();
  const pick = (ls: Layer[]) => {
    const c = ls.map((x) => (dir < 0 ? T.prevDrawingStart(x, f) : T.nextDrawingStart(x, f))).filter((v): v is number => v !== undefined);
    return c.length ? (dir < 0 ? Math.max(...c) : Math.min(...c)) : undefined;
  };
  const target = (l && pick([l])) ?? pick(doc().layers);
  if (target !== undefined) setFrame(target);
}

export function goToEdge(which: 'start' | 'end') {
  const s = doc().settings;
  const useRange = useFrames.getState().useRange;
  if (which === 'start') setFrame(useRange && typeof s.rangeIn === 'number' ? s.rangeIn : 0);
  else setFrame(useRange && typeof s.rangeOut === 'number' ? s.rangeOut : s.frames - 1);
}

// ---------------------------------------------------------------- layers

let layerCounter = 1;
function nextLayerName(d: PDDocument, base: string) {
  const names = new Set(d.layers.map((l) => l.name));
  let n = d.layers.length + layerCounter;
  while (names.has(`${base} ${n}`)) n++;
  layerCounter = 1;
  return `${base} ${n}`;
}

export function newLayerOp(persistent = false) {
  const act = activeLayer();
  const id = newId('L');
  exec(persistent ? 'New persistent layer' : 'New layer', (d) => {
    const layer: Layer = { id, name: nextLayerName(d, persistent ? 'Keyed' : 'Layer'), visible: true, opacity: 1, drawings: [] };
    if (persistent) {
      layer.persistent = true;
      layer.drawings.push({ id: newId('d'), start: 0, length: d.settings.frames, strokes: [] });
    }
    const i = act ? d.layers.findIndex((l) => l.id === act.id) + 1 : d.layers.length;
    d.layers.splice(i, 0, layer);
  });
  useEditor.setState({ activeLayerId: id });
}

export function deleteLayerOp(layerId: Id | undefined = activeLayerId()) {
  const l = layerIn(doc(), layerId);
  if (!l) return;
  if (doc().layers.length <= 1) return note('A project keeps at least one layer');
  const below = doc().layers[Math.max(0, doc().layers.indexOf(l) - 1)];
  exec('Delete layer', (d) => T.deleteLayer(d, layerIn(d, l.id)!));
  useEditor.setState({ activeLayerId: below && below.id !== l.id ? below.id : doc().layers[0]?.id ?? null });
}

export function duplicateLayerOp() {
  const l = activeLayer();
  if (!l) return;
  let id: Id = l.id;
  exec('Duplicate layer', (d) => (id = T.duplicateLayer(d, layerIn(d, l.id)!).id));
  useEditor.setState({ activeLayerId: id });
}

export function mergeDownOp() {
  const l = activeLayer();
  if (!l) return;
  const i = doc().layers.indexOf(l);
  if (i <= 0) return note('No layer below to merge into');
  const lower = doc().layers[i - 1];
  if (isCompLayer(l) || isCompLayer(lower)) return note('Comp layers do not merge: their clips are not drawings (precompose the layers instead)');
  exec('Merge layer down', (d) => T.mergeLayers(d, layerIn(d, l.id)!, layerIn(d, lower.id)!));
  useEditor.setState({ activeLayerId: lower.id });
}

/** Move a layer to a doc.layers index (0 = bottom). */
export function moveLayerOp(layerId: Id, toIndex: number) {
  exec('Reorder layers', (d) => T.moveLayer(d, layerId, toIndex));
}

export function setLayerProp(layerId: Id, path: string, value: unknown, label?: string) {
  docStore.execute(setProperty(layerId, path, value, label ?? `Layer ${path}`));
}

// ---------------------------------------------------------------- project timing, marks

export function setProjectFrames(frames: number) {
  const n = Math.max(1, Math.round(frames));
  const old = doc().settings.frames;
  docStore.beginGesture('Frame count');
  docStore.execute(setProperty(SETTINGS_ID, 'frames', n, 'Frame count'));
  exec('Fit persistent layers', (d) => {
    T.fitPersistentLayers(d);
    T.extendToProjectEnd(d, old);
  });
  const out = T.extendedRangeOut(doc().settings.rangeOut, old, n);
  if (out !== undefined) setSettingsValue('Out mark follows the end', 'rangeOut', out);
  docStore.endGesture();
  if (frame() >= n) setFrame(n - 1);
}

export function setFps(fps: number) {
  docStore.execute(setProperty(SETTINGS_ID, 'fps', Math.max(1, fps), 'Frame rate'));
}

function setSettingsValue(label: string, key: string, value: unknown) {
  const before = doc().settings[key];
  docStore.execute(
    mutate(label, { ids: [SETTINGS_ID] }, (d) => {
      if (value === undefined) delete d.settings[key];
      else d.settings[key] = value;
    }, (d) => {
      if (before === undefined) delete d.settings[key];
      else d.settings[key] = before;
    }),
  );
}

export function setInMark(f: number | undefined = frame()) {
  setSettingsValue('Set in mark', 'rangeIn', f);
}
export function setOutMark(f: number | undefined = frame()) {
  setSettingsValue('Set out mark', 'rangeOut', f);
}
export function clearRange() {
  docStore.beginGesture('Clear in/out');
  setInMark(undefined);
  setOutMark(undefined);
  docStore.endGesture();
}

export interface Marker {
  frame: number;
  label: string;
  color?: string;
  /** Optional coloured range (scene) length in frames. */
  length?: number;
}

export function markers(d: PDDocument = doc()): Marker[] {
  return Array.isArray(d.settings.markers) ? (d.settings.markers as Marker[]) : [];
}

export function addMarkerOp(label = '', f = frame()) {
  const list = markers().filter((m) => m.frame !== f);
  setSettingsValue('Add marker', 'markers', [...list, { frame: f, label, color: '#f0b030' }].sort((a, b) => a.frame - b.frame));
}

export function removeMarkerOp(f: number) {
  setSettingsValue('Remove marker', 'markers', markers().filter((m) => m.frame !== f));
}
