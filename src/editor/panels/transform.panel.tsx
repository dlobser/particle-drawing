/**
 * Transform panel: typed entry for the manipulator (translate / rotate / scale / pivot / rotation
 * order) of the first selected node or stroke, freeze and reset, manipulator settings (axis space,
 * size, snapping steps), and constraints of a selected node (look-at, follow path, parent, shake).
 */
import { KeyButton } from '../keys/KeyButton';
import { displayValue, editKeyable } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { completeTransform, getProperty, identityTransform, type Id, type SceneNode, type Transform, type Vec3 } from '../../core';
import { AXIS_SPACES, type AxisSpace } from '../gizmo/Gizmo';
import { findTransformable, useGizmoSettings } from '../gizmo/selectionGizmo';
import { useEditor } from '../state/editorStore';
import { editProperty } from '../state/edit';
import { docStore } from '../state/session';
import { constraintsOf } from '../../engine/scene/hierarchy';
import { freezeTransform, resetTransform, setConstraint } from '../viewport3d/sceneCommands';
import { NumberField } from '../widgets/NumberField';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pd-row">
      <label className="pd-label">{label}</label>
      <div className="pd-value">{children}</div>
      <span className="pd-key-spacer" />
    </div>
  );
}

function Vec({ value, onChange, def }: { value: Vec3; def: number; onChange(v: Vec3, phase: 'start' | 'change' | 'end' | 'commit'): void }) {
  return (
    <div className="pd-vec3">
      {[0, 1, 2].map((i) => (
        <NumberField key={i} value={value[i]} defaultValue={def} onChange={(x, ph) => onChange(value.map((c, j) => (j === i ? x : c)) as Vec3, ph)} />
      ))}
    </div>
  );
}

/** Keyable transform rows for a stroke: the registered stroke transform properties (strokeTransform.props.ts). */
const STROKE_TRANSFORM_ROWS: { key: 't' | 'r' | 's'; label: string; fallback: number }[] = [
  { key: 't', label: 'Translate', fallback: 0 },
  { key: 'r', label: 'Rotate', fallback: 0 },
  { key: 's', label: 'Scale', fallback: 1 },
];
const strokeTransformDef = (key: 't' | 'r' | 's') => getProperty('stroke', `transform.${key}`)!;

function StrokeTransform({ id, t, has }: { id: Id; t: Transform; has: boolean }) {
  useKeys((s) => s.pending);
  const frame = useEditor((s) => s.frame);
  // a stroke starts without a transform; make a whole one before a key button keys a part of it
  const ensure = () => {
    if (!has) editProperty(id, 'transform', identityTransform(), 'commit', 'Transform');
  };
  return (
    <>
      {STROKE_TRANSFORM_ROWS.map(({ key, label, fallback }) => {
        const def = strokeTransformDef(key);
        const shown = displayValue(id, def.path, def, t[key], frame) as Vec3;
        return (
          <div className="pd-row" key={key}>
            <label className="pd-label">{label}</label>
            <div className="pd-value">
              <Vec value={shown} def={fallback} onChange={(v, ph) => editKeyable(id, def.path, def, v, ph, `Change ${def.label}`)} />
            </div>
            <span onPointerDownCapture={ensure}>
              <KeyButton target={id} path={def.path} def={def} base={t[key]} />
            </span>
          </div>
        );
      })}
    </>
  );
}

const transformAnimated = (id: Id) => docStore.doc.tracks.some((tr) => tr.target === id && /^transform\.[trs]\.\d$/.test(tr.path) && tr.keys.length > 0);

/**
 * Reset: identity at the current frame. A keyed transform is reset through the keying workflow (its key
 * on a key frame, a key with Auto key, else pending), so the keys are not hidden under a changed base.
 */
function resetShown(id: Id, kind: 'node' | 'stroke') {
  if (!transformAnimated(id)) return resetTransform(id);
  const idt = identityTransform();
  docStore.beginGesture('Reset transform');
  for (const k of ['t', 'r', 's'] as const) {
    const path = `transform.${k}`;
    editKeyable(id, path, getProperty(kind, path), [...idt[k]], 'commit', 'Reset transform');
  }
  docStore.endGesture();
}

const nodeOptions = (exclude: Id) => docStore.doc.nodes.filter((n) => n.id !== exclude);

