/**
 * Tween menus and shortcuts (editor/tween): Animate > Tween between drawings (Alt+T), Tween key type
 * (Alt+K cycles), Make key from in-between, Bake in-betweens, Remove tween; Stroke > Morph to…
 * (Ctrl+Alt+M), Add morph target, Clear morph, Blend strokes… (Ctrl+Alt+B); Help > Bouncing ball tween.
 * The pairs view is a tool (Alt+Y, tools/tweenPairs.tool.ts).
 */
import { readTween, tweenEnabled } from '../../core/tween';
import type { TweenKeyType } from '../../curves/tweenTiming';
import { activeLayer } from '../frames/ops';
import '../tween/framesDecor';
import { bakeOp, bouncingBallOp, cycleKeyTypeOp, keyAtFrame, makeKeyOp, removeTweenOp, setKeyTypeOp, toggleTweenOp } from '../tween/ops';
import { blendStrokesAction, clearMorphAction, morphToAction, selectedStrokes } from '../tween/strokeOps';
import { cycleShapeKeyTypeOp, shapeKeysForTypeChange } from '../shapekeys/shapeKeys';
import { registerActions } from './registry';

const tweened = () => tweenEnabled(activeLayer());
const keyTypes: TweenKeyType[] = ['smooth', 'linear', 'flat', 'hold', 'custom'];

registerActions([
  { id: 'tween.toggle', dynamic: 'tween', label: 'Tween between drawings', menu: 'Animate', group: 'tween', order: 1, shortcut: 'Alt+T', workspaces: ['draw', 'animate'], run: toggleTweenOp },
  {
    id: 'tween.keyType', dynamic: 'tween', label: 'Tween key type', menu: 'Animate', group: 'tween', order: 2,
    enabled: () => tweened() && !!keyAtFrame(),
    run: cycleKeyTypeOp,
    submenu: () => {
      const l = activeLayer();
      const k = keyAtFrame(l);
      const cur = l && k ? readTween(l)?.keys?.[k.id]?.out ?? 'smooth' : undefined;
      return keyTypes.map((ty) => ({
        id: ty, label: ty[0].toUpperCase() + ty.slice(1), checked: cur === ty, disabled: !l || !k,
        run: () => l && k && setKeyTypeOp(l.id, k.id, ty),
      }));
    },
  },
  // also cycles shape keys (selected strokes' key on this frame, or shape keys selected in the dope sheet)
  { id: 'tween.cycleKey', label: 'Cycle tween / shape key type', menu: 'Animate', group: 'tween', order: 3, shortcut: 'Alt+K', workspaces: ['draw', 'animate', 'edit'], enabled: () => tweened() || shapeKeysForTypeChange().length > 0, run: () => void (cycleShapeKeyTypeOp() || cycleKeyTypeOp()) },
  { id: 'tween.makeKey', dynamic: 'tween', label: 'Make key from in-between', menu: 'Animate', group: 'tween', order: 4, enabled: () => tweened(), run: () => void makeKeyOp() },
  { id: 'tween.bake', dynamic: 'tween', label: 'Bake in-betweens to drawings', menu: 'Animate', group: 'tween', order: 5, enabled: () => tweened(), run: () => bakeOp(1) },
  { id: 'tween.bake2', dynamic: 'tween', label: 'Bake in-betweens on twos', menu: 'Animate', group: 'tween', order: 6, enabled: () => tweened(), run: () => bakeOp(2) },
  { id: 'tween.remove', dynamic: 'tween', label: 'Remove tween', menu: 'Animate', group: 'tween', order: 7, enabled: () => !!readTween(activeLayer()), run: removeTweenOp },
  { id: 'tween.morphTo', label: 'Morph to…', menu: 'Stroke', group: 'tween', order: 60, shortcut: 'Ctrl+Alt+M', enabled: () => selectedStrokes().length > 0, run: () => void morphToAction() },
  { id: 'tween.addTarget', label: 'Add morph target', menu: 'Stroke', group: 'tween', order: 61, enabled: () => selectedStrokes().length > 0, run: () => void morphToAction(true) },
  { id: 'tween.clearMorph', label: 'Clear morph', menu: 'Stroke', group: 'tween', order: 62, enabled: () => selectedStrokes().length > 0, run: clearMorphAction },
  { id: 'tween.blend', label: 'Blend strokes…', menu: 'Stroke', group: 'tween', order: 63, shortcut: 'Ctrl+Alt+B', enabled: () => selectedStrokes().length > 0, run: () => void blendStrokesAction() },
  { id: 'tween.sampleBall', dynamic: 'tween', label: 'Bouncing ball tween', menu: 'Help', order: 20, run: bouncingBallOp },
]);
