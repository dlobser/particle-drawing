/**
 * Stroke sound event generator (pure, deterministic): document + frame -> SoundEvents (grains).
 * Lives in the engine because it reads evaluated strokes (evaluateScene: keyed values, shape keys,
 * drivers, tweens; Look resolution as the renderer does it). Nothing runs unless
 * `settings.strokeSound` is on and a stroke's Look has an enabled `sound` style.
 *
 * Per frame f (window [f, f + 1) / fps seconds), per sounding stroke and sound style:
 *   envelope   strokeEnvelope(t, appear, gone): `appear` = first frame of the stroke's current run of
 *              drawings on its layer (holds and consecutive drawings sharing the stroke count as one
 *              run); `gone` = Infinity while on screen. Strokes that left within the release time
 *              keep sounding their release from their last frame's data (found where the layers'
 *              drawings change; a stroke hidden by a keyed `visible` / layer visibility just stops).
 *   points     `points` (8..32) samples by arc length with every input (strokeSamples.ts);
 *              `change` = movement of each point since frame f - 1 (only computed when mapped).
 *   grains     density x densityMul / fps grains (fraction by a seeded draw), each at an even time in
 *              the frame plus jitter; the read head u = fract(scanRate x (t - appear) + jitter)
 *              (scanRate 0: a random point); inputs interpolated at u -> applySoundMap ->
 *              makeGrainEvent (core/sound/grains.ts).
 *   budget     at most settings.soundFx.maxGrains grains per frame; the quietest are dropped first.
 * Randomness: Rng(hash(stroke seed, stroke id, frame, style index)), so scrubbing and re-rendering
 * repeat exactly. Echo copies (`<id>~e<n>`) are silent (sound has its own echo); other computed
 * strokes (tween in-betweens `<id>~tw`) sound with their base stroke's drawings for `appear`.
 *
 * Draw-on (a stroke whose `reveal.head` is keyed, driven, or run by a group's draw-on): the stroke
 * sounds as it does while being drawn by hand (core/sound/live.ts) instead of as a whole line. The
 * moving tip is the pen: grains read the inputs at the tip, `speed` and `change` are the tip's speed,
 * `arc` is the distance drawn over the frame width, and the envelope runs from the frame the tip
 * starts moving ("pen down") to the frame it stops ("pen up"), then the release at the last tip
 * position. A drawn-on line is silent before it starts and once it is fully drawn and released.
 */
import { mat4 } from 'gl-matrix';
import { drawingAt, layerSourceFrame } from '../../core/defaults';
import { homePlaneDistance } from '../../core/camera';
import { decodedSeconds } from '../../core/audio/pcm';
import { Rng, hash32, hashText } from '../../core/sound/dsp/rand';
import type { SoundEvent } from '../../core/sound/dsp/events';
import {
  applySoundMap, makeGrainEvent, neutralInputs, normaliseChange, normaliseSpeed, silentAfter, strokeEnvelope, INPUT_COUNT, INPUT_INDEX, type SoundInputs,
} from '../../core/sound/grains';
import { isStrokeSoundOn, soundFxOf, soundStylesOf, type SoundStyleParams } from '../../core/sound/model';
import type { Drawing, Id, Layer, PDDocument } from '../../core/types';
import { identityView } from '../camera';
import { evaluateScene, type EvaluatedScene, type EvaluatedStroke } from '../evaluate';
import { frameView } from '../frameCamera';
import { resolveStrokeLook } from '../lookResolve';
import { inputsAt, projectStroke, sampleStrokeLocal, type LocalSoundSamples, type ProjectionInfo } from './strokeSamples';

export interface SoundGenOptions {
  /** Length in seconds of a sound asset (default: the decoded registry, core/audio/pcm.ts). */
  sampleSeconds?: (asset: Id) => number | undefined;
  /** Grain budget per frame (default settings.soundFx.maxGrains). */
  maxGrains?: number;
  /** Scene evaluation (default evaluateScene). */
  evaluate?: (doc: PDDocument, frame: number) => EvaluatedScene;
  /** Frames evaluated and kept (default 160). */
  cacheFrames?: number;
}

interface SoundStroke {
  es: EvaluatedStroke;
  /** Id used for seeds and bookkeeping (the evaluated stroke's id). */
  id: Id;
  styles: { st: SoundStyleParams; index: number }[];
  points: number;
}

