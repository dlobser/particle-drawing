/** Status strip badge shown while simple mode is on (click = switch it off; View > Simple mode, Alt+M). */
import { toggleSimpleMode, useSimpleMode } from './simpleMode';
import { tip } from '../shell/tip';

export function SimpleModeBadge() {
  const on = useSimpleMode();
  if (!on) return null;
  return (
    <button
      className="pd-btn pd-small pd-simple-badge"
      data-simple-mode="on"
      title={tip('Simple mode is on: forces, fluid, smear, echoes, trails, drivers, tweens, depth effects, accumulation passes and draw-on are off (nothing is deleted). Click to switch it off.', 'action:view.simpleMode')}
      onClick={() => toggleSimpleMode(false)}
    >
      Simple mode
    </button>
  );
}
