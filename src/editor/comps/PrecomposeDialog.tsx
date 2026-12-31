/**
 * Precompose dialog (Comp > Precompose selected layers, Ctrl+Shift+C): name the new comp, choose whether its
 * clip lives in this scene or is rendered separately, and see the few things that will not come along (only the
 * ones that apply to these layers: comps/ops.ts precomposeNotes). One undo step.
 */
import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { uniqueCompName, type ClipMode, type Id } from '../../core';
import '../keys/keys.css';
import { docStore } from '../state/session';
import { layersToPrecompose, note, precomposeLayers, precomposeNotes } from './ops';
import './comps.css';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function Dialog({ layerIds, onClose }: { layerIds: Id[]; onClose(): void }) {
  const d = docStore.doc;
  const layers = d.layers.filter((l) => layerIds.includes(l.id));
  const [name, setName] = useState(() => uniqueCompName(d, layers.length === 1 ? `${layers[0].name} comp` : 'Precomp'));
  const [mode, setMode] = useState<ClipMode>('scene');
  const notes = precomposeNotes(d, layerIds);
  const ok = () => {
    onClose();
    precomposeLayers(layerIds, name, mode);
  };
  return (
    <div
      className="pd-modal-back"
      style={{ justifyContent: 'center' }}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        if (e.key === 'Enter') ok();
      }}
    >
      <div className="pd-modal pdc-dialog">
        <h3>
          Precompose <span className="pd-muted">{layers.length} layer{layers.length === 1 ? '' : 's'}: {layers.map((l) => l.name).join(', ')}</span>
        </h3>
        <label>
          <span>Name</span>
          <input className="pd-text" autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <label>
          <span>Draw it</span>
          <select className="pd-select" value={mode} onChange={(e) => setMode(e.target.value as ClipMode)}>
            <option value="scene">In this scene (strokes join this camera and 3D scene)</option>
            <option value="render">Rendered separately (through its own camera, as a picture)</option>
          </select>
        </label>
        <p className="pd-muted" style={{ margin: '6px 0 0' }}>The layers move into the new comp; one clip of it takes their place at the same time and spot.</p>
        {notes.length ? (
          <ul className="pdc-notes">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
        <div className="pd-modal-buttons">
          <button className="pd-btn" onClick={onClose}>Cancel</button>
          <button className="pd-btn pd-primary" onClick={ok}>Precompose</button>
        </div>
      </div>
    </div>
  );
}

/** Open the dialog for the selected layers (or the given ones). */
export function openPrecompose(layerIds: Id[] = layersToPrecompose()): void {
  if (!layerIds.length) return note('Select layers to precompose (in the timeline or the outliner)');
  closePrecompose();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<Dialog layerIds={layerIds} onClose={closePrecompose} />);
}

export function closePrecompose(): void {
  const r = root, h = host;
  root = null;
  host = null;
  if (r)
    setTimeout(() => {
      r.unmount();
      h?.remove();
    });
}