interface FrameState {
  frame: number;
  scene: EvaluatedScene;
  strokes: Map<Id, SoundStroke>;
  proj: ProjectionInfo;
  projected: Map<Id, { inputs: Float32Array; screen: Float32Array; n: number }>;
}

const ECHO_COPY = /~e\d+$/;
const baseId = (id: Id) => id.split('~')[0];

export class StrokeSoundGenerator {
  readonly doc: PDDocument;
  private opt: SoundGenOptions;
  private fps: number;
  private states = new Map<number, FrameState>();
  private locals = new WeakMap<object, Map<number, LocalSoundSamples>>();
  private strokeLayers: Map<Id, Layer[]> | null = null;
  private drawingSets = new WeakMap<Drawing, Set<Id>>();
  private releaseFrames: number;
  private maxGrains: number;
  private drawOn = new Map<Id, boolean>();

  constructor(doc: PDDocument, opt: SoundGenOptions = {}) {
    this.doc = doc;
    this.opt = opt;
    this.fps = doc.settings.fps || 24;
    this.maxGrains = Math.max(1, Math.round(opt.maxGrains ?? soundFxOf(doc.settings).maxGrains));
    // the longest release any sound style asks for (bounded by the property's max, 4 s)
    let rel = 0;
    for (const l of doc.looks) for (const st of soundStylesOf(l)) rel = Math.max(rel, st.release);
    this.releaseFrames = Math.ceil(rel * this.fps);
  }

  /** Is anything able to sound at all (setting on and some Look with an enabled sound style)? */
  get active(): boolean {
    return isStrokeSoundOn(this.doc.settings) && this.doc.looks.some((l) => soundStylesOf(l).length > 0);
  }

  /** Sound asset ids the sound styles use. */
  assets(): Id[] {
    const s = new Set<Id>();
    for (const l of this.doc.looks) for (const st of soundStylesOf(l)) if (st.source === 'sample' && st.asset) s.add(st.asset);
    return [...s];
  }

  /** Grains starting in frame f (time-ordered). Empty when stroke sound is off. */
  eventsForFrame(f: number): SoundEvent[] {
    if (!this.active) return [];
    const frame = Math.floor(f);
    const out: SoundEvent[] = [];
    const st = this.state(frame);
    for (const s of st.strokes.values()) this.strokeEvents(st, s, frame, Infinity, out);
    // released strokes: on screen within the release window, gone now
    if (this.releaseFrames > 0) {
      const done = new Set<Id>(st.strokes.keys());
      let sigNext = this.signature(frame);
      for (let g = frame - 1; g >= frame - this.releaseFrames; g--) {
        const sig = this.signature(g);
        if (sig === sigNext) continue;
        sigNext = sig;
        const sg = this.state(g);
        for (const s of sg.strokes.values()) {
          if (done.has(s.id)) continue;
          done.add(s.id);
          this.strokeEvents(sg, s, frame, (g + 1) / this.fps, out);
        }
      }
    }
    return this.budget(out);
  }

  /** Grains starting in frames [first, last] (time-ordered). */
  eventsForRange(first: number, last: number): SoundEvent[] {
    const out: SoundEvent[] = [];
    for (let f = Math.floor(first); f <= Math.floor(last); f++) out.push(...this.eventsForFrame(f));
    return out;
  }

  // ------------------------------------------------------------------------------------------

  private strokeEvents(state: FrameState, s: SoundStroke, frame: number, gone: number, out: SoundEvent[]): void {
    if (s.es.stroke.reveal !== undefined && this.drawsOn(s)) return this.tipEvents(state, s, frame, out);
    const fps = this.fps;
    const appearFrame = this.appear(s, state.frame);
    const appear = appearFrame / fps;
    const t0 = frame / fps, t1 = (frame + 1) / fps;
    const sampleSeconds = this.opt.sampleSeconds ?? decodedSeconds;
    let inputs: { inputs: Float32Array; n: number } | null = null;
    for (const { st, index } of s.styles) {
      // silent for good, or not yet sounding: skip before any sampling
      if (t1 <= appear || t0 - appear >= silentAfter(st)) continue;
      if (Math.max(strokeEnvelope(t0, appear, gone, st), strokeEnvelope(t1, appear, gone, st), strokeEnvelope((t0 + t1) / 2, appear, gone, st)) <= 0) continue;
      inputs ??= this.inputsFor(state, s);
      const n = inputs.n;
      const rng = new Rng(hash32(s.es.stroke.seed >>> 0, hashText(s.id), frame, index));
      // density from the mean of the mapped multiplier along the line
      const tmp = neutralInputs();
      let dm = 0;
      for (let i = 0; i < n; i++) dm += applySoundMap(st, inputsAt(inputs.inputs, n, i, tmp)).densityMul;
      dm /= n;
      const want = (st.density * dm) / fps;
      const count = Math.floor(want + rng.next());
      const secs = st.source === 'sample' && st.asset ? sampleSeconds(st.asset) : undefined;
      for (let k = 0; k < count; k++) {
        const t = t0 + ((k + rng.next()) / Math.max(1, count)) * (t1 - t0);
        const env = strokeEnvelope(t, appear, gone, st);
        const jitter = rng.signed() * st.scanJitter;
        const u = st.scanRate > 0 ? fract(st.scanRate * (t - appear) + jitter) : rng.next();
        const inp = inputsAt(inputs.inputs, n, u * (n - 1), tmp);
        if (env <= 0) continue;
        out.push(makeGrainEvent(st, applySoundMap(st, inp), t, env, rng, s.id, secs));
      }
    }
  }

