/**
 * Driver evaluation: a pure function of (document, time). For every driven node the base value
 * (keyed track at t, else the stored value, else the registered default) runs through its stack.
 * Values of other properties (Link sources, prop() references, delays, valueAt) are computed on
 * demand with a memo per (node, time); loops found by the graph fall back to the base value and
 * carry an error naming the properties involved.
 *
 *   const r = evaluateDrivers(doc, frame);          // r.values: [{ target, path, value }], r.errors
 *   drivenValueAt(doc, target, path, frame)         // one property (curve view, bake to keys)
 */
import { evaluateCurve1D, type Curve1D } from '../../curves/curve1d';
import { evaluateTrackObject, type TrackLike } from '../../curves/keyframes';
import { signalAt } from '../audio/signals';
import { channelNeutral } from '../channels';
import { evaluateExpression, type ExprEnv } from '../expr/evaluate';
import { findById, findStrokeHome } from '../lookup';
import { getByPath } from '../path';
import { resolveProperty } from '../properties/resolve';
import { hashString } from '../random';
import { SETTINGS_ID, type Id, type PDDocument, type Stroke, type Track } from '../types';
import { driverGraph, nodeKey, objectIdByName, orderIds, siblingsOf, splitKey, type DriverGraph, type GraphNode } from './graph';
import { applyDriverStep, fbmNoise, mapThrough, randomStep, waveValue } from './signals';
import type { Driver, IndexDriver } from './types';

/** Samples along the line for driven channel curves. */
export const CHANNEL_SAMPLES = 33;

export interface DriverValue {
  target: Id;
  path: string;
  /** number, or a Curve1D for `channels.*` paths. */
  value: unknown;
}

export interface DriverEvaluation {
  values: DriverValue[];
  /** node key -> first error (plain words). */
  errors: Map<string, string>;
  graph: DriverGraph;
}

export interface DriverOptions {
  /**
   * Base value (keyed, before drivers) of a property at time t, or undefined to use the default
   * reader (tracks, stored value, registry default). evaluateScene passes its keyed copies here.
   */
  baseAt?: (target: Id, path: string, t: number) => unknown;
}

const isChannel = (path: string) => path.startsWith('channels.') && path.split('.').length === 2;

// ---------------------------------------------------------------- base values

const trackIndex = new WeakMap<Track[], { sig: string; map: Map<string, Track> }>();
function tracksByKey(doc: PDDocument): Map<string, Track> {
  // the array is mutated in place by commands: rebuild when membership or mute / solo changed
  let sig = '';
  for (const t of doc.tracks) sig += `${t.id}${t.keys.length ? '' : '0'}${t.mute ? 'm' : ''}${t.solo ? 's' : ''},`;
  const hit = trackIndex.get(doc.tracks);
  if (hit && hit.sig === sig) return hit.map;
  const map = new Map<string, Track>();
  const solo = doc.tracks.some((t) => t.solo === true);
  for (const t of doc.tracks) if (t.keys.length && !t.mute && (!solo || t.solo)) map.set(nodeKey(t.target, t.path), t);
  trackIndex.set(doc.tracks, { sig, map });
  return map;
}

/** Keyed value at t, else stored value, else registry default. */
export function defaultBaseAt(doc: PDDocument, target: Id, path: string, t: number): unknown {
  const tr = tracksByKey(doc).get(nodeKey(target, path));
  if (tr) {
    const v = evaluateTrackObject(tr as TrackLike, t);
    if (v !== undefined) return v;
  }
  const obj = target === SETTINGS_ID ? doc.settings : findById(doc, target);
  if (!obj) return undefined;
  const v = getByPath(obj, path);
  if (v !== undefined) return v;
  if (isChannel(path)) return undefined;
  return resolveProperty(doc, target, path)?.def?.default;
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return undefined;
}

// ---------------------------------------------------------------- per-object facts

