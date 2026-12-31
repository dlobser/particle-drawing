/**
 * Frames panel (spec "frames"): layer rows with drawings and holds, cell selection, hold-edge drags,
 * time ruler with markers and in/out marks, playhead, playback and onion-skin controls, audio rows
 * with waveforms. The cell area and ruler are canvas-drawn.
 */
import { rulerMarkers, useTimeArea, useTimeWheel } from './timeView';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Layer } from '../../core';
import { LAYER_BEHAVIORS, LAYER_COLOR_TAGS } from '../../core/properties/frames.props';
import { MAX_ONION_STEPS, stepOpacity, type OnionSettings } from '../../engine/onion';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { audioPeaks, audioTracks, drawAudioTrackRow, onAudioReady, pickAndImportAudio, PEAKS_PER_SECOND, removeAudioTrack, updateAudioTrack, type AudioTrack } from './audio';
import { formatFrame, useFrames, type TimeDisplay } from './framesState';
import * as ops from './ops';
import { play, setScrubbing } from './playback';
import { drawPlayhead, drawRuler, frameToX, xToFrame, type TimeAxis } from './ruler';
import * as T from './timeline';
import { end } from './timeline';
import './frames.css';
import { EffectsLanes } from './EffectsLanes';
import { cellDownHandlers, layerHeaderExtras, onFramesDecorChange, rowPainters } from './extensions';
import { compFrames, isCompLayer, layerClips, type Id } from '../../core';
import { ClipMenu } from '../comps/ClipMenu';
import { paintClipRow, paintDropPreview } from '../comps/clipLanes';
import { COMP_DRAG_TYPE } from '../comps/CompsList';
import { useCompsUi } from '../comps/state';
import * as clipLanes from '../comps/lanes';
import * as compOps from '../comps/ops';
import { beginClipDrag, cancelClipDrag, clipCursor, endClipDrag, moveClipDrag, type ClipDrag } from '../comps/clipDrag';
import { pasteMeansClips } from './clipContext';
import { tip } from '../shell/tip';

const ROW_H = 24;
const RULER_H = 22;
const EDGE_PX = 5;

function capture(el: HTMLElement, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* synthetic or already-released pointer */
  }
}

const tagCss = (l: Layer) => LAYER_COLOR_TAGS.find((t) => t.value === l.colorTag)?.css ?? '#7f8794';

type Row = { kind: 'layer'; layer: Layer } | { kind: 'audio'; track: AudioTrack };

function rows(): Row[] {
  const d = docStore.doc;
  return [...ops.displayLayers(d).map((layer) => ({ kind: 'layer' as const, layer })), ...audioTracks(d).map((track) => ({ kind: 'audio' as const, track }))];
}

// ------------------------------------------------------------------ toolbar

function Btn(p: { title: string; on?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button className={`pdf-btn ${p.on ? 'pdf-on' : ''}`} title={p.title} onClick={p.onClick}>
      {p.children}
    </button>
  );
}

