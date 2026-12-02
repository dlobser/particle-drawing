/**
 * Decoded sound data, by asset id. Decoding needs the browser (Web Audio), so the editor and the
 * file render decode assets and register the samples here; everything in core (signals, mixdown,
 * drivers) reads them. Same samples in = same values out, so renders repeat.
 */
import type { Id } from '../types';

export interface Pcm {
  sampleRate: number;
  /** One Float32Array per channel. */
  channels: Float32Array[];
}

const decoded = new Map<Id, Pcm>();
const listeners = new Set<(asset: Id) => void>();
let version = 0;

export function setDecodedAudio(asset: Id, pcm: Pcm): void {
  decoded.set(asset, pcm);
  version++;
  listeners.forEach((l) => l(asset));
}

export function decodedAudio(asset: Id): Pcm | undefined {
  return decoded.get(asset);
}

export function decodedSeconds(asset: Id): number | undefined {
  const p = decoded.get(asset);
  return p ? (p.channels[0]?.length ?? 0) / p.sampleRate : undefined;
}

/** Increments whenever new samples arrive (cache keys). */
export const decodedVersion = () => version;

export function onDecodedAudio(fn: (asset: Id) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Linear-interpolated mono sample at `s` seconds (0 outside the data). */
export function monoAt(p: Pcm, s: number): number {
  const x = s * p.sampleRate;
  const i = Math.floor(x);
  const n = p.channels[0]?.length ?? 0;
  if (i < 0 || i >= n) return 0;
  const f = x - i;
  let v = 0;
  for (const ch of p.channels) v += ch[i] + (i + 1 < n ? (ch[i + 1] - ch[i]) * f : 0);
  return v / Math.max(1, p.channels.length);
}
