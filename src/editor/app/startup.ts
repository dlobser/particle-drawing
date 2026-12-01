/** Restore the autosaved document (if any) and start autosaving. */
import { parseDocument } from '../../core';
import { readAutosave, startAutosave } from '../../io';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';

let started = false;

export async function startSession(): Promise<void> {
  if (started) return;
  started = true;
  try {
    const text = await readAutosave();
    if (text) {
      docStore.replaceDocument(parseDocument(text));
      useEditor.setState({ message: 'Restored autosave' });
    }
  } catch (e) {
    console.warn('Autosave could not be restored', e);
    useEditor.setState({ message: 'Autosave could not be restored; started a new document' });
  }
  startAutosave(docStore, { onSaved: (where) => where === 'failed' && useEditor.setState({ message: 'Autosave failed (storage full?)' }) });
}
