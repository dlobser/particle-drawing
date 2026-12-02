/**
 * The property dependency graph (spec "drivers" > Nodes or expressions). Nodes are
 * (object id, property path); a node is driven when a driver entry targets it (directly or through
 * a group / surface / layer `members` entry). Edges come from Link drivers and from prop()
 * references in expressions. The graph is ordered topologically, loops are found (Tarjan SCC) and
 * reported with the names involved, and `dependents(keys)` gives everything downstream of a change
 * so callers can recompute only that.
 *
 * Built once per drivers signature (the entries + member lists), so frames reuse it.
 */
import { expressionReferences } from '../expr/references';
import { findStrokeHome } from '../lookup';
import { hash01, hashString } from '../random';
import { SETTINGS_ID, type Id, type PDDocument, type SceneNode, type Stroke } from '../types';
import type { Driver, DriverEntry, IndexOrder } from './types';

export const nodeKey = (target: Id, path: string) => `${target}|${path}`;
export function splitKey(key: string): { target: Id; path: string } {
  const i = key.indexOf('|');
  return { target: key.slice(0, i), path: key.slice(i + 1) };
}

export interface GraphNode {
  key: string;
  target: Id;
  path: string;
  /** Inherited stacks first (outer groups first), then the object's own. */
  layers: { entry: DriverEntry; stack: Driver[] }[];
  /** Index / count among the members of the entry that reached it (members entries). */
  members?: { ids: Id[]; entry: DriverEntry };
}

export interface DriverGraph {
  nodes: Map<string, GraphNode>;
  /** key -> keys it reads. */
  deps: Map<string, Set<string>>;
  /** Driven nodes, sources before the nodes that read them (loop members left out). */
  order: string[];
  /** Nodes in a loop -> plain-words error naming the properties. */
  cycles: Map<string, string>;
  /** Every node downstream of the given keys (included). */
  dependents(keys: Iterable<string>): Set<string>;
}

// ---------------------------------------------------------------- names

export function objectName(doc: PDDocument, id: Id): string {
  if (id === SETTINGS_ID) return 'Project';
  const n = doc.nodes.find((x) => x.id === id);
  if (n) return n.name || id;
  const l = doc.layers.find((x) => x.id === id);
  if (l) return l.name || id;
  const s = doc.strokes.find((x) => x.id === id);
  if (s) return typeof s.name === 'string' && s.name ? s.name : `Stroke ${doc.strokes.indexOf(s) + 1}`;
  const look = doc.looks.find((x) => x.id === id);
  if (look) return look.name || id;
  const audio = Array.isArray(doc.settings.audio) ? (doc.settings.audio as { id: Id; name: string }[]).find((t) => t.id === id) : undefined;
  if (audio) return audio.name;
  return id;
}

/** Resolve a name typed in an expression to an object id (nodes, layers, strokes, looks). */
export function objectIdByName(doc: PDDocument, name: string): Id | undefined {
  if (name === 'Project') return SETTINGS_ID;
  return (
    doc.nodes.find((n) => n.name === name)?.id ??
    doc.layers.find((l) => l.name === name)?.id ??
    doc.strokes.find((s, i) => s.name === name || `Stroke ${i + 1}` === name)?.id ??
    doc.looks.find((l) => l.name === name)?.id ??
    (doc.nodes.some((n) => n.id === name) || doc.strokes.some((s) => s.id === name) ? name : undefined)
  );
}

export const propertyName = (doc: PDDocument, key: string) => {
  const { target, path } = splitKey(key);
  return `${objectName(doc, target)} ${path}`;
};

// ---------------------------------------------------------------- members and order

function groupContains(nodes: SceneNode[], groupId: Id, start: Id | null | undefined): boolean {
  const parent = new Map(nodes.map((n) => [n.id, n.parent ?? null]));
  let cur = start ?? null;
  const seen = new Set<Id>();
  while (cur && !seen.has(cur)) {
    if (cur === groupId) return true;
    seen.add(cur);
    cur = parent.get(cur) ?? null;
  }
  return false;
}

