/**
 * Smear brush settings (editor preferences, localStorage) and target-ink gathering for the smear
 * tool and the wet brush.
 */
import { create } from 'zustand';
import type { Id, Stroke } from '../../core/types';
import { bakeStroke } from '../../engine/bake/bakeStroke';
import { SAMPLE_FLOATS, S_COLOR, S_POS, S_WIDTH } from '../../engine/bake/layout';
import { evaluateScene } from '../../engine/evaluate';
import { useEditor } from '../state/editorStore';
import { activeDrawing, docStore } from '../state/session';
import { SMEAR_DEFAULTS, type SmearSettings, type TargetInk } from './capture';

const KEY = 'pd.smear.settings';

function load(): SmearSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...SMEAR_DEFAULTS, ...(JSON.parse(raw) as Partial<SmearSettings>) };
  } catch { /* ignore */ }
  return { ...SMEAR_DEFAULTS };
}

export const useSmear = create<SmearSettings & { set(p: Partial<SmearSettings>): void; reset(): void }>((set, get) => ({
  ...load(),
  set(p) {
    set(p);
    try {
      const { set: _s, reset: _r, ...rest } = { ...get() };
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch { /* ignore */ }
  },
  reset() {
    get().set({ ...SMEAR_DEFAULTS });
  },
}));

/** Candidate strokes for a smear / wet pick-up, in draw order, as world-space ink. */
export function gatherInks(mode: SmearSettings['targets'], exclude?: Id): TargetInk[] {
  const doc = docStore.doc;
  const frame = useEditor.getState().frame;
  const scene = evaluateScene(doc, frame);
  const sel = new Set(useEditor.getState().selection);
  const home = activeDrawing();
  const inLayer = new Set(home?.drawing?.strokes ?? []);
  const out: TargetInk[] = [];
  for (const es of scene.strokes) {
    const s: Stroke = es.stroke;
    if (s.kind === 'smear' || s.id === exclude) continue;
    if (mode === 'layer' && !inLayer.has(s.id)) continue;
    if (mode === 'selected' && !sel.has(s.id)) continue;
    const b = bakeStroke(s);
    const M = es.model as unknown as ArrayLike<number>;
    const sc = Math.hypot(M[0], M[1], M[2]) || 1;
    const pos = new Float64Array(b.count * 3), hw = new Float64Array(b.count), col = new Float64Array(b.count * 3);
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS;
      const x = b.data[o + S_POS], y = b.data[o + S_POS + 1], z = b.data[o + S_POS + 2];
      pos[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
      pos[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      pos[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      hw[i] = (b.data[o + S_WIDTH] / 2) * sc;
      col[i * 3] = b.data[o + S_COLOR];
      col[i * 3 + 1] = b.data[o + S_COLOR + 1];
      col[i * 3 + 2] = b.data[o + S_COLOR + 2];
    }
    out.push({ id: s.id, pos, halfWidth: hw, color: col });
  }
  return out;
}

/** World matrix of a surface at the current frame. */
export function surfaceWorld(surfaceId: Id): ArrayLike<number> {
  const scene = evaluateScene(docStore.doc, useEditor.getState().frame);
  return (scene.worldMatrices.get(surfaceId) as unknown as ArrayLike<number>) ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export const xf = (M: ArrayLike<number>, p: readonly number[]): [number, number, number] => [
  M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14],
];
