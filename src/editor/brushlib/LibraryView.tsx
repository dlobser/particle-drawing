/**
 * Brush Library UI: the panel (grid of thumbnails, search, folders / tags, favourites, recent, storage status,
 * save form, context menu, drag to reorder, drop files to import) and the compact shelf at the top of the
 * Brush panel. State and operations: ./state.ts.
 */
import { useEffect, useMemo, useState } from 'react';
import type { BrushPreset } from '../../io/brushlib/format';
import { displayOrder, matchesSearch, reorder } from '../../io/brushlib/library';
import { isBuiltInId } from '../../io/brushlib/starters';
import { useDrawing } from '../drawing/drawingState';
import { useSmear } from '../smear/state';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { isModified } from './apply';
import './brushlib.css';
import {
  acceptLookUpdate, builtIns, dismissLookUpdate, duplicate, editPreset, ensureAllThumbs, ensureThumb, exportLibrary, exportPreset, findPreset, importFiles,
  libraryReady, linkFolder, reconnect, refresh, removePreset, resolveImport, revertToPreset, saveCurrent, selectPreset, setOrder, undoDelete,
  unlinkMirror, updateFromCurrent, useBrushLib, useHelper,
} from './state';

/** The preset the current brush came from, and whether the brush has changed since. */
export function useActivePreset(): { preset: BrushPreset | undefined; modified: boolean } {
  const activeId = useBrushLib((s) => s.activeId);
  useBrushLib((s) => s.presets);
  const brush = useEditor((s) => s.brush);
  const rev = useEditor((s) => s.revision);
  const look = useEditor((s) => s.activeLookId);
  const pen = useDrawing((s) => `${s.stabiliser}|${s.stringLength}|${s.pressureSmoothing}`);
  const wet = useSmear((s) => `${s.wet}|${s.push}`);
  const preset = activeId ? findPreset(activeId) : undefined;
  const modified = useMemo(() => (preset ? isModified(preset) : false), [preset, brush, rev, look, pen, wet]);
  return { preset, modified };
}

function Thumb({ p }: { p: BrushPreset }) {
  const url = useBrushLib((s) => s.thumbs[p.id]);
  return url ? <img className="pdb-thumb" src={url} alt="" draggable={false} /> : <div className="pdb-thumb pdb-empty">rendering…</div>;
}

const pickFiles = (accept: string, multiple = true): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });

const importDialog = async () => importFiles(await pickFiles('.pdbrush,.pdpreset.json,.json,.zip'));

// ---------------------------------------------------------------------------------------------

interface SaveForm {
  name: string;
  tags: string;
  folder: string;
  color: boolean;
  symmetry: boolean;
  forces: boolean;
  fromStroke?: string;
}

