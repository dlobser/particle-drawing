/**
 * Cameras panel (spec "cameras"): render camera padlock, projection, focal length + sensor, clips;
 * resolution gate and overscan; multiple render cameras with cut markers; work camera projection,
 * quick views and bookmarks; viewport layout; rig presets and bake.
 */
import type { CameraNode } from '../../core';
import { quickView, cameraCuts, type QuickView } from '../../engine/scene/cameras';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { lookedCamera, lookThroughCamera, targetPane } from '../viewport3d/lookThrough';
import { addRenderCamera, addRig, bakeRig, setCameraCut } from '../viewport3d/sceneCommands';
import { useView3d, type ViewLayout } from '../viewport3d/view3dStore';
import { NumberField } from '../widgets/NumberField';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pd-row">
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function CamerasPanel() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const v3 = useView3d();
  const doc = docStore.doc;
  const cams = doc.nodes.filter((n) => n.type === 'camera') as CameraNode[];
  const active = currentScene().camera?.node;
  // camera the view under the cursor looks through (its row is highlighted)
  const lookPane = targetPane();
  useView3d((s) => s.look);
  const viewed = lookedCamera(lookPane);
  const cuts = cameraCuts(doc.settings);
  const set = (patch: Partial<typeof v3>) => {
    useView3d.setState(patch);
    requestRender();
  };

  return (
    <div className="pd-props">
      <div className="pd-group">Viewport</div>
      <div className="pd-buttons">
        {(['render', 'split', 'work'] as ViewLayout[]).map((l) => (
          <button key={l} className={`pd-btn pd-small ${v3.layout === l ? 'pd-ws-active' : ''}`} onClick={() => set({ layout: l, maximised: null })}>{l}</button>
        ))}
        <button className="pd-btn pd-small" onClick={() => set({ splitDir: v3.splitDir === 'row' ? 'column' : 'row' })}>{v3.splitDir === 'row' ? 'side by side' : 'stacked'}</button>
      </div>
      <p className="pd-muted">Each view picks its camera in its header (Shot follows the cuts). ▶ = the shot's camera at this frame. Tap Space over a view to maximise it. Alt+LMB orbit, Alt+MMB pan, Alt+RMB / wheel dolly (work view; render view only when unlocked).</p>

      <div className="pd-group">Render camera {active ? `: ${active.name}` : ''}</div>
      <Row label="Padlock">
        <button className={`pd-btn ${v3.renderCamUnlocked ? 'pd-vbtn-alert' : ''}`} onClick={() => set({ renderCamUnlocked: !v3.renderCamUnlocked })}>
          {v3.renderCamUnlocked ? '🔓 Unlocked (click to lock)' : '🔒 Locked'}
        </button>
      </Row>
      <Row label="Auto relock">
        <label className="pd-muted" title="Lock the render camera again after this many seconds without camera edits">
          <input type="checkbox" checked={v3.autoRelock} onChange={(e) => set({ autoRelock: e.target.checked })} /> after{' '}
          <input className="pd-num-small" type="number" min={5} value={v3.autoRelockSeconds} onChange={(e) => set({ autoRelockSeconds: Math.max(5, Number(e.target.value) || 30) })} /> s idle
        </label>
      </Row>
      <Row label="Gate">
        <label className="pd-muted"><input type="checkbox" checked={v3.gate} onChange={(e) => set({ gate: e.target.checked })} /> dim outside the frame</label>
      </Row>
      <Row label="Overscan">
        <NumberField value={v3.overscan} min={0} max={1} step={0.01} onChange={(v) => set({ overscan: v })} />
      </Row>
      {active ? (
        <>
          <PropertyList target={active.id} owner="node:camera" />
        </>
      ) : null}

      <div className="pd-group">Cameras and cuts</div>
      {cams.map((c) => (
        <div key={c.id} className="pd-row" style={c.id === viewed ? { background: 'rgba(58,142,230,0.25)', borderRadius: 3 } : undefined} title={c.id === viewed ? `The ${lookPane} view looks through this camera` : undefined}>
          <label className="pd-label">{c.id === active?.id ? '▶ ' : ''}{c.name}</label>
          <div className="pd-buttons">
            <button className={`pd-btn pd-small ${c.id === viewed ? 'pd-ws-active' : ''}`} onClick={() => lookThroughCamera(c.id, lookPane)} title="Look through this camera in the view under the cursor (view only: no cut, no undo step)">👁 Look</button>
            <button className="pd-btn pd-small" onClick={() => setCameraCut(frame, c.id)} title="Cut to this camera at the current frame">Cut here</button>
            <button className="pd-btn pd-small" onClick={() => useEditor.getState().setSelection([c.id])}>Select</button>
          </div>
          <span className="pd-key-spacer" />
        </div>
      ))}
      <div className="pd-buttons">
        <button className="pd-btn pd-small" onClick={() => addRenderCamera()}>+ Camera</button>
      </div>
      {cuts.length ? (
        <ul className="pd-muted" style={{ margin: '4px 0', paddingLeft: 16 }}>
          {cuts.map((c) => (
            <li key={`${c.t}-${c.camera}`}>
              frame {c.t}: {cams.find((x) => x.id === c.camera)?.name ?? '?'}{' '}
              <button className="pd-key" title="Remove cut" onClick={() => setCameraCut(c.t, null)}>✕</button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="pd-group">Rigs</div>
      <div className="pd-buttons">
        <button className="pd-btn pd-small" onClick={() => addRig('orbit')}>Orbit</button>
        <button className="pd-btn pd-small" onClick={() => addRig('crane')}>Crane</button>
        <button className="pd-btn pd-small" onClick={() => addRig('dolly')}>Dolly + look-at</button>
        <button className="pd-btn pd-small" onClick={() => addRig('handheld')}>Handheld</button>
        <button className="pd-btn pd-small" disabled={!active} onClick={() => active && bakeRig(active.id)}>Bake to keys</button>
      </div>

      <div className="pd-group">Work camera</div>
      <Row label="Projection">
        <select className="pd-select" value={v3.work.projection} onChange={(e) => set({ work: { ...v3.work, projection: e.target.value as 'perspective' | 'orthographic' } })}>
          <option value="perspective">Perspective</option>
          <option value="orthographic">Orthographic</option>
        </select>
      </Row>
      <Row label="Field of view">
        <NumberField value={(v3.work.fovY * 180) / Math.PI} min={5} max={150} step={1} unit="deg" onChange={(v) => set({ work: { ...v3.work, fovY: (v * Math.PI) / 180 } })} />
      </Row>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        {(['front', 'back', 'left', 'right', 'top', 'bottom'] as QuickView[]).map((q) => (
          <button key={q} className="pd-btn pd-small" onClick={() => set({ work: quickView(v3.work, q) })}>{q}</button>
        ))}
      </div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginTop: 4 }}>
        <button className="pd-btn pd-small" onClick={() => set({ bookmarks: [...v3.bookmarks, { name: `View ${v3.bookmarks.length + 1}`, orbit: v3.work }] })}>+ Bookmark</button>
        {v3.bookmarks.map((b, i) => (
          <span key={i} className="pd-buttons">
            <button className="pd-btn pd-small" onClick={() => set({ work: b.orbit })}>{b.name}</button>
            <button className="pd-key" title="Delete bookmark" onClick={() => set({ bookmarks: v3.bookmarks.filter((_, j) => j !== i) })}>✕</button>
          </span>
        ))}
      </div>
    </div>
  );
}

registerPanel({ id: 'cameras', title: 'Cameras', area: 'right', order: 37, component: CamerasPanel });
