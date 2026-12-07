/**
 * Bake cache: one entry per stroke id. A stroke is re-baked only when it was invalidated (a command
 * touched it), when a keyed bake input changed (bake/bakeKey.ts; keyed transform, reveal and dash never
 * re-bake), or when a time-dependent modifier applies to it.
 * Baked samples live in the SampleArena (uploaded to one GPU storage buffer).
 */
import type { Id } from '../../core/types';
import type { EvaluatedStroke } from '../evaluate';
import { activeModifiers, type ModifierContext } from '../modifiers';
import { SampleArena } from './arena';
import { bakeAffectingTrackPaths, bakeFingerprint } from './bakeKey';
import { bakeStroke } from './bakeStroke';
import type { BakedStroke } from './layout';

export interface BakeEntry {
  id: Id;
  baked: BakedStroke;
  /** Sample offset in the arena. */
  offset: number;
  capacity: number;
  /** Increments each re-bake (styles can cache derived data on it). */
  version: number;
  /** Evaluated keyed bake inputs at the last bake (bake/bakeKey.ts); '' when nothing keyed feeds it. */
  fingerprint: string;
}

export class BakeCache {
  private entries = new Map<Id, BakeEntry>();
  private dirty = new Set<Id>();
  bakesThisFrame = 0;

  constructor(readonly arena = new SampleArena()) {}

  invalidate(ids: Iterable<Id>) {
    for (const id of ids) this.dirty.add(id);
  }

  invalidateAll() {
    for (const id of this.entries.keys()) this.dirty.add(id);
  }

  /** Drop entries for strokes that no longer exist. */
  retain(existing: Set<Id>) {
    for (const [id, e] of this.entries) {
      if (!existing.has(id)) {
        this.arena.release(e.offset, e.capacity);
        this.entries.delete(id);
      }
    }
  }

  peek(id: Id): BakeEntry | undefined {
    return this.entries.get(id);
  }

  /** Get (baking if needed) the entry for an evaluated stroke. */
  get(es: EvaluatedStroke, ctx: ModifierContext): BakeEntry {
    const id = es.stroke.id;
    // simple mode (core/simpleMode.ts): dynamic modifiers (forces, fluid, smear, depth...) never run
    const mods = activeModifiers(ctx.scene.simple).filter((m) => m.appliesTo(es.stroke, ctx));
    const timeDep = mods.some((m) => (typeof m.timeDependent === 'function' ? m.timeDependent(es.stroke, ctx) : !!m.timeDependent));
    let e = this.entries.get(id);
    // animated strokes re-bake only when a keyed bake input changed (transform / reveal / dash never do)
    let fingerprint = es.animated ? bakeFingerprint(es.stroke, bakeAffectingTrackPaths(ctx.doc, ctx.scene).get(id)) : '';
    // computed strokes (tween in-betweens, morphs: core/tween) carry a hash of their computed shape
    if (typeof es.stroke.__bakeKey === 'string') fingerprint += `|bk:${es.stroke.__bakeKey}`;
    // toggling simple mode re-bakes once (drops or restores displacement by dynamic modifiers)
    if (ctx.scene.simple) fingerprint += '|simple';
    if (e && !this.dirty.has(id) && !timeDep && e.fingerprint === fingerprint) {
      // copies are cheap matrices: refresh every frame so moving/keying a frame node needs no re-bake
      if (e.baked.copies.length || mods.some((m) => m.copies)) e.baked.copies = mods.flatMap((m) => m.copies?.(es.stroke, ctx) ?? []);
      return e;
    }

    const baked = bakeStroke(es.stroke);
    for (const m of mods) m.displace?.(baked, es.stroke, ctx);
    baked.copies = mods.flatMap((m) => m.copies?.(es.stroke, ctx) ?? []);
    this.bakesThisFrame++;
    this.dirty.delete(id);

    if (!e || e.capacity < baked.count) {
      if (e) this.arena.release(e.offset, e.capacity);
      const capacity = Math.max(baked.count, Math.ceil(baked.count * 1.25));
      e = { id, baked, offset: this.arena.alloc(capacity), capacity, version: 0, fingerprint };
      this.entries.set(id, e);
    }
    e.baked = baked;
    e.fingerprint = fingerprint;
    e.version++;
    this.arena.write(e.offset, baked.data);
    return e;
  }

  get size() {
    return this.entries.size;
  }
}
