/** Status strip: zoom, frame, pen pressure, dot count, frame time (spec "Viewport" panel row). */
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { PerfHud } from './PerfHud';
import { PointerKind } from './PointerKind';
import { SimpleModeBadge } from '../simple/SimpleModeBadge';
import { CompBadge } from '../comps/CompBadge';
import { tip } from './tip';

export function StatusStrip() {
  const st = useEditor((s) => s.status);
  const view = useEditor((s) => s.view);
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const message = useEditor((s) => s.message);
  useEditor((s) => s.revision);
  const frames = docStore.doc.settings.frames;
  return (
    <div className="pd-status">
      <button className="pd-btn pd-small" onClick={() => useEditor.setState({ playing: !playing })} title={tip('Play / pause', 'action:view.play')}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <SimpleModeBadge />
      <CompBadge />
      <span>
        Frame{' '}
        <input
          className="pd-frame"
          type="number"
          min={0}
          max={frames - 1}
          value={frame}
          onChange={(e) => useEditor.getState().setFrame(Math.min(frames - 1, Number(e.target.value) || 0))}
        />{' '}
        / {frames}
      </span>
      <span>Zoom {Math.round(view.zoom * 100)}%</span>
      {view.rotation ? <span>Rot {Math.round((view.rotation * 180) / Math.PI)}°</span> : null}
      {view.flip ? <span>Flipped</span> : null}
      <span>Surface Home Plane</span>
      <span>Pressure {st.pressure.toFixed(2)}</span>
      <PointerKind />
      <span>Strokes {st.strokes}</span>
      <span>Dots {st.dots.toLocaleString()}</span>
      <span>{st.frameMs.toFixed(1)} ms</span>
      <EngineStats />
      <PerfHud />
      <span className="pd-status-msg">{message}</span>
    </div>
  );
}

/** Fill cost estimate, GPU time, passes and level of detail of the engine's last frame. */
function EngineStats() {
  const s = getEngine()?.stats;
  if (!s) return null;
  const passes = s.passes ?? 1;
  const lod = s.lod ?? 1;
  return (
    <span title="Fill: estimated dot area / screen area per pass (overdraw is the real cost). GPU: last frame, submit to done.">
      Fill {(s.overdraw ?? 0).toFixed(1)}x · GPU {(s.gpuMs ?? 0).toFixed(1)} ms
      {passes > 1 ? ` · ${passes} passes` : ''}
      {lod < 1 ? ` · LOD ${Math.round(lod * 100)}%` : ''}
    </span>
  );
}
