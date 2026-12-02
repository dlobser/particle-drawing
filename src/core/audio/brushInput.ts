/**
 * Audio as an input column of the brush dynamics grid (spec "frames" > Audio as a driver): the
 * sound between two chosen times is laid along the line, start of the stroke = `from`, end = `to`.
 * The brush itself holds `brush.audio = { track, signal, from, to }` (seconds); the dynamics
 * evaluator asks here for the value at a fraction of the stroke.
 */
import type { Id, PDDocument } from '../types';
import { signalAt } from './signals';

export interface BrushAudio {
  /** Audio track id (or name). */
  track: Id;
  signal: string;
  /** Seconds on the timeline mapped to the start and end of the stroke. */
  from: number;
  to: number;
}

let docProvider: (() => PDDocument | undefined) | null = null;

/** The editor tells core which document the brush draws into (signals are per document). */
export function setAudioDocumentProvider(fn: (() => PDDocument | undefined) | null): void {
  docProvider = fn;
}

/** 0..1 signal value for a position along the stroke (0 = start, 1 = end). */
export function brushAudioValue(spec: BrushAudio | undefined, fraction: number, doc = docProvider?.()): number {
  if (!spec || !spec.track || !doc) return 0;
  const s = spec.from + (spec.to - spec.from) * Math.min(1, Math.max(0, fraction));
  return signalAt(doc, spec.track, spec.signal || 'level', s * (doc.settings.fps || 24));
}
