/**
 * Outliner panel (spec "outliner"): tree By Layer or By Surface, columns (visibility, lock, solo,
 * colour tag, Look swatch, keyed marker), rename (double-click; cameras: double-click looks through
 * the camera, Ctrl+double-click renames), drag to regroup / reparent / move
 * between drawings, search, select similar, selection sets, isolate, groups. Selection is the
 * editor selection, so the viewport and the outliner follow each other.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { findById, type Id, type Stroke } from '../../core';
import { Btn, Select } from '../edit/ui';
import { FluidTag } from '../fluid/tags';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { moveStrokesToSurface } from '../viewport3d/sceneCommands';
import { lookThroughCamera } from '../viewport3d/lookThrough';
import { openClip } from '../comps/ops';
import {
  cycleTag, deleteSelectionSet, groupSelection, isolated, moveToDrawing, recallSelectionSet, rename, reparent, saveSelectionSet,
  selectionSets, setGroup, toggleIsolate, toggleLayerVisible, toggleLock, toggleSolo, toggleVisible,
} from './commands';
import { buildTree, flatten, similarStrokes, type TreeItem } from './model';
import { tip } from '../shell/tip';

const hashColor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 55% 55%)`;
};

const icon: Record<TreeItem['kind'], string> = { folder: '▣', layer: '▤', drawing: '▭', group: '⧉', stroke: '〰', node: '◇', look: '◐', clip: '▶' };

function Cell(p: { children: React.ReactNode; title: string; onClick?(): void; dim?: boolean }) {
  return (
    <span
      title={p.title}
      onClick={(e) => {
        e.stopPropagation();
        p.onClick?.();
      }}
      style={{ width: 18, textAlign: 'center', cursor: p.onClick ? 'pointer' : 'default', opacity: p.dim ? 0.3 : 1, flex: '0 0 18px' }}
    >
      {p.children}
    </span>
  );
}

export function Outliner() {
  useEditor((s) => s.revision);
  const selection = useEditor((s) => s.selection);
  const frame = useEditor((s) => s.frame);
  const [mode, setMode] = useState<'layer' | 'surface'>('layer');
  const [allDrawings, setAllDrawings] = useState(false);
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(['f:looks', 'f:forces', 'f:frames', 'f:cameras']));
  const [editing, setEditing] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [setName, setSetName] = useState('Set 1');
  const doc = docStore.doc;
  const tree = buildTree(doc, { mode, allDrawings, frame });
  const rows = flatten(tree, collapsed, filter);
  const sel = new Set(selection);
  const keyed = useMemo(() => new Set(doc.tracks.filter((t) => t.keys.length).map((t) => t.target)), [doc.tracks, doc.tracks.length]);
  const sets = selectionSets();
  // selection made in the viewport: bring the first selected row into view
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = listRef.current?.querySelector('[data-pd-sel="1"]') as HTMLElement | null;
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [selection]);
  const firstStroke = selection.map((id) => findById<Stroke>(doc, id)).find((s) => s && (s as Stroke).curve) as Stroke | undefined;

  const toggle = (key: string) => {
    const n = new Set(collapsed);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    setCollapsed(n);
  };

  const click = (e: React.MouseEvent, it: TreeItem) => {
    if (!it.id || it.kind === 'look') {
      toggle(it.key);
      return;
    }
    const st = useEditor.getState();
    if (e.ctrlKey || e.metaKey) st.setSelection(sel.has(it.id) ? selection.filter((x) => x !== it.id) : [...selection, it.id]);
    else if (e.shiftKey) st.setSelection(sel.has(it.id) ? selection : [...selection, it.id]);
    else st.setSelection([it.id]);
    if (it.kind === 'layer') useEditor.setState({ activeLayerId: it.id });
  };

  const drop = (target: TreeItem, dragged: Id[]) => {
    for (const id of dragged) {
      const isStroke = doc.strokes.some((s) => s.id === id);
      const isNode = doc.nodes.some((n) => n.id === id);
      if (isStroke && target.kind === 'group' && target.id) setGroup([id], target.id);
      else if (isStroke && target.kind === 'drawing' && target.layerId && target.drawingId) {
        moveToDrawing(id, target.layerId, target.drawingId);
        setGroup([id], null);
      } else if (isStroke && target.kind === 'folder' && target.key === 'f:groups') setGroup([id], null);
      else if (isStroke && target.kind === 'node' && target.id) moveStrokesToSurface([id], target.id);
      else if (isNode && (target.kind === 'group' || target.kind === 'node') && target.id && target.id !== id) reparent(id, target.id);
      else if (isNode && target.kind === 'folder') reparent(id, null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Select<'layer' | 'surface'> value={mode} options={[['layer', 'By layer'], ['surface', 'By surface']]} onChange={(v) => setMode(v)} />
        <label style={{ display: 'inline-flex', gap: 3, alignItems: 'center' }}>
          <input type="checkbox" checked={allDrawings} onChange={(e) => setAllDrawings(e.target.checked)} /> All drawings
        </label>
      </div>
      <input className="pd-select" placeholder="Search by name" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="pd-buttons" style={{ flexWrap: 'wrap' }}>
        <Btn title={tip('Group the selection (strokes and groups)', 'action:outliner.group')} disabled={!selection.length} onClick={() => groupSelection()}>Group</Btn>
        <Btn title="Take selected strokes out of their group" disabled={!firstStroke} onClick={() => setGroup(selection, null)}>Ungroup</Btn>
        <Btn active={isolated()} title={tip('Isolate selection (hide everything else); click again to show all', 'action:outliner.isolate')} onClick={toggleIsolate}>Isolate</Btn>
      </div>
      <div className="pd-buttons" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="pd-muted">Similar:</span>
        {(['look', 'color', 'surface', 'frame'] as const).map((by) => (
          <Btn key={by} disabled={!firstStroke} onClick={() => firstStroke && useEditor.getState().setSelection(similarStrokes(doc, firstStroke, by, frame))}>
            {by === 'color' ? 'Colour' : by[0].toUpperCase() + by.slice(1)}
          </Btn>
        ))}
      </div>
      <div ref={listRef} style={{ border: '1px solid var(--pd-border)', borderRadius: 4, overflow: 'auto', maxHeight: 420, minHeight: 120 }}>
        {rows.map(({ item: it, depth }) => {
          const o = it.id ? findById<Record<string, unknown>>(doc, it.id) : undefined;
          const hidden = o?.visible === false;
          const isSel = !!it.id && sel.has(it.id);
          const hasKids = it.children.length > 0;
          const stroke = it.kind === 'stroke' ? (o as unknown as Stroke) : undefined;
          const look = stroke ? doc.looks.find((l) => l.id === stroke.look) : undefined;
          const solo = (doc.solo as { layer?: Id } | undefined)?.layer;
          return (
            <div
              key={it.key}
              draggable={!!it.id && (it.kind === 'stroke' || it.kind === 'group' || it.kind === 'node')}
              onDragStart={(e) => {
                const ids = it.id && sel.has(it.id) ? selection : it.id ? [it.id] : [];
                e.dataTransfer.setData('text/x-pd-ids', JSON.stringify(ids));
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (it.kind === 'group' || it.kind === 'drawing' || it.kind === 'node' || it.kind === 'folder') {
                  e.preventDefault();
                  setDragOver(it.key);
                }
              }}
              onDragLeave={() => setDragOver((k) => (k === it.key ? null : k))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                try {
                  drop(it, JSON.parse(e.dataTransfer.getData('text/x-pd-ids') || '[]') as Id[]);
                } catch {
                  /* not ours */
                }
              }}
              data-pd-sel={isSel ? '1' : undefined}
              onClick={(e) => click(e, it)}
              onDoubleClick={(e) => {
                if (!it.id || it.kind === 'folder') return;
                // a camera: look through it in the view under the cursor (Ctrl+double-click renames)
                if (it.kind === 'node' && o?.type === 'camera' && !(e.ctrlKey || e.metaKey)) lookThroughCamera(it.id);
                // a comp clip: open its comp (Ctrl+double-click renames)
                else if (it.kind === 'clip' && !(e.ctrlKey || e.metaKey)) openClip(it.id, useEditor.getState().frame);
                else setEditing(it.key);
              }}
              title={
                it.kind === 'node' && o?.type === 'camera'
                  ? 'Double-click: look through this camera · Ctrl+double-click: rename'
                  : it.kind === 'clip' ? 'Comp clip · double-click: open its comp · Ctrl+double-click: rename' : undefined
              }
              style={{
                display: 'flex', alignItems: 'center', gap: 2, padding: '1px 4px', paddingLeft: 4 + depth * 12, cursor: 'default',
                background: isSel ? 'rgba(58,142,230,0.35)' : dragOver === it.key ? 'rgba(255,170,40,0.25)' : undefined,
                opacity: hidden ? 0.5 : 1, whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{ width: 12, cursor: hasKids ? 'pointer' : 'default', flex: '0 0 12px' }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasKids) toggle(it.key);
                }}
              >
                {hasKids ? (collapsed.has(it.key) && !filter ? '▸' : '▾') : ''}
              </span>
              <span style={{ width: 16, flex: '0 0 16px', color: 'var(--pd-muted)' }}>{icon[it.kind]}</span>
              {editing === it.key ? (
                <input
                  autoFocus
                  defaultValue={it.label}
                  className="pd-select"
                  style={{ flex: 1, minWidth: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    if (it.id) rename(it.id, e.target.value.trim());
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setEditing(null);
                    e.stopPropagation();
                  }}
                />
              ) : (
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.label}</span>
              )}
              <FluidTag stroke={stroke} />
              {it.id && it.kind !== 'folder' && it.kind !== 'look' ? (
                <>
                  {keyed.has(it.id) ? <Cell title="Has keys">◆</Cell> : <Cell title="">{''}</Cell>}
                  {stroke ? (
                    <Cell title={`Look: ${look?.name ?? '?'}`}>
                      <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: hashColor(stroke.look) }} />
                    </Cell>
                  ) : (
                    <Cell title="">{''}</Cell>
                  )}
                  <Cell title="Colour tag (click to cycle)" onClick={() => cycleTag(it.id!)}>
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, border: '1px solid var(--pd-border)', background: (o?.tag as string) || 'transparent' }} />
                  </Cell>
                  {it.kind === 'layer' ? (
                    <Cell title="Solo layer" dim={solo !== it.id} onClick={() => toggleSolo(it.id!)}>S</Cell>
                  ) : (
                    <Cell title="">{''}</Cell>
                  )}
                  <Cell title="Lock" dim={!o?.locked} onClick={() => toggleLock(it.id!)}>🔒</Cell>
                  <Cell title="Visibility" dim={hidden} onClick={() => (it.kind === 'layer' ? toggleLayerVisible(it.id!) : toggleVisible(it.id!))}>
                    👁
                  </Cell>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="pd-group">Selection sets</div>
      <div className="pd-buttons" style={{ alignItems: 'center' }}>
        <input className="pd-select" value={setName} onChange={(e) => setSetName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <Btn disabled={!selection.length} onClick={() => saveSelectionSet(setName.trim() || 'Set')}>Save</Btn>
      </div>
      {sets.map((s) => (
        <div key={s.name} className="pd-buttons" style={{ alignItems: 'center' }}>
          <span style={{ flex: 1 }}>
            {s.name} <span className="pd-muted">({s.ids.length})</span>
          </span>
          <Btn onClick={() => recallSelectionSet(s.name)}>Select</Btn>
          <Btn onClick={() => deleteSelectionSet(s.name)}>✕</Btn>
        </div>
      ))}
    </div>
  );
}
