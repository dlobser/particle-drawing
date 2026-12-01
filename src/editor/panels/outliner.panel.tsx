import { Outliner } from '../outliner/Outliner';
import { registerPanel } from './registry';

registerPanel({ id: 'outliner', title: 'Outliner', area: 'right', order: 20, component: Outliner, workspaces: ['draw', 'edit', 'animate'] });
