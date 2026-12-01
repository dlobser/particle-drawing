/** Frames tab of the timeline (spec "frames"): layers, drawings, holds, playback, onion skin, audio. */
import { FramesPanel } from '../frames/FramesPanel';
import { registerPanel } from './registry';

registerPanel({ id: 'frames', title: 'Frames', area: 'bottom', order: 10, component: FramesPanel, workspaces: ['draw', 'edit', 'animate'] });
