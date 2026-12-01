/**
 * Smears in an evaluated scene: which smears touch a target (draw order), each smear's path in
 * world space (cached by a content signature), and a per-target signature so targets re-bake only
 * when a smear touching them changes (edit, keyed head, moved surface).
 */
import { readParam } from '../../core/properties/resolve';
import type { Id, Stroke } from '../../core/types';
import { ChannelReader, bakeStroke } from '../bake/bakeStroke';
import { SAMPLE_FLOATS, S_NORMAL, S_POS } from '../bake/layout';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { readList } from '../reveal/params';
import { FALLOFF_CODES, makePath, type SmearParams, type SmearPath } from './math';

export const isSmear = (s: Stroke) => s.kind === 'smear';

export interface SceneSmear {
  es: EvaluatedStroke;
  index: number;
  path: SmearPath;
  params: SmearParams;
  affects: 'both' | 'stroke' | 'particles';
  tint: number;
  sig: string;
}

interface SceneIndex {
  /** target id -> smears in draw order */
  byTarget: Map<Id, SceneSmear[]>;
}

const sceneCache = new WeakMap<EvaluatedScene, SceneIndex>();
const pathCache = new Map<Id, { key: string; path: SmearPath }>();

function hashNums(a: ArrayLike<number>): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < a.length; i++) {
    h = Math.imul(h ^ Math.round(a[i] * 1000), 16777619) >>> 0;
  }
  return h;
}

function channelsKey(s: Stroke): string {
  const ch = s.channels ?? {};
  return ['radius', 'strength', 'load', 'carriedR', 'carriedG', 'carriedB'].map((k) => (ch[k] ? hashNums(ch[k].keys.flat().map(Number)) : 0)).join(',');
}

const r = <T>(s: Stroke, p: string) => readParam<T>(s as unknown as Record<string, unknown>, 'stroke', p);

/** World-space path of a smear stroke. */
export function smearPathWorld(stroke: Stroke, model: ArrayLike<number>): SmearPath {
  const key = `${stroke.curve.points.length}:${hashNums(stroke.curve.points)}:${channelsKey(stroke)}:${Array.from(model).map((v) => v.toFixed(4)).join(',')}`;
  const hit = pathCache.get(stroke.id);
  if (hit && hit.key === key) return hit.path;
  const b = bakeStroke(stroke);
  const n = b.count;
  const M = model;
  const pts = new Float64Array(n * 3), nor = new Float64Array(n * 3);
  const radius = new Float64Array(n), strength = new Float64Array(n), load = new Float64Array(n), carried = new Float64Array(n * 3);
  const scale = Math.hypot(M[0], M[1], M[2]) || 1;
  const ch = new ChannelReader(stroke.channels ?? {});
  const has = (k: string) => !!stroke.channels?.[k]?.keys?.length;
  const base = stroke.color ?? [0, 0, 0, 1];
  for (let i = 0; i < n; i++) {
    const o = i * SAMPLE_FLOATS;
    const x = b.data[o + S_POS], y = b.data[o + S_POS + 1], z = b.data[o + S_POS + 2];
    pts[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
    pts[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    pts[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    const nx = b.data[o + S_NORMAL], ny = b.data[o + S_NORMAL + 1], nz = b.data[o + S_NORMAL + 2];
    nor[i * 3] = M[0] * nx + M[4] * ny + M[8] * nz;
    nor[i * 3 + 1] = M[1] * nx + M[5] * ny + M[9] * nz;
    nor[i * 3 + 2] = M[2] * nx + M[6] * ny + M[10] * nz;
    const u = n > 1 ? i / (n - 1) : 0;
    radius[i] = (has('radius') ? ch.read('radius', u) : b.data[o + 3] / 2) * scale;
    strength[i] = has('strength') ? ch.read('strength', u) : 0.6;
    load[i] = has('load') ? ch.read('load', u) : 0;
    carried[i * 3] = has('carriedR') ? ch.read('carriedR', u) : base[0];
    carried[i * 3 + 1] = has('carriedG') ? ch.read('carriedG', u) : base[1];
    carried[i * 3 + 2] = has('carriedB') ? ch.read('carriedB', u) : base[2];
  }
  const path = makePath(pts, { radius, strength, load, carried, normal: nor });
  pathCache.set(stroke.id, { key, path });
  return path;
}

export function smearParams(stroke: Stroke): SmearParams {
  return {
    dragLength: Number(r<number>(stroke, 'smear.dragLength') ?? 120),
    pinch: Number(r<number>(stroke, 'smear.pinch') ?? 1),
    turbulence: Number(r<number>(stroke, 'smear.turbulence') ?? 0),
    falloff: FALLOFF_CODES[String(r<string>(stroke, 'smear.falloff') ?? 'smooth')] ?? 0,
    head: Number(r<number>(stroke, 'reveal.head') ?? 1),
    seed: stroke.seed >>> 0,
  };
}

function strengthScaled(path: SmearPath, k: number): SmearPath {
  if (Math.abs(k - 1) < 1e-9) return path;
  return { ...path, strength: path.strength.map((v) => v * k) };
}

function buildIndex(scene: EvaluatedScene): SceneIndex {
  const byTarget = new Map<Id, SceneSmear[]>();
  scene.strokes.forEach((es, index) => {
    const s = es.stroke;
    if (!isSmear(s) || r<boolean>(s, 'smear.enabled') === false) return;
    const targets = readList((s.smear as Record<string, unknown> | undefined)?.targets);
    if (!targets.length) return;
    const path = strengthScaled(smearPathWorld(s, es.model as ArrayLike<number>), Number(r<number>(s, 'smear.strength') ?? 1));
    const params = smearParams(s);
    const affects = (String(r<string>(s, 'smear.affects') ?? 'both')) as SceneSmear['affects'];
    const tint = Number(r<number>(s, 'smear.tint') ?? 1);
    const sig = `${s.id}|${pathCache.get(s.id)?.key ?? ''}|${JSON.stringify(params)}|${affects}|${tint}|${r<number>(s, 'smear.strength')}`;
    const sm: SceneSmear = { es, index, path, params, affects, tint, sig };
    for (const t of targets) {
      let l = byTarget.get(t);
      if (!l) byTarget.set(t, (l = []));
      l.push(sm);
    }
  });
  return { byTarget };
}

export function smearsFor(scene: EvaluatedScene, strokeId: Id): SceneSmear[] {
  let idx = sceneCache.get(scene);
  if (!idx) sceneCache.set(scene, (idx = buildIndex(scene)));
  return idx.byTarget.get(strokeId) ?? [];
}

/** Signature of everything that decides how the smears displace this target. */
export function targetSignature(scene: EvaluatedScene, es: EvaluatedStroke | undefined, strokeId: Id): string {
  const list = smearsFor(scene, strokeId);
  if (!list.length) return '';
  return list.map((s) => s.sig).join('#') + (es ? '@' + Array.from(es.model as ArrayLike<number>).map((v) => v.toFixed(4)).join(',') : '');
}
