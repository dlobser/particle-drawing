/** Top bar: menus built from registered actions, workspace tabs, undo/redo state. */
import { useEffect, useState } from 'react';
import { actions, type ActionContext, type ActionDef } from '../actions';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine } from '../state/session';
import { WORKSPACES } from '../state/workspaces';
import { actionShortcut, useKeymap } from '../app/keymap';
import { shownNow, useSimpleMode } from '../simple/simpleMode';

const MENU_ORDER = ['File', 'Edit', 'View', 'Stroke', 'Animate', 'Render', 'Help'];

export function actionContext(): ActionContext {
  return { store: docStore, engine: getEngine(), workspace: useEditor.getState().workspace };
}

export function runAction(a: ActionDef) {
  const ctx = actionContext();
  if (a.enabled && !a.enabled(ctx)) return;
  void Promise.resolve(a.run(ctx)).catch((e) => {
    console.error(e);
    useEditor.setState({ message: `${a.label} failed: ${(e as Error).message}` });
  });
}

export function MenuBar() {
  const workspace = useEditor((s) => s.workspace);
  const setWorkspace = useEditor((s) => s.setWorkspace);
  useEditor((s) => s.revision);
  useKeymap((s) => s.overrides);
  const simple = useSimpleMode();
  const [open, setOpen] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [subPos, setSubPos] = useState({ left: 0, top: 0 });
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  // simple mode (editor/simple): items flagged `dynamic` are hidden; a menu with nothing left disappears
  const visible = actions.all().filter((a) => a.menu && (!a.workspaces || a.workspaces.includes(workspace)) && shownNow(a, simple));
  const menus = [...new Set(visible.map((a) => a.menu!))].sort((a, b) => rank(a) - rank(b));
  const ctx = actionContext();

  return (
    <div className="pd-menubar">
      <span className="pd-brand">Particle Drawing</span>
      {menus.map((m) => {
        const items = visible.filter((a) => a.menu === m);
        return (
          <div key={m} className="pd-menu" onPointerDown={(e) => e.stopPropagation()}>
            <button className={`pd-menu-title ${open === m ? 'pd-open' : ''}`} onClick={() => setOpen(open === m ? null : m)} onPointerEnter={() => open && setOpen(m)}>
              {m}
            </button>
            {open === m ? (
              <div className="pd-menu-list">
                {items.map((a, i) => (
                  <div key={a.id}>
                    {i > 0 && (items[i - 1].group ?? '') !== (a.group ?? '') ? <div className="pd-menu-sep" /> : null}
                    {a.submenu ? (
                      <div
                        className="pd-menu-subhost"
                        onPointerEnter={(e) => {
                          // the menu list scrolls, so the submenu is placed in window coordinates beside its row
                          const r = e.currentTarget.getBoundingClientRect();
                          setSubPos({ left: r.right - 2, top: Math.max(4, r.top - 5) });
                          setSub(a.id);
                        }}
                        onPointerLeave={() => setSub(null)}
                      >
                        <button className="pd-menu-item" disabled={a.enabled ? !a.enabled(ctx) : false} onClick={() => setSub(sub === a.id ? null : a.id)}>
                          <span>{a.label}</span>
                          <span className="pd-shortcut">›</span>
                        </button>
                        {sub === a.id && (!a.enabled || a.enabled(ctx)) ? (
                          <div className="pd-menu-list pd-menu-sub" style={{ left: subPos.left, top: subPos.top, maxHeight: `calc(100vh - ${subPos.top + 8}px)` }}>
                            {a.submenu(ctx).map((it) => (
                              <button
                                key={it.id}
                                className="pd-menu-item"
                                disabled={it.disabled}
                                onClick={() => {
                                  setOpen(null);
                                  setSub(null);
                                  it.run();
                                }}
                              >
                                <span>
                                  {it.swatch ? <span className="pd-menu-swatch" style={{ background: it.swatch }} /> : null}
                                  {it.label}
                                </span>
                                <span className="pd-shortcut">{it.checked ? '✓' : ''}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                    <button
                      className="pd-menu-item"
                      disabled={a.enabled ? !a.enabled(ctx) : false}
                      onClick={() => {
                        setOpen(null);
                        runAction(a);
                      }}
                    >
                      <span>{a.checked ? <span className="pd-menu-check">{a.checked(ctx) ? '✓' : ''}</span> : null}{a.label}</span>
                      <span className="pd-shortcut">{actionShortcut(a, workspace)}</span>
                    </button>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      <div className="pd-workspaces">
        {WORKSPACES.map((w) => (
          <button key={w.id} className={`pd-ws ${w.id === workspace ? 'pd-ws-active' : ''}`} title={w.id === 'draw' ? 'Painter keymap' : 'Maya keymap'} onClick={() => setWorkspace(w.id)}>
            {w.label}
          </button>
        ))}
      </div>
      <div className="pd-menubar-right">
        <button className="pd-btn pd-small" disabled={!docStore.history.canUndo} onClick={() => docStore.undo()} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button className="pd-btn pd-small" disabled={!docStore.history.canRedo} onClick={() => docStore.redo()} title="Redo (Ctrl+Shift+Z)">
          Redo
        </button>
      </div>
    </div>
  );
}

const rank = (m: string) => {
  const i = MENU_ORDER.indexOf(m);
  return i < 0 ? 50 : i;
};