function Toolbar({ onToggleOnionPop }: { onToggleOnionPop(): void }) {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const f = useFrames();
  const s = docStore.doc.settings;
  const cycle: TimeDisplay[] = ['frames', 'seconds', 'timecode'];
  const o = f.onion;
  return (
    <div className="pdf-toolbar">
      {/* row 1: transport, frame, loop / range / marks, fps and length. Row 2: onion, drawings, layers.
          Each row wraps between its groups (never inside one) when the panel is narrow. */}
      <div className="pdf-row">
      <div className="pdf-group">
        <Btn title={tip('First frame / in mark', 'action:frames.first')} onClick={() => ops.goToEdge('start')}>⏮</Btn>
        <Btn title={tip('Previous drawing', 'action:frames.prevDrawing')} onClick={() => ops.stepDrawingOp(-1)}>⟨</Btn>
        <Btn title={tip('Previous frame', 'action:frames.prevFrame')} onClick={() => ops.stepFrameOp(-1)}>‹</Btn>
        <Btn title={tip('Play backwards', 'action:frames.playBack')} on={playing && f.direction < 0} onClick={() => play(-1)}>◀</Btn>
        <Btn title={tip('Play / pause', 'action:view.play')} on={playing && f.direction > 0} onClick={() => play(1)}>{playing && f.direction > 0 ? '❚❚' : '▶'}</Btn>
        <Btn title={tip('Next frame', 'action:frames.nextFrame')} onClick={() => ops.stepFrameOp(1)}>›</Btn>
        <Btn title={tip('Next drawing', 'action:frames.nextDrawing')} onClick={() => ops.stepDrawingOp(1)}>⟩</Btn>
        <Btn title={tip('Last frame / out mark', 'action:frames.last')} onClick={() => ops.goToEdge('end')}>⏭</Btn>
        <span
          className="pdf-time"
          title="Current frame. Click: frames / seconds+frames / timecode"
          onClick={() => f.setPrefs({ timeDisplay: cycle[(cycle.indexOf(f.timeDisplay) + 1) % cycle.length] })}
        >
          {formatFrame(frame, s.fps, f.timeDisplay, (s.startNumber as number) ?? 0)}
        </span>
      </div>
      <div className="pdf-group">
        <select className="pd-select pd-small pdf-loop" title="Loop mode" value={f.loop} onChange={(e) => f.setPrefs({ loop: e.target.value as never })}>
          <option value="loop">Loop</option>
          <option value="pingpong">Ping-pong</option>
          <option value="once">Once</option>
        </select>
        <Btn title="Play only between the in and out marks" on={f.useRange} onClick={() => f.setPrefs({ useRange: !f.useRange })}>In–Out</Btn>
        <Btn title="Real time (drops frames, plays sound). Off: every frame" on={f.realtime} onClick={() => f.setPrefs({ realtime: !f.realtime })}>RT</Btn>
        <Btn title={tip('Set in mark here', 'action:frames.setIn')} onClick={() => ops.setInMark()}>[</Btn>
        <Btn title={tip('Set out mark here', 'action:frames.setOut')} onClick={() => ops.setOutMark()}>]</Btn>
        <Btn title="Clear in/out marks" onClick={() => ops.clearRange()}>×</Btn>
        <Btn
          title="Add a marker here (double-click the ruler too). Shift-click: remove marker here"
          onClick={() => {
            const label = window.prompt('Marker note', '') ?? undefined;
            if (label !== undefined) ops.addMarkerOp(label);
          }}
        >
          ◆+
        </Btn>
      </div>
      <div className="pdf-group">
        <span className="pdf-label">fps</span>
        <div className="pdf-num">
          <NumberField value={s.fps} min={1} max={240} step={1} onChange={(v, ph) => ph !== 'change' && ph !== 'start' && ops.setFps(v)} title="Frame rate" />
        </div>
        <span className="pdf-label">frames</span>
        <div className="pdf-num">
          <NumberField value={s.frames} min={1} integer onChange={(v, ph) => ph !== 'change' && ph !== 'start' && ops.setProjectFrames(v)} title="Frame count" />
        </div>
      </div>
      </div>
      <div className="pdf-row">
      <div className="pdf-group">
        <Btn title={tip('Onion skin on/off', 'action:frames.onion')} on={o.enabled} onClick={() => f.setOnion({ enabled: !o.enabled })}>Onion</Btn>
        <Btn title={tip('Fewer back', 'action:frames.onionLess')} onClick={() => f.setOnion({ prev: o.prev - 1 })}>−</Btn>
        <span className="pdf-count" title="Steps back" style={{ color: '#e87a7a' }}>{o.prev}</span>
        <Btn title={tip('More back', 'action:frames.onionMore')} onClick={() => f.setOnion({ prev: o.prev + 1 })}>+</Btn>
        <Btn title="Fewer ahead" onClick={() => f.setOnion({ next: o.next - 1 })}>−</Btn>
        <span className="pdf-count" title="Steps ahead" style={{ color: '#7ad08a' }}>{o.next}</span>
        <Btn title="More ahead" onClick={() => f.setOnion({ next: o.next + 1 })}>+</Btn>
        <Btn title="Onion skin settings" onClick={onToggleOnionPop}>⚙</Btn>
      </div>
      <div className="pdf-group">
        <Btn title={tip('New drawing', 'action:frames.newDrawing')} onClick={ops.newDrawingOp}>New</Btn>
        <Btn title={tip('Duplicate drawing', 'action:frames.duplicateDrawing')} onClick={ops.duplicateDrawingOp}>Dup</Btn>
        <Btn title={tip('Blank frame', 'action:frames.blankFrame')} onClick={ops.blankFrameOp}>Blank</Btn>
        <Btn title={tip('Hold shorter', 'action:frames.holdShorter')} onClick={() => ops.holdOp(-1)}>−1</Btn>
        <Btn title={tip('Hold longer', 'action:frames.holdLonger')} onClick={() => ops.holdOp(1)}>+1</Btn>
        <Btn title="On ones" onClick={() => ops.onNOp(1)}>1s</Btn>
        <Btn title="On twos" onClick={() => ops.onNOp(2)}>2s</Btn>
        <Btn title="On threes" onClick={() => ops.onNOp(3)}>3s</Btn>
      </div>
      <div className="pdf-group">
        <Btn title="New layer" onClick={() => ops.newLayerOp(false)}>+Layer</Btn>
        <Btn title="New persistent layer (one drawing for the whole project, for keyed strokes)" onClick={() => ops.newLayerOp(true)}>+Keyed</Btn>
        <Btn title="Duplicate layer" onClick={ops.duplicateLayerOp}>Dup</Btn>
        <Btn title="Merge layer down" onClick={ops.mergeDownOp}>Merge</Btn>
        <Btn title="Delete layer" onClick={() => ops.deleteLayerOp()}>Del</Btn>
        <Btn title="Import audio (WAV, MP3, OGG)" onClick={pickAndImportAudio}>♪+</Btn>
      </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ onion settings

function OnionPop({ onClose }: { onClose(): void }) {
  const f = useFrames();
  const o = f.onion;
  const set = (p: Partial<OnionSettings>) => f.setOnion(p);
  const toHex = (c: [number, number, number]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  const fromHex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  const steps = (dir: -1 | 1) => {
    const n = dir < 0 ? o.prev : o.next;
    const onKey = dir < 0 ? 'prevOn' : 'nextOn';
    const opKey = dir < 0 ? 'prevOpacity' : 'nextOpacity';
    return (
      <div className="pdf-steps">
        {Array.from({ length: MAX_ONION_STEPS }, (_, i) => {
          const k = i + 1;
          const override = o[opKey][i];
          return (
            <label key={k} className={`pdf-step ${override != null ? 'pdf-override' : ''}`} style={{ opacity: k <= n ? 1 : 0.35 }}>
              {k}
              <input
                type="checkbox"
                checked={o[onKey][i] !== false}
                onChange={(e) => {
                  const a = [...o[onKey]];
                  a[i] = e.target.checked;
                  set({ [onKey]: a });
                }}
              />
              <input
                type="number"
                min={0}
                max={100}
                title="Opacity % (empty = from the falloff curve)"
                value={Math.round(stepOpacity(o, dir, k) * 100)}
                onChange={(e) => {
                  const a = [...o[opKey]];
                  a[i] = e.target.value === '' ? null : Math.max(0, Math.min(100, Number(e.target.value))) / 100;
                  set({ [opKey]: a });
                }}
                onDoubleClick={() => {
                  const a = [...o[opKey]];
                  a[i] = null;
                  set({ [opKey]: a });
                }}
              />
            </label>
          );
        })}
      </div>
    );
  };
  return (
    <div className="pdf-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <strong>Onion skin</strong>
        <button className="pdf-icon" onClick={onClose}>✕</button>
      </div>
      <h4>Falloff (all steps)</h4>
      <div className="pdf-prow"><span>First step</span><NumberField value={o.startOpacity * 100} min={0} max={100} unit="%" onChange={(v) => set({ startOpacity: v / 100 })} /></div>
      <div className="pdf-prow"><span>Last step</span><NumberField value={o.endOpacity * 100} min={0} max={100} unit="%" onChange={(v) => set({ endOpacity: v / 100 })} /></div>
      <div className="pdf-prow"><span>Shape</span><NumberField value={o.shape} min={0.1} max={5} step={0.05} defaultValue={1} onChange={(v) => set({ shape: v })} /></div>
      <h4>Back steps (on / opacity %, double-click resets)</h4>
      {steps(-1)}
      <h4>Ahead steps</h4>
      {steps(1)}
      <h4>Look</h4>
      <div className="pdf-prow">
        <span>Tint back / ahead</span>
        <span>
          <input type="color" value={toHex(o.prevTint)} onChange={(e) => set({ prevTint: fromHex(e.target.value) })} />{' '}
          <input type="color" value={toHex(o.nextTint)} onChange={(e) => set({ nextTint: fromHex(e.target.value) })} />
        </span>
      </div>
      <div className="pdf-prow"><span>Tint amount</span><NumberField value={o.tintAmount * 100} min={0} max={100} unit="%" onChange={(v) => set({ tintAmount: v / 100 })} /></div>
      <div className="pdf-prow">
        <span>Step by</span>
        <select className="pd-select" value={o.stepBy} onChange={(e) => set({ stepBy: e.target.value as never })}>
          <option value="drawings">Drawings (skip holds)</option>
          <option value="frames">Frames</option>
        </select>
      </div>
      <div className="pdf-prow">
        <span>Scope</span>
        <select className="pd-select" value={o.scope} onChange={(e) => set({ scope: e.target.value as never })}>
          <option value="layer">Current layer</option>
          <option value="onion">Layers with onion on</option>
          <option value="all">All layers</option>
        </select>
      </div>
      <div className="pdf-prow">
        <span>Style</span>
        <select className="pd-select" value={o.style} onChange={(e) => set({ style: e.target.value as never })}>
          <option value="rendered">As rendered</option>
          <option value="line">Plain line</option>
        </select>
      </div>
      <div className="pdf-prow">
        <span>Ghosts</span>
        <select className="pd-select" value={o.placement} onChange={(e) => set({ placement: e.target.value as never })}>
          <option value="behind">Behind</option>
          <option value="front">In front</option>
        </select>
      </div>
      <h4>Drawing</h4>
      <div className="pdf-prow">
        <span>Draw on a held frame</span>
        <select className="pd-select" value={f.drawOnHeld} onChange={(e) => f.setPrefs({ drawOnHeld: e.target.value as never })}>
          <option value="new">Starts a new drawing</option>
          <option value="add">Adds to the held drawing</option>
        </select>
      </div>
      <div className="pdf-prow">
        <span>Draw on an empty frame</span>
        <select className="pd-select" value={f.autoHold ? 'hold' : 'one'} onChange={(e) => f.setPrefs({ autoHold: e.target.value === 'hold' })}>
          <option value="one">New drawing, 1 frame (TVPaint)</option>
          <option value="hold">New drawing, held to the next</option>
        </select>
      </div>
      <BehaviorRows />
    </div>
  );
}

/** Pre/post behaviour of the active layer (TVPaint): what shows before the first / after the last drawing. */
function BehaviorRows() {
  useEditor((s) => s.revision);
  useEditor((s) => s.activeLayerId);
  const l = ops.activeLayer();
  if (!l || l.persistent) return null;
  const row = (path: 'preBehavior' | 'postBehavior', label: string) => (
    <div className="pdf-prow">
      <span>{label}</span>
      <select className="pd-select" value={(l[path] as string) ?? 'none'} onChange={(e) => ops.setLayerProp(l.id, path, e.target.value, label)}>
        {LAYER_BEHAVIORS.map((b) => (
          <option key={b.value} value={b.value}>{b.label}</option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <h4>Layer "{l.name}"</h4>
      {row('preBehavior', 'Before first drawing')}
      {row('postBehavior', 'After last drawing')}
    </>
  );
}

// ------------------------------------------------------------------ layer headers

function LayerHeader({ layer, active }: { layer: Layer; active: boolean }) {
  const [editing, setEditing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const opacity = layer.opacity ?? 1;
  const toggle = (path: string, cur: boolean, label: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    ops.setLayerProp(layer.id, path, !cur, label);
  };
  return (
    <div
      className={`pdf-layer ${active ? 'pdf-active' : ''} ${dragOver ? 'pdf-dragover' : ''}`}
      draggable={!editing}
      onClick={() => useEditor.setState({ activeLayerId: layer.id })}
      onDragStart={(e) => e.dataTransfer.setData('text/x-pd-layer', layer.id)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('text/x-pd-layer')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false);
        const id = e.dataTransfer.getData('text/x-pd-layer');
        if (!id || id === layer.id) return;
        // dropped onto this row: place the dragged layer just above it (display is top-first)
        const layers = docStore.doc.layers.filter((l) => l.id !== id);
        ops.moveLayerOp(id, layers.indexOf(layers.find((l) => l.id === layer.id)!) + 1);
      }}
      title={
        isCompLayer(layer)
          ? `Comp layer: ${layerClips(layer).length} clip${layerClips(layer).length === 1 ? '' : 's'} (drag a comp from the Comps panel onto it; double-click a clip to open its comp)`
          : layer.persistent ? 'Persistent layer: one drawing for the whole project' : undefined
      }
    >
      <span
        className="pdf-tag"
        style={{ background: tagCss(layer) }}
        title="Colour tag (click to change)"
        onClick={(e) => {
          e.stopPropagation();
          const i = LAYER_COLOR_TAGS.findIndex((t) => t.value === (layer.colorTag ?? 'none'));
          ops.setLayerProp(layer.id, 'colorTag', LAYER_COLOR_TAGS[(i + 1) % LAYER_COLOR_TAGS.length].value, 'Layer colour');
        }}
      />
      <button className={`pdf-icon ${layer.visible !== false ? 'pdf-on' : ''}`} title="Visible" onClick={toggle('visible', layer.visible !== false, 'Layer visibility')}>
        {layer.visible !== false ? '◉' : '○'}
      </button>
      <button className={`pdf-icon ${layer.locked ? 'pdf-on' : ''}`} title="Lock" onClick={toggle('locked', !!layer.locked, 'Lock layer')}>
        {layer.locked ? '🔒' : '·'}
      </button>
      <button className={`pdf-icon ${layer.onion !== false ? 'pdf-on' : ''}`} title="Onion skin on this layer (scope: layers with onion on)" onClick={toggle('onion', layer.onion !== false, 'Layer onion skin')}>
        {layer.onion !== false ? '◐' : '◯'}
      </button>
      <span className="pdf-name" onDoubleClick={() => setEditing(true)}>
        {editing ? (
          <input
            autoFocus
            defaultValue={layer.name}
            onBlur={(e) => {
              setEditing(false);
              if (e.target.value && e.target.value !== layer.name) ops.setLayerProp(layer.id, 'name', e.target.value, 'Rename layer');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditing(false);
              e.stopPropagation();
            }}
          />
        ) : (
          <>{isCompLayer(layer) ? '▣ ' : layer.persistent ? '⟷ ' : ''}{layer.name}</>
        )}
      </span>
      {layerHeaderExtras.map((X, i) => <X key={i} layer={layer} />)}
      <select
        className="pd-select pd-small"
        style={{ width: 22, padding: 0, fontSize: 10 }}
        title={`Blend: ${layer.blend ?? 'normal'}`}
        value={(layer.blend as string) ?? 'normal'}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => ops.setLayerProp(layer.id, 'blend', e.target.value, 'Layer blend')}
      >
        <option value="normal">Normal</option>
        <option value="add">Add</option>
        <option value="screen">Screen</option>
        <option value="multiply">Multiply</option>
      </select>
      <OpacityScrub layerId={layer.id} value={opacity} />
    </div>
  );
}

function OpacityScrub({ layerId, value }: { layerId: string; value: number }) {
  const drag = useRef<{ x: number; v: number } | null>(null);
  return (
    <span
      className="pdf-opacity"
      title="Layer opacity (drag)"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        capture(e.target as HTMLElement, e.pointerId);
        drag.current = { x: e.clientX, v: value };
        docStore.beginGesture('Layer opacity');
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const v = Math.max(0, Math.min(1, drag.current.v + (e.clientX - drag.current.x) / 150));
        ops.setLayerProp(layerId, 'opacity', Math.round(v * 100) / 100, 'Layer opacity');
      }}
      onPointerUp={() => {
        if (!drag.current) return;
        drag.current = null;
        docStore.endGesture();
      }}
    >
      {Math.round(value * 100)}%
    </span>
  );
}

function AudioHeader({ track }: { track: AudioTrack }) {
  return (
    <div className="pdf-layer" title={track.name}>
      <span className="pdf-tag" style={{ background: '#3fb3a8' }} />
      <button className={`pdf-icon ${!track.muted ? 'pdf-on' : ''}`} title="Mute" onClick={() => updateAudioTrack(track.id, { muted: !track.muted }, 'Mute audio')}>
        {track.muted ? '🔇' : '♪'}
      </button>
      <span className="pdf-name">{track.name}</span>
      {track.offset !== undefined && !Array.isArray(track.clips) ? (
        <>
          <span className="pdf-label">at</span>
          <div style={{ width: 44 }}>
            <NumberField value={track.offset} integer onChange={(v, ph) => ph !== 'change' && ph !== 'start' && updateAudioTrack(track.id, { offset: v }, 'Audio offset')} title="Start frame" />
          </div>
        </>
      ) : (
        <span className="pdf-label" title="Edit clips in the Audio tab">{track.clips?.length ?? 0} clip{track.clips?.length === 1 ? '' : 's'}</span>
      )}
      <button className="pdf-icon" title="Remove audio layer" onClick={() => removeAudioTrack(track.id)}>✕</button>
    </div>
  );
}

// ------------------------------------------------------------------ canvases

interface Drag {
  mode: 'select' | 'hold' | 'move' | 'scrub' | 'clip';
  pointerId: number;
  rowA: number;
  frameA: number;
  layerId?: string;
  drawingId?: string;
  startLen?: number;
  dt?: number;
  /** Moving / trimming / stretching clips on a comp layer (comps/clipDrag.ts). */
  clip?: ClipDrag;
  /** A box selection that began on a comp layer: it selects the clips inside it. */
  clipBox?: boolean;
}

/** Clips on the comp layers among `layerIds` that a box over frames [from, to] touches. */
function clipsInBox(layerIds: string[], from: number, to: number): Id[] {
  const layers = docStore.doc.layers.filter((l) => layerIds.includes(l.id) && isCompLayer(l));
  return clipLanes.clipsInRange(layers, from, to).map((c) => c.id);
}

export function FramesPanel() {
  const revision = useEditor((s) => s.revision);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const [pop, setPop] = useState(false);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const cellsRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rulerWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  /** A comp dragged from the Comps panel over the cells: where it would land (lanes.ts dropPlan). */
  const dropRef = useRef<{ plan: clipLanes.DropPlan; y: number; length: number; ok: boolean } | null>(null);
  /** What the last click in the cells hit: keys (Delete, Ctrl+C ...) act on clips or on cells. */
  const lastHitRef = useRef<'clip' | 'cell'>('cell');
  const drawRef = useRef<() => void>(() => {});
  const rowList = rows();
  const activeId = ops.activeLayer()?.id ?? activeLayerId;

  // ---- drawing
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => drawRef.current());
    };
    drawRef.current = () => draw();
    const unsubs = [
      useEditor.subscribe((s, p) => {
        if (s.frame !== p.frame || s.revision !== p.revision || s.activeLayerId !== p.activeLayerId || s.selection !== p.selection) schedule();
      }),
      useFrames.subscribe(schedule),
      onAudioReady(schedule),
      onFramesDecorChange(schedule),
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
  useEffect(() => drawRef.current(), [revision, rowList.length]);
  // shared time view: the range bar lines up with the cells; wheel over ruler / cells zooms at the cursor
  useTimeArea(wrapRef);
  useTimeWheel(rulerWrapRef, 'frames');
  useTimeWheel(wrapRef, 'frames');

  const axis = (): TimeAxis => ({ scrollX: useFrames.getState().scrollX, pxPerFrame: useFrames.getState().pxPerFrame });

  function sizeCanvas(c: HTMLCanvasElement, cssH: number) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(c.parentElement!.clientWidth));
    if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(cssH * dpr)) {
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(cssH * dpr);
      c.style.height = `${cssH}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w };
  }

  function draw() {
    const ruler = rulerRef.current, cells = cellsRef.current;
    if (!ruler || !cells) return;
    const d = docStore.doc;
    const s = d.settings;
    const st = useEditor.getState();
    const fr = useFrames.getState();
    const a = axis();
    const list = rows();
    const rIn = typeof s.rangeIn === 'number' ? s.rangeIn : undefined;
    const rOut = typeof s.rangeOut === 'number' ? s.rangeOut : undefined;
    {
      const { g, w } = sizeCanvas(ruler, RULER_H);
      drawRuler(g, {
        width: w, height: RULER_H, axis: a, frames: s.frames, fps: s.fps, current: st.frame, startNumber: (s.startNumber as number) ?? 0,
        display: fr.timeDisplay, rangeIn: rIn, rangeOut: rOut, markers: rulerMarkers(d),
      });
    }
    const H = Math.max(ROW_H, list.length * ROW_H);
    const { g, w } = sizeCanvas(cells, H);
    g.fillStyle = '#202227';
    g.fillRect(0, 0, w, H);
    const xEnd = frameToX(a, s.frames);
    if (xEnd < w) {
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(xEnd, 0, w - xEnd, H);
    }
    if (rIn !== undefined || rOut !== undefined) {
      const x0 = frameToX(a, rIn ?? 0), x1 = frameToX(a, (rOut ?? s.frames - 1) + 1);
      g.fillStyle = 'rgba(90,150,255,0.06)';
      g.fillRect(x0, 0, x1 - x0, H);
    }
    // frame grid
    if (a.pxPerFrame >= 7) {
      g.fillStyle = 'rgba(255,255,255,0.04)';
      const f0 = Math.floor(a.scrollX), f1 = Math.ceil(a.scrollX + w / a.pxPerFrame);
      for (let f = f0; f <= f1; f++) g.fillRect(Math.round(frameToX(a, f)), 0, 1, H);
    }
    g.font = '10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    list.forEach((row, ri) => {
      const y = ri * ROW_H;
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(0, y + ROW_H - 1, w, 1);
      if (row.kind === 'audio') return drawAudioRow(g, row.track, y, w, a);
      const layer = row.layer;
      if (layer.id === activeId) {
        g.fillStyle = 'rgba(74,158,255,0.08)';
        g.fillRect(0, y, w, ROW_H - 1);
      }
      const color = tagCss(layer);
      g.globalAlpha = layer.visible === false ? 0.35 : 1;
      const sorted = [...layer.drawings].sort((p, q) => p.start - q.start);
      const baseAlpha = layer.visible === false ? 0.35 : 1;
      // empty frames: a faint dot per frame (nothing is shown on this layer there)
      if (a.pxPerFrame >= 8 && !layer.persistent && !isCompLayer(layer)) {
        const f0 = Math.max(0, Math.floor(a.scrollX)), f1 = Math.min(s.frames - 1, Math.ceil(a.scrollX + w / a.pxPerFrame));
        g.fillStyle = 'rgba(255,255,255,0.16)';
        for (let f = f0; f <= f1; f++) {
          if (T.cellState(layer, f) !== 'empty') continue;
          g.fillRect(frameToX(a, f) + a.pxPerFrame / 2 - 1, y + ROW_H / 2 - 1, 2, 2);
        }
      }
      // pre / post behaviour: hatched ghost of what repeats there
      if (sorted.length && !layer.persistent) {
        const first = sorted[0].start, last = Math.max(...sorted.map(end));
        const zones: [number, number, string][] = [];
        if ((layer.preBehavior ?? 'none') !== 'none') zones.push([0, first, String(layer.preBehavior)]);
        if ((layer.postBehavior ?? 'none') !== 'none') zones.push([last, s.frames, String(layer.postBehavior)]);
        for (const [z0, z1, mode] of zones) {
          if (z1 <= z0) continue;
          const x0 = frameToX(a, z0), x1 = frameToX(a, z1);
          g.save();
          g.beginPath();
          g.rect(x0, y + 5, x1 - x0, ROW_H - 11);
          g.clip();
          g.strokeStyle = color;
          g.globalAlpha = baseAlpha * 0.35;
          for (let hx = x0 - ROW_H; hx < x1; hx += 6) {
            g.beginPath();
            g.moveTo(hx, y + ROW_H);
            g.lineTo(hx + ROW_H, y);
            g.stroke();
          }
          g.restore();
          if (x1 - x0 > 40) {
            g.fillStyle = 'rgba(255,255,255,0.55)';
            g.fillText(mode === 'pingpong' ? 'ping-pong' : mode, Math.max(x0, 0) + 4, y + ROW_H / 2 - 1);
          }
        }
      }
      sorted.forEach((dr, di) => {
        const x0 = frameToX(a, dr.start), x1 = frameToX(a, end(dr));
        if (x1 < 0 || x0 > w) return;
        const keyW = Math.min(x1 - x0, Math.max(3, a.pxPerFrame));
        const empty = dr.strokes.length === 0;
        // held frames: lighter bar with an exposure line through it
        if (x1 - x0 > keyW) {
          g.fillStyle = color;
          g.globalAlpha = baseAlpha * (empty ? 0.12 : 0.3);
          g.fillRect(x0 + keyW, y + 5, x1 - x0 - keyW - 1, ROW_H - 11);
          g.globalAlpha = baseAlpha * (empty ? 0.4 : 0.9);
          g.fillRect(x0 + keyW, y + ROW_H / 2 - 1, x1 - x0 - keyW - 2, 2);
        }
        g.globalAlpha = baseAlpha;
        // drawing start: solid key cell (outlined when the drawing has no strokes yet)
        if (!empty) {
          g.fillStyle = color;
          g.fillRect(x0 + 1, y + 3, keyW - 1, ROW_H - 7);
        } else {
          g.strokeStyle = color;
          g.strokeRect(x0 + 1.5, y + 3.5, keyW - 2, ROW_H - 8);
        }
        // hold edge handle
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.fillRect(x1 - 2, y + 4, 1, ROW_H - 9);
        if (a.pxPerFrame >= 12 && !empty) {
          g.fillStyle = '#111';
          g.fillText(String(di + 1), x0 + 3, y + ROW_H / 2 - 1);
        }
        if (layer.persistent && x1 - x0 > 60) {
          g.fillStyle = 'rgba(255,255,255,0.7)';
          g.fillText('persistent (animate with keys)', Math.max(x0, 0) + keyW + 6, y + ROW_H / 2 - 1);
        }
      });
      g.globalAlpha = 1;
      // comp layer: its clips as bars (editor/comps/clipLanes.ts)
      if (isCompLayer(layer)) paintClipRow({ g, doc: d, layer, y, h: ROW_H, w, axis: a, color, selected: new Set(st.selection), dim: layer.visible === false });
      for (const paint of rowPainters) paint({ g, layer, y, h: ROW_H, w, axis: a, activeLayer: layer.id === activeId });
      if (layer.locked) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(0, y, w, ROW_H - 1);
      }
    });
    // selection
    const sel = fr.selection;
    if (sel) {
      const x0 = frameToX(a, sel.from), x1 = frameToX(a, sel.to + 1);
      list.forEach((row, ri) => {
        if (row.kind !== 'layer' || !sel.layerIds.includes(row.layer.id)) return;
        g.fillStyle = 'rgba(255,255,255,0.13)';
        g.fillRect(x0, ri * ROW_H, x1 - x0, ROW_H - 1);
        g.strokeStyle = 'rgba(255,255,255,0.75)';
        g.strokeRect(x0 + 0.5, ri * ROW_H + 0.5, x1 - x0 - 1, ROW_H - 2);
        const dt = dragRef.current?.mode === 'move' ? dragRef.current.dt ?? 0 : 0;
        if (dt) {
          g.setLineDash([4, 3]);
          g.strokeStyle = '#ffd060';
          g.strokeRect(x0 + dt * a.pxPerFrame + 0.5, ri * ROW_H + 0.5, x1 - x0 - 1, ROW_H - 2);
          g.setLineDash([]);
        }
      });
    }
    const drop = dropRef.current;
    if (drop) paintDropPreview(g, a, drop.y, ROW_H, drop.plan.start, drop.length, drop.ok, drop.plan.kind === 'newLayer');
    drawPlayhead(g, a, st.frame, H, 'rgba(255,90,79,0.9)');
  }

  function drawAudioRow(g: CanvasRenderingContext2D, t: AudioTrack, y: number, w: number, a: TimeAxis) {
    const d = docStore.doc;
    const fps = d.settings.fps;
    g.fillStyle = 'rgba(63,179,168,0.10)';
    g.fillRect(0, y, w, ROW_H - 1);
    // clips (editor/frames/audio.ts); edit them in the Timeline's Audio tab
    if (Array.isArray(t.clips)) return drawAudioTrackRow(g, d, t, y, w, ROW_H, a);
    const peaks = audioPeaks(d, t);
    if (!peaks || t.offset === undefined) {
      g.fillStyle = '#7fa';
      g.fillText('decoding…', 6, y + ROW_H / 2);
      return;
    }
    const mid = y + ROW_H / 2;
    g.fillStyle = t.muted ? 'rgba(160,160,160,0.5)' : '#3fb3a8';
    const bucketsPerPx = PEAKS_PER_SECOND / fps / a.pxPerFrame;
    for (let x = 0; x < w; x++) {
      const tSec = (a.scrollX + x / a.pxPerFrame - t.offset) / fps;
      if (tSec < 0) continue;
      const b0 = Math.floor(tSec * PEAKS_PER_SECOND);
      if (b0 >= peaks.length) break;
      let m = 0;
      for (let b = b0; b < Math.min(peaks.length, b0 + Math.max(1, Math.ceil(bucketsPerPx))); b++) m = Math.max(m, peaks[b]);
      const hh = Math.max(0.5, m * (ROW_H / 2 - 3));
      g.fillRect(x, mid - hh, 1, hh * 2);
    }
  }

  // ---- input helpers
  const local = (e: { clientX: number; clientY: number }, c: HTMLCanvasElement) => {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const clampFrame = (f: number) => Math.max(0, Math.min(docStore.doc.settings.frames - 1, f));

  // ruler: scrub / markers
  const onRulerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    capture(c, e.pointerId);
    const [x] = local(e, c);
    const f = clampFrame(xToFrame(axis(), x));
    if (e.shiftKey && ops.markers().some((m) => m.frame === f)) return ops.removeMarkerOp(f);
    dragRef.current = { mode: 'scrub', pointerId: e.pointerId, rowA: -1, frameA: f };
    setScrubbing(true);
    useEditor.getState().setFrame(f);
  };
  const onRulerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    if (!dg || dg.mode !== 'scrub' || dg.pointerId !== e.pointerId) return;
    const [x] = local(e, e.currentTarget);
    useEditor.getState().setFrame(clampFrame(xToFrame(axis(), x)));
  };
  const onRulerUp = () => {
    if (dragRef.current?.mode === 'scrub') {
      dragRef.current = null;
      setScrubbing(false);
    }
  };

  // cells
  const hit = (e: { clientX: number; clientY: number }) => {
    const c = cellsRef.current!;
    const [x, y] = local(e, c);
    const ri = Math.floor(y / ROW_H);
    return { x, ri, row: rows()[ri] as Row | undefined, f: clampFrame(xToFrame(axis(), x)) };
  };

  const onCellsDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const c = e.currentTarget;
    c.focus();
    capture(c, e.pointerId);
    const { x, ri, row, f } = hit(e);
    if (!row) return;
    if (row.kind === 'audio') {
      dragRef.current = { mode: 'scrub', pointerId: e.pointerId, rowA: ri, frameA: f };
      setScrubbing(true);
      useEditor.getState().setFrame(f);
      return;
    }
    const layer = row.layer;
    useEditor.setState({ activeLayerId: layer.id });
    const a = axis();
    // comp layer: clips (select, move, trim, stretch, box select) instead of cells
    if (isCompLayer(layer)) {
      lastHitRef.current = 'clip';
      useFrames.getState().setSelection(null);
      const h = clipLanes.hitClip(layer, x, a);
      if (h) {
        if (layer.locked) compOps.selectClips([h.clip.id], e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace');
        else dragRef.current = { mode: 'clip', pointerId: e.pointerId, rowA: ri, frameA: f, clip: beginClipDrag(e, x, h) };
        return;
      }
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey) compOps.selectClips([]);
      useEditor.getState().setFrame(f);
      dragRef.current = { mode: 'select', pointerId: e.pointerId, rowA: ri, frameA: f, clipBox: true };
      return;
    }
    lastHitRef.current = 'cell';
    // cells and clips are not selected together: a click on a drawing layer drops selected clips
    const clipSel = compOps.selectedClipIds();
    if (clipSel.length) useEditor.getState().setSelection(useEditor.getState().selection.filter((id) => !clipSel.includes(id)));
    if (cellDownHandlers.some((hd) => hd({ layer, frame: f, x, yInRow: e.clientY - c.getBoundingClientRect().top - ri * ROW_H, h: ROW_H, axis: a, event: e }))) {
      dragRef.current = null;
      return;
    }
    // hold edge
    if (!layer.locked && !layer.persistent) {
      const edge = layer.drawings.find((d) => Math.abs(frameToX(a, end(d)) - x) <= EDGE_PX);
      if (edge) {
        docStore.beginGesture('Change hold');
        dragRef.current = { mode: 'hold', pointerId: e.pointerId, rowA: ri, frameA: f, layerId: layer.id, drawingId: edge.id, startLen: edge.length };
        return;
      }
    }
    const fs = useFrames.getState();
    const sel = fs.selection;
    if (sel && !e.shiftKey && sel.layerIds.includes(layer.id) && f >= sel.from && f <= sel.to && !layer.locked) {
      dragRef.current = { mode: 'move', pointerId: e.pointerId, rowA: ri, frameA: f, dt: 0 };
      return;
    }
    if (e.shiftKey && sel) {
      extendSelection(ri, f, sel.layerIds, sel.from);
      dragRef.current = { mode: 'select', pointerId: e.pointerId, rowA: rowIndexOf(sel.layerIds[0]), frameA: sel.from };
      return;
    }
    fs.setSelection({ layerIds: [layer.id], from: f, to: f });
    useEditor.getState().setFrame(f);
    dragRef.current = { mode: 'select', pointerId: e.pointerId, rowA: ri, frameA: f };
  };

  const rowIndexOf = (layerId: string) => rows().findIndex((r) => r.kind === 'layer' && r.layer.id === layerId);

  function extendSelection(ri: number, f: number, anchorIds: string[], anchorFrame: number) {
    const list = rows();
    const ra = rowIndexOf(anchorIds[0]);
    const lo = Math.min(ra, ri), hi = Math.max(ra, ri);
    const ids = list.slice(lo, hi + 1).filter((r): r is Extract<Row, { kind: 'layer' }> => r.kind === 'layer').map((r) => r.layer.id);
    useFrames.getState().setSelection({ layerIds: ids, from: Math.min(anchorFrame, f), to: Math.max(anchorFrame, f) });
  }

  const onCellsMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    const c = e.currentTarget;
    if (!dg) {
      // cursor feedback for hold edges
      const { x, row } = hit(e);
      const a = axis();
      if (row?.kind === 'layer' && isCompLayer(row.layer)) {
        c.style.cursor = clipCursor(clipLanes.hitClip(row.layer, x, a), e.altKey);
        return;
      }
      const onEdge = row?.kind === 'layer' && !row.layer.persistent && row.layer.drawings.some((d) => Math.abs(frameToX(a, end(d)) - x) <= EDGE_PX);
      c.style.cursor = onEdge ? 'ew-resize' : 'default';
      return;
    }
    if (dg.pointerId !== e.pointerId) return;
    const { ri, f, x } = hit(e);
    const a = axis();
    if (dg.mode === 'scrub') useEditor.getState().setFrame(f);
    else if (dg.mode === 'clip' && dg.clip) {
      const r = rows()[ri];
      moveClipDrag(dg.clip, x, a, r?.kind === 'layer' ? r.layer : undefined);
    } else if (dg.mode === 'select') {
      const list = rows();
      const lo = Math.max(0, Math.min(dg.rowA, ri)), hi = Math.min(list.length - 1, Math.max(dg.rowA, ri));
      const ids = list.slice(lo, hi + 1).filter((r): r is Extract<Row, { kind: 'layer' }> => r.kind === 'layer').map((r) => r.layer.id);
      if (dg.clipBox) {
        // a box begun on a comp layer selects the clips it touches
        if (ids.length > 1 || f !== dg.frameA) compOps.selectClips(clipsInBox(ids, Math.min(dg.frameA, f), Math.max(dg.frameA, f)), e.shiftKey || e.ctrlKey || e.metaKey ? 'add' : 'replace');
        return;
      }
      useFrames.getState().setSelection({ layerIds: ids, from: Math.min(dg.frameA, f), to: Math.max(dg.frameA, f) });
      useEditor.getState().setFrame(f);
    } else if (dg.mode === 'hold') {
      const l = docStore.doc.layers.find((q) => q.id === dg.layerId);
      const d = l?.drawings.find((q) => q.id === dg.drawingId);
      if (!d) return;
      const len = Math.max(1, Math.round((x / a.pxPerFrame + a.scrollX) - d.start));
      if (len !== d.length) ops.setHoldDrag(dg.layerId!, dg.drawingId!, len);
    } else if (dg.mode === 'move') {
      dg.dt = f - dg.frameA;
      drawRef.current();
    }
  };

  const onCellsUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dg = dragRef.current;
    if (!dg || dg.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (dg.mode === 'clip' && dg.clip) endClipDrag(dg.clip);
    else if (dg.mode === 'hold') docStore.endGesture();
    else if (dg.mode === 'scrub') setScrubbing(false);
    else if (dg.mode === 'move') {
      const sel = useFrames.getState().selection;
      if (sel && dg.dt) {
        if (e.altKey) {
          // Alt+drag copies
          ops.copyCellsOp();
          useEditor.getState().setFrame(Math.max(0, sel.from + dg.dt));
          ops.pasteCellsOp();
        } else ops.moveCellsOp(sel, dg.dt);
      } else {
        const { row, f } = hit(e);
        if (row?.kind === 'layer') useFrames.getState().setSelection({ layerIds: [row.layer.id], from: f, to: f });
        useEditor.getState().setFrame(f);
      }
      drawRef.current();
    }
  };

  const onCellsDouble = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { row, f, x } = hit(e);
    if (row?.kind !== 'layer') return;
    if (isCompLayer(row.layer)) {
      // double-click a clip: open its comp at the frame it shows here
      const h = clipLanes.hitClip(row.layer, x, axis());
      if (h) compOps.openClip(h.clip.id, Math.max(h.clip.start, Math.min(h.clip.start + h.clip.length - 1, f)));
      return;
    }
    useEditor.setState({ activeLayerId: row.layer.id });
    useEditor.getState().setFrame(f);
    ops.newDrawingOp();
  };

  /** Timeline keys for clips (after a click on a comp layer). True when handled. */
  function clipKey(e: React.KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const ids = compOps.selectedClipIds();
    if (k === 'delete' || k === 'backspace') compOps.deleteClipsUi(ids.length ? ids : undefined);
    else if (ctrl && k === 'c') compOps.copyClips(false, ids.length ? ids : undefined);
    else if (ctrl && k === 'x') compOps.copyClips(true, ids.length ? ids : undefined);
    else if (ctrl && k === 'v') compOps.pasteClips();
    else if (ctrl && k === 'd') compOps.duplicateClips(ids.length ? ids : undefined);
    else if (!ctrl && !e.altKey && k === 's') compOps.splitClipsAtPlayhead(ids.length ? ids : undefined);
    else if (k === 'escape') compOps.selectClips([]);
    else return false;
    return true;
  }

  /** The right-click menu of a comp layer (comps/ClipMenu.tsx). */
  const onCellsContext = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { row, f, x } = hit(e);
    if (row?.kind !== 'layer' || !isCompLayer(row.layer)) return;
    lastHitRef.current = 'clip';
    useEditor.setState({ activeLayerId: row.layer.id });
    const h = clipLanes.hitClip(row.layer, x, axis());
    if (h && !compOps.selectedClipIds().includes(h.clip.id)) compOps.selectClips([h.clip.id]);
    const clipIds = h ? compOps.selectedClipIds() : [];
    useCompsUi.setState({ menu: { x: e.clientX, y: e.clientY, clipIds, layerId: row.layer.id, frame: f } });
  };

  /** A comp dragged from the Comps panel: where it lands (preview), and the drop. */
  const dropAt = (e: React.DragEvent<HTMLCanvasElement>) => {
    const compId = useCompsUi.getState().selectedComp;
    if (!compId) return null;
    const c = e.currentTarget;
    const [x, y] = local(e, c);
    const list = rows();
    const ri = Math.min(Math.max(0, Math.floor(y / ROW_H)), list.length);
    const length = compFrames(docStore.doc, compId);
    const plan = clipLanes.dropPlan(
      list.map((r) => (r.kind === 'layer' ? { layer: r.layer } : {})),
      ri,
      y - ri * ROW_H,
      ROW_H,
      clampFrame(xToFrame(axis(), x)),
      length,
    );
    const refusal = compOps.placeRefusal(compId);
    const rowY = plan.kind === 'clip' ? ri * ROW_H : y - ri * ROW_H > ROW_H / 2 ? (ri + 1) * ROW_H - ROW_H / 2 : ri * ROW_H - ROW_H / 2;
    return { compId, plan, refusal, preview: { plan, y: Math.max(0, rowY), length, ok: !refusal } };
  };
  const onCellsDragOver = (e: React.DragEvent<HTMLCanvasElement>) => {
    if (!e.dataTransfer.types.includes(COMP_DRAG_TYPE)) return;
    e.preventDefault();
    const at = dropAt(e);
    e.dataTransfer.dropEffect = at && !at.refusal ? 'copy' : 'none';
    dropRef.current = at?.preview ?? null;
    drawRef.current();
  };
  const onCellsDragLeave = () => {
    if (!dropRef.current) return;
    dropRef.current = null;
    drawRef.current();
  };
  const onCellsDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
    if (!e.dataTransfer.types.includes(COMP_DRAG_TYPE)) return;
    e.preventDefault();
    const id = e.dataTransfer.getData(COMP_DRAG_TYPE);
    if (id) useCompsUi.setState({ selectedComp: id });
    const at = dropAt(e);
    dropRef.current = null;
    drawRef.current();
    if (!at) return;
    if (at.refusal) return compOps.note(at.refusal);
    lastHitRef.current = 'clip';
    compOps.addCompToTimeline(at.compId, at.plan);
    e.currentTarget.focus();
  };

  // keep the playhead visible while playing / stepping
  useEffect(
    () =>
      useEditor.subscribe((s, p) => {
        if (s.frame === p.frame) return;
        const fs = useFrames.getState();
        const c = cellsRef.current;
        if (!c) return;
        const visible = c.clientWidth / fs.pxPerFrame;
        if (s.frame < fs.scrollX) useFrames.setState({ scrollX: Math.max(0, s.frame - 2) });
        else if (s.frame >= fs.scrollX + visible - 1) useFrames.setState({ scrollX: Math.max(0, s.frame - visible + 3) });
      }),
    [],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    let done = true;
    const dg = dragRef.current;
    if (k === 'Escape' && dg?.mode === 'clip' && dg.clip) {
      // Escape during a clip drag puts everything back
      cancelClipDrag(dg.clip);
      dragRef.current = null;
    } else if (lastHitRef.current === 'clip' && clipKey(e)) {
      // keys act on the selected clips (or the clip at the playhead on the active comp layer)
    } else if (ctrl && k.toLowerCase() === 'v' && pasteMeansClips()) compOps.pasteClips();
    else if (k === 'Delete' || k === 'Backspace') ops.deleteCellsOp(e.shiftKey);
    else if (ctrl && k.toLowerCase() === 'c') ops.copyCellsOp();
    else if (ctrl && k.toLowerCase() === 'x') ops.copyCellsOp(true);
    else if (ctrl && k.toLowerCase() === 'v') ops.pasteCellsOp();
    else if (ctrl && k.toLowerCase() === 'd') ops.duplicateDrawingOp();
    else if (k === 'Escape') useFrames.getState().setSelection(null);
    else done = false;
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div className="pdf-root">
      <Toolbar onToggleOnionPop={() => setPop((v) => !v)} />
      {pop && <OnionPop onClose={() => setPop(false)} />}
      <div className="pdf-body">
        <div className="pdf-grid">
          <div className="pdf-corner">
            <span className="pdf-label">Layers</span>
          </div>
          <div className="pdf-ruler-wrap" ref={rulerWrapRef}>
            <canvas
              ref={rulerRef}
              onPointerDown={onRulerDown}
              onPointerMove={onRulerMove}
              onPointerUp={onRulerUp}
              onPointerCancel={onRulerUp}
              onDoubleClick={(e) => {
                const [x] = local(e, e.currentTarget);
                const f = clampFrame(xToFrame(axis(), x));
                const label = window.prompt('Marker note', '');
                if (label !== null) ops.addMarkerOp(label, f);
              }}
            />
          </div>
          <div className="pdf-headers">
            {rowList.map((r) =>
              r.kind === 'layer' ? <LayerHeader key={r.layer.id} layer={r.layer} active={r.layer.id === activeId} /> : <AudioHeader key={r.track.id} track={r.track} />,
            )}
          </div>
          <div className="pdf-cells-wrap" ref={wrapRef}>
            <canvas
              ref={cellsRef}
              tabIndex={0}
              onPointerDown={onCellsDown}
              onPointerMove={onCellsMove}
              onPointerUp={onCellsUp}
              onPointerCancel={onCellsUp}
              onDoubleClick={onCellsDouble}
              onKeyDown={onKeyDown}
              onContextMenu={onCellsContext}
              onDragOver={onCellsDragOver}
              onDragLeave={onCellsDragLeave}
              onDrop={onCellsDrop}
            />
            <ClipMenu />
          </div>
          <EffectsLanes />
        </div>
      </div>
    </div>
  );
}
