/**
 * Bake cache: one entry per stroke id. A stroke is re-baked only when it was invalidated (a command
 * touched it), when a keyed bake input changed (bake/bakeKey.ts; keyed transform, reveal and dash never
 * re-bake), or when a time-dependent modifier applies to it.
 * Baked samples live in the SampleArena (uploaded to one GPU storage buffer).
 */
import { mat4 } from 'gl-matrix';
import { isFill, sceneBoundaryId } from '../../core/fill';
import type { Id } from '../../core/types';
import type { EvaluatedScene, EvaluatedStroke } from '../evaluate';
import { bakeFill, type FillBoundarySamples } from '../fill/bakeFill';
import { activeModifiers, instanceScopeOf, type ModifierContext, type StrokeModifier } from '../modifiers';
import { instanceBaseId, instanceChain, runsAtLevel } from '../comps/instances';
import { SampleArena } from './arena';
import { bakeAffectingTrackPaths, bakeFingerprint } from './bakeKey';
import { bakeStroke } from './bakeStroke';
import { SAMPLE_FLOATS, S_OPACITY, type BakedStroke } from './layout';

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
  /** BakeCache tick of the last get (clip instance entries are kept while recently used, see retain). */
  used?: number;
}

export class BakeCache {
  private entries = new Map<Id, BakeEntry>();
  private dirty = new Set<Id>();
  /** Clip instance entries (engine/comps/instances.ts) by their source id: invalidating a stroke re-bakes its instances. */
  private instances = new Map<Id, Set<Id>>();
  private tick = 0;
  bakesThisFrame = 0;

  constructor(readonly arena = new SampleArena()) {}

  /** Start a frame (instance entries remember when they were last used). */
  frame() {
    this.tick++;
  }

  invalidate(ids: Iterable<Id>) {
    for (const id of ids) {
      this.dirty.add(id);
      const inst = this.instances.size ? this.instances.get(id) : undefined;
      if (inst) for (const k of inst) this.dirty.add(k);
    }
  }

  invalidateAll() {
    for (const id of this.entries.keys()) this.dirty.add(id);
  }

  /**
   * Drop entries for strokes that no longer exist. Clip instance entries are not document strokes: they are
   * kept while used in the last two frames (`keepRecentInstances`), so a structural edit does not re-bake
   * every clip.
   */
  retain(existing: Set<Id>, keepRecentInstances = false) {
    for (const [id, e] of this.entries) {
      if (existing.has(id)) continue;
      if (keepRecentInstances && e.used !== undefined && e.used >= this.tick - 1) continue;
      this.arena.release(e.offset, e.capacity);
      this.entries.delete(id);
      if (e.used !== undefined) this.instances.get(instanceBaseId(id))?.delete(id);
    }
  }

  peek(id: Id): BakeEntry | undefined {
    return this.entries.get(id);
  }