  // ---- draw-on: the moving tip sounds like the pen (see the file comment) ------------------------

  /** Is the stroke's draw-on head animated (keys or a driver on it, or on a group that draws it on)? */
  private drawsOn(s: SoundStroke): boolean {
    const id = baseId(s.id);
    let hit = this.drawOn.get(id);
    if (hit === undefined) {
      const ids = new Set<Id>([id]);
      let g = (this.doc.strokes.find((x) => x.id === id)?.group ?? null) as Id | null;
      for (let guard = 0; g && guard < 64 && !ids.has(g); guard++) {
        ids.add(g);
        g = (this.doc.nodes.find((n) => n.id === g)?.parent ?? null) as Id | null;
      }
      const onHead = (e: { target: Id; path: string }) => ids.has(e.target) && e.path === 'reveal.head';
      hit = this.doc.tracks.some((t) => onHead(t) && t.keys.length > 1 && !t.mute) || (this.doc.drivers ?? []).some(onHead);
      this.drawOn.set(id, hit);
    }
    return hit;
  }

  /** Tip position 0..1 along the reveal axis at frame g (undefined when the stroke is not on screen). */
  private tipAt(id: Id, g: number): number | undefined {
    const es = this.state(g).strokes.get(id)?.es;
    if (!es) return undefined;
    const head = Number((es.stroke.reveal as { head?: unknown } | undefined)?.head ?? 1);
    return Number.isFinite(head) ? Math.max(0, Math.min(1, head)) : 1;
  }

  /** Does the tip move during frame g (between g and g + 1)? */
  private tipMoves(id: Id, g: number): boolean {
    const a = this.tipAt(id, g), b = this.tipAt(id, g + 1);
    return a !== undefined && b !== undefined && Math.abs(b - a) > 1e-6;
  }

