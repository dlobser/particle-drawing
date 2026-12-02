/**
 * Number field (spec "Rules for the interface"): drag to scrub, wheel to nudge, click to type
 * (with maths: *2, +10), double-click to reset. Reports phases so callers can make one undo step
 * per drag: start -> change... -> end. Single edits report 'commit'.
 */
import { useRef, useState } from 'react';
import { evalNumberExpression } from './mathExpr';

export type EditPhase = 'start' | 'change' | 'end' | 'commit';

export interface NumberFieldProps {
  value: number;
  onChange(v: number, phase: EditPhase): void;
  min?: number;
  max?: number;
  step?: number;
  /** Default for double-click reset. */
  defaultValue?: number;
  /** Visible digits after the decimal point. */
  precision?: number;
  unit?: string;
  integer?: boolean;
  title?: string;
  /** Current expression (display form) when the value is driven by one; typing starts with it. */
  expression?: string;
  /**
   * Typing `= formula` calls this instead of onChange (spec "drivers" > Expressions). Typing a plain
   * number while an expression exists calls it with '' (remove) before onChange.
   */
  onExpression?(text: string): void;
  /** Values differ across a multi-selection: shows a dash; `value` is only the drag baseline (the mean). */
  mixed?: boolean;
  /**
   * Multi-selection relative entry: typed text with a leading operator ("+10", "*2", "-5", "/4") and, when
   * `mixed`, wheel nudges ("+0.01") go here (applied per object) instead of to onChange.
   */
  onRelative?(text: string): void;
}

export function NumberField(p: NumberFieldProps) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const drag = useRef<{ x: number; v: number; moved: boolean; id: number } | null>(null);
  const clamp = (v: number) => {
    let x = v;
    if (p.integer) x = Math.round(x);
    if (p.min !== undefined) x = Math.max(p.min, x);
    if (p.max !== undefined) x = Math.min(p.max, x);
    return x;
  };
  const step = p.step ?? (p.integer ? 1 : guessStep(p));
  const precision = p.precision ?? (p.integer ? 0 : Math.max(0, Math.min(4, -Math.floor(Math.log10(step)))));

  if (editing) {
    const commit = () => {
      const typed = text.trim();
      if (p.onExpression && typed.startsWith('=')) {
        setEditing(false);
        if (typed.slice(1).trim() !== (p.expression ?? '').trim()) p.onExpression(typed.slice(1).trim());
        return;
      }
      if (p.onRelative && (/^[*/+]/.test(typed) || /^-\s/.test(typed))) {
        setEditing(false);
        p.onRelative(typed);
        return;
      }
      const v = evalNumberExpression(text, p.value);
      setEditing(false);
      if (v !== null && p.onExpression && p.expression !== undefined) p.onExpression('');
      if (v !== null) p.onChange(clamp(v), 'commit');
    };
    return (
      <input
        className="pd-number pd-number-edit"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
          e.stopPropagation();
        }}
      />
    );
  }

  return (
    <div
      className="pd-number"
      title={p.title ?? 'Drag to change, click to type, double-click to reset'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, v: p.value, moved: false, id: e.pointerId };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        if (!d.moved && Math.abs(dx) < 3) return;
        if (!d.moved) {
          d.moved = true;
          p.onChange(d.v, 'start');
        }
        const fine = e.shiftKey ? 0.1 : e.ctrlKey ? 10 : 1;
        p.onChange(clamp(d.v + dx * step * fine), 'change');
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (d.moved) p.onChange(p.value, 'end');
        else {
          setText(p.mixed ? '' : p.expression !== undefined ? `= ${p.expression}` : String(round(p.value, precision)));
          setEditing(true);
        }
      }}
      onDoubleClick={() => {
        if (p.defaultValue !== undefined) p.onChange(p.defaultValue, 'commit');
      }}
      onWheel={(e) => {
        const dir = e.deltaY < 0 ? 1 : -1;
        if (p.mixed && p.onRelative) {
          p.onRelative(`${dir > 0 ? '+' : '-'}${step * (e.shiftKey ? 0.1 : 1)}`);
          return;
        }
        p.onChange(clamp(p.value + dir * step * (e.shiftKey ? 0.1 : 1)), 'commit');
      }}
    >
      {p.expression !== undefined ? <span className="pd-unit" title={`= ${p.expression}`} style={{ marginRight: 3, color: '#c9a0ff' }}>=</span> : null}
      {p.mixed ? <span title="Values differ across the selection. Drag changes all by the same amount; type +10 or *2 to change each one; type a number to set all.">&mdash;</span> : round(p.value, precision)}
      {p.unit ? <span className="pd-unit">{p.unit}</span> : null}
    </div>
  );
}

function guessStep(p: NumberFieldProps): number {
  if (p.min !== undefined && p.max !== undefined) return Math.max(1e-4, (p.max - p.min) / 200);
  const v = Math.abs(p.value) || 1;
  return Math.pow(10, Math.floor(Math.log10(v)) - 2);
}

function round(v: number, digits: number) {
  const k = Math.pow(10, digits);
  return Math.round(v * k) / k;
}
