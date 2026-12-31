/** Comps panel (precomps): the list of comps, open / main / new / duplicate / rename / delete, drag onto the timeline. See editor/comps/CompsList.tsx. */
import { CompsList } from '../comps/CompsList';
import { registerPanel } from './registry';

registerPanel({ id: 'comps', title: 'Comps', area: 'right', order: 42, component: CompsList });
