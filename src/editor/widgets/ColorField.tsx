/** RGBA colour field (0..1 floats): native colour picker plus alpha. */
import type { RGBA } from '../../core';
import { NumberField, type EditPhase } from './NumberField';

const toHex = (c: readonly number[]) =>
  '#' + [0, 1, 2].map((i) => Math.round(Math.min(1, Math.max(0, c[i] ?? 0)) * 255).toString(16).padStart(2, '0')).join('');

const fromHex = (h: string, a: number): RGBA => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];

export function ColorField(p: { value: readonly number[]; onChange(v: RGBA, phase: EditPhase): void; alpha?: boolean }) {
  const a = p.value[3] ?? 1;
  return (
    <div className="pd-color">
      <input type="color" className="pd-color-swatch" value={toHex(p.value)} onChange={(e) => p.onChange(fromHex(e.target.value, a), 'commit')} />
      {p.alpha !== false ? (
        <NumberField value={a} min={0} max={1} step={0.01} precision={2} onChange={(v, ph) => p.onChange([p.value[0], p.value[1], p.value[2], v], ph)} title="Alpha" />
      ) : null}
    </div>
  );
}
