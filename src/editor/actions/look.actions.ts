/** Stroke > Assign Look > (one item per Look): assigns it to the selected strokes in one undo step. */
import { docStore } from '../state/session';
import { useEditor } from '../state/editorStore';
import { assignLookCommand, commonLook, lookSwatch, strokesOf } from '../panels/lookOps';
import { registerActions } from './registry';

const selected = () => strokesOf(docStore.doc, useEditor.getState().selection);

registerActions([
  {
    id: 'stroke.assignLook',
    label: 'Assign Look',
    menu: 'Stroke',
    group: 'look',
    order: 5,
    enabled: () => selected().length > 0,
    run: () => {},
    submenu: () => {
      const sel = selected();
      const common = commonLook(sel);
      return docStore.doc.looks.map((l) => ({
        id: l.id,
        label: l.name,
        swatch: lookSwatch(l),
        checked: common === l.id,
        run: () => {
          const cmd = assignLookCommand(docStore.doc, sel.map((s) => s.id), l.id);
          if (cmd) docStore.execute(cmd);
        },
      }));
    },
  },
]);
