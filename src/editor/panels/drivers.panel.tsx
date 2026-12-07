/** Drivers panel registration (editor/drivers/DriversPanel.tsx). */
import { DriversPanel } from '../drivers/DriversPanel';
import '../audio/setup';
import { registerPanel } from './registry';

registerPanel({ dynamic: 'drivers', id: 'drivers', title: 'Drivers', area: 'right', order: 75, component: DriversPanel, workspaces: ['draw', 'edit', 'animate'] });
