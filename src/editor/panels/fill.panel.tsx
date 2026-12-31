/**
 * Fill panel: settings for new fills (Fill tool G, Stroke > Fill selection), the fill commands, and the
 * selected fill: colour (keyable), draw order, rule, outlines, its fill Look and that Look's fill styles
 * (solid / texture / particles). See editor/fill/ops.ts and core/fill.ts.
 */
import { addItem, mutate, setProperty, type Id, type Look } from '../../core';
import { isFill, type FillStroke } from '../../core/fill';
import { Btn, Check, Row, Select } from '../edit/ui';
import { addSelectionToFill, fillLooks, fillSelection, newFillLook, removeFills, removeSelectionFromFill, targetFill, useFillPrefs } from '../fill/ops';
import { strokeLabel } from '../outliner/model';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';
import { tip } from '../shell/tip';

function nameOf(id: Id): string {
  const d = docStore.doc;
  const i = d.strokes.findIndex((s) => s.id === id);
  return i >= 0 ? strokeLabel(d.strokes[i], i) : 'deleted stroke';
}

function setFillLook(fill: FillStroke, lookId: Id) {
  docStore.execute(setProperty(fill.id, 'look', lookId, 'Fill Look'));
  requestRender();
}

function newLookFor(fill: FillStroke | null, mode: 'solid' | 'texture' | 'particles') {
  const look = newFillLook(mode === 'solid' ? 'Fill' : mode === 'texture' ? 'Fill texture' : 'Fill particles', mode);
  docStore.beginGesture('New fill Look');
  try {
    docStore.execute(addItem('looks', look, undefined, 'New fill Look'));
    if (fill) docStore.execute(setProperty(fill.id, 'look', look.id, 'New fill Look'));
  } finally {
    docStore.endGesture();
  }
  if (!fill) useFillPrefs.getState().set({ look: look.id });
  requestRender();
}

/** Add one more fill style to a Look (stack particles over a solid base, and so on). */
function addFillStyle(look: Look, mode: 'solid' | 'texture' | 'particles') {
  const style = { type: 'fill', mode };
  docStore.execute(
    mutate('Add fill style', { ids: [look.id] },
      () => look.styles.push(style),
      () => {
        const i = look.styles.indexOf(style);
        if (i >= 0) look.styles.splice(i, 1);
      }),
  );
  requestRender();
}

function removeStyleAt(look: Look, index: number) {
  const style = look.styles[index];
  if (!style) return;
  docStore.execute(
    mutate('Remove fill style', { ids: [look.id] },
      () => {
        const i = look.styles.indexOf(style);
        if (i >= 0) look.styles.splice(i, 1);
      },
      () => look.styles.splice(index, 0, style)),
  );
  requestRender();
}

function FillLookEditor({ look }: { look: Look }) {
  const idx = look.styles.map((s, i) => (s.type === 'fill' ? i : -1)).filter((i) => i >= 0);
  return (
    <div>
      {idx.length ? null : <div className="pd-muted">This Look has no fill style: fills using it draw a plain solid fill.</div>}
      {idx.map((i, k) => (
        <div key={i} style={{ marginBottom: 6 }}>
          <div className="pd-group" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Fill style {k + 1}</span>
            <Btn title="Remove this fill style from the Look" onClick={() => removeStyleAt(look, i)}>Remove</Btn>
          </div>
          <PropertyList target={look.id} owner="style:fill" pathPrefix={`styles.${i}.`} />
        </div>
      ))}
      <div className="pd-buttons">
        <Btn title="Add a solid fill style on top" onClick={() => addFillStyle(look, 'solid')}>+ Solid</Btn>
        <Btn title="Add an image texture fill style on top" onClick={() => addFillStyle(look, 'texture')}>+ Texture</Btn>
        <Btn title="Add scattered particles on top" onClick={() => addFillStyle(look, 'particles')}>+ Particles</Btn>
      </div>
    </div>
  );
}

function FillPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const prefs = useFillPrefs();
  const doc = docStore.doc;
  const sel = doc.strokes.filter((s) => selection.includes(s.id));
  const fill = targetFill(sel);
  const looks = fillLooks(doc);
  const lookOptions: [string, string][] = [['', looks.length ? `First fill Look (${looks[0].name})` : 'New "Fill" Look'], ...looks.map((l) => [l.id, l.name] as [string, string])];
  const fillLook = fill ? doc.looks.find((l) => l.id === fill.look) : undefined;
  const hasOutlines = sel.some((s) => !isFill(s));
  return (
    <div className="pd-panel-body" style={{ padding: 6 }}>
      <div className="pd-buttons">
        <Btn title={tip('One fill from every selected stroke (inner outlines become holes)', 'action:fill.selection')} disabled={!hasOutlines} onClick={() => void fillSelection()}>Fill selection</Btn>
        <Btn title={tip('Add the selected strokes to the selected fill (or the fill of a selected outline)', 'action:fill.addHole')} disabled={!hasOutlines || !fill} onClick={() => void addSelectionToFill()}>Add as hole</Btn>
        <Btn title="Take the selected strokes out of their fill" disabled={!hasOutlines} onClick={() => void removeSelectionFromFill()}>Remove from fill</Btn>
        <Btn title="Delete the selected fill (its outlines stay)" disabled={!sel.length} onClick={() => void removeFills()}>Remove fill</Btn>
      </div>
      <div className="pd-group">New fills (Fill tool G)</div>
      <Row label="Fill Look" title="Look given to new fills; colour = the current ink colour">
        <Select value={prefs.look && looks.some((l) => l.id === prefs.look) ? prefs.look : ''} options={lookOptions} onChange={(v) => prefs.set({ look: v })} />
      </Row>
      <Row label="Draw">
        <Select value={prefs.order} options={[['below', 'Below the outline'], ['above', 'Above the outline']]} onChange={(v) => prefs.set({ order: v })} />
      </Row>
      <Check value={prefs.bucketHoles} label="Fill tool leaves enclosed strokes empty" title="Strokes inside the clicked outline become holes" onChange={(v) => prefs.set({ bucketHoles: v })} />
      <Check value={prefs.fillNewStrokes} label="Fill new brush strokes as I draw" title="Every stroke the brush draws gets its own fill (closed by a straight line between its ends)" onChange={(v) => prefs.set({ fillNewStrokes: v })} />
      <div className="pd-buttons">
        <Btn onClick={() => newLookFor(null, 'solid')}>New solid Look</Btn>
        <Btn onClick={() => newLookFor(null, 'texture')}>New texture Look</Btn>
        <Btn onClick={() => newLookFor(null, 'particles')}>New particle Look</Btn>
      </div>
      {fill ? (
        <>
          <div className="pd-group" style={{ marginTop: 10 }}>Selected: {nameOf(fill.id)}</div>
          <PropertyList target={fill.id} owner="stroke" exclude={['look', 'seed']} />
          <PropertyList target={fill.id} owner="fill" pathPrefix="fill." />
          <div className="pd-group">Outlines</div>
          {fill.fill.boundaries.map((id, i) => (
            <div key={id} className="pd-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span title={id} style={{ cursor: 'pointer' }} onClick={() => useEditor.getState().setSelection([id])}>
                {i === 0 ? 'Outline' : 'Hole / contour'}: {nameOf(id)}
              </span>
              <Btn title="Take this stroke out of the fill" onClick={() => {
                docStore.execute(setProperty(fill.id, 'fill', { ...fill.fill, boundaries: fill.fill.boundaries.filter((b) => b !== id) }, 'Remove from fill'));
                requestRender();
              }}>x</Btn>
            </div>
          ))}
          {fill.fill.boundaries.length ? null : <div className="pd-muted">No outlines: the fill draws nothing.</div>}
          <div className="pd-group">Look</div>
          <Row label="Fill Look">
            <Select value={fill.look} options={[...(fillLook && !looks.includes(fillLook) ? [[fillLook.id, fillLook.name] as [string, string]] : []), ...looks.map((l) => [l.id, l.name] as [string, string])]} onChange={(v) => setFillLook(fill, v)} />
          </Row>
          <div className="pd-buttons">
            <Btn title="Give this fill its own new Look" onClick={() => newLookFor(fill, 'solid')}>Own Look</Btn>
          </div>
          {fillLook ? (
            <>
              <div className="pd-muted" style={{ margin: '4px 0' }}>Editing "{fillLook.name}" changes every fill that uses it.</div>
              <FillLookEditor look={fillLook} />
            </>
          ) : <div className="pd-muted">No Look: a plain solid fill in the fill colour.</div>}
        </>
      ) : (
        <div className="pd-muted" style={{ marginTop: 10 }}>
          Select a fill (click inside it) to edit it. With the Fill tool (G), click inside a closed stroke to fill it.
        </div>
      )}
    </div>
  );
}

registerPanel({ id: 'fill', title: 'Fill', area: 'right', order: 22, component: FillPanel, workspaces: ['draw', 'edit', 'animate'] });