/** Strokes that inherit from a group / surface / layer (drawn order). */
export function memberStrokes(doc: PDDocument, owner: Id): Stroke[] {
  const layer = doc.layers.find((l) => l.id === owner);
  if (layer) {
    const ids = new Set(layer.drawings.flatMap((d) => d.strokes));
    return doc.strokes.filter((s) => ids.has(s.id));
  }
  const node = doc.nodes.find((n) => n.id === owner);
  if (!node) return [];
  if (node.type === 'surface') return doc.strokes.filter((s) => s.surface === owner || groupContains(doc.nodes, owner, s.surface));
  return doc.strokes.filter((s) => s.group && groupContains(doc.nodes, owner, s.group as Id));
}

/** Objects a single (non-members) target is counted among for Index: its group / drawing, or sibling nodes. */
export function siblingsOf(doc: PDDocument, target: Id): Id[] {
  const s = doc.strokes.find((x) => x.id === target);
  if (s) {
    if (s.group) return doc.strokes.filter((x) => x.group === s.group).map((x) => x.id);
    const home = findStrokeHome(doc, target);
    return home ? [...home.drawing.strokes] : [target];
  }
  const n = doc.nodes.find((x) => x.id === target);
  if (n) return doc.nodes.filter((x) => x.type === n.type && (x.parent ?? null) === (n.parent ?? null)).map((x) => x.id);
  return [target];
}

function leftX(doc: PDDocument, id: Id): number {
  const s = doc.strokes.find((x) => x.id === id);
  if (s) {
    const p = s.curve?.points ?? [];
    let m = Infinity;
    for (let i = 0; i < p.length; i += 9) m = Math.min(m, p[i]);
    const t = (s.transform as { t?: number[] } | undefined)?.t?.[0] ?? 0;
    return (Number.isFinite(m) ? m : 0) + t;
  }
  const n = doc.nodes.find((x) => x.id === id);
  return n?.transform?.t?.[0] ?? 0;
}

/** Order ids for the Index driver. */
export function orderIds(doc: PDDocument, ids: Id[], order: IndexOrder, seed = 1): Id[] {
  const list = [...ids];
  switch (order) {
    case 'drawn': {
      const pos = new Map(doc.strokes.map((s, i) => [s.id, i]));
      const npos = new Map(doc.nodes.map((n, i) => [n.id, i]));
      return list.sort((a, b) => (pos.get(a) ?? npos.get(a) ?? 0) - (pos.get(b) ?? npos.get(b) ?? 0));
    }
    case 'outliner': {
      const pos = new Map<Id, number>();
      let k = 0;
      for (const l of doc.layers) for (const d of l.drawings) for (const s of d.strokes) if (!pos.has(s)) pos.set(s, k++);
      doc.nodes.forEach((n) => pos.set(n.id, k++));
      return list.sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
    }
    case 'leftRight':
      return list.sort((a, b) => leftX(doc, a) - leftX(doc, b));
    case 'random':
      return list.sort((a, b) => hash01(seed, hashString(a)) - hash01(seed, hashString(b)));
  }
  return list;
}

// ---------------------------------------------------------------- graph

export function driverEntries(doc: PDDocument): DriverEntry[] {
  return Array.isArray(doc.drivers) ? (doc.drivers as DriverEntry[]) : [];
}

function nodeDeps(doc: PDDocument, node: GraphNode): Set<string> {
  const out = new Set<string>();
  for (const { stack } of node.layers) {
    for (const d of stack) {
      if (!d.enabled) continue;
      if (d.type === 'link' && d.source && d.path) out.add(nodeKey(d.source, d.path));
      if (d.type === 'expression') {
        for (const r of expressionReferences(d.expr)) {
          if (r.fn !== 'prop' || !r.path) continue;
          const id = r.byName ? objectIdByName(doc, r.object) : r.object;
          if (id) out.add(nodeKey(id, r.path));
        }
      }
    }
  }
  return out;
}

