/**
 * Age along a stroke (spec "forces" > Timing against draw-on): the time since the draw-on head passed
 * a place u. The head track is baked into a small per-stroke lookup of "frame when the head reached
 * u" at AGE_TABLE evenly spaced u (cached until the track or reveal settings change), so age is a
 * table lookup on both CPU and GPU (stroke param vec4 25-27).
 *
 * No reveal: the whole line appears at its drawing's start frame (age = time since then).
 * Reveal without a track: places at or behind the static head have that same age, others are
 * never reached. Reached never = NEVER (ramp stays 0).
 */
import { evaluateTrackObject, type TrackLike } from '../../curves/keyframes';
import { readParam } from '../../core/properties/resolve';
import type { PDDocument, Stroke, Track } from '../../core/types';

export const AGE_TABLE = 12;
export const NEVER = 1e9;

/** Head-space coordinate x for a place u (the reveal direction mapping, see reveal/math.ts). */
export function headCoord(u: number, direction: string, center: number): number {
  if (direction === 'reverse') return 1 - u;
  if (direction === 'fromCenter' || direction === 'toCenter') {
    const half = Math.max(center, 1 - center, 1e-6);
    const x = Math.abs(u - center) / half;
    return direction === 'toCenter' ? 1 - x : x;
  }
  return u;
}

export function headTrack(doc: PDDocument, strokeId: string): Track | undefined {
  const solo = doc.tracks.some((t) => t.solo === true);
  return doc.tracks.find((t) => t.target === strokeId && t.path === 'reveal.head' && t.keys.length > 0 && t.mute !== true && (!solo || t.solo === true));
}

/** First frame at which the head reaches head coordinate x (NEVER when it does not). */
export function headPassTime(track: TrackLike | undefined, staticHead: number | undefined, x: number, drawingStart: number): number {
  if (staticHead === undefined) return drawingStart; // no reveal: whole line from the drawing start
  if (!track) return x <= staticHead + 1e-6 ? drawingStart : NEVER;
  const keys = track.keys;
  const t0 = keys[0].t, t1 = keys[keys.length - 1].t;
  const head = (t: number) => Number(evaluateTrackObject(track, t) ?? 0);
  if (head(t0) >= x - 1e-6) return Math.min(t0, drawingStart);
  const span = Math.max(t1 - t0, 1e-6);
  const dt = Math.max(span / 512, 1 / 64);
  let prevT = t0, prevH = head(t0);
  for (let t = t0 + dt; t <= t1 + dt * 0.5; t += dt) {
    const tt = Math.min(t, t1);
    const h = head(tt);
    if (h >= x - 1e-6) {
      // linear refinement inside the step
      const f = h > prevH ? (x - prevH) / (h - prevH) : 1;
      return prevT + (tt - prevT) * Math.min(1, Math.max(0, f));
    }
    prevT = tt;
    prevH = h;
  }
  return NEVER;
}

const cache = new Map<string, { sig: string; table: Float32Array }>();

/** Head-pass frame for AGE_TABLE places along the stroke (document stroke, not a keyed copy). */
export function headTimeTable(doc: PDDocument, stroke: Stroke, drawingStart: number): Float32Array {
  const S = stroke as unknown as Record<string, unknown>;
  const hasReveal = stroke.reveal !== undefined;
  const track = hasReveal ? headTrack(doc, stroke.id) : undefined;
  const dir = hasReveal ? String(readParam(S, 'stroke', 'reveal.direction') ?? 'forward') : 'forward';
  const center = hasReveal ? Number(readParam(S, 'stroke', 'reveal.center') ?? 0.5) : 0.5;
  const staticHead = hasReveal ? Number(readParam(S, 'stroke', 'reveal.head') ?? 1) : undefined;
  const sig = `${drawingStart}|${dir}|${center}|${staticHead}|${track ? JSON.stringify([track.keys, track.pre, track.post]) : ''}`;
  const hit = cache.get(stroke.id);
  if (hit && hit.sig === sig) return hit.table;
  const table = new Float32Array(AGE_TABLE);
  for (let i = 0; i < AGE_TABLE; i++) {
    const u = i / (AGE_TABLE - 1);
    table[i] = headPassTime(track, staticHead, headCoord(u, dir, center), drawingStart);
  }
  cache.set(stroke.id, { sig, table });
  return table;
}

/** Age in seconds at place u and time t (frames). Mirrors forceAge() in forces.wgsl.ts. */
export function ageAt(table: ArrayLike<number>, u: number, t: number, fps: number): number {
  const f = Math.min(1, Math.max(0, u)) * (AGE_TABLE - 1);
  const i = Math.min(Math.floor(f), AGE_TABLE - 2);
  const a = table[i], b = table[i + 1];
  const th = a >= NEVER || b >= NEVER ? Math.max(a, b) : a + (b - a) * (f - i);
  return (t - th) / Math.max(fps, 1e-6);
}
