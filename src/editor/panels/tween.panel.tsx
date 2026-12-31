/**
 * Tween panel (editor/tween): everything about inbetweening the active layer's key drawings in one
 * place: on/off, the key type at the current frame (in/out, custom speeds), the segment's timing curve,
 * arc and on/off, missing-partner mode, on twos, pairing tools, make key / bake / remove; plus morph
 * and blend shortcuts for selected strokes.
 */
import type { ReactNode } from 'react';
import type { Layer } from '../../core';
import { readTween, tweenEnabled, tweenKeys, keySides, type MissingMode, type TweenData } from '../../core/tween';
import type { Curve1D } from '../../curves/curve1d';
import { TIMING_PRESETS, type TweenKeyType } from '../../curves/tweenTiming';
import { activeLayer } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { KEY_GLYPH, KEY_LABEL, TWEEN_COLOR } from '../tween/framesDecor';
import { segmentFor } from '../tween/model';
import { bakeOp, bouncingBallOp, makeKeyOp, removeTweenOp, repairOp, setKeySpeedOp, setKeyTypeOp, setOptionOp, setSegmentOp, toggleTweenOp, useTweenPrefs } from '../tween/ops';
import { currentPairs, cycleReverse, unpair } from '../tween/pairsTool';
import { blendStrokesAction, morphToAction, selectedStrokes } from '../tween/strokeOps';
import { usePairsTool } from '../tools/tweenPairs.tool';
import { CurveEditor } from '../widgets/CurveEditor';
import { NumberField } from '../widgets/NumberField';
import { ShapeKeysSection } from '../shapekeys/ShapeKeysSection';
import { registerPanel } from './registry';
import '../tween/framesDecor';
import { tip } from '../shell/tip';

const big = { minHeight: 30, minWidth: 34 };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--pd-muted)', margin: '6px 0 4px' }}>{title}</div>
      {children}
    </div>
  );
}

function B(p: { onClick(): void; children: ReactNode; title?: string; on?: boolean; disabled?: boolean }) {
  return (
    <button className="pd-btn pd-small" style={{ ...big, borderColor: p.on ? TWEEN_COLOR : undefined, color: p.on ? TWEEN_COLOR : undefined }} title={p.title} disabled={p.disabled} onClick={p.onClick}>
      {p.children}
    </button>
  );
}

const TYPES: TweenKeyType[] = ['smooth', 'linear', 'flat', 'hold', 'custom'];

function KeySection({ layer, t, drawingId }: { layer: Layer; t: TweenData; drawingId: string }) {
  const d = layer.drawings.find((x) => x.id === drawingId)!;
  const sides = keySides(t, drawingId);
  const both = sides.in.type === sides.out.type ? sides.in.type : null;
  const row = (side: 'both' | 'in' | 'out', cur: TweenKeyType | null) => (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center', marginBottom: 3, flexWrap: 'wrap' }}>
      <span className="pd-muted" style={{ width: 34 }}>{side === 'both' ? 'Key' : side === 'in' ? 'In' : 'Out'}</span>
      {TYPES.map((ty) => (
        <B key={ty} on={cur === ty} title={`${KEY_LABEL[ty]}${side === 'both' ? '' : ` (${side} side only)`}`} onClick={() => setKeyTypeOp(layer.id, drawingId, ty, side)}>
          {KEY_GLYPH[ty]}
        </B>
      ))}
    </div>
  );
  return (
    <Section title={`Key at frame ${d.start}`}>
      {row('both', both)}
      {row('in', sides.in.type)}
      {row('out', sides.out.type)}
      <div className="pd-muted" style={{ fontSize: 10, margin: '2px 0 4px' }}>{KEY_LABEL[both ?? sides.out.type]}. Alt+K cycles smooth / linear / flat / hold.</div>
      {(sides.in.type === 'custom' || sides.out.type === 'custom') && (
        <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: 4, alignItems: 'center' }}>
          {(['in', 'out'] as const).map((side) =>
            sides[side].type === 'custom' ? (
              <FragmentRow key={side} label={`${side === 'in' ? 'In' : 'Out'} speed`}>
                <NumberField
                  value={sides[side].speed ?? 1}
                  min={0}
                  max={4}
                  step={0.05}
                  defaultValue={1}
                  precision={2}
                  title="0 = full stop, 1 = smooth, 2 = twice as fast through the key"
                  onChange={(v, phase) => {
                    if (phase === 'start') docStore.beginGesture('Key speed');
                    setKeySpeedOp(layer.id, drawingId, side, v, `speed:${drawingId}:${side}`);
                    if (phase === 'end') docStore.endGesture();
                  }}
                />
              </FragmentRow>
            ) : null,
          )}
        </div>
      )}
    </Section>
  );
}

function FragmentRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span>{label}</span>
      <span>{children}</span>
    </>
  );
}

function SegmentSection({ layer, t, k1, k2 }: { layer: Layer; t: TweenData; k1: { id: string; start: number }; k2: { start: number } }) {
  const seg = t.segments?.[k1.id] ?? {};
  const timing: Curve1D = seg.timing ?? { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] };
  const frame = useEditor((s) => s.frame);
  const marker = frame > k1.start && frame < k2.start ? (frame - k1.start) / (k2.start - k1.start) : null;
  return (
    <Section title={`Segment ${k1.start} → ${k2.start}`}>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 4 }}>
        <B on={!seg.off} title="Inbetween this segment (off: the frames show whatever drawings are there)" onClick={() => setSegmentOp(layer.id, k1.id, { off: seg.off ? undefined : true }, seg.off ? 'Segment on' : 'Segment off')}>
          {seg.off ? 'Off' : 'On'}
        </B>
        <B on={!!seg.arc} title="Move along circular arcs about a pivot (swings, rotations)" onClick={() => {
          if (seg.arc) setSegmentOp(layer.id, k1.id, { arc: undefined }, 'Arc off');
          else {
            usePairsTool.getState().set({ mode: 'pivot' });
            useEditor.getState().setTool('tween-pairs');
            useEditor.setState({ message: 'Click the arc pivot in the viewport' });
          }
        }}>
          ⌒ Arc{seg.arc ? '' : '…'}
        </B>
        {seg.arc && (
          <B title="Pick the arc pivot again" onClick={() => {
            usePairsTool.getState().set({ mode: 'pivot' });
            useEditor.getState().setTool('tween-pairs');
          }}>
            Pivot…
          </B>
        )}
        {seg.timing && <B title="Remove the timing curve (straight progress)" onClick={() => setSegmentOp(layer.id, k1.id, { timing: undefined }, 'Clear timing')}>Clear timing</B>}
      </div>
      <CurveEditor
        value={timing}
        presets={TIMING_PRESETS as Record<string, Curve1D>}
        height={100}
        label="Timing (progress → pose)"
        marker={marker}
        onChange={(c, phase) => {
          if (phase === 'start') docStore.beginGesture('Segment timing');
          setSegmentOp(layer.id, k1.id, { timing: c }, 'Segment timing', `timing:${k1.id}`);
          if (phase === 'end') docStore.endGesture();
        }}
      />
    </Section>
  );
}