function Constraints({ node }: { node: SceneNode }) {
  const c = constraintsOf(node);
  const strokes = docStore.doc.strokes;
  const targetSelect = (value: string | undefined, onPick: (id: string) => void, withStrokes = false) => (
    <select className="pd-select" value={value ?? ''} onChange={(e) => onPick(e.target.value)}>
      <option value="">(none)</option>
      {nodeOptions(node.id).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
      {withStrokes ? strokes.map((s, i) => <option key={s.id} value={s.id}>Stroke {i + 1}</option>) : null}
    </select>
  );
  return (
    <>
      <div className="pd-group">Constraints</div>
      <Row label="Look at">
        {targetSelect(c.lookAt?.target, (id) => setConstraint(node.id, 'lookAt', id ? { ...(c.lookAt ?? {}), target: id } : undefined), true)}
      </Row>
      <Row label="Up object">
        <select className="pd-select" value={c.lookAt?.upObject ?? ''} disabled={!c.lookAt} onChange={(e) => c.lookAt && setConstraint(node.id, 'lookAt', { ...c.lookAt, upObject: e.target.value || undefined })}>
          <option value="">(up vector)</option>
          {nodeOptions(node.id).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
        </select>
      </Row>
      <Row label="Follow path">
        <select className="pd-select" value={c.path?.target ?? ''} onChange={(e) => setConstraint(node.id, 'path', e.target.value ? { u: 0, face: true, ...(c.path ?? {}), target: e.target.value } : undefined)}>
          <option value="">(none)</option>
          {strokes.map((s, i) => <option key={s.id} value={s.id}>Stroke {i + 1}</option>)}
        </select>
      </Row>
      <Row label="Parent to">
        {targetSelect(c.parent?.target, (id) => setConstraint(node.id, 'parent', id ? { weight: 1, mode: 'full', ...(c.parent ?? {}), target: id } : undefined))}
      </Row>
      <Row label="Shake">
        <input type="checkbox" checked={!!c.noise && c.noise.enabled !== false} onChange={(e) => setConstraint(node.id, 'noise', e.target.checked ? { amplitude: [0.6, 0.8, 0.3], frequency: 0.7, seed: 1, weight: 1, ...(c.noise ?? {}), enabled: true } : undefined)} />
      </Row>
      {c.lookAt || c.path || c.parent || c.noise ? <PropertyList target={node.id} owner="node" groups={['Constraints']} /> : null}
    </>
  );
}

function TransformPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const gs = useGizmoSettings();
  const first = selection.map(findTransformable).find(Boolean) ?? null;

  return (
    <div className="pd-props">
      <div className="pd-group">Manipulator</div>
      <Row label="Axis space">
        <select className="pd-select" value={gs.space} onChange={(e) => useGizmoSettings.setState({ space: e.target.value as AxisSpace })}>
          {AXIS_SPACES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
      </Row>
      <Row label="Size">
        <div className="pd-buttons">
          <button className="pd-btn pd-small" onClick={() => useGizmoSettings.setState((s) => ({ sizePx: Math.max(30, s.sizePx / 1.2) }))}>−</button>
          <button className="pd-btn pd-small" onClick={() => useGizmoSettings.setState((s) => ({ sizePx: Math.min(400, s.sizePx * 1.2) }))}>+</button>
          <label className="pd-muted">
            <input type="checkbox" checked={gs.pivotEdit} onChange={(e) => useGizmoSettings.setState({ pivotEdit: e.target.checked })} /> Edit pivot (D)
          </label>
        </div>
      </Row>
      <Row label="Snap move"><NumberField value={gs.snapMove} min={0} step={1} onChange={(v) => useGizmoSettings.setState({ snapMove: v })} /></Row>
      <Row label="Snap rotate"><NumberField value={gs.snapRotate} min={0} step={1} unit="deg" onChange={(v) => useGizmoSettings.setState({ snapRotate: v })} /></Row>
      <Row label="Snap scale"><NumberField value={gs.snapScale} min={0} step={0.01} onChange={(v) => useGizmoSettings.setState({ snapScale: v })} /></Row>
      <p className="pd-muted">W move, E rotate, R scale, Y universal, Q select. Ctrl snaps, Shift constrains, hold D for the pivot, middle-drag uses the last axis.</p>

      {first?.kind === 'clip' ? (
        <>
          <div className="pd-group">Clip transform</div>
          <PropertyList target={first.obj.id} owner="clip" groups={['Transform']} />
          <p className="pd-muted">The anchor (a point of the comp) sits at Position; rotation and scale turn around it.</p>
        </>
      ) : first ? (
        <>
          <div className="pd-group">{first.kind === 'node' ? first.obj.name : 'Stroke'} transform</div>
          {first.kind === 'node' ? (
            <PropertyList target={first.obj.id} owner="node" groups={['Transform']} />
          ) : (
            <StrokeTransform id={first.obj.id} t={completeTransform(first.obj.transform)} has={!!first.obj.transform} />
          )}
          <div className="pd-buttons">
            <button
              className="pd-btn"
              disabled={transformAnimated(first.obj.id)}
              onClick={() => freezeTransform(first.obj.id)}
              title={transformAnimated(first.obj.id) ? 'The transform is keyed: remove its keys first (freezing would bake one frame into every frame)' : 'Bake this transform into the children / points and reset it'}
            >Freeze</button>
            <button className="pd-btn" onClick={() => resetShown(first.obj.id, first.kind)} title="Back to no move, no rotation, scale 1 (keyed: at this frame, like any keyed edit)">Reset</button>
          </div>
          {first.kind === 'node' ? <Constraints node={first.obj} /> : null}
        </>
      ) : (
        <p className="pd-muted">Select a stroke or a node (click its locator in the work view) to edit its transform.</p>
      )}
    </div>
  );
}

registerPanel({ id: 'transform', title: 'Transform', area: 'right', order: 35, component: TransformPanel });
