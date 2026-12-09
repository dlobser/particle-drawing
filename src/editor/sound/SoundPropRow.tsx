/**
 * One registry property row (owner "style:sound" by default), the same widgets, keying, drivers and
 * undo as PropertyList, so the sound style editor can place rows in its own groups. Labels can be
 * shortened per row; the registry label stays the tooltip and what keys / drivers show.
 *
 *   <SoundPropRow target={look.id} prefix="styles.2." path="attack" />
 */
import { getByPath, getProperty, type Id, type PropertyDef } from '../../core';
import { DriverRowNote, expressionProps, PropLabel } from '../drivers/fieldSupport';
import { KeyButton } from '../keys/KeyButton';
import { displayValue, editKeyable } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { editProperty } from '../state/edit';
import { useEditor } from '../state/editorStore';
import { findObject } from '../widgets/PropertyList';
import { NumberField, type EditPhase } from '../widgets/NumberField';

export const SOUND_OWNER = 'style:sound';

/** Current value of a property (keyed value at the playhead for keyable ones), its def and base. */
export function useSoundValue(target: Id, prefix: string, path: string, owner = SOUND_OWNER): { def?: PropertyDef; base: unknown; value: unknown; full: string } {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  useKeys((s) => s.pending);
  const def = getProperty(owner, path);
  const full = prefix + path;
  const obj = findObject(target);
  const raw = obj ? getByPath(obj, full) : undefined;
  const base = raw === undefined ? def?.default : raw;
  const value = def?.keyable ? displayValue(target, full, def, base, frame) : base;
  return { def, base, value, full };
}

/** Write a property the way PropertyList does (keyable: keys / pending; else a plain undoable set). */
export function editSoundValue(target: Id, full: string, def: PropertyDef | undefined, v: unknown, phase: EditPhase): void {
  const label = `Change ${def?.label ?? full}`;
  if (def?.keyable) editKeyable(target, full, def, v, phase, label);
  else editProperty(target, full, v, phase, label);
}

export function SoundPropRow(p: {
  target: Id;
  prefix: string;
  path: string;
  owner?: string;
  label?: string;
  /** Enum rows: options in this order / subset (default: the registry's). */
  options?: { value: string; label: string }[];
}) {
  const { def, base, value, full } = useSoundValue(p.target, p.prefix, p.path, p.owner);
  if (!def) return null;
  const onChange = (v: unknown, phase: EditPhase) => editSoundValue(p.target, full, def, v, phase);
  const tip = [def.label, def.description].filter(Boolean).join(': ');
  return (
    <>
      <div className="pd-row">
        <PropLabel target={p.target} path={full} linkable={def.keyable && (def.type === 'number' || def.type === 'int')} title={tip}>
          {p.label ?? def.label}
        </PropLabel>
        <div className="pd-value">
          <SoundWidget def={def} value={value} onChange={onChange} target={p.target} full={full} options={p.options} />
        </div>
        {def.keyable ? <KeyButton target={p.target} path={full} def={def} base={base} /> : <span className="pd-key-spacer" />}
      </div>
      {def.keyable ? <DriverRowNote target={p.target} path={full} /> : null}
    </>
  );
}

export function SoundWidget(p: { def: PropertyDef; value: unknown; onChange(v: unknown, phase: EditPhase): void; target: Id; full: string; options?: { value: string; label: string }[]; title?: string }) {
  const { def } = p;
  switch (def.type) {
    case 'number':
    case 'int':
      return (
        <NumberField
          value={Number(p.value)}
          min={def.min}
          max={def.max}
          step={def.step ?? (def.softMax !== undefined ? (def.softMax - (def.min ?? 0)) / 200 : def.max !== undefined ? (def.max - (def.min ?? 0)) / 200 : undefined)}
          integer={def.type === 'int'}
          unit={def.unit}
          defaultValue={def.default as number}
          title={p.title}
          onChange={p.onChange}
          {...(def.keyable ? expressionProps(p.target, p.full) : {})}
        />
      );
    case 'boolean':
      return <input type="checkbox" checked={Boolean(p.value)} title={p.title} onChange={(e) => p.onChange(e.target.checked, 'commit')} />;
    case 'enum':
      return (
        <select className="pd-select" value={String(p.value)} title={p.title} onChange={(e) => p.onChange(e.target.value, 'commit')}>
          {(p.options ?? def.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    default:
      return <input className="pd-text" value={String(p.value ?? '')} title={p.title} onChange={(e) => p.onChange(e.target.value, 'commit')} />;
  }
}
