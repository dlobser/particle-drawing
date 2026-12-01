/** Export / import section of the Render workspace: project package, SVG, polylines, USD, presets. */
import { useEffect, useState } from 'react';
import { currentLocation, hasFileSystemAccess, onLocationChange } from '../../io/projectFiles';
import { useEditor } from '../state/editorStore';
import { exportPolylines, exportPreset, exportSvgAtFrame, exportUsd, importPreset, importSvgPaths, saveWithPreview } from './exports';

const guard = (fn: () => unknown) => () => {
  void Promise.resolve()
    .then(fn)
    .catch((e) => useEditor.setState({ message: (e as Error)?.message ?? String(e) }));
};

export function ExportPanel() {
  const frame = useEditor((s) => s.frame);
  const [, bump] = useState(0);
  useEffect(() => onLocationChange(() => bump((n) => n + 1)), []);
  const loc = currentLocation();
  return (
    <div className="pd-props">
      <div className="pd-group">Project</div>
      <p className="pd-muted">
        {loc ? `${loc.kind === 'folder' ? 'Folder' : loc.kind === 'file' ? 'File' : 'Downloaded as'} ${loc.name}` : 'Not saved yet (autosave keeps a browser copy).'}
        {hasFileSystemAccess() ? '' : ' This browser saves by download.'}
      </p>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <button className="pd-btn pd-small" onClick={guard(() => saveWithPreview('save'))}>Save</button>
        <button className="pd-btn pd-small" onClick={guard(() => saveWithPreview('saveAs'))}>Save as…</button>
        <button className="pd-btn pd-small" onClick={guard(() => saveWithPreview('version'))}>New version</button>
        <button className="pd-btn pd-small" onClick={guard(() => saveWithPreview('folder'))} disabled={!hasFileSystemAccess()}>Save to folder…</button>
      </div>

      <div className="pd-group">Vector</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <button className="pd-btn pd-small" onClick={guard(() => exportSvgAtFrame(frame))}>SVG (frame {frame})</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportSvgAtFrame(frame, false))}>SVG, no background</button>
        <button className="pd-btn pd-small" onClick={guard(importSvgPaths)}>Import SVG paths…</button>
        <button className="pd-btn pd-small" onClick={guard(exportUsd)}>USD (.usda)</button>
      </div>
      <p className="pd-muted">glTF ribbons: not implemented yet.</p>

      <div className="pd-group">Baked polylines</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <button className="pd-btn pd-small" onClick={guard(() => exportPolylines(false, false))}>JSON (frame)</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPolylines(true, false))}>JSON (all frames)</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPolylines(false, true))}>CSV (frame)</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPolylines(true, true))}>CSV (all frames)</button>
      </div>
      <p className="pd-muted">Blender: tools/blender/import_pdraw.py reads the polylines JSON (Grease Pencil).</p>

      <div className="pd-group">Presets</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <button className="pd-btn pd-small" onClick={guard(() => exportPreset('look'))}>Export Look</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPreset('brush'))}>Export brush</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPreset('field'))}>Export fields</button>
        <button className="pd-btn pd-small" onClick={guard(() => exportPreset('rig'))}>Export rig (selected)</button>
        <button className="pd-btn pd-small" onClick={guard(importPreset)}>Import preset…</button>
      </div>
    </div>
  );
}
