/**
 * Registry-driven property rows. Give it a target id and an owner (or let it resolve one): it lists
 * every registered property with the right widget, edits through commands, and shows a key button
 * for keyable properties (sets a key at the current frame).
 *
 *   <PropertyList target={look.id} owner="style:particles" pathPrefix="styles.0." />
 */
import { Fragment } from 'react';
import { findClip, getByPath, listProperties, type Id, type PropertyDef } from '../../core';
import { KeyButton } from '../keys/KeyButton';
import { DriverRowNote, expressionProps, PropLabel } from '../drivers/fieldSupport';
import { displayValue, editKeyable } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { PROFILE_PRESETS } from '../../curves/presets';
import type { Curve1D } from '../../curves/curve1d';
import { useEditor } from '../state/editorStore';
import { editProperty } from '../state/edit';
import { docStore } from '../state/session';
import { ColorField } from './ColorField';
import { CurveEditor } from './CurveEditor';
import { NumberField } from './NumberField';
import { CurveRefEditor } from './CurveRefEditor';
import { AssetRefField } from './AssetRefField';
import { shownNow, simpleModeOn } from '../simple/simpleMode';

export interface PropertyListProps {
  target: Id;
  owner: string;
  /** Prefix joining the target object to the owner's container, e.g. "styles.0." for look styles. */
  pathPrefix?: string;
  /** Only these groups (default all). */
  groups?: string[];
  /** Skip these local paths. */
  exclude?: string[];
  /** Leave out the group headings (the caller draws its own). */
  noHeadings?: boolean;
}

export function PropertyList(p: PropertyListProps) {
  useEditor((s) => s.revision); // re-render on document changes
  const frame = useEditor((s) => s.frame);
  useKeys((s) => s.pending); // pending (changed, not keyed) values
  const obj = findObject(p.target);
  if (!obj) return null;
  const prefix = p.pathPrefix ?? '';
  const container = prefix ? (getByPath(obj, prefix.replace(/\.$/, '')) as Record<string, unknown>) : obj;
  if (!container) return null;
  const simple = simpleModeOn();
  // simple mode (editor/simple): properties of dynamic features are hidden
  const defs = listProperties(p.owner).filter((d) => (!p.groups || p.groups.includes(d.group ?? '')) && !p.exclude?.includes(d.path) && shownNow(d, simple));
  let lastGroup: string | undefined;
  return (
    <div className="pd-props">
      {defs.map((def) => {
        const header = !p.noHeadings && def.group && def.group !== lastGroup ? def.group : null;
        lastGroup = def.group;
        const full = prefix + def.path;
        const raw = getByPath(container, def.path);
        const base = raw === undefined ? def.default : raw;
        const value = def.keyable ? displayValue(p.target, full, def, base, frame) : base;
        return (
          <Fragment key={def.path}>
            {header ? <div className="pd-group">{header}</div> : null}
            <div className={`pd-row ${def.type === 'curve' || def.type === 'curveRef' ? 'pd-row-wide' : ''}`}>
              <PropLabel target={p.target} path={full} linkable={def.keyable && (def.type === 'number' || def.type === 'int')} title={def.description ?? full}>
                {def.label}
              </PropLabel>
              <div className="pd-value">
                <Widget def={def} value={value} onChange={(v, ph) => (def.keyable ? editKeyable(p.target, full, def, v, ph, `Change ${def.label}`) : editProperty(p.target, full, v, ph, `Change ${def.label}`))} target={p.target} fullPath={full} />
              </div>
              {def.keyable ? (
                <KeyButton target={p.target} path={full} def={def} base={base} />
              ) : (
                <span className="pd-key-spacer" />
              )}
            </div>
            {def.keyable ? <DriverRowNote target={p.target} path={full} /> : null}
          </Fragment>
        );
      })}
    </div>
  );
}

export function findObject(id: Id): Record<string, unknown> | undefined {
  const d = docStore.doc;
  if (id === 'settings') return d.settings;
  for (const c of ['strokes', 'looks', 'nodes', 'layers', 'curves', 'tracks', 'assets'] as const) {
    const hit = (d[c] as unknown as Record<string, unknown>[]).find((o) => o.id === id);
    if (hit) return hit;
  }
  // clips of the open comp's comp layers (core/comps): edited by id like any object
  return findClip(d, id)?.clip as unknown as Record<string, unknown> | undefined;
}

function Widget({ def, value, onChange, target, fullPath }: { def: PropertyDef; value: unknown; onChange: (v: unknown, phase: 'start' | 'change' | 'end' | 'commit') => void; target: Id; fullPath?: string }) {
  switch (def.type) {
    case 'number':
    case 'int':
      return (
        <NumberField
          value={Number(value)}
          min={def.min}
          max={def.max}
          step={def.step ?? (def.softMax !== undefined ? (def.softMax - (def.min ?? 0)) / 200 : undefined)}
          integer={def.type === 'int'}
          unit={def.unit}
          defaultValue={def.default as number}
          onChange={onChange}
          {...(def.keyable && fullPath ? expressionProps(target, fullPath) : {})}
        />
      );
    case 'boolean':
      return <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked, 'commit')} />;
    case 'enum':
      return (
        <select className="pd-select" value={String(value)} onChange={(e) => onChange(e.target.value, 'commit')}>
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'color':
      return <ColorField value={value as number[]} onChange={onChange} />;
    case 'vec3': {
      const v = (value as number[]) ?? [0, 0, 0];
      return (
        <div className="pd-vec3">
          {[0, 1, 2].map((i) => (
            <NumberField key={i} value={v[i]} onChange={(x, ph) => onChange(v.map((c, j) => (j === i ? x : c)), ph)} />
          ))}
        </div>
      );
    }
    case 'curve':
      return <CurveEditor value={value as Curve1D} onChange={onChange} presets={PROFILE_PRESETS} />;
    case 'curveRef':
      return <CurveRefEditor curveId={String(value ?? '')} onAssign={(id) => onChange(id, 'commit')} owner={target} presets={PROFILE_PRESETS} fill />;
    case 'assetRef':
      return <AssetRefField value={String(value ?? '')} options={def.options} onChange={(v) => onChange(v, 'commit')} />;
    default:
      return <input className="pd-text" value={String(value ?? '')} onChange={(e) => onChange(e.target.value, 'commit')} />;
  }
}
