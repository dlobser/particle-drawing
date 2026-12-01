/** Key commands used by the dope sheet, curve view, their keyboard handling and menus. */
import { SETTINGS_ID, type Id, type PDDocument } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { useKeys } from './keyStore';
import {
  copyKeys, deleteKeys, duplicateKeys, ensureKeyIds, moveKeys, pasteKeys, selectedKeys, staggerKeys, tracksEdit, type PasteOptions,
} from './ops';

export const sel = () => useKeys.getState().selected;

export function runKeyOp(label: string, fn: (doc: PDDocument) => void) {
  docStore.execute(tracksEdit(label, fn));
  requestRender();
}

/** Objects shown in the dope sheet: pinned, then the selection, then (if nothing) everything animated. */
export function shownObjects(): Id[] {
  const doc = docStore.doc;
  ensureKeyIds(doc);
  const { pinned, onlySelected } = useKeys.getState();
  const selection = useEditor.getState().selection;
  const out: Id[] = [];
  for (const id of [...pinned, ...selection]) if (!out.includes(id)) out.push(id);
  // with nothing selected, or "only selected" off: every animated object
  if (!out.length || !onlySelected) for (const t of doc.tracks) if (!out.includes(t.target) && t.target !== SETTINGS_ID) out.push(t.target);
  // project settings tracks always listed last when present
  if (doc.tracks.some((t) => t.target === SETTINGS_ID) && !out.includes(SETTINGS_ID)) out.push(SETTINGS_ID);
  return out;
}

export function deleteSelectedKeys() {
  if (!sel().size) return;
  runKeyOp('Delete keys', (d) => deleteKeys(d, sel()));
  useKeys.getState().select([]);
}

export function nudgeKeys(df: number) {
  if (!sel().size) return;
  runKeyOp('Nudge keys', (d) => moveKeys(d, sel(), df, useKeys.getState().ripple));
}

export function copySelectedKeys(cut = false) {
  const clip = copyKeys(docStore.doc, sel());
  if (!clip) return;
  useKeys.getState().set({ clip });
  if (cut) deleteSelectedKeys();
}

export function pasteAtPlayhead(opt: PasteOptions & { toSelection?: boolean } = {}) {
  const clip = useKeys.getState().clip;
  if (!clip) return;
  const frame = useEditor.getState().frame;
  let ids: string[] = [];
  const targets = opt.toSelection ? useEditor.getState().selection : undefined;
  runKeyOp(opt.reversed ? 'Paste keys reversed' : opt.replace ? 'Paste keys (replace)' : 'Paste keys', (d) => {
    ids = pasteKeys(d, clip, frame, { ...opt, targets });
  });
  useKeys.getState().select(ids);
}

export function duplicateSelectedKeys(): Map<string, string> {
  let map = new Map<string, string>();
  runKeyOp('Duplicate keys', (d) => (map = duplicateKeys(d, sel())));
  return map;
}

/** Stagger: offset the selected keys of each object by n frames, in selection order. */
export function staggerSelected(n: number) {
  if (!sel().size) return;
  const order = [...useKeys.getState().pinned, ...useEditor.getState().selection];
  runKeyOp(`Stagger ${n}`, (d) => staggerKeys(d, sel(), n, order));
}

export function selectAllKeys() {
  const ids: string[] = [];
  const shown = new Set(shownObjects());
  for (const t of docStore.doc.tracks) if (shown.has(t.target)) for (const k of t.keys) if (k.id) ids.push(k.id);
  useKeys.getState().select(ids);
}

export function selectionTimeRange(): [number, number] | null {
  const hits = selectedKeys(docStore.doc, sel());
  if (!hits.length) return null;
  return [Math.min(...hits.map((h) => h.key.t)), Math.max(...hits.map((h) => h.key.t))];
}

/** Handle the editing shortcuts shared by both views. Returns true if handled. */
export function handleKeyShortcut(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (e.key === 'Delete' || e.key === 'Backspace') deleteSelectedKeys();
  else if (e.key === 'ArrowLeft' && !ctrl) nudgeKeys(e.shiftKey ? -10 : -1);
  else if (e.key === 'ArrowRight' && !ctrl) nudgeKeys(e.shiftKey ? 10 : 1);
  else if (ctrl && k === 'c') copySelectedKeys();
  else if (ctrl && k === 'x') copySelectedKeys(true);
  else if (ctrl && e.shiftKey && k === 'v') pasteAtPlayhead({ replace: true });
  else if (ctrl && e.altKey && k === 'v') pasteAtPlayhead({ reversed: true });
  else if (ctrl && k === 'v') pasteAtPlayhead();
  else if (ctrl && k === 'd') {
    const map = duplicateSelectedKeys();
    useKeys.getState().select(map.values());
  } else if (ctrl && k === 'a') selectAllKeys();
  else return false;
  return true;
}