function SaveFormView({ form, setForm, onDone }: { form: SaveForm; setForm: (f: SaveForm) => void; onDone: () => void }) {
  const submit = async () => {
    const name = form.name.trim() || 'Brush';
    await saveCurrent(
      { name, include: { color: form.color, symmetry: form.symmetry, forces: form.forces }, tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean), folder: form.folder.trim() },
      form.fromStroke,
    );
    onDone();
  };
  return (
    <form className="pdb-form" onSubmit={(e) => (e.preventDefault(), void submit())} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pdb-store-title">{form.fromStroke ? 'Save brush from selected stroke' : 'Save current brush as new'}</div>
      <label>Name <input type="text" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Tags <input type="text" placeholder="comma separated" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} /></label>
      <label>Folder <input type="text" placeholder="optional" value={form.folder} onChange={(e) => setForm({ ...form, folder: e.target.value })} /></label>
      <label title="Store the ink colour; using the brush then sets it"><input type="checkbox" checked={form.color} onChange={(e) => setForm({ ...form, color: e.target.checked })} /> Include colour</label>
      <label title="Store the live symmetry stack; using the brush switches live symmetry on with it"><input type="checkbox" checked={form.symmetry} onChange={(e) => setForm({ ...form, symmetry: e.target.checked })} /> Include symmetry</label>
      <label title="Store the brush-bound forces; using the brush adds them to the project"><input type="checkbox" checked={form.forces} onChange={(e) => setForm({ ...form, forces: e.target.checked })} /> Include bound force</label>
      <div className="pdb-muted">Always saved: width, opacity, capture, dynamics grid with its curves, stabiliser, pressure smoothing, wet / push, and a full copy of the Look (styles, profiles, images).</div>
      <div className="pdb-bar">
        <button type="submit" className="pdb-btn pdb-primary">Save</button>
        <button type="button" className="pdb-btn" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function StorageBox() {
  const mirror = useBrushLib((s) => s.mirror);
  const err = useBrushLib((s) => s.mirrorError);
  const helper = useBrushLib((s) => s.helper);
  const persisted = useBrushLib((s) => s.persisted);
  const count = useBrushLib((s) => s.presets.length);
  const origin = typeof location !== 'undefined' ? location.origin : '';
  const persistLine = persisted === true ? 'Browser storage: persistent (not cleared automatically).' : persisted === false ? 'Browser storage: not marked persistent, the browser may clear it under storage pressure.' : '';
  if (mirror && mirror.permission === 'granted' && !err) {
    return (
      <div className="pdb-store pdb-ok">
        <div className="pdb-store-title">Library {mirror.kind === 'folder' ? 'folder' : 'location'}: {mirror.label}</div>
        <div className="pdb-muted">Each brush is a .pdbrush file there and in this browser. Files added or removed in the folder show up on Refresh.</div>
        <div className="pdb-bar">
          <button className="pdb-btn pdb-small" onClick={() => void refresh()}>Refresh</button>
          <button className="pdb-btn pdb-small" onClick={() => void linkFolder()}>Change folder…</button>
          <button className="pdb-btn pdb-small" onClick={() => void unlinkMirror()}>Unlink</button>
        </div>
        {persistLine ? <div className="pdb-muted">{persistLine}</div> : null}
      </div>
    );
  }
  if (mirror) {
    return (
      <div className="pdb-store pdb-warn">
        <div className="pdb-store-title">{mirror.kind === 'folder' ? `Folder "${mirror.label}" needs permission again` : `Library location unavailable: ${mirror.label}`}</div>
        {err ? <div className="pdb-muted">{err}</div> : null}
        <div className="pdb-bar">
          {mirror.kind === 'folder' ? <button className="pdb-btn pdb-primary" onClick={() => void reconnect(true)}>Allow folder</button> : <button className="pdb-btn" onClick={() => void reconnect(false)}>Retry</button>}
          <button className="pdb-btn pdb-small" onClick={() => void unlinkMirror()}>Unlink</button>
        </div>
        <div className="pdb-muted">Brushes keep saving in this browser meanwhile and are written to the folder when it is back.</div>
      </div>
    );
  }
  return (
    <div className="pdb-store pdb-warn">
      <div className="pdb-store-title">Keep your brushes safe: link a library folder</div>
      <div className="pdb-muted">
        Without a folder the library ({count} brush{count === 1 ? '' : 'es'}) lives only in this browser, for this address ({origin}). Each
        address has its own: localhost:5176, 127.0.0.1:5176, localhost:5179 and [::1]:5176 all see different libraries, which is how a
        library seems to disappear. Clearing site data deletes it. A folder keeps the brushes as files you can back up and use on another machine.
      </div>
      <div className="pdb-bar">
        <button className="pdb-btn pdb-primary" onClick={() => void linkFolder()}>Link library folder…</button>
        {helper ? <button className="pdb-btn" title={`${helper.root}/brushes, no permission prompts`} onClick={() => void useHelper()}>Use local helper folder</button> : null}
      </div>
      {persistLine ? <div className="pdb-muted">{persistLine}</div> : null}
    </div>
  );
}

