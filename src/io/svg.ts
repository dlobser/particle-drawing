/**
 * SVG out: strokes at a frame, projected through the render camera, each drawn as a filled outline
 * of its variable width (left edge forward, right edge back), colour and opacity from the bake.
 * SVG in: <path d> / <line> / <polyline> / <polygon> elements become Bezier strokes on a surface
 * (1 SVG px = 1 unit, centred on the surface origin, y up).
 */
import { mat4, vec4 } from 'gl-matrix';
import type { Curve1D } from '../curves/curve1d';
import { newId } from '../core/ids';
import type { Id, PDDocument, RGBA, Stroke } from '../core/types';
import { bakeStroke } from '../engine/bake/bakeStroke';
import { S_COLOR, S_OPACITY, S_POS, S_SIDE, S_WIDTH, SAMPLE_FLOATS } from '../engine/bake/layout';
import { projectionMatrix, viewMatrix } from '../engine/camera';
import { evaluateScene } from '../engine/evaluate';
import { sceneCamera } from '../engine/frameCamera';

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? '0' : Number(n.toFixed(2)).toString());
const toHex = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0');
export const rgbHex = (c: ArrayLike<number>) => `#${toHex(c[0])}${toHex(c[1])}${toHex(c[2])}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

export interface SvgExportOptions {
  frame?: number;
  /** Include the project background rectangle. */
  background?: boolean;
}

/** Project a stroke's baked samples to frame px: returns [leftX, leftY, rightX, rightY, centreX, centreY]* or null when behind the camera. */
export function projectStrokeOutline(stroke: Stroke, model: mat4, viewProj: mat4, w: number, h: number) {
  const b = bakeStroke(stroke);
  const out: number[] = [];
  const p = vec4.create();
  const mvp = mat4.multiply(mat4.create(), viewProj, model);
  const proj = (x: number, y: number, z: number): [number, number] | null => {
    vec4.transformMat4(p, [x, y, z, 1], mvp);
    if (p[3] <= 1e-6) return null;
    return [((p[0] / p[3] + 1) / 2) * w, ((1 - p[1] / p[3]) / 2) * h];
  };
  let opacity = 0, color = [0, 0, 0, 1] as number[];
  for (let i = 0; i < b.count; i++) {
    const o = i * SAMPLE_FLOATS;
    const hw = b.data[o + S_WIDTH] / 2;
    const px = b.data[o + S_POS], py = b.data[o + S_POS + 1], pz = b.data[o + S_POS + 2];
    const sx = b.data[o + S_SIDE], sy = b.data[o + S_SIDE + 1], sz = b.data[o + S_SIDE + 2];
    const l = proj(px - sx * hw, py - sy * hw, pz - sz * hw);
    const r = proj(px + sx * hw, py + sy * hw, pz + sz * hw);
    const c = proj(px, py, pz);
    if (!l || !r || !c) return null;
    out.push(l[0], l[1], r[0], r[1], c[0], c[1]);
    opacity += b.data[o + S_OPACITY];
    if (i === Math.floor(b.count / 2)) color = Array.from(b.data.subarray(o + S_COLOR, o + S_COLOR + 4));
  }
  return { points: out, count: b.count, opacity: b.count ? opacity / b.count : 1, color };
}

export function documentToSvg(doc: PDDocument, opts: SvgExportOptions = {}): string {
  const frame = opts.frame ?? 0;
  const scene = evaluateScene(doc, frame);
  const w = scene.settings.width, h = scene.settings.height;
  const cam = sceneCamera(scene);
  const viewProj = mat4.multiply(mat4.create(), projectionMatrix(cam, w, h), viewMatrix(cam));
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<!-- Particle Drawing, frame ${frame}. Strokes are outlines of their variable width. -->`,
  ];
  if (opts.background !== false) {
    const bg = scene.settings.background;
    lines.push(`<rect width="${w}" height="${h}" fill="${rgbHex(bg)}"${bg[3] < 1 ? ` fill-opacity="${fmt(bg[3])}"` : ''}/>`);
  }
  let currentLayer = -1;
  for (const es of scene.strokes) {
    if (es.layerIndex !== currentLayer) {
      if (currentLayer >= 0) lines.push('</g>');
      currentLayer = es.layerIndex;
      lines.push(`<g id="${esc(es.layer.id)}" inkscape:label="${esc(String(es.layer.name ?? ''))}" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape">`);
    }
    const o = projectStrokeOutline(es.stroke, es.model, viewProj, w, h);
    if (!o || o.count < 2) continue;
    const d: string[] = [];
    for (let i = 0; i < o.count; i++) d.push(`${i ? 'L' : 'M'}${fmt(o.points[i * 6])} ${fmt(o.points[i * 6 + 1])}`);
    for (let i = o.count - 1; i >= 0; i--) d.push(`L${fmt(o.points[i * 6 + 2])} ${fmt(o.points[i * 6 + 3])}`);
    d.push('Z');
    const alpha = (es.stroke.color?.[3] ?? 1) * o.opacity;
    lines.push(`<path id="${esc(es.stroke.id)}" d="${d.join('')}" fill="${rgbHex(o.color)}"${alpha < 0.999 ? ` fill-opacity="${fmt(alpha)}"` : ''}/>`);
  }
  if (currentLayer >= 0) lines.push('</g>');
  lines.push('</svg>');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Import

