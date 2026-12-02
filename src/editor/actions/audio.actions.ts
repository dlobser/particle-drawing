/** Audio actions: tap markers, clip edits at the playhead, mixdown to WAV (menu "Animate" / "Render"). */
import { encodeWav16, renderAudioMix } from '../../core/audio';
import { newTrackOp, splitAtPlayheadOp, tapMarkerOp } from '../audio/ops';
import '../audio/setup';
import { setTimelineTab } from '../frames/TimelinePanel';
import { registerActions } from './registry';

registerActions([
  { id: 'audio.tapMarker', label: 'Tap marker (in time with playback)', menu: 'Animate', group: 'z-audio', order: 1, shortcut: 'Shift+M', run: () => tapMarkerOp() },
  { id: 'audio.split', label: 'Split audio clips at playhead', menu: 'Animate', group: 'z-audio', order: 2, run: () => splitAtPlayheadOp() },
  { id: 'audio.newTrack', label: 'New audio track', menu: 'Animate', group: 'z-audio', order: 3, run: () => { newTrackOp(); setTimelineTab('audio'); } },
  { id: 'audio.showTab', label: 'Audio timeline', menu: 'Animate', group: 'z-audio', order: 4, run: () => setTimelineTab('audio') },
  {
    id: 'audio.mixdown', label: 'Mix audio to WAV', menu: 'Render', group: 'z-audio', order: 50,
    run: (c) => {
      const s = c.store.doc.settings;
      const first = typeof s.rangeIn === 'number' ? s.rangeIn : 0;
      const last = typeof s.rangeOut === 'number' ? s.rangeOut : s.frames - 1;
      const mix = renderAudioMix(c.store.doc, { first, last });
      if (!mix) {
        alert('There is no audible audio (or it is still decoding).');
        return;
      }
      const url = URL.createObjectURL(new Blob([encodeWav16(mix) as BlobPart], { type: 'audio/wav' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mix.wav';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  },
]);
