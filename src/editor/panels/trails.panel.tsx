/**
 * Feedback trail panel (spec "echo" > Feedback): the active layer's trail. out(f) = layer(f) OVER
 * warp(out(f - 1)) x decay, with zoom / rotate / shift, force-projected warp, blur and a tint per frame.
 * Settings are layer properties (`layer.feedback.*`, core/properties/forceFeedback.props.ts), numbers keyable.
 */
import { useEditor } from '../state/editorStore';
import { activeLayerId, docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { EffectStatusBadge } from '../effects/StatusBadge';

function TrailsPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.activeLayerId);
  const id = activeLayerId();
  const layer = docStore.doc.layers.find((l) => l.id === id);
  if (!layer) return <p className="pd-muted">Pick a layer in the timeline.</p>;
  const on = (layer.feedback as { enabled?: boolean } | undefined)?.enabled === true;
  return (
    <div>
      <p className="pd-muted" style={{ marginTop: 0 }}>
        Layer <b>{layer.name}</b>: each frame shows the layer over a fading, moved copy of the frame before (video feedback).
        {on ? ' Playback steps one frame at a time; a jump re-runs the trail from the range start (plus pre-roll).' : ''}
      </p>
      <PropertyList target={layer.id} owner="layer" groups={['Feedback trail']} exclude={on ? [] : ['decay', 'zoom', 'rotate', 'shiftX', 'shiftY', 'blur', 'tint', 'forceWarp', 'preRoll'].map((p) => `feedback.${p}`)} />
      {on ? <><div className="pd-group">Active <EffectStatusBadge id={layer.id} /></div><PropertyList target={layer.id} owner="layer" groups={['Active']} /></> : null}
    </div>
  );
}

registerPanel({ dynamic: 'feedback', id: 'trails', title: 'Feedback trail', area: 'right', order: 73, component: TrailsPanel, workspaces: ['draw', 'edit', 'animate'] });
