/**
 * Fluid panel (spec "forces" > Fluid): add a fluid to the active plane or around the selection, settings
 * (registry rows, keyable ones have key buttons), Run sim with a size estimate, progress and cancel,
 * Clear, stale indicator with Re-run, emitter / wall marking on the selection, field preview, Export as field.
 */
import type { Id, SceneNode } from '../../core';
import { formatBytes, type SimMeta } from '../../engine/fluid/cache';
import { fluidMark, type FluidMark } from '../../engine/fluid/raster';
import { planRun } from '../../engine/fluid/run';
import { Btn, Row, Select } from '../edit/ui';
import { setForceScope } from '../forces/commands';
import { useForcesUi } from '../forces/state';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import {
  activeFluid, addFluidToPlane, addFluidToSelection, cancelFluidSim, clearFluidSim, exportFluidField, fluidNodes, markStrokes, runFluidSim, staleOf,
} from './commands';
import { useFluidUi } from './state';

function RunBox({ node }: { node: SceneNode }) {
  const run = useFluidUi((s) => s.run);
  const last = useFluidUi((s) => s.lastRun);
  const error = useFluidUi((s) => s.error);
  const meta = node.sim as SimMeta | undefined;
  const plan = planRun(docStore.doc, node);
  const stale = staleOf(node);
  const mine = run?.nodeId === node.id;
  return (
    <div>
      <Row label="Grid">{`${plan.simW} x ${plan.simH} solver, ${plan.w} x ${plan.h} cache`}</Row>
      <Row label="Frames">{`${plan.start}-${plan.end}, ${plan.frames.length} stored`}</Row>
      <Row label="Cache size" title="Half floats: velocity + forward + backward map per stored frame (before compression)">{formatBytes(plan.bytes)}</Row>
      {meta ? (
        <Row label="Status">
          {stale !== null ? (
            <span style={{ color: '#ffaa28', fontWeight: 600 }} title="An emitter, wall, domain or setting changed: the old cache is still used until you re-run.">
              Stale from frame {stale}
            </span>
          ) : (
            <span style={{ color: '#5ae6c8' }}>Up to date</span>
          )}
          <span className="pd-muted"> · {meta.backend.toUpperCase()}, {formatBytes(meta.bytes)}</span>
        </Row>
      ) : (
        <Row label="Status"><span className="pd-muted">Not simulated</span></Row>
      )}
      {mine && run ? (
        <div className="pd-row">
          <progress max={run.total} value={run.done} style={{ flex: 1 }} />
          <span className="pd-muted">frame {run.frame}</span>
          <Btn onClick={cancelFluidSim}>Cancel</Btn>
        </div>
      ) : (
        <div className="pd-row" style={{ gap: 4, flexWrap: 'wrap' }}>
          <Btn onClick={() => void runFluidSim(node.id)} disabled={!!run} title={`Simulate frames ${plan.start}-${plan.end} and store ${formatBytes(plan.bytes)}`}>
            {meta ? (stale !== null ? 'Re-run sim' : 'Run sim again') : 'Run sim'}
          </Btn>
          <Btn onClick={() => clearFluidSim(node.id)} disabled={!meta || !!run}>Clear</Btn>
        </div>
      )}
      {last && last.nodeId === node.id && !mine ? (
        <p className="pd-muted" style={{ margin: '2px 0' }}>Last run: {(last.ms / 1000).toFixed(1)} s on {last.backend.toUpperCase()}, {formatBytes(last.bytes)}</p>
      ) : null}
      {error ? <p style={{ color: '#ff6b6b', margin: '2px 0' }}>{error}</p> : null}
    </div>
  );
}

