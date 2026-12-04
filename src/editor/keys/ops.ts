/**
 * Key editing operations shared by the dope sheet and the curve view. Pure functions over the
 * document's tracks (no DOM), wrapped in one undoable command type, `tracksEdit`, which snapshots
 * the key arrays of the tracks it touches (and any tracks it creates or removes).
 *
 * Keys are addressed by id (`Keyframe.id`). `ensureKeyIds` gives id-less keys an id (inert metadata).
 */
import { newId, type Command, type Id, type PDDocument, type Track } from '../../core';
import { clone } from '../../core/path';
import { markStructureChanged } from '../../core/lookup';
import { evaluateTrackObject, keySlope, type Keyframe, type KeyValue, type TangentMode, type TrackLike } from '../../curves/keyframes';
import { valueNoise1D } from '../../core/random';

export type KeySel = ReadonlySet<string>;

/** Assign ids to keys that have none (not an undo step: ids are inert). Returns true if any changed. */
export function ensureKeyIds(doc: PDDocument): boolean {
  let changed = false;
  for (const tr of doc.tracks) for (const k of tr.keys) if (!k.id) {
    k.id = newId('ky');
    changed = true;
  }
  return changed;
}

export const sortTrack = (tr: Track) => tr.keys.sort((a, b) => a.t - b.t);

/** Shape-key tracks (core/tween/shapeKeys.ts): keys carry shapes, values are not edited by value tools. */
const isShape = (tr: Track) => tr.path === 'shape';

export interface KeyHit {
  track: Track;
  key: Keyframe;
  index: number;
}

export function selectedKeys(doc: PDDocument, sel: KeySel): KeyHit[] {
  const out: KeyHit[] = [];
  if (!sel.size) return out;
  for (const track of doc.tracks) track.keys.forEach((key, index) => key.id && sel.has(key.id) && out.push({ track, key, index }));
  return out;
}

export function tracksWithSelection(doc: PDDocument, sel: KeySel): Track[] {
  return doc.tracks.filter((t) => t.keys.some((k) => k.id && sel.has(k.id)));
}

// ---------------------------------------------------------------------------------------------
// Undoable command

interface TrackSnap {
  id: Id;
  keys: Keyframe[];
  rest: Omit<Track, 'keys'>;
}

/**
 * Run `fn` against the document; undo restores every track it touched (by snapshot), including
 * tracks it added (removed on undo) and tracks it removed (re-inserted on undo).
 */
export function tracksEdit(label: string, fn: (doc: PDDocument) => void): Command {
  let before: TrackSnap[] | null = null;
  let after: TrackSnap[] | null = null;
  const snap = (doc: PDDocument): TrackSnap[] => doc.tracks.map((t) => {
    const { keys, ...rest } = t;
    return { id: t.id, keys: clone(keys), rest: clone(rest) };
  });
  const restore = (doc: PDDocument, s: TrackSnap[]) => {
    const byId = new Map(doc.tracks.map((t) => [t.id, t]));
    doc.tracks.length = 0;
    for (const x of s) {
      const t = byId.get(x.id) ?? ({ id: x.id } as Track);
      for (const k of Object.keys(t)) delete (t as Record<string, unknown>)[k];
      Object.assign(t, clone(x.rest), { keys: clone(x.keys) });
      doc.tracks.push(t);
    }
    markStructureChanged(doc);
  };
  let touched: Id[] = [];
  return {
    label,
    do(doc) {
      if (after) {
        restore(doc, after);
        return;
      }
      before = snap(doc);
      fn(doc);
      for (const t of doc.tracks) sortTrack(t);
      after = snap(doc);
      const ids = new Set<Id>();
      const b = new Map(before.map((x) => [x.id, x]));
      const a = new Map(after.map((x) => [x.id, x]));
      for (const x of after) if (!b.has(x.id) || JSON.stringify(b.get(x.id)) !== JSON.stringify(x)) ids.add(x.rest.target as Id), ids.add(x.id);
      for (const x of before) if (!a.has(x.id)) ids.add(x.rest.target as Id), ids.add(x.id);
      touched = [...ids];
    },
    undo(doc) {
      if (before) restore(doc, before);
    },
    touched: () => ({ ids: touched, structural: true }),
  };
}