type P2 = [number, number];
/** A sub-path as cubic segments: start + [c1, c2, end]* */
export interface CubicPath {
  start: P2;
  segs: [P2, P2, P2][];
  closed: boolean;
}

const lerp2 = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const lineSeg = (a: P2, b: P2): [P2, P2, P2] => [lerp2(a, b, 1 / 3), lerp2(a, b, 2 / 3), b];

/** Parse SVG path data into cubic sub-paths (M L H V C S Q T A Z, absolute and relative). */
export function parsePathData(d: string): CubicPath[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const paths: CubicPath[] = [];
  let cur: CubicPath | null = null;
  let pos: P2 = [0, 0], startPt: P2 = [0, 0];
  let lastC2: P2 | null = null, lastQ: P2 | null = null;
  let i = 0, cmd = '';
  const num = () => Number(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);
  const ensure = () => {
    if (!cur) {
      cur = { start: [...pos] as P2, segs: [], closed: false };
      paths.push(cur);
    }
    return cur;
  };
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const pt = (x: number, y: number): P2 => (rel ? [pos[0] + x, pos[1] + y] : [x, y]);
    if (C === 'Z') {
      if (cur) {
        const c = cur as CubicPath;
        if (Math.hypot(pos[0] - startPt[0], pos[1] - startPt[1]) > 1e-9) c.segs.push(lineSeg(pos, startPt));
        c.closed = true;
      }
      pos = [...startPt] as P2;
      cur = null;
      lastC2 = lastQ = null;
      cmd = '';
      continue;
    }
    if (!isNum()) { cmd = ''; continue; }
    if (C === 'M') {
      pos = pt(num(), num());
      startPt = [...pos] as P2;
      cur = null;
      ensure();
      cmd = rel ? 'l' : 'L'; // following pairs are line-tos
      lastC2 = lastQ = null;
      continue;
    }
    const path = ensure();
    if (C === 'L' || C === 'H' || C === 'V') {
      let to: P2;
      if (C === 'L') to = pt(num(), num());
      else if (C === 'H') { const x = num(); to = [rel ? pos[0] + x : x, pos[1]]; }
      else { const y = num(); to = [pos[0], rel ? pos[1] + y : y]; }
      path.segs.push(lineSeg(pos, to));
      pos = to;
      lastC2 = lastQ = null;
    } else if (C === 'C' || C === 'S') {
      let c1: P2;
      if (C === 'C') c1 = pt(num(), num());
      else c1 = lastC2 ? [2 * pos[0] - lastC2[0], 2 * pos[1] - lastC2[1]] : [...pos] as P2;
      const c2 = pt(num(), num());
      const to = pt(num(), num());
      path.segs.push([c1, c2, to]);
      lastC2 = c2;
      lastQ = null;
      pos = to;
    } else if (C === 'Q' || C === 'T') {
      let q: P2;
      if (C === 'Q') q = pt(num(), num());
      else q = lastQ ? [2 * pos[0] - lastQ[0], 2 * pos[1] - lastQ[1]] : [...pos] as P2;
      const to = pt(num(), num());
      path.segs.push([lerp2(pos, q, 2 / 3), lerp2(to, q, 2 / 3), to]);
      lastQ = q;
      lastC2 = null;
      pos = to;
    } else if (C === 'A') {
      const rx = Math.abs(num()), ry = Math.abs(num()), rot = (num() * Math.PI) / 180, large = num() !== 0, sweep = num() !== 0;
      const to = pt(num(), num());
      path.segs.push(...arcToCubics(pos, to, rx, ry, rot, large, sweep));
      pos = to;
      lastC2 = lastQ = null;
    } else {
      i++; // unknown command: skip a token
    }
  }
  return paths.filter((p) => p.segs.length > 0);
}

/** SVG elliptical arc (endpoint form) -> cubic segments (W3C implementation notes F.6). */
function arcToCubics(p0: P2, p1: P2, rx: number, ry: number, phi: number, large: boolean, sweep: boolean): [P2, P2, P2][] {
  if (rx < 1e-9 || ry < 1e-9 || (p0[0] === p1[0] && p0[1] === p1[1])) return [lineSeg(p0, p1)];
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let k = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) k = -k;
  const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0[0] + p1[0]) / 2, cy = sin * cx1 + cos * cy1 + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const step = dt / n;
  const alpha = (4 / 3) * Math.tan(step / 4);
  const at = (t: number): P2 => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dAt = (t: number): P2 => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: [P2, P2, P2][] = [];
  for (let s = 0; s < n; s++) {
    const a = t1 + s * step, b = a + step;
    const pa = at(a), pb = at(b), da = dAt(a), db = dAt(b);
    out.push([[pa[0] + alpha * da[0], pa[1] + alpha * da[1]], [pb[0] - alpha * db[0], pb[1] - alpha * db[1]], s === n - 1 ? p1 : pb]);
  }
  return out;
}

