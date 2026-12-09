/**
 * The stroke sound switch in the editor (`settings.strokeSound`, core/sound/model.ts): one undoable
 * command, a React hook, and the check the menu item and the Look panel use. While it is off the
 * editor shows no sound UI except this switch (Animate menu, Inspector project settings, and a
 * "Turn on" button on sound styles already in a Look).
 */
import { setProperty, SETTINGS_ID } from '../../core';
import { isStrokeSoundOn, STROKE_SOUND_PATH } from '../../core/sound/model';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

/** Is stroke sound on in the open document? */
export const strokeSoundOn = (): boolean => isStrokeSoundOn(docStore.doc.settings);

/** React: stroke sound switch of the open document (re-renders on document changes). */
export function useStrokeSound(): boolean {
  useEditor((s) => s.revision);
  return strokeSoundOn();
}

/** Switch stroke sound on / off: one undo step, saved with the file. */
export function toggleStrokeSound(on = !strokeSoundOn()): void {
  docStore.execute(setProperty(SETTINGS_ID, STROKE_SOUND_PATH, on, on ? 'Stroke sound on' : 'Stroke sound off'));
  useEditor.setState({
    message: on ? 'Stroke sound on: add a Sound style to a Look (Look panel > Add style…).' : 'Stroke sound off: lines are silent; sound styles stay in their Looks.',
  });
}
