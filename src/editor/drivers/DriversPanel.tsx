/**
 * Drivers panel (spec "drivers"): the driver stack of one property, top to bottom = order of
 * application. Each card edits one driver (amount, mode and its own settings; response curves with
 * the shared CurveEditor). Expression cards show the formula by name, store it by id, and show
 * errors in plain words. Presets apply a formula to the same property on every selected object.
 * Bake to keys writes the driven result as keys over a frame range.
 */
import { useEffect, useState } from 'react';
import { resolveProperty, type Id } from '../../core';
import { AUDIO_SIGNALS, SIGNAL_LABELS, audioTrackList } from '../../core/audio';
import {
  DRIVER_LABELS, DRIVER_MODES, DRIVER_TYPES, drivenValueAt, driverEntries, objectName, type Driver, type DriverEntry, type IndexOrder, type WaveShape,
} from '../../core/drivers';
import { expressionError } from '../../core/expr';
import { RESPONSE_PRESETS } from '../../curves/presets';
import type { Curve1D } from '../../curves/curve1d';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { CurveEditor } from '../widgets/CurveEditor';
import { NumberField } from '../widgets/NumberField';
import './drivers.css';
import {
  addDriver, bakeRange, bakeToKeys, exprToDisplay, exprToStored, moveDriver, patchDriver, removeDriver, removeDrivers, setExpression, useDriverUi,
} from './ops';
import { EXPRESSION_PRESETS, loadUserPresets, saveUserPreset } from './presets';

type Phase = 'start' | 'change' | 'end' | 'commit';

function Row({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) {
  return (
    <div className="pd-row" title={title}>
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function Pair({ value, onChange, step = 0.01 }: { value: [number, number]; onChange(v: [number, number], ph: Phase): void; step?: number }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      <NumberField value={value[0]} step={step} onChange={(v, ph) => onChange([v, value[1]], ph)} />
      <NumberField value={value[1]} step={step} onChange={(v, ph) => onChange([value[0], v], ph)} />
    </div>
  );
}

function objectOptions(): { id: Id; name: string }[] {
  const doc = docStore.doc;
  return [
    ...doc.nodes.map((n) => ({ id: n.id, name: n.name || n.id })),
    ...doc.layers.map((l) => ({ id: l.id, name: `Layer: ${l.name}` })),
    ...doc.strokes.slice(0, 500).map((s) => ({ id: s.id, name: objectName(doc, s.id) })),
    { id: 'settings', name: 'Project' },
  ];
}

function ExpressionEditor({ entry, d }: { entry: DriverEntry; d: Extract<Driver, { type: 'expression' }> }) {
  const doc = docStore.doc;
  const shown = exprToDisplay(doc, d.expr);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const err = expressionError(exprToStored(doc, text));
  const commit = () => {
    if (text === shown) return;
    patchDriver(entry.target, entry.path, d.id, { expr: exprToStored(docStore.doc, text) }, 'Edit expression', 'commit', !!entry.members);
  };
  const user = loadUserPresets();
  return (
    <>
      <textarea
        className="pd-drv-expr"
        rows={2}
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            commit();
          }
        }}
      />
      {err ? <div className="pd-drv-error">{err}</div> : null}
      <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
        <select
          className="pd-select"
          value=""
          title="Insert a preset formula"
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            setText(v);
            patchDriver(entry.target, entry.path, d.id, { expr: exprToStored(docStore.doc, v) }, 'Expression preset', 'commit', !!entry.members);
          }}
        >
          <option value="">Presets…</option>
          {[...EXPRESSION_PRESETS, ...user].map((p) => (
            <option key={p.name + p.expr} value={p.expr}>{p.name}</option>
          ))}
        </select>
        <button className="pd-drv-small" title="Keep this formula as a preset" onClick={() => {
          const name = prompt('Preset name', text.slice(0, 30));
          if (name) saveUserPreset({ name, expr: text });
        }}>Save preset</button>
        <button className="pd-drv-small" title="Use this formula on the same property of every selected object" onClick={() => {
          for (const id of useEditor.getState().selection) if (id !== entry.target && resolveProperty(docStore.doc, id, entry.path)) setExpression(id, entry.path, text);
        }}>Apply to selection</button>
      </div>
    </>
  );
}

