/**
 * Editor wiring for audio: decode every sound the document uses (on load and on change) so signals,
 * drivers and the mixdown have samples; redraw when new samples arrive (driven values may change);
 * tell core which document the brush's audio input reads.
 */
import { audioTrackList, onDecodedAudio, pruneSignalCache, setAudioDocumentProvider, type AudioTrackData } from '../../core/audio';
import { decodeAllAudio } from '../frames/audio';
import { docStore, requestRender } from '../state/session';

export const audioDocTracks = (): AudioTrackData[] => audioTrackList(docStore.doc);

let installed = false;
export function installAudioSetup(): void {
  if (installed) return;
  installed = true;
  setAudioDocumentProvider(() => docStore.doc);
  decodeAllAudio(docStore.doc);
  docStore.subscribe(() => {
    decodeAllAudio(docStore.doc);
    pruneSignalCache(docStore.doc);
  });
  onDecodedAudio(() => requestRender());
}

installAudioSetup();
