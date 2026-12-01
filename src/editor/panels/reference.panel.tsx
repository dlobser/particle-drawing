/** Reference image / video (locked, own opacity, never rendered) and guides. See drawing/reference.ts, overlays.ts. */
import { useRef } from 'react';
import { SETTINGS_ID } from '../../core';
import { useDrawing } from '../drawing/drawingState';
import { loadReferenceFile, referenceOf, setReference } from '../drawing/reference';
import { Check, Row } from '../drawing/ui';
import { useEditor } from '../state/editorStore';
import { editProperty } from '../state/edit';
import { docStore, requestRender } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { registerPanel } from './registry';

function ReferencePanel() {
  useEditor((s) => s.revision);
  const guides = useDrawing((s) => s.guides);
  const setPrefs = useDrawing((s) => s.set);
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = referenceOf(docStore.doc);
  const asset = ref ? docStore.doc.assets.find((a) => a.id === ref.asset) : undefined;
  const setGuide = (patch: Partial<typeof guides>) => {
    setPrefs({ guides: { ...guides, ...patch } });
    requestRender();
  };
  return (
    <div className="pd-props">
      <div className="pd-group">Reference (never rendered)</div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) loadReferenceFile(f).catch((err) => useEditor.setState({ message: String((err as Error).message ?? err) }));
        }}
      />
      <Row label="File">
        <span className="pd-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140, display: 'inline-block' }}>
          {asset?.name ?? 'None'}
        </span>
      </Row>
      <Row label="">
        <button className="pd-btn" onClick={() => fileRef.current?.click()}>
          {ref ? 'Replace…' : 'Load image or video…'}
        </button>{' '}
        {ref ? (
          <button className="pd-btn" onClick={() => setReference(null, null, 'Clear reference')}>
            Clear
          </button>
        ) : null}
      </Row>
      {ref ? (
        <>
          <Row label="Visible">
            <Check value={ref.visible !== false} onChange={(v) => editProperty(SETTINGS_ID, 'reference.visible', v, 'commit', 'Reference visibility')} />
          </Row>
          <Row label="Opacity">
            <NumberField value={ref.opacity ?? 0.5} min={0} max={1} step={0.01} defaultValue={0.5} onChange={(v, ph) => editProperty(SETTINGS_ID, 'reference.opacity', v, ph, 'Reference opacity')} />
          </Row>
          {String(asset?.mime ?? '').startsWith('video/') ? (
            <Row label="Offset">
              <NumberField value={ref.offset ?? 0} step={0.04} unit="s" defaultValue={0} onChange={(v, ph) => editProperty(SETTINGS_ID, 'reference.offset', v, ph, 'Reference offset')} />
            </Row>
          ) : null}
        </>
      ) : null}
      <div className="pd-group">Guides (never rendered)</div>
      <Row label="Grid">
        <Check value={guides.grid} onChange={(v) => setGuide({ grid: v })} />
      </Row>
      {guides.grid ? (
        <Row label="Grid size">
          <NumberField value={guides.gridSize} min={2} max={2000} step={1} unit="px" defaultValue={100} onChange={(v) => setGuide({ gridSize: v })} />
        </Row>
      ) : null}
      <Row label="Safe frames">
        <Check value={guides.safe} onChange={(v) => setGuide({ safe: v })} />
      </Row>
      <Row label="Thirds">
        <Check value={guides.thirds} onChange={(v) => setGuide({ thirds: v })} />
      </Row>
    </div>
  );
}

registerPanel({ id: 'reference', title: 'Reference', area: 'right', order: 60, component: ReferencePanel, workspaces: ['draw', 'edit', 'animate'] });