  private tipEvents(state: FrameState, s: SoundStroke, frame: number, out: SoundEvent[]): void {
    const fps = this.fps;
    const id = s.id;
    const t0 = frame / fps, t1 = (frame + 1) / fps;
    const moving = state.frame === frame && this.tipMoves(id, frame);
    const sampleSeconds = this.opt.sampleSeconds ?? decodedSeconds;
    const r = (s.es.stroke.reveal ?? {}) as { direction?: string; center?: number };
    const c = Math.max(0, Math.min(1, Number.isFinite(r.center) ? (r.center as number) : 0.5));
    const m = Math.max(c, 1 - c);
    let inputs: { inputs: Float32Array; n: number } | null = null;
    for (const { st, index } of s.styles) {
      // "pen up": the frame after the last one the tip moved in, within the release time
      let last = frame; // last moving frame
      if (!moving) {
        last = -1;
        const back = Math.ceil(st.release * fps);
        for (let g = Math.min(frame, state.frame) - 1; g >= frame - back && g >= 0; g--) {
          if (this.tipMoves(id, g)) {
            last = g;
            break;
          }
        }
        if (last < 0) continue;
      }
      const gone = moving ? Infinity : (last + 1) / fps;
      // "pen down": where this run of movement began (looked for only as far back as it matters)
      const limited = st.sustainMode === 'seconds';
      const cap = Math.ceil((limited ? silentAfter(st) : st.attack) * fps) + 1;
      let first = last;
      while (first > 0 && last - first < cap && this.tipMoves(id, first - 1)) first--;
      const capped = last - first >= cap;
      if (capped && limited) continue; // drawing for longer than the sound lasts
      const start = capped ? -1e9 : first / fps;
      if (Math.max(strokeEnvelope(t0, start, gone, st), strokeEnvelope((t0 + t1) / 2, start, gone, st), strokeEnvelope(t1, start, gone, st)) <= 0) continue;
      inputs ??= this.inputsFor(state, s);
      const n = inputs.n;
      const length = this.local(s).length;
      const x0 = moving ? (this.tipAt(id, frame) as number) : (this.tipAt(id, last + 1) ?? this.tipAt(id, state.frame) ?? 1);
      const x1 = moving ? (this.tipAt(id, frame + 1) as number) : x0;
      const speed = normaliseSpeed(Math.abs(x1 - x0) * length * fps);
      const rng = new Rng(hash32(s.es.stroke.seed >>> 0, hashText(id), frame, index ^ 0x7d1));
      const tmp = neutralInputs();
      const at = (x: number): SoundInputs => {
        // reveal axis -> position along the line (centre modes grow both ways: either side)
        let u = x;
        if (r.direction === 'reverse') u = 1 - x;
        else if (r.direction === 'fromCenter') u = c + (rng.next() < 0.5 ? -1 : 1) * x * m;
        else if (r.direction === 'toCenter') u = c + (rng.next() < 0.5 ? -1 : 1) * (1 - x) * m;
        u = Math.max(0, Math.min(1, u));
        const inp = inputsAt(inputs!.inputs, n, u * (n - 1), tmp);
        inp.speed = speed;
        inp.change = speed;
        inp.arc = fract((x * length) / Math.max(1, state.proj.frameW));
        return inp;
      };
      const want = (st.density * applySoundMap(st, at((x0 + x1) / 2)).densityMul) / fps;
      const count = Math.floor(want + rng.next());
      const secs = st.source === 'sample' && st.asset ? sampleSeconds(st.asset) : undefined;
      for (let k = 0; k < count; k++) {
        const f = (k + rng.next()) / Math.max(1, count);
        const t = t0 + f * (t1 - t0);
        const env = strokeEnvelope(t, start, gone, st);
        const inp = at(x0 + (x1 - x0) * f);
        if (env <= 0) continue;
        out.push(makeGrainEvent(st, applySoundMap(st, inp), t, env, rng, id, secs));
      }
    }
  }

  /** Projected per-point inputs of a stroke at its state's frame, with `change` from the frame before. */
  private inputsFor(state: FrameState, s: SoundStroke): { inputs: Float32Array; n: number } {
    let p = state.projected.get(s.id);
    if (!p) {
      const local = this.local(s);
      const pr = projectStroke(local, s.es.model, state.proj);
      p = { ...pr, n: local.n };
      state.projected.set(s.id, p);
      if (s.styles.some(({ st }) => usesInput(st, 'change'))) {
        const prev = this.state(state.frame - 1);
        const ps = prev.strokes.get(s.id);
        if (ps) {
          const pp = this.inputsForNoChange(prev, ps);
          if (pp.n === p.n) {
            for (let i = 0; i < p.n; i++) {
              const d = Math.hypot(p.screen[i * 2] - pp.screen[i * 2], p.screen[i * 2 + 1] - pp.screen[i * 2 + 1]);
              p.inputs[i * INPUT_COUNT + INPUT_INDEX.change] = normaliseChange(d);
            }
          }
        }
      }
    }
    return p;
  }

  private inputsForNoChange(state: FrameState, s: SoundStroke): { screen: Float32Array; n: number } {
    const hit = state.projected.get(s.id);
    if (hit) return hit;
    const local = this.local(s);
    return { ...projectStroke(local, s.es.model, state.proj), n: local.n };
  }

  private local(s: SoundStroke): LocalSoundSamples {
    const key = s.es.stroke as object;
    let m = this.locals.get(key);
    if (!m) this.locals.set(key, (m = new Map()));
    let l = m.get(s.points);
    if (!l) m.set(s.points, (l = sampleStrokeLocal(s.es.stroke, s.points)));
    return l;
  }

