/**
 * Forces panel (spec "forces"): list of forces (enable, select, delete), add by type, the selected
 * force's settings (registry-driven, every number keyable), reach (global / layer / surface / group /
 * stroke), affects list, follow (Bind to brush, Bind To..., unbind) and vector fields (new, import
 * image, from strokes, display, field brush).
 */
import { useRef, useState } from 'react';
import { removeItems, setProperty, type Id, type SceneNode } from '../../core';
import { FORCE_KIND_OPTIONS } from '../../core/properties/force.props';
import { DEFAULT_IMPORT, listFields, type FieldBrushType, type FieldImportOptions } from '../../engine/forces/field';
import { forceScope } from '../../engine/forces/prepare';
import { FORCE_KINDS, KIND_LABEL, KIND_PARAMS, MAX_FORCES, type ForceKind } from '../../engine/forces/record';
import { Btn, Check, Num, Row, Select } from '../edit/ui';
import {
  addForce, bindForceTo, duplicateField, fieldFromStrokes, forceNodes, forceOnlyLook, importFieldImage, newField, setForceScope,
} from '../forces/commands';
import { useForcesUi } from '../forces/state';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { EffectStatusBadge } from '../effects/StatusBadge';

const ALL_KIND_PARAMS = [...new Set(Object.values(KIND_PARAMS).flat()), 'field', 'fieldB', 'pathStroke', 'overshoot'];

function scopeLabel(n: SceneNode): string {
  const d = docStore.doc;
  const sc = forceScope(n, (id) => d.nodes.find((x) => x.id === id));
  if (sc.kind === 'global') return 'Global';
  const name = sc.kind === 'layer' ? d.layers.find((l) => l.id === sc.id)?.name : sc.kind === 'stroke' ? `stroke ${sc.id.slice(-4)}` : d.nodes.find((x) => x.id === sc.id)?.name;
  return `${sc.kind[0].toUpperCase()}${sc.kind.slice(1)}: ${name ?? sc.id}`;
}

function ReachEditor({ n, lastStrokes }: { n: SceneNode; lastStrokes: Id[] }) {
  const d = docStore.doc;
  const sc = forceScope(n, (id) => d.nodes.find((x) => x.id === id));
  const value = sc.kind === 'global' ? 'global' : `${sc.kind === 'group' || sc.kind === 'surface' ? 'node' : sc.kind}:${sc.id}`;
  const opts: [string, string][] = [['global', 'Global (whole scene)']];
  for (const l of d.layers) opts.push([`layer:${l.id}`, `Layer: ${l.name}`]);
  for (const x of d.nodes) if (x.type === 'surface' || x.type === 'group') opts.push([`node:${x.id}`, `${x.type === 'group' ? 'Group' : 'Surface'}: ${x.name}`]);
  for (const id of lastStrokes.slice(0, 4)) opts.push([`stroke:${id}`, `Stroke ${id.slice(-4)}`]);
  if (sc.kind === 'stroke' && !lastStrokes.includes(sc.id)) opts.push([value, `Stroke ${sc.id.slice(-4)}`]);
  return (
    <Row label="Reach" title="Where the force is attached decides what it touches; local forces move with their owner">
      <Select value={value} options={opts} onChange={(v) => {
        if (v === 'global') setForceScope(n.id, { kind: 'global' });
        else {
          const [k, id] = v.split(':') as ['node' | 'layer' | 'stroke', Id];
          setForceScope(n.id, { kind: k, id });
        }
        requestRender();
      }} />
    </Row>
  );
}

function AffectsEditor({ n }: { n: SceneNode }) {
  const aff = (n.affects ?? {}) as { mode?: string; ids?: Id[] };
  const [text, setText] = useState((aff.ids ?? []).join(', '));
  if ((aff.mode ?? 'all') === 'all') return null;
  return (
    <Row label="Listed ids" title="Stroke, group, layer or Look ids, comma separated">
      <input className="pd-input" style={{ width: '100%' }} value={text} onChange={(e) => setText(e.target.value)}
        onBlur={() => docStore.execute(setProperty(n.id, 'affects', { ...aff, ids: text.split(/[\s,]+/).filter(Boolean) }, 'Force affects'))} />
    </Row>
  );
}

function FieldSelect({ n, path }: { n: SceneNode; path: 'field' | 'fieldB' }) {
  const fields = listFields(docStore.doc);
  return (
    <Row label={path === 'field' ? 'Field' : 'Field B'}>
      <Select value={(n[path] as string) ?? ''} options={[['', '(none)'], ...fields.map((f) => [f.id, f.name] as [string, string])]}
        onChange={(v) => docStore.execute(setProperty(n.id, path, v, 'Force field'))} />
    </Row>
  );
}

