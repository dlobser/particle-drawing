/** Brush panel: ink and background colour, width, capture settings and the dynamics grid (spec "brush"). */
import { useState } from 'react';
import { CHANNELS, createCell, DYN_INPUTS, SETTINGS_ID, type DynCell, type DynInput } from '../../core';
import { RESPONSE_PRESETS } from '../../curves/presets';
import { useEditor } from '../state/editorStore';
import { editProperty } from '../state/edit';
import { docStore } from '../state/session';
import { ColorField } from '../widgets/ColorField';
import { CurveEditor } from '../widgets/CurveEditor';
import { NumberField } from '../widgets/NumberField';
import { PenSettings } from '../drawing/PenSettings';
import { BrushAudioInput } from '../audio/BrushAudioInput';
import { BrushShelf } from '../brushlib/LibraryView';
import { registerPanel } from './registry';

const INPUT_ABBR: Record<DynInput, string> = {
  pressure: 'Prs', speed: 'Spd', tilt: 'Tlt', azimuth: 'Azi', direction: 'Dir', twist: 'Twt',
  distance: 'Dst', time: 'Tim', curvature: 'Crv', randomStroke: 'RnS', randomSample: 'Rnd', audio: 'Aud',
};
const GRID_OUTPUTS = ['width', 'opacity', 'scatter', 'profileMix', 'dotSize', 'density', 'jitter', 'hue', 'saturation', 'brightness'];

function Row({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) {
  return (
    <div className="pd-row" title={title}>
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function BrushPanel() {
  const brush = useEditor((s) => s.brush);
  const setBrush = useEditor((s) => s.setBrush);
  const pressure = useEditor((s) => s.status.pressure);
  useEditor((s) => s.revision);
  const [sel, setSel] = useState<{ input: DynInput; output: string } | null>({ input: 'pressure', output: 'width' });
  const bg = docStore.doc.settings.background;

  const cellIndex = (input: DynInput, output: string) => brush.dynamics.findIndex((c) => c.input === input && c.output === output);
  const updateCell = (i: number, patch: Partial<DynCell>) => setBrush({ dynamics: brush.dynamics.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const selIndex = sel ? cellIndex(sel.input, sel.output) : -1;
  const selCell = selIndex >= 0 ? brush.dynamics[selIndex] : null;

  return (
    <div className="pd-props">
      <BrushShelf />
      <div className="pd-group">Colour</div>
      <Row label="Ink">
        <ColorField value={brush.color} onChange={(c) => setBrush({ color: c })} />
      </Row>
      <Row label="Background">
        <ColorField value={bg} alpha={false} onChange={(c, ph) => editProperty(SETTINGS_ID, 'background', c, ph, 'Background colour')} />
      </Row>
      <div className="pd-group">Pen</div>
      <Row label="Width" title="Brush width in units. [ / ] make it smaller / larger (about 10% per press, hold to repeat).">
        <NumberField value={brush.width} min={0.1} max={500} step={0.1} unit="units" defaultValue={10} onChange={(v) => setBrush({ width: v })} />
      </Row>
      <Row label="Opacity">
        <NumberField value={brush.opacity} min={0} max={1} step={0.01} defaultValue={1} onChange={(v) => setBrush({ opacity: v })} />
      </Row>
      <Row label="Mouse pressure">
        <NumberField value={brush.mousePressure} min={0} max={1} step={0.01} defaultValue={0.5} onChange={(v) => setBrush({ mousePressure: v })} />
      </Row>
      <div className="pd-group">Capture</div>
      <Row label="Sample spacing">
        <NumberField value={brush.sampleSpacing} min={0} max={50} step={0.1} unit="px" defaultValue={0} onChange={(v) => setBrush({ sampleSpacing: v })} />
      </Row>
      <Row label="Fit tolerance">
        <NumberField value={brush.fitTolerance} min={0.01} max={50} step={0.01} unit="px" defaultValue={0.5} onChange={(v) => setBrush({ fitTolerance: v })} />
      </Row>
      <Row label="Corner angle">
        <NumberField value={brush.cornerAngle} min={1} max={180} step={1} unit="°" defaultValue={60} onChange={(v) => setBrush({ cornerAngle: v })} />
      </Row>
      <Row label="Keep raw">
        <input type="checkbox" checked={brush.keepRaw} onChange={(e) => setBrush({ keepRaw: e.target.checked })} />
      </Row>
      <Row label="Speed max">
        <NumberField value={brush.speedMax} min={1} max={100000} step={10} unit="u/s" defaultValue={3000} onChange={(v) => setBrush({ speedMax: v })} />
      </Row>
      <PenSettings />

      <div className="pd-group">Dynamics (rows: outputs, columns: inputs)</div>
      <div className="pd-grid-wrap">
        <table className="pd-dyn-grid">
          <thead>
            <tr>
              <th />
              {DYN_INPUTS.map((i) => (
                <th key={i} title={i}>
                  {INPUT_ABBR[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GRID_OUTPUTS.map((out) => (
              <tr key={out}>
                <th className="pd-dyn-out">{CHANNELS.find((c) => c.id === out)?.label ?? out}</th>
                {DYN_INPUTS.map((inp) => {
                  const idx = cellIndex(inp, out);
                  const cell = idx >= 0 ? brush.dynamics[idx] : null;
                  const isSel = sel?.input === inp && sel.output === out;
                  return (
                    <td key={inp}>
                      <button
                        className={`pd-dyn-cell ${cell?.enabled ? 'pd-on' : ''} ${isSel ? 'pd-sel' : ''}`}
                        title={`${inp} → ${out}${cell?.enabled ? ' (on)' : ''}`}
                        onClick={() => {
                          if (!isSel) {
                            setSel({ input: inp, output: out });
                            if (!cell) setBrush({ dynamics: [...brush.dynamics, createCell(inp, out)] });
                            else if (!cell.enabled) updateCell(idx, { enabled: true });
                            return;
                          }
                          if (cell) updateCell(idx, { enabled: !cell.enabled });
                          else setBrush({ dynamics: [...brush.dynamics, createCell(inp, out)] });
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selCell ? (
        <div className="pd-cell-editor">
          <div className="pd-group">
            {selCell.input} → {selCell.output} {selCell.enabled ? '' : '(off)'}
          </div>
          <CurveEditor
            value={selCell.curve}
            presets={RESPONSE_PRESETS}
            marker={selCell.input === 'pressure' ? pressure : null}
            onChange={(curve) => updateCell(selIndex, { curve })}
          />
          {selCell.input === 'audio' ? <BrushAudioInput /> : null}
          <Row label="Min">
            <NumberField value={selCell.min} step={0.01} onChange={(v) => updateCell(selIndex, { min: v })} />
          </Row>
          <Row label="Max">
            <NumberField value={selCell.max} step={0.01} onChange={(v) => updateCell(selIndex, { max: v })} />
          </Row>
          <Row label="Combine">
            <select className="pd-select" value={selCell.mode} onChange={(e) => updateCell(selIndex, { mode: e.target.value as DynCell['mode'] })}>
              {['multiply', 'add', 'min', 'max', 'replace'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Row>
          <Row label="">
            <button className="pd-btn" onClick={() => updateCell(selIndex, { enabled: !selCell.enabled })}>
              {selCell.enabled ? 'Turn off' : 'Turn on'}
            </button>
          </Row>
        </div>
      ) : (
        <p className="pd-muted">Click a cell to connect an input to an output.</p>
      )}
    </div>
  );
}

registerPanel({ id: 'brush', title: 'Brush', area: 'right', order: 10, component: BrushPanel, workspaces: ['draw', 'edit'] });
