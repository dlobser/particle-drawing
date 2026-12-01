/**
 * Forces that ride a line (spec "forces" > Forces that ride the brush):
 *
 *   force.follow = { stroke: strokeId | "brush", at: "head" | "tail" | "u", u, offset [t, s, n],
 *                    orient, linger (s), whenHidden: "off" | "on", strengthLink, radiusLink, includeCarrier }
 *
 * The force's world matrix is the carrier stroke's point at its draw-on head (or tail / fixed u) at
 * time t, a pure function of time (the head is a keyed value), so scrubbing and echoes still work.
 * "brush" forces are presets: they follow the live pen while drawing (setLiveBrush) and are inactive
 * otherwise; each new stroke gets its own instance bound to its head (the editor does that).
 */
import { mat4 } from 'gl-matrix';
import { readParam } from '../../core/properties/resolve';
import { drawingAt } from '../../core/defaults';
import type { PDDocument, SceneNode, Stroke } from '../../core/types';
import { bakeStroke } from '../bake/bakeStroke';
import { SAMPLE_FLOATS, S_DENSITY, S_DOTSIZE, S_NORMAL, S_OPACITY, S_POS, S_SCATTER, S_SIDE, S_TAN, S_WIDTH, type BakedStroke } from '../bake/layout';
import type { EvaluatedScene } from '../evaluate';
import { headPassTime, headTrack, NEVER } from './age';
import type { V3 } from './math';

export interface LiveBrush {
  /** World position of the pen. */
  pos: V3;
  /** World travel direction (unit) and surface normal. */
  tangent: V3;
  normal: V3;
  pressure: number;
  /** performance.now() of the sample; a stale pen (cancelled stroke) is ignored after 1.5 s. */
  at?: number;
}

let liveBrush: LiveBrush | null = null;
/** The editor's brush tool reports the pen here while drawing (null when the pen is up). */
export function setLiveBrush(b: LiveBrush | null): void {
  liveBrush = b;
}
export const getLiveBrush = () => liveBrush;

const bakeMemo = new Map<string, { sig: string; baked: BakedStroke }>();

function curveSig(s: Stroke): string {
  const p = s.curve.points;
  let h = p.length;
  for (let i = 0; i < p.length; i++) h = (h * 31 + p[i] * 1000 * ((i % 7) + 1)) % 1e12;
  return `${h}|${s.curve.type}|${s.curve.closed}|${JSON.stringify(s.channels?.width?.keys ?? '')}`;
}

/** Baked samples of a stroke (memoised on its curve). */
export function carrierBaked(s: Stroke): BakedStroke {
  const sig = curveSig(s);
  const hit = bakeMemo.get(s.id);
  if (hit && hit.sig === sig) return hit.baked;
  const baked = bakeStroke(s);
  bakeMemo.set(s.id, { sig, baked });
  return baked;
}

export interface CarrierPoint {
  pos: V3;
  tangent: V3;
  side: V3;
  normal: V3;
  /** Sample values at u (width, opacity, ...). */
  value(name: string): number;
}

/** Interpolated baked sample at u (stroke-local). */
export function sampleBaked(b: BakedStroke, u: number): CarrierPoint {
  const f = Math.min(1, Math.max(0, u)) * (b.count - 1);
  const i = Math.min(Math.floor(f), Math.max(0, b.count - 2));
  const t = b.count > 1 ? f - i : 0;
  const d = b.data;
  const at = (k: number) => d[i * SAMPLE_FLOATS + k] * (1 - t) + d[Math.min(i + 1, b.count - 1) * SAMPLE_FLOATS + k] * t;
  const v3 = (k: number): V3 => [at(k), at(k + 1), at(k + 2)];
  const offs: Record<string, number> = { width: S_WIDTH, opacity: S_OPACITY, scatter: S_SCATTER, density: S_DENSITY, dotSize: S_DOTSIZE };
  return {
    pos: v3(S_POS), tangent: v3(S_TAN), side: v3(S_SIDE), normal: v3(S_NORMAL),
    value: (name) => (name in offs ? at(offs[name]) / (name === 'width' ? Math.max(b.meanWidth, 1e-6) : 1) : 1),
  };
}

