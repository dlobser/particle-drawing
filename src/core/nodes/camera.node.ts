import { registerNodeType } from './registry';

registerNodeType({
  id: 'camera',
  label: 'Camera',
  order: 10,
  defaults: () => ({
    projection: 'perspective',
    focalLength: 35,
    focusDistance: 2000,
    aperture: 0,
    near: 1,
    far: 100000,
    locked: true,
  }),
});
