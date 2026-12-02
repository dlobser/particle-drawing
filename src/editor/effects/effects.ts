/**
 * Effects as timeline items: every force, fluid and layer feedback trail with its activity (enabled,
 * active range, fades: core/effects/activity.ts), what it is attached to, and its status at a frame
 * ("on", "off", "fading 40%" and why) for the Effects lane group (frames/EffectsLanes.tsx), the Forces /
 * Effects panels and the viewport gizmo.
 */
import { activeRange, activityAt, readActivity, setProperty, type ActivitySpec, type Id, type PDDocument, type SceneNode } from '../../core';
import { getProperty } from '../../core/properties/registry';
import { steppedBoolean, type EvaluatedScene } from '../../engine/evaluate';
import { forceScope, forcesForStroke, prepareForces, readForce } from '../../engine/forces/prepare';
import { KIND_LABEL, type ForceKind } from '../../engine/forces/record';
import { fluidsForStroke } from '../../engine/fluid/scene';
import { entriesFor, setKeysCommand } from '../keys/keying';
import { docStore } from '../state/session';

export type EffectKind = 'force' | 'fluid' | 'feedback';

export interface EffectEntry {
  /** Selection id (node id; layer id for a feedback trail). */
  id: Id;
  kind: EffectKind;
  name: string;
  /** Property owner and path prefix of the activity fields. */
  owner: 'node:force' | 'node:fluid' | 'layer';
  prefix: '' | 'feedback.';
  /** What it is attached to ("Scene", "Layer A", "Group B", "Stroke"). */
  attached: string;
}

export interface EffectStatus {
  state: 'on' | 'off' | 'fading';
  factor: number;
  /** Plain words: why it is off / fading ('' when simply on). */
  why: string;
}

function attachedName(doc: PDDocument, n: SceneNode): string {
  const sc = forceScope(n, (id) => doc.nodes.find((x) => x.id === id));
  if (sc.kind === 'global') return 'Scene';
  if (sc.kind === 'layer') return `Layer ${doc.layers.find((l) => l.id === sc.id)?.name ?? ''}`;
  if (sc.kind === 'stroke') return 'Stroke';
  const o = doc.nodes.find((x) => x.id === sc.id);
  return `${sc.kind === 'group' ? 'Group' : 'Surface'} ${o?.name ?? ''}`;
}

/** Every effect in the document, in a stable order (forces, fluids, feedback trails). */
export function effectEntries(doc: PDDocument): EffectEntry[] {
  const out: EffectEntry[] = [];
  for (const n of doc.nodes) {
    if (n.type === 'force') {
      const kind = String(readForce(n, 'kind') ?? 'wave') as ForceKind;
      out.push({ id: n.id, kind: 'force', name: String(n.name ?? KIND_LABEL[kind] ?? 'Force'), owner: 'node:force', prefix: '', attached: attachedName(doc, n) });
    }
  }
  for (const n of doc.nodes) {
    if (n.type === 'fluid') out.push({ id: n.id, kind: 'fluid', name: String(n.name ?? 'Fluid'), owner: 'node:fluid', prefix: '', attached: attachedName(doc, n) });
  }
  for (const l of doc.layers) {
    const fb = (l as unknown as { feedback?: { enabled?: boolean } }).feedback;
    if (fb?.enabled) out.push({ id: l.id, kind: 'feedback', name: `Trails ${l.name}`, owner: 'layer', prefix: 'feedback.', attached: `Layer ${l.name}` });
  }
  return out;
}

function objectOf(doc: PDDocument, e: EffectEntry): Record<string, unknown> | undefined {
  return (e.kind === 'feedback' ? doc.layers.find((l) => l.id === e.id) : doc.nodes.find((n) => n.id === e.id)) as Record<string, unknown> | undefined;
}

export function activityOf(doc: PDDocument, e: EffectEntry): ActivitySpec {
  return readActivity(objectOf(doc, e) ?? {}, e.owner, e.prefix);
}

const enabledTrack = (doc: PDDocument, e: EffectEntry) =>
  doc.tracks.find((t) => t.target === e.id && t.path === `${e.prefix}enabled` && t.keys.length > 0 && t.mute !== true);

/** `enabled` at a frame (keyed: the track, stepped; else the stored value). Feedback: its own switch is the entry itself. */
export function enabledAt(doc: PDDocument, e: EffectEntry, f: number): boolean {
  if (e.kind === 'feedback') return true;
  const tr = enabledTrack(doc, e);
  if (tr) return steppedBoolean(tr, f);
  return activityOf(doc, e).enabled;
}

export function enabledKeys(doc: PDDocument, e: EffectEntry): number[] {
  return enabledTrack(doc, e)?.keys.map((k) => k.t) ?? [];
}

/** Activity factor at frame f (enabled x range x fades). */
export function effectFactor(doc: PDDocument, e: EffectEntry, f: number): number {
  const a = { ...activityOf(doc, e), enabled: enabledAt(doc, e, f) };
  return activityAt(a, f, doc.settings.frames).factor;
}

