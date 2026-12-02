/**
 * Which stroke of key A goes with which stroke of key B.
 * Stored entries (by stroke id) win; strokes no entry mentions pair by drawing order among themselves
 * (the i-th free stroke of A with the i-th free stroke of B); the rest are unpaired (missing partners).
 * Because entries use ids, reordering strokes inside a drawing does not change established pairs.
 */
import type { Id } from '../types';
import type { PairEntry } from './types';

export interface ResolvedPair {
  a: Id | null;
  b: Id | null;
  /** undefined = auto-detect direction. */
  reverse?: boolean;
}

export function resolvePairs(aIds: readonly Id[], bIds: readonly Id[], stored: readonly PairEntry[] | undefined): ResolvedPair[] {
  const inA = new Set(aIds), inB = new Set(bIds);
  const usedA = new Set<Id>(), usedB = new Set<Id>();
  const out: ResolvedPair[] = [];
  for (const e of stored ?? []) {
    const a = e[0] && inA.has(e[0]) && !usedA.has(e[0]) ? e[0] : null;
    const b = e[1] && inB.has(e[1]) && !usedB.has(e[1]) ? e[1] : null;
    // an entry naming strokes that are gone: drop it (its other stroke is free again)
    if ((e[0] && !a) || (e[1] && !b)) continue;
    if (!a && !b) continue;
    if (a) usedA.add(a);
    if (b) usedB.add(b);
    out.push({ a, b, reverse: e[2] === 1 ? true : e[2] === -1 ? false : undefined });
  }
  const freeA = aIds.filter((id) => !usedA.has(id));
  const freeB = bIds.filter((id) => !usedB.has(id));
  const n = Math.max(freeA.length, freeB.length);
  for (let i = 0; i < n; i++) out.push({ a: freeA[i] ?? null, b: freeB[i] ?? null });
  return sortPairs(out, aIds, bIds);
}

/** Draw order of the in-betweens: A's order; strokes only in B go after the paired stroke before them in B. */
export function sortPairs(pairs: ResolvedPair[], aIds: readonly Id[], bIds: readonly Id[]): ResolvedPair[] {
  const ia = new Map(aIds.map((id, i) => [id, i]));
  const ib = new Map(bIds.map((id, i) => [id, i]));
  const keyed = pairs.map((p) => ({ p, k: p.a ? ia.get(p.a)! : -1 }));
  for (const x of keyed) {
    if (x.p.a) continue;
    // nearest earlier B stroke that has an A partner
    const myB = ib.get(x.p.b!) ?? 0;
    let k = -0.5;
    let bestB = -1;
    for (const y of keyed) {
      if (!y.p.a || !y.p.b) continue;
      const yb = ib.get(y.p.b) ?? 0;
      if (yb < myB && yb > bestB) {
        bestB = yb;
        k = y.k + 0.5 + myB * 1e-4;
      }
    }
    x.k = k;
  }
  return keyed.sort((x, y) => x.k - y.k).map((x) => x.p);
}

/** Stored entries that reproduce a resolved pairing exactly (establishes pairs by id). */
export function pairsToEntries(pairs: readonly ResolvedPair[]): PairEntry[] {
  return pairs.map((p) => (p.reverse === undefined ? [p.a, p.b] : [p.a, p.b, p.reverse ? 1 : -1]));
}

/** Pair by drawing order (explicitly, by id). */
export function pairByOrder(aIds: readonly Id[], bIds: readonly Id[]): PairEntry[] {
  return pairsToEntries(resolvePairs(aIds, bIds, []));
}

/**
 * Greedy assignment by a cost (lowest first). Strokes without a partner under `maxCost` stay unpaired.
 */
export function pairByCost(aIds: readonly Id[], bIds: readonly Id[], cost: (a: Id, b: Id) => number, maxCost = Infinity): PairEntry[] {
  const cand: { a: Id; b: Id; c: number }[] = [];
  for (const a of aIds) for (const b of bIds) cand.push({ a, b, c: cost(a, b) });
  cand.sort((x, y) => x.c - y.c);
  const usedA = new Set<Id>(), usedB = new Set<Id>();
  const out: PairEntry[] = [];
  for (const { a, b, c } of cand) {
    if (usedA.has(a) || usedB.has(b) || !(c <= maxCost)) continue;
    usedA.add(a);
    usedB.add(b);
    out.push([a, b]);
  }
  for (const a of aIds) if (!usedA.has(a)) out.push([a, null]);
  for (const b of bIds) if (!usedB.has(b)) out.push([null, b]);
  return out;
}

/** Replace / add the entry for stroke a (in key A) and/or b (in key B): pairs them, unpairing their old partners. */
export function setPair(current: readonly ResolvedPair[], a: Id | null, b: Id | null, reverse?: boolean): PairEntry[] {
  const next: ResolvedPair[] = [];
  for (const p of current) {
    const hitA = a !== null && p.a === a;
    const hitB = b !== null && p.b === b;
    if (!hitA && !hitB) {
      next.push(p);
      continue;
    }
    // the partners left behind become explicitly unpaired
    if (hitA && p.b && p.b !== b) next.push({ a: null, b: p.b });
    if (hitB && p.a && p.a !== a) next.push({ a: p.a, b: null });
  }
  if (a || b) next.push({ a, b, reverse });
  return pairsToEntries(next);
}
