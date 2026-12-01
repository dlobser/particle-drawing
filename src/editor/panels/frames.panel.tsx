/**
 * The Timeline panel (bottom dock): Frames, Dope sheet and Curves tabs sharing one ruler/playhead and
 * zoom (spec "workspace"). Tabs: src/editor/frames/TimelinePanel.tsx; views: frames/FramesPanel.tsx,
 * keys/DopeSheet.tsx, keys/CurveView.tsx.
 */
import { TimelinePanel } from '../frames/TimelinePanel';
import { registerPanel } from './registry';

registerPanel({ id: 'timeline', title: 'Timeline', area: 'bottom', order: 10, component: TimelinePanel, workspaces: ['draw', 'edit', 'animate'] });
