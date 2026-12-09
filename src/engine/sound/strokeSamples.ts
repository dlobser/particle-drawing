/**
 * Stroke data for stroke sound: a few points (8..32) evenly spaced by arc length along an evaluated
 * stroke, with every sound input (core/sound/grains.ts SoundInputs) per point.
 *
 *   sampleStrokeLocal(stroke, n)       stroke-local, frame-independent part: positions, width,
 *                                      brightness, opacity, user1-4, curvature (from the curve);
 *                                      pressure, tilt, speed (from the raw pen recording, mapped by
 *                                      arc length; missing raw = neutral)
 *   projectStroke(local, model, view)  per frame: x, y (frame, 0..1, y up), depth (camera distance)
 *                                      and frame-pixel positions (for `change` between frames)
 *
 * Values are packed `INPUT_COUNT` floats per point in INPUT_INDEX order.
 */
import { mat4, vec4 } from 'gl-matrix';
import { resampleByArcLength } from '../../curves/arcLength';
import { evaluateCurve1D, resolveSlopes } from '../../curves/curve1d';
import { channelNeutral } from '../../core/channels';
import type { Stroke } from '../../core/types';
import {
  INPUT_COUNT, INPUT_INDEX, neutralInputs, normaliseBrightness, normaliseCurvature, normaliseSpeed, normaliseTilt, normaliseWidth,
  type SoundInputs,
} from '../../core/sound/grains';

export interface LocalSoundSamples {
  n: number;
  /** Arc length of the stroke (units). */
  length: number;
  /** Stroke-local xyz per point. */
  local: Float32Array;
  /** Packed inputs, INPUT_COUNT per point (x, y, depth, change filled by projectStroke). */
  inputs: Float32Array;
}

const I = INPUT_INDEX;

/** Frame-independent samples of a stroke (curve, channels, raw recording). */
export function sampleStrokeLocal(stroke: Stroke, n: number): LocalSoundSamples {
  const count = Math.max(2, Math.min(64, Math.round(n)));
  const pts = Array.isArray(stroke.curve?.points) ? stroke.curve.points : [];
  const res = resampleByArcLength({ closed: !!stroke.curve?.closed, points: pts }, count);
  const inputs = new Float32Array(count * INPUT_COUNT);
  const neutral = neutralInputs();
  for (let i = 0; i < count; i++) writeInputs(inputs, i, neutral);
  const ch = stroke.channels ?? {};
  const chan = (name: string) => {
    const c = ch[name];
    if (!c || !Array.isArray(c.keys) || !c.keys.length) {
      const v = channelNeutral(name);
      return () => v;
    }
    const slopes = resolveSlopes(c.keys);
    return (u: number) => evaluateCurve1D(c, u, slopes);
  };
  const width = chan('width'), bright = chan('brightness'), opacity = chan('opacity');
  const users = ['user1', 'user2', 'user3', 'user4'].map(chan);
  const color = Array.isArray(stroke.color) ? stroke.color : [1, 1, 1, 1];
  const raw = rawReader(stroke);
  const tangents = res.tangents;
  for (let i = 0; i < count; i++) {
    const u = count > 1 ? i / (count - 1) : 0;
    const o = i * INPUT_COUNT;
    inputs[o + I.arc] = u;
    inputs[o + I.width] = normaliseWidth(width(u));
    inputs[o + I.brightness] = normaliseBrightness(color, bright(u));
    inputs[o + I.opacity] = clamp01(opacity(u));
    for (let k = 0; k < 4; k++) inputs[o + I.user1 + k] = clamp01(users[k](u));
    // curvature: turn between the neighbours' tangents over the distance between them
    const a = Math.max(0, i - 1), b = Math.min(count - 1, i + 1);
    if (b > a && res.length > 0) {
      const dot = tangents[a * 3] * tangents[b * 3] + tangents[a * 3 + 1] * tangents[b * 3 + 1] + tangents[a * 3 + 2] * tangents[b * 3 + 2];
      const turn = Math.acos(Math.max(-1, Math.min(1, dot)));
      const dist = (res.length * (b - a)) / (count - 1);
      inputs[o + I.curvature] = normaliseCurvature(dist > 1e-9 ? turn / dist : 0);
    }
    if (raw) {
      const r = raw.at(u);
      inputs[o + I.pressure] = r.pressure;
      inputs[o + I.tilt] = r.tilt;
      inputs[o + I.speed] = r.speed;
    }
  }
  return { n: count, length: res.length, local: res.positions, inputs };
}

export function writeInputs(buf: Float32Array, i: number, inp: SoundInputs): void {
  const o = i * INPUT_COUNT;
  for (const k in I) buf[o + I[k as keyof typeof I]] = inp[k as keyof SoundInputs];
}

