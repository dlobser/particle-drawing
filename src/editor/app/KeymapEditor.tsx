/**
 * Preferences > Keymap: every action and tool with its key in the painter set (Draw) and the Maya set
 * (Edit / Animate / Render). Click a key to record a new one (Backspace clears, Escape cancels),
 * reset a row or a whole set. Conflicts within a set are shown in red with the other command's name.
 */
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { eventShortcut } from '../actions';
import { allCommands, findConflicts, KEYMAP_SETS, PRESETS, resetKeymap, setOverride, shortcutIn, useKeymap, type KeymapSet } from './keymap';
import { keyCapture } from './keyboard';

export const useKeymapUi = create<{ open: boolean }>()(() => ({ open: false }));

export function KeymapEditor() {
  const open = useKeymapUi((s) => s.open);
  const overrides = useKeymap((s) => s.overrides);
  const [filter, setFilter] = useState('');
  const [capture, setCapture] = useState<{ set: KeymapSet; id: string } | null>(null);
  const commands = useMemo(() => (open ? allCommands() : []), [open]);
  const conflicts = useMemo(
    () => Object.fromEntries(KEYMAP_SETS.map((s) => [s.id, findConflicts(s.id, commands, overrides)])) as Record<KeymapSet, Map<string, string[]>>,
    [commands, overrides],
  );

  useEffect(() => {
    if (!capture) return;
    keyCapture.active = true;
    const down = (e: KeyboardEvent) => {
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') setCapture(null);
      else if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setOverride(capture.set, capture.id, '');
        setCapture(null);
      } else {
        setOverride(capture.set, capture.id, eventShortcut(e));
        setCapture(null);
      }
    };
    window.addEventListener('keydown', down, true);
    return () => {
      keyCapture.active = false;
      window.removeEventListener('keydown', down, true);
    };
  }, [capture]);

  if (!open) return null;
  const f = filter.trim().toLowerCase();
  const rows = commands
    .filter((c) => !f || `${c.label} ${c.id} ${shortcutIn('painter', c, overrides)} ${shortcutIn('maya', c, overrides)}`.toLowerCase().includes(f))
    .sort((a, b) => (a.menu ?? 'zz').localeCompare(b.menu ?? 'zz') || a.label.localeCompare(b.label));
  const nConf = conflicts.painter.size + conflicts.maya.size;

  return (
    <div className="pd-modal-back" style={{ justifyContent: 'center' }} onPointerDown={(e) => e.target === e.currentTarget && useKeymapUi.setState({ open: false })}>
      <div className="pd-modal" style={{ width: 720, maxWidth: 'calc(100vw - 32px)' }}>
        <h3>
          Keymap <span className="pd-muted">painter set in Draw, Maya set in Edit / Animate / Render{nConf ? ` · ${nConf} conflicting bindings` : ''}</span>
        </h3>
        <div className="pd-buttons" style={{ marginBottom: 6 }}>
          <input className="pd-text" placeholder="Filter commands or keys" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1 }} />
          <button className="pd-btn" onClick={() => resetKeymap('painter')}>Reset painter</button>
          <button className="pd-btn" onClick={() => resetKeymap('maya')}>Reset Maya</button>
          <button className="pd-btn" onClick={() => resetKeymap()}>Reset all</button>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th>Command</th>
              {KEYMAP_SETS.map((s) => <th key={s.id}>{s.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} style={{ borderTop: '1px solid var(--pd-border)' }}>
                <td title={c.id}>
                  {c.label}
                  {c.menu ? <span className="pd-muted"> · {c.menu}</span> : null}
                  {c.workspaces ? <span className="pd-muted"> · {c.workspaces.join('/')}</span> : null}
                </td>
                {KEYMAP_SETS.map((s) => {
                  const key = shortcutIn(s.id, c, overrides);
                  const conflict = conflicts[s.id].get(c.id);
                  const changed = overrides[s.id][c.id] !== undefined;
                  const preset = PRESETS[s.id][c.id] !== undefined;
                  const capturing = capture?.set === s.id && capture.id === c.id;
                  return (
                    <td key={s.id} style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="pd-btn pd-small"
                        style={{ minWidth: 90, color: conflict ? '#ff6a5f' : undefined, fontWeight: changed ? 600 : undefined }}
                        title={conflict ? `Also used by: ${conflict.join(', ')}` : capturing ? 'Press a key (Backspace clears, Esc cancels)' : `Click to change${preset ? ' (set preset)' : ''}`}
                        onClick={() => setCapture({ set: s.id, id: c.id })}
                      >
                        {capturing ? 'press a key…' : key || '—'}
                      </button>
                      {changed ? (
                        <button className="pd-btn pd-small" title="Reset to default" onClick={() => setOverride(s.id, c.id, undefined)}>↺</button>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="pd-modal-buttons">
          <button className="pd-btn pd-primary" onClick={() => useKeymapUi.setState({ open: false })}>Close</button>
        </div>
      </div>
    </div>
  );
}