// ---------------------------------------------------------------------------------------------
// Value helpers

export const mapValue = (v: KeyValue, f: (x: number, c: number) => number): KeyValue =>
  typeof v === 'number' ? f(v, 0) : v.map((x, c) => f(x, c));

export const lerpValue = (a: KeyValue, b: KeyValue, t: number): KeyValue =>
  typeof a === 'number' ? a + ((b as number) - a) * t : a.map((x, c) => x + (((b as number[])[c] ?? x) - x) * t);

const EPS = 1e-6;

/** Remove unselected keys that collide (same time) with selected keys. */
function resolveCollisions(tr: Track, sel: KeySel) {
  const selTimes = tr.keys.filter((k) => k.id && sel.has(k.id)).map((k) => k.t);
  tr.keys = tr.keys.filter((k) => (k.id && sel.has(k.id)) || !selTimes.some((t) => Math.abs(t - k.t) < EPS));
  // two keys on the same time: keep the last one listed
  const seen = new Map<number, number>();
  tr.keys.forEach((k, i) => seen.set(Math.round(k.t * 1e4), i));
  const keep = new Set(seen.values());
  tr.keys = tr.keys.filter((_, i) => keep.has(i));
  sortTrack(tr);
}

// ---------------------------------------------------------------------------------------------
// Time operations

/** Move selected keys by dt. Ripple: unselected keys after the selection on the same tracks move too. */
export function moveKeys(doc: PDDocument, sel: KeySel, dt: number, ripple = false): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock) continue;
    const selKeys = tr.keys.filter((k) => k.id && sel.has(k.id));
    const last = Math.max(...selKeys.map((k) => k.t));
    for (const k of tr.keys) {
      const isSel = k.id && sel.has(k.id);
      if (isSel || (ripple && k.t > last + EPS)) k.t += dt;
    }
    resolveCollisions(tr, sel);
  }
}

/** Scale the times of selected keys about `pivot`. Ripple shifts later keys by the change in span end. */
export function scaleKeys(doc: PDDocument, sel: KeySel, pivot: number, factor: number, ripple = false): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock) continue;
    const selKeys = tr.keys.filter((k) => k.id && sel.has(k.id));
    const last = Math.max(...selKeys.map((k) => k.t));
    const shift = pivot + (last - pivot) * factor - last;
    for (const k of tr.keys) {
      if (k.id && sel.has(k.id)) k.t = pivot + (k.t - pivot) * factor;
      else if (ripple && k.t > last + EPS) k.t += shift;
    }
    resolveCollisions(tr, sel);
  }
}

export function deleteKeys(doc: PDDocument, sel: KeySel, removeEmptyTracks = true): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock) continue;
    tr.keys = tr.keys.filter((k) => !(k.id && sel.has(k.id)));
  }
  if (removeEmptyTracks) {
    const keep = doc.tracks.filter((t) => t.keys.length > 0);
    doc.tracks.length = 0;
    doc.tracks.push(...keep);
  }
}

/** Duplicate selected keys in place (new ids); returns old id -> new id. Move the copies afterwards. */
export function duplicateKeys(doc: PDDocument, sel: KeySel): Map<string, string> {
  const map = new Map<string, string>();
  for (const tr of tracksWithSelection(doc, sel)) {
    const copies = tr.keys.filter((k) => k.id && sel.has(k.id)).map((k) => {
      const c = clone(k);
      c.id = newId('ky');
      map.set(k.id!, c.id);
      return c;
    });
    tr.keys.push(...copies);
    sortTrack(tr);
  }
  return map;
}

/**
 * Stagger: offset the selected keys of each object by i x n frames, objects in `order` (selection
 * order). Objects not listed keep their keys; extra objects follow in track order.
 */
