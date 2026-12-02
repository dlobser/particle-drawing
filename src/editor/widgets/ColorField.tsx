/** RGBA colour field (0..1 floats): native colour picker plus alpha. */
import type { RGBA } from '../../core';
import { NumberField, type EditPhase } from './NumberField';

const toHex = (c: readonly number[]) =>
  '#' + [0, 1, 2].map((i) => Math.round(Math.min(1, Math.max(0, c[i] ?? 0)) * 255).toString(16).padStart(2, '0')).join('');

const fromHex = (h: string, a: number): RGBA => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];

export function ColorField(p: {
  value: readonly number[];
  onChange(v: RGBA, phase: EditPhase): void;
  alpha?: boolean;
  /** Multi-selection: colours differ. The swatch shows stripes of these colours. */
  mixedColors?: readonly (readonly number[])[];
  /** Multi-selection: alpha values differ (shows a dash). */
  mixedAlpha?: boolean;
  onAlphaRelative?(text: string): void;
}) {
  const a = p.value[3] ?? 1;
  const multi = p.mixedColors !== undefined; // multi-selection: keep one DOM structure so the native picker survives mixed -> shared
  const stripes = multi ? (p.mixedColors!.length ? stripeGradient(p.mixedColors!) : toHex(p.value)) : null;
  return (
    <div className="pd-color">
      {stripes ? (
        <span className="pd-color-swatch" title={p.mixedColors?.length ? "Colours differ across the selection: pick one to set all" : undefined} style={{ position: 'relative', display: 'inline-block', background: stripes }}>
          <input type="color" value={toHex(p.value)} onChange={(e) => p.onChange(fromHex(e.target.value, a), 'commit')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }} />
        </span>
      ) : (
        <input type="color" className="pd-color-swatch" value={toHex(p.value)} onChange={(e) => p.onChange(fromHex(e.target.value, a), 'commit')} />
      )}
      {p.alpha !== false ? (
        <NumberField value={a} mixed={p.mixedAlpha} onRelative={p.onAlphaRelative} min={0} max={1} step={0.01} precision={2} onChange={(v, ph) => p.onChange([p.value[0], p.value[1], p.value[2], v], ph)} title="Alpha" />
      ) : null}
    </div>
  );
}

/** Hard-stop diagonal stripes of the distinct colours (mixed swatch). */
function stripeGradient(colors: readonly (readonly number[])[]): string {
  const w = 7;
  const stops = colors.map((c, i) => `${toHex(c)} ${i * w}px ${(i + 1) * w}px`).join(', ');
  return `repeating-linear-gradient(135deg, ${stops})`;
}