function buildGraph(doc: PDDocument, entries: DriverEntry[], members: Map<string, Id[]>): DriverGraph {
  const nodes = new Map<string, GraphNode>();
  const add = (target: Id, path: string, entry: DriverEntry, memberIds?: Id[]) => {
    const key = nodeKey(target, path);
    let n = nodes.get(key);
    if (!n) nodes.set(key, (n = { key, target, path, layers: [] }));
    const layer = { entry, stack: entry.stack ?? [] };
    if (memberIds) {
      n.layers.unshift(layer);
      n.members = { ids: memberIds, entry };
    } else n.layers.push(layer);
  };
  for (const e of entries) {
    if (e.members) for (const id of members.get(e.id) ?? []) add(id, e.path, e, members.get(e.id));
    else add(e.target, e.path, e);
  }
  const deps = new Map<string, Set<string>>();
  for (const n of nodes.values()) deps.set(n.key, nodeDeps(doc, n));

  // Tarjan SCC over driven nodes (edges to undriven nodes are leaves).
  const index = new Map<string, number>(), low = new Map<string, number>(), onStack = new Set<string>();
  const stack: string[] = [];
  const order: string[] = [];
  const cycles = new Map<string, string>();
  let counter = 0;
  const strong = (v: string) => {
    index.set(v, counter);
    low.set(v, counter++);
    stack.push(v);
    onStack.add(v);
    for (const w of deps.get(v) ?? []) {
      if (!nodes.has(w)) continue;
      if (!index.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      const selfLoop = comp.length === 1 && deps.get(v)?.has(v);
      if (comp.length > 1 || selfLoop) {
        const ring = comp.reverse();
        const names = [...ring, ring[0]].map((k) => propertyName(doc, k)).join(' → ');
        const msg = selfLoop ? `This value reads itself (${propertyName(doc, v)}); use valueAt() for an earlier time` : `Loop: ${names}`;
        for (const k of comp) cycles.set(k, msg);
      } else order.push(v); // Tarjan emits components in reverse topological order of the reversed edges = sources first
    }
  };
  for (const k of nodes.keys()) if (!index.has(k)) strong(k);

  const rdeps = new Map<string, Set<string>>();
  for (const [k, ds] of deps) for (const d of ds) {
    let s = rdeps.get(d);
    if (!s) rdeps.set(d, (s = new Set()));
    s.add(k);
  }
  const dependents = (keys: Iterable<string>) => {
    const out = new Set<string>();
    const todo = [...keys];
    while (todo.length) {
      const k = todo.pop()!;
      if (out.has(k)) continue;
      out.add(k);
      for (const r of rdeps.get(k) ?? []) todo.push(r);
    }
    return out;
  };
  return { nodes, deps, order, cycles, dependents };
}

const graphCache = new WeakMap<PDDocument, { sig: string; graph: DriverGraph }>();

/** The graph for a document's drivers (cached while the entries and member lists are unchanged). */
export function driverGraph(doc: PDDocument): DriverGraph {
  const entries = driverEntries(doc);
  const members = new Map<string, Id[]>();
  for (const e of entries) {
    if (!e.members) continue;
    const order = (e.stack ?? []).find((d) => d.type === 'index' && d.enabled) as { order?: IndexOrder; seed?: number } | undefined;
    members.set(e.id, orderIds(doc, memberStrokes(doc, e.target).map((s) => s.id), order?.order ?? 'drawn', order?.seed ?? 1));
  }
  const names = entries.some((e) => e.stack?.some((d) => d.type === 'expression' && /prop\(\s*["']/.test(d.expr)))
    ? JSON.stringify([doc.nodes.map((n) => n.name), doc.layers.map((l) => l.name)])
    : '';
  const sig = JSON.stringify(entries) + JSON.stringify([...members]) + names;
  const hit = graphCache.get(doc);
  if (hit && hit.sig === sig) return hit.graph;
  const graph = buildGraph(doc, entries, members);
  graphCache.set(doc, { sig, graph });
  return graph;
}
