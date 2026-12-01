import { registerNodeType } from './registry';

registerNodeType({
  id: 'group',
  label: 'Group',
  order: 20,
  canHaveChildren: true,
  defaults: () => ({ constraints: [] }),
});
