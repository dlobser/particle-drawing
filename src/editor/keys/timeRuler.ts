/**
 * Time axis shared by the dope sheet and the curve view (frames on x). Reads the playhead from the
 * editor store (`useEditor.frame`), like the Frames panel does.
 */
export interface TimeAxis {
  /** Frame at x = 0. */
  start: number;
  /** Pixels per frame. */
  ppf: number;
}

export const frameToX = (a: TimeAxis, f: number) => (f - a.start) * a.ppf;
export const xToFrame = (a: TimeAxis, x: number) => a.start + x / a.ppf;

/** A "nice" step (1, 2, 5 x 10^n) at least `min`. */
export function niceStep(min: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(min, 1e-9))));
  for (const m of [1, 2, 5, 10]) if (m * p >= min) return m * p;
  return 10 * p;
}

export function zoomAxis(a: TimeAxis, x: number, factor: number, minPpf = 0.5, maxPpf = 200): TimeAxis {
  const f = xToFrame(a, x);
  const ppf = Math.min(maxPpf, Math.max(minPpf, a.ppf * factor));
  return { ppf, start: f - x / ppf };
}

export interface CssColors {
  bg: string;
  fg: string;
  muted: string;
  grid: string;
  accent: string;
  key: string;
}

export function readColors(el: Element): CssColors {
  const css = getComputedStyle(el);
  const v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
  return {
    bg: v('--pd-bg', '#1d1d20'),
    fg: v('--pd-fg', '#ddd'),
    muted: v('--pd-muted', '#888'),
    grid: v('--pd-grid', 'rgba(255,255,255,0.07)'),
    accent: v('--pd-accent', '#59c3e0'),
    key: v('--pd-key', '#f2b33d'),
  };
}

/** Vertical frame grid lines. */
export function drawFrameGrid(g: CanvasRenderingContext2D, a: TimeAxis, w: number, h: number, c: CssColors, frames?: number) {
  const step = niceStep(40 / a.ppf);
  const f0 = Math.floor(a.start / step) * step;
  g.strokeStyle = c.grid;
  g.lineWidth = 1;
  for (let f = f0; frameToX(a, f) < w; f += step) {
    const x = Math.round(frameToX(a, f)) + 0.5;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  if (frames !== undefined) {
    // shade outside the project range
    g.fillStyle = 'rgba(0,0,0,0.25)';
    const x0 = frameToX(a, 0), x1 = frameToX(a, frames);
    if (x0 > 0) g.fillRect(0, 0, x0, h);
    if (x1 < w) g.fillRect(Math.max(0, x1), 0, w - Math.max(0, x1), h);
  }
}

/** Ruler with frame numbers and the playhead handle. */
export function drawRuler(g: CanvasRenderingContext2D, a: TimeAxis, w: number, h: number, frame: number, c: CssColors) {
  g.fillStyle = c.bg;
  g.fillRect(0, 0, w, h);
  const step = niceStep(50 / a.ppf);
  const minor = niceStep(8 / a.ppf);
  g.strokeStyle = c.muted;
  g.fillStyle = c.muted;
  g.font = '10px system-ui, sans-serif';
  g.textBaseline = 'top';
  for (let f = Math.floor(a.start / minor) * minor; frameToX(a, f) < w; f += minor) {
    const x = Math.round(frameToX(a, f)) + 0.5;
    const major = Math.abs(f / step - Math.round(f / step)) < 1e-6;
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(x, major ? h - 9 : h - 4);
    g.stroke();
    if (major) g.fillText(String(Math.round(f)), x + 2, 2);
  }
  const px = frameToX(a, frame);
  g.fillStyle = c.accent;
  g.fillRect(px - 12, 0, 24, 13);
  g.fillStyle = '#000';
  g.textAlign = 'center';
  g.fillText(String(Math.round(frame * 100) / 100), px, 1);
  g.textAlign = 'left';
}

export function drawPlayhead(g: CanvasRenderingContext2D, a: TimeAxis, h: number, frame: number, c: CssColors) {
  const x = Math.round(frameToX(a, frame)) + 0.5;
  g.strokeStyle = c.accent;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, 0);
  g.lineTo(x, h);
  g.stroke();
}

/** Canvas sized to its element with device pixel ratio; returns a 2D context in CSS px. */
export function fitCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.floor(w * dpr)), H = Math.max(1, Math.floor(h * dpr));
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

/** Snap a frame value: whole frames, other key times, markers, playhead (within `tolPx`). */
export function snapFrame(f: number, a: TimeAxis, opts: { frames: boolean; candidates: number[]; tolPx?: number }): number {
  const tol = (opts.tolPx ?? 6) / a.ppf;
  let best = f, bd = tol;
  for (const c of opts.candidates) {
    const d = Math.abs(c - f);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  if (best !== f) return best;
  return opts.frames ? Math.round(f) : f;
}
