/**
 * A dock area: tabs of the panels registered for it in the current workspace, a resize handle and a
 * collapse toggle. Layout (size, collapsed, active tab) is saved per workspace.
 */
import { useRef } from 'react';
import { openPanelHelp } from '../help/state';
import { panels } from '../panels';
import { useEditor } from '../state/editorStore';
import type { DockAreaId } from '../state/workspaces';
import { shownNow, useSimpleMode } from '../simple/simpleMode';

export function DockArea({ area }: { area: DockAreaId }) {
  const workspace = useEditor((s) => s.workspace);
  const layout = useEditor((s) => s.layout[s.workspace][area]);
  const setArea = useEditor((s) => s.setArea);
  const simple = useSimpleMode();
  const list = panels.all().filter((p) => p.area === area && (!p.workspaces || p.workspaces.includes(workspace)) && shownNow(p, simple));
  const drag = useRef<{ start: number; size: number } | null>(null);
  if (!list.length) return null;
  const active = list.find((p) => p.id === layout.active) ?? list[0];
  const horizontal = area === 'bottom';
  const Active = active.component;

  const handle = (
    <div
      className={`pd-resize pd-resize-${area}`}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { start: horizontal ? e.clientY : e.clientX, size: layout.size };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const pos = horizontal ? e.clientY : e.clientX;
        const delta = area === 'left' ? pos - d.start : d.start - pos;
        setArea(area, { size: Math.min(900, Math.max(120, d.size + delta)), collapsed: false });
      }}
      onPointerUp={() => (drag.current = null)}
      onDoubleClick={() => setArea(area, { collapsed: !layout.collapsed })}
      title="Drag to resize, double-click to collapse"
    />
  );

  const style = layout.collapsed ? undefined : horizontal ? { height: layout.size } : { width: layout.size };
  return (
    <div className={`pd-dock pd-dock-${area} ${layout.collapsed ? 'pd-collapsed' : ''}`} style={style}>
      {area !== 'left' ? handle : null}
      <div className="pd-dock-inner">
        <div className="pd-tabs">
          {list.map((p) => (
            <button
              key={p.id}
              className={`pd-tab ${p.id === active.id && !layout.collapsed ? 'pd-tab-active' : ''}`}
              onClick={() => setArea(area, { active: p.id, collapsed: p.id === active.id ? !layout.collapsed : false })}
            >
              {p.title}
            </button>
          ))}
          <button className="pd-tab-help" title={`Help for the ${active.title} panel`} onClick={() => openPanelHelp(active.id)}>
            ?
          </button>
        </div>
        {layout.collapsed ? null : (
          <div className="pd-panel-body">
            <Active />
          </div>
        )}
      </div>
      {area === 'left' ? handle : null}
    </div>
  );
}
