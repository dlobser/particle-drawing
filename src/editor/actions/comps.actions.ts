/** Comp menu (precomps): new / duplicate / open / main comp, place a comp, precompose, back to the parent comp, clip clipboard. */
import { findClip } from '../../core';
import { openPrecompose } from '../comps/PrecomposeDialog';
import {
  addCompToTimeline, compName, copyClips, duplicateClips, duplicateCompUi, goBack, newCompUi, openClip, openComp, pasteClips, placeRefusal, selectedClipIds, setMainCompUi,
  splitClipsAtPlayhead,
} from '../comps/ops';
import { useCompsUi } from '../comps/state';
import { copyMeansClips, pasteMeansClips } from '../frames/clipContext';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

const M = 'Comp';
const picked = () => useCompsUi.getState().selectedComp ?? undefined;
const oneClip = () => {
  const ids = selectedClipIds();
  return ids.length === 1 ? findClip(docStore.doc, ids[0])?.clip : undefined;
};

registerActions([
  { id: 'comps.new', label: 'New comp', menu: M, group: 'a-comp', order: 1, run: () => void newCompUi() },
  {
    id: 'comps.duplicate', label: 'Duplicate comp', menu: M, group: 'a-comp', order: 2,
    run: () => duplicateCompUi(picked() ?? docStore.doc.openComp ?? ''),
    enabled: () => !!(picked() ?? docStore.doc.openComp),
  },
  {
    id: 'comps.setMain', label: 'Set open comp as main', menu: M, group: 'a-comp', order: 3,
    enabled: () => !!docStore.doc.openComp && docStore.doc.openComp !== docStore.doc.mainComp,
    run: () => docStore.doc.openComp && setMainCompUi(docStore.doc.openComp),
  },
  {
    id: 'comps.openClip', label: "Open selected clip's comp", menu: M, group: 'b-nav', order: 10,
    enabled: () => !!oneClip(),
    run: () => {
      const c = oneClip();
      if (c) openClip(c.id, Math.max(c.start, Math.min(c.start + c.length - 1, useEditor.getState().frame)));
    },
  },
  {
    id: 'comps.openPicked', label: 'Open comp picked in the Comps panel', menu: M, group: 'b-nav', order: 11,
    enabled: () => !!picked() && picked() !== docStore.doc.openComp,
    run: () => picked() && openComp(picked()!),
  },
  { id: 'comps.back', label: 'Back to parent comp', menu: M, group: 'b-nav', order: 12, enabled: () => useCompsUi.getState().trail.length > 0, run: goBack },
  {
    id: 'comps.addToTimeline', label: 'Add picked comp to timeline', menu: M, group: 'c-place', order: 20,
    enabled: () => !!picked() && !placeRefusal(picked()!),
    run: () => {
      const id = picked();
      if (!id) return void useEditor.setState({ message: 'Pick a comp in the Comps panel first' });
      const why = placeRefusal(id);
      if (why) return void useEditor.setState({ message: why });
      addCompToTimeline(id);
      useEditor.setState({ message: `Added "${compName(id)}" at frame ${useEditor.getState().frame}` });
    },
  },
  { id: 'comps.precompose', label: 'Precompose selected layers…', menu: M, group: 'c-place', order: 21, shortcut: 'Ctrl+Shift+C', run: () => openPrecompose() },
  // clips (the Frames tab also takes S, Delete, Ctrl+D on clips after a click on a comp layer)
  { id: 'comps.splitClips', label: 'Split clips at playhead', menu: M, group: 'd-clip', order: 30, enabled: () => selectedClipIds().length > 0, run: () => splitClipsAtPlayhead() },
  { id: 'comps.duplicateClips', label: 'Duplicate clips', menu: M, group: 'd-clip', order: 31, enabled: () => selectedClipIds().length > 0, run: () => duplicateClips() },
  // Ctrl+C / X / V are shared with the stroke and cell clipboards: frames/clipContext.ts picks one
  { id: 'comps.copyClips', label: 'Copy clips', menu: M, group: 'd-clip', order: 32, shortcut: 'Ctrl+C', enabled: copyMeansClips, run: () => void copyClips(false) },
  { id: 'comps.cutClips', label: 'Cut clips', menu: M, group: 'd-clip', order: 33, shortcut: 'Ctrl+X', enabled: copyMeansClips, run: () => void copyClips(true) },
  { id: 'comps.pasteClips', label: 'Paste clips at playhead', menu: M, group: 'd-clip', order: 34, shortcut: 'Ctrl+V', enabled: pasteMeansClips, run: () => pasteClips() },
]);