function CurrentBar({ onSave }: { onSave: () => void }) {
  const { preset, modified } = useActivePreset();
  return (
    <div className="pdb-current">
      <span>
        Current: <b>{preset ? preset.name : 'unsaved brush'}</b>
        {preset && modified ? <span className="pdb-dot" title="Changed since it was loaded from the library" /> : null}
      </span>
      {preset && modified && !preset.builtIn ? <button className="pdb-btn pdb-small" title="Overwrite the library brush with the current settings" onClick={() => void updateFromCurrent(preset.id)}>Update</button> : null}
      {preset && modified ? <button className="pdb-btn pdb-small" title="Back to the library version" onClick={() => void revertToPreset()}>Revert</button> : null}
      <span style={{ flex: 1 }} />
      <button className="pdb-btn pdb-primary" onClick={onSave}>Save current as new brush…</button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function BrushLibraryPanel() {
  useEffect(() => {
    void libraryReady().then(() => ensureAllThumbs());
  }, []);
  const ready = useBrushLib((s) => s.ready);
  const presets = useBrushLib((s) => s.presets);
  const meta = useBrushLib((s) => s.meta);
  const activeId = useBrushLib((s) => s.activeId);
  const lastDeleted = useBrushLib((s) => s.lastDeleted);
  const pending = useBrushLib((s) => s.pendingImport);
  const lookUpdate = useBrushLib((s) => s.lookUpdate);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.revision);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string>('all');
  const [form, setForm] = useState<SaveForm | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [fileOver, setFileOver] = useState(false);

  useEffect(() => {
    for (const p of presets) void ensureThumb(p);
  }, [presets]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const selStroke = docStore.doc.strokes.find((s) => selection.includes(s.id));
  const folders = [...new Set(presets.map((p) => p.folder).filter(Boolean))].sort();
  const tags = [...new Set(presets.flatMap((p) => p.tags))].sort();
  const ordered = displayOrder(presets, meta.order);
  const filterGroup = (p: BrushPreset) =>
    group === 'all' ? true : group === 'fav' ? p.favourite : group === 'recent' ? meta.recent.includes(p.id) : group === 'builtin' ? !!p.builtIn : group.startsWith('f:') ? p.folder === group.slice(2) : group.startsWith('t:') ? p.tags.includes(group.slice(2)) : true;
  let mine = ordered.filter((p) => matchesSearch(p, q) && filterGroup(p));
  if (group === 'recent') mine = meta.recent.map((id) => presets.find((p) => p.id === id)).filter((p): p is BrushPreset => !!p && matchesSearch(p, q));
  const showBuiltIn = group === 'all' || group === 'builtin';
  const starters = showBuiltIn ? builtIns().filter((p) => matchesSearch(p, q)) : [];
  if (group === 'builtin') mine = [];

  const newForm = (fromStroke?: string): SaveForm => ({
    name: fromStroke ? `${docStore.doc.looks.find((l) => l.id === selStroke?.look)?.name ?? 'Stroke'} brush` : `Brush ${presets.length + 1}`,
    tags: '', folder: group.startsWith('f:') ? group.slice(2) : '', color: !!fromStroke, symmetry: false, forces: false, fromStroke,
  });

  const onDropFiles = (e: React.DragEvent) => {
    const files = [...e.dataTransfer.files];
    setFileOver(false);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    void importFiles(files);
  };

  const card = (p: BrushPreset) => {
    const builtin = isBuiltInId(p.id);
    return (
      <div
        key={p.id}
        className={`pdb-card ${p.id === activeId ? 'pdb-active' : ''} ${overId === p.id && dragId && dragId !== p.id ? 'pdb-dragover' : ''}`}
        role="option"
        aria-selected={p.id === activeId}
        data-preset={p.id}
        title={`${p.name}${p.tags.length ? ` (${p.tags.join(', ')})` : ''}: click to draw with it`}
        draggable={!builtin && renaming !== p.id}
        onDragStart={(e) => {
          setDragId(p.id);
          e.dataTransfer.setData('application/x-pd-brush', p.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (!dragId || builtin) return;
          e.preventDefault();
          setOverId(p.id);
        }}
        onDragEnd={() => (setDragId(null), setOverId(null))}
        onDrop={(e) => {
          if (!dragId || builtin) return;
          e.preventDefault();
          e.stopPropagation();
          void setOrder(reorder(meta.order, presets.map((x) => x.id), dragId, p.id));
          setDragId(null);
          setOverId(null);
        }}
        onClick={() => renaming !== p.id && void selectPreset(p.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ id: p.id, x: e.clientX, y: e.clientY });
        }}
      >
        <Thumb p={p} />
        {builtin ? <span className="pdb-badge">built-in</span> : null}
        <div className="pdb-card-row">
          {renaming === p.id ? (
            <input
              className="pd-text pdb-rename"
              autoFocus
              defaultValue={p.name}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                setRenaming(null);
                const v = e.target.value.trim();
                if (v && v !== p.name) void editPreset(p.id, { name: v });
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setRenaming(null);
              }}
            />
          ) : (
            <span className="pdb-name">{p.name}</span>
          )}
          {!builtin ? (
            <button className={`pdb-icon ${p.favourite ? 'pdb-fav' : ''}`} title={p.favourite ? 'Unpin from the top' : 'Favourite: pin to the top'} onClick={(e) => (e.stopPropagation(), void editPreset(p.id, { favourite: !p.favourite }))}>
              {p.favourite ? '★' : '☆'}
            </button>
          ) : null}
          <button className="pdb-icon" title="More" onClick={(e) => (e.stopPropagation(), setMenu({ id: p.id, x: e.clientX, y: e.clientY }))}>⋯</button>
        </div>
      </div>
    );
  };

  const mp = menu ? findPreset(menu.id) : undefined;
  const mBuiltin = mp ? isBuiltInId(mp.id) : false;
  const act = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };

  return (
    <div
      className={`pdb ${fileOver ? 'pdb-drop' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        setFileOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setFileOver(false);
      }}
      onDrop={onDropFiles}
    >
      <StorageBox />
      <CurrentBar onSave={() => setForm(newForm())} />
      {form ? <SaveFormView form={form} setForm={setForm} onDone={() => setForm(null)} /> : null}
      {lookUpdate ? (
        <div className="pdb-toast">
          <span style={{ flex: 1 }}>This project has an older version of this brush's Look. The library version was added as a separate Look.</span>
          <button className="pdb-btn pdb-small" title="Replace the older Look's settings with the library version (its strokes update); one undo step" onClick={acceptLookUpdate}>Update Look in this project</button>
          <button className="pdb-btn pdb-small" onClick={dismissLookUpdate}>Keep both</button>
        </div>
      ) : null}
      {pending ? (
        <div className="pdb-toast">
          <span style={{ flex: 1 }}>{pending.collisions.length} of {pending.presets.length} imported brush(es) are already in the library.</span>
          <button className="pdb-btn pdb-small" onClick={() => void resolveImport('replace')}>Replace</button>
          <button className="pdb-btn pdb-small" onClick={() => void resolveImport('keepBoth')}>Keep both</button>
          <button className="pdb-btn pdb-small" onClick={() => void resolveImport('skip')}>Skip those</button>
          <button className="pdb-btn pdb-small" onClick={() => void resolveImport(null)}>Cancel</button>
        </div>
      ) : null}
      {lastDeleted ? (
        <div className="pdb-toast">
          <span style={{ flex: 1 }}>Deleted "{lastDeleted.name}"</span>
          <button className="pdb-btn pdb-small" onClick={() => void undoDelete()}>Undo</button>
          <button className="pdb-btn pdb-small" onClick={() => useBrushLib.setState({ lastDeleted: null })}>✕</button>
        </div>
      ) : null}
      <div className="pdb-bar">
        <input className="pdb-search" type="search" placeholder="Search brushes, tags…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <button className="pdb-btn pdb-small" onClick={() => void importDialog()} title="Import .pdbrush, old .pdpreset.json or a library .zip (or drop files here)">Import…</button>
        <button className="pdb-btn pdb-small" disabled={!presets.length} onClick={exportLibrary} title="Whole library as a .zip of .pdbrush files">Export all</button>
        <button className="pdb-btn pdb-small" disabled={!selStroke} title="Its Look and colour plus the current brush settings" onClick={() => setForm(newForm(selStroke?.id))}>From stroke…</button>
      </div>
      <div className="pdb-chips">
        {[['all', 'All'], ['fav', '★ Favourites'], ['recent', 'Recent'], ...folders.map((f) => [`f:${f}`, `▸ ${f}`]), ...tags.map((t) => [`t:${t}`, `#${t}`]), ['builtin', 'Built-in']].map(([id, label]) => (
          <button key={id} className={`pdb-chip ${group === id ? 'pdb-on' : ''}`} onClick={() => setGroup(id)}>{label}</button>
        ))}
      </div>
      {!ready ? <div className="pdb-muted">Opening the library…</div> : null}
      {mine.length ? <div className="pdb-grid" role="listbox" aria-label="Library brushes">{mine.map(card)}</div> : null}
      {ready && !presets.length && group !== 'builtin' ? <div className="pdb-muted">No saved brushes yet. Set up a brush and a Look, then "Save current as new brush…", or duplicate a built-in one.</div> : null}
      {starters.length ? (
        <>
          <div className="pdb-section">Built-in (read-only, duplicate to change)</div>
          <div className="pdb-grid" role="listbox" aria-label="Built-in brushes">{starters.map(card)}</div>
        </>
      ) : null}
      {menu && mp ? (
        <div className="pdb-menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 330) }} onPointerDown={(e) => e.stopPropagation()}>
          <button onClick={act(() => void selectPreset(mp.id))}>Use</button>
          <button disabled={mBuiltin} onClick={act(() => setRenaming(mp.id))}>Rename</button>
          <button onClick={act(() => void duplicate(mp.id))}>Duplicate</button>
          <button disabled={mBuiltin} title="Overwrite with the current brush settings and Look" onClick={act(() => void updateFromCurrent(mp.id))}>Update from current</button>
          <button disabled={mBuiltin} onClick={act(() => void editPreset(mp.id, { favourite: !mp.favourite }))}>{mp.favourite ? 'Unfavourite' : 'Favourite'}</button>
          <button
            disabled={mBuiltin}
            onClick={act(() => {
              const t = window.prompt('Tags (comma separated)', mp.tags.join(', '));
              if (t !== null) void editPreset(mp.id, { tags: t.split(',').map((x) => x.trim()).filter(Boolean) });
            })}
          >
            Tags…
          </button>
          <button
            disabled={mBuiltin}
            onClick={act(() => {
              const f = window.prompt('Folder (empty = none)', mp.folder);
              if (f !== null) void editPreset(mp.id, { folder: f.trim() });
            })}
          >
            Move to folder…
          </button>
          <hr />
          <button onClick={act(() => exportPreset(mp.id))}>Export .pdbrush</button>
          <button onClick={act(() => revealPreset(mp))}>Where is it stored?</button>
          <hr />
          <button disabled={mBuiltin} onClick={act(() => void removePreset(mp.id))}>Delete</button>
        </div>
      ) : null}
    </div>
  );
}

