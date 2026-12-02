/**
 * Editor-level tween operations (current frame, active layer, cell selection) as single undo steps,
 * plus the tween preferences. The pure edits are in model.ts.
 */
import { create } from 'zustand';
import { newId, type Id, type Layer } from '../../core';
import { readTween, tweenEnabled, tweenKeys, tweenSegmentAt, type PairEntry, type TweenSegmentData } from '../../core/tween';
import type { TweenKeyType } from '../../curves/tweenTiming';
import { useFrames } from '../frames/framesState';
import { activeLayer, exec, setDrawOnTweenHook } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import {
  bakeTween, buildBouncingBall, disableTween, enableTween, makeKeyFromInbetween, nextKeyType, removeTween, repair, segmentFor, setKeySpeed, setKeyType,
  setPairs, setSegment, setTweenOption, type KeySide, type PairStrategy,
} from './model';

// ------------------------------------------------------------------ preferences

const PREFS_KEY = 'pd.tween.prefs.v1';
interface TweenPrefs {
  /** Drawing on an in-between frame first turns the in-between into a key (default on). */
  makeKeyOnDraw: boolean;
  /** After Morph to: hide the target strokes (default), delete them, or keep them visible. */
  morphSource: 'hide' | 'delete' | 'keep';
  set(p: Partial<Omit<TweenPrefs, 'set'>>): void;
}
function loadPrefs(): Partial<TweenPrefs> {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<TweenPrefs>;
  } catch {
    return {};
  }
}
export const useTweenPrefs = create<TweenPrefs>((set, get) => ({
  makeKeyOnDraw: true,
  morphSource: 'hide',
  ...loadPrefs(),
  set(p) {
    set(p);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ makeKeyOnDraw: get().makeKeyOnDraw, morphSource: get().morphSource }));
    } catch {
      /* ignore */
    }
  },
}));

const note = (message: string) => useEditor.setState({ message });
const frame = () => useEditor.getState().frame;

// ------------------------------------------------------------------ queries

export function tweenLayer(): Layer | undefined {
  return activeLayer();
}

/** Key drawing starting exactly at the current frame on the active layer (if any). */
export function keyAtFrame(layer: Layer | undefined = activeLayer(), f = frame()) {
  return layer ? tweenKeys(layer).find((d) => d.start === f) : undefined;
}

// ------------------------------------------------------------------ operations

/** Animate > Tween between drawings: toggles the tween on the active layer (selected cells = that range). */
export function toggleTweenOp(): void {
  const l = activeLayer();
  if (!l) return note('Tween: no active layer');
  if (l.persistent) return note('Tween works on frame-by-frame layers (not persistent "keyed" layers)');
  if (tweenEnabled(l)) {
    exec('Tween off', (d) => disableTween(d, l.id));
    return note(`Tween off on ${l.name} (keys kept; settings kept)`);
  }
  const sel = useFrames.getState().selection;
  const range = sel && sel.layerIds.includes(l.id) && sel.to > sel.from ? { from: sel.from, to: sel.to } : undefined;
  exec('Tween between drawings', (d) => enableTween(d, l.id, range));
  const n = tweenKeys(l).length;
  note(n < 2 ? 'Tween on: add a second drawing to see in-betweens' : `Tween on: ${n} key drawings, frames between them are inbetweened`);
}

export function setKeyTypeOp(layerId: Id, drawingId: Id, type: TweenKeyType, side: KeySide = 'both'): void {
  exec(`Key type: ${type}`, (d) => setKeyType(d, layerId, drawingId, type, side));
}

export function setKeySpeedOp(layerId: Id, drawingId: Id, side: 'in' | 'out', speed: number, mergeKey?: string): void {
  exec('Key speed', (d) => setKeySpeed(d, layerId, drawingId, side, speed), mergeKey);
}

