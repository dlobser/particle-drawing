/**
 * Echo copies (spec "echo"): `echo` on a stroke, its groups, its surface, or its layer
 * (core/properties/echo.props.ts). Stateless: copy k of a stroke is
 *
 *   the stroke evaluated at (time - k x timeOffset)               (its own keys, draw-on, forces at that time)
 *   + chosen forces applied k x forceSteps more times: D(D(...p))  (modifiers/force.mod.ts, `__echo.iterations`)
 *   x transform^k (move, rotate about Z, scale, about pivot; stroke-local, cumulative)
 *   head - k x revealOffset;  over curves (x = k / ceil(count)): opacity, width, hue, brightness, scatter, density
 *   fractional count fades the last copy; own grain seed per copy (seedPerCopy)
 *
 * Copies are appended to the evaluated scene (sceneExpanders hook in evaluate.ts) as strokes with id
 * `<id>~e<n>` carrying `__echo` (source id, time, iterations, multipliers); they bake like any stroke,
 * pick as their source, and pass through symmetry (copies x mirrors multiply). Echoes stack: a group's
 * echo multiplies the copies of its strokes' own echoes. At most MAX_ECHO_COPIES copies per stroke.
 */
import { mat4 } from 'gl-matrix';
import { evaluateCurve1D, resolveSlopes, type Curve1D } from '../../curves/curve1d';
import { hashInts } from '../../core/random';
import { readParam } from '../../core/properties/resolve';
import type { Id, Layer, PDDocument, SceneNode, Stroke } from '../../core/types';
import { SAMPLE_FLOATS, S_COLOR, S_DENSITY, S_OPACITY, S_SCATTER, S_WIDTH } from '../bake/layout';
import { evaluateScene, sceneExpanders, type EvaluatedScene, type EvaluatedStroke } from '../evaluate';
import { groupChain } from '../forces/prepare';
import type { EchoForceInfo } from './force.mod';
import { registerModifier } from './registry';

export const MAX_ECHO_COPIES = 256;

export interface EchoSettings {
  enabled: boolean;
  count: number;
  timeOffset: number;
  forceSteps: number;
  forces: Id[];
  move: [number, number, number];
  rotate: number;
  scale: number;
  pivot: [number, number, number];
  revealOffset: number;
  order: 'behind' | 'inFront';
  seedPerCopy: boolean;
  over: Record<'opacity' | 'width' | 'hue' | 'brightness' | 'scatter' | 'density', Curve1D | undefined>;
}

export interface EchoLevel {
  /** Object carrying the echo (stroke, group, surface or layer id). */
  ownerId: Id;
  ownerKind: 'stroke' | 'group' | 'surface' | 'layer';
  settings: EchoSettings;
}

function readEcho(obj: Record<string, unknown>, owner: string): EchoSettings | null {
  if (!obj.echo || typeof obj.echo !== 'object') return null;
  const r = <T>(p: string) => readParam<T>(obj, owner, `echo.${p}`);
  if (r<boolean>('enabled') === false) return null;
  const list = r<unknown>('forces');
  return {
    enabled: true,
    count: Math.max(0, Math.min(MAX_ECHO_COPIES, Number(r('count')) || 0)),
    timeOffset: Number(r('timeOffset')) || 0,
    forceSteps: Math.max(0, Number(r('forceSteps')) || 0),
    forces: Array.isArray(list) ? list.map(String) : typeof list === 'string' ? list.split(/[\s,]+/).filter(Boolean) : [],
    move: ((r<number[]>('transform.move') ?? [0, 0, 0]).map(Number) as [number, number, number]),
    rotate: Number(r('transform.rotate')) || 0,
    scale: Number(r('transform.scale') ?? 1),
    pivot: ((r<number[]>('transform.pivot') ?? [0, 0, 0]).map(Number) as [number, number, number]),
    revealOffset: Number(r('revealOffset')) || 0,
    order: r<string>('order') === 'inFront' ? 'inFront' : 'behind',
    seedPerCopy: r<boolean>('seedPerCopy') !== false,
    over: {
      opacity: r<Curve1D>('over.opacity'), width: r<Curve1D>('over.width'), hue: r<Curve1D>('over.hue'),
      brightness: r<Curve1D>('over.brightness'), scatter: r<Curve1D>('over.scatter'), density: r<Curve1D>('over.density'),
    },
  };
}

