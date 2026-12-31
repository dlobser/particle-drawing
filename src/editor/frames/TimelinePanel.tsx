/**
 * The Timeline panel (spec "workspace"): three tabs - Frames, Dope sheet, Curves - sharing one time
 * ruler, playhead and zoom/scroll (frames/timeView.ts). The active tab is remembered per workspace
 * (Draw opens on Frames, Animate on the Dope sheet). The range bar at the bottom (RangeBar.tsx) pans and
 * zooms that shared view in every tab; the wheel mapping is frames/timeZoom.ts wheelAction.
 */
import { CompBar } from '../comps/CompBar';
import { create } from 'zustand';
import { AudioTimeline } from '../audio/AudioTimeline';
import { CurveView } from '../keys/CurveView';
import { DopeSheet } from '../keys/DopeSheet';
import { useEditor } from '../state/editorStore';
import type { WorkspaceId } from '../state/workspaces';
import { FramesPanel } from './FramesPanel';
import { RangeBar } from './RangeBar';

export type TimelineTab = 'frames' | 'dopesheet' | 'curves' | 'audio';

const TABS: { id: TimelineTab; label: string; title: string }[] = [
  { id: 'frames', label: 'Frames', title: 'Layers, drawings, holds, onion skin, audio' },
  { id: 'dopesheet', label: 'Dope sheet', title: 'Keys of the selection (and pinned objects)' },
  { id: 'curves', label: 'Curves', title: 'Animation curves of the selected keys / properties' },
  { id: 'audio', label: 'Audio', title: 'Audio tracks and clips: drop sounds, move, trim, split, fade; signal lanes' },
];

const KEY = 'pd.timeline.tabs.v1';
const DEFAULTS: Record<WorkspaceId, TimelineTab> = { draw: 'frames', edit: 'dopesheet', animate: 'dopesheet', render: 'frames' };

function load(): Record<WorkspaceId, TimelineTab> {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<WorkspaceId, TimelineTab>>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const useTimelineTabs = create<{ tabs: Record<WorkspaceId, TimelineTab> }>()(() => ({ tabs: typeof localStorage !== 'undefined' ? load() : { ...DEFAULTS } }));

export function setTimelineTab(tab: TimelineTab, ws: WorkspaceId = useEditor.getState().workspace): void {
  const tabs = { ...useTimelineTabs.getState().tabs, [ws]: tab };
  useTimelineTabs.setState({ tabs });
  try {
    localStorage.setItem(KEY, JSON.stringify(tabs));
  } catch {
    /* ignore */
  }
}

export function TimelinePanel() {
  const ws = useEditor((s) => s.workspace);
  const tab = useTimelineTabs((s) => s.tabs[ws]) ?? DEFAULTS[ws];
  const Body = tab === 'dopesheet' ? DopeSheet : tab === 'curves' ? CurveView : tab === 'audio' ? AudioTimeline : FramesPanel;
  return (
    <div className="pd-timeline" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="pd-tabs" role="tablist" style={{ borderBottom: '1px solid var(--pd-border)', paddingTop: 2 }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === tab}
            className={`pd-tab ${t.id === tab ? 'pd-tab-active' : ''}`}
            title={t.title}
            onClick={() => setTimelineTab(t.id, ws)}
          >
            {t.label}
          </button>
        ))}
        <CompBar />
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        <Body />
      </div>
      <RangeBar />
    </div>
  );
}
