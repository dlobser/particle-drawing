/** Small "on / off: why / fading 40%" badge of an effect at the current frame (Forces, Effects, Fluid, Trails panels). */
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';
import { effectEntries, effectStatus, statusText } from './effects';

const COLOR = { on: '#7ad08a', off: 'var(--pd-muted)', fading: '#ffd060' } as const;

export function EffectStatusBadge({ id }: { id: string }) {
  useEditor((s) => s.frame);
  useEditor((s) => s.revision);
  const e = effectEntries(docStore.doc).find((x) => x.id === id);
  if (!e) return null;
  const st = effectStatus(docStore.doc, currentScene(), e);
  const short = st.state === 'fading' ? `${Math.round(st.factor * 100)}%` : st.state;
  return (
    <span title={`At this frame: ${statusText(st)}`} style={{ fontSize: '0.8em', color: COLOR[st.state], whiteSpace: 'nowrap' }}>
      {short}{st.state !== 'on' && st.why ? <span className="pd-muted"> · {st.why}</span> : null}
    </span>
  );
}
