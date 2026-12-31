/**
 * Render workspace panel (spec "export"): render settings, where files go (helper / folder / zip,
 * chosen automatically, shown as an indicator), the render queue with progress, time remaining,
 * pause, cancel and re-render of failed frames, and Playblast.
 */
import { useEffect, type ReactNode } from 'react';
import { compView, listComps, type CameraNode } from '../../core';
import { VIDEO_CODECS, type VideoCodec, type VideoQuality } from '../../io/ffmpeg';
import { DEFAULT_NAME_TEMPLATE } from '../../io/naming';
import { projectBaseName } from '../../io/projectFiles';
import { cameraName } from '../../io/render/runner';
import { frameFileName, frameList, outputSize, renderSummary, RESOLUTION_PRESETS, type ImageFormat, type OutputMode, type PassId, type RangeMode, type RenderSettings, type ResolutionMode, type VideoRoute } from '../../io/render/settings';
import { hasFolderApi, pickedFolderName, pickOutputFolder, type SinkKind } from '../../io/render/sinks';
import { canEncodeVideo } from '../../io/render/webcodecs';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { cancelJob, effectiveSink, enqueue, estimateMsPerFrame, pauseJob, playblast, remainingMs, removeFinished, renderCompId, retryFailed, useRenderComp, useRenderQueue, type RenderCompChoice, type RenderJob } from './renderQueue';

function Row({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="pd-row" title={title}>
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function Select<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <select className="pd-select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </select>
  );
}

const fmtTime = (ms: number) => {
  if (!Number.isFinite(ms) || ms <= 0) return '–';
  const s = Math.round(ms / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};

const SINK_TEXT: Record<SinkKind, string> = {
  helper: 'Local helper: frames are written to <project>/renders/<name>/, video with ffmpeg',
  folder: 'Folder: frames are written into a folder you pick (File System Access)',
  zip: 'Zip: frames are collected and downloaded as one .zip at the end',
};

function OutputIndicator() {
  const q = useRenderQueue();
  const kind = effectiveSink();
  const sinks = q.sinks;
  const colour = kind === 'helper' ? '#4caf50' : kind === 'folder' ? '#2196f3' : '#ff9800';
  return (
    <div className="pd-props">
      <div className="pd-row" title={SINK_TEXT[kind]}>
        <label className="pd-label">Files go to</label>
        <div className="pd-value" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: colour, flex: 'none' }} />
          <strong>{kind === 'helper' ? 'local helper' : kind === 'folder' ? `folder${pickedFolderName() ? ` ${pickedFolderName()}` : ''}` : 'zip download'}</strong>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <p className="pd-muted" style={{ margin: '2px 0 4px' }}>
        {sinks?.helper
          ? `Helper at ${sinks.helper.root} — ffmpeg ${sinks.helper.ffmpeg ? 'found' : 'NOT found (video in the browser only)'}`
          : 'No local helper running (npm run helper).'}{' '}
        {hasFolderApi() ? '' : 'This browser cannot write to folders.'}
      </p>
      <div className="pd-buttons">
        <Select<SinkKind | 'auto'>
          value={q.sinkOverride ?? 'auto'}
          options={[['auto', 'Automatic'], ['helper', 'Helper'], ['folder', 'Folder'], ['zip', 'Zip']]}
          onChange={(v) => useRenderQueue.setState({ sinkOverride: v === 'auto' ? null : v })}
        />
        <button className="pd-btn pd-small" onClick={() => void q.refreshSinks()} title="Look for the helper again">Refresh</button>
        {kind === 'folder' ? <button className="pd-btn pd-small" onClick={() => void pickOutputFolder()}>Choose folder…</button> : null}
      </div>
    </div>
  );
}

