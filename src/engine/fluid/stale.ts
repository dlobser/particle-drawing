/**
 * Stale tracking (spec: "change an emitter, a wall or a setting and the sim is marked stale from that
 * frame on"). A run records input signatures: solver settings (+ their keys), the domain, scene forces
 * (when used as input) and each marked stroke (shape, channels, marking, reveal, keys) with the first
 * frame it can affect (its drawing's start). Comparing with the current document gives the first stale
 * frame: settings / domain / forces -> the start frame; a stroke -> the earlier of its old and new start.
 */
import type { Id, PDDocument, SceneNode, Stroke } from '../../core/types';
import { fluidMark } from './raster';

export interface SimInputs {
  settings: string;
  domain: string;
  forces: string;
  strokes: Record<Id, [sig: string, first: number]>;
}

/** Settings that only change how the cache is used (not the sim itself). */
const RENDER_ONLY = new Set(['enabled', 'target', 'strength', 'strokeMul', 'particleMul', 'particleSpread', 'particleDiffuse', 'falloff', 'falloffWidth', 'timing', 'affects', 'carryMarked',
  'particleResolution', 'sim', 'name', 'parent', 'attach', 'tag', 'locked', 'visible', 'transform', 'effectsOff', 'id', 'type', 'center', 'size', 'surface']);

function hash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 13);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${s.length}`;
}

const tracksOf = (doc: PDDocument, id: Id) => doc.tracks.filter((t) => t.target === id).map((t) => [t.path, t.keys, t.pre, t.post, t.mute]);

function firstFrame(doc: PDDocument, id: Id): number {
  for (const l of doc.layers) for (const d of l.drawings) if (d.strokes.includes(id)) return d.start;
  return 0;
}
/** Frames the stroke's drawing covers (visibility changes the masks). */
function drawingSpan(doc: PDDocument, id: Id): [number, number, boolean] {
  for (const l of doc.layers) for (const d of l.drawings) if (d.strokes.includes(id)) return [d.start, d.length, l.visible !== false];
  return [0, 0, false];
}

export function strokeSig(doc: PDDocument, s: Stroke): string {
  const S = s as unknown as Record<string, unknown>;
  return hash(JSON.stringify([s.curve, s.channels, S.fluid, S.reveal, S.transform, s.surface, S.group, S.visible, tracksOf(doc, s.id), drawingSpan(doc, s.id)]));
}

export function simInputs(doc: PDDocument, node: SceneNode, usesForces: boolean): SimInputs {
  const settings: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) if (!RENDER_ONLY.has(k)) settings[k] = v;
  const strokes: SimInputs['strokes'] = {};
  for (const s of doc.strokes) {
    if (fluidMark(s).role === 'none') continue;
    strokes[s.id] = [strokeSig(doc, s), firstFrame(doc, s.id)];
  }
  return {
    settings: hash(JSON.stringify([settings, tracksOf(doc, node.id).filter((t) => !RENDER_ONLY.has(String(t[0]).split('.')[0])), doc.settings.fps])),
    domain: hash(JSON.stringify([node.surface, node.center, node.size])),
    forces: usesForces ? hash(JSON.stringify([doc.nodes.filter((n) => n.type === 'force'), doc.tracks.filter((t) => doc.nodes.some((n) => n.type === 'force' && n.id === t.target))])) : '',
    strokes,
  };
}

/** First stale frame (null = still valid). */
export function staleFrom(old: SimInputs | undefined, now: SimInputs, start: number): number | null {
  if (!old) return start;
  if (old.settings !== now.settings || old.domain !== now.domain || old.forces !== now.forces) return start;
  let first = Infinity;
  const ids = new Set([...Object.keys(old.strokes ?? {}), ...Object.keys(now.strokes)]);
  for (const id of ids) {
    const a = old.strokes?.[id], b = now.strokes[id];
    if (a && b && a[0] === b[0]) continue;
    first = Math.min(first, a?.[1] ?? Infinity, b?.[1] ?? Infinity);
  }
  return first === Infinity ? null : Math.max(start, first);
}
