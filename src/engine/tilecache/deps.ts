/**
 * Automatic image cache ("smart baking"), the pure part: dependency hashes, hot (changing) stroke
 * tracking and the split of a layer's strokes into cached runs and live strokes. No GPU here; the
 * engine renders and composites (engine.ts resolveImageCache, tilecache/store.ts).
 *
 * Idea: everything that is not changing is drawn from cached images; only what changes is drawn live.
 *  - Every stroke gets a dependency hash of everything its picture depends on (baked samples, model
 *    matrices and copies, its packed parameter block, the resolved Look and the curves it reads, the
 *    frame when the picture moves by itself). Global inputs (camera, canvas size, accumulation,
 *    project seed, GPU resource epoch) go into the camera key of the images.
 *  - A stroke is *hot* while it is being changed: invalidated by a command, or its hash changed while
 *    the frame stayed the same (a Look slider, a force node, a curve). Hot strokes draw live; they settle
 *    `holdMs` after their last change.
 *  - Per layer, consecutive non-hot strokes form runs; each run is one cached image composited at its
 *    place in the draw order, so a stroke being edited in the middle keeps the strokes under it in a
 *    "below" image and the ones over it in an "above" image. A run whose key is new but extends a cached
 *    run (same strokes plus more on top) is drawn incrementally into a copy of that image.
 *  - Run keys only contain the frame when a member's picture changes with time, so held drawings and
 *    still strokes hit the same image on every frame; animated runs get one image per frame (playback
 *    frame cache, bounded by the store's memory budget).
 */

/** Two-lane 32-bit hash (FNV-1a and a multiply-xorshift lane): 64 bits of key. */
export class Hasher {
  a = 0x811c9dc5;
  b = 0x9747b28c;
  u32(x: number): this {
    x >>>= 0;
    this.a = Math.imul(this.a ^ x, 0x01000193) >>> 0;
    let h = Math.imul(this.b ^ x, 0x5bd1e995);
    h ^= h >>> 15;
    this.b = Math.imul(h, 0x27d4eb2d) >>> 0;
    return this;
  }
  num(x: number): this {
    F64[0] = x;
    return this.u32(U32[0]).u32(U32[1]);
  }
  /** Exact bits of a float array (Float32Array is hashed without conversion). */
  floats(arr: ArrayLike<number>, from = 0, to = arr.length): this {
    if (arr instanceof Float32Array) {
      const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
      for (let i = from; i < to; i++) this.u32(u[i]);
    } else for (let i = from; i < to; i++) this.num(arr[i]);
    return this;
  }
  str(s: string): this {
    for (let i = 0; i < s.length; i++) this.u32(s.charCodeAt(i));
    return this.u32(s.length);
  }
  hex(): string {
    return this.a.toString(16).padStart(8, '0') + this.b.toString(16).padStart(8, '0');
  }
}
const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);

/** One stroke as the planner sees it (in draw order within its layer). */
export interface CacheStroke {
  id: string;
  /** Dependency hash (see Hasher); '' = cannot be cached. */
  hash: string;
  /** Being changed right now: draw live. */
  hot: boolean;
  /** All styles blend 'normal' (an image over the layer equals drawing the strokes directly). */
  blendSafe: boolean;
  /** Picture changes with time on its own (hash includes the frame). */
  frameDependent: boolean;
  /** Rough GPU cost (dots, or dot-equivalents) of drawing it live. */
  cost: number;
}

export interface Run {
  kind: 'live' | 'cached';
  ids: string[];
  /** Member dependency hashes, in draw order (cached runs). */
  hashes: string[];
  frameDependent: boolean;
  cost: number;
}

export interface PlanOptions {
  /**
   * The layer renders into its own transparent target (opacity < 1, a blend mode or erase): then
   * strokes with other blend modes can still be cached in the bottom run (nothing under them).
   */
  isolated: boolean;
  /** Most cached runs per layer (more = more composites, fewer re-renders when editing). */
  maxRuns?: number;
  /** Runs cheaper than this are drawn live (a full-canvas composite is not free). */
  minRunCost?: number;
}

