/** Tool options for the drawing helpers: eraser, shapes, eyedropper (editor prefs, see drawing/drawingState.ts). */
import type { ComponentType } from 'react';
import { useDrawing } from '../drawing/drawingState';
import { Check, Row, Select } from '../drawing/ui';
import { useEditor } from '../state/editorStore';
import { NumberField } from '../widgets/NumberField';
import { registerPanel } from './registry';

function EraserOptions() {
  const d = useDrawing();
  return (
    <>
      <div className="pd-group">Eraser</div>
      <Row label="Mode">
        <Select value={d.eraserMode} options={[['whole', 'Whole stroke'], ['cut', 'Cut'], ['soft', 'Soft (opacity)']]} onChange={(v) => d.set({ eraserMode: v })} />
      </Row>
      <Row label="Size">
        <NumberField value={d.eraserSize} min={1} max={500} step={1} unit="px" defaultValue={16} onChange={(v) => d.set({ eraserSize: v })} />
      </Row>
      {d.eraserMode === 'soft' ? (
        <>
          <Row label="Strength">
            <NumberField value={d.eraserStrength} min={0} max={1} step={0.01} defaultValue={0.5} onChange={(v) => d.set({ eraserStrength: v })} />
          </Row>
          <Row label="Hardness">
            <NumberField value={d.eraserHardness} min={0} max={1} step={0.01} defaultValue={0.4} onChange={(v) => d.set({ eraserHardness: v })} />
          </Row>
        </>
      ) : null}
      <Row label="Active layer only">
        <Check value={d.eraserActiveLayer} onChange={(v) => d.set({ eraserActiveLayer: v })} />
      </Row>
      <p className="pd-muted">The pen's eraser end erases with these settings while the brush is active.</p>
    </>
  );
}

/** Options section per tool id. */
const toolOptionSections: Record<string, ComponentType> = {
  eraser: EraserOptions,
};

function ToolOptions() {
  const toolId = useEditor((s) => s.toolId);
  const Section = toolOptionSections[toolId] ?? (toolId === 'brush' ? EraserOptions : null);
  return <div className="pd-props">{Section ? <Section /> : <p className="pd-muted">No options for this tool.</p>}</div>;
}

registerPanel({ id: 'toolOptions', title: 'Tool', area: 'right', order: 12, component: ToolOptions, workspaces: ['draw', 'edit'] });
