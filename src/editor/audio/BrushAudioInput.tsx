/**
 * Settings of the brush's Audio input (dynamics grid column "Aud"): which track and signal, and the
 * stretch of sound (seconds) laid along the stroke from its start to its end.
 */
import { AUDIO_SIGNALS, SIGNAL_LABELS, audioTrackList, type BrushAudio } from '../../core/audio';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';

export function BrushAudioInput() {
  const brush = useEditor((s) => s.brush);
  const setBrush = useEditor((s) => s.setBrush);
  const frame = useEditor((s) => s.frame);
  useEditor((s) => s.revision);
  const tracks = audioTrackList(docStore.doc);
  const fps = docStore.doc.settings.fps || 24;
  const a: BrushAudio = brush.audio ?? { track: tracks[0]?.id ?? '', signal: 'level', from: frame / fps, to: frame / fps + 2 };
  const set = (patch: Partial<BrushAudio>) => setBrush({ audio: { ...a, ...patch } });
  if (!tracks.length) return <p className="pd-muted">Import a sound on the Timeline (Audio tab) to use it as a brush input.</p>;
  return (
    <div className="pd-props">
      <div className="pd-group">Audio along the line</div>
      <div className="pd-row">
        <label className="pd-label">Track</label>
        <div className="pd-value">
          <select className="pd-select" value={a.track} onChange={(e) => set({ track: e.target.value })}>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label">Signal</label>
        <div className="pd-value">
          <select className="pd-select" value={a.signal} onChange={(e) => set({ signal: e.target.value })}>
            {AUDIO_SIGNALS.map((s) => (
              <option key={s} value={s}>{SIGNAL_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label" title="Seconds on the timeline at the start of the stroke">From</label>
        <div className="pd-value"><NumberField value={a.from} min={0} step={0.01} unit="s" onChange={(v) => set({ from: v })} /></div>
        <button className="pd-key" title="Use the current frame" onClick={() => set({ from: frame / fps })}>⏵</button>
      </div>
      <div className="pd-row">
        <label className="pd-label" title="Seconds on the timeline at the end of the stroke">To</label>
        <div className="pd-value"><NumberField value={a.to} min={0} step={0.01} unit="s" onChange={(v) => set({ to: v })} /></div>
        <button className="pd-key" title="Use the current frame" onClick={() => set({ to: frame / fps })}>⏵</button>
      </div>
      {!brush.audio ? (
        <div className="pd-row">
          <label className="pd-label" />
          <div className="pd-value"><button className="pd-btn" onClick={() => set({})}>Use this sound</button></div>
          <span className="pd-key-spacer" />
        </div>
      ) : null}
    </div>
  );
}
