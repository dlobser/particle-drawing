/**
 * Runtime meshes: the original file (doc.assets, referenced by the node's `mesh.asset`) parsed into a
 * MeshModel, its rest pose in mesh-local space and a BVH over the rest triangles (built in a Web
 * Worker, inline fallback). Keyed by asset + center + unitScale. Poses at other times are cached per
 * (clip, time) with a refitted BVH for pen hits on a deformed pose.
 *
 * Everything here is derived from the document, so evaluation stays a pure function of (document,
 * time): `syncMeshes(doc)` (editor on every change, file renders before rendering) loads what is
 * missing; until a mesh is ready, shapes report no hit and the binding modifier does nothing.
 */
import type { Asset, PDDocument, SceneNode } from '../../../core/types';
import { buildBvh, refitBvh, type Bvh } from './bvh';
import { ModelLoadError, parseGltf } from './gltf';
import { parseObj } from './obj';
import { clipTime, evaluatePose, type MeshAnimSettings } from './pose';
import { MESH_SHAPE, type MeshModel, type MeshPose } from './types';

export interface MeshRuntime {
  key: string;
  assetId: string;
  model: MeshModel;
  rest: MeshPose;
  bvh: Bvh;
  center: [number, number, number];
  unitScale: number;
  parseMs: number;
  bvhMs: number;
  /** Bumps when the runtime is replaced (cache keys). */
  version: number;
}

export interface MeshNodeFields {
  id?: string;
  shape?: unknown;
  mesh?: { asset?: string; file?: string; center?: number[]; unitScale?: number };
  meshAnim?: Partial<MeshAnimSettings>;
  meshOffset?: number;
  [k: string]: unknown;
}

const runtimes = new Map<string, MeshRuntime>();
const pending = new Map<string, Promise<MeshRuntime | null>>();
const errors = new Map<string, string>();
const listeners = new Set<(key: string) => void>();
let version = 0;

export function isMeshNode(n: unknown): n is SceneNode & MeshNodeFields {
  return !!n && (n as MeshNodeFields).shape === MESH_SHAPE && typeof (n as MeshNodeFields).mesh?.asset === 'string';
}

export function meshKeyOf(n: MeshNodeFields): string | null {
  const m = n.mesh;
  if (!m?.asset) return null;
  const c = m.center ?? [0, 0, 0];
  return `${m.asset}|${c.map((x) => +x || 0).join(',')}|${+(m.unitScale ?? 1) || 1}`;
}

/** Ready runtime for a mesh node, or null (not loaded / failed). */
export function meshRuntime(n: unknown): MeshRuntime | null {
  if (!n) return null;
  const k = meshKeyOf(n as MeshNodeFields);
  return k ? runtimes.get(k) ?? null : null;
}

export function meshLoadError(n: unknown): string | undefined {
  const k = n ? meshKeyOf(n as MeshNodeFields) : null;
  return k ? errors.get(k) : undefined;
}

export function meshLoading(n: unknown): boolean {
  const k = n ? meshKeyOf(n as MeshNodeFields) : null;
  return !!k && pending.has(k) && !runtimes.has(k);
}

