/**
 * Cached stroke sound events for playback scheduling and scrubbing (main thread).
 *
 *   soundEventsAt(doc, frame, docStore.revision)          grains starting in that frame
 *   soundEventsForSpan(doc, first, last, revision)        frames [first, last], time-ordered
 *
 * One StrokeSoundGenerator is kept per (document object, `version`, decoded-sample version); pass
 * the DocStore revision as `version` (the document is mutated in place, so its identity alone does
 * not say it changed). Results per frame are kept (LRU, 600 frames); a sequential walk (playback)
 * evaluates each frame once, plus the frames a release needs. Returns [] when stroke sound is off.
 */
import { decodedVersion } from '../../core/audio/pcm';
import type { SoundEvent } from '../../core/sound/dsp/events';
import { isStrokeSoundOn } from '../../core/sound/model';
import type { PDDocument } from '../../core/types';
import { StrokeSoundGenerator, type SoundGenOptions } from './generate';

const MAX_FRAMES = 600;

let current: { doc: PDDocument; version: number; decoded: number; gen: StrokeSoundGenerator; frames: Map<number, SoundEvent[]> } | null = null;

function entry(doc: PDDocument, version: number, opt?: SoundGenOptions) {
  const decoded = decodedVersion();
  if (!current || current.doc !== doc || current.version !== version || current.decoded !== decoded) {
    current = { doc, version, decoded, gen: new StrokeSoundGenerator(doc, opt), frames: new Map() };
  }
  return current;
}

/** Grains starting in frame `frame` (cached). `version`: the DocStore revision (or any change counter). */
export function soundEventsAt(doc: PDDocument, frame: number, version = 0, opt?: SoundGenOptions): readonly SoundEvent[] {
  if (!isStrokeSoundOn(doc.settings)) return [];
  const e = entry(doc, version, opt);
  const f = Math.floor(frame);
  let list = e.frames.get(f);
  if (!list) {
    list = e.gen.eventsForFrame(f);
    e.frames.set(f, list);
    while (e.frames.size > MAX_FRAMES) e.frames.delete(e.frames.keys().next().value as number);
  }
  return list;
}

/** Grains starting in frames [first, last], time-ordered (cached per frame). */
export function soundEventsForSpan(doc: PDDocument, first: number, last: number, version = 0, opt?: SoundGenOptions): SoundEvent[] {
  const out: SoundEvent[] = [];
  for (let f = Math.floor(first); f <= Math.floor(last); f++) out.push(...soundEventsAt(doc, f, version, opt));
  return out;
}

/** Drop the cache (e.g. after loading another document). */
export function invalidateSoundEvents(): void {
  current = null;
}