function strokeLength(s: Stroke): number {
  const p = s.curve?.points ?? [];
  let len = 0;
  for (let i = 9; i + 2 < p.length; i += 9) {
    // chord + control polygon average approximates the Bezier length well enough for expressions
    const ax = p[i - 9], ay = p[i - 8], az = p[i - 7];
    const o = [p[i - 3], p[i - 2], p[i - 1]], n = [p[i + 3], p[i + 4], p[i + 5]];
    const bx = p[i], by = p[i + 1], bz = p[i + 2];
    const chord = Math.hypot(bx - ax, by - ay, bz - az);
    const poly = Math.hypot(o[0] - ax, o[1] - ay, o[2] - az) + Math.hypot(n[0] - o[0], n[1] - o[1], n[2] - o[2]) + Math.hypot(bx - n[0], by - n[1], bz - n[2]);
    len += (chord + poly) / 2;
  }
  return len;
}

function objectSeed(doc: PDDocument, id: Id): number {
  const s = findById<{ seed?: number }>(doc, id);
  return typeof s?.seed === 'number' ? s.seed : hashString(id) % 10007;
}

function parentOf(doc: PDDocument, id: Id): Id | null {
  const s = doc.strokes.find((x) => x.id === id);
  if (s) return (s.group as Id | undefined) ?? s.surface ?? null;
  return doc.nodes.find((n) => n.id === id)?.parent ?? null;
}

function cameraAt(doc: PDDocument, frame: number): Id | null {
  const cuts = Array.isArray(doc.settings.cameraCuts) ? (doc.settings.cameraCuts as { t: number; camera: Id }[]) : [];
  let cam: Id | null = null;
  for (const c of [...cuts].sort((a, b) => a.t - b.t)) if (c.t <= frame) cam = c.camera;
  return cam ?? doc.nodes.find((n) => n.type === 'camera')?.id ?? null;
}

// ---------------------------------------------------------------- evaluator

class Evaluator {
  private memo = new Map<string, unknown>();
  private visiting = new Set<string>();
  readonly errors = new Map<string, string>();
  private fps: number;
  private indexCache = new Map<string, { index: number; count: number }>();

  constructor(private doc: PDDocument, readonly graph: DriverGraph, private baseAt: (target: Id, path: string, t: number) => unknown) {
    this.fps = doc.settings.fps || 24;
  }

  base(target: Id, path: string, t: number): unknown {
    const v = this.baseAt(target, path, t);
    return v === undefined ? defaultBaseAt(this.doc, target, path, t) : v;
  }

  /** Final value of a node at t (drivers applied; `limit` = only the first n drivers). */
  value(key: string, t: number, limit = Infinity, u?: number): unknown {
    const { target, path } = splitKey(key);
    const node = this.graph.nodes.get(key);
    if (!node || this.graph.cycles.has(key)) {
      if (node && this.graph.cycles.has(key)) this.errors.set(key, this.graph.cycles.get(key)!);
      const b = this.base(target, path, t);
      if (isChannel(path) && u !== undefined) return channelAt(b, path, u);
      return b;
    }
    const mk = `${key}@${t}@${limit}@${u ?? ''}`;
    if (this.memo.has(mk)) return this.memo.get(mk);
    if (this.visiting.has(mk)) throw new Error(`Loop through ${key}`);
    this.visiting.add(mk);
    try {
      const base = this.base(target, path, t);
      let out: unknown;
      if (isChannel(path)) {
        out = u !== undefined ? this.run(node, channelAt(base, path, u), t, limit, u) : this.channel(node, base, t, limit);
      } else {
        const b = toNumber(base);
        out = b === undefined ? base : this.finish(target, path, this.run(node, b, t, limit, undefined));
      }
      this.memo.set(mk, out);
      return out;
    } finally {
      this.visiting.delete(mk);
    }
  }

  private finish(target: Id, path: string, v: number): number {
    const def = resolveProperty(this.doc, target, path)?.def;
    let x = v;
    if (def?.type === 'int') x = Math.round(x);
    if (def?.min !== undefined) x = Math.max(def.min, x);
    if (def?.max !== undefined) x = Math.min(def.max, x);
    return x;
  }

  private channel(node: GraphNode, base: unknown, t: number, limit: number): Curve1D {
    const keys: [number, number][] = [];
    for (let i = 0; i < CHANNEL_SAMPLES; i++) {
      const u = i / (CHANNEL_SAMPLES - 1);
      keys.push([u, this.run(node, channelAt(base, node.path, u), t, limit, u)]);
    }
    return { keys };
  }

