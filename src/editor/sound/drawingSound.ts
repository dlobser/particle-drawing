/**
 * Sound while drawing: pen samples of the brush tool -> core/sound/live.ts LiveSoundGenerator (one
 * per enabled sound style of the brush's Look) -> the stroke sound worklet (player.ts), timed by
 * the pens' own timestamps mapped onto the engine clock at pen down plus DRAW_LOOKAHEAD.
 *
 *   drawingSoundBegin(e, ...)  pen down; false when nothing will sound (feature off, preference
 *                              off, the Look has no sound style): the brush then skips every call
 *   drawingSoundPush(...)      per accepted pen sample (frame px from canvas px, no allocation here)
 *   drawingSoundEnd(ms)        pen up / cancel: release
 *
 * Preference: drawing prefs `drawingSound` (default on; drawing/drawingState.ts), get / set with
 * drawingSoundEnabled() / setDrawingSoundEnabled(on).
 */
import { decodedSeconds } from '../../core/audio/pcm';
import { hash32 } from '../../core/sound/dsp/rand';
import { LiveSoundGenerator, type LivePenSample } from '../../core/sound/live';
import { isStrokeSoundOn, soundStylesOf } from '../../core/sound/model';
import type { Brush, Look } from '../../core';
import { fitScale, type ViewTransform } from '../../engine/camera';
import type { FrameView } from '../../engine/frameCamera';
import { useDrawing } from '../drawing/drawingState';
import { docStore } from '../state/session';
import { canvasToFramePx, DRAW_LOOKAHEAD, penTime } from './protocol';
import { strokeSoundLiveClock, strokeSoundPostEvents } from './player';

/** Is sound while drawing on (editor preference)? */
export const drawingSoundEnabled = (): boolean => useDrawing.getState().drawingSound;
export const setDrawingSoundEnabled = (on: boolean): void => useDrawing.getState().set({ drawingSound: on });

interface Session {
  gens: LiveSoundGenerator[];
  anchorEngine: number;
  anchorMs: number;
  view: ViewTransform;
  size: FrameView['size'];
  fit: number;
  last: number;
}

let session: Session | null = null;
// two sample objects used in turn: LiveSoundGenerator keeps a reference to the previous sample
const pair: [LivePenSample, LivePenSample] = [
  { x: 0, y: 0, pressure: 1, tiltX: 0, tiltY: 0, time: 0 },
  { x: 0, y: 0, pressure: 1, tiltX: 0, tiltY: 0, time: 0 },
];
let turn = 0;
const nextSample = (): LivePenSample => pair[(turn ^= 1)];
const lastSample = (): LivePenSample => pair[turn];

/** Pen down with the brush. Returns false (and does nothing) when this stroke will not sound. */
export function drawingSoundBegin(timeStampMs: number, fv: FrameView, brush: Brush, look: Look | undefined, seed: number): boolean {
  session = null;
  const doc = docStore.doc;
  if (!look || !isStrokeSoundOn(doc.settings) || !drawingSoundEnabled()) return false;
  const styles = soundStylesOf(look);
  if (!styles.length) return false;
  const clk = strokeSoundLiveClock(doc);
  if (!clk) return false;
  const now = performance.now();
  const anchorEngine = clk.engineNow + DRAW_LOOKAHEAD;
  const gens = styles.map((st, i) => {
    const g = new LiveSoundGenerator(st, {
      frameWidth: fv.size.frameW,
      frameHeight: fv.size.frameH,
      seed: hash32(seed >>> 0, i, 0x5d),
      width: brush.width,
      color: brush.color,
      opacity: brush.color[3] ?? 1,
      sampleSeconds: st.source === 'sample' && st.asset ? decodedSeconds(st.asset) : undefined,
    });
    g.begin(penTime(anchorEngine, now, timeStampMs));
    return g;
  });
  session = { gens, anchorEngine, anchorMs: now, view: fv.vp.viewTransform, size: fv.size, fit: fitScale(fv.size), last: 0 };
  return true;
}

/** One accepted pen sample (canvas px, filtered pressure 0..1, tilt degrees, event timeStamp ms). */
export function drawingSoundPush(px: number, py: number, pressure: number, tiltX: number, tiltY: number, timeStampMs: number): void {
  const s = session;
  if (!s) return;
  const sample = nextSample();
  canvasToFramePx(px, py, s.view, s.size, s.fit, sample);
  sample.pressure = pressure;
  sample.tiltX = tiltX;
  sample.tiltY = tiltY;
  // never earlier than the previous sample (coalesced events can share timestamps)
  sample.time = s.last = Math.max(s.last, penTime(s.anchorEngine, s.anchorMs, timeStampMs));
  for (const g of s.gens) {
    const ev = g.push(sample);
    if (ev.length) strokeSoundPostEvents(ev);
  }
}

/**
 * Pen up or cancel: release. The generators keep being fed the last pen position (every 30 ms, on
 * the same clock mapping) until their release is over, so sustained grains fade out instead of
 * stopping dead (also while the next stroke is drawn).
 */
export function drawingSoundEnd(timeStampMs: number): void {
  const s = session;
  session = null;
  if (!s) return;
  const t = Math.max(s.last, penTime(s.anchorEngine, s.anchorMs, timeStampMs));
  let release = 0;
  for (const g of s.gens) {
    g.end(t);
    release = Math.max(release, g.style.release);
  }
  if (!(release > 0) || !s.last) return;
  const tails: [LivePenSample, LivePenSample] = [{ ...lastSample(), time: t }, { ...lastSample(), time: t }];
  let k = 0;
  let time = t;
  const stopAt = t + release;
  const timer = setInterval(() => {
    const tail = tails[(k ^= 1)];
    tail.time = time = Math.max(time, penTime(s.anchorEngine, s.anchorMs, performance.now()));
    for (const g of s.gens) {
      const ev = g.push(tail);
      if (ev.length) strokeSoundPostEvents(ev);
    }
    if (time >= stopAt) clearInterval(timer);
  }, 30);
}
