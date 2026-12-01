/** Status strip: zoom, frame, pen pressure, dot count, frame time (spec "Viewport" panel row). */
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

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
      <button className="pd-btn pd-small" onClick={() => useEditor.setState({ playing: !playing })} title="Play / pause">
        {playing ? 'Pause' : 'Play'}
      </button>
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
      <span>Strokes {st.strokes}</span>
      <span>Dots {st.dots.toLocaleString()}</span>
      <span>{st.frameMs.toFixed(1)} ms</span>
      <span className="pd-status-msg">{message}</span>
    </div>
  );
}
