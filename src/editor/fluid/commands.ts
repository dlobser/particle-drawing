/**
 * Fluid editor operations (spec "forces" > Fluid): add a fluid to a plane or around selected strokes,
 * mark strokes as emitters / walls, Run sim (progress + cancel), Clear, stale state, Export as field.
 */
import { createNode, mutate, newId, type Id, type PDDocument, type SceneNode, type Stroke } from '../../core';
import { dropSim, putSim, type SimData, type SimMeta } from '../../engine/fluid/cache';
import { gpuBackend } from '../../engine/fluid/gpuSolver';
import { FIELD_SCALE, fieldSizeFor, velocityGrid } from '../../engine/fluid/provider';
import { runSim, SimCancelled } from '../../engine/fluid/run';
import { fluidDomain, fluidSettings, gridDims } from '../../engine/fluid/settings';
import { simInputs, staleFrom } from '../../engine/fluid/stale';
import { simFor } from '../../engine/fluid/scene';
import { encodeFloats, type VectorField } from '../../engine/forces/field';
import { deleteSimLocal, saveSimLocal } from '../../io/sims.io';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore, getEngine, requestRender } from '../state/session';
import { useFluidUi } from './state';
import type { FluidMark, FluidRole } from '../../engine/fluid/raster';

export const fluidNodes = (doc: PDDocument = docStore.doc) => doc.nodes.filter((n) => n.type === 'fluid');

/** The fluid shown in the panel: selected, else the first one. */
export function activeFluid(): SceneNode | undefined {
  const sel = new Set(useEditor.getState().selection);
  const list = fluidNodes();
  return list.find((n) => sel.has(n.id)) ?? list.find((n) => n.id === useFluidUi.getState().active) ?? list[0];
}

/** Add a fluid (and its live velocity field for the preview / field forces) on a surface. */
export function addFluid(surfaceId: Id, center: [number, number], size: [number, number], name = 'Fluid'): Id {
  const node = createNode('fluid', { name, parent: surfaceId }) as SceneNode;
  node.surface = surfaceId;
  node.center = center;
  node.size = size;
  const fsize = fieldSizeFor(center, size);
  const [fw, fh] = gridDims(fsize, 48);
  const field: VectorField = {
    id: newId('fld'), name: `${name} flow`, kind: 'vectorField', w: fw, h: fh, surface: surfaceId, size: fsize,
    data: encodeFloats(new Float32Array(fw * fh * 3)), provider: 'fluid', fluid: node.id,
  };
  node.field = field.id;
  docStore.execute(mutate('Add fluid', { ids: [node.id], structural: true }, (doc) => {
    doc.nodes.push(node);
    (doc.fields ??= []).push(field);
  }, (doc) => {
    doc.nodes.splice(doc.nodes.indexOf(node), 1);
    doc.fields.splice(doc.fields.indexOf(field), 1);
  }));
  useFluidUi.getState().set({ active: node.id });
  return node.id;
}

export function addFluidToPlane(surfaceId = activeSurfaceId()): Id | null {
  if (!surfaceId) return null;
  const d = docStore.doc;
  return addFluid(surfaceId, [0, 0], [d.settings.width, d.settings.height]);
}

/** Domain around the selected strokes on their plane (padded bounding box). */
export function addFluidToSelection(ids: Id[] = useEditor.getState().selection, pad = 0.25): Id | null {
  const strokes = docStore.doc.strokes.filter((s) => ids.includes(s.id));
  if (!strokes.length) return null;
  const surface = strokes[0].surface;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) {
    if (s.surface !== surface) continue;
    const p = s.curve.points;
    for (let i = 0; i + 2 < p.length; i += 9) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
    }
  }
  if (!Number.isFinite(x0)) return null;
  const w = x1 - x0, h = y1 - y0;
  const m = Math.max(40, Math.max(w, h) * pad);
  return addFluid(surface, [(x0 + x1) / 2, (y0 + y1) / 2], [w + 2 * m, h + 2 * m], 'Fluid (selection)');
}

/** Mark strokes (one undo step). role 'none' = carried. */
export function markStrokes(ids: Id[], role: FluidRole, extra: Partial<Omit<FluidMark, 'role'>> = {}): void {
  const strokes = docStore.doc.strokes.filter((s) => ids.includes(s.id));
  if (!strokes.length) return;
  const before = strokes.map((s) => (s.fluid === undefined ? undefined : JSON.parse(JSON.stringify(s.fluid))));
  const label = role === 'emitter' ? 'Mark as emitter' : role === 'wall' ? 'Mark as wall' : 'Clear fluid marking';
  docStore.execute(mutate(label, { ids: strokes.map((s) => s.id) }, () => {
    for (const s of strokes) {
      if (role === 'none' && !Object.keys(extra).length) delete s.fluid;
      else s.fluid = { ...((s.fluid as object) ?? {}), role, ...extra };
    }
  }, () => {
    strokes.forEach((s, i) => {
      if (before[i] === undefined) delete s.fluid;
      else s.fluid = before[i];
    });
  }));
}

