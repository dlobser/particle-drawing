/**
 * Stroke sound in the editor (main thread): one AudioWorkletNode (strokeSound.worklet.ts, running
 * core/sound/dsp SoundEngine) on the editor's AudioContext (frames/audio.ts audioCtx), fed with
 * cached grain events (engine/sound/cache.ts soundEventsAt) during playback and scrubbing, and with
 * live pen grains while drawing (drawingSound.ts).
 *
 *   strokeSoundPlayFrom(frame, hi)   playback starts / restarts at `frame` (range end `hi`); loop wraps
 *                                    and scrubs while playing pass keepTails so echo / reverb ring on
 *   strokeSoundPump()                every animation frame while playing: posts frames due within the
 *                                    lookahead, resends after document changes
 *   strokeSoundStop()                playback stopped: silence
 *   strokeSoundScrub(frame)          playhead moved while stopped: that frame's grains, briefly
 *
 * Inert while `settings.strokeSound` is off or no Look has an enabled sound style: nothing is
 * created, no AudioContext is touched, the pump is one boolean test. The worklet is created on the
 * first call from a user gesture path (play, scrub, pen down); the AudioContext is resumed there too.
 * Master effects (settings.soundFx) and the sound-style samples (decoded by frames/audio.ts
 * decodeAllAudio) follow the document; sample decodes and document edits during playback resend
 * the frames not yet started.
 *
 * Debug: `setStrokeSoundMeter(true)` (or localStorage 'pd.strokeSound.meter' = '1') makes the
 * worklet report its output peak; `strokeSoundStats()` holds the latest numbers (also on
 * `window.pdStrokeSound` in dev builds).
 */
import { decodedAudio, onDecodedAudio, type Pcm } from '../../core/audio/pcm';
import type { SoundEvent } from '../../core/sound/dsp/events';
import { isStrokeSoundOn, soundFxOf, soundStylesOf } from '../../core/sound/model';
import type { PDDocument } from '../../core/types';
import { soundEventsAt } from '../../engine/sound/cache';
import { audioCtx } from '../frames/audio';
import { docStore } from '../state/session';
import { EngineClock, FrameScheduler, playbackLookahead, PROCESSOR_NAME, type FromWorklet, type ToWorklet } from './protocol';
import workletUrl from './strokeSound.worklet.ts?worker&url';

/** Can this document make stroke sound at all (setting on and a Look with an enabled sound style)? */
export function strokeSoundActive(doc: PDDocument): boolean {
  if (!isStrokeSoundOn(doc.settings)) return false;
  for (const l of doc.looks) for (const st of l.styles) if (st.type === 'sound' && st.enabled !== false) return true;
  return false;
}

/** Asset ids the document's sound styles read (sample sources). */
export function soundStyleAssets(doc: PDDocument): string[] {
  const s = new Set<string>();
  for (const l of doc.looks) {
    if (!l.styles.some((st) => st.type === 'sound')) continue;
    for (const st of soundStylesOf(l)) if (st.source === 'sample' && st.asset) s.add(st.asset);
  }
  return [...s];
}

export interface StrokeSoundStats {
  /** Worklet state: none (never needed), loading, ready, failed. */
  state: 'none' | 'loading' | 'ready' | 'failed';
  playing: boolean;
  eventsPosted: number;
  framesPosted: number;
  messages: number;
  /** Latest worklet meter (only while the meter is on). */
  meter: Omit<FromWorklet, 't'> | null;
  /** Highest meter peak since the meter was switched on. */
  maxPeak: number;
  error?: string;
}

const stats: StrokeSoundStats = { state: 'none', playing: false, eventsPosted: 0, framesPosted: 0, messages: 0, meter: null, maxPeak: 0 };
export const strokeSoundStats = (): Readonly<StrokeSoundStats> => stats;

let node: AudioWorkletNode | null = null;
let loading: Promise<AudioWorkletNode | null> | null = null;
let queue: ToWorklet[] = [];
const clock = new EngineClock();
const sched = new FrameScheduler();
let playing = false;
let resend = false;
let installed = false;
let sentFx = '';
const sentSamples = new Map<string, Pcm>();
let meterOn = readMeterPref();

function readMeterPref(): boolean {
  try {
    return localStorage.getItem('pd.strokeSound.meter') === '1';
  } catch {
    return false;
  }
}

function post(m: ToWorklet): void {
  stats.messages++;
  if (m.t === 'events') stats.eventsPosted += m.events.length;
  if (node) node.port.postMessage(m);
  else queue.push(m);
}

/** The AudioContext, resumed (call from a user gesture path). */
function context(): AudioContext | null {
  const c = audioCtx();
  if (c && c.state === 'suspended') void c.resume();
  return c;
}

/** Create the worklet node once (async); messages posted meanwhile are queued. */
function ensureWorklet(c: AudioContext): void {
  if (node || loading) return;
  if (!c.audioWorklet) {
    stats.state = 'failed';
    stats.error = 'AudioWorklet unavailable (needs a secure context)';
    return;
  }
  install();
  stats.state = 'loading';
  const fx = soundFxOf(docStore.doc.settings);
  sentFx = JSON.stringify(fx);
  loading = c.audioWorklet
    .addModule(workletUrl)
    .then(() => {
      const n = new AudioWorkletNode(c, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { fx, meter: meterOn },
      });
      n.port.onmessage = (e: MessageEvent<FromWorklet>) => {
        if (e.data?.t !== 'meter') return;
        const { t: _t, ...m } = e.data;
        stats.meter = m;
        stats.maxPeak = Math.max(stats.maxPeak, m.peak);
      };
      n.connect(c.destination);
      node = n;
      stats.state = 'ready';
      for (const m of queue) n.port.postMessage(m);
      queue = [];
      return n;
    })
    .catch((err) => {
      console.warn('[stroke sound] worklet failed to load', err);
      stats.state = 'failed';
      stats.error = String(err);
      queue = [];
      return null;
    });
}