  private state(frame: number): FrameState {
    let st = this.states.get(frame);
    if (st) {
      // refresh LRU position
      this.states.delete(frame);
      this.states.set(frame, st);
      return st;
    }
    const scene = (this.opt.evaluate ?? evaluateScene)(this.doc, frame);
    const strokes = new Map<Id, SoundStroke>();
    for (const es of scene.strokes) {
      if (ECHO_COPY.test(es.stroke.id)) continue;
      const look = resolveStrokeLook(this.doc, scene, es);
      const styles: SoundStroke['styles'] = [];
      look?.styles.forEach((raw, index) => {
        const [st] = soundStylesOf({ styles: [raw] });
        if (st) styles.push({ st, index });
      });
      if (!styles.length) continue;
      const points = Math.max(...styles.map((x) => x.st.points));
      strokes.set(es.stroke.id, { es, id: es.stroke.id, styles, points });
    }
    const w = scene.settings.width || 1920, h = scene.settings.height || 1080;
    const fv = frameView(scene, w, h, identityView());
    const focus = Number(scene.camera?.node.focusDistance);
    const proj: ProjectionInfo = {
      viewProj: fv.vp.viewProj as mat4,
      view: fv.vp.view as mat4,
      frameW: w,
      frameH: h,
      homeDistance: focus > 0 ? focus : homePlaneDistance(35, h),
    };
    st = { frame, scene, strokes, proj, projected: new Map() };
    this.states.set(frame, st);
    const limit = Math.max(this.opt.cacheFrames ?? 160, this.releaseFrames + 8);
    while (this.states.size > limit) this.states.delete(this.states.keys().next().value as number);
    return st;
  }

  /** Which drawing each layer shows at frame g (cheap change detection for the release scan). */
  private signature(g: number): string {
    let s = '';
    for (const layer of this.doc.layers) s += (layer.visible === false ? '-' : drawingAt(layer, g)?.id ?? '.') + '|';
    return s;
  }

  private layersOf(id: Id): Layer[] {
    if (!this.strokeLayers) {
      const m = new Map<Id, Layer[]>();
      for (const layer of this.doc.layers) {
        for (const d of layer.drawings) {
          for (const sid of d.strokes) {
            const list = m.get(sid) ?? [];
            if (!list.includes(layer)) list.push(layer);
            m.set(sid, list);
          }
        }
      }
      this.strokeLayers = m;
    }
    return this.strokeLayers.get(id) ?? [];
  }

  private has(d: Drawing, id: Id): boolean {
    let set = this.drawingSets.get(d);
    if (!set) this.drawingSets.set(d, (set = new Set(d.strokes)));
    return set.has(id);
  }

  /** First frame of the stroke's current run on screen (by its layer's drawings), at or before `frame`. */
  private appear(s: SoundStroke, frame: number): number {
    const id = baseId(s.id);
    const layer = this.layersOf(id).find((l) => {
      const d = drawingAt(l, frame);
      return d && this.has(d, id);
    });
    if (!layer) return frame;
    let first = Infinity, last = -Infinity;
    for (const d of layer.drawings) {
      first = Math.min(first, d.start);
      last = Math.max(last, d.start + d.length);
    }
    let g = frame;
    for (let guard = 0; guard < 4096; guard++) {
      const d = drawingAt(layer, g);
      if (!d || !this.has(d, id)) return g + 1;
      if (g >= last && layer.postBehavior === 'hold') {
        g = last - 1;
        continue;
      }
      const back = layerSourceFrame(layer, g) - d.start;
      if (back > 0 && layerSourceFrame(layer, g - back) === d.start) g -= back + 1;
      else g -= 1;
    }
    return g + 1;
  }

  private budget(events: SoundEvent[]): SoundEvent[] {
    let list = events;
    if (list.length > this.maxGrains) {
      const idx = list.map((_, i) => i);
      idx.sort((a, b) => list[b].gain - list[a].gain || a - b);
      const keep = idx.slice(0, this.maxGrains).sort((a, b) => a - b);
      list = keep.map((i) => list[i]);
    }
    return list.sort((a, b) => a.time - b.time);
  }
}

function usesInput(st: SoundStyleParams, input: string): boolean {
  return Object.values(st.map).some((e) => e.input === input && e.amount !== 0);
}

const fract = (x: number) => x - Math.floor(x);

/** One-shot: grains of frames [first, last] for a document (no caching across calls). */
export function generateSoundEvents(doc: PDDocument, range: { first: number; last: number }, opt: SoundGenOptions = {}): SoundEvent[] {
  return new StrokeSoundGenerator(doc, opt).eventsForRange(range.first, range.last);
}

/** The neutral inputs object type, re-exported for callers building their own inputs. */
export type { SoundInputs };
