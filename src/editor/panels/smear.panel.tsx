/**
 * Smear panel: smear brush settings (J tool), wet brush (wet/push on the normal brush), and the
 * selected smear stroke's settings (registry rows) with Bake / Animate helpers.
 */
import { setKey, type Stroke } from '../../core';
import { Btn, Check, Num, Row, Select } from '../edit/ui';
import { bakeSmearCommand } from '../smear/bake';
import { useSmear } from '../smear/state';
import '../smear/wet';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

export function selectedSmears(): Stroke[] {
  const sel = new Set(useEditor.getState().selection);
  return docStore.doc.strokes.filter((s) => s.kind === 'smear' && sel.has(s.id));
}

/** Key the smear head 0 at the current frame and 1 `frames` later (replays the smudge). */
export function animateSmearHead(frames = 24) {
  const f = useEditor.getState().frame;
  const list = selectedSmears();
  if (!list.length) return;
  docStore.beginGesture('Animate smear');
  for (const s of list) {
    docStore.execute(setKey(s.id, 'reveal.head', f, 0));
    docStore.execute(setKey(s.id, 'reveal.head', f + frames, 1));
  }
  docStore.endGesture();
}

function SmearPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.selection);
  const s = useSmear();
  const smears = selectedSmears();
  return (
    <div className="pd-panel-body" style={{ padding: 6 }}>
      <div className="pd-muted" style={{ marginBottom: 4 }}>Smear brush (J)</div>
      <Row label="Radius" title="0 = half the brush width. With the smear tool active, [ / ] make it smaller / larger."><Num value={s.radius} min={0} unit="px" onChange={(v) => s.set({ radius: v })} /></Row>
      <Row label="Strength"><Num value={s.strength} min={0} max={2} step={0.01} onChange={(v) => s.set({ strength: v })} /></Row>
      <Row label="Drag length"><Num value={s.dragLength} min={0} onChange={(v) => s.set({ dragLength: v })} /></Row>
      <Row label="Pick-up"><Num value={s.pickup} min={0} max={1} step={0.01} onChange={(v) => s.set({ pickup: v })} /></Row>
      <Row label="Run out"><Num value={s.runOut} min={0} step={0.0005} precision={4} onChange={(v) => s.set({ runOut: v })} /></Row>
      <Row label="Pinch"><Num value={s.pinch} min={0} step={0.01} onChange={(v) => s.set({ pinch: v })} /></Row>
      <Row label="Turbulence"><Num value={s.turbulence} min={0} max={1} step={0.01} onChange={(v) => s.set({ turbulence: v })} /></Row>
      <Row label="Falloff">
        <Select value={s.falloff} options={[['smooth', 'Smooth'], ['linear', 'Linear'], ['sharp', 'Sharp'], ['flat', 'Flat']]} onChange={(v) => s.set({ falloff: v })} />
      </Row>
      <Row label="Targets">
        <Select value={s.targets} options={[['layer', 'Current layer'], ['visible', 'All visible'], ['selected', 'Selected only']]} onChange={(v) => s.set({ targets: v })} />
      </Row>
      <Row label="Affects">
        <Select value={s.affects} options={[['both', 'Stroke and particles'], ['stroke', 'Stroke shape'], ['particles', 'Particles only']]} onChange={(v) => s.set({ affects: v })} />
      </Row>
      <Check value={s.pressureRadius} label="Pressure drives radius" onChange={(v) => s.set({ pressureRadius: v })} />
      <div className="pd-muted" style={{ margin: '8px 0 4px' }}>Wet brush (normal brush)</div>
      <Row label="Wet" title="The brush takes on the colour of lines it crosses"><Num value={s.wet} min={0} max={1} step={0.01} onChange={(v) => s.set({ wet: v })} /></Row>
      <Row label="Push" title="Also lays a light smear along the new line"><Num value={s.push} min={0} max={1} step={0.01} onChange={(v) => s.set({ push: v })} /></Row>
      <Row label="Wet radius" title="How far around the new line the wet brush picks up and pushes ink, in units. 0 = half the brush width. Set it larger than the brush to smudge a wide band while drawing a thin line."><Num value={s.wetRadius ?? 0} min={0} max={2000} step={1} onChange={(v) => s.set({ wetRadius: v })} /></Row>
      <div className="pd-buttons" style={{ marginTop: 6 }}>
        <Btn onClick={() => s.reset()}>Reset</Btn>
      </div>
      {smears.length ? (
        <>
          <div className="pd-muted" style={{ margin: '10px 0 4px' }}>Selected smear{smears.length > 1 ? `s (${smears.length})` : ''}</div>
          <div className="pd-buttons">
            <Btn title="Key the head 0 -> 1 over 24 frames from here" onClick={() => animateSmearHead(24)}>Animate head</Btn>
            <Btn title="Write the result as shape keys on the targets and remove the smear" onClick={() => docStore.execute(bakeSmearCommand(docStore.doc, smears.map((k) => k.id), useEditor.getState().frame))}>Bake smear</Btn>
          </div>
          <PropertyList target={smears[0].id} owner="stroke" groups={['Smear', 'Draw-on']} />
        </>
      ) : <div className="pd-muted" style={{ marginTop: 10 }}>Select a smear stroke to edit or bake it.</div>}
    </div>
  );
}

registerPanel({ dynamic: 'smear', id: 'smear', title: 'Smear', area: 'right', order: 36, component: SmearPanel, workspaces: ['draw', 'edit', 'animate'] });