function Marking() {
  const selection = useEditor((s) => s.selection);
  const strokes = docStore.doc.strokes.filter((s) => selection.includes(s.id));
  const ids = strokes.map((s) => s.id);
  const emitters = strokes.filter((s) => fluidMark(s).role === 'emitter');
  const first = emitters[0] ? fluidMark(emitters[0]) : null;
  const counts = { emitter: emitters.length, wall: strokes.filter((s) => fluidMark(s).role === 'wall').length };
  return (
    <div>
      <div className="pd-group">Mark selected strokes</div>
      <div className="pd-row" style={{ gap: 4, flexWrap: 'wrap' }}>
        <Btn onClick={() => markStrokes(ids, 'emitter')} disabled={!ids.length} title="Pushes flow along / sideways / outward from the line">Emitter</Btn>
        <Btn onClick={() => markStrokes(ids, 'wall')} disabled={!ids.length} title="Flow cannot pass through the line (its width)">Wall</Btn>
        <Btn onClick={() => markStrokes(ids, 'none')} disabled={!ids.length} title="Unmarked strokes are carried by the flow">Carried</Btn>
        <span className="pd-muted">{strokes.length ? `${strokes.length} selected · ${counts.emitter} emitter, ${counts.wall} wall` : 'select strokes'}</span>
      </div>
      {first ? (
        <>
          <Row label="Direction">
            <Select<FluidMark['direction']> value={first.direction} options={[['along', 'Along the line'], ['sideways', 'Sideways'], ['outward', 'Outward']]}
              onChange={(v) => markStrokes(emitters.map((s) => s.id), 'emitter', { direction: v })} />
          </Row>
          <Row label="Strength from">
            <Select<FluidMark['source']> value={first.source} options={[['width', 'Width'], ['pressure', 'Pressure'], ['constant', 'Constant']]}
              onChange={(v) => markStrokes(emitters.map((s) => s.id), 'emitter', { source: v })} />
          </Row>
          {emitters.length === 1 ? <PropertyList target={emitters[0].id} owner="stroke" groups={['Fluid']} exclude={['fluid.role', 'fluid.direction', 'fluid.source']} /> : null}
        </>
      ) : null}
    </div>
  );
}

function FluidPanel() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  useFluidUi((s) => s.active);
  const overlay = useFluidUi((s) => s.overlay);
  const ui = useForcesUi();
  const list = fluidNodes();
  const node = activeFluid();
  const previewing = !!node && ui.activeField === node.field && ui.fieldDisplay !== 'off';
  const parent = node?.parent ? docStore.doc.nodes.find((n) => n.id === node.parent) : undefined;
  return (
    <div>
      <div className="pd-row" style={{ gap: 4, flexWrap: 'wrap' }}>
        <Btn onClick={() => addFluidToPlane()} title="Fluid over the project frame on the active plane">Add to plane</Btn>
        <Btn onClick={() => addFluidToSelection()} disabled={!useEditor.getState().selection.length} title="Fluid on the selection's plane, in a padded box around it">Add to selection</Btn>
        <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={overlay} onChange={(e) => useFluidUi.getState().set({ overlay: e.target.checked })} /> Overlay
        </label>
      </div>
      {list.length > 1 && node ? (
        <Row label="Fluid">
          <Select<Id> value={node.id} options={list.map((n) => [n.id, String(n.name ?? n.id)])} onChange={(v) => useFluidUi.getState().set({ active: v })} />
        </Row>
      ) : null}
      <Marking />
      {!node ? <p className="pd-muted">No fluid yet. Add one to the active plane or around selected strokes.</p> : (
        <>
          <div className="pd-group">{String(node.name ?? 'Fluid')}</div>
          <RunBox node={node} />
          <Row label="Reach" title="Like any force: on the plane = strokes on that plane; scene = every stroke">
            <Select<'plane' | 'scene'> value={parent ? 'plane' : 'scene'} options={[['plane', `Strokes on its plane`], ['scene', 'Whole scene']]}
              onChange={(v) => setForceScope(node.id, v === 'plane' ? { kind: 'node', id: String(node.surface) } : { kind: 'global' })} />
          </Row>
          <div className="pd-row" style={{ gap: 4, flexWrap: 'wrap' }}>
            <Btn active={previewing && ui.fieldDisplay === 'arrows'} disabled={!node.sim}
              onClick={() => ui.set({ activeField: (node.field as string) ?? null, fieldDisplay: previewing && ui.fieldDisplay === 'arrows' ? 'off' : 'arrows' })}>Arrows</Btn>
            <Btn active={previewing && ui.fieldDisplay === 'streamlines'} disabled={!node.sim}
              onClick={() => ui.set({ activeField: (node.field as string) ?? null, fieldDisplay: previewing && ui.fieldDisplay === 'streamlines' ? 'off' : 'streamlines' })}>Streamlines</Btn>
            <Btn disabled={!node.sim} onClick={() => exportFluidField(node.id, frame)} title="Save the flow at this frame as a vector field asset">Export frame {frame}</Btn>
            <Btn disabled={!node.sim} onClick={() => exportFluidField(node.id, 'sequence')} title="Save the whole sequence as one per-frame vector field (no sim needed)">Export sequence</Btn>
          </div>
          <PropertyList target={node.id} owner="node:fluid" />
        </>
      )}
    </div>
  );
}

export default FluidPanel;