/** Echo stack reaching a stroke, inner to outer: stroke, groups, surface (+ ancestors), layer. */
export function echoStack(stroke: Stroke, layer: Layer | undefined, nodes: (id: Id) => SceneNode | undefined): EchoLevel[] {
  const out: EchoLevel[] = [];
  const add = (obj: Record<string, unknown> | undefined, owner: string, kind: EchoLevel['ownerKind']) => {
    if (!obj) return;
    const s = readEcho(obj, owner);
    if (s) out.push({ ownerId: obj.id as Id, ownerKind: kind, settings: s });
  };
  add(stroke as Record<string, unknown>, 'stroke', 'stroke');
  for (const g of groupChain(stroke, nodes)) add(nodes(g) as Record<string, unknown> | undefined, 'node:group', 'group');
  const sn = nodes(stroke.surface);
  if (sn?.type === 'surface') add(sn as Record<string, unknown>, 'node:surface', 'surface');
  add(layer as Record<string, unknown> | undefined, 'layer', 'layer');
  // inner levels can switch an inherited echo off: effectsOff lists the owner id
  const offs = new Set<Id>();
  for (const o of [stroke as Record<string, unknown>, ...groupChain(stroke, nodes).map(nodes), sn, layer as Record<string, unknown> | undefined]) {
    if (Array.isArray(o?.effectsOff)) for (const id of o!.effectsOff as Id[]) offs.add(id);
  }
  return out.filter((l) => l.ownerId === stroke.id || !offs.has(`echo:${l.ownerId}`));
}

export interface EchoCopy {
  /** Copy index tuple per stack level (0 = that level's original). */
  ks: number[];
  /** Frames behind the current time. */
  dt: number;
  iterations: { forces: Id[]; steps: number }[];
  /** Stroke-local matrix (applied after the stroke model). */
  matrix: mat4;
  revealOffset: number;
  opacity: number;
  width: number;
  scatter: number;
  density: number;
  brightness: number;
  hue: number;
  seedOffset: number;
}

function curveAt(c: Curve1D | undefined, x: number, neutral: number): number {
  if (!c || !c.keys?.length) return neutral;
  return evaluateCurve1D(c, x, resolveSlopes(c.keys));
}

/** One step of an echo transform: T(move) T(pivot) Rz S T(-pivot). */
export function echoStepMatrix(s: EchoSettings): mat4 {
  const m = mat4.create();
  mat4.translate(m, m, s.move);
  mat4.translate(m, m, s.pivot);
  mat4.rotateZ(m, m, (s.rotate * Math.PI) / 180);
  mat4.scale(m, m, [s.scale, s.scale, s.scale]);
  mat4.translate(m, m, [-s.pivot[0], -s.pivot[1], -s.pivot[2]]);
  return m;
}

export function copyCountOf(stack: EchoLevel[]): number {
  return stack.reduce((n, l) => n * (Math.ceil(l.settings.count) + 1), 1) - 1;
}

/**
 * All copies of a stack (originals excluded), in draw order "nearest first" (copy 1 before copy 2).
 * Pure; truncated to MAX_ECHO_COPIES.
 */
export function composeEcho(stack: EchoLevel[]): { copies: EchoCopy[]; truncated: boolean } {
  let list: EchoCopy[] = [{ ks: [], dt: 0, iterations: [], matrix: mat4.create(), revealOffset: 0, opacity: 1, width: 1, scatter: 1, density: 1, brightness: 1, hue: 0, seedOffset: 0 }];
  let truncated = false;
  for (const level of stack) {
    const s = level.settings;
    const n = Math.ceil(s.count - 1e-9);
    const step = echoStepMatrix(s);
    const next: EchoCopy[] = [];
    for (let k = 0; k <= n; k++) {
      let Mk = mat4.create();
      for (let i = 0; i < k; i++) Mk = mat4.multiply(mat4.create(), step, Mk);
      const x = n > 0 ? k / n : 0;
      const fade = k === n && s.count < n ? s.count - (n - 1) : 1;
      for (const c of list) {
        if (next.length > MAX_ECHO_COPIES) {
          truncated = true;
          break;
        }
        next.push({
          ks: [...c.ks, k],
          dt: c.dt + k * s.timeOffset,
          iterations: [...c.iterations, { forces: s.forces, steps: Math.round(k * s.forceSteps) }],
          // outer level transforms apply after the inner ones
          matrix: mat4.multiply(mat4.create(), Mk, c.matrix),
          revealOffset: c.revealOffset + k * s.revealOffset,
          opacity: c.opacity * (k ? curveAt(s.over.opacity, x, 1) * fade : 1),
          width: c.width * (k ? curveAt(s.over.width, x, 1) : 1),
          scatter: c.scatter * (k ? curveAt(s.over.scatter, x, 1) : 1),
          density: c.density * (k ? curveAt(s.over.density, x, 1) : 1),
          brightness: c.brightness * (k ? curveAt(s.over.brightness, x, 1) : 1),
          hue: c.hue + (k ? curveAt(s.over.hue, x, 0) : 0),
          seedOffset: s.seedPerCopy ? (c.seedOffset * 31 + k * 7919) >>> 0 : c.seedOffset,
        });
      }
    }
    list = next;
  }
  const copies = list.filter((c) => c.ks.some((k) => k > 0));
  if (copies.length > MAX_ECHO_COPIES) {
    copies.length = MAX_ECHO_COPIES;
    truncated = true;
  }
  return { copies, truncated };
}

/** Set on copy strokes (`stroke.__echo`). */
export interface EchoCopyInfo extends EchoForceInfo {
  index: number;
  copy: EchoCopy;
}