function revealPreset(p: BrushPreset) {
  const s = useBrushLib.getState();
  const file = s.meta.mirrored[p.id];
  const where = p.builtIn
    ? 'Built into the app (not stored)'
    : s.mirror && file
      ? `${s.mirror.label}/${file} and this browser's library (${location.origin})`
      : `Only in this browser's library (IndexedDB for ${location.origin}). Link a folder to keep a file copy.`;
  useEditor.setState({ message: where });
  window.alert(where);
}

// ---------------------------------------------------------------------------------------------

/** Compact strip at the top of the Brush panel: favourites / library brushes first, then built-ins. */
export function BrushShelf() {
  useEffect(() => {
    void libraryReady().then(() => ensureAllThumbs());
  }, []);
  const presets = useBrushLib((s) => s.presets);
  const meta = useBrushLib((s) => s.meta);
  const thumbs = useBrushLib((s) => s.thumbs);
  const activeId = useBrushLib((s) => s.activeId);
  const { preset, modified } = useActivePreset();
  const list = [...displayOrder(presets, meta.order), ...builtIns()].slice(0, 24);
  return (
    <div className="pdb-shelf" role="listbox" aria-label="Brush library shelf">
      {list.map((p, i) => (
        <button
          key={p.id}
          className={`pdb-shelf-item ${p.id === activeId ? 'pdb-active' : ''}`}
          title={`${p.name}${i < 9 ? ` (key ${i + 1})` : ''}`}
          onClick={() => void selectPreset(p.id)}
        >
          {thumbs[p.id] ? <img src={thumbs[p.id]} alt="" draggable={false} /> : <div style={{ height: 27 }} />}
          <span>
            {p.name}
            {p.id === preset?.id && modified ? ' ●' : ''}
          </span>
        </button>
      ))}
      <div className="pdb-shelf-end">
        {preset && modified && !preset.builtIn ? <button className="pdb-btn pdb-small" onClick={() => void updateFromCurrent(preset.id)}>Update</button> : null}
        {preset && modified ? <button className="pdb-btn pdb-small" onClick={() => void revertToPreset()}>Revert</button> : null}
      </div>
    </div>
  );
}

export { BrushLibraryPanel };
