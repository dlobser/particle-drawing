/**
 * Depth panel (spec "depth"): depth ramp, fog, depth colour, width/density, particle focus (depth of
 * field), vignette and focus sphere (project settings, keyable), plus the active Look's and layer's
 * opt-outs. Values live in settings.depth.* (core/properties/depthfx.props.ts).
 */
import { SETTINGS_ID } from '../../core';
import { useEditor } from '../state/editorStore';
import { activeLook, docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { Btn } from '../edit/ui';
import { saveDepthImage } from '../actions/depthfx.actions';

function DepthPanel() {
  useEditor((s) => s.revision);
  const look = activeLook();
  const layerId = useEditor((s) => s.activeLayerId) as string | undefined;
  const layer = docStore.doc.layers.find((l) => l.id === layerId) ?? docStore.doc.layers[0];
  return (
    <div className="pd-panel-body" style={{ padding: 6 }}>
      <PropertyList target={SETTINGS_ID} owner="settings" groups={['Depth ramp', 'Fog', 'Depth colour', 'Depth width / density', 'Particle focus', 'Vignette / looseness']} />
      {look ? (
        <>
          <div className="pd-muted" style={{ marginTop: 8 }}>Look: {look.name}</div>
          <PropertyList target={look.id} owner="look" groups={['Depth']} />
        </>
      ) : null}
      {layer ? (
        <>
          <div className="pd-muted" style={{ marginTop: 8 }}>Layer: {layer.name}</div>
          <PropertyList target={layer.id} owner="layer" groups={['Depth']} />
        </>
      ) : null}
      <div className="pd-buttons" style={{ marginTop: 8 }}>
        <Btn title="Render this frame's linear depth (near..far ramp) as a PNG" onClick={() => void saveDepthImage()}>Save depth image</Btn>
      </div>
    </div>
  );
}

registerPanel({ dynamic: 'depth', id: 'depth', title: 'Depth', area: 'right', order: 62, component: DepthPanel, workspaces: ['draw', 'edit', 'animate', 'render'] });
