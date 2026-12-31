/**
 * Stroke > Morph to… / Add morph target (option 1) and Stroke > Blend strokes… (option 2).
 */
import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { addItem, createNode, removeItems, setKey, setProperty, type Id, type Stroke } from '../../core';
import { readMorph } from '../../core/tween';
import type { Curve1D } from '../../curves/curve1d';
import { TIMING_PRESETS } from '../../curves/tweenTiming';
import { exec } from '../frames/ops';
import { findTrack } from '../../core/commands/keys';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { strokeOnly } from '../comps/pick';
import { CurveEditor } from '../widgets/CurveEditor';
import { generateBlends, morphTargetFrom, placeBlends, withMorphTargets, type BlendOptions } from './model';
import { useTweenPrefs } from './ops';

const note = (message: string) => useEditor.setState({ message });
const strokeById = (id: Id) => docStore.doc.strokes.find((s) => s.id === id);
const layerOfStroke = (id: Id) => docStore.doc.layers.find((l) => l.drawings.some((d) => d.strokes.includes(id)));

export const selectedStrokes = (): Id[] => {
  const ids = new Set(docStore.doc.strokes.map((s) => s.id));
  return useEditor.getState().selection.filter((id) => ids.has(id));
};

/** Wait for a click on a stroke in the viewport (Escape cancels). */
export function pickStrokeOnCanvas(prompt: string): Promise<Id | null> {
  note(prompt);
  return new Promise((resolve) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pd-viewport .pd-canvas') ?? document.querySelector<HTMLCanvasElement>('canvas');
    if (!canvas) return resolve(null);
    const done = (v: Id | null) => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      document.body.style.cursor = '';
      resolve(v);
    };
    const down = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return done(null);
      e.preventDefault();
      e.stopPropagation();
      const px = ((e.clientX - r.left) * canvas.width) / Math.max(1, r.width);
      const py = ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height);
      done(strokeOnly(getEngine()?.pickStroke(px, py, 10))); // strokes of the open comp only (not a clip)
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      done(null);
    };
    document.body.style.cursor = 'crosshair';
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
  });
}

/**
 * Morph A to B (and more targets): A stores the shapes of B..., keyable `morph.value`. With no keys yet,
 * keys 0 at the current frame and 1 twelve frames later are set so the morph plays at once.
 * B is then hidden (default), deleted or kept (Tween panel: "After capture").
 */
export function morphStrokes(aId: Id, targets: Id[]): void {
  const doc = docStore.doc;
  const a = strokeById(aId);
  const bs = targets.map(strokeById).filter((s): s is Stroke => !!s && s.id !== aId);
  if (!a || !bs.length) return note('Morph: need a stroke and at least one target stroke');
  const f = useEditor.getState().frame;
  const morph = withMorphTargets(a, bs.map((b) => morphTargetFrom(doc, a, b, f)));
  const after = useTweenPrefs.getState().morphSource;
  docStore.beginGesture(readMorph(a) ? 'Add morph target' : 'Morph to');
  docStore.execute(setProperty(a.id, 'morph', morph, 'Morph targets'));
  if (!findTrack(doc, a.id, 'morph.value')?.keys.length) {
    docStore.execute(setKey(a.id, 'morph.value', f, 0));
    docStore.execute(setKey(a.id, 'morph.value', f + 12, 1));
  }
  if (after === 'delete') docStore.execute(removeItems(bs.map((b) => b.id), 'Delete morph sources'));
  else if (after === 'hide') for (const b of bs) docStore.execute(setProperty(b.id, 'visible', false, 'Hide morph source'));
  docStore.endGesture();
  useEditor.getState().setSelection([a.id]);
  note(`Morph: ${morph.targets.length} target(s) on the stroke; key "Morph" (0 = itself, 1 = first target…) in the Dope sheet / Inspector`);
}

/** Stroke > Morph to…: select A then B (or only A, then click B). */
export async function morphToAction(addOnly = false): Promise<void> {
  const sel = selectedStrokes();
  if (!sel.length) return note(addOnly ? 'Add morph target: select the morphing stroke first' : 'Morph to: select the stroke to morph (then the target, or click it next)');
  if (sel.length >= 2) return morphStrokes(sel[0], sel.slice(1));
  const b = await pickStrokeOnCanvas('Morph: click the target stroke (Esc cancels)');
  if (!b || b === sel[0]) return note('Morph cancelled');
  morphStrokes(sel[0], [b]);
}

/** Remove all morph targets (and the morph keys) of the selected strokes. */
export function clearMorphAction(): void {
  const sel = selectedStrokes().filter((id) => readMorph(strokeById(id) ?? {}));
  if (!sel.length) return note('Clear morph: select strokes that have morph targets');
  docStore.beginGesture('Clear morph');
  for (const id of sel) docStore.execute(setProperty(id, 'morph', undefined, 'Clear morph'));
  docStore.endGesture();
}

// ------------------------------------------------------------------ Blend strokes dialog

const BLEND_KEY = 'pd.tween.blend.v1';
type Spacing = 'even' | 'ease' | 'custom';
interface BlendSettings {
  count: number;
  spacing: Spacing;
  curve: Curve1D;
  channels: boolean;
  placement: 'same' | 'spread';
  group: boolean;
  reverse: 'auto' | 'yes' | 'no';
}
const BLEND_DEFAULTS: BlendSettings = { count: 5, spacing: 'even', curve: { keys: [[0, 0, 0, 0], [1, 1, 0, 0]] }, channels: true, placement: 'same', group: true, reverse: 'auto' };