/** Interpolated inputs at fractional point index x (0..n-1). */
export function inputsAt(buf: Float32Array, n: number, x: number, out: SoundInputs): SoundInputs {
  const xi = Math.max(0, Math.min(n - 1, x));
  const i = Math.min(n - 2, Math.floor(xi));
  const f = n > 1 ? xi - Math.max(0, i) : 0;
  const a = Math.max(0, i) * INPUT_COUNT, b = Math.min(n - 1, Math.max(0, i) + 1) * INPUT_COUNT;
  for (const k in I) {
    const j = I[k as keyof typeof I];
    out[k as keyof SoundInputs] = buf[a + j] + (buf[b + j] - buf[a + j]) * f;
  }
  return out;
}

export interface ProjectionInfo {
  viewProj: mat4;
  view: mat4;
  frameW: number;
  frameH: number;
  /** Camera distance that reads as depth 0 (the home plane / focus distance). */
  homeDistance: number;
}

/**
 * Per-frame inputs: copy of `local.inputs` with x, y, depth filled from the projected points, and the
 * frame-pixel positions (2 per point). Points behind the camera read depth 1 and the frame edge.
 */
export function projectStroke(local: LocalSoundSamples, model: mat4 | Float32Array, p: ProjectionInfo): { inputs: Float32Array; screen: Float32Array } {
  const n = local.n;
  const inputs = Float32Array.from(local.inputs);
  const screen = new Float32Array(n * 2);
  const mvp = mat4.multiply(mat4.create(), p.viewProj, model as mat4);
  const mv = mat4.multiply(mat4.create(), p.view, model as mat4);
  const v = vec4.create(), c = vec4.create();
  const d0 = Math.max(1e-6, p.homeDistance);
  for (let i = 0; i < n; i++) {
    vec4.set(v, local.local[i * 3], local.local[i * 3 + 1], local.local[i * 3 + 2], 1);
    vec4.transformMat4(c, v, mvp);
    const o = i * INPUT_COUNT;
    let x = 0.5, y = 0.5, depth = 1;
    if (c[3] > 1e-9) {
      x = (c[0] / c[3] + 1) / 2;
      y = (c[1] / c[3] + 1) / 2;
      vec4.transformMat4(c, v, mv);
      const dist = -c[2];
      depth = clamp01((dist - d0) / (2 * d0));
    }
    screen[i * 2] = x * p.frameW;
    screen[i * 2 + 1] = (1 - y) * p.frameH;
    inputs[o + I.x] = clamp01(x);
    inputs[o + I.y] = clamp01(y);
    inputs[o + I.depth] = depth;
  }
  return { inputs, screen };
}

/** Pressure, tilt and speed along the raw recording, by normalised arc length. */
function rawReader(stroke: Stroke): { at(u: number): { pressure: number; tilt: number; speed: number } } | null {
  const raw = stroke.raw;
  if (!raw || !Array.isArray(raw.data) || !(raw.count > 1)) return null;
  const fields = String(raw.layout || 'x y z pressure tiltX tiltY twist t').split(/\s+/);
  const stride = fields.length;
  const f = (name: string) => fields.indexOf(name);
  const fx = f('x'), fy = f('y'), fz = f('z'), fp = f('pressure'), ftx = f('tiltX'), fty = f('tiltY'), ft = f('t');
  const count = Math.min(raw.count, Math.floor(raw.data.length / stride));
  if (count < 2 || fx < 0 || fy < 0) return null;
  const d = raw.data;
  const cum = new Float64Array(count);
  for (let i = 1; i < count; i++) {
    const a = (i - 1) * stride, b = i * stride;
    cum[i] = cum[i - 1] + Math.hypot(d[b + fx] - d[a + fx], d[b + fy] - d[a + fy], fz >= 0 ? d[b + fz] - d[a + fz] : 0);
  }
  const total = cum[count - 1];
  const val = (i: number, k: number, dflt: number) => (k >= 0 && Number.isFinite(d[i * stride + k]) ? d[i * stride + k] : dflt);
  return {
    at(u: number) {
      const s = total > 0 ? u * total : u * (count - 1);
      let lo = 0, hi = count - 1;
      if (total > 0) {
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (cum[mid] < s) lo = mid;
          else hi = mid;
        }
      } else {
        lo = Math.min(count - 2, Math.floor(s));
        hi = lo + 1;
      }
      const span = cum[hi] - cum[lo];
      const t = total > 0 && span > 0 ? (s - cum[lo]) / span : 0;
      const lerp = (k: number, dflt: number) => val(lo, k, dflt) + (val(hi, k, dflt) - val(lo, k, dflt)) * t;
      const pressure = clamp01(lerp(fp, 1));
      const tilt = normaliseTilt(lerp(ftx, 0), lerp(fty, 0));
      // speed over a few samples around the point (raw t is in milliseconds)
      const a = Math.max(0, lo - 2), b = Math.min(count - 1, hi + 2);
      const dt = ft >= 0 ? (val(b, ft, 0) - val(a, ft, 0)) / 1000 : 0;
      const speed = dt > 1e-6 ? normaliseSpeed((cum[b] - cum[a]) / dt) : 0;
      return { pressure, tilt, speed };
    },
  };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v > 0 ? (v < 1 ? v : 1) : 0) : 0;
}
