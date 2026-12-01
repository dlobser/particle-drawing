/** Dope sheet panel (bottom dock). Implementation in src/editor/keys/DopeSheet.tsx. */
import { DopeSheet } from '../keys/DopeSheet';
import { registerPanel } from './registry';

registerPanel({ id: 'dopesheet', title: 'Dope sheet', area: 'bottom', order: 20, component: DopeSheet, workspaces: ['animate', 'edit', 'draw'] });
