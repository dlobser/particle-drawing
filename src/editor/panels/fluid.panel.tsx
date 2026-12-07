/** Fluid panel (spec "forces" > Fluid); the component lives in editor/fluid/FluidPanel.tsx. */
import FluidPanel from '../fluid/FluidPanel';
import { registerPanel } from './registry';

registerPanel({ dynamic: 'fluid', id: 'fluid', title: 'Fluid', area: 'right', order: 72, component: FluidPanel, workspaces: ['draw', 'edit', 'animate'] });
