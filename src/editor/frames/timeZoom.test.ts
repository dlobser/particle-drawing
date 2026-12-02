import { describe, expect, it } from 'vitest';
import { clampView, fitView, viewFromRange, visibleRange, wheelAction, zoomAt, zoomLimits, ZOOM_MAX_PPF } from './timeZoom';

const W = 1000;

describe('time view zoom', () => {
  it('limits go from "whole project fits" to the max', () => {
    expect(zoomLimits(200, W)).toEqual({ min: 5, max: ZOOM_MAX_PPF });
    // short project: fitting would exceed the max
    expect(zoomLimits(5, W).min).toBe(ZOOM_MAX_PPF);
  });

  it('zoomAt keeps the frame under the cursor', () => {
    const v = { scrollX: 40, ppf: 10 };
    const x = 300;
    const before = v.scrollX + x / v.ppf;
    const z = zoomAt(v, x, 1.5, 1000, W);
    expect(z.ppf).toBeCloseTo(15);
    expect(z.scrollX + x / z.ppf).toBeCloseTo(before, 9);
    const out = zoomAt(z, x, 1 / 1.5, 1000, W);
    expect(out.scrollX + x / out.ppf).toBeCloseTo(before, 9);
  });

  it('clamps zoom and scroll', () => {
    expect(clampView({ scrollX: -5, ppf: 500 }, 200, W)).toEqual({ scrollX: 0, ppf: ZOOM_MAX_PPF });
    expect(clampView({ scrollX: 190, ppf: 10 }, 200, W)).toEqual({ scrollX: 100, ppf: 10 });
    expect(fitView(200, W)).toEqual({ scrollX: 0, ppf: 5 });
  });

  it('range bar: moving one end keeps the other', () => {
    const v = viewFromRange(20, 70, 200, W, 'to');
    const r = visibleRange(v, W);
    expect(r.from).toBeCloseTo(20);
    expect(r.to).toBeCloseTo(70);
    // too small a span: the max zoom wins, the kept end stays
    const tight = viewFromRange(69, 70, 200, W, 'to');
    expect(visibleRange(tight, W).to).toBeCloseTo(70);
    expect(tight.ppf).toBe(ZOOM_MAX_PPF);
  });
});

describe('wheel mapping', () => {
  const ev = (p: Partial<{ deltaX: number; deltaY: number; ctrlKey: boolean; shiftKey: boolean }>) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false, ...p });
  it('wheel zooms time in every tab, Shift pans, rows scroll on the left', () => {
    for (const tab of ['frames', 'dopesheet', 'curves', 'audio'] as const) {
      expect(wheelAction(ev({ deltaY: -100 }), 'time', tab, 10).kind).toBe('zoomTime');
      expect(wheelAction(ev({ deltaY: 100, shiftKey: true }), 'time', tab, 10)).toEqual({ kind: 'panTime', frames: 10 });
      expect(wheelAction(ev({ deltaY: 100 }), 'rows', tab, 10).kind).toBe('scrollRows');
    }
  });
  it('Ctrl/pinch zooms time, values in Curves', () => {
    expect(wheelAction(ev({ deltaY: -3, ctrlKey: true }), 'time', 'frames', 10).kind).toBe('zoomTime');
    expect(wheelAction(ev({ deltaY: -100, ctrlKey: true }), 'time', 'curves', 10).kind).toBe('zoomValue');
  });
  it('wheel up zooms in', () => {
    const a = wheelAction(ev({ deltaY: -100 }), 'time', 'frames', 10);
    expect(a.kind === 'zoomTime' && a.factor > 1).toBe(true);
  });
});
