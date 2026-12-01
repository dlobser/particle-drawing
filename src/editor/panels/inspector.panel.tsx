/** Inspector: registry-driven properties of the selection (one stroke), otherwise project settings and the camera. */
import { SETTINGS_ID } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function InspectorPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const doc = docStore.doc;
  if (selection.length === 1) {
    const s = doc.strokes.find((x) => x.id === selection[0]);
    if (s) {
      return (
        <div>
          <div className="pd-group">Stroke {s.id}</div>
          <PropertyList target={s.id} owner="stroke" />
          <p className="pd-muted">
            {s.curve.count} anchors, {s.raw?.count ?? 0} raw samples, channels: {Object.keys(s.channels).join(', ') || 'none'}
          </p>
        </div>
      );
    }
  }
  if (selection.length === 1) {
    const n = doc.nodes.find((x) => x.id === selection[0]);
    if (n) {
      return (
        <div>
          <div className="pd-group">{n.name || n.type} ({n.type})</div>
          <PropertyList target={n.id} owner="node" />
          <PropertyList target={n.id} owner={`node:${n.type}`} />
          {n.type === 'group' ? <p className="pd-muted">Key Group reveal Head 0 to 1 to draw every stroke of the group on in sequence.</p> : null}
        </div>
      );
    }
  }
  const cam = doc.nodes.find((n) => n.type === 'camera');
  return (
    <div>
      {selection.length > 1 ? <p className="pd-muted">{selection.length} strokes selected.</p> : null}
      <PropertyList target={SETTINGS_ID} owner="settings" />
      {cam ? (
        <>
          <div className="pd-group">{cam.name}</div>
          <PropertyList target={cam.id} owner="node:camera" />
          <PropertyList target={cam.id} owner="node" groups={['Transform']} />
        </>
      ) : null}
    </div>
  );
}

registerPanel({ id: 'inspector', title: 'Inspector', area: 'right', order: 30, component: InspectorPanel });
