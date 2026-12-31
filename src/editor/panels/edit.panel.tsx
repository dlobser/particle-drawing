/**
 * Edit panel: selection level, manipulator mode, soft selection, curve type (Bezier / NURBS degree,
 * edit-point mode), point operations and the Resample tool (live preview, Apply / Cancel = one undo).
 */
import { useEffect } from 'react';
import { findById, type Stroke } from '../../core';
import { isNurbsCurve } from '../../curves/nurbsStroke';
import {
  convertSelected, cutAtSelection, everyNth, growPoints, insertPoints, invertPoints, joinSelected, resampleApply,
  resampleBegin, resampleCancel, resampleUpdate, reverseSelected, selectAllPoints, selectedStrokes, setClosedSelected,
  setTypeSelected, shrinkPoints, deleteSelectedPoints,
} from '../edit/editActions';
import { useEditState } from '../edit/editState';
import { pointCount, type ResampleMode } from '../edit/ops';
import { Btn, Check, Num, Row, Select } from '../edit/ui';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { CurveEditor } from '../widgets/CurveEditor';
import { ShapeKeysSection } from '../shapekeys/ShapeKeysSection';
import { registerPanel } from './registry';
import { tip } from '../shell/tip';

const MODES: [ResampleMode, string][] = [
  ['reduce', 'Reduce'], ['smooth', 'Smooth'], ['even', 'Even'], ['adaptive', 'Adaptive'], ['time', 'By time'], ['restore', 'Restore raw'],
];

function ResampleSection() {
  const r = useEditState((s) => s.resample);
  const p = r.params;
  const set = (patch: Partial<typeof p>) => resampleUpdate({ ...p, ...patch });
  const results = Object.values(r.results);
  const pts = results.reduce((a, o) => a + o.count, 0);
  const err = results.reduce((a, o) => Math.max(a, o.maxError), 0);
  const before = Object.values(r.originals).reduce((a, s) => a + pointCount(s), 0);
  // leaving the panel or changing selection mid-preview cancels it
  useEffect(() => () => resampleCancel(), []);
  return (
    <div>
      <div className="pd-group">Resample</div>
      <Row label="Mode">
        <Select value={p.mode} options={MODES} onChange={(m) => set({ mode: m })} />
      </Row>
      {p.mode === 'reduce' ? (
        <Row label="Reduce" title="0 = every raw point, 1 = very few points (Schneider refit with growing tolerance)">
          <Num value={p.amount} min={0} max={1} step={0.01} precision={2} onChange={(v) => set({ amount: Math.min(1, Math.max(0, v)) })} />
        </Row>
      ) : null}
      {p.mode === 'reduce' ? (
        <Row label="Corner angle">
          <Num value={p.cornerAngle} min={1} max={180} unit="°" onChange={(v) => set({ cornerAngle: v })} />
        </Row>
      ) : null}
      {p.mode === 'smooth' ? (
        <>
          <Row label="Strength">
            <Num value={p.strength} min={0} max={1} step={0.01} precision={2} onChange={(v) => set({ strength: v })} />
          </Row>
          <Row label="Iterations">
            <Num value={p.iterations} min={1} max={50} integer onChange={(v) => set({ iterations: Math.round(v) })} />
          </Row>
          <Row label="">
            <Check value={p.pinEnds} label="Pin ends" onChange={(v) => set({ pinEnds: v })} />
          </Row>
        </>
      ) : null}
      {p.mode === 'even' || p.mode === 'adaptive' ? (
        <Row label="Points" title="0 keeps the current count">
          <Num value={p.count} min={0} max={4096} integer onChange={(v) => set({ count: Math.round(v) })} />
        </Row>
      ) : null}
      {p.mode === 'even' ? (
        <Row label="Spacing" title="Units between points; overrides the count when above 0">
          <Num value={p.spacing} min={0} unit="u" onChange={(v) => set({ spacing: v })} />
        </Row>
      ) : null}
      {p.mode === 'time' ? (
        <Row label="Every">
          <Num value={p.intervalMs} min={1} max={2000} unit="ms" onChange={(v) => set({ intervalMs: v })} />
        </Row>
      ) : null}
      {r.active ? (
        <p className="pd-muted">
          {before} → <b>{pts}</b> points · max deviation <b>{err.toFixed(2)}</b> u
        </p>
      ) : null}
      <div className="pd-buttons">
        {!r.active ? (
          <Btn onClick={resampleBegin} disabled={!selectedStrokes().length}>Preview</Btn>
        ) : (
          <>
            <Btn onClick={resampleApply}>Apply</Btn>
            <Btn onClick={resampleCancel}>Cancel</Btn>
          </>
        )}
      </div>
      <p className="pd-muted">Channel curves live on arc length and are kept. Restore uses the raw recording.</p>
    </div>
  );
}

function EditPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.selection);
  const es = useEditState();
  const strokes = selectedStrokes();
  const first = strokes[0] ? findById<Stroke>(docStore.doc, strokes[0].id) : undefined;
  const isNurbs = first ? isNurbsCurve(first.curve) : false;
  const selPts = Object.values(es.points).reduce((a, b) => a + b.length, 0);
  const tool = useEditor((s) => s.toolId);
  return (
    <div>
      {tool !== 'edit' ? (
        <p className="pd-muted">
          <Btn onClick={() => useEditor.getState().setTool('edit')}>Use the Edit tool (A)</Btn>
        </p>
      ) : null}
      <Row label="Level">
        <span className="pd-buttons">
          <Btn active={es.level === 'stroke'} onClick={() => es.setLevel('stroke')}>Strokes</Btn>
          <Btn active={es.level === 'point'} onClick={() => es.setLevel('point')} title="F8 toggles">Points</Btn>
        </span>
      </Row>
      <Row label="Manipulator">
        <Select
          value={es.transformMode}
          options={[['move', 'Move (W)'], ['rotate', 'Rotate (E)'], ['scale', 'Scale (R)'], ['universal', 'Universal (Y)']]}
          onChange={(m) => {
            es.patch({ transformMode: m });
            requestRender();
          }}
        />
      </Row>
      <Row label="Pivot">
        <span className="pd-buttons">
          <span className="pd-muted">{es.pivot ? 'custom (D + click)' : 'selection centre'}</span>
          {es.pivot ? <Btn onClick={() => es.patch({ pivot: null })}>Reset</Btn> : null}
        </span>
      </Row>
      <Row label="Marquee">
        <Select value={es.marquee} options={[['box', 'Box'], ['lasso', 'Lasso']]} onChange={(m) => es.patch({ marquee: m })} />
      </Row>
      <p className="pd-muted">
        {strokes.length} stroke{strokes.length === 1 ? '' : 's'}
        {es.level === 'point' ? `, ${selPts} point${selPts === 1 ? '' : 's'}` : ''}
      </p>

      <div className="pd-group">Soft selection (Shift+B)</div>
      <Row label="">
        <Check value={es.soft.enabled} label="On" onChange={(v) => es.patch({ soft: { ...es.soft, enabled: v } })} />
        <Select value={es.soft.mode} options={[['along', 'Along stroke'], ['space', 'In space']]} onChange={(m) => es.patch({ soft: { ...es.soft, mode: m } })} />
      </Row>
      <Row label="Radius">
        <Num value={es.soft.radius} min={0} unit="u" onChange={(v) => es.patch({ soft: { ...es.soft, radius: Math.max(0, v) } })} />
      </Row>
      {es.soft.enabled ? (
        <CurveEditor value={es.soft.falloff} height={80} label="Falloff" onChange={(c) => es.patch({ soft: { ...es.soft, falloff: c } })} />
      ) : null}

      <div className="pd-group">Curve type</div>
      <Row label="Type">
        <span className="pd-buttons">
          <Btn active={!isNurbs && !!first} disabled={!first} onClick={() => convertSelected('bezier')}>Bezier</Btn>
          <Btn active={isNurbs} disabled={!first} onClick={() => convertSelected('nurbs')} title="Exact conversion">NURBS</Btn>
          <Btn disabled={!first} onClick={() => convertSelected('nurbsSmooth')} title="Refit to a smooth NURBS with fewer controls">Smooth NURBS</Btn>
        </span>
      </Row>
      {isNurbs && first?.curve.nurbs ? (
        <>
          <Row label="Degree">
            <Select
              value={String(first.curve.nurbs.degree) as '1' | '2' | '3' | '5'}
              options={[['1', '1 (linear)'], ['2', '2'], ['3', '3 (cubic)'], ['5', '5']]}
              onChange={(d) => convertSelected('nurbs', Number(d))}
            />
          </Row>
          <Row label="">
            <Check value={es.editPointMode} label="Edit-point mode (drag the line)" onChange={(v) => es.patch({ editPointMode: v })} />
          </Row>
        </>
      ) : null}
      {!isNurbs ? (
        <Row label="Handles">
          <span className="pd-buttons">
            <Check value={es.showHandles} label="Show" onChange={(v) => es.patch({ showHandles: v })} />
            <Btn onClick={() => setTypeSelected('smooth')} title="Rejoin">Smooth</Btn>
            <Btn onClick={() => setTypeSelected('symmetric')}>Symmetric</Btn>
            <Btn onClick={() => setTypeSelected('corner')} title="Break">Corner</Btn>
          </span>
        </Row>
      ) : null}

      <div className="pd-group">Points</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <Btn title={tip('Select all points', 'action:points.selectAll')} onClick={selectAllPoints}>All</Btn>
        <Btn title={tip('Grow point selection', 'action:points.grow')} onClick={growPoints}>Grow</Btn>
        <Btn title={tip('Shrink point selection', 'action:points.shrink')} onClick={shrinkPoints}>Shrink</Btn>
        <Btn title={tip('Invert point selection', 'action:points.invert')} onClick={invertPoints}>Invert</Btn>
        <Btn onClick={() => everyNth(2)}>Every 2nd</Btn>
        <Btn onClick={() => everyNth(3)}>Every 3rd</Btn>
      </div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginTop: 4 }}>
        <Btn title={tip('Insert point', 'action:stroke.insertPoint')} onClick={insertPoints}>Insert</Btn>
        <Btn title={tip('Delete points', 'action:points.delete')} onClick={() => void deleteSelectedPoints()}>Delete</Btn>
        <Btn onClick={cutAtSelection}>Cut</Btn>
        <Btn title={tip('Join strokes', 'action:stroke.join')} onClick={joinSelected}>Join</Btn>
        <Btn onClick={() => setClosedSelected(true)}>Close</Btn>
        <Btn onClick={() => setClosedSelected(false)}>Open</Btn>
        <Btn onClick={reverseSelected}>Reverse</Btn>
      </div>

      <ShapeKeysSection />

      <ResampleSection />
    </div>
  );
}

registerPanel({ id: 'edit', title: 'Edit', area: 'right', order: 35, component: EditPanel, workspaces: ['draw', 'edit'] });
