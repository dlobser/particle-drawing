/**
 * Audio tab of the Timeline (spec "frames" > Audio on the timeline): tracks with clips drawn as
 * waveforms on the shared time view (same zoom / scroll / playhead as the Frames tab).
 *
 * Mouse: drag a clip to move it (snaps to frames, markers, other clips' edges, the playhead; drag
 * up/down to change track), drag an edge to trim, Alt+drag to slip the sound inside the clip, drag
 * the small squares at the top corners for fades. Click empty space to scrub (with sound). Drop
 * sound files onto a track (or below the tracks for a new one). Keys (canvas focused): S split at
 * the playhead, Delete, Ctrl+D duplicate. Shift+M (anywhere) drops a marker: tap it in time with
 * playback to mark beats. Each track can show its analysed signals as lanes underneath.
 */
import { useEffect, useRef, useState } from 'react';
import { SETTINGS_ID, type Id, type PropertyDef } from '../../core';
import {
  AUDIO_SIGNALS, DEFAULT_BAND, SIGNAL_LABELS, clipEnd, decodedSeconds, signalFrames, signalSettings, snapCandidates, snapFrame,
  slipClip, trimClip, setFade, trackVolumeAt, volumePath, type AudioClip, type AudioSignal, type AudioTrackData,
} from '../../core/audio';
import { findTrack, setKeysCommand } from '../keys/keying';
import { KeyButton } from '../keys/KeyButton';
import { importAudioFile, isAudioFile, onAudioReady, pickAndImportAudio, removeAudioTrack, drawAudioTrackRow } from '../frames/audio';
import { useFrames } from '../frames/framesState';
import { setScrubbing } from '../frames/playback';
import { drawPlayhead, drawRuler, type TimeAxis } from '../frames/ruler';
import { rulerMarkers } from '../frames/timeView';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { useAudioUi } from './audioState';
import './audio.css';
import {
  currentTracks, deleteSelectedClipsOp, duplicateSelectedOp, editAudio, findClip, newTrackOp, patchClipOp, patchTrackOp, replaceClip, splitAtPlayheadOp, tapMarkerOp, trackClips,
} from './ops';
import { audioDocTracks } from './setup';

const RULER_H = 22;
const TRACK_H = 44;
const LANE_H = 20;
const HEAD_W = 250;
const EDGE = 6;

type Row = { kind: 'track'; track: AudioTrackData; y: number; h: number } | { kind: 'lane'; track: AudioTrackData; signal: AudioSignal; y: number; h: number };

function layoutRows(tracks: AudioTrackData[], lanes: Record<Id, boolean>): Row[] {
  const out: Row[] = [];
  let y = 0;
  for (const t of tracks) {
    out.push({ kind: 'track', track: t, y, h: TRACK_H });
    y += TRACK_H;
    if (lanes[t.id]) {
      for (const s of AUDIO_SIGNALS) {
        out.push({ kind: 'lane', track: t, signal: s, y, h: LANE_H });
        y += LANE_H;
      }
    }
  }
  return out;
}

const LANE_COLORS: Record<AudioSignal, string> = { level: '#e8e8e8', low: '#ff8c5a', mid: '#ffd060', high: '#7fd0ff', band: '#c9a0ff', beat: '#ff5a7a' };

interface Drag {
  mode: 'scrub' | 'move' | 'trimStart' | 'trimEnd' | 'fadeIn' | 'fadeOut' | 'slip';
  pointerId: number;
  x0: number;
  clip?: AudioClip;
  trackId?: Id;
  started?: boolean;
}

const VOLUME_DEF: PropertyDef = { owner: 'settings', path: 'audioVolume', label: 'Volume', type: 'number', default: 1, min: 0, softMax: 2, keyable: true };

