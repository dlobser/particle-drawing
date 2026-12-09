/**
 * Look panel: a shelf of the project's Looks (click = use for new strokes, or assign to the selected
 * strokes), Look assignment for one or many selected strokes (one undo step), New / Duplicate /
 * Assign / Use for new strokes / Make unique, and the style stack editor of the Look being edited.
 * Rows are generated from the property registry (owner "style:<type>"); cross-section profiles use
 * the shared CurveEditor through curveRef properties. Commands live in panels/lookOps.ts.
 * Sound styles (stroke sound, editor/sound/) get their own grouped editor while `settings.strokeSound`
 * is on, and a single "stroke sound is off" row while it is off (nothing in the Look is hidden or lost).
 */
import { useEffect, useState } from 'react';
import { createStyle, setProperty, type Command, type Id, type Look, type LookStyle } from '../../core';
import { createSoundStyle, isSoundStyle, SOUND_STYLE } from '../../core/sound/model';
import { renderStyles } from '../../engine/styles';
import { SoundFxSection } from '../sound/SoundFxSection';
import { SoundOffRow, SoundStyleEditor } from '../sound/SoundStyleEditor';
import { addStyleChoices, SOUND_STYLE_LABEL, styleRowMode } from '../sound/soundStyleOps';
import { editProperty } from '../state/edit';
import { useEditor } from '../state/editorStore';
import { activeLook, docStore } from '../state/session';
import { PropertyList } from '../widgets/PropertyList';
import './look.css';
import {
  addLookCommand, addStyleCommand, assignLookCommand, commonLook, deleteLookCommand, duplicateOf, lookSwatch, lookUsage, makeUniqueCommand, moveStyleCommand,
  newDefaultLook, removeStyleCommand, strokesOf,
} from './lookOps';
import { registerPanel } from './registry';

const run = (cmd: Command | null) => cmd && docStore.execute(cmd);

/** Assign a Look to the selected strokes, or make it the Look for new strokes when none are selected. */
export function applyLook(lookId: Id): void {
  const sel = useEditor.getState().selection;
  const strokes = strokesOf(docStore.doc, sel);
  if (strokes.length) run(assignLookCommand(docStore.doc, strokes.map((s) => s.id), lookId));
  else useEditor.setState({ activeLookId: lookId });
}