function JobRow({ j }: { j: RenderJob }) {
  const finished = j.doneFrames.length + Object.keys(j.failed).length;
  const pct = j.frames.length ? Math.round((finished / j.frames.length) * 100) : 0;
  const failed = Object.keys(j.failed).length;
  return (
    <div style={{ padding: '6px 0', borderBottom: '1px solid var(--pd-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
        <span>{j.label}</span>
        <span className="pd-muted">{j.status}</span>
      </div>
      <div style={{ height: 6, margin: '4px 0', background: 'var(--pd-bg)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: failed ? '#e57373' : 'var(--pd-accent)' }} />
      </div>
      <div className="pd-muted" style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
        <span>
          {finished}/{j.frames.length}
          {j.current !== undefined ? ` · frame ${j.current}` : ''}
          {failed ? ` · ${failed} failed` : ''}
        </span>
        <span>{j.status === 'running' ? `${fmtTime(j.msPerFrame)}/frame · ${fmtTime(remainingMs(j))} left` : ''}</span>
      </div>
      {j.note ? <div className="pd-muted" style={{ wordBreak: 'break-all' }}>{j.note}</div> : null}
      {j.warnings.map((w, i) => (
        <div key={i} style={{ color: '#ffb74d' }}>{w}</div>
      ))}
      <div className="pd-buttons" style={{ marginTop: 4 }}>
        {j.status === 'running' || j.status === 'paused' || j.status === 'queued' ? (
          <>
            <button className="pd-btn pd-small" onClick={() => pauseJob(j.id, !j.control.paused)}>{j.control.paused ? 'Resume' : 'Pause'}</button>
            <button className="pd-btn pd-small" onClick={() => cancelJob(j.id)}>Cancel</button>
          </>
        ) : null}
        {failed && j.status !== 'running' ? <button className="pd-btn pd-small" onClick={() => void retryFailed(j.id)}>Re-render failed</button> : null}
      </div>
    </div>
  );
}

export function RenderPanel() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const q = useRenderQueue();
  const s = q.settings;
  const set = (patch: Partial<RenderSettings>) => q.setSettings(patch);
  useEffect(() => {
    if (!q.sinks) void q.refreshSinks();
  }, [q]);
  const doc = docStore.doc;
  const compChoice = useRenderComp((x) => x.choice);
  const comps = listComps(doc);
  const renderComp = renderCompId(doc, compChoice);
  const otherComp = !!renderComp && renderComp !== doc.openComp;
  // size, frames and summary of the comp that renders
  const rdoc = (renderComp && compView(doc, renderComp)) || doc;
  const frames = frameList(s, rdoc, otherComp ? 0 : frame);
  const size = outputSize(s, rdoc);
  const maxTex = getEngine()?.device.limits.maxTextureDimension2D ?? 8192;
  const cams = doc.nodes.filter((n) => n.type === 'camera') as CameraNode[];
  const passes = new Set(s.renderPasses);
  const togglePass = (p: PassId) => {
    const next = new Set(passes);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    set({ renderPasses: [...next] as PassId[] });
  };
  const use = renderSummary(s, rdoc);
  const est = estimateMsPerFrame(s);
  // the shot = the camera cuts (never what a viewport happens to look through)
  const camLabel = s.camera ? `${cams.find((c) => c.id === s.camera)?.name ?? 'camera'} (whole render, ignores cuts)` : `${cameraName(doc, '', frame).replace(/_/g, ' ')} (shot: follows cuts; at this frame)`;
  const example = frameFileName(s, { project: projectBaseName(doc), camera: 'Camera', pass: 'beauty', frame: frames[0] ?? 0 });
  const helperFfmpeg = !!q.sinks?.helper?.ffmpeg && effectiveSink() === 'helper';
  const run = async (one = false) => {
    try {
      await enqueue(one ? { ...s, range: 'current', output: 'frames' } : s);
    } catch (e) {
      useEditor.setState({ message: (e as Error).message });
    }
  };

  return (
    <div className="pd-props">
      <div className="pd-group">This render uses</div>
      <div className="pd-muted" style={{ lineHeight: 1.5, margin: '2px 0 6px' }} title="Accumulation and depth of field are project settings (Quality and Depth panels): the render is the viewport's converged picture through the render camera">
        <div>
          Passes <strong>{use.passes}</strong> (Quality panel){use.enginePasses !== use.passes ? ` × ${use.enginePasses / use.passes} motion-blur sub-frames = ${use.enginePasses}` : ''} · {use.combine}
          {use.combine === 'density' ? (use.compensate ? ', compensated' : ', not compensated') : ''}
          {use.passes <= 1 ? ' — accumulation off: raise Quality > Accumulation passes' : ''}
        </div>
        <div>Depth of field <strong>{use.dof ? 'on' : 'off'}</strong>{use.depth && !use.dof ? ' (depth effects on)' : ''} · Final quality ×{use.quality}{s.density !== 1 ? ` · density ×${s.density}` : ''}</div>
        <div>Camera <strong>{camLabel}</strong> · {use.width}×{use.height}{use.supersample > 1 ? ` (${use.supersample}× supersampled)` : ''}</div>
        <div>About <strong>{est.ms > 0 && est.ms < 1000 ? `${Math.round(est.ms)} ms` : fmtTime(est.ms)}</strong> per frame · {est.measured ? 'from the last render' : 'estimate from the viewport'}</div>
      </div>
      <div className="pd-buttons" style={{ marginBottom: 6 }}>
        <button className="pd-btn" onClick={() => void run(true)} title="Render only the current frame with these settings (a quick check)">Render current frame</button>
      </div>

      <div className="pd-group">Output</div>
      <OutputIndicator />

      <div className="pd-group">Range</div>
      {comps.length > 1 ? (
        <Row label="Comp" title="Which comp to render: its timeline gives the frames (the open comp is what the viewport shows)">
          <Select<RenderCompChoice>
            value={compChoice}
            options={[
              ['open', `Open comp (${comps.find((c) => c.open)?.name ?? '?'})`],
              ['main', `Main comp (${comps.find((c) => c.main)?.name ?? '?'})`],
              ...comps.map((c) => [c.id, c.name] as [RenderCompChoice, string]),
            ]}
            onChange={(choice) => useRenderComp.setState({ choice })}
          />
        </Row>
      ) : null}
      {otherComp ? <p className="pd-muted">Renders "{comps.find((c) => c.id === renderComp)?.name}" (its own size, frames and camera), not the comp open in the viewport.</p> : null}
      <Row label="Frames">
        <Select<RangeMode> value={s.range} options={[['all', 'All'], ['inout', 'In / out marks'], ['custom', 'Custom'], ['current', 'Current frame']]} onChange={(range) => set({ range })} />
      </Row>
      {s.range === 'custom' ? (
        <Row label="From / to">
          <div className="pd-buttons">
            <NumberField integer value={s.customStart} min={0} onChange={(v) => set({ customStart: v })} />
            <NumberField integer value={s.customEnd} min={0} onChange={(v) => set({ customEnd: v })} />
          </div>
        </Row>
      ) : null}
      <Row label="Step">
        <NumberField integer value={s.step} min={1} max={100} onChange={(v) => set({ step: v })} />
      </Row>
      <p className="pd-muted">{frames.length} frame(s){frames.length ? `: ${frames[0]}–${frames[frames.length - 1]}` : ''} at {doc.settings.fps} fps</p>

      <div className="pd-group">Resolution</div>
      <Row label="Size">
        <Select<ResolutionMode> value={s.resolution} options={[['project', `Project ${doc.settings.width}×${doc.settings.height}`], ['preset', 'Preset'], ['percent', 'Percentage'], ['custom', 'Custom']]} onChange={(resolution) => set({ resolution })} />
      </Row>
      {s.resolution === 'preset' ? (
        <Row label="Preset">
          <Select value={s.preset} options={RESOLUTION_PRESETS.map((p) => [p.id, p.label] as [string, string])} onChange={(preset) => set({ preset })} />
        </Row>
      ) : null}
      {s.resolution === 'percent' ? (
        <Row label="Percent">
          <NumberField value={s.percent} min={1} max={800} unit="%" onChange={(v) => set({ percent: v })} />
        </Row>
      ) : null}
      {s.resolution === 'custom' ? (
        <Row label="Width / height">
          <div className="pd-buttons">
            <NumberField integer value={s.customWidth} min={1} max={65536} onChange={(v) => set({ customWidth: v })} />
            <NumberField integer value={s.customHeight} min={1} max={65536} onChange={(v) => set({ customHeight: v })} />
          </div>
        </Row>
      ) : null}
      <p className="pd-muted">
        {size.width}×{size.height}
        {size.width * s.supersample > maxTex || size.height * s.supersample > maxTex ? ` — tiled (GPU limit ${maxTex}px)` : ''}
      </p>

      <div className="pd-group">Format</div>
      <Row label="Image">
        <Select<ImageFormat> value={s.format} options={[['png8', 'PNG 8-bit RGBA'], ['png16', 'PNG 16-bit RGBA'], ['jpg', 'JPG'], ['webp', 'WebP']]} onChange={(format) => set({ format })} />
      </Row>
      {s.format === 'jpg' || s.format === 'webp' ? (
        <Row label="Quality">
          <NumberField value={s.quality} min={0.05} max={1} step={0.01} onChange={(v) => set({ quality: v })} />
        </Row>
      ) : null}
      <Row label="Alpha">
        <Select value={s.alpha} options={[['straight', 'Straight'], ['premultiplied', 'Premultiplied']]} onChange={(alpha) => set({ alpha })} />
      </Row>
      <Row label="Background">
        <label className="pd-muted"><input type="checkbox" checked={s.background} onChange={(e) => set({ background: e.target.checked })} /> render the background colour{s.format === 'jpg' ? ' (JPG always has it)' : ''}</label>
      </Row>

      <div className="pd-group">Quality</div>
      <Row label="Supersampling" title="Renders at N× and averages down (anti-aliasing)">
        <Select value={String(s.supersample)} options={[['1', '1×'], ['2', '2×'], ['3', '3×'], ['4', '4×']]} onChange={(v) => set({ supersample: Number(v) })} />
      </Row>
      <Row label="Dot density ×" title="Multiplies every particle Look's dot count in the render at the same ink (finer grain, same tone). Accumulation passes are set in the Quality panel.">
        <NumberField value={s.density} min={0.1} max={16} step={0.1} onChange={(v) => set({ density: v })} />
      </Row>
      <Row label="Ribbon tess. ×" title="Multiplies ribbon tessellation (smoother curves on large renders)">
        <NumberField value={s.tessellation} min={0.25} max={8} step={0.25} onChange={(v) => set({ tessellation: v })} />
      </Row>
      <Row label="Motion blur">
        <label className="pd-muted"><input type="checkbox" checked={s.motionBlur} onChange={(e) => set({ motionBlur: e.target.checked })} /> sub-frames across the shutter</label>
      </Row>
      {s.motionBlur ? (
        <>
          <Row label="Shutter">
            <NumberField value={s.shutterAngle} min={0} max={360} unit="°" onChange={(v) => set({ shutterAngle: v })} />
          </Row>
          <Row label="Sub-frames">
            <NumberField integer value={s.subframes} min={1} max={64} onChange={(v) => set({ subframes: v })} />
          </Row>
        </>
      ) : null}
      <p className="pd-muted">{use.enginePasses * use.supersample * use.supersample} pass-render(s) per frame (passes{s.motionBlur ? ' × sub-frames' : ''}{use.supersample > 1 ? ' × supersampling²' : ''})</p>

      <div className="pd-group">Passes</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        {([['beauty', 'Beauty'], ['alpha', 'Alpha matte'], ['layers', 'Per layer'], ['depth', 'Depth'], ['strokeId', 'Stroke id']] as [PassId, string][]).map(([p, l]) => (
          <label key={p} className="pd-muted" style={{ marginRight: 8 }}>
            <input type="checkbox" checked={passes.has(p)} onChange={() => togglePass(p)} /> {l}
          </label>
        ))}
      </div>

      <div className="pd-group">Naming</div>
      <Row label="Name" title="Output folder / job name ('' = project name)">
        <input className="pd-text" value={s.name} placeholder={projectBaseName(doc)} onChange={(e) => set({ name: e.target.value })} />
      </Row>
      <Row label="Template">
        <input className="pd-text" value={s.template} onChange={(e) => set({ template: e.target.value || DEFAULT_NAME_TEMPLATE })} />
      </Row>
      <p className="pd-muted" style={{ wordBreak: 'break-all' }}>{example}</p>
      <Row label="Camera">
        <Select value={s.camera} options={[['', 'Shot (follows cuts)'], ...cams.map((c) => [c.id, c.name] as [string, string])]} onChange={(camera) => set({ camera })} />
      </Row>

      <div className="pd-group">Video</div>
      <Row label="Output">
        <Select<OutputMode> value={s.output} options={[['frames', 'Frames only'], ['video', 'Video only'], ['frames+video', 'Frames + video']]} onChange={(output) => set({ output })} />
      </Row>
      {s.output !== 'frames' ? (
        <>
          <Row label="Encoder">
            <Select<VideoRoute> value={s.videoRoute} options={[['auto', 'Automatic'], ['webcodecs', 'Browser (WebCodecs MP4)'], ['ffmpeg', 'ffmpeg (helper)']]} onChange={(videoRoute) => set({ videoRoute })} />
          </Row>
          <Row label="Codec">
            <Select<VideoCodec> value={s.codec} options={VIDEO_CODECS.map((c) => [c.id, c.label] as [VideoCodec, string])} onChange={(codec) => set({ codec })} />
          </Row>
          <Row label="Quality">
            <Select<VideoQuality> value={s.videoQuality} options={[['draft', 'Draft'], ['standard', 'Standard'], ['high', 'High'], ['max', 'Max']]} onChange={(videoQuality) => set({ videoQuality })} />
          </Row>
          <Row label="Audio">
            <label className="pd-muted"><input type="checkbox" checked={s.audio} onChange={(e) => set({ audio: e.target.checked })} /> mix the audio layers</label>
          </Row>
          <p className="pd-muted">
            {helperFfmpeg || s.videoRoute === 'ffmpeg'
              ? `ffmpeg: ${s.codec}${s.codec === 'prores4444' ? ' (keeps alpha: turn the background off)' : ''}.`
              : `Browser encoder: H.264 (VP9/AV1 fallback) MP4; codec choice applies to ffmpeg only.${canEncodeVideo() ? '' : ' This browser has no WebCodecs.'}`}
          </p>
        </>
      ) : null}

      <div className="pd-buttons" style={{ marginTop: 10 }}>
        <button className="pd-btn" onClick={() => void run()} disabled={!frames.length}>Render ({frames.length})</button>
        <button className="pd-btn" onClick={() => void run(true)} title="Render only the current frame">Current frame</button>
        <button className="pd-btn" onClick={() => void playblast().catch((e) => useEditor.setState({ message: (e as Error).message }))} title="Quick viewport-quality MP4 of the range">Playblast</button>
        <button className="pd-btn pd-small" onClick={() => q.resetSettings()}>Defaults</button>
      </div>

      <div className="pd-group">Queue</div>
      {q.jobs.length ? null : <p className="pd-muted">No jobs yet.</p>}
      {q.jobs.map((j) => (
        <JobRow key={j.id} j={j} />
      ))}
      {q.jobs.some((j) => j.status === 'done' || j.status === 'failed' || j.status === 'cancelled') ? (
        <button className="pd-btn pd-small" onClick={removeFinished}>Clear finished</button>
      ) : null}
      {!hasFolderApi() && effectiveSink() === 'folder' ? <p className="pd-muted">No folder access in this browser.</p> : null}
    </div>
  );
}
