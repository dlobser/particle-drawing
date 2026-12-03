/** Restore the autosaved document (if any) and start autosaving. */
import { parseDocument } from '../../core';
import { readAutosave, startAutosave } from '../../io';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { ownerStarters } from '../../io/brushlib/starters';

/** No brush has ever been saved on this address (read before anything writes it). */
const firstRun = (() => {
  try {
    return localStorage.getItem('pd.brush.v1') === null;
  } catch {
    return false;
  }
})();

let started = false;

export async function startSession(): Promise<void> {
  if (started) return;
  started = true;
  try {
    const text = await readAutosave();
    if (text) {
      docStore.replaceDocument(parseDocument(text));
      useEditor.setState({ message: 'Restored autosave' });
    } else if (firstRun) {
      // nothing saved yet on this address: start with the first owner brush as a whole (its wet and
      // pen settings as well as its Look, which the start document already holds, so no undo step)
      const { applyPreset } = await import('../brushlib/apply');
      const first = ownerStarters()[0];
      if (first) applyPreset(first);
    }
  } catch (e) {
    console.warn('Autosave could not be restored', e);
    useEditor.setState({ message: 'Autosave could not be restored; started a new document' });
  }
  startAutosave(docStore, { onSaved: (where) => where === 'failed' && useEditor.setState({ message: 'Autosave failed (storage full?)' }) });
}
