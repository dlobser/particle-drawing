/** View > Simple mode (Alt+M): every dynamic feature off, plain frame-by-frame animation (editor/simple). */
import { simpleModeOn, toggleSimpleMode } from '../simple/simpleMode';
import { registerActions } from './registry';

registerActions([
  { id: 'view.simpleMode', label: 'Simple mode (animation only)', menu: 'View', group: 'quality', order: 6.6, shortcut: 'Alt+M', checked: () => simpleModeOn(), run: () => toggleSimpleMode() },
]);