/** Ready to post (worklet created or loading), or false when stroke sound cannot / need not play. */
function ready(doc: PDDocument): boolean {
  if (!strokeSoundActive(doc)) return false;
  const c = context();
  if (!c) return false;
  ensureWorklet(c);
  if (stats.state === 'failed') return false;
  syncFx(doc);
  syncSamples(doc);
  return true;
}

function syncFx(doc: PDDocument): void {
  const fx = soundFxOf(doc.settings);
  const key = JSON.stringify(fx);
  if (key === sentFx) return;
  sentFx = key;
  const { maxGrains: _m, ...dsp } = fx;
  post({ t: 'fx', fx: dsp });
}

function syncSamples(doc: PDDocument): void {
  for (const id of soundStyleAssets(doc)) {
    const p = decodedAudio(id);
    if (!p || sentSamples.get(id) === p) continue;
    sentSamples.set(id, p);
    post({ t: 'sample', id, channels: p.channels, sampleRate: p.sampleRate });
  }
}

/** Document / decode listeners, once the worklet is first needed. */
function install(): void {
  if (installed) return;
  installed = true;
  docStore.subscribe(() => {
    const doc = docStore.doc;
    if (!strokeSoundActive(doc)) {
      if (playing) strokeSoundStop();
      return;
    }
    syncFx(doc);
    syncSamples(doc);
    if (playing) resend = true;
  });
  onDecodedAudio(() => {
    syncSamples(docStore.doc);
    if (playing) resend = true;
  });
}

/** Timeline seconds now, by the AudioContext clock (the clips' clock). */
function timelineNow(c: AudioContext): number {
  return clock.engineTime(c.currentTime);
}

function postFrames(doc: PDDocument, from: number, to: number): void {
  const rev = docStore.revision;
  for (let f = from; f <= to; f++) {
    const ev = soundEventsAt(doc, f, rev) as SoundEvent[];
    stats.framesPosted++;
    if (ev.length) post({ t: 'events', events: ev });
  }
}

/**
 * Playback (re)starts at `frame`; frames up to `hi` (inclusive range end) will be posted.
 * keepTails: a loop wrap or a jump while playing (effects ring on).
 */
export function strokeSoundPlayFrom(frame: number, hi: number, keepTails = false): void {
  const doc = docStore.doc;
  if (!ready(doc)) {
    if (playing) strokeSoundStop();
    return;
  }
  const c = audioCtx()!;
  const fps = Math.max(1, doc.settings.fps);
  post(clock.seek(frame / fps, c.currentTime, keepTails));
  sched.start(frame, hi, fps);
  playing = stats.playing = true;
  resend = false;
  strokeSoundPump();
}

/** Post the frames due (call every animation frame while playing). */
export function strokeSoundPump(): void {
  if (!playing) return;
  const c = audioCtx();
  if (!c) return;
  const doc = docStore.doc;
  const now = timelineNow(c);
  if (resend) {
    resend = false;
    const from = sched.rewind(now);
    if (from !== null) post({ t: 'clear', from });
  }
  const r = sched.due(now, playbackLookahead(sched.fps));
  if (r) postFrames(doc, r[0], r[1]);
}

/** Playback stopped (or went where clips are silent: backwards, every-frame mode). */
export function strokeSoundStop(): void {
  if (!playing) return;
  playing = stats.playing = false;
  resend = false;
  post({ t: 'reset' });
}

/** Playhead moved while stopped: that frame's grains through the worklet (a new scrub cuts the last one's voices). */
export function strokeSoundScrub(frame: number): void {
  const doc = docStore.doc;
  if (playing || !ready(doc)) return;
  const c = audioCtx()!;
  const fps = Math.max(1, doc.settings.fps);
  post(clock.seek(frame / fps, c.currentTime, true));
  postFrames(doc, Math.floor(frame), Math.floor(frame));
}

/**
 * For drawing sound: make sure the worklet runs (from the pen-down gesture) and return the engine
 * time now, or null when it cannot play.
 */
export function strokeSoundLiveClock(doc: PDDocument): { engineNow: number } | null {
  if (!ready(doc)) return null;
  const c = audioCtx()!;
  return { engineNow: clock.engineTime(c.currentTime) };
}

/** Post live grains (drawingSound.ts). */
export function strokeSoundPostEvents(events: readonly SoundEvent[]): void {
  if (events.length) post({ t: 'events', events });
}

/** Debug peak meter in the worklet. */
export function setStrokeSoundMeter(on: boolean): void {
  meterOn = on;
  stats.maxPeak = 0;
  stats.meter = null;
  try {
    if (on) localStorage.setItem('pd.strokeSound.meter', '1');
    else localStorage.removeItem('pd.strokeSound.meter');
  } catch {
    /* storage blocked */
  }
  if (node || loading) post({ t: 'meter', on });
}

if (import.meta.env?.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).pdStrokeSound = { stats: strokeSoundStats, setMeter: setStrokeSoundMeter };
}
