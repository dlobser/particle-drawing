/** Smear menu entries (Stroke menu): bake, animate the head, select targets, toggle on/off. */
import { setProperty, type Id } from '../../core';
import { animateSmearHead, selectedSmears } from '../panels/smear.panel';
import { bakeSmearCommand } from '../smear/bake';
import { useEditor } from '../state/editorStore';
import { registerActions } from './registry';

const any = () => selectedSmears().length > 0;

registerActions([
  { id: 'smear.tool', dynamic: 'smear', label: 'Smear tool', menu: 'Stroke', group: 'smear', order: 1, run: () => useEditor.getState().setTool('smear') },
  {
    id: 'smear.bake', dynamic: 'smear', label: 'Bake smear to shape keys', menu: 'Stroke', group: 'smear', order: 2, enabled: any,
    run: (c) => c.store.execute(bakeSmearCommand(c.store.doc, selectedSmears().map((s) => s.id), useEditor.getState().frame)),
  },
  { id: 'smear.animate', dynamic: 'smear', label: 'Animate smear head (24 frames)', menu: 'Stroke', group: 'smear', order: 3, enabled: any, run: () => animateSmearHead(24) },
  {
    id: 'smear.selectTargets', dynamic: 'smear', label: 'Select smear targets', menu: 'Stroke', group: 'smear', order: 4, enabled: any,
    run: () => {
      const ids = selectedSmears().flatMap((s) => ((s.smear as { targets?: Id[] } | undefined)?.targets ?? []));
      useEditor.getState().setSelection([...new Set(ids)]);
    },
  },
  {
    id: 'smear.toggle', dynamic: 'smear', label: 'Smear on / off', menu: 'Stroke', group: 'smear', order: 5, enabled: any,
    run: (c) => {
      const list = selectedSmears();
      c.store.beginGesture('Toggle smear');
      for (const s of list) c.store.execute(setProperty(s.id, 'smear.enabled', (s.smear as { enabled?: boolean } | undefined)?.enabled === false));
      c.store.endGesture();
    },
  },
]);
