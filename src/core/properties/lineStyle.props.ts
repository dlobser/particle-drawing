/** Plain fast line / ribbon-lite style. Owner "style:line". */
import { registerProperties } from './registry';

registerProperties([
  { owner: 'style:line', path: 'enabled', label: 'Enabled', type: 'boolean', default: true, keyable: false, group: 'Line' },
  { owner: 'style:line', path: 'widthScale', label: 'Width scale', type: 'number', default: 1, min: 0, softMax: 4, keyable: true, group: 'Line' },
  { owner: 'style:line', path: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, keyable: true, group: 'Line' },
  {
    owner: 'style:line', path: 'cap', label: 'Ends', type: 'enum', default: 'round', keyable: false, group: 'Line',
    options: [{ value: 'round', label: 'Round' }, { value: 'flat', label: 'Flat' }],
  },
  {
    owner: 'style:line', path: 'blend', label: 'Blend', type: 'enum', default: 'normal', keyable: false, group: 'Line',
    options: [{ value: 'normal', label: 'Normal' }, { value: 'add', label: 'Add' }, { value: 'screen', label: 'Screen' }, { value: 'multiply', label: 'Multiply' }, { value: 'erase', label: 'Erase' }],
  },
]);