/** Cycle the key type of the key drawing at the current frame (smooth, linear, flat, hold). */
export function cycleKeyTypeOp(): void {
  const l = activeLayer();
  const k = keyAtFrame(l);
  if (!l || !k) return note('Key type: go to a key drawing of a tweened layer');
  const cur = readTween(l)?.keys?.[k.id];
  const next = nextKeyType(cur?.out);
  setKeyTypeOp(l.id, k.id, next);
  note(`Key ${k.start}: ${next}`);
}

export function setSegmentOp(layerId: Id, drawingId: Id, patch: Partial<TweenSegmentData>, label = 'Tween segment', mergeKey?: string): void {
  exec(label, (d) => setSegment(d, layerId, drawingId, patch), mergeKey);
}

export function setOptionOp(layerId: Id, patch: Parameters<typeof setTweenOption>[2], label = 'Tween option'): void {
  exec(label, (d) => setTweenOption(d, layerId, patch));
}

export function repairOp(layerId: Id, drawingId: Id, how: PairStrategy): void {
  exec(`Re-pair by ${how}`, (d) => repair(d, layerId, drawingId, how));
}

export function setPairsOp(layerId: Id, drawingId: Id, entries: PairEntry[], label = 'Pair strokes'): void {
  exec(label, (d) => setPairs(d, layerId, drawingId, entries));
}

/** Animate > Make key from in-between (current frame). */
export function makeKeyOp(f = frame()): boolean {
  const l = activeLayer();
  if (!l || !tweenSegmentAt(l, f)) {
    note('Make key: go to an in-between frame of a tweened layer');
    return false;
  }
  exec('Make key from in-between', (d) => void makeKeyFromInbetween(d, l.id, f));
  note(`Key made at frame ${f}: correct it; the tween now runs through it`);
  return true;
}

/** Animate > Bake in-betweens (selected cells or the whole layer), every frame or on twos. */
export function bakeOp(onN = 1): void {
  const l = activeLayer();
  if (!l || !tweenEnabled(l)) return note('Bake: the active layer has no tween');
  const sel = useFrames.getState().selection;
  const range = sel && sel.layerIds.includes(l.id) && sel.to > sel.from ? { from: sel.from, to: sel.to } : undefined;
  let n = 0;
  exec('Bake in-betweens', (d) => (n = bakeTween(d, l.id, range, onN)));
  note(`Baked ${n} in-between drawing(s)${onN > 1 ? ` on ${onN}s` : ''}; those segments are now plain drawings`);
}

export function removeTweenOp(): void {
  const l = activeLayer();
  if (!l || !readTween(l)) return note('Remove tween: the active layer has no tween');
  exec('Remove tween', (d) => removeTween(d, l.id));
  note('Tween removed (key drawings kept)');
}

/** Help > Bouncing ball tween: builds the 3-key example on a new layer and selects it. */
export function bouncingBallOp(): void {
  const d0 = docStore.doc;
  const surface = d0.nodes.find((n) => n.type === 'surface')?.id ?? '';
  const look = d0.settings.defaultLook;
  let id: Id = '';
  exec('Bouncing ball tween', (d) => (id = buildBouncingBall(d, surface, look).id));
  useEditor.setState({ activeLayerId: id });
  useEditor.getState().setFrame(6);
  note('Bouncing ball: keys at 0 (linear), 12 (smooth), 24 (linear). Play, or change the top key in the Tween panel');
}

export { segmentFor, newId };

// drawing on an in-between frame: make a key from the in-between first (preference), then draw on it
setDrawOnTweenHook((layerId, f) => {
  if (!useTweenPrefs.getState().makeKeyOnDraw) return null;
  const l = docStore.doc.layers.find((x) => x.id === layerId);
  if (!l || !tweenSegmentAt(l, f)) return null;
  let made = null as ReturnType<typeof makeKeyFromInbetween>;
  exec('Make key from in-between', (d) => (made = makeKeyFromInbetween(d, layerId, f)));
  if (made) note(`Frame ${f} is now a key (made from the in-between); the tween runs through it`);
  return made;
});