function FollowEditor({ n }: { n: SceneNode }) {
  const ui = useForcesUi();
  const carrier = (n.follow as { stroke?: string } | undefined)?.stroke ?? '';
  const brush = carrier === 'brush';
  return (
    <>
      <div className="pd-group">Ride a line</div>
      <div className="pd-buttons">
        <Btn active={brush} title="Follow the pen while drawing; each new stroke keeps its own copy riding its head" onClick={() => bindForceTo(n.id, brush ? '' : 'brush')}>Bind to brush</Btn>
        <Btn active={ui.bindPick === n.id} title="Then click a stroke with the Force tool" onClick={() => {
          ui.set({ bindPick: n.id });
          useEditor.getState().setTool('force');
        }}>Bind To...</Btn>
        <Btn disabled={!carrier} onClick={() => bindForceTo(n.id, '')}>Unbind</Btn>
      </div>
      {brush ? (
        <div className="pd-buttons">
          <Btn title="Strokes drawn now leave no ink: a pure force gesture" onClick={() => useEditor.setState({ activeLookId: forceOnlyLook() })}>Force-only brush (no ink)</Btn>
        </div>
      ) : null}
      {carrier ? <PropertyList target={n.id} owner="node:force" groups={['Follow']} exclude={['follow.stroke']} /> : null}
      {carrier && carrier !== 'brush' ? <p className="pd-muted">Rides stroke {carrier.slice(-6)}</p> : null}
    </>
  );
}

function FieldsSection({ lastStrokes }: { lastStrokes: Id[] }) {
  useEditor((s) => s.revision);
  const ui = useForcesUi();
  const fields = listFields(docStore.doc);
  const [imp, setImp] = useState<FieldImportOptions>(DEFAULT_IMPORT);
  const fileRef = useRef<HTMLInputElement>(null);
  const active = fields.find((f) => f.id === ui.activeField) ?? fields[0];
  return (
    <>
      <div className="pd-group">Vector fields</div>
      <Row label="Field">
        <Select value={active?.id ?? ''} options={[['', '(none)'], ...fields.map((f) => [f.id, `${f.name} (${f.w}x${f.h})`] as [string, string])]} onChange={(v) => ui.set({ activeField: v || null })} />
      </Row>
      <div className="pd-buttons">
        <Btn onClick={() => ui.set({ activeField: newField() })}>New 256x256</Btn>
        <Btn disabled={!active} onClick={() => active && ui.set({ activeField: duplicateField(active.id) })}>Duplicate</Btn>
        <Btn disabled={!active} onClick={() => fileRef.current?.click()}>Import image...</Btn>
        <Btn disabled={!active || !lastStrokes.length} title="Selected strokes comb the field along their direction" onClick={() => active && fieldFromStrokes(active.id, lastStrokes, ui.brushRadius)}>From strokes</Btn>
        <Btn onClick={() => useEditor.getState().setTool('fieldPaint')}>Paint</Btn>
      </div>
      <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => {
        const file = e.target.files?.[0];
        if (file && active) void importFieldImage(active.id, file, imp);
        e.target.value = '';
      }} />
      <Row label="Import" title="R = X, G = Y, B = Z, 0.5 = zero">
        <Num value={imp.range} step={0.1} title="Range" onChange={(v) => setImp({ ...imp, range: v })} />
        <Check value={imp.flip[0]} label="-X" onChange={(v) => setImp({ ...imp, flip: [v, imp.flip[1], imp.flip[2]] })} />
        <Check value={imp.flip[1]} label="-Y" onChange={(v) => setImp({ ...imp, flip: [imp.flip[0], v, imp.flip[2]] })} />
        <Check value={imp.flip[2]} label="-Z" onChange={(v) => setImp({ ...imp, flip: [imp.flip[0], imp.flip[1], v] })} />
      </Row>
      <Row label="">
        <Check value={imp.unsigned} label="0 to 1" onChange={(v) => setImp({ ...imp, unsigned: v })} />
        <Check value={imp.alphaStrength} label="Alpha = strength" onChange={(v) => setImp({ ...imp, alphaStrength: v })} />
      </Row>
      <Row label="Show">
        <Select value={ui.fieldDisplay} options={[['off', 'Off'], ['arrows', 'Arrows'], ['streamlines', 'Streamlines']]} onChange={(v) => { ui.set({ fieldDisplay: v }); requestRender(); }} />
      </Row>
      <Row label="Brush">
        <Select<FieldBrushType> value={ui.brush} options={[['comb', 'Comb'], ['swirl', 'Swirl'], ['pinch', 'Pinch'], ['bulge', 'Bulge'], ['smooth', 'Smooth'], ['erase', 'Erase'], ['set', 'Set value']]} onChange={(v) => ui.set({ brush: v })} />
      </Row>
      <Row label="Radius"><Num value={ui.brushRadius} min={1} unit="u" onChange={(v) => ui.set({ brushRadius: v })} /></Row>
      <Row label="Strength"><Num value={ui.brushStrength} min={0} max={1} step={0.05} onChange={(v) => ui.set({ brushStrength: v })} /></Row>
      {ui.brush === 'set' ? (
        <Row label="Value">
          {[0, 1, 2].map((k) => <Num key={k} value={ui.brushValue[k]} step={0.1} onChange={(v) => { const b = [...ui.brushValue] as [number, number, number]; b[k] = v; ui.set({ brushValue: b }); }} />)}
        </Row>
      ) : null}
    </>
  );
}

