/**
 * Comp graph (pure): which comps use which, cycle checks, users of a comp. A comp "uses" another when one
 * of its comp layers holds a clip of it. Comps nest but never cyclically (canPlaceComp guards every
 * placement; evaluation still stops at MAX_COMP_DEPTH in case a file was edited by hand).
 */
import type { Clip, Comp, Id, PDDocument } from '../types';
import { compLayers, findComp, layerClips, rootDocument } from './model';

/** Nesting limit for evaluation (a cycle in a hand-edited file stops here). */
export const MAX_COMP_DEPTH = 16;

export interface CompInfo {
  id: Id;
  name: string;
  open: boolean;
  main: boolean;
}

/** Every comp in user order, with open / main flags. */
export function listComps(doc: PDDocument): CompInfo[] {
  const root = rootDocument(doc);
  return (root.comps ?? []).map((c: Comp) => ({ id: c.id, name: c.name, open: c.id === root.openComp, main: c.id === root.mainComp }));
}

/** Every clip of a comp with its layer (all comp layers of that comp). */
export function compClips(doc: PDDocument, compId: Id): { layerId: Id; clip: Clip }[] {
  const out: { layerId: Id; clip: Clip }[] = [];
  for (const layer of compLayers(doc, compId)) for (const clip of layerClips(layer)) out.push({ layerId: layer.id, clip });
  return out;
}

/** Comps a comp places directly (its clips' comps, unique, in first-use order). */
export function compUses(doc: PDDocument, compId: Id): Id[] {
  const out: Id[] = [];
  for (const { clip } of compClips(doc, compId)) if (!out.includes(clip.comp)) out.push(clip.comp);
  return out;
}

/** Every comp reachable from compId through clips (not including itself unless there is a cycle). */
export function compUsesDeep(doc: PDDocument, compId: Id): Set<Id> {
  const seen = new Set<Id>();
  const stack = [...compUses(doc, compId)];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...compUses(doc, id));
  }
  return seen;
}

/**
 * May a clip of `childId` be placed in `parentId`? False when the child is the parent, does not exist,
 * or already (directly or through nesting) uses the parent: that would make a cycle.
 */
export function canPlaceComp(doc: PDDocument, parentId: Id, childId: Id): boolean {
  if (parentId === childId) return false;
  if (!findComp(doc, childId) || !findComp(doc, parentId)) return false;
  return !compUsesDeep(doc, childId).has(parentId);
}

export interface CompUser {
  /** Comp holding the clip. */
  compId: Id;
  layerId: Id;
  clipId: Id;
}

/** Every clip of `compId` anywhere in the project (what "delete comp" would remove). */
export function compUsers(doc: PDDocument, compId: Id): CompUser[] {
  const root = rootDocument(doc);
  const out: CompUser[] = [];
  for (const c of root.comps ?? []) {
    for (const { layerId, clip } of compClips(root, c.id)) if (clip.comp === compId) out.push({ compId: c.id, layerId, clipId: clip.id });
  }
  return out;
}

/** Can the comp be deleted? Not the open one, not the last one, and (unless clips may go) not a used one. */
export function canDeleteComp(doc: PDDocument, compId: Id, removeClips = false): { ok: boolean; reason?: string; users: CompUser[] } {
  const root = rootDocument(doc);
  const users = compUsers(root, compId);
  if (!findComp(root, compId)) return { ok: false, reason: 'No such comp', users };
  if (root.openComp === compId) return { ok: false, reason: 'The open comp cannot be deleted', users };
  if ((root.comps?.length ?? 0) <= 1) return { ok: false, reason: 'A project keeps at least one comp', users };
  if (users.length && !removeClips) return { ok: false, reason: `Used by ${users.length} clip${users.length === 1 ? '' : 's'}`, users };
  return { ok: true, users };
}

/**
 * Comps in dependency order: every comp after the comps it uses (render inner comps first). Comps on a
 * cycle (hand-edited files) are appended at the end.
 */
export function compsInDependencyOrder(doc: PDDocument): Id[] {
  const root = rootDocument(doc);
  const out: Id[] = [];
  const state = new Map<Id, 1 | 2>();
  const visit = (id: Id, depth: number) => {
    if (state.get(id) === 2 || depth > MAX_COMP_DEPTH) return;
    if (state.get(id) === 1) return; // cycle: leave it to the tail
    state.set(id, 1);
    for (const u of compUses(root, id)) visit(u, depth + 1);
    state.set(id, 2);
    out.push(id);
  };
  for (const c of root.comps ?? []) visit(c.id, 0);
  for (const c of root.comps ?? []) if (!out.includes(c.id)) out.push(c.id);
  return out;
}
