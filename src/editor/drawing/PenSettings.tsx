/** Stabiliser and pressure smoothing rows for the brush panel (drawing prefs, see penFilter.ts). */
import { isStrokeSoundOn } from '../../core/sound/model';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { useDrawing } from './drawingState';
import { Check, Row, Select } from './ui';

export function PenSettings() {
  const d = useDrawing();
  useEditor((s) => s.revision); // the stroke sound row follows the project setting
  const strokeSound = isStrokeSoundOn(docStore.doc.settings);
  return (
    <>
      <div className="pd-group">Stabiliser</div>
      <Row label="Stabiliser">
        <Select value={d.stabiliser} options={[['off', 'Off'], ['light', 'Light'], ['heavy', 'Heavy'], ['pullString', 'Pull string']]} onChange={(v) => d.set({ stabiliser: v })} />
      </Row>
      {d.stabiliser === 'pullString' ? (
        <Row label="String length">
          <NumberField value={d.stringLength} min={1} max={400} step={1} unit="px" defaultValue={30} onChange={(v) => d.set({ stringLength: v })} />
        </Row>
      ) : null}
      <Row label="Pressure smoothing">
        <NumberField value={d.pressureSmoothing} min={0} max={1} step={0.01} defaultValue={0} onChange={(v) => d.set({ pressureSmoothing: v })} />
      </Row>
      <Row label="Predicted tip" title="Draw the browser's predicted pen positions ahead of the stroke (replaced by real data)">
        <Check value={d.predictedTip} onChange={(v) => d.set({ predictedTip: v })} />
      </Row>
      <Row label="Fit in a worker" title="Pen-up curve and channel fitting in a Web Worker (main thread fallback)">
        <Check value={d.fitInWorker} onChange={(v) => d.set({ fitInWorker: v })} />
      </Row>
      {strokeSound ? (
        <Row label="Sound while drawing" title="Play the brush Look's sound style while the pen is down (stroke sound)">
          <Check value={d.drawingSound} onChange={(v) => d.set({ drawingSound: v })} />
        </Row>
      ) : null}
    </>
  );
}
