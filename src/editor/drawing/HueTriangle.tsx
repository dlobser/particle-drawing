/** Hue wheel with a saturation/value triangle (canvas). Emits HSV while dragging and on release. */
import { useEffect, useRef } from 'react';
import { hsvToRgb, svToTriangle, triangleToSv, type HSV } from './color';

const SIZE = 184;
const RING = 16;

export function HueTriangle(p: { hsv: HSV; onChange(hsv: HSV, final: boolean): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<'ring' | 'tri' | null>(null);
  const hsvRef = useRef(p.hsv);
  hsvRef.current = p.hsv;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(SIZE * dpr);
    if (c.width !== W) {
      c.width = W;
      c.height = W;
    }
    const g = c.getContext('2d');
    if (!g) return;
    const [h, s, v] = p.hsv;
    const R = W / 2, inner = R - RING * dpr, tr = inner - 3 * dpr;
    g.clearRect(0, 0, W, W);
    // ring: pixel loop (works without conic gradients)
    const img = g.createImageData(W, W);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x + 0.5 - R, dy = y + 0.5 - R;
        const d = Math.hypot(dx, dy);
        const o = (y * W + x) * 4;
        if (d <= R && d >= inner) {
          const hue = ((-Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          const rgb = hsvToRgb(hue, 1, 1);
          img.data.set([rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, 255 * Math.min(1, R - d, d - inner + 1)], o);
        } else if (d < tr) {
          const [ss, vv] = triangleToSv(h, dx, dy, tr);
          const back = svToTriangle(h, ss, vv, tr);
          const out = Math.hypot(back[0] - dx, back[1] - dy);
          if (out < 1.5) {
            const rgb = hsvToRgb(h, ss, vv);
            img.data.set([rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, 255 * Math.min(1, 1.5 - out)], o);
          }
        }
      }
    }
    g.putImageData(img, 0, 0);
    g.save();
    g.translate(R, R);
    // hue marker
    const a = (-h * Math.PI) / 180;
    g.strokeStyle = '#fff';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    g.stroke();
    // sv marker
    const [mx, my] = svToTriangle(h, s, v, tr);
    g.strokeStyle = v > 0.5 ? '#000' : '#fff';
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    g.arc(mx, my, 5 * dpr, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }, [p.hsv]);

  const local = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width / 2] as const;
  };
  const update = (e: React.PointerEvent, final: boolean) => {
    const [x, y, R] = local(e);
    const [h] = hsvRef.current;
    if (drag.current === 'ring') {
      const hue = ((-Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      p.onChange([hue, hsvRef.current[1], hsvRef.current[2]], final);
    } else if (drag.current === 'tri') {
      const [s, v] = triangleToSv(h, x, y, R - RING - 3);
      p.onChange([h, s, v], final);
    }
  };

  return (
    <canvas
      ref={ref}
      className="pd-hue-triangle"
      style={{ width: SIZE, height: SIZE, touchAction: 'none', display: 'block', margin: '4px auto' }}
      onPointerDown={(e) => {
        const [x, y, R] = local(e);
        const d = Math.hypot(x, y);
        drag.current = d >= R - RING - 2 && d <= R + 2 ? 'ring' : d < R - RING ? 'tri' : null;
        if (!drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e, false);
      }}
      onPointerMove={(e) => drag.current && update(e, false)}
      onPointerUp={(e) => {
        if (!drag.current) return;
        update(e, true);
        drag.current = null;
      }}
    />
  );
}