function rawValue(s: Stroke, u: number, name: string): number {
  const raw = s.raw;
  if (!raw || raw.count < 2) return 1;
  const stride = raw.data.length / raw.count;
  const i = Math.min(raw.count - 2, Math.floor(u * (raw.count - 1)));
  const at = (k: number, f: number) => raw.data[k * stride + f];
  if (name === 'pressure') return at(i, 3);
  // speed relative to the mean speed of the recording
  const dist = (k: number) => Math.hypot(at(k + 1, 0) - at(k, 0), at(k + 1, 1) - at(k, 1), at(k + 1, 2) - at(k, 2));
  const dt = (k: number) => Math.max(at(k + 1, 7) - at(k, 7), 1e-3);
  let total = 0;
  for (let k = 0; k < raw.count - 1; k++) total += dist(k);
  const mean = total / Math.max(at(raw.count - 1, 7) - at(0, 7), 1e-3);
  return dist(i) / dt(i) / Math.max(mean, 1e-6);
}

const tf = (m: mat4, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const td = (m: mat4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
const nrm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export interface FollowResult {
  world: mat4;
  /** Strength multiplier (0 = inactive): visibility, linger fade, strength link. */
  strength: number;
  radius: number;
  /** Carrier stroke id (excluded from its own force unless includeCarrier). */
  carrier: string | null;
}

/** Where the carrier's head is at time t: u along the line, or null when it has not started. */
export function carrierU(stroke: Stroke, at: string, fixedU: number): { u: number; head: number; hidden: boolean } {
  const S = stroke as unknown as Record<string, unknown>;
  if (at === 'u') return { u: fixedU, head: 1, hidden: false };
  if (stroke.reveal === undefined) return { u: at === 'tail' ? 0 : 1, head: 1, hidden: false };
  const head = Number(readParam(S, 'stroke', 'reveal.head'));
  const segment = readParam(S, 'stroke', 'reveal.mode') === 'segment';
  const seg = Number(readParam(S, 'stroke', 'reveal.segLength')) || 0;
  const dir = String(readParam(S, 'stroke', 'reveal.direction'));
  const x = at === 'tail' ? (segment ? head - seg : 0) : head;
  const xc = Math.min(1, Math.max(0, x));
  const hidden = head <= 0 || (segment && head - seg >= 1);
  return { u: dir === 'reverse' ? 1 - xc : xc, head, hidden };
}

/**
 * Placement of a following force at time t. `nodeWorld` is the force's own world matrix (rotation
 * and scale used when not oriented to the line). Returns null when the force does not follow.
 */
export function followPlacement(doc: PDDocument, scene: EvaluatedScene, node: SceneNode, nodeWorld: mat4, t: number, fps: number): FollowResult | null {
  const N = node as Record<string, unknown>;
  const carrierId = String(readParam(N, 'node:force', 'follow.stroke') ?? '');
  if (!carrierId) return null;
  const orient = readParam<boolean>(N, 'node:force', 'follow.orient') !== false;
  const off = (readParam<number[]>(N, 'node:force', 'follow.offset') ?? [0, 0, 0]).map(Number) as V3;
  const sLink = String(readParam(N, 'node:force', 'follow.strengthLink') ?? 'none');
  const rLink = String(readParam(N, 'node:force', 'follow.radiusLink') ?? 'none');
  const scaleCols: V3 = [Math.hypot(nodeWorld[0], nodeWorld[1], nodeWorld[2]), Math.hypot(nodeWorld[4], nodeWorld[5], nodeWorld[6]), Math.hypot(nodeWorld[8], nodeWorld[9], nodeWorld[10])];

  const place = (pos: V3, tangent: V3, side: V3, normal: V3): mat4 => {
    const p: V3 = [pos[0] + tangent[0] * off[0] + side[0] * off[1] + normal[0] * off[2], pos[1] + tangent[1] * off[0] + side[1] * off[1] + normal[1] * off[2], pos[2] + tangent[2] * off[0] + side[2] * off[1] + normal[2] * off[2]];
    const m = mat4.create();
    if (orient) {
      const X = nrm(tangent), Z = nrm(normal), Y = nrm(cross(Z, X));
      (m as unknown as Float32Array).set([X[0] * scaleCols[0], X[1] * scaleCols[0], X[2] * scaleCols[0], 0, Y[0] * scaleCols[1], Y[1] * scaleCols[1], Y[2] * scaleCols[1], 0, Z[0] * scaleCols[2], Z[1] * scaleCols[2], Z[2] * scaleCols[2], 0, p[0], p[1], p[2], 1]);
    } else {
      mat4.copy(m, nodeWorld);
      m[12] = p[0];
      m[13] = p[1];
      m[14] = p[2];
    }
    return m;
  };

  if (carrierId === 'brush') {
    const b = liveBrush && (liveBrush.at === undefined || performance.now() - liveBrush.at < 1500) ? liveBrush : null;
    if (!b) return { world: mat4.clone(nodeWorld), strength: 0, radius: 1, carrier: null };
    const side = cross(b.tangent, b.normal);
    const link = (n: string) => (n === 'pressure' ? b.pressure : 1);
    return { world: place(b.pos, b.tangent, side, b.normal), strength: link(sLink), radius: rLink === 'none' ? 1 : link(rLink), carrier: null };
  }

  const at = String(readParam(N, 'node:force', 'follow.at') ?? 'head');
  const fixedU = Number(readParam(N, 'node:force', 'follow.u') ?? 0.5);
  const whenHidden = readParam(N, 'node:force', 'follow.whenHidden') === 'on';
  const linger = Number(readParam(N, 'node:force', 'follow.linger') ?? 0);
  const es = scene.strokes.find((s) => s.stroke.id === carrierId);
  const docStroke = doc.strokes.find((s) => s.id === carrierId);
  const stroke = es?.stroke ?? docStroke;
  if (!stroke) return { world: mat4.clone(nodeWorld), strength: 0, radius: 1, carrier: carrierId };
  let mult = 1;
  if (!es && !whenHidden) mult = 0;
  const model = (es?.model ?? scene.worldMatrices.get(stroke.surface) ?? mat4.create()) as mat4;
  const cu = carrierU(stroke, at, fixedU);
  if (cu.hidden && !whenHidden) mult = 0;
  // linger: once the head has finished drawing, fade out over `linger` seconds (0 = switch off)
  if (at === 'head' && stroke.reveal !== undefined && docStroke) {
    const track = headTrack(doc, carrierId);
    if (track && cu.head >= 1) {
      const layer = doc.layers.find((l) => l.drawings.some((d) => d.strokes.includes(carrierId)));
      const start = layer ? (drawingAt(layer, Math.floor(t)) ?? layer.drawings.find((d) => d.strokes.includes(carrierId)))?.start ?? 0 : 0;
      const done = headPassTime(track, 1, 1, start);
      if (done < NEVER && t > done) mult *= linger > 0 ? Math.max(0, 1 - (t - done) / (linger * Math.max(fps, 1e-6))) : 0;
    }
  }
  const baked = carrierBaked(stroke);
  const s = sampleBaked(baked, cu.u);
  const value = (n: string) => (n === 'pressure' || n === 'speed' ? rawValue(stroke, cu.u, n) : n.startsWith('user') ? 1 : s.value(n));
  if (sLink !== 'none') mult *= value(sLink);
  const pos = tf(model, s.pos);
  const tangent = nrm(td(model, s.tangent)), side = nrm(td(model, s.side)), normal = nrm(td(model, s.normal));
  return { world: place(pos, tangent, side, normal), strength: mult, radius: rLink === 'none' ? 1 : value(rLink), carrier: carrierId };
}