  /** Get (baking if needed) the entry for an evaluated stroke. */
  get(es: EvaluatedStroke, ctx: ModifierContext): BakeEntry {
    if (es.stroke.__clip !== undefined) return this.getInstance(es, ctx);
    if (isFill(es.stroke)) return this.getFill(es, ctx);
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

  /**
   * A clip instance (engine/comps/instances.ts), cached under its derived id. The source stroke bakes in its
   * own comp: source-scope modifiers and the keyed-bake fingerprint with the inner view, scene and time.
   * Then the inner levels' opacity (fade), then per enclosing level the 'both' modifiers (forces of each comp
   * around it, on that level's instance and model), last the 'view' ones in the drawing context (depth effects
   * with the camera of the picture being drawn). Copies (symmetry) come from the source.
   */
  private getInstance(es: EvaluatedStroke, ctx: ModifierContext): BakeEntry {
    const key = es.stroke.id;
    const { source, ctx: sctx, levels } = instanceChain(es, ctx);
    const fade = levels[0]?.src.fade ?? 1;
    if (isFill(source.stroke)) return this.getFill(source, sctx, key, key.slice(source.stroke.id.length), fade);
    const srcMods = activeModifiers(sctx.scene.simple).filter((m) => instanceScopeOf(m) !== 'view' && m.appliesTo(source.stroke, sctx));
    const lvlMods = levels.map((L, i) =>
      activeModifiers(L.ctx.scene.simple).filter((m) => runsAtLevel(instanceScopeOf(m), L, i) && m.appliesTo(L.es.stroke, L.ctx)),
    );
    const td = (m: StrokeModifier, s: EvaluatedStroke['stroke'], c: ModifierContext) => (typeof m.timeDependent === 'function' ? m.timeDependent(s, c) : !!m.timeDependent);
    const timeDep = srcMods.some((m) => td(m, source.stroke, sctx)) || lvlMods.some((mods, i) => mods.some((m) => td(m, levels[i].es.stroke, levels[i].ctx)));
    let fingerprint = source.animated ? bakeFingerprint(source.stroke, bakeAffectingTrackPaths(sctx.doc, sctx.scene).get(source.stroke.id)) : '';
    if (typeof source.stroke.__bakeKey === 'string') fingerprint += `|bk:${source.stroke.__bakeKey}`;
    if (sctx.scene.simple) fingerprint += '|simple';
    if (fade !== 1) fingerprint += `|fade:${fade}`;
    let e = this.entries.get(key);
    if (e && !this.dirty.has(key) && !timeDep && e.fingerprint === fingerprint) {
      e.used = this.tick;
      if (e.baked.copies.length || srcMods.some((m) => m.copies)) e.baked.copies = srcMods.flatMap((m) => m.copies?.(source.stroke, sctx) ?? []);
      return e;
    }
    const baked = bakeStroke(source.stroke);
    for (const m of srcMods) m.displace?.(baked, source.stroke, sctx);
    if (fade < 1) fadeSamples(baked.data, baked.count, fade);
    for (let i = levels.length - 1; i >= 0; i--) for (const m of lvlMods[i]) m.displace?.(baked, levels[i].es.stroke, levels[i].ctx);
    baked.copies = srcMods.flatMap((m) => m.copies?.(source.stroke, sctx) ?? []);
    this.bakesThisFrame++;
    this.dirty.delete(key);
    e = this.store(key, baked, fingerprint, e);
    e.used = this.tick;
    this.noteInstance(key);
    return e;
  }

  private noteInstance(key: Id) {
    const base = instanceBaseId(key);
    let set = this.instances.get(base);
    if (!set) this.instances.set(base, (set = new Set()));
    set.add(key);
  }

  /** Write a new bake into its entry (growing it when needed). */
  private store(id: Id, baked: BakedStroke, fingerprint: string, e: BakeEntry | undefined): BakeEntry {
    if (!e || e.capacity < Math.max(1, baked.count)) {
      if (e) this.arena.release(e.offset, e.capacity);
      const capacity = Math.max(1, Math.ceil(baked.count * 1.25));
      e = { id, baked, offset: this.arena.alloc(capacity), capacity, version: 0, fingerprint };
      this.entries.set(id, e);
    }
    e.baked = baked;
    e.fingerprint = fingerprint;
    e.version++;
    if (baked.count) this.arena.write(e.offset, baked.data);
    return e;
  }

  /**
   * Fills (core/fill.ts): triangles from the boundaries' current bakes (engine/fill/bakeFill.ts), re-made
   * when a boundary re-bakes, moves relative to the fill, or the fill's colour / rule changes.
   */
  private getFill(es: EvaluatedStroke, ctx: ModifierContext, key?: Id, suffix = '', fade = 1): BakeEntry {
    const id = key ?? es.stroke.id;
    const spec = es.stroke.fill as { boundaries: Id[]; rule?: string };
    const inv = mat4.invert(mat4.create(), es.model) ?? mat4.create();
    const byId = sceneIndex(ctx.scene);
    const parts: FillBoundarySamples[] = [];
    let fingerprint = `fill|${spec.rule ?? 'evenodd'}|${JSON.stringify(es.stroke.color)}`;
    for (const own of spec.boundaries) {
      const bid = sceneBoundaryId(id, own, (x) => byId.has(x));
      let b = byId.get(bid);
      if (!b) {
        // a hidden boundary still shapes its fill (hide the outline, keep the area)
        const s = ctx.scene.strokeById?.get(bid);
        if (!s || s.visible !== false || !ctx.scene.strokeModel) continue;
        b = { stroke: s, layer: es.layer, layerIndex: es.layerIndex, model: ctx.scene.strokeModel(s), animated: ctx.scene.animatedIds.has(bid) };
      }
      if (isFill(b.stroke)) continue;
      // a clip instance's fill: its boundaries baked in the inner comp, under keys of their own (not the
      // drawn instances' `<id><suffix>`, which also carry the parent's forces and depth effects)
      const be = suffix ? this.getInstance({ ...b, stroke: { ...b.stroke, id: `${bid}${suffix}~fill`, __clip: { es: b, ctx, clipId: '', layerId: '', compId: '', fade: 1, sameComp: true } } }, ctx) : this.get(b, ctx);
      const rel = mat4.multiply(mat4.create(), inv, b.model);
      fingerprint += `|${bid}:${be.version}:${be.baked.count}:${be.baked.length}:${Array.from(rel, (v) => v.toFixed(5)).join(',')}`;
      parts.push({ data: be.baked.data, count: be.baked.count, rel });
    }
    if (fade !== 1) fingerprint += `|fade:${fade}`;
    let e = this.entries.get(id);
    if (e && !this.dirty.has(id) && e.fingerprint === fingerprint) {
      if (key) e.used = this.tick;
      return e;
    }
    const baked = bakeFill(parts, spec.rule === 'nonzero' ? 'nonzero' : 'evenodd', es.stroke.color ?? [0, 0, 0, 1]);
    if (fade < 1) fadeSamples(baked.data, baked.count, fade);
    this.bakesThisFrame++;
    this.dirty.delete(id);
    if (!e || e.capacity < Math.max(1, baked.count)) {
      if (e) this.arena.release(e.offset, e.capacity);
      const capacity = Math.max(1, Math.ceil(baked.count * 1.25));
      e = { id, baked, offset: this.arena.alloc(capacity), capacity, version: 0, fingerprint };
      this.entries.set(id, e);
    }
    e.baked = baked;
    e.fingerprint = fingerprint;
    e.version++;
    if (baked.count) this.arena.write(e.offset, baked.data);
    if (key) {
      e.used = this.tick;
      this.noteInstance(id);
    }
    return e;
  }

  get size() {
    return this.entries.size;
  }
}

/** Multiply the samples' opacity (clip instances: opacity of the inner layers they flatten through). */
function fadeSamples(data: Float32Array, count: number, k: number): void {
  for (let i = 0; i < count; i++) data[i * SAMPLE_FLOATS + S_OPACITY] *= k;
}

/** Visible evaluated strokes by id, per scene (fills look up their boundaries). */
const sceneIndexes = new WeakMap<EvaluatedScene, { list: EvaluatedStroke[]; map: Map<Id, EvaluatedStroke> }>();
function sceneIndex(scene: EvaluatedScene): Map<Id, EvaluatedStroke> {
  const c = sceneIndexes.get(scene);
  if (c && c.list === scene.strokes) return c.map;
  const map = new Map<Id, EvaluatedStroke>();
  for (const es of scene.strokes) if (!map.has(es.stroke.id)) map.set(es.stroke.id, es);
  sceneIndexes.set(scene, { list: scene.strokes, map });
  return map;
}
