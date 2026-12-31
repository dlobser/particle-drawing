/**
 * Comps panel: every comp of the project with its length and size, which one is open and which is the main
 * (render) comp. Click picks a comp, double-click opens it, drag one onto the Timeline's Frames tab to place it
 * as a clip. New / Duplicate / Rename / Delete (asks when clips use it) / Set as main / Add to timeline /
 * Precompose. Below: the open comp's own settings (length, size, background; fps is shared by every comp).
 */
import { useState } from 'react';
import { COMP_SETTINGS_KEYS, compSettings, compUsers, listComps, listProperties, SETTINGS_ID, type Id } from '../../core';
import { setProjectFrames } from '../frames/ops';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { NumberField } from '../widgets/NumberField';
import { PropertyList } from '../widgets/PropertyList';
import { openPrecompose } from './PrecomposeDialog';
import { addCompToTimeline, compName, deleteCompUi, duplicateCompUi, newCompUi, openComp, placeRefusal, renameCompUi, setMainCompUi } from './ops';
import { useCompsUi } from './state';
import './comps.css';
import { tip } from '../shell/tip';

/** dataTransfer type of a comp dragged from this panel (the Frames tab accepts it). */
export const COMP_DRAG_TYPE = 'text/x-pd-comp';

/** Project settings rows that are not the open comp's own (shared by every comp), plus frames (own field above). */
const SHARED_PROJECT_PATHS = () =>
  listProperties('settings')
    .filter((d) => d.group === 'Project' && (d.path === 'frames' || !(COMP_SETTINGS_KEYS as readonly string[]).includes(d.path)))
    .map((d) => d.path);

export function CompsList() {
  useEditor((s) => s.revision);
  const picked = useCompsUi((s) => s.selectedComp);
  const renaming = useCompsUi((s) => s.renaming);
  const [, force] = useState(0);
  const doc = docStore.doc;
  const comps = listComps(doc);
  const fps = doc.settings.fps;
  const pick = comps.find((c) => c.id === picked) ?? comps.find((c) => c.open);
  const users = pick ? compUsers(doc, pick.id) : [];
  const refusal = pick ? placeRefusal(pick.id) : null;
  const setPick = (id: Id) => useCompsUi.setState({ selectedComp: id });
  const rename = (id: Id) => useCompsUi.setState({ renaming: id });
  const secs = (f: number) => `${Math.round((f / Math.max(1, fps)) * 10) / 10}s`;

  return (
    <div className="pd-props">
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginBottom: 4 }}>
        <button className="pd-btn pd-small" title="A new empty comp with the open comp's size and length" onClick={() => newCompUi()}>New</button>
        <button className="pd-btn pd-small" disabled={!pick} title="Copy the picked comp (everything inside gets new ids)" onClick={() => pick && duplicateCompUi(pick.id)}>Duplicate</button>
        <button className="pd-btn pd-small" disabled={!pick} onClick={() => pick && rename(pick.id)}>Rename</button>
        <button className="pd-btn pd-small" disabled={!pick || pick.open || comps.length < 2} title={pick?.open ? 'Open another comp first' : 'Delete the picked comp (asks first when clips use it)'} onClick={() => pick && deleteCompUi(pick.id)}>Delete</button>
      </div>
      <div className="pdc-list" role="listbox" aria-label="Comps">
        {comps.map((c) => {
          const s = compSettings(doc, c.id);
          return (
            <div
              key={c.id}
              role="option"
              aria-selected={c.id === pick?.id}
              className={`pdc-row ${c.id === pick?.id ? 'pdc-picked' : ''} ${c.open ? 'pdc-open' : ''}`}
              draggable={renaming !== c.id}
              onDragStart={(e) => {
                setPick(c.id);
                e.dataTransfer.setData(COMP_DRAG_TYPE, c.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => setPick(c.id)}
              onDoubleClick={() => openComp(c.id)}
              title={`${c.name}${c.open ? ' (open)' : ''}${c.main ? ' · main comp (renders and Forge use it)' : ''}\nDouble-click: open · drag onto the timeline: add it as a clip`}
            >
              <button
                className={`pdc-star ${c.main ? 'pdc-main' : ''}`}
                title={c.main ? 'Main comp: what "render main comp" and Forge use' : 'Set as main comp'}
                onClick={(e) => {
                  e.stopPropagation();
                  setMainCompUi(c.id);
                }}
              >
                {c.main ? '★' : '☆'}
              </button>
              {renaming === c.id ? (
                <input
                  className="pd-text"
                  style={{ flex: 1, height: 20 }}
                  autoFocus
                  defaultValue={c.name}
                  onClick={(e) => e.stopPropagation()}
                  // double-click selects a word while renaming; it must not open the comp (the row's double-click)
                  onDoubleClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    useCompsUi.setState({ renaming: null });
                    renameCompUi(c.id, e.target.value);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') useCompsUi.setState({ renaming: null });
                  }}
                />
              ) : (
                <span className="pdc-name" onDoubleClick={(e) => (e.stopPropagation(), openComp(c.id))}>{c.name}</span>
              )}
              {c.open ? <span className="pdc-badge">open</span> : null}
              <span className="pdc-meta">
                {s.frames} f · {secs(Number(s.frames) || 1)} · {s.width}×{s.height}
              </span>
            </div>
          );
        })}
      </div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', marginTop: 4 }}>
        <button className="pd-btn pd-small" disabled={!pick || pick.open} onClick={() => pick && openComp(pick.id)}>Open</button>
        <button className="pd-btn pd-small" disabled={!pick || pick.main} onClick={() => pick && setMainCompUi(pick.id)}>Set as main</button>
        <button
          className="pd-btn pd-small"
          disabled={!pick || !!refusal}
          title={refusal ?? 'Place the picked comp in the open comp at the playhead (or drag it onto the timeline)'}
          onClick={() => pick && addCompToTimeline(pick.id)}
        >
          Add to timeline
        </button>
        <button className="pd-btn pd-small" title={tip('Move the selected layers into a new comp', 'action:comps.precompose')} onClick={() => openPrecompose()}>Precompose…</button>
      </div>
      {pick ? (
        <p className="pd-muted" style={{ margin: '4px 0' }}>
          {users.length
            ? `"${pick.name}" is used by ${users.length} clip${users.length === 1 ? '' : 's'} (in ${[...new Set(users.map((u) => compName(u.compId)))].join(', ')}).`
            : `"${pick.name}" is not placed anywhere yet.`}{' '}
          {refusal && !pick.open ? `It can't go into "${compName(doc.openComp)}": it contains it.` : ''}
        </p>
      ) : null}
      <p className="pd-muted" style={{ margin: '2px 0 6px' }}>Drag a comp onto the timeline to place it. Double-click a clip there to open its comp.</p>

      <div className="pd-group">Open comp: {compName(doc.openComp)}</div>
      <div className="pd-row">
        <label className="pd-label" title="Length of this comp's timeline">Frames</label>
        <div className="pd-value">
          <NumberField
            value={doc.settings.frames}
            min={1}
            integer
            onChange={(v, ph) => {
              if (ph !== 'change' && ph !== 'start') {
                setProjectFrames(v);
                force((n) => n + 1);
              }
            }}
          />
        </div>
        <span className="pd-key-spacer" />
      </div>
      <PropertyList target={SETTINGS_ID} owner="settings" groups={['Project']} exclude={SHARED_PROJECT_PATHS()} />
      <p className="pd-muted">Frame rate {fps} fps is shared by every comp.</p>
    </div>
  );
}