  private run(node: GraphNode, base: number, t: number, limit: number, u: number | undefined): number {
    let v = base;
    let i = 0;
    for (const layer of node.layers) {
      for (const d of layer.stack) {
        if (i++ >= limit) return v;
        if (!d.enabled) continue;
        try {
          const s = this.signal(node, d, v, base, t, u, i);
          if (Number.isFinite(s)) v = applyDriverStep(v, s, d.mode, d.amount ?? 1);
        } catch (e) {
          if (!this.errors.has(node.key)) this.errors.set(node.key, (e as Error).message);
          if (d.type === 'expression') v = base; // a broken formula falls back to the base value
        }
      }
    }
    return v;
  }

  private indexInfo(node: GraphNode, d: IndexDriver): { index: number; count: number } {
    const ck = `${node.key}|${d.order}|${d.seed ?? 1}`;
    let hit = this.indexCache.get(ck);
    if (!hit) {
      const ids = node.members ? node.members.ids : orderIds(this.doc, siblingsOf(this.doc, node.target), d.order, d.seed ?? 1);
      const order = node.members ? orderIds(this.doc, ids, d.order, d.seed ?? 1) : ids;
      hit = { index: Math.max(0, order.indexOf(node.target)), count: Math.max(1, order.length) };
      this.indexCache.set(ck, hit);
    }
    return hit;
  }

  private objSeed(node: GraphNode): number {
    return node.members ? objectSeed(this.doc, node.target) : 0;
  }

  private signal(node: GraphNode, d: Driver, v: number, base: number, t: number, u: number | undefined, position: number): number {
    switch (d.type) {
      case 'audio': {
        if (!d.track) throw new Error('Choose an audio track for this driver');
        const x = signalAt(this.doc, d.track, d.signal || 'level', t - (d.delay ?? 0));
        return mapThrough(x, d.rangeIn ?? [0, 1], d.curve, d.rangeOut ?? [0, 1]);
      }
      case 'noise': {
        const seed = ((d.seed ?? 1) * 2654435761 + this.objSeed(node)) >>> 0;
        return fbmNoise(t / this.fps, d.frequency ?? 1, d.octaves ?? 1, seed, (d.loop ?? 0) > 0 ? d.loop / this.fps : 0);
      }
      case 'wave': {
        const period = Math.max(1e-3, d.period ?? 24);
        return waveValue(d.shape ?? 'sine', t / period + (d.phase ?? 0), d.duty ?? 0.25) + (d.bias ?? 0);
      }
      case 'random':
        return randomStep(t, d.hold ?? 1, d.seed ?? 1, d.range ?? [0, 1], this.objSeed(node));
      case 'link': {
        if (!d.source || !d.path) throw new Error('Choose the property this one follows');
        const x = toNumber(this.value(nodeKey(d.source, d.path), t - (d.delay ?? 0)));
        if (x === undefined) throw new Error(`${d.path} is not a number, so it cannot be followed`);
        return mapThrough(x, d.rangeIn, d.curve, d.rangeOut);
      }
      case 'index': {
        const { index, count } = this.indexInfo(node, d);
        const x = count > 1 ? index / (count - 1) : 0;
        const y = d.curve?.keys?.length ? evaluateCurve1D(d.curve, x) : x;
        const r = d.range ?? [0, 1];
        return r[0] + (r[1] - r[0]) * y;
      }
      case 'expression':
        return evaluateExpression(d.expr, this.env(node, v, base, t, u, position - 1, d.amount ?? 1));
    }
    return v;
  }