export function staggerKeys(doc: PDDocument, sel: KeySel, n: number, order: Id[]): void {
  const targets: Id[] = [];
  for (const id of order) if (!targets.includes(id)) targets.push(id);
  for (const tr of tracksWithSelection(doc, sel)) if (!targets.includes(tr.target)) targets.push(tr.target);
  const withSel = new Set(tracksWithSelection(doc, sel).map((t) => t.target));
  const active = targets.filter((t) => withSel.has(t));
  active.forEach((target, i) => {
    for (const tr of doc.tracks) {
      if (tr.target !== target || tr.lock) continue;
      for (const k of tr.keys) if (k.id && sel.has(k.id)) k.t += i * n;
      resolveCollisions(tr, sel);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Clipboard

export interface ClipTrack {
  target: Id;
  path: string;
  space?: Track['space'];
  /** Times relative to the earliest copied key. */
  keys: Keyframe[];
}
export interface KeyClip {
  span: number;
  tracks: ClipTrack[];
}

export function copyKeys(doc: PDDocument, sel: KeySel): KeyClip | null {
  const hits = selectedKeys(doc, sel);
  if (!hits.length) return null;
  const t0 = Math.min(...hits.map((h) => h.key.t));
  const t1 = Math.max(...hits.map((h) => h.key.t));
  const tracks: ClipTrack[] = [];
  for (const tr of tracksWithSelection(doc, sel)) {
    tracks.push({
      target: tr.target, path: tr.path, space: tr.space,
      keys: tr.keys.filter((k) => k.id && sel.has(k.id)).map((k) => ({ ...clone(k), t: k.t - t0 })),
    });
  }
  return { span: t1 - t0, tracks };
}

export interface PasteOptions {
  /** Remove existing keys in [at, at + span] first. */
  replace?: boolean;
  /** Mirror the timing. */
  reversed?: boolean;
  /** Paste onto these objects (matched by property path) instead of the copied ones. */
  targets?: Id[];
}

/** Paste a clip at time `at`; returns the ids of the pasted keys. */
export function pasteKeys(doc: PDDocument, clip: KeyClip, at: number, opt: PasteOptions = {}): string[] {
  const ids: string[] = [];
  const sources = [...new Set(clip.tracks.map((t) => t.target))];
  const mapTarget = (src: Id): Id[] => {
    if (!opt.targets?.length) return [src];
    // one copied object -> every target; several -> pair by order
    if (sources.length === 1) return opt.targets;
    const i = sources.indexOf(src);
    return opt.targets[i] ? [opt.targets[i]] : [];
  };
  for (const ct of clip.tracks) {
    for (const target of mapTarget(ct.target)) {
      let tr = doc.tracks.find((t) => t.target === target && t.path === ct.path);
      if (!tr) {
        tr = { id: newId('tr'), target, path: ct.path, keys: [], ...(ct.space ? { space: ct.space } : {}) };
        doc.tracks.push(tr);
      }
      if (tr.lock) continue;
      if (opt.replace) tr.keys = tr.keys.filter((k) => k.t < at - EPS || k.t > at + clip.span + EPS);
      for (const k of ct.keys) {
        const c = clone(k);
        c.id = newId('ky');
        c.t = at + (opt.reversed ? clip.span - k.t : k.t);
        if (opt.reversed) {
          // swap tangent sides so eases mirror
          [c.in, c.out] = [k.out === 'stepped' ? undefined : k.out, k.in];
          [c.inSlope, c.outSlope] = [k.outSlope === undefined ? undefined : mapValue(k.outSlope, (x) => -x), k.inSlope === undefined ? undefined : mapValue(k.inSlope, (x) => -x)];
          [c.inWeight, c.outWeight] = [k.outWeight, k.inWeight];
        }
        tr.keys = tr.keys.filter((x) => Math.abs(x.t - c.t) > EPS);
        tr.keys.push(c);
        ids.push(c.id);
      }
      sortTrack(tr);
    }
  }
  markStructureChanged(doc);
  return ids;
}

// ---------------------------------------------------------------------------------------------
// Tangents and curve tools

export type TangentChoice = TangentMode | 'broken' | 'unified' | 'weighted' | 'unweighted';

export function setTangents(doc: PDDocument, sel: KeySel, choice: TangentChoice, side: 'in' | 'out' | 'both' = 'both'): void {
  for (const h of selectedKeys(doc, sel)) {
    if (h.track.lock) continue;
    const k = h.key;
    if (isShape(h.track)) {
      // shape key types: free = custom (speed 1), weighting does not apply
      if (choice === 'weighted' || choice === 'unweighted') continue;
      const mode = choice === 'broken' || choice === 'unified' ? 'free' : choice;
      if (side !== 'out') { k.in = mode; if (mode === 'free') k.inSlope ??= 1; else delete k.inSlope; }
      if (side !== 'in') { k.out = mode; if (mode === 'free') k.outSlope ??= 1; else delete k.outSlope; }
      continue;
    }
    const keys = h.track.keys;
    if (choice === 'weighted') {
      k.weighted = true;
      k.inWeight ??= 1 / 3;
      k.outWeight ??= 1 / 3;
      continue;
    }
    if (choice === 'unweighted') {
      k.weighted = false;
      continue;
    }
    if (choice === 'broken' || choice === 'unified' || choice === 'free') {
      // freeze the current slopes as explicit values
      const slope = (s: 'in' | 'out') => (typeof k.v === 'number' ? keySlope(keys, h.index, s, 0) : k.v.map((_, c) => keySlope(keys, h.index, s, c)));
      const si = slope('in'), so = slope('out');
      k.in = 'free';
      k.out = 'free';
      k.inSlope = si;
      k.outSlope = choice === 'unified' ? si : so;
      k.broken = choice === 'broken' ? true : choice === 'unified' ? false : k.broken;
      continue;
    }
    if (side !== 'out') k.in = choice;
    if (side !== 'in') k.out = choice;
  }
}

/** Insert a key on a track at time t without changing the curve's shape. Returns the new key id. */
export function insertKeyPreserving(track: Track, t: number): string {
  if (isShape(track)) return '';
  const tl = track as TrackLike;
  const v = evaluateTrackObject(tl, t)!;
  const h = 1e-3;
  const a = evaluateTrackObject(tl, t - h)!, b = evaluateTrackObject(tl, t + h)!;
  const slope = typeof v === 'number' ? ((b as number) - (a as number)) / (2 * h) : (v as number[]).map((_, c) => (((b as number[])[c] - (a as number[])[c]) / (2 * h)));
  const keys = track.keys;
  const i = keys.findIndex((k) => k.t > t);
  // freeze neighbours' facing slopes so their segments keep their shape
  const freeze = (idx: number, s: 'in' | 'out') => {
    const k = keys[idx];
    if (!k || k.weighted) return;
    const m = typeof k.v === 'number' ? keySlope(keys, idx, s, 0) : k.v.map((_, c) => keySlope(keys, idx, s, c));
    const other: 'in' | 'out' = s === 'in' ? 'out' : 'in';
    const mo = typeof k.v === 'number' ? keySlope(keys, idx, other, 0) : k.v.map((_, c) => keySlope(keys, idx, other, c));
    if (k[s] === 'stepped' || k[s] === 'linear') return;
    k.in = 'free';
    k.out = 'free';
    if (s === 'in') { k.inSlope = m; k.outSlope = mo; } else { k.outSlope = m; k.inSlope = mo; }
    k.broken = true;
  };
  if (i > 0) {
    freeze(i - 1, 'out');
    freeze(i, 'in');
  }
  const key: Keyframe = { id: newId('ky'), t, v, in: 'free', out: 'free', inSlope: slope, outSlope: slope };
  if (i > 0 && keys[i - 1].out === 'stepped') {
    key.in = 'stepped';
    key.out = 'stepped';
    delete key.inSlope;
    delete key.outSlope;
  }
  keys.push(key);
  sortTrack(track);
  return key.id!;
}

export const EASE_PRESETS = ['easeIn', 'easeOut', 'easeInOut', 'overshoot', 'bounce', 'elastic', 'steps'] as const;
export type EasePreset = (typeof EASE_PRESETS)[number];

function easeFn(p: EasePreset, x: number): number {
  switch (p) {
    case 'overshoot': {
      const s = 1.70158;
      const y = x - 1;
      return 1 + y * y * ((s + 1) * y + s);
    }
    case 'bounce': {
      const n = 7.5625, d = 2.75;
      if (x < 1 / d) return n * x * x;
      if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
      if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
      return n * (x -= 2.625 / d) * x + 0.984375;
    }
    case 'elastic':
      return x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    case 'steps':
      return Math.floor(x * 4) / 4;
    default:
      return x;
  }
}

/** Apply an ease preset to every span between consecutive selected keys on each track. */
export function applyEase(doc: PDDocument, sel: KeySel, preset: EasePreset): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock || isShape(tr)) continue;
    const idx = tr.keys.map((k, i) => (k.id && sel.has(k.id) ? i : -1)).filter((i) => i >= 0);
    const spans: [Keyframe, Keyframe][] = [];
    for (let j = 0; j + 1 < idx.length; j++) spans.push([tr.keys[idx[j]], tr.keys[idx[j + 1]]]);
    if (idx.length === 1 && tr.keys[idx[0] + 1]) spans.push([tr.keys[idx[0]], tr.keys[idx[0] + 1]]);
    for (const [a, b] of spans) {
      if (preset === 'easeIn' || preset === 'easeOut' || preset === 'easeInOut') {
        a.weighted = true;
        b.weighted = true;
        // ease in = slow start (flat, long handle at a); ease out = slow end (flat at b)
        const slowStart = preset !== 'easeOut', slowEnd = preset !== 'easeIn';
        a.out = slowStart ? 'flat' : 'linear';
        b.in = slowEnd ? 'flat' : 'linear';
        a.outWeight = slowStart ? 0.6 : 1 / 3;
        b.inWeight = slowEnd ? 0.6 : 1 / 3;
        continue;
      }
      // sampled presets: replace interior keys with one key per frame (linear / stepped)
      tr.keys = tr.keys.filter((k) => k.t <= a.t + EPS || k.t >= b.t - EPS);
      const n = Math.max(2, Math.round(b.t - a.t));
      a.out = preset === 'steps' ? 'stepped' : 'linear';
      for (let i = 1; i < n; i++) {
        const x = i / n;
        tr.keys.push({ id: newId('ky'), t: a.t + (b.t - a.t) * x, v: lerpValue(a.v, b.v, easeFn(preset, x)), in: 'linear', out: preset === 'steps' ? 'stepped' : 'linear' });
      }
      b.in = 'linear';
      sortTrack(tr);
    }
  }
}

/** Sample a track per frame between t0 and t1 (inclusive). */
function samplePerFrame(tr: Track, t0: number, t1: number): { t: number; v: KeyValue }[] {
  const out: { t: number; v: KeyValue }[] = [];
  const a = Math.ceil(t0 - EPS), b = Math.floor(t1 + EPS);
  if (Math.abs(a - t0) > EPS) out.push({ t: t0, v: evaluateTrackObject(tr as TrackLike, t0)! });
  for (let f = a; f <= b; f++) out.push({ t: f, v: evaluateTrackObject(tr as TrackLike, f)! });
  if (Math.abs(b - t1) > EPS) out.push({ t: t1, v: evaluateTrackObject(tr as TrackLike, t1)! });
  return out;
}

/** Range of the selection on a track (all keys when none selected on it). */
function selRange(tr: Track, sel: KeySel): [number, number] | null {
  const ks = tr.keys.filter((k) => k.id && sel.has(k.id));
  const list = ks.length ? ks : tr.keys;
  if (!list.length) return null;
  return [Math.min(...list.map((k) => k.t)), Math.max(...list.map((k) => k.t))];
}

/** Bake to a key on every frame over the selected range (linear tangents). */
export function bakeKeys(doc: PDDocument, sel: KeySel): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock || isShape(tr)) continue;
    const r = selRange(tr, sel)!;
    const samples = samplePerFrame(tr, r[0], r[1]);
    tr.keys = tr.keys.filter((k) => k.t < r[0] - EPS || k.t > r[1] + EPS);
    for (const s of samples) tr.keys.push({ id: newId('ky'), t: s.t, v: s.v, in: 'linear', out: 'linear' });
    sortTrack(tr);
  }
}

