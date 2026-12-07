/**
 * Registry-driven property rows for SEVERAL objects of the same owner (Inspector multi-selection).
 * Each row shows the shared value or a mixed state; editing sets the property on every object as one
 * undo step (see multiEdit.ts). Key buttons key / unkey all objects together.
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { getByPath, listProperties, type Id, type PropertyDef } from '../../core';
import { PROFILE_PRESETS } from '../../curves/presets';
import type { Curve1D } from '../../curves/curve1d';
import { PropLabel } from '../drivers/fieldSupport';
import { displayValue } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { useEditor } from '../state/editorStore';
import { AssetRefField } from './AssetRefField';
import { ColorField } from './ColorField';
import { CurveEditor } from './CurveEditor';
import { CurveRefEditor } from './CurveRefEditor';
import { evalNumberExpression } from './mathExpr';
import { editMany, hueDelta, keepAlpha, keyMany, manyKeyStates, meanOf, sharedKeyState, sharedValue, shiftHue, unkeyMany, type ManyEditSpec, type Shared } from './multiEdit';
import { NumberField, type EditPhase } from './NumberField';
import { findObject } from './PropertyList';
import { shownNow, simpleModeOn } from '../simple/simpleMode';

export interface MultiPropertyListProps {
  targets: readonly Id[];
  owner: string;
  pathPrefix?: string;
  groups?: string[];
  exclude?: string[];
}

type Apply = (compute: (orig: unknown, i: number) => unknown, phase: EditPhase) => void;

export function MultiPropertyList(p: MultiPropertyListProps) {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  useKeys((s) => s.pending);
  const prefix = p.pathPrefix ?? '';
  const simple = simpleModeOn(); // simple mode (editor/simple): properties of dynamic features are hidden
  const defs = listProperties(p.owner).filter((d) => (!p.groups || p.groups.includes(d.group ?? '')) && !p.exclude?.includes(d.path) && shownNow(d, simple));
  const targets = p.targets.filter((t) => findObject(t));
  if (!targets.length) return null;
  let lastGroup: string | undefined;
  return (
    <div className="pd-props">
      {defs.map((def) => {
        const header = def.group && def.group !== lastGroup ? def.group : null;
        lastGroup = def.group;
        const full = prefix + def.path;
        const valueOf = (t: Id): unknown => {
          const obj = findObject(t)!;
          const container = (prefix ? getByPath(obj, prefix.replace(/\.$/, '')) : obj) as Record<string, unknown> | undefined;
          const raw = container ? getByPath(container, def.path) : undefined;
          const base = raw === undefined ? def.default : raw;
          return def.keyable ? displayValue(t, full, def, base, frame) : base;
        };
        const values = targets.map(valueOf);
        const shared = sharedValue(values);
        const spec: ManyEditSpec = { targets, path: full, def, label: `Change ${def.label} (${targets.length})` };
        const apply: Apply = (compute, phase) => editMany(spec, compute, phase);
        return (
          <Fragment key={def.path}>
            {header ? <div className="pd-group">{header}</div> : null}
            <div className={`pd-row ${def.type === 'curve' || def.type === 'curveRef' ? 'pd-row-wide' : ''}`}>
              <PropLabel target={targets[0]} path={full} linkable={false} title={`${def.description ?? full}${shared.mixed ? ' (values differ across the selection)' : ''}`}>
                {def.label}
              </PropLabel>
              <div className="pd-value">
                <MultiWidget def={def} values={values} shared={shared} apply={apply} owner={targets[0]} />
              </div>
              {def.keyable ? <MultiKeyButton targets={targets} path={full} def={def} valueOf={valueOf} frame={frame} /> : <span className="pd-key-spacer" />}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

function MultiKeyButton({ targets, path, def, valueOf, frame }: { targets: readonly Id[]; path: string; def: PropertyDef; valueOf: (t: Id) => unknown; frame: number }) {
  const st = sharedKeyState(manyKeyStates(targets, path, def, frame));
  const mixed = st === 'mixed';
  const glyph = mixed ? '◩' : st === 'none' ? '◇' : st === 'animated' ? '◈' : '◆';
  return (
    <button
      className={`pd-key pd-key-${mixed ? 'animated' : st} ${st !== 'none' ? 'pd-key-on' : ''}`}
      title={`${mixed ? 'Some of the selected objects are keyed here. ' : ''}Click: key all ${targets.length} at frame ${frame}. Shift-click: remove their keys on this frame (one undo step)`}
      onClick={(e) => (e.shiftKey ? unkeyMany(targets, path, def) : keyMany(targets, path, def, valueOf))}
    >
      {glyph}
    </button>
  );
}

const clampNum = (def: PropertyDef, v: number) => {
  let x = def.type === 'int' ? Math.round(v) : v;
  if (def.min !== undefined) x = Math.max(def.min, x);
  if (def.max !== undefined) x = Math.min(def.max, x);
  return x;
};

function MultiNumber({ def, values, shared, apply }: { def: PropertyDef; values: unknown[]; shared: Shared; apply: Apply }) {
  const nums = values.map(Number);
  const mean = meanOf(nums);
  const startMean = useRef(mean);
  return (
    <NumberField
      value={shared.mixed ? mean : Number(shared.value)}
      mixed={shared.mixed}
      min={def.min}
      max={def.max}
      step={def.step ?? (def.softMax !== undefined ? (def.softMax - (def.min ?? 0)) / 200 : undefined)}
      integer={def.type === 'int'}
      unit={def.unit}
      defaultValue={def.default as number}
      onChange={(v, ph) => {
        if (ph === 'start') startMean.current = mean;
        // a mixed drag moves every object by the same amount; anything else sets them all to v
        const additive = shared.mixed && (ph === 'start' || ph === 'change');
        apply((o) => clampNum(def, additive ? Number(o) + (v - startMean.current) : v), ph);
      }}
      onRelative={(text) => apply((o) => clampNum(def, evalNumberExpression(text, Number(o)) ?? Number(o)), 'commit')}
    />
  );
}

function MultiVec3({ def, values, apply }: { def: PropertyDef; values: unknown[]; apply: Apply }) {
  const vecs = values.map((v) => (Array.isArray(v) ? (v as number[]) : [0, 0, 0]));
  return (
    <div className="pd-vec3">
      {[0, 1, 2].map((c) => {
        const comp = vecs.map((v) => v[c] ?? 0);
        const sh = sharedValue(comp);
        const mean = meanOf(comp);
        return (
          <MultiVecComponent key={c} mean={mean} mixed={sh.mixed} value={sh.mixed ? mean : (sh.value as number)} onSet={(compute, ph) => apply((o, i) => {
            const v = [...((o as number[]) ?? [0, 0, 0])];
            v[c] = compute(Number(v[c] ?? 0), i);
            return v;
          }, ph)} def={def} />
        );
      })}
    </div>
  );
}

function MultiVecComponent({ value, mean, mixed, onSet }: { value: number; mean: number; mixed: boolean; onSet(compute: (orig: number, i: number) => number, ph: EditPhase): void; def: PropertyDef }) {
  const startMean = useRef(mean);
  return (
    <NumberField
      value={value}
      mixed={mixed}
      onChange={(v, ph) => {
        if (ph === 'start') startMean.current = mean;
        const additive = mixed && (ph === 'start' || ph === 'change');
        onSet((o) => (additive ? o + (v - startMean.current) : v), ph);
      }}
      onRelative={(text) => onSet((o) => evalNumberExpression(text, o) ?? o, 'commit')}
    />
  );
}

type ColourMode = 'set' | 'hue';

function MultiColour({ values, shared, apply }: { values: unknown[]; shared: Shared; apply: Apply }) {
  const [mode, setMode] = useState<ColourMode>('set');
  const cols = values.map((v) => (Array.isArray(v) ? (v as number[]) : [0, 0, 0, 1]));
  const rgbShared = sharedValue(cols.map((c) => c.slice(0, 3)));
  const alphaShared = sharedValue(cols.map((c) => c[3] ?? 1));
  const first = cols[0] ?? [0, 0, 0, 1];
  const shown = [...first.slice(0, 3), alphaShared.mixed ? meanOf(cols.map((c) => c[3] ?? 1)) : (alphaShared.value as number)];
  const stripes = rgbShared.mixed ? rgbShared.distinct.map((c) => [...c, 1]) : [];
  void shared;
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ColorField
          value={shown}
          mixedColors={stripes}
          mixedAlpha={alphaShared.mixed}
          onAlphaRelative={(text) => apply((o) => {
            const c = o as number[];
            return [c[0], c[1], c[2], Math.min(1, Math.max(0, evalNumberExpression(text, c[3] ?? 1) ?? (c[3] ?? 1)))];
          }, 'commit')}
          onChange={(v, ph) => {
            const sameRgb = [0, 1, 2].every((i) => Math.abs(v[i] - shown[i]) < 1 / 512);
            const alphaEdit = ph !== 'commit' || (sameRgb && Math.abs(v[3] - shown[3]) > 1e-6);
            if (alphaEdit) {
              apply((o) => [(o as number[])[0], (o as number[])[1], (o as number[])[2], v[3]], ph);
            } else if (mode === 'hue') {
              const d = hueDelta(shown, v);
              apply((o) => shiftHue(o as number[], d), ph);
            } else {
              apply((o) => keepAlpha(v, o as number[]), ph);
            }
          }}
        />
      </div>
      <select
        className="pd-select pd-small"
        style={{ width: 'auto', flex: '0 0 auto' }}
        value={mode}
        onChange={(e) => setMode(e.target.value as ColourMode)}
        title="Set all: every selected object gets the picked colour (each keeps its alpha). Shift hue only: rotates each object's own hue by the change, keeping its saturation and brightness (relative to the first selected object's colour)."
      >
        <option value="set">Set all</option>
        <option value="hue">Shift hue only</option>
      </select>
    </div>
  );
}

function MultiBoolean({ shared, apply }: { shared: Shared; apply: Apply }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = shared.mixed;
  }, [shared.mixed]);
  return <input ref={ref} type="checkbox" checked={!shared.mixed && Boolean(shared.value)} title={shared.mixed ? 'Mixed: click to set all' : undefined} onChange={(e) => apply(() => e.target.checked, 'commit')} />;
}

function MultiWidget({ def, values, shared, apply, owner }: { def: PropertyDef; values: unknown[]; shared: Shared; apply: Apply; owner: Id }) {
  switch (def.type) {
    case 'number':
    case 'int':
      return <MultiNumber def={def} values={values} shared={shared} apply={apply} />;
    case 'boolean':
      return <MultiBoolean shared={shared} apply={apply} />;
    case 'enum':
      return (
        <select className="pd-select" value={shared.mixed ? '__mixed__' : String(shared.value)} onChange={(e) => e.target.value !== '__mixed__' && apply(() => e.target.value, 'commit')}>
          {shared.mixed ? <option value="__mixed__">(mixed)</option> : null}
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'color':
      return <MultiColour values={values} shared={shared} apply={apply} />;
    case 'vec3':
      return <MultiVec3 def={def} values={values} apply={apply} />;
    case 'curve':
      return (
        <div>
          {shared.mixed ? <div className="pd-muted">(mixed: editing sets all)</div> : null}
          <CurveEditor value={shared.value as Curve1D} onChange={(v, ph) => apply(() => v, ph)} presets={PROFILE_PRESETS} />
        </div>
      );
    case 'curveRef':
      return shared.mixed ? (
        <span className="pd-muted">(mixed)</span>
      ) : (
        <CurveRefEditor curveId={String(shared.value ?? '')} onAssign={(id) => apply(() => id, 'commit')} owner={owner} presets={PROFILE_PRESETS} fill />
      );
    case 'assetRef':
      return (
        <div>
          {shared.mixed ? <div className="pd-muted">(mixed)</div> : null}
          <AssetRefField value={String(shared.value ?? '')} options={def.options} onChange={(v) => apply(() => v, 'commit')} />
        </div>
      );
    default:
      return <input className="pd-text" placeholder={shared.mixed ? '(mixed)' : undefined} value={shared.mixed ? '' : String(shared.value ?? '')} onChange={(e) => apply(() => e.target.value, 'commit')} />;
  }
}

