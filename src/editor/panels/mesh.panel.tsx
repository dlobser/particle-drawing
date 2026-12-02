import { MeshPanel } from '../mesh/MeshPanel';
import { registerPanel } from './registry';

registerPanel({ id: 'mesh', title: 'Mesh', area: 'right', order: 46, component: MeshPanel, workspaces: ['draw', 'edit', 'animate'] });
