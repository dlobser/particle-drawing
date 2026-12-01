/**
 * Look panel: choose the Look for new strokes (or the selected stroke's Look), edit its style stack.
 * Rows are generated from the property registry (owner "style:<type>"); cross-section profiles use
 * the shared CurveEditor through curveRef properties.
 */
import { addItem, clone, createStyle, mutate, newId, setProperty, type Look } from '../../core';
import { renderStyles } from '../../engine/styles';
import { useEditor } from '../state/editorStore';
import { activeLook, docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import { registerPanel } from './registry';

function LookPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const activeLookId = useEditor((s) => s.activeLookId);
  const doc = docStore.doc;
  const selStroke = selection.length === 1 ? doc.strokes.find((s) => s.id === selection[0]) : undefined;
  const look: Look | undefined = selStroke ? doc.looks.find((l) => l.id === selStroke.look) ?? activeLook() : activeLook();
  if (!look) return <p className="pd-muted">No Looks in this project.</p>;

  return (
    <div className="pd-props">
      <div className="pd-row">
        <label className="pd-label">{selStroke ? 'Stroke look' : 'New strokes'}</label>
        <div className="pd-value">
          <select
            className="pd-select"
            value={look.id}
            onChange={(e) => {
              if (selStroke) docStore.execute(setProperty(selStroke.id, 'look', e.target.value, 'Change Look'));
              else useEditor.setState({ activeLookId: e.target.value });
            }}
          >
            {doc.looks.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label">Name</label>
        <div className="pd-value">
          <input className="pd-text" value={look.name} onChange={(e) => docStore.execute(setProperty(look.id, 'name', e.target.value, 'Rename Look'))} />
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pd-row">
        <label className="pd-label" />
        <div className="pd-value pd-buttons">
          <button
            className="pd-btn"
            onClick={() => {
              const copy: Look = { ...clone(look), id: newId('lk'), name: `${look.name} copy` };
              docStore.execute(addItem('looks', copy, undefined, 'Duplicate Look'));
              if (selStroke) docStore.execute(setProperty(selStroke.id, 'look', copy.id));
              else useEditor.setState({ activeLookId: copy.id });
            }}
          >
            Duplicate
          </button>
          <select
            className="pd-select"
            value=""
            onChange={(e) => {
              const type = e.target.value;
              if (!type) return;
              const style = createStyle(type);
              docStore.execute(
                mutate('Add style', { ids: [look.id] }, () => look.styles.push(style), () => look.styles.splice(look.styles.indexOf(style), 1)),
              );
            }}
          >
            <option value="">Add style…</option>
            {renderStyles.all().map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      {activeLookId === null && !selStroke ? <p className="pd-muted">Using the project default Look.</p> : null}
      <PropertyList target={look.id} owner="look" groups={['Accumulation']} />
      {look.styles.map((style, i) => (
        <div key={i} className="pd-style">
          <div className="pd-style-head">
            <span>{renderStyles.get(style.type)?.label ?? style.type}</span>
            {i > 0 ? (
              <button
                className="pd-btn pd-small"
                title="Move up: drawn earlier, under the styles listed after it"
                onClick={() => {
                  const swap = () => {
                    const [a, b] = [look.styles[i - 1], look.styles[i]];
                    look.styles[i - 1] = b;
                    look.styles[i] = a;
                  };
                  docStore.execute(mutate('Reorder styles', { ids: [look.id] }, swap, swap));
                }}
              >
                ▲
              </button>
            ) : null}
            <button
              className="pd-btn pd-small"
              title="Remove style"
              onClick={() =>
                docStore.execute(mutate('Remove style', { ids: [look.id] }, () => look.styles.splice(i, 1), () => look.styles.splice(i, 0, style)))
              }
            >
              ✕
            </button>
          </div>
          <PropertyList target={look.id} owner={`style:${style.type}`} pathPrefix={`styles.${i}.`} />
        </div>
      ))}
    </div>
  );
}

registerPanel({ id: 'look', title: 'Look', area: 'right', order: 20, component: LookPanel });