/** Simplify the selected range to fewer keys within `tolerance` (value units). Number tracks only. */
export function simplifyKeys(doc: PDDocument, sel: KeySel, tolerance: number): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock || isShape(tr) || typeof tr.keys[0]?.v !== 'number') continue;
    const r = selRange(tr, sel)!;
    const samples = samplePerFrame(tr, r[0], r[1]);
    // greedy refinement: add the worst-fitting sample until the auto-tangent curve is within tolerance
    const outside = tr.keys.filter((k) => k.t < r[0] - EPS || k.t > r[1] + EPS);
    const chosen = new Set([0, samples.length - 1]);
    const build = () => [...outside, ...[...chosen].map((i) => ({ id: newId('ky'), t: samples[i].t, v: samples[i].v }))].sort((a, b) => a.t - b.t);
    let keys = build();
    for (let it = 0; it < samples.length; it++) {
      let worst = -1, wi = -1;
      samples.forEach((s, i) => {
        const e = Math.abs((evaluateTrackObject({ ...tr, keys } as TrackLike, s.t) as number) - (s.v as number));
        if (e > worst) { worst = e; wi = i; }
      });
      if (worst <= tolerance || chosen.has(wi)) break;
      chosen.add(wi);
      keys = build();
    }
    tr.keys = keys;
  }
}

