/**
 * Master effects of stroke sound (settings.soundFx: master level, grain budget, echo, reverb), shared
 * by every sound style in the project. A collapsible group in the Look panel, shown only while stroke
 * sound is on; sound styles feed it through their Echo send / Reverb send.
 */
import { SETTINGS_ID } from '../../core';
import { PropertyList } from '../widgets/PropertyList';
import { SoundSection } from './SoundSection';
import { useStrokeSound } from './soundSwitch';

export const SOUND_FX_SECTION = 'sound-fx';

export function SoundFxSection() {
  const on = useStrokeSound();
  if (!on) return null;
  return (
    <div className="pds-fx">
      <SoundSection id={SOUND_FX_SECTION} title="Sound effects" defaultOpen={false} summary="echo, reverb, master level">
        <p className="pds-note">Shared by every sound style in the project. Each style sends to them with its Echo send and Reverb send.</p>
        <PropertyList target={SETTINGS_ID} owner="soundFx" />
      </SoundSection>
    </div>
  );
}