function loadBlend(): BlendSettings {
  try {
    return { ...BLEND_DEFAULTS, ...(JSON.parse(localStorage.getItem(BLEND_KEY) ?? '{}') as Partial<BlendSettings>) };
  } catch {
    return BLEND_DEFAULTS;
  }
}

export function runBlend(aId: Id, bId: Id, s: BlendSettings): number {
  const a = strokeById(aId), b = strokeById(bId);
  const layer = layerOfStroke(aId);
  if (!a || !b || !layer) return 0;
  const f = useEditor.getState().frame;
  const o: BlendOptions = {
    count: Math.max(1, Math.min(200, Math.round(s.count))),
    spacing: s.spacing === 'custom' ? s.curve : s.spacing,
    channels: s.channels,
    placement: s.placement,
    group: s.group,
    reverse: s.reverse === 'auto' ? undefined : s.reverse === 'yes',
  };
  const made = generateBlends(docStore.doc, a, b, o, f);
  docStore.beginGesture('Blend strokes');
  let groupId: Id | undefined;
  if (s.group) {
    const g = createNode('group', { name: 'Blend' });
    docStore.execute(addItem('nodes', g));
    groupId = g.id;
  }
  // the source drawing frame: spread starts after A's drawing
  const da = layer.drawings.find((d) => d.strokes.includes(aId));
  exec('Blend strokes', (d) => placeBlends(d, layer.id, d.strokes.find((x) => x.id === aId)!, made, s.placement, da ? da.start : f, groupId));
  docStore.endGesture();
  useEditor.getState().setSelection(made.map((m) => m.id));
  return made.length;
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function BlendDialog({ a, b, onClose }: { a: Id; b: Id; onClose(): void }) {
  const [s, setS] = useState<BlendSettings>(loadBlend);
  const set = (p: Partial<BlendSettings>) => setS((cur) => ({ ...cur, ...p }));
  const apply = () => {
    try {
      localStorage.setItem(BLEND_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
    const n = runBlend(a, b, s);
    note(`Blend: ${n} new stroke(s)${s.placement === 'spread' ? ' on the following frames' : ''}`);
    onClose();
  };
  return (
    <div className="pd-modal-back" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); if (e.key === 'Enter') apply(); }}>
      <div className="pd-modal" style={{ width: 380 }}>
        <h3>Blend strokes <span className="pd-muted">{strokeById(a)?.name as string ?? 'A'} → {strokeById(b)?.name as string ?? 'B'}</span></h3>
        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 6, alignItems: 'center' }}>
          <span>Count</span>
          <input className="pd-num-small" type="number" min={1} max={200} value={s.count} autoFocus onChange={(e) => set({ count: Number(e.target.value) })} />
          <span>Spacing</span>
          <select className="pd-select" value={s.spacing} onChange={(e) => set({ spacing: e.target.value as Spacing })}>
            <option value="even">Even</option>
            <option value="ease">Ease in-out</option>
            <option value="custom">Custom curve</option>
          </select>
          <span>Channels</span>
          <label><input type="checkbox" checked={s.channels} onChange={(e) => set({ channels: e.target.checked })} /> blend width, colour… (off: keep A's)</label>
          <span>Put results</span>
          <select className="pd-select" value={s.placement} onChange={(e) => set({ placement: e.target.value as 'same' | 'spread' })}>
            <option value="same">In the same drawing</option>
            <option value="spread">One per frame after A's drawing</option>
          </select>
          <span>Group</span>
          <label><input type="checkbox" checked={s.group} onChange={(e) => set({ group: e.target.checked })} /> group the new strokes</label>
          <span>Direction of B</span>
          <select className="pd-select" value={s.reverse} onChange={(e) => set({ reverse: e.target.value as BlendSettings['reverse'] })}>
            <option value="auto">Auto</option>
            <option value="no">As drawn</option>
            <option value="yes">Reversed</option>
          </select>
        </div>
        {s.spacing === 'custom' ? (
          <div style={{ marginTop: 8 }}>
            <CurveEditor value={s.curve} onChange={(c) => set({ curve: c })} presets={TIMING_PRESETS as Record<string, Curve1D>} height={110} label="Spacing (step -> position)" />
          </div>
        ) : null}
        <p className="pd-muted">The new strokes are ordinary strokes (no pen recording; Restore raw is not available for them).</p>
        <div className="pd-modal-buttons">
          <button className="pd-primary" onClick={apply}>Blend</button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function closeBlendDialog() {
  const r = root, h = host;
  root = null;
  host = null;
  if (r) setTimeout(() => {
    r.unmount();
    h?.remove();
  });
}

/** Stroke > Blend strokes…: two selected strokes (or one, then click the other). */
export async function blendStrokesAction(): Promise<void> {
  let sel = selectedStrokes();
  if (!sel.length) return note('Blend strokes: select two strokes (A then B)');
  if (sel.length === 1) {
    const b = await pickStrokeOnCanvas('Blend strokes: click the second stroke (Esc cancels)');
    if (!b || b === sel[0]) return note('Blend cancelled');
    sel = [sel[0], b];
  }
  closeBlendDialog();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<BlendDialog a={sel[0]} b={sel[1]} onClose={closeBlendDialog} />);
}
