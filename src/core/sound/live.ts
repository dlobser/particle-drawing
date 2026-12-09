/**
 * Sound while drawing: raw pen input + a sound style -> SoundEvents in real time (pure, no Web Audio).
 * The editor feeds pen samples as they arrive and posts the returned events to the playback engine
 * (an AudioWorklet running dsp/engine.ts). Same mapping and grain maths as the timeline generator
 * (./grains.ts), so a line sounds while drawn much as it will on playback.
 *
 *   const live = new LiveSoundGenerator(style, { frameWidth: 1920, frameHeight: 1080, seed, width: 8, color });
 *   live.begin(engineTime);
 *   events = live.push({ x, y, pressure, tiltX, tiltY, time });   // per pointer sample
 *   live.end(time);                                               // pen up (release follows)
 *
 * Coordinates are frame pixels (y down, as on screen); `time` is in the playback engine's clock
 * (seconds; use SoundEngine.time / the worklet's currentTime mapping plus a small lookahead). Grains
 * are laid out evenly between the previous sample's time and this one. Inputs: x, y from the
 * position; pressure, tilt from the pen; speed and curvature smoothed as in brush dynamics; arc =
 * distance drawn / frame width (wrapping); width / brightness / opacity / user1-4 from the options
 * (the brush's values); change = speed; depth 0.
 */
import { Rng, hash32 } from './dsp/rand';
import type { SoundEvent } from './dsp/events';
import {
  applySoundMap, makeGrainEvent, neutralInputs, normaliseBrightness, normaliseCurvature, normaliseSpeed, normaliseTilt,
  normaliseWidth, strokeEnvelope, type SoundInputs,
} from './grains';
import { resolveSoundStyle, type SoundStyleParams } from './model';
import type { LookStyle } from '../types';

export interface LivePenSample {
  /** Frame pixels, y down. */
  x: number;
  y: number;
  /** 0..1 (mouse: 1). */
  pressure: number;
  /** Degrees (PointerEvent tiltX / tiltY). */
  tiltX?: number;
  tiltY?: number;
  /** Seconds in the playback engine's clock. */
  time: number;
}

export interface LiveSoundOptions {
  frameWidth: number;
  frameHeight: number;
  /** The new stroke's seed (randomness). */
  seed: number;
  /** Brush width in units. */
  width?: number;
  /** Brush colour (rgb 0..1). */
  color?: ArrayLike<number>;
  opacity?: number;
  /** user1..user4 values 0..1. */
  user?: [number, number, number, number];
  /** Length of a sample source in seconds (for read offsets); 0 / undefined = unknown. */
  sampleSeconds?: number;
  /** Units per frame pixel (speed in units / s); default 1 (home plane). */
  unitsPerPixel?: number;
}

export class LiveSoundGenerator {
  readonly style: SoundStyleParams;
  private o: LiveSoundOptions;
  private prev: LivePenSample | null = null;
  private start = 0;
  private gone = Infinity;
  private distance = 0;
  private speed = 0;
  private curvature = 0;
  private dir: number | undefined;
  private debt = 0;
  private count = 0;
  private inputs: SoundInputs = neutralInputs();

  constructor(style: LookStyle | SoundStyleParams, opts: LiveSoundOptions) {
    this.style = resolveSoundStyle(style);
    this.o = opts;
  }

  /** Pen down at engine time `time`. */
  begin(time: number): void {
    this.start = time;
    this.gone = Infinity;
    this.prev = null;
    this.distance = this.speed = this.curvature = this.debt = 0;
    this.dir = undefined;
    this.count = 0;
  }

  /** Pen up: in 'infinite' sustain the release starts here. */
  end(time: number): void {
    this.gone = time;
  }

  /** The newest inputs (for meters / debugging). */
  get currentInputs(): Readonly<SoundInputs> {
    return this.inputs;
  }

  /** One pen sample; returns the grains due since the previous one (time-ordered). */
  push(s: LivePenSample): SoundEvent[] {
    const st = this.style;
    if (!st.enabled) return [];
    const p = this.prev;
    if (!p) this.start = Math.min(this.start || s.time, s.time);
    const fw = Math.max(1, this.o.frameWidth), fh = Math.max(1, this.o.frameHeight);
    const upp = this.o.unitsPerPixel ?? 1;
    let dt = 0;
    if (p) {
      dt = Math.max(0, s.time - p.time);
      const dx = (s.x - p.x) * upp, dy = (s.y - p.y) * upp;
      const step = Math.hypot(dx, dy);
      this.distance += step;
      if (dt > 0) this.speed += (normaliseSpeed(step / dt) - this.speed) * 0.3;
      if (step > 1e-6) {
        const dir = Math.atan2(dy, dx);
        if (this.dir !== undefined) {
          let turn = Math.abs(dir - this.dir);
          if (turn > Math.PI) turn = 2 * Math.PI - turn;
          this.curvature += (normaliseCurvature(turn / step) - this.curvature) * 0.3;
        }
        this.dir = dir;
      }
    }
    const inp = neutralInputs();
    inp.x = Math.min(1, Math.max(0, s.x / fw));
    inp.y = Math.min(1, Math.max(0, 1 - s.y / fh));
    inp.pressure = Math.min(1, Math.max(0, s.pressure));
    inp.tilt = normaliseTilt(s.tiltX ?? 0, s.tiltY ?? 0);
    inp.speed = this.speed;
    inp.change = this.speed;
    inp.curvature = this.curvature;
    inp.arc = ((this.distance / (fw * upp)) % 1 + 1) % 1;
    inp.width = normaliseWidth(this.o.width ?? 8);
    inp.brightness = this.o.color ? normaliseBrightness(this.o.color) : 1;
    inp.opacity = this.o.opacity ?? 1;
    const u = this.o.user ?? [0, 0, 0, 0];
    inp.user1 = u[0];
    inp.user2 = u[1];
    inp.user3 = u[2];
    inp.user4 = u[3];
    this.inputs = inp;
    const from = p ? p.time : s.time;
    this.prev = s;
    if (!p) return [];
    const g = applySoundMap(st, inp);
    this.debt += st.density * g.densityMul * dt;
    const n = Math.floor(this.debt);
    if (n <= 0) return [];
    this.debt -= n;
    const out: SoundEvent[] = [];
    const rng = new Rng(hash32(this.o.seed, this.count, 0x11fe));
    for (let k = 0; k < n; k++) {
      const t = from + ((k + 1) / n) * (s.time - from);
      const env = strokeEnvelope(t, this.start, this.gone, st);
      this.count++;
      if (env <= 0) continue;
      out.push(makeGrainEvent(st, g, t, env, rng, undefined, this.o.sampleSeconds));
    }
    return out;
  }
}