  private env(node: GraphNode, v: number, base: number, t: number, u: number | undefined, limit: number, amount: number): ExprEnv {
    const doc = this.doc;
    const fps = this.fps;
    const id = node.target;
    const stroke = doc.strokes.find((s) => s.id === id);
    const home = stroke ? findStrokeHome(doc, id) : undefined;
    // index / count: members of the entry, else siblings in drawn order
    const ids = node.members?.ids ?? siblingsOf(doc, id);
    const vars: ExprEnv['vars'] = {
      time: t / fps, frame: t, fps, duration: (doc.settings.frames || 0) / fps,
      value: v, base, amount,
      index: Math.max(0, ids.indexOf(id)), count: Math.max(1, ids.length),
      seed: objectSeed(doc, id),
      age: (t - (home?.drawing.start ?? 0)) / fps,
      head: toNumber(this.base(id, 'reveal.head', t)) ?? 1,
    };
    if (u !== undefined) vars.u = u;
    if (stroke) vars.length = strokeLength(stroke);
    return {
      vars,
      objects: { self: id, parent: parentOf(doc, id), camera: cameraAt(doc, t) },
      valueAt: (sec) => {
        const r = this.value(node.key, sec * fps, limit, u);
        const n = typeof r === 'number' ? r : toNumber(isChannel(node.path) ? channelAt(r, node.path, u ?? 0.5) : r);
        if (n === undefined) throw new Error('valueAt() works on numbers only');
        return n;
      },
      prop: (object, path, byName) => {
        const oid = byName ? objectIdByName(doc, object) : object;
        if (!oid || (oid !== SETTINGS_ID && !findById(doc, oid))) throw new Error(byName ? `There is no object named "${object}"` : 'The object this formula refers to was deleted');
        const key = nodeKey(oid, path);
        if (this.graph.cycles.has(key) && this.graph.cycles.has(node.key)) throw new Error(this.graph.cycles.get(node.key)!);
        const r = this.value(key, t, Infinity, isChannel(path) ? u ?? 0.5 : undefined);
        const n = toNumber(r);
        if (n === undefined) throw new Error(r === undefined ? `"${path}" is not a property of ${byName ? object : 'that object'}` : `"${path}" is not a number`);
        return n;
      },
      audio: (track, signal) => signalAt(doc, track, signal, t),
      marker: (name) => {
        const m = Array.isArray(doc.settings.markers) ? (doc.settings.markers as { frame: number; label?: string }[]).find((x) => x.label === name) : undefined;
        return m ? m.frame / fps : undefined;
      },
    };
  }
}

function channelAt(base: unknown, path: string, u: number): number {
  const c = base as Curve1D | undefined;
  if (c && Array.isArray(c.keys) && c.keys.length) return evaluateCurve1D(c, u);
  return channelNeutral(path.slice('channels.'.length));
}

/** Evaluate every driven property at time t (frames). */
export function evaluateDrivers(doc: PDDocument, t: number, opt: DriverOptions = {}): DriverEvaluation {
  const graph = driverGraph(doc);
  const empty = { values: [], errors: new Map<string, string>(), graph };
  if (!graph.nodes.size) return empty;
  const ev = new Evaluator(doc, graph, opt.baseAt ?? (() => undefined));
  const values: DriverValue[] = [];
  const keys = [...graph.order, ...graph.cycles.keys()];
  for (const key of keys) {
    const { target, path } = splitKey(key);
    if (target !== SETTINGS_ID && !findById(doc, target)) continue;
    try {
      const value = ev.value(key, t);
      if (!graph.cycles.has(key) && value !== undefined) values.push({ target, path, value });
      else if (graph.cycles.has(key)) ev.errors.set(key, graph.cycles.get(key)!);
    } catch (e) {
      ev.errors.set(key, (e as Error).message);
    }
  }
  return { values, errors: ev.errors, graph };
}

/** One property's final value at time t, with its error (null when fine). */
export function drivenValueAt(doc: PDDocument, target: Id, path: string, t: number, opt: DriverOptions = {}): { value: unknown; error: string | null } {
  const graph = driverGraph(doc);
  const ev = new Evaluator(doc, graph, opt.baseAt ?? (() => undefined));
  const key = nodeKey(target, path);
  try {
    const value = ev.value(key, t);
    return { value, error: ev.errors.get(key) ?? graph.cycles.get(key) ?? null };
  } catch (e) {
    return { value: ev.base(target, path, t), error: (e as Error).message };
  }
}

/** Is a property driven (by its own entry or through a members entry)? */
export function isDriven(doc: PDDocument, target: Id, path: string): boolean {
  return driverGraph(doc).nodes.has(nodeKey(target, path));
}