function TrackHeader({ track, lanes }: { track: AudioTrackData; lanes: boolean }) {
  const frame = useEditor((s) => s.frame);
  const path = volumePath(track.id);
  const keyed = !!findTrack(docStore.doc, SETTINGS_ID, path)?.keys.length;
  const vol = keyed ? trackVolumeAt(docStore.doc, track, frame) : track.volume;
  const setVolume = (v: number, ph: string) => {
    if (ph === 'start' || ph === 'end') return;
    if (keyed) docStore.execute(setKeysCommand([{ target: SETTINGS_ID, path, t: frame, v }], 'Key volume'));
    else patchTrackOp(track.id, { volume: v }, 'Track volume');
  };
  return (
    <div className="pda-head" style={{ height: TRACK_H }}>
      <div className="pda-head-row">
        <input
          className="pd-text pda-name"
          value={track.name}
          onChange={(e) => patchTrackOp(track.id, { name: e.target.value }, 'Rename audio track')}
          onKeyDown={(e) => e.stopPropagation()}
          title="Track name (expressions use it: audio(&quot;name&quot;, &quot;low&quot;))"
        />
        <button className={`pda-btn ${track.muted ? 'pda-on-red' : ''}`} title="Mute" onClick={() => patchTrackOp(track.id, { muted: !track.muted }, 'Mute audio')}>M</button>
        <button className={`pda-btn ${track.solo ? 'pda-on' : ''}`} title="Solo" onClick={() => patchTrackOp(track.id, { solo: !track.solo }, 'Solo audio')}>S</button>
        <button className={`pda-btn ${lanes ? 'pda-on' : ''}`} title="Show the analysed signals (level, bands, beats) as lanes" onClick={() => useAudioUi.getState().set({ lanes: { ...useAudioUi.getState().lanes, [track.id]: !lanes } })}>≋</button>
        <button className="pda-btn" title="Delete track" onClick={() => removeAudioTrack(track.id)}>✕</button>
      </div>
      <div className="pda-head-row">
        <span className="pd-muted" style={{ fontSize: 10 }}>Vol</span>
        <div style={{ width: 60 }}>
          <NumberField value={vol} min={0} max={4} step={0.01} onChange={(v, ph) => setVolume(v, ph)} title="Track volume (keyable: the ◇ button keys it)" />
        </div>
        <KeyButton target={SETTINGS_ID} path={path} def={{ ...VOLUME_DEF, path }} base={track.volume} />
        <span className="pd-muted" style={{ fontSize: 10, marginLeft: 6 }}>{track.clips?.length ?? 1} clip{(track.clips?.length ?? 1) === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}


function LaneHeader({ track, signal }: { track: AudioTrackData; signal: AudioSignal }) {
  const s = signalSettings(track, signal);
  const set = (patch: Partial<typeof s>) =>
    patchTrackOp(track.id, { signals: { ...(track.signals ?? {}), [signal]: { ...(track.signals?.[signal] ?? {}), ...patch } } }, `${SIGNAL_LABELS[signal]} signal`);
  const band = track.band ?? DEFAULT_BAND;
  const field = (v: number, title: string, on: (v: number) => void, step = 0.05, min = 0) => (
    <div style={{ width: 34 }} title={title}>
      <NumberField value={v} min={min} step={step} title={title} onChange={(x, ph) => ph !== 'start' && ph !== 'change' && ph !== 'end' && on(x)} />
    </div>
  );
  return (
    <div className="pda-lane-head" style={{ height: LANE_H }}>
      <span className="pda-lane-label" style={{ color: LANE_COLORS[signal] }} title="Drag this onto a property label to drive it from the signal" draggable
        onDragStart={(e) => e.dataTransfer.setData('text/x-pd-audio-signal', JSON.stringify({ track: track.id, signal }))}>
        {SIGNAL_LABELS[signal]}
      </span>
      {signal === 'band' ? (
        <>
          {field(band[0], 'Band low (Hz)', (v) => patchTrackOp(track.id, { band: [v, band[1]] }, 'Band'), 10, 10)}
          {field(band[1], 'Band high (Hz)', (v) => patchTrackOp(track.id, { band: [band[0], v] }, 'Band'), 10, 10)}
        </>
      ) : (
        <>
          {field(s.attack, 'Attack (frames)', (v) => set({ attack: v }), 0.5)}
          {field(s.release, 'Release (frames)', (v) => set({ release: v }), 0.5)}
        </>
      )}
      {field(s.gain, 'Gain', (v) => set({ gain: v }))}
      {field(s.threshold, 'Threshold (0..1)', (v) => set({ threshold: Math.min(0.99, v) }), 0.01)}
    </div>
  );
}

function ClipBar() {
  const sel = useAudioUi((s) => s.selected);
  useEditor((s) => s.revision);
  const tracks = currentTracks();
  const first = [...sel].map((id) => findClip(tracks, id)).find(Boolean);
  if (!first) return <span className="pd-muted">Drop sound files here or use ♪+. Click a clip to edit it.</span>;
  const c = first.clip;
  const f = (label: string, v: number, key: keyof AudioClip, opt: { step?: number; min?: number; unit?: string } = {}) => (
    <label className="pda-field">
      {label}
      <div style={{ width: 54 }}>
        <NumberField value={v} step={opt.step ?? 0.01} min={opt.min ?? 0} unit={opt.unit} onChange={(x, ph) => patchClipOp(c.id, { [key]: x } as Partial<AudioClip>, `Clip ${label.toLowerCase()}`, ph)} />
      </div>
    </label>
  );
  return (
    <>
      <span className="pd-muted" title={c.asset}>{c.name ?? 'clip'}</span>
      {f('Gain', c.gain ?? 1, 'gain')}
      {f('Fade in', c.fadeIn ?? 0, 'fadeIn', { unit: 's' })}
      {f('Fade out', c.fadeOut ?? 0, 'fadeOut', { unit: 's' })}
      {f('Start', c.start, 'start', { step: 1, min: -100000 })}
    </>
  );
}

export function AudioTimeline() {
  const revision = useEditor((s) => s.revision);
  const lanes = useAudioUi((s) => s.lanes);
  const snap = useAudioUi((s) => s.snap);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const snapLine = useRef<number | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const [dropHint, setDropHint] = useState(false);
  const tracks = audioDocTracks();
  const rows = layoutRows(tracks, lanes);
  const totalH = Math.max(80, (rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : 0) + TRACK_H);

  const axis = (): TimeAxis => ({ scrollX: useFrames.getState().scrollX, pxPerFrame: useFrames.getState().pxPerFrame });

  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => drawRef.current());
    };
    const unsubs = [
      useEditor.subscribe((s, p) => {
        if (s.frame !== p.frame || s.revision !== p.revision) schedule();
      }),
      useFrames.subscribe(schedule),
      useAudioUi.subscribe(schedule),
      onAudioReady(schedule),
    ];
    const ro = new ResizeObserver(schedule);
    if (wrapRef.current) ro.observe(wrapRef.current);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      unsubs.forEach((u) => u());
      ro.disconnect();
    };
  }, []);

  function fit(c: HTMLCanvasElement, h: number) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(c.parentElement!.clientWidth));
    if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(h * dpr);
      c.style.height = `${h}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w };
  }

  drawRef.current = () => {
    const rc = rulerRef.current, cv = canvasRef.current;
    if (!rc || !cv) return;
    const d = docStore.doc;
    const s = d.settings;
    const a = axis();
    const frame = useEditor.getState().frame;
    const r = fit(rc, RULER_H);
    drawRuler(r.g, {
      width: r.w, height: RULER_H, axis: a, frames: s.frames, fps: s.fps, current: Math.round(frame),
      startNumber: (s.startNumber as number) ?? 0, display: useFrames.getState().timeDisplay,
      rangeIn: typeof s.rangeIn === 'number' ? s.rangeIn : undefined, rangeOut: typeof s.rangeOut === 'number' ? s.rangeOut : undefined,
      markers: rulerMarkers(d),
    });
    const list = layoutRows(audioDocTracks(), useAudioUi.getState().lanes);
    const { g, w } = fit(cv, totalHeight(list));
    g.clearRect(0, 0, w, cv.height);
    g.font = '10px system-ui, sans-serif';
    // project end
    const endX = (s.frames - a.scrollX) * a.pxPerFrame;
    g.fillStyle = 'rgba(0,0,0,0.18)';
    if (endX < w) g.fillRect(Math.max(0, endX), 0, w - Math.max(0, endX), cv.height);
    const sel = useAudioUi.getState().selected;
    for (const row of list) {
      if (row.kind === 'track') {
        g.fillStyle = 'rgba(63,179,168,0.06)';
        g.fillRect(0, row.y, w, row.h - 1);
        drawAudioTrackRow(g, d, row.track, row.y, w, row.h, a, { selected: sel });
        // fade handles of selected clips
        for (const c of trackClips(row.track)) {
          if (!sel.has(c.id) || !Number.isFinite(c.length)) continue;
          const x0 = (c.start - a.scrollX) * a.pxPerFrame, x1 = (clipEnd(c, s.fps) - a.scrollX) * a.pxPerFrame;
          g.fillStyle = '#ffd060';
          g.fillRect(x0 + (c.fadeIn ?? 0) * s.fps * a.pxPerFrame - 3, row.y + 2, 6, 6);
          g.fillRect(x1 - (c.fadeOut ?? 0) * s.fps * a.pxPerFrame - 3, row.y + 2, 6, 6);
        }
      } else {
        g.fillStyle = 'rgba(255,255,255,0.03)';
        g.fillRect(0, row.y, w, row.h - 1);
        const vals = signalFrames(d, row.track, row.signal);
        g.strokeStyle = LANE_COLORS[row.signal];
        g.fillStyle = LANE_COLORS[row.signal];
        const f0 = Math.max(0, Math.floor(a.scrollX)), f1 = Math.min(vals.length - 1, Math.ceil(a.scrollX + w / a.pxPerFrame));
        const yv = (v: number) => row.y + row.h - 2 - v * (row.h - 4);
        if (row.signal === 'beat') {
          for (let f = f0; f <= f1; f++) if (vals[f] > 0.02) g.fillRect((f - a.scrollX) * a.pxPerFrame, yv(vals[f]), Math.max(1, a.pxPerFrame * 0.6), vals[f] * (row.h - 4));
        } else {
          g.beginPath();
          for (let f = f0; f <= f1; f++) {
            const x = (f + 0.5 - a.scrollX) * a.pxPerFrame;
            if (f === f0) g.moveTo(x, yv(vals[f]));
            else g.lineTo(x, yv(vals[f]));
          }
          g.stroke();
        }
      }
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(0, row.y + row.h - 1, w, 1);
    }
    if (snapLine.current !== null) {
      const x = (snapLine.current - a.scrollX) * a.pxPerFrame;
      g.strokeStyle = '#ffd060';
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, cv.height);
      g.stroke();
      g.setLineDash([]);
    }
    drawPlayhead(g, a, frame, cv.height, 'rgba(255,90,79,0.9)');
  };
  useEffect(() => drawRef.current(), [revision, rows.length, lanes]);

  // ------------------------------------------------------------ input
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const rowAt = (y: number) => layoutRows(audioDocTracks(), useAudioUi.getState().lanes).find((r) => y >= r.y && y < r.y + r.h);
  const fpsNow = () => docStore.doc.settings.fps;

  function hitClip(x: number, y: number): { clip: AudioClip; track: AudioTrackData; zone: Drag['mode'] } | null {
    const row = rowAt(y);
    if (!row || row.kind !== 'track') return null;
    const a = axis();
    const fps = fpsNow();
    const clips = trackClips(row.track);
    for (let i = clips.length - 1; i >= 0; i--) {
      const c = clips[i];
      if (!Number.isFinite(c.length)) continue;
      const x0 = (c.start - a.scrollX) * a.pxPerFrame, x1 = (clipEnd(c, fps) - a.scrollX) * a.pxPerFrame;
      if (x < x0 - EDGE || x > x1 + EDGE) continue;
      const top = y - row.y < 10;
      const fi = x0 + (c.fadeIn ?? 0) * fps * a.pxPerFrame, fo = x1 - (c.fadeOut ?? 0) * fps * a.pxPerFrame;
      if (top && Math.abs(x - fi) <= EDGE) return { clip: c, track: row.track, zone: 'fadeIn' };
      if (top && Math.abs(x - fo) <= EDGE) return { clip: c, track: row.track, zone: 'fadeOut' };
      if (Math.abs(x - x0) <= EDGE) return { clip: c, track: row.track, zone: 'trimStart' };
      if (Math.abs(x - x1) <= EDGE) return { clip: c, track: row.track, zone: 'trimEnd' };
      if (x >= x0 && x <= x1) return { clip: c, track: row.track, zone: 'move' };
    }
    return null;
  }

  const snapped = (f: number, clipId: Id) => {
    if (!useAudioUi.getState().snap) return Math.round(f);
    const tol = 8 / axis().pxPerFrame;
    const cands = snapCandidates(docStore.doc, clipId, [useEditor.getState().frame]);
    const v = snapFrame(f, cands, tol);
    snapLine.current = cands.includes(v) ? v : null;
    return v;
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const c = e.currentTarget;
    c.focus();
    c.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    const hit = hitClip(x, y);
    if (hit) {
      const ui = useAudioUi.getState();
      if (e.shiftKey) {
        const next = new Set(ui.selected);
        if (next.has(hit.clip.id)) next.delete(hit.clip.id);
        else next.add(hit.clip.id);
        ui.select(next);
      } else if (!ui.selected.has(hit.clip.id)) ui.select([hit.clip.id]);
      dragRef.current = { mode: e.altKey && hit.zone === 'move' ? 'slip' : hit.zone, pointerId: e.pointerId, x0: x, clip: structuredClone(hit.clip), trackId: hit.track.id };
      return;
    }
    useAudioUi.getState().select([]);
    dragRef.current = { mode: 'scrub', pointerId: e.pointerId, x0: x };
    setScrubbing(true);
    useEditor.getState().setFrame(Math.max(0, Math.round(x / axis().pxPerFrame + axis().scrollX)));
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    const [x, y] = local(e);
    if (!dg) {
      const hit = hitClip(x, y);
      const cur = !hit ? 'default' : hit.zone === 'move' ? (e.altKey ? 'ew-resize' : 'grab') : hit.zone.startsWith('fade') ? 'crosshair' : 'col-resize';
      e.currentTarget.style.cursor = cur;
      return;
    }
    if (dg.pointerId !== e.pointerId) return;
    const a = axis();
    if (dg.mode === 'scrub') {
      useEditor.getState().setFrame(Math.max(0, Math.round(x / a.pxPerFrame + a.scrollX)));
      return;
    }
    if (!dg.started) {
      if (Math.abs(x - dg.x0) < 3 && (dg.mode !== 'move' || rowAt(y)?.track.id === dg.trackId)) return;
      dg.started = true;
      docStore.beginGesture('Edit clip');
    }
    const c0 = dg.clip!;
    const fps = fpsNow();
    const df = (x - dg.x0) / a.pxPerFrame;
    const src = decodedSeconds(c0.asset);
    let next: AudioClip = c0;
    let toTrack: Id | undefined;
    switch (dg.mode) {
      case 'move': {
        const start = c0.start + df;
        const end = start + c0.length * fps;
        const s1 = snapped(start, c0.id);
        const sEnd = snapLine.current === null ? snapped(end, c0.id) - c0.length * fps : s1;
        next = { ...c0, start: snapLine.current !== null && sEnd !== s1 ? sEnd : s1 };
        const row = rowAt(y);
        if (row) toTrack = row.track.id;
        break;
      }
      case 'trimStart':
        next = trimClip(c0, 'start', snapped(c0.start + df, c0.id), fps, src);
        break;
      case 'trimEnd':
        next = trimClip(c0, 'end', snapped(clipEnd(c0, fps) + df, c0.id), fps, src);
        break;
      case 'slip':
        next = slipClip(c0, -df / fps, src);
        break;
      case 'fadeIn':
        next = setFade(c0, 'in', (c0.fadeIn ?? 0) + df / fps);
        break;
      case 'fadeOut':
        next = setFade(c0, 'out', (c0.fadeOut ?? 0) - df / fps);
        break;
    }
    editAudio('Edit clip', (ts) => replaceClip(ts, next, toTrack), `drag:${c0.id}`);
  };

  const onUp = () => {
    const dg = dragRef.current;
    dragRef.current = null;
    snapLine.current = null;
    if (!dg) return;
    if (dg.mode === 'scrub') setScrubbing(false);
    else if (dg.started) docStore.endGesture();
    drawRef.current();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete' || e.key === 'Backspace') deleteSelectedClipsOp();
    else if (!ctrl && e.key.toLowerCase() === 's') splitAtPlayheadOp();
    else if (ctrl && e.key.toLowerCase() === 'd') duplicateSelectedOp();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onDrop = async (e: React.DragEvent) => {
    setDropHint(false);
    const files = [...e.dataTransfer.files].filter(isAudioFile);
    if (!files.length) return;
    e.preventDefault();
    const c = canvasRef.current;
    let track: Id | undefined;
    let start = useEditor.getState().frame;
    if (c) {
      const [x, y] = local(e);
      const a = axis();
      if (x >= 0) start = Math.max(0, Math.round(x / a.pxPerFrame + a.scrollX));
      const row = rowAt(y);
      track = row?.track.id;
    }
    for (const f of files) {
      try {
        const id = await importAudioFile(f, { track, start });
        useAudioUi.getState().select([id]);
      } catch (err) {
        console.warn('[audio] import failed', err);
      }
    }
  };

  return (
    <div className="pda" ref={wrapRef}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDropHint(true);
        }
      }}
      onDragLeave={() => setDropHint(false)}
      onDrop={(e) => void onDrop(e)}
    >
      <div className="pda-bar">
        <button className="pd-btn" title="Import a sound as a new track (WAV, MP3, OGG); or drop files onto the timeline" onClick={pickAndImportAudio}>♪+</button>
        <button className="pd-btn" title="New empty audio track" onClick={() => newTrackOp()}>+ Track</button>
        <button className="pd-btn" title="Split at the playhead (S)" onClick={splitAtPlayheadOp}>Split</button>
        <button className="pd-btn" title="Duplicate the selected clips (Ctrl+D)" onClick={duplicateSelectedOp}>Dup</button>
        <button className="pd-btn" title="Delete the selected clips (Delete)" onClick={deleteSelectedClipsOp}>Del</button>
        <label className="pda-field" title="Snap clip edges to frames, markers, other clips and the playhead">
          <input type="checkbox" checked={snap} onChange={(e) => useAudioUi.getState().set({ snap: e.target.checked })} /> Snap
        </label>
        <button className="pd-btn" title="Drop a marker at the playhead (Shift+M): tap in time with playback" onClick={tapMarkerOp}>Tap ◆</button>
        <span className="pda-sep" />
        <ClipBar />
      </div>
      <div className="pda-body">
        <div className="pda-heads" style={{ width: HEAD_W }}>
          <div style={{ height: RULER_H }} />
          {rows.map((r) => (r.kind === 'track' ? <TrackHeader key={r.track.id} track={r.track} lanes={!!lanes[r.track.id]} /> : <LaneHeader key={r.track.id + r.signal} track={r.track} signal={r.signal} />))}
        </div>
        <div className="pda-canvases">
          <canvas ref={rulerRef} className="pda-ruler"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { mode: 'scrub', pointerId: e.pointerId, x0: 0 };
              setScrubbing(true);
              const [x] = [e.clientX - e.currentTarget.getBoundingClientRect().left];
              useEditor.getState().setFrame(Math.max(0, Math.round(x / axis().pxPerFrame + axis().scrollX)));
            }}
            onPointerMove={(e) => {
              if (dragRef.current?.mode !== 'scrub') return;
              const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
              useEditor.getState().setFrame(Math.max(0, Math.round(x / axis().pxPerFrame + axis().scrollX)));
            }}
            onPointerUp={onUp}
          />
          <canvas ref={canvasRef} tabIndex={0} className="pda-canvas" style={{ height: totalH }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
            onWheel={(e) => {
              const fs = useFrames.getState();
              if (e.ctrlKey) {
                const ppf = Math.min(200, Math.max(0.5, fs.pxPerFrame * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
                fs.setPrefs({ pxPerFrame: ppf });
              } else useFrames.setState({ scrollX: Math.max(-10, fs.scrollX + (e.deltaY + e.deltaX) / fs.pxPerFrame / 2) });
            }}
          />
          {dropHint ? <div className="pda-drop">Drop sound files: onto a track to add clips, below the tracks for a new track</div> : null}
        </div>
      </div>
    </div>
  );
}

function totalHeight(rows: Row[]): number {
  return Math.max(80, (rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : 0) + TRACK_H);
}
