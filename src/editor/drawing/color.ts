/** Colour maths for the colour panel (pure): HSV <-> RGB, hex, recent-colour list, wheel/triangle geometry. */
import type { RGBA } from '../../core';

export type HSV = [number, number, number];

/** RGB 0..1 -> HSV (h in degrees 0..360, s, v 0..1). */
export function rgbToHsv(r: number, g: number, b: number): HSV {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-9) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max > 0 ? d / max : 0, max];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r, g, b] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = v - c;
  return [r + m, g + m, b + m];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function toHex(c: readonly number[]): string {
  return '#' + [0, 1, 2].map((i) => Math.round(clamp01(c[i] ?? 0) * 255).toString(16).padStart(2, '0')).join('');
}

/** "#rgb", "#rrggbb" or "#rrggbbaa" (leading # optional) -> RGBA, or null. */
export function parseHex(text: string, alpha = 1): RGBA | null {
  let h = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
  const v = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return [v(0), v(2), v(4), h.length === 8 ? v(6) : alpha];
}

export const sameColor = (a: readonly number[], b: readonly number[], eps = 1 / 512) =>
  [0, 1, 2, 3].every((i) => Math.abs((a[i] ?? 1) - (b[i] ?? 1)) < eps);

/** Most recent first, no duplicates, at most `max`. */
export function pushRecent(list: readonly RGBA[], c: RGBA, max = 16): RGBA[] {
  return [[...c] as RGBA, ...list.filter((x) => !sameColor(x, c))].slice(0, max);
}

// ---------------------------------------------------------------------------- hue wheel + triangle

/**
 * Triangle inscribed in the wheel's inner radius `r` (centre origin, y down), hue vertex pointing at
 * the hue angle. Vertices: pure hue (s=1, v=1), white (s=0, v=1), black (v=0).
 */
export function triangleVertices(hueDeg: number, r: number): { hue: [number, number]; white: [number, number]; black: [number, number] } {
  const a = (-hueDeg * Math.PI) / 180;
  const p = (k: number): [number, number] => [r * Math.cos(a + (k * 2 * Math.PI) / 3), r * Math.sin(a + (k * 2 * Math.PI) / 3)];
  return { hue: p(0), white: p(1), black: p(2) };
}

/** Point in the triangle for saturation/value. */
export function svToTriangle(hueDeg: number, s: number, v: number, r: number): [number, number] {
  const t = triangleVertices(hueDeg, r);
  // barycentric: hue weight = s*v, white = (1-s)*v, black = 1-v
  const wh = s * v, ww = (1 - s) * v, wb = 1 - v;
  return [t.hue[0] * wh + t.white[0] * ww + t.black[0] * wb, t.hue[1] * wh + t.white[1] * ww + t.black[1] * wb];
}

/** Saturation/value for a point (clamped into the triangle). */
export function triangleToSv(hueDeg: number, x: number, y: number, r: number): [number, number] {
  const t = triangleVertices(hueDeg, r);
  const [ax, ay] = t.hue, [bx, by] = t.white, [cx, cy] = t.black;
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  let wh = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
  let ww = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
  wh = Math.max(0, wh);
  ww = Math.max(0, ww);
  const sum = wh + ww;
  if (sum > 1) {
    wh /= sum;
    ww /= sum;
  }
  const v = clamp01(wh + ww);
  const s = v > 1e-6 ? clamp01(wh / v) : 0;
  return [s, v];
}

/** Texel bytes -> straight-alpha RGBA 0..1 (canvas formats are rgba8unorm or bgra8unorm, premultiplied). */
export function pixelToRgba(b: ArrayLike<number>, format: string): RGBA {
  const bgra = format.startsWith('bgra');
  let r = (bgra ? b[2] : b[0]) / 255, g = b[1] / 255, bl = (bgra ? b[0] : b[2]) / 255;
  const a = b[3] / 255;
  if (a > 0 && a < 1) {
    r = Math.min(1, r / a);
    g = Math.min(1, g / a);
    bl = Math.min(1, bl / a);
  }
  return [r, g, bl, 1];
}