let lastStrokeSel: Id[] = [];

function ForcesPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const ui = useForcesUi();
  const doc = docStore.doc;
  const strokesSel = selection.filter((id) => doc.strokes.some((s) => s.id === id));
  if (strokesSel.length) lastStrokeSel = strokesSel;
  const forces = forceNodes();
  const sel = forces.find((n) => selection.includes(n.id));
  const kind = (sel?.kind as ForceKind) ?? 'gravity';
  const own = new Set(KIND_PARAMS[kind] ?? []);
  if (kind === 'lineAttract' || kind === 'followPath' || kind === 'attractShape') own.add('pathStroke');
  if (kind === 'gravity') own.add('overshoot');
  const enabledCount = forces.filter((n) => n.enabled !== false).length;
  return (
    <div>
      <div className="pd-buttons" style={{ alignItems: 'center' }}>
        <Select<ForceKind> value={ui.addKind} options={FORCE_KINDS.map((k) => [k, KIND_LABEL[k]] as [ForceKind, string])} onChange={(v) => ui.set({ addKind: v })} />
        <Btn title="Add at the centre of the active surface (local to a selected group or surface)" onClick={() => addForce(ui.addKind)}>Add</Btn>
        <Btn title="Force tool: click to place, drag a centre to move, Alt+drag for radius" onClick={() => useEditor.getState().setTool('force')}>Place ✺</Btn>
        <Check value={ui.showForces} label="Show" onChange={(v) => { ui.set({ showForces: v }); requestRender(); }} />
      </div>
      {enabledCount > MAX_FORCES ? <p style={{ color: '#e0533d' }}>{enabledCount} forces enabled: only the first {MAX_FORCES} act.</p> : null}
      <div style={{ maxHeight: 180, overflowY: 'auto', margin: '4px 0' }}>
        {forces.map((n) => (
          <div key={n.id} className="pd-row" style={{ cursor: 'pointer', background: n.id === sel?.id ? 'var(--pd-sel, rgba(64,160,255,0.18))' : undefined }}
            onClick={() => useEditor.getState().setSelection([n.id])}>
            <span onClick={(e) => e.stopPropagation()}>
              <input type="checkbox" checked={n.enabled !== false} title="Enabled" onChange={(e) => docStore.execute(setProperty(n.id, 'enabled', e.target.checked, 'Force on/off'))} />
            </span>
            <span>{n.name}{(n.follow as { stroke?: string } | undefined)?.stroke ? ' ⟿' : ''}</span>
            <span className="pd-muted" style={{ fontSize: '0.85em' }}>{scopeLabel(n)}</span>
            <EffectStatusBadge id={n.id} />
            <span onClick={(e) => { e.stopPropagation(); docStore.execute(removeItems([n.id], 'Delete force')); }} title="Delete">✕</span>
          </div>
        ))}
        {!forces.length ? <p className="pd-muted">No forces yet. Pick a type and Add, or use the Force tool.</p> : null}
      </div>
      {sel ? (
        <>
          <Row label="Type">
            <Select value={kind} options={FORCE_KIND_OPTIONS.map((o) => [o.value, o.label] as [string, string])} onChange={(v) => docStore.execute(setProperty(sel.id, 'kind', v, 'Force type'))} />
          </Row>
          <ReachEditor n={sel} lastStrokes={lastStrokeSel} />
          <PropertyList target={sel.id} owner="node:force" groups={['Force']} exclude={['kind']} />
          {kind === 'field' ? <><FieldSelect n={sel} path="field" /><FieldSelect n={sel} path="fieldB" /></> : null}
          <PropertyList target={sel.id} owner="node:force" groups={['Kind']} exclude={ALL_KIND_PARAMS.filter((p) => !own.has(p) || p === 'field' || p === 'fieldB')} />
          {kind === 'lattice' || kind === 'collide' || kind === 'audio' ? <p className="pd-muted">This force type is a placeholder for a later version and does nothing yet.</p> : null}
          <PropertyList target={sel.id} owner="node:force" groups={['Falloff']} exclude={sel.falloff === 'custom' ? [] : ['falloffCurve']} />
          <PropertyList target={sel.id} owner="node:force" groups={['Target', 'Timing']} />
          <div className="pd-group">Active <EffectStatusBadge id={sel.id} /></div>
          <PropertyList target={sel.id} owner="node:force" groups={['Active']} />
          <AffectsEditor key={sel.id} n={sel} />
          <FollowEditor n={sel} />
        </>
      ) : null}
      <FieldsSection lastStrokes={lastStrokeSel} />
    </div>
  );
}

registerPanel({ dynamic: 'forces', id: 'forces', title: 'Forces', area: 'right', order: 70, component: ForcesPanel, workspaces: ['draw', 'edit', 'animate'] });