function DriverCard({ entry, d, index, count }: { entry: DriverEntry; d: Driver; index: number; count: number }) {
  const members = !!entry.members;
  const set = (patch: Partial<Driver>, ph: Phase = 'commit', label = `Edit ${DRIVER_LABELS[d.type]}`) => patchDriver(entry.target, entry.path, d.id, patch, label, ph, members);
  const num = (label: string, key: string, opt: { step?: number; min?: number; max?: number; unit?: string; integer?: boolean; title?: string } = {}) => (
    <Row label={label} title={opt.title}>
      <NumberField value={Number((d as Record<string, unknown>)[key] ?? 0)} step={opt.step} min={opt.min} max={opt.max} unit={opt.unit} integer={opt.integer} onChange={(v, ph) => set({ [key]: v } as Partial<Driver>, ph)} />
    </Row>
  );
  const curve = (c: Curve1D | undefined, label = 'Response') => (
    <div className="pd-row pd-row-wide">
      <label className="pd-label">{label}</label>
      <div className="pd-value">
        <CurveEditor value={c ?? { keys: [[0, 0], [1, 1]] }} presets={RESPONSE_PRESETS} height={90} onChange={(next, ph) => set({ curve: next } as Partial<Driver>, ph, 'Edit response curve')} />
      </div>
    </div>
  );
  const tracks = audioTrackList(docStore.doc);
  return (
    <div className={`pd-drv-card ${d.enabled ? '' : 'pd-drv-off'}`}>
      <div className="pd-drv-card-head">
        <input type="checkbox" checked={d.enabled} title="On / off" onChange={(e) => set({ enabled: e.target.checked })} />
        <span className="pd-drv-type">{DRIVER_LABELS[d.type]}</span>
        <button className="pd-drv-small" disabled={index === 0} title="Move up (applied earlier)" onClick={() => moveDriver(entry.target, entry.path, d.id, -1, members)}>↑</button>
        <button className="pd-drv-small" disabled={index === count - 1} title="Move down" onClick={() => moveDriver(entry.target, entry.path, d.id, 1, members)}>↓</button>
        <button className="pd-drv-small" title="Remove this driver" onClick={() => removeDriver(entry.target, entry.path, d.id, members)}>✕</button>
      </div>
      <div className="pd-props">
        <Row label="Amount" title="add: value + amount x signal; other modes: blend 0..1 to the full effect">
          <NumberField value={d.amount} step={0.01} onChange={(v, ph) => set({ amount: v }, ph)} />
        </Row>
        <Row label="Mode">
          <select className="pd-select" value={d.mode} onChange={(e) => set({ mode: e.target.value as Driver['mode'] })}>
            {DRIVER_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Row>
        {d.type === 'audio' ? (
          <>
            <Row label="Track">
              <select className="pd-select" value={d.track} onChange={(e) => set({ track: e.target.value })}>
                <option value="">(choose)</option>
                {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Row>
            <Row label="Signal">
              <select className="pd-select" value={d.signal} onChange={(e) => set({ signal: e.target.value })}>
                {AUDIO_SIGNALS.map((s) => <option key={s} value={s}>{SIGNAL_LABELS[s]}</option>)}
              </select>
            </Row>
            <Row label="Range in"><Pair value={d.rangeIn ?? [0, 1]} onChange={(v, ph) => set({ rangeIn: v }, ph)} /></Row>
            <Row label="Range out"><Pair value={d.rangeOut ?? [0, 1]} onChange={(v, ph) => set({ rangeOut: v }, ph)} /></Row>
            {num('Delay', 'delay', { step: 1, unit: 'fr' })}
            {curve(d.curve)}
          </>
        ) : null}
        {d.type === 'noise' ? (
          <>
            {num('Frequency', 'frequency', { step: 0.05, min: 0, unit: '/s' })}
            {num('Octaves', 'octaves', { integer: true, min: 1, max: 8 })}
            {num('Seed', 'seed', { integer: true, min: 0 })}
            {num('Loop', 'loop', { step: 1, min: 0, unit: 'fr', title: '0 = no loop' })}
          </>
        ) : null}
        {d.type === 'wave' ? (
          <>
            <Row label="Shape">
              <select className="pd-select" value={d.shape} onChange={(e) => set({ shape: e.target.value as WaveShape })}>
                {['sine', 'triangle', 'saw', 'square', 'pulse'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Row>
            {num('Period', 'period', { step: 1, min: 0.1, unit: 'fr' })}
            {num('Phase', 'phase', { step: 0.01 })}
            {num('Bias', 'bias', { step: 0.01 })}
            {d.shape === 'pulse' ? num('Duty', 'duty', { step: 0.01, min: 0, max: 1 }) : null}
          </>
        ) : null}
        {d.type === 'random' ? (
          <>
            {num('Hold', 'hold', { step: 1, min: 1, unit: 'fr' })}
            {num('Seed', 'seed', { integer: true, min: 0 })}
            <Row label="Range"><Pair value={d.range ?? [0, 1]} onChange={(v, ph) => set({ range: v }, ph)} /></Row>
          </>
        ) : null}
        {d.type === 'link' ? (
          <>
            <Row label="Source">
              <select className="pd-select" value={d.source} onChange={(e) => set({ source: e.target.value })}>
                <option value="">(choose)</option>
                {objectOptions().map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Row>
            <Row label="Path" title="Property path on the source, e.g. strength, transform.t.0, reveal.head">
              <input className="pd-text" defaultValue={d.path} key={d.path} onBlur={(e) => e.target.value !== d.path && set({ path: e.target.value.trim() })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            </Row>
            <Row label="Range in"><Pair value={d.rangeIn ?? [0, 1]} onChange={(v, ph) => set({ rangeIn: v }, ph)} /></Row>
            <Row label="Range out"><Pair value={d.rangeOut ?? [0, 1]} onChange={(v, ph) => set({ rangeOut: v }, ph)} /></Row>
            {!d.rangeIn && !d.rangeOut && !d.curve ? <p className="pd-muted" style={{ margin: '2px 4px' }}>Follows the value as is. Change a range or the curve to remap it.</p> : null}
            {num('Delay', 'delay', { step: 1, unit: 'fr' })}
            {curve(d.curve)}
          </>
        ) : null}
        {d.type === 'index' ? (
          <>
            <Row label="Order">
              <select className="pd-select" value={d.order} onChange={(e) => set({ order: e.target.value as IndexOrder })}>
                <option value="drawn">drawn</option>
                <option value="outliner">outliner</option>
                <option value="leftRight">left to right</option>
                <option value="random">random</option>
              </select>
            </Row>
            <Row label="Range"><Pair value={d.range ?? [0, 1]} onChange={(v, ph) => set({ range: v }, ph)} /></Row>
            {d.order === 'random' ? num('Seed', 'seed', { integer: true, min: 0 }) : null}
            {curve(d.curve, 'Across')}
          </>
        ) : null}
        {d.type === 'expression' ? <ExpressionEditor entry={entry} d={d} /> : null}
      </div>
    </div>
  );
}

function PropertyDrivers({ target, path, label }: { target: Id; path: string; label?: string }) {
  const frame = useEditor((s) => s.frame);
  const doc = docStore.doc;
  const entries = driverEntries(doc).filter((e) => e.target === target && e.path === path);
  const r = drivenValueAt(doc, target, path, frame);
  const [range, setRange] = useState<[number, number]>(bakeRange);
  const shown = typeof r.value === 'number' ? (Math.round(r.value * 1000) / 1000).toString() : r.value && typeof r.value === 'object' ? 'curve along the line' : String(r.value ?? '');
  return (
    <>
      <div className="pd-drv-target">
        <b>{objectName(doc, target)}</b> · {label ?? path} → <span className="pd-drv-result">{shown}</span> at frame {frame}
      </div>
      {r.error ? <div className="pd-drv-error">{r.error}</div> : null}
      {entries.length === 0 ? <p className="pd-muted">No drivers yet. Add one below, right-click a key button, type = in a number field, or drag a property label onto another.</p> : null}
      {entries.map((e) => (
        <div key={e.id}>
          {e.members ? <div className="pd-group">On every stroke inside {objectName(doc, e.target)}</div> : null}
          {e.stack.map((d, i) => <DriverCard key={d.id} entry={e} d={d} index={i} count={e.stack.length} />)}
        </div>
      ))}
      <Row label="Add">
        <select className="pd-select" value="" onChange={(e) => e.target.value && addDriver(target, path, e.target.value as Driver['type'])}>
          <option value="">Add driver…</option>
          {DRIVER_TYPES.map((t) => <option key={t} value={t}>{DRIVER_LABELS[t]}</option>)}
        </select>
      </Row>
      {entries.some((e) => !e.members) ? (
        <>
          <div className="pd-group">Bake to keys</div>
          <Row label="Frames">
            <Pair value={range} step={1} onChange={(v) => setRange([Math.round(v[0]), Math.round(v[1])])} />
          </Row>
          <Row label="">
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="pd-btn" title="Write the driven value as one key per frame and remove the drivers" onClick={() => bakeToKeys(target, path, range[0], range[1])}>Bake to keys</button>
              <button className="pd-btn" onClick={() => removeDrivers(target, path)}>Remove all</button>
            </div>
          </Row>
        </>
      ) : null}
    </>
  );
}

export function DriversPanel() {
  useEditor((s) => s.revision);
  const focus = useDriverUi((s) => s.focus);
  const selection = useEditor((s) => s.selection);
  const doc = docStore.doc;
  const all = driverEntries(doc);
  const relevant = all.filter((e) => selection.includes(e.target));
  const list = relevant.length ? relevant : all;
  return (
    <div className="pd-props" style={{ padding: 4 }}>
      {focus ? (
        <PropertyDrivers target={focus.target} path={focus.path} label={focus.label} />
      ) : (
        <p className="pd-muted">Right-click a key button (◇) in the inspector to add a driver, type = in a number field for an expression, or drag one property label onto another to link them.</p>
      )}
      <div className="pd-group">{relevant.length ? 'Driven properties of the selection' : 'Driven properties'}</div>
      {list.length === 0 ? <p className="pd-muted">None.</p> : null}
      {list.map((e) => (
        <div key={e.id} className="pd-row" style={{ cursor: 'pointer' }} onClick={() => useDriverUi.getState().set({ focus: { target: e.target, path: e.path } })}>
          <label className="pd-label" style={{ cursor: 'pointer' }}>{objectName(doc, e.target)}</label>
          <div className="pd-value">
            {e.path}
            {e.members ? ' (members)' : ''} · {e.stack.map((d) => DRIVER_LABELS[d.type]).join(' → ')}
          </div>
          <button className="pd-key" title="Remove" onClick={(ev) => { ev.stopPropagation(); removeDrivers(e.target, e.path, !!e.members); }}>✕</button>
        </div>
      ))}
    </div>
  );
}
