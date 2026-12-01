/** Curve view panel (bottom dock); shares key selection with the dope sheet. See src/editor/keys/CurveView.tsx. */
import { CurveView } from '../keys/CurveView';
import { registerPanel } from './registry';

registerPanel({ id: 'curves', title: 'Curves', area: 'bottom', order: 21, component: CurveView, workspaces: ['animate', 'edit'] });