function LookShelf({ editing, selCount }: { editing: Id; selCount: number }) {
  useEditor((s) => s.revision);
  const active = activeLook()?.id;
  const doc = docStore.doc;
  const [menu, setMenu] = useState<{ id: Id; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<Id | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);
  const openMenu = (id: Id, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const host = (e.currentTarget as HTMLElement).closest('.pdl-shelf')!.getBoundingClientRect();
    setMenu({ id, x: e.clientX - host.left, y: e.clientY - host.top });
  };
  const menuLook = menu ? doc.looks.find((l) => l.id === menu.id) : undefined;
  return (
    <div className="pdl-shelf" role="listbox" aria-label="Looks">
      {doc.looks.map((l) => {
        const n = lookUsage(doc, l.id);
        return (
          <div
            key={l.id}
            role="option"
            aria-selected={l.id === editing}
            className={`pdl-row ${l.id === editing ? 'pdl-editing' : ''}`}
            title={selCount ? `Click: assign "${l.name}" to the ${selCount} selected stroke(s)` : `Click: use "${l.name}" for new strokes`}
            onClick={() => renaming !== l.id && applyLook(l.id)}
            onContextMenu={(e) => openMenu(l.id, e)}
          >
            <span className="pdl-swatch" style={{ background: lookSwatch(l) }} />
            {renaming === l.id ? (
              <input
                className="pd-text pdl-rename"
                autoFocus
                defaultValue={l.name}
                onClick={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  setRenaming(null);
                  if (e.target.value && e.target.value !== l.name) docStore.execute(setProperty(l.id, 'name', e.target.value, 'Rename Look'));
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <span className="pdl-name">{l.name}</span>
            )}
            {l.id === active ? <span className="pdl-badge" title="Used for new strokes">new</span> : null}
            {l.id === doc.settings.defaultLook ? <span className="pdl-badge pdl-muted" title="Project default Look">default</span> : null}
            <span className="pdl-count" title={`${n} stroke(s) use this Look`}>{n}</span>
            <button className="pdl-more" title="Rename, duplicate, delete" onClick={(e) => openMenu(l.id, e)}>⋯</button>
          </div>
        );
      })}
      {menu && menuLook ? (
        <div className="pdl-menu" style={{ left: Math.max(0, menu.x - 120), top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <button className="pd-menu-item" onClick={() => (setMenu(null), applyLook(menuLook.id))}>
            {selCount ? `Assign to ${selCount} selected` : 'Use for new strokes'}
          </button>
          <button className="pd-menu-item" onClick={() => (setMenu(null), setRenaming(menuLook.id))}>Rename</button>
          <button
            className="pd-menu-item"
            onClick={() => {
              setMenu(null);
              const copy = duplicateOf(docStore.doc, menuLook);
              docStore.execute(addLookCommand(docStore.doc, copy, 'Duplicate Look'));
            }}
          >
            Duplicate
          </button>
          <button
            className="pd-menu-item"
            disabled={menuLook.id === doc.settings.defaultLook || doc.looks.length < 2}
            title="Its strokes switch to the project default Look"
            onClick={() => {
              setMenu(null);
              const n = lookUsage(docStore.doc, menuLook.id);
              if (n && !window.confirm(`Delete Look "${menuLook.name}"? Its ${n} stroke(s) switch to the default Look. (Undo restores it.)`)) return;
              run(deleteLookCommand(docStore.doc, menuLook.id));
              if (useEditor.getState().activeLookId === menuLook.id) useEditor.setState({ activeLookId: null });
            }}
          >
            Delete…
          </button>
        </div>
      ) : null}
    </div>
  );
}

function LookPanel() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const activeLookId = useEditor((s) => s.activeLookId);
  const doc = docStore.doc;
  const sel = strokesOf(doc, selection);
  const selIds = sel.map((s) => s.id);
  const common = commonLook(sel);
  const active = activeLook();
  const look: Look | undefined = sel.length ? doc.looks.find((l) => l.id === (common === 'mixed' ? sel[0].look : common)) ?? active : active;
  if (!look) return <p className="pd-muted">No Looks in this project.</p>;
  const used = lookUsage(doc, look.id);
  const what = sel.length === 0 ? 'New strokes' : sel.length === 1 ? 'Stroke' : `${sel.length} strokes`;

  return (
    <div className="pd-props">
      <LookShelf editing={look.id} selCount={sel.length} />
      <div className="pd-row">
        <label className="pd-label">{what}</label>
        <div className="pd-value">
          <select
            className="pd-select"
            value={sel.length && common === 'mixed' ? '' : look.id}
            title={sel.length ? 'Assign this Look to the selected strokes (one undo step)' : 'Look used for new strokes'}
            onChange={(e) => e.target.value && applyLook(e.target.value)}
          >
            {sel.length && common === 'mixed' ? (
              <option value="" disabled>
                (mixed)
              </option>
            ) : null}
            {doc.looks.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      <div className="pdl-buttons">
        <button
          className="pd-btn"
          title={sel.length ? 'A new Look with default settings, assigned to the selected strokes' : 'A new Look with default settings, used for new strokes'}
          onClick={() => {
            const l = newDefaultLook(docStore.doc);
            docStore.execute(addLookCommand(docStore.doc, l, 'New Look', selIds));
            if (!sel.length) useEditor.setState({ activeLookId: l.id });
          }}
        >
          New Look
        </button>
        <button
          className="pd-btn"
          title={sel.length ? `Copy "${look.name}" and assign the copy to the selected strokes` : `Copy "${look.name}" and use it for new strokes`}
          onClick={() => {
            const copy = duplicateOf(docStore.doc, look);
            docStore.execute(addLookCommand(docStore.doc, copy, 'Duplicate Look', selIds));
            if (!sel.length) useEditor.setState({ activeLookId: copy.id });
          }}
        >
          Duplicate
        </button>
        <button
          className="pd-btn"
          disabled={!sel.length || !active || sel.every((s) => s.look === active.id)}
          title={active ? `Give the selected strokes the Look used for new strokes ("${active.name}")` : ''}
          onClick={() => active && run(assignLookCommand(docStore.doc, selIds, active.id))}
        >
          Assign to selection
        </button>
        <button
          className="pd-btn"
          disabled={!sel.length || look.id === active?.id}
          title={`Draw new strokes with "${look.name}"`}
          onClick={() => useEditor.setState({ activeLookId: look.id })}
        >
          Use for new strokes
        </button>
        <button
          className="pd-btn"
          disabled={!sel.length}
          title="Give the selected strokes their own copy of their Look, so editing it no longer changes other strokes"
          onClick={() => run(makeUniqueCommand(docStore.doc, selIds).command)}
        >
          Make unique
        </button>
      </div>
      <div className="pd-row">
        <label className="pd-label">Name</label>
        <div className="pd-value">
          <input className="pd-text" value={look.name} onChange={(e) => docStore.execute(setProperty(look.id, 'name', e.target.value, 'Rename Look'))} />
        </div>
        <span className="pd-key-spacer" />
      </div>
      <p className={`pdl-usage ${used > sel.length && sel.length ? 'pdl-shared' : ''}`}>
        Used by {used} stroke{used === 1 ? '' : 's'}
        {look.id === active?.id ? ' · used for new strokes' : ''}
        {used > Math.max(1, sel.length) ? ' · edits change all of them' : ''}
        {sel.length && common === 'mixed' ? ` · selection mixes Looks: editing "${look.name}" (first selected)` : ''}
      </p>
      <div className="pd-row">
        <label className="pd-label" />
        <div className="pd-value pd-buttons">
          <select
            className="pd-select"
            value=""
            onChange={(e) => {
              const type = e.target.value;
              if (!type) return;
              // sound styles start on the built-in synth (core/sound/model.ts DEFAULT_SOUND_STYLE)
              const style = type === SOUND_STYLE ? (createSoundStyle() as unknown as LookStyle) : createStyle(type);
              docStore.execute(addStyleCommand(look.id, style, type === SOUND_STYLE ? 'Add sound style' : 'Add style'));
            }}
          >
            <option value="">Add style…</option>
            {addStyleChoices(renderStyles.all(), doc.settings).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <span className="pd-key-spacer" />
      </div>
      {activeLookId === null && !sel.length ? <p className="pd-muted">Using the project default Look.</p> : null}
      <PropertyList target={look.id} owner="look" groups={['Accumulation']} />
      {look.styles.map((style, i) => {
        const mode = styleRowMode(style, doc.settings);
        if (mode === 'sound-off') return <SoundOffRow key={i} />;
        return (
          <div key={i} className={`pd-style ${mode === 'sound' ? 'pds-style' : ''}`}>
            <div className="pd-style-head">
              <span>{mode === 'sound' ? SOUND_STYLE_LABEL : renderStyles.get(style.type)?.label ?? style.type}</span>
              {mode === 'sound' ? (
                <label className="pds-enabled" title="Sound on / off for this Look (the style and its settings stay)">
                  <input
                    type="checkbox"
                    checked={style.enabled !== false}
                    onChange={(e) => editProperty(look.id, `styles.${i}.enabled`, e.target.checked, 'commit', e.target.checked ? 'Enable sound style' : 'Disable sound style')}
                  />
                  on
                </label>
              ) : null}
              {i > 0 ? (
                <button
                  className="pd-btn pd-small"
                  title="Move up: drawn earlier, under the styles listed after it"
                  onClick={() => run(moveStyleCommand(docStore.doc, look.id, i, -1))}
                >
                  ▲
                </button>
              ) : null}
              <button className="pd-btn pd-small" title="Remove style" onClick={() => run(removeStyleCommand(docStore.doc, look.id, i))}>
                ✕
              </button>
            </div>
            {mode === 'sound' ? (
              <SoundStyleEditor lookId={look.id} index={i} />
            ) : (
              <PropertyList target={look.id} owner={`style:${style.type}`} pathPrefix={`styles.${i}.`} />
            )}
          </div>
        );
      })}
      {look.styles.some(isSoundStyle) ? <SoundFxSection /> : null}
    </div>
  );
}

registerPanel({ id: 'look', title: 'Look', area: 'right', order: 20, component: LookPanel });