let expanding = false;
const warned = new Set<Id>();
/** Strokes whose echo stack exceeded the copy limit in the last evaluation (for the panel warning). */
export const echoOverLimit = new Set<Id>();

function expandEchoes(scene: EvaluatedScene, doc: PDDocument): void {
  if (expanding || scene.simple) return; // simple mode: no echo copies
  const nodes = (id: Id) => scene.nodes.get(id);
  const base = scene.strokes.slice();
  if (!base.some((es) => echoStack(es.stroke, es.layer, nodes).length)) return;
  expanding = true;
  try {
    const scenes = new Map<number, EvaluatedScene>([[scene.time, scene]]);
    const sceneAt = (t: number) => {
      let s = scenes.get(t);
      if (!s) scenes.set(t, (s = evaluateScene(doc, t)));
      return s;
    };
    const out: EvaluatedStroke[] = [];
    for (const es of base) {
      const stack = echoStack(es.stroke, es.layer, nodes);
      if (!stack.length) {
        out.push(es);
        continue;
      }
      const { copies, truncated } = composeEcho(stack);
      if (truncated) {
        echoOverLimit.add(es.stroke.id);
        if (!warned.has(es.stroke.id)) console.warn(`[echo] stroke ${es.stroke.id}: more than ${MAX_ECHO_COPIES} echo copies, extra copies dropped`);
        warned.add(es.stroke.id);
      } else echoOverLimit.delete(es.stroke.id);
      const made: EvaluatedStroke[] = [];
      copies.forEach((c, n) => {
        const t = scene.time - c.dt;
        const sc = sceneAt(t);
        const src = sc.strokes.find((s) => s.stroke.id === es.stroke.id);
        if (!src) return; // not on screen at that time
        const s = src.stroke;
        const copy: Stroke = { ...s, id: `${s.id}~e${n + 1}`, seed: c.seedOffset ? hashInts(s.seed, c.seedOffset) : s.seed };
        if (c.revealOffset !== 0) {
          const head = s.reveal !== undefined ? Number(readParam(s as Record<string, unknown>, 'stroke', 'reveal.head')) : 1;
          copy.reveal = { ...((s.reveal as object | undefined) ?? { mode: 'whole' }), head: head - c.revealOffset };
        }
        const info: EchoCopyInfo = { source: s.id, time: t, scene: sc, iterations: c.iterations, index: n + 1, copy: c };
        copy.__echo = info;
        made.push({ stroke: copy, layer: es.layer, layerIndex: es.layerIndex, model: mat4.multiply(mat4.create(), src.model, c.matrix), animated: true });
      });
      const order = stack[0].settings.order;
      if (order === 'inFront') out.push(es, ...made);
      else out.push(...made.reverse(), es);
    }
    scene.strokes.length = 0;
    scene.strokes.push(...out);
  } finally {
    expanding = false;
  }
}

sceneExpanders.push(expandEchoes);

/** Over-copy multipliers on the baked samples (after forces). */
export function applyEchoOver(data: Float32Array, count: number, c: EchoCopy): void {
  const cos = Math.cos((c.hue * Math.PI) / 180), sin = Math.sin((c.hue * Math.PI) / 180);
  for (let i = 0; i < count; i++) {
    const o = i * SAMPLE_FLOATS;
    data[o + S_WIDTH] *= c.width;
    data[o + S_OPACITY] *= c.opacity;
    data[o + S_SCATTER] *= c.scatter;
    data[o + S_DENSITY] *= c.density;
    let r = data[o + S_COLOR], g = data[o + S_COLOR + 1], b = data[o + S_COLOR + 2];
    if (c.hue !== 0) {
      // hue rotation in YIQ-like space (cheap, keeps luminance)
      const y = 0.299 * r + 0.587 * g + 0.114 * b, ii = 0.596 * r - 0.274 * g - 0.322 * b, q = 0.211 * r - 0.523 * g + 0.312 * b;
      const i2 = ii * cos - q * sin, q2 = ii * sin + q * cos;
      r = y + 0.956 * i2 + 0.621 * q2;
      g = y - 0.272 * i2 - 0.647 * q2;
      b = y - 1.106 * i2 + 1.703 * q2;
    }
    data[o + S_COLOR] = Math.max(0, r * c.brightness);
    data[o + S_COLOR + 1] = Math.max(0, g * c.brightness);
    data[o + S_COLOR + 2] = Math.max(0, b * c.brightness);
  }
}

registerModifier({
  id: 'echo',
  dynamic: 'echo',
  label: 'Echo copies',
  order: 40,
  appliesTo: (stroke) => stroke.__echo !== undefined,
  timeDependent: true,
  displace(baked, stroke) {
    const info = stroke.__echo as EchoCopyInfo | undefined;
    if (info) applyEchoOver(baked.data, baked.count, info.copy);
  },
});

/** Source stroke id of an evaluated stroke (echo copies -> their original). */
export const echoSourceId = (s: Stroke): Id => (s.__echo as EchoCopyInfo | undefined)?.source ?? s.id;