/** Called with the key whenever a mesh finished loading (or failed). */
export function onMeshesChanged(cb: (key: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function assetBytes(a: Asset): Uint8Array | null {
  if (typeof a.dataUrl !== 'string') return null;
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(a.dataUrl);
  if (!m) return null;
  if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
  const s = atob(m[2]);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Parse a model file by name / content: .glb .gltf .obj (FBX is rejected with a notice). */
export function parseModelFile(bytes: Uint8Array, name: string, resolve?: (uri: string) => Uint8Array | undefined): MeshModel {
  const lower = name.toLowerCase();
  if (lower.endsWith('.obj')) return parseObj(new TextDecoder().decode(bytes));
  if (lower.endsWith('.fbx')) throw new ModelLoadError('FBX is not supported directly. Convert it to glTF (.glb) first (Blender: File > Import > FBX, then File > Export > glTF 2.0).');
  if (lower.endsWith('.glb') || lower.endsWith('.gltf') || (bytes[0] === 0x67 && bytes[1] === 0x6c)) return parseGltf(bytes, resolve);
  // unknown extension: try glTF, then OBJ text
  try {
    return parseGltf(bytes, resolve);
  } catch {
    return parseObj(new TextDecoder().decode(bytes));
  }
}

// ------------------------------------------------------------------ BVH worker

let worker: Worker | null = null;
let workerBroken = false;
let jobId = 0;
const jobs = new Map<number, (r: { bvh?: Bvh; ms?: number; error?: string }) => void>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./bvh.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; bvh?: Bvh; ms?: number; error?: string }>) => {
        const cb = jobs.get(e.data.id);
        jobs.delete(e.data.id);
        cb?.(e.data);
      };
      worker.onerror = () => {
        workerBroken = true;
        for (const cb of jobs.values()) cb({ error: 'worker failed' });
        jobs.clear();
        worker = null;
      };
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

/** Build a BVH off the main thread when possible. */
export function buildBvhAsync(positions: Float32Array, indices: Uint32Array): Promise<{ bvh: Bvh; ms: number }> {
  const w = getWorker();
  const inline = () => {
    const t0 = performance.now();
    const bvh = buildBvh(positions, indices);
    return { bvh, ms: performance.now() - t0 };
  };
  if (!w) return Promise.resolve(inline());
  return new Promise((resolve) => {
    const id = ++jobId;
    jobs.set(id, (r) => resolve(r.bvh ? { bvh: r.bvh, ms: r.ms ?? 0 } : inline()));
    // copies (the rest pose stays on the main thread)
    w.postMessage({ id, positions: positions.slice(), indices: indices.slice() });
  });
}

// ------------------------------------------------------------------ loading

/** Load (once) the runtime for a mesh node's asset. */
export function loadMesh(asset: Asset | undefined, n: MeshNodeFields, parsed?: MeshModel): Promise<MeshRuntime | null> {
  const key = meshKeyOf(n);
  if (!key) return Promise.resolve(null);
  const have = runtimes.get(key);
  if (have) return Promise.resolve(have);
  const p0 = pending.get(key);
  if (p0) return p0;
  if (errors.has(key)) return Promise.resolve(null);
  const p = (async (): Promise<MeshRuntime | null> => {
    try {
      if (!asset) throw new ModelLoadError(`Model asset ${n.mesh?.asset} is missing from the project`);
      const t0 = performance.now();
      let model = parsed;
      if (!model) {
        const bytes = assetBytes(asset);
        if (!bytes) throw new ModelLoadError(`Model asset ${asset.name ?? asset.id} has no data (file not found next to the project?)`);
        model = parseModelFile(bytes, String(n.mesh?.file ?? asset.name ?? ''));
      }
      const center = (n.mesh?.center ?? [0, 0, 0]).map((x) => +x || 0) as [number, number, number];
      const unitScale = +(n.mesh?.unitScale ?? 1) || 1;
      const rest = evaluatePose(model, { center, unitScale, clip: -1, time: 0 });
      const parseMs = performance.now() - t0;
      const { bvh, ms } = await buildBvhAsync(rest.positions, model.indices);
      const rt: MeshRuntime = { key, assetId: asset.id, model, rest, bvh, center, unitScale, parseMs, bvhMs: ms, version: ++version };
      runtimes.set(key, rt);
      return rt;
    } catch (err) {
      errors.set(key, err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      pending.delete(key);
      for (const cb of listeners) cb(key);
    }
  })();
  pending.set(key, p);
  return p;
}

/** Load every mesh the document's surface nodes reference; resolves when all are ready (or failed). */
export function syncMeshes(doc: PDDocument): Promise<void> {
  const out: Promise<unknown>[] = [];
  for (const n of doc.nodes) {
    if (!isMeshNode(n)) continue;
    const k = meshKeyOf(n);
    if (!k || runtimes.has(k) || errors.has(k)) continue;
    out.push(loadMesh(doc.assets.find((a) => a.id === n.mesh!.asset), n));
  }
  return Promise.all(out).then(() => undefined);
}

/** Forget a failed load so it can be retried (e.g. after the asset was replaced). */
export function retryMesh(n: MeshNodeFields): void {
  const k = meshKeyOf(n);
  if (k) errors.delete(k);
}

/** Install a runtime directly (tests, importers that already parsed and built). */
export function putMeshRuntime(rt: MeshRuntime): void {
  runtimes.set(rt.key, rt);
  for (const cb of listeners) cb(rt.key);
}

// ------------------------------------------------------------------ poses

export function animSettings(n: MeshNodeFields, model: MeshModel): MeshAnimSettings {
  const a = n.meshAnim ?? {};
  const clip = a.clip === undefined ? (model.clips.length ? 0 : -1) : Math.round(+a.clip);
  const loop = a.loop === 'once' || a.loop === 'pingpong' ? a.loop : 'loop';
  return { clip, offset: +(a.offset ?? 0) || 0, speed: a.speed === undefined ? 1 : +a.speed, loop };
}

/** Clip seconds for the node at a project frame, or null when the mesh is at rest (no animation). */
export function meshClipTime(rt: MeshRuntime, n: MeshNodeFields, frame: number, fps: number): { clip: number; time: number } | null {
  if (!rt.model.animated) return null;
  const a = animSettings(n, rt.model);
  const clip = rt.model.clips[a.clip];
  if (!clip || !clip.channels.length) return null;
  return { clip: a.clip, time: clipTime(frame, fps, clip.duration, a) };
}

const poseCache = new Map<string, MeshPose>();
const POSE_CACHE = 16;

/** Pose of a mesh node at a project frame (cached; the rest pose when it does not animate). */
export function meshPoseAt(rt: MeshRuntime, n: MeshNodeFields, frame: number, fps: number): MeshPose {
  const ct = meshClipTime(rt, n, frame, fps);
  if (!ct) return rt.rest;
  const key = `${rt.key}#${rt.version}|${ct.clip}|${ct.time}`;
  let p = poseCache.get(key);
  if (p) {
    poseCache.delete(key);
    poseCache.set(key, p);
    return p;
  }
  p = evaluatePose(rt.model, { center: rt.center, unitScale: rt.unitScale, clip: ct.clip, time: ct.time });
  poseCache.set(key, p);
  while (poseCache.size > POSE_CACHE) poseCache.delete(poseCache.keys().next().value as string);
  return p;
}

const refits = new WeakMap<MeshPose, Float32Array>();

/** BVH bounds for a pose (the rest bounds, or a refit for a deformed pose). */
export function poseBounds(rt: MeshRuntime, pose: MeshPose): Float32Array {
  if (pose === rt.rest) return rt.bvh.bounds;
  let b = refits.get(pose);
  if (!b) {
    b = refitBvh(rt.bvh, pose.positions, rt.model.indices);
    refits.set(pose, b);
  }
  return b;
}

// ------------------------------------------------------------------ editor state read by shapes

export type SilhouetteMode = 'stop' | 'continue' | 'behind';

/**
 * Pen-side state (set by the editor): the frame the viewport shows (pen hits use the pose at that
 * frame), the silhouette behaviour and the "surface behind" resolver.
 */
export const meshEdit = {
  frame: 0,
  fps: 24,
  silhouette: 'stop' as SilhouetteMode,
  /** Hit a surface behind the mesh for a ray given in the mesh's local space (mesh-local point). */
  behind: null as null | ((nodeId: string, origin: number[], dir: number[]) => { point: number[]; normal: number[] } | null),
  /** Distance along the ray of the last hit per node (silhouette "continue at last depth"). */
  lastDepth: new Map<string, number>(),
};

export function resetMeshSilhouette(): void {
  meshEdit.lastDepth.clear();
}

/** Stats for the panel. */
export function meshStats(n: unknown): { triangles: number; vertices: number; parseMs: number; bvhMs: number; nodes: number; clips: string[]; warnings: string[]; skins: number; morphs: number; texture: boolean } | null {
  const rt = meshRuntime(n);
  if (!rt) return null;
  const m = rt.model;
  return {
    triangles: m.triangleCount, vertices: m.vertexCount, parseMs: rt.parseMs, bvhMs: rt.bvhMs, nodes: m.nodes.length,
    clips: m.clips.map((c) => `${c.name} (${c.duration.toFixed(2)} s)`), warnings: m.warnings, skins: m.skins.length,
    morphs: m.parts.reduce((s, p) => s + p.morphPos.length, 0), texture: !!m.texture,
  };
}
