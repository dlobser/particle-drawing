/**
 * Preferences: pen and tablet. Global pressure calibration curve (applied to raw pen pressure before
 * the brush sees it), set by hand or by a short press-soft / press-hard test; palm rejection and
 * two-finger touch navigation. Editor preferences (localStorage), not document data.
 */
import { useRef, useState } from 'react';
import type { Curve1D } from '../../curves/curve1d';
import { calibrationFromTest } from '../drawing/penFilter';
import { useDrawing } from '../drawing/drawingState';
import { Check, Row } from '../drawing/ui';
import { CurveEditor } from '../widgets/CurveEditor';
import { registerPanel } from './registry';

type Phase = 'idle' | 'soft' | 'hard' | 'done';

function PressureTest() {
  const set = useDrawing((s) => s.set);
  const [phase, setPhase] = useState<Phase>('idle');
  const [live, setLive] = useState(0);
  const peaks = useRef({ soft: 0, hard: 0 });
  const prompt: Record<Phase, string> = {
    idle: 'Calibrate: press Start, then stroke the pad below.',
    soft: '1/2: draw a few strokes in the pad pressing as LIGHTLY as you normally would.',
    hard: '2/2: now draw pressing as HARD as you comfortably would.',
    done: 'Calibrated. Soft presses now map to light marks and your hard press reaches full pressure.',
  };
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'pen' || e.buttons === 0) return;
    setLive(e.pressure);
    if (phase === 'soft') peaks.current.soft = Math.max(peaks.current.soft, e.pressure);
    if (phase === 'hard') peaks.current.hard = Math.max(peaks.current.hard, e.pressure);
  };
  return (
    <div style={{ padding: '4px 6px' }}>
      <p className="pd-muted">{prompt[phase]}</p>
      <div
        onPointerMove={onMove}
        style={{ height: 70, border: '1px dashed rgba(128,128,128,0.6)', borderRadius: 4, touchAction: 'none', display: 'flex', alignItems: 'flex-end' }}
        title="Test pad (pen only)"
      >
        <div style={{ height: `${Math.round(live * 100)}%`, width: 8, background: 'var(--pd-accent, #4af)' }} />
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
        {phase === 'idle' || phase === 'done' ? (
          <button className="pd-btn" onClick={() => { peaks.current = { soft: 0, hard: 0 }; setPhase('soft'); }}>Start test</button>
        ) : null}
        {phase === 'soft' ? <button className="pd-btn" disabled={peaks.current.soft <= 0} onClick={() => setPhase('hard')}>Next</button> : null}
        {phase === 'hard' ? (
          <button
            className="pd-btn"
            disabled={peaks.current.hard <= 0}
            onClick={() => {
              set({ pressureCurve: calibrationFromTest(peaks.current.soft, peaks.current.hard) });
              setPhase('done');
            }}
          >
            Finish
          </button>
        ) : null}
        {phase === 'soft' || phase === 'hard' ? <button className="pd-btn" onClick={() => setPhase('idle')}>Cancel</button> : null}
      </div>
    </div>
  );
}

function PenPrefs() {
  const d = useDrawing();
  const curve: Curve1D = d.pressureCurve ?? { keys: [[0, 0], [1, 1]] };
  return (
    <div className="pd-props">
      <div className="pd-group">Pressure calibration (all brushes)</div>
      <CurveEditor value={curve} onChange={(c) => d.set({ pressureCurve: c })} />
      <Row label="">
        <button className="pd-btn" onClick={() => d.set({ pressureCurve: null })}>Reset to linear</button>
      </Row>
      <PressureTest />
      <div className="pd-group">Touch</div>
      <Row label="Palm rejection" title="Ignore touch while a pen is in range and for a moment after">
        <Check value={d.palmRejection} onChange={(v) => d.set({ palmRejection: v })} />
      </Row>
      <Row label="Two-finger navigation" title="Two fingers pan, pinch to zoom, twist to rotate the view">
        <Check value={d.touchGestures} onChange={(v) => d.set({ touchGestures: v })} />
      </Row>
    </div>
  );
}

registerPanel({ id: 'penPrefs', title: 'Pen prefs', area: 'right', order: 95, component: PenPrefs, workspaces: ['draw', 'edit'] });
