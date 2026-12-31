/**
 * "Shape keys" section (Edit panel; a short version in the Tween panel): Key shape, options, the first
 * selected stroke's keys (frame, type, jump to, update from current, delete), the timing curve of the
 * segment under the playhead, Remove all shape keys.
 */
import type { Curve1D } from '../../curves/curve1d';
import { shapeKeysOf, shapeKeyType, shapeTrackFor, type ShapeKeyframe } from '../../core/tween/shapeKeys';
import { TIMING_PRESETS, TWEEN_KEY_TYPES, type TweenKeyType } from '../../curves/tweenTiming';
import { Btn, Check, Select } from '../edit/ui';
import { useKeys } from '../keys/keyStore';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { CurveEditor } from '../widgets/CurveEditor';
import {
  deleteShapeKey, keyShapeSelected, pendingShape, removeAllShapeKeys, setShapeKeyField, setShapeKeyTypes, updateKeyFromCurrent, useShapeKeyPrefs,
} from './shapeKeys';
import { tip } from '../shell/tip';

const TYPE_OPTIONS = TWEEN_KEY_TYPES.map((t) => [t, t[0].toUpperCase() + t.slice(1)] as [TweenKeyType, string]);
const LINEAR: Curve1D = { keys: [[0, 0, 1, 1], [1, 1, 1, 1]] };

export function ShapeKeysSection({ compact = false }: { compact?: boolean }) {
  useEditor((s) => s.revision);
  useKeys((s) => s.pending);
  const frame = useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const prefs = useShapeKeyPrefs();
  const strokeId = selection.find((id) => docStore.doc.strokes.some((s) => s.id === id));
  const track = strokeId ? shapeTrackFor(docStore.doc, strokeId) : undefined;
  const keys = shapeKeysOf(track);
  const pending = strokeId ? !!pendingShape(strokeId) : false;
  const onKey = keys.find((k) => Math.abs(k.t - frame) < 1e-3);
  // segment under the playhead (its timing curve lives on the key that starts it)
  let segStart: ShapeKeyframe | undefined, segEnd: ShapeKeyframe | undefined;
  for (let i = 0; i + 1 < keys.length; i++) if (frame >= keys[i].t && frame < keys[i + 1].t) [segStart, segEnd] = [keys[i], keys[i + 1]];
  const state = !strokeId ? '' : pending ? 'changed, not keyed (Key shape to keep it; changing frame discards it)' : onKey ? `key on frame ${frame}` : keys.length ? 'between keys (interpolated)' : 'no shape keys';
  return (
    <div>
      <div className="pd-group">Shape keys</div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <Btn onClick={() => void keyShapeSelected()} disabled={!strokeId} title={tip("Store the selected strokes' shape at this frame", 'action:shapeKeys.key')}>
          {pending ? '◆ Key shape (changed)' : 'Key shape'}
        </Btn>
        {keys.length ? <Btn onClick={() => removeAllShapeKeys()} title="Delete every shape key of the selected strokes; each keeps the shape it shows now">Remove all</Btn> : null}
      </div>
      {strokeId ? <p className="pd-muted">Frame {frame}: {state}</p> : <p className="pd-muted">Select a stroke to key its shape.</p>}
      {!compact ? (
        <>
          <div>
            <Check value={prefs.includeChannels} label="Include width/colour curves" title="Shape keys include the per-line channel curves (width, opacity...), base colour and dot width" onChange={(v) => prefs.set({ includeChannels: v })} />
          </div>
          <div>
            <Check value={prefs.selectedOnly} label="Key selected points only" title="At point level with some points selected, Key shape pins only those points; the others follow the neighbouring keys" onChange={(v) => prefs.set({ selectedOnly: v })} />
          </div>
        </>
      ) : null}
      {strokeId && keys.length ? (
        <table className="pd-table" style={{ width: '100%', fontSize: 11, marginTop: 4 }}>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id} style={Math.abs(k.t - frame) < 1e-3 ? { background: 'rgba(242,179,61,0.15)' } : undefined}>
                <td>
                  <button className="pd-btn pd-small" title="Go to this key" onClick={() => useEditor.getState().setFrame(k.t)}>{k.t}</button>
                </td>
                <td>
                  <Select value={shapeKeyType(k, 'out')} options={TYPE_OPTIONS} title="Interpolation through this key (both sides; Alt+K cycles)" onChange={(ty) => setShapeKeyTypes([{ strokeId, keyId: k.id! }], ty)} />
                </td>
                <td className="pd-muted">{k.shape.pins ? `${k.shape.pins.length} pts` : ''}{k.shape.channels ? '' : ' shape only'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="pd-btn pd-small" title="Replace this key's shape with what the stroke shows now" onClick={() => updateKeyFromCurrent(strokeId, k.id!)}>⟳</button>
                  <button className="pd-btn pd-small" title="Delete this key" onClick={() => deleteShapeKey(strokeId, k.id!)}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {!compact && strokeId && segStart && segEnd ? (
        <>
          <div className="pd-buttons" style={{ marginTop: 4 }}>
            <span className="pd-muted">Segment {segStart.t} → {segEnd.t}</span>
            {segStart.timing ? <Btn onClick={() => setShapeKeyField(strokeId, segStart!.id!, { timing: undefined }, 'Clear shape timing')}>Clear timing</Btn> : null}
          </div>
          <CurveEditor
            value={segStart.timing ?? LINEAR}
            presets={TIMING_PRESETS as Record<string, Curve1D>}
            height={90}
            label="Timing (progress → pose)"
            marker={(frame - segStart.t) / (segEnd.t - segStart.t)}
            onChange={(c, phase) => {
              if (phase === 'start') docStore.beginGesture('Shape timing');
              setShapeKeyField(strokeId, segStart!.id!, { timing: c }, 'Shape timing');
              if (phase === 'end') docStore.endGesture();
            }}
          />
        </>
      ) : null}
    </div>
  );
}