function PairsSection({ layer, k1 }: { layer: Layer; k1: { id: string } }) {
  const pairs = currentPairs(layer, k1.id);
  const keys = tweenKeys(layer);
  const i = keys.findIndex((k) => k.id === k1.id);
  const A = keys[i]?.strokes ?? [], Bs = keys[i + 1]?.strokes ?? [];
  const tool = useEditor((s) => s.toolId);
  return (
    <Section title={`Pairs (${pairs.filter((p) => p.a && p.b).length} paired)`}>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 4 }}>
        <B on={tool === 'tween-pairs'} title={tip('Show both keys overlaid with numbered strokes; click a stroke, then its partner', 'tool:tween-pairs')} onClick={() => {
          usePairsTool.getState().set({ mode: 'pairs' });
          useEditor.getState().setTool(tool === 'tween-pairs' ? 'brush' : 'tween-pairs');
        }}>
          ⇄ Pairs view
        </B>
        <B title="Pair stroke 1 with 1, 2 with 2… (drawing order)" onClick={() => repairOp(layer.id, k1.id, 'order')}>By order</B>
        <B title="Pair strokes whose centres are closest" onClick={() => repairOp(layer.id, k1.id, 'nearest')}>Nearest</B>
        <B title="Pair strokes of similar length and shape" onClick={() => repairOp(layer.id, k1.id, 'shape')}>Shape</B>
      </div>
      <div style={{ maxHeight: 150, overflow: 'auto' }}>
        {pairs.map((p, n) => (
          <div key={n} style={{ display: 'flex', gap: 4, alignItems: 'center', minHeight: 26 }}>
            <span style={{ width: 90 }}>
              {p.a ? `#${A.indexOf(p.a) + 1}` : '—'} ↔ {p.b ? `#${Bs.indexOf(p.b) + 1}` : '—'}
            </span>
            {p.a && p.b ? (
              <>
                <button className="pd-btn pd-small" title="Direction: auto → reversed → as drawn" onClick={() => cycleReverse(layer.id, k1.id, n)}>
                  {p.reverse === undefined ? 'dir auto' : p.reverse ? 'reversed' : 'as drawn'}
                </button>
                <button className="pd-btn pd-small" title="Unpair: both strokes use the missing-partner mode" onClick={() => unpair(layer.id, k1.id, n)}>Unpair</button>
              </>
            ) : (
              <span className="pd-muted">{(readTween(layer)?.missing ?? 'fade') === 'fade' ? 'fades' : (readTween(layer)?.missing ?? 'fade') === 'grow' ? 'grows / shrinks' : 'draws on / off'}</span>
            )}
          </div>
        ))}
      </div>
    </Section>
  );
}

