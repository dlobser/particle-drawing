/**
 * Line Curves strip (spec "brush" > Per-line curves): the selected stroke unrolled left to right
 * with one lane per channel. Lanes edit with the shared CurveEditor; ✎ draws a section freehand.
 * Smooth / scale / offset / flip / invert per lane; copy/paste all channels between strokes;
 * edits apply to every selected stroke (in normalised length); Re-run dynamics from the raw recording.
 */
import { openDriversPanel } from '../drivers/DriverMenu';
import { useRef, useState } from 'react';
import { buildChannelCurves, clone, type Stroke } from '../../core';
import { channelNeutral } from '../../core/channels';
import { evaluateCurve1D, type Curve1D } from '../../curves/curve1d';
import { commitStrokeEdits } from '../shapekeys/shapeKeys';
import { selectedStrokes } from '../edit/editActions';
import { LANES, markManualEdit, rerunWithOffsets, type DynamicsBase, flipCurve1D, invertCurve1D, offsetCurve1D, replaceSection, scaleCurve1D, smoothCurve1D } from '../edit/lineCurves';
import { rawPenSamples } from '../edit/ops';
import { Btn } from '../edit/ui';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { CurveEditor } from '../widgets/CurveEditor';
import type { EditPhase } from '../widgets/NumberField';
import { registerPanel } from './registry';

let channelClipboard: Record<string, Curve1D> | null = null;

const neutralCurve = (id: string): Curve1D => ({ keys: [[0, channelNeutral(id)], [1, channelNeutral(id)]] });

/** Apply a per-stroke channel transform to all selected strokes. */
function applyAll(id: string, fn: (c: Curve1D, s: Stroke) => Curve1D, label: string) {
  const next = selectedStrokes().map((s) => markManualEdit(s, { ...clone(s), channels: { ...s.channels, [id]: fn(s.channels?.[id] ?? neutralCurve(id), s) } }));
  if (next.length) docStore.execute(commitStrokeEdits(next, label));
}

function setCurve(id: string, c: Curve1D, phase: EditPhase) {
  const label = `Edit ${id} curve`;
  if (phase === 'start') docStore.beginGesture(label);
  if (phase === 'end') {
    docStore.endGesture();
    return;
  }
  applyAll(id, () => clone(c), label);
}

function Unrolled({ stroke }: { stroke: Stroke }) {
  const w = stroke.channels?.width ?? neutralCurve('width');
  const op = stroke.channels?.opacity;
  const max = Math.max(1, ...w.keys.map((k) => k[1]));
  const n = 120;
  const top: string[] = [], bot: string[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const h = (evaluateCurve1D(w, u) / max) * 14;
    top.push(`${(u * 1000).toFixed(1)},${(16 - h).toFixed(2)}`);
    bot.unshift(`${(u * 1000).toFixed(1)},${(16 + h).toFixed(2)}`);
  }
  const [r, g, b] = stroke.color;
  const alpha = op ? evaluateCurve1D(op, 0.5) : 1;
  return (
    <svg viewBox="0 0 1000 32" preserveAspectRatio="none" style={{ width: '100%', height: 32, display: 'block' }} aria-label="Stroke unrolled">
      <polygon points={[...top, ...bot].join(' ')} fill={`rgba(${r * 255},${g * 255},${b * 255},${Math.max(0.25, alpha)})`} />
    </svg>
  );
}

function FreehandLane({ id, range, height, onDone }: { id: string; range: [number, number]; height: number; onDone(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pts = useRef<[number, number][]>([]);
  const toVal = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    const u = (e.clientX - r.left - 8) / Math.max(1, r.width - 16);
    const v = range[0] + (1 - (e.clientY - r.top - 8) / Math.max(1, r.height - 16)) * (range[1] - range[0]);
    return [Math.min(1, Math.max(0, u)), v];
  };
  const draw = () => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    c.width = c.clientWidth;
    c.height = c.clientHeight;
    g.clearRect(0, 0, c.width, c.height);
    g.strokeStyle = '#ff9a1a';
    g.lineWidth = 2;
    g.beginPath();
    pts.current.forEach(([u, v], i) => {
      const x = 8 + u * (c.width - 16), y = 8 + (1 - (v - range[0]) / (range[1] - range[0])) * (c.height - 16);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.stroke();
  };
  return (
    <canvas
      ref={ref}
      title="Draw over the lane to replace that section"
      style={{ position: 'absolute', inset: 0, width: '100%', height, cursor: 'crosshair', background: 'rgba(255,154,26,0.06)', touchAction: 'none' }}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        pts.current = [toVal(e)];
        draw();
      }}
      onPointerMove={(e) => {
        if (!pts.current.length || !e.buttons) return;
        const ev = e.nativeEvent.getCoalescedEvents?.() ?? [];
        if (ev.length) for (const c of ev) pts.current.push(toVal({ clientX: c.clientX, clientY: c.clientY } as React.PointerEvent));
        else pts.current.push(toVal(e));
        draw();
      }}
      onPointerUp={() => {
        const p = pts.current;
        pts.current = [];
        if (p.length > 1) applyAll(id, (c) => replaceSection(c, p, channelNeutral(id)), `Redraw ${id}`);
        onDone();
      }}
    />
  );
}