/** 3-tap smoothing of selected key values (ends fixed). */
export function smoothKeys(doc: PDDocument, sel: KeySel, amount = 0.5): void {
  for (const tr of tracksWithSelection(doc, sel)) {
    if (tr.lock || isShape(tr)) continue;
    const vals = tr.keys.map((k) => clone(k.v));
    tr.keys.forEach((k, i) => {
      if (!(k.id && sel.has(k.id)) || i === 0 || i === tr.keys.length - 1) return;
      const avg = lerpValue(vals[i - 1], vals[i + 1], 0.5);
      k.v = lerpValue(vals[i], avg, amount);
    });
  }
}

export function noiseKeys(doc: PDDocument, sel: KeySel, amplitude: number, seed = 1): void {
  for (const h of selectedKeys(doc, sel)) {
    if (h.track.lock || isShape(h.track)) continue;
    h.key.v = mapValue(h.key.v, (x, c) => x + (valueNoise1D(h.key.t * 0.37 + c * 13.1, seed) * 2 - 1) * amplitude);
  }
}

export function scaleValues(doc: PDDocument, sel: KeySel, pivot: number, factor: number): void {
  for (const h of selectedKeys(doc, sel)) {
    if (h.track.lock || isShape(h.track)) continue;
    h.key.v = mapValue(h.key.v, (x) => pivot + (x - pivot) * factor);
    if (h.key.inSlope !== undefined) h.key.inSlope = mapValue(h.key.inSlope, (x) => x * factor);
    if (h.key.outSlope !== undefined) h.key.outSlope = mapValue(h.key.outSlope, (x) => x * factor);
  }
}

export function offsetValues(doc: PDDocument, sel: KeySel, d: number): void {
  for (const h of selectedKeys(doc, sel)) if (!h.track.lock && !isShape(h.track)) h.key.v = mapValue(h.key.v, (x) => x + d);
}