function TweenPanel() {
  useEditor((s) => s.revision);
  const frame = useEditor((s) => s.frame);
  useEditor((s) => s.activeLayerId);
  useEditor((s) => s.selection);
  const prefs = useTweenPrefs();
  const layer = activeLayer();
  const strokes = selectedStrokes();
  const strokeTools = (
    <Section title="Selected strokes">
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <B disabled={!strokes.length} title={tip('Select A then B (or only A, then click B): A morphs into B with a keyable Morph value', 'action:tween.morphTo')} onClick={() => void morphToAction()}>Morph to…</B>
        <B disabled={!strokes.length} title={tip('N new strokes stepping from A to B', 'action:tween.blend')} onClick={() => void blendStrokesAction()}>Blend strokes…</B>
        <select className="pd-select pd-small" value={prefs.morphSource} title="What happens to the target stroke after Morph to" onChange={(e) => prefs.set({ morphSource: e.target.value as 'hide' | 'delete' | 'keep' })}>
          <option value="hide">then hide B</option>
          <option value="delete">then delete B</option>
          <option value="keep">keep B</option>
        </select>
      </div>
      <ShapeKeysSection compact />
    </Section>
  );
  if (!layer) return <div className="pd-panel-pad"><p className="pd-muted">No active layer.</p>{strokeTools}</div>;
  const t = readTween(layer);
  if (!t || !tweenEnabled(layer)) {
    return (
      <div className="pd-panel-pad" style={{ padding: 6 }}>
        <p style={{ marginTop: 0 }}>
          Draw a drawing, make a new drawing some frames later and draw it again <b>in the same order</b>.
          <br />
          <span className="pd-muted">Turn Tween on and the frames between are filled in, stroke 1 to stroke 1, 2 to 2…</span>
        </p>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          <B disabled={!!layer.persistent} title={tip('Animate > Tween between drawings; selected cells = only that range', 'action:tween.toggle')} onClick={toggleTweenOp}>Tween “{layer.name}”</B>
          <B title="Help > Bouncing ball tween: a 3-key example on a new layer" onClick={bouncingBallOp}>Try: bouncing ball</B>
        </div>
        {layer.persistent ? <p className="pd-muted">Persistent (keyed) layers are animated with keys; tweens work on frame-by-frame layers.</p> : null}
        {strokeTools}
      </div>
    );
  }
  const keys = tweenKeys(layer);
  const keyHere = keys.find((k) => k.start === frame);
  const seg = segmentFor(layer, frame) ?? (keyHere && keys.indexOf(keyHere) > 0 ? { index: keys.indexOf(keyHere) - 1, k1: keys[keys.indexOf(keyHere) - 1], k2: keyHere } : null);
  const between = seg && frame > seg.k1.start && frame < seg.k2.start;
  return (
    <div style={{ padding: 6 }}>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
        <B on title={tip('Turn the tween off (keys and settings stay)', 'action:tween.toggle')} onClick={toggleTweenOp}>Tween on</B>
        <span className="pd-muted">{layer.name}: {keys.length} keys{between ? ` · frame ${frame} is an in-between` : keyHere ? ` · frame ${frame} is a key` : ''}</span>
      </div>
      {keys.length < 2 && <p className="pd-muted">Add a second drawing on this layer (some frames later) to see in-betweens.</p>}
      {keyHere && <KeySection layer={layer} t={t} drawingId={keyHere.id} />}
      {seg && <SegmentSection layer={layer} t={t} k1={seg.k1} k2={seg.k2} />}
      <Section title="Layer tween">
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 4, alignItems: 'center' }}>
          <span title="Strokes without a partner in the other key">Missing partner</span>
          <select className="pd-select" value={t.missing ?? 'fade'} onChange={(e) => setOptionOp(layer.id, { missing: e.target.value as MissingMode }, 'Missing partner')}>
            <option value="fade">Fade in / out</option>
            <option value="grow">Grow from / shrink to a point</option>
            <option value="reveal">Draw on / off</option>
          </select>
          <span title="Hold each computed in-between for N frames">Stepping</span>
          <select className="pd-select" value={String(Math.max(1, Math.round(t.step ?? 1)))} onChange={(e) => setOptionOp(layer.id, { step: Number(e.target.value) }, 'Tween stepping')}>
            <option value="1">On ones</option>
            <option value="2">On twos</option>
            <option value="3">On threes</option>
            <option value="4">On fours</option>
          </select>
          <span title="Strokes with different Looks">Different Looks</span>
          <select className="pd-select" value={t.lookMode ?? 'switch'} onChange={(e) => setOptionOp(layer.id, { lookMode: e.target.value as 'switch' | 'blend' }, 'Tween Looks')}>
            <option value="switch">Switch at 50%</option>
            <option value="blend">Blend numbers (same style types)</option>
          </select>
          <span>Corners</span>
          <label title="Pin sharp corners of paired strokes so they do not slide along the line"><input type="checkbox" checked={t.matchCorners !== false} onChange={(e) => setOptionOp(layer.id, { matchCorners: e.target.checked }, 'Match corners')} /> match corners</label>
        </div>
      </Section>
      {seg && <PairsSection layer={layer} k1={seg.k1} />}
      <Section title="Make real">
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          <B disabled={!between} title="This in-between becomes a key drawing you can correct (splits the segment)" onClick={() => makeKeyOp()}>Make key here</B>
          <B title="Real drawings on every in-between frame (selected cells, or the whole layer); those segments switch off" onClick={() => bakeOp(1)}>Bake</B>
          <B title="Bake on twos" onClick={() => bakeOp(2)}>Bake on 2s</B>
          <B title="Remove the tween (key drawings stay)" onClick={removeTweenOp}>Remove</B>
        </div>
        <label style={{ display: 'block', marginTop: 6 }} title="Drawing on an in-between frame first turns the in-between into a key">
          <input type="checkbox" checked={prefs.makeKeyOnDraw} onChange={(e) => prefs.set({ makeKeyOnDraw: e.target.checked })} /> drawing on an in-between makes it a key first
        </label>
      </Section>
      {strokeTools}
    </div>
  );
}

registerPanel({ dynamic: 'tween', id: 'tween', title: 'Tween', area: 'right', order: 46, component: TweenPanel, workspaces: ['draw', 'animate'] });