function parseColor(s: string | null | undefined): RGBA | null {
  if (!s || s === 'none') return null;
  let m = /^#([0-9a-f]{3})$/i.exec(s.trim());
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16) / 255).concat(1) as RGBA;
  m = /^#([0-9a-f]{6})$/i.exec(s.trim());
  if (m) return [0, 2, 4].map((o) => parseInt(m![1].slice(o, o + 2), 16) / 255).concat(1) as RGBA;
  m = /^rgba?\(([^)]+)\)$/i.exec(s.trim());
  if (m) {
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [v[0] / 255, v[1] / 255, v[2] / 255, v[3] ?? 1];
  }
  if (s.trim().toLowerCase() === 'black') return [0, 0, 0, 1];
  if (s.trim().toLowerCase() === 'white') return [1, 1, 1, 1];
  return null;
}

export interface SvgImportOptions {
  surface: Id;
  look: Id;
  /** Used when an element has no stroke-width. */
  defaultWidth?: number;
  defaultColor?: RGBA;
  seed?: () => number;
}

const attr = (el: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(el);
  if (m) return m[2] ?? m[3] ?? null;
  const st = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(el);
  const style = st ? st[2] ?? st[3] ?? '' : '';
  const sm = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i').exec(style);
  return sm ? sm[1].trim() : null;
};

/** Parse an SVG document (as text, no DOM needed) into strokes. */
export function svgToStrokes(svg: string, opts: SvgImportOptions): Stroke[] {
  const vb = /<svg\b[^>]*\sviewBox\s*=\s*["']([^"']+)["']/i.exec(svg)?.[1]?.split(/[\s,]+/).map(Number);
  const svgTag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
  const W = vb?.[2] ?? (parseFloat(attr(svgTag, 'width') ?? '') || 0);
  const H = vb?.[3] ?? (parseFloat(attr(svgTag, 'height') ?? '') || 0);
  const ox = (vb?.[0] ?? 0) + W / 2, oy = (vb?.[1] ?? 0) + H / 2;
  const map = (p: P2): [number, number, number] => [p[0] - ox, oy - p[1], 0];
  const strokes: Stroke[] = [];
  const re = /<(path|line|polyline|polygon)\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  let seedCounter = 1;
  while ((m = re.exec(svg))) {
    const el = m[0];
    const tag = m[1].toLowerCase();
    let d = '';
    if (tag === 'path') d = attr(el, 'd') ?? '';
    else if (tag === 'line') d = `M${attr(el, 'x1') ?? 0} ${attr(el, 'y1') ?? 0}L${attr(el, 'x2') ?? 0} ${attr(el, 'y2') ?? 0}`;
    else {
      const pts = (attr(el, 'points') ?? '').trim();
      if (pts) d = `M${pts}${tag === 'polygon' ? 'Z' : ''}`;
    }
    const color = parseColor(attr(el, 'stroke')) ?? parseColor(attr(el, 'fill')) ?? opts.defaultColor ?? [0, 0, 0, 1];
    const op = Number(attr(el, 'stroke-opacity') ?? attr(el, 'opacity') ?? 1);
    const width = Number(attr(el, 'stroke-width') ?? NaN) || opts.defaultWidth || 4;
    for (const sub of parsePathData(d)) {
      const pts: number[] = [];
      // closed: the last segment returns to the start, so anchors = segments (wrapping)
      const anchors: P2[] = [sub.start, ...sub.segs.map((s) => s[2])];
      if (sub.closed) anchors.pop();
      const n = anchors.length;
      if (n < 1) continue;
      const ns = sub.segs.length;
      for (let a = 0; a < n; a++) {
        const anchor = anchors[a];
        const hin: P2 = a > 0 ? sub.segs[a - 1][1] : sub.closed ? sub.segs[ns - 1][1] : anchor;
        const hout: P2 = a < ns ? sub.segs[a][0] : anchor;
        pts.push(...map(anchor), ...map(hin), ...map(hout));
      }
      const constant = (v: number): Curve1D => ({ keys: [[0, v], [1, v]] });
      strokes.push({
        id: newId('k'),
        kind: 'ink',
        surface: opts.surface,
        look: opts.look,
        color: [color[0], color[1], color[2], (color[3] ?? 1) * (Number.isFinite(op) ? op : 1)],
        seed: opts.seed ? opts.seed() : seedCounter++ * 7919,
        curve: { type: 'bezier', closed: sub.closed, count: n, points: pts },
        channels: { width: constant(width), opacity: constant(1) },
      });
    }
  }
  return strokes;
}
