/**
 * Fluids of an evaluated scene (memoised per scene) and the reach rule: the same as forces
 * (forces/prepare.ts forceScope / reachOf / targetOverride: scene root = global, under a surface or group
 * = its strokes, attach layer / stroke, include / exclude lists, effectsOff, forceTarget override).
 * Strokes marked as emitters or walls are not carried unless the fluid's `carryMarked` is on.
 *
 * Caches are looked up in simStore by `node.sim.id`; a missing one asks the registered loader
 * (io/sims.ts) and the effect is skipped until it arrives.
 */
import { mat4 } from 'gl-matrix';
import type { Id, PDDocument, SceneNode } from '../../core/types';
import type { EvaluatedScene } from '../evaluate';
import { forceScope, reachOf, targetOverride, type PreparedForce, type Scope, type StrokeLike } from '../forces/prepare';
import { simStore, type SimData, type SimMeta } from './cache';
import { fluidMark } from './raster';
import { activityAt, readActivity } from '../../core/effects/activity';
import { domainWorld, fluidDomain, fluidSettings, type Domain, type FluidSettings } from './settings';

export interface SceneFluid {
  id: Id;
  node: SceneNode;
  settings: FluidSettings;
  domain: Domain;
  /** domain-local -> world and inverse */
  world: mat4;
  inv: mat4;
  sim: SimData | null;
  meta: SimMeta | null;
  scope: Scope;
  /** what reachOf needs */
  reach: Pick<PreparedForce, 'id' | 'scope' | 'affects' | 'carrier' | 'includeCarrier'>;
}

let loader: ((meta: SimMeta) => void) | null = null;
const requested = new Set<string>();
/** io/sims.ts registers how to load a cache that is not in memory (async; putSim when done). */
export function setSimLoader(fn: (meta: SimMeta) => void): void {
  loader = fn;
}
export function requestSim(meta: SimMeta): void {
  const key = `${meta.id}|${meta.created}`;
  if (requested.has(key) || !loader) return;
  requested.add(key);
  loader(meta);
}

export function simFor(node: SceneNode): SimData | null {
  const meta = node.sim as SimMeta | undefined;
  if (!meta?.id) return null;
  const d = simStore.get(meta.id);
  if (d && d.meta.created === meta.created) return d;
  requestSim(meta);
  return null;
}

const memo = new WeakMap<EvaluatedScene, SceneFluid[]>();

export function sceneFluids(doc: PDDocument, scene: EvaluatedScene): SceneFluid[] {
  const hit = memo.get(scene);
  if (hit) return hit;
  const nodes = (id: Id) => scene.nodes.get(id) ?? doc.nodes.find((n) => n.id === id);
  const out: SceneFluid[] = [];
  for (const docNode of doc.nodes) {
    if (docNode.type !== 'fluid') continue;
    const n = scene.nodes.get(docNode.id) ?? docNode;
    const settings = fluidSettings(n, doc);
    if (!settings.enabled) continue;
    // active range / fades (core/effects/activity.ts) scale the fluid's strength
    const act = activityAt(readActivity(n as Record<string, unknown>, 'node:fluid'), scene.time, scene.settings.frames);
    if (act.factor <= 0) continue;
    settings.strength *= act.factor;
    const domain = fluidDomain(docNode);
    const world = domainWorld(scene.worldMatrices.get(domain.surface), domain);
    const sim = simFor(docNode);
    const scope = forceScope(n, nodes);
    const aff = (n.affects ?? {}) as { mode?: string; ids?: Id[] };
    out.push({
      id: n.id, node: n, settings, domain, world, inv: mat4.invert(mat4.create(), world) ?? mat4.create(), sim, meta: (docNode.sim as SimMeta) ?? null, scope,
      reach: { id: n.id, scope, affects: { mode: (aff.mode as 'include' | 'exclude') ?? 'all', ids: new Set(aff.ids ?? []) }, carrier: null, includeCarrier: false },
    });
  }
  memo.set(scene, out);
  return out;
}

export interface FluidHit {
  fluid: SceneFluid;
  strokes: boolean;
  particles: boolean;
}

/** Fluids that reach a stroke (with a cache), and at which stage. */
export function fluidsForStroke(doc: PDDocument, scene: EvaluatedScene, es: StrokeLike, sourceId = es.stroke.id): FluidHit[] {
  const list = sceneFluids(doc, scene);
  if (!list.length) return [];
  const nodes = (id: Id) => scene.nodes.get(id) ?? doc.nodes.find((n) => n.id === id);
  const override = targetOverride(es, nodes);
  if (override === 'none') return [];
  const out: FluidHit[] = [];
  for (const f of list) {
    if (!f.sim) continue;
    if (!f.settings.carryMarked && fluidMark(es.stroke).role !== 'none') continue;
    if (!reachOf(f.reach as PreparedForce, es, nodes, sourceId)) continue;
    const target = override === 'inherit' ? f.settings.target : override;
    out.push({ fluid: f, strokes: target !== 'particles', particles: target !== 'strokes' });
  }
  return out;
}