function Lane({ lane, stroke }: { lane: (typeof LANES)[number]; stroke: Stroke }) {
  const [draw, setDraw] = useState(false);
  const c = stroke.channels?.[lane.id];
  const value = c ?? neutralCurve(lane.id);
  const range = lane.range(c);
  const h = 76;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: 6, alignItems: 'start', marginBottom: 2 }}>
      <div>
        <div className={c ? '' : 'pd-muted'} style={{ fontSize: 12 }}>{lane.label}</div>
        <div className="pd-buttons" style={{ flexWrap: 'wrap', gap: 2 }}>
          <Btn active={draw} title="Freehand: draw a section" onClick={() => setDraw(!draw)}>✎</Btn>
          <Btn title="Smooth" onClick={() => applyAll(lane.id, (x) => smoothCurve1D(x), `Smooth ${lane.id}`)}>~</Btn>
          <Btn title="Scale x1.1" onClick={() => applyAll(lane.id, (x) => scaleCurve1D(x, 1.1), `Scale ${lane.id}`)}>×↑</Btn>
          <Btn title="Scale x0.9" onClick={() => applyAll(lane.id, (x) => scaleCurve1D(x, 0.9), `Scale ${lane.id}`)}>×↓</Btn>
          <Btn title="Offset up" onClick={() => applyAll(lane.id, (x) => offsetCurve1D(x, (range[1] - range[0]) * 0.05), `Offset ${lane.id}`)}>+</Btn>
          <Btn title="Offset down" onClick={() => applyAll(lane.id, (x) => offsetCurve1D(x, -(range[1] - range[0]) * 0.05), `Offset ${lane.id}`)}>−</Btn>
          <Btn title="Flip along the line" onClick={() => applyAll(lane.id, flipCurve1D, `Flip ${lane.id}`)}>⇄</Btn>
          <Btn title="Invert values" onClick={() => applyAll(lane.id, invertCurve1D, `Invert ${lane.id}`)}>⇅</Btn>
          <Btn title="Drive this channel along the line with an expression, audio, noise or a wave. In expressions, u is the position along the line (0 to 1) and time is in seconds, e.g.  = value * (1 + 0.5 * sin(u * 40 - time * 6))" onClick={() => openDriversPanel(stroke.id, `channels.${lane.id}`, `${lane.label} along the line`)}>ƒ</Btn>
        </div>
      </div>
      <div style={{ position: 'relative' }}>
        <CurveEditor value={value} yRange={range} height={h} fill={lane.id === 'width'} onChange={(n, ph) => setCurve(lane.id, n, ph)} />
        {draw ? <FreehandLane id={lane.id} range={range} height={h} onDone={() => setDraw(false)} /> : null}
      </div>
    </div>
  );
}

function rerunDynamics() {
  const brush = useEditor.getState().brush;
  const next = selectedStrokes()
    .filter((s) => s.raw?.count)
    .map((s) => {
      // manual channel edits since the curves were generated are kept as an offset layer
      const r = rerunWithOffsets(s.channels ?? {}, s.dynamicsBase as DynamicsBase | undefined, buildChannelCurves(rawPenSamples(s), brush, s.seed));
      const out = { ...clone(s), channels: r.channels } as Stroke;
      if (r.base) out.dynamicsBase = r.base;
      else delete out.dynamicsBase;
      return out;
    });
  if (next.length) docStore.execute(commitStrokeEdits(next, 'Re-run dynamics'));
  else useEditor.setState({ message: 'Re-run dynamics needs strokes with a raw recording.' });
}

function LineCurvesPanel() {
  useEditor((s) => s.revision);
  useEditor((s) => s.selection);
  const strokes = selectedStrokes();
  const [showAll, setShowAll] = useState(false);
  if (!strokes.length) return <p className="pd-muted">Select a stroke to edit its channel curves along its length.</p>;
  const s = strokes[0];
  const lanes = LANES.filter((l) => showAll || s.channels?.[l.id] || l.id === 'width' || l.id === 'opacity');
  return (
    <div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
        <span className="pd-muted">
          {strokes.length > 1 ? `${strokes.length} strokes: edits apply to all, showing the first.` : `Stroke ${s.id}`}
        </span>
        <span style={{ flex: 1 }} />
        <Btn active={showAll} onClick={() => setShowAll(!showAll)} title="Show every channel lane">All lanes</Btn>
        <Btn onClick={() => (channelClipboard = clone(s.channels ?? {}))} title="Copy all channel curves">Copy</Btn>
        <Btn
          disabled={!channelClipboard}
          title="Paste channel curves onto the selected strokes"
          onClick={() => {
            const cb = channelClipboard;
            if (!cb) return;
            docStore.execute(commitStrokeEdits(strokes.map((x) => markManualEdit(x, { ...clone(x), channels: { ...x.channels, ...clone(cb) } })), 'Paste channel curves'));
          }}
        >
          Paste
        </Btn>
        <Btn onClick={rerunDynamics} title="Rebuild channel curves from the raw recording with the current brush (manual channel edits are kept as an offset on top)">
          Re-run dynamics
        </Btn>
      </div>
      <div style={{ marginLeft: 98 }}>
        <Unrolled stroke={s} />
      </div>
      {lanes.map((l) => (
        <Lane key={l.id} lane={l} stroke={s} />
      ))}
    </div>
  );
}

registerPanel({ id: 'lineCurves', title: 'Line Curves', area: 'bottom', order: 30, component: LineCurvesPanel, workspaces: ['draw', 'edit'] });
