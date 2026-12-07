/**
 * Effects list (spec "forces" > Global or local): everything that reaches the selected stroke, in
 * evaluation order, with where it comes from (scene, layer, surface, group, stroke). Inherited
 * effects can be switched off at this stroke (`effectsOff`), and the stroke's force target can be
 * overridden.
 */
import type { Id, Stroke } from '../../core';
import { forceScope, forcesForStroke, prepareForces, reachOf, targetOverride, type PreparedForce, type Scope } from '../../engine/forces/prepare';
import { KIND_LABEL } from '../../engine/forces/record';
import { echoStack, type EchoLevel } from '../../engine/modifiers/echo.mod';
import { symmetryStack } from '../../engine/modifiers/symmetry.mod';
import { toggleEffectOff } from '../forces/commands';
import { fluidsForStroke, sceneFluids } from '../../engine/fluid/scene';
import { FluidTag } from '../fluid/tags';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { EffectStatusBadge } from '../effects/StatusBadge';
import { effectEntries } from '../effects/effects';

function sourceName(sc: Scope): string {
  const d = docStore.doc;
  if (sc.kind === 'global') return 'Scene';
  if (sc.kind === 'layer') return `Layer ${d.layers.find((l) => l.id === sc.id)?.name ?? ''}`;
  if (sc.kind === 'stroke') return 'This stroke';
  const n = d.nodes.find((x) => x.id === sc.id);
  return `${sc.kind === 'group' ? 'Group' : 'Surface'} ${n?.name ?? ''}`;
}

function Line(p: { on: boolean; label: string; source: string; detail?: string; status?: string; onToggle?(on: boolean): void }) {
  return (
    <div className="pd-row">
      <span>{p.onToggle ? <input type="checkbox" checked={p.on} title="On for this stroke" onChange={(e) => p.onToggle!(e.target.checked)} /> : '•'}</span>
      <span style={{ opacity: p.on ? 1 : 0.5 }}>{p.label}{p.detail ? <span className="pd-muted"> · {p.detail}</span> : null}</span>
      <span className="pd-muted" style={{ fontSize: '0.85em' }}>{p.source}</span>
      {p.status ? <EffectStatusBadge id={p.status} /> : null}
    </div>
  );
}

function EffectsPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const d = docStore.doc;
  const stroke = d.strokes.find((s) => selection.includes(s.id));
  if (!stroke) return <p className="pd-muted">Select a stroke to see the effects that reach it.</p>;
  const scene = currentScene();
  const es = scene.strokes.find((s) => s.stroke.id === stroke.id);
  const layer = es?.layer ?? d.layers.find((l) => l.drawings.some((dr) => dr.strokes.includes(stroke.id)));
  if (!layer) return null;
  const nodes = (id: Id) => scene.nodes.get(id) ?? d.nodes.find((n) => n.id === id);
  const like = { stroke: es?.stroke ?? stroke, layer, model: (es?.model ?? new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])) as ArrayLike<number> };
  const free = { ...like, stroke: { ...like.stroke, effectsOff: [] } as Stroke };
  const frame = prepareForces(d, scene);
  const ownOff = new Set((stroke.effectsOff as Id[] | undefined) ?? []);
  const sf = forcesForStroke(frame, like, nodes);
  const override = targetOverride(like, nodes);
  const stage = (f: PreparedForce) => {
    const a = sf.strokes.includes(f), b = sf.particles.includes(f);
    return a && b ? 'line + dots' : a ? 'bends the line' : b ? 'moves dots' : 'out of range';
  };
  const forces = frame.forces.filter((f) => reachOf(f, free, nodes));
  const echoes: EchoLevel[] = echoStack({ ...stroke, effectsOff: [] } as Stroke, layer, nodes);
  const sym = symmetryStack(stroke, nodes).filter((e) => e.enabled !== false);
  // forces / fluids switched off, outside their range or faded out here: listed with the reason
  const acting = new Set([...frame.forces.map((f) => f.id), ...sceneFluids(d, scene).map((f) => f.id)]);
  const silent = effectEntries(d).filter((e) => e.kind !== 'feedback' && !acting.has(e.id));
  return (
    <div>
      <div className="pd-group">Line</div>
      {stroke.reveal !== undefined ? <Line on label="Draw-on" source="This stroke" /> : null}
      {(stroke.dash as { enabled?: boolean } | undefined)?.enabled ? <Line on label="Dashes" source="This stroke" /> : null}
      {forces.filter((f) => f.target !== 'particles' || override === 'strokes' || override === 'both').map((f) => (
        <Line key={f.id} status={f.id} on={!ownOff.has(f.id) && reachOf(f, like, nodes)} label={`${f.node.name}`} detail={`${KIND_LABEL[f.kind]}, ${stage(f)}`}
          source={sourceName(forceScope(f.node, nodes))} onToggle={(on) => toggleEffectOff(stroke.id, f.id, !on)} />
      ))}
      <div className="pd-group">Copies</div>
      {echoes.map((l) => (
        <Line key={l.ownerId} on={!ownOff.has(`echo:${l.ownerId}`)} label={`Echo x${l.settings.count}`} detail={`${l.settings.timeOffset} fr, ${l.settings.forceSteps} force steps`}
          source={l.ownerKind === 'stroke' ? 'This stroke' : sourceName({ kind: l.ownerKind, id: l.ownerId })}
          onToggle={l.ownerKind === 'stroke' ? undefined : (on) => toggleEffectOff(stroke.id, `echo:${l.ownerId}`, !on)} />
      ))}
      {sym.map((e, i) => <Line key={i} on label={`Symmetry ${e.type}`} source={(stroke.symmetry as unknown[] | undefined)?.includes(e) ? 'This stroke' : 'Group'} />)}
      {!echoes.length && !sym.length ? <p className="pd-muted">No copies.</p> : null}
      <div className="pd-group">Dots</div>
      {forces.filter((f) => f.target !== 'strokes').map((f) => (
        <Line key={f.id} status={f.id} on={!ownOff.has(f.id) && sf.particles.includes(f)} label={f.node.name} detail={stage(f)} source={sourceName(forceScope(f.node, nodes))}
          onToggle={(on) => toggleEffectOff(stroke.id, f.id, !on)} />
      ))}
      <div className="pd-group">Fluid <FluidTag stroke={stroke} /></div>
      {fluidsForStroke(d, scene, free, stroke.id).map((h) => (
        <Line key={h.fluid.id} status={h.fluid.id} on={!ownOff.has(h.fluid.id)} label={String(h.fluid.node.name ?? 'Fluid')} detail={h.strokes && h.particles ? 'line + dots' : h.strokes ? 'bends the line' : 'moves dots'}
          source={sourceName(h.fluid.scope)} onToggle={(on) => toggleEffectOff(stroke.id, h.fluid.id, !on)} />
      ))}
      {silent.length ? <div className="pd-group">Not acting at this frame</div> : null}
      {silent.map((e) => <Line key={e.id} status={e.id} on={false} label={e.name} source={e.attached} />)}
      <PropertyList target={stroke.id} owner="stroke" groups={['Forces']} />
    </div>
  );
}

registerPanel({ dynamic: 'effects', id: 'effects', title: 'Effects', area: 'right', order: 71, component: EffectsPanel, workspaces: ['draw', 'edit', 'animate'] });
