/**
 * Box (marquee) selection maths for the Select tool: which projected stroke outlines a rectangle
 * touches (a vertex inside, or any segment crossing the box), and how Shift / Ctrl combine the hits
 * with the current selection. Pure, no DOM.
 */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function normRect(ax: number, ay: number, bx: number, by: number): Rect {
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}

const inside = (r: Rect, x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

/** Liang-Barsky: does segment a-b cross the rectangle? */
export function segmentHitsRect(r: Rect, ax: number, ay: number, bx: number, by: number): boolean {
  if (inside(r, ax, ay) || inside(r, bx, by)) return true;
  const dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, ax - r.x0) && clip(dx, r.x1 - ax) && clip(-dy, ay - r.y0) && clip(dy, r.y1 - ay) && t0 <= t1;
}

/** A polyline of (x, y, depth) triples touches the rectangle. */
export function outlineHitsRect(o: ArrayLike<number>, r: Rect, stride = 3): boolean {
  const n = Math.floor(o.length / stride);
  if (n === 1) return inside(r, o[0], o[1]);
  for (let i = 0; i + 1 < n; i++) {
    if (segmentHitsRect(r, o[i * stride], o[i * stride + 1], o[(i + 1) * stride], o[(i + 1) * stride + 1])) return true;
  }
  return false;
}

export type MarqueeMode = 'replace' | 'add' | 'remove';

export function combineSelection<T>(current: T[], hits: T[], mode: MarqueeMode): T[] {
  if (mode === 'replace') return [...hits];
  if (mode === 'add') return [...new Set([...current, ...hits])];
  const h = new Set(hits);
  return current.filter((id) => !h.has(id));
}
