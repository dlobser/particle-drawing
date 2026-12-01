/** Small shared rows for the drawing tool panels (same classes as the brush panel). */
import type { ReactNode } from 'react';

export function Row({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="pd-row" title={title}>
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

export function Select<T extends string>(p: { value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <select className="pd-select" value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
      {p.options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function Check(p: { value: boolean; onChange(v: boolean): void }) {
  return <input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} />;
}