export function effectRange(doc: PDDocument, e: EffectEntry): [number, number] {
  return activeRange(activityOf(doc, e), doc.settings.frames);
}

/** Status at the scene's frame, with the reason when it does nothing. */
export function effectStatus(doc: PDDocument, scene: EvaluatedScene, e: EffectEntry): EffectStatus {
  const f = scene.time;
  const a = { ...activityOf(doc, e), enabled: enabledAt(doc, e, f) };
  const act = activityAt(a, f, doc.settings.frames);
  const [lo, hi] = activeRange(a, doc.settings.frames);
  if (act.reason === 'disabled') return { state: 'off', factor: 0, why: 'disabled' };
  if (act.reason === 'before' && act.factor === 0) return { state: 'off', factor: 0, why: `starts at frame ${lo}` };
  if (act.reason === 'after' && act.factor === 0) return { state: 'off', factor: 0, why: `ended at frame ${hi}` };
  const obj = (e.kind === 'feedback' ? undefined : scene.nodes.get(e.id)) as Record<string, unknown> | undefined;
  if (obj && Number(obj.strength ?? getProperty(e.owner, 'strength')?.default ?? 1) === 0) return { state: 'off', factor: 0, why: 'strength 0' };
  if (e.kind !== 'feedback' && !reachesAny(doc, scene, e)) return { state: 'off', factor: act.factor, why: 'no strokes reached' };
  if (act.state === 'fading') return { state: 'fading', factor: act.factor, why: act.reason === 'fadeIn' ? 'fading in' : 'fading out' };
  return { state: 'on', factor: 1, why: '' };
}

/** Some visible stroke is reached at this frame (forces: reach + bounds; fluids: reach). */
export function reachesAny(doc: PDDocument, scene: EvaluatedScene, e: EffectEntry): boolean {
  const nodes = (id: Id) => scene.nodes.get(id) ?? doc.nodes.find((n) => n.id === id);
  if (e.kind === 'force') {
    const frame = prepareForces(doc, scene);
    const f = frame.forces.find((x) => x.id === e.id);
    if (!f) return false;
    return scene.strokes.some((es) => {
      const sf = forcesForStroke(frame, es, nodes);
      return sf.strokes.includes(f) || sf.particles.includes(f);
    });
  }
  if (e.kind === 'fluid') return scene.strokes.some((es) => fluidsForStroke(doc, scene, es).some((h) => h.fluid.id === e.id));
  return true;
}

/** Effects (forces and fluids) reaching a stroke at this frame (the Dope sheet summary, Effects panel). */
export function effectsReachingStroke(doc: PDDocument, scene: EvaluatedScene, strokeId: Id): EffectEntry[] {
  const es = scene.strokes.find((s) => s.stroke.id === strokeId);
  if (!es) return [];
  const nodes = (id: Id) => scene.nodes.get(id) ?? doc.nodes.find((n) => n.id === id);
  const frame = prepareForces(doc, scene);
  const sf = forcesForStroke(frame, es, nodes);
  const ids = new Set([...sf.strokes, ...sf.particles].map((f) => f.id));
  for (const h of fluidsForStroke(doc, scene, es)) ids.add(h.fluid.id);
  return effectEntries(doc).filter((e) => ids.has(e.id));
}

export function statusText(s: EffectStatus): string {
  if (s.state === 'fading') return `fading ${Math.round(s.factor * 100)}%${s.why ? ` (${s.why})` : ''}`;
  if (s.state === 'off') return `off${s.why ? `: ${s.why}` : ''}`;
  return 'on';
}

// ---------------------------------------------------------------- edits (undoable)

/** Set activity fields (frames; -1 = project start / end). Inside a gesture for drags. */
export function setActivity(e: EffectEntry, patch: Partial<Record<'activeStart' | 'activeEnd' | 'fadeIn' | 'fadeOut', number>>, label = 'Effect range'): void {
  for (const [k, v] of Object.entries(patch)) docStore.execute(setProperty(e.id, `${e.prefix}${k}`, Math.round(v as number), label));
}

/** Eye toggle: flip `enabled` at the current frame (a key when keyed, else the stored value). */
export function toggleEffectEnabled(e: EffectEntry, frame: number): void {
  const doc = docStore.doc;
  if (e.kind === 'feedback') {
    docStore.execute(setProperty(e.id, 'feedback.enabled', false, 'Trails off'));
    return;
  }
  const next = !enabledAt(doc, e, frame);
  if (enabledTrack(doc, e)) {
    const def = getProperty(e.owner, 'enabled');
    docStore.execute(setKeysCommand(entriesFor(e.id, 'enabled', def, next, frame), next ? 'Enable effect' : 'Disable effect'));
  } else docStore.execute(setProperty(e.id, 'enabled', next, next ? 'Enable effect' : 'Disable effect'));
}
