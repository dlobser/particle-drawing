/**
 * View > Look through: switch the camera the view under the cursor shows, without keying a cut
 * (view state only: never changes the document, never undoable). Implementation in
 * src/editor/viewport3d/lookThrough.ts; the pure rules in src/engine/scene/cameras.ts.
 */
import { backToShot, cutToLookHere, lookedCamera, lookNext, lookThroughSelected, selectedCamera, targetPane, applyLookToWholeShot } from '../viewport3d/lookThrough';
import { registerActions } from './registry';

const V = 'View';

registerActions([
  { id: 'view.look.next', label: 'Look through next camera', menu: V, group: 'w-look', order: 46, shortcut: 'Alt+.', run: () => lookNext(1) },
  { id: 'view.look.prev', label: 'Look through previous camera', menu: V, group: 'w-look', order: 47, shortcut: 'Alt+,', run: () => lookNext(-1) },
  {
    id: 'view.look.selected', label: 'Look through selected camera', menu: V, group: 'w-look', order: 48, shortcut: 'Alt+C',
    enabled: () => selectedCamera() !== null, run: () => void lookThroughSelected(),
  },
  { id: 'view.look.shot', label: 'Back to shot (follow cuts)', menu: V, group: 'w-look', order: 49, shortcut: 'Alt+Shift+C', run: () => backToShot() },
  {
    id: 'view.look.cutHere', label: 'Cut to the viewed camera here', menu: V, group: 'w-look', order: 49.1,
    enabled: () => lookedCamera(targetPane()) !== null, run: () => cutToLookHere(),
  },
  {
    id: 'view.look.wholeShot', label: 'Use the viewed camera for the whole shot', menu: V, group: 'w-look', order: 49.2,
    enabled: () => lookedCamera(targetPane()) !== null, run: () => applyLookToWholeShot(),
  },
]);
