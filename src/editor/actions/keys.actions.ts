/** Keying actions: S keys the transform of the selection, Shift+W/E/R position/rotation/scale; auto key toggle. */
import { findById, identityTransform, type Id, type Transform } from '../../core';
import { animatedValue, displayValue, entriesFor, setKeysCommand, type KeyEntry } from '../keys/keying';
import { useKeys } from '../keys/keyStore';
import { useMotionPaths } from '../keys/motionPath';
import { requestRender } from '../state/session';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { registerActions } from './registry';

function keyTransform(parts: ('t' | 'r' | 's')[], label: string) {
  const doc = docStore.doc;
  const frame = useEditor.getState().frame;
  const entries: KeyEntry[] = [];
  for (const id of useEditor.getState().selection as Id[]) {
    const obj = findById<{ transform?: Transform }>(doc, id);
    if (!obj) continue;
    const tf = obj.transform ?? identityTransform();
    for (const p of parts) {
      const path = `transform.${p}`;
      // the shown value: a pending (changed, not keyed) edit, else the animated value
      const v = displayValue(id, path, { type: 'vec3' } as never, animatedValue(doc, id, path, { type: 'vec3' } as never, tf[p], frame), frame);
      entries.push(...entriesFor(id, path, { type: 'vec3' } as never, v, frame));
    }
  }
  if (entries.length) {
    docStore.execute(setKeysCommand(entries, label));
    // the keyed values are no longer "changed but not keyed"
    const ks = useKeys.getState();
    const pending = new Map([...ks.pending].filter(([k]) => !entries.some((e) => k === `${e.target}|${e.path.replace(/\.\d$/, '')}` || k === `${e.target}|${e.path}`)));
    if (pending.size !== ks.pending.size) ks.set({ pending });
  }
}

const has = () => useEditor.getState().selection.length > 0;

registerActions([
  {
    id: 'keys.motionPaths', label: 'Toggle motion paths', menu: 'View', group: 'overlays', order: 60,
    run: () => {
      const on = !useMotionPaths.getState().on;
      useMotionPaths.setState({ on });
      useEditor.setState({ message: `Motion paths ${on ? 'on' : 'off'}` });
      requestRender();
    },
  },
  { id: 'keys.transform', label: 'Key transform', menu: 'Animate', group: 'keys', order: 10, shortcut: 'S', workspaces: ['animate', 'edit'], enabled: has, run: () => keyTransform(['t', 'r', 's'], 'Key transform') },
  { id: 'keys.position', label: 'Key position', menu: 'Animate', group: 'keys', order: 11, shortcut: 'Shift+W', workspaces: ['animate', 'edit'], enabled: has, run: () => keyTransform(['t'], 'Key position') },
  { id: 'keys.rotation', label: 'Key rotation', menu: 'Animate', group: 'keys', order: 12, shortcut: 'Shift+E', workspaces: ['animate', 'edit'], enabled: has, run: () => keyTransform(['r'], 'Key rotation') },
  { id: 'keys.scale', label: 'Key scale', menu: 'Animate', group: 'keys', order: 13, shortcut: 'Shift+R', workspaces: ['animate', 'edit'], enabled: has, run: () => keyTransform(['s'], 'Key scale') },
  {
    id: 'keys.autoKey', label: 'Toggle auto key', menu: 'Animate', group: 'keys', order: 14,
    run: () => {
      const k = useKeys.getState();
      k.set({ autoKey: !k.autoKey });
      useEditor.setState({ message: `Auto key ${!k.autoKey ? 'on' : 'off'}` });
    },
  },
]);