function setSimMeta(nodeId: Id, meta: SimMeta | undefined, label: string) {
  const n = docStore.doc.nodes.find((x) => x.id === nodeId);
  if (!n) return;
  const prev = n.sim;
  docStore.execute(mutate(label, { ids: [nodeId] }, () => {
    if (meta) n.sim = meta;
    else delete n.sim;
  }, () => {
    if (prev) n.sim = prev;
    else delete n.sim;
  }));
}

let abort: AbortController | null = null;

/** Run the sim for a fluid node (GPU when the engine has a device). Resolves when done or cancelled. */
export async function runFluidSim(nodeId: Id): Promise<SimData | null> {
  const ui = useFluidUi.getState();
  if (ui.run) return null;
  abort = new AbortController();
  const snapshot = structuredClone(docStore.doc) as PDDocument;
  const device = getEngine()?.device;
  const t0 = performance.now();
  ui.set({ run: { nodeId, done: 0, total: 1, frame: 0 }, error: null });
  try {
    const data = await runSim(snapshot, nodeId, {
      gpu: device ? gpuBackend(device) : undefined,
      signal: abort.signal,
      onProgress: (done, total, frame) => useFluidUi.getState().set({ run: { nodeId, done, total, frame } }),
    });
    putSim(data);
    setSimMeta(nodeId, data.meta, 'Run sim');
    void saveSimLocal(data);
    useFluidUi.getState().set({ lastRun: { nodeId, ms: performance.now() - t0, bytes: data.data.byteLength, backend: data.meta.backend } });
    getEngine()?.invalidate('all', false);
    requestRender();
    return data;
  } catch (e) {
    if (!(e instanceof SimCancelled)) {
      console.error('[fluid] sim failed', e);
      useFluidUi.getState().set({ error: String((e as Error).message ?? e) });
    }
    return null;
  } finally {
    abort = null;
    useFluidUi.getState().set({ run: null });
  }
}

export function cancelFluidSim(): void {
  abort?.abort();
}

export function clearFluidSim(nodeId: Id): void {
  const n = docStore.doc.nodes.find((x) => x.id === nodeId);
  const meta = n?.sim as SimMeta | undefined;
  if (!meta) return;
  setSimMeta(nodeId, undefined, 'Clear sim');
  dropSim(meta.id);
  void deleteSimLocal(meta.id);
  getEngine()?.invalidate('all', false);
  requestRender();
}

const staleMemo = { rev: -1, map: new Map<Id, number | null>() };
/** First stale frame of a fluid's cache (null = up to date or no cache). */
export function staleOf(node: SceneNode): number | null {
  const meta = node.sim as SimMeta | undefined;
  if (!meta) return null;
  if (staleMemo.rev !== docStore.revision) {
    staleMemo.rev = docStore.revision;
    staleMemo.map.clear();
  }
  if (!staleMemo.map.has(node.id)) {
    const s = fluidSettings(node, docStore.doc);
    const st = staleFrom(meta.inputs as never, simInputs(docStore.doc, node, s.forceInput > 0), meta.start);
    // the run ends before the (project) end frame now, e.g. the project was extended: stale from the old end
    const short = s.endFrame > meta.end ? meta.end : null;
    staleMemo.map.set(node.id, st === null ? short : short === null ? st : Math.min(st, short));
  }
  return staleMemo.map.get(node.id) ?? null;
}

/** Export one frame (a normal vector field) or the whole cached sequence (provider "fluidSeq"). */
export function exportFluidField(nodeId: Id, which: number | 'sequence'): Id | null {
  const node = docStore.doc.nodes.find((x) => x.id === nodeId);
  if (!node) return null;
  const sim = simFor(node);
  if (!sim) return null;
  const d = fluidDomain(node);
  const size = fieldSizeFor(d.center, d.size);
  const name = String(node.name ?? 'Fluid');
  let field: VectorField;
  if (which === 'sequence') {
    const [w, h] = gridDims(size, 64);
    const frames: string[] = [];
    const m = sim.meta;
    for (let f = m.start; f <= m.end; f += m.step) frames.push(encodeFloats(velocityGrid(sim, { w, h, size }, f)));
    field = { id: newId('fld'), name: `${name} flow ${m.start}-${m.end}`, kind: 'vectorField', w, h, surface: d.surface, size, data: frames[0],
      provider: 'fluidSeq', frames, frameStart: m.start, frameStep: m.step, scale: FIELD_SCALE };
  } else {
    const [w, h] = gridDims(size, 128);
    field = { id: newId('fld'), name: `${name} flow @${which}`, kind: 'vectorField', w, h, surface: d.surface, size,
      data: encodeFloats(velocityGrid(sim, { w, h, size }, which)), scale: FIELD_SCALE };
  }
  docStore.execute(mutate('Export fluid as field', { ids: [] }, (doc) => {
    (doc.fields ??= []).push(field);
  }, (doc) => {
    doc.fields.splice(doc.fields.indexOf(field), 1);
  }));
  return field.id;
}

export const markedRole = (s: Stroke): FluidRole => {
  const r = (s.fluid as { role?: string } | undefined)?.role;
  return r === 'emitter' || r === 'wall' ? r : 'none';
};
