import { registerNodeType } from './registry';

/** Drawing surfaces. Only "plane" is implemented in v1 (the Home Plane is a plane at z = 0). */
registerNodeType({
  id: 'surface',
  label: 'Surface',
  order: 30,
  canHaveChildren: true,
  defaults: () => ({ shape: 'plane' }),
});
