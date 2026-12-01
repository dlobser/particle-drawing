/** Tiny form helpers shared by the edit/outliner/symmetry panels (styled with the app's pd-* classes). */
import type { ReactNode } from 'react';
import { NumberField, type EditPhase } from '../widgets/NumberField';

export function Row(p: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="pd-row" title={p.title}>
      <span className="pd-label">{p.label}</span>
      <span className="pd-value">{p.children}</span>
      <span />
    </div>
  );
}

export function Select<T extends string>(p: { value: T; options: [T, string][]; onChange(v: T): void; title?: string }) {
  return (
    <select className="pd-select" value={p.value} title={p.title} onChange={(e) => p.onChange(e.target.value as T)}>
      {p.options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function Check(p: { value: boolean; label: string; onChange(v: boolean): void; title?: string }) {
  return (
    <label title={p.title} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginRight: 8 }}>
      <input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} />
      {p.label}
    </label>
  );
}

export function Num(p: {
  value: number; onChange(v: number, phase: EditPhase): void; min?: number; max?: number; step?: number; integer?: boolean;
  precision?: number; unit?: string; title?: string;
}) {
  return <NumberField {...p} />;
}

export function Btn(p: { onClick(): void; children: ReactNode; title?: string; disabled?: boolean; active?: boolean }) {
  return (
    <button
      className="pd-btn pd-small"
      title={p.title}
      disabled={p.disabled}
      onClick={p.onClick}
      style={p.active ? { outline: '1px solid var(--pd-accent, #3a8ee6)' } : undefined}
    >
      {p.children}
    </button>
  );
}