/** Split one layer's strokes (draw order) into cached runs and live strokes. Pure. */
export function planRuns(strokes: CacheStroke[], o: PlanOptions): Run[] {
  const maxRuns = o.maxRuns ?? 4;
  const minCost = o.minRunCost ?? 0;
  // classify
  let bottom = true;
  const cls: ('live' | 'cached')[] = strokes.map((s) => {
    const ok = !s.hot && s.hash !== '' && (s.blendSafe || (o.isolated && bottom));
    if (!ok) bottom = false;
    return ok ? 'cached' : 'live';
  });
  // group consecutive strokes of the same class (cached runs also split on frame dependence)
  let runs: Run[] = [];
  strokes.forEach((s, i) => {
    const kind = cls[i];
    const last = runs[runs.length - 1];
    if (last && last.kind === kind && (kind === 'live' || last.frameDependent === s.frameDependent)) {
      last.ids.push(s.id);
      if (kind === 'cached') last.hashes.push(s.hash);
      last.cost += s.cost;
    } else runs.push({ kind, ids: [s.id], hashes: kind === 'cached' ? [s.hash] : [], frameDependent: kind === 'cached' && s.frameDependent, cost: s.cost });
  });
  // too many cached runs: first merge neighbouring cached runs (static + animated = animated)
  const cachedCount = () => runs.filter((r) => r.kind === 'cached').length;
  if (cachedCount() > maxRuns) {
    const merged: Run[] = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && last.kind === 'cached' && r.kind === 'cached') {
        last.ids.push(...r.ids);
        last.hashes.push(...r.hashes);
        last.frameDependent ||= r.frameDependent;
        last.cost += r.cost;
      } else merged.push({ ...r, ids: [...r.ids], hashes: [...r.hashes] });
    }
    runs = merged;
  }
  // still too many, or too cheap to be worth an image: the cheapest cached runs go live
  const demote = (r: Run) => {
    r.kind = 'live';
    r.hashes = [];
    r.frameDependent = false;
  };
  for (const r of runs) if (r.kind === 'cached' && r.cost < minCost) demote(r);
  while (cachedCount() > maxRuns) {
    let best: Run | null = null;
    for (const r of runs) if (r.kind === 'cached' && (!best || r.cost < best.cost)) best = r;
    demote(best!);
  }
  // join neighbouring live runs
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.kind === 'live' && r.kind === 'live') {
      last.ids.push(...r.ids);
      last.cost += r.cost;
    } else out.push(r);
  }
  return out;
}

/** Content key of a cached run (layer + member hashes + the frame when animated). */
export function runKey(layerIndex: number, run: Run, time: number): string {
  const h = new Hasher().u32(layerIndex).u32(run.hashes.length);
  for (const x of run.hashes) h.str(x);
  if (run.frameDependent) h.num(time);
  return h.hex();
}

/**
 * Of `candidates` (member hash lists of cached images), the longest that is a proper prefix of
 * `members`: the target image can start as a copy of it and draw only the remaining strokes.
 * Returns the candidate index, or -1.
 */
export function longestPrefix(members: readonly string[], candidates: readonly (readonly string[])[]): number {
  let best = -1, bestLen = 0;
  candidates.forEach((c, i) => {
    if (c.length <= bestLen || c.length >= members.length) return;
    for (let k = 0; k < c.length; k++) if (c[k] !== members[k]) return;
    best = i;
    bestLen = c.length;
  });
  return best;
}

/**
 * Which strokes are being changed. A stroke turns hot when a command invalidates it (`mark`) or when
 * its dependency hash changes while the frame stays the same (`observe`): editing, not animation.
 * It cools down `holdMs` after the last change.
 */
export class HotTracker {
  private last = new Map<string, { hash: string; frame: number }>();
  private until = new Map<string, number>();
  /** Strokes that turned hot (counter for the HUD). */
  invalidations = 0;
  constructor(public holdMs = 400) {}

  mark(ids: Iterable<string>, now: number): void {
    for (const id of ids) {
      if ((this.until.get(id) ?? 0) <= now) this.invalidations++;
      this.until.set(id, now + this.holdMs);
    }
  }

  /** Record this frame's hash; returns whether the stroke is hot now. */
  observe(id: string, hash: string, frame: number, now: number): boolean {
    const prev = this.last.get(id);
    if (prev && prev.frame === frame && prev.hash !== hash) this.mark([id], now);
    if (!prev || prev.hash !== hash || prev.frame !== frame) this.last.set(id, { hash, frame });
    return this.isHot(id, now);
  }

  isHot(id: string, now: number): boolean {
    return (this.until.get(id) ?? 0) > now;
  }

  /** Earliest time a currently hot stroke cools down (Infinity when none). */
  nextCooldown(now: number): number {
    let t = Infinity;
    for (const [id, u] of this.until) {
      if (u > now) t = Math.min(t, u);
      else this.until.delete(id);
    }
    return t;
  }

  /** Forget strokes that no longer exist. */
  retain(ids: Set<string>): void {
    for (const id of this.last.keys()) if (!ids.has(id)) this.last.delete(id);
    for (const id of this.until.keys()) if (!ids.has(id)) this.until.delete(id);
  }

  clear(): void {
    this.last.clear();
    this.until.clear();
  }
}

/**
 * Relation between the 2D view an image was rendered for and the current one, as the canvas-NDC
 * matrix `cur * inverse(img)` (column-major 4x4, only the 2D part used). An image can be shown as is
 * when it is a whole-pixel translation that keeps the canvas inside the image's margin; anything else
 * (zoom, rotation, sub-pixel pan, panned past the margin) is shown transformed and refined when idle.
 */
export function viewDeltaExact(delta: ArrayLike<number>, canvasW: number, canvasH: number, ex: number, ey: number): boolean {
  const eps = 1e-6;
  if (Math.abs(delta[0] - 1) > eps || Math.abs(delta[5] - 1) > eps || Math.abs(delta[1]) > eps || Math.abs(delta[4]) > eps) return false;
  const px = (delta[12] * canvasW) / 2, py = (delta[13] * canvasH) / 2;
  if (Math.abs(px - Math.round(px)) > 1e-3 || Math.abs(py - Math.round(py)) > 1e-3) return false;
  return Math.abs(delta[12]) <= ex - 1 + eps && Math.abs(delta[13]) <= ey - 1 + eps;
}
