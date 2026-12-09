/**
 * AudioWorkletProcessor running the stroke sound DSP (core/sound/dsp SoundEngine) for live playback,
 * scrubbing and sound while drawing. Loaded by player.ts through Vite's `?worker&url` (bundled with
 * its imports in dev and in the build). Messages: protocol.ts. Applied in order at the start of the
 * next block, so a seek uses that block's currentTime (see protocol.ts "Clocks").
 *
 * Idle (no voices, nothing scheduled, tails gone): the block is silent and the engine clock is just
 * moved on, so an idle worklet costs next to nothing.
 */
import { SoundEngine } from '../../core/sound/dsp/engine';
import type { FromWorklet, ToWorklet, WorkletOptions } from './protocol';

// AudioWorkletGlobalScope (not in the DOM lib)
declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: { processorOptions?: unknown });
}

const NAME = 'pd-stroke-sound'; // protocol.ts PROCESSOR_NAME (kept literal: no runtime import of the editor module)

class StrokeSoundProcessor extends AudioWorkletProcessor {
  private engine: SoundEngine;
  private inbox: ToWorklet[] = [];
  private meter = false;
  private peak = 0;
  private blocks = 0;
  private idleBlocks = 0;
  private sinceMeter = 0;

  constructor(options?: { processorOptions?: WorkletOptions }) {
    super(options);
    const o = options?.processorOptions ?? {};
    this.engine = new SoundEngine({ sampleRate, fx: o.fx, maxBlock: 1024 });
    this.engine.seek(currentTime);
    this.meter = !!o.meter;
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      this.inbox.push(e.data);
    };
  }

  private apply(m: ToWorklet): void {
    const e = this.engine;
    switch (m.t) {
      case 'seek':
        e.seek(m.time + (currentTime - m.ctxTime), m.keepTails);
        break;
      case 'events':
        e.schedule(m.events);
        break;
      case 'clear':
        e.clearScheduled(m.from);
        break;
      case 'reset':
        e.reset();
        break;
      case 'fx':
        e.setFx(m.fx);
        break;
      case 'sample':
        e.setSample(m.id, m.channels, m.sampleRate);
        break;
      case 'removeSample':
        e.removeSample(m.id);
        break;
      case 'meter':
        this.meter = m.on;
        this.peak = this.blocks = this.idleBlocks = this.sinceMeter = 0;
        break;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (this.inbox.length) {
      for (const m of this.inbox) this.apply(m);
      this.inbox.length = 0;
    }
    const out = outputs[0];
    const L = out[0], R = out[1] ?? out[0];
    const n = L.length;
    const e = this.engine;
    if (e.idle) {
      L.fill(0);
      if (R !== L) R.fill(0);
      e.seek((e.position + n) / sampleRate, true);
      this.idleBlocks++;
    } else {
      e.process(L, R, n);
      this.blocks++;
      if (this.meter) {
        let p = this.peak;
        for (let i = 0; i < n; i++) {
          const a = Math.abs(L[i]), b = Math.abs(R[i]);
          if (a > p) p = a;
          if (b > p) p = b;
        }
        this.peak = p;
      }
    }
    if (this.meter) {
      this.sinceMeter += n;
      if (this.sinceMeter >= sampleRate / 10) {
        const msg: FromWorklet = { t: 'meter', peak: this.peak, time: e.time, voices: e.activeVoices, pending: e.pendingEvents, blocks: this.blocks, idle: this.idleBlocks };
        this.port.postMessage(msg);
        this.peak = this.blocks = this.idleBlocks = this.sinceMeter = 0;
      }
    }
    return true;
  }
}

registerProcessor(NAME, StrokeSoundProcessor);
